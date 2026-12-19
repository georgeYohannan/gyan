import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { SlidePanel } from '@/components/ui/slide-panel';
import { TextButton } from '@/components/ui/text-button';
import { TextField } from '@/components/ui/text-field';
import { TickBox } from '@/components/ui/tick-box';
import { languageName } from '@/constants/languages';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { LanguagePicker } from '@/components/notes/language-picker';
import { TranslationBar } from '@/components/notes/translation-bar';
import { copyText } from '@/lib/clipboard';
import { getSavedTranslation, translate, type FollowUpTranslation } from '@/lib/translations';
import {
  draftFollowUp,
  followUpRecipients,
  getDraft,
  saveDraft,
  sendFollowUp,
  TONE_LABELS,
  TONES,
  type Draft,
  type Recipient,
  type SendOutcome,
  type Tone,
} from '@/lib/follow-ups';

type FollowUpDialogProps = {
  meetingId: string;
  visible: boolean;
  onClose: () => void;
};

/**
 * Draft a follow-up email, edit it, and send it to people on this account.
 *
 * THE ONE RULE THIS SCREEN EXISTS TO KEEP: nothing is sent until Send is pressed, and Send is
 * behind a confirm step that names every address. Drafting, loading the people and sending are
 * three different calls to the server, and only one of them sends -- so there is no flag to get
 * wrong. A browser script presses everything except Send and asserts that nothing left.
 */
export function FollowUpDialog({ meetingId, visible, onClose }: FollowUpDialogProps) {
  const [tone, setTone] = useState<Tone>('friendly');
  const [draft, setDraft] = useState<Draft>();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const [people, setPeople] = useState<Recipient[]>([]);
  const [ticked, setTicked] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ outcomes: SendOutcome[]; sent: number; failed: number }>();
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Rule 7: a translation always says "Translated by AI" and always offers Show original.
  const [languageOpen, setLanguageOpen] = useState(false);
  const [translation, setTranslation] = useState<{ language: string; content: FollowUpTranslation }>();
  const [showOriginal, setShowOriginal] = useState(false);
  const [translating, setTranslating] = useState<string>();
  const [translateError, setTranslateError] = useState<string>();

  // What is already there, plus who could receive it. Neither of these sends anything.
  const load = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const [existing, recipients] = await Promise.all([
        getDraft(meetingId),
        followUpRecipients(meetingId).catch(() => [] as Recipient[]),
      ]);
      setPeople(recipients);
      if (existing) {
        setDraft(existing);
        setSubject(existing.subject);
        setBody(existing.body);
        setTone(existing.tone);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gyan could not open this just now.');
    } finally {
      setLoading(false);
    }
  }, [meetingId]);

  useEffect(() => {
    if (!visible) return;
    setSent(undefined);
    setConfirming(false);
    setTranslation(undefined);
    setShowOriginal(false);
    void load();
  }, [visible, load]);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  async function writeDraft(nextTone: Tone) {
    setDrafting(true);
    setError(undefined);
    try {
      const made = await draftFollowUp(meetingId, nextTone);
      setDraft(made);
      setSubject(made.subject);
      setBody(made.body);
      setTone(nextTone);
      // A translation of the OLD words would be a quiet lie about the new ones.
      setTranslation(undefined);
      setShowOriginal(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gyan could not write a follow-up.');
    } finally {
      setDrafting(false);
    }
  }

  /**
   * Saves the edit. Quiet: a failure here must not lose what is on screen.
   *
   * Does nothing when nothing has changed. Without that check, pressing Send marked the draft
   * as "your own words" and the screen then warned that writing it again would replace an edit
   * nobody had made -- visible in the help screenshot and in nothing else.
   */
  async function keepEdits() {
    if (!draft) return;
    if (draft.subject === subject && draft.body === body) return;
    try {
      await saveDraft(meetingId, subject, body);
      setDraft({ ...draft, subject, body, edited: true });
    } catch {
      // Left on screen deliberately. The words are still in the box and Send uses the box.
    }
  }

  /**
   * Translates the draft. Bought once and then kept, like every other translation in Gyan: a
   * second request for the same language is instant and free.
   */
  async function translateInto(code: string) {
    setTranslating(code);
    setTranslateError(undefined);
    try {
      // Save first, so what is translated is what is on screen rather than what Claude wrote.
      await keepEdits();
      // Asked for by the DRAFT'S id, not the note's: a draft is one per person, so two people
      // translating their own follow-up into the same language would otherwise collide.
      let content = (await getSavedTranslation(meetingId, 'follow_up', code, draft?.id).catch(() => undefined)) as
        | FollowUpTranslation
        | undefined;
      if (!content) {
        const result = await translate(meetingId, 'follow_up', code);
        if (!result.ok) throw new Error(result.message);
        content = result.content as FollowUpTranslation;
      }
      setTranslation({ language: code, content });
      setShowOriginal(false);
      setLanguageOpen(false);
    } catch (e) {
      setTranslateError(e instanceof Error ? e.message : 'Gyan could not translate that just now.');
    } finally {
      setTranslating(undefined);
    }
  }

  async function reallySend() {
    setSending(true);
    setError(undefined);
    try {
      await keepEdits();
      // WHAT IS ON SCREEN IS WHAT GOES. When the translation is showing, the translated words
      // are sent and the email carries the "Translated by AI" label; pressing Show original
      // first sends the original. Either way it is the words they just read.
      const sendingTranslation = !!translation && !showOriginal;
      const outcome = await sendFollowUp(
        meetingId,
        ticked,
        sendingTranslation ? translation.content.subject : subject,
        sendingTranslation ? translation.content.body : body,
        sendingTranslation ? translation.language : (draft?.language ?? 'en'),
        sendingTranslation,
      );
      setSent(outcome);
      setConfirming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gyan could not send that email.');
    } finally {
      setSending(false);
    }
  }

  const chosen = people.filter((one) => ticked.includes(one.userId));

  return (
    <SlidePanel visible={visible} onClose={onClose} label="Draft a follow-up email" testIDPrefix="follow-up">
      <View
        style={{
          padding: Spacing.four,
          paddingBottom: Spacing.three,
          gap: Spacing.two,
          borderBottomWidth: 1,
          borderBottomColor: Colors.glassBorder,
        }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two }}>
          <Heading level={3}>Follow-up email</Heading>
          <HelpButton helpId="noteFollowUp" />
        </View>
        <Body small color="textSecondary">
          Gyan writes it from this note. Read it over and change anything before you send it.
        </Body>
      </View>

      <ScrollView contentContainerStyle={{ padding: Spacing.four, gap: Spacing.four }}>
        {sent ? (
          <GlassPanel style={{ gap: Spacing.two }} testID="follow-up-sent">
            <Body weight="semibold">
              {sent.sent === 1 ? 'Sent to 1 person.' : `Sent to ${sent.sent} people.`}
            </Body>
            {sent.outcomes.map((one) => (
              <Body key={one.email} small color={one.ok ? 'textSecondary' : 'danger'}>
                {one.ok ? `${one.email} — sent` : `${one.email} — ${one.problem ?? 'did not send'}`}
              </Body>
            ))}
          </GlassPanel>
        ) : null}

        {error ? (
          <Body small color="danger" accessibilityRole="alert" testID="follow-up-error">
            {error}
          </Body>
        ) : null}

        {/* 1. The tone. A radiogroup, because choosing one unchooses the rest -- which a screen
            reader is told here and was not told by any of Gyan's option rows before prompt 19. */}
        <View style={{ gap: Spacing.two }}>
          <Body weight="semibold">How should it sound?</Body>
          <View accessibilityRole="radiogroup" aria-label="How should it sound?" style={{ gap: Spacing.one }}>
            {TONES.map((one) => {
              const picked = tone === one;
              return (
                <Pressable
                  key={one}
                  testID={`follow-up-tone-${one}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: picked, disabled: drafting }}
                  aria-checked={picked}
                  accessibilityLabel={`${TONE_LABELS[one].label}. ${TONE_LABELS[one].note}`}
                  disabled={drafting}
                  onPress={() => setTone(one)}
                  style={({ pressed }) => ({
                    minHeight: MinTouchTarget,
                    justifyContent: 'center',
                    paddingVertical: Spacing.two,
                    paddingHorizontal: Spacing.three,
                    borderRadius: Radius.panel,
                    borderWidth: 1,
                    borderColor: picked ? Colors.brand : 'transparent',
                    backgroundColor: picked || pressed ? Colors.backgroundSelected : 'transparent',
                  })}>
                  <Body weight={picked ? 'semibold' : 'regular'}>{TONE_LABELS[one].label}</Body>
                  <Body small color="textSecondary">
                    {TONE_LABELS[one].note}
                  </Body>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 2. The draft. */}
        <Button
          testID="follow-up-draft"
          label={draft ? 'Write it again' : 'Write the email'}
          variant={draft ? 'secondary' : 'primary'}
          loading={drafting}
          onPress={() => void writeDraft(tone)}
        />
        {draft?.edited ? (
          <Body small color="textSecondary">
            Writing it again will replace what you have changed.
          </Body>
        ) : null}

        {loading && !draft ? <Body small color="textSecondary">Opening…</Body> : null}

        {draft ? (
          <View style={{ gap: Spacing.three }}>
            {translation ? (
              <TranslationBar
                language={translation.language}
                showing={!showOriginal}
                onToggle={() => setShowOriginal((was) => !was)}
                onClear={() => {
                  setTranslation(undefined);
                  setShowOriginal(false);
                }}
                error={translateError}
              />
            ) : null}

            {/* WHILE A TRANSLATION IS SHOWING THE BOXES CANNOT BE TYPED INTO. Editing translated
                words would mean Gyan either throws the edit away on Show original or has to
                translate it back, and neither is something to spring on somebody. Show original
                first, change it there, and translate again -- which is free the second time. */}
            <TextField
              testID="follow-up-subject"
              label="Subject"
              value={translation && !showOriginal ? translation.content.subject : subject}
              onChangeText={setSubject}
              onBlur={() => void keepEdits()}
              editable={!translation || showOriginal}
            />
            <TextField
              testID="follow-up-body"
              label="The email"
              value={translation && !showOriginal ? translation.content.body : body}
              onChangeText={setBody}
              onBlur={() => void keepEdits()}
              editable={!translation || showOriginal}
              multiline
              numberOfLines={12}
            />

            <TextButton
              testID="follow-up-translate"
              label={translation ? 'Translate into another language' : 'Translate this email'}
              disabled={translating !== undefined}
              onPress={() => setLanguageOpen(true)}
            />

            {/* 3. Who it goes to. The client holds ids, never addresses: the address beside each
                name came from the server, for members of this account alone. */}
            <View style={{ gap: Spacing.two }}>
              <Body weight="semibold">Who should get it?</Body>
              <Body small color="textSecondary">
                Only people on this account can be sent a follow-up from Gyan.
              </Body>
              {people.map((one) => {
                const on = ticked.includes(one.userId);
                return (
                  <Pressable
                    key={one.userId}
                    testID={`follow-up-person-${one.email}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: sending }}
                    aria-checked={on}
                    accessibilityLabel={`${one.name}, ${one.email}`}
                    disabled={sending}
                    onPress={() =>
                      setTicked((was) => (was.includes(one.userId) ? was.filter((x) => x !== one.userId) : [...was, one.userId]))
                    }
                    style={({ pressed }) => ({
                      minHeight: MinTouchTarget,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: Spacing.three,
                      paddingVertical: Spacing.two,
                      paddingHorizontal: Spacing.two,
                      borderRadius: Radius.panel,
                      backgroundColor: pressed ? Colors.backgroundSelected : 'transparent',
                    })}>
                    <TickBox checked={on} />
                    <View style={{ flex: 1 }}>
                      <Body>{one.name}</Body>
                      <Body small color="textSecondary">
                        {one.email}
                        {one.role === 'owner' ? ' · owner' : ''}
                      </Body>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* ALWAYS DRAWN, even before there is a draft. A browser script found that on a phone the
          panel fills the screen, so the only way out of this dialog was a sliver of backdrop
          above it -- which is no way out at all with a thumb. */}
      <View
        style={{
          padding: Spacing.three,
          gap: Spacing.three,
          borderTopWidth: 1,
          borderTopColor: Colors.glassBorder,
        }}>
        {draft ? (
          <>
          {confirming ? (
            // THE CONFIRM STEP. It names every address, because "Send to 3 people" is not
            // something anybody can check.
            <GlassPanel style={{ gap: Spacing.three }} testID="follow-up-confirm">
              <Body weight="semibold">Send this email now?</Body>
              {chosen.map((one) => (
                <Body key={one.userId} small color="textSecondary">
                  {one.email}
                  {one.language && languageName(one.language) ? ` · reads ${languageName(one.language)}` : ''}
                </Body>
              ))}
              <Body small color="textSecondary">
                It goes from gyan@gyantechai.com, with your name on it.
              </Body>
              <Button testID="follow-up-send-now" label="Send it" loading={sending} onPress={() => void reallySend()} />
              <TextButton label="Not yet" disabled={sending} onPress={() => setConfirming(false)} />
            </GlassPanel>
          ) : (
            <Button
              testID="follow-up-send"
              label={ticked.length === 0 ? 'Send' : ticked.length === 1 ? 'Send to 1 person' : `Send to ${ticked.length} people`}
              disabled={ticked.length === 0 || body.trim() === ''}
              onPress={() => {
                void keepEdits();
                setConfirming(true);
              }}
            />
          )}

          <TextButton
            testID="follow-up-copy"
            label={copied ? 'Copied' : 'Copy it instead'}
            onPress={() => {
              void copyText(`${subject}\n\n${body}`);
              setCopied(true);
              clearTimeout(copyTimer.current);
              copyTimer.current = setTimeout(() => setCopied(false), 2000);
            }}
          />
          </>
        ) : null}

        <Button testID="follow-up-close" label="Close" variant="secondary" onPress={onClose} />
      </View>

      <LanguagePicker
        title="Translate this email"
        hint="Gyan translates what is in the boxes. It is bought once and then kept, so asking again is free."
        selected={translation?.language ?? draft?.language ?? 'en'}
        visible={languageOpen}
        busyCode={translating}
        onPick={(code) => void translateInto(code)}
        onClose={() => setLanguageOpen(false)}
      />
    </SlidePanel>
  );
}

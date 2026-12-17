import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { SlidePanel } from '@/components/ui/slide-panel';
import { TextButton } from '@/components/ui/text-button';
import { TickBox } from '@/components/ui/tick-box';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { appBaseUrl } from '@/lib/app-url';
import { copyText } from '@/lib/clipboard';
import { formatNoteDate } from '@/lib/dates';
import {
  createShareLink,
  deadReason,
  EXPIRY_CHOICES,
  listShareLinks,
  MESSAGES,
  revokeShareLink,
  shareUrl,
  type ShareLink,
} from '@/lib/sharing';

/**
 * Making a view-only link to one note, and turning old ones off.
 *
 * WHAT THE OWNER IS ACTUALLY CHOOSING, and why there are only two choices. How long it lasts,
 * and whether the transcript is on it. Everything else is fixed, deliberately: the recording is
 * never shared, there is no editing, and there is no way from that page to another note. A
 * sharing dialog with eight switches is a dialog where somebody ticks the wrong one.
 */
export function ShareDialog({
  meetingId,
  visible,
  onClose,
  sharingAllowed,
}: {
  meetingId: string;
  visible: boolean;
  onClose: () => void;
  /** False when the account owner has switched link sharing off for the whole account. */
  sharingAllowed: boolean;
}) {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [days, setDays] = useState<number>(7);
  const [withTranscript, setWithTranscript] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** The link just made, so it can be shown large with a Copy beside it. */
  const [fresh, setFresh] = useState<ShareLink>();
  const [copied, setCopied] = useState(false);

  const base = appBaseUrl();

  /**
   * Reads the links on this note, and NOTHING ELSE.
   *
   * THE BUG THIS COMMENT EXISTS FOR, found by a browser script. Clearing `fresh` was put in
   * here for a moment, to keep a lint rule happy about setting state from an effect -- and
   * `make()` calls `reload()` straight after making a link, so the clearing wiped the link
   * that had just been made and the person was shown nothing at all. Reading is reading.
   */
  const reload = useCallback(async () => {
    let found: ShareLink[] = [];
    try {
      found = await listShareLinks(meetingId);
    } catch {
      // A list that cannot be read is not worth an error on a dialog whose job is making one.
    }
    setLinks(found);
  }, [meetingId]);

  /**
   * Shuts the panel and forgets what this visit did.
   *
   * ON THE WAY OUT RATHER THAN ON THE WAY IN. A dialog that opens still showing the link
   * somebody made last week, with "Copied" underneath it, is saying something untrue -- and
   * clearing it as it closes is the one place that is neither inside an effect nor in the way
   * of the link somebody has just made.
   */
  const close = useCallback(() => {
    setFresh(undefined);
    setCopied(false);
    setError(undefined);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!visible) return;
    void reload();
  }, [visible, reload]);

  async function make() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setCopied(false);
    try {
      const link = await createShareLink({ meetingId, includeTranscript: withTranscript, days });
      setFresh(link);
      await reload();
    } catch (e) {
      setError(messageFor(e));
    }
    setBusy(false);
  }

  async function turnOff(link: ShareLink) {
    setBusy(true);
    setError(undefined);
    try {
      await revokeShareLink(link.id);
      if (fresh?.id === link.id) setFresh(undefined);
      await reload();
    } catch {
      setError(MESSAGES.revokeProblem);
    }
    setBusy(false);
  }

  return (
    <SlidePanel visible={visible} onClose={close} label="Share a link" testIDPrefix="share">
      <View style={{ gap: Spacing.four }}>
        <View style={{ gap: Spacing.two }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <View style={{ flex: 1 }}>
              <Body weight="semibold">Share a link to this note</Body>
            </View>
            <HelpButton helpId="noteShare" />
          </View>
          <Body small color="textSecondary">
            Anybody with the link can read it, with no Gyan account. The recording is never
            shared, and there is no way from that page to any of your other notes.
          </Body>
        </View>

        {!sharingAllowed ? (
          <Body color="danger" accessibilityRole="alert" testID="share-switched-off">
            {MESSAGES.sharingOff}
          </Body>
        ) : (
          <>
            <View style={{ gap: Spacing.two }}>
              <Body small weight="medium">
                How long should it work?
              </Body>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="How long the link should work"
                style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
                {EXPIRY_CHOICES.map((choice) => {
                  const on = choice.days === days;
                  return (
                    <Pressable
                      key={choice.days}
                      testID={`share-days-${choice.days}`}
                      accessibilityRole="radio"
                      accessibilityLabel={choice.label}
                      accessibilityState={{ checked: on }}
                      aria-checked={on}
                      onPress={() => setDays(choice.days)}
                      style={{
                        minHeight: MinTouchTarget,
                        justifyContent: 'center',
                        paddingHorizontal: Spacing.three,
                        borderRadius: Radius.pill,
                        borderWidth: on ? 2 : 1,
                        borderColor: on ? Colors.brand : Colors.glassBorder,
                      }}>
                      <Body small color={on ? 'link' : 'textSecondary'} weight={on ? 'semibold' : 'regular'}>
                        {choice.label}
                      </Body>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Pressable
              testID="share-with-transcript"
              accessibilityRole="checkbox"
              accessibilityLabel="Include the transcript"
              accessibilityState={{ checked: withTranscript }}
              aria-checked={withTranscript}
              onPress={() => setWithTranscript((v) => !v)}
              /* Lined up with the FIRST line, not centred against the block: centring put the
                 box beside the explanation underneath and made it look like the explanation
                 was what you were ticking. `nudgeDown` is what tick-box.tsx offers for this. */
              style={{ flexDirection: 'row', gap: Spacing.two, minHeight: MinTouchTarget, alignItems: 'flex-start', paddingTop: Spacing.two }}>
              <TickBox checked={withTranscript} nudgeDown />
              <View style={{ flex: 1, gap: Spacing.one }}>
                <Body small>Include the transcript</Body>
                <Body small color="textSecondary">
                  Off by default. Without it the page shows the summary, the action items and
                  the highlights.
                </Body>
              </View>
            </Pressable>

            {/* THE ONE THING THAT CAN SURPRISE SOMEBODY, found by a live database check rather
                than by reading: a highlight is a QUOTE from the transcript, so hiding the
                transcript does not hide the lines you have highlighted. */}
            <Body small color="textSecondary">
              {MESSAGES.highlightsTravel}
            </Body>

            <Button testID="share-create" label="Make the link" loading={busy} onPress={make} />
          </>
        )}

        {fresh ? (
          <View style={{ gap: Spacing.two }} testID="share-fresh">
            <Body small weight="medium">
              Your link
            </Body>
            <Body small color="link" selectable testID="share-fresh-url">
              {shareUrl(base, fresh.token)}
            </Body>
            <Button
              testID="share-copy"
              label={copied ? 'Copied' : 'Copy the link'}
              variant="secondary"
              onPress={async () => {
                await copyText(shareUrl(base, fresh.token));
                setCopied(true);
              }}
            />
            <Body small color="textSecondary">
              It works until {formatNoteDate(fresh.expiresAt)}, or until you turn it off.
            </Body>
          </View>
        ) : null}

        {error ? (
          <Body small color="danger" accessibilityRole="alert">
            {error}
          </Body>
        ) : null}

        {links.length > 0 ? (
          <View style={{ gap: Spacing.three }} testID="share-existing">
            <Body small weight="medium">
              Links you have made
            </Body>
            {links.map((link) => {
              const dead = deadReason(link);
              return (
                <View
                  key={link.id}
                  testID={`share-link-${link.id}`}
                  style={{
                    gap: Spacing.one,
                    paddingTop: Spacing.two,
                    borderTopWidth: 1,
                    borderTopColor: Colors.glassBorder,
                  }}>
                  {/* WHEN IT STOPS AND WHAT IS ON IT ARE TWO FACTS, so they are two lines.
                      Joining them with a middle dot is the tell this project has refused twice
                      (docs/decisions.md, 2026-11-21 and 2026-12-14). */}
                  <Body small color={dead ? 'textSecondary' : 'text'}>
                    {dead === 'turned_off'
                      ? 'Turned off'
                      : dead === 'expired'
                        ? `Expired on ${formatNoteDate(link.expiresAt)}`
                        : `Works until ${formatNoteDate(link.expiresAt)}`}
                  </Body>
                  <Body small color="textSecondary">
                    {link.includeTranscript ? 'With the transcript' : 'No transcript'}
                  </Body>
                  <Body small color="textSecondary">
                    {link.viewCount === 0
                      ? 'Not opened yet'
                      : link.viewCount === 1
                        ? 'Opened once'
                        : `Opened ${link.viewCount} times`}
                  </Body>
                  {!dead ? (
                    <View style={{ flexDirection: 'row', gap: Spacing.three, flexWrap: 'wrap' }}>
                      <TextButton
                        testID={`share-copy-${link.id}`}
                        label="Copy"
                        onPress={() => copyText(shareUrl(base, link.token))}
                      />
                      <TextButton
                        testID={`share-revoke-${link.id}`}
                        label="Turn it off"
                        onPress={() => turnOff(link)}
                        disabled={busy}
                      />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    </SlidePanel>
  );
}

/** Turns what the database refused into words somebody can act on. */
function messageFor(e: unknown): string {
  const text = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? '');
  if (text.includes('sharing_off')) return MESSAGES.sharingOff;
  if (text.includes('not_yours')) return MESSAGES.notYours;
  return MESSAGES.problem;
}

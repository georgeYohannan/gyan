import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import { Body } from '@/components/ui/body';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Logo } from '@/components/ui/logo';
import { Screen } from '@/components/ui/screen';
import { ScriptText } from '@/components/ui/script-text';
import { Section } from '@/components/ui/section';
import { Skeleton } from '@/components/ui/skeleton';
import { languageName } from '@/constants/languages';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { formatNoteDate } from '@/lib/dates';
import { readSharedNote, type SharedNote, type SharedResult } from '@/lib/sharing';
import { formatTime } from '@/lib/transcripts';

/**
 * One shared note, read only, for somebody who has no Gyan login.
 *
 * WHAT IS DELIBERATELY NOT ON THIS PAGE, and all of it is enforced in SQL rather than here:
 *
 *   - the recording. A share link never carries one. The founder chose that on 2026-12-15, and
 *     `read_share_link` returns no file path, so there is nothing a page could ask to sign.
 *   - the transcript, unless the owner allowed it.
 *   - the mind map and the chat.
 *   - any Gyan id at all -- not the note's, not the account's. A page outside the login must
 *     carry nothing that could be tried somewhere else.
 *   - any way to reach another note. There is no navigation on this page and no layout above
 *     it that draws any, because it is its own route group. See (public)/_layout.tsx.
 *
 * THE TITLE IS SOMEBODY'S OWN WORDS and is drawn as text, never as markup. Gyan renders no HTML
 * anywhere -- `__tests__/no-html-rendering-test.ts` is what keeps that true.
 */
export default function SharedNoteScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const [result, setResult] = useState<SharedResult | 'loading'>('loading');

  useEffect(() => {
    if (!token) return;
    let alive = true;
    // Nothing is set to 'loading' here: that is where this starts, and the token in the address
    // does not change while the page is open, so there is nothing to put back.
    void readSharedNote(token).then((next) => {
      if (alive) setResult(next);
    });
    return () => {
      alive = false;
    };
  }, [token]);

  return (
    <Screen testID="shared-note-screen">
      <View style={{ gap: Spacing.two }}>
        {/* WITH THE NAME, unlike everywhere inside the app. Somebody landing here has very
            likely never heard of Gyan -- that is the whole point of a share link -- so the mark
            on its own tells them nothing. Same reasoning as Log in and Sign up, which are the
            only other screens a stranger can reach. */}
        <Logo withName />
        <Body small color="textSecondary">
          A shared note. You are looking at one note somebody chose to show you.
        </Body>
      </View>

      {result === 'loading' ? (
        <View style={{ gap: Spacing.three }} accessibilityLabel="Loading this shared note">
          <Skeleton width="70%" height={30} />
          <GlassPanel>
            <Skeleton width="40%" />
            <Skeleton width="90%" height={18} />
          </GlassPanel>
        </View>
      ) : !result.ok ? (
        <GlassPanel testID="shared-note-problem" style={{ borderColor: Colors.dangerBorder }}>
          <Heading level={2}>
            {result.reason === 'expired'
              ? 'This link has expired'
              : result.reason === 'turned_off'
                ? 'This link has been turned off'
                : result.reason === 'problem'
                  ? 'Gyan could not open this link'
                  : 'This link does not work'}
          </Heading>
          <Body color="textSecondary" accessibilityRole="alert">
            {result.message}
          </Body>
          {/* NO LINK INTO GYAN, on purpose. Somebody holding a dead link has no account here
              and nothing to go and look at; a button to Home would be an invitation to try
              their luck at an address they are not meant to have. */}
        </GlassPanel>
      ) : (
        <SharedBody shared={result.shared} />
      )}
    </Screen>
  );
}

function SharedBody({ shared }: { shared: SharedNote }) {
  const language = shared.summary?.language ?? 'en';
  const title = shared.note.title?.trim() || 'Untitled note';

  return (
    <View style={{ gap: Spacing.four }} testID="shared-note-body">
      <View style={{ gap: Spacing.two }}>
        <Heading level={1} display>
          {title}
        </Heading>
        {/* TWO FACTS, TWO PIECES OF TEXT. Joining them with a middle dot is the tell this
            project has refused twice (docs/decisions.md, 2026-11-21 and 2026-12-14) and that
            home-screen-test.tsx guards with an assertion. The wording of the second line is the
            note page's own, so a shared note reads like the note it came from. */}
        <Body small color="textSecondary">
          {formatNoteDate(shared.note.created_at)}
        </Body>
        {shared.note.spoken_language ? (
          <Body small color="textSecondary">
            Spoken language: {languageName(shared.note.spoken_language)}
          </Body>
        ) : null}
      </View>

      {shared.highlights.length > 0 ? (
        <Section title="Highlights" testID="shared-highlights">
          <View style={{ gap: Spacing.three }}>
            {shared.highlights.map((h, i) => (
              <View
                key={`${h.start_ms}-${i}`}
                style={{
                  borderLeftWidth: 3,
                  borderLeftColor: Colors.brand,
                  paddingLeft: Spacing.three,
                  gap: Spacing.one,
                }}>
                <ScriptText language={language}>{h.quote}</ScriptText>
                {h.note ? (
                  <Body small color="textSecondary">
                    {h.note}
                  </Body>
                ) : null}
              </View>
            ))}
          </View>
        </Section>
      ) : null}

      {shared.summary ? (
        <Section title="Summary" testID="shared-summary">
          <View style={{ gap: Spacing.three }}>
            {shared.summary.overview ? (
              <ScriptText language={language}>{shared.summary.overview}</ScriptText>
            ) : null}
            <Points language={language} title="Key points" items={shared.summary.key_points} />
            <Points language={language} title="Decisions" items={shared.summary.decisions} />
            <Points language={language} title="Open questions" items={shared.summary.open_questions} />
          </View>
        </Section>
      ) : null}

      {shared.actionItems.length > 0 ? (
        <Section title="Action items" testID="shared-action-items">
          <View style={{ gap: Spacing.two }}>
            {shared.actionItems.map((item, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: Spacing.two }}>
                {/* A ring, not a tick box. Nothing on this page can be changed, so a control
                    that looks pressable would be a lie. */}
                <Body color="textSecondary">{item.done ? '✓' : '○'}</Body>
                <View style={{ flex: 1, gap: Spacing.one }}>
                  <ScriptText language={language}>{item.text}</ScriptText>
                  {item.owner_name || item.due_text ? (
                    <Body small color="textSecondary">
                      {/* A comma, which is what action-item-row.tsx uses inside the app. */}
                      {[item.owner_name, item.due_text].filter(Boolean).join(', ')}
                    </Body>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        </Section>
      ) : null}

      {shared.transcript ? (
        <Section title="Transcript" testID="shared-transcript">
          <View>
            {shared.transcript.map((line, i) => (
              <View
                key={i}
                style={{
                  gap: Spacing.one,
                  paddingVertical: Spacing.three,
                  ...(i === shared.transcript!.length - 1
                    ? {}
                    : { borderBottomWidth: 1, borderBottomColor: Colors.glassBorder }),
                }}>
                <View style={{ flexDirection: 'row', gap: Spacing.three, alignItems: 'baseline' }}>
                  <Body
                    small
                    color="textSecondary"
                    weight="medium"
                    style={{ letterSpacing: 1, textTransform: 'uppercase' }}>
                    {line.speaker_label ?? 'Speaker'}
                  </Body>
                  <Body small color="textSecondary">
                    {formatTime(line.start_ms)}
                  </Body>
                </View>
                <ScriptText language={language}>{line.text}</ScriptText>
              </View>
            ))}
          </View>
        </Section>
      ) : (
        <Body small color="textSecondary" testID="shared-no-transcript">
          The person who shared this chose not to include the transcript.
        </Body>
      )}

      <View
        style={{
          borderTopWidth: 1,
          borderTopColor: Colors.glassBorder,
          paddingTop: Spacing.three,
          borderRadius: Radius.panel,
          gap: Spacing.one,
        }}>
        <Body small color="textSecondary">
          Made with Gyan, an AI note-taker. This page is read only, and the recording is not
          shared.
        </Body>
      </View>
    </View>
  );
}

function Points({ title, items, language }: { title: string; items: string[] | null; language: string }) {
  if (!items || items.length === 0) return null;
  return (
    <View style={{ gap: Spacing.two }}>
      <Heading level={3}>{title}</Heading>
      {items.map((text, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: Spacing.two }}>
          <Body color="textSecondary">·</Body>
          <View style={{ flex: 1 }}>
            <ScriptText language={language}>{text}</ScriptText>
          </View>
        </View>
      ))}
    </View>
  );
}

import { useState } from 'react';
import { View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { ScriptText } from '@/components/ui/script-text';
import { Section } from '@/components/ui/section';
import { SlidePanel } from '@/components/ui/slide-panel';
import { TextButton } from '@/components/ui/text-button';
import { TextField } from '@/components/ui/text-field';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { MESSAGES, type Highlight } from '@/lib/highlights';
import { formatTime } from '@/lib/transcripts';

/**
 * Everything marked on this note, in one list, at the top.
 *
 * WHY IT IS AT THE TOP OF THE SUMMARY TAB and not above the tabs. A note opens on Summary, so
 * the top of that tab IS the top of the note -- and putting the list above the tab bar would
 * push the four ways of reading a note down the screen on every single note, including the
 * great majority that have no highlights at all.
 *
 * It only exists when there is something in it. An empty "Highlights" heading on every note
 * would teach people to scroll past a heading, which is the opposite of what a heading is for.
 */
export function HighlightList({
  highlights,
  language,
  onJump,
  onEditNote,
  onRemove,
  busyId,
  error,
}: {
  highlights: Highlight[];
  language: string;
  /** Opens that line in the transcript, and plays from there when there is a recording. */
  onJump: (h: Highlight) => void;
  onEditNote: (h: Highlight, note: string) => void;
  onRemove: (h: Highlight) => void;
  /** The highlight being saved or removed right now. */
  busyId?: string;
  error?: string;
}) {
  const [editing, setEditing] = useState<Highlight>();
  const [draft, setDraft] = useState('');

  if (highlights.length === 0) return null;

  return (
    <Section
      title={highlights.length === 1 ? '1 highlight' : `${highlights.length} highlights`}
      right={<HelpButton helpId="noteHighlights" />}
      testID="highlight-list">
      <View style={{ gap: Spacing.three }}>
        {/* Said here, not only in the help, because it is the one thing about highlights that
            can surprise somebody: they travel onto a share link even when the transcript is
            hidden, since a highlight is a quote from it. A live database check proved it. */}
        <Body small color="textSecondary">
          {MESSAGES.sharedWithLink}
        </Body>

        {highlights.map((h) => (
          <View
            key={h.id}
            testID={`highlight-${h.id}`}
            style={{
              flexDirection: 'row',
              gap: Spacing.two,
              borderLeftWidth: 3,
              borderLeftColor: Colors.brand,
              borderRadius: Radius.panel,
              paddingLeft: Spacing.three,
            }}>
            <View style={{ flex: 1, gap: Spacing.one }}>
              <Pressable
                testID={`highlight-jump-${h.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Go to this line at ${formatTime(h.startMs)}`}
                onPress={() => onJump(h)}
                style={{ minHeight: MinTouchTarget, justifyContent: 'center' }}>
                <ScriptText language={language}>{h.quote}</ScriptText>
              </Pressable>
              {h.note ? (
                <Body small color="textSecondary">
                  {h.note}
                </Body>
              ) : null}
              <View style={{ flexDirection: 'row', gap: Spacing.three, flexWrap: 'wrap' }}>
                <Body small color="textSecondary">
                  {formatTime(h.startMs)}
                </Body>
                <TextButton
                  testID={`highlight-note-${h.id}`}
                  label={h.note ? 'Change the note' : 'Add a note'}
                  onPress={() => {
                    setDraft(h.note ?? '');
                    setEditing(h);
                  }}
                />
                <TextButton
                  testID={`highlight-remove-${h.id}`}
                  label="Remove"
                  onPress={() => onRemove(h)}
                  disabled={busyId === h.id}
                />
              </View>
            </View>
          </View>
        ))}

        {error ? (
          <Body small color="danger" accessibilityRole="alert">
            {error}
          </Body>
        ) : null}
      </View>

      <SlidePanel
        visible={!!editing}
        onClose={() => setEditing(undefined)}
        label="A note on this highlight"
        testIDPrefix="highlight-note-panel">
        <View style={{ gap: Spacing.three }}>
          <Body color="textSecondary">{editing?.quote}</Body>
          <TextField
            label="Your note"
            testID="highlight-note-field"
            value={draft}
            onChangeText={setDraft}
            multiline
            placeholder="Why this matters, or what to do about it"
          />
          <Body small color="textSecondary">
            This is shown with the highlight, including on a share link and in an export.
          </Body>
          <Button
            testID="highlight-note-save"
            label="Save the note"
            onPress={() => {
              if (editing) onEditNote(editing, draft);
              setEditing(undefined);
            }}
          />
          <TextButton label="Cancel" onPress={() => setEditing(undefined)} />
        </View>
      </SlidePanel>
    </Section>
  );
}

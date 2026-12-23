import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { SlidePanel } from '@/components/ui/slide-panel';
import { TextButton } from '@/components/ui/text-button';
import { TextField } from '@/components/ui/text-field';
import { Colors, FontFamily, MinTouchTarget, Radius, Spacing } from '@/constants/theme';

type SpeakerPanelProps = {
  visible: boolean;
  onClose: () => void;
  /** The transcript's own label, for example "Speaker 1". Never changed, only covered up. */
  label: string;
  /** The name already given to this speaker, if any. */
  currentName: string | null;
  /**
   * Names to offer. Two kinds, and the panel does not distinguish them on screen because the
   * person does not care where a name came from: the people invited to this meeting (read live
   * from the calendar and never stored, see docs/decisions.md) and the names this account has
   * typed before.
   */
  suggestions: string[];
  onSave: (name: string) => Promise<void>;
  onClear: () => Promise<void>;
};

/**
 * Give a speaker a real name.
 *
 * THE TRANSCRIPT IS NOT REWRITTEN. The label stays "Speaker 1" in the database for ever and the
 * name is drawn over it, which is why "Use Speaker 1 again" is instant and loses nothing.
 */
export function SpeakerPanel({
  visible,
  onClose,
  label,
  currentName,
  suggestions,
  onSave,
  onClear,
}: SpeakerPanelProps) {
  const [name, setName] = useState(currentName ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // Reopening on a different speaker has to show that speaker's name, not the last one's.
  useEffect(() => {
    if (visible) {
      setName(currentName ?? '');
      setError(undefined);
    }
  }, [visible, currentName, label]);

  async function save(value: string) {
    const tidy = value.trim();
    if (tidy === '') {
      setError('Please type a name.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await onSave(tidy);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gyan could not save that name.');
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    setError(undefined);
    try {
      await onClear();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gyan could not undo that name.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SlidePanel visible={visible} onClose={onClose} label={`Name ${label}`} testIDPrefix="speaker-panel">
      <View
        style={{
          padding: Spacing.four,
          paddingBottom: Spacing.three,
          gap: Spacing.two,
          borderBottomWidth: 1,
          borderBottomColor: Colors.glassBorder,
        }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two }}>
          <Heading level={3}>Who is {label}?</Heading>
          <HelpButton helpId="noteSpeakers" />
        </View>
        <Body small color="textSecondary">
          The name shows on the transcript, in the summary and on the to-dos. Everyone on this
          account sees it.
        </Body>
      </View>

      <ScrollView contentContainerStyle={{ padding: Spacing.four, gap: Spacing.four }}>
        <TextField
          testID="speaker-name"
          label="Their name"
          value={name}
          onChangeText={(next) => {
            setName(next);
            if (error) setError(undefined);
          }}
          autoCapitalize="words"
          error={error}
          onSubmitEditing={() => void save(name)}
          returnKeyType="done"
        />

        {suggestions.length > 0 ? (
          <View style={{ gap: Spacing.two }}>
            <Body
              small
              color="textSecondary"
              style={{ letterSpacing: 1, textTransform: 'uppercase', fontFamily: FontFamily.bodyMedium }}>
              Names you use
            </Body>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
              {suggestions.map((one) => (
                <Pressable
                  key={one}
                  testID={`speaker-suggestion-${one}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Use the name ${one}`}
                  accessibilityState={{ disabled: busy }}
                  aria-disabled={busy}
                  disabled={busy}
                  onPress={() => void save(one)}
                  style={({ pressed }) => ({
                    minHeight: MinTouchTarget,
                    justifyContent: 'center',
                    paddingVertical: Spacing.two,
                    paddingHorizontal: Spacing.three,
                    // A pill, like every other button in Gyan.
                    borderRadius: Radius.pill,
                    borderWidth: 1,
                    borderColor: Colors.glassBorder,
                    backgroundColor: pressed ? Colors.backgroundSelected : 'transparent',
                  })}>
                  <Body small>{one}</Body>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View
        style={{
          padding: Spacing.three,
          gap: Spacing.three,
          borderTopWidth: 1,
          borderTopColor: Colors.glassBorder,
        }}>
        <Button testID="speaker-save" label="Save the name" loading={busy} onPress={() => void save(name)} />
        {currentName ? (
          // A LINK AND NOT A SECOND BUTTON. Two full-size buttons say the two choices are equally
          // likely, and taking a name off is the rarer one by a long way.
          <TextButton
            testID="speaker-clear"
            label={`Use ${label} again`}
            disabled={busy}
            onPress={() => void clear()}
          />
        ) : null}
      </View>
    </SlidePanel>
  );
}

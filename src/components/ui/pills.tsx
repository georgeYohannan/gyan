/**
 * The pill and the chip that two filter rows are made of.
 *
 * THEY LIVE HERE BECAUSE TWO ROWS DRAW THEM. `src/components/notes/filter-bar.tsx` says exactly
 * this about itself -- "a second copy would be free to drift in its wording, its spacing or which
 * filters it offers, and nobody would notice until somebody filtered on one screen and got
 * different results on the other" -- and the action item hub (prompt 22) is the third screen to
 * need the same row. What it does NOT share is the vocabulary: Home and Search narrow by what
 * kind of NOTE, and the hub narrows by whose WORK, and pretending those are one set of filters
 * would be a worse mistake than two copies of a border radius.
 *
 * So the look is shared and the meaning is not.
 */
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Pressable } from '@/components/ui/pressable';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';

/** One filter that is on, which can be taken off on its own. */
export function FilterChip({
  label,
  onRemove,
  testIDPrefix,
}: {
  label: string;
  onRemove: () => void;
  testIDPrefix: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={`${testIDPrefix}-filter-chip-${label}`}
      accessibilityLabel={`Remove the ${label} filter`}
      onPress={onRemove}
      style={({ pressed }) => ({
        minHeight: MinTouchTarget,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.pill,
        borderWidth: 1,
        borderColor: Colors.glassBorder,
        backgroundColor: pressed ? Colors.backgroundSelected : Colors.glass,
      })}>
      <Body small>{label}</Body>
      <Body small color="textSecondary" accessibilityElementsHidden>
        {'✕'}
      </Body>
    </Pressable>
  );
}

/**
 * One of a row of pills, of which exactly one is lit.
 *
 * BOTH `accessibilityState` AND `aria-pressed`, and that is not belt and braces. Phones read the
 * first; react-native-web 0.21 handles `accessibilityState` only inside TouchableWithoutFeedback
 * and its disabled check, so a Pressable's `selected` is dropped on the web without a word -- a
 * lit pill told a screen reader nothing at all and the blue border was the only cue there was.
 * The browser suite caught that on 2026-12-14.
 *
 * `aria-pressed` RATHER THAN `aria-selected`, because the role here is button and ARIA only
 * allows aria-selected on gridcell, option, row and tab. A pill that is on is a button that is
 * pressed, which is exactly what aria-pressed means.
 */
export function QuickPill({
  label,
  spokenLabel,
  lit,
  onPress,
  testID,
}: {
  label: string;
  spokenLabel: string;
  lit: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: lit }}
      aria-pressed={lit}
      accessibilityLabel={spokenLabel}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: MinTouchTarget,
        justifyContent: 'center',
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.pill,
        borderWidth: 1,
        borderColor: lit ? Colors.brand : Colors.glassBorder,
        backgroundColor: lit || pressed ? Colors.backgroundSelected : Colors.glass,
      })}>
      <Body small>{label}</Body>
    </Pressable>
  );
}

/**
 * The row the pills and chips sit in.
 *
 * `flexWrap` IS THE WHOLE POINT OF THIS COMPONENT EXISTING. Sleek drew the hub's five pills as a
 * row that scrolls sideways, which looks right in a drawing and breaks the one layout rule this
 * project checks automatically: `expectNoSideScroll` in every browser script. A row that wraps
 * shows every pill at 390 pixels; a row that scrolls hides two of them behind a gesture nobody
 * is told about. The same line was missing from the note page's tab bar on 2026-11-19 and from
 * the mind map's on 2026-12-10, both times invisible until there was one item too many.
 */
export function PillRow({ children }: { children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two }}>
      {children}
    </View>
  );
}

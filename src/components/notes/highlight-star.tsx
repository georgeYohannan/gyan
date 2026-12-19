import { Body } from '@/components/ui/body';
import { Pressable } from '@/components/ui/pressable';
import { Colors, MinTouchTarget, Radius } from '@/constants/theme';

/**
 * The star on a transcript line.
 *
 * A TOGGLE, so it has to say whether it is on in words as well as in colour -- and it has to
 * say it twice, once for a phone (`accessibilityState`) and once for a browser
 * (`aria-checked`), because react-native-web 0.21 reads the first and ignores the second.
 * `__tests__/accessibility-state-test.ts` fails the build if the pair ever comes apart; the
 * whole story of why is at the top of that file.
 *
 * It is a star rather than a highlighter pen because Gyan has no icon set, so every symbol in
 * the app is a character in a font, and `★` is the one everybody already reads as "marked".
 */
export function HighlightStar({
  on,
  onPress,
  busy,
  testID,
}: {
  on: boolean;
  onPress: () => void;
  busy?: boolean;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={on ? 'Highlighted. Press to remove the highlight.' : 'Highlight this line'}
      accessibilityState={{ checked: on, disabled: !!busy }}
      aria-checked={on}
      disabled={busy}
      onPress={onPress}
      style={({ pressed, hovered }) => ({
        width: MinTouchTarget,
        height: MinTouchTarget,
        borderRadius: Radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: busy ? 0.5 : 1,
        backgroundColor: pressed || hovered ? Colors.glass : 'transparent',
      })}>
      <Body style={{ color: on ? Colors.link : Colors.textSecondary, fontSize: 18, lineHeight: 22 }}>
        {on ? '★' : '☆'}
      </Body>
    </Pressable>
  );
}

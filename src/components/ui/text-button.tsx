import { Body } from '@/components/ui/body';
import { Pressable } from '@/components/ui/pressable';
import { MinTouchTarget, Spacing } from '@/constants/theme';

type TextButtonProps = {
  /** What pressing it does, said as the thing it does. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Centred under a button it is the alternative to. Left-aligned in a row of words. */
  align?: 'center' | 'left';
  testID?: string;
};

/**
 * A control that does something, drawn as a line of words rather than as a pill.
 *
 * WHAT IT IS FOR, which is a question of weight rather than of looks. A `Button` is an answer
 * the screen is offering. Two of them stacked are two answers of equal weight asking to be
 * chosen between -- so when one of them is what everybody came to do and the other is an
 * escape hatch for the few who need it, drawing both as pills states something untrue about
 * the screen. Three places had that shape on 2026-12-15: **Send another code** under Set my
 * new password, **Go to Home** beside Try again on a failed invite, and **Sign in as somebody
 * else** under the two-factor Confirm.
 *
 * It is NOT a link, and the difference matters to anybody listening: a link promises a place
 * you are going and these all stay where they are. So `accessibilityRole` is 'button' and the
 * colour is `link` only because that is the colour Gyan's text controls are.
 *
 * The 44 points are the tap target, which a 14pt line of text is half of. The words stay the
 * size they are and sit centred in it.
 */
export function TextButton({ label, onPress, disabled, align = 'center', testID }: TextButtonProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: MinTouchTarget,
        justifyContent: 'center',
        alignItems: align === 'center' ? 'center' : 'flex-start',
        paddingHorizontal: Spacing.two,
      }}>
      <Body small color={disabled ? 'textSecondary' : 'link'}>
        {label}
      </Body>
    </Pressable>
  );
}

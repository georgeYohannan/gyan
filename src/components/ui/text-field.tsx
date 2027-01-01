import { useState, type ComponentRef, type Ref } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, FontFamily, Fonts, MinTouchTarget, Radius, Spacing } from '@/constants/theme';

import { Body } from './body';

type TextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string;
  /** An error message. Shows under the field and turns the border red. */
  error?: string;
  disabled?: boolean;
  /**
   * Keeps the label for a screen reader and takes it off the screen.
   *
   * For the one case where a visible label earns nothing: a single field whose placeholder
   * already says what it is, in a row with its own button. A heading over a lone input is one of
   * the commonest tells of a screen assembled rather than designed, and `record.tsx` turned one
   * down for the same reason. The label is still passed to `accessibilityLabel`, so nothing is
   * lost to anybody who cannot see the placeholder -- and tests that look the field up by its
   * label keep working, which is deliberate.
   */
  hideLabel?: boolean;
  /** Takes the free width of a row, so the field can share a line with a button. */
  grow?: boolean;
  /**
   * A password box with a Show / Hide beside the dots. Pass this INSTEAD of `secureTextEntry`.
   *
   * Gyan's shortest allowed password is twelve characters (`MIN_PASSWORD_LENGTH`), and until
   * now every one of them was typed blind -- on a phone keyboard, where the wrong letter is a
   * thumb's width away. The control is a WORD rather than an eye, because Gyan has no icon set
   * at all and one eye would be the only picture in the app.
   *
   * Its name changes ("Show what I typed" / "Hide what I typed") rather than its state, so it
   * needs no `accessibilityState` and no `aria-*` twin to go with it -- the trap that
   * `__tests__/accessibility-state-test.ts` exists for. A button that says what it will do is
   * also plainer to hear than a toggle that says what it is.
   *
   * IT IS DELIBERATELY NOT CALLED "Show password". The obvious name CONTAINS the name of the
   * field it sits in, and two controls answering to "Password" is the trap `chat-body.tsx`
   * writes up: Playwright's `getByLabel` matches a SUBSTRING, so looking for the password box
   * would find two things -- and a person listening to the screen hears the same ambiguity.
   */
  revealable?: boolean;
  /** A quiet line under the field: a hint, a count, a rule. Hidden while an error is showing. */
  hint?: string;
  /**
   * Draws what is typed in a monospaced face, with the letters spaced out.
   *
   * For a value that is READ OFF SOMETHING AND TYPED BY HAND rather than remembered -- an access
   * code today. A proportional face is the one that hides the characters people confuse, and
   * even spacing is what lets somebody check a code against a card a character at a time.
   *
   * It is a prop rather than a style passed in because `style` is deliberately not accepted
   * here: one component decides what every box in Gyan looks like, and an escape hatch is how
   * that stops being true.
   */
  mono?: boolean;
  /**
   * The box itself, so one field can send the keyboard on to the next.
   *
   * React 19 hands a function component `ref` as an ordinary prop, so there is no
   * `forwardRef` here and nothing to unwrap.
   */
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/** How much room the Show / Hide word needs on the right of a password box. */
const REVEAL_WIDTH = 64;

/** A labeled text box with focus, disabled, and error looks. */
export function TextField({
  label,
  error,
  disabled,
  hideLabel,
  grow,
  revealable,
  hint,
  mono,
  ref,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const borderColor = error ? Colors.dangerBorder : focused ? Colors.brand : Colors.glassBorder;

  return (
    <View style={{ gap: Spacing.one, ...(grow ? { flex: 1 } : null) }}>
      {hideLabel ? null : (
        <Body small color="textSecondary">
          {label}
        </Body>
      )}
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          editable={!disabled}
          placeholderTextColor={Colors.textSecondary}
          {...(revealable ? { secureTextEntry: !shown } : null)}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            {
              minHeight: MinTouchTarget,
              paddingHorizontal: Spacing.three,
              borderRadius: Radius.panel,
              borderWidth: 1,
              borderColor,
              backgroundColor: Colors.glass,
              color: Colors.text,
              fontFamily: FontFamily.body,
              fontSize: 16,
              opacity: disabled ? 0.5 : 1,
            },
            mono ? { fontFamily: Fonts.mono, letterSpacing: 1 } : null,
            // The dots must stop before the word, not run under it.
            revealable ? { paddingRight: REVEAL_WIDTH + Spacing.two } : null,
            // Web draws its own outline; our border already shows focus.
            { outlineStyle: 'none' } as object,
          ]}
          {...rest}
        />
        {/* Only once there is something to reveal. On an empty box the word is a control that
            does nothing, and on Log in it put a second blue right-aligned thing directly above
            "Forgot your password?" -- two links stacked, one of them dead. */}
        {revealable && !disabled && String(rest.value ?? '') !== '' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Hide what I typed' : 'Show what I typed'}
            onPress={() => setShown((was) => !was)}
            // Stretched to the full height of the box rather than given one, so the tap target
            // is the 44 points the box already is however the box grows.
            style={{
              position: 'absolute',
              right: Spacing.one,
              top: 0,
              bottom: 0,
              width: REVEAL_WIDTH,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <Body small color="link">
              {shown ? 'Hide' : 'Show'}
            </Body>
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Body small color="danger" accessibilityRole="alert">
          {error}
        </Body>
      ) : hint ? (
        <Body small color="textSecondary">
          {hint}
        </Body>
      ) : null}
    </View>
  );
}

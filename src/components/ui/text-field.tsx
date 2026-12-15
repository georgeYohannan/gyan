import { useState } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';

import { Colors, FontFamily, MinTouchTarget, Radius, Spacing } from '@/constants/theme';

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
};

/** A labeled text box with focus, disabled, and error looks. */
export function TextField({
  label,
  error,
  disabled,
  hideLabel,
  grow,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const borderColor = error ? Colors.dangerBorder : focused ? Colors.brand : Colors.glassBorder;

  return (
    <View style={{ gap: Spacing.one, ...(grow ? { flex: 1 } : null) }}>
      {hideLabel ? null : (
        <Body small color="textSecondary">
          {label}
        </Body>
      )}
      <TextInput
        accessibilityLabel={label}
        editable={!disabled}
        placeholderTextColor={Colors.textSecondary}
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
          // Web draws its own outline; our border already shows focus.
          { outlineStyle: 'none' } as object,
        ]}
        {...rest}
      />
      {error ? (
        <Body small color="danger" accessibilityRole="alert">
          {error}
        </Body>
      ) : null}
    </View>
  );
}

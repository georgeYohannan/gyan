import { Text, type TextProps } from 'react-native';

import { Colors, FontFamily, Fonts, Type, type ThemeColor } from '@/constants/theme';

export type BodyWeight = 'regular' | 'medium' | 'semibold';

type BodyProps = TextProps & {
  /** 'text' (default), 'textSecondary' (quieter), 'link' (light blue), 'danger'. */
  color?: Extract<ThemeColor, 'text' | 'textSecondary' | 'link' | 'danger' | 'success'>;
  small?: boolean;
  /**
   * How heavy the words are.
   *
   * This exists because `style={{ fontWeight: '600' }}` does NOT work here. In React Native
   * every weight is its own font family -- IBMPlexSans_400Regular and
   * IBMPlexSans_600SemiBold are two different fonts, not one font with a dial -- so asking a
   * Regular family for weight 600 gets you Regular. Eleven places in this app did that and
   * none of them was bold on a phone. The web hid it, because a browser will happily fake a
   * bold by smearing the Regular, which is why no screenshot ever showed the problem.
   */
  weight?: BodyWeight;
  /**
   * Draws the words in a monospaced face, with the letters spaced out.
   *
   * For a value that is READ OFF THE SCREEN AND TYPED SOMEWHERE ELSE -- an access code today.
   * A proportional face is the one that hides the characters people confuse, and even spacing
   * is what lets somebody check a code against a card a character at a time. It pairs with the
   * same prop on `TextField`, so a code looks the same where it is shown and where it is typed.
   *
   * It is a prop rather than a style passed in so that "this is a code" is said once, in one
   * place, rather than as a font name copied into every screen that shows one.
   */
  mono?: boolean;
};

const FAMILY: Record<BodyWeight, string> = {
  regular: FontFamily.body,
  medium: FontFamily.bodyMedium,
  semibold: FontFamily.bodySemiBold,
};

/** Body text in IBM Plex Sans. Never uses brand blue; links use light blue. */
export function Body({ color = 'text', small, weight = 'regular', mono, style, ...rest }: BodyProps) {
  const size = small ? Type.small : Type.body;
  return (
    <Text
      style={[
        {
          color: Colors[color],
          fontFamily: FAMILY[weight],
          fontSize: size,
          lineHeight: size * Type.bodyLineHeight,
        },
        mono ? { fontFamily: Fonts.mono, letterSpacing: 1 } : null,
        style,
      ]}
      {...rest}
    />
  );
}

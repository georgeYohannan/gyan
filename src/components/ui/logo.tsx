import { Image } from 'expo-image';
import { Text, View } from 'react-native';

import { Colors, FontFamily } from '@/constants/theme';

/**
 * Gyan's logo: the glowing G-with-a-nib mark, on its own or beside the name.
 *
 * TWO THINGS ARE DELIBERATE HERE.
 *
 * 1. The mark is a picture; the name is NOT. The word "gyan" stays live text in Schibsted
 *    Grotesk -- the same type the rest of the app uses. Baking the word into the image would
 *    make it blurry at small sizes, leave it out of screen readers, and let it drift from the
 *    type scale. The supplied lockup's own small print ("NOTETAKER APP") is low resolution and
 *    unevenly spaced, so it is not used in the app at all; it lives in
 *    `assets/brand/gyan-lockup.jpg` for marketing.
 *
 * 2. ON SCREEN THE APP USES `gyan-glyph.png`, NOT `gyan-mark.png`. The mark is the app-icon
 *    tile: the glyph inside a dark rounded square with a lit border. That square is right on a
 *    home screen and wrong here -- at the 28px the sidebar draws, the border and its padding
 *    eat most of the box and the glyph collapses into a blue smudge. The glyph file is the
 *    same artwork with the tile keyed out and cropped to the ink, so the whole 28px is mark.
 *    The tile version stays the app icon; see `__tests__/icon-assets-test.ts`.
 */
export function Logo({
  size = 28,
  withName = false,
  nameSize = 22,
}: {
  /** Width and height of the mark, in points. */
  size?: number;
  /** Show the word "gyan" beside the mark. */
  withName?: boolean;
  /** Type size for the name, when shown. */
  nameSize?: number;
}) {
  const mark = (
    <Image
      // Metro needs require() for local images.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      source={require('../../../assets/images/gyan-glyph.png')}
      // The alt text lives on the wrapper when the name is beside it, so a screen reader
      // reads "gyan" once rather than twice.
      alt={withName ? '' : 'Gyan'}
      accessibilityLabel={withName ? undefined : 'Gyan'}
      contentFit="contain"
      style={{ width: size, height: size }}
    />
  );

  if (!withName) return mark;

  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel="Gyan"
      style={{ flexDirection: 'row', alignItems: 'center', gap: Math.round(size * 0.36) }}>
      {mark}
      <Text style={{ fontFamily: FontFamily.heading, fontSize: nameSize, color: Colors.heading }}>
        gyan
      </Text>
    </View>
  );
}

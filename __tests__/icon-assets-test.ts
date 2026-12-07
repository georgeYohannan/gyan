import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

import appJson from '../app.json';

/**
 * Guards against the Expo starter's logo creeping back into Gyan's icons.
 *
 * This is worth a test because the failure is silent and embarrassing: the app builds, every
 * screen looks right, and the only place anybody sees the wrong brand is a phone home screen
 * or a browser tab -- which is exactly where nobody looks while developing. The whole project
 * shipped for weeks with Expo's blue chevron as its app icon for that reason.
 *
 * The check is by content, not by filename. A file called `icon.png` proves nothing; a file
 * whose bytes match `expo-logo.png` proves a lot.
 */

const root = join(__dirname, '..');
const images = join(root, 'assets', 'images');

function digest(relative: string) {
  return createHash('sha256').update(readFileSync(join(images, relative))).digest('hex');
}

/** Width and height out of a PNG's IHDR, which is always the first chunk. */
function pngSize(relative: string) {
  const buf = readFileSync(join(images, relative));
  expect(buf.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const EXPO_STARTER_ART = ['expo-logo.png', 'react-logo.png', 'expo-badge.png'];

const GYAN_ICONS = [
  'gyan-mark.png',
  'gyan-glyph.png',
  'icon.png',
  'favicon.png',
  'splash-icon.png',
  'android-icon-foreground.png',
  'android-icon-background.png',
  'android-icon-monochrome.png',
];

describe('App icons are Gyan, not Expo', () => {
  test.each(GYAN_ICONS)('%s does not match any Expo starter image', (icon) => {
    const mine = digest(icon);
    for (const starter of EXPO_STARTER_ART) {
      if (!existsSync(join(images, starter))) continue;
      expect(mine).not.toEqual(digest(starter));
    }
  });

  test.each(['gyan-mark.png', 'gyan-glyph.png'])('%s is square, so it is never stretched', (f) => {
    const { width, height } = pngSize(f);
    expect(width).toEqual(height);
  });

  test('the on-screen glyph has transparency, so it sits on any panel', () => {
    // Colour type 6 is RGBA. Without it the glyph carries a dark square everywhere it is drawn.
    const buf = readFileSync(join(images, 'gyan-glyph.png'));
    expect(buf.readUInt8(25)).toEqual(6);
  });

  test('the iOS app icon is the 1024px square Apple asks for', () => {
    expect(pngSize('icon.png')).toEqual({ width: 1024, height: 1024 });
  });

  test('every Android adaptive layer is there at a usable size', () => {
    expect(pngSize('android-icon-foreground.png').width).toBeGreaterThanOrEqual(432);
    expect(pngSize('android-icon-background.png').width).toBeGreaterThanOrEqual(432);
    expect(pngSize('android-icon-monochrome.png').width).toBeGreaterThanOrEqual(432);
  });

  test('the Android foreground has transparency, or the mask shows a square', () => {
    // Colour type 6 is RGBA. A launcher clips the foreground to a circle or a squircle, so an
    // opaque foreground would show its own corners inside that shape.
    const buf = readFileSync(join(images, 'android-icon-foreground.png'));
    expect(buf.readUInt8(25)).toEqual(6);
  });
});

describe('app.json points at the Gyan icons', () => {
  test('iOS no longer uses the Expo icon bundle', () => {
    expect(appJson.expo.ios.icon).toEqual('./assets/images/icon.png');
  });

  test('every icon path in the config exists on disk', () => {
    const paths = [
      appJson.expo.icon,
      appJson.expo.ios.icon,
      appJson.expo.web.favicon,
      appJson.expo.android.adaptiveIcon.foregroundImage,
      appJson.expo.android.adaptiveIcon.backgroundImage,
      appJson.expo.android.adaptiveIcon.monochromeImage,
    ];
    for (const p of paths) {
      expect(existsSync(join(root, p))).toBe(true);
    }
  });

  test('the Android icon background is the brand navy', () => {
    expect(appJson.expo.android.adaptiveIcon.backgroundColor).toEqual('#0B1220');
  });
});

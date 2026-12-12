import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('project setup', () => {
  test('NativeWind: Tailwind directives are in global.css', () => {
    const css = read('src/global.css');
    expect(css).toContain('@tailwind base');
    expect(css).toContain('@tailwind utilities');
  });

  test('NativeWind: config files are wired up', () => {
    expect(read('metro.config.js')).toContain('withNativeWind');
    expect(read('babel.config.js')).toContain('nativewind/babel');
    expect(read('tailwind.config.js')).toContain('nativewind/preset');
  });

  test('Reanimated is installed', () => {
    expect(() => require.resolve('react-native-reanimated')).not.toThrow();
  });

  test('app is dark only, with the navy splash color', () => {
    const expo = JSON.parse(read('app.json')).expo;
    expect(expo.userInterfaceStyle).toBe('dark');
    expect(JSON.stringify(expo.plugins)).toContain('"backgroundColor":"#0B1220"');
  });

  test('web uses the Metro bundler (needed by NativeWind)', () => {
    expect(JSON.parse(read('app.json')).expo.web.bundler).toBe('metro');
  });

  test('secret files are ignored by git', () => {
    const ignore = read('.gitignore');
    expect(ignore).toMatch(/^\.env$/m);
    expect(ignore).toMatch(/^\.env\.\*$/m);
  });
});

/**
 * THE BUILDERS' PLAN SWITCH IS NOT PART OF THE APP.
 *
 * This is proved here, against the source, rather than in the browser scripts. The browser
 * scripts run on whatever machine somebody is sitting at, and docs/testing/prompt-10.md
 * tells the founder to switch the builders' tools ON by hand -- so a browser test asserting
 * the switch is absent passes or fails depending on a file that is deliberately changed.
 * These checks cannot drift with anybody's settings.
 */
describe('the builders-only plan switch', () => {
  const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

  test('IT IS OFF UNLESS THE VALUE IS EXACTLY "1", so forgetting the setting hides it', () => {
    const source = read('src/lib/environment.ts');
    // Exactly '1' and nothing else. A loose check such as Boolean(value) or value !== '0'
    // would turn the switch on for 'false', '0 ', 'no' and every typo.
    expect(source).toContain("process.env.EXPO_PUBLIC_GYAN_TEST_TOOLS === '1'");
    expect(source).not.toMatch(/Boolean\(|!==\s*'0'|\.length\s*>\s*0|!!\s*process\.env/);
  });

  test('the switch is drawn in ONE place, and only behind that check', () => {
    const screen = read('src/app/(app)/settings/plan.tsx');
    // One panel, one gate. Two renders would mean one of them could lose its gate.
    expect(screen.match(/Switch plan, for testing/g)).toHaveLength(1);
    expect(screen).toContain('const testTools = testToolsOn();');
    expect(screen).toContain('{testTools ? (');
    // The gate comes before the panel, not somewhere after it.
    expect(screen.indexOf('{testTools ? (')).toBeLessThan(screen.indexOf('Switch plan, for testing'));
  });

  test('it says what it is, so nobody could take it for a real feature', () => {
    expect(read('src/app/(app)/settings/plan.tsx')).toContain('For builders only');
  });

  test('a fresh copy of the project has it switched off', () => {
    // .env.example is what somebody setting Gyan up copies. It must not hand them the
    // builders' tools by default.
    const example = read('.env.example');
    expect(example).not.toMatch(/^EXPO_PUBLIC_GYAN_TEST_TOOLS=1$/m);
  });

  test('and the database refuses it anyway, whatever the app shows', () => {
    // The real lock is not the setting: set_test_plan refuses anybody whose profiles.is_admin
    // is not true, a value no migration ever sets and the app can never change.
    const sql = fs
      .readdirSync(path.join(__dirname, '..', 'supabase', 'migrations'))
      .filter((f) => f.endsWith('.sql'))
      .map((f) => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', f), 'utf8'))
      .join('\n');
    const fn = sql.slice(sql.indexOf('create function public.set_test_plan'));
    expect(fn).toContain("raise exception 'not_admin'");
    expect(fn).toContain("raise exception 'not_a_test_plan'");
  });
});

/**
 * THE SETTINGS THAT MAKE RECORDING SURVIVE THE SCREEN LOCKING (prompt 17).
 *
 * WHY THESE ARE WORTH A TEST, when they are four lines in app.json nobody is likely to touch.
 * Because losing any of them is INVISIBLE. The app still builds, still installs, still records
 * perfectly while you are looking at it -- and stops the instant the phone is locked, which is
 * the one thing this feature exists to do and the one thing no test on this machine can check.
 * Somebody would find out on a real phone, in a real meeting, after the meeting.
 *
 * It is the same argument as the icon test from 2026-12-07: a failure whose only symptom is on a
 * device is exactly the failure to pin in a file.
 *
 * These read app.json rather than the config Expo resolves, because resolving it needs the
 * plugin to run. That the plugin really turns these into `UIBackgroundModes: ['audio']` and the
 * four Android permissions was checked with `npx expo config --type introspect`, which is also
 * how the absence of FOREGROUND_SERVICE_MEDIA_PLAYBACK below was confirmed.
 */
describe('recording with the screen locked', () => {
  const plugins = JSON.parse(read('app.json')).expo.plugins as unknown[];
  const audio = plugins.find(
    (p) => Array.isArray(p) && p[0] === 'expo-audio',
  ) as [string, Record<string, unknown>] | undefined;

  test('the expo-audio plugin is configured at all', () => {
    expect(audio).toBeDefined();
  });

  test('background recording is ON, which is what survives the lock screen', () => {
    expect(audio?.[1].enableBackgroundRecording).toBe(true);
  });

  /**
   * It defaults to TRUE, so leaving it out is not the same as turning it off. On it would add a
   * media-playback foreground service and its permission to Android, and the audio background
   * mode to iOS, for something Gyan does not do -- it plays no audio at all. Both stores ask
   * what each is for, and the only honest answer would be "nothing".
   */
  test('background PLAYBACK is explicitly off, because Gyan plays no audio', () => {
    expect(audio?.[1].enableBackgroundPlayback).toBe(false);
  });

  test('the microphone explanation says what it is for and when it starts', () => {
    const why = String(audio?.[1].microphonePermission ?? '');
    // This is the sentence iOS shows in its own box, and it is the only chance Gyan gets to
    // explain itself before somebody decides.
    expect(why).toMatch(/microphone/i);
    expect(why).toMatch(/transcript|summary/i);
    expect(why).toMatch(/only ever starts when you press Record/i);
    expect(why.length).toBeGreaterThan(60);
    // Apple rejects a purpose string that is vague, and a developer-shaped one is worse than
    // vague: it tells somebody about our code rather than about their recording.
    expect(why.toLowerCase()).not.toMatch(/expo|api|sdk|module/);
  });

  test('expo-asset is installed, which expo-audio needs outside Expo Go', () => {
    // expo-doctor: "Your app may crash outside of Expo Go without this dependency." Outside
    // Expo Go is precisely where this feature lives.
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.dependencies['expo-asset']).toBeDefined();
    expect(pkg.dependencies['expo-audio']).toBeDefined();
  });
});

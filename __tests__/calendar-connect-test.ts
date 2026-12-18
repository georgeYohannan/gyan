/**
 * Connecting a calendar opens Google or Microsoft, and on the web it does it IN THE PAGE.
 *
 * THE BUG THIS EXISTS FOR, reported by the founder on 2026-12-17: connecting a calendar opened a
 * second window, that window became the screen they were looking at, and the Gyan they started
 * from sat behind it -- so coming back from Google left two copies of the app and no sign that
 * anything had happened.
 *
 * It is the same fault Google SIGN-IN had and that prompt 19 fixed, in a different file that
 * never got the fix. `calendar-oauth` redirects the BROWSER back to `return_to`, so on the web a
 * second window is a second copy of the app rather than a sign-in flow.
 *
 * A PHONE STILL OPENS THE SYSTEM BROWSER, and must: Google and Microsoft both refuse to finish a
 * sign-in inside an app's own web view. Two different right answers, not one with an exception.
 */
import { Platform } from 'react-native';

import { connectCalendar, isCalendarSignIn } from '@/lib/calendar';

const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth?state=signed';

let mockAnswer: { data: unknown; error: unknown; response?: Response };
jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    functions: { invoke: async () => mockAnswer },
  }),
}));

const mockOpenBrowser = jest.fn(async () => undefined);
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...a: unknown[]) => mockOpenBrowser(...(a as [])),
}));

beforeEach(() => {
  mockAnswer = { data: { ok: true, url: GOOGLE }, error: null };
  mockOpenBrowser.mockClear();
});

describe('on the web', () => {
  const realPlatform = Platform.OS;
  let moved: string[];

  beforeEach(() => {
    moved = [];
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    Object.defineProperty(globalThis, 'window', {
      value: { location: { assign: (url: string) => moved.push(url) } },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: realPlatform, configurable: true });
    // @ts-expect-error putting the browser back as it was
    delete globalThis.window;
  });

  test('THE PAGE ITSELF GOES TO GOOGLE, and no second window is opened', async () => {
    const result = await connectCalendar('google');
    expect(result.ok).toBe(true);
    expect(moved).toEqual([GOOGLE]);
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  test('an address that is not a calendar sign-in moves nothing at all', async () => {
    mockAnswer = { data: { ok: true, url: 'https://example.com/anything' }, error: null };
    const result = await connectCalendar('google');
    expect(result.ok).toBe(false);
    expect(moved).toEqual([]);
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  test('a server that answered with no address moves nothing', async () => {
    mockAnswer = { data: { ok: false, message: 'no' }, error: null };
    const result = await connectCalendar('microsoft');
    expect(result.ok).toBe(false);
    expect(moved).toEqual([]);
  });
});

describe('on a phone', () => {
  test('it opens the system browser, which is what Google and Microsoft require', async () => {
    const result = await connectCalendar('google');
    expect(result.ok).toBe(true);
    expect(mockOpenBrowser).toHaveBeenCalledWith(GOOGLE);
  });
});

describe('which addresses count as a calendar sign-in', () => {
  test('the two hosts, and nothing that merely ends with them', () => {
    expect(isCalendarSignIn(GOOGLE)).toBe(true);
    expect(isCalendarSignIn('https://login.microsoftonline.com/common/oauth2/v2.0/authorize')).toBe(true);
    expect(isCalendarSignIn('https://accounts.google.com.example.net/o/oauth2')).toBe(false);
    expect(isCalendarSignIn('http://accounts.google.com/o/oauth2')).toBe(false);
  });
});

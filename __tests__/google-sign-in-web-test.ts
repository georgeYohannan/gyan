/**
 * The web half of signing in with Google, which had no test and was the half that was broken.
 *
 * WHY IT HAD NO TEST. Jest runs this project as **ios** and nothing else (checked, not assumed:
 * `Platform.OS` is 'ios' in every suite). So every assertion in
 * `__tests__/google-sign-in-test.ts` is about the phone, and the web path -- a different path,
 * written at the same time -- was never executed by anything until the founder pressed the
 * button. That is the whole lesson of this file.
 *
 * WHAT WAS BROKEN, on 2026-12-15, in two halves that hid each other:
 *
 * 1. `openAuthSessionAsync` on the web opens a POPUP, and the only thing that ever closes that
 *    popup is `maybeCompleteAuthSession()` running inside it and finding the address it landed
 *    on still matches the address it was sent to. It never did: the popup lands on
 *    `/#access_token=...`, a second copy of Gyan boots, sees no session and sends the page on
 *    to the log in screen -- and that is not the address it was sent to, so expo-web-browser
 *    refuses and leaves the window open. The founder saw a second Gyan window sitting on Log in.
 * 2. `detectSessionInUrl` was false on every platform. Right for a phone, which has no address
 *    bar for a session to arrive in. On the web it meant the tokens in that address were simply
 *    dropped, so nobody was ever signed in and pressing the button again did the same thing.
 *
 * Together they were a loop with no way out of it.
 */
import { Platform } from 'react-native';

import { signInWithGoogle } from '@/lib/google-sign-in';
import { createSupabaseClient } from '@/lib/supabase';

const mockSignInWithOAuth = jest.fn();
jest.mock('@/lib/supabase', () => ({
  ...jest.requireActual('@/lib/supabase'),
  getSupabase: () => ({
    auth: {
      signInWithOAuth: (...args: unknown[]) => mockSignInWithOAuth(...args),
      setSession: jest.fn(),
    },
  }),
}));

jest.mock('expo-linking', () => ({ createURL: () => 'http://localhost:8081/' }));

// `mock` prefix on purpose: Jest hoists the factory above this line and only lets it reach
// variables named that way.
const mockOpenAuthSession = jest.fn();
jest.mock('expo-web-browser', () => ({
  maybeCompleteAuthSession: jest.fn(),
  openAuthSessionAsync: (...args: unknown[]) => mockOpenAuthSession(...args),
}));

/** Jest runs as ios. Everything below is about what happens when it is not. */
function pretendPlatformIs(os: string) {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
}

const realOS = Platform.OS;

beforeEach(() => {
  mockSignInWithOAuth.mockReset().mockResolvedValue({ data: { url: 'https://accounts.google.com/x' } });
  mockOpenAuthSession.mockReset();
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://fake.supabase.co';
  process.env.EXPO_PUBLIC_SUPABASE_KEY = 'fake-key';
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ external: { google: true } }),
  }) as unknown as typeof fetch;
});

afterEach(() => {
  pretendPlatformIs(realOS);
});

describe('on the web', () => {
  test('NO SECOND WINDOW IS OPENED AT ALL', async () => {
    pretendPlatformIs('web');
    const result = await signInWithGoogle();

    // The fix for the founder's first report: there is no popup to close, because there is no
    // popup. The page itself goes to Google and comes back.
    expect(mockOpenAuthSession).not.toHaveBeenCalled();
    expect(result).toEqual({ leaving: true });
  });

  test('Supabase is allowed to move the page, which it is not on a phone', async () => {
    pretendPlatformIs('web');
    await signInWithGoogle();
    expect(mockSignInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'http://localhost:8081/', skipBrowserRedirect: false },
    });
  });

  test('a provider that is off still says so, and still opens nothing', async () => {
    pretendPlatformIs('web');
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ external: { google: false } }),
    });
    const result = await signInWithGoogle();
    expect(result.error).toMatch(/not switched on yet/);
    expect(mockSignInWithOAuth).not.toHaveBeenCalled();
  });
});

describe('on a phone', () => {
  test('the browser IS opened, and Supabase must not move anything', async () => {
    pretendPlatformIs('ios');
    mockOpenAuthSession.mockResolvedValue({ type: 'cancel' });
    await signInWithGoogle();

    expect(mockSignInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'http://localhost:8081/', skipBrowserRedirect: true },
    });
    expect(mockOpenAuthSession).toHaveBeenCalled();
  });
});

/**
 * THE OTHER HALF OF THE SAME BUG. A popup that closed would still have signed nobody in.
 */
describe('reading the session out of the address', () => {
  test('the web is told to, and a phone is told not to', () => {
    // There is no address bar on a phone, and `google-sign-in.ts` reads the tokens off the
    // redirect by hand there instead.
    for (const [os, expected] of [
      ['web', true],
      ['ios', false],
      ['android', false],
    ] as const) {
      pretendPlatformIs(os);
      const client = createSupabaseClient('https://fake.supabase.co', 'fake-key');
      // supabase-js keeps the setting on its auth client rather than handing it back, so this
      // reads the one thing that proves it: a client built for the web registers a listener
      // for the address, and the option is what decides that.
      expect(
        (client.auth as unknown as { detectSessionInUrl: boolean }).detectSessionInUrl,
      ).toBe(expected);
    }
  });
});

/**
 * Signing in with Google: the half that can be checked without Google.
 *
 * The round trip itself needs a real Google account and a real browser, and it is in
 * docs/testing/prompt-19.md for the founder to do. What CAN be pinned here is everything
 * either side of it: which address Gyan asks to be sent back to, what it does with what comes
 * back, and -- the one that matters most -- that closing the window is not treated as a fault.
 */
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { readReturn, redirectAddress, signInWithGoogle } from '@/lib/google-sign-in';

const mockSignInWithOAuth = jest.fn();
const mockSetSession = jest.fn();
jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: {
      signInWithOAuth: (...args: unknown[]) => mockSignInWithOAuth(...args),
      setSession: (...args: unknown[]) => mockSetSession(...args),
    },
  }),
}));

jest.mock('expo-linking', () => ({ createURL: () => 'gyan://' }));

jest.mock('expo-web-browser', () => ({
  maybeCompleteAuthSession: jest.fn(),
  openAuthSessionAsync: jest.fn(),
}));

const openAuthSession = WebBrowser.openAuthSessionAsync as jest.Mock;

/** Stands in for the public /auth/v1/settings endpoint, which says which providers are on. */
const fetchMock = jest.fn();

beforeEach(() => {
  mockSignInWithOAuth.mockReset().mockResolvedValue({ data: { url: 'https://accounts.google.com/x' } });
  mockSetSession.mockReset().mockResolvedValue({});
  openAuthSession.mockReset();
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://fake.supabase.co';
  process.env.EXPO_PUBLIC_SUPABASE_KEY = 'fake-key';
  fetchMock.mockReset().mockResolvedValue({
    ok: true,
    json: async () => ({ external: { google: true, email: true } }),
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('reading the address Google sent us back to', () => {
  test('tokens come out of the fragment, which is where Supabase puts them', () => {
    const back = readReturn('gyan://#access_token=abc123&refresh_token=def456&token_type=bearer');
    expect(back.accessToken).toBe('abc123');
    expect(back.refreshToken).toBe('def456');
    expect(back.error).toBeUndefined();
  });

  test('the same works on the web, where the address has a host and a path', () => {
    const back = readReturn('https://gyan.expo.app/#access_token=abc123&refresh_token=def456');
    expect(back.accessToken).toBe('abc123');
    expect(back.refreshToken).toBe('def456');
  });

  test('a refusal comes back in the query, and is read as words rather than a code', () => {
    const back = readReturn('gyan://?error=access_denied&error_description=The+person+said+no');
    // The description wins over the code: "access_denied" tells nobody anything.
    expect(back.error).toBe('The person said no');
    expect(back.accessToken).toBeUndefined();
  });

  test('a refusal with only a code still says something', () => {
    expect(readReturn('gyan://?error=server_error').error).toBe('server_error');
  });

  test('an address with neither is simply empty, not a crash', () => {
    const back = readReturn('gyan://');
    expect(back).toEqual({ accessToken: undefined, refreshToken: undefined, error: undefined });
  });
});

describe('the sign in itself', () => {
  test('asks to be sent back to the app, and opens the browser itself', async () => {
    openAuthSession.mockResolvedValue({
      type: 'success',
      url: 'gyan://#access_token=abc123&refresh_token=def456',
    });

    const result = await signInWithGoogle();

    expect(mockSignInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'gyan://', skipBrowserRedirect: true },
    });
    // skipBrowserRedirect is the whole reason the result ever arrives: without it the web
    // navigates the page away by itself and nothing is ever waited on.
    expect(openAuthSession).toHaveBeenCalledWith('https://accounts.google.com/x', 'gyan://');
    expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'abc123', refresh_token: 'def456' });
    expect(result).toEqual({});
  });

  test('CLOSING THE WINDOW IS NOT AN ERROR', async () => {
    // The one that matters. Somebody who changes their mind must not be shown a red line
    // saying something went wrong, because nothing did.
    for (const type of ['cancel', 'dismiss', 'locked']) {
      openAuthSession.mockResolvedValue({ type });
      const result = await signInWithGoogle();
      expect(result).toEqual({ cancelled: true });
      expect(mockSetSession).not.toHaveBeenCalled();
    }
  });

  test('coming back with no tokens says so in words a person can act on', async () => {
    openAuthSession.mockResolvedValue({ type: 'success', url: 'gyan://' });
    const result = await signInWithGoogle();
    expect(result.error).toBe('Google sent you back, but without a sign in. Try again, or use your email and password.');
    expect(mockSetSession).not.toHaveBeenCalled();
  });

  test('Google not being switched on yet blames the setup, not the person', async () => {
    // Supabase answers a provider it has no keys for with no url at all.
    mockSignInWithOAuth.mockResolvedValue({ data: { url: null } });
    const result = await signInWithGoogle();
    expect(result.error).toBe('Signing in with Google is not switched on yet. Use your email and password for now.');
  });

  /**
   * THE STATE THE APP SHIPS IN until somebody does the dashboard setup, so it is the first
   * thing anybody pressing this button will meet.
   */
  describe('before anybody has switched the provider on', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ external: { google: false, email: true } }),
      });
    });

    test('says so in a sentence, and never opens a window at all', async () => {
      const result = await signInWithGoogle();
      expect(result.error).toBe('Signing in with Google is not switched on yet. Use your email and password for now.');
      // The whole point. Left to itself, Supabase answers the authorize address with a 400
      // and a line of JSON rather than redirecting back, so the window would sit there
      // showing it and closing it would be read as "they changed their mind" -- which says
      // nothing at all to somebody whose first press of a new button did that.
      expect(openAuthSession).not.toHaveBeenCalled();
    });
  });

  describe('when the check itself cannot be made', () => {
    test('a flaky network does not stop a sign in that would have worked', async () => {
      fetchMock.mockRejectedValue(new Error('offline'));
      openAuthSession.mockResolvedValue({
        type: 'success',
        url: 'gyan://#access_token=abc123&refresh_token=def456',
      });
      const result = await signInWithGoogle();
      expect(openAuthSession).toHaveBeenCalled();
      expect(result).toEqual({});
    });

    test('and neither does an answer in a shape we do not recognise', async () => {
      fetchMock.mockResolvedValue({ ok: true, json: async () => ({ something: 'else' }) });
      openAuthSession.mockResolvedValue({
        type: 'success',
        url: 'gyan://#access_token=abc123&refresh_token=def456',
      });
      expect(await signInWithGoogle()).toEqual({});
    });
  });

  test('a refusal from Google is passed on rather than swallowed', async () => {
    openAuthSession.mockResolvedValue({
      type: 'success',
      url: 'gyan://?error=access_denied&error_description=No+network+here',
    });
    const result = await signInWithGoogle();
    // friendlyAuthError reads the words and recognises a connection problem.
    expect(result.error).toBeTruthy();
    expect(mockSetSession).not.toHaveBeenCalled();
  });

  test('nothing in here can throw', async () => {
    openAuthSession.mockRejectedValue(new Error('the browser fell over'));
    const result = await signInWithGoogle();
    expect(result.error).toBeTruthy();
  });

  test('the popup is closed as the app starts, not when the button is pressed', () => {
    // On the web the thing being closed is a second copy of Gyan loading at the redirect
    // address, so it has to happen at import time or the popup never goes away.
    expect(WebBrowser.maybeCompleteAuthSession).toHaveBeenCalled();
  });
});

/**
 * The address Google comes back to, which is the single commonest way this breaks -- and the
 * way it broke on both of the founder's phones on 2026-12-15.
 */
describe('the address Google comes back to', () => {
  test('it can never throw, because a builders screen prints it', () => {
    // `Linking.createURL` throws outright when it cannot reach the app manifest. Left to
    // itself that is a crash on whatever screen asked for it.
    // `import * as` and `jest.requireMock` hand back DIFFERENT objects, which is written up
    // in docs/decisions.md from 2026-12-11. The code reads this one, so the test writes to it.
    const spy = jest.spyOn(Linking, 'createURL').mockImplementation(() => {
      throw new Error('expo-linking needs access to the expo-constants manifest');
    });
    try {
      expect(redirectAddress()).toBe('');
    } finally {
      spy.mockRestore();
    }
  });

  test('with nowhere to come back to, Google is never opened', async () => {
    const spy = jest.spyOn(Linking, 'createURL').mockImplementation(() => {
      throw new Error('no manifest');
    });
    try {
      const result = await signInWithGoogle();
      expect(result.error).toMatch(/cannot work out where Google should send you back/);
      // Opening it could only ever end on a page that cannot load.
      expect(openAuthSession).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

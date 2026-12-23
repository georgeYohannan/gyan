/**
 * @jest-environment node
 */
/**
 * Signing in to Google Calendar and to Outlook.
 *
 * The one that matters most here is the SIGNED STATE. The redirect back from Google or Microsoft
 * is an ordinary browser navigation carrying no Supabase token, so the function that receives it
 * cannot ask Supabase who is calling. The only thing that says which person this sign-in belongs
 * to is `state`, coming back from the far end. If that could be edited, a crafted redirect could
 * attach somebody else's Google account to your Gyan account, or yours to theirs.
 *
 * So every way of breaking it is tried for real, with real keys, below.
 *
 * The other thing worth proving rather than reading is the SCOPES: the exact strings, read only,
 * and no wider than Gyan uses. Asking for one character more than needed is the thing Google's
 * review sends an app back for.
 */
import { createHmac } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

import { safeReturnPath } from '../supabase/functions/_shared/channels/oauth';

import {
  authorizeUrl,
  exchangeCode,
  isProvider,
  OAuthError,
  readState,
  SCOPES,
  signState,
  STATE_SECONDS,
  type StateClaims,
} from '../supabase/functions/_shared/calendar/oauth';

const SECRET = 'a-test-signing-secret-not-a-real-one';
const OTHER_SECRET = 'a-different-test-signing-secret';

const claims: StateClaims = {
  userId: '11111111-1111-4111-8111-111111111111',
  accountId: '22222222-2222-4222-8222-222222222222',
  provider: 'google',
  returnTo: '/settings/integrations',
};

describe('the permissions Gyan asks for', () => {
  test('Google: read only, events only, plus the address — and nothing else', () => {
    expect(SCOPES.google).toEqual([
      'https://www.googleapis.com/auth/calendar.events.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
    ]);
  });

  test('Microsoft: read only, plus what is needed to keep the connection alive', () => {
    expect(SCOPES.microsoft).toEqual([
      'offline_access',
      'openid',
      'email',
      'https://graph.microsoft.com/Calendars.Read',
    ]);
  });

  test('nothing Gyan asks for can write to, move or delete anything in a calendar', () => {
    const everything = [...SCOPES.google, ...SCOPES.microsoft].join(' ');
    // The wider Google scopes, each one rejected on purpose and named here so that widening is a
    // deliberate act with a failing test in front of it.
    expect(everything).not.toContain('auth/calendar.events ');
    expect(everything).not.toContain('auth/calendar.readonly');
    expect(everything).not.toMatch(/auth\/calendar$/m);
    expect(everything).not.toContain('Calendars.ReadWrite');
    expect(everything).not.toContain('Calendars.Read.Shared');
    expect(everything).not.toContain('Mail.');
    expect(everything).not.toContain('User.Read.All');
    expect(everything).not.toContain('Directory.');
  });
});

describe('where the person is sent to say yes', () => {
  test('Google, with the two parameters without which there is no lasting connection', async () => {
    const state = await signState(claims, SECRET);
    const url = new URL(
      authorizeUrl({
        provider: 'google',
        clientId: 'client-id.apps.googleusercontent.com',
        redirectUri: 'https://example.supabase.co/functions/v1/calendar-oauth',
        state,
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe(SCOPES.google.join(' '));
    expect(url.searchParams.get('state')).toBe(state);
    // Without offline there is no refresh token at all...
    expect(url.searchParams.get('access_type')).toBe('offline');
    // ...and without consent Google stops issuing one on the second and later sign-ins, so
    // reconnecting would appear to work and then schedule nothing.
    expect(url.searchParams.get('prompt')).toBe('consent');
  });

  test('Microsoft, at the address that takes a work account or a personal one', async () => {
    const url = new URL(
      authorizeUrl({
        provider: 'microsoft',
        clientId: 'a-client-id',
        redirectUri: 'https://example.supabase.co/functions/v1/calendar-oauth',
        state: await signState({ ...claims, provider: 'microsoft' }, SECRET),
      }),
    );
    expect(url.origin + url.pathname).toBe(
      'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    );
    expect(url.searchParams.get('scope')).toBe(SCOPES.microsoft.join(' '));
    // access_type is a Google parameter and means nothing to Microsoft.
    expect(url.searchParams.get('access_type')).toBeNull();
  });
});

describe('the signed state, tried every way it could be broken', () => {
  test('what goes in comes out', async () => {
    const state = await signState(claims, SECRET);
    await expect(readState(state, SECRET)).resolves.toEqual(claims);
  });

  test('it survives being a query parameter without any further escaping', async () => {
    const state = await signState(claims, SECRET);
    expect(state).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(encodeURIComponent(state)).toBe(state);
  });

  test('a changed claim is refused, even though anybody can read it', async () => {
    const state = await signState(claims, SECRET);
    const [body, signature] = state.split('.');
    const read = JSON.parse(Buffer.from(body, 'base64url').toString());
    expect(read.u).toBe(claims.userId); // readable, as designed

    // Point it at somebody else's account and keep the signature.
    read.u = '33333333-3333-4333-8333-333333333333';
    const forged = `${Buffer.from(JSON.stringify(read)).toString('base64url')}.${signature}`;
    await expect(readState(forged, SECRET)).resolves.toBeNull();
  });

  test('a signature from a different secret is refused', async () => {
    const state = await signState(claims, OTHER_SECRET);
    await expect(readState(state, SECRET)).resolves.toBeNull();
  });

  test('one changed character anywhere in the signature is refused', async () => {
    const state = await signState(claims, SECRET);
    const dot = state.lastIndexOf('.');
    for (let i = dot + 1; i < state.length; i += 7) {
      const swapped = state[i] === 'a' ? 'b' : 'a';
      const broken = state.slice(0, i) + swapped + state.slice(i + 1);
      await expect(readState(broken, SECRET)).resolves.toBeNull();
    }
  });

  test('an expired state is refused, and the window is ten minutes', async () => {
    const made = new Date('2026-12-03T10:00:00Z');
    const state = await signState(claims, SECRET, made);
    expect(STATE_SECONDS).toBe(600);

    const justInside = new Date(made.getTime() + (STATE_SECONDS - 1) * 1000);
    await expect(readState(state, SECRET, justInside)).resolves.toEqual(claims);

    const justOutside = new Date(made.getTime() + (STATE_SECONDS + 2) * 1000);
    await expect(readState(state, SECRET, justOutside)).resolves.toBeNull();
  });

  test('nonsense of every shape is refused rather than throwing', async () => {
    for (const bad of [
      '',
      'no-dot-at-all',
      '.',
      'a.b',
      'not-base64!!.not-base64!!',
      // Valid base64 of something that is not the right shape, correctly signed would still fail
      // the shape check; here it is not even signed.
      `${Buffer.from('[]').toString('base64url')}.x`,
      `${Buffer.from('{}').toString('base64url')}.x`,
      'x'.repeat(5000),
    ]) {
      await expect(readState(bad, SECRET)).resolves.toBeNull();
    }
  });

  test('a correctly signed state with a missing or unknown field is still refused', async () => {
    // The signature proving it came from us is not the same as it being usable.
    const sign = async (payload: unknown) => {
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      // Borrow the real signer by signing a throwaway and swapping the body would not work, so
      // this goes the long way round: sign a real state, then confirm these shapes are refused
      // even when their signature is genuine for THEIR OWN body.
      const mac = createHmac('sha256', SECRET)
        .update(body)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      return `${body}.${mac}`;
    };
    const future = Math.floor(Date.now() / 1000) + 600;
    for (const payload of [
      { a: 'acc', p: 'google', r: '/x', x: future }, // no user
      { u: 'usr', p: 'google', r: '/x', x: future }, // no account
      { u: 'usr', a: 'acc', p: 'yahoo', r: '/x', x: future }, // a service Gyan does not support
      { u: 'usr', a: 'acc', p: 'google', x: future }, // no return address
      { u: 'usr', a: 'acc', p: 'google', r: '/x' }, // no expiry at all
      { u: 'usr', a: 'acc', p: 'google', r: '/x', x: 'soon' }, // an expiry that is not a number
    ]) {
      await expect(readState(await sign(payload), SECRET)).resolves.toBeNull();
    }
    // And the control: the same machinery, with a good payload, is accepted.
    await expect(
      readState(await sign({ u: 'usr', a: 'acc', p: 'google', r: '/x', x: future }), SECRET),
    ).resolves.toEqual({ userId: 'usr', accountId: 'acc', provider: 'google', returnTo: '/x' });
  });

  test('isProvider only knows the two Gyan supports', () => {
    expect(isProvider('google')).toBe(true);
    expect(isProvider('microsoft')).toBe(true);
    for (const bad of ['Google', 'outlook', 'apple', '', null, undefined, 1, {}]) {
      expect(isProvider(bad)).toBe(false);
    }
  });
});

describe('swapping the code for a connection', () => {
  function fakeFetch(answers: { ok?: boolean; status?: number; body?: unknown }[]) {
    const calls: { url: string; init?: RequestInit }[] = [];
    let at = 0;
    const go = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      const answer = answers[Math.min(at++, answers.length - 1)] ?? {};
      return {
        ok: answer.ok ?? true,
        status: answer.status ?? 200,
        json: async () => answer.body ?? {},
        text: async () => JSON.stringify(answer.body ?? {}),
      } as Response;
    }) as unknown as typeof fetch;
    return { go, calls };
  }

  const options = {
    provider: 'google' as const,
    code: 'a-one-time-code',
    clientId: 'client-id',
    clientSecret: 'client-secret',
    redirectUri: 'https://example.supabase.co/functions/v1/calendar-oauth',
  };

  test('posts the code form-encoded, then reads which mailbox it was', async () => {
    const { go, calls } = fakeFetch([
      { body: { refresh_token: 'a-refresh-token', access_token: 'an-access-token' } },
      { body: { email: 'Sam@Example.com' } },
    ]);
    const got = await exchangeCode({ ...options, fetcher: go });

    expect(calls[0].url).toBe('https://oauth2.googleapis.com/token');
    expect((calls[0].init?.headers as Record<string, string>)['Content-Type']).toBe(
      'application/x-www-form-urlencoded',
    );
    const sent = new URLSearchParams(String(calls[0].init?.body));
    expect(sent.get('grant_type')).toBe('authorization_code');
    expect(sent.get('code')).toBe('a-one-time-code');
    expect(sent.get('redirect_uri')).toBe(options.redirectUri);

    expect(calls[1].url).toBe('https://www.googleapis.com/oauth2/v3/userinfo');
    expect((calls[1].init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer an-access-token',
    );

    expect(got.refreshToken).toBe('a-refresh-token');
    // Lowercased, because every comparison later is on the address.
    expect(got.email).toBe('sam@example.com');
  });

  test('Microsoft is read from its own address, and falls back to the username claim', async () => {
    const { go, calls } = fakeFetch([
      { body: { refresh_token: 'r', access_token: 'a' } },
      { body: { preferred_username: 'Sam@Contoso.com' } },
    ]);
    const got = await exchangeCode({ ...options, provider: 'microsoft', fetcher: go });
    expect(calls[0].url).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/token');
    expect(calls[1].url).toBe('https://graph.microsoft.com/oidc/userinfo');
    expect(got.email).toBe('sam@contoso.com');
  });

  test('NO refresh token is its own failure, because "connected but records nothing" is worse', async () => {
    const { go } = fakeFetch([{ body: { access_token: 'a' } }]);
    await expect(exchangeCode({ ...options, fetcher: go })).rejects.toThrow(
      /lasting connection/,
    );
  });

  test('a refusal and an unreadable address each say so plainly', async () => {
    const refused = fakeFetch([{ ok: false, status: 400, body: { error: 'invalid_grant' } }]);
    await expect(exchangeCode({ ...options, fetcher: refused.go })).rejects.toBeInstanceOf(
      OAuthError,
    );

    const noEmail = fakeFetch([{ body: { refresh_token: 'r', access_token: 'a' } }, { body: {} }]);
    await expect(exchangeCode({ ...options, fetcher: noEmail.go })).rejects.toThrow(
      /which calendar account/,
    );
  });

  test('the token, the code and the service’s own words are never written to the log', async () => {
    // A function log is readable by anybody with dashboard access, and a refresh token is a
    // standing key to somebody's calendar. The bot service's own sample app prints the lot.
    const said: string[] = [];
    const spy = jest.spyOn(console, 'error').mockImplementation((...args) => {
      said.push(args.map(String).join(' '));
    });
    try {
      const { go } = fakeFetch([
        { ok: false, status: 400, body: { error: 'invalid_grant', error_description: 'bad code' } },
      ]);
      await expect(exchangeCode({ ...options, fetcher: go })).rejects.toBeInstanceOf(OAuthError);
      const all = said.join('\n');
      expect(all).toContain('HTTP 400');
      expect(all).not.toContain('a-one-time-code');
      expect(all).not.toContain('client-secret');
      expect(all).not.toContain('invalid_grant');
      expect(all).not.toContain('bad code');
    } finally {
      spy.mockRestore();
    }
  });

  test('a refresh token is never returned anywhere it could be stored by accident', async () => {
    // The shape is the guard: two fields, and the caller has to use the token in the same breath.
    const { go } = fakeFetch([
      { body: { refresh_token: 'r', access_token: 'a' } },
      { body: { email: 'a@b.com' } },
    ]);
    const got = await exchangeCode({ ...options, fetcher: go });
    expect(Object.keys(got).sort()).toEqual(['email', 'refreshToken']);
  });
});

/**
 * THE WAY BACK FROM GOOGLE AND MICROSOFT, tested as the JOIN rather than as either half.
 *
 * Added 2026-12-22. The second audit found that the two OAuth callbacks defend the return address
 * differently: `channels-oauth` checks the path at the moment it uses it, while this one relied on
 * `calendar` restricting it to a two-entry allow-list at the moment it signed it. Both were closed.
 * Neither had both halves.
 *
 * It was fixed anyway because of what happened to the channels pair on 22 December: `channels`
 * signed a whole address while `channels-oauth` put the site address in front of whatever came
 * out, and each half was defensible on its own, which is precisely why nothing caught them
 * together. These tests describe the join, so the same shape cannot come back here.
 */
describe('the way back from a calendar', () => {
  // What calendar-oauth now does, in one line, so the two ends are exercised TOGETHER.
  const land = (appUrl: string, returnTo: string, outcome: string): string => {
    const base = appUrl.replace(/\/+$/, '');
    const safe = safeReturnPath(returnTo);
    const sep = safe.includes('?') ? '&' : '?';
    return `${base}${safe}${sep}calendar=${encodeURIComponent(outcome)}`;
  };

  const APP = 'https://gyan.expo.app';

  test('a finished connection lands on a real page of gyan', () => {
    expect(land(APP, '/settings/integrations', 'connected')).toBe(
      'https://gyan.expo.app/settings/integrations?calendar=connected',
    );
    expect(land(APP, '/upcoming', 'connected')).toBe(
      'https://gyan.expo.app/upcoming?calendar=connected',
    );
  });

  test('the site address cannot get in twice, even if a whole address were ever signed in', () => {
    const landed = land(APP, `${APP}/upcoming`, 'connected');
    expect(landed).not.toContain('apphttps');
    expect(new URL(landed).hostname).toBe('gyan.expo.app');
  });

  test('and it cannot be turned into a way OUT of gyan', () => {
    // A redirect reached by pressing Allow is the one moment somebody has been taught to expect
    // to be sent onwards, which is what makes an open redirect worth more here than elsewhere.
    for (const hostile of [
      '//evil.test/steal',
      'https://evil.test/steal',
      'http://evil.test',
      '/\\evil.test',
      'upcoming',
      '',
    ]) {
      expect(new URL(land(APP, hostile, 'connected')).hostname).toBe('gyan.expo.app');
    }
  });

  test('every outcome word still arrives, so the screen can still say what happened', () => {
    for (const outcome of ['connected', 'cancelled', 'failed', 'not_set_up']) {
      const landed = land(APP, '/settings/integrations', outcome);
      expect(new URL(landed).searchParams.get('calendar')).toBe(outcome);
    }
  });

  /**
   * And the function really does call it. The join above is a model of what calendar-oauth does;
   * this is what stops the model and the code drifting apart -- the same reason prompt 20 checks
   * `src/lib/download.ts` by reading it as text rather than by running it.
   */
  test('calendar-oauth really checks the path, rather than this test checking a copy of it', () => {
    const source = readFileSync(
      join(__dirname, '..', 'supabase', 'functions', 'calendar-oauth', 'index.ts'),
      'utf8',
    );
    expect(source).toContain('safeReturnPath');
    // Used on the way into the Location header, not merely imported and forgotten.
    expect(source).toMatch(/const safe = safeReturnPath\(path\)/);
    expect(source).toMatch(/Location: `\$\{base\}\$\{safe\}/);
  });
});

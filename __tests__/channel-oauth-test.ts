/**
 * SLACK'S INSTALL FLOW, and every way of breaking it, tried for real.
 *
 * WHY THIS FILE IS LONG. `channels-oauth` runs with verify_jwt = false, because the redirect
 * from Slack is an ordinary browser navigation carrying no Supabase token. So the function
 * cannot ask Supabase who is calling, and the ONLY thing saying whose Gyan account an install
 * belongs to is the signed `state` coming back from the far end.
 *
 * If that signature could be forged, a crafted redirect could attach a stranger's channel to
 * your account -- which means YOUR meeting summaries posting into a room you have never seen.
 * That is the worst outcome anywhere in this feature. So the forging is done here with real
 * keys rather than reasoned about in a comment.
 */
import {
  KNOWN_SLACK_ERRORS,
  SLACK_SCOPE,
  SlackOAuthError,
  STATE_SECONDS,
  exchangeSlackCode,
  DEFAULT_RETURN,
  readState,
  redirectUriProblem,
  safeReturnPath,
  signState,
  slackAuthorizeUrl,
  slackErrorCode,
} from '../supabase/functions/_shared/channels/oauth';

const SECRET = 'a-server-secret-nobody-outside-gyan-has';
const CLAIMS = {
  userId: '11111111-2222-4333-8444-555555555555',
  accountId: 'aaaaaaaa-2222-4333-8444-555555555555',
  returnTo: 'https://gyan.expo.app/settings/integrations',
};

describe('the signed state', () => {
  test('a state Gyan made is read back exactly', async () => {
    const state = await signState(CLAIMS, SECRET);
    await expect(readState(state, SECRET)).resolves.toEqual(CLAIMS);
  });

  test('ANOTHER SECRET CANNOT READ IT -- the whole claim this rests on', async () => {
    const state = await signState(CLAIMS, SECRET);
    await expect(readState(state, 'a-different-secret')).resolves.toBeNull();
  });

  test('changing the account it belongs to breaks the signature', async () => {
    // This IS the attack: point somebody else's install at my account.
    const state = await signState(CLAIMS, SECRET);
    const [body, signature] = state.split('.');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    claims.a = 'cccccccc-2222-4333-8444-555555555555';
    const forged = `${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${signature}`;
    await expect(readState(forged, SECRET)).resolves.toBeNull();
  });

  test('changing where it sends the browser breaks the signature', async () => {
    // `returnTo` is signed INTO the state rather than carried separately, so nobody can bend the
    // end of the journey into an open redirect.
    const state = await signState(CLAIMS, SECRET);
    const [body, signature] = state.split('.');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    claims.r = 'https://evil.example/collect';
    const forged = `${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${signature}`;
    await expect(readState(forged, SECRET)).resolves.toBeNull();
  });

  test.each([
    ['nothing at all', ''],
    ['no dot', 'justsomething'],
    ['an empty body', '.abc'],
    ['an empty signature', 'abc.'],
    ['a signature from thin air', 'eyJhIjoxfQ.notasignature'],
    ['base64 that is not JSON', `${Buffer.from('not json').toString('base64url')}.x`],
    ['a very long string', `${'a'.repeat(5000)}.b`],
  ])('%s is refused', async (_why, state) => {
    await expect(readState(state, SECRET)).resolves.toBeNull();
  });

  test('a state with a missing field is refused even when the signature is good', async () => {
    // Signed by us, so the signature really does verify -- and the shape is still wrong.
    const claims = { u: CLAIMS.userId, x: Math.floor(Date.now() / 1000) + 600 };
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const real = await signState(CLAIMS, SECRET);
    const goodSignatureOverWrongBody = `${body}.${real.split('.')[1]}`;
    await expect(readState(goodSignatureOverWrongBody, SECRET)).resolves.toBeNull();
  });

  test('an expired state is refused', async () => {
    const made = new Date('2027-01-05T10:00:00Z');
    const state = await signState(CLAIMS, SECRET, made);
    const justInTime = new Date(made.getTime() + (STATE_SECONDS - 1) * 1000);
    const tooLate = new Date(made.getTime() + (STATE_SECONDS + 1) * 1000);
    await expect(readState(state, SECRET, justInTime)).resolves.toEqual(CLAIMS);
    await expect(readState(state, SECRET, tooLate)).resolves.toBeNull();
  });

  test('a state survives being a query parameter untouched', async () => {
    // base64url rather than base64, so nothing has to escape it on the way out and back.
    const state = await signState(CLAIMS, SECRET);
    expect(state).toMatch(/^[A-Za-z0-9_.-]+$/);
    expect(new URL(`https://x.example/?state=${state}`).searchParams.get('state')).toBe(state);
  });
});

describe('where Gyan sends somebody to say yes', () => {
  test('it asks for one scope, and that scope is write-only', async () => {
    const url = new URL(
      slackAuthorizeUrl({ clientId: 'C1', redirectUri: 'https://x.example/cb', state: 'S' }),
    );
    expect(url.origin + url.pathname).toBe('https://slack.com/oauth/v2/authorize');
    expect(url.searchParams.get('scope')).toBe('incoming-webhook');
    expect(SLACK_SCOPE).toBe('incoming-webhook');
  });

  test('it asks for NO user scope, so nothing ever acts as the person who installed it', () => {
    const url = new URL(
      slackAuthorizeUrl({ clientId: 'C1', redirectUri: 'https://x.example/cb', state: 'S' }),
    );
    expect(url.searchParams.get('user_scope')).toBeNull();
  });

  test('it asks for nothing that could read a message or list a channel', () => {
    const scope = new URL(
      slackAuthorizeUrl({ clientId: 'C1', redirectUri: 'https://x.example/cb', state: 'S' }),
    ).searchParams.get('scope');
    // Named one by one so widening this is a deliberate act with a failing test in front of it,
    // the same way __tests__/calendar-oauth-test.ts names every rejected calendar scope.
    for (const tooMuch of [
      'channels:read',
      'channels:history',
      'groups:read',
      'users:read',
      'chat:write',
      'files:read',
      'im:history',
    ]) {
      expect(scope).not.toContain(tooMuch);
    }
  });
});

describe('swapping the code for a webhook', () => {
  const ok = {
    ok: true,
    team: { id: 'T1', name: 'Acme' },
    incoming_webhook: {
      channel: '#general',
      channel_id: 'C05002EAE',
      url: 'https://hooks.slack.com/services/T0/B0/abc',
    },
  };

  function fetcher(body: unknown, status = 200) {
    return async () => new Response(JSON.stringify(body), { status });
  }

  const args = {
    code: 'the-code',
    clientId: 'C1',
    clientSecret: 'S1',
    redirectUri: 'https://x.example/cb',
  };

  test('a good answer gives the webhook, the channel and the workspace name', async () => {
    await expect(exchangeSlackCode({ ...args, fetcher: fetcher(ok) })).resolves.toEqual({
      webhookUrl: 'https://hooks.slack.com/services/T0/B0/abc',
      channel: '#general',
      teamName: 'Acme',
    });
  });

  test('SLACK ANSWERING 200 WITH ok:false IS A REFUSAL, not a success', async () => {
    // Slack's Web API puts the verdict in the body, not the status. Checking `res.ok` alone
    // reads every refusal as a success and then falls over somewhere less obvious.
    await expect(
      exchangeSlackCode({ ...args, fetcher: fetcher({ ok: false, error: 'invalid_code' }, 200) }),
    ).rejects.toThrow('invalid_code');
  });

  test('a success with no webhook in it is named plainly, not left to crash later', async () => {
    // This is what a dropped `incoming-webhook` scope looks like from here.
    await expect(
      exchangeSlackCode({ ...args, fetcher: fetcher({ ok: true, team: { name: 'Acme' } }) }),
    ).rejects.toThrow('no webhook in the answer');
  });

  test('a body that is not JSON at all is a refusal rather than a crash', async () => {
    const fetcherRaw = async () => new Response('<html>down for maintenance</html>', { status: 200 });
    await expect(exchangeSlackCode({ ...args, fetcher: fetcherRaw })).rejects.toThrow(SlackOAuthError);
  });

  test('Slack being unreachable is a refusal, not an unhandled throw', async () => {
    const boom = async () => {
      throw new Error('network');
    };
    await expect(exchangeSlackCode({ ...args, fetcher: boom })).rejects.toThrow('slack unreachable');
  });

  test('THE CLIENT SECRET IS NEVER IN AN ERROR MESSAGE', async () => {
    // It would go straight into a function log, which anybody with dashboard access can read.
    const seen: string[] = [];
    const nosy = async (_url: string, init?: RequestInit) => {
      seen.push(String(init?.body ?? ''));
      return new Response(JSON.stringify({ ok: false, error: 'bad_client_secret' }), { status: 200 });
    };
    const failure = await exchangeSlackCode({ ...args, fetcher: nosy }).catch((e: Error) => e);
    expect((failure as Error).message).not.toContain('S1');
    // It IS in the request, which is where it belongs.
    expect(seen[0]).toContain('client_secret=S1');
  });

  test('the code is sent form-encoded, which is what Slack accepts', async () => {
    let contentType = '';
    const watch = async (_url: string, init?: RequestInit) => {
      contentType = String((init?.headers as Record<string, string>)['Content-Type']);
      return new Response(JSON.stringify(ok), { status: 200 });
    };
    await exchangeSlackCode({ ...args, fetcher: watch });
    expect(contentType).toBe('application/x-www-form-urlencoded');
  });
});

describe('what reaches a Supabase log', () => {
  test('a Slack error code is ALWAYS from Gyan’s own list, never Slack’s text', async () => {
    // This test is what lets `__tests__/server-logging-test.ts` allow `e.code` into a log line
    // at all. A Supabase function log is readable by anybody with dashboard access, so "whatever
    // the far end sent" must never reach one. Widen KNOWN_SLACK_ERRORS and this still holds;
    // start passing the raw field through and it does not.
    for (const known of KNOWN_SLACK_ERRORS) expect(slackErrorCode(known)).toBe(known);
    for (const made of [
      'something_slack_invented_last_tuesday',
      '<script>alert(1)</script>',
      'user@example.com',
      'xoxb-1234567890-abcdef',
      '',
      null,
      undefined,
      { error: 'nested' },
      123,
    ]) {
      expect(slackErrorCode(made)).toBe('unknown');
    }
  });

  test('the error carried to a screen and the code carried to a log are different things', async () => {
    const fetcher = async () =>
      new Response(JSON.stringify({ ok: false, error: 'some_new_slack_wording' }), { status: 200 });
    const failure = (await exchangeSlackCode({
      code: 'c',
      clientId: 'C1',
      clientSecret: 'S1',
      redirectUri: 'https://x.example/cb',
      fetcher,
    }).catch((e) => e)) as SlackOAuthError;

    expect(failure.message).toBe('some_new_slack_wording');
    expect(failure.code).toBe('unknown');
  });
});

/**
 * THE ADDRESS SLACK IS SENT BACK TO, checked before anybody leaves gyan.
 *
 * On 22 December the live setting read `https://https://<project>.supabase.co/...` -- the scheme
 * typed twice, because the checklist's template already carried one and the address pasted over
 * it carried another. Gyan passed it through untouched, so the first and only sign of trouble
 * was Slack's own error page, talking about a `redirect_uri` that did not match.
 */
describe('a redirect address that is not an address', () => {
  const GOOD = 'https://ofnspnobzesxmyqjxzad.supabase.co/functions/v1/channels-oauth';

  test('the real address is accepted', () => {
    expect(redirectUriProblem(GOOD)).toBeNull();
  });

  test('THE DOUBLED SCHEME IS CAUGHT, and the message quotes what is actually set', () => {
    const problem = redirectUriProblem(`https://${GOOD}`);
    expect(problem).not.toBeNull();
    // Naming the fault is not enough on its own: somebody has to see WHICH value is wrong,
    // because the setting cannot be read back out of Supabase once it is set.
    expect(problem).toContain('https://https://');
  });

  test('every other way of getting it wrong is refused too', () => {
    for (const bad of [
      '',
      'not-an-address',
      'ofnspnobzesxmyqjxzad.supabase.co/functions/v1/channels-oauth', // no scheme
      'http://ofnspnobzesxmyqjxzad.supabase.co/functions/v1/channels-oauth', // not https
      'https://localhost/functions/v1/channels-oauth', // a host with no dot
      'https://https://anything',
    ]) {
      expect(redirectUriProblem(bad)).not.toBeNull();
    }
  });

  test('a good address still builds the authorize URL unchanged', () => {
    const url = new URL(slackAuthorizeUrl({ clientId: 'C1', redirectUri: GOOD, state: 's' }));
    // Character for character. A "helpful" repair here would send Slack a DIFFERENT address
    // from the one its own settings were given, and fail for a reason nobody could see.
    expect(url.searchParams.get('redirect_uri')).toBe(GOOD);
  });
});

/**
 * WHERE THE BROWSER LANDS AFTER PRESSING ALLOW.
 *
 * The live fault on 22 December: `channels/index.ts` signed a WHOLE ADDRESS into the state, and
 * `channels-oauth` puts GYAN_APP_URL in front of whatever comes back out. So the site's address
 * went in twice -- `https://gyan.expo.apphttps://gyan.expo.app/settings/integrations` -- and
 * Chrome said it could not find a host called `gyan.expo.apphttps`.
 *
 * The cruel part was the timing. The install had already SUCCEEDED by then: the channel was
 * connected, the webhook was encrypted and stored, and the only thing the person saw was a
 * browser error. Pressing Allow again just did it all over.
 *
 * So this describes the join itself, not either half of it. Both halves were defensible alone.
 */
describe('the way back from Slack', () => {
  // What channels-oauth does, in one line, so the two ends are tested TOGETHER.
  const land = (appUrl: string, returnTo: string, outcome: string): string => {
    const base = appUrl.replace(/\/+$/, '');
    const safe = safeReturnPath(returnTo);
    const sep = safe.includes('?') ? '&' : '?';
    return `${base}${safe}${sep}channel=${encodeURIComponent(outcome)}`;
  };

  const APP = 'https://gyan.expo.app';

  test('a finished install lands on a real page of gyan', () => {
    const landed = land(APP, DEFAULT_RETURN, 'connected');
    expect(landed).toBe('https://gyan.expo.app/settings/integrations?channel=connected');
    // The thing Chrome actually choked on, asserted as the host rather than as a substring.
    expect(new URL(landed).hostname).toBe('gyan.expo.app');
  });

  test('THE SITE ADDRESS CANNOT GET IN TWICE, even if a whole address is signed in', () => {
    const landed = land(APP, `${APP}/settings/integrations`, 'connected');
    expect(landed).not.toContain('apphttps');
    expect(new URL(landed).hostname).toBe('gyan.expo.app');
    expect(new URL(landed).pathname).toBe('/settings/integrations');
  });

  test('and it cannot be turned into a way out of gyan', () => {
    for (const hostile of [
      '//evil.test/steal',
      'https://evil.test/steal',
      'http://evil.test',
      '/\\evil.test',
      'settings/integrations',
      '',
    ]) {
      const landed = land(APP, hostile, 'connected');
      expect(new URL(landed).hostname).toBe('gyan.expo.app');
    }
  });

  test('a trailing slash on the site address does not double up', () => {
    expect(land('https://gyan.expo.app/', DEFAULT_RETURN, 'cancelled')).toBe(
      'https://gyan.expo.app/settings/integrations?channel=cancelled',
    );
  });

  test('an outcome with a space in it is carried safely', () => {
    const landed = land(APP, DEFAULT_RETURN, 'not connected');
    expect(new URL(landed).searchParams.get('channel')).toBe('not connected');
  });
});

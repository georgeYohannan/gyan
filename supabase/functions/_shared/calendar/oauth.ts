// Signing in to Google Calendar and to Outlook.
//
// THIS IS NOT ABOUT THE BOT SERVICE. Google and Microsoft are the calendar owners; the bot service
// is handed the result. So nothing here names a bot vendor and nothing here belongs in recall.ts.
//
// Written from Google's and Microsoft's own pages, read on 2026-12-03, and from the bot service's
// own two setup pages for the scopes it requires.
//
// WHY GYAN RUNS THE SIGN-IN RATHER THAN THE BOT SERVICE. Their setup pages are explicit that the
// authorised redirect must be our own address, not theirs: we run the authorization code flow, we
// get the refresh token, and we hand it over. There is no hosted flow to lean on.
//
// WHAT HAPPENS TO THE REFRESH TOKEN. It exists for the length of one function call. It goes to the
// bot service and is then dropped. It is never written to Gyan's database -- there is no column
// for it -- and never logged. See supabase/migrations/20261203100000_calendar.sql.

export const CALENDAR_PROVIDERS = ['google', 'microsoft'] as const;
export type Provider = (typeof CALENDAR_PROVIDERS)[number];

/**
 * THE SMALLEST PERMISSIONS THAT WORK, and the exact strings both services were asked for.
 *
 * GOOGLE. `calendar.events.readonly` -- "View events on all your calendars". Read only: there is
 * no scope here that can write to, move or delete anything in anybody's calendar. The narrower
 * `calendar.events.owned.readonly` was considered and rejected: it covers only calendars the
 * person owns, and a meeting that arrives on a calendar shared with them would be invisible, which
 * is a feature that silently misses meetings rather than one that says so. `calendar.readonly` was
 * rejected the other way, as wider than anything Gyan reads. The bot service's own Google setup
 * page asks for exactly this pair.
 *
 * GOOGLE CLASSES THIS AS A SENSITIVE SCOPE. Before anybody outside our own test users can connect,
 * Google has to verify the app: a homepage and privacy policy on a verified domain, a written
 * justification, and a demo video. Their page says up to ten days. Until the app is published,
 * Google issues refresh tokens that EXPIRE AFTER SEVEN DAYS -- their documented behaviour for an
 * app in Testing status, not a bug, and the reason the screen can say "Reconnect".
 *
 * MICROSOFT. `Calendars.Read` -- "Allows the app to read events in user calendars". Also read
 * only. `Calendars.ReadBasic` is narrower still and would probably do, since it excludes only the
 * body, attachments and extensions -- but the bot service's own Outlook page asks for
 * `Calendars.Read`, and asking for less than the service it is handed to needs would fail at the
 * far end rather than here. `Calendars.Read.Shared` was rejected: it reaches other people's
 * delegated calendars and nothing in Gyan reads those.
 *
 * `offline_access` is what makes Microsoft issue a refresh token at all. `openid` and `email` are
 * how the connected address is read back. None of the four needs a tenant administrator's
 * approval, and Microsoft requires no review before public use.
 */
export const SCOPES: Record<Provider, readonly string[]> = {
  google: [
    'https://www.googleapis.com/auth/calendar.events.readonly',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
  microsoft: [
    'offline_access',
    'openid',
    'email',
    'https://graph.microsoft.com/Calendars.Read',
  ],
} as const;

/** Where each service asks the person, and where the code is then exchanged. */
const ENDPOINTS: Record<Provider, { authorize: string; token: string; userinfo: string }> = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    userinfo: 'https://www.googleapis.com/oauth2/v3/userinfo',
  },
  microsoft: {
    // `common`, so both a work account and a personal Microsoft account can connect. Their
    // quickstart calls this supported account type "Any Entra ID Tenant + Personal Microsoft
    // accounts", which is what the app registration must be set to for this address to work.
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    userinfo: 'https://graph.microsoft.com/oidc/userinfo',
  },
};

/** What a person sees the service called. */
export const PROVIDER_LABEL: Record<Provider, string> = {
  google: 'Google Calendar',
  microsoft: 'Outlook',
};

export function isProvider(value: unknown): value is Provider {
  return typeof value === 'string' && (CALENDAR_PROVIDERS as readonly string[]).includes(value);
}

/** How long a half-finished sign-in stays valid. Long enough to read a consent screen. */
export const STATE_SECONDS = 600;

export type StateClaims = {
  userId: string;
  accountId: string;
  provider: Provider;
  /** Where to send the browser when it is all over. Checked against an allowed list first. */
  returnTo: string;
};

/**
 * THE `state` PARAMETER IS SIGNED, AND THAT IS NOT DECORATION.
 *
 * The redirect from Google or Microsoft is an ordinary browser navigation. It carries no Supabase
 * token, which is why supabase/functions/calendar-oauth has verify_jwt = false -- and that means
 * the function cannot ask Supabase who is calling. The only thing that says which person this
 * sign-in belongs to is `state`, coming back from the far end.
 *
 * So it is not an opaque blob and it is not a nonce in a table: it is the claims plus an HMAC over
 * them with a server secret, and an expiry. Anybody can read it; nobody without the secret can
 * change a single character of it. Without the signature, a crafted redirect could attach somebody
 * else's Google account to your Gyan account, or yours to theirs.
 *
 * The bot service's own sample app base64s the platform name and checks nothing. That is fine for
 * a sample and is not fine here.
 */
export async function signState(claims: StateClaims, secret: string, now = new Date()): Promise<string> {
  const payload = {
    u: claims.userId,
    a: claims.accountId,
    p: claims.provider,
    r: claims.returnTo,
    // Seconds, so the string stays short.
    x: Math.floor(now.getTime() / 1000) + STATE_SECONDS,
  };
  const body = base64Url(new TextEncoder().encode(JSON.stringify(payload)));
  return `${body}.${base64Url(await mac(body, secret))}`;
}

/** The claims, or null for ANY reason at all: tampered, expired, malformed, wrong shape. */
export async function readState(
  state: string,
  secret: string,
  now = new Date(),
): Promise<StateClaims | null> {
  if (typeof state !== 'string' || state.length > 4000) return null;
  const dot = state.lastIndexOf('.');
  if (dot < 1) return null;
  const body = state.slice(0, dot);
  const signature = state.slice(dot + 1);

  const expected = base64Url(await mac(body, secret));
  // Constant time, so the comparison itself gives nothing away.
  if (!sameString(signature, expected)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
  } catch {
    return null;
  }
  const c = parsed as Record<string, unknown> | null;
  if (!c) return null;
  if (typeof c.u !== 'string' || typeof c.a !== 'string' || typeof c.r !== 'string') return null;
  if (!isProvider(c.p)) return null;
  if (typeof c.x !== 'number' || !Number.isFinite(c.x)) return null;
  if (Math.floor(now.getTime() / 1000) > c.x) return null;

  return { userId: c.u, accountId: c.a, provider: c.p, returnTo: c.r };
}

/**
 * Where to send the person to say yes.
 *
 * `access_type=offline` and `prompt=consent` on Google: without the first there is no refresh
 * token at all, and without the second Google stops issuing one on the second and later sign-ins,
 * so reconnecting a calendar would appear to work and then schedule nothing.
 */
export function authorizeUrl(o: {
  provider: Provider;
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: 'code',
    scope: SCOPES[o.provider].join(' '),
    state: o.state,
    prompt: 'consent',
  });
  if (o.provider === 'google') {
    params.set('access_type', 'offline');
    // Keeps the account chooser honest when somebody has several Google accounts signed in.
    params.set('include_granted_scopes', 'true');
  }
  return `${ENDPOINTS[o.provider].authorize}?${params.toString()}`;
}

export class OAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OAuthError';
  }
}

/**
 * Swap the one-time code for a refresh token, and read back which mailbox it was.
 *
 * Both services take a form-encoded body here. Google also accepts JSON, but there is no reason
 * for the two paths to differ and one shape is one thing to get wrong.
 *
 * NOTHING IS LOGGED. Not the code, not the token, not the body of a failure. The bot service's own
 * sample app prints the whole token response to stdout; in Gyan a function log is readable by
 * anybody with dashboard access, and a refresh token is a standing key to somebody's calendar.
 */
export async function exchangeCode(o: {
  provider: Provider;
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetcher?: typeof fetch;
}): Promise<{ refreshToken: string; email: string }> {
  const go = o.fetcher ?? fetch;
  const endpoints = ENDPOINTS[o.provider];

  let res: Response;
  try {
    res = await go(endpoints.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: o.clientId,
        client_secret: o.clientSecret,
        redirect_uri: o.redirectUri,
        grant_type: 'authorization_code',
        code: o.code,
      }).toString(),
    });
  } catch {
    throw new OAuthError('could not reach the calendar service');
  }

  if (!res.ok) {
    // The STATUS only. See the note above about what is never written down.
    console.error(`calendar sign-in refused by ${o.provider}: HTTP ${res.status}`);
    throw new OAuthError('the calendar service refused the sign-in');
  }

  const answer = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const refreshToken = typeof answer?.refresh_token === 'string' ? answer.refresh_token : '';
  if (refreshToken === '') {
    // Almost always a missing access_type/prompt, or a repeat sign-in Google declined to re-issue
    // for. Worth its own message, because "it connected but records nothing" is the worst outcome.
    throw new OAuthError('the calendar service did not give Gyan a lasting connection');
  }

  const accessToken = typeof answer?.access_token === 'string' ? answer.access_token : '';
  const email = await readEmail({ provider: o.provider, accessToken, fetcher: go });
  if (email === '') throw new OAuthError('could not read which calendar account was connected');

  return { refreshToken, email };
}

/**
 * Which mailbox was connected.
 *
 * Needed for three things, all of them visible to the person: showing them which account they
 * connected, working out whether they are the organiser of a meeting, and working out which
 * attendees are outside guests.
 */
async function readEmail(o: {
  provider: Provider;
  accessToken: string;
  fetcher: typeof fetch;
}): Promise<string> {
  if (o.accessToken === '') return '';
  let res: Response;
  try {
    res = await o.fetcher(ENDPOINTS[o.provider].userinfo, {
      headers: { Authorization: `Bearer ${o.accessToken}` },
    });
  } catch {
    return '';
  }
  if (!res.ok) return '';
  const answer = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  // Google answers `email`. Microsoft's OIDC endpoint answers `email` too, and falls back to
  // `preferred_username` for accounts where the mailbox is not set as the email claim.
  const value =
    (typeof answer?.email === 'string' && answer.email) ||
    (typeof answer?.preferred_username === 'string' && answer.preferred_username) ||
    '';
  return value.trim().toLowerCase();
}

// ---------------------------------------------------------------------------
// The small cryptographic pieces
// ---------------------------------------------------------------------------

async function mac(message: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
}

/** Base64 that survives being a query parameter, so the state needs no further escaping. */
function base64Url(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Constant time for equal-length strings, and no early exit on length either. */
function sameString(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let different = a.length ^ b.length;
  for (let i = 0; i < length; i++) {
    different |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return different === 0;
}

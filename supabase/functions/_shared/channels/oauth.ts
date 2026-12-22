// SIGNING IN TO SLACK, to get one webhook for one channel.
//
// Written from Slack's own pages, read on 2026-12-21.
//
// WHAT GYAN ASKS FOR, AND WHY IT IS SO SMALL. One scope: `incoming-webhook`. Slack's own page
// says it "triggers a user-facing channel picker in the OAuth 2.0 installation sequence" -- so
// the customer chooses the channel on SLACK'S screen, not in Gyan, and Gyan never asks for the
// list of their channels because it has no business holding one. The resulting URL is, in
// Slack's words, "specific to a single user and a single channel".
//
// Gyan therefore cannot read a message, list a channel, or see who is in one. It can post into
// the one room somebody pointed it at. That is worth saying on the screen, because "connect your
// Slack" sounds like a far bigger ask than this is.
//
// NO SLACK REVIEW IS NEEDED. Their distribution page says you click "Activate Public
// Distribution" and other workspaces can install it. A review applies to being LISTED in the
// Slack Marketplace -- "apps listed in the Slack Marketplace are reviewed against our
// requirements & guidelines" -- which Gyan is not asking for.

import { base64Url, fromBase64Url, mac, sameString } from '../signing.ts';

export const SLACK_SCOPE = 'incoming-webhook';
const AUTHORIZE = 'https://slack.com/oauth/v2/authorize';
const EXCHANGE = 'https://slack.com/api/oauth.v2.access';

/** Ten minutes, the same as the calendar's. Long enough to read a consent screen, not to keep. */
export const STATE_SECONDS = 600;

export type ChannelStateClaims = {
  userId: string;
  accountId: string;
  returnTo: string;
};

/**
 * THE `state` PARAMETER IS SIGNED, AND THAT IS NOT DECORATION.
 *
 * The redirect back from Slack is an ordinary browser navigation carrying no Supabase token,
 * which is why `channels-oauth` runs with verify_jwt = false -- so the function cannot ask
 * Supabase who is calling. The only thing saying whose Gyan account this install belongs to is
 * `state`, coming back from the far end.
 *
 * Without the signature, a crafted redirect could attach somebody else's Slack channel to your
 * account -- which would mean YOUR meeting summaries posting into A STRANGER'S CHANNEL. That is
 * the worst outcome anywhere in this feature, and it is this signature that prevents it.
 */
export async function signState(
  claims: ChannelStateClaims,
  secret: string,
  now = new Date(),
): Promise<string> {
  const payload = {
    u: claims.userId,
    a: claims.accountId,
    r: claims.returnTo,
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
): Promise<ChannelStateClaims | null> {
  if (typeof state !== 'string' || state.length > 4000) return null;
  const dot = state.lastIndexOf('.');
  if (dot < 1) return null;
  const body = state.slice(0, dot);
  const signature = state.slice(dot + 1);

  // The signature is checked BEFORE anything is parsed, so nothing a stranger wrote is ever
  // handed to JSON.parse on the strength of looking plausible.
  if (!sameString(signature, base64Url(await mac(body, secret)))) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
  } catch {
    return null;
  }
  const c = parsed as Record<string, unknown> | null;
  if (!c) return null;
  if (typeof c.u !== 'string' || typeof c.a !== 'string' || typeof c.r !== 'string') return null;
  if (typeof c.x !== 'number' || !Number.isFinite(c.x)) return null;
  if (Math.floor(now.getTime() / 1000) > c.x) return null;

  return { userId: c.u, accountId: c.a, returnTo: c.r };
}

/**
 * Is CHANNEL_REDIRECT_URI a real address?
 *
 * This exists because of a real afternoon. The secret had been set to
 * `https://https://<project>.supabase.co/functions/v1/channels-oauth` -- the scheme typed twice,
 * from a checklist whose template already carried one. Gyan handed that to Slack without looking
 * at it, so the only sign anything was wrong was SLACK'S error page, in Slack's words, naming a
 * parameter the person setting it up has no reason to have heard of.
 *
 * It is NOT normalised, and that is deliberate. The address Gyan sends must be character for
 * character the one in the Slack app's settings; quietly repairing it here would send a DIFFERENT
 * address from the one Slack was shown, and the install would fail anyway -- with the repair
 * hiding the mistake instead of naming it. A refusal somebody can act on beats a guess.
 */
export function redirectUriProblem(value: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return `it is not a web address (${value})`;
  }
  if (parsed.protocol !== 'https:') return `it does not start with https:// (${value})`;
  // The doubled scheme lands here: `new URL('https://https://host/x')` parses, with "https" as
  // the host name. A host with no dot in it cannot be a Supabase project.
  if (!parsed.hostname.includes('.')) return `the address after https:// is not a host (${value})`;
  return null;
}

/** The only page a finished install is allowed to land on, when what it was given is not a path. */
export const DEFAULT_RETURN = '/settings/integrations';

/**
 * Where to send the browser once Slack is done -- a path of gyan's own, and nothing else.
 *
 * channels-oauth joins this to GYAN_APP_URL. Two things it must therefore never accept:
 *
 *  - A WHOLE ADDRESS. `https://gyan.expo.app` + `https://gyan.expo.app/settings/integrations`
 *    is `https://gyan.expo.apphttps://...`, a host that does not exist. That was the live fault
 *    on 22 December, and the cruel part was the timing: the install had already SUCCEEDED, so
 *    the channel really was connected and the only thing anybody saw was a browser error.
 *  - A PROTOCOL-RELATIVE ADDRESS. `//evil.test/x` joined to a base is a link to somebody else's
 *    site -- an open redirect, reached by pressing Allow, which is exactly when a person has
 *    been taught to expect to be sent somewhere.
 *
 * One leading slash, not two, and nothing after it that is not allowed in a path.
 */
export function safeReturnPath(path: string): string {
  return /^\/(?!\/)[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$/.test(path) ? path : DEFAULT_RETURN;
}

export function slackAuthorizeUrl(o: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(AUTHORIZE);
  url.searchParams.set('client_id', o.clientId);
  // `scope` is the BOT scope list. Slack v2 also has `user_scope`, which is deliberately not set:
  // Gyan wants nothing that acts as the person who installed it.
  url.searchParams.set('scope', SLACK_SCOPE);
  url.searchParams.set('redirect_uri', o.redirectUri);
  url.searchParams.set('state', o.state);
  return url.toString();
}

export class SlackOAuthError extends Error {
  /** One of KNOWN_SLACK_ERRORS, or 'unknown'. Safe to put in a log; `message` is not. */
  readonly code: string;
  constructor(message: string, code = 'unknown') {
    super(message);
    this.name = 'SlackOAuthError';
    this.code = code;
  }
}

/**
 * THE SLACK REFUSALS WORTH TELLING APART, named one by one.
 *
 * Slack's `error` field is THEIR text, and `__tests__/server-logging-test.ts` is right to refuse
 * to let a vendor's wording into a Supabase log -- a log line is readable by anybody with
 * dashboard access, and "whatever the far end sent" is not a thing to write there.
 *
 * But the diagnostic value is real: `invalid_code`, `bad_redirect_uri` and `invalid_client_id`
 * are three completely different afternoons of setup. So the codes Gyan knows how to act on are
 * listed here, and anything else becomes 'unknown'. That keeps the useful half and makes it
 * impossible for arbitrary text to reach a log.
 */
export const KNOWN_SLACK_ERRORS = [
  'invalid_code',
  'code_already_used',
  'bad_redirect_uri',
  'invalid_client_id',
  'bad_client_secret',
  'invalid_grant',
  'access_denied',
  'invalid_scope',
  'team_access_not_granted',
  'ratelimited',
] as const;

export function slackErrorCode(value: unknown): string {
  return typeof value === 'string' && (KNOWN_SLACK_ERRORS as readonly string[]).includes(value)
    ? value
    : 'unknown';
}

export type SlackInstall = {
  webhookUrl: string;
  /** What to show the person: "#general". */
  channel: string;
  teamName: string;
};

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Swap the code Slack sent back for the webhook.
 *
 * SLACK ANSWERS 200 WHEN IT REFUSES. Their Web API puts the verdict in `ok` inside the body, not
 * in the HTTP status, so checking `res.ok` alone reads every refusal as a success and then falls
 * over on a missing field somewhere less obvious. That is the one trap in this exchange.
 */
export async function exchangeSlackCode(o: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetcher?: FetchLike;
}): Promise<SlackInstall> {
  const fetcher = o.fetcher ?? fetch;
  const body = new URLSearchParams({
    code: o.code,
    client_id: o.clientId,
    client_secret: o.clientSecret,
    redirect_uri: o.redirectUri,
  });

  let res: Response;
  try {
    res = await fetcher(EXCHANGE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
  } catch {
    throw new SlackOAuthError('slack unreachable', 'unreachable');
  }

  const answer = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  // Status code AND the `ok` field, because Slack uses both and neither alone is enough.
  if (!res.ok || !answer || answer.ok !== true) {
    // The error WORD is kept -- it goes to the function log and never to a screen -- because
    // `invalid_code`, `bad_redirect_uri` and `invalid_client_id` are three different afternoons.
    const why = typeof answer?.error === 'string' ? answer.error : `http ${res.status}`;
    throw new SlackOAuthError(why, slackErrorCode(answer?.error));
  }

  const hook = answer.incoming_webhook as Record<string, unknown> | undefined;
  const url = typeof hook?.url === 'string' ? hook.url : '';
  if (!url) {
    // This means the scope was dropped somewhere: Slack returned a successful install with no
    // webhook in it, which is what happens when `incoming-webhook` is not among the granted
    // scopes. Saying so plainly is better than a missing-field crash three lines later.
    throw new SlackOAuthError('no webhook in the answer', 'no_webhook');
  }

  const team = answer.team as Record<string, unknown> | undefined;
  return {
    webhookUrl: url,
    channel: typeof hook?.channel === 'string' ? hook.channel : '',
    teamName: typeof team?.name === 'string' ? team.name : '',
  };
}

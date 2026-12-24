// Supabase server function: the address Google and Microsoft send the browser back to.
//
// THIS IS THE SECOND OF THREE FUNCTIONS IN GYAN THAT IS NOT OPENED WITH A SUPABASE LOGIN, and it
// cannot be. The redirect from Google or Microsoft is an ordinary browser navigation: it carries
// no Supabase token, so this function cannot ask Supabase who is calling. Deploy it with:
//
//     supabase functions deploy calendar-oauth --no-verify-jwt
//
// (supabase/config.toml says the same thing, so a plain deploy does the right thing too.)
//
// THE SIGNED `state` IS THE ONLY IDENTITY. It is the person's id, their account, which service and
// where to send them back, plus an HMAC over all of it with CALENDAR_STATE_SECRET and a ten-minute
// expiry. Anybody can read it; nobody without the secret can change a character. Without that
// signature, a crafted redirect could attach somebody else's Google account to your Gyan account,
// or yours to theirs -- so every way of breaking it is tried for real in
// __tests__/calendar-oauth-test.ts.
//
// THE REFRESH TOKEN LIVES FOR THE LENGTH OF THIS FUNCTION CALL. It is swapped for the code here,
// handed to the bot service, and dropped. It is never written to Gyan's database -- there is no
// column for it -- and it is never logged, not even on a failure. The bot service's own sample app
// prints the whole token response to stdout; a Supabase function log is readable by anybody with
// dashboard access, and a refresh token is a standing key to somebody's calendar.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { pickKey } from '../_shared/guard.ts';
// The same check `channels-oauth` uses, from the same file, rather than a second copy of a
// regular expression that has to stay in step with it. Two escapers drifting apart is a mistake
// this project has already made once (docs/security/audit-1.md, phase 3).
import { safeReturnPath } from '../_shared/channels/oauth.ts';
import { exchangeCode, readState } from '../_shared/calendar/oauth.ts';
import { provider } from '../_shared/meeting-bot/index.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

Deno.serve(async (req) => {
  // A browser arrives here, not a program, so every answer is a redirect to a page with a word in
  // the address that the app turns into a sentence. Nothing here ever renders HTML of its own:
  // Gyan does not render HTML anywhere (__tests__/no-html-rendering-test.ts), and a page built out
  // of values that came in from outside is how an injection gets in.
  const appUrl = Deno.env.get('CALENDAR_APP_URL') ?? '';
  const sendTo = (path: string, outcome: string): Response => {
    const base = appUrl.replace(/\/+$/, '');
    // ONLY A PATH OF GYAN'S OWN, CHECKED HERE and not merely trusted from the signed state.
    //
    // Added 2026-12-22, and the reason is an asymmetry the second audit found rather than a hole
    // it found. `channels-oauth` checks the path at the moment it USES it; this function instead
    // relied on `calendar`'s own ALLOWED_RETURNS list at the moment it SIGNED it. Both are closed
    // today -- a crafted state cannot be signed, and the list has two entries -- so neither half
    // was reachable.
    //
    // It is fixed anyway because of what happened on 22 December: `channels` signed a whole
    // address while `channels-oauth` put the site address in front of whatever came out, and each
    // half was defensible on its own, which is exactly why nothing caught the pair. One lock at
    // each end costs nothing and removes the chance of the same shape returning here -- on a page
    // people reach by pressing Allow, which is the one moment somebody has been taught to expect
    // to be sent onwards.
    const safe = safeReturnPath(path);
    const sep = safe.includes('?') ? '&' : '?';
    return new Response(null, {
      status: 302,
      headers: { Location: `${base}${safe}${sep}calendar=${encodeURIComponent(outcome)}` },
    });
  };

  if (req.method !== 'GET') return new Response('method_not_allowed', { status: 405 });

  const url = Deno.env.get('SUPABASE_URL');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const botKey = Deno.env.get('MEETING_BOT_API_KEY');
  const stateSecret = Deno.env.get('CALENDAR_STATE_SECRET');
  const redirectUri = Deno.env.get('CALENDAR_REDIRECT_URI');
  if (!url || !secretKey || !botKey || !stateSecret || !redirectUri || appUrl === '') {
    console.error('calendar-oauth is not set up');
    return new Response('server_not_set_up', { status: 500 });
  }

  const asked = new URL(req.url);
  const code = asked.searchParams.get('code') ?? '';
  const rawState = asked.searchParams.get('state') ?? '';
  const refused = asked.searchParams.get('error');

  // THE STATE IS READ AND CHECKED BEFORE ANYTHING ELSE, including before the "they pressed
  // cancel" path, because even that answer needs to know which page to send them back to -- and a
  // page taken from an unchecked parameter would be an open redirect.
  const claims = await readState(rawState, stateSecret);
  if (!claims) {
    // No detail, on purpose. Saying WHY a signature failed helps somebody work out how to forge
    // one, and there is nothing here a real caller would need to be told.
    console.error('calendar-oauth rejected a sign-in');
    return sendTo('/settings/integrations', 'rejected');
  }

  // The person pressed Cancel, or the consent screen refused. Not an error, and not worth a word
  // about what the service called it.
  if (refused || code === '') {
    return sendTo(claims.returnTo, 'cancelled');
  }

  const clientId = Deno.env.get(
    claims.provider === 'google' ? 'GOOGLE_CALENDAR_CLIENT_ID' : 'MICROSOFT_CALENDAR_CLIENT_ID',
  );
  const clientSecret = Deno.env.get(
    claims.provider === 'google'
      ? 'GOOGLE_CALENDAR_CLIENT_SECRET'
      : 'MICROSOFT_CALENDAR_CLIENT_SECRET',
  );
  if (!clientId || !clientSecret) {
    console.error('calendar-oauth has no client for', claims.provider);
    return sendTo(claims.returnTo, 'not_set_up');
  }

  // ---------------------------------------------------------------------------
  // The one place a refresh token exists.
  // ---------------------------------------------------------------------------
  let connected: { externalId: string; email: string };
  try {
    const { refreshToken, email } = await exchangeCode({
      provider: claims.provider,
      code,
      clientId,
      clientSecret,
      redirectUri,
    });

    // Straight on to the bot service, in the same breath. Nothing in between writes it down.
    const calendar = await provider.connectCalendar({
      provider: claims.provider,
      oauthClientId: clientId,
      oauthClientSecret: clientSecret,
      oauthRefreshToken: refreshToken,
      email,
      apiKey: botKey,
    });
    connected = { externalId: calendar.externalId, email: calendar.email ?? email };
  } catch (e) {
    // The KIND of failure only. See the note at the top about what is never written down.
    console.error('calendar sign-in failed:', e instanceof Error ? e.name : 'error');
    return sendTo(claims.returnTo, 'failed');
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  const { data: made, error } = await admin.rpc('connect_calendar', {
    p_account_id: claims.accountId,
    p_user_id: claims.userId,
    p_provider: claims.provider,
    p_external_id: connected.externalId,
    p_email: connected.email,
  });
  if (error) {
    // The calendar is now being watched by the service with nothing in Gyan pointing at it, which
    // would keep sending sync events for ever. So it is taken back off again.
    // The KIND only. A database message can carry a value out of the row it refused.
    console.error('could not write the calendar connection');
    try {
      await provider.deleteCalendar({ externalId: connected.externalId, apiKey: botKey });
    } catch {
      console.error('and could not undo it at the service either');
    }
    return sendTo(claims.returnTo, 'failed');
  }

  await admin.rpc('record_audit', {
    p_account_id: claims.accountId,
    p_actor_user_id: claims.userId,
    p_action: 'calendar_connect',
    p_target_type: 'calendar',
    p_target_id: typeof made === 'string' ? made : null,
    // WHICH service, not whose address. The audit log holds no meeting words and no contact
    // details, and a connected mailbox is a contact detail.
    p_detail: { provider: claims.provider },
  });

  return sendTo(claims.returnTo, 'connected');
});

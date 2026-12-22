// Supabase server function: the address Slack sends the browser back to.
//
// THIS IS ONE OF THE FUNCTIONS IN GYAN THAT IS NOT OPENED WITH A SUPABASE LOGIN, and it cannot
// be. The redirect from Slack is an ordinary browser navigation: it carries no Supabase token,
// so this function cannot ask Supabase who is calling. Deploy it with:
//
//     supabase functions deploy channels-oauth --no-verify-jwt
//
// (supabase/config.toml says the same thing, so a plain deploy does the right thing too.)
//
// THE SIGNED `state` IS THE ONLY IDENTITY, exactly as in calendar-oauth: the person's id, their
// account and where to send them back, plus an HMAC over all of it and a ten-minute expiry.
// Without that signature a crafted redirect could attach a STRANGER'S CHANNEL to your account --
// which would mean your meeting summaries posting into a room you have never seen. That is the
// worst outcome anywhere in this feature, so every way of breaking it is tried for real in
// __tests__/channel-oauth-test.ts.
//
// THE WEBHOOK IS ENCRYPTED BEFORE IT IS STORED and is never logged, not even on a failure. It is
// a bearer credential: anybody holding it can post into that channel.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { pickKey } from '../_shared/guard.ts';
import { DEFAULT_RETURN, SlackOAuthError, exchangeSlackCode, readState, safeReturnPath } from '../_shared/channels/oauth.ts';
import { isSlackWebhook } from '../_shared/channels/index.ts';
import { storeConnection } from '../channels/pipeline.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

Deno.serve(async (req) => {
  // A browser arrives here, not a program, so every answer is a redirect to a page with a word in
  // the address that the app turns into a sentence. Nothing here ever renders HTML of its own:
  // Gyan renders none anywhere (__tests__/no-html-rendering-test.ts), and a page built out of
  // values that came in from outside is how an injection gets in.
  const appUrl = Deno.env.get('GYAN_APP_URL') ?? '';
  const sendTo = (path: string, outcome: string): Response => {
    const base = appUrl.replace(/\/+$/, '');
    // ONLY a path of gyan's own, checked here rather than trusted from the state. The rule and
    // the two faults it stops are written out beside safeReturnPath.
    const safe = safeReturnPath(path);
    const sep = safe.includes('?') ? '&' : '?';
    return new Response(null, {
      status: 302,
      headers: { Location: `${base}${safe}${sep}channel=${encodeURIComponent(outcome)}` },
    });
  };

  const url = Deno.env.get('SUPABASE_URL');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const channelKey = Deno.env.get('CHANNEL_SECRET_KEY');
  const stateSecret = Deno.env.get('CHANNEL_STATE_SECRET');
  const clientId = Deno.env.get('SLACK_CLIENT_ID');
  const clientSecret = Deno.env.get('SLACK_CLIENT_SECRET');
  const redirectUri = Deno.env.get('CHANNEL_REDIRECT_URI');
  if (!url || !secretKey || !channelKey || !stateSecret || !clientId || !clientSecret || !redirectUri || appUrl === '') {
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
    console.error('channels-oauth rejected an install');
    return sendTo(DEFAULT_RETURN, 'rejected');
  }

  // They pressed Cancel on Slack's screen. Not an error, and not worth a word about what Slack
  // called it.
  if (refused || code === '') return sendTo(claims.returnTo, 'cancelled');

  let install;
  try {
    install = await exchangeSlackCode({ code, clientId, clientSecret, redirectUri });
  } catch (e) {
    // WHICH refusal goes in the log, from a list Gyan controls: `invalid_code`,
    // `bad_redirect_uri` and `invalid_client_id` are three completely different afternoons of
    // setup. Slack's own wording does NOT go in -- a log line is readable by anybody with
    // dashboard access, and "whatever the far end sent" is not a thing to write there.
    console.error('channels-oauth exchange refused', e instanceof SlackOAuthError ? e.code : 'error');
    return sendTo(claims.returnTo, 'failed');
  }

  // Slack said this is Slack's, and Gyan checks anyway. The address is about to be stored and
  // posted to for as long as it is connected; one check costs nothing.
  if (!isSlackWebhook(install.webhookUrl)) {
    console.error('channels-oauth got a webhook that is not on Slack’s own host');
    return sendTo(claims.returnTo, 'failed');
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });
  try {
    await storeConnection(
      { admin, appUrl, secretKey: channelKey },
      claims.accountId,
      claims.userId,
      'slack',
      // What the person will see on the Integrations page. Slack hands back the channel name it
      // showed them in the picker, so this is their own words rather than Gyan's guess.
      install.channel ? `#${install.channel.replace(/^#/, '')}` : 'your Slack channel',
      install.webhookUrl,
    );
  } catch (e) {
    console.error('channels-oauth could not store the connection', e instanceof Error ? e.name : 'error');
    return sendTo(claims.returnTo, 'failed');
  }

  return sendTo(claims.returnTo, 'connected');
});

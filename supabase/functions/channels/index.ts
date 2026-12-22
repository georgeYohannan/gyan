// Supabase server function: connecting a Slack or Teams channel, and posting a note into one.
//
// Runs on Supabase's servers, so neither Slack's client secret nor the key that encrypts a
// stored webhook ever reaches the app. Set them once with:
//
//     supabase secrets set SLACK_CLIENT_ID=...  SLACK_CLIENT_SECRET=...
//     supabase secrets set CHANNEL_SECRET_KEY=...        # 32 random bytes, base64
//     supabase secrets set CHANNEL_REDIRECT_URI=https://<project>.supabase.co/functions/v1/channels-oauth
//
// (see docs/testing/prompt-22.md, which walks through every one of them)
//
// NOTHING IS EVER POSTED BY ASKING THIS FUNCTION NICELY. The `post` action needs a note that is
// Ready, a channel that is connected, and a person on that account -- all checked inside
// `claim_channel_post`, in SQL, where the app cannot reach. The automatic post has no person
// behind it and is permitted by one extra thing: the owner having turned `auto_post` on, which
// is checked in the same place rather than here.
import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  RATE_LIMIT_MESSAGE,
  RateLimited,
  UUID,
  corsFor,
  isOurOwnServer,
  pickKey,
  underRateLimit,
} from '../_shared/guard.ts';
import {
  CHANNEL_MESSAGES,
  ChannelError,
  isChannelKind,
  isTeamsWebhook,
  whyNotATeamsWebhook,
} from '../_shared/channels/index.ts';
import { redirectUriProblem, signState, slackAuthorizeUrl } from '../_shared/channels/oauth.ts';
import { runPost, runPreview, storeConnection, type Options } from './pipeline.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = pickKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const channelKey = Deno.env.get('CHANNEL_SECRET_KEY');
  const appUrl = Deno.env.get('GYAN_APP_URL') ?? '';
  if (!url || !publicKey || !secretKey || !channelKey) {
    return reply({ error: 'server_not_set_up' }, 500);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });
  const options: Options = { admin, appUrl, secretKey: channelKey };

  // ---------------------------------------------------------------------------
  // The automatic post, asked for by `summarize` when a note reaches Ready.
  //
  // It is the FIRST thing checked, before anybody is looked up, because there is no person
  // behind it at all -- the caller is Gyan's own server, proving it with the service key.
  // ---------------------------------------------------------------------------
  if (action === 'auto-post') {
    if (!(await isOurOwnServer(authHeader, secretKey))) return reply({ error: 'not_allowed' }, 403);
    const meetingId = typeof body.meeting_id === 'string' ? body.meeting_id : '';
    const kind = body.kind;
    if (!UUID.test(meetingId) || !isChannelKind(kind)) return reply({ error: 'bad_request' }, 400);
    try {
      const done = await runPost(options, meetingId, null, kind, true);
      return reply({ ok: true, ...done });
    } catch (e) {
      // An automatic post that cannot happen is NOT an error anybody should see. The commonest
      // reason by far is the owner having left automatic posting off, which is not a fault.
      const status = e instanceof ChannelError ? e.status : 500;
      console.error('auto post did not happen', e instanceof Error ? e.name : 'error', status);
      return reply({ ok: false, skipped: true }, 200);
    }
  }

  // Everything else needs a signed-in person.
  const asUser = createClient(url, publicKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: who } = await asUser.auth.getUser();
  const userId = who?.user?.id;
  if (!userId) return reply({ error: 'not_signed_in' }, 401);

  const { data: membership } = await asUser
    .from('account_members')
    .select('account_id, role')
    .eq('user_id', userId)
    .order('role', { ascending: true })
    .limit(1)
    .maybeSingle<{ account_id: string; role: string }>();
  if (!membership) return reply({ error: 'no_account' }, 403);

  try {
    // -------------------------------------------------------------------------
    // Slack: where to send the person to say yes.
    // -------------------------------------------------------------------------
    if (action === 'start') {
      const clientId = Deno.env.get('SLACK_CLIENT_ID');
      const redirectUri = Deno.env.get('CHANNEL_REDIRECT_URI');
      const stateSecret = Deno.env.get('CHANNEL_STATE_SECRET');
      if (!clientId || !redirectUri || !stateSecret) {
        return reply({ error: 'server_not_set_up' }, 500);
      }
      if (membership.role !== 'owner') {
        return reply({ ok: false, message: CHANNEL_MESSAGES.notOwner }, 403);
      }
      // Checked HERE, before anybody leaves gyan. Sent as it is, a malformed address makes Slack
      // show its own error page about a `redirect_uri` -- a word nobody setting this up has met.
      // The address is not a secret: it travels in the browser's address bar a moment later, and
      // naming it is the whole point, because somebody has to go and correct it.
      const problem = redirectUriProblem(redirectUri);
      if (problem) {
        return reply({ ok: false, message: CHANNEL_MESSAGES.badRedirect(problem) }, 500);
      }
      // `returnTo` is where the browser lands afterwards. It is SIGNED INTO the state rather
      // than carried as its own parameter, so nobody can bend the end of the journey.
      // A PATH, never a whole address -- the same shape the calendar signs (`ALLOWED_RETURNS` in
      // calendar/index.ts). Two reasons, and the second one is why this is written down.
      //
      // 1. channels-oauth puts GYAN_APP_URL in front of whatever comes back out of the state. A
      //    whole address here meant the site's address twice over --
      //    `https://gyan.expo.apphttps://gyan.expo.app/settings/integrations` -- so pressing
      //    Allow on Slack's screen landed on a browser error about a host that does not exist,
      //    AFTER the install had already gone through. That was the live fault on 22 December.
      // 2. A path cannot leave gyan. The address it is joined to comes from a server secret, so
      //    even if the state could be forged, the furthest anybody could send somebody is
      //    another page of gyan's own.
      const returnTo = '/settings/integrations';
      const state = await signState(
        { userId, accountId: membership.account_id, returnTo },
        stateSecret,
      );
      return reply({ ok: true, url: slackAuthorizeUrl({ clientId, redirectUri, state }) });
    }

    // -------------------------------------------------------------------------
    // Teams: the address the person pasted.
    //
    // THE ADDRESS IS CHECKED BEFORE IT IS STORED, and the refusal names what arrived as well as
    // what was expected. A webhook is a bearer credential Gyan will post meeting summaries to
    // for as long as it is connected; accepting any https URL would turn one bad paste into
    // Gyan quietly sending somebody's meetings to a stranger's server.
    // -------------------------------------------------------------------------
    if (action === 'teams-save') {
      if (membership.role !== 'owner') {
        return reply({ ok: false, message: CHANNEL_MESSAGES.notOwner }, 403);
      }
      const address = typeof body.address === 'string' ? body.address.trim() : '';
      const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
      if (!isTeamsWebhook(address)) {
        return reply({ ok: false, message: whyNotATeamsWebhook(address) }, 400);
      }
      await storeConnection(
        options,
        membership.account_id,
        userId,
        'teams',
        label || 'your Teams channel',
        address,
      );
      return reply({ ok: true });
    }

    if (action === 'preview' || action === 'post') {
      const meetingId = typeof body.meeting_id === 'string' ? body.meeting_id : '';
      const kind = body.kind;
      if (!UUID.test(meetingId) || !isChannelKind(kind)) {
        return reply({ error: 'bad_request' }, 400);
      }

      if (action === 'preview') {
        const preview = await runPreview(options, meetingId, userId, kind);
        return reply({ ok: true, ...preview });
      }

      try {
        await underRateLimit(admin, 'channel_post', userId, membership.account_id);
      } catch (e) {
        if (e instanceof RateLimited) return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
        throw e;
      }

      const done = await runPost(options, meetingId, userId, kind, false);
      return reply({ ok: true, ...done });
    }

    return reply({ error: 'bad_request' }, 400);
  } catch (e) {
    if (e instanceof ChannelError) {
      return reply({ ok: false, message: e.message }, e.status);
    }
    // The KIND of problem only. Never the webhook, never the note's words, never a key.
    console.error('channels failed', action, e instanceof Error ? e.name : 'error');
    return reply({ ok: false, message: CHANNEL_MESSAGES.failed }, 500);
  }
});

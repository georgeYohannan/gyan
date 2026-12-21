// Supabase server function: everything a signed-in person does with their connected calendar.
//
// Runs on Supabase's servers, so neither the bot service's key nor the Google and Microsoft client
// secrets ever reach the app. Set them once with:
//
//     supabase secrets set MEETING_BOT_API_KEY=...
//     supabase secrets set CALENDAR_STATE_SECRET=...
//     supabase secrets set GOOGLE_CALENDAR_CLIENT_ID=...  GOOGLE_CALENDAR_CLIENT_SECRET=...
//     supabase secrets set MICROSOFT_CALENDAR_CLIENT_ID=... MICROSOFT_CALENDAR_CLIENT_SECRET=...
//
// (see docs/testing/prompt-15.md, which walks through every one of them)
//
// THE SWITCH IS THE FIRST THING THAT HAPPENS, and it happens in the DATABASE. There is no path
// through this file that can schedule anything for an account whose meeting_bot switch is off,
// because the check lives inside start_calendar_bot_note along with everything else that has to be
// true. The reads here refuse early too, so a screen can say why rather than looking broken.
//
// The secrets are named for the JOB, not the bot vendor, so changing bot service changes no
// setting name. The two calendar providers are named because they ARE the thing.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { RATE_LIMIT_MESSAGE, RateLimited, UUID, corsFor, pickKey, underRateLimit } from '../_shared/guard.ts';
import { authorizeUrl, isProvider, signState, type Provider } from '../_shared/calendar/oauth.ts';
import { loadPlatforms, provider } from '../_shared/meeting-bot/index.ts';
import { BOT_MESSAGES } from '../_shared/meeting-bot/provider.ts';
import { AUTO_JOIN_CONSENT_HASH, AUTO_JOIN_CONSENT_VERSION, PROVIDER_RETENTION_HOURS } from '../bot/settings.ts';
import {
  connectionForUser,
  attendeeNamesForEvent,
  listUpcoming,
  messageForCalendarCode,
  setOneMeeting,
  statusForCalendarCode,
} from './pipeline.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

/** Where the person is sent back to once the sign-in is over. Nothing else is accepted. */
const ALLOWED_RETURNS = ['/settings/integrations', '/upcoming'];

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = pickKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const botKey = Deno.env.get('MEETING_BOT_API_KEY');
  const stateSecret = Deno.env.get('CALENDAR_STATE_SECRET');
  const authHeader = req.headers.get('Authorization');
  if (!url || !publicKey || !secretKey || !botKey || !stateSecret) {
    return reply({ error: 'server_not_set_up' }, 500);
  }
  if (!authHeader) return reply({ error: 'not_signed_in' }, 401);

  let body: {
    action?: unknown;
    provider?: unknown;
    return_to?: unknown;
    event_id?: unknown;
    meeting_id?: unknown;
    on?: unknown;
    rule?: unknown;
    skip_words?: unknown;
    skip_without_outside_guests?: unknown;
    consent?: { version?: unknown; hash?: unknown };
  } = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    return reply({ error: 'bad_request' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action : '';

  // Who is calling? Asked with THEIR login, so the database rules decide what they may see.
  const asUser = createClient(url, publicKey, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authError } = await asUser.auth.getUser();
  if (authError || !auth.user) return reply({ error: 'not_signed_in' }, 401);
  const userId = auth.user.id;

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // ---------------------------------------------------------------------------
  // Start a sign-in.
  // ---------------------------------------------------------------------------
  if (action === 'start') {
    if (!isProvider(body.provider)) return reply({ error: 'bad_request' }, 400);
    const which = body.provider as Provider;

    const clientId = Deno.env.get(
      which === 'google' ? 'GOOGLE_CALENDAR_CLIENT_ID' : 'MICROSOFT_CALENDAR_CLIENT_ID',
    );
    const redirectUri = Deno.env.get('CALENDAR_REDIRECT_URI');
    if (!clientId || !redirectUri) return reply({ error: 'server_not_set_up' }, 500);

    // Which account, asked with THEIR login, so the answer can only ever be one they are on.
    const accountId = await accountFor(asUser, userId);
    if (!accountId) return reply({ error: 'no_account' }, 403);

    // THE SWITCH, before sending anybody off to a consent screen they would get nothing from.
    //
    // `bot_enabled_for_user`, not `get_meeting_bot_settings`: the second reads auth.uid(), which
    // is null when a server function calls with the project's secret key, so it would raise
    // 'not_signed_in' and connecting would be dead on the first press.
    const { data: enabled } = await admin.rpc('bot_enabled_for_user', { p_user_id: userId });
    if (enabled !== true) {
      return reply({ ok: false, message: BOT_MESSAGES.calendarNotEnabled }, 403);
    }

    // ONLY an address from the list. A return address that came in from outside and was followed
    // without checking is an open redirect, which is how a sign-in gets turned into a way of
    // sending somebody somewhere they did not mean to go.
    const asked = typeof body.return_to === 'string' ? body.return_to : '';
    const returnTo = ALLOWED_RETURNS.includes(asked) ? asked : ALLOWED_RETURNS[0];

    const state = await signState({ userId, accountId, provider: which, returnTo }, stateSecret);
    return reply({ ok: true, url: authorizeUrl({ provider: which, clientId, redirectUri, state }) });
  }

  // Everything below needs a connected calendar.
  const connection = await connectionForUser(admin, userId);
  if (!connection) return reply({ ok: false, code: 'no_calendar', message: BOT_MESSAGES.calendarNone }, 404);

  const { data: me } = await asUser
    .from('profiles')
    .select('display_name')
    .eq('id', userId)
    .maybeSingle();
  const askedBy = (me as { display_name?: string | null } | null)?.display_name ?? null;

  // Which platforms a bot may be sent to, read fresh (prompt 15.5). A meeting on a platform that
  // is switched off is treated as having no video link, so nothing is booked for it.
  const platforms = await loadPlatforms(admin);

  const options = {
    db: admin,
    provider,
    platforms,
    apiKey: botKey,
    askedBy,
    retentionHours: PROVIDER_RETENTION_HOURS,
    connection,
  };

  // ---------------------------------------------------------------------------
  // Who was invited to one meeting that has already happened (prompt 21).
  //
  // So that naming "Speaker 1" on a note from a calendar meeting can offer the people who were
  // actually in it. NOTHING IS STORED -- the names live for the length of this request, and the
  // only thing ever written down is a name the person then types.
  //
  // It reads THIS PERSON'S OWN calendar connection and no one else's, so a note a teammate's
  // calendar created offers nothing here. That is correct rather than a limitation: a colleague's
  // calendar is not yours to read, and the names you have typed before are offered either way.
  //
  // An empty list is an ORDINARY ANSWER, not an error. The note may not have come from a
  // calendar at all, the calendar may since have been disconnected, or the event may have aged
  // out of the service's retention.
  // ---------------------------------------------------------------------------
  if (action === 'attendees') {
    const meetingId = typeof body.meeting_id === 'string' ? body.meeting_id : '';
    if (!UUID.test(meetingId)) return reply({ error: 'bad_request' }, 400);

    // Read with THEIR login, so the row rules decide whether they may see this note at all.
    const { data: visible } = await asUser.from('meetings').select('id, created_at').eq('id', meetingId).maybeSingle();
    if (!visible) return reply({ error: 'not_allowed' }, 403);

    const { data: bot } = await admin
      .from('meeting_bots')
      .select('calendar_connection_id, calendar_event_id, scheduled_start')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    const booking = bot as
      | { calendar_connection_id?: string | null; calendar_event_id?: string | null; scheduled_start?: string | null }
      | null;

    // Not a calendar meeting, or not this person's calendar. Either way: nothing to offer.
    if (!booking?.calendar_event_id || booking.calendar_connection_id !== connection.id) {
      return reply({ ok: true, names: [] });
    }

    try {
      const around = new Date(booking.scheduled_start ?? (visible as { created_at: string }).created_at);
      const names = await attendeeNamesForEvent(options, booking.calendar_event_id, around);
      return reply({ ok: true, names });
    } catch (e) {
      // Swallowed into an empty list on purpose. A suggestion that could not be fetched must
      // never stop somebody typing a name themselves.
      console.error('could not read the attendees:', e instanceof Error ? e.name : 'error');
      return reply({ ok: true, names: [] });
    }
  }

  // ---------------------------------------------------------------------------
  // The Upcoming meetings list.
  // ---------------------------------------------------------------------------
  if (action === 'events') {
    try {
      const meetings = await listUpcoming(options);
      return reply({
        ok: true,
        connection: publicShape(connection),
        meetings,
      });
    } catch (e) {
      console.error('could not read the calendar:', e instanceof Error ? e.name : 'error');
      return reply({ ok: false, message: BOT_MESSAGES.calendarCouldNotRead }, 502);
    }
  }

  // ---------------------------------------------------------------------------
  // What this person has connected, and under which rules.
  // ---------------------------------------------------------------------------
  if (action === 'status') {
    return reply({ ok: true, connection: publicShape(connection) });
  }

  // ---------------------------------------------------------------------------
  // Turn one meeting on or off.
  // ---------------------------------------------------------------------------
  if (action === 'choose') {
    const eventId = typeof body.event_id === 'string' ? body.event_id : '';
    if (eventId === '' || eventId.length > 500) return reply({ error: 'bad_request' }, 400);
    const on = body.on === true;

    // A turn-on spends money, so it is counted against the same hourly allowance as a pasted
    // link. Every number comes from the security_settings table, never from this file.
    if (on) {
      try {
        await underRateLimit(admin, 'meeting_bot', userId, connection.account_id);
      } catch (e) {
        if (e instanceof RateLimited) return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
        throw e;
      }
    }

    const result = await setOneMeeting({ ...options, eventId, on });
    if (!result.ok) {
      // The kind of refusal only. Never a title, never an address, never the key.
      console.error('calendar choice refused:', result.code.slice(0, 40));
      // `chosen` travels with the refusal so the switch can tell "nothing was saved" from
      // "saved, but Gyan could not book it yet". See ChoiceResult in pipeline.ts.
      return reply(
        { ok: false, message: result.message, chosen: result.chosen ?? null },
        statusForCalendarCode(result.code),
      );
    }
    return reply({ ok: true, scheduled: result.scheduled, note_id: result.noteId });
  }

  // ---------------------------------------------------------------------------
  // Change the auto-join rules.
  // ---------------------------------------------------------------------------
  if (action === 'rules') {
    const rule = typeof body.rule === 'string' ? body.rule : '';
    if (!['chosen', 'organizer', 'any_link'].includes(rule)) return reply({ error: 'bad_request' }, 400);

    const words = Array.isArray(body.skip_words)
      ? body.skip_words.filter((w): w is string => typeof w === 'string').slice(0, 50)
      : [];

    // THE CONSENT, checked against the words that are actually on the screen today. An old copy
    // of the app, or a request made by hand, cannot switch on a rule that records meetings
    // nobody looked at on a confirmation nobody gave.
    //
    // Only needed when it is not already stored and the rule is a broad one. The database refuses
    // a broad rule with no consent at all; this is what refuses one whose consent is stale.
    let version: string | null = null;
    let hash: string | null = null;
    const given = typeof body.consent?.version === 'string' ? body.consent.version : '';
    const givenHash = typeof body.consent?.hash === 'string' ? body.consent.hash : '';
    if (given !== '' || givenHash !== '') {
      if (given !== AUTO_JOIN_CONSENT_VERSION || givenHash !== AUTO_JOIN_CONSENT_HASH) {
        return reply(
          {
            ok: false,
            message: 'Gyan has changed what it asks you to confirm. Please reload and try again.',
          },
          400,
        );
      }
      version = given;
      hash = givenHash;
    }
    if (rule !== 'chosen' && connection.consent_text_hash !== true && !hash) {
      return reply({ ok: false, message: BOT_MESSAGES.calendarNoConsent }, 400);
    }

    const { error } = await admin.rpc('save_calendar_rules_for', {
      p_user_id: userId,
      p_rule: rule,
      p_skip_words: words,
      p_skip_without_outside_guests: body.skip_without_outside_guests === true,
      p_consent_version: version,
      p_consent_hash: hash,
    });
    if (error) {
      const code = error.message ?? '';
      console.error('calendar rules refused:', code.slice(0, 40));
      return reply({ ok: false, message: messageForCalendarCode(code) }, statusForCalendarCode(code));
    }

    // Changing a rule is a settings change, and the owner can see it afterwards.
    await admin.rpc('record_audit', {
      p_account_id: connection.account_id,
      p_actor_user_id: userId,
      p_action: 'settings_change',
      p_target_type: 'calendar',
      p_target_id: connection.id,
      p_detail: { setting: 'calendar_rule', rule },
    });

    const after = await connectionForUser(admin, userId);
    return reply({ ok: true, connection: after ? publicShape(after) : null });
  }

  // ---------------------------------------------------------------------------
  // Disconnect.
  // ---------------------------------------------------------------------------
  if (action === 'disconnect') {
    // THE SERVICE FIRST, then our own rows. That order is deliberate: if the service call fails,
    // the connection is still here and the person can try again. The other way round would leave
    // a calendar being watched by a service with nothing in Gyan pointing at it -- an orphan that
    // keeps sending sync events and could keep booking bots.
    try {
      await provider.deleteCalendar({
        externalId: connection.external_id,
        apiKey: botKey,
        fetcher: undefined,
      });
    } catch (e) {
      console.error(
        'could not disconnect the calendar at the service:',
        e instanceof Error ? e.name : 'error',
      );
      return reply({ ok: false, message: BOT_MESSAGES.calendarCouldNotDisconnect }, 502);
    }

    const { data: gone, error } = await admin.rpc('disconnect_calendar', {
      p_user_id: userId,
      p_connection_id: connection.id,
    });
    if (error) {
      const code = error.message ?? '';
      return reply({ ok: false, message: messageForCalendarCode(code) }, statusForCalendarCode(code));
    }
    const row = firstRow(gone) as { provider?: unknown } | null;

    await admin.rpc('record_audit', {
      p_account_id: connection.account_id,
      p_actor_user_id: userId,
      p_action: 'calendar_disconnect',
      p_target_type: 'calendar',
      p_target_id: connection.id,
      // WHICH service, not whose address. The audit log holds no meeting words and no contact
      // details, and a connected mailbox is a contact detail.
      p_detail: { provider: typeof row?.provider === 'string' ? row.provider : connection.provider },
    });

    return reply({ ok: true });
  }

  return reply({ error: 'bad_request' }, 400);
});

/**
 * What a screen is allowed to know about a connection.
 *
 * The service's own id for the calendar is NOT in here, and nor is the consent fingerprint. A
 * screen has no use for either, and a value that never leaves the server cannot be leaked by one.
 */
function publicShape(c: {
  id: string;
  provider: string;
  connected_email: string;
  status: string;
  rule: string;
  skip_words: string[] | null;
  skip_without_outside_guests: boolean;
  consent_text_hash: boolean;
  bot_enabled: boolean;
}) {
  return {
    id: c.id,
    provider: c.provider,
    connected_email: c.connected_email,
    status: c.status,
    rule: c.rule,
    skip_words: c.skip_words ?? [],
    skip_without_outside_guests: c.skip_without_outside_guests === true,
    has_consent: c.consent_text_hash === true,
    bot_enabled: c.bot_enabled === true,
  };
}

/**
 * Which account this person is acting on.
 *
 * Owner first, which is the order every other function in this project uses, so Settings and the
 * calendar screens can never disagree about which account somebody is on.
 */
async function accountFor(
  asUser: { from: (t: string) => { select: (c: string) => { order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => PromiseLike<{ data: unknown }> } } } },
  _userId: string,
): Promise<string | null> {
  const { data } = await asUser
    .from('account_members')
    .select('account_id, role')
    .order('role', { ascending: true })
    .limit(5);
  if (!Array.isArray(data) || data.length === 0) return null;
  const list = data as { account_id?: string; role?: string }[];
  const owned = list.find((r) => r.role === 'owner');
  return (owned ?? list[0]).account_id ?? null;
}

/** A function that returns a table hands back an array; one that returns a row hands back a row. */
function firstRow(data: unknown): unknown {
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

// Supabase server function: receives calendar change events from the meeting-bot service.
//
// THIS IS THE THIRD OF THREE FUNCTIONS IN GYAN THAT IS NOT OPENED WITH A SUPABASE LOGIN, because
// the bot service does not hold one. Deploy it with:
//
//     supabase functions deploy calendar-webhook --no-verify-jwt
//
// (supabase/config.toml says the same thing, so a plain deploy does the right thing too.)
//
// THE SIGNATURE IS THE ONLY IDENTITY, and it is the same signature scheme, the same secret and the
// same raw-bytes rule as bot-webhook -- the check itself lives in one place
// (_shared/meeting-bot/recall.ts) so there is one thing to get right. The body is read as RAW TEXT
// before anything parses it, and ANY failure means this function does nothing whatsoever: no row
// read, no row written, nothing logged but the word "rejected".
//
// WHAT ARRIVES HERE IS NEVER DATA, ONLY NEWS. Both events say "something about this calendar
// changed" and nothing more. The actual events are then fetched from the service with Gyan's own
// key. That is not an accident of their design being used well: it means a forged-but-somehow-
// verified body could not inject a meeting, a title or an attendee into anything.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { corsFor, pickKey } from '../_shared/guard.ts';
import { loadPlatforms, provider } from '../_shared/meeting-bot/index.ts';
import { PROVIDER_RETENTION_HOURS } from '../bot/settings.ts';
import { connectionFor, runCalendarSync } from '../calendar/pipeline.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const botKey = Deno.env.get('MEETING_BOT_API_KEY');
  const webhookSecret = Deno.env.get('MEETING_BOT_WEBHOOK_SECRET');
  if (!url || !secretKey || !botKey || !webhookSecret) return reply({ error: 'server_not_set_up' }, 500);

  // The raw bytes, exactly as they arrived. A signature is over bytes, so anything that parses the
  // JSON and prints it again would change them and nothing would ever verify.
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return reply({ error: 'rejected' }, 401);
  }

  const event = await provider.verifyCalendarEvent({
    headers: req.headers,
    rawBody,
    secret: webhookSecret,
  });
  if (!event) {
    // No detail, on purpose. Saying WHY a signature failed helps somebody work out how to forge
    // one, and there is nothing here a real caller would need to be told.
    console.error('calendar webhook rejected');
    return reply({ error: 'rejected' }, 401);
  }

  if (event.kind === 'ignore') {
    // An event name nobody has seen before is dropped quietly, the same rule bot-webhook follows
    // for status codes: a new name from the service must not break a working feature.
    console.error('calendar webhook ignored:', event.why.slice(0, 60));
    return reply({ ok: true, ignored: true });
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // ---------------------------------------------------------------------------
  // The calendar itself changed -- usually that it has disconnected.
  // ---------------------------------------------------------------------------
  if (event.kind === 'calendar') {
    const connection = await connectionFor(admin, event.externalId);
    if (!connection) {
      // Verified, but about a calendar Gyan has no record of. Answered 200 so the service stops
      // trying: retrying for a day would not make a connection appear.
      console.error('calendar webhook was about a calendar we do not know');
      return reply({ ok: true, ignored: true });
    }
    let status = 'disconnected';
    try {
      const now = await provider.retrieveCalendar({
        externalId: event.externalId,
        apiKey: botKey,
      });
      status = now.status;
    } catch (e) {
      // Could not ask. Left exactly as it was rather than guessed at: marking a working calendar
      // disconnected would stop every booking on it for no reason.
      console.error('could not re-read the calendar:', e instanceof Error ? e.name : 'error');
      return reply({ error: 'could_not_read' }, 500);
    }
    const { error } = await admin.rpc('set_calendar_status', {
      p_external_id: event.externalId,
      p_status: status,
    });
    if (error) {
      // 500 so the service tries again. A calendar that has really disconnected and does not say
      // so is the worst-looking outcome there is: it would quietly stop recording anything.
      console.error('could not write the calendar status');
      return reply({ error: 'could_not_record' }, 500);
    }
    return reply({ ok: true, status });
  }

  // ---------------------------------------------------------------------------
  // The meetings changed. Bring every booking back in step.
  // ---------------------------------------------------------------------------
  // This is slow: a page of events from the service, and a booking call for each one that moved.
  // The service's own handler timeout is short, so it is answered immediately and the work carries
  // on in the background -- exactly as bot-webhook does for a finished recording.
  const connection = await connectionFor(admin, event.externalId);
  if (!connection) {
    console.error('calendar webhook was about a calendar we do not know');
    return reply({ ok: true, ignored: true });
  }

  // THE SAME DELIVERY DOES NOT START A SECOND SYNC. Added 2026-12-22 by the second audit.
  //
  // A sync is the expensive half of this function: a page of events from the bot service, and a
  // booking call for every meeting that moved. The signature proves the event is real and fresh;
  // it does not prove it is new, and nothing did until now.
  //
  // THE SAME ASYMMETRY AS bot-webhook, and for the same reason. A `calendar` event above answers
  // 500 when it cannot write, so the service retries it carrying the same delivery id -- claiming
  // that one would mean a calendar that has really disconnected never gets recorded as
  // disconnected, and recording silently stops. This branch answers 202, which the service reads
  // as success and never retries, so there is no legitimate second delivery to protect.
  if (event.deliveryId) {
    const { data: firstTime, error: claimError } = await admin.rpc('claim_webhook', {
      p_id: event.deliveryId,
      p_source: 'calendar',
    });
    if (!claimError && firstTime === false) {
      console.error('calendar webhook was a repeat of one already handled');
      return reply({ ok: true, ignored: true });
    }
    // A claim that could not be written is let through: a guard against doing the same work
    // twice must not become a new way for a moved meeting to be missed.
  }

  const work = (async () => {
    // Whose calendar it is, for the notice the bot says in the meeting chat.
    const { data: who } = await admin
      .from('profiles')
      .select('display_name')
      .eq('id', connection.user_id)
      .maybeSingle();
    const askedBy = (who as { display_name?: string | null } | null)?.display_name ?? null;

    const result = await runCalendarSync({
      db: admin,
      provider,
      // Read fresh on every sync, so turning a platform off stops new bookings at once.
      platforms: await loadPlatforms(admin),
      apiKey: botKey,
      askedBy,
      retentionHours: PROVIDER_RETENTION_HOURS,
      externalId: event.externalId,
      since: event.kind === 'sync' ? event.since : null,
    });

    // Counts and plain reasons. NEVER a meeting title and never an address: a function log is
    // readable by anybody with dashboard access, and the whole point of storing no calendar
    // content is undone by writing it into a log instead.
    console.log(
      `calendar sync: booked ${result.scheduled}, cancelled ${result.cancelled}, ` +
        `moved ${result.moved}, left alone ${result.skipped}` +
        (result.notes.length > 0 ? ` -- ${result.notes.slice(0, 5).join('; ')}` : ''),
    );
  })();
  EdgeRuntime.waitUntil(work);

  return reply({ ok: true, accepted: true }, 202);
});

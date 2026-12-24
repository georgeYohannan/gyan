// Supabase server function: receives status events from the meeting-bot service.
//
// THIS IS THE ONLY FUNCTION IN GYAN THAT IS NOT OPENED WITH A SUPABASE LOGIN, because the bot
// service does not hold one. Deploy it with:
//
//     supabase functions deploy bot-webhook --no-verify-jwt
//
// (supabase/config.toml says the same thing, so a plain deploy does the right thing too.)
//
// THE SIGNATURE IS THE ONLY IDENTITY. The body is read as RAW TEXT before anything parses it,
// checked against the shared secret, and ANY failure means this function does nothing whatsoever:
// no row read, no row written, nothing logged but the word "rejected". Nothing below the check can
// be reached by somebody who cannot sign a message.
//
// Set the secret once with:  supabase secrets set MEETING_BOT_WEBHOOK_SECRET=whsec_...
import { createClient } from 'npm:@supabase/supabase-js@2';

import { corsFor, pickKey } from '../_shared/guard.ts';
import { provider } from '../_shared/meeting-bot/index.ts';
import { runSharedBotRecording, type SharedNote } from '../bot/pipeline.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const BUCKET = 'notes-files';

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

  const event = await provider.verifyEvent({ headers: req.headers, rawBody, secret: webhookSecret });
  if (!event) {
    // No detail, on purpose. Saying WHY a signature failed helps somebody work out how to forge
    // one, and there is nothing here a real caller would need to be told.
    console.error('bot webhook rejected');
    return reply({ error: 'rejected' }, 401);
  }

  if (event.kind === 'ignore') {
    // The service's own documentation says not to treat its codes as a fixed list, so a code
    // nobody has seen before is dropped quietly rather than turning a meeting into a failed note.
    console.error('bot webhook ignored:', event.why.slice(0, 60));
    return reply({ ok: true, ignored: true });
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // WHICH NOTES is this about? Plural since 2026-12-03: one bot can be shared, because the
  // founder chose one notetaker per meeting across the whole of Gyan. Two accounts in the same
  // call share a bot and each keep their own note, so every one of them has to move.
  //
  // Found by the service's own id for the bot, or -- only in the moment before that id has been
  // written down -- by the note id the service was handed and echoed back.
  const { data: found, error: findError } = await admin.rpc('bot_note_for_event', {
    p_provider: provider.name,
    p_external_id: event.externalId,
    p_note_id: event.noteId && /^[0-9a-f-]{36}$/i.test(event.noteId) ? event.noteId : null,
  });
  const noteIds = readNoteIds(found);
  if (findError || noteIds.length === 0) {
    // Verified, but about a bot Gyan has no record of. Answered 200 so the service stops trying:
    // retrying for a day would not make a note appear.
    console.error('bot webhook was about a bot we do not know');
    return reply({ ok: true, ignored: true });
  }

  if (event.kind === 'phase') {
    // EVERY note, and a failure on ANY of them is worth a retry. Writing some and reporting
    // success would leave one note stuck on "Joining" for ever with nothing to say why.
    let failed = 0;
    for (const noteId of noteIds) {
      const { error } = await admin.rpc('record_bot_phase', {
        p_meeting_id: noteId,
        p_phase: event.phase,
        p_reason: event.reason,
        // The code as well as the sentence, so the note can offer a way forward rather than a
        // dead end (prompt 15.5). It also counts the attempt against this platform.
        p_failure_code: event.failureCode,
      });
      if (error) {
        console.error('could not write the bot phase for', noteId);
        failed++;
      }
    }
    if (failed > 0) {
      // 500 so the service tries again. This one really is worth retrying: a note stuck on
      // "Joining" because one write failed is the worst-looking outcome there is. record_bot_phase
      // only ever moves a note forwards, so writing the ones that worked a second time changes
      // nothing.
      return reply({ error: 'could_not_record' }, 500);
    }
    return reply({ ok: true, phase: event.phase, notes: noteIds.length });
  }

  // ---------------------------------------------------------------------------
  // The recording is finished. Move it into our own storage.
  // ---------------------------------------------------------------------------
  // This is slow: a download and an upload. The service's own handler timeout is 15 seconds, so it
  // is answered immediately and the work carries on in the background.
  const { data: bots } = await admin
    .from('meeting_bots')
    .select('meeting_id, account_id, requested_by, external_id, phase, max_minutes, recording_started_at, ended_at')
    .in('meeting_id', noteIds);
  const rows = (Array.isArray(bots) ? bots : []) as {
    meeting_id: string;
    account_id: string;
    requested_by: string | null;
    external_id: string | null;
    phase: string;
    recording_started_at: string | null;
    ended_at: string | null;
  }[];

  // A note that is already finished, or already failed, is left alone. With a shared bot some of
  // them can be done and others not, so they are filtered one at a time rather than all or none.
  const waiting = rows.filter((r) => r.phase !== 'ready' && r.phase !== 'failed');
  if (waiting.length === 0) return reply({ ok: true, ignored: true });

  // THE SAME DELIVERY IS NOT ACTED ON TWICE. Added 2026-12-22 by the second audit.
  //
  // The signature check proves this event came from the service and is less than five minutes
  // old. It does NOT prove it has not been seen before, and until now nothing did: the delivery
  // id was read, signed over and thrown away. Inside that five-minute window the same event could
  // be sent again and again, and each time Gyan would fetch the recording and upload it again.
  //
  // WHY THIS GUARD IS HERE AND NOT AT THE TOP OF THE FUNCTION, which is the subtle part and the
  // thing to not "tidy up" later:
  //
  //   A PHASE EVENT IS DELIBERATELY NOT CLAIMED. The phase branch above answers 500 when a write
  //   fails, on purpose, so that the service tries again -- and a retry arrives carrying THE SAME
  //   delivery id. Claim it at the top of the function and that retry is refused as a replay, and
  //   the note it was trying to rescue sits on "Joining" for ever with nothing to say why. That
  //   is a worse outcome than the one being prevented, and `record_bot_phase` only ever moves a
  //   note forwards, so replaying a phase event changes nothing anyway.
  //
  //   A RECORDING EVENT IS CLAIMED, because this branch answers 202 -- which the service reads as
  //   success, so it never retries this one by itself. There is no legitimate second delivery to
  //   protect, and a second one costs a download and an upload racing the first to write the
  //   same file.
  //
  // What it does NOT cost is money: the service charges for the call, not for our fetching of it.
  // This is about two copies of the same work, not about a bill.
  if (event.deliveryId) {
    const { data: firstTime, error: claimError } = await admin.rpc('claim_webhook', {
      p_id: event.deliveryId,
      p_source: 'bot',
    });
    if (!claimError && firstTime === false) {
      console.error('bot webhook was a repeat of one already handled');
      return reply({ ok: true, ignored: true });
    }
    // A claim that could not be written is let through. This is a guard against doing the same
    // work twice, and it must not become a new way for a finished recording to be lost.
  }

  const work = (async () => {
    const notes: SharedNote[] = [];
    for (const row of waiting) {
      // Who the transcript is bought for. The person who sent the bot, or -- if they have since
      // been deleted -- the account owner, which is what claim_recap already does for an automatic
      // send. Worked out per note, because with a shared bot the notes are on different accounts.
      let actingFor = row.requested_by;
      if (!actingFor) {
        const { data: owner } = await admin
          .from('accounts')
          .select('owner_id')
          .eq('id', row.account_id)
          .maybeSingle();
        actingFor = (owner as { owner_id?: string } | null)?.owner_id ?? null;
      }
      const noteId = row.meeting_id;
      notes.push({
        noteId,
        accountId: row.account_id,
        // Gyan's own measurement, used only when the service does not say how long the recording
        // is. Without it a recording of unknown length would be logged as costing nothing, which
        // would quietly under-count the bill and let the daily caps drift.
        fallbackSeconds: secondsBetween(row.recording_started_at, row.ended_at),
        startTranscript: async () => {
          if (!actingFor) return;
          // The ordinary transcript step, through its own trusted-internal door. There is nobody
          // sitting here waiting, so there is no login to pass on -- the project's secret key says
          // this is our own server, and claim_transcription still checks in SQL that the person
          // named is really on the note's account.
          await fetch(`${url.replace(/\/+$/, '')}/functions/v1/transcribe`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${secretKey}`,
              apikey: secretKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ meeting_id: noteId, user_id: actingFor }),
          });
        },
      });
    }

    await runSharedBotRecording({
      db: admin,
      files: {
        upload: (path, body, contentType) =>
          admin.storage.from(BUCKET).upload(path, body, { contentType, upsert: true }),
      },
      provider,
      externalId: waiting[0].external_id ?? event.externalId,
      apiKey: botKey,
      notes,
    });
  })();
  EdgeRuntime.waitUntil(work);

  return reply({ ok: true, accepted: true, notes: waiting.length }, 202);
});

/**
 * The note ids a lookup handed back.
 *
 * bot_note_for_event used to return one uuid and now returns a set of them, which Supabase hands
 * over as an array of rows. BOTH shapes are read, because a function that has been replaced in a
 * migration is not the same thing as a database that has had that migration pushed -- and a
 * webhook that silently stopped matching anything would look exactly like a bot that never ran.
 */
function readNoteIds(data: unknown): string[] {
  const out: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) && !out.includes(value)) {
      out.push(value);
    }
  };
  if (typeof data === 'string') {
    add(data);
  } else if (Array.isArray(data)) {
    for (const row of data) {
      if (typeof row === 'string') add(row);
      else if (row && typeof row === 'object') {
        // A set-returning function with one unnamed output column comes back keyed by the
        // function's own name.
        for (const value of Object.values(row as Record<string, unknown>)) add(value);
      }
    }
  }
  return out;
}

/** How long the bot was recording, by Gyan's own clock. Null when it cannot be worked out. */
function secondsBetween(from: string | null, to: string | null): number | null {
  const started = from ? Date.parse(from) : NaN;
  // The call may have ended a moment ago without that having been written down yet.
  const finished = to ? Date.parse(to) : Date.now();
  if (!Number.isFinite(started) || !Number.isFinite(finished) || finished < started) return null;
  return Math.round((finished - started) / 1000);
}

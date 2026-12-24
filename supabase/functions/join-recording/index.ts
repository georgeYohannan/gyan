// Supabase server function: joins the pieces of a browser recording into one file.
//
// Called twice in the ordinary life of a recording: once when somebody presses Stop, and once
// more if a tab closed and they press "Finish it" on Home. Both are the same job, so both are
// the same call.
import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  RATE_LIMIT_MESSAGE,
  RateLimited,
  UUID,
  corsFor,
  pickKey,
  underRateLimit,
} from '../_shared/guard.ts';
import { isPathInsideAccount } from '../_shared/paths.ts';
import { runJoin } from './pipeline.ts';
import {
  CONTAINERS,
  containerFor,
  isRecordingKind,
  KINDS,
  MAX_JOINED_BYTES,
} from './settings.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Response | Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const BUCKET = 'notes-files';

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = pickKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const authHeader = req.headers.get('Authorization');
  if (!url || !publicKey || !secretKey) return reply({ error: 'server_not_set_up' }, 500);
  if (!authHeader) return reply({ error: 'not_signed_in' }, 401);

  let meetingId: string | undefined;
  try {
    const body = (await req.json()) ?? {};
    meetingId = body.meeting_id;
  } catch {
    /* handled below */
  }
  if (!meetingId || !UUID.test(meetingId)) return reply({ error: 'bad_request' }, 400);

  // A PERSON, ALWAYS. Unlike transcribe and summarize, this function has no trusted-internal
  // door: nothing on the server ever needs to join a recording by itself, and every caller is
  // somebody who pressed Stop or Finish it. Not adding a door nobody needs is the cheapest way
  // to keep one from being misused later.
  const asUser = createClient(url, publicKey, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authError } = await asUser.auth.getUser();
  if (authError || !auth.user) return reply({ error: 'not_signed_in' }, 401);
  const userId = auth.user.id;

  // Asked with THEIR login, so the database rules decide what they can see. Somebody who cannot
  // read the note gets nothing back to tell them it exists.
  const { data: visible } = await asUser
    .from('meetings')
    .select('id, account_id, source, status, created_by')
    .eq('id', meetingId)
    .maybeSingle();
  if (!visible) return reply({ error: 'not_allowed' }, 403);
  const note = visible as { account_id: string; source: string; status: string; created_by: string | null };
  // CHANGED (prompt 17): a phone recording is joined by this same function. Still a hard gate --
  // an upload, a bot note or pasted text has no pieces to join and must not be able to ask.
  if (!isRecordingKind(note.source)) return reply({ error: 'not_allowed' }, 403);
  const kind = KINDS[note.source];

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // JOINING IS COUNTED AS JOINING, NOT AS TRANSCRIBING. Changed 2026-12-22 by the second audit.
  //
  // This used to count against `transcribe`, which is 30 a person an hour -- and a long recording
  // calls this function up to 24 times, once per block of pieces it glues together (MOST_CALLS in
  // src/lib/browser-recording.ts). So ONE two-hour meeting could eat eighty per cent of that
  // person's transcription allowance for the hour before a single second of audio had been sent
  // anywhere, and the next thing they tried would be refused with "Gyan is catching up".
  //
  // Joining costs nothing: it reads pieces out of our own bucket and writes one file back. The
  // paid step is the transcription at the end, and `transcribe` counts that itself -- so the old
  // arrangement was charging a paid allowance for free work, up to twenty-four times over.
  //
  // The new kind is generous for the same reason: it is here to stop a loop, not to get in the
  // way of a long meeting. Its numbers live in `security_settings` like every other limit.
  try {
    await underRateLimit(admin, 'join_recording', userId, note.account_id);
  } catch (e) {
    if (e instanceof RateLimited) return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
    throw e;
  }

  // THE CONSENT IS CHECKED HERE, BEFORE THE NOTE IS EVER QUEUED.
  //
  // The database refuses a recording with no consent on it at all, but it deliberately does not
  // pin the exact wording -- a lawyer rewording a DRAFT sentence must not need a migration, and
  // must not silently refuse every recording until one is pushed. So the pair is verified here
  // against the wording this release actually shipped. A recording made against stale or forged
  // wording never becomes a note.
  const { data: recordingRow } = await admin
    .from('browser_recordings')
    .select('consent_version, consent_text_hash, recorded_by, seconds_recorded, mime_type')
    .eq('meeting_id', meetingId)
    .maybeSingle();
  const recording = recordingRow as
    | {
        consent_version?: string;
        consent_text_hash?: string;
        recorded_by?: string | null;
        seconds_recorded?: number | null;
        mime_type?: string | null;
      }
    | null;
  if (!recording) return reply({ error: 'not_allowed' }, 403);
  // Compared against THIS KIND's wording. A phone confirmation is a different statement from a
  // browser one, so they get separate versions and separate fingerprints -- and checking one
  // against the other would refuse every recording of the other kind.
  if (
    recording.consent_version !== kind.consentVersion ||
    recording.consent_text_hash !== kind.consentHash
  ) {
    return reply(
      {
        ok: false,
        message:
          'Gyan has changed what it asks you to confirm before recording. This recording cannot be written up. Please reload and record again.',
      },
      409,
    );
  }

  // The same path check the transcript and summary steps do, for the same reason: everything
  // below reads with the service key, which skips every storage rule.
  // WHAT IT WAS RECORDED IN, asked of the recording rather than guessed from its source. The
  // Record screen makes a 'phone' recording in a browser too, and a browser writes WebM.
  const container = containerFor(recording.mime_type);

  if (!isPathInsideAccount(`${note.account_id}/${meetingId}/${container.fileName}`, note.account_id)) {
    return reply({ error: 'not_allowed' }, 403);
  }

  const result = await runJoin({
    admin: admin as never,
    meetingId,
    accountId: note.account_id,
    bucket: BUCKET,
    maxParts: container.maxParts,
    maxBytes: MAX_JOINED_BYTES,
    fileName: container.fileName,
    contentType: container.contentType,
    partExtension: container.partExtension,
    secondsPerPart: container.secondsPerPart,
    // THE REAL LENGTH, for a phone. Its pieces are measured in bytes, so the piece arithmetic
    // would be meaningless; the recording's own row already holds the seconds the app counted
    // while it was being made. A browser leaves this off and the pieces say how long it is.
    // Asked of the CONTAINER, for the same reason: an MPEG-4 piece is two megabytes and says
    // nothing about time, so the length the app counted while recording is the only real
    // figure. A WebM piece is five seconds of audio and the pieces can say it themselves.
    knownSeconds:
      container === CONTAINERS.mp4 && typeof recording.seconds_recorded === 'number'
        ? recording.seconds_recorded
        : undefined,
    recordedBy: recording.recorded_by ?? note.created_by ?? userId,
    // Chained the way the recap is chained off the summary: our own server calling our own
    // server, carrying the project's secret key, naming the person it is acting for.
    startTranscription: async (id, actingFor) => {
      const started = await fetch(`${url}/functions/v1/transcribe`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ meeting_id: id, user_id: actingFor }),
      });
      if (!started.ok) {
        // Written down, never shown. The note is queued, so it can be retried from its own page.
        console.error('join-recording: transcribe refused', started.status);
      }
    },
  });

  if (!result.ok) {
    if (result.reason === 'no_parts') {
      // Nothing was recorded. The note is failed rather than left at Uploading for ever, and a
      // failed note never counts toward the month.
      await admin.rpc('fail_browser_recording', { p_meeting_id: meetingId, p_message: result.message });
      return reply({ ok: false, message: result.message }, 200);
    }
    return reply({ ok: false, message: result.message }, 502);
  }

  // A LONG RECORDING IS NOT FINISHED IN ONE CALL, and this is how it says so.
  //
  // This call joined a block and wrote it down; the rest is still to do. A 200 with `done: false`
  // rather than an error, because nothing went wrong -- the work is simply bigger than one call's
  // budget, which is exactly the thing that used to kill this function outright. The app calls
  // again, and so does "Finish it" on Home, so a closed tab carries on from the same place.
  if (!result.done) {
    console.log('join-recording: block written', result.joinedParts, 'of', result.totalParts);
    return reply({ ok: true, done: false, joined_parts: result.joinedParts, total_parts: result.totalParts });
  }

  console.log('join-recording: finished', result.parts, 'pieces', result.bytes, 'bytes');
  return reply({ ok: true, done: true, seconds: result.seconds, parts: result.parts });
});

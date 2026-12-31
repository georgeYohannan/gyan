// Supabase server function: copies customers' recordings somewhere Supabase does not control.
//
// IT IS A DRY RUN UNLESS ASKED OUT LOUD, the same as `retention`. Called with nothing it copies
// NOTHING and reports what it would do: { "confirm": true } to actually copy.
//
// WHY THIS EXISTS AT ALL, which is the most important comment in the file. Supabase's backups
// page says this about every plan they sell, Enterprise included:
//
//     "Database backups do not include objects you store via the Storage API, as the database
//      only includes metadata about these objects."
//
// Every recording and every uploaded file in Gyan lives in the `notes-files` bucket. So the
// daily backup everyone assumes covers everything covers the ROWS and not the AUDIO. On the day
// somebody needs a restore, they get a list of notes whose recordings are gone -- a player that
// will not play, and a person who was told their meeting was safe.
//
// docs/launch-checklist.md has carried this since it was written as one of three things with
// "no owner and no date", and described it as the only item on the list that cannot be fixed
// afterwards. This is the owner.
//
// WHY IT IS NOT A SQL JOB. Databases cannot reach storage -- which is the very reason the
// recordings were never covered. The copying has to happen somewhere that can hold a file.
//
// WHAT IT DOES NOT DO, said plainly:
//   - It does not delete anything, anywhere, ever. There is no code path here that removes a
//     file. Tidying the far end up is a separate decision and is not taken by a backup.
//   - It does not restore. Putting a file back is a deliberate act done by a person who has read
//     docs/runbook.md, not something a nightly job should be able to do.
//   - It does not copy the database. Supabase's own daily backups do that.
//
// NOBODY CAN CALL THIS BUT OUR OWN SERVER, the same as the other two sweeps: it is opened with
// the project's secret key, which only the scheduled job holds -- and that job reads the key out
// of Supabase Vault rather than carrying it in plain text (audit-2, finding S2).
import { createClient } from 'npm:@supabase/supabase-js@2';

import { corsFor, isOurOwnServer, pickKey } from '../_shared/guard.ts';
import { signedRequest, targetFromEnv } from '../_shared/s3.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const BUCKET = 'notes-files';

/**
 * How many files one run will copy.
 *
 * A server function has a wall-clock budget and each file here is a download and an upload. The
 * limit is what makes a run that is killed part way through still useful: every file is written
 * down as it lands, so the next run picks up where this one stopped rather than starting again.
 * With a nightly job, 200 a night drains a backlog of a few thousand inside a fortnight and then
 * tracks the new ones easily.
 */
const DEFAULT_LIMIT = 200;

/** Files bigger than this are reported and skipped rather than risking the whole run on one. */
const BIGGEST = 200 * 1024 * 1024;

type Waiting = {
  object_id: string;
  path: string;
  size: number;
  source_updated_at: string;
};

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const authHeader = req.headers.get('Authorization');
  if (!url || !secretKey) return reply({ error: 'server_not_set_up' }, 500);
  if (!authHeader) return reply({ error: 'not_allowed' }, 401);

  // There is no person here, so there is nothing to check a person against. Only our own server
  // may run this, and the key is how it says so.
  if (!(await isOurOwnServer(authHeader, secretKey))) return reply({ error: 'not_allowed' }, 403);

  const target = targetFromEnv(Deno.env);
  if (!target) {
    // Said as a plain fact rather than an error, because "not set up yet" is a true and useful
    // answer to give a scheduled job on a project where the backup has not been turned on.
    return reply({
      backup: 'not_configured',
      meaning:
        'No off-site store is set up, so no recording is backed up anywhere. Set BACKUP_S3_ENDPOINT, ' +
        'BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID and BACKUP_S3_SECRET_ACCESS_KEY. See docs/runbook.md.',
    });
  }

  let body: { confirm?: unknown; limit?: unknown } = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    /* an empty body means a dry run, which is the safe default */
  }
  const reallyCopy = body.confirm === true;
  const limit = typeof body.limit === 'number' && body.limit > 0 ? Math.min(body.limit, 1000) : DEFAULT_LIMIT;

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  try {
    // Where things stand before this run, so the answer is readable on its own.
    const { data: healthRows, error: healthError } = await admin.rpc('backup_health');
    // Said out loud rather than swallowed. This error was being ignored, which is why the
    // 31 December failure surfaced one call later than it happened and looked like a fault in
    // `files_needing_backup` rather than in every call this function makes.
    if (healthError) throw new Error(`backup_health_failed: ${healthError.message}`);
    const health = Array.isArray(healthRows) ? healthRows[0] : healthRows;

    const { data: waitingRows, error: waitingError } = await admin.rpc('files_needing_backup', {
      p_limit: limit,
    });
    if (waitingError) throw new Error(`files_needing_backup_failed: ${waitingError.message}`);
    const waiting = (waitingRows ?? []) as Waiting[];

    if (!reallyCopy) {
      return reply({
        dry_run: true,
        would_copy: waiting.length,
        health,
        note: 'Nothing was copied. Send { "confirm": true } to actually copy.',
      });
    }

    let copied = 0;
    let bytes = 0;
    const skipped: { path: string; why: string }[] = [];

    for (const file of waiting) {
      if (file.size > BIGGEST) {
        skipped.push({ path: file.path, why: `larger than ${BIGGEST} bytes` });
        continue;
      }

      // 1. Fetch it out of Supabase Storage.
      const { data: blob, error: downloadError } = await admin.storage.from(BUCKET).download(file.path);
      if (downloadError || !blob) {
        // A file listed a moment ago and gone now is an ordinary race with the tidy-up sweep,
        // not a fault. It is reported rather than thrown, so one such file cannot stop the run.
        skipped.push({ path: file.path, why: `could not be read (${downloadError?.message ?? 'no data'})` });
        continue;
      }
      const payload = new Uint8Array(await blob.arrayBuffer());

      // 2. Put it in the other store, under the same path, so a restore is a straight copy back
      //    and nobody has to work out a mapping while a site is down.
      const put = await fetch(
        await signedRequest(target, 'PUT', `${BUCKET}/${file.path}`, payload, blob.type || 'application/octet-stream'),
      );
      if (!put.ok) {
        skipped.push({ path: file.path, why: `the store refused it (${put.status})` });
        continue;
      }

      // 3. Write it down IMMEDIATELY, one file at a time. See the note on DEFAULT_LIMIT: a run
      //    that is killed after this line has still made progress.
      const { error: recordError } = await admin.rpc('record_file_backup', {
        p_object_id: file.object_id,
        p_path: file.path,
        p_size: file.size,
        p_source_updated_at: file.source_updated_at,
        p_etag: put.headers.get('etag'),
      });
      if (recordError) {
        // The file IS safely copied; only the note of it failed. Say so exactly, because the
        // consequence is a harmless re-copy next run, not a missing backup.
        skipped.push({ path: file.path, why: `copied, but recording it failed (${recordError.message})` });
        continue;
      }

      copied += 1;
      bytes += file.size;
    }

    const { data: afterRows } = await admin.rpc('backup_health');
    const after = Array.isArray(afterRows) ? afterRows[0] : afterRows;

    return reply({
      copied,
      bytes,
      skipped,
      still_waiting: after?.files_waiting ?? null,
      health: after,
      note:
        (after?.files_waiting ?? 0) > 0
          ? 'There are more files waiting. The nightly job will keep going; nothing is wrong.'
          : 'Every file in the bucket has a copy off Supabase.',
    });
  } catch (error) {
    return reply({ error: 'backup_failed', detail: String(error instanceof Error ? error.message : error) }, 500);
  }
});

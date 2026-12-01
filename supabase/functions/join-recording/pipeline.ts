// Joining the pieces of a browser recording into one file, and queueing the note.
//
// WHAT THE APP CANNOT DO, AND WHY THIS EXISTS. While somebody is in a call their browser uploads
// a piece of audio every five seconds, each one its own small file. Something then has to read
// them all back and write one file -- and reading a private bucket back is a thing the app is
// deliberately not allowed to do, nor is queueing a note. Both belong to the server.
//
// THE PIECES ARE JOINED BY CONCATENATION, AND THAT IS NOT A SHORTCUT. A piece from the browser's
// recorder is a literal slice of one continuous stream: the first carries the file's header and
// each one after it carries more of the same stream. Put back together in order they are the file
// the browser would have produced in one go, byte for byte.
//
// IT STOPS AT THE FIRST GAP, DELIBERATELY. If piece 40 never arrived, pieces 41 onwards are the
// middle of a stream whose previous part is missing, and gluing them on makes a file that plays
// to minute three and then goes wrong -- the worst outcome, because it looks fine until somebody
// listens. Stopping at the gap gives a recording that is honestly shorter.

export type JoinDeps = {
  admin: {
    rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
    from(table: string): {
      select(columns: string): {
        eq(column: string, value: unknown): {
          maybeSingle(): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
        };
      };
    };
    storage: {
      from(bucket: string): {
        list(
          prefix: string,
          options?: Record<string, unknown>,
        ): PromiseLike<{ data: { name: string }[] | null; error: { message?: string } | null }>;
        download(path: string): PromiseLike<{ data: Blob | null; error: { message?: string } | null }>;
        upload(
          path: string,
          body: Blob | Uint8Array,
          options?: Record<string, unknown>,
        ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
        remove(paths: string[]): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
      };
    };
  };
  meetingId: string;
  accountId: string;
  bucket: string;
  maxParts: number;
  maxBytes: number;
  fileName: string;
  contentType: string;
  /** Starts the transcript once the file exists. Injected so the tests need no network. */
  startTranscription: (meetingId: string, userId: string) => Promise<void>;
  recordedBy: string;
};

export type JoinResult =
  | { ok: true; seconds: number; bytes: number; parts: number }
  | { ok: false; reason: 'no_parts' | 'join_failed'; message: string };

/** Plain words. Never the store's own reply, which can carry a path into a crash report. */
const MESSAGES = {
  noParts:
    'Gyan did not get any sound from that recording, so there is nothing to write up. Nothing has been counted against your plan.',
  joinFailed:
    'Gyan saved your recording but could not put it together just now. Open the note from Home and press Retry.',
} as const;

/** 000007.webm -> 7. Anything else -> undefined, so a stray file cannot be read as a piece. */
export function partNumber(name: string): number | undefined {
  const match = /^(\d{6})\.webm$/.exec(name);
  if (!match) return undefined;
  const n = Number(match[1]);
  return Number.isInteger(n) ? n : undefined;
}

/**
 * The run of pieces starting at zero, with nothing missing.
 *
 * Takes the numbers it was given in any order and hands back the longest unbroken run from the
 * beginning. A gap ends the recording there; pieces past the gap are dropped rather than glued
 * onto a stream whose previous part is missing.
 */
export function contiguousRun(numbers: number[], max: number): number[] {
  const have = new Set(numbers);
  const run: number[] = [];
  for (let i = 0; i < max; i++) {
    if (!have.has(i)) break;
    run.push(i);
  }
  return run;
}

export async function runJoin(deps: JoinDeps): Promise<JoinResult> {
  const { admin, meetingId, accountId, bucket, fileName, contentType } = deps;
  const folder = `${accountId}/${meetingId}/parts`;

  // 1. Which pieces are really there? Asked of the store, not of the count in the database:
  //    the count can be behind if the last few calls to it failed, and the store is the truth.
  const listed = await admin.storage.from(bucket).list(folder, { limit: deps.maxParts, sortBy: { column: 'name', order: 'asc' } });
  if (listed.error || !listed.data) {
    return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
  }

  const numbers = listed.data
    .map((row) => partNumber(row.name))
    .filter((n): n is number => n !== undefined);
  const run = contiguousRun(numbers, deps.maxParts);
  if (run.length === 0) {
    return { ok: false, reason: 'no_parts', message: MESSAGES.noParts };
  }

  // 2. Read them back in order and glue them together.
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let joined = 0;
  for (const index of run) {
    const path = `${folder}/${String(index).padStart(6, '0')}.webm`;
    const got = await admin.storage.from(bucket).download(path);
    if (got.error || !got.data) {
      // A piece the store listed and will not hand back. Everything before it is still a
      // recording, so the recording ends here rather than failing.
      break;
    }
    const part = new Uint8Array(await got.data.arrayBuffer());
    if (bytes + part.byteLength > deps.maxBytes) break;
    chunks.push(part);
    bytes += part.byteLength;
    joined++;
  }
  if (joined === 0) {
    return { ok: false, reason: 'no_parts', message: MESSAGES.noParts };
  }

  const whole = new Uint8Array(bytes);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }

  // 3. Write the one file, beside the pieces, under the name the database already expects.
  const filePath = `${accountId}/${meetingId}/${fileName}`;
  const written = await admin.storage
    .from(bucket)
    .upload(filePath, whole, { contentType, upsert: true });
  if (written.error) {
    return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
  }

  // 4. Queue the note. From this moment it is an ordinary note and nothing downstream knows
  //    this source exists.
  const seconds = joined * 5;
  const { error: readyError } = await admin.rpc('browser_recording_ready', {
    p_meeting_id: meetingId,
    p_file_path: filePath,
    p_seconds: seconds,
  });
  if (readyError) {
    return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
  }

  // 5. The pieces have done their job. Tidied up AFTER the note is queued, never before: if
  //    tidying failed first, a recording would be deleted that nothing had yet been made from.
  const paths = run.slice(0, joined).map((i) => `${folder}/${String(i).padStart(6, '0')}.webm`);
  await admin.storage
    .from(bucket)
    .remove(paths)
    .then(
      () => undefined,
      () => undefined,
    );

  // 6. Start the transcript, exactly as an upload does.
  await deps.startTranscription(meetingId, deps.recordedBy).catch(() => undefined);

  return { ok: true, seconds, bytes, parts: joined };
}

export { MESSAGES as JOIN_MESSAGES };

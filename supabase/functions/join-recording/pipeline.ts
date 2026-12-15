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
// IT NOW JOINS TWO KINDS OF RECORDING (prompt 17), and the difference is worth stating because
// the argument above is only half true of the second one. A browser's pieces are slices of one
// live stream. A PHONE's pieces are two-megabyte slices of one finished .m4a file, cut up after
// the recorder closed it -- so concatenation is not merely safe there, it is exact: the joined
// bytes ARE the file that was on the phone. What the two have in common is the only thing this
// function relies on: piece n followed by piece n+1 reproduces the original bytes.
//
// So three things that used to be written in here are now handed in: the extension the pieces
// carry, how many seconds they add up to, and -- for a phone -- the real recorded length, which
// is already known and is not `pieces x 5`.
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
  /** The extension the pieces carry: '.webm' for a browser, '.m4a' for a phone. */
  partExtension: string;
  /**
   * How long the recording really is, in seconds, when that is already known.
   *
   * A browser recording leaves this undefined and the length is worked out from the pieces,
   * because each one IS five seconds of audio. A phone recording passes the real figure, because
   * its pieces are measured in bytes and `pieces x 5` would be a number with no meaning -- it
   * would tell the database a twelve-minute recording was a minute long, and the note would show
   * the wrong length for ever.
   */
  knownSeconds?: number;
  /** Seconds in one piece, used only when `knownSeconds` is not given. */
  secondsPerPart: number;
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

/**
 * 000007.webm -> 7. Anything else -> undefined, so a stray file cannot be read as a piece.
 *
 * The extension is checked rather than ignored, and that is not fussiness: both kinds of
 * recording put their pieces in a folder named the same way, so a function that accepted any
 * extension could join a phone recording's pieces into a file called meeting.webm, or the other
 * way round. The result would upload, queue and transcribe to nonsense.
 */
export function partNumber(name: string, ext: string = '.webm'): number | undefined {
  // The extension is ours, never anybody's input, but it is escaped anyway rather than trusted
  // to contain no regular-expression characters.
  const safe = ext.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^(\\d{6})${safe}$`).exec(name);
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
  const { admin, meetingId, accountId, bucket, fileName, contentType, partExtension } = deps;
  const folder = `${accountId}/${meetingId}/parts`;
  const named = (index: number) => `${folder}/${String(index).padStart(6, '0')}${partExtension}`;

  // 1. Which pieces are really there? Asked of the store, not of the count in the database:
  //    the count can be behind if the last few calls to it failed, and the store is the truth.
  const listed = await admin.storage.from(bucket).list(folder, { limit: deps.maxParts, sortBy: { column: 'name', order: 'asc' } });
  if (listed.error || !listed.data) {
    return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
  }

  const numbers = listed.data
    .map((row) => partNumber(row.name, partExtension))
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
    const got = await admin.storage.from(bucket).download(named(index));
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
  // The real length when it is known, and the piece arithmetic when it is not. See `knownSeconds`.
  const seconds =
    typeof deps.knownSeconds === 'number' && Number.isFinite(deps.knownSeconds) && deps.knownSeconds > 0
      ? Math.round(deps.knownSeconds)
      : joined * deps.secondsPerPart;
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
  const paths = run.slice(0, joined).map(named);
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

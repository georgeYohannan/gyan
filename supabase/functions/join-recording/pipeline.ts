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
//
// ---------------------------------------------------------------------------------------------
// WHY THIS FILE WAS REWRITTEN (the founder's recording, 2026-12-19)
//
// The founder recorded 13 minutes 45 seconds. All 165 pieces reached the bucket. Then this
// function was KILLED BY THE PLATFORM half way through and the note sat at "uploading" for ever:
//
//     {"code":"WORKER_RESOURCE_LIMIT", "message":"Function failed due to not having enough
//      compute resources"}   http=546   after 127 seconds
//
// The cause was the shape of the old loop: it downloaded the pieces ONE AT A TIME, 165 round
// trips, inside a single call. Supabase gives a function 150 seconds of wall clock on the free
// plan and about 2 seconds of CPU (https://supabase.com/docs/guides/functions/limits), and 165
// serial downloads does not fit in that. It was never a clean cliff either -- a 191-piece
// recording the day before happened to survive -- so this failed as a coin flip, which is worse
// than failing every time, because it looks like bad luck rather than a bug.
//
// It was also nowhere near enough for what the plans sell. At one piece per five seconds a
// 60-minute meeting is 720 pieces and a 240-minute one is 2,880.
//
// TWO CHANGES FIX IT, and they are different in kind.
//
//   1. THE PIECES ARE FETCHED IN PARALLEL, in small batches. This is what turns 165 round trips
//      from two minutes into a few seconds. The pieces are still ACCUMULATED strictly in order,
//      one after another, so every rule above -- stop at the first gap, stop at the ceiling --
//      is unchanged. Only the fetching overlaps; the arithmetic is as serial as it ever was.
//
//   2. A LONG RECORDING IS JOINED IN BLOCKS, ACROSS SEVERAL CALLS. Parallel fetching alone still
//      will not put 2,880 pieces together inside one call's budget, and no amount of tuning makes
//      that safe. So a recording longer than one block is joined a block at a time: each call
//      writes `blocks/<first>_<last>.webm` and returns "not done yet", and the caller comes back.
//      The last call glues the handful of blocks into the finished file.
//
//      THE PROGRESS IS KEPT IN THE NAMES OF THE BLOCKS THEMSELVES, not in a column. A block is
//      called after the pieces it covers, so listing the blocks folder says exactly how far the
//      join got. That means no migration, and it means a call that dies half way is simply
//      redone -- nothing is corrupted by trying again, because a block is only ever written
//      whole.
//
// A SHORT RECORDING NEVER TOUCHES ANY OF THIS. If the whole thing fits in one block -- which is
// every ordinary meeting -- it is joined straight into the finished file exactly as before, in
// one call, with no blocks written at all. That is the common path and it stayed simple.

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
  /**
   * The most pieces one call will join before it writes a block and hands back.
   *
   * Not a limit on the recording -- a longer one simply takes more calls. It is a limit on how
   * much work is risked in a single call, because a call that is killed loses everything it had
   * not yet written down. See `BLOCK_PARTS` for why the number is what it is.
   */
  blockParts?: number;
  /** How many pieces are fetched at once. See `BATCH`. */
  batchSize?: number;
  /**
   * How long this call may spend fetching before it stops and writes down what it has.
   *
   * The platform kills a call that overruns and everything unwritten is lost with it, so this
   * stops first, on purpose, while there is still time to write a block. See `BUDGET_MS`.
   */
  budgetMs?: number;
  /** The clock. Injected so a test can drive the budget without waiting. */
  now?: () => number;
};

/**
 * How many pieces are fetched at once.
 *
 * Sixteen rather than "all of them" because the pieces are held in memory until they are written
 * out, and because a bucket answers a sensible number of requests better than a thousand. It is
 * the difference between 165 round trips end to end and eleven.
 */
const BATCH = 16;

/**
 * The most pieces one call joins before writing a block and handing back.
 *
 * Three hundred is twenty-five minutes of audio. It is chosen to be comfortably inside the
 * platform's budget rather than close to it: the whole point of blocks is that a call finishes
 * its work and writes it down, so sizing a block near the ceiling would bring back the failure
 * this is here to fix.
 *
 * It is also well above any ordinary meeting, so the common case is still one call.
 */
const BLOCK_PARTS = 300;

/**
 * How long one call may spend fetching before it stops and writes down what it has.
 *
 * Ninety seconds against the free plan's 150. The gap is for the work that happens AFTER
 * fetching stops -- gluing, uploading, queueing -- which must not be cut off half way.
 */
const BUDGET_MS = 90_000;

export type JoinResult =
  /** Finished: the one file exists and the note is queued. */
  | { ok: true; done: true; seconds: number; bytes: number; parts: number }
  /** A block was written. There is more to do; ask again. */
  | { ok: true; done: false; joinedParts: number; totalParts: number }
  | { ok: false; reason: 'no_parts' | 'join_failed'; message: string };

/** Plain words. Never the store's own reply, which can carry a path into a crash report. */
const MESSAGES = {
  noParts:
    'Gyan did not get any sound from that recording, so there is nothing to write up. Nothing has been counted against your plan.',
  joinFailed:
    'Gyan saved your recording but could not put it together just now. Your recording is safe -- open Home and press “Finish it” to carry on.',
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

/** What a block is called: the first and last piece it holds. `000000_000299.webm`. */
export function blockName(first: number, last: number, ext: string = '.webm'): string {
  return `${String(first).padStart(6, '0')}_${String(last).padStart(6, '0')}${ext}`;
}

/**
 * `000000_000299.webm` -> { first: 0, last: 299 }. Anything else -> undefined.
 *
 * This is the only record of how far a long join got, so it is read strictly: a name that is not
 * exactly a block's name is not a block, and a block that runs backwards is not one either.
 */
export function parseBlock(name: string, ext: string = '.webm'): { first: number; last: number } | undefined {
  const safe = ext.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^(\\d{6})_(\\d{6})${safe}$`).exec(name);
  if (!match) return undefined;
  const first = Number(match[1]);
  const last = Number(match[2]);
  if (!Number.isInteger(first) || !Number.isInteger(last) || last < first) return undefined;
  return { first, last };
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

/**
 * The blocks that join up from piece zero, in order, and how many pieces they cover between them.
 *
 * The same argument as `contiguousRun` and for the same reason: a block whose previous block is
 * missing cannot be glued on, because the stream it continues is not there. Anything after a gap
 * is ignored and will simply be built again.
 */
export function blocksInOrder(
  blocks: { first: number; last: number }[],
): { ordered: { first: number; last: number }[]; covered: number } {
  const byFirst = new Map<number, { first: number; last: number }>();
  for (const block of blocks) {
    // A duplicate covering the same ground: keep the longer one, so a retry that got further wins.
    const seen = byFirst.get(block.first);
    if (!seen || block.last > seen.last) byFirst.set(block.first, block);
  }
  const ordered: { first: number; last: number }[] = [];
  let next = 0;
  for (;;) {
    const block = byFirst.get(next);
    if (!block) break;
    ordered.push(block);
    next = block.last + 1;
  }
  return { ordered, covered: next };
}

/**
 * Runs `work` over every item, `limit` at a time, and gives back the answers IN THE ORDER THE
 * ITEMS CAME IN -- never the order they happened to finish.
 *
 * The order is the whole point. Audio glued together in the order the network answered would be
 * a meeting with its sentences shuffled, which is a far worse failure than a slow join, and a
 * silent one.
 */
export async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  work: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const runners = new Array(Math.max(1, Math.min(limit, items.length))).fill(0).map(async () => {
    for (;;) {
      const mine = next++;
      if (mine >= items.length) return;
      out[mine] = await work(items[mine], mine);
    }
  });
  await Promise.all(runners);
  return out;
}

/** What came back from reading a run of pieces: the bytes, and where it stopped. */
type Gathered = {
  chunks: Uint8Array[];
  bytes: number;
  /** How many of the asked-for pieces are really in `chunks`. */
  taken: number;
  /**
   * The AUDIO ends here: a piece would not come back, or the ceiling was reached. Whatever is
   * left in the folder is not part of the recording, so this finishes the join.
   */
  ended: boolean;
  /**
   * Time ran out with reading still to do. NOT the end of the audio -- told apart from `ended`
   * on purpose, because treating a clock as the end of a meeting would quietly hand somebody a
   * recording that stops in the middle and looks complete.
   */
  outOfTime: boolean;
};

/**
 * Reads a run of files back, in batches, and glues them in order until something says stop.
 *
 * THE FETCHING OVERLAPS AND THE ACCUMULATING DOES NOT, and that split is the important part. A
 * batch is fetched all at once, then walked strictly in order: the first one that will not come
 * back, or that would push past the ceiling, ends the recording there and nothing after it is
 * used. So the rules are exactly the serial ones; only the waiting is shared.
 */
async function gather(
  deps: JoinDeps,
  paths: string[],
  maxBytes: number,
  budgetUntil: number,
): Promise<Gathered> {
  const now = deps.now ?? (() => Date.now());
  const batchSize = Math.max(1, deps.batchSize ?? BATCH);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let taken = 0;
  let ended = false;
  let outOfTime = false;

  for (let at = 0; at < paths.length; at += batchSize) {
    const batch = paths.slice(at, at + batchSize);
    const got = await mapWithLimit(batch, batchSize, (path) =>
      Promise.resolve(deps.admin.storage.from(deps.bucket).download(path)),
    );

    for (const one of got) {
      if (one.error || !one.data) {
        // A piece the store listed and will not hand back. Everything before it is still a
        // recording, so the recording ends here rather than failing.
        ended = true;
        break;
      }
      const part = new Uint8Array(await one.data.arrayBuffer());
      if (bytes + part.byteLength > maxBytes) {
        ended = true;
        break;
      }
      chunks.push(part);
      bytes += part.byteLength;
      taken++;
    }
    if (ended) break;

    // OUT OF TIME. Stop while there is still room to write down what we have: the platform kills
    // a call that overruns, and everything not yet written is lost with it.
    if (at + batchSize < paths.length && now() >= budgetUntil) {
      outOfTime = true;
      break;
    }
  }

  return { chunks, bytes, taken, ended, outOfTime };
}

/** One buffer from many, in order. */
function glue(chunks: Uint8Array[], bytes: number): Uint8Array {
  const whole = new Uint8Array(bytes);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }
  return whole;
}

export async function runJoin(deps: JoinDeps): Promise<JoinResult> {
  const { admin, meetingId, accountId, bucket, fileName, contentType, partExtension } = deps;
  const now = deps.now ?? (() => Date.now());
  const budgetUntil = now() + (deps.budgetMs ?? BUDGET_MS);
  const blockParts = Math.max(1, deps.blockParts ?? BLOCK_PARTS);

  const folder = `${accountId}/${meetingId}/parts`;
  const blockFolder = `${accountId}/${meetingId}/blocks`;
  const named = (index: number) => `${folder}/${String(index).padStart(6, '0')}${partExtension}`;
  const blockPath = (first: number, last: number) => `${blockFolder}/${blockName(first, last, partExtension)}`;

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

  // 2. How far did an earlier call get? Read off the names of the blocks it left behind.
  //
  //    A SHORT RECORDING NEVER ASKS. If the whole thing fits in one block there is nothing to
  //    resume and no blocks were ever written, so the common case keeps its one round trip.
  let done: { first: number; last: number }[] = [];
  let covered = 0;
  if (run.length > blockParts) {
    const blocks = await admin.storage.from(bucket).list(blockFolder, { limit: deps.maxParts, sortBy: { column: 'name', order: 'asc' } });
    if (blocks.error) {
      return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
    }
    const parsed = (blocks.data ?? [])
      .map((row) => parseBlock(row.name, partExtension))
      .filter((b): b is { first: number; last: number } => b !== undefined);
    const inOrder = blocksInOrder(parsed);
    done = inOrder.ordered;
    covered = Math.min(inOrder.covered, run.length);
  }

  // 3. Everything still to read, and whether it fits in this call.
  const remaining = run.slice(covered);
  const thisCall = remaining.slice(0, blockParts);

  const got = await gather(deps, thisCall.map(named), deps.maxBytes, budgetUntil);
  if (got.taken === 0) {
    // Nothing at all came back. When an earlier call had already written blocks that is a
    // failure to carry on, not a recording with no sound in it -- the sound is in the blocks.
    if (covered > 0) return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
    return { ok: false, reason: 'no_parts', message: MESSAGES.noParts };
  }

  // Is the audio complete? Either it genuinely ended -- a piece that would not come back, or the
  // ceiling -- or we read right through to the last piece. Running out of TIME is neither, which
  // is why `ended` and `outOfTime` are separate: a clock is not the end of a meeting.
  const readToEnd = covered + got.taken >= run.length;
  const finished = got.ended || readToEnd;

  // 4a. MORE TO COME: write this stretch down as a block and hand back. Nothing is queued and
  //     nothing is tidied away, because the recording is not finished yet.
  if (!finished) {
    const first = covered;
    const last = covered + got.taken - 1;
    const written = await admin.storage
      .from(bucket)
      .upload(blockPath(first, last), glue(got.chunks, got.bytes), { contentType, upsert: true });
    if (written.error) {
      return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
    }
    return { ok: true, done: false, joinedParts: last + 1, totalParts: run.length };
  }

  // 4b. THE LAST STRETCH. Put the finished file together: the blocks an earlier call wrote,
  //     then what was just read.
  let chunks = got.chunks;
  let bytes = got.bytes;
  let parts = got.taken;

  if (covered > 0) {
    // The blocks are few and large, so this is a handful of reads rather than thousands.
    const earlier = await gather(deps, done.map((b) => blockPath(b.first, b.last)), deps.maxBytes, budgetUntil);
    // TWO VERY DIFFERENT REASONS TO COME UP SHORT HERE, and telling them apart matters.
    //
    // A BLOCK THAT WILL NOT COME BACK cannot be skipped -- everything after it continues a
    // stream that is not there. Rather than write a corrupt file, say so and keep the pieces.
    if (earlier.taken < done.length && (!earlier.ended || earlier.taken === 0)) {
      return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
    }

    if (earlier.taken < done.length) {
      // THE CEILING, reached inside the blocks themselves. That really is the end of this
      // recording, so it finishes honestly shortened rather than failing -- and it MUST, because
      // no amount of asking again would ever get past it. A four-hour meeting comes to about
      // 57 MB against a 50 MB ceiling, so this is reachable rather than theoretical, and calling
      // it a failure would leave the longest recordings retrying for ever.
      chunks = earlier.chunks;
      bytes = earlier.bytes;
      parts = done[earlier.taken - 1].last + 1;
    } else {
      const room = deps.maxBytes - earlier.bytes;
      if (room <= 0) {
        chunks = earlier.chunks;
        bytes = earlier.bytes;
        parts = covered;
      } else {
        // Trim the tail to what is left of the ceiling, piece by piece, so the file is honestly
        // shorter rather than cut off mid-piece.
        let keptBytes = 0;
        let kept = 0;
        for (const chunk of got.chunks) {
          if (keptBytes + chunk.byteLength > room) break;
          keptBytes += chunk.byteLength;
          kept++;
        }
        chunks = [...earlier.chunks, ...got.chunks.slice(0, kept)];
        bytes = earlier.bytes + keptBytes;
        parts = covered + kept;
      }
    }
  }

  // 5. Write the one file, beside the pieces, under the name the database already expects.
  const filePath = `${accountId}/${meetingId}/${fileName}`;
  const written = await admin.storage
    .from(bucket)
    .upload(filePath, glue(chunks, bytes), { contentType, upsert: true });
  if (written.error) {
    return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
  }

  // 6. Queue the note. From this moment it is an ordinary note and nothing downstream knows
  //    this source exists.
  // The real length when it is known, and the piece arithmetic when it is not. See `knownSeconds`.
  const seconds =
    typeof deps.knownSeconds === 'number' && Number.isFinite(deps.knownSeconds) && deps.knownSeconds > 0
      ? Math.round(deps.knownSeconds)
      : parts * deps.secondsPerPart;
  const { error: readyError } = await admin.rpc('browser_recording_ready', {
    p_meeting_id: meetingId,
    p_file_path: filePath,
    p_seconds: seconds,
  });
  if (readyError) {
    return { ok: false, reason: 'join_failed', message: MESSAGES.joinFailed };
  }

  // 7. The pieces have done their job. Tidied up AFTER the note is queued, never before: if
  //    tidying failed first, a recording would be deleted that nothing had yet been made from.
  const paths = run.slice(0, parts).map(named);
  await admin.storage
    .from(bucket)
    .remove(paths)
    .then(
      () => undefined,
      () => undefined,
    );
  // And the blocks, which were only ever scaffolding.
  if (done.length > 0) {
    await admin.storage
      .from(bucket)
      .remove(done.map((b) => blockPath(b.first, b.last)))
      .then(
        () => undefined,
        () => undefined,
      );
  }

  // 8. Start the transcript, exactly as an upload does.
  await deps.startTranscription(meetingId, deps.recordedBy).catch(() => undefined);

  return { ok: true, done: true, seconds, bytes, parts };
}

export { MESSAGES as JOIN_MESSAGES };

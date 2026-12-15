/**
 * Getting the pieces of a recording off this computer and into the bucket, while the meeting is
 * still going on.
 *
 * THE RULE THIS FILE EXISTS TO KEEP: never lose a recording because a tab closed or the
 * connection dropped. Three things make that true, and all three are needed.
 *
 *   1. A piece is written to the computer's own storage BEFORE it is uploaded, and forgotten only
 *      after. So a piece is never only in a variable.
 *   2. Pieces are uploaded as they are made, not at the end. An hour-long meeting that dies at
 *      minute fifty has fifty minutes in the bucket, not nothing.
 *   3. Pieces go up IN ORDER, one at a time. Order is not needed for correctness -- the server
 *      joins by file name -- but it means a recording that stops early is missing its END rather
 *      than a hole in its middle, and a recording missing its end is still a recording.
 *
 * A failure to upload is not a failure to record. The queue keeps trying, the screen says the
 * pieces are safe on this computer, and recording carries on.
 *
 * IT SENDS TWO KINDS OF PIECE SINCE PROMPT 17, and the three things that differ between them are
 * injected rather than written in here:
 *
 *   - `contentType`, because a browser piece is audio/webm and a phone piece is audio/mp4.
 *   - `partExtension`, because the server joins by file name and must be able to tell them apart.
 *   - `secondsFor`, because rule 2 above is only true in a browser. A browser piece IS five
 *     seconds of audio, so the count of pieces times five is the length. A phone piece is two
 *     megabytes of a file that was finished before any of it went up, so the number of pieces
 *     says nothing about the length -- the real recorded seconds are already known and are passed
 *     in. Multiplying pieces by five there would have told the database a two-megabyte piece was
 *     five seconds long, and the plan's length limit would have been enforced against a number
 *     with no meaning.
 */
import { recordPart, partPath, PART_SECONDS } from '@/lib/browser-recording';
import type { Sendable } from '@/lib/recording-piece';
import { forgetPart, forgetRecording, keepPart, waitingParts } from '@/lib/recording-store';
import { uploadFile } from '@/lib/upload';

/** How long to wait before trying a piece again, growing to a ceiling. */
const BACKOFF_MS = [1000, 2000, 5000, 10000, 20000, 30000];

export type UploadState = {
  /** Pieces safely in the bucket. */
  uploaded: number;
  /** Pieces written down here and not yet in the bucket. */
  waiting: number;
  /** True once a piece has failed and is being retried, so the screen can say so. */
  struggling: boolean;
  /**
   * The plan's length limit in minutes, once the SERVER says this recording has passed it.
   *
   * WHY THE SERVER'S ANSWER IS CARRIED BACK AT ALL. The screen has its own clock and stops the
   * recording when that clock reaches the limit, which is the quick path. But a browser throttles
   * timers in a background tab and a laptop that goes to sleep stops them altogether, so the
   * screen's clock can run slow and a recording could quietly go past what the plan allows.
   * Every piece that lands asks the database, and the database counts real seconds of audio. It
   * was being thrown away; a browser test that set the limit to one minute is what found that.
   */
  overLimitMinutes?: number;
};

export type Uploader = {
  /** A new piece arrived from the recorder. */
  add(part: Sendable, index: number): void;
  /** Picks up pieces left behind by a tab that closed. */
  resume(): Promise<void>;
  /** Waits until everything kept here has reached the bucket, or `ms` has passed. */
  drain(ms: number): Promise<boolean>;
  /** Stops trying. Anything still waiting stays on this computer. */
  stop(): void;
  state(): UploadState;
  /** How many seconds of audio have reached the bucket. */
  secondsUploaded(): number;
};

export function makeUploader(
  accountId: string,
  meetingId: string,
  onState?: (state: UploadState) => void,
  deps: {
    upload?: typeof uploadFile;
    keep?: typeof keepPart;
    forget?: typeof forgetPart;
    forgetAll?: typeof forgetRecording;
    waiting?: typeof waitingParts;
    tell?: typeof recordPart;
    wait?: (ms: number) => Promise<void>;
    /** What one piece is, for the store. Defaults to the browser's. */
    contentType?: string;
    /** The extension the pieces are filed under, so the server can join the right ones. */
    partExtension?: string;
    /** How many seconds of audio this many uploaded pieces represents. See the note above. */
    secondsFor?: (uploaded: number) => number;
  } = {},
): Uploader {
  const upload = deps.upload ?? uploadFile;
  const keep = deps.keep ?? keepPart;
  const forget = deps.forget ?? forgetPart;
  const forgetAll = deps.forgetAll ?? forgetRecording;
  const waiting = deps.waiting ?? waitingParts;
  const tell = deps.tell ?? recordPart;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const contentType = deps.contentType ?? 'audio/webm';
  const partExtension = deps.partExtension ?? '.webm';
  const secondsFor = deps.secondsFor ?? ((done: number) => done * PART_SECONDS);

  const queue: { index: number; part: Sendable }[] = [];
  /**
   * Every piece number this uploader has ever accepted, queued or already sent.
   *
   * WHY A SET AND NOT JUST THE QUEUE. Picking up after a closed tab reads the pieces out of the
   * computer's own storage, and two of those reads can overlap -- a screen that mounts twice, or
   * Stop pressed while the first pick-up is still running. Both reads then see the same piece
   * with an empty queue, and both send it. The FILE is unharmed, because a piece always goes to
   * the same path, but the count is not: the database would be told about more seconds than were
   * recorded, and the plan's length limit would stop the recording early. Found by a test that
   * picked up twice on purpose.
   */
  const handled = new Set<number>();
  let uploaded = 0;
  let struggling = false;
  let overLimitMinutes: number | undefined;
  let pumping = false;
  let stopped = false;
  let attempt = 0;

  const state = (): UploadState => ({ uploaded, waiting: queue.length, struggling, overLimitMinutes });
  const announce = () => onState?.(state());

  async function pump(): Promise<void> {
    if (pumping || stopped) return;
    pumping = true;
    try {
      while (queue.length > 0 && !stopped) {
        const next = queue[0];
        try {
          await upload(partPath(accountId, meetingId, next.index, partExtension), next.part, contentType);
          queue.shift();
          uploaded++;
          attempt = 0;
          struggling = false;
          announce();
          // The piece is in the bucket, so the copy on this computer has done its job.
          await forget(meetingId, next.index);
          // Telling the database is allowed to fail -- the piece is already in the bucket, which
          // is the part that matters. What comes back is the database's own verdict on the
          // plan's length limit, counted from real seconds of audio rather than from a clock a
          // browser is free to throttle. It is carried back rather than discarded.
          const verdict = await tell(meetingId, uploaded, secondsFor(uploaded));
          if (typeof verdict === 'number' && verdict > 0) {
            overLimitMinutes = verdict;
            announce();
          }
        } catch {
          // RECORDING CARRIES ON. The piece stays at the front of the queue and stays on this
          // computer; only the sending is paused.
          struggling = true;
          announce();
          const pause = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
          attempt++;
          await wait(pause);
          if (stopped) break;
        }
      }
    } finally {
      pumping = false;
    }
    // A piece that arrived while the last one was being retried.
    if (queue.length > 0 && !stopped) void pump();
  }

  return {
    add(part, index) {
      if (stopped || handled.has(index)) return;
      handled.add(index);
      queue.push({ index, part });
      announce();
      // Written down first, uploaded second. The upload is deliberately not waited on, so a slow
      // connection cannot hold up the next piece arriving.
      //
      // A PIECE THAT IS ALREADY A FILE NEEDS NO WRITING DOWN. A browser hands over bytes in
      // memory, and those bytes have to reach storage before anything else happens or rule 1 is
      // broken. A phone's pieces were cut out of the recording on the phone and are files
      // already, so writing them down again would be copying a file on top of itself.
      if (part instanceof Blob) {
        void keep(meetingId, index, part, partExtension).then(
          () => pump(),
          () => pump(),
        );
      } else {
        void pump();
      }
    },

    async resume() {
      const left = await waiting(meetingId);
      for (const row of left) {
        if (handled.has(row.index)) continue;
        handled.add(row.index);
        queue.push(row);
      }
      queue.sort((a, b) => a.index - b.index);
      announce();
      await pump();
    },

    async drain(ms) {
      const until = Date.now() + ms;
      void pump();
      while (queue.length > 0 && Date.now() < until && !stopped) {
        await wait(200);
      }
      if (queue.length === 0) {
        await forgetAll(meetingId);
        return true;
      }
      return false;
    },

    stop() {
      stopped = true;
    },

    state,
    secondsUploaded: () => secondsFor(uploaded),
  };
}

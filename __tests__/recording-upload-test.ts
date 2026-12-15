/**
 * THE RULE: never lose a recording because a tab closed or the connection dropped.
 *
 * That is a claim about what happens when things go wrong, so it is tested by making them go
 * wrong -- a failing upload, a connection that comes back, a tab that closed mid-recording --
 * rather than by reading the code and agreeing with it.
 */
import type { Piece, Sendable } from '@/lib/recording-piece';
import { makeUploader, type UploadState } from '@/lib/recording-upload';

const ACCOUNT = '22222222-0000-4000-8000-000000000002';
const NOTE = '33333333-0000-4000-8000-000000000003';

const piece = (n: number) => new Blob([`piece ${n}`], { type: 'audio/webm' });

/** A stand-in for the bucket, the computer's own storage and the database, all recording calls. */
function harness(options: { failUploads?: number; failEvery?: (path: string) => boolean } = {}) {
  const uploadedPaths: string[] = [];
  const kept = new Map<number, Piece>();
  const forgotten: number[] = [];
  const told: { parts: number; seconds: number }[] = [];
  let forgotAll = false;
  let failsLeft = options.failUploads ?? 0;
  const order: string[] = [];

  return {
    uploadedPaths,
    kept,
    forgotten,
    told,
    order,
    get forgotAll() {
      return forgotAll;
    },
    deps: {
      upload: async (path: string) => {
        if (failsLeft > 0 || options.failEvery?.(path)) {
          failsLeft--;
          order.push(`upload-failed ${path}`);
          throw new Error('network');
        }
        order.push(`upload ${path}`);
        uploadedPaths.push(path);
      },
      keep: async (_m: string, index: number, part: Piece, ext: string = '.webm') => {
        order.push(`keep ${index}${ext === '.webm' ? '' : ` as ${ext}`}`);
        kept.set(index, part);
        // Hands back where it wrote it, as the real one does: on a phone that file IS the
        // thing the uploader sends, because bytes in memory cannot be uploaded there.
        return { uri: `file:///parts/${index}${ext}` };
      },
      forget: async (_m: string, index: number) => {
        order.push(`forget ${index}`);
        kept.delete(index);
        forgotten.push(index);
      },
      forgetAll: async () => {
        forgotAll = true;
      },
      waiting: async () => [] as { index: number; part: Sendable }[],
      // The real one answers with the plan's limit in minutes once a recording has passed it,
      // and undefined while it has not -- so the type has to allow both, or a test that returns
      // a verdict cannot be written.
      tell: async (_m: string, parts: number, seconds: number): Promise<number | undefined> => {
        told.push({ parts, seconds });
        return undefined;
      },
      // No real waiting, so a test about backoff does not take half a minute -- but it must
      // still yield to the event loop. Resolving instantly makes the retry loop a run of
      // microtasks, which starves every setTimeout in the process, and the test hangs for ever
      // rather than failing. (It did, once.)
      wait: () => new Promise<void>((r) => setTimeout(r, 0)),
    },
  };
}

/** Lets the queue get as far as it is going to get, without waiting on wall-clock time. */
const settle = async (rounds = 20) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('the ordinary case', () => {
  test('a piece is written down on this computer BEFORE it is uploaded, and forgotten after', async () => {
    const h = harness();
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    uploader.add(piece(0), 0);
    await uploader.drain(1000);

    // The order is the whole safety argument: at no moment does a piece exist only in a variable.
    expect(h.order).toEqual([
      'keep 0',
      `upload ${ACCOUNT}/${NOTE}/parts/000000.webm`,
      'forget 0',
    ]);
  });

  test('pieces go up in order, one at a time', async () => {
    const h = harness();
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    for (let i = 0; i < 5; i++) uploader.add(piece(i), i);
    await uploader.drain(2000);

    expect(h.uploadedPaths).toEqual([
      `${ACCOUNT}/${NOTE}/parts/000000.webm`,
      `${ACCOUNT}/${NOTE}/parts/000001.webm`,
      `${ACCOUNT}/${NOTE}/parts/000002.webm`,
      `${ACCOUNT}/${NOTE}/parts/000003.webm`,
      `${ACCOUNT}/${NOTE}/parts/000004.webm`,
    ]);
  });

  test('the database is told the running total, not an increment', async () => {
    const h = harness();
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    for (let i = 0; i < 3; i++) uploader.add(piece(i), i);
    await uploader.drain(2000);

    // Totals, so a call retried after a flaky connection cannot double-count.
    expect(h.told).toEqual([
      { parts: 1, seconds: 5 },
      { parts: 2, seconds: 10 },
      { parts: 3, seconds: 15 },
    ]);
  });

  test('once everything is up, nothing is left on this computer', async () => {
    const h = harness();
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    for (let i = 0; i < 3; i++) uploader.add(piece(i), i);
    const drained = await uploader.drain(2000);

    expect(drained).toBe(true);
    expect(h.kept.size).toBe(0);
    expect(h.forgotAll).toBe(true);
  });
});

describe('the connection drops', () => {
  test('A PIECE THAT CANNOT BE UPLOADED STAYS ON THIS COMPUTER', async () => {
    const h = harness({ failEvery: () => true });
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    uploader.add(piece(0), 0);
    await settle();
    await settle();
    uploader.stop();

    expect(h.uploadedPaths).toEqual([]);
    expect(h.kept.has(0)).toBe(true);
    expect(h.forgotten).toEqual([]);
  });

  test('and it is uploaded when the connection comes back, not dropped', async () => {
    // The first two goes fail, the third works -- which is a flaky connection, not a broken one.
    const h = harness({ failUploads: 2 });
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    uploader.add(piece(0), 0);
    const drained = await uploader.drain(2000);

    expect(drained).toBe(true);
    expect(h.uploadedPaths).toEqual([`${ACCOUNT}/${NOTE}/parts/000000.webm`]);
    expect(h.order.filter((o) => o.startsWith('upload-failed'))).toHaveLength(2);
  });

  test('RECORDING CARRIES ON WHILE UPLOADING IS STUCK', async () => {
    const h = harness({ failEvery: (path) => path.endsWith('000000.webm') });
    const states: UploadState[] = [];
    const uploader = makeUploader(ACCOUNT, NOTE, (s) => states.push(s), h.deps);

    // The first piece can never be sent. Four more arrive anyway, as they would in a real call.
    for (let i = 0; i < 5; i++) uploader.add(piece(i), i);
    await settle();
    await settle();
    uploader.stop();

    // Every one of them is safe on this computer, which is the thing that matters.
    expect([...h.kept.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
    // And the screen was told, so it can say "saved here, waiting to upload" rather than lying.
    expect(states.some((s) => s.struggling)).toBe(true);
    expect(states[states.length - 1].waiting).toBeGreaterThan(0);
  });

  test('a stuck recording does not claim to have finished uploading', async () => {
    const h = harness({ failEvery: () => true });
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    uploader.add(piece(0), 0);
    const drained = await uploader.drain(50);
    // Stopped on the way out, or the retry loop outlives the test and Jest cannot shut down.
    uploader.stop();

    expect(drained).toBe(false);
    expect(h.forgotAll).toBe(false);
  });
});

describe('the tab closed', () => {
  test('PIECES LEFT BEHIND ARE PICKED UP AND SENT', async () => {
    const h = harness();
    // Three pieces were written down last time and never uploaded.
    h.deps.waiting = async () => [
      { index: 2, part: piece(2) },
      { index: 0, part: piece(0) },
      { index: 1, part: piece(1) },
    ];
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    await uploader.resume();
    await uploader.drain(2000);

    // Sorted back into the order they were recorded in, whatever order they came out of storage.
    expect(h.uploadedPaths).toEqual([
      `${ACCOUNT}/${NOTE}/parts/000000.webm`,
      `${ACCOUNT}/${NOTE}/parts/000001.webm`,
      `${ACCOUNT}/${NOTE}/parts/000002.webm`,
    ]);
  });

  test('picking up twice does not upload anything twice', async () => {
    const h = harness();
    h.deps.waiting = async () => [{ index: 0, part: piece(0) }];
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    await uploader.resume();
    await uploader.resume();
    await uploader.drain(2000);

    expect(h.uploadedPaths).toEqual([`${ACCOUNT}/${NOTE}/parts/000000.webm`]);
  });

  test('nothing left behind is not an error, it is an ordinary start', async () => {
    const h = harness();
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    await expect(uploader.resume()).resolves.toBeUndefined();
    expect(uploader.state()).toEqual({ uploaded: 0, waiting: 0, struggling: false });
  });
});

describe('storage on this computer is unavailable', () => {
  test('A PRIVATE WINDOW DOES NOT STOP THE RECORDING', async () => {
    // keepPart throws in a private window, with cleared site data, or where storage is blocked.
    // The safety net cannot be put up -- but the upload must still happen, because losing the
    // recording is the worse failure of the two.
    const h = harness();
    h.deps.keep = async () => {
      throw new Error('no storage here');
    };
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    uploader.add(piece(0), 0);
    await uploader.drain(2000);

    expect(h.uploadedPaths).toEqual([`${ACCOUNT}/${NOTE}/parts/000000.webm`]);
  });
});

describe('the server\u2019s verdict on the plan\u2019s length limit', () => {
  test('IS CARRIED BACK, not thrown away', async () => {
    // The screen has its own clock, but a browser throttles timers in a background tab and a
    // sleeping laptop stops them. The database counts real seconds of audio, so its answer is
    // the one that has to win. It was being discarded until a browser test found it.
    const h = harness();
    h.deps.tell = async () => 60;
    const states: UploadState[] = [];
    const uploader = makeUploader(ACCOUNT, NOTE, (s) => states.push(s), h.deps);
    uploader.add(piece(0), 0);
    await uploader.drain(2000);

    expect(uploader.state().overLimitMinutes).toBe(60);
    expect(states.some((s) => s.overLimitMinutes === 60)).toBe(true);
  });

  test('and while it is inside the limit, nothing is said about it', async () => {
    const h = harness();
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    uploader.add(piece(0), 0);
    await uploader.drain(2000);
    expect(uploader.state().overLimitMinutes).toBeUndefined();
  });
});

describe('telling the database', () => {
  test('a failure there costs the countdown, never the recording', async () => {
    const h = harness();
    h.deps.tell = async () => {
      throw new Error('offline');
    };
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    uploader.add(piece(0), 0);
    await uploader.drain(2000);

    // The piece is in the bucket and forgotten from this computer, which is what counts.
    expect(h.uploadedPaths).toHaveLength(1);
  });
});

describe('how many seconds are safe', () => {
  test('counts only the pieces that really reached the bucket', async () => {
    const h = harness({ failEvery: (p) => p.endsWith('000002.webm') });
    const uploader = makeUploader(ACCOUNT, NOTE, undefined, h.deps);
    for (let i = 0; i < 3; i++) uploader.add(piece(i), i);
    await settle();
    await settle();
    uploader.stop();

    // Two pieces of five seconds each landed; the third never did and is not counted.
    expect(uploader.secondsUploaded()).toBe(10);
  });
});

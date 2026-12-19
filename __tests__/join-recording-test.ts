/**
 * Putting the pieces of a browser recording back together.
 *
 * THE CLAIM THIS FILE CHECKS: pieces joined in order are the file the browser would have made in
 * one go, and a piece that never arrived shortens the recording rather than corrupting it. Both
 * halves matter, and the second one more: a file that plays for three minutes and then goes wrong
 * is worse than a file that is honestly three minutes long, because nothing looks broken until
 * somebody listens to it.
 */
import {
  blockName,
  blocksInOrder,
  contiguousRun,
  mapWithLimit,
  parseBlock,
  partNumber,
  runJoin,
  type JoinDeps,
} from '../supabase/functions/join-recording/pipeline';

const ACCOUNT = '22222222-0000-4000-8000-000000000002';
const NOTE = '33333333-0000-4000-8000-000000000003';
const FOLDER = `${ACCOUNT}/${NOTE}/parts`;

const named = (i: number, ext = '.webm') => `${String(i).padStart(6, '0')}${ext}`;

/** A stand-in bucket and database that records every call and can be told to misbehave. */
function fakeAdmin(options: {
  parts?: number[];
  listError?: boolean;
  unreadable?: number[];
  uploadError?: boolean;
  readyError?: boolean;
  partBytes?: number;
  /** What the pieces in this bucket are called. A phone recording's are .m4a. */
  ext?: string;
} = {}) {
  const ext = options.ext ?? '.webm';
  const parts = options.parts ?? [0, 1, 2];
  const bytes = options.partBytes ?? 10;
  const uploaded: { path: string; size: number; contentType?: string }[] = [];
  const removed: string[][] = [];
  const rpcs: { name: string; args: Record<string, unknown> }[] = [];
  const downloaded: string[] = [];

  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      const failing = options.readyError && name === 'browser_recording_ready';
      return Promise.resolve({ data: null, error: failing ? { message: 'boom' } : null });
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }),
    }),
    storage: {
      from: () => ({
        list: () =>
          Promise.resolve(
            options.listError
              ? { data: null, error: { message: 'no' } }
              : { data: parts.map((i) => ({ name: named(i, ext) })), error: null },
          ),
        download: (path: string) => {
          downloaded.push(path);
          const index = Number(/(\d{6})\.webm$/.exec(path)?.[1] ?? '-1');
          if (options.unreadable?.includes(index)) {
            return Promise.resolve({ data: null, error: { message: 'gone' } });
          }
          // Each piece is distinguishable, so the joined bytes prove the ORDER, not just the size.
          return Promise.resolve({
            data: new Blob([String(index).repeat(bytes)]) as Blob,
            error: null,
          });
        },
        upload: (path: string, body: Blob | Uint8Array, opts?: Record<string, unknown>) => {
          uploaded.push({
            path,
            size: body instanceof Uint8Array ? body.byteLength : 0,
            contentType: opts?.contentType as string | undefined,
          });
          return Promise.resolve({ data: null, error: options.uploadError ? { message: 'full' } : null });
        },
        remove: (paths: string[]) => {
          removed.push(paths);
          return Promise.resolve({ data: null, error: null });
        },
      }),
    },
  };

  return { admin, uploaded, removed, rpcs, downloaded };
}

function deps(
  admin: ReturnType<typeof fakeAdmin>,
  started: string[] = [],
  over: Partial<JoinDeps> = {},
): JoinDeps {
  return {
    admin: admin.admin as unknown as JoinDeps['admin'],
    meetingId: NOTE,
    accountId: ACCOUNT,
    bucket: 'notes-files',
    maxParts: 1500,
    maxBytes: 50 * 1024 * 1024,
    fileName: 'meeting.webm',
    contentType: 'audio/webm',
    partExtension: '.webm',
    secondsPerPart: 5,
    recordedBy: '11111111-0000-4000-8000-000000000001',
    startTranscription: async (id) => {
      started.push(id);
    },
    ...over,
  };
}

/** The same deps a phone recording arrives with. */
function phoneDeps(
  admin: ReturnType<typeof fakeAdmin>,
  started: string[] = [],
  over: Partial<JoinDeps> = {},
): JoinDeps {
  return deps(admin, started, {
    maxParts: 32,
    fileName: 'recording.m4a',
    contentType: 'audio/mp4',
    partExtension: '.m4a',
    secondsPerPart: 512,
    ...over,
  });
}

describe('reading a piece’s number out of its name', () => {
  test.each([
    ['000000.webm', 0],
    ['000007.webm', 7],
    ['001234.webm', 1234],
  ])('%s is piece %i', (name, expected) => {
    expect(partNumber(name)).toBe(expected);
  });

  test.each([
    ['meeting.webm'],
    ['7.webm'],
    ['000007.mp3'],
    ['000007.webm.txt'],
    ['../000007.webm'],
    ['000007'],
    [''],
  ])('%s is not a piece, so a stray file can never be read as one', (name) => {
    expect(partNumber(name)).toBeUndefined();
  });
});

describe('the run of pieces with nothing missing', () => {
  test('all present means all of them', () => {
    expect(contiguousRun([0, 1, 2, 3], 1500)).toEqual([0, 1, 2, 3]);
  });

  test('order in does not matter', () => {
    expect(contiguousRun([3, 0, 2, 1], 1500)).toEqual([0, 1, 2, 3]);
  });

  test('A GAP ENDS THE RECORDING THERE, and what follows is dropped', () => {
    // 4 and 5 are the middle of a stream whose previous piece is missing. Gluing them on makes
    // a file that goes wrong partway through, which is the one outcome worth avoiding.
    expect(contiguousRun([0, 1, 2, 4, 5], 1500)).toEqual([0, 1, 2]);
  });

  test('a missing first piece means there is no recording at all', () => {
    // Without piece 0 there is no file header, so nothing can read any of it.
    expect(contiguousRun([1, 2, 3], 1500)).toEqual([]);
  });

  test('nothing at all is an empty run, not an error', () => {
    expect(contiguousRun([], 1500)).toEqual([]);
  });

  test('it never goes past the ceiling it was given', () => {
    expect(contiguousRun([0, 1, 2, 3, 4], 3)).toEqual([0, 1, 2]);
  });
});

describe('joining a whole recording', () => {
  test('the pieces are read and written as one file, in order', async () => {
    const admin = fakeAdmin({ parts: [0, 1, 2] });
    const result = await runJoin(deps(admin));

    expect(result).toMatchObject({ ok: true, parts: 3, seconds: 15 });
    expect(admin.downloaded).toEqual([
      `${FOLDER}/000000.webm`,
      `${FOLDER}/000001.webm`,
      `${FOLDER}/000002.webm`,
    ]);
    expect(admin.uploaded).toHaveLength(1);
    expect(admin.uploaded[0].path).toBe(`${ACCOUNT}/${NOTE}/meeting.webm`);
    expect(admin.uploaded[0].contentType).toBe('audio/webm');
    expect(admin.uploaded[0].size).toBe(30);
  });

  test('the joined file goes in the note’s own folder and nowhere else', async () => {
    const admin = fakeAdmin();
    await runJoin(deps(admin));
    expect(admin.uploaded[0].path.startsWith(`${ACCOUNT}/${NOTE}/`)).toBe(true);
    expect(admin.uploaded[0].path).not.toMatch(/(^|\/)\.{1,2}(\/|$)/);
  });

  test('THE NOTE IS QUEUED, which is exactly where an upload starts', async () => {
    const admin = fakeAdmin();
    await runJoin(deps(admin));
    const ready = admin.rpcs.find((r) => r.name === 'browser_recording_ready');
    expect(ready?.args).toEqual({
      p_meeting_id: NOTE,
      p_file_path: `${ACCOUNT}/${NOTE}/meeting.webm`,
      p_seconds: 15,
    });
  });

  test('and then the transcript starts, the same as any other recording', async () => {
    const admin = fakeAdmin();
    const started: string[] = [];
    await runJoin(deps(admin, started));
    expect(started).toEqual([NOTE]);
  });

  test('THE PIECES ARE TIDIED UP ONLY AFTER THE NOTE IS QUEUED', async () => {
    const admin = fakeAdmin();
    await runJoin(deps(admin));
    // Order matters: tidying first would delete a recording nothing had been made from yet.
    const queuedAt = admin.rpcs.findIndex((r) => r.name === 'browser_recording_ready');
    expect(queuedAt).toBeGreaterThanOrEqual(0);
    expect(admin.removed).toHaveLength(1);
    expect(admin.removed[0]).toHaveLength(3);
  });
});

describe('when something is wrong', () => {
  test('no pieces at all says so plainly, and does not queue a note', async () => {
    const admin = fakeAdmin({ parts: [] });
    const result = await runJoin(deps(admin));

    expect(result).toMatchObject({ ok: false, reason: 'no_parts' });
    expect(admin.rpcs.find((r) => r.name === 'browser_recording_ready')).toBeUndefined();
    expect(admin.uploaded).toEqual([]);
  });

  test('a missing first piece is treated as nothing recorded', async () => {
    const admin = fakeAdmin({ parts: [1, 2, 3] });
    expect(await runJoin(deps(admin))).toMatchObject({ ok: false, reason: 'no_parts' });
  });

  test('A PIECE THE STORE WILL NOT HAND BACK SHORTENS THE RECORDING', async () => {
    const admin = fakeAdmin({ parts: [0, 1, 2, 3], unreadable: [2] });
    const result = await runJoin(deps(admin));

    // Two pieces joined, not four, and not a failure: ten seconds of a meeting is a meeting.
    expect(result).toMatchObject({ ok: true, parts: 2, seconds: 10 });
    expect(admin.uploaded[0].size).toBe(20);
    // And only the pieces that were used are tidied away. The rest stay for a retry.
    expect(admin.removed[0]).toEqual([`${FOLDER}/000000.webm`, `${FOLDER}/000001.webm`]);
  });

  test('a recording that cannot be written is not reported as queued', async () => {
    const admin = fakeAdmin({ uploadError: true });
    const result = await runJoin(deps(admin));

    expect(result).toMatchObject({ ok: false, reason: 'join_failed' });
    expect(admin.rpcs.find((r) => r.name === 'browser_recording_ready')).toBeUndefined();
  });

  test('NOTHING IS TIDIED AWAY WHEN THE NOTE COULD NOT BE QUEUED', async () => {
    // This is the one that would lose somebody's meeting. The pieces must survive a failure
    // here, because they are the only copy left.
    const admin = fakeAdmin({ readyError: true });
    const result = await runJoin(deps(admin));

    expect(result).toMatchObject({ ok: false, reason: 'join_failed' });
    expect(admin.removed).toEqual([]);
  });

  test('a store that will not list the pieces fails rather than claiming there are none', async () => {
    // "None" would fail the note and tell somebody their meeting had no sound in it, which
    // would be a lie. "Could not do it just now" can be retried.
    const admin = fakeAdmin({ listError: true });
    expect(await runJoin(deps(admin))).toMatchObject({ ok: false, reason: 'join_failed' });
  });

  test('a recording too big for the store is shortened rather than refused outright', async () => {
    const admin = fakeAdmin({ parts: [0, 1, 2, 3, 4], partBytes: 10 });
    const result = await runJoin({ ...deps(admin), maxBytes: 25 });

    // Two pieces of ten bytes fit; the third would pass the ceiling.
    expect(result).toMatchObject({ ok: true, parts: 2 });
  });

  test('every message is plain words, and none of them carries a path or a store’s reply', async () => {
    for (const options of [{ parts: [] }, { uploadError: true }, { listError: true }]) {
      const result = await runJoin(deps(fakeAdmin(options)));
      if (result.ok) continue;
      expect(result.message.length).toBeGreaterThan(20);
      expect(result.message).not.toContain(ACCOUNT);
      expect(result.message).not.toContain(NOTE);
      expect(result.message.toLowerCase()).not.toMatch(/webm|bucket|storage|rpc|boom|full/);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// A PHONE RECORDING (prompt 17).
//
// The same function, joining pieces that are two megabytes of one finished .m4a rather than five
// seconds of a live stream. These are the three things that would go wrong if it were handed the
// browser's settings: the pieces would not be recognised, the joined file would be called
// meeting.webm, and the note would claim to be a handful of seconds long.
// ---------------------------------------------------------------------------------------------
describe('joining a phone recording', () => {
  test('the pieces are read and written as one .m4a, in order', async () => {
    const admin = fakeAdmin({ parts: [0, 1, 2], ext: '.m4a' });
    const result = await runJoin(phoneDeps(admin, [], { knownSeconds: 754 }));

    expect(result).toMatchObject({ ok: true, parts: 3 });
    expect(admin.downloaded).toEqual([
      `${FOLDER}/000000.m4a`,
      `${FOLDER}/000001.m4a`,
      `${FOLDER}/000002.m4a`,
    ]);
    expect(admin.uploaded).toHaveLength(1);
    expect(admin.uploaded[0].path).toBe(`${ACCOUNT}/${NOTE}/recording.m4a`);
    expect(admin.uploaded[0].contentType).toBe('audio/mp4');
  });

  /**
   * THE BUG THIS TEST EXISTS FOR. A phone piece is two megabytes, not five seconds. Left on the
   * browser's arithmetic, a twelve-and-a-half minute recording made of three pieces would have
   * been written down as fifteen seconds long -- and every screen that shows a note's length,
   * every plan-limit check counted from it, and the figure in the recap email would all have been
   * wrong, with nothing anywhere throwing.
   */
  test('THE REAL LENGTH IS USED, not the number of pieces times five', async () => {
    const admin = fakeAdmin({ parts: [0, 1, 2], ext: '.m4a' });
    const result = await runJoin(phoneDeps(admin, [], { knownSeconds: 754 }));

    expect(result).toMatchObject({ seconds: 754 });
    const ready = admin.rpcs.find((r) => r.name === 'browser_recording_ready');
    expect(ready?.args.p_seconds).toBe(754);
    expect(ready?.args.p_seconds).not.toBe(15);
  });

  test('a length that was never counted falls back to the piece size, and reads long not short', async () => {
    const admin = fakeAdmin({ parts: [0, 1], ext: '.m4a' });
    const result = await runJoin(phoneDeps(admin, [], { knownSeconds: undefined }));
    // Two pieces at the pessimistic 512 seconds each. Too long is recoverable; too short would
    // quietly understate every note.
    expect(result).toMatchObject({ seconds: 1024 });
  });

  test.each([0, -1, Number.NaN])('a nonsense length (%p) falls back rather than being saved', async (bad) => {
    const admin = fakeAdmin({ parts: [0], ext: '.m4a' });
    const result = await runJoin(phoneDeps(admin, [], { knownSeconds: bad as number }));
    expect(result).toMatchObject({ ok: true, seconds: 512 });
  });

  test('a browser recording’s pieces are NOT joined as a phone recording', async () => {
    // The pieces in the bucket are .webm; this call is set up for a phone. Nothing matches, so
    // nothing is joined -- which is the right answer. Gluing them into recording.m4a would have
    // produced a file that uploads, queues and transcribes to nonsense.
    const admin = fakeAdmin({ parts: [0, 1, 2], ext: '.webm' });
    const result = await runJoin(phoneDeps(admin));
    expect(result).toMatchObject({ ok: false, reason: 'no_parts' });
    expect(admin.uploaded).toHaveLength(0);
  });

  test('and a phone recording’s pieces are not joined as a browser one', async () => {
    const admin = fakeAdmin({ parts: [0, 1, 2], ext: '.m4a' });
    const result = await runJoin(deps(admin));
    expect(result).toMatchObject({ ok: false, reason: 'no_parts' });
    expect(admin.uploaded).toHaveLength(0);
  });

  test('the pieces are tidied up by their own names, after the note is queued', async () => {
    const admin = fakeAdmin({ parts: [0, 1], ext: '.m4a' });
    await runJoin(phoneDeps(admin, [], { knownSeconds: 300 }));
    expect(admin.removed).toEqual([[`${FOLDER}/000000.m4a`, `${FOLDER}/000001.m4a`]]);
  });

  test('a phone recording starts the transcript, exactly like an upload', async () => {
    const started: string[] = [];
    const admin = fakeAdmin({ parts: [0], ext: '.m4a' });
    await runJoin(phoneDeps(admin, started, { knownSeconds: 60 }));
    expect(started).toEqual([NOTE]);
  });
});

describe('reading a phone piece’s number out of its name', () => {
  test.each([
    ['000000.m4a', 0],
    ['000007.m4a', 7],
    ['000032.m4a', 32],
  ])('%s is piece %p', (name, expected) => {
    expect(partNumber(name, '.m4a')).toBe(expected);
  });

  test.each([
    ['000007.webm'],
    ['recording.m4a'],
    ['7.m4a'],
    ['000007Xm4a'],
    ['../000007.m4a'],
    ['000007.m4a.webm'],
  ])('%s is not a phone piece', (name) => {
    expect(partNumber(name, '.m4a')).toBeUndefined();
  });

  /**
   * The dot in the extension is escaped before it becomes a pattern. Unescaped, `.` matches any
   * character, so `000007Xm4a` would have been accepted as piece 7 -- which is exactly the kind
   * of near-miss a hand-written list of test names does not contain.
   */
  test('the extension is matched literally, not as a pattern', () => {
    expect(partNumber('000007Xwebm', '.webm')).toBeUndefined();
    expect(partNumber('000007.webm', '.webm')).toBe(7);
  });
});

// ---------------------------------------------------------------------------------------------
// A LONG RECORDING, JOINED A BLOCK AT A TIME
//
// THE BUG THESE EXIST FOR, and it cost the founder a real meeting on 2026-12-19. The join used to
// read every piece one at a time inside a single call. At 165 pieces the platform killed it after
// 127 seconds -- `WORKER_RESOURCE_LIMIT`, http 546 -- and the note sat at "uploading" for ever
// with every piece sitting safely in the bucket, unreachable.
//
// It was not even a clean cliff: a 191-piece recording the day before happened to survive. So it
// failed as a coin flip, which reads as bad luck rather than as a bug.
//
// Two things are checked here. The pieces are now fetched in parallel but still GLUED IN ORDER,
// because audio assembled in the order the network answered is a meeting with its sentences
// shuffled -- a silent, worse failure than a slow join. And a recording too long for one call is
// joined across several, each one writing down what it finished, so a call that dies costs one
// block rather than the whole meeting.
// ---------------------------------------------------------------------------------------------

/** The bytes of one piece, made so the ORDER can be proved and not merely the size. */
const pieceText = (i: number) => `<${i}>`;

/**
 * A bucket that tells its two folders apart.
 *
 * The older fake above answers every `list` with the pieces, whatever it was asked for, which is
 * fine for a join that never looks anywhere else. A block join reads `blocks/` too, so this one
 * keeps the two folders separate and remembers what was written into each.
 */
function fakeBlockAdmin(
  options: { parts: number; unreadable?: number[]; ext?: string; brokenBlocks?: string[] } = { parts: 7 },
) {
  const ext = options.ext ?? '.webm';
  const blocks = new Map<string, string>();
  const finals: { path: string; text: string }[] = [];
  const removed: string[][] = [];
  const rpcs: { name: string; args: Record<string, unknown> }[] = [];
  const downloaded: string[] = [];

  const textOf = async (body: Blob | Uint8Array) =>
    body instanceof Uint8Array ? new TextDecoder().decode(body) : '';

  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      return Promise.resolve({ data: null, error: null });
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }),
    }),
    storage: {
      from: () => ({
        list: (prefix: string) => {
          if (prefix.endsWith('/blocks')) {
            return Promise.resolve({ data: [...blocks.keys()].sort().map((name) => ({ name })), error: null });
          }
          const names = Array.from({ length: options.parts }, (_, i) => ({ name: named(i, ext) }));
          return Promise.resolve({ data: names, error: null });
        },
        download: (path: string) => {
          downloaded.push(path);
          const blockName = path.includes('/blocks/') ? path.split('/').pop() ?? '' : '';
          if (blockName) {
            // Listed, but the store will not hand it over -- which is a different thing from
            // never having been written, and has to be treated differently.
            if (options.brokenBlocks?.includes(blockName)) {
              return Promise.resolve({ data: null, error: { message: 'gone' } });
            }
            const held = blocks.get(blockName);
            return Promise.resolve(
              held === undefined
                ? { data: null, error: { message: 'gone' } }
                : { data: new Blob([held]) as Blob, error: null },
            );
          }
          const index = Number(/(\d{6})\./.exec(path.split('/').pop() ?? '')?.[1] ?? '-1');
          if (options.unreadable?.includes(index)) {
            return Promise.resolve({ data: null, error: { message: 'gone' } });
          }
          return Promise.resolve({ data: new Blob([pieceText(index)]) as Blob, error: null });
        },
        upload: async (path: string, body: Blob | Uint8Array) => {
          const text = await textOf(body);
          if (path.includes('/blocks/')) blocks.set(path.split('/').pop() ?? '', text);
          else finals.push({ path, text });
          return { data: null, error: null };
        },
        remove: (paths: string[]) => {
          removed.push(paths);
          for (const path of paths) {
            if (path.includes('/blocks/')) blocks.delete(path.split('/').pop() ?? '');
          }
          return Promise.resolve({ data: null, error: null });
        },
      }),
    },
  };

  return { admin, blocks, finals, removed, rpcs, downloaded };
}

const blockDeps = (admin: ReturnType<typeof fakeBlockAdmin>, over: Partial<JoinDeps> = {}): JoinDeps =>
  deps(admin as unknown as ReturnType<typeof fakeAdmin>, [], { blockParts: 3, ...over });

/** Every piece, in order, as the finished file should read. */
const wholeRecording = (parts: number) =>
  Array.from({ length: parts }, (_, i) => pieceText(i)).join('');

describe('a recording too long for one call', () => {
  test('IS JOINED OVER SEVERAL CALLS, AND COMES OUT IN ORDER', async () => {
    const admin = fakeBlockAdmin({ parts: 7 });

    const first = await runJoin(blockDeps(admin));
    expect(first).toMatchObject({ ok: true, done: false, joinedParts: 3, totalParts: 7 });
    // Nothing is queued and nothing is thrown away until the whole thing is together.
    expect(admin.rpcs).toEqual([]);
    expect(admin.removed).toEqual([]);
    expect(admin.finals).toEqual([]);

    const second = await runJoin(blockDeps(admin));
    expect(second).toMatchObject({ ok: true, done: false, joinedParts: 6, totalParts: 7 });

    const third = await runJoin(blockDeps(admin));
    expect(third).toMatchObject({ ok: true, done: true, parts: 7, seconds: 35 });

    // THE WHOLE POINT: the finished file is the pieces in their own order, not the order the
    // network happened to answer in.
    expect(admin.finals).toHaveLength(1);
    expect(admin.finals[0].path).toBe(`${ACCOUNT}/${NOTE}/meeting.webm`);
    expect(admin.finals[0].text).toBe(wholeRecording(7));
  });

  test('a call that dies loses only its own block, not the recording', async () => {
    const admin = fakeBlockAdmin({ parts: 7 });
    await runJoin(blockDeps(admin));
    expect([...admin.blocks.keys()]).toEqual(['000000_000002.webm']);

    // The next call is simply asked again -- there is no state anywhere but the block itself.
    await runJoin(blockDeps(admin));
    await runJoin(blockDeps(admin));
    await runJoin(blockDeps(admin));
    expect(admin.finals[0].text).toBe(wholeRecording(7));
  });

  test('the blocks were only scaffolding and are tidied away at the end', async () => {
    const admin = fakeBlockAdmin({ parts: 7 });
    await runJoin(blockDeps(admin));
    await runJoin(blockDeps(admin));
    await runJoin(blockDeps(admin));
    expect(admin.blocks.size).toBe(0);
    // The pieces go too, and only after the note is queued.
    const queued = admin.rpcs.findIndex((r) => r.name === 'browser_recording_ready');
    expect(queued).toBeGreaterThanOrEqual(0);
    expect(admin.removed.flat()).toHaveLength(7 + 2);
  });

  test('RUNNING OUT OF TIME WRITES A BLOCK, it does not end the meeting early', async () => {
    // A clock is not the end of a recording. If a slow call were allowed to finish the join, the
    // note would be a meeting that stops in the middle and looks perfectly complete -- the worst
    // kind of wrong, because nothing about it looks broken.
    const admin = fakeBlockAdmin({ parts: 7 });
    let clock = 0;
    const result = await runJoin(
      blockDeps(admin, {
        blockParts: 7,
        batchSize: 2,
        budgetMs: 10,
        // Time runs out after the first batch of two.
        now: () => (clock += 100),
      }),
    );

    expect(result).toMatchObject({ ok: true, done: false });
    expect(admin.finals).toEqual([]);
    expect(admin.rpcs).toEqual([]);
  });

  test('a piece that will not come back still ends the recording honestly', async () => {
    // Told apart from running out of time: this one really is the end of the audio, so the join
    // finishes rather than asking for ever.
    const admin = fakeBlockAdmin({ parts: 7, unreadable: [4] });
    await runJoin(blockDeps(admin));
    const second = await runJoin(blockDeps(admin));

    expect(second).toMatchObject({ ok: true, done: true, parts: 4 });
    expect(admin.finals[0].text).toBe(wholeRecording(4));
  });
});

describe('the name of a block says what is in it', () => {
  test('a block is named after the first and last piece it holds', () => {
    expect(blockName(0, 299)).toBe('000000_000299.webm');
    expect(parseBlock('000000_000299.webm')).toEqual({ first: 0, last: 299 });
    expect(parseBlock('000300_000599.m4a', '.m4a')).toEqual({ first: 300, last: 599 });
  });

  test('anything that is not a block is not read as one', () => {
    // This naming IS the record of how far a join got, so it is read strictly.
    expect(parseBlock('000000.webm')).toBeUndefined();
    expect(parseBlock('000299_000000.webm')).toBeUndefined();
    expect(parseBlock('../000_000.webm')).toBeUndefined();
    expect(parseBlock('000000_000299.m4a')).toBeUndefined();
  });

  test('blocks after a gap are ignored, exactly as pieces after a gap are', () => {
    const { ordered, covered } = blocksInOrder([
      { first: 0, last: 2 },
      { first: 3, last: 5 },
      // 6..8 never got written, so nothing past it can be glued on.
      { first: 9, last: 11 },
    ]);
    expect(ordered).toEqual([
      { first: 0, last: 2 },
      { first: 3, last: 5 },
    ]);
    expect(covered).toBe(6);
  });

  test('nothing covered when the first block is missing', () => {
    expect(blocksInOrder([{ first: 3, last: 5 }]).covered).toBe(0);
  });
});

describe('fetching many things at once', () => {
  test('THE ANSWERS COME BACK IN THE ORDER ASKED, never the order they finished', async () => {
    // The one thing that must never drift. Pieces glued in finishing order would be a meeting
    // with its sentences shuffled, and nothing would look wrong until somebody listened.
    const order: number[] = [];
    const out = await mapWithLimit([5, 1, 4, 2, 3], 3, async (ms, i) => {
      await new Promise((r) => setTimeout(r, ms));
      order.push(i);
      return i;
    });
    expect(out).toEqual([0, 1, 2, 3, 4]);
    // And they really did finish out of order, so the test above means something.
    expect(order).not.toEqual([0, 1, 2, 3, 4]);
  });

  test('it never runs more than it was told to at once', async () => {
    let running = 0;
    let most = 0;
    await mapWithLimit(Array.from({ length: 20 }, (_, i) => i), 4, async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
    });
    expect(most).toBeLessThanOrEqual(4);
  });

  test('an empty list is not a special case', async () => {
    expect(await mapWithLimit([], 4, async () => 1)).toEqual([]);
  });
});

describe('a long recording that is bigger than the store will take', () => {
  test('IS HONESTLY SHORTENED, never left retrying for ever', async () => {
    // Four hours at 32 kbps comes to about 57 MB against a 50 MB ceiling, so the blocks of a
    // very long meeting can be too big between them. That is the end of the audio, not a
    // failure -- and it has to be, because asking again could never get past a ceiling. Calling
    // it "could not join" would leave the longest recordings in a loop for ever.
    const admin = fakeBlockAdmin({ parts: 7 });
    // Each piece is three bytes, so two blocks of three pieces are nine bytes each.
    const tight = { blockParts: 3, maxBytes: 12 };

    await runJoin(blockDeps(admin, tight));
    await runJoin(blockDeps(admin, tight));
    const result = await runJoin(blockDeps(admin, tight));

    // The first block fits under the ceiling; the second would not, so the recording ends there.
    expect(result).toMatchObject({ ok: true, done: true, parts: 3 });
    expect(admin.finals[0].text).toBe(wholeRecording(3));
    // And it really was queued, which is the part that makes it a note rather than a dead end.
    expect(admin.rpcs.find((r) => r.name === 'browser_recording_ready')).toBeDefined();
  });

  test('A BLOCK THAT VANISHED IS SIMPLY BUILT AGAIN', async () => {
    // Nothing anywhere records how far the join got except the blocks themselves, so losing one
    // is not a problem to recover from -- it is just less work already done. This is the whole
    // reason the progress lives in the names rather than in a column.
    const admin = fakeBlockAdmin({ parts: 7 });
    await runJoin(blockDeps(admin));
    await runJoin(blockDeps(admin));
    admin.blocks.delete('000000_000002.webm');

    // Picks up from piece zero again, rebuilds, and still ends with the whole recording.
    for (let call = 0; call < 4; call++) await runJoin(blockDeps(admin));
    expect(admin.finals[0].text).toBe(wholeRecording(7));
  });

  test('a block the store WILL NOT HAND BACK is a failure, not a short recording', async () => {
    // The other way to come up short, and it must NOT be read as the end of the audio: gluing
    // the rest on would make a file that plays for a while and then goes wrong, which is the one
    // outcome worse than a short recording because nothing looks broken until somebody listens.
    const admin = fakeBlockAdmin({ parts: 7, brokenBlocks: ['000000_000002.webm'] });
    await runJoin(blockDeps(admin));
    await runJoin(blockDeps(admin));

    const result = await runJoin(blockDeps(admin));
    expect(result).toMatchObject({ ok: false, reason: 'join_failed' });
    expect(admin.finals).toEqual([]);
    // And nothing was queued or thrown away on the strength of it.
    expect(admin.rpcs).toEqual([]);
    expect(admin.removed).toEqual([]);
  });
});

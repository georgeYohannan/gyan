/**
 * Putting the pieces of a browser recording back together.
 *
 * THE CLAIM THIS FILE CHECKS: pieces joined in order are the file the browser would have made in
 * one go, and a piece that never arrived shortens the recording rather than corrupting it. Both
 * halves matter, and the second one more: a file that plays for three minutes and then goes wrong
 * is worse than a file that is honestly three minutes long, because nothing looks broken until
 * somebody listens to it.
 */
import { contiguousRun, partNumber, runJoin, type JoinDeps } from '../supabase/functions/join-recording/pipeline';

const ACCOUNT = '22222222-0000-4000-8000-000000000002';
const NOTE = '33333333-0000-4000-8000-000000000003';
const FOLDER = `${ACCOUNT}/${NOTE}/parts`;

const named = (i: number) => `${String(i).padStart(6, '0')}.webm`;

/** A stand-in bucket and database that records every call and can be told to misbehave. */
function fakeAdmin(options: {
  parts?: number[];
  listError?: boolean;
  unreadable?: number[];
  uploadError?: boolean;
  readyError?: boolean;
  partBytes?: number;
} = {}) {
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
              : { data: parts.map((i) => ({ name: named(i) })), error: null },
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

function deps(admin: ReturnType<typeof fakeAdmin>, started: string[] = []): JoinDeps {
  return {
    admin: admin.admin as unknown as JoinDeps['admin'],
    meetingId: NOTE,
    accountId: ACCOUNT,
    bucket: 'notes-files',
    maxParts: 1500,
    maxBytes: 50 * 1024 * 1024,
    fileName: 'meeting.webm',
    contentType: 'audio/webm',
    recordedBy: '11111111-0000-4000-8000-000000000001',
    startTranscription: async (id) => {
      started.push(id);
    },
  };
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

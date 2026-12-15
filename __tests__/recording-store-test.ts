/**
 * Keeping the pieces of a recording on the phone, tested against a real file system.
 *
 * WHY THIS IS WORTH A TEST OF ITS OWN. This file was an all-no-op stub until prompt 17, and the
 * rule the uploader is built around -- "a piece is never only in a variable" -- was therefore
 * true in a browser and quietly false on a phone. These tests are what make it a rule rather than
 * something that happens to hold on one platform.
 *
 * jest-expo supplies a working stand-in for `expo-file-system` -- directories really get made,
 * files really get listed -- so this exercises the real code rather than a mock of it. What it
 * cannot prove is that the BYTES are right, because that needs a real recording; that is the hand
 * check in docs/testing/prompt-17.md.
 */
import { Directory, File, Paths } from 'expo-file-system';

import {
  canKeepParts,
  forgetPart,
  forgetRecording,
  keepPart,
  pieceNumber,
  waitingParts,
} from '@/lib/recording-store';

const NOTE = '33333333-0000-4000-8000-000000000003';
const OTHER = '44444444-0000-4000-8000-000000000004';

const bytes = (n: number) => new Uint8Array(Array.from({ length: 64 }, () => n));

/** Clear anything a previous test left behind, so each one starts from nothing. */
beforeEach(async () => {
  for (const id of [NOTE, OTHER]) await forgetRecording(id);
});

describe('a phone can keep pieces at all', () => {
  /**
   * The stub this file replaced said `false`, and the uploader reads it. Anything that ever
   * branches on it would have taken the "there is nowhere to put this" path for ever.
   */
  test('it says so, unlike the stub it replaced', () => {
    expect(canKeepParts).toBe(true);
  });
});

describe('reading a piece’s number out of its name', () => {
  test.each([
    ['000000.m4a', 0],
    ['000007.m4a', 7],
    ['000031.m4a', 31],
    ['000007.webm', 7],
  ])('%s is piece %p', (name, expected) => {
    expect(pieceNumber(name)).toBe(expected);
  });

  test.each([
    ['recording.m4a'],
    ['7.m4a'],
    ['00007.m4a'],
    ['0000007.m4a'],
    ['000007'],
    ['000007.'],
    ['.m4a'],
    ['../000007.m4a'],
  ])('%s is not a piece', (name) => {
    expect(pieceNumber(name)).toBeUndefined();
  });

  /**
   * Six digits, so the pieces sort in the order they were made when the server lists them. The
   * server joins them in that order and a recording is only as good as that order being right.
   */
  test('the names sort in the order the pieces were cut', () => {
    const names = [0, 1, 2, 9, 10, 11, 31].map((i) => `${String(i).padStart(6, '0')}.m4a`);
    expect([...names].sort()).toEqual(names);
  });
});

describe('a piece is written down before it is uploaded', () => {
  test('keeping one puts a real file in this recording’s own folder', async () => {
    await keepPart(NOTE, 0, bytes(1), '.m4a');
    const folder = new Directory(Paths.cache, 'gyan-parts', NOTE);
    expect(folder.exists).toBe(true);
    expect(folder.list().map((i) => i.name)).toEqual(['000000.m4a']);
  });

  test('the extension it is given is the one it uses', async () => {
    await keepPart(NOTE, 3, bytes(3), '.m4a');
    await keepPart(OTHER, 3, bytes(3), '.webm');
    expect(new Directory(Paths.cache, 'gyan-parts', NOTE).list()[0].name).toBe('000003.m4a');
    expect(new Directory(Paths.cache, 'gyan-parts', OTHER).list()[0].name).toBe('000003.webm');
  });

  test('two recordings never see each other’s pieces', async () => {
    await keepPart(NOTE, 0, bytes(1), '.m4a');
    await keepPart(OTHER, 0, bytes(2), '.m4a');
    await keepPart(OTHER, 1, bytes(3), '.m4a');
    expect(new Directory(Paths.cache, 'gyan-parts', NOTE).list()).toHaveLength(1);
    expect(new Directory(Paths.cache, 'gyan-parts', OTHER).list()).toHaveLength(2);
  });

  /** Keeping the same piece twice must not leave two files or throw. */
  test('keeping the same piece twice is not an error', async () => {
    await keepPart(NOTE, 0, bytes(1), '.m4a');
    await keepPart(NOTE, 0, bytes(9), '.m4a');
    expect(new Directory(Paths.cache, 'gyan-parts', NOTE).list()).toHaveLength(1);
  });
});

describe('what is still waiting to go up', () => {
  test('nothing kept means nothing waiting, which is not an error', async () => {
    expect(await waitingParts(NOTE)).toEqual([]);
  });

  test('they come back in order, whatever order they were kept in', async () => {
    for (const i of [2, 0, 11, 1, 10]) await keepPart(NOTE, i, bytes(i + 1), '.m4a');
    const waiting = await waitingParts(NOTE);
    expect(waiting.map((p) => p.index)).toEqual([0, 1, 2, 10, 11]);
  });

  /**
   * IN ORDER MATTERS, and not for tidiness. The uploader sends them one at a time in the order it
   * is given, so that a recording which stops early is missing its END rather than having a hole
   * in its middle -- and a recording missing its end is still a recording.
   */
  test('each one comes back as something that can be uploaded by its path', async () => {
    await keepPart(NOTE, 0, bytes(1), '.m4a');
    const [first] = await waitingParts(NOTE);
    expect(first.part).toHaveProperty('uri');
    expect(String((first.part as { uri: string }).uri)).toMatch(/000000\.m4a$/);
  });

  /**
   * A FILE OF NOTHING IS WORSE THAN NO FILE. The server joins the unbroken run from zero and
   * stops at the first gap, so an empty piece in the middle would be joined in as if it were
   * audio -- a recording that plays and then goes wrong, which is the worst outcome because it
   * looks fine until somebody listens.
   */
  test('an empty file is not offered as a piece', async () => {
    const folder = new Directory(Paths.cache, 'gyan-parts', NOTE);
    folder.create({ intermediates: true });
    const empty = new File(folder, '000000.m4a');
    empty.create();
    expect(folder.list()).toHaveLength(1);
    expect(await waitingParts(NOTE)).toEqual([]);
  });

  test('a stray file that is not a piece is ignored', async () => {
    await keepPart(NOTE, 0, bytes(1), '.m4a');
    const folder = new Directory(Paths.cache, 'gyan-parts', NOTE);
    const stray = new File(folder, 'notes.txt');
    stray.create();
    await stray.write('not a piece');
    const waiting = await waitingParts(NOTE);
    expect(waiting.map((p) => p.index)).toEqual([0]);
  });
});

describe('forgetting', () => {
  test('a piece that reached the bucket is taken off the phone', async () => {
    await keepPart(NOTE, 0, bytes(1), '.m4a');
    await keepPart(NOTE, 1, bytes(2), '.m4a');
    await forgetPart(NOTE, 0);
    const waiting = await waitingParts(NOTE);
    expect(waiting.map((p) => p.index)).toEqual([1]);
  });

  test('forgetting a piece that is not there is not an error', async () => {
    await expect(forgetPart(NOTE, 42)).resolves.toBeUndefined();
  });

  test('finishing a recording clears the whole folder', async () => {
    for (const i of [0, 1, 2]) await keepPart(NOTE, i, bytes(i), '.m4a');
    await forgetRecording(NOTE);
    expect(new Directory(Paths.cache, 'gyan-parts', NOTE).exists).toBe(false);
    expect(await waitingParts(NOTE)).toEqual([]);
  });

  test('and it leaves another recording’s pieces alone', async () => {
    await keepPart(NOTE, 0, bytes(1), '.m4a');
    await keepPart(OTHER, 0, bytes(2), '.m4a');
    await forgetRecording(NOTE);
    expect((await waitingParts(OTHER)).map((p) => p.index)).toEqual([0]);
  });

  test('forgetting a recording that was never started is not an error', async () => {
    await expect(forgetRecording('11111111-0000-4000-8000-000000000001')).resolves.toBeUndefined();
  });
});

/**
 * THE SHAPE A PIECE ARRIVES IN, which is not a detail.
 *
 * `uploadFile` sends a Blob or a file, and React Native cannot build a Blob out of bytes at
 * all. So a piece handed over as a `Uint8Array` went down the `{ uri }` branch with `uri`
 * undefined and threw -- every piece, every time. The uploader retried each one on its backoff
 * and the Record screen sat on "Sending the recording" for the full two minutes of `drain`
 * before giving up. A cast to `never` at the call site is what let it compile. Found by the
 * founder on a real phone on 2026-12-14.
 */
describe('a kept piece can actually be uploaded', () => {
  test('keepPart hands back the file it wrote, not the bytes it was given', async () => {
    const kept = await keepPart(NOTE, 0, bytes(1));
    expect(kept).toBeDefined();
    expect(typeof (kept as { uri: string }).uri).toBe('string');
    expect((kept as { uri: string }).uri).toContain('000000.m4a');
    // The one thing it must NOT be, because a phone cannot send it.
    expect(kept).not.toBeInstanceOf(Uint8Array);
  });

  test('and what waitingParts offers later is the same shape', async () => {
    await keepPart(NOTE, 0, bytes(1));
    const [first] = await waitingParts(NOTE);
    expect(typeof (first.part as { uri: string }).uri).toBe('string');
  });
});

/**
 * Asking the server to put a recording together, which for a long one takes several goes.
 *
 * THE BUG THIS GUARDS. Until 2026-12-19 this was a single call, and the server tried to join the
 * whole recording inside it. At 165 pieces the platform killed the function after 127 seconds
 * (`WORKER_RESOURCE_LIMIT`, http 546) and the founder's 13-minute meeting sat at "uploading" for
 * ever with every piece safe in the bucket and nothing in the app able to reach it.
 *
 * The server now joins what it can and says how far it got. The job of this file is the app's
 * half of that conversation: keep asking until it is done, say what is happening while it works,
 * never loop for ever, and -- the part that cost a whole afternoon of diagnosis -- tell "could
 * not reach the server" apart from "the server could not do it".
 */
const mockInvoke = jest.fn();

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ functions: { invoke: (...args: unknown[]) => mockInvoke(...args) } }),
}));

import { joinRecording, joiningProgress, MESSAGES } from '@/lib/browser-recording';

const NOTE = '33333333-0000-4000-8000-000000000003';

/** What the server sends back when it has written a block and there is more to do. */
const more = (joined: number, total: number) => ({
  data: { ok: true, done: false, joined_parts: joined, total_parts: total },
  error: null,
});
const finished = { data: { ok: true, done: true, seconds: 825, parts: 165 }, error: null };

beforeEach(() => mockInvoke.mockReset());

describe('putting a recording together', () => {
  test('a short one is one call and nothing else', async () => {
    mockInvoke.mockResolvedValueOnce(finished);
    expect(await joinRecording(NOTE)).toEqual({ ok: true });
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith('join-recording', { body: { meeting_id: NOTE } });
  });

  test('A LONG ONE IS ASKED AGAIN UNTIL IT IS DONE', async () => {
    mockInvoke
      .mockResolvedValueOnce(more(300, 900))
      .mockResolvedValueOnce(more(600, 900))
      .mockResolvedValueOnce(finished);

    expect(await joinRecording(NOTE)).toEqual({ ok: true });
    expect(mockInvoke).toHaveBeenCalledTimes(3);
  });

  test('and it says how far it has got while it works', async () => {
    mockInvoke.mockResolvedValueOnce(more(300, 900)).mockResolvedValueOnce(finished);
    const said: string[] = [];
    await joinRecording(NOTE, (done, total) => said.push(joiningProgress(done, total)));
    // Only for the step that is not the last one: the finish takes the person to the note.
    expect(said).toEqual(['Putting your recording together… 33%']);
  });

  test('IT GIVES UP RATHER THAN ASKING FOR EVER', async () => {
    // A server that always says "more to do" must not turn into a loop hammering it until the
    // tab is closed. The pieces are untouched either way, so this is "try again later".
    mockInvoke.mockResolvedValue(more(5, 10_000));
    const result = await joinRecording(NOTE);
    expect(result.ok).toBe(false);
    expect(result.message).toBe(MESSAGES.joinTakingTooLong);
    // Bounded, and not by a number so large it is the same as for ever.
    expect(mockInvoke.mock.calls.length).toBeLessThanOrEqual(24);
  });

  test('NOT REACHING THE SERVER AND THE SERVER REFUSING ARE DIFFERENT THINGS', async () => {
    // These were the same sentence until 2026-12-19, which is why a function being killed by the
    // platform looked exactly like a dropped connection and took a live reproduction to tell
    // apart. Never again from the same words.
    mockInvoke.mockResolvedValueOnce({ data: null, error: new Error('network') });
    expect((await joinRecording(NOTE)).message).toBe(MESSAGES.cannotReachServer);

    mockInvoke.mockReset();
    mockInvoke.mockResolvedValueOnce({ data: { ok: false, message: 'Gyan could not join it.' }, error: null });
    expect((await joinRecording(NOTE)).message).toBe('Gyan could not join it.');

    expect(MESSAGES.cannotReachServer).not.toBe(MESSAGES.joinProblem);
  });

  test('a refusal stops the asking there and then', async () => {
    mockInvoke.mockResolvedValue({ data: { ok: false, message: 'no' }, error: null });
    await joinRecording(NOTE);
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  test('every one of these sentences points somewhere that exists', async () => {
    // The old wording sent people to a "Retry" button on the note screen, which is not built for
    // a note stuck at Uploading. "Finish it" on Home is, and it is what they all say now.
    for (const message of [MESSAGES.joinProblem, MESSAGES.cannotReachServer, MESSAGES.joinTakingTooLong]) {
      expect(message).toContain('Finish it');
      expect(message).not.toContain('Retry');
    }
  });
});

describe('how far along it is, in words', () => {
  test.each([
    [0, 900, '0%'],
    [300, 900, '33%'],
    [899, 900, '99%'],
  ])('%i of %i reads as %s', (done, total, expected) => {
    expect(joiningProgress(done, total)).toContain(expected);
  });

  test('it never says 100%, because that is what the next screen is for', () => {
    expect(joiningProgress(900, 900)).toContain('99%');
  });

  test('a total of nothing does not divide by zero', () => {
    expect(joiningProgress(0, 0)).toContain('0%');
  });
});

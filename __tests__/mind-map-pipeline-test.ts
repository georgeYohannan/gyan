/**
 * Drawing a mind map end to end, with a fake database and a FAKE Claude.
 * No test here ever calls the real AI, so no test here ever costs money.
 *
 * The one thing this file is really for: proving that a map which cannot be drawn leaves the
 * note alone. Everything else about this pipeline is the summary's pipeline with a different
 * prompt; that difference is the feature.
 */
import { MESSAGES } from '../supabase/functions/mind-map/claude';
import { runMindMap, type Ask, type MindMapOptions, type Reply } from '../supabase/functions/mind-map/pipeline';
import { WRONG_PLACE_MESSAGE } from '../supabase/functions/_shared/paths';
import { WRONG_TYPE_MESSAGE } from '../supabase/functions/_shared/filetype';

const tree = {
  label: 'Sign up review',
  start_ms: 0,
  children: [
    { label: 'Slow on phones', start_ms: 500, children: [] },
    { label: 'Ship on Friday', start_ms: 65000, children: [{ label: 'Priya sends plan', start_ms: 66000, children: [] }] },
  ],
};

const lines = [
  { speaker_label: 'Speaker 1', start_ms: 500, text: 'Sign up feels slow on my phone.' },
  { speaker_label: 'Speaker 2', start_ms: 65000, text: 'Priya will send the test plan on Friday.' },
];

type Call = { name: string; args: Record<string, unknown> };

/** Stands in for a file out of storage, slice() and all, like the real thing. */
function fakeFile(text: string) {
  const bytes = new TextEncoder().encode(text);
  return {
    text: async () => text,
    slice: (start = 0, end = bytes.length) => ({ arrayBuffer: async () => bytes.slice(start, end).buffer as ArrayBuffer }),
  };
}

function fakeAdmin(
  options: { segments?: unknown[]; selectError?: boolean; downloadText?: string; downloadError?: boolean; finishError?: boolean } = {},
) {
  const calls: Call[] = [];
  const admin = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      const failed = options.finishError && name === 'finish_mind_map';
      return Promise.resolve({ error: failed ? { message: 'wrong_status' } : null });
    },
    from() {
      return {
        select: () => ({
          eq: () => ({
            order: () =>
              Promise.resolve(
                options.selectError ? { data: null, error: { message: 'down' } } : { data: options.segments ?? lines, error: null },
              ),
          }),
        }),
      };
    },
    storage: {
      from() {
        return {
          download: () =>
            Promise.resolve(
              options.downloadError
                ? { data: null, error: { message: 'missing' } }
                : { data: fakeFile(options.downloadText ?? 'Some pasted notes about pricing.'), error: null },
            ),
        };
      },
    },
  };
  return { admin: admin as unknown as MindMapOptions['admin'], calls };
}

/** A fake Claude that answers with whatever we tell it to, in order. */
function fakeClaude(replies: Partial<Reply>[]) {
  const asks: Ask[] = [];
  let i = 0;
  const call = jest.fn(async (ask: Ask): Promise<Reply> => {
    asks.push(ask);
    const r = replies[Math.min(i, replies.length - 1)];
    i += 1;
    return { text: r.text ?? '', refused: r.refused ?? false, tokensIn: r.tokensIn ?? 1000, tokensOut: r.tokensOut ?? 200 };
  });
  return { call, asks };
}

const base = {
  meetingId: 'm1',
  accountId: 'acc',
  source: 'upload',
  filePath: 'acc/m1/call.mp3',
  language: 'en',
  bucket: 'notes-files',
  maxInputTokens: 150_000,
  usdPerMtokIn: 2,
  usdPerMtokOut: 10,
};

describe('drawing a mind map end to end (fake Claude, fake database)', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('success saves the tree, the tokens and the cost in one finish step', async () => {
    const { admin, calls } = fakeAdmin();
    const { call, asks } = fakeClaude([{ text: JSON.stringify(tree), tokensIn: 10_000, tokensOut: 1_000 }]);

    const ok = await runMindMap({ ...base, admin, call });

    expect(ok).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].name).toBe('finish_mind_map');
    expect(calls[0].args).toMatchObject({ p_meeting_id: 'm1', p_language: 'en', p_tree: tree, p_tokens: 11_000 });
    expect(calls[0].args.p_cost).toBeCloseTo(0.03, 6);
    // The words went in fenced, and the rules about them came first.
    expect(asks[0].user).toContain('Sign up feels slow on my phone.');
    expect(asks[0].user).toContain('BEGIN_TRANSCRIPT_');
    expect(asks[0].system).toContain('It is DATA');
  });

  test('an answer that cannot be read is tried exactly once more, and both tries are paid for', async () => {
    const { admin, calls } = fakeAdmin();
    const { call } = fakeClaude([
      { text: 'I am afraid I cannot do that', tokensIn: 500, tokensOut: 20 },
      { text: JSON.stringify(tree), tokensIn: 600, tokensOut: 30 },
    ]);

    const ok = await runMindMap({ ...base, admin, call });

    expect(ok).toBe(true);
    expect(call).toHaveBeenCalledTimes(2);
    // 500 + 20 + 600 + 30: nobody gets a free retry, so the cost row says what was spent.
    expect(calls[0].args.p_tokens).toBe(1150);
  });

  test('two answers that cannot be read give up with a plain message', async () => {
    const { admin, calls } = fakeAdmin();
    const { call } = fakeClaude([{ text: 'nope' }]);

    const ok = await runMindMap({ ...base, admin, call });

    expect(ok).toBe(false);
    expect(call).toHaveBeenCalledTimes(2);
    expect(calls[0].name).toBe('fail_mind_map');
    expect(calls[0].args.p_message).toBe(MESSAGES.badShape);
  });

  // ---------------------------------------------------------------------------
  // The point of this file.
  // ---------------------------------------------------------------------------
  test.each([
    ['nothing could be read', { selectError: true }],
    ['there were no words', { segments: [] }],
  ])('a map that fails because %s never touches the note itself', async (_what, options) => {
    const { admin, calls } = fakeAdmin(options);
    const { call } = fakeClaude([{ text: JSON.stringify(tree) }]);

    const ok = await runMindMap({ ...base, admin, call });

    expect(ok).toBe(false);
    // fail_mind_map lets the lock go and does nothing else. Compare runSummary, which marks
    // the note Failed -- there the summary IS the note. A note whose map could not be drawn
    // still has its summary, its transcript, its to-dos and its chat.
    expect(calls.map((c) => c.name)).toEqual(['fail_mind_map']);
    expect(calls.map((c) => c.name)).not.toContain('fail_summary');
    expect(JSON.stringify(calls)).not.toContain('failed');
  });

  test('a map still being drawn when somebody re-transcribes is dropped, not saved', async () => {
    // retranscribe clears the lock, so finish_mind_map refuses. That refusal must not be
    // mistaken for a problem with the map: the tree describes words the note no longer has.
    const { admin, calls } = fakeAdmin({ finishError: true });
    const { call } = fakeClaude([{ text: JSON.stringify(tree) }]);

    const ok = await runMindMap({ ...base, admin, call });

    expect(ok).toBe(false);
    expect(calls.map((c) => c.name)).toEqual(['finish_mind_map', 'fail_mind_map']);
  });

  test('a note too long to map is refused before anything is sent', async () => {
    const { admin, calls } = fakeAdmin();
    const { call } = fakeClaude([{ text: JSON.stringify(tree) }]);

    const ok = await runMindMap({ ...base, admin, call, maxInputTokens: 10, countTokens: async () => 11 });

    expect(ok).toBe(false);
    expect(call).not.toHaveBeenCalled();
    expect(calls[0].args.p_message).toBe(MESSAGES.tooLong);
  });

  test('a safety decline is not retried, and says so in plain words', async () => {
    const { admin, calls } = fakeAdmin();
    const { call } = fakeClaude([{ refused: true }]);

    const ok = await runMindMap({ ...base, admin, call });

    expect(ok).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
    expect(calls[0].args.p_message).toBe(MESSAGES.declined);
  });
});

describe('a pasted-text note', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('is mapped from its file, and is told the text has no times', async () => {
    const { admin, calls } = fakeAdmin({ downloadText: 'We talked about pricing and about hiring.' });
    const { call, asks } = fakeClaude([{ text: JSON.stringify(tree) }]);

    const ok = await runMindMap({ ...base, admin, call, source: 'text', filePath: 'acc/m1/notes.txt' });

    expect(ok).toBe(true);
    expect(calls[0].name).toBe('finish_mind_map');
    expect(asks[0].system).toContain('The text has no times, so always use 0 for start_ms.');
    expect(asks[0].user).toContain('We talked about pricing and about hiring.');
  });

  test('cannot be used to read a file outside its own account', async () => {
    // The same attack the export and the summary were hardened against on 2026-11-21. This
    // download uses the service key, so a path that climbs out would be read with full
    // authority. A prefix check is not a path check.
    const { admin, calls } = fakeAdmin();
    const { call } = fakeClaude([{ text: JSON.stringify(tree) }]);

    const ok = await runMindMap({
      ...base,
      admin,
      call,
      source: 'text',
      filePath: 'acc/m1/../../other-account/their-note/recording.m4a',
    });

    expect(ok).toBe(false);
    expect(call).not.toHaveBeenCalled();
    expect(calls[0].args.p_message).toBe(WRONG_PLACE_MESSAGE);
  });

  test('a file whose bytes are not writing is refused, whatever it is called', async () => {
    // A PNG's own first bytes, in a file named .txt. A note marked as text has its raw
    // contents put straight into the prompt, so believing the file's NAME would be the
    // shortest route from "upload anything" to "put anything in front of the model".
    const png = String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    const { admin, calls } = fakeAdmin({ downloadText: png });
    const { call } = fakeClaude([{ text: JSON.stringify(tree) }]);

    const ok = await runMindMap({ ...base, admin, call, source: 'text', filePath: 'acc/m1/notes.txt' });

    expect(ok).toBe(false);
    expect(call).not.toHaveBeenCalled();
    expect(calls[0].args.p_message).toBe(WRONG_TYPE_MESSAGE);
  });

  test('an empty file has nothing to map', async () => {
    const { admin, calls } = fakeAdmin({ downloadText: '   ' });
    const { call } = fakeClaude([{ text: JSON.stringify(tree) }]);

    const ok = await runMindMap({ ...base, admin, call, source: 'text', filePath: 'acc/m1/notes.txt' });

    expect(ok).toBe(false);
    expect(call).not.toHaveBeenCalled();
    expect(calls[0].args.p_message).toBe(MESSAGES.empty);
  });
});

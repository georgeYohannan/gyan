/**
 * Building a note's passages end to end, with a fake database and a FAKE embedding service.
 * No test here ever calls OpenAI, so no test here ever costs money.
 *
 * The two things this file is really for: proving that a note which cannot be indexed is left
 * completely alone, and proving the job is safe to run again at any point.
 */
import { EMBED_MESSAGES } from '../supabase/functions/_shared/embeddings';
import { costFor, runBackfill, runEmbed, type EmbedOptions } from '../supabase/functions/embed/pipeline';
import { WRONG_PLACE_MESSAGE } from '../supabase/functions/_shared/paths';
import { WRONG_TYPE_MESSAGE } from '../supabase/functions/_shared/filetype';

const lines = [
  { id: 's1', speaker_label: 'Speaker 1', start_ms: 0, end_ms: 4000, text: 'Let us start with the sign up screen.' },
  { id: 's2', speaker_label: 'Speaker 2', start_ms: 4200, end_ms: 9000, text: 'It still feels slow on my phone.' },
  { id: 's3', speaker_label: 'Speaker 1', start_ms: 65000, end_ms: 71000, text: 'Priya will send the test plan on Friday.' },
];

type Call = { name: string; args: Record<string, unknown> };

function fakeFile(text: string) {
  const bytes = new TextEncoder().encode(text);
  return {
    text: async () => text,
    slice: (start = 0, end = bytes.length) => ({ arrayBuffer: async () => bytes.slice(start, end).buffer as ArrayBuffer }),
  };
}

function fakeAdmin(
  options: {
    claim?: unknown;
    claimError?: string;
    segments?: unknown[];
    selectError?: boolean;
    saveError?: boolean;
    needing?: { id: string }[];
    needingError?: boolean;
    downloadText?: string;
    downloadError?: boolean;
  } = {},
) {
  const calls: Call[] = [];
  const admin = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      if (name === 'claim_chunks') {
        if (options.claimError) return Promise.resolve({ data: null, error: { message: options.claimError } });
        return Promise.resolve({
          data: options.claim ?? [{ account_id: 'acc', source: 'upload', file_path: 'acc/m1/call.mp3', status: 'ready' }],
          error: null,
        });
      }
      if (name === 'notes_needing_chunks') {
        return options.needingError
          ? Promise.resolve({ data: null, error: { message: 'down' } })
          : Promise.resolve({ data: options.needing ?? [], error: null });
      }
      if (name === 'save_chunks' && options.saveError) {
        return Promise.resolve({ data: null, error: { message: 'wrong_status' } });
      }
      return Promise.resolve({ data: null, error: null });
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
                : { data: fakeFile(options.downloadText ?? 'About pricing.\n\nAbout hiring.'), error: null },
            ),
        };
      },
    },
  };
  return { admin: admin as unknown as EmbedOptions['admin'], calls };
}

/** A fake embedding service that hands back a vector of the right size for every text. */
function fakeEmbedder(options: { fails?: boolean; short?: boolean } = {}) {
  const batches: string[][] = [];
  const embed = jest.fn(async (texts: string[]) => {
    batches.push(texts);
    if (options.fails) throw new Error('service down');
    const vectors = (options.short ? texts.slice(1) : texts).map((_, i) => [i, 0, 0, 0]);
    return { vectors, tokens: texts.length * 10 };
  });
  return { embed, batches };
}

const base = {
  meetingId: 'm1',
  bucket: 'notes-files',
  model: 'text-embedding-3-large',
  batchSize: 64,
  usdPerMtok: 0.13,
};

describe('building one note passages', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('success saves every passage, the tokens and the cost in one step', async () => {
    const { admin, calls } = fakeAdmin();
    const { embed } = fakeEmbedder();

    const result = await runEmbed({ ...base, admin, embed });

    expect(result.ok).toBe(true);
    expect(calls.map((c) => c.name)).toEqual(['claim_chunks', 'save_chunks']);
    const saved = calls[1].args;
    expect(saved.p_model).toBe('text-embedding-3-large');
    expect((saved.p_chunks as unknown[]).length).toBe(result.chunks);
    expect(saved.p_tokens).toBe(result.tokens);
    // Every passage carries its own numbers, its place and the line it starts at.
    for (const row of saved.p_chunks as Record<string, unknown>[]) {
      expect(Array.isArray(row.embedding)).toBe(true);
      expect(typeof row.first_segment_id).toBe('string');
      expect(typeof row.token_count).toBe('number');
    }
    expect(embed).toHaveBeenCalledTimes(1);
  });

  test('a long note is embedded in batches, and every passage still gets its own vector', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: `s${i}`,
      speaker_label: 'Speaker 1',
      start_ms: i * 100_000,
      end_ms: i * 100_000 + 90_000,
      text: `Sentence number ${i}.`,
    }));
    const { admin, calls } = fakeAdmin({ segments: many });
    const { embed, batches } = fakeEmbedder();

    const result = await runEmbed({ ...base, admin, embed, batchSize: 8 });

    expect(result.ok).toBe(true);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat()).toHaveLength(result.chunks);
    expect((calls[1].args.p_chunks as unknown[]).length).toBe(result.chunks);
  });

  test('a batch that comes back short is refused rather than saving a wrong set', async () => {
    // A passage saved against another passage numbers would never fail and never be noticed.
    const { admin, calls } = fakeAdmin();
    const { embed } = fakeEmbedder({ short: true });

    const result = await runEmbed({ ...base, admin, embed });

    expect(result.ok).toBe(false);
    expect(calls.map((c) => c.name)).toEqual(['claim_chunks', 'fail_chunks']);
  });

  // ======================================================================
  // The point of this file.
  // ======================================================================
  test.each([
    ['the words could not be read', { selectError: true }],
    ['the service was down', { embedFails: true }],
    ['saving was refused', { saveError: true }],
  ])('a note that cannot be indexed because %s is left completely alone', async (_what, options) => {
    const { admin, calls } = fakeAdmin(options as Record<string, unknown>);
    const { embed } = fakeEmbedder({ fails: (options as { embedFails?: boolean }).embedFails });

    const result = await runEmbed({ ...base, admin, embed });

    expect(result.ok).toBe(false);
    // fail_chunks lets the lock go and does nothing else. The note is still Ready, still has
    // its summary, its transcript, its to-dos, its chat and its map, and keyword search still
    // finds it. It simply cannot be found by meaning yet.
    expect(calls[calls.length - 1].name).toBe('fail_chunks');
    expect(calls.map((c) => c.name)).not.toContain('fail_summary');
    expect(JSON.stringify(calls)).not.toContain('"status"');
  });

  test('a note somebody else is already doing is left to them, and nothing is spent', async () => {
    const { admin, calls } = fakeAdmin({ claimError: 'wrong_status' });
    const { embed } = fakeEmbedder();

    const result = await runEmbed({ ...base, admin, embed });

    expect(result.ok).toBe(false);
    expect(embed).not.toHaveBeenCalled();
    // Not even a fail_chunks: the lock belongs to the other run and must not be taken from it.
    expect(calls.map((c) => c.name)).toEqual(['claim_chunks']);
  });

  test('a note with no words is not a failure, and says so', async () => {
    const { admin, calls } = fakeAdmin({ segments: [] });
    const { embed } = fakeEmbedder();

    const result = await runEmbed({ ...base, admin, embed });

    expect(result).toMatchObject({ ok: false, reason: 'no_words' });
    expect(embed).not.toHaveBeenCalled();
    expect(calls.map((c) => c.name)).toEqual(['claim_chunks', 'fail_chunks']);
  });

  test('running it again simply replaces what is there', async () => {
    // Which is what makes the whole job safe to retry: save_chunks deletes and inserts in one
    // step, so a half-built set of passages never exists for a search to find.
    const { admin, calls } = fakeAdmin();
    const { embed } = fakeEmbedder();

    await runEmbed({ ...base, admin, embed });
    await runEmbed({ ...base, admin, embed });

    const saves = calls.filter((c) => c.name === 'save_chunks');
    expect(saves).toHaveLength(2);
    expect(saves[0].args.p_chunks).toEqual(saves[1].args.p_chunks);
  });
});

describe('a pasted-text note', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  const asText = { claim: [{ account_id: 'acc', source: 'text', file_path: 'acc/m1/notes.txt', status: 'ready' }] };

  test('is indexed from its paragraphs, each pointing at itself', async () => {
    const { admin, calls } = fakeAdmin(asText);
    const { embed } = fakeEmbedder();

    const result = await runEmbed({ ...base, admin, embed });

    expect(result.ok).toBe(true);
    const rows = calls[1].args.p_chunks as Record<string, unknown>[];
    expect(rows.map((r) => r.first_segment_id)).toEqual(['p1', 'p2']);
    expect(rows.every((r) => r.start_ms === 0)).toBe(true);
  });

  test('cannot be used to read a file outside its own account', async () => {
    const { admin, calls } = fakeAdmin({
      claim: [{ account_id: 'acc', source: 'text', file_path: 'acc/m1/../../other/their-note/recording.m4a', status: 'ready' }],
    });
    const { embed } = fakeEmbedder();

    const result = await runEmbed({ ...base, admin, embed });

    expect(result.ok).toBe(false);
    expect(embed).not.toHaveBeenCalled();
    expect(calls[1].args.p_message).toBe(WRONG_PLACE_MESSAGE);
  });

  test('a file whose bytes are not writing is refused, whatever it is called', async () => {
    const png = String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    const { admin, calls } = fakeAdmin({ ...asText, downloadText: png });
    const { embed } = fakeEmbedder();

    const result = await runEmbed({ ...base, admin, embed });

    expect(result.ok).toBe(false);
    expect(embed).not.toHaveBeenCalled();
    expect(calls[1].args.p_message).toBe(WRONG_TYPE_MESSAGE);
  });
});

describe('the backfill', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('asks the database which notes still need doing, and does them', async () => {
    const { admin, calls } = fakeAdmin({ needing: [{ id: 'm1' }, { id: 'm2' }] });
    const { embed } = fakeEmbedder();

    const done = await runBackfill({ ...base, admin, embed }, 10);

    expect(done.looked).toBe(2);
    expect(done.done).toBe(2);
    expect(done.failed).toBe(0);
    expect(done.chunks).toBeGreaterThan(0);
    // It names the model, so a note built by a different one is picked up as still needing doing.
    expect(calls[0].args).toEqual({ p_limit: 10, p_model: 'text-embedding-3-large' });
  });

  test('a note with no words is not reported as a failure', async () => {
    // Or the founder would go chasing a problem that is not there.
    const { admin } = fakeAdmin({ needing: [{ id: 'm1' }], segments: [] });
    const { embed } = fakeEmbedder();

    const done = await runBackfill({ ...base, admin, embed }, 10);

    expect(done).toMatchObject({ looked: 1, done: 0, failed: 0 });
  });

  test('a real failure is counted, and the run carries on to the next note', async () => {
    let asked = 0;
    const { admin } = fakeAdmin({ needing: [{ id: 'm1' }, { id: 'm2' }] });
    const embed = jest.fn(async (texts: string[]) => {
      asked += 1;
      if (asked === 1) throw new Error('service down');
      return { vectors: texts.map(() => [0, 0, 0, 0]), tokens: 5 };
    });

    const done = await runBackfill({ ...base, admin, embed }, 10);

    expect(done).toMatchObject({ looked: 2, done: 1, failed: 1 });
  });

  test('nothing left to do answers at once and costs nothing', async () => {
    const { admin } = fakeAdmin({ needing: [] });
    const { embed } = fakeEmbedder();

    const done = await runBackfill({ ...base, admin, embed }, 10);

    expect(done).toMatchObject({ looked: 0, done: 0, failed: 0, chunks: 0, tokens: 0 });
    expect(embed).not.toHaveBeenCalled();
  });

  test('a database that will not answer says so rather than reporting nothing to do', async () => {
    const { admin } = fakeAdmin({ needingError: true });
    const { embed } = fakeEmbedder();
    await expect(runBackfill({ ...base, admin, embed }, 10)).rejects.toThrow(EMBED_MESSAGES.unknown);
  });
});

test('the cost is the tokens at the rate in settings', () => {
  expect(costFor(1_000_000, 0.13)).toBeCloseTo(0.13, 6);
  // A one hour meeting is roughly 12,000 tokens: about a sixth of a cent.
  expect(costFor(12_000, 0.13)).toBeCloseTo(0.00156, 6);
  expect(costFor(0, 0.13)).toBe(0);
});

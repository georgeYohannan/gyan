/**
 * Turning words into numbers. The real OpenAI is never called here, so no test costs money.
 *
 * THE TEST THAT MATTERS MOST is the one about order. If a vector were ever lined up against
 * the wrong passage, nothing would fail, nothing would warn, and search would quietly return
 * the wrong passages for ever. It is the same trap the translation step was careful about on
 * 2026-11-18, where words coming back in a different order were treated as a bad answer rather
 * than quietly lined up wrongly.
 */
import {
  EMBED_MESSAGES,
  EmbeddingError,
  embedBatch,
  embedOne,
  messageForStatus,
  type FetchLike,
} from '../supabase/functions/_shared/embeddings';

const DIMENSIONS = 4;
const base = { model: 'text-embedding-3-large', dimensions: DIMENSIONS, apiKey: 'sk-test', retries: 0 };

/** A fake OpenAI that answers with whatever we tell it to. */
function fakeOpenAi(replies: { ok?: boolean; status?: number; body?: unknown }[]) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  let i = 0;
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const r = replies[Math.min(i, replies.length - 1)];
    i += 1;
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.body ?? {} };
  };
  return { fetchImpl, calls };
}

/** A reply in OpenAI's shape, with `index` saying which input each vector belongs to. */
function reply(rows: { index: number; embedding: number[] }[], tokens = 42) {
  return { body: { data: rows, usage: { total_tokens: tokens } } };
}

describe('embedding a batch', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  test('asks for the model, the size and the texts, and hands back the vectors and the cost', async () => {
    const { fetchImpl, calls } = fakeOpenAi([
      reply([
        { index: 0, embedding: [1, 0, 0, 0] },
        { index: 1, embedding: [0, 1, 0, 0] },
      ], 123),
    ]);

    const got = await embedBatch(['about pricing', 'about hiring'], { ...base, fetchImpl });

    expect(got.vectors).toEqual([[1, 0, 0, 0], [0, 1, 0, 0]]);
    expect(got.tokens).toBe(123);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.openai.com/v1/embeddings');
    expect(calls[0].body).toEqual({
      model: 'text-embedding-3-large',
      input: ['about pricing', 'about hiring'],
      dimensions: DIMENSIONS,
      encoding_format: 'float',
    });
  });

  // ======================================================================
  test('VECTORS ARE LINED UP BY THE INDEX THEY CAME WITH, not by the order they arrive in', async () => {
    // Answered back to front on purpose. Trusting the order would hand the first passage the
    // second passage's numbers, and nothing anywhere would say so.
    const { fetchImpl } = fakeOpenAi([
      reply([
        { index: 1, embedding: [0, 1, 0, 0] },
        { index: 0, embedding: [1, 0, 0, 0] },
      ]),
    ]);

    const got = await embedBatch(['first', 'second'], { ...base, fetchImpl });
    expect(got.vectors).toEqual([[1, 0, 0, 0], [0, 1, 0, 0]]);
  });

  test('two vectors claiming the same place is refused rather than guessed at', async () => {
    const { fetchImpl } = fakeOpenAi([
      reply([
        { index: 0, embedding: [1, 0, 0, 0] },
        { index: 0, embedding: [0, 1, 0, 0] },
      ]),
    ]);
    await expect(embedBatch(['a', 'b'], { ...base, fetchImpl })).rejects.toThrow(EmbeddingError);
  });

  test('a vector of the wrong size is refused, because it would never fit the column', async () => {
    const { fetchImpl } = fakeOpenAi([reply([{ index: 0, embedding: [1, 2, 3] }])]);
    await expect(embedBatch(['a'], { ...base, fetchImpl })).rejects.toThrow(EmbeddingError);
  });

  test('fewer vectors than texts is refused, rather than saving a short set', async () => {
    const { fetchImpl } = fakeOpenAi([reply([{ index: 0, embedding: [1, 0, 0, 0] }])]);
    await expect(embedBatch(['a', 'b'], { ...base, fetchImpl })).rejects.toThrow(EmbeddingError);
  });

  test('nothing to embed costs nothing and calls nobody', async () => {
    const { fetchImpl, calls } = fakeOpenAi([reply([])]);
    expect(await embedBatch([], { ...base, fetchImpl })).toEqual({ vectors: [], tokens: 0 });
    expect(calls).toHaveLength(0);
  });

  test('no key means Gyan says it is not set up, rather than calling with nothing', async () => {
    const { fetchImpl, calls } = fakeOpenAi([reply([])]);
    await expect(embedBatch(['a'], { ...base, apiKey: '', fetchImpl })).rejects.toThrow(EMBED_MESSAGES.notSetUp);
    expect(calls).toHaveLength(0);
  });
});

describe('when the service will not answer', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  const noSleep = async () => {};

  test('busy is worth asking again, and the second answer is used', async () => {
    const { fetchImpl, calls } = fakeOpenAi([
      { ok: false, status: 429 },
      reply([{ index: 0, embedding: [1, 0, 0, 0] }]),
    ]);
    const got = await embedBatch(['a'], { ...base, fetchImpl, retries: 2, sleep: noSleep });
    expect(got.vectors).toEqual([[1, 0, 0, 0]]);
    expect(calls).toHaveLength(2);
  });

  test('a bad request is OUR fault, so asking again would only spend money repeating it', async () => {
    const { fetchImpl, calls } = fakeOpenAi([{ ok: false, status: 400 }]);
    await expect(embedBatch(['a'], { ...base, fetchImpl, retries: 2, sleep: noSleep })).rejects.toThrow(
      EMBED_MESSAGES.tooLong,
    );
    expect(calls).toHaveLength(1);
  });

  test('a wrong key says it is not set up, not that the service is busy', async () => {
    const { fetchImpl } = fakeOpenAi([{ ok: false, status: 401 }]);
    await expect(embedBatch(['a'], { ...base, fetchImpl, sleep: noSleep })).rejects.toThrow(EMBED_MESSAGES.notSetUp);
  });

  test('giving up says something a person can read', async () => {
    const { fetchImpl, calls } = fakeOpenAi([{ ok: false, status: 503 }]);
    await expect(embedBatch(['a'], { ...base, fetchImpl, retries: 2, sleep: noSleep })).rejects.toThrow(
      EMBED_MESSAGES.busy,
    );
    expect(calls).toHaveLength(3);
  });

  test.each([
    [401, EMBED_MESSAGES.notSetUp],
    [402, EMBED_MESSAGES.service],
    [429, EMBED_MESSAGES.busy],
    [500, EMBED_MESSAGES.busy],
    [413, EMBED_MESSAGES.tooLong],
    [418, EMBED_MESSAGES.unknown],
  ])('a %i is explained as something a person can act on', (status, message) => {
    expect(messageForStatus(status)).toBe(message);
  });
});

test('embedding one thing is the batch of one', async () => {
  const { fetchImpl, calls } = fakeOpenAi([reply([{ index: 0, embedding: [0, 0, 1, 0] }], 7)]);
  const got = await embedOne('what did we decide about pricing', { ...base, fetchImpl });
  expect(got.vectors).toEqual([[0, 0, 1, 0]]);
  expect(got.tokens).toBe(7);
  expect(calls[0].body.input).toEqual(['what did we decide about pricing']);
});

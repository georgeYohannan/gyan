// Turning words into numbers, so Gyan can find a passage that MEANS the same thing as a
// question even when it uses none of the same words.
//
// WHICH MODEL, AND WHY (decided with the founder 2026-12-09). OpenAI `text-embedding-3-large`,
// asked for 1024 numbers rather than its full 3072. The choice was made on how the vendor
// treats the data, not on price or on a benchmark: OpenAI's own pages say plainly that they do
// not train on API data by default, that inputs are kept for at most 30 days, that zero
// retention can be asked for, and that they will sign a BAA. Voyage was cheaper and claims
// better multilingual quality, and was turned down because its pages read the way Deepgram's
// did in November -- storage and training as a one-way opt-out -- with its terms and security
// pages both returning 404. docs/security/vendors.md carries the detail and what is left to ask.
//
// IT LIVES IN _shared BECAUSE TWO FUNCTIONS NEED IT. The `embed` function builds a note's
// passages; the `chat` function embeds a question before asking across all notes. _shared is
// deployed with every function, which is how `untrusted.ts` is already shared, so this is one
// copy rather than two that could drift on something as unforgiving as a vector size.
//
// NO SDK. This is one POST to one address. The alternative is another outside package inside
// the part of Gyan that handles people's meetings, which is the argument that kept the export
// zip hand-written (docs/decisions.md 2026-11-21).

declare const Deno: { env: { get(name: string): string | undefined } };

const ENDPOINT = 'https://api.openai.com/v1/embeddings';

/**
 * The model, and how many numbers to ask it for.
 *
 * THESE LIVE HERE RATHER THAN IN embed/settings.ts because two functions need them: `embed`
 * builds a note's passages and searches, and `chat` embeds a question before asking across all
 * notes. Beside the sending address in `_shared/sender.ts`, which two functions share for the
 * same reason. `embed/settings.ts` re-exports them, so that file is still the one place to look.
 *
 * A function CAN import across function folders -- `bot-webhook` imports `../bot/` and has been
 * deployed and used against real meetings -- so this is about there being one copy of a number
 * that must never disagree with itself, not about what will deploy.
 *
 * CHANGING THE SIZE IS NOT A ONE LINE CHANGE: it is written into the chunks column, so it needs
 * a migration, and numbers from two models cannot be compared, so everything has to be built
 * again. `meetings.chunks_model` is what lets the database say which notes still need it.
 */
export const EMBED_MODEL = 'text-embedding-3-large';
export const EMBED_DIMENSIONS = 1024;

/** A plain-words error that is safe to show to a person. */
export class EmbeddingError extends Error {}

export const EMBED_MESSAGES = {
  notSetUp: 'Gyan cannot search by meaning yet, because it has not been set up to. Please tell the Gyan team.',
  busy: 'The search service is busy. Please try again in a minute.',
  service: 'Gyan could not reach its search service right now. Please try again in a little while.',
  tooLong: 'That is too long to search for. Please try a shorter question.',
  unknown: 'Something went wrong while searching. Please try again.',
} as const;

/** Turns a problem from OpenAI into a plain message. */
export function messageForStatus(status: number): string {
  if (status === 401 || status === 403) return EMBED_MESSAGES.notSetUp;
  if (status === 402) return EMBED_MESSAGES.service;
  if (status === 429 || status === 408 || status === 504 || status >= 500) return EMBED_MESSAGES.busy;
  if (status === 400 || status === 413 || status === 422) return EMBED_MESSAGES.tooLong;
  return EMBED_MESSAGES.unknown;
}

export type Embedded = {
  /** One vector per piece of text handed in, in the SAME ORDER. */
  vectors: number[][];
  /** What it cost, in tokens, for the ai_usage row. */
  tokens: number;
};

/** The parts of a `fetch` reply this code uses. Injected, so tests never go near the network. */
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export type EmbedOptions = {
  model: string;
  dimensions: number;
  apiKey: string;
  fetchImpl?: FetchLike;
  /** How many times to try again when the service is busy. Tests pass 0. */
  retries?: number;
  /** Waits between tries. Tests pass a no-op, so no test ever really sleeps. */
  sleep?: (ms: number) => Promise<void>;
};

const sleepReally = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Embeds a batch of texts, in one request.
 *
 * THE ORDER MATTERS MORE THAN IT LOOKS. The reply carries an `index` per vector and this reads
 * it rather than trusting the order they arrive in. If a vector were lined up against the wrong
 * passage, nothing would fail: search would simply return the wrong passages for ever, and
 * there is no way to see that from the outside. It is the same mistake the translation step was
 * careful about on 2026-11-18, where words coming back in a different order were treated as a
 * bad answer rather than quietly lined up wrongly.
 */
export async function embedBatch(texts: string[], o: EmbedOptions): Promise<Embedded> {
  if (texts.length === 0) return { vectors: [], tokens: 0 };
  if (!o.apiKey) throw new EmbeddingError(EMBED_MESSAGES.notSetUp);

  const call = o.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const pause = o.sleep ?? sleepReally;
  const tries = Math.max(0, o.retries ?? 2) + 1;

  let lastStatus = 0;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    const res = await call(ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${o.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: o.model, input: texts, dimensions: o.dimensions, encoding_format: 'float' }),
    });

    if (res.ok) {
      const body = (await res.json()) as {
        data?: { index?: number; embedding?: number[] }[];
        usage?: { total_tokens?: number };
      };
      const rows = body.data ?? [];
      if (rows.length !== texts.length) throw new EmbeddingError(EMBED_MESSAGES.unknown);

      const vectors: number[][] = new Array(texts.length);
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const at = typeof row.index === 'number' ? row.index : i;
        const vector = row.embedding;
        if (!Array.isArray(vector) || vector.length !== o.dimensions) {
          throw new EmbeddingError(EMBED_MESSAGES.unknown);
        }
        if (at < 0 || at >= texts.length || vectors[at] !== undefined) {
          throw new EmbeddingError(EMBED_MESSAGES.unknown);
        }
        vectors[at] = vector;
      }
      if (vectors.some((v) => v === undefined)) throw new EmbeddingError(EMBED_MESSAGES.unknown);

      return { vectors, tokens: body.usage?.total_tokens ?? 0 };
    }

    lastStatus = res.status;
    // Busy or broken at their end is worth asking again. Anything else is our fault and asking
    // again would only spend money repeating the same mistake.
    const worthRetrying = res.status === 429 || res.status === 408 || res.status >= 500;
    if (!worthRetrying || attempt === tries) break;
    await pause(400 * attempt);
  }

  throw new EmbeddingError(messageForStatus(lastStatus));
}

/** Embeds one piece of text, for a search box or a question. */
export async function embedOne(text: string, o: EmbedOptions): Promise<Embedded> {
  const { vectors, tokens } = await embedBatch([text], o);
  return { vectors, tokens };
}

/** The key, read from the one place it lives. Never reaches the app. */
export function embeddingKey(): string {
  return Deno.env.get('OPENAI_API_KEY') ?? '';
}

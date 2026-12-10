// Settings for the embed function. Change them here, not inside the code.

/**
 * The embedding model, and how many numbers to ask it for.
 *
 * Chosen with the founder on 2026-12-09, on how the vendor treats the data rather than on price
 * (see supabase/functions/_shared/embeddings.ts for the reasoning and docs/decisions.md for the
 * comparison). 1024 rather than its full 3072 because Postgres indexes a vector of up to 2,000
 * numbers directly, because 1024 numbers is 4 KB a passage against a 500 MB free database, and
 * because the model supports being asked for fewer on purpose.
 *
 * CHANGING EITHER OF THESE IS NOT A ONE LINE CHANGE. The vector size is written into the chunks
 * table, so a different number needs a migration, and numbers from two models cannot be
 * compared to one another, so everything already built has to be built again. `chunks.model` and
 * `meetings.chunks_model` exist so the database can tell you which notes still need it, and
 * `notes_needing_chunks` takes the model name for exactly that reason.
 */
export const EMBED_MODEL = 'text-embedding-3-large';
export const EMBED_DIMENSIONS = 1024;

/**
 * What OpenAI charges, used only to log cost in ai_usage.
 * text-embedding-3-large: $0.13 per million tokens (developers.openai.com pricing, checked
 * 2026-12-09). About a sixth of a cent for a 1 hour meeting -- against 31 cents for Deepgram
 * and 4 to 6 cents for the Claude summary on that same hour.
 */
export const USD_PER_MTOK = 0.13;

/**
 * How long a passage should be, in speech.
 *
 * docs/data-model.md step 4 says "about 1 to 2 minutes of speech". 90 seconds is the middle of
 * that. Short enough that a passage is about one thing, long enough that it carries its own
 * context -- a single transcript line embedded alone is mostly noise, because half of them are
 * "yes", "right" and "can you hear me".
 */
export const TARGET_SECONDS = 90;

/**
 * The most characters one passage may hold, whatever the clock says.
 * Someone reading a prepared statement can put a great deal into 90 seconds, and the model
 * stops reading at its own limit rather than telling us it did.
 */
export const MAX_CHUNK_CHARS = 4000;

/** How many passages go in one request to OpenAI. Their limit is far higher; this is polite. */
export const BATCH_SIZE = 64;

/**
 * The most passages one note may have. An hour of talking is about 40, so this is roughly a
 * twelve hour meeting -- a ceiling against a runaway, not a limit anybody will meet.
 */
export const MAX_CHUNKS_PER_NOTE = 500;

/** The longest thing somebody may search for. A search box, not an essay. */
export const MAX_QUERY_LENGTH = 1000;

/** How many notes one backfill run works through before answering. */
export const BACKFILL_BATCH = 10;

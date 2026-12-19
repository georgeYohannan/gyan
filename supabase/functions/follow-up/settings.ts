// Every number the follow-up function spends money by. Kept here and not in the code, so the
// model can be changed or the cost retuned without reading the logic -- the same split every
// other AI function in Gyan uses.

/** The model that writes a follow-up. Same one that writes summaries. */
export const CLAUDE_MODEL = 'claude-sonnet-5-5';

/**
 * How hard it thinks. 'low', like the summary and the chat: a follow-up email is rewriting
 * words that are already in front of the model, not working anything out.
 */
export const CLAUDE_EFFORT = 'low' as const;

/** An email is short. This is roughly four times the longest one anybody would want. */
export const CLAUDE_MAX_TOKENS = 2000;

/** Claude Sonnet 5.5, from the Claude API pricing page. Dollars per million tokens. */
export const USD_PER_MTOK_IN = 2.0;
export const USD_PER_MTOK_OUT = 10.0;

/** A summary and its to-dos are small, so this is never reached in practice. */
export const MAX_INPUT_TOKENS = 60_000;

/** A rare safety decline is retried on another model inside the same call. */
export const USE_REFUSAL_FALLBACK = true;

/** The most people one follow-up may go to. The same cap the recap email uses. */
export const MAX_RECIPIENTS = 50;

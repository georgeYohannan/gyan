// Settings for the mind-map function. Change them here, not inside the code.

/**
 * The Claude model that draws the mind map.
 * The same model the summary uses, for the same reasons (docs/decisions.md 2026-11-18): it is
 * good at reading meetings, it can be told to answer in a strict shape, and it costs about half
 * of the Opus model. Kept in its own file rather than shared with the summary's, so a map can be
 * tuned or moved to another model without touching summaries.
 * To change model later, change only this line.
 */
export const CLAUDE_MODEL = 'claude-sonnet-5-5';

/**
 * How hard the model thinks before it answers: 'low', 'medium' or 'high'.
 * 'low' to start with. Grouping topics is reading work, like summarizing. Raise it if maps of
 * long, rambling meetings come back as a flat list rather than a grouped tree.
 */
export const CLAUDE_EFFORT = 'low';

/**
 * The most the answer may be. A map is at most 3 levels deep with at most 7 branches under any
 * topic, and every label is 1 to 5 words, so the whole tree is small. This is already generous.
 */
export const CLAUDE_MAX_TOKENS = 4000;

/**
 * What Claude charges, used only to log cost in ai_usage.
 * Claude Sonnet 5.5: $2.00 per million tokens in, $10.00 per million out
 * (platform.claude.com pricing, checked 2026-11-17). About 3 cents for a 1 hour meeting, which
 * is why the founder chose to build a map only when somebody opens the tab (2026-12-09).
 * This is NOT a plan price, so it is not in the plans table.
 */
export const USD_PER_MTOK_IN = 2.0;
export const USD_PER_MTOK_OUT = 10.0;

/**
 * The most transcript we will send in one request. The same number the summary uses.
 * If a note is somehow bigger we stop and say so. We never cut the text off quietly.
 */
export const MAX_INPUT_TOKENS = 150_000;

/**
 * Very rarely a safety check makes the model decline a request. With this on, the service tries
 * another model in the same call instead of the map failing. Set it to false to turn that off.
 */
export const USE_REFUSAL_FALLBACK = true;

/**
 * The shape rules from docs/data-model.md, as numbers, so the checks in claude.ts and the
 * prompt cannot drift apart. A tree that breaks these is trimmed back to them, never refused:
 * a map with one branch too many is still a perfectly good map, and refusing it would throw
 * away a call somebody has already paid for.
 */
export const MAX_DEPTH = 3;
export const MAX_CHILDREN = 7;
export const MAX_LABEL_WORDS = 5;

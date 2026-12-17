/**
 * The few numbers behind the shared-note page. Everything that is really a limit lives in
 * `public.security_settings` instead, so it can be changed in the Supabase dashboard.
 */

/** The shape of a share token: 64 hex characters, as `create_share_link` makes it. */
export const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/**
 * The rate-limit row covering a shared page is `share_view` in `public.security_settings`, and
 * it is applied inside `public.read_share_link` rather than here -- see index.ts for why.
 */

/**
 * What the page says for each way a link can fail.
 *
 * Each has its own sentence, because "this link does not work" cannot be acted on and "the
 * owner turned this off" can. An address nobody ever made gets the vaguest of the three on
 * purpose -- there is nobody to help, and saying "no such link" to a thousand guesses would
 * turn this page into a way of finding out which links exist.
 */
export const MESSAGES = {
  not_found: 'This link does not work. Check it was copied in full, or ask whoever sent it for a new one.',
  expired: 'This link has expired. Ask whoever sent it for a new one.',
  turned_off: 'This link has been turned off by its owner. Ask them for a new one.',
  problem: 'Gyan could not open this link just now. Try again in a minute.',
} as const;

export type FailReason = keyof typeof MESSAGES;

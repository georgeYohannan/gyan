// Everything about joining a browser recording that somebody might want to change.
//
// The consent pair is mirrored here as plain strings, because a server function cannot import
// from the app. `__tests__/bot-consent-test.ts` compares the two and fails if they drift, which
// is what turns a silent mismatch into a loud one -- the same arrangement the bot's own settings
// file has used since prompt 14.

/** The browser-recording consent wording this server will accept. */
export const BROWSER_CONSENT_VERSION = 'b1';
export const BROWSER_CONSENT_HASH = 'b1-b901d93e-586';

/** What the joined file is called, inside the note's own folder. */
export const RECORDING_FILE_NAME = 'meeting.webm';

/** What the joined file is, for the store and for Deepgram. */
export const RECORDING_CONTENT_TYPE = 'audio/webm';

/**
 * The most pieces one recording may have.
 *
 * At five seconds each, 1,500 pieces is a little over two hours -- comfortably past the 60
 * minutes the Free plan allows, and a ceiling on how much work one call can ask for. A recording
 * that somehow has more is joined up to here rather than refused, because a long recording is
 * still worth having.
 */
export const MAX_PARTS = 1500;

/**
 * The most a joined recording may come to, in bytes.
 *
 * The store refuses anything over 50 MB, so joining past that would waste the work and then
 * fail. At 32 kbps a recording reaches this after about three and a half hours, so no recording
 * inside any plan's length limit comes close.
 */
export const MAX_JOINED_BYTES = 50 * 1024 * 1024;

// Everything about joining a recording somebody made themselves, that anybody might want to
// change. Two kinds since prompt 17: a meeting captured in a browser, and the people in the room
// with you captured on a phone.
//
// The consent pairs are mirrored here as plain strings, because a server function cannot import
// from the app. `__tests__/bot-consent-test.ts` compares them and fails if they drift, which is
// what turns a silent mismatch into a loud one -- the same arrangement the bot's own settings
// file has used since prompt 14.

/** The browser-recording consent wording this server will accept. */
export const BROWSER_CONSENT_VERSION = 'b1';
export const BROWSER_CONSENT_HASH = 'b1-b901d93e-586';

/** The phone-recording consent wording this server will accept (prompt 17). */
export const PHONE_CONSENT_VERSION = 'p1';
export const PHONE_CONSENT_HASH = 'p1-58ca43c2-563';

/**
 * Everything that differs between the two kinds, in one place and keyed by the note's own source.
 *
 * A PHONE'S PIECES ARE NOT FIVE SECONDS EACH. `secondsPerPart` is only a fallback here, used
 * when the real recorded length was not handed over; for a phone the real figure always is, and
 * is read off the recording's own row. The number is the length of the longest piece a phone can
 * send, in seconds, which is deliberately pessimistic: if it is ever used, a recording comes out
 * too long rather than invisibly short.
 */
export const KINDS = {
  browser: {
    fileName: 'meeting.webm',
    contentType: 'audio/webm',
    partExtension: '.webm',
    secondsPerPart: 5,
    consentVersion: BROWSER_CONSENT_VERSION,
    consentHash: BROWSER_CONSENT_HASH,
  },
  phone: {
    fileName: 'recording.m4a',
    contentType: 'audio/mp4',
    partExtension: '.m4a',
    secondsPerPart: 512,
    consentVersion: PHONE_CONSENT_VERSION,
    consentHash: PHONE_CONSENT_HASH,
  },
} as const;

export type RecordingKind = keyof typeof KINDS;

export function isRecordingKind(source: string): source is RecordingKind {
  return source === 'browser' || source === 'phone';
}

/** Kept for the browser's own callers and tests that named it before prompt 17. */
export const RECORDING_FILE_NAME = KINDS.browser.fileName;
export const RECORDING_CONTENT_TYPE = KINDS.browser.contentType;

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
 * The most pieces one PHONE recording may have.
 *
 * A phone sends two megabytes at a time, and the store refuses a file over 50 MB, so 32 pieces
 * is already past the point where the join would fail anyway. Kept as its own number rather than
 * sharing the browser's 1,500, because the two count completely different things and one number
 * doing both jobs is how a limit stops meaning anything.
 */
export const MAX_PHONE_PARTS = 32;

/**
 * The most a joined recording may come to, in bytes.
 *
 * The store refuses anything over 50 MB, so joining past that would waste the work and then
 * fail. At 32 kbps a recording reaches this after about three and a half hours, so no recording
 * inside any plan's length limit comes close.
 */
export const MAX_JOINED_BYTES = 50 * 1024 * 1024;

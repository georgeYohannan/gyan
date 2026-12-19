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
 * WHICH CONFIRMATION each kind of recording was made under. Nothing else lives here any more.
 *
 * It used to carry the file name and the extension too, and that was a real bug: the KIND of a
 * recording and the CONTAINER it is in are two different questions. The Record screen makes one
 * kind -- the room around you, under one confirmation -- on a phone AND in a browser, and a
 * phone writes MPEG-4 while a browser writes WebM, because a browser cannot produce an MPEG-4
 * that is safe to cut into pieces. Deciding the extension from the source meant this function
 * looked for `000000.m4a` while a laptop had uploaded `000000.webm`, found nothing, and told
 * the founder "Gyan did not get any sound from that recording" over a recording that was
 * sitting in the bucket. Found on 2026-12-14, on the first real recording ever made.
 */
export const KINDS = {
  browser: {
    consentVersion: BROWSER_CONSENT_VERSION,
    consentHash: BROWSER_CONSENT_HASH,
  },
  phone: {
    consentVersion: PHONE_CONSENT_VERSION,
    consentHash: PHONE_CONSENT_HASH,
  },
} as const;

/**
 * WHAT A RECORDING IS IN, decided by the mime type the recorder itself reported.
 *
 * The app sends it when the recording starts and the database has kept it in
 * `browser_recordings.mime_type` since prompt 14.6, so this needed no migration -- the answer
 * was already stored, it was simply not being asked. `src/lib/browser-recording.ts` holds the
 * same table, because a server function cannot import from the app, and
 * `__tests__/phone-recording-test.ts` fails if the two ever drift.
 *
 * `secondsPerPart` IS A FALLBACK and nothing more. A WebM piece really is five seconds of
 * audio; an MPEG-4 piece is two megabytes and says nothing about time, so the real recorded
 * length is read off the row and this is only reached when that is missing. The number is
 * deliberately pessimistic, so an unknown recording comes out too long rather than invisibly
 * short.
 *
 * `maxParts` counts completely different things in the two rows, which is why it is here rather
 * than one number doing both jobs. 3,000 WebM pieces is a little over four hours. 32 MPEG-4
 * pieces is 64 MB, already past the size the store will accept.
 *
 * IT WAS 1,500, AND THAT SILENTLY SHORTENED PAID RECORDINGS. A WebM piece is five seconds, so
 * 1,500 of them is 125 minutes -- while the Pro plan sells 180-minute meetings and Team sells
 * 240. A three-hour meeting was joined up to minute 125 and written up as though that were the
 * whole conversation, with nothing anywhere saying it had been cut. 3,000 covers the longest
 * plan with room to spare. (The pieces past a plan's own limit never exist: the recording is
 * stopped at the limit while it is being made.)
 */
export const CONTAINERS = {
  webm: {
    fileName: 'meeting.webm',
    contentType: 'audio/webm',
    partExtension: '.webm',
    secondsPerPart: 5,
    maxParts: 3000,
  },
  mp4: {
    fileName: 'recording.m4a',
    contentType: 'audio/mp4',
    partExtension: '.m4a',
    secondsPerPart: 512,
    maxParts: 32,
  },
} as const;

export type Container = (typeof CONTAINERS)[keyof typeof CONTAINERS];

/**
 * Which container a mime type means.
 *
 * Anything unrecognised is WebM, because that is what every browser produces and what every
 * recording made before prompt 17 was -- so an old row with a mime nobody thought to list reads
 * exactly as it always did.
 */
export function containerFor(mime: string | null | undefined): Container {
  return /^audio\/(mp4|m4a|x-m4a|aac)/i.test(mime ?? '') ? CONTAINERS.mp4 : CONTAINERS.webm;
}

export type RecordingKind = keyof typeof KINDS;

export function isRecordingKind(source: string): source is RecordingKind {
  return source === 'browser' || source === 'phone';
}

/** Kept for the browser's own callers and tests that named these before prompt 17. */
export const RECORDING_FILE_NAME = CONTAINERS.webm.fileName;
export const RECORDING_CONTENT_TYPE = CONTAINERS.webm.contentType;

/**
 * The most pieces one recording may have, by container rather than by kind.
 *
 * A recording with more is joined up to the limit rather than refused, because a long recording
 * is still worth having. These are the same two numbers `CONTAINERS` carries; they are named
 * here because callers and tests from before prompt 17 use them.
 *
 * See `CONTAINERS.webm.maxParts` for why the WebM number went from 1,500 to 3,000.
 *
 * Reading these off the KIND was the second half of the 2026-12-14 bug and would have been the
 * worse half, because it fails quietly rather than loudly: recording the room on a laptop makes
 * a WebM piece every five seconds, so a 'phone' recording capped at 32 pieces would have been
 * silently cut off after 2 minutes 40 and written up as if that were the whole conversation.
 */
export const MAX_PARTS = CONTAINERS.webm.maxParts;
export const MAX_PHONE_PARTS = CONTAINERS.mp4.maxParts;

/**
 * The most a joined recording may come to, in bytes.
 *
 * The store refuses anything over 50 MB, so joining past that would waste the work and then
 * fail. At 32 kbps a recording reaches this after about three and a half hours.
 *
 * THE TEAM PLAN SELLS FOUR HOURS, WHICH IS MORE THAN THIS. Four hours at 32 kbps is 57.6 MB, so
 * the very longest Team meeting would be joined up to about 3 h 28 m and honestly shortened
 * there rather than refused. Lifting it needs the `notes-files` bucket's own size limit raised
 * in the Supabase dashboard first -- a setting, not code -- and is written down in
 * docs/progress.md rather than changed from here. Every Free (60 min) and Pro (180 min)
 * recording is comfortably inside it.
 */
export const MAX_JOINED_BYTES = 50 * 1024 * 1024;

/**
 * Recording the people in the room with you, from the app's side -- the half that is not the
 * microphone.
 *
 * WHAT IS IN HERE AND WHY IT IS SPLIT THIS WAY. Everything in this file is plain arithmetic and
 * plain words, so it can be unit-tested with no microphone, no phone and no browser. The part
 * that genuinely needs `expo-audio` lives in `src/lib/mic-capture.ts`, with a browser version
 * beside it in `src/lib/mic-capture.web.ts` -- the same shape `browser-capture.ts` / `.web.ts`
 * and `audio-extract.ts` / `.web.ts` already use.
 *
 * THE DATABASE CALLS ARE NOT IN HERE. Starting a recording, counting its pieces, finishing it and
 * joining it are the same four doors a browser recording uses, and they live in
 * `src/lib/browser-recording.ts`. Two copies of those would be two things to keep in step for no
 * gain; one of them with a `kind` is one thing.
 *
 * NOTHING IN HERE IS A PLAN LIMIT. How long a recording may be comes out of
 * `plans.max_meeting_minutes`, handed back by the database when the recording starts.
 * MAX_RECORDING_MINUTES below is not a plan limit -- it is the point at which the file would
 * outgrow the 50 MB store, which is a fact about the store and not a decision about a customer.
 */
import { MAX_FILE_BYTES } from '@/lib/notes';

/**
 * How the recording is made. One file, speech-shaped, as small as speech can honestly go.
 *
 * WHY MONO AND WHY 32 kbps. Deepgram is listening, not a person, and the browser recording has
 * used 32 kbps since 2026-11-30 -- so the two paths sound alike and the founder's own judgement of
 * one carries over to the other. One channel because a phone on a table has one microphone
 * pointed at a room; two channels would double the bytes and add nothing to separate speakers by.
 *
 * WHY `.m4a` AND NOT SOMETHING THAT CUTS UP BETTER. This is the one real difference from the
 * browser. A piece from a browser's recorder is a slice of one stream, so the pieces glue back
 * together as they are made. An MPEG-4 file is only readable once the recorder closes it, so a
 * phone records one whole file and uploads that file in pieces afterwards. Neither iOS nor Android
 * can be asked for a format that is both compressed and safe to cut, so this is a constraint
 * rather than a preference. Deepgram's own supported-formats page lists M4A and AAC.
 *
 * WHY THE DOCUMENT DIRECTORY. `expo-audio` defaults to the cache directory, which Expo's docs say
 * "the system may delete when the device runs low on storage" -- which is exactly the moment a
 * long recording is most at risk.
 */
export const PHONE_RECORDING_OPTIONS = {
  extension: '.m4a',
  sampleRate: 22050,
  numberOfChannels: 1,
  bitRate: 32000,
  isMeteringEnabled: true,
  directory: 'document',
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac', audioSource: 'mic' },
  ios: {
    // IOSOutputFormat.MPEG4AAC. Written out rather than imported so this file stays free of
    // expo-audio and keeps running under Jest with no native module.
    outputFormat: 'aac ',
    // AudioQuality.MEDIUM.
    audioQuality: 64,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
} as const;

/** What the finished file is, for the store and for Deepgram. */
export const PHONE_MIME = 'audio/mp4';

/** The extension every piece of a phone recording carries. */
export const PHONE_PART_EXTENSION = '.m4a';

/** What the joined file is called. */
export const PHONE_FILE_NAME = 'recording.m4a';

/**
 * Bytes per second of recorded audio, used only for estimates.
 *
 * 32 kbps is 4,000 bytes a second of audio; the MPEG-4 container adds a few per cent of sample
 * tables on top. Deliberately rounded UP, because every use of this number is a question of the
 * form "is there room", and an estimate that is too small is the one that hurts.
 */
export const BYTES_PER_SECOND = 4200;

/**
 * The longest recording Gyan supports, in minutes, and the reason is the store and nothing else.
 *
 * The bucket refuses a file over 50 MB (`MAX_FILE_BYTES`), which at the rate above is reached at
 * about three and a half hours. The cap is set below that with room to spare, so the byte limit
 * can never be the thing that surprises somebody: whatever plan they are on, the limit they meet
 * is their plan's own `max_meeting_minutes` (60 minutes on Free). A test keeps the two in step.
 */
export const MAX_RECORDING_MINUTES = 195;

/** How long of nothing before the screen says quietly that it cannot hear anything. */
export const QUIET_AFTER_MS = 10000;

/**
 * How much of the finished file goes up in one piece.
 *
 * Two megabytes is about eight minutes of audio: small enough that a dropped connection costs
 * one retry rather than the recording, and big enough that an hour is twelve pieces rather than
 * hundreds of round trips on a phone connection.
 */
export const PIECE_BYTES = 2 * 1024 * 1024;

/**
 * The quietest reading that still counts as "something is arriving", in decibels.
 *
 * `expo-audio` reports the level in dBFS: 0 is as loud as the format goes and silence is far
 * below. -45 dB is comfortably above the hiss of a working microphone in a quiet room and
 * comfortably below anybody speaking. It is the same idea as `SILENCE_FLOOR` in
 * `browser-recording.ts` and deliberately NOT the same number, because that one is a
 * root-mean-square amplitude and this one is decibels. Reusing it would have read as correct and
 * been wrong by a factor nobody would have spotted.
 */
export const HEARD_DB = -45;

/** The bottom of the level meter, in decibels. Below this the meter is simply empty. */
export const METERING_FLOOR_DB = -60;

export const MESSAGES = {
  // --- not available here ---
  needsAnotherBrowser:
    'Recording in a browser needs Google Chrome, Microsoft Edge or Firefox. Safari cannot hand Gyan a recording it can use. On a phone, use the Gyan app instead.',

  // --- permission ---
  micRefused:
    'Gyan cannot record without the microphone. Nothing has been recorded. Allow the microphone and try again.',
  micBlocked:
    'The microphone is switched off for Gyan. Open your phone’s settings, turn the microphone on for Gyan, and come back.',
  micBlockedWeb:
    'The microphone is blocked for this site. Allow it in your browser’s address bar, then press Record again.',

  // --- room to record ---
  noSpace:
    'Your phone is nearly full, so Gyan has nowhere to put the recording. Free up some space and try again.',

  // --- while recording ---
  quiet:
    'Gyan cannot hear anything. Check nothing is covering the microphone, and that no other app is using it.',
  interruptedByCall:
    'A phone call stopped the recording. Everything recorded up to that point is safe and is being written up.',
  recorderStopped:
    'The recording stopped by itself. Everything recorded up to that point is safe and is being written up.',
  startProblem:
    'Gyan could not start recording just now. Please close Gyan, open it again, and try once more.',

  // --- saving and uploading ---
  keptOnPhone: 'The recording is on your phone. Gyan is sending it now.',
  uploadRetrying:
    'Gyan cannot reach the internet. The whole recording is safe on your phone, and sending will carry on by itself when the connection comes back.',
  closingIsSafe:
    'You can close Gyan. The recording is on your phone, and you can finish the note from Home.',
  stopped: 'Recording stopped. Sending it to Gyan…',

  // --- nothing could be sent ---
  savedForLater:
    'Gyan could not reach the internet, so nothing has been sent yet. The whole recording is safe on this phone. Open Home and press Finish it when you are back online.',

  // --- finishing one that was left behind ---
  interruptedOnPhone:
    'This recording stopped before you pressed Stop. The whole thing is still on this phone.',

  // --- consent ---
  notTicked: 'Tick the box above to start recording.',
} as const;

/**
 * The level meter's 0-to-1 reading, from the decibels the recorder reports.
 *
 * WHY THIS NEEDS A FUNCTION AND A TEST. `LevelMeter` wants 0 to 1 and `expo-audio` reports
 * decibels, which run from a large negative number up to zero. Handing the raw value in makes a
 * meter that is dead at every volume -- nothing throws, nothing logs, and the only symptom is a
 * screen that looks like it is not listening. That is the kind of mistake a screenshot catches
 * and a type checker never will, so it is one named function with a test on it.
 */
export function levelFromMetering(db: number | undefined): number {
  if (typeof db !== 'number' || !Number.isFinite(db)) return 0;
  const span = 0 - METERING_FLOOR_DB;
  const above = db - METERING_FLOOR_DB;
  if (above <= 0) return 0;
  if (above >= span) return 1;
  return above / span;
}

/** Whether anything is actually arriving at the microphone. */
export function heardAt(db: number | undefined): boolean {
  return typeof db === 'number' && Number.isFinite(db) && db > HEARD_DB;
}

/**
 * The limit this recording will really stop at, in minutes.
 *
 * The plan's number wins whenever it is the smaller one, which it always is on every plan Gyan
 * sells today. `MAX_RECORDING_MINUTES` is the backstop for a plan with no limit set, where the
 * only real ceiling is the size of the file.
 */
export function effectiveMaxMinutes(planMinutes?: number): number {
  if (typeof planMinutes === 'number' && Number.isFinite(planMinutes) && planMinutes > 0) {
    return Math.min(planMinutes, MAX_RECORDING_MINUTES);
  }
  return MAX_RECORDING_MINUTES;
}

/** Roughly how many bytes a recording of this many minutes will take. Rounded up. */
export function estimatedBytes(minutes: number): number {
  const safe = Number.isFinite(minutes) && minutes > 0 ? minutes : 0;
  return Math.ceil(safe * 60 * BYTES_PER_SECOND);
}

/** How many pieces a finished file of this size goes up in. */
export function piecesNeeded(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.ceil(bytes / PIECE_BYTES);
}

/**
 * Whether there is room on the phone, asked before a second is recorded.
 *
 * Leaves a hundred megabytes of headroom beyond the recording itself. A phone that is down to its
 * last few megabytes misbehaves in ways that have nothing to do with Gyan, and a recording that
 * dies at minute fifty because the disk filled is the worst failure this feature has.
 */
export const SPACE_HEADROOM_BYTES = 100 * 1024 * 1024;

export function spaceProblem(availableBytes: number, neededBytes: number): string | undefined {
  if (!Number.isFinite(availableBytes)) return undefined; // Cannot tell -- do not block.
  if (availableBytes >= neededBytes + SPACE_HEADROOM_BYTES) return undefined;
  return MESSAGES.noSpace;
}

/** "Sent 4 pieces of 12." Plain, and never claims more than is true. */
export function sentSoFar(sent: number, total: number): string {
  const whole = (n: number) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
  const all = whole(total);
  const done = Math.min(whole(sent), all);
  if (all === 0) return 'Getting the recording ready to send…';
  if (all === 1) return done === 1 ? 'Sent.' : 'Sending the recording…';
  return `Sent ${done} of ${all} pieces.`;
}

/**
 * What to say up front about how long a recording may be, or nothing when there is no limit.
 *
 * WHY UP FRONT AND NOT ONLY AT THE END. The screen already warns five minutes before the limit
 * and stops cleanly at it, keeping everything recorded so far -- so nothing is ever lost. But
 * somebody about to record a ninety-minute meeting on the Free plan should find that out before
 * they start it, not at minute fifty-five, and the brief asks for the person to be warned about
 * the longest recording Gyan supports rather than merely handled at it.
 *
 * It is one quiet line under the button, not a banner. A plan limit is a fact worth knowing once
 * and not worth shouting on a screen whose job is a single orange button.
 *
 * Nothing is said when the plan does not limit length: a sentence about the 195-minute ceiling
 * would be true, useless, and about the size of a file rather than about them.
 */
export function lengthNote(planMinutes?: number): string | undefined {
  if (typeof planMinutes !== 'number' || !Number.isFinite(planMinutes) || planMinutes <= 0) {
    return undefined;
  }
  const capped = effectiveMaxMinutes(planMinutes);
  const unit = capped === 1 ? 'minute' : 'minutes';
  return `Your plan allows up to ${capped} ${unit} in one note.`;
}

/**
 * Proof that the cap and the store agree, kept here rather than only in a test.
 *
 * If somebody raises the bitrate without raising the cap, this is the line that is wrong, and the
 * test that reads it is the one that says so.
 */
export const MAX_RECORDING_FITS = estimatedBytes(MAX_RECORDING_MINUTES) < MAX_FILE_BYTES;

/**
 * What differs between the two kinds of recording, on the app's side.
 *
 * The server has its own copy of this in `supabase/functions/join-recording/settings.ts`, because
 * a Deno function cannot import from the app -- the same arrangement the consent wording and the
 * bot's settings already use, and `__tests__/phone-recording-test.ts` holds the two in step.
 */
export const KIND_UPLOAD = {
  browser: { contentType: 'audio/webm', partExtension: '.webm' },
  phone: { contentType: PHONE_MIME, partExtension: PHONE_PART_EXTENSION },
} as const;

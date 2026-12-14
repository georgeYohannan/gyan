/**
 * The arithmetic and the words behind recording the room, tested with no microphone involved.
 *
 * Everything here is a number or a sentence, which is why `src/lib/phone-recording.ts` is a
 * separate file from the microphone itself. The things that genuinely need a phone -- does the
 * recorder start, does it keep going when the screen locks, does the file transcribe -- cannot be
 * tested here and are the hand checklist in docs/testing/prompt-17.md.
 */
import {
  CONTAINERS as SERVER_CONTAINERS,
  containerFor as serverContainerFor,
  KINDS,
} from '../supabase/functions/join-recording/settings';
import { MAX_FILE_BYTES } from '@/lib/notes';
import { CONTAINERS, containerFor } from '@/lib/browser-recording';
// The real constant the web recorder uses, not a copy of it: Jest resolves '@/lib/mic-capture'
// to the NATIVE file, so the web one is named outright.
import { WEB_MIME as MIME_WEB } from '@/lib/mic-capture.web';
import {
  BYTES_PER_SECOND,
  effectiveMaxMinutes,
  estimatedBytes,
  HEARD_DB,
  heardAt,
  lengthNote,
  levelFromMetering,
  MAX_RECORDING_FITS,
  MAX_RECORDING_MINUTES,
  MESSAGES,
  METERING_FLOOR_DB,
  PHONE_FILE_NAME,
  PHONE_MIME,
  PHONE_PART_EXTENSION,
  PHONE_RECORDING_OPTIONS,
  PIECE_BYTES,
  piecesNeeded,
  sentSoFar,
  SPACE_HEADROOM_BYTES,
  spaceProblem,
} from '@/lib/phone-recording';
import { litSegments } from '@/components/notes/level-meter';

describe('how loud it is, from the decibels the recorder reports', () => {
  test('silence and below the floor are nothing at all', () => {
    expect(levelFromMetering(METERING_FLOOR_DB)).toBe(0);
    expect(levelFromMetering(-120)).toBe(0);
    expect(levelFromMetering(-61)).toBe(0);
  });

  test('as loud as the format goes is full', () => {
    expect(levelFromMetering(0)).toBe(1);
    // A recorder that reports above zero is clipping, not broken, and must not wrap round.
    expect(levelFromMetering(3)).toBe(1);
  });

  test('ordinary speech lands in the middle, not at either end', () => {
    // -30 dB is a person talking at a normal volume a foot or two from a phone.
    const speech = levelFromMetering(-30);
    expect(speech).toBeGreaterThan(0.3);
    expect(speech).toBeLessThan(0.7);
  });

  test('it only ever goes up as the sound gets louder', () => {
    let last = -1;
    for (let db = -70; db <= 0; db += 5) {
      const now = levelFromMetering(db);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });

  test.each([undefined, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY])(
    'a reading of %p is nothing rather than something that is not a number',
    (bad) => {
      expect(levelFromMetering(bad as number)).toBe(0);
    },
  );

  /**
   * THE BUG THIS EXISTS FOR, and it is the reason the conversion is a named function at all.
   * `LevelMeter` wants 0 to 1; the recorder reports decibels, which are large and negative.
   * Handing the raw value straight in throws nothing and logs nothing: the meter is simply dead
   * at every volume, and the only symptom is a screen that looks like it is not listening.
   */
  test('the meter really lights up for speech, which the raw decibels would not', () => {
    expect(litSegments(levelFromMetering(-30))).toBeGreaterThan(3);
    // What it would have done with the decibels passed straight through.
    expect(litSegments(-30)).toBe(0);
  });
});

describe('whether anything is arriving at all', () => {
  test('a person talking is heard; a quiet room is not', () => {
    expect(heardAt(-20)).toBe(true);
    expect(heardAt(-30)).toBe(true);
    expect(heardAt(-60)).toBe(false);
    expect(heardAt(-120)).toBe(false);
  });

  test('exactly at the floor is not heard, so the floor means something', () => {
    expect(heardAt(HEARD_DB)).toBe(false);
    expect(heardAt(HEARD_DB + 0.1)).toBe(true);
  });

  test.each([undefined, Number.NaN])('a reading of %p is not heard', (bad) => {
    expect(heardAt(bad as number)).toBe(false);
  });

  /**
   * The two floors in this project measure different things and must not be confused: this one
   * is decibels, and SILENCE_FLOOR in browser-recording.ts is a root-mean-square amplitude
   * between 0 and 1. Swapping them reads as correct and is wrong by a factor nobody would spot.
   */
  test('the decibel floor is not a 0-to-1 amplitude by mistake', () => {
    expect(HEARD_DB).toBeLessThan(0);
    expect(heardAt(0.004)).toBe(true); // an amplitude read as decibels is "very loud"
  });
});

describe('the longest recording Gyan supports', () => {
  test('the plan always decides when it has an opinion', () => {
    expect(effectiveMaxMinutes(60)).toBe(60);
    expect(effectiveMaxMinutes(180)).toBe(180);
  });

  test('a plan with no limit falls back to what the file can be', () => {
    expect(effectiveMaxMinutes(undefined)).toBe(MAX_RECORDING_MINUTES);
    expect(effectiveMaxMinutes(0)).toBe(MAX_RECORDING_MINUTES);
    expect(effectiveMaxMinutes(Number.NaN)).toBe(MAX_RECORDING_MINUTES);
  });

  test('a plan more generous than the file can be is still capped by the file', () => {
    expect(effectiveMaxMinutes(10000)).toBe(MAX_RECORDING_MINUTES);
  });

  /**
   * THE CAP AND THE STORE HAVE TO AGREE, and this is the test that says so if somebody raises
   * the bitrate and forgets. Without it the symptom would be a three-hour recording that records
   * perfectly, uploads most of itself, and is then refused by the bucket at the last piece.
   */
  test('the longest recording really fits inside the 50 MB the store allows', () => {
    expect(MAX_RECORDING_FITS).toBe(true);
    expect(estimatedBytes(MAX_RECORDING_MINUTES)).toBeLessThan(MAX_FILE_BYTES);
  });

  test('and it is comfortably longer than the longest plan Gyan sells, so the plan is what bites', () => {
    // The stand-in Pro plan allows 180 minutes. If the file cap were the smaller number, somebody
    // on a paid plan would be stopped by a limit nothing in the app ever mentions.
    expect(MAX_RECORDING_MINUTES).toBeGreaterThanOrEqual(180);
  });

  test('an hour is about fourteen megabytes, which is what the decisions say', () => {
    const anHour = estimatedBytes(60);
    expect(anHour).toBeGreaterThan(13 * 1024 * 1024);
    expect(anHour).toBeLessThan(16 * 1024 * 1024);
  });

  test('the estimate rounds up, never down', () => {
    expect(estimatedBytes(1)).toBe(60 * BYTES_PER_SECOND);
    expect(estimatedBytes(0)).toBe(0);
    expect(estimatedBytes(-5)).toBe(0);
    expect(estimatedBytes(Number.NaN)).toBe(0);
  });
});

describe('cutting the finished file into pieces', () => {
  test('a file is as many pieces as it takes, with the last one short', () => {
    expect(piecesNeeded(0)).toBe(0);
    expect(piecesNeeded(1)).toBe(1);
    expect(piecesNeeded(PIECE_BYTES)).toBe(1);
    expect(piecesNeeded(PIECE_BYTES + 1)).toBe(2);
    expect(piecesNeeded(PIECE_BYTES * 3)).toBe(3);
  });

  test.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('a size of %p is no pieces', (bad) => {
    expect(piecesNeeded(bad)).toBe(0);
  });

  test('an hour comes to a handful of pieces, not hundreds', () => {
    const pieces = piecesNeeded(estimatedBytes(60));
    expect(pieces).toBeGreaterThan(2);
    expect(pieces).toBeLessThan(20);
  });

  test('even the longest recording stays under what the server will join', () => {
    // MAX_PHONE_PARTS in the join function's settings is 32.
    expect(piecesNeeded(estimatedBytes(MAX_RECORDING_MINUTES))).toBeLessThanOrEqual(32);
  });
});

describe('whether there is room on the phone', () => {
  test('plenty of room is no problem', () => {
    expect(spaceProblem(5 * 1024 * 1024 * 1024, estimatedBytes(60))).toBeUndefined();
  });

  test('a nearly full phone is caught before a second is recorded', () => {
    expect(spaceProblem(10 * 1024 * 1024, estimatedBytes(60))).toBe(MESSAGES.noSpace);
  });

  test('the headroom is required on top, not merely the recording itself', () => {
    const needed = estimatedBytes(60);
    expect(spaceProblem(needed + SPACE_HEADROOM_BYTES, needed)).toBeUndefined();
    expect(spaceProblem(needed + SPACE_HEADROOM_BYTES - 1, needed)).toBe(MESSAGES.noSpace);
  });

  /**
   * A phone that will not say how much room it has must not be refused. Being unable to read a
   * number is not the same as the number being small, and refusing to record on the strength of
   * one we could not read would be the worst way to be wrong.
   */
  test('a phone that will not say is allowed to try', () => {
    expect(spaceProblem(Number.POSITIVE_INFINITY, estimatedBytes(60))).toBeUndefined();
    expect(spaceProblem(Number.NaN, estimatedBytes(60))).toBeUndefined();
  });
});

describe('what the person is told while it is sending', () => {
  test('the exact sentences', () => {
    expect(sentSoFar(0, 0)).toBe('Getting the recording ready to send…');
    expect(sentSoFar(0, 1)).toBe('Sending the recording…');
    expect(sentSoFar(1, 1)).toBe('Sent.');
    expect(sentSoFar(4, 12)).toBe('Sent 4 of 12 pieces.');
    expect(sentSoFar(12, 12)).toBe('Sent 12 of 12 pieces.');
  });

  test('it never claims more has been sent than there is', () => {
    expect(sentSoFar(99, 12)).toBe('Sent 12 of 12 pieces.');
  });

  test.each([
    [Number.NaN, 12, 'Sent 0 of 12 pieces.'],
    [-3, 12, 'Sent 0 of 12 pieces.'],
    [4, Number.NaN, 'Getting the recording ready to send…'],
  ])('a reading of (%p, %p) still reads as a sentence', (sent, total, expected) => {
    expect(sentSoFar(sent as number, total as number)).toBe(expected);
  });
});

describe('what the person is told when something is wrong', () => {
  const sentences = Object.values(MESSAGES);

  test('every message is a real sentence', () => {
    for (const line of sentences) {
      expect(line.length).toBeGreaterThan(10);
      expect(line).not.toMatch(/undefined|null|NaN/);
    }
  });

  /**
   * NO VENDOR AND NO API EVER APPEARS IN A MESSAGE. Somebody whose recording would not start
   * needs to know what to do, not which library Gyan happens to use -- and a vendor name in a
   * message is also how one ends up in a screenshot, a support email or a crash report.
   */
  test('no message names a vendor, a library or an internal thing', () => {
    for (const line of sentences) {
      expect(line.toLowerCase()).not.toMatch(
        /expo|deepgram|recall|supabase|anthropic|openai|mediarecorder|getusermedia|indexeddb|m4a|aac|webm|rpc|bucket/,
      );
    }
  });

  test('the refusal messages say what to do, not merely that something went wrong', () => {
    expect(MESSAGES.micBlocked).toMatch(/settings/i);
    expect(MESSAGES.micBlockedWeb).toMatch(/address bar/i);
    expect(MESSAGES.noSpace).toMatch(/free up/i);
    expect(MESSAGES.needsAnotherBrowser).toMatch(/Chrome|Edge|Firefox/);
  });

  /**
   * An interruption is NOT a failure and must not read as one. What was recorded is safe, and a
   * message that sounds like a crash makes somebody think they lost their meeting.
   */
  test('an interruption is not described as a loss', () => {
    for (const line of [MESSAGES.interruptedByCall, MESSAGES.recorderStopped, MESSAGES.interruptedOnPhone]) {
      expect(line.toLowerCase()).not.toMatch(/failed|error|lost|sorry|crash/);
      expect(line.toLowerCase()).toMatch(/safe|still on this phone/);
    }
  });

  test('the reminder to tell the room is an instruction, not a reassurance', () => {
    expect(MESSAGES.quiet).toMatch(/microphone/i);
  });
});

/**
 * THE APP'S COPY AND THE SERVER'S COPY HAVE TO AGREE.
 *
 * A Deno function cannot import from the app, so what a piece is called and what it is are
 * written down twice -- once in `src/lib/browser-recording.ts` for the uploader and once in
 * `supabase/functions/join-recording/settings.ts` for the joiner. If they ever drifted, the app
 * would upload `000000.m4a` and the server would look for `000000.webm`, find nothing, and
 * report "Gyan did not get any sound" over a recording that was sitting right there.
 *
 * THAT IS NOT A HYPOTHETICAL. It happened on 2026-12-14, on the first real recording the
 * founder ever made, and the old version of this file could not catch it -- because both sides
 * agreed perfectly about what a PHONE's pieces are called, and the bug was that recording the
 * room in a BROWSER was being called a phone recording. The question is not "do the two tables
 * match", it is "do both sides reach the same answer from the same recording". So these tests
 * go through `containerFor` with real mime types rather than comparing the tables directly.
 */
describe('the app and the server agree about what a piece is', () => {
  const MIMES = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    '',
  ];

  test.each(MIMES)('a recording in %p is the same container on both sides', (mime) => {
    const app = containerFor(mime);
    const server = serverContainerFor(mime);
    expect(app.fileName).toBe(server.fileName);
    expect(app.contentType).toBe(server.contentType);
    expect(app.partExtension).toBe(server.partExtension);
  });

  /**
   * THE BUG ITSELF. The Record screen records the room on a phone AND in a browser, and files
   * it as one kind under one confirmation -- but a browser cannot write an MPEG-4 that is safe
   * to cut, so it writes WebM. If either side decided from the kind instead of from this, the
   * laptop would upload `.webm` and the server would hunt for `.m4a`.
   */
  test('recording the room in a BROWSER is WebM, not the phone container', () => {
    expect(containerFor(MIME_WEB).partExtension).toBe('.webm');
    expect(serverContainerFor(MIME_WEB).partExtension).toBe('.webm');
    expect(containerFor(MIME_WEB).fileName).toBe('meeting.webm');
  });

  test('recording the room on a PHONE is still MPEG-4', () => {
    expect(containerFor(PHONE_MIME).partExtension).toBe(PHONE_PART_EXTENSION);
    expect(serverContainerFor(PHONE_MIME).partExtension).toBe(PHONE_PART_EXTENSION);
    expect(containerFor(PHONE_MIME).fileName).toBe(PHONE_FILE_NAME);
  });

  test('an unknown or missing mime reads as WebM, which every old recording was', () => {
    for (const odd of ['', undefined, 'audio/ogg', 'nonsense']) {
      expect(containerFor(odd as string).partExtension).toBe('.webm');
      expect(serverContainerFor(odd as string).partExtension).toBe('.webm');
    }
  });

  test('the two containers never share an extension, which is what keeps them apart', () => {
    expect(CONTAINERS.mp4.partExtension).not.toBe(CONTAINERS.webm.partExtension);
    expect(CONTAINERS.mp4.fileName).not.toBe(CONTAINERS.webm.fileName);
  });

  /**
   * The cap counts different things in the two containers, and reading it off the KIND was the
   * quiet half of the same bug: a WebM piece is five seconds, so a room recording in a browser
   * capped at the phone's 32 pieces would have been cut off after 2 minutes 40 and written up
   * as though that were the whole conversation.
   */
  test('a browser recording is allowed far more pieces than a phone one', () => {
    expect(SERVER_CONTAINERS.webm.maxParts).toBeGreaterThan(1000);
    expect(SERVER_CONTAINERS.mp4.maxParts).toBeLessThanOrEqual(32);
    expect(serverContainerFor(MIME_WEB).maxParts).toBe(SERVER_CONTAINERS.webm.maxParts);
  });

  test('the consent wording is still chosen by kind, which is the one thing that is', () => {
    expect(KINDS.phone.consentVersion).not.toBe(KINDS.browser.consentVersion);
    expect(KINDS.phone.consentHash).not.toBe(KINDS.browser.consentHash);
  });
});

describe('how the recording is made', () => {
  test('one channel, speech-shaped, and small enough to upload', () => {
    expect(PHONE_RECORDING_OPTIONS.numberOfChannels).toBe(1);
    expect(PHONE_RECORDING_OPTIONS.bitRate).toBe(32000);
    expect(PHONE_RECORDING_OPTIONS.extension).toBe(PHONE_PART_EXTENSION);
  });

  /**
   * The level meter is the whole of the recording screen's feedback. Without metering switched
   * on, `getStatus().metering` is undefined for ever and the meter never moves -- a failure with
   * no error anywhere, visible only by looking at the screen.
   */
  test('metering is ON, or the level meter is dead', () => {
    expect(PHONE_RECORDING_OPTIONS.isMeteringEnabled).toBe(true);
  });

  /**
   * The cache directory is "a place to store files that can be deleted by the system when the
   * device runs low on storage" -- which is exactly the moment a long recording is most at risk,
   * and the default. The recording is the one thing here that cannot be remade.
   */
  test('the recording goes somewhere the system will not delete', () => {
    expect(PHONE_RECORDING_OPTIONS.directory).toBe('document');
  });

  test('the sample rate is high enough for speech recognition', () => {
    expect(PHONE_RECORDING_OPTIONS.sampleRate).toBeGreaterThanOrEqual(16000);
  });
});

describe('what the person is told up front about length', () => {
  test('it names the plan’s own number', () => {
    expect(lengthNote(60)).toBe('Your plan allows up to 60 minutes in one note.');
    expect(lengthNote(180)).toBe('Your plan allows up to 180 minutes in one note.');
  });

  test('a plan with no limit is not told about the size of a file', () => {
    // True, useless, and about Gyan's storage rather than about them.
    expect(lengthNote(undefined)).toBeUndefined();
    expect(lengthNote(0)).toBeUndefined();
    expect(lengthNote(Number.NaN)).toBeUndefined();
  });

  test('a plan more generous than the file can be is told the truth, not the promise', () => {
    expect(lengthNote(10000)).toBe(`Your plan allows up to ${MAX_RECORDING_MINUTES} minutes in one note.`);
  });

  test('one minute is a minute', () => {
    expect(lengthNote(1)).toBe('Your plan allows up to 1 minute in one note.');
  });
});

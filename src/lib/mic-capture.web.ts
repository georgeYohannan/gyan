/**
 * The microphone, in a browser on a computer. The web half of recording the room.
 *
 * HOW THIS DIFFERS FROM `browser-capture.web.ts`, which it is deliberately modelled on. That file
 * captures a meeting TAB's sound and mixes the microphone into it, which only Chromium can do.
 * This one takes the microphone and nothing else -- so it needs no `getDisplayMedia`, no mixing,
 * no box asking which tab to share, and it therefore works in Firefox as well as Chrome and Edge.
 * The two features are different things: that one records a call you are in, this one records the
 * people in the room with you.
 *
 * IT STREAMS PIECES, WHICH THE PHONE VERSION CANNOT. A `MediaRecorder` piece is a literal slice of
 * one WebM stream, so the pieces glue back together byte for byte and can go up every five
 * seconds while the conversation is still happening. That is why `kind` is 'live' here and 'file'
 * on a phone, and it is the one place the screen has to know which machine it is on.
 *
 * SAFARI IS NOT SUPPORTED AND THE REASON IS CHECKED, NOT ASSUMED. Safari's `MediaRecorder` writes
 * MPEG-4 rather than WebM, and an MPEG-4 piece is not a slice of a stream -- gluing them together
 * gives a file that plays for five seconds and then goes wrong. Rather than keep a list of
 * browsers, the check below asks the browser whether it can produce the one container that is
 * safe to cut, which is the question that actually matters and stays true as browsers change.
 */
import { useRef } from 'react';

import { loudness, PART_SECONDS, SILENCE_FLOOR } from '@/lib/browser-recording';
import type { Sendable } from '@/lib/recording-piece';

/** The one container that is safe to cut into pieces, and the rate the browser path has used
 * since 2026-11-30. */
export const WEB_MIME = 'audio/webm;codecs=opus';
const MIME = WEB_MIME;
const BITS_PER_SECOND = 32000;

/**
 * Whether this browser can do it, asked of the browser rather than of its name.
 *
 * `getUserMedia` also needs a secure page -- https, or localhost -- which is why it is absent
 * rather than merely refused on a plain http address.
 */
export const canRecord: boolean = (() => {
  try {
    return (
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(MIME) &&
      typeof AudioContext !== 'undefined'
    );
  } catch {
    return false;
  }
})();

export const unavailableReason: 'browser' | undefined = canRecord ? undefined : 'browser';

export type MicPermission = 'granted' | 'denied' | 'blocked';

export type MicRecorder = {
  readonly kind: 'live' | 'file';
  readonly mimeType: string;
  readonly partExtension: string;
  level(): number;
  heard(): boolean;
  seconds(): number;
  running(): boolean;
  interrupted(): boolean;
  start(
    limitSeconds: number | undefined,
    name: string,
    onPart?: (part: Sendable, index: number) => void,
  ): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<{ seconds: number }>;
  pieces(name?: string): Promise<{ count: number; read(index: number): Promise<Sendable> }>;
  discard(name?: string): Promise<void>;
  release(): void;
};

/**
 * Really asks for the microphone, by opening it and letting it go again.
 *
 * THE BUG THIS REPLACED, which a browser script found. This used to return 'granted' without
 * asking anything, on the reasoning that `getUserMedia` is both the request and the start so
 * asking twice would show the browser's box twice. That reasoning was wrong twice over. The box
 * is shown once per site and remembered, so a second call does not ask again -- and far worse,
 * returning 'granted' without knowing meant the Record screen made the NOTE first and discovered
 * the refusal afterwards. Somebody who pressed "Don't allow" was left with a note sitting at
 * Recording for ever, on Home, with nothing in it and no way to get rid of it except deleting it.
 *
 * So the question is actually asked. The track is stopped the instant the answer comes back --
 * nothing is recorded here and the microphone light goes straight out again.
 */
export async function askForMicrophone(): Promise<MicPermission> {
  try {
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
    probe.getTracks().forEach((t) => t.stop());
    return 'granted';
  } catch (e) {
    const name = (e as { name?: string })?.name ?? '';
    if (name !== 'NotAllowedError' && name !== 'SecurityError') return 'denied';
    // A refusal and a block look the same to a page. Permissions can tell them apart where it
    // exists, and where it does not the gentler message is the right guess.
    try {
      const asked = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
      return asked?.state === 'denied' ? 'blocked' : 'denied';
    } catch {
      return 'denied';
    }
  }
}

/** A browser does not say, and does not need to: the pieces go up as they are made. */
export async function freeSpace(): Promise<number> {
  return Number.POSITIVE_INFINITY;
}

/**
 * A browser keeps no finished recording to cut up: its pieces went out as they were made, and
 * anything that did not is in the browser's own store, which the uploader reads for itself.
 */
export async function piecesOf(): Promise<{ count: number; read(index: number): Promise<Sendable> }> {
  return { count: 0, read: async () => new Blob() };
}

export async function discardRecording(): Promise<void> {}

/** Thrown with a code the screen turns into one of the plain messages. */
export class MicError extends Error {
  constructor(public code: 'denied' | 'blocked' | 'failed') {
    super(code);
  }
}

export function useMicRecorder(): MicRecorder {
  /**
   * ONE OBJECT FOR THE LIFE OF THE SCREEN, held in a ref.
   *
   * The same reason the native version memoises: the Record screen's timer effect lists the
   * recorder among its dependencies, so handing back a new object each render would tear the
   * one-second interval down and build a new one every render -- and the effect's own setState
   * causes a render. That is an endless loop, and in a browser it is a tab at 100% of a core.
   *
   * A ref rather than useMemo because everything below is held in this function's own closure:
   * running the body again would not merely make a new wrapper, it would make a new MediaRecorder
   * and lose the one that is recording.
   */
  const held = useRef<MicRecorder | undefined>(undefined);
  if (held.current) return held.current;

  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let meter: AnalyserNode | undefined;
  // Typed with its buffer named, because AnalyserNode.getByteTimeDomainData insists on a view
  // over a plain ArrayBuffer and a bare `Uint8Array` is now the wider, shared-memory-allowing
  // kind.
  let buffer: Uint8Array<ArrayBuffer> | undefined;
  let recorder: MediaRecorder | undefined;
  let index = 0;
  let recordedMs = 0;
  let runningSince: number | undefined;
  let peak = 0;
  let released = false;
  let onParts: ((part: Sendable, index: number) => void) | undefined;

  const handle: MicRecorder = {
    kind: 'live',
    mimeType: MIME,
    partExtension: '.webm',

    level() {
      if (!meter || !buffer) return 0;
      meter.getByteTimeDomainData(buffer);
      const now = loudness(buffer);
      peak = Math.max(peak, now);
      return now;
    },

    /**
     * The floor here is `SILENCE_FLOOR`, an amplitude, and NOT `phone-recording.ts`'s `HEARD_DB`.
     *
     * Worth saying out loud because the two look interchangeable and are not: one is a
     * root-mean-square amplitude between 0 and 1, the other is decibels. Swapping them reads as
     * correct and is wrong by a factor nobody would spot on a screenshot.
     */
    heard: () => peak > SILENCE_FLOOR,

    seconds() {
      const live = runningSince === undefined ? 0 : Date.now() - runningSince;
      return Math.floor((recordedMs + live) / 1000);
    },

    running: () => recorder?.state === 'recording',

    /**
     * A browser does not get its microphone taken away by a phone call.
     *
     * It can lose it to the device being unplugged, which fires `ended` on the track; that is
     * reported here so the screen writes up what it has rather than recording silence.
     */
    interrupted: () => stream !== undefined && stream.getAudioTracks().every((t) => t.readyState === 'ended'),

    async start(limitSeconds, name, onPart) {
      // `limitSeconds` and `name` are accepted and not used here, on purpose. On a phone they
      // become `record({ forDuration })` and the file the recording is kept under, and the OS
      // enforces the limit -- which matters because a phone throttles timers when the screen is
      // off. A browser tab in the foreground has a clock the screen can trust, so the limit is
      // enforced by the screen's own tick and by the database's verdict on every piece that
      // lands. One signature for both platforms is worth two unused arguments.
      void limitSeconds;
      void name;
      onParts = onPart;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          // Left as the browser's own capture. Echo cancellation and automatic gain are tuned
          // for one person on a call; a phone or a laptop in the middle of a room with three
          // people talking is the case they hurt, because they chase whoever is loudest.
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
      } catch (e) {
        const name = (e as { name?: string })?.name ?? '';
        // A refusal and a block look the same to a page. Permissions can tell them apart where
        // it exists, and where it does not the gentler message is the right guess.
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          let blocked = false;
          try {
            const q = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
            blocked = q?.state === 'denied';
          } catch {
            blocked = false;
          }
          throw new MicError(blocked ? 'blocked' : 'denied');
        }
        throw new MicError('failed');
      }

      context = new AudioContext();
      meter = context.createAnalyser();
      meter.fftSize = 2048;
      // The meter is a branch off the source, not a link in the chain, so it cannot colour what
      // is recorded.
      context.createMediaStreamSource(stream).connect(meter);
      buffer = new Uint8Array(meter.fftSize);

      recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported(MIME) ? MIME : 'audio/webm',
        audioBitsPerSecond: BITS_PER_SECOND,
      });
      recorder.addEventListener('dataavailable', (event) => {
        // A zero-length piece happens when nothing was captured in the window. Counting it would
        // put a hole in the sequence the server joins by, so it is dropped.
        if (event.data && event.data.size > 0) onParts?.(event.data, index++);
      });
      index = 0;
      recordedMs = 0;
      runningSince = Date.now();
      recorder.start(PART_SECONDS * 1000);
    },

    async pause() {
      if (recorder?.state !== 'recording') return;
      recorder.pause();
      if (runningSince !== undefined) {
        recordedMs += Date.now() - runningSince;
        runningSince = undefined;
      }
    },

    async resume() {
      if (recorder?.state !== 'paused') return;
      recorder.resume();
      runningSince = Date.now();
    },

    async stop() {
      const recorded = handle.seconds();
      if (runningSince !== undefined) {
        recordedMs += Date.now() - runningSince;
        runningSince = undefined;
      }
      if (recorder && recorder.state !== 'inactive') {
        // Stopping fires one last `dataavailable` with whatever was still buffered, and only
        // then `stop`. Waiting for `stop` is what guarantees the caller has every piece --
        // returning early would silently drop the last few seconds of every recording.
        await new Promise<void>((resolve) => {
          recorder?.addEventListener('stop', () => resolve(), { once: true });
          recorder?.stop();
        });
      }
      return { seconds: recorded };
    },

    /** Nothing to cut up: the pieces went out as they were made. */
    async pieces() {
      return { count: 0, read: async () => new Blob() };
    },

    /** Nothing kept here. The browser's own store is tidied by the uploader. */
    async discard() {},

    release() {
      if (released) return;
      released = true;
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
      } catch {
        /* already stopped */
      }
      stream?.getTracks().forEach((t) => t.stop());
      void context?.close().catch(() => undefined);
    },
  };

  held.current = handle;
  return handle;
}

/**
 * Capturing a meeting tab's sound and the microphone at the same time.
 *
 * PHONES: NOT POSSIBLE, and that is not a gap in this build. A phone browser has no way to
 * capture the sound of another app at all -- `getDisplayMedia` is absent on Chrome for Android,
 * Samsung Internet and Firefox for Android, and on iOS it arrived in Safari 27 for video with
 * audio capture still unsupported, so even where the picker appears no sound comes back
 * (checked against caniuse's audio-capture table, 2026-11-30).
 *
 * So this file is a stub with the same shape as `browser-capture.web.ts`, the same arrangement
 * `audio-extract.ts` / `.web.ts` already uses, and the screen hides the option rather than
 * offering something that cannot work. Recording the people in the room with you is a different
 * feature (Record), and that is what somebody on a phone is pointed at.
 */
import type { Heard } from '@/lib/browser-recording';

/** False here, so the card is never shown on a phone. */
export const canRecordMeeting = false;

/** Why it is not available, for the screen to say out loud. */
export const unavailableReason: 'phone' | 'browser' | undefined = 'phone';

export type Capture = {
  /** The loudness of each source right now, 0 to 1. */
  levels(): { mic: number; tab: number };
  /** Starts handing over pieces of audio. */
  record(onPart: (part: Blob, index: number) => void): void;
  /** Stops recording and hands over anything still buffered. */
  stop(): Promise<void>;
  /** Lets everything go: the microphone light goes out and sharing ends. */
  release(): void;
  /** What the browser really produced, for the server to join correctly. */
  mimeType: string;
};

/** Thrown with a code the screen turns into one of the plain messages. */
export class CaptureError extends Error {
  constructor(public code: 'cancelled' | 'no_audio_track' | 'no_mic' | 'failed') {
    super(code);
  }
}

/* eslint-disable @typescript-eslint/no-unused-vars -- same shape as the web version */

export async function startCapture(_onSharingStopped?: () => void): Promise<Capture> {
  throw new CaptureError('failed');
}

export async function listenFor(_capture: Capture, _ms: number): Promise<Heard> {
  return { mic: false, tab: false };
}

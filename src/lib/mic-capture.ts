/**
 * The microphone, on a phone. The half of recording the room that genuinely needs native code.
 *
 * WHY THIS IS A HOOK AND NOT A FACTORY, which is a difference from `browser-capture.web.ts` and
 * worth knowing before reading it. `expo-audio` exports `createAudioPlayer` and
 * `createAudioPlaylist` but there is no `createAudioRecorder`: the only public way to get an
 * `AudioRecorder` is the `useAudioRecorder` hook. The private constructor behind it,
 * `new AudioModule.AudioRecorder(...)`, needs an internal options-mapping function that is not
 * exported, so reaching for it would mean depending on two things Expo does not promise. A hook
 * it is, and the screen holds the result in a ref like any other imperative handle.
 *
 * WHAT IT DOES NOT DO, AND WHY. It does not hand over pieces while recording. An MPEG-4 file is
 * only readable once the recorder closes it, so there is nothing to hand over until Stop -- and
 * then there is one file, which `pieces()` cuts up. That is the whole reason `MicRecorder` carries
 * a `kind` and the screen branches on it once: in a browser the pieces go up during the call, and
 * on a phone they go up afterwards. Nothing can be done about it without a native audio muxer,
 * and pretending otherwise would mean uploading half-written files that cannot be transcribed.
 *
 * THE OPTIONS OBJECT HANDED TO useAudioRecorder MUST BE STABLE. Expo rebuilds the recorder
 * whenever `JSON.stringify` of the mapped options changes, so a recording's own file name is
 * passed to `prepareToRecordAsync` at the moment it starts rather than being part of the options.
 * Putting it in the options would have thrown the recorder away and made a new one every time a
 * recording started, which works by accident and would stop working the first time it did not.
 */
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import {
  heardAt,
  levelFromMetering,
  PHONE_MIME,
  PHONE_PART_EXTENSION,
  PHONE_RECORDING_OPTIONS,
  PIECE_BYTES,
} from '@/lib/phone-recording';
import type { Piece } from '@/lib/recording-piece';

/** A phone always has a microphone. The browser version is the one that has to check. */
export const canRecord = true;
export const unavailableReason: 'browser' | undefined = undefined;

export type MicPermission = 'granted' | 'denied' | 'blocked';

export type MicRecorder = {
  /** 'file' means the pieces only exist once the recording has stopped. */
  readonly kind: 'live' | 'file';
  readonly mimeType: string;
  readonly partExtension: string;
  /** 0 to 1, for the level meter. Read on a tick rather than held in state. */
  level(): number;
  /** Whether anything is arriving at all. */
  heard(): boolean;
  /** Seconds recorded. Time spent paused does not count. */
  seconds(): number;
  /** Whether the recorder believes it is running, so the screen can notice if it stopped. */
  running(): boolean;
  /** Whether the system took the microphone away -- a phone call, usually. */
  interrupted(): boolean;
  start(
    limitSeconds: number | undefined,
    name: string,
    /**
     * Where live pieces go. ACCEPTED AND NEVER CALLED HERE, which is the honest shape rather
     * than two types: a phone has no live pieces to hand over, so only the browser half ever
     * fires it. The screen passes it on both platforms and does not have to know which it is on.
     */
    onPart?: (part: Piece, index: number) => void,
  ): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<{ seconds: number }>;
  /** Only after stop. Cuts the finished file into pieces small enough to upload one at a time. */
  pieces(name?: string): Promise<{ count: number; read(index: number): Promise<Piece> }>;
  /** Throws the recording away once every piece is safely in the bucket. */
  discard(name?: string): Promise<void>;
  release(): void;
};

/** Where Gyan keeps a finished recording until it is fully uploaded. */
const FOLDER = 'gyan-recordings';

/**
 * The path Gyan owns for a finished recording.
 *
 * WHY IT IS MOVED THERE RATHER THAN LEFT WHERE expo-audio PUT IT. Expo's docs say the SDK writes
 * into `<directory>/Audio/<fileName><extension>` on Android and `<directory>/ExpoAudio/...` on
 * iOS. Reading a recording back out of a folder named by somebody else's implementation detail is
 * the kind of thing that works until a patch release, and this is the one file in the feature
 * that cannot be remade. So the moment it is closed it is moved somewhere Gyan named, which is
 * also how "Finish it" finds it again after the app has been closed and reopened.
 */
export async function recordingFile(fileName: string) {
  const folder = new Directory(Paths.document, FOLDER);
  if (!folder.exists) folder.create({ intermediates: true });
  return new File(folder, `${fileName}${PHONE_PART_EXTENSION}`);
}

/**
 * The pieces of a recording that is already finished and still on the phone.
 *
 * WHY THIS EXISTS SEPARATELY FROM `useMicRecorder().pieces()`. Finishing a recording the app was
 * closed during happens from Home, in a button's callback -- not inside the Record screen and not
 * anywhere a hook may be called. So the part that only needs the file system is a plain function,
 * and the recorder's own `pieces()` is the same work for the recording it is holding.
 *
 * Returns a count of 0 when the file is gone, which is the honest answer: the app was reinstalled,
 * or the person cleared Gyan's data. Whatever pieces already reached the bucket can still be
 * joined, and the screen says so rather than claiming the recording is intact.
 */
export async function piecesOf(
  fileName: string,
): Promise<{ count: number; read(index: number): Promise<Piece> }> {
  const file = await recordingFile(fileName);
  const size = file.exists ? (file.size ?? 0) : 0;
  if (size <= 0) return { count: 0, read: async () => new Uint8Array() };
  const count = Math.ceil(size / PIECE_BYTES);
  return {
    count,
    async read(index: number) {
      const handle = file.open(FileMode.ReadOnly);
      try {
        handle.offset = index * PIECE_BYTES;
        return await handle.readBytes(Math.min(PIECE_BYTES, size - index * PIECE_BYTES));
      } finally {
        handle.close();
      }
    },
  };
}

/** Throws a finished recording away once every piece is safely in the bucket. */
export async function discardRecording(fileName: string): Promise<void> {
  try {
    const file = await recordingFile(fileName);
    if (file.exists) file.delete();
  } catch {
    // Left behind. It is in the document directory, so it does not fill the phone up unnoticed
    // the way a cache file would.
  }
}

/** Asks for the microphone, and tells apart "no" from "no, and stop asking". */
export async function askForMicrophone(): Promise<MicPermission> {
  const already = await getRecordingPermissionsAsync();
  if (already.granted) return 'granted';
  const asked = await requestRecordingPermissionsAsync();
  if (asked.granted) return 'granted';
  // canAskAgain false means the system will no longer show the box, so the only way through is
  // the phone's own settings -- which is a different sentence and a different button.
  return asked.canAskAgain ? 'denied' : 'blocked';
}

/** How much room the recording will need, and how much there is. */
export async function freeSpace(): Promise<number> {
  try {
    return Paths.availableDiskSpace;
  } catch {
    // Cannot tell. The caller treats that as "do not block", because refusing to record on the
    // strength of a number we could not read would be worse than letting it try.
    return Number.POSITIVE_INFINITY;
  }
}

export function useMicRecorder(): MicRecorder {
  const recorder = useAudioRecorder(PHONE_RECORDING_OPTIONS as unknown as RecordingOptions);
  // The recorder's own status is polled by the screen's one-second tick rather than by
  // useAudioRecorderState, which would re-render the whole screen twice a second for a number
  // that is drawn by a component reading it directly.
  const wasRunning = useRef(false);
  const lastSeconds = useRef(0);
  /**
   * The name this recording's file is kept under, set when it starts.
   *
   * Held here rather than passed into every call because stop(), pieces() and discard() all need
   * the same one and getting two of them out of step would mean uploading one recording and
   * deleting another.
   */
  const fileName = useRef('');

  const status = useCallback(() => {
    try {
      return recorder.getStatus();
    } catch {
      return undefined;
    }
  }, [recorder]);

  useEffect(() => {
    return () => {
      // Never leave the microphone held after this screen goes away.
      try {
        if (recorder.isRecording) void recorder.stop();
      } catch {
        // Already stopped, or already released.
      }
    };
  }, [recorder]);

  const seconds = useCallback(() => {
    const millis = status()?.durationMillis;
    // GREATER THAN ZERO, NOT "AT LEAST ZERO", and the difference is the whole length of the
    // recording. This is read again AFTER the recorder has stopped -- the uploader asks for it
    // when it tells the database how long the recording was -- and a stopped recorder is free to
    // report a duration of nothing. Accepting that would overwrite a real figure with 0, and the
    // note would be saved as zero seconds long with nothing anywhere throwing. A recording of
    // genuinely no length is not worth distinguishing from one that has not started.
    if (typeof millis === 'number' && Number.isFinite(millis) && millis > 0) {
      lastSeconds.current = Math.floor(millis / 1000);
    }
    // The last number it said, if it has stopped answering. A clock that jumps back to zero
    // because the recorder was released reads as "nothing was recorded", which is a lie.
    return lastSeconds.current;
  }, [status]);

  /**
   * ONE OBJECT FOR THE LIFE OF THE SCREEN, and this is not a tidiness point.
   *
   * Returning a fresh object literal on every render made this hook a different value every time, and the
   * Record screen's timer effect lists it as a dependency. So the effect tore down and set up a
   * new one-second interval on every render -- and the effect's own `setElapsed`/`setLevel`
   * cause a render, which caused the effect to run again, which rendered again. On a phone that
   * is a screen pinning a core and flattening the battery during the one feature where the
   * battery matters most; under Jest it is a suite that never finishes, which is how it was
   * found.
   */
  return useMemo<MicRecorder>(() => ({
    kind: 'file',
    mimeType: PHONE_MIME,
    partExtension: PHONE_PART_EXTENSION,

    level: () => levelFromMetering(status()?.metering),
    heard: () => heardAt(status()?.metering),
    seconds,

    running: () => {
      const s = status();
      const now = s?.isRecording === true;
      if (now) wasRunning.current = true;
      return now;
    },

    /**
     * Whether the system pulled the microphone out from under us.
     *
     * `mediaServicesDidReset` is iOS telling us the media daemon crashed and the recorder is now
     * invalid. The second half -- it was running and now is not, without anybody pressing
     * anything -- is what a phone call looks like, and the screen compares it against its own
     * record of whether the person pressed Pause.
     */
    interrupted: () => {
      const s = status();
      if (s?.mediaServicesDidReset) return true;
      return wasRunning.current && s?.isRecording === false;
    },

    async start(limitSeconds, name) {
      fileName.current = name;
      // playsInSilentMode so a phone with the ringer off still records; allowsRecording is the
      // iOS audio session category; allowsBackgroundRecording is the half of screen-lock
      // recording that is set at runtime -- the other half is the config plugin in app.json,
      // which is why this needs a development build and not Expo Go.
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
        allowsBackgroundRecording: true,
      });
      await recorder.prepareToRecordAsync({ fileName: name });
      lastSeconds.current = 0;
      wasRunning.current = false;
      // forDuration is the plan's limit, enforced by the OS. A JavaScript timer is the quick
      // path and is also the thing a phone throttles when the screen is off, which is exactly
      // when a long recording is running.
      if (typeof limitSeconds === 'number' && limitSeconds > 0) {
        recorder.record({ forDuration: limitSeconds });
      } else {
        recorder.record();
      }
    },

    async pause() {
      recorder.pause();
      // Nothing is written out by pausing: the file stays open and the OS keeps its place. The
      // limit passed to record() counts only time actually recording, so resuming with no
      // options keeps the same limit rather than starting it again.
    },

    async resume() {
      recorder.record();
    },

    async stop() {
      const recorded = seconds();
      await recorder.stop();
      const from = recorder.uri;
      if (from && fileName.current !== '') {
        try {
          const target = await recordingFile(fileName.current);
          const made = new File(from);
          if (made.exists && target.uri !== made.uri) {
            if (target.exists) target.delete();
            await made.move(target);
          }
        } catch {
          // The move failed, so the recording is still wherever the SDK put it. `pieces` falls
          // back to that path, so this costs the ability to find it again after a restart and
          // not the recording.
        }
      }
      return { seconds: recorded };
    },

    async pieces(name) {
      let file = await recordingFile(name ?? fileName.current);
      if (!file.exists) {
        // The move after stop did not happen. Fall back to where the recorder left it.
        const where = recorder.uri;
        if (!where) return { count: 0, read: async () => new Uint8Array() };
        file = new File(where);
      }
      const size = file.size ?? 0;
      if (size <= 0) return { count: 0, read: async () => new Uint8Array() };
      const count = Math.ceil(size / PIECE_BYTES);
      return {
        count,
        async read(index: number) {
          // One handle per piece, opened and closed. Holding one open across the whole upload
          // would keep a lock on the one file the person cannot afford to lose, for as long as a
          // bad connection takes.
          const handle = file.open(FileMode.ReadOnly);
          try {
            handle.offset = index * PIECE_BYTES;
            return await handle.readBytes(Math.min(PIECE_BYTES, size - index * PIECE_BYTES));
          } finally {
            handle.close();
          }
        },
      };
    },

    async discard(name) {
      try {
        const file = await recordingFile(name ?? fileName.current);
        if (file.exists) file.delete();
      } catch {
        // Left behind. It is in the document directory, so it will not fill the phone up
        // unnoticed the way a cache file would, and Settings -> Data and privacy can clear it.
      }
    },

    release() {
      try {
        if (recorder.isRecording) void recorder.stop();
      } catch {
        // Already stopped.
      }
    },
  }), [recorder, seconds, status]);
}

/**
 * Capturing a meeting tab's sound and the microphone at the same time, and mixing them into one
 * file -- the only part of this feature that is genuinely about the browser.
 *
 * WHERE THIS WORKS, MEASURED RATHER THAN ASSUMED (checked 2026-11-30 against caniuse's
 * "getDisplayMedia(): audio capture support" table, MDN's Screen Capture API pages and Chrome's
 * own screen-sharing-controls page):
 *
 *   Chrome 74+, Edge 79+, Opera 62+ on a computer   -- yes
 *   Firefox, any version, any platform              -- no. The API exists for video; the audio
 *                                                      request is ignored and no track comes back
 *   Safari on a Mac                                 -- no, for every version through 27.3
 *   Any phone browser                               -- no (see browser-capture.ts)
 *
 * THE PERSON HAS TO CHOOSE THE TAB THEMSELVES, EVERY TIME, and no amount of code changes that.
 * The spec is explicit: "The specified options can't be used to limit the choices available to
 * the user", and the permission "cannot be persisted for reuse. The user must be prompted for
 * permission every time." The options below only change what the box LOOKS like. This is why the
 * screen has to teach somebody what to pick, and why it then has to check that it worked.
 *
 * WHAT COULD NOT BE VERIFIED. Whether Chrome's "Also share tab audio" box starts ticked is not
 * stated in Chrome's documentation, and a test browser cannot show the real box. So nothing here
 * assumes it either way: a missing audio track is caught the instant the box closes, and a silent
 * tab is caught before the timer starts.
 */
import {
  LISTEN_MS,
  loudness,
  heardFrom,
  PART_SECONDS,
  type Heard,
} from '@/lib/browser-recording';

/**
 * What Gyan records with. Opus in a WebM container.
 *
 * WHY THIS AND NOT MP3. Deepgram's own supported-formats page lists both WebM and Opus, and
 * `supabase/functions/_shared/filetype.ts` already recognises the WebM signature as audio -- with
 * a comment saying both go to Deepgram, which reads either. So the format was already accepted by
 * code that existed before this feature.
 *
 * The deciding reason is how it survives being cut up. A piece from MediaRecorder is a literal
 * slice of one stream, so joining the pieces in order reproduces the file exactly, and a piece
 * that never arrives TRUNCATES the recording rather than corrupting it. Re-encoding to MP3 would
 * have meant decoding everything at the end, which is the one moment a recording must not be
 * held in one place.
 */
const MIME = 'audio/webm;codecs=opus';

/**
 * 32 kbps, which is about 14 MB an hour.
 *
 * The same size the existing MP3 extractor targets (16 kHz mono at 32 kbps), chosen for the same
 * reason: the upload cap is 50 MB a file, and speech at this rate is more than Deepgram needs.
 */
const BITS_PER_SECOND = 32000;

/**
 * Whether this browser can do it.
 *
 * Feature detection, never the user agent. Both halves are needed: Safari and Firefox DO have
 * `getDisplayMedia`, so its presence proves nothing; what they cannot do is hand back an audio
 * track, and the closest thing to a test for that before asking is whether they can record Opus
 * in WebM at all, which they cannot.
 */
export const canRecordMeeting: boolean = (() => {
  try {
    const hasDisplay = typeof navigator?.mediaDevices?.getDisplayMedia === 'function';
    const hasMic = typeof navigator?.mediaDevices?.getUserMedia === 'function';
    const hasRecorder = typeof MediaRecorder !== 'undefined'
      && typeof MediaRecorder.isTypeSupported === 'function'
      && MediaRecorder.isTypeSupported(MIME);
    const hasAudio = typeof (window as unknown as { AudioContext?: unknown }).AudioContext === 'function';
    return hasDisplay && hasMic && hasRecorder && hasAudio;
  } catch {
    // A browser that throws while being asked what it can do cannot do this.
    return false;
  }
})();

/**
 * Why it is not available, which decides whether New note DIMS the card or HIDES it.
 *
 * WHY THIS IS NOT JUST 'browser'. It was, and that was wrong on the one device somebody is most
 * likely to try: a phone. The native stub says 'phone' and the card is hidden, but an iPhone
 * opening the WEB app runs this file, not that one -- so it got the dimmed card reading "Needs
 * Chrome or Edge". On an iPhone that is a lie twice over. Chrome for iOS is Safari underneath and
 * cannot do it either, and no phone browser of any make can capture another app's sound at all.
 * It sent somebody to install a browser that would not have helped. Found on 2026-12-02, by the
 * founder's own checklist saying the card should not be there and the picture of the screen
 * showing that it was.
 *
 * The test is the pointer, not the user agent and not the window width. A narrow desktop window
 * is still a desktop and this works there, which is why width would have been the wrong test.
 * And the question only arises once `canRecordMeeting` is already false, so a touch-screen laptop
 * -- where it DOES work -- never reaches this line.
 */
function looksLikeAPhone(): boolean {
  try {
    if (typeof window?.matchMedia !== 'function') return false;
    // A finger rather than a mouse, or nothing that can hover. Neither is true of a desktop.
    return (
      window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(hover: none)').matches
    );
  } catch {
    return false;
  }
}

export const unavailableReason: 'phone' | 'browser' | undefined = canRecordMeeting
  ? undefined
  : looksLikeAPhone()
    ? 'phone'
    : 'browser';

/** Something only the tests set, to stand in for a tab nobody can share from a script. */
type TestWindow = { __gyanFakeTabAudio?: () => MediaStream };

export type Capture = {
  levels(): { mic: number; tab: number };
  record(onPart: (part: Blob, index: number) => void): void;
  stop(): Promise<void>;
  release(): void;
  mimeType: string;
};

/** Thrown with a code the screen turns into one of the plain messages. */
export class CaptureError extends Error {
  constructor(public code: 'cancelled' | 'no_audio_track' | 'no_mic' | 'failed') {
    super(code);
  }
}

/**
 * Asks for the tab and the microphone, mixes them, and hands back something that can record.
 *
 * `onSharingStopped` fires when the person presses the browser's own "Stop sharing" bar, which is
 * outside the page and cannot be prevented. It is not an error -- it is somebody ending the
 * recording by the other button -- so the screen writes up what it has.
 */
export async function startCapture(onSharingStopped?: () => void): Promise<Capture> {
  const fake = (window as unknown as TestWindow).__gyanFakeTabAudio;

  let display: MediaStream;
  try {
    display = fake
      ? fake()
      : await navigator.mediaDevices.getDisplayMedia({
          // Required: getDisplayMedia rejects with a TypeError when video is false. The track is
          // stopped a few lines down and no picture is ever recorded, held or uploaded.
          video: true,
          // Left as the browser's own capture, not cleaned up. Echo cancellation and automatic
          // gain are meant for a microphone in a room; applied to a tab's output they chew holes
          // in the far end's speech, which is exactly the speech worth transcribing.
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          // Every one of these is set deliberately. Chrome's own page says to set them rather
          // than rely on defaults it may change.
          //
          //   displaySurface       pre-selects the Chrome Tab pane, the only pane that offers
          //                        tab audio at all
          //   monitorTypeSurfaces  no whole screens: Chrome does not offer tab audio there
          //   selfBrowserSurface   Gyan's own tab is not offered, so nobody records the recorder
          //   surfaceSwitching     no "share this tab instead" mid-recording
          //   systemAudio          not the whole computer's sound, only the tab's
          displaySurface: 'browser',
          monitorTypeSurfaces: 'exclude',
          selfBrowserSurface: 'exclude',
          surfaceSwitching: 'exclude',
          systemAudio: 'exclude',
        } as DisplayMediaStreamOptions);
  } catch (e) {
    // Pressing Cancel in the browser's box is a NotAllowedError, exactly like refusing
    // permission. Neither is a fault and neither gets an alarming message.
    const name = (e as { name?: string })?.name ?? '';
    throw new CaptureError(name === 'NotAllowedError' || name === 'AbortError' ? 'cancelled' : 'failed');
  }

  // NO PICTURE IS EVER RECORDED. Stopped immediately, before anything else happens, so the only
  // thing Gyan holds from the shared tab is its sound.
  for (const track of display.getVideoTracks()) track.stop();

  // THE COMMONEST FAILURE, AND IT IS KNOWN INSTANTLY. Somebody shared the tab and left the audio
  // box unticked, so there is no audio track at all. Caught here rather than discovered later in
  // a silent recording.
  if (display.getAudioTracks().length === 0) {
    display.getTracks().forEach((t) => t.stop());
    throw new CaptureError('no_audio_track');
  }

  let mic: MediaStream;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    display.getTracks().forEach((t) => t.stop());
    throw new CaptureError('no_mic');
  }

  const context = new AudioContext();
  const destination = context.createMediaStreamDestination();
  const micSource = context.createMediaStreamSource(mic);
  const tabSource = context.createMediaStreamSource(display);
  const micMeter = context.createAnalyser();
  const tabMeter = context.createAnalyser();
  micMeter.fftSize = 2048;
  tabMeter.fftSize = 2048;

  // Each source goes two ways: into the mix that gets recorded, and into its own meter so the
  // screen can show that sound really is arriving from both. The meters are not in the path the
  // audio takes, so they cannot colour what is recorded.
  micSource.connect(destination);
  micSource.connect(micMeter);
  tabSource.connect(destination);
  tabSource.connect(tabMeter);

  const micBuffer = new Uint8Array(micMeter.fftSize);
  const tabBuffer = new Uint8Array(tabMeter.fftSize);

  const recorder = new MediaRecorder(destination.stream, {
    mimeType: MediaRecorder.isTypeSupported(MIME) ? MIME : 'audio/webm',
    audioBitsPerSecond: BITS_PER_SECOND,
  });

  // The browser's own "Stop sharing" bar. It is drawn outside the page and cannot be hidden or
  // intercepted, so the only honest thing to do is notice and write up what there is.
  const sharingTrack = display.getAudioTracks()[0];
  if (sharingTrack && onSharingStopped) sharingTrack.addEventListener('ended', onSharingStopped);

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      /* already stopped */
    }
    display.getTracks().forEach((t) => t.stop());
    mic.getTracks().forEach((t) => t.stop());
    void context.close().catch(() => undefined);
  };

  return {
    mimeType: recorder.mimeType || MIME,

    levels() {
      micMeter.getByteTimeDomainData(micBuffer);
      tabMeter.getByteTimeDomainData(tabBuffer);
      return { mic: loudness(micBuffer), tab: loudness(tabBuffer) };
    },

    record(onPart) {
      let index = 0;
      recorder.addEventListener('dataavailable', (event) => {
        // A zero-length piece happens when nothing was captured in the window. Counting it would
        // put a hole in the sequence the server joins by, so it is dropped.
        if (event.data && event.data.size > 0) onPart(event.data, index++);
      });
      recorder.start(PART_SECONDS * 1000);
    },

    /**
     * Stops, and does not come back until the LAST piece has been handed over.
     *
     * The order matters and is documented: stopping fires one final `dataavailable` with
     * whatever was still buffered, and only then `stop`. So waiting for `stop` is what
     * guarantees the caller has every piece -- returning early would silently drop the last
     * few seconds of every recording.
     */
    async stop() {
      if (recorder.state === 'inactive') return;
      await new Promise<void>((resolve) => {
        recorder.addEventListener('stop', () => resolve(), { once: true });
        recorder.stop();
      });
    },

    release,
  };
}

/**
 * Listens for a few seconds and says which sources were heard.
 *
 * It keeps the LOUDEST reading rather than an average, because somebody says a word and then
 * stops, and a meeting has pauses in it. An average over three seconds of "hello" and silence
 * can sit under the floor while the microphone is working perfectly.
 */
export async function listenFor(capture: Capture, ms: number = LISTEN_MS): Promise<Heard> {
  let micPeak = 0;
  let tabPeak = 0;
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const now = capture.levels();
    micPeak = Math.max(micPeak, now.mic);
    tabPeak = Math.max(tabPeak, now.tab);
    await new Promise((r) => setTimeout(r, 100));
  }
  return heardFrom(micPeak, tabPeak);
}

/**
 * A stand-in for `expo-audio`, used by every test automatically.
 *
 * WHY IT HAS TO EXIST AT ALL. `expo-audio` reaches for its native module the moment it is
 * imported -- `ExpoAudio.ts` touches a prototype on something that does not exist off a device --
 * so under Jest the import alone throws. That is not a test failing, it is every test file that
 * can reach the Record screen failing to load, including two that have nothing to do with
 * recording (`new-note-screen-test` and `home-screen-test` both import it through a chain).
 *
 * WHY IT IS HERE AND NOT A `jest.mock` IN EACH TEST. Jest uses a mock in the root `__mocks__`
 * folder for a node module automatically, with no `jest.mock` call. So nobody has to remember:
 * a test added next year that happens to import a screen that imports the Record screen gets
 * this for free, which is the failure mode worth designing for.
 *
 * IT IS DELIBERATELY AS UNHELPFUL AS THE REAL THING, which is the lesson of
 * `__mocks__/supabase-answer.ts` (2026-11-20): a stand-in that is nicer than reality hides bugs
 * rather than finding them. So:
 *
 *   - `getStatus()` returns every field `RecorderState` really has, including `metering`
 *     undefined until recording starts -- which is what makes `levelFromMetering` worth testing.
 *   - `record()` and `pause()` return nothing, not a promise, exactly as the real ones do. Code
 *     that awaits them has to work, and code that assumes they resolve has to not exist.
 *   - `uri` is null until something has been recorded.
 *   - Permission is GRANTED by default, because the overwhelming majority of tests are not about
 *     permission, and `__recorder.permission` is how the ones that are say so.
 *
 * Tests drive it through the `__recorder` handle below.
 */

const PermissionStatus = {
  DENIED: 'denied',
  GRANTED: 'granted',
  UNDETERMINED: 'undetermined',
};

/** What the stand-in is doing, and the dial tests turn. */
const state = {
  /** 'granted' | 'denied' | 'blocked' -- 'blocked' means the system will not ask again. */
  permission: 'granted',
  isRecording: false,
  durationMillis: 0,
  metering: undefined,
  mediaServicesDidReset: false,
  uri: null,
  fileSize: 0,
  prepared: false,
  /** Everything that was asked of it, so a test can assert the order. */
  calls: [],
  /** The options the last `prepareToRecordAsync` was given. */
  preparedWith: undefined,
  /** The options the last `record` was given -- this is where `forDuration` shows up. */
  recordedWith: undefined,
  /** Set to make `prepareToRecordAsync` throw, standing in for a microphone Gyan cannot open. */
  failPrepare: false,
};

function reset() {
  state.permission = 'granted';
  state.isRecording = false;
  state.durationMillis = 0;
  state.metering = undefined;
  state.mediaServicesDidReset = false;
  state.uri = null;
  state.fileSize = 0;
  state.prepared = false;
  state.calls = [];
  state.preparedWith = undefined;
  state.recordedWith = undefined;
  state.failPrepare = false;
}

const recorder = {
  id: 'stand-in-recorder',
  get isRecording() {
    return state.isRecording;
  },
  get uri() {
    return state.uri;
  },
  getStatus() {
    return {
      canRecord: true,
      isRecording: state.isRecording,
      durationMillis: state.durationMillis,
      fileSize: state.fileSize,
      metering: state.metering,
      mediaServicesDidReset: state.mediaServicesDidReset,
      url: state.uri,
    };
  },
  async prepareToRecordAsync(options) {
    state.calls.push('prepare');
    state.preparedWith = options;
    if (state.failPrepare) throw new Error('could not prepare');
    state.prepared = true;
  },
  // Returns nothing, like the real one.
  record(options) {
    state.calls.push('record');
    state.recordedWith = options;
    state.isRecording = true;
  },
  pause() {
    state.calls.push('pause');
    state.isRecording = false;
  },
  async stop() {
    state.calls.push('stop');
    state.isRecording = false;
    // A real recorder has written a file by now, so the stand-in has a uri by now.
    state.uri = state.uri ?? `file:///stand-in/${state.preparedWith?.fileName ?? 'recording'}.m4a`;
  },
  addListener() {
    return { remove() {} };
  },
  getAvailableInputs() {
    return [];
  },
};


/**
 * THE PLAYER STAND-IN, added for the note audio player (prompt 20).
 *
 * The same rule as the recorder above: as unhelpful as the real thing. In particular
 * `seekTo` returns a promise and `setPlaybackRate` does not, because that is what the real
 * API does and code that awaits the wrong one has to be found here rather than on a phone.
 *
 * `duration` is 0 and `isLoaded` is false until a source is given, which is the real
 * behaviour and the reason the bar has a loading state at all.
 */
/**
 * Who to tell when the player changes.
 *
 * THE REAL HOOK RE-RENDERS, SO THIS ONE HAS TO. `useAudioPlayerStatus` subscribes to the
 * player's own events, so pressing play really does redraw the bar with "Pause" on it. The
 * first version of this stand-in only returned a snapshot when something else happened to
 * redraw, which made every test of a control look as if the control did nothing.
 */
const listeners = new Set();

function notify() {
  for (const fn of [...listeners]) fn();
}

const playerState = {
  source: null,
  playing: false,
  currentTime: 0,
  duration: 0,
  isLoaded: false,
  isBuffering: false,
  playbackRate: 1,
  /** Everything that was asked of it, in order, so a test can assert what happened. */
  calls: [],
  /** Set to make `seekTo` reject, standing in for a signed link that has lapsed. */
  failSeek: false,
  /** How many players were made. A second one means a leak. */
  made: 0,
};

function resetPlayer() {
  listeners.clear();
  playerState.source = null;
  playerState.playing = false;
  playerState.currentTime = 0;
  playerState.duration = 0;
  playerState.isLoaded = false;
  playerState.isBuffering = false;
  playerState.playbackRate = 1;
  playerState.calls = [];
  playerState.failSeek = false;
  playerState.made = 0;
}

const player = {
  id: 'stand-in-player',
  get currentTime() {
    return playerState.currentTime;
  },
  set currentTime(value) {
    playerState.currentTime = value;
  },
  get duration() {
    return playerState.duration;
  },
  get playing() {
    return playerState.playing;
  },
  get paused() {
    return !playerState.playing;
  },
  get isLoaded() {
    return playerState.isLoaded;
  },
  get isBuffering() {
    return playerState.isBuffering;
  },
  get playbackRate() {
    return playerState.playbackRate;
  },
  set playbackRate(value) {
    playerState.playbackRate = value;
  },
  play() {
    playerState.calls.push('play');
    playerState.playing = true;
    notify();
  },
  pause() {
    playerState.calls.push('pause');
    playerState.playing = false;
    notify();
  },
  async seekTo(seconds) {
    playerState.calls.push(`seekTo:${seconds}`);
    if (playerState.failSeek) throw new Error('link lapsed');
    playerState.currentTime = seconds;
    notify();
  },
  setPlaybackRate(rate) {
    playerState.calls.push(`rate:${rate}`);
    playerState.playbackRate = rate;
    notify();
  },
  replace(source) {
    playerState.calls.push(`replace:${source}`);
    playerState.source = source;
    // A real player starts from the beginning of a new source and has to load it.
    playerState.currentTime = 0;
    playerState.isLoaded = true;
    playerState.duration = playerState.duration || 120;
    notify();
  },
  remove() {
    playerState.calls.push('remove');
  },
  setActiveForLockScreen() {},
  clearLockScreenControls() {},
  addListener() {
    return { remove() {} };
  },
};

/**
 * Moves the play head, the way the real player's `updateInterval` does four times a second.
 * A test wraps this in `act` and the bar redraws, exactly as it does on a device.
 */
function tick(seconds) {
  playerState.currentTime = seconds;
  notify();
}

function playerStatus() {
  return {
    id: player.id,
    currentTime: playerState.currentTime,
    duration: playerState.duration,
    playing: playerState.playing,
    isLoaded: playerState.isLoaded,
    isBuffering: playerState.isBuffering,
    playbackRate: playerState.playbackRate,
    mute: false,
    loop: false,
    didJustFinish: false,
    reasonForWaitingToPlay: null,
  };
}

function permissionResponse() {
  const granted = state.permission === 'granted';
  return {
    granted,
    status: granted ? PermissionStatus.GRANTED : PermissionStatus.DENIED,
    expires: 'never',
    // 'blocked' is the real system's "I will not put the box up again", which is a different
    // sentence and a different button in the app.
    canAskAgain: state.permission !== 'blocked',
  };
}

module.exports = {
  __recorder: state,
  __reset: reset,
  __player: playerState,
  __resetPlayer: resetPlayer,
  __tick: tick,

  PermissionStatus,
  useAudioRecorder: () => recorder,
  useAudioRecorderState: () => recorder.getStatus(),
  createAudioPlayer: (source) => {
    playerState.made += 1;
    if (source) player.replace(source);
    return player;
  },
  useAudioPlayer: (source, options) => {
    playerState.made += 1;
    playerState.lastOptions = options;
    if (source) player.replace(source);
    return player;
  },
  useAudioPlayerStatus: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react');
    const [, bump] = React.useReducer((n) => n + 1, 0);
    React.useEffect(() => {
      listeners.add(bump);
      return () => {
        listeners.delete(bump);
      };
    }, []);
    return playerStatus();
  },

  async getRecordingPermissionsAsync() {
    state.calls.push('getPermission');
    return permissionResponse();
  },
  async requestRecordingPermissionsAsync() {
    state.calls.push('requestPermission');
    return permissionResponse();
  },
  async requestNotificationPermissionsAsync() {
    return permissionResponse();
  },
  async setAudioModeAsync(mode) {
    state.calls.push('audioMode');
    state.lastAudioMode = mode;
  },
  async setIsAudioActiveAsync() {},

  RecordingPresets: {
    HIGH_QUALITY: { extension: '.m4a', sampleRate: 44100, numberOfChannels: 2, bitRate: 128000 },
    LOW_QUALITY: { extension: '.m4a', sampleRate: 44100, numberOfChannels: 2, bitRate: 64000 },
  },
  AudioModule: { AudioRecorder: function AudioRecorder() { return recorder; } },
};

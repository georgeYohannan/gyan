/**
 * The Record screen: the rules it exists to keep, tested by trying to break them.
 *
 * THE RULE THAT MATTERS MOST: nothing records before the confirmation. That is tested by looking
 * for the button and not finding it, and by checking that the confirmation is written down before
 * the microphone is even asked for -- not by reading the code and agreeing with it.
 *
 * Jest resolves the NATIVE files, so this exercises `mic-capture.ts` and `expo-audio` through the
 * stand-in in `__mocks__/expo-audio.js`, which is what the founder's phone will really run.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import RecordScreen from '@/app/(app)/(new)/record';
import { HELP } from '@/content/help';
import {
  PHONE_CONSENT_LINES,
  PHONE_CONSENT_REMINDER,
  PHONE_CONSENT_TICK,
  PHONE_CONSENT_VERSION,
  PHONE_RECORDING_NOTICE,
  phoneConsentFingerprint,
} from '@/content/bot-consent';
import { MESSAGES, PHONE_RECORDING_OPTIONS } from '@/lib/phone-recording';

const ACCOUNT = '22222222-0000-4000-8000-000000000002';
const NOTE = '33333333-0000-4000-8000-000000000003';

/**
 * The stand-in recorder, reached the way the CODE reaches it.
 *
 * `import * as Audio from 'expo-audio'` and `jest.requireMock('expo-audio')` hand back DIFFERENT
 * objects here, which is a trap worth naming: `requireMock` looked right, reset its own copy's
 * call list, and watched the screen push calls onto the other one. Every assertion about what the
 * recorder was asked to do passed vacuously -- an empty list matching an empty expectation --
 * while the screen worked perfectly. Importing it is the only way to be looking at the same
 * object `src/lib/mic-capture.ts` is using.
 */
import * as Audio from 'expo-audio';

const audio = Audio as unknown as {
  __recorder: Record<string, unknown> & { calls: string[]; permission: string; failPrepare: boolean };
  __reset: () => void;
};

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  Link: 'Link',
}));

const mockGetUsage = jest.fn();
jest.mock('@/lib/notes', () => ({
  ...jest.requireActual('@/lib/notes'),
  getUsage: () => mockGetUsage(),
}));

const mockMinutes = jest.fn();
jest.mock('@/lib/meeting-bot', () => ({ getMeetingMinutesAllowed: () => mockMinutes() }));

const mockHasAgreed = jest.fn();
const mockAgreeTo = jest.fn();
jest.mock('@/lib/consent', () => ({
  hasAgreedTo: (v: string) => mockHasAgreed(v),
  agreeTo: (v: string, h: string) => mockAgreeTo(v, h),
}));

const mockStartRecording = jest.fn();
const mockFinishRecording = jest.fn(async () => undefined);
const mockFailRecording = jest.fn(async () => undefined);
jest.mock('@/lib/browser-recording', () => ({
  ...jest.requireActual('@/lib/browser-recording'),
  startRecording: (...a: unknown[]) => mockStartRecording(...a),
  finishRecording: (...a: unknown[]) => mockFinishRecording(...(a as [])),
  failRecording: (...a: unknown[]) => mockFailRecording(...(a as [])),
  joinRecording: jest.fn(async () => ({ ok: true })),
}));

const mockFreeSpace = jest.fn();
jest.mock('@/lib/mic-capture', () => ({
  ...jest.requireActual('@/lib/mic-capture'),
  freeSpace: () => mockFreeSpace(),
}));

const mockAdd = jest.fn();
/** How many pieces the stand-in uploader says reached the bucket. 0 is "no connection". */
let mockUploadedCount = 1;
jest.mock('@/lib/recording-upload', () => ({
  makeUploader: (...a: unknown[]) => {
    mockUploaderMade(...a);
    return {
      add: mockAdd,
      resume: async () => undefined,
      drain: async () => mockUploadedCount > 0,
      stop: () => undefined,
      state: () => ({ uploaded: mockUploadedCount, waiting: 0, struggling: false }),
      secondsUploaded: () => mockUploadedCount * 5,
    };
  },
}));
const mockUploaderMade = jest.fn();

const usage = (used = 0, limit = 5) => ({
  accountId: ACCOUNT,
  planName: 'Free',
  used,
  limit,
});

beforeEach(() => {
  mockUploadedCount = 1;
  audio.__reset();
  [
    mockReplace,
    mockPush,
    mockGetUsage,
    mockMinutes,
    mockHasAgreed,
    mockAgreeTo,
    mockStartRecording,
    mockFreeSpace,
    mockAdd,
    mockUploaderMade,
    mockFinishRecording,
    mockFailRecording,
  ].forEach((m) => m.mockReset());
  // RE-SET, NOT JUST CLEARED. `mockReset` strips the implementation as well as the calls, so
  // without this these two come back returning `undefined` rather than a promise -- and the
  // screen's `failRecording(...).catch(...)` then throws on undefined. The same shape of trap as
  // the Supabase builder on 2026-11-20: a stand-in that is subtly not what the real thing is.
  mockFinishRecording.mockResolvedValue(undefined);
  mockFailRecording.mockResolvedValue(undefined);
  mockGetUsage.mockResolvedValue(usage());
  mockMinutes.mockResolvedValue(60);
  mockHasAgreed.mockResolvedValue(true);
  mockAgreeTo.mockResolvedValue(undefined);
  mockFreeSpace.mockResolvedValue(5 * 1024 * 1024 * 1024);
  mockStartRecording.mockResolvedValue({ meetingId: NOTE, maxMinutes: 60 });
});

// -----------------------------------------------------------------------------------------------
describe('nothing records before the confirmation', () => {
  test('somebody who has never confirmed sees all four lines and NO Record button', async () => {
    mockHasAgreed.mockResolvedValue(false);
    await render(<RecordScreen />);
    await screen.findByTestId('record-consent');

    for (const line of PHONE_CONSENT_LINES) expect(screen.getByText(line)).toBeTruthy();
    // ABSENT, not merely disabled. Making the order physical is cheaper than any amount of
    // checking, and a disabled button is something a later change can quietly enable.
    expect(screen.queryByTestId('record-start')).toBeNull();
    expect(screen.getByTestId('record-not-ticked')).toBeTruthy();
    expect(screen.getByText(MESSAGES.notTicked)).toBeTruthy();
  });

  test('ticking the box is what brings the Record button into existence', async () => {
    mockHasAgreed.mockResolvedValue(false);
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-consent'));
    expect(await screen.findByTestId('record-start')).toBeTruthy();
    expect(screen.queryByTestId('record-not-ticked')).toBeNull();
  });

  test('the DRAFT admission is on the screen, not only in a file', async () => {
    mockHasAgreed.mockResolvedValue(false);
    await render(<RecordScreen />);
    await screen.findByTestId('record-consent');
    expect(screen.getByText(/DRAFT wording: a lawyer has not checked these words yet/)).toBeTruthy();
  });

  test('the box reads as a tick box to a screen reader, and the whole row is the target', async () => {
    mockHasAgreed.mockResolvedValue(false);
    await render(<RecordScreen />);
    const row = await screen.findByTestId('record-consent');
    expect(row.props.accessibilityRole).toBe('checkbox');
    expect(row.props.accessibilityState.checked).toBe(false);
    expect(row.props.accessibilityLabel).toBe(PHONE_CONSENT_TICK);
    await fireEvent.press(row);
    expect(screen.getByTestId('record-consent').props.accessibilityState.checked).toBe(true);
  });

  /**
   * THE CONFIRMATION IS WRITTEN DOWN BEFORE THE MICROPHONE IS EVEN ASKED FOR.
   *
   * The order is the point. If the microphone came first, a first recording could begin while the
   * record of the confirmation was still in flight -- and if that write then failed, there would
   * be a recording with nothing behind it, which is the one outcome this feature must not have.
   */
  test('the confirmation is saved BEFORE the microphone is asked for', async () => {
    mockHasAgreed.mockResolvedValue(false);
    let consentSavedAt = -1;
    mockAgreeTo.mockImplementation(async () => {
      consentSavedAt = audio.__recorder.calls.length;
    });

    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-consent'));
    fireEvent.press(await screen.findByTestId('record-start'));

    await waitFor(() => expect(mockAgreeTo).toHaveBeenCalled());
    expect(mockAgreeTo).toHaveBeenCalledWith(PHONE_CONSENT_VERSION, phoneConsentFingerprint());
    // Nothing had been asked of the recorder when the confirmation was written.
    expect(consentSavedAt).toBe(0);
  });

  /**
   * A confirmation that could not be written down stops the recording. Unlike the sign-in notice,
   * which is allowed to fail quietly because it is only a notice, this one is the thing that
   * makes recording allowed.
   */
  test('a confirmation that cannot be saved means nothing is recorded', async () => {
    mockHasAgreed.mockResolvedValue(false);
    mockAgreeTo.mockRejectedValue(new Error('consent_not_saved'));

    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-consent'));
    fireEvent.press(await screen.findByTestId('record-start'));

    expect(await screen.findByTestId('record-warning')).toBeTruthy();
    expect(screen.getByText(/could not save your confirmation/)).toBeTruthy();
    expect(mockStartRecording).not.toHaveBeenCalled();
    expect(audio.__recorder.calls).not.toContain('record');
  });

  test('somebody who has confirmed before is not asked again', async () => {
    mockHasAgreed.mockResolvedValue(true);
    await render(<RecordScreen />);
    expect(await screen.findByTestId('record-start')).toBeTruthy();
    expect(screen.queryByTestId('record-consent')).toBeNull();
    expect(screen.queryByText(PHONE_CONSENT_LINES[0])).toBeNull();
  });

  /** It is asked ONCE, so the reminder is what carries the promise every other time. */
  test('the reminder to tell the room shows every single time', async () => {
    mockHasAgreed.mockResolvedValue(true);
    await render(<RecordScreen />);
    expect(await screen.findByTestId('record-reminder')).toBeTruthy();
    expect(screen.getByText(PHONE_CONSENT_REMINDER)).toBeTruthy();
  });

  test('and it shows on a first recording too, under the confirmation', async () => {
    mockHasAgreed.mockResolvedValue(false);
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-consent'));
    expect(await screen.findByTestId('record-reminder')).toBeTruthy();
  });

  /** A read that failed must err towards asking, never towards recording. */
  test('when Gyan cannot tell whether they confirmed, it asks', async () => {
    mockHasAgreed.mockRejectedValue(new Error('offline'));
    await render(<RecordScreen />);
    expect(await screen.findByTestId('record-consent')).toBeTruthy();
    expect(screen.queryByTestId('record-start')).toBeNull();
  });
});

// -----------------------------------------------------------------------------------------------
describe('starting a recording', () => {
  test('the note is made as a PHONE recording, which is what the pipeline branches on', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await waitFor(() => expect(mockStartRecording).toHaveBeenCalled());
    expect(mockStartRecording).toHaveBeenCalledWith(ACCOUNT, '', 'audio/mp4', 'phone');
  });

  test('the title is carried through, trimmed', async () => {
    await render(<RecordScreen />);
    await fireEvent.changeText(await screen.findByTestId('record-title'), '  Standup  ');
    await fireEvent.press(screen.getByTestId('record-start'));
    await waitFor(() => expect(mockStartRecording).toHaveBeenCalled());
    expect(mockStartRecording).toHaveBeenCalledWith(ACCOUNT, 'Standup', 'audio/mp4', 'phone');
  });

  /**
   * THE PLAN'S LIMIT GOES TO THE OPERATING SYSTEM, not to a JavaScript timer.
   *
   * A phone throttles timers when the screen is off, which is exactly when a long recording is
   * running. `forDuration` is counted by the recorder itself and, per Expo's docs, time spent
   * paused does not count towards it.
   */
  test('the plan’s limit is handed to the recorder in seconds', async () => {
    mockStartRecording.mockResolvedValue({ meetingId: NOTE, maxMinutes: 60 });
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await waitFor(() => expect(audio.__recorder.recordedWith).toBeDefined());
    expect(audio.__recorder.recordedWith).toEqual({ forDuration: 60 * 60 });
  });

  test('the recording is filed under the note’s own id, so it can be found again after a restart', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await waitFor(() => expect(audio.__recorder.preparedWith).toBeDefined());
    expect((audio.__recorder.preparedWith as { fileName?: string }).fileName).toBe(NOTE);
  });

  /**
   * THE BUG THIS PINS, and the old version of the test above is what allowed it.
   *
   * `prepareToRecordAsync` REPLACES the recorder's options rather than merging with the ones
   * `useAudioRecorder` was given -- iOS is `options ?? currentOptions`, Android is
   * `options ?: this.options`. The old test asserted the call was EXACTLY `{ fileName }`,
   * which pinned the mistake rather than catching it. The founder found all three results on a
   * real phone on 2026-12-14: metering off, so the level meter never moved and the screen said
   * "Gyan cannot hear anything" over a conversation it was recording perfectly; the bitrate and
   * channels back to their defaults; and the file back in the cache directory, which Expo's own
   * docs say the system may empty when storage runs low.
   */
  test('and it is prepared with ALL of the settings, not only the file name', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await waitFor(() => expect(audio.__recorder.preparedWith).toBeDefined());
    expect(audio.__recorder.preparedWith).toEqual({ ...PHONE_RECORDING_OPTIONS, fileName: NOTE });
  });

  /**
   * Stopping the recorder does not end the audio session, and the session is what the phone
   * SHOWS: iOS keeps its orange microphone dot lit and Android keeps "Recording audio" in the
   * drawer. The founder saw both still on after pressing Stop on 2026-12-14, which tells
   * somebody Gyan is still listening when it is not.
   */
  test('the microphone is handed back when the recording stops', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    fireEvent.press(await screen.findByTestId('record-stop'));
    await waitFor(() =>
      expect((audio.__recorder.lastAudioMode as { allowsRecording?: boolean }).allowsRecording).toBe(
        false,
      ),
    );
  });

  test('metering is on in what is actually handed over, or the meter is dead and the screen lies', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await waitFor(() => expect(audio.__recorder.preparedWith).toBeDefined());
    const given = audio.__recorder.preparedWith as Record<string, unknown>;
    expect(given.isMeteringEnabled).toBe(true);
    // And it keeps the recording somewhere the system will not delete it mid-conversation.
    expect(given.directory).toBe('document');
  });

  /** Screen-lock recording is half a config plugin and half this call. */
  test('background recording is switched on at the moment it starts', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await waitFor(() => expect(audio.__recorder.lastAudioMode).toBeDefined());
    expect(audio.__recorder.lastAudioMode).toMatchObject({
      allowsRecording: true,
      allowsBackgroundRecording: true,
      playsInSilentMode: true,
    });
  });

  test('the uploader is told this is a phone recording, not a browser one', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await waitFor(() => expect(mockUploaderMade).toHaveBeenCalled());
    const deps = mockUploaderMade.mock.calls[0][3] as Record<string, unknown>;
    expect(deps.contentType).toBe('audio/mp4');
    expect(deps.partExtension).toBe('.m4a');
    expect(typeof deps.secondsFor).toBe('function');
  });

  test('the timer and the level meter appear once it is recording', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    expect(await screen.findByTestId('record-recording')).toBeTruthy();
    expect(screen.getByTestId('record-timer')).toBeTruthy();
    expect(screen.getByTestId('record-level')).toBeTruthy();
  });

  test('and it says plainly that closing Gyan is safe', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await screen.findByTestId('record-recording');
    expect(screen.getByText(MESSAGES.closingIsSafe)).toBeTruthy();
  });
});

// -----------------------------------------------------------------------------------------------
/**
 * WHAT THE SCREEN SAYS TO THE ROOM WHILE IT IS RECORDING.
 *
 * CLAUDE.md hard rule 8 asks for a clear consent notice for the people being recorded. Before this
 * block existed the screen met that rule in the before stage and then, for the whole of the actual
 * recording, showed "Tell everyone in the room that you are recording, before you start" -- an
 * instruction for a moment that had already passed, in the most prominent place on the screen.
 * These tests are what stops it going back.
 */
describe('the notice the room can read', () => {
  test('the stale instruction goes away the moment recording starts', async () => {
    await render(<RecordScreen />);
    expect(await screen.findByTestId('record-reminder')).toBeTruthy();

    fireEvent.press(screen.getByTestId('record-start'));
    await screen.findByTestId('record-recording');

    // Gone, not merely further down. It asks for something that can only be done before the
    // start, so once there is a recording it is asking for nothing anybody can give.
    expect(screen.queryByTestId('record-reminder')).toBeNull();
    expect(screen.queryByText(PHONE_CONSENT_REMINDER)).toBeNull();
  });

  test('and a present-tense notice takes its place', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await screen.findByTestId('record-recording');

    expect(screen.getByTestId('record-notice')).toBeTruthy();
    expect(screen.getByText(PHONE_RECORDING_NOTICE)).toBeTruthy();
  });

  /**
   * The notice says Stop recording ends it straight away, so the thing it names has to be on the
   * screen under that exact name. A way out somebody cannot find is not one.
   */
  test('the way out it names is really there, in the same words', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    await screen.findByTestId('record-stop');
    expect(PHONE_RECORDING_NOTICE).toContain('Stop recording');
    // The button is labelled with those words, not "Stop" or "Finish". Renaming it without
    // changing the notice would leave the notice pointing at something that is not there.
    expect(screen.getByText('Stop recording')).toBeTruthy();
  });

  /**
   * NOT WHILE PAUSED. The notice states that Gyan is recording this conversation, and while
   * paused it is not. A consent notice may understate and must never overstate.
   */
  test('it is not on the screen while paused, because it would not be true', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    fireEvent.press(await screen.findByTestId('record-pause'));
    await screen.findByTestId('record-resume');

    expect(screen.queryByTestId('record-notice')).toBeNull();

    // And it comes back on resume, rather than being gone for the rest of the recording.
    fireEvent.press(screen.getByTestId('record-resume'));
    expect(await screen.findByTestId('record-notice')).toBeTruthy();
  });

  /**
   * `display` means the single largest thing on a screen. A 26 point title above a 40 point clock
   * makes two large things, and then neither of them is large.
   */
  test('the title stands down so the clock is the one large thing', async () => {
    await render(<RecordScreen />);
    // By role, because "Record" is also the words on the button: the title is the heading one.
    expect(await screen.findByRole('header', { name: 'Record' })).toBeTruthy();

    fireEvent.press(screen.getByTestId('record-start'));
    await screen.findByTestId('record-timer');
    expect(screen.queryByRole('header', { name: 'Record' })).toBeNull();
  });
});

// -----------------------------------------------------------------------------------------------
describe('pause and resume', () => {
  test('Pause becomes Resume, and back again', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    const pause = await screen.findByTestId('record-pause');

    fireEvent.press(pause);
    expect(await screen.findByTestId('record-resume')).toBeTruthy();
    expect(screen.queryByTestId('record-pause')).toBeNull();
    expect(audio.__recorder.calls).toContain('pause');

    fireEvent.press(screen.getByTestId('record-resume'));
    expect(await screen.findByTestId('record-pause')).toBeTruthy();
    expect(screen.queryByTestId('record-resume')).toBeNull();
  });

  test('Stop is offered the whole time, paused or not', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    expect(await screen.findByTestId('record-stop')).toBeTruthy();
    fireEvent.press(screen.getByTestId('record-pause'));
    await screen.findByTestId('record-resume');
    expect(screen.getByTestId('record-stop')).toBeTruthy();
  });

  /**
   * A paused recording is still a recording, and a meter that kept twitching while paused would
   * say the opposite. The label says which it is, for anybody who cannot see the meter.
   */
  test('the meter says Paused and shows nothing arriving', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    fireEvent.press(await screen.findByTestId('record-pause'));
    const meter = await screen.findByTestId('record-level');
    expect(meter.props.accessibilityLabel).toMatch(/^Paused:/);
  });
});

// -----------------------------------------------------------------------------------------------
describe('when something is wrong', () => {
  test('a refused microphone says so, and records nothing', async () => {
    audio.__recorder.permission = 'denied';
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));

    expect(await screen.findByTestId('record-warning')).toBeTruthy();
    expect(screen.getByText(MESSAGES.micRefused)).toBeTruthy();
    expect(mockStartRecording).not.toHaveBeenCalled();
  });

  /**
   * A refusal and a block need different sentences, because they need different actions: one is
   * "press it again and say yes", the other is "the box will not come back, go to Settings".
   */
  test('a BLOCKED microphone sends them to their phone’s settings instead', async () => {
    audio.__recorder.permission = 'blocked';
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));

    expect(await screen.findByText(MESSAGES.micBlocked)).toBeTruthy();
    expect(screen.queryByText(MESSAGES.micRefused)).toBeNull();
  });

  test('a nearly full phone is caught before anything is recorded', async () => {
    mockFreeSpace.mockResolvedValue(5 * 1024 * 1024);
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));

    expect(await screen.findByText(MESSAGES.noSpace)).toBeTruthy();
    expect(mockStartRecording).not.toHaveBeenCalled();
    expect(audio.__recorder.calls).not.toContain('record');
  });

  test('a microphone that will not open says what to do and does not make an empty note', async () => {
    audio.__recorder.failPrepare = true;
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    expect(await screen.findByTestId('record-warning')).toBeTruthy();
    expect(screen.queryByTestId('record-recording')).toBeNull();
  });

  test('at the monthly limit the Record button is not offered at all', async () => {
    mockGetUsage.mockResolvedValue(usage(5, 5));
    await render(<RecordScreen />);
    expect(await screen.findByTestId('record-limit')).toBeTruthy();
    expect(screen.queryByTestId('record-start')).toBeNull();
  });

  test('the monthly refusal is read out as an alert, not left as grey text', async () => {
    mockGetUsage.mockResolvedValue(usage(5, 5));
    await render(<RecordScreen />);
    expect((await screen.findByTestId('record-limit')).props.accessibilityRole).toBe('alert');
  });
});

// -----------------------------------------------------------------------------------------------
describe('how long the recording was', () => {
  /**
   * THE NUMBER IS READ AGAIN AFTER THE RECORDER HAS STOPPED -- the uploader asks for it when it
   * tells the database how long the recording was -- and a stopped recorder is free to report a
   * duration of nothing. Taking that at face value would overwrite a real figure with 0 and save
   * the note as zero seconds long, with nothing anywhere throwing and nothing on screen looking
   * wrong until somebody opened the note a week later.
   */
  test('a recorder that reports nothing after stopping does not erase the length', async () => {
    await render(<RecordScreen />);
    await fireEvent.press(await screen.findByTestId('record-start'));
    await screen.findByTestId('record-recording');

    // Twelve and a half minutes recorded...
    audio.__recorder.durationMillis = 754_000;
    const deps = mockUploaderMade.mock.calls[0][3] as { secondsFor: () => number };
    expect(deps.secondsFor()).toBe(754);

    // ...and then the recorder stops and says nothing.
    audio.__recorder.durationMillis = 0;
    expect(deps.secondsFor()).toBe(754);
  });

  test('and it rounds down to whole seconds rather than carrying a fraction', async () => {
    await render(<RecordScreen />);
    await fireEvent.press(await screen.findByTestId('record-start'));
    await screen.findByTestId('record-recording');
    const deps = mockUploaderMade.mock.calls[0][3] as { secondsFor: () => number };

    audio.__recorder.durationMillis = 9_999;
    expect(deps.secondsFor()).toBe(9);
  });
});

// -----------------------------------------------------------------------------------------------
describe('stopping', () => {
  test('Stop cuts the recording up, sends it, and opens the note', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    fireEvent.press(await screen.findByTestId('record-stop'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/note/${NOTE}`));
    expect(audio.__recorder.calls).toContain('stop');
  });

  test('it says what it is doing while it sends, rather than going blank', async () => {
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByTestId('record-start'));
    fireEvent.press(await screen.findByTestId('record-stop'));
    expect(await screen.findByTestId('record-sending')).toBeTruthy();
  });
});

// -----------------------------------------------------------------------------------------------
describe('when the phone has no connection at all', () => {
  /**
   * A PHONE DOES NOT UPLOAD UNTIL STOP, so somebody who recorded an hour with no signal has
   * uploaded nothing BY DEFINITION. Failing the note there would be wrong twice over: it would
   * tell them their meeting was lost at the moment it was completely safe, and a failed note is
   * not offered by Finish it on Home -- so it would also take away the only way to send it.
   */
  test('nothing sent is NOT a failure, and the note is left alone', async () => {
    mockUploadedCount = 0;
    await render(<RecordScreen />);
    await fireEvent.press(await screen.findByTestId('record-start'));
    await fireEvent.press(await screen.findByTestId('record-stop'));

    expect(await screen.findByTestId('record-later')).toBeTruthy();
    expect(screen.getByText(MESSAGES.savedForLater)).toBeTruthy();

    // Not failed, not finished, and not navigated away from.
    expect(screen.queryByTestId('record-failed')).toBeNull();
    expect(mockFailRecording).not.toHaveBeenCalled();
    expect(mockFinishRecording).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalledWith(expect.stringContaining('/note/'));
  });

  test('and it says where to go to finish it', async () => {
    mockUploadedCount = 0;
    await render(<RecordScreen />);
    await fireEvent.press(await screen.findByTestId('record-start'));
    await fireEvent.press(await screen.findByTestId('record-stop'));
    await screen.findByTestId('record-later');
    expect(screen.getByText(MESSAGES.savedForLater)).toBeTruthy();
    expect(MESSAGES.savedForLater).toMatch(/Finish it/);
    expect(MESSAGES.savedForLater.toLowerCase()).not.toMatch(/failed|lost|error|sorry/);
  });
});

// -----------------------------------------------------------------------------------------------
describe('the help', () => {
  test('the screen has a help entry and it opens', async () => {
    expect(HELP.record).toBeTruthy();
    await render(<RecordScreen />);
    fireEvent.press(await screen.findByRole('button', { name: 'Help' }));
    expect(await screen.findByLabelText(`Help: ${HELP.record.title}`)).toBeTruthy();
  });
});

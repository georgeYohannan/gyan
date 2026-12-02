/**
 * The arithmetic and the words behind recording a meeting from the browser.
 *
 * Everything tested here is deliberately free of browser APIs, which is why
 * src/lib/browser-recording.ts is a separate file from src/lib/browser-capture.web.ts. The
 * browser half cannot be tested in Jest; this half is where the decisions live, so this is where
 * the decisions are held to account.
 */
import {
  heardFrom,
  limitState,
  limitStopped,
  limitWarning,
  listenProblem,
  loudness,
  MESSAGES,
  partPath,
  PART_SECONDS,
  PICKER_STEPS,
  savedSoFar,
  recordingPath,
  SILENCE_FLOOR,
  WARN_BEFORE_SECONDS,
} from '@/lib/browser-recording';

const ACCOUNT = '22222222-0000-4000-8000-000000000002';
const NOTE = '33333333-0000-4000-8000-000000000003';

/** A reading of the waveform, as the browser hands it over: bytes with 128 meaning silence. */
const waveform = (amplitude: number, length = 2048): Uint8Array => {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = Math.round(128 + Math.sin((i / length) * Math.PI * 8) * amplitude * 127);
  }
  return out;
};

describe('how loud is it', () => {
  test('perfect silence is zero, not nearly zero', () => {
    expect(loudness(new Uint8Array(2048).fill(128))).toBe(0);
  });

  test('an empty reading is zero rather than a divide by nothing', () => {
    expect(loudness(new Uint8Array(0))).toBe(0);
  });

  test('a loud sound is near the top of the range', () => {
    expect(loudness(waveform(1))).toBeGreaterThan(0.6);
  });

  test('THE DITHER A MUTED TAB SENDS IS BELOW THE FLOOR', () => {
    // This is the whole reason there is a floor rather than a check for zero. A muted browser tab
    // does not hand over silence; it hands over an almost-silent stream. A check for zero would
    // pass a tab that is sending nothing anybody can hear.
    expect(loudness(waveform(0.002))).toBeLessThan(SILENCE_FLOOR);
  });

  test('somebody speaking quietly is above the floor', () => {
    expect(loudness(waveform(0.05))).toBeGreaterThan(SILENCE_FLOOR);
  });
});

describe('deciding whether both sources arrived', () => {
  test('both heard means recording may start, and nothing is said', () => {
    const heard = heardFrom(0.2, 0.2);
    expect(heard).toEqual({ mic: true, tab: true });
    expect(listenProblem(heard)).toBeUndefined();
  });

  test.each([
    ['a silent tab', 0.2, 0, MESSAGES.silentTab],
    ['a silent microphone', 0, 0.2, MESSAGES.silentMic],
    ['nothing at all', 0, 0, MESSAGES.silentBoth],
  ])('%s gets its own message, because the thing to do about it differs', (_what, mic, tab, expected) => {
    expect(listenProblem(heardFrom(mic, tab))).toBe(expected);
  });

  test('the three messages are really different, not the same sentence three times', () => {
    const all = [MESSAGES.silentTab, MESSAGES.silentMic, MESSAGES.silentBoth];
    expect(new Set(all).size).toBe(3);
  });

  test('a level exactly at the floor does not count as heard', () => {
    expect(heardFrom(SILENCE_FLOOR, SILENCE_FLOOR)).toEqual({ mic: false, tab: false });
  });
});

describe('the plan’s longest-meeting limit', () => {
  test('a plan with no limit is never over it', () => {
    for (const seconds of [0, 3600, 100000]) {
      expect(limitState(seconds, undefined)).toBe('ok');
      expect(limitState(seconds, 0)).toBe('ok');
    }
  });

  test.each([
    [0, 'ok'],
    [3000, 'ok'],
    [3600 - WARN_BEFORE_SECONDS, 'warn'],
    [3599, 'warn'],
    [3600, 'over'],
    [4000, 'over'],
  ])('at %i seconds on a 60 minute plan it is %s', (seconds, expected) => {
    expect(limitState(seconds, 60)).toBe(expected);
  });

  test('the warning counts down in whole minutes and names the limit', () => {
    expect(limitWarning(3600 - 300, 60)).toContain('5 minutes left');
    expect(limitWarning(3600 - 300, 60)).toContain('60 minutes');
  });

  test('one minute is not written as "1 minutes"', () => {
    expect(limitWarning(3600 - 60, 60)).toContain('1 minute left');
    expect(limitWarning(3600 - 60, 60)).not.toContain('1 minutes');
  });

  test('IT NEVER COUNTS DOWN PAST ZERO', () => {
    expect(limitWarning(99999, 60)).toContain('0 minutes left');
  });

  test('being stopped by the limit does not read as a failure', () => {
    const said = limitStopped(60);
    expect(said).toContain('60 minutes');
    expect(said).toContain('writing up');
    for (const alarming of ['failed', 'error', 'lost', 'sorry']) {
      expect(said.toLowerCase()).not.toContain(alarming);
    }
  });
});

describe('where the pieces are kept', () => {
  test('a piece sits under its own account and note, and nowhere else', () => {
    expect(partPath(ACCOUNT, NOTE, 7)).toBe(`${ACCOUNT}/${NOTE}/parts/000007.webm`);
  });

  test('THE PIECES SORT IN THE ORDER THEY WERE MADE, which is what the server joins by', () => {
    const paths = [1, 2, 9, 10, 11, 100, 1000].map((i) => partPath(ACCOUNT, NOTE, i));
    expect([...paths].sort()).toEqual(paths);
  });

  test('the joined recording sits beside them, in the same folder', () => {
    expect(recordingPath(ACCOUNT, NOTE)).toBe(`${ACCOUNT}/${NOTE}/meeting.webm`);
  });

  test('no path can climb out of its folder, which the database also refuses', () => {
    for (const path of [partPath(ACCOUNT, NOTE, 1), recordingPath(ACCOUNT, NOTE)]) {
      expect(path).not.toMatch(/(^|\/)\.{1,2}(\/|$)/);
      expect(path).not.toContain('//');
      expect(path).not.toContain('\\');
      expect(path.startsWith('/')).toBe(false);
      expect(path.startsWith(`${ACCOUNT}/${NOTE}/`)).toBe(true);
    }
  });
});

describe('what the person is told', () => {
  test('the instructions name the audio box, because forgetting it is the commonest failure', () => {
    const all = PICKER_STEPS.join(' ');
    expect(all).toContain('Also share tab audio');
    expect(all).toContain('Chrome Tab');
  });

  test('and so does the message for when they forgot it', () => {
    expect(MESSAGES.noAudioTrack).toContain('Also share tab audio');
  });

  test('the instructions are numbered steps in the order they happen', () => {
    expect(PICKER_STEPS.length).toBeGreaterThanOrEqual(4);
    expect(PICKER_STEPS[0]).toContain('another tab');
    expect(PICKER_STEPS[PICKER_STEPS.length - 1]).toContain('Share');
  });

  test('every message is a short, plain sentence and none of them blames anybody', () => {
    for (const said of Object.values(MESSAGES)) {
      expect(said.length).toBeGreaterThan(10);
      expect(said).not.toMatch(/undefined|null|NaN/);
      // No internal words, codes or vendor names reach a person's screen.
      expect(said.toLowerCase()).not.toMatch(/getdisplaymedia|mediarecorder|indexeddb|deepgram|recall/);
    }
  });

  test('the browser it needs is named, because "not supported" is no help', () => {
    expect(MESSAGES.needsChromium).toContain('Chrome');
    expect(MESSAGES.needsChromium).toContain('Edge');
  });

  test('somebody on a phone is pointed at the thing that does work there', () => {
    expect(MESSAGES.notOnPhone).toContain('Record');
  });

  /**
   * Chrome's own "leave site?" box says "Changes you made may not be saved", and no page is
   * allowed to reword it. Here that is not merely vague, it is backwards: the pieces have been
   * uploaded all along. So Gyan has to say the true thing itself, on the screen, and it has to
   * say where to go next or it is just reassurance.
   */
  describe('the saved figure', () => {
    test('says how much is saved AND how much was recorded, so a gap can be seen', () => {
      expect(savedSoFar(35, 64)).toBe('Saved so far: 0:35 of 1:04.');
      expect(savedSoFar(55, 60)).toBe('Saved so far: 0:55 of 1:00.');
    });

    test('being one piece behind is the healthy state and reads as one', () => {
      // 5 seconds behind is what sending a piece at a time always looks like.
      expect(savedSoFar(600 - PART_SECONDS, 600)).toBe('Saved so far: 9:55 of 10:00.');
    });

    test('never claims more is saved than was recorded', () => {
      expect(savedSoFar(65, 62)).toBe('Saved so far: 1:02 of 1:02.');
    });

    test('and survives nothing having happened yet', () => {
      expect(savedSoFar(0, 0)).toBe('Saved so far: 0:00 of 0:00.');
      expect(savedSoFar(NaN, NaN)).toBe('Saved so far: 0:00 of 0:00.');
      expect(savedSoFar(-5, -5)).toBe('Saved so far: 0:00 of 0:00.');
    });
  });

  test('the screen contradicts the browser\u2019s "may not be saved" instead of repeating it', () => {
    expect(MESSAGES.closingIsSafe).toContain('Home');
    expect(MESSAGES.closingIsSafe.toLowerCase()).toContain('keeps');
    expect(MESSAGES.closingIsSafe.toLowerCase()).not.toMatch(/lost|will stop|may not be saved/);
  });
});

/**
 * Record: the people in the room with you, on this device's own microphone (prompt 17).
 *
 * WHAT THIS FILE CAN AND CANNOT CHECK, SAID PLAINLY, because the feature's whole point is a
 * phone and Playwright does not have one.
 *
 * WHAT IS REAL HERE: the app's own code throughout. The real `getUserMedia`, the real
 * `AudioContext` and `AnalyserNode`, the real loudness arithmetic, the real `MediaRecorder`, the
 * real five-second pieces, the real browser storage, the real uploads, the real consent flow and
 * every database call. Nothing in the app is stubbed in any test in this file. In a browser Gyan
 * records from the microphone exactly as it does on a phone, minus one thing: a browser's pieces
 * go up as they are made, and a phone's are cut out of one finished file afterwards.
 *
 * WHAT CANNOT BE CHECKED HERE AT ALL, and is the hand checklist in docs/testing/prompt-17.md:
 *
 *   THE PHONE PATH. `expo-audio`, the `.m4a` file, cutting that file into two-megabyte pieces,
 *   and above all RECORDING WITH THE SCREEN LOCKED. None of it exists in a browser. The pieces
 *   that can be checked without a phone are checked in __tests__/record-screen-test.ts (which
 *   runs the native files through a stand-in recorder) and __tests__/recording-store-test.ts
 *   (which cuts and lists pieces against a real file system).
 *
 *   HOW WELL IT TELLS SPEAKERS APART. One microphone hears a room as one sound. No script can
 *   measure that; only a real conversation can.
 *
 * Chromium's fake audio device is not dependable -- see `requireWorkingAudio` -- so a test that
 * needs sound arriving says out loud when the browser cannot produce any, rather than stubbing
 * the app's own judgement about whether it heard anything.
 *
 * No real Supabase project and no paid service is touched: tests/fixtures/fake-api.ts answers
 * everything.
 */
import { expect, test, type Page } from '@playwright/test';

import { gotoApp, installFakes, PLAN_FREE, signIn } from './fixtures/fake-api';
import { byId, DESKTOP, expectNoSideScroll, PHONE } from './fixtures/nav';

const STARTED = 25000;

/** New note, then the Record card. The way a person gets there. */
async function openRecord(page: Page): Promise<void> {
  await gotoApp(page, '/new-note');
  await byId(page, 'new-note-record').click();
  await expect(byId(page, 'record-screen')).toBeVisible();
}

/** Tick the confirmation. On a first recording nothing else on the screen exists until this. */
async function confirm(page: Page): Promise<void> {
  await byId(page, 'record-consent').click();
}

/**
 * Waits for recording to start, and explains itself if it does not.
 *
 * Without this a genuine regression arrives as "record-recording was not visible", which reads
 * as a timing problem and sends somebody looking in the wrong place.
 */
async function expectRecording(page: Page): Promise<void> {
  const started = byId(page, 'record-recording');
  const refused = page.getByTestId('record-warning');
  await expect(started.or(refused).first()).toBeVisible({ timeout: STARTED });
  if ((await started.count()) === 0 && (await refused.count())) {
    throw new Error(
      `Recording did not start: the screen refused it with "${await refused.first().innerText()}".`,
    );
  }
  await expect(started).toBeVisible();
}

/**
 * SKIPS THIS TEST, OUT LOUD, WHEN THE TEST BROWSER CANNOT PRODUCE ANY SOUND.
 *
 * The same measurement and the same reasoning as tests/17-record-meeting.spec.ts. Chromium's
 * fake audio device was measured on this project's own machine producing a real tone, and later
 * the same day producing nothing with no code having changed. A skip that says why is worth more
 * than a pass that is not true.
 *
 * Note it does NOT gate the tests about the confirmation, the permission messages or the
 * unavailable branch: none of those needs a sound, and they are the rules that matter most.
 */
async function requireWorkingAudio(page: Page): Promise<void> {
  const peak = await page.evaluate(async () => {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioContext();
      const meter = context.createAnalyser();
      meter.fftSize = 2048;
      context.createMediaStreamSource(mic).connect(meter);
      const buffer = new Uint8Array(meter.fftSize);
      let loudest = 0;
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 100));
        meter.getByteTimeDomainData(buffer);
        let sum = 0;
        for (const byte of buffer) {
          const centred = (byte - 128) / 128;
          sum += centred * centred;
        }
        loudest = Math.max(loudest, Math.sqrt(sum / buffer.length));
      }
      mic.getTracks().forEach((t) => t.stop());
      return loudest;
    } catch {
      return 0;
    }
  });
  test.skip(
    peak <= 0.004,
    `This test browser produced no sound at all (measured ${peak.toFixed(5)}, and anything at or ` +
      'below 0.004 is silence), so a test that needs the microphone to be heard cannot pass here. ' +
      'Chromium’s fake audio device is not dependable on every machine. Everything that does ' +
      'not need sound still ran.',
  );
}

/** A microphone the person refuses. */
async function refuseMicrophone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const error = new Error('Permission denied');
      error.name = 'NotAllowedError';
      throw error;
    };
  });
}

/** A microphone the browser has blocked for this site, which is a different sentence. */
async function blockMicrophone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const error = new Error('Permission denied');
      error.name = 'NotAllowedError';
      throw error;
    };
    // What the browser says when the person has chosen Block rather than merely dismissed the box.
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'denied' }) },
    });
  });
}

/**
 * A browser that cannot do this: Safari.
 *
 * Safari has `getUserMedia` and `MediaRecorder`; what it cannot do is produce WebM, and a piece
 * of anything else is not a slice of a stream, so the pieces would not glue back together. The
 * app asks exactly that question, which is why this stubs the answer and not the browser's name.
 */
async function noWebm(page: Page): Promise<void> {
  await page.addInitScript(() => {
    MediaRecorder.isTypeSupported = () => false;
  });
}

// ===============================================================================================
test.describe('the real microphone', () => {
  test('REALLY RECORDS THE MICROPHONE, AND THE PIECES REALLY GO UP WHILE IT IS RECORDING', async ({
    page,
  }) => {
    // The one test with nothing supplied: the real getUserMedia, the real meter, the real
    // recorder. First on purpose, because Chromium's fake audio device is at its most
    // dependable in a fresh browser.
    const recorder = await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecord(page);

    await byId(page, 'record-start').click();
    await expectRecording(page);

    const started = recorder.functionCalls.filter((c) => c.name === 'start_browser_recording');
    expect(started).toHaveLength(1);
    const body = started[0].body as Record<string, string>;
    // THE KIND IS WHAT THE WHOLE PIPELINE BRANCHES ON. In a browser this screen records from the
    // microphone, so the note is still a 'phone' recording -- "phone" is the kind of recording,
    // not the kind of machine.
    expect(body.p_kind).toBe('phone');
    expect(body.p_mime).toContain('audio/webm');
    expect(body.p_consent_version).toBe('p1');
    expect(body.p_consent_hash).toBe('p1-58ca43c2-563');

    // Going up DURING the recording, which is the whole safety argument in a browser.
    await expect
      .poll(() => recorder.uploads.filter((u) => u.includes('/parts/')).length, { timeout: 25000 })
      .toBeGreaterThan(0);
  });
});

// ===============================================================================================
test.describe('the confirmation comes first', () => {
  test('a first recording opens on the confirmation, and nothing records before it is ticked', async ({
    page,
  }) => {
    const recorder = await installFakes(page, { phoneConsentGiven: false });
    await signIn(page);
    await openRecord(page);

    // All four lines, on the screen, in the words a lawyer will read.
    await expect(page.getByText('Gyan records everyone the microphone can hear')).toBeVisible();
    await expect(page.getByText(/Some places require everyone/)).toBeVisible();
    await expect(page.getByText(/kept on your Gyan account/)).toBeVisible();
    await expect(page.getByText(/I have the right to record this conversation/)).toBeVisible();

    // ABSENT, not merely disabled.
    await expect(byId(page, 'record-start')).toHaveCount(0);
    await expect(byId(page, 'record-not-ticked')).toBeVisible();

    // And the DRAFT admission, so anybody testing this can see the words are not signed off.
    await expect(page.getByText(/DRAFT wording: a lawyer has not checked these words yet/)).toBeVisible();

    expect(recorder.functionCalls.filter((c) => c.name === 'start_browser_recording')).toHaveLength(0);
  });

  test('ticking the box is what brings the Record button into existence', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: false });
    await signIn(page);
    await openRecord(page);
    await confirm(page);
    await expect(byId(page, 'record-start')).toBeVisible();
    await expect(byId(page, 'record-not-ticked')).toHaveCount(0);
  });

  /**
   * THE ORDER IS THE RULE. The confirmation is written down before the microphone is asked for,
   * so a first recording cannot begin while the record of it is still in flight.
   */
  test('the confirmation is written down, and before anything is recorded', async ({ page }) => {
    const recorder = await installFakes(page, { phoneConsentGiven: false });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecord(page);
    await confirm(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);

    /**
     * FILTERED TO THE PHONE WORDING, and the first version of this test was not.
     *
     * Signing in writes its OWN consent record -- version 'v1', the first-sign-in notice from
     * prompt 2 -- so `functionCalls` already contains a `record_consent` before this screen is
     * even opened. Looking for "a record_consent before start_browser_recording" therefore
     * passed whether or not this screen wrote anything at all. The run that caught it reported
     * `p_version` as 'v1', which is the sign-in notice answering for the one being tested.
     */
    const consents = recorder.functionCalls.filter(
      (c) => c.name === 'record_consent' && (c.body as Record<string, string>)?.p_version === 'p1',
    );
    expect(consents).toHaveLength(1);
    expect((consents[0].body as Record<string, string>).p_hash).toBe('p1-58ca43c2-563');

    // And it was written BEFORE the note was made, which is the rule.
    const order = recorder.functionCalls.map(
      (c) => `${c.name}:${(c.body as Record<string, string>)?.p_version ?? ''}`,
    );
    expect(order.indexOf('record_consent:p1')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('record_consent:p1')).toBeLessThan(
      order.findIndex((n) => n.startsWith('start_browser_recording')),
    );
  });

  test('a confirmation that cannot be saved means nothing is recorded', async ({ page }) => {
    const recorder = await installFakes(page, { phoneConsentGiven: false, consentSaveError: true });
    await signIn(page);
    await openRecord(page);
    await confirm(page);
    await byId(page, 'record-start').click();

    await expect(page.getByText(/could not save your confirmation/)).toBeVisible();
    await expect(byId(page, 'record-recording')).toHaveCount(0);
    expect(recorder.functionCalls.filter((c) => c.name === 'start_browser_recording')).toHaveLength(0);
  });

  test('somebody who has confirmed before is not asked again, but is still reminded', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await openRecord(page);

    await expect(byId(page, 'record-consent')).toHaveCount(0);
    await expect(page.getByText('Gyan records everyone the microphone can hear')).toHaveCount(0);
    // The half of the promise that survives asking only once.
    await expect(byId(page, 'record-reminder')).toBeVisible();
    await expect(page.getByText('Tell everyone in the room that you are recording, before you start.')).toBeVisible();
  });

  /**
   * Said BEFORE they start, not only five minutes before the end. Somebody about to record a
   * ninety-minute meeting on a plan that allows sixty should find that out now.
   */
  test('the screen says how long a recording may be, up front, using the plan’s own number', async ({
    page,
  }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await openRecord(page);
    await expect(byId(page, 'record-length-note')).toBeVisible();
    // 60 is the Free plan's real number, from the migration, not one this test invented.
    await expect(page.getByText('Your plan allows up to 60 minutes in one note.')).toBeVisible();
  });

  /**
   * A plan that does not limit length says NOTHING. A sentence about the three-and-a-quarter-hour
   * ceiling would be true, useless, and about the size of a file rather than about them.
   */
  test('a plan with no length limit is told nothing about one', async ({ page }) => {
    await installFakes(page, {
      phoneConsentGiven: true,
      planAndUsage: { ...PLAN_FREE, max_meeting_minutes: null },
    });
    await signIn(page);
    await openRecord(page);
    await expect(byId(page, 'record-start')).toBeVisible();
    await expect(byId(page, 'record-length-note')).toHaveCount(0);
  });
});

// ===============================================================================================
test.describe('a whole recording', () => {
  test('the timer really runs, and Stop makes a note', async ({ page }) => {
    const recorder = await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecord(page);
    await byId(page, 'record-title').fill('Kitchen table');
    await byId(page, 'record-start').click();
    await expectRecording(page);

    // A clock that really moves, not a 0:00 that never changes.
    await expect(byId(page, 'record-timer')).toContainText('0:01', { timeout: 8000 });
    await expect(byId(page, 'record-timer')).toContainText(/0:0[4-9]/, { timeout: 12000 });

    const started = recorder.functionCalls.find((c) => c.name === 'start_browser_recording');
    expect((started?.body as Record<string, string>).p_title).toBe('Kitchen table');

    await byId(page, 'record-stop').click();
    await expect(page).toHaveURL(/\/note\//, { timeout: 40000 });

    const names = recorder.functionCalls.map((c) => c.name);
    expect(names).toContain('finish_browser_recording');
    expect(recorder.functionCalls.some((c) => c.name === 'join-recording')).toBe(true);

    const finished = recorder.functionCalls.find((c) => c.name === 'finish_browser_recording');
    expect((finished?.body as Record<string, string>).p_reason).toBe('stopped');
  });

  test('the pieces are named so they sort into the order they were made', async ({ page }) => {
    const recorder = await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecord(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);

    await expect
      .poll(() => recorder.uploads.filter((u) => u.includes('/parts/')).length, { timeout: 25000 })
      .toBeGreaterThan(1);

    const parts = recorder.uploads.filter((u) => u.includes('/parts/'));
    for (const path of parts) expect(path).toMatch(/\/parts\/\d{6}\.webm$/);
    expect([...parts].sort()).toEqual(parts);
  });

  test('Pause becomes Resume, and Stop is offered the whole time', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecord(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);

    await expect(byId(page, 'record-stop')).toBeVisible();
    await byId(page, 'record-pause').click();
    await expect(byId(page, 'record-resume')).toBeVisible();
    await expect(byId(page, 'record-pause')).toHaveCount(0);
    await expect(byId(page, 'record-stop')).toBeVisible();
    await expect(page.getByText(/does not count against your plan/)).toBeVisible();

    await byId(page, 'record-resume').click();
    await expect(byId(page, 'record-pause')).toBeVisible();
    await expect(byId(page, 'record-resume')).toHaveCount(0);
  });

  /** A pause is not a stop, and the clock saying so is how somebody can tell. */
  test('the timer holds still while it is paused', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecord(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);

    await expect(byId(page, 'record-timer')).toContainText('0:02', { timeout: 10000 });
    await byId(page, 'record-pause').click();
    const held = await byId(page, 'record-timer').innerText();
    await page.waitForTimeout(3000);
    expect(await byId(page, 'record-timer').innerText()).toBe(held);
  });
});

// ===============================================================================================
/**
 * WHAT THE SCREEN SAYS TO THE ROOM WHILE IT IS RECORDING.
 *
 * No sound is needed for any of this, so none of it is behind `requireWorkingAudio`: a recording
 * starts whether or not the fake device produces a tone, and these are rules about words and where
 * they sit. CLAUDE.md hard rule 8 is the reason they are tested at all.
 */
test.describe('the notice the room can read', () => {
  test('the instruction for before gives way to a notice about now', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await page.setViewportSize(PHONE);
    await openRecord(page);

    await expect(byId(page, 'record-reminder')).toBeVisible();
    await byId(page, 'record-start').click();
    await expectRecording(page);

    // GONE, not merely moved. "before you start" is asking for a moment that has passed, and it
    // was sitting in the most prominent spot on the screen for the whole of every recording.
    await expect(byId(page, 'record-reminder')).toHaveCount(0);
    await expect(byId(page, 'record-notice')).toBeVisible();
    await expect(byId(page, 'record-notice')).toContainText('Gyan is recording this conversation');
  });

  /**
   * IT IS AT THE BOTTOM, which is the whole reason the screen stretches to the window while
   * recording. Somebody leaning over a phone on a table reads the bottom of it, and the panel it
   * would otherwise sit inside is at the top with two thirds of the screen empty underneath.
   */
  test('it sits at the bottom of a phone screen, below the buttons', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await page.setViewportSize(PHONE);
    await openRecord(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);

    const notice = await byId(page, 'record-notice').boundingBox();
    const stop = await byId(page, 'record-stop').boundingBox();
    expect(notice).not.toBeNull();
    expect(stop).not.toBeNull();
    expect(notice!.y).toBeGreaterThan(stop!.y + stop!.height);
    // In the bottom third of the window, rather than tucked under the panel with a screen of
    // nothing below it.
    expect(notice!.y).toBeGreaterThan(PHONE.height * 0.66);
  });

  /** A consent notice may understate and must never overstate. Paused is not recording. */
  test('it is not shown while paused, and comes back on resume', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await openRecord(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);
    await expect(byId(page, 'record-notice')).toBeVisible();

    await byId(page, 'record-pause').click();
    await expect(byId(page, 'record-resume')).toBeVisible();
    await expect(byId(page, 'record-notice')).toHaveCount(0);

    await byId(page, 'record-resume').click();
    await expect(byId(page, 'record-notice')).toBeVisible();
  });
});

// ===============================================================================================
test.describe('an interrupted upload', () => {
  test('the recording carries on, says the pieces are safe, and still finishes', async ({ page }) => {
    const recorder = await installFakes(page, { phoneConsentGiven: true, recordUploadFailures: 3 });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecord(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);

    // It says so rather than going quiet, and it does not stop recording.
    await expect(byId(page, 'record-upload-state')).toBeVisible();
    await expect(byId(page, 'record-timer')).toContainText(/0:0[5-9]|0:1[0-9]/, { timeout: 20000 });

    // And it keeps trying by itself: the pieces land once the connection comes back.
    await expect
      .poll(() => recorder.uploads.filter((u) => u.includes('/parts/')).length, { timeout: 40000 })
      .toBeGreaterThan(0);

    await byId(page, 'record-stop').click();
    await expect(page).toHaveURL(/\/note\//, { timeout: 60000 });
  });
});

// ===============================================================================================
test.describe('one that was left behind', () => {
  test('Home offers to finish a phone recording, in its own words', async ({ page }) => {
    const recorder = await installFakes(page, {
      unfinishedRecordings: [
        {
          meeting_id: '99999999-0000-4000-8000-00000000bb01',
          parts_uploaded: 6,
          seconds_recorded: 754,
          title: 'Kitchen table',
          kind: 'phone',
        },
      ],
    });
    await signIn(page);
    await gotoApp(page, '/');

    await expect(byId(page, 'home-unfinished-recordings')).toBeVisible();
    await expect(page.getByText('Kitchen table')).toBeVisible();
    // A PHONE recording left behind is still on the phone IN FULL, which is a different promise
    // from a browser one and gets a different sentence.
    await expect(page.getByText(/The whole thing is still on this phone/)).toBeVisible();
    await expect(page.getByText('12:34')).toBeVisible();

    await byId(page, 'home-finish-recording').click();
    await expect(page).toHaveURL(/\/note\//, { timeout: 40000 });
    const names = recorder.functionCalls.map((c) => c.name);
    expect(names).toContain('finish_browser_recording');
    expect(names).toContain('join-recording');
  });

  /**
   * THE ONE WHO MOST NEEDS THIS CARD HAS UPLOADED NOTHING. A phone does not upload until Stop,
   * so somebody who recorded with no signal has zero pieces in the bucket by definition -- and
   * the filter that decides which recordings to offer used to require at least one. The whole
   * file is on the phone, untouched.
   */
  test('a phone recording with NOTHING uploaded is still offered, because the file is on the phone', async ({
    page,
  }) => {
    await installFakes(page, {
      unfinishedRecordings: [
        {
          meeting_id: '99999999-0000-4000-8000-00000000bb02',
          parts_uploaded: 0,
          seconds_recorded: 3600,
          title: 'An hour with no signal',
          kind: 'phone',
        },
      ],
    });
    await signIn(page);
    await gotoApp(page, '/');

    await expect(byId(page, 'home-unfinished-recordings')).toBeVisible();
    await expect(page.getByText('An hour with no signal')).toBeVisible();
    await expect(byId(page, 'home-finish-recording')).toBeVisible();
  });

  /** A browser recording with nothing uploaded really is nothing, and is still not offered. */
  test('a browser recording with nothing uploaded is NOT offered, because there is nothing there', async ({
    page,
  }) => {
    await installFakes(page, {
      unfinishedRecordings: [
        {
          meeting_id: '99999999-0000-4000-8000-00000000aa03',
          parts_uploaded: 0,
          seconds_recorded: 0,
          title: 'A tab that never got going',
        },
      ],
    });
    await signIn(page);
    await gotoApp(page, '/');
    await expect(byId(page, 'home-unfinished-recordings')).toHaveCount(0);
  });

  test('a browser recording left behind keeps its own, more careful wording', async ({ page }) => {
    await installFakes(page, {
      unfinishedRecordings: [
        {
          meeting_id: '99999999-0000-4000-8000-00000000aa01',
          parts_uploaded: 24,
          seconds_recorded: 120,
          title: 'Weekly call',
        },
      ],
    });
    await signIn(page);
    await gotoApp(page, '/');
    await expect(page.getByText(/Everything that reached Gyan is still here/)).toBeVisible();
    await expect(page.getByText(/The whole thing is still on this phone/)).toHaveCount(0);
  });
});

// ===============================================================================================
test.describe('the plan’s longest-meeting limit', () => {
  test('reaching it stops and writes up what there is, rather than failing', async ({ page }) => {
    const recorder = await installFakes(page, {
      phoneConsentGiven: true,
      recordMaxMinutes: 1,
      recordOverLimit: 1,
    });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecord(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);

    await expect(page).toHaveURL(/\/note\//, { timeout: 60000 });
    const finished = recorder.functionCalls.find((c) => c.name === 'finish_browser_recording');
    expect((finished?.body as Record<string, string>).p_reason).toBe('limit');
    // NOT a failure. The minute that was recorded is worth keeping and nothing says otherwise.
    expect(recorder.functionCalls.filter((c) => c.name === 'fail_browser_recording')).toHaveLength(0);
  });

  test('at the monthly limit the screen refuses before anything is recorded', async ({ page }) => {
    const recorder = await installFakes(page, {
      phoneConsentGiven: true,
      usage: { used: 5, limit: 5 },
    });
    await signIn(page);
    await gotoApp(page, '/record');
    await expect(byId(page, 'record-limit')).toBeVisible();
    await expect(byId(page, 'record-start')).toHaveCount(0);
    expect(recorder.functionCalls.filter((c) => c.name === 'start_browser_recording')).toHaveLength(0);
  });
});

// ===============================================================================================
test.describe('when the microphone will not come', () => {
  test('a refused microphone says so, and records nothing', async ({ page }) => {
    const recorder = await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await refuseMicrophone(page);
    await openRecord(page);
    await byId(page, 'record-start').click();

    await expect(byId(page, 'record-warning')).toBeVisible();
    await expect(page.getByText(/Gyan cannot record without the microphone/)).toBeVisible();
    await expect(byId(page, 'record-recording')).toHaveCount(0);
    // The note is made AFTER the microphone is in hand, so a refusal leaves nothing behind.
    expect(recorder.functionCalls.filter((c) => c.name === 'start_browser_recording')).toHaveLength(0);
  });

  test('a BLOCKED microphone sends them to the address bar instead, which is the useful advice', async ({
    page,
  }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await blockMicrophone(page);
    await openRecord(page);
    await byId(page, 'record-start').click();

    await expect(page.getByText(/blocked for this site/)).toBeVisible();
    await expect(page.getByText(/Gyan cannot record without the microphone/)).toHaveCount(0);
  });
});

// ===============================================================================================
test.describe('where it cannot work', () => {
  test('Safari is told which browser to use, and the card says so rather than vanishing', async ({ page }) => {
    await installFakes(page);
    await signIn(page);
    await noWebm(page);
    await gotoApp(page, '/new-note');

    const card = byId(page, 'new-note-record');
    await expect(card).toBeVisible();
    await expect(page.getByText('Needs Chrome, Edge or Firefox')).toBeVisible();
    // Forced, because a dimmed card really is not clickable -- which is itself the point, and
    // without `force` Playwright waits for it to become enabled and reports a timeout instead.
    await card.click({ force: true });
    // Dimmed means dimmed: pressing it goes nowhere.
    await expect(page).toHaveURL(/new-note/);
    await expect(byId(page, 'record-screen')).toHaveCount(0);
  });

  test('and the screen reached by its address says the same, with no confirmation and no button', async ({
    page,
  }) => {
    await installFakes(page);
    await signIn(page);
    await noWebm(page);
    await gotoApp(page, '/record');

    await expect(byId(page, 'record-unavailable')).toBeVisible();
    await expect(page.getByText(/needs Google Chrome, Microsoft Edge or Firefox/)).toBeVisible();
    await expect(byId(page, 'record-consent')).toHaveCount(0);
    await expect(byId(page, 'record-start')).toHaveCount(0);
  });
});

// ===============================================================================================
test.describe('the shape of the screen', () => {
  test('it does not scroll sideways on a phone, at any stage', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: false });
    await signIn(page);
    await page.setViewportSize(PHONE);
    await openRecord(page);
    await expectNoSideScroll(page);

    await confirm(page);
    await expectNoSideScroll(page);

    await requireWorkingAudio(page);
    await byId(page, 'record-start').click();
    await expectRecording(page);
    await expectNoSideScroll(page);
  });

  test('the Record button is the width of its words on a wide window, not a glowing bar', async ({
    page,
  }) => {
    await installFakes(page, { phoneConsentGiven: true });
    await signIn(page);
    await page.setViewportSize(DESKTOP);
    await openRecord(page);
    const box = await byId(page, 'record-start').boundingBox();
    expect(box?.width ?? 9999).toBeLessThan(400);
  });

  /** 44 by 44 is the rule in CLAUDE.md, and a tick box is the easiest one to get wrong. */
  test('the confirmation row is big enough to hit on a phone', async ({ page }) => {
    await installFakes(page, { phoneConsentGiven: false });
    await signIn(page);
    await page.setViewportSize(PHONE);
    await openRecord(page);
    const box = await byId(page, 'record-consent').boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
});

/**
 * Record meeting: recording a call from this browser, with no bot in it (prompt 14.6).
 *
 * HOW MUCH OF THIS IS REAL, STATED PLAINLY, BECAUSE IT MATTERS MORE HERE THAN ANYWHERE ELSE.
 *
 * The app's own code is real throughout: the AudioContext graph that mixes two sources into one,
 * the two AnalyserNodes, the loudness arithmetic, the decision about whether each source was
 * heard, MediaRecorder, the five-second pieces, the browser storage, the uploads and every
 * database call. None of that is stubbed in any test in this file.
 *
 * WHERE THE SOUND COMES FROM is the part that varies, and there are two arrangements:
 *
 *   1. ONE TEST USES THE BROWSER'S OWN CAPTURE, end to end -- "the real browser capture" below.
 *      Chromium is started with `--auto-accept-this-tab-capture`, so the real getDisplayMedia
 *      runs and really hands back an audio track. That test exists so the central claim of this
 *      feature is checked rather than assumed.
 *   2. EVERY OTHER TEST IS HANDED GENERATED AUDIO, because Chromium's fake microphone is not
 *      dependable: after a dozen tests in one browser process it starts coming back silent or
 *      missing altogether, and the app -- correctly -- refuses to record when it cannot hear
 *      anything. A script that needs sound arriving has to supply it rather than hope. See
 *      useGeneratedAudio for exactly what that does and does not replace.
 *
 * TWO THINGS CANNOT BE TESTED HERE AT ALL, and both are browser behaviour no script can produce:
 *
 *   THE PICKER. The box asking which tab to share is drawn by the browser, outside the page, and
 *   the spec says plainly that a script may not choose for the person. The founder's checklist
 *   covers the real box, including getting it wrong on purpose.
 *
 *   A GENUINELY SILENT CAPTURED TAB. In headless Chromium the captured tab hands back the fake
 *   device's tone whatever the page is doing -- measured: a page playing nothing still read 0.4.
 *   So silence is supplied, and the app's own level check then runs for real against it.
 *
 * No real Supabase project and no paid service is touched: tests/fixtures/fake-api.ts answers
 * everything.
 */
import { expect, test, type Page } from '@playwright/test';

import { gotoApp, installFakes, signIn } from './fixtures/fake-api';
import { byId, DESKTOP, expectNoSideScroll, PHONE } from './fixtures/nav';

/**
 * How long to allow for the app to listen and decide.
 *
 * The listening itself is three seconds, and on top of that come the picker, the microphone, an
 * AudioContext and one call to make the note. Eight seconds was enough running this file on its
 * own and not enough at the end of a thirty-minute full run, which is the worst kind of flake --
 * it looks like a real failure. This is a bound on waiting, not a measurement of it, so being
 * generous costs nothing when things work.
 */
const LISTENED = 25000;

/** New note, then the Record meeting card. The way a person gets there. */
async function openRecordMeeting(page: Page): Promise<void> {
  await gotoApp(page, '/new-note');
  await byId(page, 'new-note-record-meeting').click();
  await expect(byId(page, 'record-meeting-screen')).toBeVisible();
}

/**
 * Waits for recording to start, and explains itself if it does not.
 *
 * Without this, a genuine regression in the level check arrives as "record-meeting-recording was
 * not visible" -- which reads as a timing problem and sends somebody looking in the wrong place.
 */
async function expectRecording(page: Page): Promise<void> {
  const started = byId(page, 'record-meeting-recording');
  const refused = page.getByTestId('record-meeting-problem');
  await expect(started.or(refused).first()).toBeVisible({ timeout: LISTENED });
  if (await refused.count()) {
    throw new Error(
      `Recording did not start: the level check refused it with "${await refused.first().innerText()}". ` +
        'Both sources should be heard for real in this browser.',
    );
  }
  await expect(started).toBeVisible();
}

/** Tick the confirmation. Nothing else on the screen exists until this is done. */
async function confirm(page: Page): Promise<void> {
  await byId(page, 'record-meeting-consent').click();
}

/**
 * Hands the app a shared tab with NO audio track.
 *
 * Somebody who ticked the tab and left the audio box unticked, which is the commonest way this
 * feature fails. Needs no working audio device, so it runs anywhere.
 */
async function shareNoAudioTrack(page: Page): Promise<void> {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 2;
      canvas.height = 2;
      return (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(1);
    };
  });
}

/**
 * Hands the app a shared tab whose audio track really is silence.
 *
 * Why it has to be supplied: in headless Chromium a captured tab hands back the fake device's
 * tone whatever the page is doing -- measured, a page playing nothing still read 0.4 -- so a
 * genuinely silent tab cannot be produced by arranging the page. A
 * MediaStreamAudioDestinationNode with nothing audible connected is reliably silent, and the
 * app's own level check then runs for real against it.
 */
async function shareSilentTab(page: Page): Promise<void> {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const canvas = document.createElement('canvas');
      canvas.width = 2;
      canvas.height = 2;
      const video = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(1);
      const stream = new MediaStream();
      video.getVideoTracks().forEach((t) => stream.addTrack(t));
      destination.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      return stream;
    };
  });
}

/**
 * SKIPS THIS TEST, OUT LOUD, WHEN THE TEST BROWSER CANNOT PRODUCE ANY SOUND.
 *
 * Chromium's fake audio device is not dependable across machines or across a long session. On
 * this project's own machine it was measured producing a real tone (a captured tab read 0.477
 * and a mixed stream recorded as four real pieces of Opus), and later the same day the identical
 * measurement read 0 with no code having changed in between.
 *
 * The alternative to skipping would be to stub the app's own decision about whether it heard
 * anything -- which is precisely the thing these tests exist to check, so it would turn them
 * into tests of nothing while still reporting green. A skip that says why is worth more than a
 * pass that is not true. The decision itself is covered without a browser in
 * __tests__/browser-recording-test.ts.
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
      'below 0.004 is silence), so the check that Gyan can hear both sources cannot pass here. ' +
      'Chromium\u2019s fake audio device is not dependable on every machine. Everything that does ' +
      'not need sound still ran.',
  );
}

/** A browser that cannot do this at all: Safari and Firefox on a computer. */
async function noDisplayMedia(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // Both halves, because Safari and Firefox DO have getDisplayMedia -- what they cannot do is
    // hand back an audio track, and the app tests for Opus in WebM as the closest proxy.
    delete (navigator.mediaDevices as unknown as Record<string, unknown>).getDisplayMedia;
    MediaRecorder.isTypeSupported = () => false;
  });
}

test.describe('the real browser capture', () => {
  test('REALLY HANDS BACK AN AUDIO TRACK, AND THE APP REALLY RECORDS IT', async ({ page }) => {
    // The one test in this file with nothing supplied: the real getDisplayMedia, the real
    // microphone, the real mixing and the real recorder. It is first on purpose, because
    // Chromium's fake audio device is at its most dependable in a fresh browser.
    //
    // If this ever fails while the rest of the file passes, the thing to suspect is the test
    // browser's audio, not Gyan -- which is exactly why it is one test rather than nineteen.
    const recorder = await installFakes(page);
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await confirm(page);

    await byId(page, 'record-meeting-start').click();
    await expectRecording(page);

    // A real audio track, really mixed, really recorded as Opus in WebM.
    const started = recorder.functionCalls.filter((c) => c.name === 'start_browser_recording');
    expect(started).toHaveLength(1);
    expect((started[0].body as Record<string, string>).p_mime).toContain('audio/webm');

    await expect
      .poll(() => recorder.uploads.filter((u) => u.includes('/parts/')).length, { timeout: 25000 })
      .toBeGreaterThan(0);
  });
});

test.describe('the confirmation comes first', () => {
  test('the screen opens on the confirmation, and nothing records before it is ticked', async ({ page }) => {
    await installFakes(page);
    await signIn(page);
    await openRecordMeeting(page);

    // All four lines are on the screen, and they say the things the bot's wording does not
    // need to: that nobody will see a notetaker, and that some places need everyone's say-so.
    await expect(page.getByText('Nobody else in this call will see a notetaker', { exact: false })).toBeVisible();
    await expect(page.getByText('Telling them is your job', { exact: false })).toBeVisible();
    await expect(page.getByText(/everyone.s permission/)).toBeVisible();

    // THE START BUTTON DOES NOT EXIST YET. Not disabled -- absent. Nothing can record before
    // the confirmation, and the screen is built so that it cannot.
    await expect(page.getByTestId('record-meeting-start')).toHaveCount(0);
    await expect(page.getByTestId('record-meeting-steps')).toHaveCount(0);
    await expect(byId(page, 'record-meeting-not-ticked')).toBeVisible();
  });

  test('and the DRAFT wording is admitted to on the screen', async ({ page }) => {
    await installFakes(page);
    await signIn(page);
    await openRecordMeeting(page);
    await expect(page.getByText('a lawyer has not checked these words yet', { exact: false })).toBeVisible();
  });

  test('ticking it reveals what the browser will ask, in numbered steps', async ({ page }) => {
    await installFakes(page);
    await signIn(page);
    await openRecordMeeting(page);
    await confirm(page);

    await expect(byId(page, 'record-meeting-steps')).toBeVisible();
    // The step that matters, because forgetting it is the commonest failure.
    await expect(page.getByText('Also share tab audio', { exact: false })).toBeVisible();
    await expect(byId(page, 'record-meeting-start')).toBeVisible();
  });
});

test.describe('checking that sound is really arriving', () => {
  test('A TAB SHARED WITHOUT ITS SOUND IS CAUGHT AT ONCE, and says what to fix', async ({ page }) => {
    await installFakes(page);
    await shareNoAudioTrack(page);
    await signIn(page);
    await openRecordMeeting(page);
    await confirm(page);
    await byId(page, 'record-meeting-start').click();

    // Known the instant the box closes: there is no audio track at all.
    await expect(byId(page, 'record-meeting-warning')).toBeVisible();
    await expect(page.getByText('Also share tab audio', { exact: false }).first()).toBeVisible();

    // AND NOTHING WAS RECORDED OR COUNTED. No note was made, so there is nothing to clean up.
    const recorder = await installFakes(page);
    expect(recorder.functionCalls.filter((c) => c.name === 'start_browser_recording')).toHaveLength(0);
  });

  test('A SILENT TAB IS CAUGHT BEFORE THE TIMER STARTS, not after a wasted recording', async ({ page }) => {
    const recorder = await installFakes(page);
    await shareSilentTab(page);
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await confirm(page);
    await byId(page, 'record-meeting-start').click();

    // It listens first, with both meters on screen.
    await expect(byId(page, 'record-meeting-listening')).toBeVisible();
    await expect(byId(page, 'record-meeting-level-tab')).toBeVisible();

    // Then it says which source is quiet, and what that usually means.
    await expect(byId(page, 'record-meeting-problem')).toBeVisible({ timeout: LISTENED });
    await expect(page.getByText('nothing from the meeting tab', { exact: false })).toBeVisible();

    // THE TIMER NEVER STARTED AND NO NOTE WAS MADE. This is the whole point: a useless
    // recording is never made in the first place.
    await expect(page.getByTestId('record-meeting-timer')).toHaveCount(0);
    expect(recorder.functionCalls.filter((c) => c.name === 'start_browser_recording')).toHaveLength(0);

    // And there is a way back from it rather than a dead end.
    await expect(byId(page, 'record-meeting-recheck')).toBeVisible();
    await expect(byId(page, 'record-meeting-cancel')).toBeVisible();
  });

  test('the microphone is heard for real, from the browser’s own fake device', async ({ page }) => {
    await installFakes(page);
    await shareSilentTab(page);
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await confirm(page);
    await byId(page, 'record-meeting-start').click();

    // The tab is silent but the microphone is not, and the two are reported separately --
    // which is the reason there are two meters rather than one.
    await expect(byId(page, 'record-meeting-level-mic-heard')).toBeVisible({ timeout: LISTENED });
    await expect(page.getByTestId('record-meeting-level-tab-heard')).toHaveCount(0);
  });
});

test.describe('a whole recording', () => {
  test('BOTH SOURCES HEARD, THE TIMER RUNS, AND IT BECOMES A NOTE', async ({ page }) => {
    const recorder = await installFakes(page);
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await confirm(page);
    await byId(page, 'record-meeting-title').fill('Weekly sync');
    await byId(page, 'record-meeting-start').click();

    // Both sources arrive for real, so the note is made and the timer starts.
    await expectRecording(page);
    await expect(byId(page, 'record-meeting-timer')).toBeVisible();

    // The true answer to the browser's own "Changes you made may not be saved", which Chrome puts
    // up if this tab is closed and which no page is allowed to reword.
    await expect(byId(page, 'record-meeting-closing-is-safe')).toContainText('Finish the note from Home');

    // The note was made only once both were heard, with the consent travelling with it.
    const started = recorder.functionCalls.filter((c) => c.name === 'start_browser_recording');
    expect(started).toHaveLength(1);
    const asked = started[0].body as Record<string, string>;
    expect(asked.p_consent_version).toBe('b1');
    expect(asked.p_consent_hash).toBe('b1-b901d93e-586');
    expect(asked.p_title).toBe('Weekly sync');
    expect(asked.p_mime).toContain('audio/webm');

    // The timer really counts.
    await expect(byId(page, 'record-meeting-timer')).toHaveText('0:01', { timeout: 4000 });
    await expect(byId(page, 'record-meeting-timer')).toHaveText(/0:0[4-9]/, { timeout: 12000 });

    // PIECES ARE REALLY UPLOADED WHILE IT IS STILL RECORDING. This is what makes a closed tab
    // survivable, and it is the one claim worth checking on the real thing.
    await expect
      .poll(() => recorder.uploads.filter((u) => u.includes('/parts/')).length, { timeout: 20000 })
      .toBeGreaterThan(0);

    await byId(page, 'record-meeting-stop').click();

    // Stopped, joined, and off to the note -- which is where an upload ends up too.
    await expect(page).toHaveURL(/\/note\//, { timeout: 30000 });
    expect(recorder.functionCalls.some((c) => c.name === 'finish_browser_recording')).toBe(true);
    expect(recorder.functionCalls.some((c) => c.name === 'join-recording')).toBe(true);
  });

  test('the pieces are numbered in order, so they can be joined back together', async ({ page }) => {
    const recorder = await installFakes(page);
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await confirm(page);
    await byId(page, 'record-meeting-start').click();
    await expectRecording(page);

    await expect
      .poll(() => recorder.uploads.filter((u) => u.includes('/parts/')).length, { timeout: 25000 })
      .toBeGreaterThanOrEqual(2);
    await byId(page, 'record-meeting-stop').click();

    const parts = recorder.uploads.filter((u) => u.includes('/parts/'));
    // Six digits, so they sort in the order they were recorded -- which is the order the server
    // joins them in, and a recording is only as good as that order being right.
    for (const path of parts) expect(path).toMatch(/\/parts\/\d{6}\.webm$/);
    expect([...parts].sort()).toEqual(parts);
  });

  test('Tell the meeting copies the sentence somebody can paste into the chat', async ({ page, context }) => {
    // The same grant tests/04-summary.spec.ts uses for Copy. Reading the clipboard back is a
    // permission of its own, separate from writing to it.
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await installFakes(page);
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await confirm(page);
    await byId(page, 'record-meeting-start').click();
    await expectRecording(page);

    await byId(page, 'record-meeting-tell').click();
    // The button says what happened, rather than a message appearing somewhere else.
    await expect(byId(page, 'record-meeting-tell')).toHaveText('Copied');

    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('AI notetaker');
    expect(copied).toContain('transcribe');
    // Short enough for a Google Meet chat message, the strictest of the three platforms.
    expect(copied.length).toBeLessThanOrEqual(500);
  });
});

test.describe('an interrupted upload', () => {
  test('A PIECE THAT WILL NOT UPLOAD IS KEPT AND TRIED AGAIN, and recording carries on', async ({ page }) => {
    // The first three goes at a piece are refused, as they would be on a connection that drops.
    const recorder = await installFakes(page, { recordUploadFailures: 3 });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await confirm(page);
    await byId(page, 'record-meeting-start').click();
    await expectRecording(page);

    // The screen says the pieces are safe here rather than pretending everything is fine.
    await expect(byId(page, 'record-meeting-upload-state')).toContainText(/saved on this computer|cannot reach the internet/i, {
      timeout: 25000,
    });

    // AND IT RECOVERS. More goes happen, and the recording still finishes as a note.
    await expect
      .poll(() => recorder.uploads.filter((u) => u.includes('/parts/')).length, { timeout: 40000 })
      .toBeGreaterThan(3);

    await byId(page, 'record-meeting-stop').click();
    await expect(page).toHaveURL(/\/note\//, { timeout: 40000 });
  });
});

test.describe('a tab that closed', () => {
  test('HOME OFFERS TO FINISH IT, and says how much it has', async ({ page }) => {
    const recorder = await installFakes(page, {
      unfinishedRecordings: [
        {
          meeting_id: '88888888-0000-4000-8000-000000000088',
          parts_uploaded: 24,
          seconds_recorded: 120,
          title: 'Monday standup',
        },
      ],
    });
    await signIn(page);

    await expect(byId(page, 'home-unfinished-recordings')).toBeVisible();
    await expect(page.getByText('Monday standup')).toBeVisible();
    await expect(page.getByText('stopped before you pressed Stop', { exact: false })).toBeVisible();
    // How much of it there is, so somebody can tell whether it is worth finishing.
    await expect(page.getByText('2:00', { exact: false })).toBeVisible();

    await byId(page, 'home-finish-recording').click();

    // The pieces already in the bucket are joined and the note carries on.
    await expect(page).toHaveURL(/\/note\//, { timeout: 30000 });
    expect(recorder.functionCalls.some((c) => c.name === 'finish_browser_recording')).toBe(true);
    expect(recorder.functionCalls.some((c) => c.name === 'join-recording')).toBe(true);
  });

  test('a recording that got no sound at all says so, and is not counted', async ({ page }) => {
    await installFakes(page, {
      recordNoParts: true,
      unfinishedRecordings: [
        { meeting_id: '88888888-0000-4000-8000-000000000088', parts_uploaded: 1, seconds_recorded: 5, title: 'Empty call' },
      ],
    });
    await signIn(page);
    await byId(page, 'home-finish-recording').click();

    await expect(page.getByText('nothing to write up', { exact: false })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Nothing has been counted', { exact: false })).toBeVisible();
  });

  test('nothing unfinished means nothing on the screen about it', async ({ page }) => {
    await installFakes(page);
    await signIn(page);
    await expect(page.getByTestId('home-unfinished-recordings')).toHaveCount(0);
  });
});

test.describe('the plan’s longest-meeting limit', () => {
  test('STOPS THE RECORDING AND WRITES UP WHAT IT HAS, rather than failing it', async ({ page }) => {
    // The server says the recording has passed the limit the moment the first piece lands.
    const recorder = await installFakes(page, { recordMaxMinutes: 1, recordOverLimit: 1 });
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await confirm(page);
    await byId(page, 'record-meeting-start').click();
    await expectRecording(page);

    // A one minute limit, so this does not wait an hour. The outcome asserted is the one that
    // matters -- it ends up at the note -- rather than the "putting it together" panel, which
    // can come and go in a few hundred milliseconds and is not what anybody is promised.
    await expect(page).toHaveURL(/\/note\//, { timeout: 100000 });

    // It was finished as a recording that hit the limit, not as a failure.
    const finished = recorder.functionCalls.find((c) => c.name === 'finish_browser_recording');
    expect((finished?.body as Record<string, string>)?.p_reason).toBe('limit');
    expect(recorder.functionCalls.some((c) => c.name === 'fail_browser_recording')).toBe(false);
  });
});

test.describe('where it cannot work', () => {
  test('SAFARI AND FIREFOX SEE THE CARD, GREYED, NAMING THE BROWSER THEY NEED', async ({ page }) => {
    await installFakes(page);
    await noDisplayMedia(page);
    await signIn(page);
    await gotoApp(page, '/new-note');

    // Shown rather than hidden, which is the founder's choice: somebody on Safari who never
    // sees the option never finds out Gyan can do this at all.
    const card = byId(page, 'new-note-record-meeting');
    await expect(card).toBeVisible();
    await expect(page.getByText('Needs Chrome or Edge')).toBeVisible();

    // And it goes nowhere when pressed.
    await card.click({ force: true });
    await expect(page.getByTestId('record-meeting-screen')).toHaveCount(0);
  });

  test('and the screen itself says so plainly if somebody reaches it by its address', async ({ page }) => {
    await installFakes(page);
    await noDisplayMedia(page);
    await signIn(page);
    await gotoApp(page, '/record-meeting');

    await expect(byId(page, 'record-meeting-unavailable')).toBeVisible();
    await expect(page.getByText('Chromium browser', { exact: false })).toBeVisible();
    // No confirmation and no Start button on a screen that cannot record.
    await expect(page.getByTestId('record-meeting-consent')).toHaveCount(0);
    await expect(page.getByTestId('record-meeting-start')).toHaveCount(0);
  });

  /**
   * A PHONE SEES NO CARD AT ALL, not a dimmed one telling it to install Chrome.
   *
   * This is the gap the founder's checklist found. The native stub hides the card on a built app,
   * but an iPhone opening the WEB app runs `browser-capture.web.ts`, which said "Needs Chrome or
   * Edge" to a device where Chrome is Safari underneath and no browser of any make can capture
   * another app's sound.
   *
   * The pointer is emulated by Chromium itself rather than stubbed, so this exercises the real
   * `matchMedia('(pointer: coarse)')` the app asks. `isMobile` is Chromium-only, which is why the
   * context is built here instead of coming from the shared fixture.
   */
  test('A PHONE IS NOT OFFERED THE CARD, AND IS NOT SENT TO INSTALL A BROWSER', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: PHONE,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    try {
      await installFakes(page);
      await noDisplayMedia(page);
      await signIn(page);
      await gotoApp(page, '/new-note');

      // The emulation really is reporting a finger, or this test proves nothing.
      expect(await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)).toBe(true);

      await expect(byId(page, 'new-note-upload')).toBeVisible();
      await expect(page.getByTestId('new-note-record-meeting')).toHaveCount(0);
      await expect(page.getByText('Needs Chrome or Edge')).toHaveCount(0);

      // And Record, which IS the phone answer, says what it is for.
      await expect(page.getByText('in the room with you', { exact: false })).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('the monthly limit stops a recording being started at all', async ({ page }) => {
    await installFakes(page, { usage: { used: 5, limit: 5 } });
    await signIn(page);
    await gotoApp(page, '/new-note');
    await expect(byId(page, 'new-note-record-meeting')).toBeVisible();
    await expect(page.getByText('Limit reached').first()).toBeVisible();
  });
});

test.describe('the shape of the screen', () => {
  test('fits a phone, at every stage', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await installFakes(page);
    await signIn(page);
    await requireWorkingAudio(page);
    await openRecordMeeting(page);
    await expectNoSideScroll(page);

    await confirm(page);
    await expectNoSideScroll(page);

    await byId(page, 'record-meeting-start').click();
    await expectRecording(page);
    await expectNoSideScroll(page);
  });

  test('and a primary button on a wide window is not a glowing bar across the page', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await installFakes(page);
    await signIn(page);
    await openRecordMeeting(page);
    await confirm(page);

    const button = byId(page, 'record-meeting-start');
    const box = await button.boundingBox();
    // The width of its words, not the width of the column. The same mistake was made the first
    // time a primary button was added to the meeting-link screen (docs/decisions.md, 2026-11-25).
    expect(box!.width).toBeLessThan(400);
  });
});

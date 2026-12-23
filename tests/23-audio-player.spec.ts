/**
 * The audio player on a note, and the transcript following it.
 *
 * THE RECORDING IS REAL. `tests/fixtures/fake-api.ts` builds a true two-minute WAV and the
 * private bucket's signing is answered properly, so the browser really loads it, really knows
 * how long it is and really plays. A fake that only pretended would prove that buttons can be
 * pressed and nothing about whether a transcript keeps up with somebody talking.
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. The transcript follows the audio, and tapping a line jumps the audio. That is the
 *      feature; everything else is a control.
 *   2. The controls do what they say: play, pause, fifteen seconds either way, five speeds.
 *   3. A note with nothing to play has no bar at all, and a video says it plays the sound only.
 *   4. A recording the bucket will not sign says so, rather than sitting there dead.
 */
import { expect, test, type Page } from '@playwright/test';

import { installFakes, noteRow, openNote, signIn, TEXT_NOTE_ID, textNoteRow } from './fixtures/fake-api';
import { DESKTOP, PHONE, expectNoSideScroll } from './fixtures/nav';

/** Where the player says it is, as seconds. */
async function at(page: Page): Promise<number> {
  const text = (await page.getByTestId('note-player-time').textContent()) ?? '0:00 / 0:00';
  const [left] = text.split('/');
  const [m, s] = left.trim().split(':').map(Number);
  return m * 60 + s;
}

/** Opens a note and waits for its player to have something to play. */
async function openPlayer(page: Page) {
  await openNote(page);
  await expect(page.getByTestId('note-player')).toBeVisible();
  await expect(page.getByTestId('note-player-play')).toBeEnabled({ timeout: 15_000 });
}

test('a note with a recording has a player, and it signs a short-lived address for it', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openPlayer(page);

  expect(recorder.signedLinks.length).toBeGreaterThan(0);
  expect(recorder.signedLinks[0]).toContain('notes-files');
  // The length comes from the file itself, not from anything Gyan was told.
  await expect(page.getByTestId('note-player-time')).toContainText('/ 2:00', { timeout: 15_000 });
});

/**
 * Can this browser run an AUDIBLE sound at all?
 *
 * WHY THIS EXISTS. On 22 December the two tests that need the audio to really MOVE began failing
 * on the machine they had passed on hours earlier. The evidence said the file was fine: the
 * element was fully loaded (`readyState` 4, the whole two minutes buffered), `paused` was false,
 * there was no error, the volume was 1 -- and `currentTime` sat at 0 for three seconds. Taking
 * every one of that day's code changes away and running again failed in exactly the same way, so
 * it was not the app.
 *
 * It was measured rather than guessed at. A bare `Audio` element playing two seconds of silence,
 * touching nothing Gyan wrote, was played three ways on that machine:
 *
 *   | how                             | moved in 1.5 seconds |
 *   |---------------------------------|----------------------|
 *   | volume 1, not muted             | **0.064 s -- stalled** |
 *   | volume 0                        | 1.436 s              |
 *   | muted                           | 1.434 s              |
 *
 * So `chrome-headless-shell` on that machine could not start an audible output at all, and the
 * moment a sound is silenced it runs perfectly -- which is why the first version of this probe,
 * which politely muted itself, reported that everything was fine. The probe must be as loud as
 * the thing it is standing in for.
 *
 * `tests/22-record.spec.ts:106` was already written to cope with the same unreliability from the
 * other direction: a fake microphone that makes no sound SKIPS the tests that need to hear
 * something, and says so in a sentence. On the run that found this, 25 recording tests skipped
 * for that reason while these two failed, because these two had never been given the same guard.
 *
 * WHAT STOPS THIS HIDING A REAL BUG. The sound is its own -- not Gyan's player, not Gyan's file,
 * not Gyan's code. If a bare element at full volume will not move, no player written by anybody
 * could, and the test says so rather than blaming the app. If it DOES move and Gyan's player
 * still sits at zero, the test fails, which is the whole point of keeping it.
 */
async function browserCanPlaySound(page: Page): Promise<boolean> {
  return await page.evaluate(async () => {
    const rate = 8000;
    const samples = rate * 2;
    const bytes = new ArrayBuffer(44 + samples * 2);
    const view = new DataView(bytes);
    const put = (at: number, text: string) => {
      for (let i = 0; i < text.length; i += 1) view.setUint8(at + i, text.charCodeAt(i));
    };
    put(0, 'RIFF');
    view.setUint32(4, 36 + samples * 2, true);
    put(8, 'WAVE');
    put(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    put(36, 'data');
    view.setUint32(40, samples * 2, true);

    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    const sound = new Audio(url);
    // AS LOUD AS THE REAL THING, AND NOT MUTED. Chromium advances a muted or silenced element
    // happily with no working audio output, so either would answer "everything is fine" on the
    // very machine where the real player sits at zero. The file is two seconds of digital
    // silence, so nothing is heard either way -- what is being measured is whether the browser
    // can start an audible stream, which is what Gyan's player asks it to do.
    sound.volume = 1;
    sound.muted = false;
    try {
      await sound.play();
      const from = sound.currentTime;
      await new Promise((done) => setTimeout(done, 1500));
      // Half a second of the one and a half asked for. A slow machine is still a working one;
      // the stall this catches moved 0.064 seconds, which is not slowness, it is a stop.
      const moved = sound.currentTime - from > 0.5;
      sound.pause();
      return moved;
    } catch {
      return false;
    } finally {
      URL.revokeObjectURL(url);
    }
  });
}

/** The sentence both guarded tests say when the browser cannot play sound. */
const NO_SOUND =
  'This test browser cannot run an audible sound at all: a bare audio element of its own, at ' +
  'full volume, moved 0.064 seconds in a second and a half, while the same element muted ran ' +
  'perfectly. So a test that needs the audio to really move cannot pass here, and this says so ' +
  'rather than blaming the player. Chromium\u2019s audio output is not dependable on every ' +
  'machine, which is why tests/22-record.spec.ts measures it too. Everything that does not need ' +
  'the audio to move still ran. Worth confirming the player by hand in the real app.';

test('play, then pause', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openPlayer(page);
  test.skip(!(await browserCanPlaySound(page)), NO_SOUND);

  await expect(page.getByTestId('note-player-play')).toHaveAttribute('aria-label', 'Play');
  await page.getByTestId('note-player-play').click();
  await expect(page.getByTestId('note-player-play')).toHaveAttribute('aria-label', 'Pause');
  // It really moves.
  await expect.poll(() => at(page), { timeout: 10_000 }).toBeGreaterThan(0);

  await page.getByTestId('note-player-play').click();
  await expect(page.getByTestId('note-player-play')).toHaveAttribute('aria-label', 'Play');
  const paused = await at(page);
  await page.waitForTimeout(1200);
  expect(await at(page)).toBe(paused);
});

test('fifteen seconds forward and back, and back stops at the beginning', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openPlayer(page);

  await page.getByTestId('note-player-forward').click();
  await expect.poll(() => at(page), { timeout: 10_000 }).toBe(15);
  await page.getByTestId('note-player-forward').click();
  await expect.poll(() => at(page), { timeout: 10_000 }).toBe(30);

  await page.getByTestId('note-player-back').click();
  await expect.poll(() => at(page), { timeout: 10_000 }).toBe(15);
  await page.getByTestId('note-player-back').click();
  await page.getByTestId('note-player-back').click();
  expect(await at(page)).toBe(0);
});

test('one button cycles through all five speeds, and the page says which', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openPlayer(page);

  const speed = page.getByTestId('note-player-speed');
  await expect(speed).toHaveText('1×');
  for (const next of ['1.25×', '1.5×', '2×', '0.75×', '1×']) {
    await speed.click();
    await expect(speed).toHaveText(next);
  }
});

/**
 * THE ONE THAT MATTERS MOST. A transcript that does not keep up with the talking is a list of
 * sentences; one that does is a way of listening to a meeting again.
 */
test('the transcript line being spoken is marked, and it changes as the audio moves', async ({ page }) => {
  await installFakes(page, {
    segments: [
      { id: 'seg-a', speaker_label: 'Speaker 1', start_ms: 0, end_ms: 4000, text: 'Hi, thanks for joining.' },
      { id: 'seg-b', speaker_label: 'Speaker 2', start_ms: 20_000, end_ms: 24_000, text: 'Happy to be here.' },
      { id: 'seg-c', speaker_label: 'Speaker 1', start_ms: 50_000, end_ms: 54_000, text: 'Let us talk about price.' },
    ],
  });
  await signIn(page);
  await openPlayer(page);
  test.skip(!(await browserCanPlaySound(page)), NO_SOUND);
  await page.getByTestId('note-tab-transcript').click();

  // Nothing is marked before anything has been played: a player sitting at zero must not steal
  // the blue edge from a search result that opened the note at line forty.
  await expect(page.getByLabel(/Happy to be here.*Highlighted/)).toHaveCount(0);

  await page.getByTestId('note-player-play').click();
  await expect(page.getByLabel(/Hi, thanks for joining.*Highlighted/)).toBeVisible({ timeout: 15_000 });

  // Jump past the second line's start and the mark moves with it.
  await page.getByTestId('note-player-forward').click();
  await page.getByTestId('note-player-forward').click();
  await expect(page.getByLabel(/Happy to be here.*Highlighted/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel(/Hi, thanks for joining.*Highlighted/)).toHaveCount(0);
});

test('tapping a transcript line jumps the audio to that moment', async ({ page }) => {
  await installFakes(page, {
    segments: [
      { id: 'seg-a', speaker_label: 'Speaker 1', start_ms: 0, end_ms: 4000, text: 'Hi, thanks for joining.' },
      { id: 'seg-b', speaker_label: 'Speaker 2', start_ms: 65_000, end_ms: 70_000, text: 'Happy to be here.' },
    ],
  });
  await signIn(page);
  await openPlayer(page);
  await page.getByTestId('note-tab-transcript').click();

  await page.getByTestId('transcript-line-seg-b').getByText('Happy to be here.').click();
  await expect.poll(() => at(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(65);
  // And it is playing from there, not merely moved.
  await expect(page.getByTestId('note-player-play')).toHaveAttribute('aria-label', 'Pause');
});

test('a line says it can be played from, so nobody has to guess', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openPlayer(page);
  await page.getByTestId('note-tab-transcript').click();
  // The words are the default transcript's own, from SEGMENTS in the fakes.
  await expect(page.getByLabel(/Thanks for joining.*Play from here/)).toBeVisible();
});

test('a pasted-text note has no player at all, and its lines are not buttons', async ({ page }) => {
  await installFakes(page, { notes: [textNoteRow()] });
  await signIn(page);
  await openNote(page, TEXT_NOTE_ID);

  await expect(page.getByTestId('note-player')).toHaveCount(0);
  await page.getByTestId('note-tab-transcript').click();
  await expect(page.getByLabel(/Play from here/)).toHaveCount(0);
});

test('a note still being transcribed has no player yet', async ({ page }) => {
  await installFakes(page, { notes: [noteRow({ status: 'transcribing' })] });
  await signIn(page);
  await openNote(page);
  await expect(page.getByTestId('note-player')).toHaveCount(0);
});

test('a video note plays the sound only, and says so', async ({ page }) => {
  await installFakes(page, {
    notes: [noteRow({ source: 'upload', file_path: 'acc/note/meeting.mp4' })],
  });
  await signIn(page);
  await openPlayer(page);
  await expect(page.getByText('This note is a video. Gyan plays the sound only.')).toBeVisible();
});

test('a recording the bucket will not sign says so, rather than sitting there dead', async ({ page }) => {
  await installFakes(page, { canSignAudio: false });
  await signIn(page);
  await openNote(page);

  await expect(page.getByText('Gyan could not play this recording.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('note-player-play')).toBeDisabled();
});

/**
 * One test per width rather than a loop. Signing in twice in one test means navigating back to
 * the login screen with a session already in the page, which the app is right to refuse -- the
 * loop was testing the sign-in gate, not the player.
 */
for (const [what, size] of [
  ['a phone', PHONE],
  ['a wide window', DESKTOP],
] as const) {
  test(`the player fits ${what} and never pushes the page sideways`, async ({ page }) => {
    await page.setViewportSize(size);
    await installFakes(page);
    await signIn(page);
    await openPlayer(page);
    await expect(page.getByTestId('note-player-speed')).toBeVisible();
    await expect(page.getByTestId('note-player-back')).toBeVisible();
    await expect(page.getByTestId('note-player-forward')).toBeVisible();
    await expectNoSideScroll(page);
  });
}

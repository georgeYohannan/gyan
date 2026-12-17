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

test('play, then pause', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openPlayer(page);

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

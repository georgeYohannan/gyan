/**
 * The Transcript tab (what prompt 5 added), now that it sits next to the Summary tab.
 * Fake data only. Deepgram is never called.
 */
import { expect, test } from '@playwright/test';

import { installFakes, noteRow, openNote, signIn } from './fixtures/fake-api';

test('the transcript shows who spoke, when, and what they said', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openNote(page);

  await page.getByRole('tab', { name: 'Transcript' }).click();

  // `.first()` on both since prompt 21: the Transcript tab now leads with a row of pills for
  // naming each speaker, so every label is on the page twice -- once as "Name Speaker 2" and
  // once above the line they spoke.
  await expect(page.getByText('Speaker 1').first()).toBeVisible();
  await expect(page.getByText('Speaker 2').first()).toBeVisible();
  await expect(page.getByText('Thanks for joining. Let us start with the sign up screen.')).toBeVisible();
  await expect(page.getByText('1:05')).toBeVisible();
  // A name, not a code: nobody should have to know that `ml` is Malayalam.
  await expect(page.getByText('Spoken language: English')).toBeVisible();
});

test('while the words are being made, the page says so and waits by itself', async ({ page }) => {
  await installFakes(page, { notes: [noteRow({ status: 'transcribing' })], segments: [] });
  await signIn(page);
  await openNote(page);

  await page.getByRole('tab', { name: 'Transcript' }).click();
  await expect(page.getByText('No transcript yet')).toBeVisible();
  await expect(page.getByText(/updates by itself/)).toBeVisible();
});

test('a note that failed with no transcript offers Retry', async ({ page }) => {
  const recorder = await installFakes(page, {
    notes: [noteRow({ status: 'failed', error_message: 'We could not read this audio file.' })],
    segments: [],
    summary: null,
    actionItems: [],
  });
  await signIn(page);
  await openNote(page);

  await page.getByRole('tab', { name: 'Transcript' }).click();
  await expect(page.getByText('We could not read this audio file.')).toBeVisible();
  await expect(page.getByText(/did not use up one of your meetings/)).toBeVisible();

  await page.getByRole('button', { name: 'Retry' }).click();
  await expect.poll(() => recorder.functionCalls.map((c) => c.name)).toContain('transcribe');
});

test('a note that is not yours says so instead of showing anything', async ({ page }) => {
  await installFakes(page, { notes: [] });
  await signIn(page);
  await openNote(page, '99999999-9999-4999-8999-999999999999');

  await expect(page.getByText('Note not found')).toBeVisible();
});


/**
 * TRANSCRIBE AGAIN, which exists because of a real meeting on 2026-11-30.
 *
 * Gyan asks Deepgram to work the spoken language out by itself. That covers 35 languages, and
 * Malayalam is not one of them, so a Malayalam meeting came back as fluent English nonsense.
 * These scripts drive the way out of that, as a person drives it.
 */
test('a transcript in the wrong language can be done again, and asks first', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openNote(page);
  await page.getByRole('tab', { name: 'Transcript' }).click();

  await page.getByTestId('transcript-redo').click();
  await page.getByRole('radio', { name: /Malayalam/ }).click();

  // NOTHING is spent on the strength of one press.
  expect(recorder.functionCalls.map((c) => c.name)).not.toContain('transcribe');
  await expect(page.getByRole('heading', { name: 'Transcribe this again in Malayalam?' })).toBeVisible();
  await expect(page.getByText(/costs money/)).toBeVisible();
  await expect(page.getByText(/chat questions are kept/)).toBeVisible();

  await page.getByTestId('transcript-redo-confirm').click();

  await expect.poll(() => recorder.functionCalls.map((c) => c.name)).toContain('transcribe');
  const asked = recorder.functionCalls.find((c) => c.name === 'transcribe');
  expect(asked?.body).toMatchObject({ language: 'ml' });
});

test('and Cancel really does cancel it', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openNote(page);
  await page.getByRole('tab', { name: 'Transcript' }).click();

  await page.getByTestId('transcript-redo').click();
  await page.getByRole('radio', { name: /Malayalam/ }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await expect(page.getByRole('heading', { name: 'Transcribe this again in Malayalam?' })).toBeHidden();
  expect(recorder.functionCalls.map((c) => c.name)).not.toContain('transcribe');
});

test('a pasted-text note is never offered it, because there is nothing to listen to', async ({ page }) => {
  await installFakes(page, { notes: [noteRow({ source: 'text', status: 'ready' })] });
  await signIn(page);
  await openNote(page);
  await page.getByRole('tab', { name: 'Transcript' }).click();

  await expect(page.getByTestId('transcript-redo')).toBeHidden();
});

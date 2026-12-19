/**
 * Follow-up email drafts (prompt 21).
 *
 * THE MOST IMPORTANT SCRIPT IN THIS FILE IS THE ONE THAT PRESSES NOTHING. "Never send an email
 * without the person pressing Send" is a promise, and the only way to check a promise about
 * something NOT happening is to do everything else and then count what left.
 *
 * The AI is never called and no email is ever sent: tests/fixtures/fake-api.ts answers both.
 */
import { expect, test } from '@playwright/test';

import { installFakes, openNote, signIn } from './fixtures/fake-api';
import { DESKTOP, PHONE } from './fixtures/nav';

/** Opens a note and its follow-up dialog. */
async function openFollowUp(page: import('@playwright/test').Page) {
  await openNote(page);
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-follow-up').click();
  await expect(page.getByTestId('follow-up-draft')).toBeVisible();
}

test('NOTHING IS SENT UNTIL SEND IS PRESSED', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  // Everything a person could do short of sending: pick a tone, draft it, edit both boxes, tick
  // somebody, and open the confirm step.
  await page.getByTestId('follow-up-tone-formal').click();
  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-body')).toBeVisible();
  await page.getByTestId('follow-up-subject').fill('Where we got to');
  await page.getByTestId('follow-up-body').fill('Hello. Here is what we agreed.');
  await page.getByTestId('follow-up-person-test.a@example.com').click();
  await page.getByTestId('follow-up-send').click();
  await expect(page.getByTestId('follow-up-confirm')).toBeVisible();

  // NOT ONE of those was a send.
  const sends = recorder.functionCalls.filter(
    (c) => c.name === 'follow-up' && (c.body as { mode?: string } | undefined)?.mode === 'send',
  );
  expect(sends).toHaveLength(0);
});

test('and exactly one email leaves after Send is pressed', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-body')).toBeVisible();
  await page.getByTestId('follow-up-person-test.a@example.com').click();
  await page.getByTestId('follow-up-send').click();
  await page.getByTestId('follow-up-send-now').click();

  await expect(page.getByTestId('follow-up-sent')).toBeVisible();
  const sends = recorder.functionCalls.filter(
    (c) => c.name === 'follow-up' && (c.body as { mode?: string } | undefined)?.mode === 'send',
  );
  expect(sends).toHaveLength(1);
  // IDS, NEVER ADDRESSES. The server is the only thing that can turn one into the other, and
  // only for somebody on this account.
  const asked = sends[0].body as { recipient_user_ids: string[]; subject: string };
  expect(asked.recipient_user_ids).toHaveLength(1);
  expect(JSON.stringify(asked)).not.toContain('test.a@example.com');
});

test('Claude writes the email, and the tone asked for travels with the request', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-tone-brief').click();
  await page.getByTestId('follow-up-draft').click();

  await expect(page.getByTestId('follow-up-subject')).toHaveValue('Sign up screen: where we got to');
  await expect(page.getByTestId('follow-up-body')).toContainText('shipping the sign up screen on Friday');

  const drafts = recorder.functionCalls.filter(
    (c) => c.name === 'follow-up' && (c.body as { mode?: string } | undefined)?.mode === 'draft',
  );
  expect(drafts).toHaveLength(1);
  expect((drafts[0].body as { tone: string }).tone).toBe('brief');
});

test('an edit is saved, and is still there after closing and reopening', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-body')).toBeVisible();
  await page.getByTestId('follow-up-body').fill('My own words, not Claude’s.');
  // Leaving the box is what saves it.
  await page.getByTestId('follow-up-subject').click();
  await expect
    .poll(() => recorder.functionCalls.filter((c) => c.name === 'save_follow_up_draft').length)
    .toBeGreaterThan(0);

  await page.getByTestId('follow-up-close').click();
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-follow-up').click();

  await expect(page.getByTestId('follow-up-body')).toHaveValue('My own words, not Claude’s.');
});

test('writing it again warns that it will replace what you changed', async ({ page }) => {
  await installFakes(page, {
    followUpDraft: {
      subject: 'My subject',
      body: 'My own words.',
      tone: 'friendly',
      language: 'en',
      edited_at: new Date().toISOString(),
    },
  });
  await signIn(page);
  await openFollowUp(page);

  await expect(page.getByText('Writing it again will replace what you have changed.')).toBeVisible();
});

test('Send is off until somebody is ticked', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-body')).toBeVisible();
  await expect(page.getByTestId('follow-up-send')).toBeDisabled();

  await page.getByTestId('follow-up-person-test.a@example.com').click();
  await expect(page.getByTestId('follow-up-send')).toBeEnabled();
});

test('the confirm step names every address, because a count cannot be checked', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-body')).toBeVisible();
  await page.getByTestId('follow-up-person-test.a@example.com').click();
  await page.getByTestId('follow-up-send').click();

  await expect(page.getByTestId('follow-up-confirm')).toContainText('test.a@example.com');
  await expect(page.getByTestId('follow-up-confirm')).toContainText('gyan@gyantechai.com');
});

test('only people on this account are offered', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByText('Only people on this account can be sent a follow-up from Gyan.')).toBeVisible();
  // There is no box to type an address into anywhere on this screen, which is the point.
  await expect(page.getByPlaceholder(/@/)).toHaveCount(0);
});

test('it can be copied instead of sent', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-body')).toBeVisible();
  await page.getByTestId('follow-up-copy').click();

  await expect(page.getByText('Copied')).toBeVisible();
  const sends = recorder.functionCalls.filter(
    (c) => c.name === 'follow-up' && (c.body as { mode?: string } | undefined)?.mode === 'send',
  );
  expect(sends).toHaveLength(0);
});

test('a problem drafting says so, in plain words', async ({ page }) => {
  await installFakes(page, { followUpProblem: 'Gyan could not write a follow-up for this note. Please try again.' });
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-error')).toContainText('could not write a follow-up');
});

test('the dialog fits a phone and a wide window', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    await openFollowUp(page);
    await page.getByTestId('follow-up-draft').click();
    await expect(page.getByTestId('follow-up-body')).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(wide).toBe(false);
    // By its own Close, not the backdrop: on a phone the panel covers nearly all of it.
    await page.getByTestId('follow-up-close').click();
    await expect(page.getByTestId('follow-up-draft')).toHaveCount(0);
  }
});

test('a draft can be translated, and it says Translated by AI with a way back', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-body')).toBeVisible();
  await page.getByTestId('follow-up-translate').click();
  await page.getByRole('radio', { name: /Spanish/ }).click();

  // Rule 7, in both halves.
  await expect(page.getByText('Translated by AI')).toBeVisible();
  await expect(page.getByTestId('follow-up-body')).toHaveValue(/Gracias por la llamada/);

  await page.getByRole('button', { name: 'Show original' }).click();
  await expect(page.getByTestId('follow-up-body')).toHaveValue(/Thanks for the call/);
  await page.getByRole('button', { name: 'Show translation' }).click();
  await expect(page.getByTestId('follow-up-body')).toHaveValue(/Gracias por la llamada/);
});

test('the words on screen are the words that are sent', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openFollowUp(page);

  await page.getByTestId('follow-up-draft').click();
  await expect(page.getByTestId('follow-up-body')).toBeVisible();
  await page.getByTestId('follow-up-translate').click();
  await page.getByRole('radio', { name: /Spanish/ }).click();
  await expect(page.getByText('Translated by AI')).toBeVisible();

  await page.getByTestId('follow-up-person-test.a@example.com').click();
  await page.getByTestId('follow-up-send').click();
  await page.getByTestId('follow-up-send-now').click();
  await expect(page.getByTestId('follow-up-sent')).toBeVisible();

  const sent = recorder.functionCalls.find(
    (c) => c.name === 'follow-up' && (c.body as { mode?: string } | undefined)?.mode === 'send',
  );
  const asked = sent?.body as { body: string; translated: boolean; language: string };
  expect(asked.body).toContain('Gracias por la llamada');
  // And the email is told it is a translation, so it carries the label too.
  expect(asked.translated).toBe(true);
  expect(asked.language).toBe('es');
});

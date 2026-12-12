/**
 * Home and New note (what prompt 4 added), plus the new rule that pasted text goes straight to
 * the summary. Fake data only: no real file is stored and no paid service is called.
 */
import { expect, test } from '@playwright/test';

import { installFakes, noteRow, signIn } from './fixtures/fake-api';

test('Home lists notes with their status, and leaves the month alone', async ({ page }) => {
  await installFakes(page, {
    notes: [noteRow({ id: 'n-ready', title: 'Weekly team call', status: 'ready' }), noteRow({ id: 'n-busy', title: 'Budget chat', status: 'transcribing' })],
    usage: { used: 2, limit: 5 },
  });
  await signIn(page);

  await expect(page.getByText('Weekly team call')).toBeVisible();
  await expect(page.getByText('Budget chat')).toBeVisible();
  await expect(page.getByLabel('Status: Ready')).toBeVisible();
  await expect(page.getByLabel('Status: Transcribing')).toBeVisible();
  // Three of five meetings still to go, so Home says nothing about them. The meter lives on
  // New note and on Settings -> Plan and usage; Home only speaks up near the limit.
  await expect(page.getByText(/Meetings used this month/)).toBeHidden();
  await expect(page.getByText(/meetings? left this month/)).toBeHidden();
});

test('with one meeting left, Home says so in one quiet line', async ({ page }) => {
  await installFakes(page, { notes: [noteRow({ title: 'Weekly team call' })], usage: { used: 4, limit: 5 } });
  await signIn(page);

  await expect(
    page.getByText('1 meeting left this month on the Free plan. Pasted text is always free.'),
  ).toBeVisible();
});

test('a new person with no notes is invited to make one', async ({ page }) => {
  await installFakes(page, { notes: [] });
  await signIn(page);

  await expect(page.getByText('No notes yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New note' })).toBeVisible();
});

/**
 * CHANGED IN PROMPT 17. Record used to be the other half of this test: dimmed, labelled Coming
 * soon, and asserted disabled. It works now, so what is worth holding down is the opposite --
 * that it is live and goes somewhere. Meeting link is still the one that is switched off.
 */
test('New note offers the ways in, and says which are still coming later', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await page.getByTestId('home-new-note').click();

  await expect(page.getByRole('heading', { name: 'New note' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Paste text' })).toBeVisible();
  // `exact` because a name match is a substring match by default, and "Record" also finds
  // "Record meeting" -- which is a different card for a different feature.
  await expect(page.getByRole('button', { name: 'Record', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Meeting link, Coming soon' })).toBeDisabled();

  // And it really is a door, not just an undimmed card.
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page).toHaveURL(/\/record$/);
});

test('pasted text is sent, and asks for a summary with no transcript step', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await page.getByTestId('home-new-note').click();

  await page.getByRole('button', { name: 'Paste text' }).click();
  await page.getByLabel('Title (optional)').fill('Notes from the call');
  await page.getByLabel('Your text').fill('We agreed to ship the sign up screen on Friday. Priya sends the test plan.');
  await page.getByRole('button', { name: 'Add note' }).click();

  // Back on Home once it is sent.
  await expect(page.getByRole('heading', { name: 'Your notes' })).toBeVisible();
  const asked = recorder.functionCalls.map((c) => c.name);
  expect(asked).toContain('summarize');
  expect(asked).not.toContain('transcribe');
});

test('empty text is caught before anything is sent', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await page.getByTestId('home-new-note').click();
  await page.getByRole('button', { name: 'Paste text' }).click();
  await page.getByRole('button', { name: 'Add note' }).click();

  await expect(page.getByText('Paste or type some text first.')).toBeVisible();
  expect(recorder.uploads).toHaveLength(0);
});

test('at the monthly limit, Upload is blocked but Paste text still works', async ({ page }) => {
  await installFakes(page, { usage: { used: 5, limit: 5 } });
  await signIn(page);
  await page.getByTestId('home-new-note').click();

  await expect(page.getByRole('button', { name: 'Upload, Limit reached' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Paste text' })).toBeEnabled();
  // The web draws this message twice (once for screen readers), so pick the one people see.
  await expect(page.getByText(/used all your meetings/).filter({ visible: true }).first()).toBeVisible();
});

/**
 * Reminder emails about to-dos, and the way out of one (prompt 22).
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. BOTH REMINDERS START OFF. Gyan does not begin emailing somebody because a feature
 *      shipped, and the only way to prove a default is to open the page and look at it.
 *   2. THE UNSUBSCRIBE PAGE WORKS WITH NO LOGIN AT ALL. It is read in an inbox, on a phone,
 *      months later. So the script that drives it CLEARS THE SESSION first -- the same thing
 *      the share link script does, and for the same reason: a test that is signed in proves
 *      nothing about a page whose whole point is that you are not.
 *   3. These settings are the person's own, and the page says so, because every other setting
 *      near them belongs to the account owner.
 */
import { expect, test } from '@playwright/test';

import { gotoApp, installFakes, signIn } from './fixtures/fake-api';
import { DESKTOP, PHONE, byId, expectNoSideScroll, openSettingsPage } from './fixtures/nav';

test('both reminders start off, and the page says so in a sentence', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSettingsPage(page, 'reminders');

  await expect(byId(page, 'reminders-state')).toContainText('not sending you any reminders');

  const dueSoon = page.getByRole('switch', { name: 'Remind me about to-dos due soon' });
  const weekly = page.getByRole('switch', { name: 'Weekly summary of what is open' });
  await expect(dueSoon).toHaveAttribute('aria-checked', 'false');
  await expect(weekly).toHaveAttribute('aria-checked', 'false');
});

test('the page says plainly that these are yours and nobody else’s', async ({ page }) => {
  // Worth a test rather than a glance: every other setting within two rows of this one belongs
  // to the account owner and applies to everybody, so somebody is right to assume this does too.
  await installFakes(page);
  await signIn(page);
  await openSettingsPage(page, 'reminders');

  await expect(page.getByText('These are yours', { exact: false })).toBeVisible();
});

test('turning one on saves it, and it is still on after coming back', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openSettingsPage(page, 'reminders');

  const dueSoon = page.getByRole('switch', { name: 'Remind me about to-dos due soon' });
  await dueSoon.click();
  await expect(dueSoon).toHaveAttribute('aria-checked', 'true');
  await expect(byId(page, 'reminders-state')).toContainText('due soon');

  // POLLED, NOT READ ONCE, and the difference is the whole reason this test was failing.
  //
  // The switch is OPTIMISTIC: `settings/reminders.tsx` moves it the instant it is pressed and
  // only then sends the save. So the two assertions above -- which are about the screen -- pass
  // while the write is still in flight, and reading `recorder.updates` on the next line is a
  // race the test loses whenever the machine is a little slow. It was losing it consistently by
  // 2026-12-31, on code that had not changed: checked by running this same test against an
  // untouched HEAD in a separate worktree, where it failed in exactly the same way.
  //
  // Polling keeps what the test is for. A save that never happens still fails it, after the
  // timeout, which is the thing worth knowing.
  await expect
    .poll(() => recorder.updates.filter((u) => u.table === 'profiles').length)
    .toBeGreaterThan(0);
  const saved = recorder.updates.filter((u) => u.table === 'profiles');
  expect(saved[saved.length - 1].body).toMatchObject({ reminder_due_soon: true });

  // Away and back, which is what proves the save really stuck rather than the screen just
  // remembering what was clicked.
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Remind me about to-dos due soon' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('the hour and the zone can be changed, and the sentence follows them', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openSettingsPage(page, 'reminders');

  await page.getByRole('switch', { name: 'Weekly summary of what is open' }).click();
  await byId(page, 'reminders-hour-17').click();
  await expect(byId(page, 'reminders-hour-17')).toHaveAttribute('aria-pressed', 'true');
  await byId(page, 'reminders-zone-Europe/London').click();
  await expect(byId(page, 'reminders-zone-Europe/London')).toHaveAttribute('aria-pressed', 'true');

  await expect(byId(page, 'reminders-state')).toContainText('5 pm');
  await expect(byId(page, 'reminders-state')).toContainText('London');

  // POLLED, not read once. Every switch and pill on this page moves OPTIMISTICALLY -- the
  // screen changes before the request is even sent, so a tick box that says "on" proves nothing
  // about a save having happened. Reading the recorder on the same tick is a race that passes
  // on a fast machine and fails on a slow one.
  const sent = (field: string, value: unknown) =>
    expect
      .poll(() =>
        recorder.updates.some(
          (u) => u.table === 'profiles' && (u.body as Record<string, unknown>)[field] === value,
        ),
      )
      .toBe(true);

  await sent('reminder_hour', 17);
  await sent('reminder_zone', 'Europe/London');
});

test('the hour pills are a group, not five unrelated buttons', async ({ page }) => {
  // The 2026-12-15 lesson: a blind person landing on "8 am" heard it on its own, with nothing
  // saying it was one of four or that choosing it unchooses the rest.
  await installFakes(page);
  await signIn(page);
  await openSettingsPage(page, 'reminders');

  await expect(page.getByRole('radiogroup', { name: 'What hour reminders are sent at' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Which time zone that hour is read in' })).toBeVisible();
});

test('the settings row says whether reminders are on', async ({ page }) => {
  await installFakes(page, {
    reminders: { reminder_due_soon: true, reminder_weekly: false, reminder_hour: 8, reminder_zone: 'UTC' },
  });
  await signIn(page);
  await page.getByTestId('nav-settings').click();
  await expect(byId(page, 'settings-row-reminders')).toContainText('When something is due');
});

test('THE UNSUBSCRIBE LINK WORKS WITH NOBODY SIGNED IN', async ({ page }) => {
  await installFakes(page);
  // Signed in first, then thrown out -- which is how somebody reading an email on a different
  // device arrives. Clearing afterwards also proves the page is not quietly relying on a
  // session that happened to be there.
  await signIn(page);
  await page.context().clearCookies();
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  await gotoApp(page, '/unsubscribe/sometoken.signature');
  await expect(byId(page, 'unsubscribe-done')).toBeVisible();
  await expect(byId(page, 'unsubscribe-done')).toContainText('Reminders are off');
  // It says what is NOT affected, because "unsubscribe" is a frightening word on a page about
  // an account holding somebody's meetings.
  await expect(byId(page, 'unsubscribe-done')).toContainText('notes');
});

test('it happens on arrival, with nothing to press', async ({ page }) => {
  // Somebody who followed "turn reminders off" has already said what they want. Asking again
  // is the pattern that exists to make people give up.
  const recorder = await installFakes(page);
  await gotoApp(page, '/unsubscribe/abc.def');
  await expect(byId(page, 'unsubscribe-done')).toBeVisible();
  expect(recorder.functionCalls.filter((c) => c.name === 'unsubscribe')).toHaveLength(1);
});

test('a bad link says so without saying why, and names the way out', async ({ page }) => {
  await installFakes(page, { unsubscribeOk: false });
  await gotoApp(page, '/unsubscribe/nonsense');

  const failed = byId(page, 'unsubscribe-failed');
  await expect(failed).toBeVisible();
  await expect(failed).toContainText('Settings');
  // Nothing about WHICH part of the token failed: that helps somebody work out how to make a
  // good one, and tells a real person nothing they can use.
  await expect(failed).not.toContainText('signature');
  await expect(failed).not.toContainText('expired');
});

for (const size of [PHONE, DESKTOP]) {
  test(`reminders and the way out fit at ${size.width} wide`, async ({ page }) => {
    await page.setViewportSize(size);
    await installFakes(page);
    await signIn(page);
    await openSettingsPage(page, 'reminders');
    await expectNoSideScroll(page);

    await gotoApp(page, '/unsubscribe/abc.def');
    await expect(byId(page, 'unsubscribe-done')).toBeVisible();
    await expectNoSideScroll(page);
  });
}

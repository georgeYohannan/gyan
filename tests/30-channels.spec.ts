/**
 * Posting a note into a Slack or Microsoft Teams channel (prompt 22).
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. NOTHING IS POSTED WITHOUT SOMEBODY PRESSING POST. Every other test here could pass and
 *      this feature would still be a disaster if a preview sent a message. So the first block
 *      opens the sheet, reads the preview, changes its mind, and counts the posts: zero.
 *   2. The preview is the message. What the sheet shows is what the server built, from the same
 *      call -- so somebody approving a message is approving the real one.
 *   3. When the workspace keeps summaries out of email, the POST SHRINKS TOO, and the sheet
 *      shows the shrunken version rather than a full preview with a contradicting note under it.
 *   4. Connecting, disconnecting, and a pasted Teams address that is wrong being told WHY.
 *
 * NOTHING HERE CAN REACH A REAL CHANNEL. Gyan's server is the only thing that ever talks to
 * Slack or Microsoft, and it is faked -- so there is no code path from this file to
 * hooks.slack.com at all. That is a structural answer rather than a careful one.
 */
import { expect, test, type Page } from '@playwright/test';

import {
  CHANNELS_BOTH,
  CHANNELS_NONE,
  CHANNELS_SLACK,
  CHANNEL_PREVIEW_HELD,
  installFakes,
  openNote,
  signIn,
} from './fixtures/fake-api';
import { DESKTOP, PHONE, byId, expectNoSideScroll, openSettingsPage } from './fixtures/nav';

async function openPostSheet(page: Page) {
  await openNote(page);
  await byId(page, 'note-more').click();
  await byId(page, 'note-post-channel').click();
  await expect(byId(page, 'channel-preview')).toBeVisible();
}

test('a preview posts nothing at all, however long somebody looks at it', async ({ page }) => {
  const recorder = await installFakes(page, { channels: CHANNELS_SLACK });
  await signIn(page);
  await openPostSheet(page);

  // Read it, think about it, open and close it again.
  await expect(page.getByText('Weekly team check-in').first()).toBeVisible();
  await byId(page, 'channel-cancel').click();
  await openPostSheet(page);
  await byId(page, 'channel-cancel').click();

  // THE COUNT THAT MATTERS: previews happened, posts did not.
  const calls = recorder.functionCalls.filter((c) => c.name === 'channels');
  const actions = calls.map((c) => (c.body as { action?: string })?.action);
  expect(actions).toContain('preview');
  expect(actions).not.toContain('post');
});

test('the preview shows the real message, and pressing Post sends it', async ({ page }) => {
  const recorder = await installFakes(page, { channels: CHANNELS_SLACK });
  await signIn(page);
  await openPostSheet(page);

  // The things somebody is actually approving.
  await expect(page.getByText('This is what will be posted')).toBeVisible();
  await expect(page.getByText('sign up screen', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Send the test plan').first()).toBeVisible();

  // The button names where it is going, rather than saying "Post".
  const post = byId(page, 'channel-post');
  await expect(post).toContainText('#general');
  await post.click();

  await expect(byId(page, 'channel-done')).toBeVisible();
  await expect(byId(page, 'channel-done')).toContainText('#general');

  const posted = recorder.functionCalls.filter(
    (c) => c.name === 'channels' && (c.body as { action?: string })?.action === 'post',
  );
  expect(posted).toHaveLength(1);
  expect(posted[0].body).toMatchObject({ kind: 'slack' });
});

test('with the privacy setting on, the preview itself is shorter', async ({ page }) => {
  // The first drawing of this screen put "your workspace keeps what was said out of posts"
  // UNDER a preview still showing the overview and every to-do, which is a sentence
  // contradicting the thing above it. What is on screen has to be what goes.
  await installFakes(page, { channels: CHANNELS_SLACK, channelPreview: CHANNEL_PREVIEW_HELD });
  await signIn(page);
  await openPostSheet(page);

  await expect(byId(page, 'channel-held-back')).toBeVisible();

  // Checked INSIDE THE PREVIEW PANEL, not across the page: the note's own summary is on the
  // screen behind the sheet and is meant to be -- the privacy setting is about what LEAVES
  // Gyan, not about what the person who owns the note may read.
  const preview = byId(page, 'channel-preview');
  await expect(preview).toContainText('Weekly team check-in');
  await expect(preview.getByText('sign up screen', { exact: false })).toHaveCount(0);
  await expect(preview.getByText('Send the test plan')).toHaveCount(0);
  await expect(preview.getByText('Action items')).toHaveCount(0);
});

test('with two channels connected, you pick one and it is the one posted to', async ({ page }) => {
  const recorder = await installFakes(page, { channels: CHANNELS_BOTH });
  await signIn(page);
  await openPostSheet(page);

  await byId(page, 'channel-pick-teams').click();
  await expect(byId(page, 'channel-pick-teams')).toHaveAttribute('aria-checked', 'true');
  await expect(byId(page, 'channel-pick-slack')).toHaveAttribute('aria-checked', 'false');

  await byId(page, 'channel-post').click();
  await expect(byId(page, 'channel-done')).toBeVisible();

  const posted = recorder.functionCalls.filter(
    (c) => c.name === 'channels' && (c.body as { action?: string })?.action === 'post',
  );
  expect(posted[posted.length - 1].body).toMatchObject({ kind: 'teams' });
});

test('with nothing connected, the sheet says so and says who can fix it', async ({ page }) => {
  await installFakes(page, { channels: CHANNELS_NONE });
  await signIn(page);
  await openNote(page);
  await byId(page, 'note-more').click();
  await byId(page, 'note-post-channel').click();

  await expect(byId(page, 'channel-none')).toBeVisible();
  await expect(byId(page, 'channel-none')).toContainText('account owner');
});

test('connecting Slack sends this page to Slack, and opens no second window', async ({ page }) => {
  // The 2026-12-17 fault, in a new place: a second window becomes the screen somebody is looking
  // at while the one they started from sits behind it. Caught at the network, not by replacing
  // window.open -- a test that stubs the thing it is checking proves only that it was called.
  const recorder = await installFakes(page, { channels: CHANNELS_NONE });
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  const before = page.context().pages().length;
  await byId(page, 'channel-slack-connect').click();
  await page.waitForTimeout(400);

  expect(page.context().pages().length).toBe(before);
  const started = recorder.functionCalls.filter(
    (c) => c.name === 'channels' && (c.body as { action?: string })?.action === 'start',
  );
  expect(started).toHaveLength(1);
});

test('a Teams address that is not a Teams address says what arrived and what was wanted', async ({ page }) => {
  await installFakes(page, { channels: CHANNELS_NONE });
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'channel-teams-steps').click();
  await expect(byId(page, 'channel-teams-steps-open')).toContainText('Workflows');

  await byId(page, 'channel-teams-address').fill('https://example.com/some/webhook');
  await byId(page, 'channel-teams-save').click();

  const problem = byId(page, 'channel-teams-problem');
  await expect(problem).toBeVisible();
  // Both halves: without "and what arrived", somebody who pasted the wrong thing cannot tell
  // WHICH wrong thing they pasted.
  await expect(problem).toContainText('powerplatform.com');
  await expect(problem).toContainText('example.com');

  // And the box still holds what they pasted, so they can look at it.
  await expect(byId(page, 'channel-teams-address')).toHaveValue('https://example.com/some/webhook');
});

/**
 * THE ADDRESS A REAL TENANT HANDS OUT TODAY, pasted the way a person pastes it.
 *
 * This is here because the first version of the Teams check accepted only `logic.azure.com`,
 * which Microsoft switched off on 30 November 2025 -- so the whole Teams half shipped unable to
 * accept any address anybody could actually get. The scripts passed, because the fake was
 * narrow in exactly the same way the real check was.
 */
test('a real Teams address saves, and the page then says where it posts', async ({ page }) => {
  await installFakes(page, { channels: CHANNELS_NONE });
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'channel-teams-address').fill(
    'https://default16cdf98711824839b0898a5e392a1f.d5.environment.api.powerplatform.com' +
      '/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke?sig=xyz',
  );
  await byId(page, 'channel-teams-label').fill('Sales channel');
  await byId(page, 'channel-teams-save').click();

  await expect(byId(page, 'channel-teams-where')).toContainText('Sales channel');
});

test('an older Logic Apps address still saves, for a tenant Microsoft never moved', async ({ page }) => {
  await installFakes(page, { channels: CHANNELS_NONE });
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'channel-teams-address').fill(
    'https://prod-12.westus.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?sig=xyz',
  );
  await byId(page, 'channel-teams-label').fill('Older channel');
  await byId(page, 'channel-teams-save').click();

  await expect(byId(page, 'channel-teams-where')).toContainText('Older channel');
});

test('automatic posting is off, can be turned on, and says what it does', async ({ page }) => {
  const recorder = await installFakes(page, { channels: CHANNELS_SLACK });
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  const auto = page.getByRole('switch', { name: 'Post automatically when a note is ready' }).first();
  await expect(auto).toHaveAttribute('aria-checked', 'false');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-checked', 'true');

  const saved = recorder.updates.filter((u) => u.table === 'set_channel_auto_post');
  expect(saved).toHaveLength(1);
  expect(saved[0].body).toMatchObject({ p_kind: 'slack', p_on: true });
});

test('a member sees the switch and the reason it will not move', async ({ page }) => {
  await installFakes(page, { channels: CHANNELS_SLACK, channelsIsOwner: false });
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await expect(page.getByText('Only the account owner can change this.').first()).toBeVisible();
  await expect(byId(page, 'channel-slack-disconnect')).toBeDisabled();
});

test('disconnecting asks first, and says what it does not undo', async ({ page }) => {
  const recorder = await installFakes(page, { channels: CHANNELS_SLACK });
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'channel-slack-disconnect').click();
  // The honest line: Gyan cannot take back a message it has already sent.
  await expect(page.getByText('cannot delete a message it has sent', { exact: false })).toBeVisible();
  await byId(page, 'channel-slack-confirm-confirm').click();

  await expect(byId(page, 'channel-slack-connect')).toBeVisible();
  expect(recorder.updates.filter((u) => u.table === 'disconnect_channel')).toHaveLength(1);
});

for (const size of [PHONE, DESKTOP]) {
  test(`the post sheet fits at ${size.width} wide`, async ({ page }) => {
    await page.setViewportSize(size);
    await installFakes(page, { channels: CHANNELS_BOTH });
    await signIn(page);
    await openPostSheet(page);
    await expectNoSideScroll(page);
  });
}

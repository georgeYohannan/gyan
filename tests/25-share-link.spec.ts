/**
 * Share links: the only page in Gyan anybody can open without a login.
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. A LINK STOPS WORKING THE MOMENT IT SHOULD. Expired, turned off, or the whole account
 *      switched off -- each one, at once, with its own words. This is the promise the feature
 *      lives or dies by and the rules say to test it, so it is tested three ways.
 *   2. A shared page shows only what the owner allowed, and has no route to any other note.
 *   3. Making one is two choices and no more: how long, and whether the transcript is on it.
 *
 * WHAT IS NOT TESTED HERE BECAUSE IT CANNOT BE. What a shared page is ALLOWED to show is
 * decided by one SQL function the app cannot call, so these scripts can only check that the
 * page draws what it is given. The real proof is in scripts/db-check/02-behaviour-checks.sql,
 * which builds a Postgres and tries to get the transcript out of a link that hides it.
 */
import { expect, test, type Page } from '@playwright/test';

import { gotoApp, installFakes, openNote, signIn, SHARE_CODE } from './fixtures/fake-api';
import { DESKTOP, PHONE, expectNoSideScroll } from './fixtures/nav';

/** Opens the note's More menu and the Share a link panel. */
async function openShare(page: Page) {
  await openNote(page);
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-share-link').click();
  await expect(page.getByTestId('share-create')).toBeVisible();
}

/**
 * Opens a shared page as a stranger would: with nothing signed in.
 *
 * The sign-in is cleared from the browser's own storage, which is where Gyan keeps it on the
 * web, so this really is the logged-out case and not a signed-in person looking at their own
 * link. Both have to work, and they are different things.
 */
async function openAsStranger(page: Page, token = SHARE_CODE) {
  await page.evaluate(() => {
    try {
      window.localStorage.clear();
      window.sessionStorage.clear();
    } catch {
      /* a browser that refuses is still a browser with no session in it */
    }
  });
  await page.context().clearCookies();
  await gotoApp(page, `/s/${token}`);
}

test('making a link: two choices, and the link comes back ready to copy', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openShare(page);

  // What the page promises before anything is made.
  await expect(page.getByText(/no Gyan account/)).toBeVisible();
  await expect(page.getByText(/The recording is never\s+shared/)).toBeVisible();
  // And the thing that surprises people, said where they will read it.
  await expect(page.getByText(/a highlight quotes it/)).toBeVisible();

  await page.getByTestId('share-days-30').click();
  await page.getByTestId('share-with-transcript').click();
  await page.getByTestId('share-create').click();

  await expect(page.getByTestId('share-fresh-url')).toContainText(`/s/${SHARE_CODE}`);
  const asked = recorder.functionCalls.filter((c) => c.name === 'create_share_link');
  expect(asked).toHaveLength(1);
  expect((asked[0].body as Record<string, unknown>).p_include_transcript).toBe(true);
});

test('the transcript is left off unless it is asked for', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openShare(page);

  await expect(page.getByTestId('share-with-transcript')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('share-create').click();

  const asked = recorder.functionCalls.filter((c) => c.name === 'create_share_link');
  expect((asked[0].body as Record<string, unknown>).p_include_transcript).toBe(false);
});

test('a link that is open shows the owner’s choices and can be turned off', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openShare(page);
  await page.getByTestId('share-create').click();
  await expect(page.getByTestId('share-existing')).toBeVisible();

  await expect(page.getByText('No transcript')).toBeVisible();
  await expect(page.getByText('Not opened yet')).toBeVisible();

  await page.getByTestId('share-revoke-share-1').click();
  await expect(page.getByText('Turned off')).toBeVisible();
  expect(recorder.functionCalls.filter((c) => c.name === 'revoke_share_link')).toHaveLength(1);
  // And a turned-off link offers no Copy, because copying a dead address helps nobody.
  await expect(page.getByTestId('share-copy-share-1')).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// Opening a shared page as somebody with no Gyan account
// ---------------------------------------------------------------------------

test('a live link opens for a stranger and shows the note', async ({ page }) => {
  await installFakes(page, {
    shareLinks: [
      {
        id: 'share-1',
        token: SHARE_CODE,
        include_transcript: true,
        expires_at: '2099-01-01T00:00:00Z',
        revoked_at: null,
        view_count: 0,
        last_viewed_at: null,
        created_at: '2026-12-16T09:00:00Z',
      },
    ],
  });
  await signIn(page);
  await openAsStranger(page);

  await expect(page.getByTestId('shared-note-body')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('A shared note. You are looking at one note somebody chose to show you.')).toBeVisible();
  await expect(page.getByTestId('shared-summary')).toBeVisible();
  await expect(page.getByTestId('shared-transcript')).toBeVisible();
});

/** THE ONE THAT MATTERS: no route out of this page into anybody's account. */
test('a shared page has no way to reach any other note', async ({ page }) => {
  await installFakes(page, {
    shareLinks: [
      {
        id: 'share-1',
        token: SHARE_CODE,
        include_transcript: true,
        expires_at: '2099-01-01T00:00:00Z',
        revoked_at: null,
        view_count: 0,
        last_viewed_at: null,
        created_at: '2026-12-16T09:00:00Z',
      },
    ],
  });
  await signIn(page);
  await openAsStranger(page);
  await expect(page.getByTestId('shared-note-body')).toBeVisible({ timeout: 20_000 });

  for (const where of ['nav-home', 'nav-search', 'nav-new-note', 'nav-ask', 'nav-settings', 'note-more', 'note-back']) {
    await expect(page.getByTestId(where)).toHaveCount(0);
  }
  // No player either: a share link never carries the recording.
  await expect(page.getByTestId('note-player')).toHaveCount(0);
  // And nothing on it can be pressed.
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('a link that hides the transcript says so, and not one spoken line is on the page', async ({ page }) => {
  await installFakes(page, {
    shareLinks: [
      {
        id: 'share-1',
        token: SHARE_CODE,
        include_transcript: false,
        expires_at: '2099-01-01T00:00:00Z',
        revoked_at: null,
        view_count: 0,
        last_viewed_at: null,
        created_at: '2026-12-16T09:00:00Z',
      },
    ],
  });
  await signIn(page);
  await openAsStranger(page);

  await expect(page.getByTestId('shared-no-transcript')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('shared-transcript')).toHaveCount(0);
  await expect(page.getByText('It still feels slow on my phone when I tap Sign up.')).toHaveCount(0);
  // The summary is still there: that is what the owner chose to share.
  await expect(page.getByTestId('shared-summary')).toBeVisible();
});

// ---------------------------------------------------------------------------
// The three ways a link stops working, each at once and each in its own words
// ---------------------------------------------------------------------------

test('an EXPIRED link stops working at once, and says it expired', async ({ page }) => {
  await installFakes(page, {
    shareView: {
      ok: false,
      reason: 'expired',
      message: 'This link has expired. Ask whoever sent it for a new one.',
    },
  });
  await signIn(page);
  await openAsStranger(page);

  await expect(page.getByTestId('shared-note-problem')).toBeVisible({ timeout: 20_000 });
  // By ROLE, not by words: the heading and the sentence under it begin the same way, so an
  // unscoped look finds two and Playwright refuses to guess which.
  await expect(page.getByRole('heading', { name: 'This link has expired' })).toBeVisible();
  // Not one word of the note comes back with the refusal.
  await expect(page.getByTestId('shared-note-body')).toHaveCount(0);
  await expect(page.getByText('Weekly team call')).toHaveCount(0);
});

test('a link TURNED OFF stops working at once, and says who turned it off', async ({ page }) => {
  await installFakes(page, {
    shareView: {
      ok: false,
      reason: 'turned_off',
      message: 'This link has been turned off by its owner. Ask them for a new one.',
    },
  });
  await signIn(page);
  await openAsStranger(page);

  await expect(page.getByRole('heading', { name: 'This link has been turned off' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('shared-note-body')).toHaveCount(0);
});

test('an address nobody ever made does not work, and says nothing about what exists', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openAsStranger(page, 'ff'.repeat(32));

  await expect(page.getByRole('heading', { name: 'This link does not work' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('shared-note-body')).toHaveCount(0);
});

test('a dead link offers no way into Gyan at all', async ({ page }) => {
  await installFakes(page, {
    shareView: { ok: false, reason: 'expired', message: 'Gone.' },
  });
  await signIn(page);
  await openAsStranger(page);

  await expect(page.getByTestId('shared-note-problem')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link')).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// The account switch
// ---------------------------------------------------------------------------

test('with sharing switched off for the account, the entry is there and says why', async ({ page }) => {
  await installFakes(page, { sharingAllowed: false });
  await signIn(page);
  await openNote(page);
  await page.getByTestId('note-more').click();

  const entry = page.getByTestId('note-share-link');
  await expect(entry).toBeVisible();
  await expect(entry).toBeDisabled();
  await expect(page.getByText(/Link sharing is switched off for this account/)).toBeVisible();
});

test('the owner can switch sharing off for the whole account, from Settings', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('settings-row-data').click();

  await page.getByTestId('data-sharing').click();
  await expect(page.getByText(/Anybody on this account can make a view-only link/)).toBeVisible();
  await page.getByTestId('data-sharing-toggle').click();

  await expect(page.getByText(/every link anybody has already made stops working at once/)).toBeVisible();
  const saved = recorder.functionCalls.filter((c) => c.name === 'save_sharing_settings');
  expect(saved).toHaveLength(1);
  expect((saved[0].body as Record<string, unknown>).p_allowed).toBe(false);
});

test('a teammate who does not own the account is told they cannot change it', async ({ page }) => {
  await installFakes(page, { sharingIsOwner: false });
  await signIn(page);
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('settings-row-data').click();
  await page.getByTestId('data-sharing').click();

  await expect(page.getByTestId('data-sharing-toggle')).toHaveCount(0);
  await expect(page.getByText('Only the account owner can change this.').first()).toBeVisible();
});

test('a shared page reads well on a phone and on a wide window', async ({ page }) => {
  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    await installFakes(page, {
      shareLinks: [
        {
          id: 'share-1',
          token: SHARE_CODE,
          include_transcript: true,
          expires_at: '2099-01-01T00:00:00Z',
          revoked_at: null,
          view_count: 0,
          last_viewed_at: null,
          created_at: '2026-12-16T09:00:00Z',
        },
      ],
    });
    // No sign-in at all: this is a page for people who have never had one.
    await gotoApp(page, `/s/${SHARE_CODE}`);
    await expect(page.getByTestId('shared-note-body')).toBeVisible({ timeout: 20_000 });
    await expectNoSideScroll(page);
  }
});

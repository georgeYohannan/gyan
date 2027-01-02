/**
 * Does the LIVE website actually work? About twenty checks, at phone and desktop width.
 *
 * READ THIS BEFORE CHANGING ANYTHING HERE. These checks are not a small version of the suite in
 * tests/*.spec.ts and must never grow into one. Those ~1,300 checks answer "does the app behave
 * correctly", against a local server with every network call faked, for free, identically every
 * time. These answer a different and much narrower question -- "is the thing on the internet
 * serving the right build, against the right database, and can a brand new person actually use
 * it" -- against the real site, with real money leaving real accounts at Deepgram, Claude and
 * OpenAI on every run.
 *
 * So the rule here is: check the things that can only be wrong in production. The build it is
 * serving, the database it is pointed at, the headers a browser really receives, HTTPS, and one
 * single journey all the way through from nothing to a real summary. Anything that could be
 * checked locally belongs in the other suite, where it is free.
 *
 * ABOUT THE ASSERTIONS ON THE SUMMARY. The summary is written by Claude and is different every
 * time, so these check its SHAPE -- that the sections appear and that there are words in them --
 * and never its wording. A check that expected particular sentences would fail on a perfectly
 * good summary, which is worse than no check at all.
 */
import { expect, test } from '@playwright/test';

import { throwaway } from './throwaway-account';

const SITE = (process.env.GYAN_LIVE_URL ?? '').replace(/\/+$/, '');
const SUPABASE = (process.env.GYAN_LIVE_SUPABASE_URL ?? '').replace(/\/+$/, '');

/** No sideways scroll. Copied in spirit from tests/fixtures/nav.ts, which these cannot import. */
async function expectNoSideScroll(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  // One pixel, not zero: sub-pixel rounding leaves a hairline nobody can see or scroll.
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe('the address itself', () => {
  test('answers over HTTPS and serves the app', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBeLessThan(400);
    expect(page.url().startsWith('https://')).toBe(true);
    // Not a host error page, not a holding page: the app's own first screen.
    await expect(page.getByRole('heading', { name: /Welcome back|Your notes/ })).toBeVisible();
  });

  test('plain http:// is sent to https://', async ({ request }) => {
    const plain = await request.get(`${SITE.replace(/^https:/, 'http:')}/`, { maxRedirects: 0 }).catch(() => null);
    // A host that refuses plain http outright is at least as good as one that redirects.
    if (plain === null) return;
    expect(plain.status()).toBeGreaterThanOrEqual(300);
    expect(plain.status()).toBeLessThan(400);
    expect(plain.headers()['location'] ?? '').toMatch(/^https:\/\//);
  });

  test('THE SITE IS POINTED AT THE RIGHT DATABASE', async ({ page }) => {
    // The single most important thing on this page, and the one that cannot be checked from a
    // developer's machine: the address baked into the build that the internet is serving. A
    // build made against the test project is a permanent test-project build (Metro bakes these
    // values in), so this is how we know the promotion did not ship the wrong one.
    await page.goto('/');
    const policy = await page.evaluate(
      () => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '',
    );
    const fromHeader = (await (await page.request.get('/')).headers())['content-security-policy'] ?? '';
    const host = new URL(SUPABASE).host;
    expect(`${policy} ${fromHeader}`).toContain(host);
    // And not the other project, nor the test harness's made-up address.
    expect(`${policy} ${fromHeader}`).not.toContain('fake.supabase.co');
  });
});

test.describe('the headers a browser really receives', () => {
  test('every header from prompt 11 arrives', async ({ request }) => {
    const response = await request.get('/');
    const headers = response.headers();

    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(headers['strict-transport-security'] ?? '').toMatch(/max-age=\d{8,}/);

    const permissions = headers['permissions-policy'] ?? '';
    expect(permissions).toContain('camera=()');
    expect(permissions).toContain('geolocation=()');
    // The microphone is deliberately ON. Recording is the product.
    expect(permissions).toContain('microphone=(self)');

    const policy = headers['content-security-policy'] ?? '';
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(policy).toContain("form-action 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    // The line the whole policy leans on. Two other lines say 'unsafe-inline', and the stated
    // reason that is acceptable is that an injected script would have nowhere to send what it
    // took -- so a wildcard here would cancel the argument, since anybody can make a free
    // Supabase project and get an address at that domain.
    expect(policy).not.toMatch(/\*\.supabase\.co/);
    // 'unsafe-eval' belongs to the development bundler and must never reach the live site.
    expect(policy).not.toContain('unsafe-eval');
  });

  test('Gyan cannot be put inside another website', async ({ request }) => {
    const headers = (await request.get('/')).headers();
    // Either form is fine. The host converts X-Frame-Options into the policy, which its own
    // documentation says it does, and frame-ancestors is the one current browsers obey.
    const framed =
      headers['x-frame-options'] === 'DENY' ||
      (headers['content-security-policy'] ?? '').includes("frame-ancestors 'none'");
    expect(framed).toBe(true);
  });
});

test.describe('a brand new person', () => {
  test('can reach the sign up screen and send a sign up', async ({ page }) => {
    await page.goto('/log-in');
    await page.getByRole('link', { name: 'Sign up' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expectNoSideScroll(page);

    // A real sign up, to an address that can never be delivered to, so this exercises the
    // production Auth settings and the production mailbox without reaching a person. It stops
    // at "check your email" -- no script can read an inbox, which is why the account the rest
    // of these checks use is made a different way. See throwaway-account.ts.
    const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    // CORRECTED 2026-12-31, over two runs, because the first correction was not enough.
    //
    // As written on 24 December this asked for a `Full name` box and a `Create account` button.
    // Neither has ever existed -- the screen is Email, Password and a button called `Sign up`.
    // The file was written against a production site that did not exist yet, so every selector
    // in it was a guess until something ran it.
    //
    // THEN, with those names fixed, it failed again: `getByLabel('Email')` matched TWICE. Expo
    // Router keeps the screen you came from mounted, so Log in and Sign up are both in the page
    // and both have an Email box. Every field here is therefore scoped to the Sign up screen by
    // its own testID, which is what `auth-form.tsx:155` puts there for exactly this reason.
    const form = page.getByTestId('auth-screen-sign-up');
    await form.getByTestId('auth-email').fill(`gyan-smoke-signup-${stamp}@gyan-smoke.invalid`);
    await form.getByTestId('auth-password').fill(`Smoke-${stamp}-aaaa!`);
    await form.getByTestId('auth-submit').click();

    // The real wording, and it lives in exactly one place: auth-form.tsx:133.
    await expect(page.getByText('Almost done. We sent a link to your email.')).toBeVisible({
      timeout: 60_000,
    });
  });
});

test.describe('the whole journey, signed in', () => {
  test('log in, make a note, get a REAL summary, log out', async ({ page }) => {
    // THE WHOLE TEST NEEDS LONGER THAN THE 180s EVERY OTHER CHECK HERE GETS, and on
    // 2026-12-31 it did not have it. Claude really writes this summary, so the one assertion
    // that waits for it is allowed 150s by itself -- and the generous waits before it (logging
    // in, the consent notice, the note appearing, the Summary tab) add up to more than the
    // remaining 30s. The run that found this reached a finished note, status Ready, with a real
    // summary and a Key points heading on the screen, and was then killed by the clock: a pass
    // reported as a failure, which is the worst of both. Budgeted for the sum of its own waits.
    test.setTimeout(600_000);

    const account = throwaway();

    // ---- log in -------------------------------------------------------------------------
    await page.goto('/log-in');
    await page.getByLabel('Email').fill(account.email);
    await page.getByLabel('Password').fill(account.password);
    await page.getByRole('button', { name: 'Log in' }).click();

    const understand = page.getByRole('button', { name: 'I understand' });
    const home = page.getByTestId('home-screen');
    await understand.or(home).first().waitFor({ timeout: 90_000 });
    if (await understand.isVisible()) await understand.click();
    await home.waitFor({ timeout: 90_000 });
    await expectNoSideScroll(page);

    // ---- make a note from pasted text ------------------------------------------------------
    // Pasted text, not a recording: it needs no microphone, costs nothing at Deepgram, and still
    // exercises the part that matters here -- the summarize function, the Claude key, and the
    // database rules on a brand new account.
    await page.getByTestId('home-new-note').click();
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Title (optional)').fill('Live check');
    await page.getByLabel('Your text').fill(
      'Priya said the sign up screen is slow on phones and she will send the test plan on Friday. ' +
        'We decided to ship it anyway and fix the speed next week. Nobody has written the release ' +
        'note yet, and Sam asked who should own that.',
    );
    await page.getByRole('button', { name: 'Add note' }).click();

    // Back on Home, with the new note on it.
    await expect(page.getByRole('heading', { name: 'Your notes' })).toBeVisible({ timeout: 60_000 });
    const note = page.getByText('Live check').first();
    await expect(note).toBeVisible({ timeout: 60_000 });

    // ---- a real summary, written by the real Claude ----------------------------------------
    await note.click();
    await expect(page.getByRole('tab', { name: 'Summary' })).toBeVisible({ timeout: 60_000 });

    // Claude is writing this one for real, so it takes longer than a faked one and says
    // something different every time. The shape is what gets checked, never the words.
    const keyPoints = page.getByRole('heading', { name: 'Key points' });
    await expect(keyPoints).toBeVisible({ timeout: 150_000 });
    await expect(page.getByRole('heading', { name: 'Action items' })).toBeVisible();

    // There are actual words under it, rather than an empty shell.
    const summaryText = await page.getByTestId('summary-tab').innerText().catch(async () => page.innerText('body'));
    expect(summaryText.length).toBeGreaterThan(80);

    await expectNoSideScroll(page);

    // ---- log out ---------------------------------------------------------------------------
    await page.goto('/settings');
    await page.getByRole('button', { name: /Log out/ }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible({ timeout: 60_000 });
  });
});

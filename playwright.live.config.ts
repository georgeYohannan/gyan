import os from 'os';
import path from 'path';

import { defineConfig, devices } from '@playwright/test';

/**
 * The checks that run against the REAL, LIVE website.
 *
 * These are a different thing from `playwright.config.ts` and deliberately so. That one starts a
 * web server on this computer, builds the app with a made-up Supabase address
 * (`https://fake.supabase.co`) and answers every network call with invented data, so its ~1,300
 * checks cost nothing and are the same every time. Nothing in it touches a real project.
 *
 * This one has no web server, no fakes and no invented data. It opens an address on the internet
 * with a real browser, signs in to a real account, and spends real money at Deepgram, Claude and
 * OpenAI -- a few cents a run. There are about twenty checks here rather than 1,300, and that is
 * the right number: these answer "is the live site actually working", which is a small question
 * with an expensive answer, while the other suite answers "does the app behave correctly", which
 * is an enormous question with a free one.
 *
 * Run it with:
 *     npm run e2e:live
 *
 * It needs four settings, and refuses to start without them -- see tests/live/throwaway-account.ts
 * and docs/runbook.md.
 */
const SITE = process.env.GYAN_LIVE_URL;

export default defineConfig({
  testDir: './tests/live',
  // A live site over a real network is slower than localhost, and a real summary is written by
  // Claude while the browser waits.
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  /**
   * ONE RETRY, and the account is made outside the tests because of it.
   *
   * A live site can have a bad moment that is nothing to do with this code -- a cold start, a
   * slow region, a dropped connection. Without a retry those become "production is broken" at
   * three in the morning. With one, a genuine failure still fails twice and is still reported.
   * The account is created in globalSetup rather than per test so a retry cannot leave a second
   * throwaway account behind in production.
   */
  retries: 1,
  reporter: [['list']],
  outputDir: path.join(os.tmpdir(), 'gyan-playwright-live'),
  globalSetup: require.resolve('./tests/live/global-setup.ts'),
  globalTeardown: require.resolve('./tests/live/global-teardown.ts'),
  use: {
    baseURL: SITE,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    colorScheme: 'dark',
  },
  projects: [
    // BOTH WIDTHS, both always. Unlike the local suite, where phone width is opt-in because it
    // doubles a 45-minute run, this one is twenty checks: there is no reason not to run both,
    // and the founder uses Gyan on a phone.
    {
      name: 'phone',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
    },
  ],
});

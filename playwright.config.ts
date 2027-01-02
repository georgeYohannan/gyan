import os from 'os';
import path from 'path';

import { defineConfig, devices } from '@playwright/test';

/**
 * Browser scripts that click through the web app like a person does.
 *
 * They never touch the real Supabase project and never call a paid service: tests/fixtures/fake-api.ts
 * answers every call with fake data. So these scripts cost nothing and are safe to run any time.
 * Run them with:  npm run e2e
 * The real end to end check (with real AI) is the hand checklist in docs/testing/prompt-6.md.
 */
/**
 * The port the scripts run the web app on.
 * 8081 is Expo's usual one. Set GYAN_E2E_PORT to something else to run the scripts while your
 * own `npx expo start` is already using 8081.
 */
const PORT = Number(process.env.GYAN_E2E_PORT ?? 8081);

export default defineConfig({
  testDir: './tests',
  // EVERYTHING EXCEPT tests/live, WHICH IS A DIFFERENT SUITE ENTIRELY.
  //
  // These scripts are the cheap ones: they never touch the real Supabase project, never call a
  // paid service, and answer every request from tests/fixtures/fake-api.ts. `tests/live` is the
  // opposite -- it drives the REAL website with a throwaway account, needs GYAN_LIVE_URL and a
  // service key, and has its own config, its own global setup that makes and deletes that
  // account, and its own much longer timeouts.
  //
  // Without this line `testDir: './tests'` swept the live specs in too, so `npm run e2e` ended
  // with three failures that were nothing to do with the app: with no GYAN_LIVE_URL the baseURL
  // is localhost, and "answers over HTTPS and serves the app" cannot pass against a dev server.
  // Found on 2026-12-31 while re-running the whole suite, and it is not a new fault -- the live
  // specs have had their own config since the day they were written.
  testIgnore: '**/live/**',
  // Metro builds the web app on the first page load, which is slow the first time.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  // ONE RETRY EVERYWHERE, not only on a build server, and it is the trace setting below that
  // asks for it rather than flaky app code.
  retries: 1,
  reporter: [['list']],
  // Keep traces and screenshots OUTSIDE the project. The app's builder (Metro) watches this
  // folder, and files appearing in it mid-run make it rebuild, which breaks the open pages.
  outputDir: path.join(os.tmpdir(), 'gyan-playwright'),
  use: {
    baseURL: `http://localhost:${PORT}`,
    // 'on-first-retry', NOT 'retain-on-failure'. The difference is what happens on the ~500
    // scripts that pass: retain-on-failure RECORDS a trace for every one of them and throws it
    // away afterwards, and over an hour-long run this machine twice had Playwright fail to find
    // a trace chunk it had just written -- `browserContext.close: ENOENT ... recording8.trace`
    // -- which failed SIX tests whose own assertions had all passed, in a different six each
    // time. The cause is in Playwright's artifact handling and is not understood here, so this
    // is a mitigation and is written down as one: recording only on a retry means a passing run
    // writes no traces at all, and anything that genuinely fails still gets one on its second
    // attempt. A test that passes on retry is reported as flaky rather than quietly green.
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    colorScheme: 'dark',
  },
  projects: [
    // A SECOND PASS AT PHONE WIDTH, off unless asked for: GYAN_E2E_PHONE=1 npx playwright test
    //
    // 29 of the 33 spec files already call `page.setViewportSize(PHONE)` inside the tests that
    // care, and `expectNoSideScroll` runs in every one of them -- so phone width is covered
    // test by test rather than run by run, and that is the right default: it puts the check
    // where somebody decided it mattered.
    //
    // What it does NOT cover is the other 400-odd tests, which run at desktop width and would
    // behave differently at 390 if a layout broke. This project runs the WHOLE suite at phone
    // width so that question can be answered, and it is opt-in because it roughly doubles a
    // 45-minute run. Added 2026-12-22 by the second review round, which ran it once.
    //
    // It is listed FIRST so that `--project` with no argument is unambiguous, and the ordinary
    // run is unaffected because the array is filtered below.
    ...(process.env.GYAN_E2E_PHONE === '1'
      ? [
          {
            name: 'phone',
            use: {
              ...devices['Desktop Chrome'],
              viewport: { width: 390, height: 844 },
              permissions: ['microphone'],
              launchOptions: {
                args: [
                  '--use-fake-device-for-media-stream',
                  '--use-fake-ui-for-media-stream',
                  '--autoplay-policy=no-user-gesture-required',
                  '--auto-accept-this-tab-capture',
                ],
              },
            },
          },
        ]
      : []),
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // The microphone is granted up front, so no script has to click a browser prompt that
        // is drawn outside the page.
        permissions: ['microphone'],
        launchOptions: {
          args: [
            // A fake microphone that really makes a sound, so the level check in
            // src/lib/browser-capture.web.ts is measuring something rather than being stubbed.
            '--use-fake-device-for-media-stream',
            // Answers the browser's own camera and microphone prompts, which are drawn outside
            // the page and cannot be clicked by a script.
            '--use-fake-ui-for-media-stream',
            '--autoplay-policy=no-user-gesture-required',
            // THE ONE THAT MAKES RECORDING TESTABLE AT ALL. getDisplayMedia normally opens a
            // picker that no script can touch -- the person has to choose the tab themselves,
            // every time, and the spec says so plainly. This flag makes Chromium accept a
            // capture of the current tab without the picker, so the scripts drive the REAL
            // getDisplayMedia and get a real audio track back. Measured before relying on it:
            // audio tracks arrive, levels are well above the silence floor, and a mixed stream
            // really records as audio/webm;codecs=opus.
            '--auto-accept-this-tab-capture',
          ],
        },
      },
    },
  ],
  webServer: {
    // --clear wipes Metro's cache first. Without it, a bundle left over from before new files
    // were added gives a "Requiring unknown module" error (see docs/testing/prompt-4.md).
    // The settings are written into the command itself rather than passed alongside it,
    // because that is the one way there is no doubt they reached the bundler: Metro writes
    // every EXPO_PUBLIC_ value into the bundle as it builds, from its own environment.
    command:
      // Metro holds every module it has bundled in memory, and this suite keeps one server up
      // for the whole run. Around the 430th test it reaches the (public) screens, which are
      // bundled lazily and so are built for the first time twenty-five minutes in -- and on
      // Node's default heap that build is what tips it over. The server dies, and every test
      // after it fails on a refused connection rather than on anything it was testing. Raising
      // the heap costs nothing: it is a ceiling, not an allocation.
      `NODE_OPTIONS=--max-old-space-size=8192 ` +
      `EXPO_NO_DOTENV=1 ` +
      `EXPO_PUBLIC_SUPABASE_URL=https://fake.supabase.co ` +
      `EXPO_PUBLIC_SUPABASE_KEY=fake-key-for-the-browser-scripts ` +
      `EXPO_PUBLIC_GYAN_TEST_TOOLS=0 ` +
      `npx expo start --web --port ${PORT} --clear`,
    url: `http://localhost:${PORT}`,
    // NOT reused. A server that is already running was started with somebody's own
    // settings and possibly an older bundle, and these scripts are supposed to be testing a
    // normal build with known settings. Set GYAN_E2E_PORT to run while a dev server is up.
    reuseExistingServer: false,
    timeout: 180_000,
    // Normal bundling chatter is hidden, but anything the server says on its way out is not.
    // When it died mid-run both streams were thrown away, so a run that ended in two hundred
    // refused connections said nothing at all about why -- the reason had been discarded.
    stdout: 'ignore',
    stderr: 'pipe',
  },
});

/**
 * Takes the screenshots used in the in-app help, at phone width (390) and web width (1280).
 * Fake data only: no real email, no real name, no key, no password is ever on screen.
 * Run with:  npm run e2e:shots
 */
import { expect, test } from '@playwright/test';

import {
  ASK_MESSAGES,
  CHANNELS_SLACK,
  CHAT_MESSAGES,
  DELETE_CHECK,
  FAKE_CALENDAR,
  FAKE_RESET_CODE,
  gotoApp,
  PLAN_GRANT_ENDING,
  installFakes,
  MIND_MAP_TREE,
  noteRow,
  openNote,
  PLAN_PRO,
  signIn,
  type FakeData,
} from './fixtures/fake-api';
import { byId, goTo } from './fixtures/nav';

const IMAGES = 'docs/help/images';
// Each picture gets a tall enough window to show the whole thing, with no empty space below.
const WIDTHS = [
  { name: 390, width: 390, full: 1200, short: 700 },
  { name: 1280, width: 1280, full: 1180, short: 600 },
] as const;

/** One screenshot of the note page at one width. */
async function shoot(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  data: Partial<FakeData>,
) {
  await page.setViewportSize(size);
  await installFakes(page, data);
  await signIn(page);
  await openNote(page);
  // Wait for the thing the picture is meant to show before taking it.
  await expect(page.getByRole('tab', { name: 'Summary' })).toBeVisible();
  await page.waitForTimeout(600); // let the fonts settle
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

for (const w of WIDTHS) {
  test(`the Summary tab at ${w.name} pixels`, async ({ page, context }) => {
    await shoot({ page, context }, `note-summary-${w.name}.png`, { width: w.width, height: w.full }, {});
  });

  test(`an empty Summary tab at ${w.name} pixels`, async ({ page, context }) => {
    await shoot({ page, context }, `note-summary-empty-${w.name}.png`, { width: w.width, height: w.short }, {
      notes: [noteRow({ status: 'summarizing' })],
      summary: null,
      actionItems: [],
    });
  });

  test(`a Failed note at ${w.name} pixels`, async ({ page, context }) => {
    await shoot({ page, context }, `note-failed-${w.name}.png`, { width: w.width, height: w.short }, {
      notes: [
        noteRow({
          status: 'failed',
          error_message: 'Gyan could not write a summary for this note. Please tap Retry summary.',
        }),
      ],
      summary: null,
      actionItems: [],
    });
  });
}

/**
 * One screenshot of the note page with the chat panel open.
 * `cite` taps a passage number first, so the picture shows a lit-up transcript line instead.
 */
async function shootChat(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  data: Partial<FakeData>,
  options: { cite?: boolean } = {},
) {
  await page.setViewportSize(size);
  await installFakes(page, data);
  await signIn(page);
  await openNote(page);

  await page.getByTestId('note-tab-chat').click();
  await expect(page.getByTestId('note-chat')).toBeVisible();

  if (options.cite) {
    await page.getByRole('link', { name: 'Go to the line at 1:05' }).click();
    await expect(page.getByLabel(/Highlighted/)).toBeVisible();
  }

  await page.waitForTimeout(700); // let the panel finish sliding and the fonts settle
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

/**
 * One screenshot of the Mind map tab at one width.
 *
 * `open` opens a branch first, and `topic` taps one so the panel of words behind it is in the
 * picture -- which is the half of the feature a picture has to show, because a tree of boxes
 * on its own does not explain what tapping one does.
 */
async function shootMindMap(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  data: Partial<FakeData>,
  options: { open?: string; topic?: string } = {},
) {
  await page.setViewportSize(size);
  await installFakes(page, data);
  await signIn(page);
  await openNote(page);

  await page.getByTestId('note-tab-mind-map').click();
  if (options.open) {
    await page.getByTestId(`mind-map-node-${options.open}-toggle`).click();
  }
  if (options.topic) {
    await page.getByTestId(`mind-map-node-${options.topic}`).click();
    await expect(page.getByTestId('mind-map-open-transcript')).toBeVisible();
  } else if (data.mindMap) {
    await expect(page.getByTestId('mind-map-node-0')).toBeVisible();
  } else {
    await expect(page.getByTestId('mind-map-draw')).toBeVisible();
  }

  await page.waitForTimeout(700); // let the panel finish sliding and the fonts settle
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

const SAVED_MAP = { language: 'en', tree: MIND_MAP_TREE };

for (const w of WIDTHS) {
  test(`the mind map at ${w.name} pixels`, async ({ page, context }) => {
    await shootMindMap({ page, context }, `note-mind-map-${w.name}.png`, { width: w.width, height: w.full }, {
      mindMap: SAVED_MAP,
    }, { open: '0.0' });
  });

  // A topic that is on screen in the map's OPENING state, deliberately. Reaching for one
  // further in made the browser scroll the map's own window to get at it, so the picture
  // showed the map already dragged half out of view -- true of that moment, and a confusing
  // thing to put in the help.
  test(`a mind map topic opened at ${w.name} pixels`, async ({ page, context }) => {
    await shootMindMap({ page, context }, `note-mind-map-topic-${w.name}.png`, { width: w.width, height: w.full }, {
      mindMap: SAVED_MAP,
    }, { topic: '0.1' });
  });

  test(`a note with no mind map yet at ${w.name} pixels`, async ({ page, context }) => {
    await shootMindMap({ page, context }, `note-mind-map-empty-${w.name}.png`, { width: w.width, height: w.short }, {});
  });
}

for (const w of WIDTHS) {
  // Taller than the other pictures on purpose. The chat is a TAB now, so it fills the window
  // and scrolls itself to the newest message -- in a short window that cut the question off
  // the top and left a picture of an answer to nothing.
  test(`the chat with a conversation at ${w.name} pixels`, async ({ page, context }) => {
    await shootChat({ page, context }, `note-chat-${w.name}.png`, { width: w.width, height: w.full }, {
      chatMessages: CHAT_MESSAGES,
    });
  });

  test(`the chat with its suggested questions at ${w.name} pixels`, async ({ page, context }) => {
    await shootChat({ page, context }, `note-chat-empty-${w.name}.png`, { width: w.width, height: w.full }, {});
  });

  test(`a highlighted transcript line at ${w.name} pixels`, async ({ page, context }) => {
    await shootChat(
      { page, context },
      `note-chat-cited-${w.name}.png`,
      { width: w.width, height: w.short },
      { chatMessages: CHAT_MESSAGES },
      { cite: true },
    );
  });
}

/**
 * One screenshot of the note page with a translation on it.
 *
 * `stop` says how far to go:
 *  - 'picker'   the language list, open
 *  - 'translated' the translated words, with the "Translated by AI" label
 *  - 'original' the same note after tapping Show original
 */
async function shootTranslate(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  options: { stop: 'picker' | 'translated' | 'original'; language?: string; tab?: 'Summary' | 'Transcript' },
) {
  const language = options.language ?? 'Spanish, Español';
  await page.setViewportSize(size);
  await installFakes(page);
  await signIn(page);
  await openNote(page);

  if (options.tab === 'Transcript') await page.getByRole('tab', { name: 'Transcript' }).click();
  const tab = (options.tab ?? 'Summary').toLowerCase();
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-translate').click();
  await expect(page.getByRole('heading', { name: `Translate this ${tab}` })).toBeVisible();

  if (options.stop !== 'picker') {
    await page.getByRole('radio', { name: language }).click();
    await expect(page.getByText(/Translated by AI/)).toBeVisible();
    if (options.stop === 'original') {
      await page.getByRole('button', { name: 'Show original' }).click();
      await expect(page.getByRole('button', { name: 'Show translation' })).toBeVisible();
    }
  }

  await page.waitForTimeout(700); // let the panel finish sliding and the fonts settle
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

for (const w of WIDTHS) {
  test(`the language list at ${w.name} pixels`, async ({ page, context }) => {
    await shootTranslate({ page, context }, `language-picker-${w.name}.png`, { width: w.width, height: w.short }, {
      stop: 'picker',
    });
  });

  test(`a translated summary at ${w.name} pixels`, async ({ page, context }) => {
    await shootTranslate({ page, context }, `note-translated-${w.name}.png`, { width: w.width, height: w.full }, {
      stop: 'translated',
    });
  });

  test(`the Show original toggle at ${w.name} pixels`, async ({ page, context }) => {
    await shootTranslate({ page, context }, `note-original-${w.name}.png`, { width: w.width, height: w.full }, {
      stop: 'original',
    });
  });

  // Arabic, to check by eye that it reads right to left and that the letters join up.
  test(`an Arabic transcript at ${w.name} pixels`, async ({ page, context }) => {
    await shootTranslate({ page, context }, `note-translated-arabic-${w.name}.png`, { width: w.width, height: w.full }, {
      stop: 'translated',
      language: 'Arabic, العربية',
      tab: 'Transcript',
    });
  });

  // Hindi and Japanese, to check the fonts cover both scripts.
  test(`a Hindi summary at ${w.name} pixels`, async ({ page, context }) => {
    await shootTranslate({ page, context }, `note-translated-hindi-${w.name}.png`, { width: w.width, height: w.full }, {
      stop: 'translated',
      language: 'Hindi, हिन्दी',
    });
  });

  test(`a Japanese summary at ${w.name} pixels`, async ({ page, context }) => {
    await shootTranslate({ page, context }, `note-translated-japanese-${w.name}.png`, { width: w.width, height: w.full }, {
      stop: 'translated',
      language: 'Japanese, 日本語',
    });
  });
}

/** One screenshot of the Send recap dialog, open on a Ready note. */
async function shootRecap(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  data: Partial<FakeData> = {},
) {
  await page.setViewportSize(size);
  await installFakes(page, data);
  await signIn(page);
  await openNote(page);
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-send-recap').click();
  await expect(page.getByRole('heading', { name: 'Send recap' })).toBeVisible();
  await page.waitForTimeout(700); // let the panel finish sliding in
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

/** One screenshot of the Recap emails settings page. */
async function shootRecapSettings(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  data: Partial<FakeData> = {},
) {
  await page.setViewportSize(size);
  await installFakes(page, data);
  await signIn(page);
  // The recap settings live in Settings now, so this walks the way a person would.
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('settings-row-recaps').click();
  await expect(page.getByRole('heading', { name: 'Recap emails', level: 1 })).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

for (const w of WIDTHS) {
  test(`the Send recap dialog at ${w.name} pixels`, async ({ page, context }) => {
    await shootRecap({ page, context }, `recap-dialog-${w.name}.png`, { width: w.width, height: w.full });
  });

  test(`the Recap emails settings at ${w.name} pixels`, async ({ page, context }) => {
    await shootRecapSettings({ page, context }, `recap-settings-${w.name}.png`, {
      width: w.width,
      height: w.full,
    });
  });
}


/**
 * The five screens that had no generator at all until prompt 13.
 *
 * `design`, `login`, `signup`, `new-note` and `note-transcript` were taken BY HAND, so they
 * sat unchanged while the app moved underneath them. That is exactly the failure
 * docs/decisions.md records for Home's pictures in prompt 12, and a redesign is the worst
 * possible time for it: ten pictures would have quietly gone on showing the old layout while
 * the words beside them described the new one. Every help picture is made here now.
 */
/**
 * Skips a picture, out loud, when the test browser can produce no sound at all.
 *
 * Chromium's fake audio device is not dependable: measured working on this project's own machine
 * (a captured tab read 0.477, a mixed stream recorded as four real pieces) and silent later the
 * same day with no code changed. Without sound the app correctly refuses to start recording, so
 * there is nothing to photograph -- and a blank placeholder would look finished while teaching
 * nobody anything.
 */
async function requireWorkingAudio(page: import('@playwright/test').Page): Promise<void> {
  const peak = await page.evaluate(async () => {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioContext();
      const meter = context.createAnalyser();
      meter.fftSize = 2048;
      context.createMediaStreamSource(mic).connect(meter);
      const buffer = new Uint8Array(meter.fftSize);
      let loudest = 0;
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 100));
        meter.getByteTimeDomainData(buffer);
        let sum = 0;
        for (const byte of buffer) {
          const centred = (byte - 128) / 128;
          sum += centred * centred;
        }
        loudest = Math.max(loudest, Math.sqrt(sum / buffer.length));
      }
      mic.getTracks().forEach((t) => t.stop());
      return loudest;
    } catch {
      return 0;
    }
  });
  test.skip(peak <= 0.004, `This test browser produced no sound (measured ${peak.toFixed(5)}), so a recording cannot be started to photograph.`);
}

async function shootScreen(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  go: (page: import('@playwright/test').Page) => Promise<void>,
  options: { signedIn?: boolean; data?: Partial<FakeData> } = {},
) {
  await page.setViewportSize(size);
  // The fakes go in even for the signed-out screens, so Supabase is still intercepted and no
  // real address is ever called from a picture.
  await installFakes(page, options.data ?? {});
  if (options.signedIn !== false) await signIn(page);
  await go(page);
  await page.waitForTimeout(700); // let the fonts settle
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

for (const w of WIDTHS) {
  const size = { width: w.width, height: w.short };

  test(`the Log in screen at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `login-${w.name}.png`, size, async (p) => {
      await gotoApp(p, '/log-in');
      await expect(p.getByTestId('auth-screen-log-in')).toBeVisible();
    }, { signedIn: false });
  });

  test(`the Sign up screen at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `signup-${w.name}.png`, size, async (p) => {
      await gotoApp(p, '/sign-up');
      await expect(p.getByTestId('auth-screen-sign-up')).toBeVisible();
    }, { signedIn: false });
  });

  // --- access codes, grants and the waitlist (prompt 22.5) ---

  test(`the Sign up screen with a code box at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `signup-code-${w.name}.png`, size, async (p) => {
      await gotoApp(p, '/sign-up');
      await expect(p.getByTestId('auth-access-code')).toBeVisible();
    }, { signedIn: false, data: { inviteRequired: true } });
  });

  test(`the Waitlist screen at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `waitlist-${w.name}.png`, size, async (p) => {
      await gotoApp(p, '/waitlist');
      await expect(p.getByTestId('waitlist-screen')).toBeVisible();
    }, { signedIn: false, data: { inviteRequired: true } });
  });

  // The grant panel, which is the picture the help entry about a grant ending needs. Taken on
  // the plan whose grant is inside its last week, because "3 days left" in the attention colour
  // is the state somebody comes looking for help about.
  test(`Plan and billing with a grant ending at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `settings-plan-grant-${w.name}.png`, { width: w.width, height: w.full }, async (p) => {
      await gotoApp(p, '/settings/plan');
      await expect(p.getByTestId('settings-plan-grant')).toBeVisible();
    }, { data: { planAndUsage: PLAN_GRANT_ENDING } });
  });

  test(`the Forgot your password screen at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `forgot-password-${w.name}.png`, size, async (p) => {
      await gotoApp(p, '/forgot-password');
      await expect(p.getByTestId('forgot-password-screen')).toBeVisible();
    }, { signedIn: false });
  });

  // Short enough that the picture is the conversation and not a field of empty navy. Ask is
  // a chat that fills the window and scrolls to the newest message, so the window has to be
  // tall enough to hold the WHOLE conversation -- two messages here -- or the question is
  // scrolled off the top and the picture shows an answer to nothing.
  test(`the Ask screen with a conversation at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `ask-${w.name}.png`, { width: w.width, height: w.short }, async (p) => {
      await p.getByTestId('nav-ask').click();
      await expect(p.getByTestId('ask-chat')).toBeVisible();
      await expect(p.getByText(/In Weekly team call you promised/)).toBeVisible();
    }, { data: { askMessages: ASK_MESSAGES } });
  });

  // Short, because an empty chat has nothing to scroll: a tall window is all empty navy.
  test(`the empty Ask screen at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `ask-empty-${w.name}.png`, { width: w.width, height: w.short }, async (p) => {
      await p.getByTestId('nav-ask').click();
      await expect(p.getByTestId('ask-chat')).toBeVisible();
      await expect(p.getByRole('button', { name: 'What did I promise to do?' })).toBeVisible();
    });
  });

  test(`the New note screen at ${w.name} pixels`, async ({ page, context }) => {
    // With the meeting-bot switch ON, because that is what the founder's test account has and
    // what the help text now describes. Record is the only choice still dimmed.
    //
    // The plan is left as Free, so the meter and the words under it agree: a picture saying
    // "2 of 5" over "Free plan" while the plan was really Pro would be teaching somebody the
    // wrong thing about their own screen.
    await shootScreen(
      { page, context },
      `new-note-${w.name}.png`,
      // A window that fits THIS screen rather than one of the two shared heights: the tall one
      // left about six hundred points of empty navy under a phone picture, and the short one cut
      // the meter off on a wide window, where the choices sit higher but are no shorter.
      //
      // 700 was right until Record meeting made it five cards and pushed the meter under the
      // phone's navigation bar, which nobody noticed because the alt text still described a
      // meter the picture no longer had. Found on 2026-12-02 by looking at the picture.
      { width: w.width, height: w.name === 390 ? 880 : 760 },
      async (p) => {
        await p.getByTestId('nav-new-note').click();
        await expect(p.getByTestId('new-note-screen')).toBeVisible();
      },
      { data: { botEnabled: true } },
    );
  });

  // ---------------------------------------------------------------------------------------
  // Record meeting (prompt 14.6). Seven pictures, and one of them cannot be taken: the box
  // the browser puts up asking which tab to share is drawn OUTSIDE the page, so no screenshot
  // of Gyan can ever show it. That is why the help entry describes it in five numbered steps
  // instead, and why the founder's checklist asks them to read those steps against the real
  // box.
  // ---------------------------------------------------------------------------------------
  test(`the Record meeting confirmation at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `record-meeting-consent-${w.name}.png`,
      { width: w.width, height: w.name === 390 ? 900 : 760 },
      async (p) => {
        await gotoApp(p, '/record-meeting');
        await expect(p.getByTestId('record-meeting-screen')).toBeVisible();
        // Deliberately NOT ticked. The picture's whole point is that there is no Start button
        // yet: nothing can record before the confirmation.
        await expect(p.getByTestId('record-meeting-start')).toHaveCount(0);
      },
    );
  });

  test(`the Record meeting steps at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `record-meeting-steps-${w.name}.png`,
      { width: w.width, height: w.name === 390 ? 1000 : 820 },
      async (p) => {
        await gotoApp(p, '/record-meeting');
        await p.getByTestId('record-meeting-consent').click();
        await expect(p.getByTestId('record-meeting-steps')).toBeVisible();
      },
    );
  });

  // ---------------------------------------------------------------------------------------
  // RECORD: the people in the room with you (prompt 17).
  // ---------------------------------------------------------------------------------------
  test(`the Record screen at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `record-${w.name}.png`,
      { width: w.width, height: w.name === 390 ? 760 : 640 },
      async (p) => {
        await gotoApp(p, '/record');
        await expect(p.getByTestId('record-screen')).toBeVisible();
        await expect(p.getByTestId('record-start')).toBeVisible();
      },
      // Somebody who has recorded before: the one-line reminder, not the four-line confirmation.
      // This is the screen almost every recording starts from, so it is the one in the help.
      { data: { phoneConsentGiven: true } },
    );
  });

  test(`the Record confirmation at ${w.name} pixels`, async ({ page, context }) => {
    if (w.name !== 390) return;
    await shootScreen(
      { page, context },
      'record-consent-390.png',
      { width: 390, height: 900 },
      async (p) => {
        await gotoApp(p, '/record');
        await expect(p.getByTestId('record-consent')).toBeVisible();
        // Untickied on purpose: the picture is of the moment before anybody has agreed, which is
        // the moment the Record button does not exist.
        await expect(p.getByTestId('record-start')).toHaveCount(0);
      },
      { data: { phoneConsentGiven: false } },
    );
  });

  test(`Record while recording at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `record-recording-${w.name}.png`,
      { width: w.width, height: w.name === 390 ? 700 : 600 },
      async (p) => {
        await requireWorkingAudio(p);
        await gotoApp(p, '/record');
        await p.getByTestId('record-start').click();
        await expect(p.getByTestId('record-recording')).toBeVisible({ timeout: 25000 });
        // A few seconds in, so the timer reads something other than zero.
        await p.waitForTimeout(3500);
        // AND WAIT FOR THE METER TO BE LIT, which a timeout alone does not get you. The meter
        // shows the level AT THAT INSTANT, and ordinary speech has troughs in it -- so a picture
        // taken on a fixed delay catches a dead-looking row of grey blocks perhaps half the time,
        // which is what happened on 2026-12-14 and would have shipped a help picture teaching
        // people that a working recording looks like a flat meter. Waits for a block painted
        // brand blue rather than for a number, because what the picture has to show is the thing
        // somebody looks at.
        const litByNow = async () =>
          await p.evaluate(() => {
            const meter = document.querySelector('[data-testid="record-level"]');
            if (!meter) return 0;
            return [...meter.querySelectorAll('*')].filter(
              (el) => getComputedStyle(el).backgroundColor === 'rgb(0, 102, 255)',
            ).length;
          });

        let lit = 0;
        for (let tries = 0; tries < 30 && lit === 0; tries++) {
          lit = await litByNow();
          if (lit === 0) await p.waitForTimeout(400);
        }

        // SKIPPED RATHER THAN FAILED, and rather than shot anyway, for the reason
        // requireWorkingAudio gives above: Chromium's fake microphone is not dependable, and the
        // three outcomes here are a true picture, a false one, or no new picture. A false one is
        // the only unacceptable one, because the help picture is what somebody checks their own
        // screen against. Skipping keeps the picture that is already in the repo.
        test.skip(
          lit === 0,
          'The level meter never lit a single block, so this browser is hearing nothing or ' +
            'almost nothing from the fake microphone. The picture would have shown a flat grey ' +
            'meter during a working recording, which is not what this screen looks like, so the ' +
            'picture already in docs/help/images has been kept instead.',
        );
      },
      { data: { phoneConsentGiven: true } },
    );
  });

  test(`Record while sending at ${w.name} pixels`, async ({ page, context }) => {
    if (w.name !== 390) return;
    await shootScreen(
      { page, context },
      'record-sending-390.png',
      { width: 390, height: 600 },
      async (p) => {
        await requireWorkingAudio(p);
        await gotoApp(p, '/record');
        await p.getByTestId('record-start').click();
        await expect(p.getByTestId('record-recording')).toBeVisible({ timeout: 25000 });
        await p.waitForTimeout(2000);
        await p.getByTestId('record-stop').click();
        await expect(p.getByTestId('record-sending')).toBeVisible();
      },
      // The pieces cannot reach the bucket, which is what holds this screen still long enough to
      // photograph -- and is also the state the picture is for: a recording being sent.
      { data: { phoneConsentGiven: true, recordUploadFailures: 99 } },
    );
  });

  test(`Record meeting listening at ${w.name} pixels`, async ({ page, context }) => {
    if (w.name !== 390) return;
    await shootScreen(
      { page, context },
      'record-meeting-listening-390.png',
      { width: 390, height: 700 },
      async (p) => {
        await requireWorkingAudio(p);
        await gotoApp(p, '/record-meeting');
        await p.getByTestId('record-meeting-consent').click();
        await p.getByTestId('record-meeting-start').click();
        await expect(p.getByTestId('record-meeting-listening')).toBeVisible();
        // Caught mid-listen, before the verdict, which is the state this picture is of.
        await p.waitForTimeout(1200);
      },
    );
  });

  test(`Record meeting with a silent tab at ${w.name} pixels`, async ({ page, context }) => {
    if (w.name !== 390) return;
    // The meeting tab silent and the microphone audible, which is the state this picture is of.
    // The silence is supplied; the microphone has to be really working for the message to be
    // "nothing from the meeting tab" rather than "nothing at all".
    await page.addInitScript(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const context = new AudioContext();
        const destination = context.createMediaStreamDestination();
        const canvas = document.createElement('canvas');
        canvas.width = 2;
        canvas.height = 2;
        const video = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(1);
        const stream = new MediaStream();
        video.getVideoTracks().forEach((t) => stream.addTrack(t));
        destination.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        return stream;
      };
    });
    await shootScreen(
      { page, context },
      'record-meeting-silent-390.png',
      { width: 390, height: 760 },
      async (p) => {
        await requireWorkingAudio(p);
        await gotoApp(p, '/record-meeting');
        await p.getByTestId('record-meeting-consent').click();
        await p.getByTestId('record-meeting-start').click();
        await expect(p.getByTestId('record-meeting-problem')).toBeVisible({ timeout: 25000 });
      },
    );
  });

  test(`a recording in progress at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `record-meeting-recording-${w.name}.png`,
      { width: w.width, height: w.name === 390 ? 760 : 700 },
      async (p) => {
        await requireWorkingAudio(p);
        await gotoApp(p, '/record-meeting');
        await p.getByTestId('record-meeting-consent').click();
        await p.getByTestId('record-meeting-start').click();
        await expect(p.getByTestId('record-meeting-recording')).toBeVisible({ timeout: 25000 });
        // A few seconds on the clock, so the picture shows a timer that has been running rather
        // than one that reads 0:00.
        await expect(p.getByTestId('record-meeting-timer')).toHaveText(/0:0[5-9]/, { timeout: 15000 });
      },
    );
  });

  test(`a recording left behind by a closed tab at ${w.name} pixels`, async ({ page, context }) => {
    if (w.name !== 390) return;
    await shootScreen(
      { page, context },
      'record-meeting-unfinished-390.png',
      { width: 390, height: 900 },
      async (p) => {
        await expect(p.getByTestId('home-unfinished-recordings')).toBeVisible();
      },
      {
        data: {
          unfinishedRecordings: [
            {
              meeting_id: '88888888-0000-4000-8000-000000000088',
              parts_uploaded: 24,
              seconds_recorded: 125,
              title: 'Pricing call with Northwind',
            },
          ],
        },
      },
    );
  });

  test(`Record meeting in a browser that cannot do it at ${w.name} pixels`, async ({ page, context }) => {
    if (w.name !== 390) return;
    // What somebody on Safari or Firefox sees: the card is there, dimmed, naming the browser it
    // needs. Shown rather than hidden, which is the founder's choice.
    await page.addInitScript(() => {
      delete (navigator.mediaDevices as unknown as Record<string, unknown>).getDisplayMedia;
      MediaRecorder.isTypeSupported = () => false;
    });
    await shootScreen(
      { page, context },
      'record-meeting-unsupported-390.png',
      { width: 390, height: 760 },
      async (p) => {
        await p.getByTestId('nav-new-note').click();
        await expect(p.getByTestId('new-note-screen')).toBeVisible();
        await expect(p.getByText('Needs Chrome or Edge')).toBeVisible();
      },
      { data: { botEnabled: true } },
    );
  });

  test(`the Meeting link screen at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `meeting-link-${w.name}.png`,
      { width: w.width, height: w.full },
      async (p) => {
        await gotoApp(p, '/meeting-link');
        await expect(p.getByTestId('meeting-link-screen')).toBeVisible();
        // A link already pasted and the consent ticked, so the picture shows the screen doing
        // its job rather than an empty box.
        await p.getByTestId('meeting-link-url').fill('https://meet.google.com/abc-defg-hij');
        await p.getByTestId('meeting-link-consent').click();
        await expect(p.getByTestId('meeting-link-what-happens')).toBeVisible();
      },
      { data: { botEnabled: true, planAndUsage: PLAN_PRO } },
    );
  });

  test(`the Meeting link screen with a Webex link at ${w.name} pixels`, async ({ page, context }) => {
    // Webex, because it is one of the two platforms added in prompt 15.5 and because it shows the
    // three things that are new on this screen at once: the platform's own name, the Beta badge,
    // and what that platform cannot do.
    await shootScreen(
      { page, context },
      `meeting-link-webex-${w.name}.png`,
      { width: w.width, height: w.full },
      async (p) => {
        await gotoApp(p, '/meeting-link');
        await expect(p.getByTestId('meeting-link-screen')).toBeVisible();
        await p.getByTestId('meeting-link-url').fill('https://acme.webex.com/meet/sam.carter');
        await p.getByTestId('meeting-link-consent').click();
        await expect(p.getByTestId('meeting-link-limits')).toBeVisible();
      },
      { data: { botEnabled: true, planAndUsage: PLAN_PRO } },
    );
  });

  test(`the Meeting link screen with a GoTo link at ${w.name} pixels`, async ({ page, context }) => {
    // GoTo Meeting will not let a bot write in the meeting chat, so it asks for different words.
    // This picture is the only place somebody can see that difference without a GoTo account.
    await shootScreen(
      { page, context },
      `meeting-link-goto-${w.name}.png`,
      { width: w.width, height: w.full },
      async (p) => {
        await gotoApp(p, '/meeting-link');
        await expect(p.getByTestId('meeting-link-screen')).toBeVisible();
        await p.getByTestId('meeting-link-url').fill('https://app.goto.com/meeting/123456789');
        await p.getByTestId('meeting-link-consent').click();
        await expect(p.getByTestId('meeting-link-quiet-consent')).toBeVisible();
      },
      { data: { botEnabled: true, planAndUsage: PLAN_PRO } },
    );
  });

  test(`the Meeting link screen with a link Gyan cannot use at ${w.name} pixels`, async ({ page, context }) => {
    // The kind refusal, with the platforms Gyan CAN join named, and the three other ways in.
    await shootScreen(
      { page, context },
      `meeting-link-unsupported-${w.name}.png`,
      { width: w.width, height: w.full },
      async (p) => {
        await gotoApp(p, '/meeting-link');
        await expect(p.getByTestId('meeting-link-screen')).toBeVisible();
        await p.getByTestId('meeting-link-url').fill('https://acme.slack.com/huddle/T01/C02');
        await expect(p.getByTestId('meeting-link-ways-on')).toBeVisible();
      },
      { data: { botEnabled: true, planAndUsage: PLAN_PRO } },
    );
  });

  test(`a note whose bot never got in at ${w.name} pixels`, async ({ page, context }) => {
    // The failure the founder most needed covering: nobody pressed Admit. The picture is here to
    // show that it is not a dead end -- the three ways on are under the reason.
    await shootScreen(
      { page, context },
      `note-bot-failed-${w.name}.png`,
      { width: w.width, height: w.full },
      async (p) => {
        await gotoApp(p, '/note/77777777-7777-4777-8777-777777777777');
        await expect(p.getByTestId('note-ways-on')).toBeVisible();
      },
      {
        data: {
          botEnabled: true,
          planAndUsage: PLAN_PRO,
          notes: [
            {
              ...noteRow({ id: '77777777-7777-4777-8777-777777777777', title: null, status: 'failed' }),
              source: 'bot',
            },
          ],
          botPhases: [
            {
              phase: 'failed',
              status: 'failed',
              reason:
                'Nobody let Gyan into the meeting, so there was nothing to record. Somebody already in the call has to admit it from the waiting room.',
              failureCode: 'not_admitted',
            },
          ],
          // NO WORDS AT ALL, because a bot that was never let in left none. Without this the
          // picture would show "Your transcript is still here" over an empty tab, which is the
          // exact lie the panel was changed to stop telling.
          segments: [],
          summary: null,
        },
      },
    );
  });

  test(`a note with a bot in the waiting room at ${w.name} pixels`, async ({ page, context }) => {
    // The waiting room, because it is the one state where the person has something to do, and
    // the commonest reason a bot never records anything.
    await shootScreen(
      { page, context },
      `note-bot-waiting-${w.name}.png`,
      { width: w.width, height: w.short },
      async (p) => {
        await gotoApp(p, '/note/77777777-7777-4777-8777-777777777777');
        await expect(p.getByTestId('note-bot-live')).toBeVisible();
      },
      {
        data: {
          botEnabled: true,
          planAndUsage: PLAN_PRO,
          notes: [
            {
              ...noteRow({ id: '77777777-7777-4777-8777-777777777777', title: null, status: 'waiting' }),
              source: 'bot',
            },
          ],
          botPhases: [{ phase: 'waiting', status: 'waiting' }],
          summary: null,
        },
      },
    );
  });

  test(`a note with a bot in the call at ${w.name} pixels`, async ({ page, context }) => {
    // The stage after the waiting room, on ZOOM, because Zoom is the one platform where this
    // moment asks the person something: allow recording, with about a minute to answer. The
    // picture is here so the help can show the panel somebody is looking at while that clock
    // runs. On every other platform this panel says it is about to record, and has no edge.
    await shootScreen(
      { page, context },
      `note-bot-in-call-${w.name}.png`,
      { width: w.width, height: w.short },
      async (p) => {
        await gotoApp(p, '/note/77777777-7777-4777-8777-777777777777');
        await expect(p.getByTestId('note-bot-live')).toBeVisible();
      },
      {
        data: {
          botEnabled: true,
          planAndUsage: PLAN_PRO,
          botPlatform: 'zoom',
          notes: [
            {
              ...noteRow({ id: '77777777-7777-4777-8777-777777777777', title: null, status: 'joined' }),
              source: 'bot',
            },
          ],
          botPhases: [{ phase: 'joined', status: 'joined' }],
          summary: null,
        },
      },
    );
  });

  test(`the Transcript tab at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `note-transcript-${w.name}.png`, { width: w.width, height: w.full }, async (p) => {
      await openNote(p);
      await p.getByTestId('note-tab-transcript').click();
      await expect(p.getByText('Thanks for joining. Let us start with the sign up screen.')).toBeVisible();
    });
  });

  test(`the builders-only design page at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `design-${w.name}.png`, { width: w.width, height: w.full }, async (p) => {
      await gotoApp(p, '/design');
      await expect(p.getByRole('heading', { name: 'Design', level: 1 })).toBeVisible();
    });
  });
}

/**
 * The five Settings pages (prompt 10).
 *
 * These use their own helper, because they live on the Settings tab rather than on a note.
 * Every name, address and number on screen is made up.
 */
async function shootSettings(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  /** The stable name of the Settings row to open, or null to photograph the list itself. */
  row: string | null,
  /** The heading to wait for once it is open. Still the words, because that is the assertion. */
  waitFor: string,
  data: Partial<FakeData> = {},
) {
  await page.setViewportSize(size);
  await installFakes(page, data);
  await signIn(page);
  await page.getByTestId('nav-settings').click();
  if (row) await page.getByTestId(`settings-row-${row}`).click();
  await expect(page.getByRole('heading', { name: waitFor, level: 1 })).toBeVisible();
  await page.waitForTimeout(600); // let the fonts settle
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

for (const w of WIDTHS) {
  test(`the Settings list at ${w.name} pixels`, async ({ page, context }) => {
    // Tall enough to show the Log out box under the five rows, rather than cutting it off.
    await shootSettings({ page, context }, `settings-${w.name}.png`, { width: w.width, height: w.full }, null, 'Settings');
  });

  test(`Profile at ${w.name} pixels`, async ({ page, context }) => {
    await shootSettings(
      { page, context },
      `settings-profile-${w.name}.png`,
      { width: w.width, height: w.full },
      'profile',
      'Profile',
    );
  });

  test(`Plan and usage at ${w.name} pixels`, async ({ page, context }) => {
    await shootSettings(
      { page, context },
      `settings-plan-${w.name}.png`,
      { width: w.width, height: w.full },
      'plan',
      'Plan and usage',
    );
  });

  test(`Team at ${w.name} pixels`, async ({ page, context }) => {
    await shootSettings(
      { page, context },
      `settings-team-${w.name}.png`,
      { width: w.width, height: w.full },
      'team',
      'Team',
    );
  });

  test(`Security at ${w.name} pixels`, async ({ page, context }) => {
    await shootSettings(
      { page, context },
      `settings-security-${w.name}.png`,
      { width: w.width, height: w.full },
      'security',
      'Security',
    );
  });

  test(`Data and privacy at ${w.name} pixels`, async ({ page, context }) => {
    await shootSettings(
      { page, context },
      `settings-data-${w.name}.png`,
      // This used to need 1500 extra pixels at 390, for ten note rows and a Show more button
      // sitting between the panels and the Delete account box. The four panels below the
      // first fold shut now, so the whole screen fits in an ordinary tall shot like every
      // other Settings picture, and the picture is of the thing somebody actually arrives at.
      { width: w.width, height: w.full },
      'data',
      'Data and privacy',
      // Twelve notes, so the picture shows what somebody with a real pile of them sees: the
      // count, the ten newest, and a Show more button. With one note there was nothing to show.
      // The account panel's count has to agree with the list, or the picture contradicts itself.
      {
        notes: dataNotes(),
        deleteCheck: {
          ...DELETE_CHECK,
          note_count: 12,
          what_goes: (DELETE_CHECK.what_goes as string).replace('all 1 of your notes', 'all 12 of your notes'),
        },
      },
    );
  });
}

/** Twelve believable notes, one of them a teammate's, for the Data and privacy picture. */
function dataNotes() {
  const now = Date.now();
  const titles = [
    'Weekly team call',
    'Customer call: Northwind',
    'Pricing review',
    'Notes from the roadmap chat',
    'Design review',
    'Hiring catch-up',
    'Support handover',
    'Board prep',
    'Onboarding walkthrough',
    'Partner intro call',
    'Quarterly numbers',
    'Retro: the launch',
  ];
  return titles.map((title, i) =>
    noteRow({
      id: `data-${String(i + 1).padStart(2, '0')}`,
      title,
      source: i % 4 === 0 ? 'text' : i % 3 === 0 ? 'bot' : 'upload',
      created_at: new Date(now - i * DAY).toISOString(),
    }),
  );
}

// ---------------------------------------------------------------------------
// Home and Search (prompt 12)
// ---------------------------------------------------------------------------
// Home's pictures used to be taken by hand, which is why their descriptions in
// src/content/help.ts had drifted from what the screen actually showed. They are made here now.

const DAY = 24 * 60 * 60 * 1000;

/** A believable handful of notes: two from today and yesterday, the rest older. */
function homeNotes() {
  const now = Date.now();
  const titles = [
    'Weekly team call',
    'Customer call: Northwind',
    'Pricing review',
    'Notes from the roadmap chat',
    'Design review',
    'Hiring catch-up',
  ];
  const statuses = ['ready', 'transcribing', 'ready', 'ready', 'failed', 'ready'] as const;
  const sources = ['upload', 'upload', 'bot', 'text', 'upload', 'phone'] as const;
  return titles.map((title, i) =>
    noteRow({
      id: `shot-${i}`,
      title,
      status: statuses[i],
      source: sources[i],
      error_message: statuses[i] === 'failed' ? 'We could not read this audio file.' : null,
      created_at: new Date(now - (i === 0 ? 0 : i === 1 ? DAY : (i + 2) * DAY)).toISOString(),
    }),
  );
}

/** The words inside those notes, so a search has something true to find. */
const homeSearchText = {
  'shot-2': {
    transcript: 'We agreed the pricing has to go up before the quarter ends, so Priya will redo the sheet.',
    startMs: 64000,
  },
  'shot-3': { summary: 'A roadmap chat. The pricing question comes back in March.' },
};

/** One screenshot of Home, at one width, after doing `then` to it. */
async function shootHome(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  data: Partial<FakeData>,
  then?: (page: import('@playwright/test').Page) => Promise<void>,
) {
  await page.setViewportSize(size);
  await installFakes(page, data);
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Your notes' })).toBeVisible();
  if (then) await then(page);
  // Tapping a note part-way down scrolls the list. React Native Web scrolls an element inside
  // the page rather than the page itself, so fullPage would otherwise photograph it mid-list.
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll('*'))) {
      if (el.scrollTop > 0) el.scrollTop = 0;
    }
  });
  await page.waitForTimeout(700); // let the fonts and any panel settle
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

for (const w of WIDTHS) {
  test(`Home with notes at ${w.name} pixels`, async ({ page, context }) => {
    await shootHome({ page, context }, `home-notes-${w.name}.png`, { width: w.width, height: w.full }, {
      notes: homeNotes(),
      usage: { used: 2, limit: 5 },
      openActions: ['shot-0'],
    });
  });

  test(`Home with no notes at ${w.name} pixels`, async ({ page, context }) => {
    await shootHome({ page, context }, `home-empty-${w.name}.png`, { width: w.width, height: w.short }, {
      notes: [],
      usage: { used: 0, limit: 5 },
    });
  });

  test(`Home with a search word at ${w.name} pixels`, async ({ page, context }) => {
    await shootHome(
      { page, context },
      `home-search-${w.name}.png`,
      { width: w.width, height: w.short },
      { notes: homeNotes(), usage: { used: 2, limit: 5 }, searchText: homeSearchText },
      async (page) => {
        await page.getByLabel('Search your notes').fill('pricing');
        await expect(page.getByText('2 notes found').filter({ visible: true }).first()).toBeVisible();
      },
    );
  });

  test(`the filters at ${w.name} pixels`, async ({ page, context }) => {
    await shootHome(
      { page, context },
      `home-filters-${w.name}.png`,
      { width: w.width, height: w.full },
      { notes: homeNotes(), usage: { used: 2, limit: 5 } },
      async (page) => {
        await page.getByRole('button', { name: /^Filters(, \d+ on)?$/ }).click();
        await expect(page.getByRole('heading', { name: 'Filters' })).toBeVisible();
      },
    );
  });

  test(`picking a custom date range at ${w.name} pixels`, async ({ page, context }) => {
    await shootHome(
      { page, context },
      `home-dates-${w.name}.png`,
      { width: w.width, height: w.full },
      { notes: homeNotes(), usage: { used: 2, limit: 5 } },
      async (page) => {
        await page.getByRole('button', { name: /^Filters(, \d+ on)?$/ }).click();
        await page.getByRole('radio', { name: 'Custom range' }).filter({ visible: true }).first().click();
        await expect(page.getByText('Pick the first day.')).toBeVisible();
      },
    );
  });

  test(`Select mode at ${w.name} pixels`, async ({ page, context }) => {
    await shootHome(
      { page, context },
      `home-select-${w.name}.png`,
      { width: w.width, height: w.full },
      { notes: homeNotes(), usage: { used: 2, limit: 5 } },
      async (page) => {
        await page.getByRole('button', { name: 'Select notes' }).click();
        await page.getByText('Weekly team call').click();
        await page.getByText('Pricing review').click();
        await expect(page.getByText('2 notes selected')).toBeVisible();
      },
    );
  });

  test(`the box that asks before deleting at ${w.name} pixels`, async ({ page, context }) => {
    await shootHome(
      { page, context },
      `home-delete-${w.name}.png`,
      { width: w.width, height: w.full },
      { notes: homeNotes(), usage: { used: 2, limit: 5 } },
      async (page) => {
        await page.getByRole('button', { name: 'Select notes' }).click();
        await page.getByText('Weekly team call').click();
        await page.getByText('Pricing review').click();
        await page.getByRole('button', { name: 'Delete selected notes' }).click();
        await expect(page.getByRole('heading', { name: 'Delete 2 notes?' })).toBeVisible();
      },
    );
  });

  // Searching by MEANING (prompt 16). The passages it finds hold none of the words typed,
  // which is the feature, so the picture has to show that rather than a keyword match.
  test(`searching by meaning at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `search-meaning-${w.name}.png`,
      { width: w.width, height: w.short },
      async (p) => {
        await goTo(p, 'search');
        await p.getByTestId('search-mode-meaning').click();
        await p.getByTestId('search-field').fill('what did we agree about cost');
        await expect(p.getByText(/It still feels slow on my phone/)).toBeVisible();
      },
    );
  });

  test(`the Search screen at ${w.name} pixels`, async ({ page, context }) => {
    await shootHome(
      { page, context },
      `search-${w.name}.png`,
      { width: w.width, height: w.short },
      { notes: homeNotes(), usage: { used: 2, limit: 5 }, searchText: homeSearchText },
      async (page) => {
        await page.getByLabel('Search your notes').fill('sign up');
        await page.getByRole('link', { name: 'See every matching line' }).click();
        await expect(page.getByRole('heading', { name: 'Search' })).toBeVisible();
        await expect(page.getByText(/lines? in 1 note/).filter({ visible: true }).first()).toBeVisible();
      },
    );
  });
}

/**
 * Connecting a calendar, and the Upcoming meetings list (prompt 15).
 *
 * Every meeting title, address and name on screen is made up -- they come from FAKE_MEETINGS in
 * tests/fixtures/fake-api.ts. That is a rule rather than a convenience: these pictures go into
 * the in-app help panel, where a real customer's meeting title would be a real leak.
 */
async function shootCalendar(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
  data: Partial<FakeData>,
  /** What to do once the screen is up, for the pictures that show a state somebody caused. */
  andThen?: (page: import('@playwright/test').Page) => Promise<void>,
  /** Where to go. Integrations by default; the Upcoming list for the others. */
  where: '/settings/integrations' | '/upcoming' = '/settings/integrations',
) {
  await page.setViewportSize(size);
  await installFakes(page, data);
  await signIn(page);
  await gotoApp(page, where);
  const heading = where === '/upcoming' ? 'Upcoming meetings' : 'Integrations';
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
  if (andThen) await andThen(page);
  await page.waitForTimeout(600); // let the fonts settle
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

const CAL_ON = { botEnabled: true, planAndUsage: PLAN_PRO };
const CAL_CONNECTED = {
  ...CAL_ON,
  calendar: { ...FAKE_CALENDAR, has_consent: true },
};

for (const w of WIDTHS) {
  test(`Integrations before anything is connected at ${w.name} pixels`, async ({ page, context }) => {
    await shootCalendar(
      { page, context },
      `integrations-${w.name}.png`,
      { width: w.width, height: w.full },
      CAL_ON,
    );
  });

  test(`Integrations with a calendar connected at ${w.name} pixels`, async ({ page, context }) => {
    await shootCalendar(
      { page, context },
      `integrations-connected-${w.name}.png`,
      // Taller: the connection, three rules, the skip words box, the switch and the name all
      // sit one under another, and anything past the viewport is simply not in the picture.
      { width: w.width, height: w.full + (w.width < 768 ? 700 : 400) },
      CAL_CONNECTED,
    );
  });

  test(`Upcoming meetings at ${w.name} pixels`, async ({ page, context }) => {
    await shootCalendar(
      { page, context },
      `upcoming-${w.name}.png`,
      { width: w.width, height: w.full },
      CAL_CONNECTED,
      undefined,
      '/upcoming',
    );
  });

  test(`a meeting with a notetaker booked at ${w.name} pixels`, async ({ page, context }) => {
    await shootCalendar(
      { page, context },
      `upcoming-scheduled-${w.name}.png`,
      { width: w.width, height: w.full },
      CAL_CONNECTED,
      async (p) => {
        // Turned on the way a person would, so the picture shows the real result rather than
        // a state made up in the fake.
        await p.getByTestId('upcoming-toggle-event-standup').click();
        await expect(p.getByText('A notetaker is booked for this meeting.')).toBeVisible();
      },
      '/upcoming',
    );
  });
}

/**
 * Two phone-only pictures.
 *
 * The consent notice and the empty list say the same thing at both widths, and the help panel
 * shows the phone one first, so a second copy would be two pictures of one idea.
 */
test('the auto-join notice at 390 pixels', async ({ page, context }) => {
  await shootCalendar(
    { page, context },
    'integrations-consent-390.png',
    // Tall, because the point of the picture is the five lines AND the tick box under them, and
    // React Native Web scrolls an inner element -- anything past the viewport is simply not in
    // the picture however much fullPage is asked for.
    { width: 390, height: 2300 },
    { ...CAL_ON, calendar: { ...FAKE_CALENDAR } },
    async (p) => {
      await p.getByTestId('integrations-rule-any-link').click();
      await expect(p.getByTestId('integrations-consent-panel')).toBeVisible();
    },
  );
});

test('an empty Upcoming meetings list at 390 pixels', async ({ page, context }) => {
  await shootCalendar(
    { page, context },
    'upcoming-empty-390.png',
    { width: 390, height: 700 },
    { ...CAL_CONNECTED, calendarMeetings: [] },
    undefined,
    '/upcoming',
  );
});

/**
 * The second stage of forgetting a password: the code typed in, and the new password chosen.
 *
 * Phone only. It is the same narrow column at both widths, and the help panel already carries
 * a wide shot of the first stage, so a second one here would be two pictures of one idea.
 */
test('setting a new password from an emailed code at 390 pixels', async ({ page, context }) => {
  await shootScreen(
    { page, context },
    'forgot-password-code-390.png',
    { width: 390, height: 1000 },
    async (p) => {
      await gotoApp(p, '/forgot-password');
      await p.getByLabel('Email').fill('sam@example.com');
      await p.getByRole('button', { name: 'Send me a code' }).click();
      await expect(p.getByRole('heading', { name: 'Check your email' })).toBeVisible();
      // Filled in, because an empty picture of three empty boxes teaches nobody anything. The
      // code is the fakes' own, and the password is obviously not a real one.
      await p.getByLabel('The code from your email').fill(FAKE_RESET_CODE);
      await p.getByLabel('New password', { exact: true }).fill('not-a-real-password');
      await p.getByLabel('New password again').fill('not-a-real-password');
    },
    { signedIn: false },
  );
});

// ---------------------------------------------------------------------------
// Prompt 20: the player, highlights, sharing and exporting.
// ---------------------------------------------------------------------------

/** A highlight already on the note, so the pictures show the feature rather than its empty state. */
const A_HIGHLIGHT = {
  id: 'h1',
  segment_id: 's3',
  start_ms: 65_000,
  quote: 'Priya will send the test plan on Friday',
  note: 'Chase this on Thursday if nothing arrives',
  created_by: 'user-1',
  created_at: '2026-12-16T09:00:00Z',
};

/** A live share link, so the picture shows one that works rather than an empty panel. */
const A_SHARE_LINK = {
  id: 'share-1',
  token: 'ab12cd34'.repeat(8),
  include_transcript: false,
  expires_at: '2027-01-15T09:00:00Z',
  revoked_at: null,
  view_count: 2,
  last_viewed_at: '2026-12-17T09:00:00Z',
  created_at: '2026-12-16T09:00:00Z',
};

for (const w of WIDTHS) {
  /**
   * The Transcript tab with the player at the bottom and a star on every line.
   *
   * The player is waited for by name AND by being enabled, because a bar whose controls are
   * still grey is a picture of a player that does not work -- the same mistake the Record
   * meter picture made on 2026-12-14, taken during a pause in the speech.
   */
  test(`the transcript with its player at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page, { highlights: [A_HIGHLIGHT] });
    await signIn(page);
    await openNote(page);
    await page.getByTestId('note-tab-transcript').click();
    await expect(page.getByTestId('note-player-play')).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByTestId('note-player-time')).toContainText('/ 2:00', { timeout: 20_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${IMAGES}/note-player-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });

  test(`the highlights on a note at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page, { highlights: [A_HIGHLIGHT] });
    await signIn(page);
    await openNote(page);
    await expect(page.getByTestId('highlight-list')).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${IMAGES}/note-highlights-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });

  test(`making a share link at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page, { shareLinks: [A_SHARE_LINK] });
    await signIn(page);
    await openNote(page);
    await page.getByTestId('note-more').click();
    await page.getByTestId('note-share-link').click();
    await expect(page.getByTestId('share-create')).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${IMAGES}/note-share-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });

  test(`exporting a note at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page);
    await signIn(page);
    await openNote(page);
    await page.getByTestId('note-more').click();
    await page.getByTestId('note-export').click();
    await expect(page.getByTestId('export-pdf')).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${IMAGES}/note-export-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });

  /**
   * The page somebody OUTSIDE Gyan sees. Taken with nothing signed in, because that is the
   * whole point of it, and a picture taken while signed in would not prove it opens at all.
   */
  test(`a shared note, seen by somebody with no account, at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page, {
      highlights: [A_HIGHLIGHT],
      shareLinks: [{ ...A_SHARE_LINK, include_transcript: true }],
    });
    await gotoApp(page, `/s/${A_SHARE_LINK.token}`);
    await expect(page.getByTestId('shared-note-body')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${IMAGES}/note-shared-page-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });
}

// ---------------------------------------------------------------------------
// Prompt 21: meeting templates, real speaker names, follow-up email drafts.
// Fake data only: the names below are invented and no email is ever sent.
// ---------------------------------------------------------------------------

/** Opens the note page and the template picker, then photographs it. */
async function shootTemplatePicker(
  { page, context }: { page: import('@playwright/test').Page; context: import('@playwright/test').BrowserContext },
  file: string,
  size: { width: number; height: number },
) {
  await page.setViewportSize(size);
  await installFakes(page);
  await signIn(page);
  await openNote(page);
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-template').click();
  // Wait for the sections under each name: they are the point of the picture.
  await expect(page.getByTestId('template-option-sales_call')).toContainText('What the customer wants');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${IMAGES}/${file}`, fullPage: true });
  await context.clearCookies();
}

for (const w of WIDTHS) {
  test(`the template picker at ${w.name} pixels`, async ({ page, context }) => {
    await shootTemplatePicker({ page, context }, `note-template-${w.name}.png`, { width: w.width, height: w.full });
  });

  test(`a sales call summary at ${w.name} pixels`, async ({ page, context }) => {
    const { SUMMARY_SALES } = await import('./fixtures/fake-api');
    await shoot({ page, context }, `note-template-sales-${w.name}.png`, { width: w.width, height: w.full }, {
      summary: SUMMARY_SALES,
    });
  });

  test(`the speaker naming row at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page, { speakerNames: [{ speaker_label: 'Speaker 1', name: 'Priya' }] });
    await signIn(page);
    await openNote(page);
    await page.getByTestId('note-tab-transcript').click();
    await expect(page.getByTestId('transcript-speakers')).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${IMAGES}/note-speakers-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });

  test(`the box that names a speaker at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.short });
    await installFakes(page, { speakerNames: [{ speaker_label: 'Speaker 2', name: 'Sam' }] });
    await signIn(page);
    await openNote(page);
    await page.getByTestId('note-tab-transcript').click();
    await page.getByTestId('speaker-rename-Speaker 1').click();
    // Wait for the suggestion, which is half of what this picture is for.
    await expect(page.getByTestId('speaker-suggestion-Sam')).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${IMAGES}/note-speakers-naming-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });

  test(`a drafted follow-up at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page);
    await signIn(page);
    await openNote(page);
    await page.getByTestId('note-more').click();
    await page.getByTestId('note-follow-up').click();
    await page.getByTestId('follow-up-draft').click();
    await expect(page.getByTestId('follow-up-body')).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${IMAGES}/note-follow-up-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });

  test(`the step that asks before sending at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page);
    await signIn(page);
    await openNote(page);
    await page.getByTestId('note-more').click();
    await page.getByTestId('note-follow-up').click();
    await page.getByTestId('follow-up-draft').click();
    await expect(page.getByTestId('follow-up-body')).toBeVisible();
    await page.getByTestId('follow-up-person-test.a@example.com').click();
    await page.getByTestId('follow-up-send').click();
    await expect(page.getByTestId('follow-up-confirm')).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${IMAGES}/note-follow-up-confirm-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });

  test(`the owner's template page at ${w.name} pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width: w.width, height: w.full });
    await installFakes(page, { planAndUsage: PLAN_PRO });
    await signIn(page);
    await goTo(page, 'settings');
    await page.getByTestId('settings-row-templates').click();
    await expect(page.getByText('Comes with Gyan')).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${IMAGES}/settings-templates-${w.name}.png`, fullPage: true });
    await context.clearCookies();
  });
}

/**
 * The follow-up EMAIL itself, with no app anywhere near it.
 *
 * The same trick tests/08-recap-email.spec.ts uses: the template is a pure function, so the
 * email can be rendered and photographed without a mail server, an address or a send.
 */
for (const w of [
  { name: 390, width: 390, height: 900 },
  { name: 1280, width: 1280, height: 700 },
] as const) {
  test(`the follow-up email itself at ${w.name} pixels`, async ({ page }) => {
    const { renderFollowUp } = await import('../supabase/functions/follow-up/email');
    const { html } = renderFollowUp({
      subject: 'Sign up screen: where we got to',
      body:
        'Hi all,\n\nThanks for the call. Here is what we agreed.\n\n' +
        '- We are shipping the sign up screen on Friday.\n' +
        '- The old screen stays available until then.\n\n' +
        'To do:\n- Priya: send the test plan (Friday)\n- Check sign up on an old phone\n\n' +
        'Tell me if I have any of that wrong.',
      fromName: 'Test Person A',
      noteUrl: 'https://gyan.expo.app/note/3333',
      language: 'en',
      languageName: 'English',
      translated: false,
    });
    await page.setViewportSize({ width: w.width, height: w.height });
    await page.setContent(html);
    await expect(page.getByText('shipping the sign up screen on Friday')).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${IMAGES}/follow-up-email-${w.name}.png`, fullPage: true });
  });
}


// ---------------------------------------------------------------------------------------------
// Prompt 22: posting into a channel, the action item hub, and reminders.
//
// Fake data only, as everywhere here: the channel is "#general" on a made-up workspace, the
// to-dos come from two made-up meetings, and no picture can reach Slack or Microsoft because
// Gyan's own server function is the only thing that talks to either and it is intercepted.
// ---------------------------------------------------------------------------------------------
for (const w of WIDTHS) {
  test(`the action item hub at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen({ page, context }, `action-items-${w.name}.png`, { width: w.width, height: w.full }, async (p) => {
      await goTo(p, 'home');
      await byId(p, 'home-to-do-card').click();
      // Waited for THE THING THE PICTURE IS OF, not for a timeout: a screenshot of a skeleton
      // teaches people that a loading screen is what the feature looks like.
      await expect(byId(p, 'hub-item-h1-open')).toBeVisible();
    });
  });

  test(`the reminder settings at ${w.name} pixels`, async ({ page, context }) => {
    // `full`, not `short`: the first version cut the page off below the hour pills, so the time
    // zone row and the line promising a way out of every email were both missing from the one
    // picture that is supposed to show what this screen offers.
    await shootScreen({ page, context }, `reminders-${w.name}.png`, { width: w.width, height: w.full }, async (p) => {
      await goTo(p, 'settings');
      await byId(p, 'settings-row-reminders').click();
      await expect(byId(p, 'reminders-state')).toBeVisible();
    });
  });

  test(`posting a note into a channel at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `channel-post-${w.name}.png`,
      { width: w.width, height: w.full },
      async (p) => {
        await openNote(p);
        await byId(p, 'note-more').click();
        await byId(p, 'note-post-channel').click();
        await expect(byId(p, 'channel-preview')).toBeVisible();
      },
      { data: { channels: CHANNELS_SLACK } },
    );
  });

  test(`Slack and Teams on the Integrations page at ${w.name} pixels`, async ({ page, context }) => {
    await shootScreen(
      { page, context },
      `integrations-channels-${w.name}.png`,
      { width: w.width, height: w.full },
      async (p) => {
        await goTo(p, 'settings');
        await byId(p, 'settings-row-integrations').click();
        await expect(byId(p, 'channel-slack')).toBeVisible();
        // SCROLLED TO, not just waited for. Playwright calls an element visible when it has a
        // box, which it does far below the fold -- and this page is long, so the first version
        // of this picture showed the heading and none of the thing it names. `fullPage` does
        // not help: the app scrolls inside a fixed container, so there is no taller page to
        // capture.
        await byId(p, 'channel-slack').scrollIntoViewIfNeeded();
        await p.waitForTimeout(300);
      },
      { data: { channels: CHANNELS_SLACK } },
    );
  });
}

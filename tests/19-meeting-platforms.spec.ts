/**
 * More meeting platforms, and honest failures (prompt 15.5).
 *
 * NO REAL BOT IS EVER SENT, and that is structural rather than careful: these scripts run the web
 * app against a made-up Supabase address with every call intercepted by
 * tests/fixtures/fake-api.ts, so the real `bot` server function never runs and no bot service is
 * ever reached. Every "Recall event" below is made up by the fake.
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. A PLATFORM CAN BE SWITCHED OFF IN THE TABLE with no code change. That is the thing the
 *      founder asked for, and it is the first group below.
 *   2. THE SWITCH STILL BLOCKS EVERYTHING. No platform table makes any difference to that.
 *   3. EVERY FAILURE ENDS WITH A WAY ON. Upload a recording, paste a transcript, record the next
 *      one. A failed bot used to be a dead end with a sentence on it.
 *   4. LINK DETECTION for every style of link each platform really issues, and for a handful of
 *      links that must never send a bot anywhere.
 *   5. GoTo Meeting asks for DIFFERENT WORDS, because it cannot say in the call that it is
 *      recording.
 *
 * The exact link shapes are checked far more thoroughly in Jest
 * (__tests__/meeting-links-test.ts, which runs both copies of the reader over the same list). The
 * point here is that a person pasting one into the real box sees the right thing happen.
 */
import { expect, test } from '@playwright/test';

import { rowsWithBeta } from '../__mocks__/platform-rows';
import { gotoApp, installFakes, noteRow, PLAN_PRO, signIn } from './fixtures/fake-api';
import { byId, DESKTOP, expectNoSideScroll, PHONE } from './fixtures/nav';

/** An account with the switch on and hours to spend, which is what the founder's test account is. */
const ON = { botEnabled: true, planAndUsage: PLAN_PRO };

const NOTE = '77777777-7777-4777-8777-777777777777';
const botNote = (status: string) => [
  { ...noteRow({ id: NOTE, title: null, status }), source: 'bot' },
];

const WEBEX = 'https://acme.webex.com/meet/sam.carter';
const GOTO = 'https://app.goto.com/meeting/123456789';

// ---------------------------------------------------------------------------
// 1. A platform switched off in the table, with no code change
// ---------------------------------------------------------------------------

test('A PLATFORM SWITCHED OFF IN THE TABLE IS REFUSED, and says so kindly', async ({ page }) => {
  // The whole promise of prompt 15.5. The founder turns one row off in the Supabase dashboard and
  // this is what somebody pasting that kind of link sees -- not "that is not a meeting link",
  // which would be a lie, and not a dead end.
  const recorder = await installFakes(page, { ...ON, platformsOff: ['webex'] });
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill(WEBEX);

  await expect(byId(page, 'meeting-link-platform-off')).toBeVisible();
  await expect(page.getByText(/Gyan has Webex switched off just now/)).toBeVisible();
  // Nothing can be sent, and nothing was.
  await expect(byId(page, 'meeting-link-send')).toBeDisabled();
  expect(recorder.functionCalls.filter((c) => c.name === 'bot')).toEqual([]);
});

test('and it is told apart from a link Gyan has never supported', async ({ page }) => {
  await installFakes(page, { ...ON, platformsOff: ['webex'] });
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  // Switched off: a thing about Gyan this week.
  await byId(page, 'meeting-link-url').fill(WEBEX);
  await expect(byId(page, 'meeting-link-platform-off')).toBeVisible();
  await expect(byId(page, 'meeting-link-unsupported')).toBeHidden();

  // Never supported: a thing about Gyan.
  await byId(page, 'meeting-link-url').fill('https://acme.slack.com/huddle/T01/C02');
  await expect(byId(page, 'meeting-link-unsupported')).toBeVisible();
  await expect(byId(page, 'meeting-link-platform-off')).toBeHidden();
});

test('the list of what Gyan can join loses the platform that is off', async ({ page }) => {
  await installFakes(page, { ...ON, platformsOff: ['webex', 'goto'] });
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill('hello');
  const said = byId(page, 'meeting-link-unsupported');
  await expect(said).toContainText('Google Meet');
  await expect(said).toContainText('Zoom');
  // Built from the table, so it cannot go on naming platforms that are off.
  await expect(said).not.toContainText('Webex');
  await expect(said).not.toContainText('GoTo Meeting');
});

test('the platforms that are still on carry on working', async ({ page }) => {
  await installFakes(page, { ...ON, platformsOff: ['webex'] });
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill(GOTO);
  await expect(byId(page, 'meeting-link-what-happens')).toBeVisible();
  await expect(page.getByText(/Gyan joins your GoTo Meeting call/)).toBeVisible();
});

test('WITH THE TABLE EMPTY, Gyan says it is OUR fault and not the link', async ({ page }) => {
  // The exact state the founder hit on 2026-12-09: `supabase db push` had gone to a local copy
  // of Postgres rather than the real project, so meeting_platforms did not exist. A perfectly
  // good Zoom link was then refused with "Gyan could not read that as a meeting link", which
  // sent them hunting for a typo in a link that was fine.
  await installFakes(page, {
    ...ON,
    platformsOff: ['meet', 'teams', 'zoom', 'webex', 'goto'],
  });
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill('https://us06web.zoom.us/w/83452245027?tk=abc');

  // Zoom is still a platform Gyan knows, so this is the switched-off message, and it does not
  // trail off into a list of other platforms when there are none left.
  const said = byId(page, 'meeting-link-platform-off');
  await expect(said).toContainText('Gyan has Zoom switched off just now.');
  await expect(said).not.toContainText('It still joins');
  await expect(byId(page, 'meeting-link-send')).toBeDisabled();
  // And the way on is still offered, because uploading a recording works whatever the table says.
  await expect(byId(page, 'meeting-link-ways-on')).toBeVisible();
});

test('and a link to nothing Gyan knows says the honest thing too', async ({ page }) => {
  await installFakes(page, {
    ...ON,
    platformsOff: ['meet', 'teams', 'zoom', 'webex', 'goto'],
  });
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill('https://acme.slack.com/huddle/T01/C02');

  const said = byId(page, 'meeting-link-unsupported');
  await expect(said).toContainText('This is a problem at our end, not with your link.');
  // The broken English the first version produced: "to a a video call call".
  await expect(said).not.toContainText('a a video call');
});

// ---------------------------------------------------------------------------
// 2. The master switch still blocks everything
// ---------------------------------------------------------------------------

test('THE SWITCH BEING OFF BLOCKS EVERY PLATFORM, however many are in the table', async ({ page }) => {
  // The platform table changes nothing about the switch. With it off there is no box to paste
  // into on any platform, and nothing to press.
  const recorder = await installFakes(page);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await expect(byId(page, 'meeting-link-coming-soon')).toBeVisible();
  await expect(page.getByTestId('meeting-link-url')).toBeHidden();
  await expect(page.getByTestId('meeting-link-send')).toBeHidden();
  await expect(page.getByTestId('meeting-link-what-happens')).toBeHidden();
  expect(recorder.functionCalls.filter((c) => c.name === 'bot')).toEqual([]);
});

test('and with the switch off it still offers the other ways to get a note', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await expect(byId(page, 'meeting-link-ways-on-off')).toBeVisible();
  await expect(page.getByText('You can still get a note of this meeting')).toBeVisible();
  await expect(byId(page, 'way-on-upload')).toBeVisible();
  await expect(byId(page, 'way-on-paste')).toBeVisible();
});

// ---------------------------------------------------------------------------
// 3. Tested or Beta, per platform
// ---------------------------------------------------------------------------

test('each platform says whether anybody has really tested it', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  // All five have joined a real call: Google Meet and Teams in prompt 14, then Webex, GoTo and
  // finally Zoom on 2026-12-09, when the founder held a real meeting on each and got a note back
  // from every one. Nothing moves to Tested until the founder says they tested it, which is why
  // this took from prompt 14 to here.
  for (const [link, word] of [
    ['https://meet.google.com/abc-defg-hij', 'Tested'],
    ['https://teams.live.com/meet/9312345678901', 'Tested'],
    [WEBEX, 'Tested'],
    [GOTO, 'Tested'],
    ['https://zoom.us/j/1234567890', 'Tested'],
  ] as const) {
    await byId(page, 'meeting-link-url').fill(link);
    await expect(byId(page, 'meeting-link-maturity')).toHaveText(word);
  }
});

test('Beta says it in words as well, not only as a badge', async ({ page }) => {
  // NO REAL PLATFORM IS BETA ANY MORE, since the founder tested the last of the five on
  // 2026-12-09. That is good news that quietly takes a whole path out of the tests -- so this
  // one uses a made-up Beta row instead of letting the case disappear. It is what the NEXT
  // platform somebody adds will show on its first day, and a thing nothing exercises is a thing
  // that stops working without anybody noticing.
  await installFakes(page, { ...ON, platforms: rowsWithBeta('zoom') });
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill('https://zoom.us/j/1234567890');
  await expect(byId(page, 'meeting-link-maturity')).toHaveText('Beta');
  await expect(byId(page, 'meeting-link-maturity-note')).toContainText(
    'Nobody has tested Gyan against a real call on this one yet',
  );

  // And the platforms beside it in the same table are unaffected: a Tested one says nothing.
  await byId(page, 'meeting-link-url').fill('https://meet.google.com/abc-defg-hij');
  await expect(byId(page, 'meeting-link-maturity')).toHaveText('Tested');
  await expect(byId(page, 'meeting-link-maturity-note')).toBeHidden();
});

// ---------------------------------------------------------------------------
// 4. What each platform needs, and what it cannot do
// ---------------------------------------------------------------------------

test('each platform says what the host has to do to let the bot in', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  for (const [link, words] of [
    ['https://meet.google.com/abc-defg-hij', 'signed in to the host’s Google Workspace'],
    ['https://teams.live.com/meet/9312345678901', 'from the lobby'],
    ['https://zoom.us/j/1234567890', 'the host has to allow recording'],
    [WEBEX, 'Webex needs no permission to record'],
    [GOTO, 'GoTo needs no permission to record'],
  ] as const) {
    await byId(page, 'meeting-link-url').fill(link);
    await expect(byId(page, 'meeting-link-admit')).toContainText(words);
  }
});

test('and each says what it cannot do, before somebody waits for a note that never comes', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  for (const [link, words] of [
    ['https://zoom.us/j/1234567890', 'approve the request to record'],
    [WEBEX, 'needs a PIN or a password cannot be joined'],
    [WEBEX, 'Webex webinars cannot be joined'],
    [GOTO, 'cannot write in the GoTo chat'],
    [GOTO, 'GoTo webinars cannot be joined'],
  ] as const) {
    await byId(page, 'meeting-link-url').fill(link);
    await expect(byId(page, 'meeting-link-limits')).toContainText(words);
  }
});

// ---------------------------------------------------------------------------
// 5. Every style of link each platform really issues
// ---------------------------------------------------------------------------

test('every style of link each platform issues is recognised', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  for (const [link, said] of [
    // Google Meet: the code, the alias a Workspace hands out, and a link with Google's own query.
    ['https://meet.google.com/abc-defg-hij', 'Google Meet'],
    ['https://meet.google.com/lookup/abcdef1234', 'Google Meet'],
    ['https://meet.google.com/abc-defg-hij?authuser=0', 'Google Meet'],
    // Zoom: a meeting, a webinar, a personal room, a regional host, and one with a password.
    ['https://zoom.us/j/1234567890', 'Zoom'],
    ['https://zoom.us/w/1234567890', 'Zoom'],
    ['https://acme.zoom.us/my/sam.carter', 'Zoom'],
    ['https://us02web.zoom.us/j/9876543210', 'Zoom'],
    ['https://zoom.us/j/1234567890?pwd=aBcDeF', 'Zoom'],
    // Teams: the long deep link, the short personal one, the newer business host, and a
    // government cloud.
    ['https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0', 'Microsoft Teams'],
    ['https://teams.live.com/meet/9312345678901', 'Microsoft Teams'],
    ['https://teams.cloud.microsoft/meet/9312345678901', 'Microsoft Teams'],
    ['https://gov.teams.microsoft.us/l/meetup-join/19%3ameeting_abc%40thread.v2/0', 'Microsoft Teams'],
    // Webex: the j.php invitation, a personal room, the join form, and the join service.
    ['https://acme.webex.com/acme/j.php?MTID=m1234567890abcdef', 'Webex'],
    ['https://acme.webex.com/meet/sam.carter', 'Webex'],
    ['https://acme.webex.com/join/sam.carter', 'Webex'],
    ['https://acme.webex.com/wbxmjs/joinservice/sites/acme/meeting/download/abc', 'Webex'],
    // GoTo: all four of their hosts.
    ['https://app.goto.com/meeting/123456789', 'GoTo Meeting'],
    ['https://meet.goto.com/123456789', 'GoTo Meeting'],
    ['https://gotomeet.me/samcarter', 'GoTo Meeting'],
    ['https://global.gotomeeting.com/join/123456789', 'GoTo Meeting'],
  ] as const) {
    await byId(page, 'meeting-link-url').fill(link);
    await expect(page.getByText(new RegExp(`Gyan joins your ${said} call`))).toBeVisible();
  }
});

test('and a link that must never send a bot anywhere is refused', async ({ page }) => {
  const recorder = await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  for (const bad of [
    // Slack huddles: the bot service has no huddle bot at all, so this is deliberately not here.
    'https://acme.slack.com/huddle/T01/C02',
    'https://join.skype.com/abcdef',
    // Near-miss hosts. Somebody who registers one of these must not get a bot sent to them.
    'https://notwebex.com/meet/sam',
    'https://webex.com.evil.example/meet/sam',
    'https://meet-google.com/abc-defg-hij',
    'https://notzoom.us/j/1234567890',
    'https://goto.com/meeting/123456789',
    // A real host with a page that is not a meeting.
    'https://acme.webex.com/about',
    'https://zoom.us/pricing',
    // A GoTo host with the wrong shape of path for that host.
    'https://app.goto.com/123456789',
    // http, not https. A meeting link goes to an outside service, and in the clear is not an option.
    'http://meet.google.com/abc-defg-hij',
    'hello',
  ]) {
    await byId(page, 'meeting-link-url').fill(bad);
    await expect(byId(page, 'meeting-link-unsupported')).toBeVisible();
    await expect(byId(page, 'meeting-link-send')).toBeDisabled();
  }
  expect(recorder.functionCalls.filter((c) => c.name === 'bot')).toEqual([]);
});

// ---------------------------------------------------------------------------
// 6. GoTo Meeting asks for different words
// ---------------------------------------------------------------------------

test('GoTo MEETING ASKS A DIFFERENT CONFIRMATION, because it cannot say it is recording', async ({ page }) => {
  // GoTo does not let a bot write in the meeting chat. The ordinary third line -- "Gyan will also
  // say so in the meeting chat when it joins" -- would be a lie there, so a different set of
  // words is confirmed instead. This is the test that keeps that honest.
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill(GOTO);

  await expect(byId(page, 'meeting-link-quiet-consent')).toBeVisible();
  await expect(page.getByText(/cannot say out loud that it is recording/)).toBeVisible();
  await expect(page.getByText(/Telling them is your job/)).toBeVisible();
  // And the promise it CANNOT keep is nowhere on the screen.
  await expect(page.getByText('Gyan will also say so in the meeting chat when it joins.')).toBeHidden();
  await expect(page.getByRole('checkbox', { name: /I understand all four/ })).toBeVisible();
});

test('and a platform that CAN say it keeps the ordinary three lines', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill('https://meet.google.com/abc-defg-hij');

  await expect(byId(page, 'meeting-link-consent-lines')).toBeVisible();
  await expect(byId(page, 'meeting-link-quiet-consent')).toBeHidden();
  await expect(page.getByText('Gyan will also say so in the meeting chat when it joins.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'I confirm all three' })).toBeVisible();
});

test('the GoTo confirmation still has to be ticked before anything is sent', async ({ page }) => {
  const recorder = await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill(GOTO);
  await expect(byId(page, 'meeting-link-send')).toBeDisabled();
  await byId(page, 'meeting-link-consent').click();
  await expect(byId(page, 'meeting-link-send')).toBeEnabled();
  expect(recorder.functionCalls.filter((c) => c.name === 'bot')).toEqual([]);
});

// ---------------------------------------------------------------------------
// 7. Every failure says what to do next
// ---------------------------------------------------------------------------

/**
 * The failures the founder asked to be covered, as fake events from the bot service.
 *
 * Each pair is the sentence the server would have written into the note and the code beside it.
 * Both really come from supabase/functions/_shared/meeting-bot/recall.ts; this is the screen's
 * half of the deal.
 */
const FAILURES: [string, string, string][] = [
  [
    'not_admitted',
    'Nobody let Gyan into the meeting, so there was nothing to record. Somebody already in the call has to admit it from the waiting room.',
    'ask whoever is hosting to let the notetaker in',
  ],
  [
    'no_bots_allowed',
    'Zoom would not let Gyan into that call. The host’s Zoom settings block outside apps.',
    'The host can change this in their own meeting settings',
  ],
  [
    'bad_link',
    'That link did not work. Check you pasted the whole invitation link, and that the meeting has not been cancelled.',
    'Copy the link again from the calendar invitation',
  ],
  [
    'needs_password',
    'That Webex meeting needs a password, and Gyan cannot join a meeting that has one.',
    'Gyan cannot type a password or a PIN into a meeting yet',
  ],
  [
    'unsupported',
    'Gyan does not send a notetaker to that kind of call.',
    '',
  ],
  [
    'ended_early',
    'The meeting had already ended.',
    '',
  ],
  // 2026-12-09. A bot that WAS in the meeting and never recorded. Its own code, because being
  // told "nobody let Gyan in" after watching it sit in your participant list sends you to fix
  // something that was never broken.
  [
    'never_recorded',
    'Gyan was in the meeting the whole time but never managed to start recording, so there was nothing to write up.',
    'The meeting itself was fine',
  ],
];

for (const [code, reason, advice] of FAILURES) {
  test(`a bot that failed with "${code}" says why AND what to do next`, async ({ page }) => {
    await installFakes(page, {
      ...ON,
      notes: botNote('failed'),
      botPhases: [{ phase: 'failed', status: 'failed', reason, failureCode: code }],
    });
    await signIn(page);
    await gotoApp(page, `/note/${NOTE}`);

    // The reason, in the same place every other failure in Gyan puts one.
    await expect(page.getByText(reason).first()).toBeVisible();

    // AND THE WAY ON, which is the part that used to be missing. The meeting has happened; Gyan
    // can still write it up from a recording or a transcript.
    await expect(byId(page, 'note-ways-on')).toBeVisible();
    await expect(page.getByText('You can still get a note of this meeting')).toBeVisible();
    await expect(byId(page, 'way-on-upload')).toBeVisible();
    await expect(byId(page, 'way-on-paste')).toBeVisible();

    if (advice !== '') {
      await expect(byId(page, 'note-ways-on-advice')).toContainText(advice);
    } else {
      // Nothing honest to suggest. A made-up line would be worse than the space.
      await expect(page.getByTestId('note-ways-on-advice')).toBeHidden();
    }
  });
}

test('Upload a recording really goes to the upload box', async ({ page }) => {
  await installFakes(page, {
    ...ON,
    notes: botNote('failed'),
    botPhases: [
      {
        phase: 'failed',
        status: 'failed',
        reason: 'The meeting had already ended.',
        failureCode: 'ended_early',
      },
    ],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await byId(page, 'way-on-upload').click();
  // Already on the upload choice, not on a screen where it has to be found again.
  await expect(byId(page, 'new-note-screen')).toBeVisible();
  await expect(page.getByText('Choose a file')).toBeVisible();
});

test('Paste a transcript really goes to the paste box', async ({ page }) => {
  await installFakes(page, {
    ...ON,
    notes: botNote('failed'),
    botPhases: [
      {
        phase: 'failed',
        status: 'failed',
        reason: 'The meeting had already ended.',
        failureCode: 'ended_early',
      },
    ],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await byId(page, 'way-on-paste').click();
  await expect(byId(page, 'new-note-screen')).toBeVisible();
  await expect(byId(page, 'new-note-text')).toBeVisible();
});

test('a failure with no code at all still shows its reason and the ways on', async ({ page }) => {
  // Notes that failed before the code column existed. They must not lose their message.
  await installFakes(page, {
    ...ON,
    notes: botNote('failed'),
    botPhases: [{ phase: 'failed', status: 'failed', reason: 'Gyan could not record that call.' }],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await expect(page.getByText('Gyan could not record that call.').first()).toBeVisible();
  await expect(byId(page, 'note-ways-on')).toBeVisible();
  await expect(page.getByTestId('note-ways-on-advice')).toBeHidden();
});

test('a note that did NOT come from a bot is left alone', async ({ page }) => {
  // The ways on belong to a bot that did not work. An upload that failed has its own Retry and a
  // different story, and bolting three cards onto it would be noise.
  await installFakes(page, {
    ...ON,
    notes: [noteRow({ id: NOTE, title: 'A failed upload', status: 'failed' })],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await expect(page.getByTestId('note-ways-on')).toBeHidden();
});

// ---------------------------------------------------------------------------
// 8. A refusal on the Meeting link screen offers the same three things
// ---------------------------------------------------------------------------

test('a refusal from the server offers the ways on too', async ({ page }) => {
  await installFakes(page, {
    ...ON,
    botProblem:
      'Gyan has reached its meeting bot limit for today. This is a safety limit, not a problem with your account. Please try again tomorrow.',
  });
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await byId(page, 'meeting-link-url').fill('https://meet.google.com/abc-defg-hij');
  await byId(page, 'meeting-link-consent').click();
  await byId(page, 'meeting-link-send').click();

  await expect(page.getByText(/reached its meeting bot limit for today/)).toBeVisible();
  await expect(byId(page, 'meeting-link-ways-on')).toBeVisible();
});

test('and so does an unsupported link', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/meeting-link');

  await expect(page.getByTestId('meeting-link-ways-on')).toBeHidden();
  await byId(page, 'meeting-link-url').fill('https://acme.slack.com/huddle/T01/C02');
  await expect(byId(page, 'meeting-link-ways-on')).toBeVisible();
});

// ---------------------------------------------------------------------------
// 9. Both widths
// ---------------------------------------------------------------------------

test.describe('it fits', () => {
  test('a Webex link on a phone, with no sideways scroll', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await installFakes(page, ON);
    await signIn(page);
    await gotoApp(page, '/meeting-link');
    await byId(page, 'meeting-link-url').fill(WEBEX);
    await expect(byId(page, 'meeting-link-limits')).toBeVisible();
    await expectNoSideScroll(page);
  });

  test('the GoTo confirmation on a phone, with no sideways scroll', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await installFakes(page, ON);
    await signIn(page);
    await gotoApp(page, '/meeting-link');
    await byId(page, 'meeting-link-url').fill(GOTO);
    await expect(byId(page, 'meeting-link-quiet-consent')).toBeVisible();
    await expectNoSideScroll(page);
  });

  test('a failed bot note at 1280 pixels', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await installFakes(page, {
      ...ON,
      notes: botNote('failed'),
      botPhases: [
        {
          phase: 'failed',
          status: 'failed',
          reason:
            'Nobody let Gyan into the meeting, so there was nothing to record. Somebody already in the call has to admit it from the waiting room.',
          failureCode: 'not_admitted',
        },
      ],
    });
    await signIn(page);
    await gotoApp(page, `/note/${NOTE}`);
    await expect(byId(page, 'note-ways-on')).toBeVisible();
    await expectNoSideScroll(page);
  });
});

// ---------------------------------------------------------------------------
// 8. In the call, not recording yet (2026-12-09)
// ---------------------------------------------------------------------------
// From a real call. A notetaker joined a GoTo Meeting and sat there in the participant list while
// the note went on saying "In waiting room", under a heading asking the founder to go and let in
// a bot that was already in the room with them.
//
// The whole stage had no test because it had no name: it was folded into "asking to join", which
// ranks below the waiting room, so the news that the bot had got in was thrown away as a step
// backwards. These are the tests that stage never had.

test('IN THE CALL is its own thing, and does not ask the founder to let anybody in', async ({
  page,
}) => {
  await installFakes(page, {
    ...ON,
    botPlatform: 'goto',
    notes: botNote('joined'),
    botPhases: [{ phase: 'joined', status: 'joined' }],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await expect(page.getByText('gyan Notetaker (Sam Carter) is in the call')).toBeVisible();
  await expect(page.getByLabel('Status: In the call', { exact: true })).toBeVisible();

  // THE BUG, named. Neither the heading nor the badge may say any of this.
  await expect(page.getByText(/Let gyan Notetaker/)).toBeHidden();
  await expect(page.getByText(/waiting room/i)).toBeHidden();
});

test('on GoTo it says it is about to record, because GoTo asks nobody anything', async ({
  page,
}) => {
  await installFakes(page, {
    ...ON,
    botPlatform: 'goto',
    notes: botNote('joined'),
    botPhases: [{ phase: 'joined', status: 'joined' }],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await expect(page.getByText(/about to start recording/)).toBeVisible();
  // Nothing to do, so no burnt orange edge: that colour means "still to do" everywhere in Gyan.
  await expect(byId(page, 'note-bot-live')).toBeVisible();
});

test('ON ZOOM it says what Zoom is asking, because Zoom asks something', async ({ page }) => {
  // The same stage, the opposite advice. On Zoom this is the moment the host is asked to allow
  // recording, with about a minute to answer -- so this is the one platform where the person
  // really does have something to do, and it is NOT admitting the bot.
  await installFakes(page, {
    ...ON,
    botPlatform: 'zoom',
    notes: botNote('joined'),
    botPhases: [{ phase: 'joined', status: 'joined' }],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await expect(page.getByText('gyan Notetaker (Sam Carter) is in the call')).toBeVisible();
  await expect(page.getByText(/Zoom now asks you to allow recording/)).toBeVisible();
  await expect(page.getByText(/Let gyan Notetaker/)).toBeHidden();
});

test('it can still be stopped from in the call', async ({ page }) => {
  // Somebody who changes their mind the moment they see the notetaker arrive must be able to get
  // it out again. Leaving the new phase out of that list would have taken the button away.
  await installFakes(page, {
    ...ON,
    botPlatform: 'goto',
    notes: botNote('joined'),
    botPhases: [{ phase: 'joined', status: 'joined' }],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await expect(byId(page, 'note-bot-stop')).toBeVisible();
});

test('the whole walk, waiting room to recording, without going backwards', async ({ page }) => {
  // One phase per time the screen asks. This is the sequence the real GoTo call sent.
  await installFakes(page, {
    ...ON,
    botPlatform: 'goto',
    notes: botNote('joining'),
    botPhases: [
      { phase: 'joining', status: 'joining' },
      { phase: 'waiting', status: 'waiting' },
      { phase: 'joined', status: 'joined' },
      { phase: 'recording', status: 'recording' },
    ],
  });
  await signIn(page);
  await gotoApp(page, `/note/${NOTE}`);

  await expect(page.getByText(/is asking to join/)).toBeVisible();
  await expect(page.getByText(/Let gyan Notetaker/)).toBeVisible();
  await expect(page.getByText('gyan Notetaker (Sam Carter) is in the call')).toBeVisible();
  await expect(page.getByText('gyan Notetaker (Sam Carter) is recording')).toBeVisible();
  // And it stayed there: the words that belong to the two earlier stages are gone for good.
  await expect(page.getByText(/Let gyan Notetaker/)).toBeHidden();
  await expect(page.getByText(/is asking to join/)).toBeHidden();
});

test.describe('it fits', () => {
  test('a note that is in the call, on a phone, with no sideways scroll', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await installFakes(page, {
      ...ON,
      botPlatform: 'zoom',
      notes: botNote('joined'),
      botPhases: [{ phase: 'joined', status: 'joined' }],
    });
    await signIn(page);
    await gotoApp(page, `/note/${NOTE}`);
    await expect(page.getByText(/Zoom now asks you to allow recording/)).toBeVisible();
    await expectNoSideScroll(page);
  });
});

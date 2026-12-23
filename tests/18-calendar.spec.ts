/**
 * Connecting a calendar, and choosing which meetings Gyan joins by itself (prompt 15).
 *
 * NO REAL CALENDAR IS EVER READ AND NO REAL BOT IS EVER BOOKED, and that is structural rather
 * than careful: these scripts run the web app against a made-up Supabase address with every call
 * intercepted by tests/fixtures/fake-api.ts, so the real `calendar` server function never runs,
 * Google and Microsoft are never reached, and the real bot service is never reached either. The
 * fake answers a Connect press with the address the app WOULD open, and the script checks that
 * address rather than following it.
 *
 * The things a browser cannot check are checked in Jest instead, which is the stronger place for
 * them: the signed state cannot be tampered with (__tests__/calendar-oauth-test.ts), the request
 * to the service carries the whole bot config (__tests__/calendar-provider-test.ts), and every
 * branch of the sync -- a moved meeting, a cancelled one, the switch being off
 * (__tests__/calendar-pipeline-test.ts).
 */
import { expect, test } from '@playwright/test';

import { FAKE_CALENDAR, gotoApp, installFakes, noteRow, PLAN_PRO, signIn } from './fixtures/fake-api';
import { byId, DESKTOP, expectNoSideScroll, openSettingsPage, PHONE } from './fixtures/nav';

/** An account with the switch on and hours to spend, which is what the founder's test account is. */
const ON = { botEnabled: true, planAndUsage: PLAN_PRO };

/** A calendar already connected, which is where most of these scripts start. */
const CONNECTED = { ...ON, calendar: { ...FAKE_CALENDAR } };
/** The same, with the auto-join notice already confirmed. */
const CONFIRMED = { ...ON, calendar: { ...FAKE_CALENDAR, has_consent: true } };

// ---------------------------------------------------------------------------
// With the switch off, which is where every account starts
// ---------------------------------------------------------------------------

test('with the switch off, nothing can be connected and the page says why', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await expect(byId(page, 'integrations-switched-off')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Meeting bot is switched off for this account' })).toBeVisible();
  await expect(page.getByText(/checked by a lawyer/)).toBeVisible();
  // The buttons are there to be read, and refuse to be pressed.
  await expect(byId(page, 'integrations-connect-google')).toBeDisabled();
  await expect(byId(page, 'integrations-connect-microsoft')).toBeDisabled();
});

test('with the switch off, New note offers no Upcoming meetings card', async ({ page }) => {
  await installFakes(page, { calendar: { ...FAKE_CALENDAR } });
  await signIn(page);
  await byId(page, 'home-new-note').click();

  await expect(page.getByTestId('new-note-upcoming')).toBeHidden();
});

test('THE SWITCH OFF BLOCKS EVERYTHING, even for a calendar that is already connected', async ({
  page,
}) => {
  // The one that matters. A calendar connected before the switch was turned off must not keep
  // scheduling, and the screen has to say so rather than looking like it is working.
  await installFakes(page, { botEnabled: false, calendar: { ...FAKE_CALENDAR, has_consent: true } });
  await signIn(page);
  await gotoApp(page, '/upcoming');

  // A list of switches that would all refuse is worse than no list, so the screen says why and
  // draws nothing. Nothing is scheduled either way -- the database sees to that.
  await expect(byId(page, 'upcoming-screen')).toBeVisible();
  await expect(byId(page, 'upcoming-switched-off')).toBeVisible();
  await expect(page.getByText(/checked by a lawyer/)).toBeVisible();
  await expect(page.getByTestId('upcoming-row-event-standup')).toBeHidden();
  await expect(page.getByTestId('upcoming-toggle-event-standup')).toBeHidden();
});

// ---------------------------------------------------------------------------
// Connecting
// ---------------------------------------------------------------------------

/**
 * Stops the sign-in actually being followed, and says where the page tried to go.
 *
 * The sign-in must not be followed: it would leave the test sitting on Google's real page. It
 * is caught at the network rather than by replacing `window.open`, which is how this was done
 * until 2026-12-17 -- and which stopped being enough the moment connecting a calendar started
 * moving the PAGE instead of opening a second window.
 */
async function catchTheSignIn(page: import('@playwright/test').Page): Promise<string[]> {
  const wentTo: string[] = [];
  for (const host of ['https://accounts.google.com/**', 'https://login.microsoftonline.com/**']) {
    await page.route(host, async (route) => {
      wentTo.push(route.request().url());
      await route.abort();
    });
  }
  // And a second window, so the test can prove there was not one.
  await page.addInitScript(() => {
    const w = window as unknown as { open: () => null; __opened?: number };
    w.__opened = 0;
    w.open = () => {
      w.__opened = (w.__opened ?? 0) + 1;
      return null;
    };
  });
  return wentTo;
}

/**
 * THE BUG THIS TEST EXISTS FOR, reported by the founder on 2026-12-17: connecting a calendar
 * opened a SECOND WINDOW, that window became the screen they were looking at, and the Gyan they
 * started from sat behind it. It is the same fault Google sign-in had and that prompt 19 fixed
 * in a different file; this one never got the fix.
 */
test('Connect Google Calendar moves THIS page to Google, and opens no second window', async ({ page }) => {
  const recorder = await installFakes(page, ON);
  const wentTo = await catchTheSignIn(page);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-connect-google').click();

  const asked = recorder.functionCalls.find((c) => c.name === 'calendar');
  expect(asked?.body).toMatchObject({ action: 'start', provider: 'google' });

  // The page itself went to Google.
  await expect.poll(() => wentTo.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(wentTo[0]).toContain('accounts.google.com');
  // And nothing opened a second copy of Gyan behind it.
  expect(await page.evaluate(() => (window as unknown as { __opened?: number }).__opened ?? 0)).toBe(0);
});

test('Connect Outlook asks for Microsoft, the same way', async ({ page }) => {
  const recorder = await installFakes(page, ON);
  const wentTo = await catchTheSignIn(page);
  await signIn(page);
  await openSettingsPage(page, 'integrations');
  await byId(page, 'integrations-connect-microsoft').click();

  const asked = recorder.functionCalls.find((c) => c.name === 'calendar');
  expect(asked?.body).toMatchObject({ action: 'start', provider: 'microsoft' });
  await expect.poll(() => wentTo.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(wentTo[0]).toContain('login.microsoftonline.com');
});

test('coming back from a sign-in says what happened, and shows the connection', async ({ page }) => {
  await installFakes(page, CONNECTED);
  await signIn(page);
  // This is the address the server redirects the browser to when it has finished.
  await gotoApp(page, '/settings/integrations?calendar=connected');

  await expect(page.getByText('Your calendar is connected.')).toBeVisible();
  await expect(byId(page, 'integrations-connected')).toBeVisible();
  await expect(page.getByText(/sam\.carter@example\.com/)).toBeVisible();
  await expect(page.getByText(/read your meetings but not change them/)).toBeVisible();
});

test('a sign-in that could not be checked says so, and connects nothing', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/settings/integrations?calendar=rejected');

  await expect(page.getByText('That sign-in could not be checked. Please start again.')).toBeVisible();
  // Still offering to connect, because nothing was.
  await expect(byId(page, 'integrations-connect-google')).toBeVisible();
});

test('pressing Cancel on the consent screen is not treated as a failure', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/settings/integrations?calendar=cancelled');

  await expect(page.getByText('Nothing was connected.')).toBeVisible();
});

// ---------------------------------------------------------------------------
// The upcoming meetings list
// ---------------------------------------------------------------------------

test('the list shows each meeting with its time, platform and people', async ({ page }) => {
  await installFakes(page, CONNECTED);
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await expect(byId(page, 'upcoming-screen')).toBeVisible();
  // The one fact that matters to everybody who is not holding the phone, and it is first.
  await expect(page.getByText(/Everybody in the meeting sees the notetaker by name/)).toBeVisible();

  await expect(byId(page, 'upcoming-row-event-standup')).toBeVisible();
  await expect(page.getByText('Monday stand-up')).toBeVisible();
  await expect(page.getByText('Acme kick-off')).toBeVisible();
  await expect(page.getByText('Quarter review')).toBeVisible();

  // Platform, how many people, and who set it up -- in one quiet line.
  await expect(page.getByText(/Google Meet · 2 people, all from your organisation · You set it up/)).toBeVisible();
  await expect(page.getByText(/Microsoft Teams · 3 people, 2 outside/)).toBeVisible();
});

test('EVERY MEETING STARTS OFF, and says so in words as well as a switch', async ({ page }) => {
  await installFakes(page, CONNECTED);
  await signIn(page);
  await gotoApp(page, '/upcoming');

  for (const id of ['event-standup', 'event-acme', 'event-review']) {
    const toggle = byId(page, `upcoming-toggle-${id}`);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
  }
  // Colour is never the only signal: the row says it in a sentence.
  await expect(page.getByText('Not recording: you have not turned this meeting on.').first()).toBeVisible();
});

test('the list is in time order, soonest first', async ({ page }) => {
  await installFakes(page, CONNECTED);
  await signIn(page);
  await gotoApp(page, '/upcoming');

  // Wait for the LAST row to arrive before reading anything. innerText() takes whatever is on
  // the page at that instant and does not retry, so without this the whole screen can still be
  // a skeleton and both lookups come back -1 -- which is how this passed on its own and failed
  // once in the full run, when everything is slower.
  await expect(byId(page, 'upcoming-row-event-review')).toBeVisible();

  // Read off the page rather than from a locator per row: `getByTestId` with a regular
  // expression does not match a `data-testid` the way a string does.
  const order = (await byId(page, 'upcoming-screen').innerText()) ?? '';
  expect(order).toContain('Monday stand-up');
  expect(order.indexOf('Monday stand-up')).toBeLessThan(order.indexOf('Acme kick-off'));
  expect(order.indexOf('Acme kick-off')).toBeLessThan(order.indexOf('Quarter review'));
});

test('with no calendar connected, the list offers to connect one', async ({ page }) => {
  await installFakes(page, ON);
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await expect(byId(page, 'upcoming-no-calendar')).toBeVisible();
  await byId(page, 'upcoming-connect').click();
  await expect(byId(page, 'integrations-screen')).toBeVisible();
});

test('a calendar that has disconnected says so, and sends you to fix it', async ({ page }) => {
  await installFakes(page, {
    ...ON,
    calendar: { ...FAKE_CALENDAR, status: 'disconnected' },
  });
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await expect(byId(page, 'upcoming-disconnected')).toBeVisible();
  await expect(page.getByText(/Connect it again to keep meetings joining/)).toBeVisible();
  // And no meetings are listed, because none of them would be recorded.
  await expect(page.getByTestId('upcoming-row-event-standup')).toBeHidden();
});

test('an empty calendar explains why it is empty', async ({ page }) => {
  await installFakes(page, { ...CONNECTED, calendarMeetings: [] });
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await expect(byId(page, 'upcoming-empty')).toBeVisible();
  await expect(page.getByText(/only lists meetings a notetaker could actually join/)).toBeVisible();
});

test('a calendar Gyan cannot read offers Try again, and trying again works', async ({ page }) => {
  const recorder = await installFakes(page, { ...CONNECTED, calendarReadFails: true });
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await expect(page.getByRole('heading', { name: 'Gyan could not read your calendar' })).toBeVisible();
  await byId(page, 'upcoming-retry').click();
  // Two attempts, which is what proves the button does something.
  expect(recorder.functionCalls.filter((c) => c.name === 'calendar').length).toBeGreaterThanOrEqual(2);
});

// ---------------------------------------------------------------------------
// Turning one meeting on and off
// ---------------------------------------------------------------------------

test('turning one meeting on books a notetaker, and the row says so', async ({ page }) => {
  const recorder = await installFakes(page, CONFIRMED);
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await byId(page, 'upcoming-toggle-event-standup').click();

  await expect(byId(page, 'upcoming-toggle-event-standup')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('A notetaker is booked for this meeting.')).toBeVisible();
  await expect(page.getByText('Gyan will join that meeting.')).toBeVisible();
  // And a way to undo it, right there.
  await expect(byId(page, 'upcoming-cancel-event-standup')).toBeVisible();

  const asked = recorder.functionCalls.filter((c) => c.name === 'calendar').pop();
  expect(asked?.body).toMatchObject({ action: 'choose', event_id: 'event-standup', on: true });
});

test('cancelling a notetaker turns the meeting off again', async ({ page }) => {
  const recorder = await installFakes(page, {
    ...CONFIRMED,
    calendarMeetings: [
      {
        id: 'event-standup',
        title: 'Monday stand-up',
        inHours: 2,
        platform: 'meet',
        attendees: [{ email: 'sam.carter@example.com', name: 'Sam Carter' }],
        mine: true,
        scheduled: true,
        chosen: 'on',
      },
    ],
  });
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await expect(byId(page, 'upcoming-toggle-event-standup')).toHaveAttribute('aria-checked', 'true');
  await byId(page, 'upcoming-cancel-event-standup').click();

  await expect(byId(page, 'upcoming-toggle-event-standup')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Gyan will not join that meeting.')).toBeVisible();
  const asked = recorder.functionCalls.filter((c) => c.name === 'calendar').pop();
  expect(asked?.body).toMatchObject({ action: 'choose', event_id: 'event-standup', on: false });
});

test('a meeting cannot be turned on before the notice is confirmed', async ({ page }) => {
  // CONNECTED, not CONFIRMED: the notice has never been agreed to.
  await installFakes(page, CONNECTED);
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await byId(page, 'upcoming-toggle-event-standup').click();

  await expect(page.getByText(/Confirm the auto-join notice/)).toBeVisible();
  // And it really is still off, not just saying so.
  await expect(byId(page, 'upcoming-toggle-event-standup')).toHaveAttribute('aria-checked', 'false');
});

test('a refusal that saved nothing puts the switch back', async ({ page }) => {
  // The checks that run BEFORE the choice is written -- no consent, the switch off, a meeting
  // that has been cancelled. Nothing was kept, so the switch must not claim otherwise.
  await installFakes(page, {
    ...CONFIRMED,
    calendarProblem: 'Gyan could not change that meeting. Please try again.',
    calendarProblemStatus: 400,
  });
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await byId(page, 'upcoming-toggle-event-standup').click();

  await expect(page.getByText(/could not change that meeting/)).toBeVisible();
  await expect(byId(page, 'upcoming-toggle-event-standup')).toHaveAttribute('aria-checked', 'false');
  await expect(byId(page, 'upcoming-retry-event-standup')).toHaveCount(0);
});

/**
 * The founder hit this on 4 December. Out of bot hours, the row showed a switch reading Off
 * beside the sentence "Not recording: you turned this meeting on" -- two true halves that
 * contradicted each other, and an Off that was a lie, because the choice really was saved and
 * the next calendar sync would have booked the notetaker.
 */
test('a meeting Gyan could not book yet stays ON, and says it is waiting', async ({ page }) => {
  await installFakes(page, {
    ...CONFIRMED,
    calendarProblem: 'You have used all your meeting bot hours this month. They start again on the 1st.',
    calendarProblemStatus: 402,
    // Out of hours is refused by the BOOKING, after the choice has been written down.
    calendarProblemChosen: 'on',
  });
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await byId(page, 'upcoming-toggle-event-standup').click();

  // The refusal is still said plainly...
  await expect(page.getByText(/used all your meeting bot hours/)).toBeVisible();
  // ...and the switch agrees with the database rather than with what Gyan managed.
  await expect(byId(page, 'upcoming-toggle-event-standup')).toHaveAttribute('aria-checked', 'true');
  // The row says what is actually going on, and never the old contradiction.
  await expect(page.getByText(/could not book a notetaker yet/)).toBeVisible();
  await expect(page.getByText('Not recording: you turned this meeting on.')).toHaveCount(0);
  // And there is a way to ask again without waiting for the calendar to change.
  await expect(byId(page, 'upcoming-retry-event-standup')).toBeVisible();
});

test('a meeting already under way offers the note, not a switch', async ({ page }) => {
  // Cancelling a bot that is in the call is a different act, and the note is where it is done.
  await installFakes(page, {
    ...CONFIRMED,
    calendarMeetings: [
      {
        id: 'event-standup',
        title: 'Monday stand-up',
        inHours: 0.2,
        platform: 'meet',
        attendees: [{ email: 'sam.carter@example.com', name: 'Sam Carter' }],
        mine: true,
        scheduled: true,
        chosen: 'on',
        phase: 'recording',
        noteId: '77777777-7777-4777-8777-777777777777',
      },
    ],
  });
  await signIn(page);
  await gotoApp(page, '/upcoming');

  await expect(page.getByText('Under way')).toBeVisible();
  await expect(page.getByTestId('upcoming-toggle-event-standup')).toBeHidden();
  await expect(byId(page, 'upcoming-open-event-standup')).toBeVisible();
});

// ---------------------------------------------------------------------------
// The auto-join rules
// ---------------------------------------------------------------------------

test('the safest rule is the one that is chosen to begin with', async ({ page }) => {
  await installFakes(page, CONNECTED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await expect(byId(page, 'integrations-rule-chosen')).toHaveAttribute('aria-checked', 'true');
  await expect(byId(page, 'integrations-rule-organizer')).toHaveAttribute('aria-checked', 'false');
  await expect(byId(page, 'integrations-rule-any-link')).toHaveAttribute('aria-checked', 'false');
  // And each one says what it will pick up, rather than selling it.
  await expect(page.getByText(/Nothing is recorded until you turn that meeting on/)).toBeVisible();
  await expect(page.getByText(/including ones other people set up/)).toBeVisible();
});

test('A BROAD RULE ASKS FOR THE NOTICE FIRST, and saves nothing until it is confirmed', async ({
  page,
}) => {
  const recorder = await installFakes(page, CONNECTED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-rule-any-link').click();

  // The five lines, on the page rather than in a dialog somebody dismisses.
  await expect(byId(page, 'integrations-consent-panel')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Before Gyan joins by itself' })).toBeVisible();
  await expect(page.getByText(/not looked at one by one/)).toBeVisible();
  await expect(page.getByText(/Turn a meeting off in Upcoming meetings/)).toBeVisible();
  await expect(page.getByText(/Nothing is recorded in secret/)).toBeVisible();
  // Still DRAFT until a lawyer has read it.
  await expect(page.getByText(/DRAFT wording: a lawyer has not checked these words yet/)).toBeVisible();

  // Nothing has been saved yet.
  const rules = recorder.functionCalls.filter(
    (c) => c.name === 'calendar' && (c.body as { action?: string } | undefined)?.action === 'rules',
  );
  expect(rules).toHaveLength(0);
});

test('ticking the notice saves the rule, and the consent travels with it', async ({ page }) => {
  const recorder = await installFakes(page, CONNECTED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-rule-organizer').click();
  await byId(page, 'integrations-consent').click();

  await expect(page.getByText('Saved')).toBeVisible();
  const saved = recorder.functionCalls
    .filter((c) => c.name === 'calendar')
    .map((c) => c.body as Record<string, unknown>)
    .filter((b) => b.action === 'rules')
    .pop();
  expect(saved).toMatchObject({ rule: 'organizer' });
  // The version AND a fingerprint of the exact words that were on the screen.
  expect(saved?.consent).toMatchObject({ version: 'a1' });
  expect(String((saved?.consent as { hash?: string })?.hash)).toMatch(/^a1-[0-9a-f]{8}-\d+$/);
  // And the notice is gone, because it has been given.
  await expect(page.getByTestId('integrations-consent-panel')).toBeHidden();
});

test('the safest rule needs no notice at all', async ({ page }) => {
  const recorder = await installFakes(page, CONFIRMED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-rule-any-link').click();
  await expect(page.getByText('Saved')).toBeVisible();
  await byId(page, 'integrations-rule-chosen').click();

  const saved = recorder.functionCalls
    .filter((c) => c.name === 'calendar')
    .map((c) => c.body as Record<string, unknown>)
    .filter((b) => b.action === 'rules')
    .pop();
  expect(saved).toMatchObject({ rule: 'chosen' });
  await expect(page.getByTestId('integrations-consent-panel')).toBeHidden();
});

test('skip words are saved, and a broader rule honours them', async ({ page }) => {
  const recorder = await installFakes(page, CONFIRMED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-rule-any-link').click();
  await expect(page.getByText('Saved')).toBeVisible();

  await byId(page, 'integrations-skip-words').fill('quarter, private');
  // Saved on leaving the box, so nothing is lost by walking away.
  await byId(page, 'integrations-skip-words').blur();

  // WAITED FOR, NOT READ STRAIGHT AWAY. Blurring the box starts a save; reading the recorded
  // calls on the next line is a race with it, and the last `rules` call was usually still the
  // one from choosing the rule a moment earlier -- which carries no skip words at all. That is
  // what made this the one flaky script in the suite, found while re-running everything on
  // 2026-12-17.
  const lastRules = () =>
    recorder.functionCalls
      .filter((c) => c.name === 'calendar')
      .map((c) => c.body as Record<string, unknown>)
      .filter((b) => b.action === 'rules')
      .pop()?.skip_words;
  await expect.poll(lastRules, { timeout: 15_000 }).toEqual(['quarter', 'private']);

  // And the list now says that meeting is left alone, naming the word.
  await gotoApp(page, '/upcoming');
  await expect(page.getByText(/Not recording: the title contains .quarter./)).toBeVisible();
});

test('skipping meetings with no outside guests leaves the internal one alone', async ({ page }) => {
  await installFakes(page, CONFIRMED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-rule-any-link').click();
  await expect(page.getByText('Saved')).toBeVisible();
  await page.getByRole('switch', { name: /Skip meetings with no outside guests/ }).click();

  await gotoApp(page, '/upcoming');
  // The stand-up is all @example.com, the Acme meeting has outside guests.
  await expect(
    page.getByText(/Not recording: nobody outside your own organisation is invited/).first(),
  ).toBeVisible();
  await expect(page.getByText('A notetaker is booked for this meeting.').first()).toBeHidden();
});

test('a broad rule explains, on each row, why it is recording that meeting', async ({ page }) => {
  await installFakes(page, CONFIRMED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');
  await byId(page, 'integrations-rule-organizer').click();
  await expect(page.getByText('Saved')).toBeVisible();

  await gotoApp(page, '/upcoming');
  await expect(page.getByText('Not recording: somebody else organised it.')).toBeVisible();
});

// ---------------------------------------------------------------------------
// The notetaker's name
// ---------------------------------------------------------------------------

test('the owner can change what the notetaker is called', async ({ page }) => {
  const recorder = await installFakes(page, CONNECTED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-bot-name').fill('Acme Notetaker');
  await byId(page, 'integrations-bot-name').blur();

  await expect(page.getByText('Saved')).toBeVisible();
  const saved = recorder.updates.filter((u) => u.table === 'save_meeting_bot_settings').pop();
  expect(saved?.body).toMatchObject({ p_settings: { bot_name: 'Acme Notetaker' } });
});

test('a team member may read the name but not change it', async ({ page }) => {
  await installFakes(page, { ...CONNECTED, isOwner: false });
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await expect(page.getByText('Only the account owner can change what the bot is called.')).toBeVisible();
  // Not toBeDisabled: a read-only text box in React Native Web is `readonly`, not `disabled`,
  // which is the right thing for a screen reader to announce -- the value is still readable.
  await expect(byId(page, 'integrations-bot-name')).not.toBeEditable();
});

// ---------------------------------------------------------------------------
// Disconnecting
// ---------------------------------------------------------------------------

test('DISCONNECT ASKS FIRST, and says exactly what goes', async ({ page }) => {
  await installFakes(page, CONFIRMED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-disconnect').click();

  await expect(page.getByRole('heading', { name: 'Disconnect this calendar?' })).toBeVisible();
  await expect(page.getByText(/will lose access to your calendar/)).toBeVisible();
  await expect(page.getByText('Gyan can no longer read your meetings')).toBeVisible();
  await expect(page.getByText('Which meetings you turned on is deleted')).toBeVisible();
  await expect(page.getByText('Notes already made are kept')).toBeVisible();
});

test('cancelling the question changes nothing', async ({ page }) => {
  const recorder = await installFakes(page, CONFIRMED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-disconnect').click();
  await byId(page, 'integrations-disconnect-dialog-cancel').click();

  await expect(byId(page, 'integrations-connected')).toBeVisible();
  const asked = recorder.functionCalls.filter(
    (c) => c.name === 'calendar' && (c.body as { action?: string } | undefined)?.action === 'disconnect',
  );
  expect(asked).toHaveLength(0);
});

test('disconnecting removes the connection and offers to start again', async ({ page }) => {
  const recorder = await installFakes(page, CONFIRMED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-disconnect').click();
  await byId(page, 'integrations-disconnect-dialog-confirm').click();

  await expect(page.getByText('Your calendar is disconnected.')).toBeVisible();
  await expect(byId(page, 'integrations-connect-google')).toBeVisible();
  const asked = recorder.functionCalls.filter(
    (c) => c.name === 'calendar' && (c.body as { action?: string } | undefined)?.action === 'disconnect',
  );
  expect(asked).toHaveLength(1);
});

test('and after disconnecting, Upcoming meetings has nothing to show', async ({ page }) => {
  await installFakes(page, CONFIRMED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');
  await byId(page, 'integrations-disconnect').click();
  await byId(page, 'integrations-disconnect-dialog-confirm').click();
  await expect(byId(page, 'integrations-connect-google')).toBeVisible();

  await gotoApp(page, '/upcoming');
  await expect(byId(page, 'upcoming-no-calendar')).toBeVisible();
});

// ---------------------------------------------------------------------------
// Getting there, and the shape of the screens
// ---------------------------------------------------------------------------

test('New note offers Upcoming meetings once a calendar is connected', async ({ page }) => {
  await installFakes(page, CONNECTED);
  await signIn(page);
  await byId(page, 'home-new-note').click();

  await byId(page, 'new-note-upcoming').click();
  await expect(byId(page, 'upcoming-screen')).toBeVisible();
});

test('Integrations links straight to Upcoming meetings', async ({ page }) => {
  await installFakes(page, CONNECTED);
  await signIn(page);
  await openSettingsPage(page, 'integrations');

  await byId(page, 'integrations-row-upcoming').click();
  await expect(byId(page, 'upcoming-screen')).toBeVisible();
});

test('both screens fit a phone and a wide window, and neither scrolls sideways', async ({ page }) => {
  await installFakes(page, CONFIRMED);
  await signIn(page);

  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);

    await openSettingsPage(page, 'integrations');
    await expect(byId(page, 'integrations-screen')).toBeVisible();
    await expectNoSideScroll(page);

    await gotoApp(page, '/upcoming');
    await expect(byId(page, 'upcoming-screen')).toBeVisible();
    await expectNoSideScroll(page);
  }
});

test('every switch says On or Off in words, so colour is never the only signal', async ({ page }) => {
  await installFakes(page, CONFIRMED);
  await signIn(page);
  await gotoApp(page, '/upcoming');

  const row = byId(page, 'upcoming-row-event-standup');
  // `exact`, because getByText matches a SUBSTRING by default and "On" is inside "Monday" and
  // inside "organisation". That is the fifth time a loose locator has cost time in this project.
  await expect(row.getByText('Off', { exact: true })).toBeVisible();
  await byId(page, 'upcoming-toggle-event-standup').click();
  await expect(row.getByText('On', { exact: true })).toBeVisible();
});

test('both screens have help, and it opens and closes', async ({ page }) => {
  await installFakes(page, CONNECTED);
  await signIn(page);

  await openSettingsPage(page, 'integrations');
  await byId(page, 'help-button-settingsIntegrations').click();
  await expect(page.getByRole('heading', { name: 'Integrations', level: 2 })).toBeVisible();
  // THE CORNER OF THE BACKDROP, NOT ITS MIDDLE. The backdrop covers the whole window, so its
  // centre point -- where a plain click lands -- is underneath the sheet at phone width, where
  // the sheet is anchored to the bottom and fills most of the screen. The top-left corner is
  // bare at every width, and tapping bare dark space is what a person actually does.
  await byId(page, 'help-backdrop').click({ position: { x: 8, y: 8 } });

  await gotoApp(page, '/upcoming');
  await byId(page, 'help-button-upcoming').click();
  await expect(page.getByRole('heading', { name: 'Upcoming meetings', level: 2 })).toBeVisible();
});

// ---------------------------------------------------------------------------
// A meeting that has not happened yet (prompt 15.1)
// ---------------------------------------------------------------------------

/**
 * A booking made on Thursday for Monday used to be written down as 'joining', so Home showed a
 * note claiming to be joining a call all weekend -- and asked the server for news about it every
 * few seconds the whole time. It now says what is true.
 */
test('a meeting that is days away says Scheduled, not Joining', async ({ page }) => {
  await installFakes(page, {
    ...CONFIRMED,
    notes: [
      noteRow({ id: 'n-booked', title: 'Monday planning', source: 'bot', status: 'scheduled' }),
      noteRow({ id: 'n-busy', title: 'Budget chat', status: 'transcribing' }),
    ],
  });
  await signIn(page);

  const booked = page.getByText('Monday planning');
  await expect(booked).toBeVisible();
  await expect(page.getByText('Scheduled', { exact: true })).toBeVisible();
  // The word it used to show, and must not show again while nothing is happening.
  await expect(page.getByText('Joining', { exact: true })).toHaveCount(0);
  // A note that really is being worked on still says so, so this did not simply go quiet.
  await expect(page.getByText('Transcribing', { exact: true })).toBeVisible();
});

test('a scheduled note offers nothing to stop, because nothing has started', async ({ page }) => {
  await installFakes(page, {
    ...CONFIRMED,
    notes: [noteRow({ id: 'n-booked', title: 'Monday planning', source: 'bot', status: 'scheduled' })],
  });
  await signIn(page);
  await gotoApp(page, '/note/n-booked');

  await expect(page.getByText('Scheduled', { exact: true })).toBeVisible();
  // Stop recording belongs to a bot that is in a call. This one is a booking, and it is cancelled
  // from Upcoming meetings instead.
  await expect(page.getByRole('button', { name: /Stop recording/i })).toHaveCount(0);
});

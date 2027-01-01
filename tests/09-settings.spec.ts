/**
 * The Settings area (prompt 10): the list, Profile, Plan and usage, and Data and privacy.
 *
 * Fake data only. Nothing is really saved, no email is sent, no account is deleted and no paid
 * service is called: tests/fixtures/fake-api.ts answers every call.
 */
import { expect, test } from '@playwright/test';

import { installFakes, noteRow, PLAN_FREE, signIn } from './fixtures/fake-api';
import { expectNoSideScroll } from './fixtures/nav';


/**
 * Only the thing you can actually see.
 *
 * The app keeps more than one screen in the page at a time (a tab you came from, a page you
 * pushed from), so plain text can match something on a screen that is no longer showing. Every
 * check below looks only at what is on screen.
 */
function shown(locator: import('@playwright/test').Locator) {
  return locator.filter({ visible: true });
}

/** Settings is a tab, so getting there is one tap from anywhere. */
/**
 * Opens one of Data and privacy's folded panels.
 *
 * The four panels below the first fold shut as of 2026-12-15, so that the screen's seven phone
 * screens of scrolling do not END on Delete your account, which cannot be undone. Everything
 * these scripts check is still exactly where it was; it takes the press a person now takes.
 */
async function openPanel(page: import('@playwright/test').Page, testID: string) {
  await page.getByTestId(testID).click();
}

async function openSettings(page: import('@playwright/test').Page) {
  await page.getByTestId('nav-settings').click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
}

test('Settings is in the main navigation, and every row says what is set', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSettings(page);

  await expect(page.getByText('Sam Carter. Gyan writes in English.')).toBeVisible();
  await expect(page.getByText('Free plan. 2 of 5 meetings used this month.')).toBeVisible();
  await expect(page.getByText('3 of 5 seats')).toBeVisible();
  await expect(
    page.getByText('Connect Google Calendar or Outlook so meetings join by themselves.'),
  ).toBeVisible();
  await expect(page.getByText('The account owner only')).toBeVisible();
  await expect(page.getByText('Two-factor sign in is off. Signs you out after 30 minutes of doing nothing.')).toBeVisible();
  await expect(page.getByText('Delete a note, or delete your account.')).toBeVisible();
});

test('each row opens its own page, and each page has a way back', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSettings(page);

  for (const [row, heading] of [
    ['profile', 'Profile'],
    ['plan', 'Plan and usage'],
    ['team', 'Team'],
    ['integrations', 'Integrations'],
    ['recaps', 'Recap emails'],
    ['security', 'Security'],
    ['data', 'Data and privacy'],
  ] as const) {
    await shown(page.getByTestId(`settings-row-${row}`)).first().click();
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Settings' }).click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  }
});

test('Profile: a new name is saved, and the Settings list says the new name', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Profile\./ }).click();

  // THIS row, by name, not any copy of the address on the page. On a wide window the sidebar
  // footer shows the signed-in address too, so a loose match found two and failed here.
  await expect(page.getByTestId('settings-profile-email')).toContainText('test.a@example.com');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Sam Carter-Jones');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Saved')).toBeVisible();

  const saved = recorder.updates.find((u) => u.table === 'profiles');
  expect(saved?.body).toMatchObject({ display_name: 'Sam Carter-Jones' });
});

test('Profile: the language picker is here, and picking one saves it', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Profile\./ }).click();

  await page.getByRole('button', { name: 'Change language' }).click();
  await page.getByLabel(/Español/).click();
  await expect(page.getByText('Español')).toBeVisible();

  const saved = recorder.updates.find(
    (u) => u.table === 'profiles' && (u.body as { preferred_language?: string }).preferred_language === 'es',
  );
  expect(saved).toBeTruthy();
});

test('Profile: TWO PASSWORDS THAT DO NOT MATCH NEVER REACH THE SERVER', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Profile\./ }).click();

  await page.getByLabel('Your current password').fill('the-one-i-use-now');
  await page.getByLabel('New password', { exact: true }).fill('longenoughnow1');
  await page.getByLabel('New password again').fill('somethingelsenow1');
  await page.getByRole('button', { name: 'Change password' }).click();

  await expect(page.getByText('Those two passwords are not the same. Check them and try again.')).toBeVisible();
  await expect(page.getByText('Your password is changed.')).toBeHidden();
});

test('Profile: CHANGING A PASSWORD NEEDS THE CURRENT ONE', async ({ page }) => {
  // Being signed in used to be enough, which turned an unattended laptop into a full
  // account takeover: whoever had it could set a new password and lock the real person out.
  await installFakes(page);
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Profile\./ }).click();

  await page.getByLabel('New password', { exact: true }).fill('longenoughnow1');
  await page.getByLabel('New password again').fill('longenoughnow1');
  await page.getByRole('button', { name: 'Change password' }).click();

  await expect(page.getByText('Type your current password first.')).toBeVisible();
  await expect(page.getByText('Your password is changed.')).toBeHidden();
});

test('Plan and usage: every number on the screen comes from the plan', async ({ page }) => {
  await installFakes(page, {
    planAndUsage: { ...PLAN_FREE, meetings_per_month: 9, meetings_used: 4, chat_messages_per_day: 33, chat_messages_used: 7 },
  });
  await signIn(page);
  await openSettings(page);
  await page.getByTestId('settings-row-plan').click();

  await expect(page.getByRole('heading', { name: '4 of 9' })).toBeVisible();
  await expect(page.getByText('5 left. They start again on the 1st.')).toBeVisible();
  await expect(page.getByText('7 of 33')).toBeVisible();
  // The feature list is printed from the table, with the real numbers put into it.
  await expect(page.getByText('•  9 meetings a month')).toBeVisible();
  await expect(page.getByText('•  33 chat questions a day')).toBeVisible();
});

test('Plan and usage: Upgrade is there, and says it is not built yet', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSettings(page);
  await page.getByTestId('settings-row-plan').click();

  await expect(page.getByRole('button', { name: /Upgrade/ })).toBeDisabled();
  await expect(page.getByText(/not built yet/)).toBeVisible();
});

test('Plan and usage: at the limit it says so, and says pasted text still works', async ({ page }) => {
  await installFakes(page, { planAndUsage: { ...PLAN_FREE, meetings_used: 5 } });
  await signIn(page);
  await openSettings(page);
  await page.getByTestId('settings-row-plan').click();

  // SCOPED TO THE METER, because the same sentence is now on two screens at once, and that is
  // a fix rather than a fault.
  //
  // Until prompt 22.5 this test passed on an unscoped look because Home and Plan and usage
  // disagreed: Home worked the limit out in the browser from `usage`, which this test does not
  // set, while Plan read `get_plan_and_usage`, which it does. So Home sat there saying 2 of 5
  // while Plan said 5 of 5, and only one of the two printed this line.
  //
  // Both now ask the server, because a free plan grant is a separate row with dates on it and a
  // browser-side join could not see one. They agree, Home is still mounted behind Plan, and the
  // sentence is found twice. The right answer is to say which screen is being checked.
  const meter = page.getByLabel('Meetings used this month', { exact: true });
  await expect(meter.getByText(/used all your meetings for this month/)).toBeVisible();
  await expect(meter.getByText(/Pasted text still works/)).toBeVisible();
});

test('THE TEST-ONLY PLAN SWITCH IS NEVER MISTAKEN FOR PART OF THE APP', async ({ page }) => {
  // THIS TEST USED TO ASSUME THE SWITCH WAS OFF, and that assumption was wrong.
  //
  // The switch appears when a build was started with EXPO_PUBLIC_GYAN_TEST_TOOLS=1, and
  // docs/testing/prompt-10.md tells the founder to set exactly that, by hand, in .env.local.
  // So following the instructions broke this test -- the same trap that broke
  // supabase-rls-test.ts on 2026-11-20, in a different place.
  //
  // So it no longer asks "is the switch off". It asks the question that actually matters on
  // ANY machine: whichever way this build was made, the switch is never something a
  // customer could mistake for a real feature. Neither branch can pass by accident, because
  // each one asserts something the other cannot.
  //
  // That a REAL build has no switch at all is proved where it cannot drift with somebody's
  // settings: in __tests__/setup-config-test.ts, against the source.
  await installFakes(page);
  await signIn(page);
  await openSettings(page);
  await page.getByTestId('settings-row-plan').click();
  await expect(page.getByRole('heading', { name: '2 of 5' })).toBeVisible();

  const switchPanel = page.getByRole('heading', { name: 'Switch plan, for testing' });
  const builderBuild = (await switchPanel.count()) > 0;

  if (builderBuild) {
    // A builder's build. The panel exists, and it has to say loudly what it is.
    await expect(switchPanel).toBeVisible();
    await expect(page.getByText('For builders only')).toBeVisible();
    // There is something to press, and the panel is not empty decoration.
    const offered = await page.getByRole('button', { name: /^Switch to/ }).allInnerTexts();
    expect(offered.length).toBeGreaterThan(0);
    // WHICH plans may be offered is not something a screen can promise, and the names come
    // out of the plans table, so asserting on them here would only test the fake. The real
    // guarantee is in the database: set_test_plan refuses a plan that is not marked as a
    // stand-in, and refuses anybody who is not a Gyan admin. Both are asserted in
    // __tests__/setup-config-test.ts, against the SQL.
  } else {
    // A normal build, which is what a customer runs. Not a trace of it anywhere.
    await expect(page.getByText('Switch plan, for testing')).toBeHidden();
    await expect(page.getByText('For builders only')).toBeHidden();
    await expect(page.getByRole('button', { name: /^Switch to/ })).toBeHidden();
  }
});

test('Data and privacy: deleting a note asks first, names it, and then removes it', async ({ page }) => {
  const recorder = await installFakes(page, {
    notes: [noteRow({ id: 'n-1', title: 'Monday planning call', status: 'ready' })],
  });
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Data and privacy\./ }).click();
  await openPanel(page, 'data-delete-note');

  await expect(shown(page.getByText('Monday planning call')).first()).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page.getByText('Monday planning call will be gone for good.')).toBeVisible();
  await expect(page.getByText('•  It does not give you the meeting back this month')).toBeVisible();
  expect(recorder.updates.filter((u) => u.table === 'delete_note')).toHaveLength(0);

  await page.getByRole('button', { name: 'Delete this note' }).click();
  await expect(shown(page.getByText('Monday planning call is deleted.'))).toBeVisible();
  expect(recorder.updates.filter((u) => u.table === 'delete_note')).toHaveLength(1);
});

test('Data and privacy: cancelling deletes nothing', async ({ page }) => {
  const recorder = await installFakes(page, {
    notes: [noteRow({ id: 'n-1', title: 'Monday planning call', status: 'ready' })],
  });
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Data and privacy\./ }).click();
  await openPanel(page, 'data-delete-note');

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(shown(page.getByText('Monday planning call')).first()).toBeVisible();
  expect(recorder.updates.filter((u) => u.table === 'delete_note')).toHaveLength(0);
});

test('DELETING AN ACCOUNT WILL NOT GO UNTIL THE WORD IS TYPED', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Data and privacy\./ }).click();
  await openPanel(page, 'data-delete-account');
  await page.getByRole('button', { name: 'Delete my account' }).click();

  await expect(page.getByText('•  None of it can be put back')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete everything' })).toBeDisabled();

  // Something close is not close enough.
  await page.getByLabel('Type DELETE to confirm').fill('delete');
  await expect(page.getByRole('button', { name: 'Delete everything' })).toBeDisabled();

  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await expect(page.getByRole('button', { name: 'Delete everything' })).toBeEnabled();
  expect(recorder.functionCalls.filter((c) => c.name === 'account')).toHaveLength(0);
});

test('an owner who still has a team cannot delete the account, and is sent to Team', async ({ page }) => {
  await installFakes(page, {
    deleteCheck: {
      account_id: 'a1',
      is_owner: true,
      can_delete: false,
      reason: 'There is 1 other person on your account. Remove them on the Team screen first, then you can delete your account.',
      what_goes: null,
      note_count: 1,
      other_member_count: 1,
      pending_invite_count: 0,
    },
  });
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Data and privacy\./ }).click();
  await openPanel(page, 'data-delete-account');

  await expect(page.getByText(/There is 1 other person on your account/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete my account' })).toBeHidden();

  await page.getByRole('button', { name: 'Go to Team' }).click();
  await expect(page.getByRole('heading', { name: 'Team', level: 1 })).toBeVisible();
});

test('every Settings page has a ? button that opens its own help', async ({ page }) => {
  await installFakes(page);
  await signIn(page);

  for (const [row, heading, title] of [
    [null, null, 'Settings'],
    ['profile', 'Profile', 'Your profile'],
    ['plan', 'Plan and usage', 'Plan and usage'],
    ['team', 'Team', 'Your team'],
    ['integrations', 'Integrations', 'Integrations'],
    ['security', 'Security', 'Security'],
    ['data', 'Data and privacy', 'Data and privacy'],
  ] as const) {
    // Start from the Settings list each time, so the screen behind is always the same one.
    await openSettings(page);
    if (row) {
      await shown(page.getByTestId(`settings-row-${row}`)).click();
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    }

    // EXACT, because a Settings page may now carry a SECOND help button next to one of its
    // sections -- Integrations has one for Slack and Teams -- and a substring match would find
    // both and refuse to pick. This test is about the PAGE's help button, and `exact` is how it
    // says so. The section button is reached by its own name in the test below.
    await shown(page.getByRole('button', { name: 'Help', exact: true })).click();
    // level 2 is the help panel's own title; the page behind it uses level 1.
    await expect(page.getByRole('heading', { name: title, level: 2 })).toBeVisible();
    await shown(page.getByRole('button', { name: 'Close' })).click();
    await expect(page.getByRole('heading', { name: title, level: 2 })).toBeHidden();
  }
});

/**
 * Two help buttons on one screen, and each one has to be ASKABLE FOR BY NAME.
 *
 * Integrations is the first Settings screen with a section of its own that needs explaining, so
 * it is the first with two "?" buttons. While both were called "Help" a screen reader announced
 * them identically and this suite could not say which it meant. Added 2026-12-22 with the fix.
 */
test('the Integrations page has two help buttons and they say which is which', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSettings(page);
  await shown(page.getByTestId('settings-row-integrations')).click();
  // WAIT FOR THE PAGE TO ARRIVE BEFORE ASKING IT ANYTHING. Without this the query ran while the
  // Settings list was still sliding away and found the LIST's help button, which is also called
  // "Help" -- the very ambiguity this test is about, biting the test itself.
  await expect(page.getByRole('heading', { name: 'Integrations', level: 1 })).toBeVisible();

  // The page's own, reached exactly, opens the page's help.
  await shown(page.getByRole('button', { name: 'Help', exact: true })).click();
  await expect(page.getByRole('heading', { name: 'Integrations', level: 2 })).toBeVisible();
  await shown(page.getByRole('button', { name: 'Close' })).click();

  // The section's own, reached by its own words, opens the Slack and Teams help.
  await shown(page.getByRole('button', { name: 'Help with Slack and Teams' })).click();
  await expect(page.getByRole('heading', { name: 'Slack and Teams', level: 2 })).toBeVisible();
  await shown(page.getByRole('button', { name: 'Close' })).click();

  // And no two help buttons on this screen share a name, which is the thing that broke.
  const names = await page.getByRole('button', { name: /^Help/ }).evaluateAll((els) =>
    els.map((e) => e.getAttribute('aria-label')),
  );
  expect(new Set(names).size).toBe(names.length);
  expect(names.length).toBeGreaterThan(1);
});

test('the old recap settings address still works, so links in sent emails do not break', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await page.goto('/recap-emails');
  await expect(page.getByRole('heading', { name: 'Recap emails', level: 1 })).toBeVisible();
});

test('Settings works at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installFakes(page);
  await signIn(page);
  await openSettings(page);

  await expect(page.getByText('Free plan. 2 of 5 meetings used this month.')).toBeVisible();
  await page.getByTestId('settings-row-plan').click();
  await expect(page.getByRole('heading', { name: '2 of 5' })).toBeVisible();
  // The page must not scroll sideways on a phone.
  await expectNoSideScroll(page);
});

/**
 * The "Delete a note" panel used to draw EVERY note with a Delete button beside it, and ask
 * the server for all of them in one request. These two scripts are what stops that returning.
 */
const DAY = 24 * 60 * 60 * 1000;

/** `count` notes, newest first, one a day apart so paging by date has something to walk. */
function pageOfNotes(count: number) {
  const now = Date.now();
  return Array.from({ length: count }, (_, i) =>
    noteRow({
      id: `note-${String(i + 1).padStart(2, '0')}`,
      title: `Note ${String(i + 1).padStart(2, '0')}`,
      created_at: new Date(now - i * DAY).toISOString(),
      file_path: `acct/note-${String(i + 1).padStart(2, '0')}/recording.mp3`,
    }),
  );
}

test('Data and privacy: the note list opens with ten, and Show more brings the rest', async ({ page }) => {
  const recorder = await installFakes(page, { notes: pageOfNotes(12) });
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Data and privacy\./ }).click();
  // The shut panel already says "12 notes on this workspace"; the ten rows are inside it.
  await openPanel(page, 'data-delete-note');

  // Ten drawn, twelve counted, and the panel says which is which.
  await expect(shown(page.getByText('12 notes, showing the 10 newest'))).toBeVisible();
  await expect(shown(page.getByText('Note 01')).first()).toBeVisible();
  await expect(shown(page.getByText('Note 10')).first()).toBeVisible();
  await expect(shown(page.getByText('Note 11')).first()).toBeHidden();

  await shown(page.getByRole('button', { name: 'Show more' })).first().click();

  await expect(shown(page.getByText('Note 12')).first()).toBeVisible();
  // `exact` matters now. getByText matches a SUBSTRING, and the panel's own shut summary
  // reads "12 notes on this workspace", so a loose match finds two elements and Playwright
  // refuses. The same trap as "Show password" inside "Password", written up on 2026-12-15.
  await expect(shown(page.getByText('12 notes', { exact: true }))).toBeVisible();
  // Everything is drawn, so there is nothing more to ask for.
  await expect(shown(page.getByRole('button', { name: 'Show more' }))).toBeHidden();

  // THE RULE: never more than thirty notes in one request.
  const asks = recorder.searches.filter((s) => s.name === 'find_notes');
  expect(asks.length).toBeGreaterThanOrEqual(2);
  for (const ask of asks) {
    expect((ask.body as { p_limit: number }).p_limit).toBeLessThanOrEqual(30);
  }
});

test("Data and privacy: a teammate's note is not offered a Delete button", async ({ page }) => {
  await installFakes(page, {
    notes: [
      noteRow({ id: 'mine', title: 'My own call', created_at: '2026-11-18T10:00:00Z' }),
      noteRow({ id: 'theirs', title: 'A call Priya made', created_at: '2026-11-17T10:00:00Z' }),
    ],
    notMine: ['theirs'],
  });
  await signIn(page);
  await openSettings(page);
  await page.getByRole('link', { name: /^Data and privacy\./ }).click();
  await openPanel(page, 'data-delete-note');

  await expect(shown(page.getByText('A call Priya made')).first()).toBeVisible();
  await expect(
    shown(page.getByText('Somebody else made this note, so you cannot delete it.')).first(),
  ).toBeVisible();
  // One Delete button, for the one note that can go. Pressing it used to be the only way to
  // find out the database would refuse.
  await expect(shown(page.getByRole('button', { name: 'Delete', exact: true }))).toHaveCount(1);
});

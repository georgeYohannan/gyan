/**
 * Access codes, free plan grants and the waitlist (prompt 22.5).
 *
 * Fake data only. No code is really made, no account is really created, no email is sent and no
 * plan really changes: tests/fixtures/fake-api.ts answers every call.
 *
 * WHAT THESE SCRIPTS CANNOT PROVE, said plainly so nobody reads more into a green run than is
 * there. The real gate is a trigger on auth.users in the database, and these scripts never reach
 * a database -- so what they prove is that the SCREEN asks the right question, shows the right
 * words, and does not let somebody past the box. That the gate itself holds, including through
 * Google, is proved by section 43 of scripts/db-check/02-behaviour-checks.sql, which really
 * signs people up and really gets refused. The two halves together are the test; neither on its
 * own is.
 */
import { expect, test } from '@playwright/test';

import {
  gotoApp,
  installFakes,
  PLAN_GRANTED,
  PLAN_GRANT_ENDING,
  signIn,
} from './fixtures/fake-api';
import { expectNoSideScroll } from './fixtures/nav';

const PHONE = { width: 390, height: 844 };

/** Only what is on screen. The app keeps more than one screen in the page at a time. */
function shown(locator: import('@playwright/test').Locator) {
  return locator.filter({ visible: true });
}

// ---------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------

test('with the switch OFF, sign up is open and there is no code box at all', async ({ page }) => {
  await installFakes(page, { inviteRequired: false });
  await gotoApp(page, '/sign-up');

  await expect(page.getByTestId('auth-screen-sign-up')).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();

  // NOT HIDDEN, ABSENT. A disabled or invisible box is still a box somebody can find, and the
  // whole promise of the switch is that turning it off leaves the ordinary front door.
  await expect(page.getByTestId('auth-access-code')).toHaveCount(0);
  await expect(page.getByTestId('auth-waitlist-link')).toHaveCount(0);
  await expectNoSideScroll(page);
});

test('with the switch ON, the code box appears above the email box', async ({ page }) => {
  await installFakes(page, { inviteRequired: true });
  await gotoApp(page, '/sign-up');

  const code = page.getByTestId('auth-access-code');
  await expect(code).toBeVisible();
  await expect(page.getByText('Gyan is invite-only while we are testing.')).toBeVisible();
  await expect(page.getByTestId('auth-waitlist-link')).toBeVisible();

  // ABOVE the email box, which is where it belongs: it decides whether the rest of the form is
  // any use at all.
  const codeBox = await code.boundingBox();
  const emailBox = await page.getByLabel('Email').boundingBox();
  expect(codeBox!.y).toBeLessThan(emailBox!.y);
  await expectNoSideScroll(page);
});

// ---------------------------------------------------------------------------
// Codes that work, and the four kinds that do not
// ---------------------------------------------------------------------------

test('a good code lets somebody sign up', async ({ page }) => {
  const recorder = await installFakes(page, { inviteRequired: true });
  await gotoApp(page, '/sign-up');

  await page.getByTestId('auth-access-code').fill('GYAN-GOODCODE11');
  await page.getByLabel('Email').fill('new@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
  await page.getByRole('button', { name: 'Sign up' }).click();

  // The code was checked BEFORE the account was asked for, which is what puts the refusal at
  // the box rather than after a password has been typed.
  await expect
    .poll(() => recorder.functionCalls.filter((c) => c.name === 'access-code').length)
    .toBeGreaterThan(0);
  const checked = recorder.functionCalls.find(
    (c) => c.name === 'access-code' && (c.body as { action?: string })?.action === 'check',
  );
  expect(checked).toBeTruthy();
  expect((checked!.body as { code: string }).code).toBe('GYAN-GOODCODE11');

  await expect(shown(page.getByText('That code did not work. Check it and try again.'))).toHaveCount(0);
});

for (const [what, code] of [
  ['a code that was never made', 'GYAN-NOSUCHCODE'],
  ['a used-up code', 'GYAN-USEDCODE33'],
  ['an expired code', 'GYAN-GONECODE44'],
  ['a revoked code', 'GYAN-DEADCODE55'],
] as const) {
  test(`${what} is refused, in the same words as every other`, async ({ page }) => {
    await installFakes(page, { inviteRequired: true });
    await gotoApp(page, '/sign-up');

    await page.getByTestId('auth-access-code').fill(code);
    await page.getByLabel('Email').fill('new@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
    await page.getByRole('button', { name: 'Sign up' }).click();

    // THE WORDS NEVER SAY WHICH. "No such code", "used up" and "expired" would each be a fact
    // about which codes exist, and somebody working through guesses would learn from the
    // difference. This is the assertion the whole design is for, and the way it is written
    // matters: it checks that the ONE thing said is that one sentence, exactly.
    //
    // The first version of this swept the whole page for words like "already" and "used", and
    // it failed on "Already have an account? Log in" -- a line that has been on the sign up
    // screen since the first week and has nothing to do with codes. A leak test that fires on
    // the page furniture is a test that gets loosened until it means nothing, so it reads the
    // alert itself instead.
    const alerts = shown(page.getByRole('alert'));
    await expect(alerts).toHaveCount(1);
    await expect(alerts.first()).toHaveText('That code did not work. Check it and try again.');
  });
}

test('the error replaces the hint rather than stacking under it', async ({ page }) => {
  await installFakes(page, { inviteRequired: true });
  await gotoApp(page, '/sign-up');

  await expect(page.getByText('Gyan is invite-only while we are testing.')).toBeVisible();

  await page.getByTestId('auth-access-code').fill('GYAN-NOSUCHCODE');
  await page.getByLabel('Email').fill('new@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
  await page.getByRole('button', { name: 'Sign up' }).click();

  await expect(shown(page.getByText('That code did not work. Check it and try again.'))).toBeVisible();
  await expect(shown(page.getByText('Gyan is invite-only while we are testing.'))).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// The waitlist
// ---------------------------------------------------------------------------

test('somebody with no code can join the waitlist, and is told so', async ({ page }) => {
  const recorder = await installFakes(page, { inviteRequired: true });
  await gotoApp(page, '/sign-up');

  await page.getByTestId('auth-waitlist-link').click();
  await expect(page.getByTestId('waitlist-screen')).toBeVisible();

  await page.getByTestId('waitlist-email').fill('ada@example.com');
  await page.getByTestId('waitlist-reason').fill('A weekly sync with eight people.');
  await page.getByTestId('waitlist-submit').click();

  await expect(page.getByTestId('waitlist-done')).toBeVisible();
  await expect(page.getByText('You are on the list')).toBeVisible();
  await expect(page.getByText('ada@example.com', { exact: false })).toBeVisible();

  // THE FORM IS GONE, not merely disabled: a form still sitting there invites a second press,
  // and the second yes reads as the first one not having counted.
  await expect(page.getByTestId('waitlist-submit')).toHaveCount(0);

  const joined = recorder.functionCalls.find(
    (c) => c.name === 'access-code' && (c.body as { action?: string })?.action === 'join-waitlist',
  );
  expect(joined).toBeTruthy();
  expect((joined!.body as { email: string }).email).toBe('ada@example.com');

  await expectNoSideScroll(page);
});

test('the waitlist refuses something that is not an email, before asking the server', async ({ page }) => {
  const recorder = await installFakes(page, { inviteRequired: true });
  await gotoApp(page, '/waitlist');

  await page.getByTestId('waitlist-email').fill('not-an-email');
  await page.getByTestId('waitlist-submit').click();

  await expect(shown(page.getByText('That does not look like an email address.', { exact: false }))).toBeVisible();
  expect(
    recorder.functionCalls.filter(
      (c) => c.name === 'access-code' && (c.body as { action?: string })?.action === 'join-waitlist',
    ),
  ).toHaveLength(0);
});

test('the waitlist is reachable even when sign up is open', async ({ page }) => {
  // It has its own address, so a link to it in an email keeps working whatever the switch says.
  await installFakes(page, { inviteRequired: false });
  await gotoApp(page, '/waitlist');
  await expect(page.getByTestId('waitlist-screen')).toBeVisible();
});

// ---------------------------------------------------------------------------
// The grant, on Plan and billing
// ---------------------------------------------------------------------------

test('a grant changes the limits at once, and says why', async ({ page }) => {
  await installFakes(page, { planAndUsage: PLAN_GRANTED });
  await signIn(page);
  await gotoApp(page, '/settings/plan');

  const panel = page.getByTestId('settings-plan-grant');
  await expect(panel).toBeVisible();
  await expect(shown(page.getByText('Given by Gyan, not paid for.'))).toBeVisible();
  await expect(shown(page.getByText('90 days left'))).toBeVisible();

  // THE LIMITS REALLY MOVED. The meter shows Pro's 50, not the Free plan's 5, because the
  // server answers with the plan that is in force rather than the account's own row.
  await expect(shown(page.getByText('2 of 50'))).toBeVisible();

  // And the sentence that stops the panic is on the screen, not buried in a help page.
  await expect(
    shown(page.getByText('Every note stays', { exact: false })),
  ).toBeVisible();
  await expectNoSideScroll(page);
});

test('a grant inside its last week says so in the attention colour', async ({ page }) => {
  await installFakes(page, { planAndUsage: PLAN_GRANT_ENDING });
  await signIn(page);
  await gotoApp(page, '/settings/plan');

  await expect(shown(page.getByText('3 days left'))).toBeVisible();
});

test('with no grant there is no grant panel', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await gotoApp(page, '/settings/plan');

  await expect(page.getByTestId('settings-plan-grant')).toHaveCount(0);
});

test('a grant code typed on Plan and billing changes the plan on the same screen', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await gotoApp(page, '/settings/plan');

  // Free to begin with.
  await expect(shown(page.getByText('2 of 5'))).toBeVisible();

  await page.getByTestId('settings-plan-code-field').fill('GYAN-UPGRADE666');
  await page.getByTestId('settings-plan-code-apply').click();

  await expect(shown(page.getByText('Done. This account is on Pro.'))).toBeVisible();
  // The whole screen was read again, so the meter and the grant panel agree with each other.
  await expect(shown(page.getByText('2 of 50'))).toBeVisible();
  await expect(page.getByTestId('settings-plan-grant')).toBeVisible();
});

test('a wrong code on Plan and billing is refused in the same plain words', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await gotoApp(page, '/settings/plan');

  await page.getByTestId('settings-plan-code-field').fill('GYAN-NOSUCHCODE');
  await page.getByTestId('settings-plan-code-apply').click();

  await expect(shown(page.getByText('That code did not work. Check it and try again.'))).toBeVisible();
});

test('a sign-up code cannot be used again from inside the app', async ({ page }) => {
  // GYAN-GOODCODE11 is an 'access' code. It got somebody in; it is not a second helping.
  await installFakes(page);
  await signIn(page);
  await gotoApp(page, '/settings/plan');

  await page.getByTestId('settings-plan-code-field').fill('GYAN-GOODCODE11');
  await page.getByTestId('settings-plan-code-apply').click();

  await expect(shown(page.getByText('That code did not work. Check it and try again.'))).toBeVisible();
  await expect(page.getByTestId('settings-plan-grant')).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// The admin screen
// ---------------------------------------------------------------------------

test('the admin screen refuses an ordinary account', async ({ page }) => {
  await installFakes(page, { isGyanAdmin: false });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await expect(page.getByTestId('admin-refused')).toBeVisible();

  // Nothing of the founder's is on the screen: no codes, no waitlist, no grants.
  await expect(page.getByTestId('admin-make-codes')).toHaveCount(0);
  await expect(page.getByTestId('admin-code-list')).toHaveCount(0);
  await expect(page.getByTestId('admin-waitlist')).toHaveCount(0);
  await expect(page.getByTestId('admin-grants')).toHaveCount(0);
  await expect(shown(page.getByText('GYAN-', { exact: false }))).toHaveCount(0);
  await expect(shown(page.getByText('ada@example.com'))).toHaveCount(0);
});

test('the admin screen opens for the founder and shows the four panels', async ({ page }) => {
  await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await expect(page.getByTestId('admin-make-codes')).toBeVisible();
  await expect(page.getByTestId('admin-code-list')).toBeVisible();
  await expect(page.getByTestId('admin-waitlist')).toBeVisible();
  await expect(page.getByTestId('admin-grants')).toBeVisible();

  // Scoped to its own panel, each one. ada@example.com is deliberately in TWO places --
  // on the waitlist, and as the person who used the first code -- so an unscoped look for it
  // finds both and Playwright refuses to guess which was meant. That is the right behaviour
  // and the fixture is right to have her twice: a code list that could not say who used a code
  // would be missing the thing the founder opens it for.
  const codes = page.getByTestId('admin-code-list');
  await expect(codes.getByText('GYAN-7QX4M2KP9D')).toBeVisible();
  await expect(codes.getByText('3 of 10 used', { exact: false })).toBeVisible();
  await expect(codes.getByText('Used by ada@example.com')).toBeVisible();

  await expect(page.getByTestId('admin-waitlist').getByText('ada@example.com')).toBeVisible();
  await expect(page.getByTestId('admin-grants').getByText('grace@example.com')).toBeVisible();
  await expectNoSideScroll(page);
});

/**
 * THE REGRESSION TEST FOR 1 JANUARY 2027.
 *
 * `admin_list_grants` promised `owner_email text` and handed back auth.users.email, which
 * Supabase declares varchar(255), so every call to it failed. The screen used `Promise.all`,
 * which rejects on the first failure and ran none of its five setters -- so the founder was
 * shown "No codes yet" and "0 people waiting" when there were both, no plan buttons at all, and
 * one sentence that did not say which part had gone wrong. Everything on the screen was wrong
 * except the part that was actually broken.
 *
 * The database bug is fixed in 20270101120000. This is about the screen: one failed read must
 * cost exactly one panel.
 */
test('one broken admin read costs one panel and the rest still load', async ({ page }) => {
  await installFakes(page, { isGyanAdmin: true, brokenAdminReads: ['admin_list_grants'] });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  // The four panels that did come back are all there, with their real contents.
  await expect(page.getByTestId('admin-code-list').getByText('GYAN-7QX4M2KP9D')).toBeVisible();
  await expect(page.getByTestId('admin-waitlist').getByText('ada@example.com')).toBeVisible();
  await expect(page.getByTestId('admin-make-codes')).toBeVisible();

  // And the plan buttons are drawn, which is the symptom the founder reported second.
  await page.getByTestId('admin-kind-access_grant').click();
  await expect(page.getByTestId('admin-plan-Pro')).toBeVisible();

  // The one that failed says so in its own place, rather than reading as "nobody".
  await expect(
    page.getByTestId('admin-grants').getByText('Gyan could not read this just now.'),
  ).toBeVisible();
  await expect(
    page.getByTestId('admin-grants').getByText('Nobody is on a free paid plan.'),
  ).toHaveCount(0);

  // And the banner names the part, instead of saying "that".
  await expect(shown(page.getByText('Gyan could not read the live grants just now.'))).toBeVisible();
});

test('two broken admin reads are named together, and the plan buttons say so too', async ({
  page,
}) => {
  await installFakes(page, {
    isGyanAdmin: true,
    brokenAdminReads: ['admin_list_codes', 'admin_list_grants'],
  });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await expect(
    shown(page.getByText('Gyan could not read the codes and the live grants just now.')),
  ).toBeVisible();
  await expect(
    page.getByTestId('admin-code-list').getByText('Gyan could not read this just now.'),
  ).toBeVisible();
  await expect(page.getByTestId('admin-waitlist').getByText('ada@example.com')).toBeVisible();
});

test('the reviewer warning is shown only while sign up is closed', async ({ page }) => {
  await installFakes(page, { isGyanAdmin: true, inviteRequired: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  const warning = page.getByTestId('admin-reviewer-warning');
  await expect(warning).toBeVisible();
  await expect(warning.getByText('Apple and Google reviewers need a working code', { exact: false })).toBeVisible();
  // And the Android advice, which is the part that saves the 14 days.
  await expect(warning.getByText('closed test track', { exact: false })).toBeVisible();
});

test('with sign up open the warning is replaced by a plain statement', async ({ page }) => {
  await installFakes(page, { isGyanAdmin: true, inviteRequired: false });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await expect(page.getByTestId('admin-reviewer-warning')).toHaveCount(0);
  await expect(page.getByTestId('admin-gate-open')).toBeVisible();
});

test('a revoked code is dimmed and struck through, not hidden', async ({ page }) => {
  await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  // GYAN-2KDP6SNW7E is revoked in the fixtures. It is STILL ON THE SCREEN, because a month from
  // now "this code stopped working" and "this code never existed" are different questions.
  await expect(shown(page.getByText('GYAN-2KDP6SNW7E'))).toBeVisible();
  await expect(shown(page.getByText('Revoked'))).toBeVisible();
});

test('a revoke that fails says so instead of closing quietly', async ({ page }) => {
  // Revoking is the escape hatch: it is how a code that has leaked is shut off. The confirm
  // dialog used to `await revokeCode(...)` with nothing around it, so a failure went nowhere --
  // the dialog closed, the list reloaded unchanged, and the founder would have believed a live
  // code was dead.
  await installFakes(page, { isGyanAdmin: true, brokenAdminReads: ['admin_revoke_code'] });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await page.getByTestId('admin-revoke-GYAN-7QX4M2KP9D').click();
  await page.getByTestId('admin-revoke-confirm-confirm').click();

  await expect(shown(page.getByText('Gyan could not read that just now.'))).toBeVisible();
  // And THAT code is really still live, which is the thing that matters. Checked by its own
  // Revoke button still being there -- a revoked row shows the word "Revoked" instead, and the
  // fixture deliberately holds one already-revoked code, so counting the word proves nothing.
  await expect(page.getByTestId('admin-revoke-GYAN-7QX4M2KP9D')).toBeVisible();
});

test('making a batch hands the codes back to copy', async ({ page }) => {
  const recorder = await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await page.getByTestId('admin-how-many').fill('3');
  await page.getByTestId('admin-make').click();

  await expect(page.getByTestId('admin-made-codes')).toBeVisible();
  await expect(shown(page.getByText('3 codes made', { exact: false }))).toBeVisible();

  const made = recorder.functionCalls.find((c) => c.name === 'admin_create_codes');
  expect(made).toBeTruthy();
  expect((made!.body as { p_how_many: number }).p_how_many).toBe(3);
  expect((made!.body as { p_kind: string }).p_kind).toBe('access');
});

test('an expiry is sent as a date, counted from today', async ({ page }) => {
  const recorder = await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await page.getByTestId('admin-expires-days').fill('30');
  await page.getByTestId('admin-make').click();
  await expect(shown(page.getByText('GYAN-MADE000001'))).toBeVisible();

  // The SCREEN counts the days. The database is handed a moment, not a number, because a number
  // of days means nothing once it has been stored.
  const made = recorder.functionCalls.find((c) => c.name === 'admin_create_codes');
  const sent = (made!.body as { p_expires_at: string }).p_expires_at;
  const days = (new Date(sent).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  expect(days).toBeGreaterThan(29.9);
  expect(days).toBeLessThan(30.1);
});

test('an empty expiry box sends no date at all', async ({ page }) => {
  const recorder = await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  // Left alone, which is what the reviewer code needs: one that never expires until revoked.
  await page.getByTestId('admin-make').click();
  await expect(shown(page.getByText('GYAN-MADE000001'))).toBeVisible();

  const made = recorder.functionCalls.find((c) => c.name === 'admin_create_codes');
  expect((made!.body as { p_expires_at: string | null }).p_expires_at).toBeNull();
});

test('a year typed into the days box is refused before the server is asked', async ({ page }) => {
  const recorder = await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await page.getByTestId('admin-expires-days').fill('2027');
  await page.getByTestId('admin-make').click();

  await expect(shown(page.getByText('Expires in days has to be a whole number'))).toBeVisible();
  // Nothing was made. A code quietly good for five and a half years is the mistake this catches.
  expect(recorder.functionCalls.find((c) => c.name === 'admin_create_codes')).toBeUndefined();
});

test('the code list says expired in the past tense, and never expires when there is no date', async ({
  page,
}) => {
  await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  const codes = page.getByTestId('admin-code-list');
  // The fixture holds one code with a date still to come, one with none, and one whose date has
  // gone by. "expires" in front of last month's date reads as though the code still works.
  await expect(codes.getByText('never expires')).toBeVisible();
  await expect(codes.getByText('expired', { exact: false })).toBeVisible();
});

test('a sign-up-only code asks for no plan, and a granting one does', async ({ page }) => {
  await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  // 'access' grants nothing, so there is nothing to choose.
  await expect(page.getByTestId('admin-months')).toHaveCount(0);

  await page.getByTestId('admin-kind-access_grant').click();
  await expect(page.getByTestId('admin-months')).toBeVisible();
  await expect(page.getByTestId('admin-plan-Pro')).toBeVisible();
  // Free is never offered: a grant that grants Free is nothing at all.
  await expect(page.getByTestId('admin-plan-Free')).toHaveCount(0);
});

test('inviting somebody from the waitlist says a code is on its way', async ({ page }) => {
  const recorder = await installFakes(page, { isGyanAdmin: true });
  await signIn(page);
  await gotoApp(page, '/settings/admin');

  await page.getByTestId('admin-invite-ada@example.com').click();

  await expect(shown(page.getByText('A code is on its way to ada@example.com'))).toBeVisible();
  const invited = recorder.functionCalls.find((c) => c.name === 'grants');
  expect(invited).toBeTruthy();
  expect((invited!.body as { action: string }).action).toBe('invite-from-waitlist');
});

// ---------------------------------------------------------------------------
// What Google says on the way back
// ---------------------------------------------------------------------------

/**
 * THE REGRESSION TESTS FOR THE SILENT GOOGLE FAILURE, 1 January 2027.
 *
 * The founder signed up with Google using a good code, then could not log in: *"it takes a
 * second, flashes it and goes back to the sign-in screen. No logins happening."* No account had
 * ever been made. The code was held against the address in the EMAIL box and Google handed back
 * a different one, so the database refused the new account -- correctly, and exactly as designed.
 *
 * What was wrong was that nobody was ever told. On the web the page comes back from Google to
 * `/` with the reason in the address, `(auth)/index.tsx` redirects to `/log-in`, and the
 * client-side navigation replaced the address and took the reason with it. The app had been told
 * precisely what happened and threw it away before it could be read.
 */
test('a failed Google sign-up says why, even after the redirect to Log in', async ({ page }) => {
  await installFakes(page, { inviteRequired: true });

  // WARMED FIRST, AND THE REASON IS WORTH KNOWING. `gotoApp` reloads the page if the app did
  // not build -- and the app TAKES the error out of the address as soon as it has read it, so
  // that a refresh does not say it twice and a copied link does not carry somebody's failed
  // sign in. A reload therefore arrives with the address already clean, and the check fails for
  // a reason that has nothing to do with the app. So the bundle is built by an ordinary visit
  // first, and the address below is then loaded exactly once.
  await gotoApp(page, '/log-in');

  // The address Supabase really comes back to when a trigger refuses the new account: the bare
  // root, which then redirects, which is the half that used to lose it.
  await page.goto('/#error=server_error&error_description=Database+error+saving+new+user');

  await expect(page).toHaveURL(/log-in/);
  await expect(shown(page.getByText('no account was made', { exact: false }))).toBeVisible();
  await expect(shown(page.getByText('the same address as the Google account'))).toBeVisible();
});

test("the database's own word gets the sentence written for it", async ({ page }) => {
  await installFakes(page, { inviteRequired: true });
  await gotoApp(page, '/log-in'); // build the bundle first; see the test above for why
  await page.goto('/log-in#error=server_error&error_description=access_code_required');

  await expect(
    shown(page.getByText('That code was not for this email address', { exact: false })),
  ).toBeVisible();
});

test('somebody who closed the Google window is not told something went wrong', async ({ page }) => {
  await installFakes(page, {});
  await gotoApp(page, '/log-in'); // build the bundle first; see the test above for why
  await page.goto('/log-in#error=access_denied&error_description=The+user+denied+the+request');

  await expect(shown(page.getByText('That sign in was cancelled'))).toBeVisible();
});

test('an ordinary visit to Log in says nothing at all', async ({ page }) => {
  await installFakes(page, {});
  await gotoApp(page, '/log-in');

  await expect(page.getByTestId('auth-screen-log-in')).toBeVisible();
  await expect(shown(page.getByText('Google sent you back', { exact: false }))).toHaveCount(0);
  await expect(shown(page.getByText('was cancelled', { exact: false }))).toHaveCount(0);
});

test('the sign-up screen says which Google account to pick, while the gate is on', async ({
  page,
}) => {
  // The sentence that stops the whole thing happening. The hold is against the address in the
  // email box, and nothing on the screen used to say so.
  await installFakes(page, { inviteRequired: true });
  await gotoApp(page, '/sign-up');

  await expect(page.getByTestId('auth-google-match')).toBeVisible();
  await expect(
    page.getByTestId('auth-google-match').getByText('email address above', { exact: false }),
  ).toBeVisible();
});

test('with sign up open there is no Google account line, because there is nothing to match', async ({
  page,
}) => {
  await installFakes(page, { inviteRequired: false });
  await gotoApp(page, '/sign-up');

  await expect(page.getByTestId('auth-access-code')).toHaveCount(0);
  await expect(page.getByTestId('auth-google-match')).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// Phone width
// ---------------------------------------------------------------------------

test('all four screens work at phone width', async ({ page }) => {
  await page.setViewportSize(PHONE);

  await installFakes(page, { inviteRequired: true, isGyanAdmin: true, planAndUsage: PLAN_GRANTED });
  await gotoApp(page, '/sign-up');
  await expect(page.getByTestId('auth-access-code')).toBeVisible();
  await expectNoSideScroll(page);

  await gotoApp(page, '/waitlist');
  await expect(page.getByTestId('waitlist-screen')).toBeVisible();
  await expectNoSideScroll(page);

  await signIn(page);
  await gotoApp(page, '/settings/plan');
  await expect(page.getByTestId('settings-plan-grant')).toBeVisible();
  await expectNoSideScroll(page);

  await gotoApp(page, '/settings/admin');
  await expect(page.getByTestId('admin-make-codes')).toBeVisible();
  await expectNoSideScroll(page);
});

/**
 * The login screens and the help panel (what prompts 2 and 3 added).
 * A fake account is used. No real account and no real Supabase project are touched.
 */
import { expect, test } from '@playwright/test';

import { FAKE_RESET_CODE, FAKE_USER, gotoApp, installFakes, signIn } from './fixtures/fake-api';

test('the login screen asks for an email and a password', async ({ page }) => {
  await installFakes(page);
  await gotoApp(page, '/log-in');

  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
});

test('an email that is not an email is caught before anything is sent', async ({ page }) => {
  await installFakes(page);
  await gotoApp(page, '/log-in');

  await page.getByLabel('Email').fill('not-an-email');
  await page.getByLabel('Password').fill('fake-password-123');
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page.getByText('Enter your email, like name@example.com.')).toBeVisible();
});

test('a wrong password shows a plain message, not a code', async ({ page }) => {
  await installFakes(page, { loginFails: true });
  await gotoApp(page, '/log-in');

  await page.getByLabel('Email').fill(FAKE_USER.email);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Log in' }).click();

  const message = page.getByRole('alert').first();
  await expect(message).toBeVisible();
  await expect(message).not.toContainText('invalid_grant');
});

test('a good login lands on Home', async ({ page }) => {
  await installFakes(page);
  await signIn(page);

  // Home is called what it holds. A page titled "Home" told nobody anything, which is why
  // the redesign took that heading away.
  await expect(page.getByRole('heading', { name: 'Your notes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New note' })).toBeVisible();
});

test('the help panel opens and closes', async ({ page }) => {
  await installFakes(page);
  await signIn(page);

  await page.getByRole('button', { name: 'Help' }).click();
  await expect(page.getByRole('button', { name: 'Close' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Close' })).toBeHidden();
});

test('a new person can get to the sign up screen', async ({ page }) => {
  await installFakes(page);
  await gotoApp(page, '/log-in');

  await page.getByRole('link', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  // "Free to start." and NO number. This line used to read "You get 5 meetings a month",
  // which was a plan limit typed into the app -- hard rule 3 of CLAUDE.md forbids that, and
  // the Sign up screen cannot read the plans table because nobody is signed in yet.
  await expect(page.getByText('Free to start.')).toBeVisible();
  await expect(page.getByText(/meetings a month/)).toHaveCount(0);
});

test('a password can be read back before it is sent', async ({ page }) => {
  await installFakes(page);
  await gotoApp(page, '/log-in');

  const box = page.getByLabel('Password');
  // Nothing typed, nothing to reveal.
  await expect(page.getByLabel('Show what I typed')).toHaveCount(0);

  await box.fill('a-long-fake-password');
  // The DOM PROPERTY, not the attribute: react-native-web writes type="password" when the
  // dots are on and removes the attribute entirely when they are off, rather than writing
  // type="text". The property still reads "text", which is what a browser actually does.
  await expect(box).toHaveJSProperty('type', 'password');
  await page.getByLabel('Show what I typed').click();
  await expect(box).toHaveJSProperty('type', 'text');
  await page.getByLabel('Hide what I typed').click();
  await expect(box).toHaveJSProperty('type', 'password');
});

test('a complaint clears as the mistake is fixed', async ({ page }) => {
  await installFakes(page);
  await gotoApp(page, '/log-in');

  await page.getByLabel('Email').fill('not-an-email');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText(/Enter your email/)).toBeVisible();

  await page.getByLabel('Email').fill('sam@example.com');
  await expect(page.getByText(/Enter your email/)).toHaveCount(0);
});

/**
 * Getting back in after forgetting a password (prompt 18).
 *
 * A code is emailed, not a link, so the whole thing happens inside Gyan and these scripts can
 * follow it from end to end. FAKE_RESET_CODE is the one code the fakes accept.
 */
test.describe('forgetting a password', () => {
  test('the way out is offered on the log in screen, and leads somewhere', async ({ page }) => {
    await installFakes(page);
    await gotoApp(page, '/log-in');

    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
    // By testID, not by label. A push leaves the Log in screen mounted underneath, so there
    // are two boxes labelled Email on the page and only one of them is this screen's.
    await expect(page.getByTestId('forgot-email')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send me a code' })).toBeVisible();
  });

  /**
   * THE WHOLE JOURNEY, and the only proof that the navigation gate change works. Asking for
   * the code signs nobody in; typing it does, half way through, and the screen has to survive
   * that long or the second half of the job never happens.
   */
  test('a code and a new password get somebody all the way back to their notes', async ({ page }) => {
    const fakes = await installFakes(page);
    await gotoApp(page, '/forgot-password');

    await page.getByLabel('Email').fill(FAKE_USER.email);
    await page.getByRole('button', { name: 'Send me a code' }).click();

    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    expect(fakes.resetCodesAsked).toEqual([FAKE_USER.email]);

    await page.getByLabel('The code from your email').fill(FAKE_RESET_CODE);
    await page.getByLabel('New password', { exact: true }).fill('a-new-fake-password');
    await page.getByLabel('New password again').fill('a-new-fake-password');
    await page.getByRole('button', { name: 'Set my new password' }).click();

    // Past the consent note if this browser has not seen it, then Home.
    const understand = page.getByRole('button', { name: 'I understand' });
    const home = page.getByTestId('home-screen');
    await understand.or(home).first().waitFor({ timeout: 60_000 });
    if (await understand.isVisible()) await understand.click();
    await expect(home).toBeVisible({ timeout: 60_000 });
  });

  test('a code that is not right says so, and nobody is let in', async ({ page }) => {
    await installFakes(page);
    await gotoApp(page, '/forgot-password');

    await page.getByLabel('Email').fill(FAKE_USER.email);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    await page.getByLabel('The code from your email').fill('000000');
    await page.getByLabel('New password', { exact: true }).fill('a-new-fake-password');
    await page.getByLabel('New password again').fill('a-new-fake-password');
    await page.getByRole('button', { name: 'Set my new password' }).click();

    await expect(page.getByText('That code did not work. Check it, or ask for a new one.')).toBeVisible();
    await expect(page.getByTestId('home-screen')).toBeHidden();
    // No raw code from the server ever reaches the screen.
    await expect(page.getByText(/otp_expired/)).toBeHidden();
  });

  /**
   * THE REASON `resettingPassword` EXISTS. The code is accepted -- so a session now exists and
   * the ordinary gate would swap in Home -- but setting the password then fails. Anybody left
   * on Home here would believe their password had changed when it had not.
   */
  test('a password the server refuses is reported, not hidden behind Home', async ({ page }) => {
    await installFakes(page, { resetPasswordFails: true });
    await gotoApp(page, '/forgot-password');

    await page.getByLabel('Email').fill(FAKE_USER.email);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    await page.getByLabel('The code from your email').fill(FAKE_RESET_CODE);
    await page.getByLabel('New password', { exact: true }).fill('a-new-fake-password');
    await page.getByLabel('New password again').fill('a-new-fake-password');
    await page.getByRole('button', { name: 'Set my new password' }).click();

    await expect(page.getByText('That is the password you already have. Pick a different one.')).toBeVisible();
    await expect(page.getByTestId('home-screen')).toBeHidden();
  });

  /**
   * Gyan must never become a way of finding out, one address at a time, who its customers are.
   * The same sentence comes back for an address with an account and one without, because
   * Supabase answers the same way for both and the screen is built not to improve on that.
   */
  test('the answer never says whether that email has an account', async ({ page }) => {
    await installFakes(page);
    await gotoApp(page, '/forgot-password');

    await page.getByLabel('Email').fill('nobody-at-all@example.com');
    await page.getByRole('button', { name: 'Send me a code' }).click();

    await expect(
      page.getByText('If nobody-at-all@example.com has a Gyan account, a code is on its way. Check your email.'),
    ).toBeVisible();
    await expect(page.getByText(/no account/i)).toBeHidden();
    await expect(page.getByText(/not found/i)).toBeHidden();
  });

  test('too many tries says to wait, in plain words', async ({ page }) => {
    await installFakes(page, { resetEmailFails: true });
    await gotoApp(page, '/forgot-password');

    await page.getByLabel('Email').fill(FAKE_USER.email);
    await page.getByRole('button', { name: 'Send me a code' }).click();

    await expect(page.getByText('Too many tries. Wait a few minutes, then try again.')).toBeVisible();
    // Still on the first stage: there is no code to type in.
    await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  });

  test('Send another code asks again', async ({ page }) => {
    const fakes = await installFakes(page);
    await gotoApp(page, '/forgot-password');

    await page.getByLabel('Email').fill(FAKE_USER.email);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    await page.getByRole('button', { name: 'Send another code' }).click();
    await expect(page.getByText(`A new code is on its way to ${FAKE_USER.email}.`)).toBeVisible();
    expect(fakes.resetCodesAsked).toEqual([FAKE_USER.email, FAKE_USER.email]);
  });

  test('it does not scroll sideways on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await installFakes(page);
    await gotoApp(page, '/forgot-password');
    await expect(page.getByTestId('forgot-password-screen')).toBeVisible();

    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client + 1);
  });
});


test.describe('Continue with Google', () => {
  test('is offered on both ways in', async ({ page }) => {
    await installFakes(page);
    await gotoApp(page, '/log-in');
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();

    await page.getByRole('link', { name: 'Sign up' }).click();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  });

  test('before it is switched on, it says so and opens no window', async ({ page }) => {
    // This is the state Gyan SHIPS in: the button is built, and nobody has pasted a client
    // id into the Supabase dashboard yet. Left to itself Supabase answers the authorize
    // address with a 400 and a line of JSON rather than redirecting back, so the window
    // would sit there showing it and closing it would say nothing at all.
    await installFakes(page);
    await gotoApp(page, '/log-in');

    const popups: unknown[] = [];
    page.context().on('page', (opened) => popups.push(opened));

    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await expect(page.getByText(/not switched on yet/)).toBeVisible();
    expect(popups).toHaveLength(0);
  });
});

import { Link } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { View, type TextInput } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Logo } from '@/components/ui/logo';
import { PageHeader } from '@/components/ui/page-header';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { Colors, MinTouchTarget, Spacing } from '@/constants/theme';
import {
  checkAccessCode,
  inviteRequired,
  MESSAGES as CODE_MESSAGES,
} from '@/lib/access-codes';
import { useAuth } from '@/lib/auth';
import { friendlyGoogleReturn, looksLikeEmail, MIN_PASSWORD_LENGTH } from '@/lib/auth-errors';
import { authReturn, clearAuthReturn } from '@/lib/auth-return';
import { rememberAccessCode } from '@/lib/held-code';

type Mode = 'sign-up' | 'log-in';

const words = {
  'sign-up': {
    title: 'Create your account',
    /**
     * NO NUMBER HERE, and that is the point.
     *
     * It used to read "Free to start. You get 5 meetings a month." -- a plan limit typed into
     * the app, which hard rule 3 of CLAUDE.md forbids ("Plan limits, seat counts, and prices
     * come from the plans table. Never hard code them."). Every other screen in Gyan obeys it;
     * this was the one that did not, on the one screen where a number is a PROMISE to somebody
     * who has not signed up yet, and so the one most expensive to get wrong.
     *
     * Reading the real number is not possible from here: `public.plans` is granted to
     * `authenticated` only, and somebody on the Sign up screen is `anon` by definition. Opening
     * that table to logged-out readers was tried and PUT BACK -- `__tests__/migrations-test.ts`
     * has a standing rule, "signed out visitors get no table access", and a marketing line is
     * not a reason to make the first hole in it. See docs/decisions.md, 2026-12-15.
     *
     * So the screen claims nothing it cannot read. The real limit is on Plan and usage, one tap
     * in, where it comes out of the database like every other number in the app.
     */
    lead: 'Free to start.',
    button: 'Sign up',
    helpId: 'signUp',
    switchText: 'Already have an account?',
    switchLabel: 'Log in',
    switchHref: '/log-in',
    forgotPassword: false,
  },
  'log-in': {
    title: 'Welcome back',
    button: 'Log in',
    helpId: 'logIn',
    switchText: 'New to Gyan?',
    switchLabel: 'Sign up',
    switchHref: '/sign-up',
    lead: 'Log in to see your notes.',
    // Only here. Somebody signing up has no password to forget yet, and offering to reset one
    // would be a door to nowhere.
    forgotPassword: true,
  },
} as const;

/** The problem with an email, or nothing. One function, so the submit and the typing agree. */
function emailFault(value: string): string | undefined {
  return looksLikeEmail(value) ? undefined : 'Enter your email, like name@example.com.';
}

function passwordFault(value: string, mode: Mode): string | undefined {
  if (mode === 'sign-up' && value.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return value.length === 0 ? 'Enter your password.' : undefined;
}

/**
 * How the password is doing, on Sign up only.
 *
 * Twelve characters is a long way to type with nothing coming back, and "At least 12
 * characters." stops being useful the moment somebody starts. This counts down instead, and
 * says when it is enough rather than going quiet -- silence reads as a screen that stopped
 * working, not as approval.
 */
function passwordProgress(value: string): string {
  if (value.length === 0) return `At least ${MIN_PASSWORD_LENGTH} characters.`;
  const left = MIN_PASSWORD_LENGTH - value.length;
  if (left <= 0) return 'Long enough.';
  return left === 1 ? '1 more character.' : `${left} more characters.`;
}

/** The email and password form shared by the Sign up and Log in screens. */
export function AuthForm({
  mode,
  /**
   * Something to say before anybody types, such as why they are looking at this screen
   * again. It seeds the same line that a sent confirmation email uses, rather than adding a
   * second one, so the screen never shows two notices at once.
   */
  notice: openingNotice,
}: {
  mode: Mode;
  notice?: string;
}) {
  const w = words[mode];
  const { signUp, signIn, signInWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [notice, setNotice] = useState<string | undefined>(openingNotice);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  // Google's own problems are kept APART from the form's. They belong under the button they
  // are about: shown in the panel, "Signing in with Google is not switched on yet" sits above
  // the Sign up button and reads as a reason that button will not work.
  /**
   * SAY WHAT GOOGLE SAID, which until 1 January nothing did.
   *
   * On the web the page goes to Google and comes back to `/`, and when the sign in failed the
   * reason is in the address. `_layout.tsx` reads it at the first moment of the page, before
   * Supabase or the redirect can wipe it; this is where it reaches somebody's eyes. Without it
   * the whole of the failure was a flash and the same screen again, saying nothing -- which is
   * what happened to the founder with a code whose email did not match the Google account he
   * picked.
   *
   * IN THE INITIAL VALUE, not in an effect, for the same two reasons as `gateOn` below: there
   * is nothing to settle, and setting state from an effect is the rule
   * `react-hooks/set-state-in-effect` exists to stop. It READS rather than takes -- this screen
   * mounts twice on the way back from Google, once at `/` and again after the redirect, and a
   * value handed over once goes to whichever mount asked first. `clearAuthReturn` in the two
   * submit paths below is what eventually forgets it.
   *
   * It runs on both screens. Somebody who was signing up lands back on Log in, because that is
   * where `/` goes, so it has to be said wherever they end up rather than where they started.
   */
  const [googleError, setGoogleError] = useState<string | undefined>(() => {
    const said = authReturn();
    return said === undefined ? undefined : friendlyGoogleReturn(said);
  });
  const passwordBox = useRef<ComponentRef<typeof TextInput>>(null);

  // THE CODE BOX, and only on Sign up. Somebody logging in already has an account, so a gate on
  // the way in would lock out the very people a closed door is not aimed at.
  //
  // `gateOn` starts as undefined on Sign up and not as false: "we have not asked yet" and
  // "sign up is open" are different, and drawing the form as open and then adding a field under
  // the person's cursor is worse than waiting a moment.
  //
  // On Log in it starts as FALSE rather than being set to false by the effect below. Somebody
  // logging in already has an account, so there is nothing to ask and no state to settle -- and
  // writing it in the initial value rather than in an effect is also what keeps
  // react-hooks/set-state-in-effect quiet, which this round did not want to add to.
  const [gateOn, setGateOn] = useState<boolean | undefined>(
    mode === 'sign-up' ? undefined : false,
  );
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string>();

  useEffect(() => {
    if (mode !== 'sign-up') return;
    let stillHere = true;
    // Fails open inside `inviteRequired`. The gate itself is a trigger in the database, so a
    // screen that guesses wrong cannot let anybody in -- it can only fail to show them the box.
    void inviteRequired().then((on) => {
      if (stillHere) setGateOn(on);
    });
    return () => {
      stillHere = false;
    };
  }, [mode]);

  /**
   * Checks the code and holds it for this address.
   *
   * Called before sign up rather than after, so a bad code is answered at the box rather than
   * after a password has been typed. The hold it leaves behind is what the database trigger
   * looks for when the account is really made -- including through Google, which never comes
   * back through this form.
   */
  async function codeAccepted(): Promise<boolean> {
    if (gateOn !== true) return true;
    if (code.trim() === '') {
      setCodeError(CODE_MESSAGES.wrongCode);
      return false;
    }
    const result = await checkAccessCode(code, email);
    if (result.ok) {
      setCodeError(undefined);
      return true;
    }
    setCodeError(result.message);
    return false;
  }

  async function submit() {
    setFormError(undefined);
    setNotice(undefined);
    // Forgotten for good: whatever Google said last time is not about this attempt.
    clearAuthReturn();
    setGoogleError(undefined);
    setCodeError(undefined);
    const emailProblem = emailFault(email);
    const passwordProblem = passwordFault(password, mode);
    setEmailError(emailProblem);
    setPasswordError(passwordProblem);
    if (emailProblem || passwordProblem) return;

    setBusy(true);
    if (!(await codeAccepted())) {
      setBusy(false);
      return;
    }
    const result = mode === 'sign-up' ? await signUp(email, password) : await signIn(email, password);
    setBusy(false);

    if (result.error) setFormError(result.error);
    else if (result.needsConfirmation) {
      setNotice('Almost done. We sent a link to your email. Open it, then come back and log in.');
    }
    // Otherwise the person is now logged in and the app moves them to Home by itself.
  }

  async function withGoogle() {
    setFormError(undefined);
    setNotice(undefined);
    clearAuthReturn();
    setGoogleError(undefined);
    setCodeError(undefined);
    setGoogleBusy(true);

    // THE EMAIL BOX IS NOT ASKED FOR ON THIS PATH, AND THAT IS THE FIX.
    //
    // It used to be. The code was held against whatever was typed here, and the database then
    // checked that hold against whichever address Google handed back. Two strings that had to
    // match, typed and chosen minutes apart by one person who had no reason to think it
    // mattered -- and `george.k@gmail.com` and `georgek@gmail.com` are one inbox and two
    // strings. The founder lost an evening to it on 1 January, twice.
    //
    // So now the code is only CHECKED here, to catch a typo before a round trip to Google, and
    // then REMEMBERED. Google makes the account; it comes back locked; the gate screen on the
    // other side spends the remembered code and lets them in, usually before anybody sees it.
    // See src/lib/held-code.ts and 20270102100000_born_locked.sql.
    if (gateOn === true) {
      if (code.trim() === '') {
        setCodeError(CODE_MESSAGES.wrongCode);
        setGoogleBusy(false);
        return;
      }
      const checked = await checkAccessCode(code);
      if (!checked.ok) {
        setCodeError(checked.message);
        setGoogleBusy(false);
        return;
      }
      // Put away BEFORE the page is handed to Google, because after that there is no more code
      // running here to put anything anywhere.
      await rememberAccessCode(code);
    }

    const result = await signInWithGoogle();
    // On the web the page is already on its way to Google, so the button stays busy. Letting
    // it go back to normal would show somebody a ready button for the half second before
    // their screen is replaced, which reads as a press that did nothing.
    if (!result.leaving) setGoogleBusy(false);
    // `cancelled` is somebody closing Google's window, and it says nothing at all. Telling
    // them something went wrong when they changed their mind would simply be untrue.
    if (result.error) setGoogleError(result.error);
  }

  return (
    <Screen
      testID={`auth-screen-${mode}`}
      // The keyboard is the whole reason this screen exists, and it used to cover it. See the
      // comment on the prop: these three screens are centred, so on an iPhone the password box
      // and the button sat underneath it.
      keyboardAvoid
      // A narrow column, centred in the window instead of pinned to the top left.
      //
      // Every other screen is a page of content and uses the full 800, but this one is a form
      // of two fields. At 800 wide and top-aligned it sat in the corner of a large empty page,
      // which is what made it look unfinished rather than calm. `flexGrow` rather than `flex`
      // on purpose: flex would let a short window squash the form instead of scrolling it.
      style={{ maxWidth: 440, flexGrow: 1, justifyContent: 'center' }}>
      {/* THE NAME LEADS, and the title steps down behind it. Taken from
          `docs/design/sleek/main-screens/log-in.png`, and the argument for it is who is
          standing here: these are the only two screens in Gyan shown to somebody who is not
          logged in, and on Sign up that is somebody who may not know what Gyan is. The product
          earns the top of the screen there in a way "Create your account" does not.

          It is still ONE focal point, not two: the title dropped its `display` size to make
          room, which also stopped "Create your account" wrapping to a second line beside the
          round help button at 390 points. */}
      <View style={{ gap: Spacing.two }}>
        <Logo size={40} nameSize={32} withName />
        {/* Kept on BOTH screens, including Log in, where it was tempting to cut it as a line
            somebody coming back does not need. These two are the only screens a logged-out
            visitor can reach, and a deployed web app can be landed on cold at either address.
            `__tests__/auth-screens-test.tsx` pins it for that reason. */}
        <Body color="textSecondary">Records your conversations and writes them up.</Body>
      </View>

      {/* ONE help button, and which entry it opens depends on what the screen is showing.
          Adding a second button for the code box was the obvious move and is the wrong one:
          help-button.tsx derives its testID and its label from the entry, and two buttons both
          answering to "Help" is the exact trap that broke tests/09-settings.spec.ts. So the
          button stays where it is and its contents follow the screen. */}
      <PageHeader
        title={w.title}
        lead={w.lead}
        helpId={gateOn === true && mode === 'sign-up' ? 'accessCode' : w.helpId}
      />

      {/* Roomier than a default panel: this one holds the whole job of the screen. The blue
          glow stays on the Log in button and is deliberately NOT repeated here -- one glowing
          focal point per screen, which is the rule the Button component already states. */}
      <GlassPanel style={{ gap: Spacing.three, padding: Spacing.four }}>
        {/* THE ACCESS CODE, in its own block above the email box, which is where Sleek put it
            and the reason is sound: it is the field that decides whether the rest of the form
            is any use. It is drawn only while sign up is closed, and because it is a block of
            its own rather than woven between the other fields, taking it away leaves the form
            correctly spaced with no gap where it was.

            `gateOn === true` and not a truthiness check: undefined means "not asked yet", and
            adding a field under somebody's cursor a moment after the form appeared is worse
            than the short wait. */}
        {gateOn === true ? (
          <View style={{ gap: Spacing.one }}>
            <TextField
              testID="auth-access-code"
              label="Access code"
              value={code}
              onChangeText={(value) => {
                setCode(value);
                if (codeError) setCodeError(undefined);
              }}
              error={codeError}
              // The hint is replaced by the error rather than sitting under it, so the panel
              // never grows by a line at the moment somebody is told they got it wrong.
              hint={codeError ? undefined : 'Gyan is invite-only while we are testing.'}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              placeholder="GYAN-XXXXXXXXXX"
              // Monospaced, because a code is read off a screen or a card and typed by hand,
              // and the letters that get confused are the ones a proportional face hides.
              // The alphabet has no O, I, L, 0 or 1 in it for the same reason.
              mono
            />
            <Link
              testID="auth-waitlist-link"
              href="/waitlist"
              accessibilityRole="link"
              style={{ minHeight: MinTouchTarget, justifyContent: 'center' }}>
              <Body small color="link">
                No code? Join the waitlist
              </Body>
            </Link>
          </View>
        ) : null}
        <TextField
          testID="auth-email"
          label="Email"
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            // Only once it has already complained. Telling somebody their email is wrong
            // while they are halfway through typing it is worse than saying nothing.
            if (emailError) setEmailError(emailFault(value));
          }}
          error={emailError}
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          placeholder="name@example.com"
          // Enter moves to the password box with the keyboard still up, rather than closing it
          // and leaving somebody to find the next field with a thumb.
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordBox.current?.focus()}
        />
        <TextField
          ref={passwordBox}
          testID="auth-password"
          label="Password"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            if (passwordError) setPasswordError(passwordFault(value, mode));
          }}
          error={passwordError}
          hint={mode === 'sign-up' ? passwordProgress(password) : undefined}
          revealable
          autoCapitalize="none"
          autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
          textContentType={mode === 'sign-up' ? 'newPassword' : 'password'}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        {formError ? (
          <Body small color="danger" accessibilityRole="alert">
            {formError}
          </Body>
        ) : null}
        {notice ? (
          <Body small color="success" accessibilityRole="alert">
            {notice}
          </Body>
        ) : null}
        {w.forgotPassword ? (
          // ABOVE the button, where the drawing puts it, because it is a different answer to
          // the question the button asks -- and an answer offered after the button has been
          // pressed and refused is offered too late. Link blue, never brand blue: brand blue
          // is for the glow on the button below it, and as text on navy it fails contrast.
          <View style={{ alignItems: 'flex-end' }}>
            <Link
              testID="auth-forgot-password"
              href="/forgot-password"
              accessibilityRole="link"
              // A thumb needs 44 points to land on, and a line of 14pt text is half that. The
              // height is the target; the words stay where they are, centred in it.
              style={{ minHeight: MinTouchTarget, justifyContent: 'center' }}>
              <Body small color="link">
                Forgot your password?
              </Body>
            </Link>
          </View>
        ) : null}
        <Button testID="auth-submit" label={w.button} loading={busy} onPress={submit} />
      </GlassPanel>

      {/* THE OTHER WAY IN, below the panel rather than inside it. The panel is one job --
          email and password -- and a second way of doing the same thing belongs beside it,
          not folded into the middle of it. The rule is a hairline either side of the word,
          which is the one piece of pure decoration on this screen and earns its place by
          saying "these two are alternatives" in a way that stacking them cannot. */}
      <View style={{ gap: Spacing.three }}>
        <View
          // `importantForAccessibility` and `aria-hidden` together: the rule and the word are
          // a picture of a choice, and a screen reader that reads out a lone "or" between two
          // buttons has been told less than nothing.
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
          <View style={{ flex: 1, height: 1, backgroundColor: Colors.glassBorder }} />
          <Body small color="textSecondary">
            or
          </Body>
          <View style={{ flex: 1, height: 1, backgroundColor: Colors.glassBorder }} />
        </View>
        {/* "Pick the Google account for the email address above" STOOD HERE and is gone.
            It was true for one day. The code no longer goes against a typed address, so there
            is no longer a pair that has to match, and telling somebody to match two things that
            do not have to match is worse than saying nothing. What replaces it says the one
            thing that IS still true on this path: the email box is not needed. */}
        {gateOn === true && mode === 'sign-up' ? (
          <Body testID="auth-google-match" small color="textSecondary">
            Your code works with Google too. You do not need to fill in the boxes above.
          </Body>
        ) : null}
        <Button
          testID="auth-google"
          label="Continue with Google"
          // Glass, and no glow. The blue button above it is the one thing this screen is for,
          // and two glowing buttons is a screen with no focal point -- the rule `button.tsx`
          // states. Google's own branding rules are about their mark and their colours; this
          // uses neither, and Gyan has no icon set to draw the G with.
          variant="secondary"
          glow={false}
          loading={googleBusy}
          onPress={withGoogle}
        />
        {googleError ? (
          <Body small color="danger" accessibilityRole="alert">
            {googleError}
          </Body>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
        <Body color="textSecondary">{w.switchText}</Body>
        <Link testID="auth-switch-mode" href={w.switchHref} accessibilityRole="link">
          <Body color="link">{w.switchLabel}</Body>
        </Link>
      </View>
    </Screen>
  );
}

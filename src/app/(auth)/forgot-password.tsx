import { Link } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Logo } from '@/components/ui/logo';
import { PageHeader } from '@/components/ui/page-header';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { looksLikeEmail, MIN_PASSWORD_LENGTH } from '@/lib/auth-errors';

/** The shortest code Supabase will ever email. Its length is a dashboard setting, 6 to 10. */
const MIN_CODE_LENGTH = 6;

/**
 * What is wrong with the pair of passwords, or nothing.
 *
 * One function so that pressing the button and typing into the boxes cannot disagree -- the
 * same reason `auth-form.tsx` has `emailFault` and `passwordFault`. "Not the same" is only
 * said once there is something in the second box: complaining that two passwords do not match
 * while somebody is still typing the second one is true, useless and rude.
 */
function fault(password: string, again: string): string | undefined {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (again !== '' && password !== again) return 'Those two passwords are not the same. Check them and try again.';
  return undefined;
}

/**
 * Getting back in after forgetting a password.
 *
 * ONE SCREEN, TWO STAGES, not two screens. The email typed in the first stage is what the
 * second stage sends to Supabase along with the code, so splitting them in two would mean
 * carrying somebody's email address through the address bar for no gain.
 *
 * A CODE, NOT A LINK. Gyan emails six digits to type in, rather than a link to tap. On a phone
 * a link leaves the app, opens a browser, and leaves the person to find their way back; a code
 * keeps the whole thing in front of them, and behaves the same on the web, iPhone and Android
 * without a single deep link to configure. The founder chose this shape on 2026-12-15. It does
 * mean the Reset Password email in the Supabase dashboard has to carry {{ .Token }} --
 * docs/testing/prompt-18.md has the exact text.
 *
 * WHAT THIS SCREEN WILL NOT SAY is whether an email has a Gyan account. Supabase answers the
 * same way either way on purpose, and "no account with that email" would hand anybody a way to
 * ask Gyan, one address at a time, who its customers are.
 */
export default function ForgotPasswordScreen() {
  const { sendResetCode, setPasswordWithCode } = useAuth();
  const [stage, setStage] = useState<'ask' | 'code'>('ask');

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');

  const [emailError, setEmailError] = useState<string>();
  const [codeError, setCodeError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);

  /** The same sentence whether or not that email has an account. See the note above. */
  const sentSentence = (address: string) =>
    `If ${address.trim()} has a Gyan account, a code is on its way. Check your email.`;

  async function send(againPlease = false) {
    setFormError(undefined);
    setNotice(undefined);
    const problem = looksLikeEmail(email) ? undefined : 'Enter your email, like name@example.com.';
    setEmailError(problem);
    if (problem) return;

    setBusy(true);
    const result = await sendResetCode(email);
    setBusy(false);
    if (result.error) {
      setFormError(result.error);
      return;
    }
    setStage('code');
    setNotice(againPlease ? `A new code is on its way to ${email.trim()}.` : sentSentence(email));
  }

  async function setNewPassword() {
    setFormError(undefined);
    setNotice(undefined);

    const codeProblem = code.length < MIN_CODE_LENGTH ? 'Type the code from your email.' : undefined;
    // On the button, an empty second box IS a mismatch -- `fault` stays quiet about it while
    // somebody is still typing, and here there is nothing left to wait for.
    const passwordProblem =
      fault(password, again) ??
      (password !== again ? 'Those two passwords are not the same. Check them and try again.' : undefined);
    setCodeError(codeProblem);
    setPasswordError(passwordProblem);
    if (codeProblem || passwordProblem) return;

    setBusy(true);
    const result = await setPasswordWithCode(email, code, password);
    setBusy(false);

    if (result.error) {
      setFormError(result.error);
      // The code is cleared and the passwords are kept. A code that did not work is worth
      // nothing and re-reading it off the email is the next thing anybody does; retyping a
      // twelve-character password they just chose, because of a mistyped digit, is not.
      setCode('');
      return;
    }
    // Nothing to do on success. The password is set and they are signed in, so the app takes
    // them to Home by itself.
  }

  const asking = stage === 'ask';

  return (
    <Screen
      testID="forgot-password-screen"
      // The third screen made mostly of boxes to type into, and the third that is centred
      // rather than anchored to the top -- which is the pair of facts that put the fields
      // under an iPhone's keyboard. See the prop's own note.
      keyboardAvoid
      // The same narrow, centred column as Log in and Sign up. This is a third door in the
      // same hallway, not a new building.
      style={{ maxWidth: 440, flexGrow: 1, justifyContent: 'center' }}>
      {/* The same lockup as its two neighbours, at the same size. Somebody who has forgotten
          their password is already unsure they are in the right place; a front door that is
          almost but not quite the one next to it is the wrong thing to show them. */}
      <View style={{ gap: Spacing.two }}>
        <Logo size={40} nameSize={32} withName />
        <Body color="textSecondary">Records your conversations and writes them up.</Body>
      </View>

      <PageHeader
        title={asking ? 'Forgot your password?' : 'Check your email'}
        lead={
          asking
            ? 'Type your email and Gyan will send you a code.'
            : 'Type the code, then pick a new password.'
        }
        helpId="forgotPassword"
      />

      <GlassPanel style={{ gap: Spacing.three, padding: Spacing.four }}>
        {/* THE GOOD NEWS GOES FIRST. It used to sit between the last field and the button,
            which is where an error belongs -- so "a code is on its way, check your email"
            was shown in the one place on the screen reserved for what you just got wrong,
            and it was the first thing anybody saw on arriving at this stage. It is news
            about the stage, not a verdict on what was typed, so it goes at the top. */}
        {notice ? (
          <Body small color="success" accessibilityRole="alert">
            {notice}
          </Body>
        ) : null}

        {asking ? (
          <TextField
            testID="forgot-email"
            label="Email"
            value={email}
            onChangeText={setEmail}
            error={emailError}
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            placeholder="name@example.com"
            onSubmitEditing={() => void send()}
          />
        ) : (
          <>
            <TextField
              testID="forgot-code"
              // Not "the 6-digit code". How many digits Supabase sends is a dashboard
              // setting, 6 to 10, so a number in the words here would quietly become wrong
              // the day somebody changes it.
              label="The code from your email"
              value={code}
              onChangeText={(next) => {
                setCode(next.replace(/\D/g, '').slice(0, 10));
                setCodeError(undefined);
              }}
              error={codeError}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={10}
              placeholder="123456"
            />
            <TextField
              testID="forgot-password"
              label="New password"
              value={password}
              onChangeText={(next) => {
                setPassword(next);
                if (passwordError) setPasswordError(fault(next, again));
              }}
              hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
              revealable
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
            />
            <TextField
              testID="forgot-password-again"
              label="New password again"
              value={again}
              onChangeText={(next) => {
                setAgain(next);
                if (passwordError) setPasswordError(fault(password, next));
              }}
              error={passwordError}
              revealable
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="go"
              onSubmitEditing={() => void setNewPassword()}
            />
          </>
        )}

        {formError ? (
          <Body small color="danger" accessibilityRole="alert">
            {formError}
          </Body>
        ) : null}
        {asking ? (
          <Button testID="forgot-send" label="Send me a code" loading={busy} onPress={() => void send()} />
        ) : (
          <>
            <Button
              testID="forgot-submit"
              label="Set my new password"
              loading={busy}
              onPress={() => void setNewPassword()}
            />
            {/* A LINK, NOT A SECOND BUTTON. Two full-width buttons stacked are two things of
                equal weight asking to be chosen between, and these are not equal: one is
                what everybody is here to do and the other is for the minority whose email
                never arrived. The 2026-12-11 entry on the Record screen makes the same
                argument about a screen that exists to press one thing. */}
            <Pressable
              testID="forgot-resend"
              accessibilityRole="button"
              accessibilityLabel="Send another code"
              accessibilityState={{ disabled: busy }}
              aria-disabled={busy}
              disabled={busy}
              style={{ minHeight: MinTouchTarget, justifyContent: 'center', alignItems: 'center' }}
              onPress={() => void send(true)}>
              <Body small color={busy ? 'textSecondary' : 'link'}>
                Send another code
              </Body>
            </Pressable>
          </>
        )}
      </GlassPanel>

      {/* `alignItems: center` because "Use a different one" is 44 points tall for a thumb and
          the words beside it are not, so without it the link sits a few points low and the two
          halves of one sentence read as two lines. */}
      <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap', alignItems: 'center' }}>
        {asking ? (
          <>
            <Body color="textSecondary">Remembered it?</Body>
            <Link testID="forgot-back-to-log-in" href="/log-in" accessibilityRole="link">
              <Body color="link">Log in</Body>
            </Link>
          </>
        ) : (
          <>
            <Body color="textSecondary">Wrong email?</Body>
            <Pressable
              testID="forgot-change-email"
              accessibilityRole="link"
              // 44 points of height, so a thumb has something to land on. See auth-form.tsx.
              style={{ minHeight: MinTouchTarget, justifyContent: 'center' }}
              onPress={() => {
                setStage('ask');
                setCode('');
                setPassword('');
                setAgain('');
                setFormError(undefined);
                setCodeError(undefined);
                setPasswordError(undefined);
                setNotice(undefined);
              }}>
              <Body color="link">Use a different one</Body>
            </Pressable>
          </>
        )}
      </View>
    </Screen>
  );
}

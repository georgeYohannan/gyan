import { Link } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Logo } from '@/components/ui/logo';
import { PageHeader } from '@/components/ui/page-header';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { looksLikeEmail, MIN_PASSWORD_LENGTH } from '@/lib/auth-errors';

type Mode = 'sign-up' | 'log-in';

const words = {
  'sign-up': {
    title: 'Create your account',
    intro: 'Free to start. You get 5 meetings a month.',
    button: 'Sign up',
    helpId: 'signUp',
    switchText: 'Already have an account?',
    switchLabel: 'Log in',
    switchHref: '/log-in',
    passwordHint: `At least ${MIN_PASSWORD_LENGTH} characters.`,
    forgotPassword: false,
  },
  'log-in': {
    title: 'Welcome back',
    intro: 'Log in to see your notes.',
    button: 'Log in',
    helpId: 'logIn',
    switchText: 'New to Gyan?',
    switchLabel: 'Sign up',
    switchHref: '/sign-up',
    passwordHint: undefined,
    // Only here. Somebody signing up has no password to forget yet, and offering to reset one
    // would be a door to nowhere.
    forgotPassword: true,
  },
} as const;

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
  const { signUp, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [notice, setNotice] = useState<string | undefined>(openingNotice);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setFormError(undefined);
    setNotice(undefined);
    const emailProblem = looksLikeEmail(email) ? undefined : 'Enter your email, like name@example.com.';
    const passwordProblem =
      mode === 'sign-up' && password.length < MIN_PASSWORD_LENGTH
        ? `Use at least ${MIN_PASSWORD_LENGTH} characters.`
        : password.length === 0
          ? 'Enter your password.'
          : undefined;
    setEmailError(emailProblem);
    setPasswordError(passwordProblem);
    if (emailProblem || passwordProblem) return;

    setBusy(true);
    const result = mode === 'sign-up' ? await signUp(email, password) : await signIn(email, password);
    setBusy(false);

    if (result.error) setFormError(result.error);
    else if (result.needsConfirmation) {
      setNotice('Almost done. We sent a link to your email. Open it, then come back and log in.');
    }
    // Otherwise the person is now logged in and the app moves them to Home by itself.
  }

  return (
    <Screen
      testID={`auth-screen-${mode}`}
      // A narrow column, centred in the window instead of pinned to the top left.
      //
      // Every other screen is a page of content and uses the full 800, but this one is a form
      // of two fields. At 800 wide and top-aligned it sat in the corner of a large empty page,
      // which is what made it look unfinished rather than calm. `flexGrow` rather than `flex`
      // on purpose: flex would let a short window squash the form instead of scrolling it.
      style={{ maxWidth: 440, flexGrow: 1, justifyContent: 'center' }}>
      {/* Two groups, 24 points apart, each holding one thought: who this is, then what to do.
          The logo stays small. The title is the focal point, and a mark big enough to compete
          with it would be a splash screen, not a form. */}
      <View style={{ gap: Spacing.two }}>
        <Logo size={32} nameSize={24} withName />
        <Body color="textSecondary">Records your conversations and writes them up.</Body>
      </View>

      {/* The title IS this screen's focal point. There is one thing to do here, and three
          words set large say what it is faster than any panel around them could. */}
      <PageHeader display title={w.title} lead={w.intro} helpId={w.helpId} />

      {/* Roomier than a default panel: this one holds the whole job of the screen. The blue
          glow stays on the Log in button and is deliberately NOT repeated here -- one glowing
          focal point per screen, which is the rule the Button component already states. */}
      <GlassPanel style={{ gap: Spacing.three, padding: Spacing.four }}>
        <TextField
          testID="auth-email"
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
        />
        <TextField
          testID="auth-password"
          label="Password"
          value={password}
          onChangeText={setPassword}
          error={passwordError}
          secureTextEntry
          autoCapitalize="none"
          autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
          textContentType={mode === 'sign-up' ? 'newPassword' : 'password'}
          onSubmitEditing={submit}
        />
        {w.passwordHint ? (
          <Body small color="textSecondary">
            {w.passwordHint}
          </Body>
        ) : null}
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
        <Button testID="auth-submit" label={w.button} loading={busy} onPress={submit} />
        {w.forgotPassword ? (
          // Inside the panel, under the button: this is part of the job of logging in, not a
          // footnote about it. Link blue, never brand blue -- brand blue is for the glow on
          // the button above it, and as text on navy it fails contrast outright.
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
        ) : null}
      </GlassPanel>

      <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
        <Body color="textSecondary">{w.switchText}</Body>
        <Link testID="auth-switch-mode" href={w.switchHref} accessibilityRole="link">
          <Body color="link">{w.switchLabel}</Body>
        </Link>
      </View>
    </Screen>
  );
}

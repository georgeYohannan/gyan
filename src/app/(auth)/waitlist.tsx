import { Link } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Logo } from '@/components/ui/logo';
import { PageHeader } from '@/components/ui/page-header';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { joinWaitlist, MESSAGES } from '@/lib/access-codes';
import { looksLikeEmail } from '@/lib/auth-errors';

/**
 * For somebody who reached Sign up, found that Gyan is invite-only, and has no code.
 *
 * IT PROMISES NOTHING IT CANNOT KEEP. There is no "within a week" anywhere on this screen or in
 * the email it sends, because there is no such week: the founder invites people when he is
 * ready. A made-up date is a lie with a deadline on it, and the person finds out it was a lie
 * on exactly the day they were told to expect something.
 *
 * It is also reachable by anybody, at any time, whether sign up is open or not. A screen that
 * only exists while a switch is on is a screen nobody can link to.
 */
export default function WaitlistScreen() {
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const [emailError, setEmailError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);

  async function submit() {
    setFormError(undefined);
    const problem = looksLikeEmail(email) ? undefined : MESSAGES.badEmail;
    setEmailError(problem);
    if (problem) return;

    setBusy(true);
    const result = await joinWaitlist(email, reason);
    setBusy(false);

    if (result.ok) setJoined(true);
    else setFormError(result.message);
  }

  return (
    <Screen
      testID="waitlist-screen"
      keyboardAvoid
      style={{ maxWidth: 440, flexGrow: 1, justifyContent: 'center' }}>
      <View style={{ gap: Spacing.two }}>
        <Logo size={40} nameSize={32} withName />
        <Body color="textSecondary">Records your conversations and writes them up.</Body>
      </View>

      <PageHeader
        helpId="waitlist"
        title="Gyan is invite-only while it is being tested"
        lead={
          joined
            ? undefined
            : 'Tell us a little and we will email you a code when a place opens.'
        }
      />

      {joined ? (
        /* THE FORM IS REPLACED, not disabled and left on screen. A form still sitting there
           after it worked is an invitation to press the button again, and the second press
           would be answered by the same yes -- which reads as the first one not having
           counted. */
        <GlassPanel testID="waitlist-done" style={{ gap: Spacing.two, padding: Spacing.four }}>
          <Heading level={3}>You are on the list</Heading>
          <Body>
            We will email a code to {email.trim()} when a place opens. Watch your inbox, and have
            a look in spam if it does not arrive.
          </Body>
          <Body small color="textSecondary">
            Nothing has been created and there is no account yet.
          </Body>
        </GlassPanel>
      ) : (
        <GlassPanel style={{ gap: Spacing.three, padding: Spacing.four }}>
          <TextField
            testID="waitlist-email"
            label="Email"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              if (emailError) setEmailError(undefined);
            }}
            error={emailError}
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            placeholder="name@example.com"
          />
          {/* A LABEL, not only a placeholder. Sleek drew this box with its question inside it
              as grey text, which disappears the moment somebody starts typing -- so anybody who
              looks away mid-sentence has lost the question, and a screen reader never had it. */}
          <TextField
            testID="waitlist-reason"
            label="Why would you like Gyan?"
            value={reason}
            onChangeText={setReason}
            multiline
            numberOfLines={4}
            placeholder="What kind of meetings do you have, and what would you use the notes for?"
            hint="Optional, but it helps us decide who to invite next."
          />
          {formError ? (
            <Body small color="danger" accessibilityRole="alert">
              {formError}
            </Body>
          ) : null}
          <Button
            testID="waitlist-submit"
            label="Join the waitlist"
            loading={busy}
            onPress={submit}
          />
          <Body small color="textSecondary">
            Your email is only used to send you a code.
          </Body>
        </GlassPanel>
      )}

      <View style={{ alignItems: 'center' }}>
        <Link
          testID="waitlist-log-in"
          href="/log-in"
          accessibilityRole="link"
          style={{ minHeight: MinTouchTarget, justifyContent: 'center' }}>
          <Body small color="link">
            Already have an account? Log in
          </Body>
        </Link>
      </View>
    </Screen>
  );
}

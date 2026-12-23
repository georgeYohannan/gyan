import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Logo } from '@/components/ui/logo';
import { Screen } from '@/components/ui/screen';
import { Skeleton } from '@/components/ui/skeleton';
import { Spacing } from '@/constants/theme';
import { MESSAGES, unsubscribe } from '@/lib/reminders';

type State =
  | { state: 'working' }
  | { state: 'done'; name: string }
  | { state: 'failed' };

/**
 * Turning reminders off, from the link at the bottom of a reminder email.
 *
 * NO LOGIN, AND THAT IS THE POINT. This link is read in an inbox, on a phone, in a different
 * browser, months after it arrived. A page that asked for a password first would not be an
 * unsubscribe link at all -- and the people most likely to want out are the people least likely
 * to still have one to hand. An opt-out that is hard to use is the thing that makes somebody
 * press the spam button instead, which costs every other Gyan email its chance of arriving.
 *
 * IT HAPPENS ON ARRIVAL, with no button to press. There is nothing to confirm: somebody who
 * followed "turn reminders off" has already said what they want, and asking again is the pattern
 * that exists to make people give up. Turning them back on is one switch in Settings, which the
 * page says.
 *
 * WHAT MAKES THAT SAFE is how little the door behind it can do. `unsubscribe` takes one signed
 * token and one argument, can only ever turn reminders OFF and never on, and can read nothing
 * at all -- so the worst a leaked or guessed token achieves is the thing the link is for.
 */
export default function UnsubscribeScreen() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [state, setState] = useState<State>({ state: 'working' });

  useEffect(() => {
    const value = typeof token === 'string' ? token : '';
    if (value === '') {
      setState({ state: 'failed' });
      return;
    }
    let alive = true;
    unsubscribe(value)
      .then((answer) => {
        if (!alive) return;
        setState(answer.ok ? { state: 'done', name: answer.name ?? '' } : { state: 'failed' });
      })
      .catch(() => {
        if (alive) setState({ state: 'failed' });
      });
    return () => {
      alive = false;
    };
  }, [token]);

  return (
    <Screen testID="unsubscribe-screen">
      {/*
        EVERYTHING ON THIS PAGE HAPPENS WITHOUT ANYBODY TOUCHING IT, which is what makes it the
        one screen in Gyan that genuinely needs a live region. There is no button, so there is no
        moment where a screen reader is told to look again: somebody arrives, the page says
        nothing, and then the answer replaces the nothing. Without this, a blind person following
        an unsubscribe link is told they are unsubscribed by a silence.

        Added 2026-12-22. The second audit found this file had no accessibility props at all, and
        it is the one unlabelled screen a stranger actually lands on -- read in an inbox, by
        somebody who has never signed in and may have no Gyan account at all.

        BOTH SPELLINGS, and that is not belt and braces. `accessibilityLiveRegion` is what React
        Native reads on Android, and react-native-web does not promise to carry it -- the same
        trap `__tests__/accessibility-state-test.ts` exists for, where `accessibilityState` was
        silently dropped on the web and eight files had to learn to pass an `aria-` twin beside it.
      */}
      <View
        style={{ gap: Spacing.four, maxWidth: 440, alignSelf: 'center', width: '100%' }}
        accessibilityLiveRegion="polite"
        aria-live="polite"
      >
        <Logo />

        {state.state === 'working' ? (
          <View
            style={{ gap: Spacing.three }}
            testID="unsubscribe-working"
            // The skeletons are shapes and say nothing, so the waiting itself is given words.
            // `accessible` groups the two of them into one thing to hear rather than two.
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Turning your reminders off"
            aria-busy
          >
            <Skeleton height={32} />
            <Skeleton height={64} />
          </View>
        ) : null}

        {state.state === 'done' ? (
          <GlassPanel
            style={{ gap: Spacing.two }}
            testID="unsubscribe-done"
            accessibilityRole="summary"
            role="status"
          >
            <Heading level={1}>
              {state.name ? `Reminders are off, ${state.name}.` : 'Reminders are off.'}
            </Heading>
            <Body>
              gyan will not email you about to-dos any more. Everything else is unchanged: your
              notes, your recaps and your account are exactly as they were.
            </Body>
            <Body color="textSecondary">
              Changed your mind? Sign in and turn them back on under Settings, then Reminders.
            </Body>
          </GlassPanel>
        ) : null}

        {state.state === 'failed' ? (
          <GlassPanel
            style={{ gap: Spacing.two }}
            testID="unsubscribe-failed"
            // An outcome somebody needs to hear, not a decoration. `alert` rather than `status`
            // because this one means they are still subscribed and have something left to do.
            accessibilityRole="alert"
            role="alert"
          >
            <Heading level={1}>That link did not work</Heading>
            {/* No detail about WHY, on purpose, and the same answer for every kind of bad token:
                saying which part failed helps somebody work out how to make a good one. The way
                out is named instead, which is the only thing a real person needs here. */}
            <Body>{MESSAGES.unsubscribeProblem}</Body>
          </GlassPanel>
        ) : null}
      </View>
    </Screen>
  );
}

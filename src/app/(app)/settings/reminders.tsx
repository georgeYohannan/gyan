import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { PillRow, QuickPill } from '@/components/ui/pills';
import { Screen } from '@/components/ui/screen';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleRow } from '@/components/ui/toggle-row';
import { Spacing } from '@/constants/theme';
import {
  DEFAULT_SETTINGS,
  HOURS,
  MESSAGES,
  ZONES,
  getReminders,
  hourLabel,
  saveReminders,
  stateSentence,
  type ReminderSettings,
} from '@/lib/reminders';

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ready' };

/**
 * Your own reminders about to-dos.
 *
 * EVERYTHING ON THIS PAGE IS YOURS ALONE, which is unusual in Settings and is the first thing
 * the page says. Recaps, channels, how long notes are kept and who is on the team are all the
 * owner's and apply to everybody; a reminder lands in one inbox, so a salesperson who wants a
 * nudge every morning and a founder who wants none can share an account without arguing.
 */
export default function RemindersScreen() {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [settings, setSettings] = useState<ReminderSettings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();

  const refresh = useCallback(() => {
    setLoad({ state: 'loading' });
    getReminders()
      .then((mine) => {
        setSettings(mine);
        setLoad({ state: 'ready' });
      })
      .catch(() => setLoad({ state: 'error' }));
  }, []);

  useEffect(refresh, [refresh]);

  const change = async (name: string, changes: Partial<ReminderSettings>) => {
    const before = settings;
    setBusy(name);
    setProblem(undefined);
    // Optimistic, and PUT BACK IN FULL on a failure -- every field, not just the one that
    // moved, which is the rollback shape the Integrations page settled on.
    setSettings({ ...settings, ...changes });
    try {
      await saveReminders(changes);
    } catch (e) {
      setSettings(before);
      setProblem(e instanceof Error ? e.message : MESSAGES.saveProblem);
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Screen testID="reminders-screen">
      <View style={{ gap: Spacing.four }}>
        <BackLink label="Settings" href="/settings" helpId="settingsReminders" />
        <Heading level={1}>Reminders</Heading>

        <Body color="textSecondary">
          These are yours. Nobody else on your workspace is affected by what you choose here.
        </Body>

        {load.state === 'loading' ? (
          <View style={{ gap: Spacing.three }} testID="reminders-loading">
            <Skeleton height={80} />
            <Skeleton height={80} />
          </View>
        ) : null}

        {load.state === 'error' ? (
          <View style={{ gap: Spacing.three }}>
            <Body color="danger">{MESSAGES.loadProblem}</Body>
            <Button label="Try again" variant="secondary" onPress={refresh} testID="reminders-retry" />
          </View>
        ) : null}

        {load.state === 'ready' ? (
          <>
            {/* What is happening right now, in one sentence, before the switches. Somebody who
                arrived from the bottom of a reminder email wants to know what they are getting
                before they read two toggles -- the same reasoning the recap page follows. */}
            <GlassPanel testID="reminders-state">
              <Body>{stateSentence(settings)}</Body>
            </GlassPanel>

            {problem ? (
              <Body color="danger" accessibilityLiveRegion="polite" testID="reminders-problem">
                {problem}
              </Body>
            ) : null}

            <GlassPanel style={{ gap: Spacing.three }}>
              <ToggleRow
                label="Remind me about to-dos due soon"
                note="An email the morning something is due, and again if it goes overdue."
                value={settings.dueSoon}
                onChange={(on) => change('dueSoon', { dueSoon: on })}
                saving={busy === 'dueSoon'}
              />
              <ToggleRow
                label="Weekly summary of what is open"
                note="Every Monday morning, everything still waiting."
                value={settings.weekly}
                onChange={(on) => change('weekly', { weekly: on })}
                saving={busy === 'weekly'}
              />
            </GlassPanel>

            <View
              style={{ gap: Spacing.two }}
              accessibilityRole="radiogroup"
              accessibilityLabel="What hour reminders are sent at">
              <Heading level={3}>Send them at</Heading>
              <PillRow>
                {HOURS.map((hour) => (
                  <QuickPill
                    key={hour}
                    testID={`reminders-hour-${hour}`}
                    label={hourLabel(hour)}
                    spokenLabel={`Send reminders at ${hourLabel(hour)}`}
                    lit={settings.hour === hour}
                    onPress={() => change(`hour-${hour}`, { hour })}
                  />
                ))}
              </PillRow>
            </View>

            <View
              style={{ gap: Spacing.two }}
              accessibilityRole="radiogroup"
              accessibilityLabel="Which time zone that hour is read in">
              <Heading level={3}>Your time zone</Heading>
              <Body small color="textSecondary">
                The hour above is read in this zone, so a reminder arrives in your morning rather
                than somebody else&rsquo;s.
              </Body>
              <PillRow>
                {ZONES.map((zone) => (
                  <QuickPill
                    key={zone.id}
                    testID={`reminders-zone-${zone.id}`}
                    label={zone.label}
                    spokenLabel={`Use ${zone.label} time`}
                    lit={settings.zone === zone.id}
                    onPress={() => change(`zone-${zone.id}`, { zone: zone.id })}
                  />
                ))}
              </PillRow>
            </View>

            <Body small color="textSecondary">
              Every reminder has a link at the bottom that turns these off, with no need to sign
              in.
            </Body>
          </>
        ) : null}

        <View style={{ height: Spacing.six }} />
      </View>
    </Screen>
  );
}

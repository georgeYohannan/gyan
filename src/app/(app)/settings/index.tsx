import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { GlassPanel } from '@/components/ui/glass-panel';
import { NavRow } from '@/components/ui/nav-row';
import { PageHeader } from '@/components/ui/page-header';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { Skeleton } from '@/components/ui/skeleton';
import { languageName } from '@/constants/languages';
import { Spacing } from '@/constants/theme';
import { amIAdmin } from '@/lib/admin';
import { useAuth } from '@/lib/auth';
import { calendarSummary, getCalendar, type CalendarConnection } from '@/lib/calendar';
import { getPlanAndUsage, type PlanAndUsage } from '@/lib/plans';
import { useProfile } from '@/lib/profile';
import { getSecuritySettings, getTwoFactor, type SecuritySettings, type TwoFactor } from '@/lib/security';
import { DEFAULT_SETTINGS, getRecapSettings, shortRecipients, type RecapSettings } from '@/lib/recaps';
import { getReminders, type ReminderSettings } from '@/lib/reminders';
import { listTeam, seatsSentence, type Team } from '@/lib/team';

type Summaries = {
  plan?: PlanAndUsage;
  team?: Team;
  recap: RecapSettings;
  security?: SecuritySettings;
  twoFactor?: TwoFactor;
  calendar?: CalendarConnection;
  reminders?: ReminderSettings;
};

/**
 * What the Security row says. It leads with the thing people came to check -- whether the
 * extra code is on -- and adds the sign out time after it.
 */
function securitySummary(security?: SecuritySettings, twoFactor?: TwoFactor): string {
  if (!security) return 'Two-factor sign in, and what has happened on this account.';
  const code = twoFactor?.on ? 'Two-factor sign in is on' : 'Two-factor sign in is off';
  const minutes = security.inactivityMinutes;
  const time = minutes < 60 ? `${minutes} minutes` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`;
  return `${code}. Signs you out after ${time} of doing nothing.`;
}

/**
 * Settings: seven doors in two groups, each saying what is behind it.
 *
 * Every row shows what is set right now, so most visits end here without opening anything.
 * If a summary cannot be read, its row still works and simply says less: this is a signpost,
 * not the page itself, so one slow answer must never stop somebody reaching Team.
 *
 * The two groups are the point of the redesign here. Six undifferentiated doors in one glass
 * box made somebody read all six every time; "Your account" and "How Gyan works" split them
 * by whose question they answer -- who am I and what am I paying for, against what does Gyan
 * do on my behalf. (The comment here used to say five doors, then six. Integrations made seven
 * in prompt 15, and it went under "How Gyan works" because a connected calendar is something
 * Gyan acts on your behalf with, not something about who you are.)
 */
/**
 * The Reminders row's own line.
 *
 * Deliberately NOT `stateSentence` from the lib: that writes a full sentence for the top of the
 * reminders page, and a row in a list of nine needs three or four words. The two say the same
 * thing at two different lengths, which is why only one of them is shared.
 */
function reminderSummary(settings: ReminderSettings | undefined): string {
  if (!settings) return 'Emails about your to-dos';
  // A PHRASE, NEVER THE BARE WORD "Off", and that is two things at once. Every other row on
  // this screen is a phrase, so a single word reads as an unfinished sentence. And the Settings
  // list stays MOUNTED behind whatever page you open from it -- React Navigation keeps the
  // previous screen alive -- so a row saying "Off" was being counted by a test about the three
  // switches on the Recaps page, which say On and Off in words. It found three Offs where there
  // are two switches set to off, and was right to.
  if (!settings.dueSoon && !settings.weekly) return 'Nothing is sent to you';
  if (settings.dueSoon && settings.weekly) return 'Due soon, and a weekly summary';
  return settings.dueSoon ? 'When something is due' : 'A summary once a week';
}

export default function SettingsScreen() {
  const { session, signOut } = useAuth();
  const { displayName, languageCode } = useProfile();
  const [loading, setLoading] = useState(true);
  const [summaries, setSummaries] = useState<Summaries>({ recap: DEFAULT_SETTINGS });
  const [busy, setBusy] = useState(false);
  const [logOutError, setLogOutError] = useState<string>();
  // Whether the Admin row is drawn at all. It starts false, so the row never flickers into
  // existence for somebody who is not an admin.
  const [isAdmin, setIsAdmin] = useState(false);

  const refresh = useCallback(() => {
    setLoading(true);
    Promise.all([
      getPlanAndUsage().catch(() => undefined),
      listTeam().catch(() => undefined),
      getRecapSettings().catch(() => undefined),
      getSecuritySettings().catch(() => undefined),
      getTwoFactor().catch(() => undefined),
      getCalendar().catch(() => undefined),
      getReminders().catch(() => undefined),
      amIAdmin().catch(() => false),
    ]).then(([plan, team, recap, security, twoFactor, calendar, reminders, admin]) => {
      setIsAdmin(admin === true);
      setSummaries({
        plan,
        team,
        recap: recap?.settings ?? DEFAULT_SETTINGS,
        security,
        twoFactor,
        calendar,
        reminders,
      });
      setLoading(false);
    });
  }, []);

  // Read again every time the person comes back, so a change made inside shows up out here.
  useFocusEffect(refresh);

  async function logOut() {
    setBusy(true);
    const result = await signOut();
    setBusy(false);
    setLogOutError(result.error);
  }

  const { plan, team, recap, security, twoFactor, calendar } = summaries;
  const email = session?.user.email ?? '';
  const name = displayName.trim() === '' ? email.split('@')[0] : displayName;

  return (
    <Screen testID="settings-screen">
      <PageHeader title="Settings" helpId="settings" />

      {loading ? (
        <GlassPanel accessibilityLabel="Loading your settings">
          <Skeleton width="70%" height={18} />
          <Skeleton width="50%" />
          <Skeleton width="60%" />
        </GlassPanel>
      ) : (
        <>
          <Section title="Your account">
            <View>
              <NavRow
                testID="settings-row-profile"
                title="Profile"
                summary={`${name}. Gyan writes in ${languageName(languageCode)}.`}
                href="/settings/profile"
              />
              <NavRow
                testID="settings-row-plan"
                title="Plan and usage"
                summary={
                  plan
                    ? `${plan.planName} plan. ${plan.meetingsUsed} of ${plan.meetingsPerMonth} meetings used this month.`
                    : 'Your plan, and how much of it you have used.'
                }
                href="/settings/plan"
              />
              <NavRow
                testID="settings-row-team"
                title="Team"
                summary={team ? seatsSentence(team) : 'The people who share this account.'}
                href="/settings/team"
              />
              {/* Log out lives WITH the account rows, not under them.
                  It used to be a quiet button in the page footer, below all seven rows and
                  two sections, on the reasoning that logging out should not look like a
                  setting. The reasoning was sound and the result was not: the founder opened
                  the app and reported there was no way to log out at all. A way out nobody
                  can find is the same as not having one, so it is a row like its neighbours
                  -- and it says which account it would be leaving. */}
              <NavRow
                testID="settings-log-out"
                title={busy ? 'Logging out…' : 'Log out'}
                summary={email ? `Signed in as ${email}` : 'End this session on this device.'}
                onPress={logOut}
                busy={busy}
                divider={false}
              />
            </View>
            {logOutError ? (
              <Body small color="danger" accessibilityRole="alert">
                {logOutError}
              </Body>
            ) : null}
          </Section>

          <Section title="How Gyan works">
            <View>
              <NavRow
                testID="settings-row-integrations"
                title="Integrations"
                summary={calendarSummary(calendar)}
                href="/settings/integrations"
              />
              <NavRow
                testID="settings-row-templates"
                title="Meeting templates"
                summary="What headings a summary has. Six come with Gyan; you can add your own."
                href="/settings/templates"
              />
              <NavRow
                testID="settings-row-recaps"
                title="Recaps"
                summary={shortRecipients(recap)}
                href="/settings/recaps"
              />
              <NavRow
                testID="settings-row-reminders"
                title="Reminders"
                summary={reminderSummary(summaries.reminders)}
                href="/settings/reminders"
              />
              <NavRow
                testID="settings-row-security"
                title="Security"
                summary={securitySummary(security, twoFactor)}
                href="/settings/security"
              />
              <NavRow
                testID="settings-row-data"
                title="Data and privacy"
                summary="Delete a note, or delete your account."
                href="/settings/data"
                divider={isAdmin}
              />
              {/* ONLY FOR THE GYAN TEAM, and hiding it is a courtesy rather than the lock: every
                  door the admin screen knocks on checks profiles.is_admin in the database and
                  refuses. Somebody who types the address gets a screen that loads nothing, which
                  tests/33-access-codes.spec.ts proves by doing exactly that. */}
              {isAdmin ? (
                <NavRow
                  testID="settings-row-admin"
                  title="Admin"
                  summary="Access codes, the waitlist, and who is on a free plan."
                  href="/settings/admin"
                  divider={false}
                />
              ) : null}
            </View>
          </Section>
        </>
      )}

      <View style={{ height: Spacing.six }} />
    </Screen>
  );
}

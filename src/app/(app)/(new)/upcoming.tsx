import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { Skeleton } from '@/components/ui/skeleton';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  attendeeSentence,
  chooseMeeting,
  isOn,
  isWaiting,
  listUpcoming,
  MESSAGES,
  PROVIDER_LABEL,
  rowSentence,
  whenSentence,
  type CalendarConnection,
  type UpcomingMeeting,
} from '@/lib/calendar';
import { listPlatforms, platformByKey, type MeetingPlatform } from '@/lib/meeting-bot';

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready' };

/**
 * Upcoming meetings: what is coming, and which ones Gyan will join.
 *
 * ONE DECISION PER ROW, and the row is built around it. Each meeting shows when it is, which
 * platform, how many people, and one switch. Everything else a calendar knows -- the description,
 * the location, the organiser's photograph -- is left out, because none of it helps anybody answer
 * the only question this screen asks.
 *
 * THE DEFAULT IS OFF, every time, for every meeting. A row that is on is on because somebody
 * turned it on or because a rule they confirmed covers it, and the row says which.
 *
 * The line about everybody seeing the notetaker sits at the top and stays there. It is not a
 * warning that can be dismissed: it is the single most important fact about what pressing one of
 * these switches does to other people, and it belongs where it is read every time.
 *
 * NOTHING ON THIS SCREEN IS STORED. The titles and the people are read live each time and
 * forgotten; only the on and off choices are kept (docs/decisions.md 2026-12-03).
 */
export default function UpcomingScreen() {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [connection, setConnection] = useState<CalendarConnection>();
  const [meetings, setMeetings] = useState<UpcomingMeeting[]>([]);
  // The platform rows, only so each meeting can be named with the platform's own label.
  const [platforms, setPlatforms] = useState<MeetingPlatform[]>([]);
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [said, setSaid] = useState<string>();

  /**
   * Read the list.
   *
   * It does NOT set the loading state itself. The screen already starts there, so on the way in
   * that would be a second render for nothing -- and React's own lint rule refuses a setState
   * that runs synchronously inside an effect. Try again sets it, because there the flash is the
   * point: it is how somebody knows the button did something.
   */
  const refresh = useCallback(async () => {
    try {
      const [{ connection: mine, meetings: rows }, found] = await Promise.all([
        listUpcoming(),
        listPlatforms(),
      ]);
      setConnection(mine);
      setMeetings(rows);
      setPlatforms(found);
      setLoad({ state: 'ready' });
    } catch (e) {
      setLoad({ state: 'error', message: (e as Error).message || MESSAGES.readProblem });
    }
  }, []);

  // Read again every time the person comes back, so turning a meeting on from here and then
  // changing a rule on Integrations does not leave a stale list behind. The same hook, for the
  // same reason, as src/app/(app)/settings/index.tsx.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  async function toggle(meeting: UpcomingMeeting, on: boolean) {
    setBusy(meeting.id);
    setProblem(undefined);
    setSaid(undefined);

    // Moved straight away, and put back if the server says no. A switch that waits for a round
    // trip before it moves feels broken.
    const before = meetings;
    setMeetings((rows) =>
      rows.map((r) => (r.id === meeting.id ? { ...r, scheduled: on, chosen: on ? 'on' : 'off' } : r)),
    );

    const result = await chooseMeeting(meeting.id, on);
    setBusy(undefined);

    if (!result.ok) {
      // Put the row back, EXCEPT for what the database kept. A booking Gyan could not make yet
      // is still saved and the next sync will make it, so the switch has to stay on -- showing
      // Off there would be the screen telling somebody a meeting is not going to be recorded
      // when it is. Only the server knows which kind of refusal this was, so it says.
      setMeetings(
        before.map((r) =>
          r.id === meeting.id && result.chosen !== null ? { ...r, chosen: result.chosen } : r,
        ),
      );
      setProblem(result.message);
      return;
    }
    setMeetings((rows) =>
      rows.map((r) =>
        r.id === meeting.id
          ? { ...r, scheduled: result.scheduled, noteId: result.noteId, chosen: on ? 'on' : 'off' }
          : r,
      ),
    );
    setSaid(on ? MESSAGES.booked : MESSAGES.cancelled);
  }

  const disconnected = connection && connection.status !== 'connected';
  // THE SWITCH. A calendar connected before it was turned off must not be offered a list of
  // switches that would all refuse. Nothing is scheduled either way -- the database sees to that
  // -- but a screen that looks like it is working is the worse of the two failures.
  const switchedOff = connection && !connection.botEnabled;

  return (
    <Screen testID="upcoming-screen">
      <BackLink label="New note" href="/new-note" helpId="upcoming" />
      <Heading level={1}>Upcoming meetings</Heading>

      {/* The one fact that matters to everybody who is not holding this phone. It is first, it
          is not dismissible, and it does not move. */}
      <GlassPanel strong accessibilityLabel="What people in the meeting will see">
        <Body>{MESSAGES.visibleToEveryone}</Body>
      </GlassPanel>

      {load.state === 'loading' ? (
        <GlassPanel accessibilityLabel="Loading your meetings">
          <Skeleton width="60%" height={18} />
          <Skeleton width="40%" />
          <Skeleton width="70%" height={18} />
          <Skeleton width="45%" />
        </GlassPanel>
      ) : null}

      {load.state === 'error' ? (
        <GlassPanel>
          <Heading level={3}>Gyan could not read your calendar</Heading>
          <Body>{load.message}</Body>
          <View style={{ alignSelf: 'flex-start' }}>
            <Button
              testID="upcoming-retry"
              label="Try again"
              variant="secondary"
              onPress={() => {
                setLoad({ state: 'loading' });
                void refresh();
              }}
            />
          </View>
        </GlassPanel>
      ) : null}

      {load.state === 'ready' && !connection ? (
        <GlassPanel testID="upcoming-no-calendar">
          <Heading level={3}>{MESSAGES.none}</Heading>
          <Body>Connect Google Calendar or Outlook, and your meetings will appear here.</Body>
          <View style={{ alignSelf: 'flex-start' }}>
            <Link href="/settings/integrations" asChild>
              <Button testID="upcoming-connect" label="Connect a calendar" />
            </Link>
          </View>
        </GlassPanel>
      ) : null}

      {load.state === 'ready' && switchedOff ? (
        <GlassPanel testID="upcoming-switched-off">
          <Heading level={3}>{MESSAGES.notEnabled}</Heading>
          <Body>{MESSAGES.notEnabledWhy}</Body>
        </GlassPanel>
      ) : null}

      {load.state === 'ready' && !switchedOff && disconnected ? (
        <GlassPanel testID="upcoming-disconnected">
          <Heading level={3}>
            {PROVIDER_LABEL[connection.provider]} has disconnected
          </Heading>
          <Body>{MESSAGES.disconnected}</Body>
          <View style={{ alignSelf: 'flex-start' }}>
            <Link href="/settings/integrations" asChild>
              <Button testID="upcoming-reconnect" label="Go to Integrations" variant="secondary" />
            </Link>
          </View>
        </GlassPanel>
      ) : null}

      {load.state === 'ready' && connection && !switchedOff && !disconnected && meetings.length === 0 ? (
        <GlassPanel testID="upcoming-empty">
          <Heading level={3}>{MESSAGES.empty}</Heading>
          <Body>{MESSAGES.emptyWhy}</Body>
        </GlassPanel>
      ) : null}

      {problem ? (
        <Body small color="danger" accessibilityRole="alert">
          {problem}
        </Body>
      ) : null}
      {said && !problem ? (
        <Body small color="success" accessibilityLiveRegion="polite">
          {said}
        </Body>
      ) : null}

      {load.state === 'ready' && connection && !switchedOff && !disconnected && meetings.length > 0 ? (
        <View style={{ gap: Spacing.two }}>
          {meetings.map((meeting) => (
            <MeetingRow
              key={meeting.id}
              meeting={meeting}
              platforms={platforms}
              connectedEmail={connection.connectedEmail}
              busy={busy === meeting.id}
              disabled={!!busy && busy !== meeting.id}
              onToggle={(on) => void toggle(meeting, on)}
            />
          ))}
        </View>
      ) : null}

      <View style={{ height: Spacing.six }} />
    </Screen>
  );
}

/**
 * One meeting, and the one decision about it.
 *
 * The time leads, not the title. A person scanning this list is looking for a particular meeting
 * and they find it by when it is -- "the Thursday one" -- long before they read a title. The title
 * is second and the largest thing on the row; the people and the platform are the quiet line
 * under it.
 *
 * A booked meeting gets a left edge in the record colour. That is the only use of colour as a
 * signal on the row, and it is never the ONLY signal: the switch says On, and the sentence under
 * the row says a notetaker is booked.
 */
function MeetingRow({
  meeting,
  platforms,
  connectedEmail,
  busy,
  disabled,
  onToggle,
}: {
  meeting: UpcomingMeeting;
  platforms: MeetingPlatform[];
  connectedEmail: string;
  busy: boolean;
  disabled: boolean;
  onToggle: (on: boolean) => void;
}) {
  // The platform's own label out of the table. Falls back to the stored key, so a row the
  // founder has since deleted shows something rather than nothing.
  const platform = meeting.platform
    ? (platformByKey(meeting.platform, platforms)?.label ?? meeting.platform)
    : null;
  // The bot has already set off, so the switch is no longer the right thing to offer: cancelling
  // one that is in the call is a different act, and the note is where that is done.
  const underWay =
    meeting.phase === 'waiting' || meeting.phase === 'recording' || meeting.phase === 'processing';
  // Turned on, and Gyan has not managed to book it. The switch says what was asked for; the
  // sentence and the button say what actually happened.
  const waiting = isWaiting(meeting);

  return (
    <View
      testID={`upcoming-row-${meeting.id}`}
      style={{
        borderRadius: Radius.panel,
        borderWidth: 1,
        borderColor: Colors.glassBorder,
        borderLeftWidth: meeting.scheduled ? 3 : 1,
        borderLeftColor: meeting.scheduled ? Colors.record : Colors.glassBorder,
        backgroundColor: Colors.glass,
        padding: Spacing.three,
        gap: Spacing.two,
      }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 200, gap: Spacing.half }}>
          <Body small color="textSecondary">
            {whenSentence(meeting.startsAt)}
          </Body>
          <Body weight="semibold">{meeting.title}</Body>
          <Body small color="textSecondary">
            {[platform, attendeeSentence(meeting, connectedEmail), meeting.mine ? 'You set it up' : null]
              .filter((part): part is string => !!part)
              .join(' · ')}
          </Body>
        </View>

        {underWay ? (
          <View style={{ alignItems: 'flex-end', gap: Spacing.one }}>
            <Body small color="textSecondary">
              Under way
            </Body>
            {meeting.noteId ? (
              <Link href={`/note/${meeting.noteId}`} asChild>
                <Button testID={`upcoming-open-${meeting.id}`} label="Open the note" variant="secondary" />
              </Link>
            ) : null}
          </View>
        ) : (
          <RecordSwitch
            testID={`upcoming-toggle-${meeting.id}`}
            on={isOn(meeting)}
            busy={busy}
            disabled={disabled}
            onPress={() => onToggle(!isOn(meeting))}
          />
        )}
      </View>

      <Body small color={meeting.scheduled || waiting ? 'text' : 'textSecondary'}>
        {rowSentence(meeting)}
      </Body>

      {meeting.scheduled && !underWay ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <Button
            testID={`upcoming-cancel-${meeting.id}`}
            label="Cancel the notetaker"
            variant="secondary"
            loading={busy}
            disabled={disabled}
            onPress={() => onToggle(false)}
          />
        </View>
      ) : null}

      {/* Gyan tries again by itself when the calendar next changes, which could be days. This is
          the button for somebody who has just freed up some hours and does not want to wait for
          a calendar they are not going to touch. It asks for the same thing again. */}
      {waiting && !underWay ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <Button
            testID={`upcoming-retry-${meeting.id}`}
            label={MESSAGES.tryNow}
            variant="secondary"
            loading={busy}
            disabled={disabled}
            onPress={() => onToggle(true)}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Record this meeting: on or off.
 *
 * Built by hand rather than with a native switch, for the reason ToggleRow gives: it has to look
 * and behave the same on the web and on a phone. The word On or Off is always next to it, so
 * colour is never the only way to tell which way it is set.
 */
function RecordSwitch({
  testID,
  on,
  busy,
  disabled,
  onPress,
}: {
  testID: string;
  on: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled: off }}
      // Phones read accessibilityState; the web reads aria-checked. Screen readers need both,
      // and React Native Web does not turn one into the other -- the same note ToggleRow carries.
      aria-checked={on}
      accessibilityLabel="Record this meeting"
      disabled={off}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        minHeight: 44,
        paddingLeft: Spacing.two,
        justifyContent: 'flex-end',
        opacity: off ? 0.5 : 1,
      }}>
      {/* ON OR OFF STAYS. "Record" over it does not.
          "Record" was the redundant half: the row has one switch, the screen is called Upcoming
          meetings, the sentence under it begins "Not recording", and a screen reader is told
          "Record this meeting" either way. Nobody was asking what the switch was for.
          ON AND OFF ARE NOT REDUNDANT, and tests/18-calendar.spec.ts is why -- "every switch
          says On or Off in words, so colour is never the only signal". Taking both words off
          was tried on 2026-12-14 and that test caught it within the hour, which is exactly
          what it is for. The sentence underneath does state what will happen, but a switch
          whose own state can only be read as a colour fails anybody who cannot see the colour,
          and rescuing it is not the sentence's job.
          Dropping the one word was also all the width that was wanted: with "Record" stacked
          above it, the switch did not fit on the line beside the title on a 390 point phone, so
          it wrapped underneath and stopped looking like the thing the row is for. */}
      <Body small weight="semibold">
        {on ? 'On' : 'Off'}
      </Body>
      <View
        style={{
          width: 48,
          height: 28,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: on ? Colors.record : Colors.glassBorder,
          backgroundColor: on ? Colors.record : 'transparent',
          justifyContent: 'center',
          paddingHorizontal: 2,
        }}>
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 999,
            backgroundColor: on ? Colors.text : Colors.textSecondary,
            alignSelf: on ? 'flex-end' : 'flex-start',
          }}
        />
      </View>
    </Pressable>
  );
}

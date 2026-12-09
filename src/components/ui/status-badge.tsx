import { View } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/theme';

import { Body } from './body';

/**
 * Every state a note can be in, in the order it goes through them.
 *
 * The first three are a meeting bot's own part, added in prompt 14: it asks to be let into the
 * call, it waits for somebody to admit it, and then it records. Once the recording is in Gyan's
 * own storage the note becomes Queued -- which is exactly where an upload starts -- and from there
 * on a bot note is indistinguishable from any other note.
 *
 * "In waiting room" is three words rather than one because it is the one state where the person
 * has something to DO: go and let the bot in.
 *
 * "In the call" is the one after it, added 2026-12-09: the bot is inside the meeting but has not
 * started recording. It reads as nothing to do, which is exactly right -- and it exists because
 * without it a bot sitting in a real call was still being called "In waiting room", under a
 * heading asking somebody to go and admit it.
 *
 * "Getting the recording" is the stretch after a call has ended, while the bot service puts the
 * audio together and hands it over. It was shown as "Recording" until 2026-11-30, which told
 * somebody their finished call was still being recorded.
 *
 * "Scheduled" comes first because it happens first, and is the only one that can sit still for
 * days: a meeting in the calendar that has been turned on but has not started. Added 2026-12-04,
 * when a booking made on Thursday for Monday was showing as "Joining" the whole weekend, with
 * Home asking it for news every few seconds. Nothing is happening yet, and the word now says so.
 */
export const STATUSES = [
  'Scheduled',
  'Uploading',
  'Joining',
  'In waiting room',
  'In the call',
  'Recording',
  'Getting the recording',
  'Queued',
  'Transcribing',
  'Summarizing',
  'Ready',
  'Failed',
] as const;
export type Status = (typeof STATUSES)[number];

const look: Record<Status, { fill: string; border: string; text: 'text' | 'link' | 'success' | 'danger' }> = {
  // Nothing is happening yet, so it gets the quiet body colour rather than the blue the working
  // states use. No new colour is invented, so nothing new has to be checked for contrast.
  Scheduled: { fill: Colors.glass, border: Colors.glassBorder, text: 'text' },
  Uploading: { fill: Colors.glass, border: Colors.glassBorder, text: 'link' },
  // A bot's three states reuse the quiet glass look the other working states already have, so
  // nothing new is invented and no new colour has to be checked for contrast.
  Joining: { fill: Colors.glass, border: Colors.glassBorder, text: 'link' },
  'In waiting room': { fill: Colors.glass, border: Colors.glassBorder, text: 'link' },
  'In the call': { fill: Colors.glass, border: Colors.glassBorder, text: 'link' },
  Recording: { fill: Colors.glass, border: Colors.glassBorder, text: 'link' },
  'Getting the recording': { fill: Colors.glass, border: Colors.glassBorder, text: 'link' },
  Queued: { fill: Colors.glass, border: Colors.glassBorder, text: 'text' },
  Transcribing: { fill: Colors.glass, border: Colors.glassBorder, text: 'link' },
  Summarizing: { fill: Colors.glass, border: Colors.glassBorder, text: 'link' },
  Ready: { fill: Colors.successFill, border: Colors.successFill, text: 'success' },
  Failed: { fill: Colors.dangerFill, border: Colors.dangerBorder, text: 'danger' },
};

/**
 * The states where Gyan is still doing something, so the screen keeps asking for news.
 *
 * This list existed as three separate copies -- Home's poll, the note page's poll and the blue
 * strip on a note row -- which was fine while it held four words and became a trap the moment
 * prompt 14 added three more. One copy means a fix reaches every one of them at once, which is
 * the same argument _shared/guard.ts makes about the server's checks.
 *
 * 'Scheduled' is LEFT OUT ON PURPOSE, and it is the only word in STATUSES that is. A booking for
 * next Monday is not work in progress; adding it here would have Home asking the server for news
 * about it, every few seconds, all weekend.
 */
export const WORKING_STATUSES: readonly Status[] = [
  'Uploading',
  'Joining',
  'In waiting room',
  'In the call',
  'Recording',
  'Getting the recording',
  'Queued',
  'Transcribing',
  'Summarizing',
];

/** True while a note is still being made, so a screen should keep asking for news. */
export function isWorking(status: Status): boolean {
  return WORKING_STATUSES.includes(status);
}

/**
 * The states a meeting bot is in before its recording is Gyan's own. In these, and only these, the
 * person can still stop the bot.
 */
export const BOT_LIVE_STATUSES: readonly Status[] = [
  'Joining',
  'In waiting room',
  'In the call',
  'Recording',
];

/** A small pill that says where a note is in its journey. Always shows the word, not just a color. */
export function StatusBadge({ status, testID }: { status: Status; testID?: string }) {
  const v = look[status];
  return (
    <View
      testID={testID}
      accessibilityLabel={`Status: ${status}`}
      style={{
        alignSelf: 'flex-start',
        borderRadius: Radius.pill,
        borderWidth: 1,
        borderColor: v.border,
        backgroundColor: v.fill,
        paddingVertical: Spacing.one,
        paddingHorizontal: Spacing.three,
      }}>
      <Body small color={v.text} weight="semibold">
        {status}
      </Body>
    </View>
  );
}

/**
 * Tested or Beta, beside a platform's name (prompt 15.5).
 *
 * WHAT IT IS FOR. Gyan can send a bot to five kinds of call, and the founder has held a real
 * meeting on two of them. Saying so is the difference between a feature and a claim: somebody
 * about to put a notetaker into a client call deserves to know whether anybody has ever watched
 * it work on that platform.
 *
 * THE SAME PILL AS A NOTE'S STATUS, deliberately. Tested borrows the Ready look, because it means
 * the same kind of thing. Beta takes the quiet glass look rather than a warning colour: it is not
 * an error, and a yellow badge next to a button somebody is about to press reads as "do not press
 * this", which is not what it says.
 */
export function MaturityBadge({
  maturity,
  testID,
}: {
  maturity: 'tested' | 'beta';
  testID?: string;
}) {
  const tested = maturity === 'tested';
  const word = tested ? 'Tested' : 'Beta';
  return (
    <View
      testID={testID}
      accessibilityLabel={
        tested
          ? 'Tested: Gyan has joined a real call on this one'
          : 'Beta: nobody has tested Gyan against a real call on this one yet'
      }
      style={{
        alignSelf: 'flex-start',
        borderRadius: Radius.pill,
        borderWidth: 1,
        borderColor: tested ? Colors.successFill : Colors.glassBorder,
        backgroundColor: tested ? Colors.successFill : Colors.glass,
        paddingVertical: Spacing.one,
        paddingHorizontal: Spacing.three,
      }}>
      <Body small color={tested ? 'success' : 'textSecondary'} weight="semibold">
        {word}
      </Body>
    </View>
  );
}

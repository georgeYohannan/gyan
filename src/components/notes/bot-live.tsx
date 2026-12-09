import { useWindowDimensions, View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Colors, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import { type BotState, type MeetingPlatform } from '@/lib/meeting-bot';

/**
 * What a meeting bot is doing right now, on the note it is making.
 *
 * It is only drawn while the bot is still in the call. Once the recording is Gyan's own the note
 * is an ordinary note and this would be saying something that had stopped being true.
 *
 * TWO DESIGN DECISIONS WORTH THE COMMENT:
 *
 * The burnt orange edge appears where the person has something to do, which the edge means
 * everywhere else in Gyan (a note row uses it for "still to do"). That is the waiting room
 * always, and the moment after the bot gets in ONLY on a platform that asks the host something
 * then -- Zoom, which wants recording allowed and gives them about a minute to say so. While the
 * bot is joining, or already recording, there is nothing to do and there is no edge.
 *
 * FOUR PHASES, NOT THREE, since 2026-12-09. "In the call, not recording yet" used to be folded
 * into "asking to be let in", so a bot that was visibly sitting in a GoTo meeting was described
 * as stuck outside it, under a heading asking the founder to let it in. The two states ask
 * opposite things of the person, which is why one word cannot carry both.
 *
 * Stop recording is a QUIET button, not a loud one. Ending somebody's recording halfway through a
 * meeting is not the thing you usually want, and a glowing button invites exactly the mis-tap that
 * cannot be undone. A disabled button of any variant already takes this surface, so a quiet
 * secondary here is the house look for "available, not encouraged".
 */
export function BotLive({
  bot,
  platform,
  stopping,
  message,
  onStop,
}: {
  bot: BotState;
  /**
   * The platform's own row, for its name and its admitting advice. Null when the row has gone --
   * the founder deleted or renamed it -- and the panel then says the true, duller thing rather
   * than printing a key nobody has seen before.
   */
  platform: MeetingPlatform | null;
  stopping: boolean;
  /** What happened after Stop recording was pressed, in plain words. */
  message?: { text: string; bad: boolean };
  onStop: () => void;
}) {
  const { width } = useWindowDimensions();
  // A button is full width on a phone and the width of its words on a page, which is the rule
  // the redesign set on Home (docs/decisions.md, 2026-11-24) and which a new button breaks every
  // time it is added without thinking. Found by looking at the screenshot, twice in one round.
  const wide = width >= WideBreakpoint;

  if (
    bot.phase !== 'joining' &&
    bot.phase !== 'waiting' &&
    bot.phase !== 'joined' &&
    bot.phase !== 'recording'
  ) {
    return null;
  }

  // "your Google Meet call", or just "your call" when the row is gone.
  const named = platform ? `your ${platform.label} call` : 'your call';
  // What the person does about the bot being outside, and what they do about it being inside.
  // Both come out of meeting_platforms, so a platform's own wording is the founder's to change.
  const admitAdvice = platform?.admitAdvice ?? 'Somebody already in the call has to let Gyan in.';
  const recordAdvice = platform?.recordAdvice ?? null;

  // Only two of the four phases ask anything of the person: the waiting room always, and the
  // moment after getting in only where that platform has said there is something to answer.
  const needsYou = bot.phase === 'waiting' || (bot.phase === 'joined' && recordAdvice !== null);

  const heading =
    bot.phase === 'waiting'
      ? `Let ${bot.botName} in`
      : bot.phase === 'joined'
        ? `${bot.botName} is in the call`
        : bot.phase === 'recording'
          ? `${bot.botName} is recording`
          : `${bot.botName} is asking to join`;

  const detail =
    bot.phase === 'waiting'
      ? admitAdvice
      : bot.phase === 'joined'
        ? (recordAdvice ?? `It is in ${named} and about to start recording.`)
        : bot.phase === 'recording'
          ? `Recording ${named}. Gyan writes the notes when the call ends.`
          : `Asking to join ${named}.`;

  return (
    <View
      testID="note-bot-live"
      style={{
        flexDirection: 'row',
        gap: Spacing.three,
        borderRadius: Radius.panel,
        backgroundColor: Colors.glass,
        borderWidth: 1,
        borderColor: Colors.glassBorder,
        padding: Spacing.three,
      }}>
      {/* The edge, in the gutter beside the words, exactly as a note row draws it. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          width: 3,
          borderRadius: Radius.pill,
          backgroundColor: needsYou ? Colors.record : 'transparent',
        }}
      />
      <View style={{ flex: 1, gap: Spacing.three }}>
        <View style={{ gap: Spacing.two }}>
          <Body weight="semibold">{heading}</Body>
          <Body small color="textSecondary">
            {detail}
          </Body>
        </View>

        {bot.canStop ? (
          <View style={wide ? { alignSelf: 'flex-start' } : undefined}>
            <Button
              testID="note-bot-stop"
              label="Stop recording"
              variant="secondary"
              loading={stopping}
              disabled={stopping}
              onPress={onStop}
            />
          </View>
        ) : null}

        {message ? (
          <Body
            small
            color={message.bad ? 'danger' : 'textSecondary'}
            accessibilityRole={message.bad ? 'alert' : undefined}>
            {message.text}
          </Body>
        ) : null}
      </View>
    </View>
  );
}

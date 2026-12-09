import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { ChoiceCard } from '@/components/notes/choice-card';
import { Body } from '@/components/ui/body';
import { Heading } from '@/components/ui/heading';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  TRY_INSTEAD,
  WAYS_ON,
  WAYS_ON_LINE,
  WAYS_ON_TITLE,
  type FailureCode,
} from '@/content/bot-failures';
import { canRecordMeeting } from '@/lib/browser-capture';

/**
 * THE WAYS ON, under something that did not work.
 *
 * Shown wherever a bot failed or was refused: on the note itself, and on the Meeting link screen
 * under a refusal. The same three choices in the same order in both places, so nobody has to learn
 * a new screen at the moment something has gone wrong (prompt 15.5).
 *
 * WHY IT IS NOT A LIST OF LINKS. These are the same cards the New note screen uses for the same
 * four things, and they are the cards because each one needs a sentence: "upload a recording"
 * means nothing until somebody realises the platform already made them one.
 *
 * THE THIRD CARD IS LEFT OUT WHERE IT COULD NOT WORK. Recording the call yourself happens in the
 * browser and needs Chrome or Edge on a computer. Showing it dimmed in the middle of an apology
 * would be offering something and taking it away in the same breath, so on a phone and in Safari
 * there are two cards rather than three.
 */
export function WaysOn({
  code,
  testID = 'ways-on',
}: {
  /** Why the bot failed, when it is known. Adds one line about what to do differently. */
  code?: FailureCode | null;
  testID?: string;
}) {
  const router = useRouter();
  const advice = code ? TRY_INSTEAD[code] : '';
  const choices = WAYS_ON.filter((way) => way.needs !== 'recording' || canRecordMeeting);

  return (
    <View
      testID={testID}
      style={{
        gap: Spacing.three,
        borderRadius: Radius.panel,
        backgroundColor: Colors.glass,
        borderWidth: 1,
        borderColor: Colors.glassBorder,
        padding: Spacing.three,
      }}>
      <View style={{ gap: Spacing.two }}>
        {/* The heading and the ? on one line, the way every other section in Gyan carries its
            help. What each failure means, and what each of the three choices is for, is longer
            than belongs on a panel somebody is reading at a bad moment. */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: Spacing.two,
          }}>
          <View style={{ flex: 1 }}>
            <Heading level={3}>{WAYS_ON_TITLE}</Heading>
          </View>
          <HelpButton helpId="botFailed" />
        </View>
        <Body small color="textSecondary">
          {WAYS_ON_LINE}
        </Body>
        {/* Only when there is honestly something to try differently. Several reasons have
            nothing: a meeting that ended early is over, and advice would be noise. */}
        {advice !== '' ? (
          <Body small color="textSecondary" testID={`${testID}-advice`}>
            {advice}
          </Body>
        ) : null}
      </View>
      <View style={{ gap: Spacing.two }}>
        {choices.map((way) => (
          <ChoiceCard
            key={way.testID}
            testID={way.testID}
            title={way.title}
            description={way.description}
            onPress={() => router.push(way.href as never)}
          />
        ))}
      </View>
    </View>
  );
}

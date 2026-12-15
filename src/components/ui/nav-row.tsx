import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Pressable } from '@/components/ui/pressable';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';

type NavRowProps = {
  /** Where this row goes. Leads the row, because this is a door, not a setting. */
  title: string;
  /** What is set in there right now, in a few words, so you can often skip going in. */
  summary: string;
  /** Where the row goes. Leave off and pass `onPress` for a row that DOES something instead. */
  href?: string;
  /**
   * Makes this row an action rather than a door.
   *
   * Log out is the reason this exists. It belongs with the other account rows, where people
   * look for it, but it is not a place you can go -- so a row carrying it must not say "link"
   * to a screen reader and must not draw the chevron, which promises a screen that is coming.
   */
  onPress?: () => void;
  /** A stable name for tests, so a visual change does not break them. */
  testID?: string;
  /** Draw the hairline under this row. Off on the last row of a group. */
  divider?: boolean;
  /** Shown while the row's action is still running. */
  busy?: boolean;
};

/**
 * One row of the Settings list: where it goes, and what is set in there.
 *
 * The name leads here, unlike a SettingRow, because this row is a way through to somewhere
 * rather than the setting itself. The quiet line underneath is what saves a trip: somebody
 * checking who gets recap emails can often read the answer without opening anything.
 */
export function NavRow({ title, summary, href, onPress, testID, divider = true, busy }: NavRowProps) {
  const router = useRouter();
  const isLink = href !== undefined;
  return (
    <View>
      <Pressable
        testID={testID}
        accessibilityRole={isLink ? 'link' : 'button'}
        accessibilityLabel={`${title}. ${summary}`}
        accessibilityState={{ disabled: !!busy }}
        disabled={busy}
        onPress={() => (isLink ? router.push(href as never) : onPress?.())}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.three,
          minHeight: MinTouchTarget,
          paddingVertical: Spacing.three,
          paddingHorizontal: Spacing.three,
          borderRadius: Radius.panel,
          backgroundColor: pressed ? Colors.backgroundSelected : 'transparent',
        })}>
        <View style={{ flex: 1, gap: Spacing.half }}>
          {/* A ROW THAT DOES SOMETHING IS COLOURED LIKE A CONTROL, and a row that goes
              somewhere is not. The founder's words, on 2026-12-15, were that there was "no
              sign out on the phone applications" -- and there always has been one, four rows
              down Settings. It simply did not look like anything. Every other row on that
              screen carries a `›`, and this one deliberately does not, because a chevron
              promises a screen that is coming and logging out is not a screen. What was left
              was ordinary white text over a grey line reading "Signed in as sam@..." -- which
              is exactly the shape of a row that is telling you a FACT. Link blue is how Gyan
              colours a control made of words everywhere else (`TextButton`, every link), so
              it says "you can press this" without promising somewhere to go. */}
          <Body color={isLink ? 'text' : 'link'}>{title}</Body>
          <Body small color="textSecondary">
            {summary}
          </Body>
        </View>
        {/* The chevron promises a screen on the other side, so an action does not get one. */}
        {isLink ? <Body color="textSecondary">{'›'}</Body> : null}
      </Pressable>
      {/* The line sits between two rows, so it stops before the edge of the press area: it
          separates the rows rather than drawing a box round each one. */}
      {divider ? (
        <View style={{ height: 1, marginHorizontal: Spacing.three, backgroundColor: Colors.glassBorder }} />
      ) : null}
    </View>
  );
}

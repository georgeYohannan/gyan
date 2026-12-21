import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { Colors, MinTouchTarget, Spacing } from '@/constants/theme';
import { countActionItems, type ActionCounts } from '@/lib/action-items';

/**
 * The way into the action item hub, at the top of Home.
 *
 * IT IS QUIET UNLESS SOMETHING IS OVERDUE, which is the whole design. Home's own rule since
 * prompt 13 is that "a note only stands out when it wants something from you", and a card that
 * shouted a number every single time you opened the app would be the first thing anybody learned
 * to look past. So with nothing overdue it is one line and no colour; with something overdue it
 * gains a second line in the warning colour, and that is the only difference.
 *
 * IT DRAWS NOTHING AT ALL WHEN THERE IS NOTHING TO DO. An empty card saying "0 things to do" is
 * worse than no card: it takes the space where the notes go in order to say that a feature
 * exists. Somebody with no to-dos finds the hub the first time a meeting produces one.
 */
export function ToDoCard() {
  const router = useRouter();
  const [counts, setCounts] = useState<ActionCounts | undefined>();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      countActionItems()
        .then((next) => {
          if (alive) setCounts(next);
        })
        // A card is not worth an error message on Home. If the count cannot be read, the card is
        // simply not drawn, and nothing else on the screen is affected.
        .catch(() => {
          if (alive) setCounts(undefined);
        });
      return () => {
        alive = false;
      };
    }, []),
  );

  if (!counts || counts.open === 0) return null;

  const things = counts.open === 1 ? '1 thing to do' : `${counts.open} things to do`;
  const overdue =
    counts.overdue === 0
      ? ''
      : counts.overdue === 1
        ? '1 overdue'
        : `${counts.overdue} overdue`;

  return (
    <Pressable
      testID="home-to-do-card"
      accessibilityRole="link"
      accessibilityLabel={overdue ? `${things}, ${overdue}. Open your action items.` : `${things}. Open your action items.`}
      onPress={() => router.push('/action-items')}>
      {({ pressed }) => (
        <GlassPanel
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: Spacing.three,
            minHeight: MinTouchTarget,
            backgroundColor: pressed ? Colors.backgroundSelected : undefined,
          }}>
          <View style={{ flex: 1, gap: Spacing.half }}>
            <Heading level={3}>{things}</Heading>
            {overdue ? (
              <Body small color="danger">
                {overdue}
              </Body>
            ) : null}
          </View>
          {/* A chevron, because this one really does lead to a screen -- which is the promise
              `NavRow` makes with the same mark and deliberately withholds from Log out. */}
          <Body color="textSecondary" accessibilityElementsHidden>
            {'›'}
          </Body>
        </GlassPanel>
      )}
    </Pressable>
  );
}

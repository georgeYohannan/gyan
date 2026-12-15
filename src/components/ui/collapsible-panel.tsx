import { useState, type PropsWithChildren } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';

type CollapsiblePanelProps = PropsWithChildren<{
  /** The panel's heading, which is also the thing you press to open it. */
  title: string;
  /**
   * What is in there right now, in a few words, so a shut panel still answers a question.
   *
   * This is the whole reason folding a panel away is not just hiding it: "For ever", "12
   * notes" or "The whole summary" under the heading means somebody checking a setting gets
   * their answer without opening anything, the way `NavRow` already works on the Settings
   * list. A panel that folds away and says nothing has only made the screen shorter.
   */
  summary: string;
  /** Open to begin with. Off by default -- the point is a screen you can see the shape of. */
  openAtFirst?: boolean;
  /** A stable name for tests. */
  testID?: string;
}>;

/**
 * A panel whose heading opens and shuts it.
 *
 * WHAT THIS WAS BUILT FOR. Data and privacy is about seven phone screens tall: five settings,
 * a list of ten notes and an account deletion, one after another, with no way to see the shape
 * of it. Two things follow from that length, and both are faults rather than untidiness.
 * Nobody can tell what is on the screen without scrolling the whole of it -- and the end of
 * that scroll, where a thumb naturally arrives, is **Delete your account**, which cannot be
 * undone. The least a long screen can do is not put its one irreversible thing where you land.
 *
 * NOT ANIMATED, and that is deliberate rather than unfinished. A height animation on a panel
 * whose contents are a list of unknown length is the kind of motion that janks on a phone and
 * has to be unpicked for the reduce-motion setting. Opening is instant; the change of state is
 * carried by the arrow and by the thing appearing, which is what the reveal would have said.
 *
 * The state is in the component rather than passed in, because nothing outside it needs to
 * know. If something ever does -- remembering which panel somebody left open, say -- that is a
 * prop, not a reason to lift it now.
 */
export function CollapsiblePanel({ title, summary, openAtFirst, testID, children }: CollapsiblePanelProps) {
  const [open, setOpen] = useState(!!openAtFirst);

  return (
    <GlassPanel style={{ padding: 0, gap: 0 }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        // The name says what is in there as well as what it is called, exactly as NavRow does,
        // so a shut panel is as useful to listen to as it is to look at.
        accessibilityLabel={`${title}. ${summary}`}
        // Both halves. `accessibilityState` is what a phone reads and react-native-web ignores
        // it on a Pressable -- the trap `__tests__/accessibility-state-test.ts` exists for.
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => setOpen((was) => !was)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.three,
          minHeight: MinTouchTarget,
          padding: Spacing.three,
          borderRadius: Radius.panel,
          backgroundColor: pressed ? Colors.backgroundSelected : 'transparent',
        })}>
        <View style={{ flex: 1, gap: Spacing.half }}>
          <Heading level={3}>{title}</Heading>
          <Body small color="textSecondary">
            {summary}
          </Body>
        </View>
        {/* Down for shut, up for open: the arrow points at what pressing it will do. The
            chevron NavRow uses points right, and means "another screen", which this is not. */}
        <Body color="textSecondary">{open ? '⌃' : '⌄'}</Body>
      </Pressable>

      {open ? (
        <View style={{ gap: Spacing.two, paddingHorizontal: Spacing.three, paddingBottom: Spacing.three }}>
          {children}
        </View>
      ) : null}
    </GlassPanel>
  );
}

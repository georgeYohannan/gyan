import { useState } from 'react';
import { Text } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, FontFamily, MinTouchTarget, Radius } from '@/constants/theme';
import { getHelp } from '@/content/help';

import { HelpPanel } from './help-panel';

/**
 * A round "?" button. Tap it to open the help for the screen named by `helpId`.
 *
 * `label` IS THERE BECAUSE A SCREEN CAN CARRY MORE THAN ONE OF THESE. Most screens have exactly
 * one, in the header, and "Help" is the right thing for a screen reader to say. But a section or
 * a dialog can have its own, and then two buttons on one screen both announce themselves as
 * "Help" and a blind person cannot tell which is which. Added 2026-12-22, when adding the Slack
 * and Teams help button to Settings put a second one on the Integrations screen and
 * `tests/09-settings.spec.ts` stopped being able to say which button it meant -- the same
 * ambiguity, caught by a script rather than by a person.
 *
 * It defaults to "Help" rather than being derived from the entry's title on purpose: renaming
 * all forty of the page-level buttons is a change of its own, and the screens that still have
 * several identically-named help buttons are written down in `docs/security/audit-2.md`
 * instead of half-fixed here.
 */
export function HelpButton({ helpId, label = 'Help' }: { helpId: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const entry = getHelp(helpId);
  if (!entry) return null;

  return (
    <>
      <Pressable
        // Derived rather than passed in, so every help button in the app has a stable
        // name without a single caller having to remember to give it one.
        testID={`help-button-${helpId}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          width: MinTouchTarget,
          height: MinTouchTarget,
          borderRadius: Radius.pill,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: Colors.glassBorder,
          backgroundColor: pressed ? Colors.backgroundSelected : Colors.glass,
        })}>
        <Text style={{ color: Colors.heading, fontFamily: FontFamily.heading, fontSize: 20 }}>?</Text>
      </Pressable>
      <HelpPanel entry={entry} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

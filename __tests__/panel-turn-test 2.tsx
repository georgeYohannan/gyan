/**
 * Panels take turns, and the test is "how many were on screen at once".
 *
 * WHAT HAPPENED ON 2026-12-19. Both phones could not open anything from a note's More menu.
 * Tapping Written as left the screen looking normal and answering nothing -- "frozen", in the
 * founder's word. Every item in that menu does the same two things in one breath:
 *
 *     setMoreOpen(false);
 *     setTemplateOpen(true);
 *
 * Every panel in Gyan is a React Native `Modal`, which on a phone is a real window belonging to
 * the operating system, and each one stayed mounted for the length of its exit (0.32s) so it
 * could slide away. So for a third of a second there were TWO windows, one going and one
 * coming, and iOS will not put up the second while the first is still coming down.
 *
 * WHY EVERY TEST PASSED THROUGH IT. On the web a `Modal` is a `<div>`. Nothing is presented and
 * nothing can clash, so every browser script and all 3,114 unit tests were green while both
 * phones were stuck. **Jest runs this project as an iPhone**, which is the one thing that makes
 * this file possible: `usePanelTurn` really does take the phone's path here.
 *
 * So the thing asserted below is not "the panel opens" -- that was always true on the web. It is
 * **never two at once**, counted at every step of the handover.
 */
import { act, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Platform, Text } from 'react-native';

import { LanguagePicker } from '@/components/notes/language-picker';
import { ActionMenu } from '@/components/ui/action-menu';
import { SlidePanel } from '@/components/ui/slide-panel';
import { Body } from '@/components/ui/body';
import { forgetPanelTurns, panelsOnScreen, SETTLE_MS } from '@/hooks/use-panel-turn';

/** The exit every panel in Gyan uses, from the design tokens. */
const EXIT_MS = 320;

beforeEach(() => {
  forgetPanelTurns();
});

/**
 * How many panels are on screen -- which on a phone is how many operating-system windows are
 * up, the number this whole bug was about.
 *
 * Counted by the backdrop every panel in Gyan draws behind itself, whose testID always ends in
 * `-backdrop`. That is one thing all six of them agree on, hand-rolled or not.
 */
function windowsUp() {
  // `includeHiddenElements` because Reanimated does not really animate under Jest, so the
  // backdrop sits at the opacity it starts from -- 0 -- and the library treats anything at
  // opacity 0 as hidden from a screen reader and leaves it out of a query. It is on screen; it
  // is simply not yet visible. Here the question is whether the WINDOW is up, not whether it
  // has faded in.
  return screen.queryAllByTestId(/-backdrop$/, { includeHiddenElements: true }).length;
}

/** Two panels and a button that closes one and opens the other, the way every More menu does. */
function Handover({ onRender }: { onRender?: () => void }) {
  const [menu, setMenu] = useState(true);
  const [picker, setPicker] = useState(false);
  onRender?.();
  return (
    <>
      <Text
        testID="hand-over"
        onPress={() => {
          setMenu(false);
          setPicker(true);
        }}>
        hand over
      </Text>
      <ActionMenu visible={menu} onClose={() => setMenu(false)} title="More" testIDPrefix="more" items={[]} />
      <SlidePanel visible={picker} onClose={() => setPicker(false)} label="Write it up as" testIDPrefix="picker">
        <Body>Sales call</Body>
      </SlidePanel>
    </>
  );
}

describe('the phone is the one that cares', () => {
  test('Jest really is running as a phone, or none of this file means anything', () => {
    expect(Platform.OS).not.toBe('web');
  });
});

describe('handing over from a menu to the panel it opens', () => {
  test('the menu is up on its own to begin with', async () => {
    await act(async () => {
      render(<Handover />);
    });

    expect(windowsUp()).toBe(1);
    expect(screen.getByRole('header', { name: 'More' })).toBeTruthy();
  });

  test('THE BUG: there is never a moment with two windows up', async () => {
    await act(async () => {
      render(<Handover />);
    });

    await act(async () => {
      screen.getByTestId('hand-over').props.onPress();
    });
    // The instant after the press: the menu has gone at once rather than sliding away, so
    // nothing is up at all. This is the moment that used to hold two.
    expect(windowsUp()).toBe(0);
    expect(screen.queryByRole('header', { name: 'More' })).toBeNull();

    // And one beat later the panel that was asked for arrives, by itself.
    await act(async () => {
      await new Promise((done) => setTimeout(done, SETTLE_MS + 20));
    });
    expect(windowsUp()).toBe(1);
    expect(screen.getByText('Sales call')).toBeTruthy();
  });

  /**
   * The panel in the way does NOT get its slide-away. Waiting the full 0.32s for an animation
   * nobody is watching would read as the app hesitating; what somebody wants after tapping a
   * menu item is the menu gone and the next thing there.
   */
  test('the menu leaves at once, not over its usual third of a second', async () => {
    await act(async () => {
      render(<Handover />);
    });

    await act(async () => {
      screen.getByTestId('hand-over').props.onPress();
    });

    // Well before the exit it was promised, it is already gone.
    expect(EXIT_MS).toBeGreaterThan(SETTLE_MS * 2);
    expect(screen.queryByRole('header', { name: 'More' })).toBeNull();
  });

  test('nothing is left registered once the handover is done', async () => {
    await act(async () => {
      render(<Handover />);
    });
    await act(async () => {
      screen.getByTestId('hand-over').props.onPress();
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, SETTLE_MS + 20));
    });

    // One panel on screen, and one in the book. A count that drifts upward is a panel that can
    // never open again, because it would be waiting for something that is not there.
    expect(panelsOnScreen()).toBe(1);
  });
});

describe('closing a panel back to the page', () => {
  /**
   * The slide-away is not gone -- it is only skipped when something else is waiting. Closing a
   * panel with nothing behind it is the one time anybody is looking at that animation.
   */
  function OnePanel() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Text testID="shut" onPress={() => setOpen(false)}>
          shut
        </Text>
        <SlidePanel visible={open} onClose={() => setOpen(false)} label="Write it up as" testIDPrefix="picker">
          <Body>Sales call</Body>
        </SlidePanel>
      </>
    );
  }

  test('it stays on screen while it slides away, then goes', async () => {
    await act(async () => {
      render(<OnePanel />);
    });
    expect(windowsUp()).toBe(1);

    await act(async () => {
      screen.getByTestId('shut').props.onPress();
    });
    // Still there, mid-exit. This is what makes it slide rather than vanish.
    expect(windowsUp()).toBe(1);

    await act(async () => {
      await new Promise((done) => setTimeout(done, EXIT_MS + 40));
    });
    expect(windowsUp()).toBe(0);
    expect(panelsOnScreen()).toBe(0);
  });
});

describe('a panel opened from inside another panel', () => {
  /**
   * Help is reached from a button INSIDE a panel, and the panel underneath stays open. That is
   * two windows on purpose, and it must keep working: the rule is "nothing opens while
   * something is LEAVING", not "only one panel ever".
   */
  function NestedPanels() {
    const [outer] = useState(true);
    const [inner, setInner] = useState(false);
    return (
      <>
        <Text testID="open-inner" onPress={() => setInner(true)}>
          open inner
        </Text>
        <SlidePanel visible={outer} onClose={() => undefined} label="Write it up as" testIDPrefix="picker">
          <Body>Sales call</Body>
        </SlidePanel>
        <LanguagePicker
          title="Your language"
          hint="Pick one"
          selected="en"
          visible={inner}
          onPick={() => undefined}
          onClose={() => setInner(false)}
        />
      </>
    );
  }

  test('it opens straight away, because nothing is leaving', async () => {
    await act(async () => {
      render(<NestedPanels />);
    });
    expect(windowsUp()).toBe(1);

    await act(async () => {
      screen.getByTestId('open-inner').props.onPress();
    });

    expect(windowsUp()).toBe(2);
    expect(screen.getByText('Sales call')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Your language' })).toBeTruthy();
  });
});

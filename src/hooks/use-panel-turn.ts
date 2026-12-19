import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Panels take turns, because two of them at once is an empty screen that eats your taps.
 *
 * WHAT WENT WRONG ON 2026-12-19. Every item in a note's More menu does the same two things in
 * the same breath -- close the menu, open the next panel:
 *
 *     setMoreOpen(false);
 *     setTemplateOpen(true);
 *
 * Every panel in Gyan is a React Native `Modal`, and on a phone a `Modal` is a real window
 * belonging to the operating system, not a box drawn on the page. Each one also stays mounted
 * for the length of its exit (0.32s) so it can slide away rather than vanish. So for a third of
 * a second there were TWO operating-system windows, one going and one coming. iOS will not put
 * the second one up while the first is still coming down: nothing appeared, and the half-gone
 * window went on swallowing taps. The founder's word for it was "frozen", which is exactly
 * right.
 *
 * It was never about one button. Written as, Draft a follow-up, Export, Share a link, Language,
 * Translate and Send recap all do it, and so does the `...` on every row of Home.
 *
 * NO TEST COULD HAVE SEEN IT. On the web a `Modal` is a `<div>`; there is no window, nothing is
 * presented and nothing can clash, so every browser script and every Jest test passesed while
 * both phones were stuck. Same blindness as the export crash the day before, pointing at a
 * different thing.
 *
 * WHAT THIS DOES, AND WHY IT IS NOT A WAIT. A panel being asked to open does not queue behind
 * the one that is leaving -- it tells it to GO NOW, cutting its slide-away short, and then goes
 * up itself one short beat later. Tapping a menu item therefore reads as it should: the menu is
 * gone at once and the next panel arrives. The full 0.32s slide-away is still what you get when
 * you close a panel back to the page, which is the only time anybody is looking at it.
 *
 * This hook also owns the "stay on screen while sliding away" that all six panels had each
 * written out for themselves.
 */

/** A panel that is on screen right now, and can be asked to leave without its animation. */
type LivePanel = {
  /** Whether the screen still wants this panel. A panel that is NOT wanted is in the way. */
  isWanted: () => boolean;
  /** Unmount at once, skipping the slide-away. */
  leaveNow: () => void;
};

/**
 * Every panel currently on screen. Module-level: there is one screen, so there is one set.
 *
 * Membership rather than effect order is what makes this safe. A panel joins when it mounts, so
 * by the time any other panel's effect runs it is already findable -- which would not be true
 * if this depended on the order React happens to run two siblings' effects in.
 */
const live = new Set<LivePanel>();

/**
 * How long to leave between the panel in the way unmounting and the next one going up.
 *
 * React unmounting a `Modal` is not the same moment as iOS taking the window away -- the
 * dismissal finishes on a later turn of the run loop. Going up in the same frame would put us
 * back in the race this hook exists to end. One short beat, and short enough not to read as a
 * delay.
 */
export const SETTLE_MS = 50;

/** For tests: who is on screen, which nothing else can see. */
export function panelsOnScreen(): number {
  return live.size;
}

/** For tests: start from nothing, since this set outlives any one render. */
export function forgetPanelTurns() {
  live.clear();
}

/**
 * Whether this panel should be on screen at all -- which is not the same question as whether
 * the screen has asked for it.
 *
 * @param visible  what the screen wants.
 * @param exitMs   how long this panel takes to slide away. 0 when reduce motion is on.
 */
export function usePanelTurn(visible: boolean, exitMs: number): boolean {
  const [mounted, setMounted] = useState(false);

  const wanted = useRef(visible);
  const self = useRef<LivePanel>({ isWanted: () => wanted.current, leaveNow: () => undefined });

  /**
   * This answer is read by OTHER panels, so WHEN it is written is the whole point.
   *
   * A layout effect runs in the commit's layout phase, and React finishes that phase for every
   * component in the tree before it runs a single ordinary effect. So by the time any panel's
   * handover below starts asking who is in the way, every panel has already said whether it is
   * still wanted -- whichever order React happens to run two siblings in. Depending on that
   * order instead would make this quietly wrong the day somebody moves one panel above another
   * in a screen's JSX.
   */
  useLayoutEffect(() => {
    wanted.current = visible;
  }, [visible]);

  // On screen means findable.
  useEffect(() => {
    if (!mounted) return;
    const me = self.current;
    live.add(me);
    return () => {
      live.delete(me);
    };
  }, [mounted]);

  useEffect(() => {
    if (visible) {
      // On the web a Modal is a div. Nothing can clash, and the browser scripts should not pay
      // a beat for a phone's problem.
      //
      // The lint rule below says an effect should not set state, and points at "you might not
      // need an effect". This one does: the external system being synchronised with is the
      // phone's own window stack, and the decision CANNOT be made during render -- it depends
      // on every other panel having already said whether it is still wanted, which is what the
      // layout effect above settles. Setting it during render, the way this file used to, is
      // exactly the bug.
      if (Platform.OS === 'web') {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMounted(true);
        return;
      }
      const inTheWay = [...live].filter((panel) => panel !== self.current && !panel.isWanted());
      if (inTheWay.length === 0) {
        setMounted(true);
        return;
      }
      for (const panel of inTheWay) panel.leaveNow();
      const t = setTimeout(() => setMounted(true), SETTLE_MS);
      return () => clearTimeout(t);
    }

    if (!mounted) return;
    // Held in a local, because by the time this cleanup runs `self.current` may be another
    // render's object and the lint rule about that is right.
    const me = self.current;
    const t = setTimeout(() => setMounted(false), exitMs);
    me.leaveNow = () => {
      clearTimeout(t);
      setMounted(false);
    };
    return () => {
      clearTimeout(t);
      me.leaveNow = () => undefined;
    };
  }, [visible, exitMs, mounted]);

  return mounted;
}

/**
 * The automatic sign-out, driven through the REAL hook rather than the rule underneath it.
 *
 * WHY THIS FILE EXISTS. `inactivity-signout-test.ts` checks the rule (`timeToSignOut`) and the
 * counter (`holdSignOut`/`signOutHeld`) separately, and `recording-holds-signout-test.ts` checks
 * that the recording screens contain the right lines of source. Not one of them ever mounted the
 * hook and let a timer run, so nothing anywhere proved the two halves were wired together.
 *
 * That gap mattered. When the founder was signed out from under a live screen share on
 * 2026-12-19, every one of those tests was green, and they stayed green while the cause was
 * hunted down somewhere else entirely. A hold that works in a unit test and a hold that works in
 * the app are different claims, and only this file makes the second one.
 *
 * WHAT IS DELIBERATELY NOT HERE. Two holds needing two releases is checked in
 * `inactivity-signout-test.ts` against the counter, where it belongs and where it is exact.
 * Written here as well it was flaky -- it passed alone and failed after its neighbours, because
 * the hold counter and the last-activity time live on the MODULE (so the uploader can reach them
 * without a prop threaded through three layouts) and a test file shares one copy of it. Chasing
 * that would have meant isolating the module, which forks React along with it and breaks the
 * renderer. A flaky test that reads as a bug in the hook is worse than no test, and the claim is
 * covered. The cases below each stand on their own.
 */
import { act, cleanup, render } from '@testing-library/react-native';

import {
  holdSignOut,
  markActivity,
  releaseAllHolds,
  useInactivitySignOut,
} from '@/hooks/use-inactivity-signout';

function Watcher({ minutes, onTimeout }: { minutes: number | null; onTimeout: () => void }) {
  useInactivitySignOut({ minutes, onTimeout });
  return null;
}

/** Lets React run the effects the render queued. */
const settle = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

/** Moves the clock AND the timers, which is what a real wait does. */
const waitOut = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
};

const MINUTES = 60_000;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllTimers();
  releaseAllHolds();
  markActivity();
});

afterEach(() => {
  // Unmount first, so the hook clears its own timer, then sweep up anything else.
  cleanup();
  jest.clearAllTimers();
  jest.useRealTimers();
  releaseAllHolds();
});

describe('the sign-out hook, end to end', () => {
  test('with nothing going on, it really does sign somebody out', async () => {
    // The control. Without this the tests below would pass just as well if the hook did nothing
    // at all, which is exactly the sort of green that hides a problem.
    const onTimeout = jest.fn();
    render(<Watcher minutes={15} onTimeout={onTimeout} />);
    await settle();

    await waitOut(14 * MINUTES);
    expect(onTimeout).not.toHaveBeenCalled();

    await waitOut(2 * MINUTES);
    expect(onTimeout).toHaveBeenCalled();
  });

  test('A HOLD TAKEN AFTER THE SCREEN IS UP STOPS IT, which is the real order of things', async () => {
    // Nobody is holding anything when the app starts. The hold is taken later, when a share
    // begins -- so the hook has already set its timer by then, and must notice all the same.
    // This is the case the founder hit: the screen was up for a while before anything was shared.
    const onTimeout = jest.fn();
    render(<Watcher minutes={15} onTimeout={onTimeout} />);
    await settle();

    await waitOut(1 * MINUTES);
    holdSignOut();

    // An hour and a half of a meeting with nobody touching the screen.
    await waitOut(90 * MINUTES);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  test('a hold taken before the screen is up stops it too', async () => {
    const onTimeout = jest.fn();
    holdSignOut();
    render(<Watcher minutes={15} onTimeout={onTimeout} />);
    await settle();

    await waitOut(60 * MINUTES);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  test('a hold outlasts a sign-out setting as short as five minutes', async () => {
    // The shortest the database allows. A short setting is exactly when a recording is most
    // likely to be cut off, so it is worth saying out loud that the hold does not care.
    const onTimeout = jest.fn();
    render(<Watcher minutes={5} onTimeout={onTimeout} />);
    await settle();
    holdSignOut();

    await waitOut(120 * MINUTES);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  test('nobody signed in means no timer at all', async () => {
    const onTimeout = jest.fn();
    render(<Watcher minutes={null} onTimeout={onTimeout} />);
    await settle();
    await waitOut(10 * 60 * MINUTES);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});

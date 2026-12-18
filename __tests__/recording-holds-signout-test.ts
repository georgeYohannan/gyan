/**
 * A RECORDING IN PROGRESS HOLDS THE AUTOMATIC SIGN-OUT OPEN, on both recording screens.
 *
 * THE BUG THIS EXISTS FOR, reported by the founder on 2026-12-17: they started a browser
 * recording of a meeting, went to work in another tab -- which is exactly what that feature is
 * for, because nothing joins the call and there is nothing on the Gyan screen to watch -- and
 * Gyan signed them out from under it. The recording stopped.
 *
 * WHY THIS IS A SOURCE TEST RATHER THAN A RENDERED ONE. The wiring is one effect that takes a
 * hold while a recording is running and lets it go afterwards, and what matters is that BOTH
 * screens have it and that it covers the sending stage too -- finishing an hour-long meeting on
 * a slow connection can outlast the whole timeout on its own. Rendering either screen means
 * driving a real recorder through several stages to see one line; reading the file says the
 * same thing and says it about both. The behaviour of the hold itself is tested for real in
 * __tests__/inactivity-signout-test.ts.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(__dirname, '..');

const SCREENS = [
  ['recording a meeting from the browser', 'src/app/(app)/(new)/record-meeting.tsx', 'finishing'],
  ['recording the room', 'src/app/(app)/(new)/record.tsx', 'sending'],
] as const;

describe.each(SCREENS)('%s', (_what, file, sendingStage) => {
  const source = readFileSync(join(root, file), 'utf8');

  test('takes a hold on the sign-out', () => {
    expect(source).toContain("holdSignOut } from '@/hooks/use-inactivity-signout'");
    expect(source).toContain('return holdSignOut();');
  });

  test('holds it while RECORDING', () => {
    expect(source).toMatch(/HOLDS_SIGN_OUT =[^;]*stage\.name === 'recording'/);
  });

  /** Sending is the other half. An hour of audio on a slow connection outlasts the timeout. */
  test(`and while SENDING, which is the "${sendingStage}" stage here`, () => {
    expect(source).toMatch(new RegExp(`HOLDS_SIGN_OUT =[^;]*stage\\.name === '${sendingStage}'`));
  });

  test('and lets it go when neither is true, rather than holding it for ever', () => {
    // The effect returns the release, so React calls it when the flag goes false or the screen
    // closes. A hold nothing releases would switch the sign-out off for the whole session.
    expect(source).toMatch(/if \(!HOLDS_SIGN_OUT\) return;\s*\n\s*return holdSignOut\(\);/);
    expect(source).toMatch(/\}, \[HOLDS_SIGN_OUT\]\);/);
  });
});

describe('the hold is read where the decision is made', () => {
  test('the sign-out checks it, not just the screen it happens to be on', () => {
    const hook = readFileSync(join(root, 'src/hooks/use-inactivity-signout.ts'), 'utf8');
    // `busy` is what one screen says; `signOutHeld()` is what anything anywhere says. The
    // recording screens are nowhere near the component that owns the timer.
    expect(hook).toContain('if (busy || signOutHeld()) {');
  });

  /**
   * The old cover for this was `markActivity()` from an upload's progress events, which only
   * helped if a piece happened to be in flight when the timer fired -- and on a PHONE recording
   * could never help at all, because a phone uploads nothing until Stop. It is kept, because an
   * ordinary file upload still needs it; it is simply no longer the only thing.
   */
  test('upload progress still marks activity, as it always did', () => {
    expect(readFileSync(join(root, 'src/lib/upload.ts'), 'utf8')).toContain('markActivity();');
  });
});

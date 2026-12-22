/**
 * NO "FILE 2.ts" IS EVER COMMITTED.
 *
 * The founder's Desktop is synced by iCloud, and iCloud resolves a conflict by keeping both
 * copies: `download-test.ts` and `download-test 2.ts`, byte for byte the same. This has happened
 * three times -- 93 files on 2026-11-23, 83 on 2026-12-19, and 5 that reached a commit on
 * 2026-12-21 -- and each time it was found by accident rather than by anything failing.
 *
 * WHY IT MATTERS MORE THAN IT LOOKS. A copy in `__tests__/` is RUN: the same tests pass twice,
 * so every count anybody quotes is wrong by however many. A copy in `src/app/` is a REAL ROUTE,
 * so `/settings/data 2` becomes a page. And a copy of anything else is a frozen fork -- the
 * original gets fixed, the copy does not, and nothing says so.
 *
 * This reads git's own list rather than the folder, deliberately: an untracked copy sitting in
 * the working folder is iCloud being iCloud and is nobody's fault. A copy that reached a COMMIT
 * is in everybody's checkout for ever, and that is the thing worth failing over.
 */
import { execFileSync } from 'child_process';
import path from 'path';

const root = path.join(__dirname, '..');

/** Everything git is tracking, which is the only list that matters here. */
function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 32 * 1024 * 1024 })
    .toString()
    .split('\0')
    .filter(Boolean);
}

describe('iCloud duplicates', () => {
  const tracked = trackedFiles();

  test('git is tracking files at all, so this cannot pass by finding none', () => {
    expect(tracked.length).toBeGreaterThan(100);
  });

  test('nothing named "something 2.ts" is committed', () => {
    // The shape iCloud makes: a space, a small number, then the extension. Anchored to the END
    // of the name so a real file with a number in the middle is untouched.
    const copies = tracked.filter((file) => / \d+\.[A-Za-z0-9]+$/.test(path.basename(file)));

    // `assets/expo.icon/Assets/expo-symbol 2.svg` is NOT one of these. It came in with the very
    // first commit as part of Expo's own icon bundle, so it is a real file that happens to match
    // the shape. Named here so the guard stays honest rather than being loosened.
    const fromExpo = ['assets/expo.icon/Assets/expo-symbol 2.svg'];

    expect(copies.filter((file) => !fromExpo.includes(file))).toEqual([]);
  });
});

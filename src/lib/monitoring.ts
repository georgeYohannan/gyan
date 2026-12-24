/**
 * Error monitoring: THE PHONE DELIBERATELY GETS NOTHING, and this file is that decision.
 *
 * Every function here does nothing on iPhone and Android. The web version of this file
 * (`monitoring.web.ts`, which Metro uses in place of this one when building for the web) is the
 * real implementation.
 *
 * WHY, because "we ran out of time" would not be an honest comment.
 *
 * Watching a phone app properly means `@sentry/react-native`, which contains native code. Two
 * consequences, and the second is the one that decided it:
 *
 *   - Every phone build has to be made again before anything is watched at all, and it stops
 *     working in Expo Go, which is how this project is run day to day.
 *   - A native package imported at the top of a file has already taken a whole screen down on
 *     both phones once in the life of this project. A tool whose job is to tell you when the app
 *     breaks must not be the thing that breaks it, and a round whose purpose is to make
 *     production exist is the wrong round to find that out in.
 *
 * So the web app -- which is what `gyan.gyantechai.com` serves, and what this round delivers --
 * is watched, the server functions are watched (`supabase/functions/_shared/report.ts`), and the
 * phones are not. That is written down in docs/runbook.md as an open item with a named next step
 * rather than left as a gap somebody discovers.
 *
 * Everything that calls into here is written so the no-op version is correct, not merely
 * harmless: nothing waits on a result, and nothing changes behaviour based on one.
 */

/** Starts watching. Does nothing on a phone. */
export function startWatching(): void {
  /* see the note above */
}

/** Reports a problem. Does nothing on a phone. */
export function reportProblem(
  _what: string,
  _message: string,
  _extra?: Record<string, string | number | boolean | null>,
): void {
  /* see the note above */
}

/** Whether anything is actually being watched. Used by the test checklist, and honest about it. */
export function isWatching(): boolean {
  return false;
}

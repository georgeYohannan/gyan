/**
 * Error monitoring for the web app, which is what gyan.gyantechai.com serves.
 *
 * Metro picks this file instead of `monitoring.ts` when building for the web, the same way it
 * already does for `mic-capture.web.ts` and five others. Read `monitoring.ts` for why the phones
 * deliberately get nothing in this round.
 *
 * THE RULES, which are the same three as on the server side and in the same order:
 *
 *   1. IT NEVER BREAKS THE APP. Everything is wrapped. If Sentry is unreachable, or the DSN is
 *      nonsense, or a browser blocks the request, the app carries on knowing nothing about it.
 *      A monitoring tool that can break a page is worse than no monitoring tool.
 *
 *   2. NOTHING A CUSTOMER WROTE EVER LEAVES. Not a transcript, not a summary, not a chat
 *      question, not an email address. Gyan holds recordings of private meetings; an error
 *      report with a transcript in it would be a copy of somebody's meeting in a third party's
 *      system that no privacy document mentions. What goes is a fixed message, which screen it
 *      happened on, and a stack trace -- and the stack is trimmed, because a bundled stack can
 *      carry fragments of whatever was being rendered.
 *
 *      THE ADDRESS BAR IS NOT SENT EITHER, and that is a deliberate exception to what every
 *      browser monitoring tool does by default. A Gyan address contains a note's id, and a share
 *      link contains sixty-four characters that ARE the password to somebody's meeting. Sending
 *      the URL would put live share links in a third party's log. Only the route's shape goes --
 *      `/note/[id]`, never `/note/8f3c...`.
 *
 *   3. NOT SET UP MEANS SILENT. With no DSN this does nothing, and `isWatching()` says false
 *      rather than pretending.
 */
import { authHeader, envelope, parseDsn, type Dsn } from '../../supabase/functions/_shared/sentry';

/**
 * The one shared piece, imported rather than copied.
 *
 * It lives under `supabase/functions/_shared/` because the server side needs it too and a server
 * function can only bundle what sits inside its own tree. It is pure TypeScript with no Deno and
 * no browser API in it, so Metro bundles it here perfectly happily -- and one copy means the
 * envelope format cannot drift between the half that watches the website and the half that
 * watches the server.
 */

/** Sentry's public key is meant to be public -- it is what every browser SDK ships. */
const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

/** Which environment this build is. Shows up in Sentry so test noise is not mistaken for live. */
const WHERE = process.env.EXPO_PUBLIC_GYAN_ENVIRONMENT ?? 'web';

let parsed: Dsn | null | undefined;
let started = false;

function dsn(): Dsn | null {
  if (parsed === undefined) parsed = parseDsn(DSN);
  return parsed;
}

/**
 * The shape of the current route, with every real value taken out.
 *
 * See rule 2. `/note/8f3c…` becomes `/note/[id]` and `/share/<64 characters>` becomes
 * `/share/[token]`, so a report says which screen broke without carrying the thing that opens it.
 */
export function routeShape(pathname: string): string {
  return pathname
    .split('/')
    .map((part) => {
      if (part === '') return part;
      // A uuid, a long hex token, or anything that is mostly digits: all identifiers.
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(part)) return '[id]';
      if (/^[0-9a-f]{16,}$/i.test(part)) return '[token]';
      if (/^\d+$/.test(part)) return '[n]';
      return part;
    })
    .join('/');
}

export function reportProblem(
  what: string,
  message: string,
  extra?: Record<string, string | number | boolean | null>,
  stack?: string,
): void {
  try {
    const target = dsn();
    if (!target) return;

    const body = envelope(target, {
      message,
      where: WHERE,
      what,
      stack,
      extra: {
        ...(extra ?? {}),
        // The SHAPE of the route, never the route. See rule 2.
        route: typeof window === 'undefined' ? 'unknown' : routeShape(window.location.pathname),
      },
    });

    // `text/plain` on purpose. Sentry accepts it, and their own documentation says it avoids the
    // browser's preflight request -- which matters because a preflight that is blocked by a
    // content policy or an ad blocker would mean no report at all.
    void fetch(target.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'X-Sentry-Auth': authHeader(target, 'gyan-web/1'),
      },
      body,
      // So a report in flight does not hold up a page the person is navigating away from.
      keepalive: true,
    }).catch(() => {
      /* Sentry's own guidance: drop the event rather than retry. */
    });
  } catch {
    /* Reporting a problem must never become one. */
  }
}

/**
 * Starts listening for the two things a browser tells you about on its own.
 *
 * `error` catches a thrown exception that nothing handled; `unhandledrejection` catches a promise
 * that failed with nobody waiting -- which, in an app that talks to a database over the network on
 * every screen, is the more common of the two by a long way.
 *
 * Safe to call more than once: a second call does nothing, so a hot reload during development
 * cannot stack up listeners.
 */
export function startWatching(): void {
  try {
    if (started || typeof window === 'undefined') return;
    started = true;
    if (!dsn()) {
      // Said once, in the browser console, where a developer will see it and a customer will not.
      console.log('[monitoring] no EXPO_PUBLIC_SENTRY_DSN, so nothing is being watched.');
      return;
    }

    window.addEventListener('error', (event) => {
      reportProblem(
        'window.onerror',
        event.message || 'an error with no message',
        { source: event.filename ? routeShape(event.filename) : 'unknown', line: event.lineno ?? 0 },
        event.error instanceof Error ? event.error.stack : undefined,
      );
    });

    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      reportProblem(
        'unhandledrejection',
        reason instanceof Error ? reason.message : 'a promise failed with nobody waiting',
        {},
        reason instanceof Error ? reason.stack : undefined,
      );
    });
  } catch {
    /* see rule 1 */
  }
}

export function isWatching(): boolean {
  return dsn() !== null;
}

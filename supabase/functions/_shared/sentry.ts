// Building the thing Sentry wants, without Sentry's library.
//
// WHY NOT THE OFFICIAL LIBRARY. Two reasons, and the second is the real one.
//
//   1. The server half runs in Deno and the web half runs in a browser, and the two official
//      packages are different packages. This is about sixty lines and serves both.
//   2. THE PHONE. `@sentry/react-native` contains native code, so adding it means every phone
//      build has to be made again before anything works -- and a native package imported at the
//      top of a file has already taken a whole screen down on both phones once in this project.
//      Error monitoring is supposed to tell you when the app breaks, not be the thing that
//      breaks it. So the phone deliberately gets nothing in this round; see src/lib/monitoring.ts.
//
// WHAT THIS IS, exactly: Sentry's "envelope" format, which is a few lines of JSON separated by
// newlines, posted to one address. Read off their own developer documentation on 2026-12-23:
// the protocol version is 7, the content type is application/x-sentry-envelope, and the public
// key in a DSN is designed to be public -- it is what every browser SDK in the world ships.
//
// WHAT IT DELIBERATELY DOES NOT DO. No retrying, no queueing, no batching. Sentry's own
// guidance is that an SDK "SHOULD drop events if Sentry is unavailable instead of retrying", and
// a monitoring tool that holds work up, or retries into a service that is already struggling, is
// worse than one that misses an event.

/** The pieces of a DSN, which is the one setting Sentry gives you. */
export type Dsn = {
  envelopeUrl: string;
  publicKey: string;
};

/**
 * Pulls a DSN apart.
 *
 * A DSN looks like `https://<public key>@o12345.ingest.sentry.io/67890`, and the address events
 * go to is built from it as `<protocol>://<host>/api/<project id>/envelope/`. Returns null for
 * anything it does not understand, because the alternative -- throwing while trying to report an
 * error -- turns one problem into two.
 */
export function parseDsn(dsn: string | undefined): Dsn | null {
  if (!dsn) return null;
  try {
    const url = new URL(dsn);
    const publicKey = url.username;
    // The path is /<project id>, possibly after a prefix on a self-hosted install.
    const parts = url.pathname.split('/').filter(Boolean);
    const projectId = parts.pop();
    if (!publicKey || !projectId) return null;
    const prefix = parts.length > 0 ? `/${parts.join('/')}` : '';
    return {
      envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

/**
 * Sentry wants exactly 32 lowercase hex characters, with no dashes.
 *
 * NAMED THE LONG WAY ON PURPOSE. This was `eventId` for about an hour, and
 * `__tests__/server-imports-test.ts` failed: `supabase/functions/calendar/pipeline.ts` takes a
 * parameter called `eventId` meaning a CALENDAR event, and that guard -- which checks every
 * function imports the shared helper it appears to use -- cannot tell one from the other. The
 * guard was right and the name was wrong. A shared export has to be named as though it sits in
 * the same room as every other file, because it does.
 */
export function newSentryEventId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export type Report = {
  message: string;
  level?: 'fatal' | 'error' | 'warning' | 'info';
  /** Where this came from: 'server' or 'web'. Shows up as the environment in Sentry. */
  where: string;
  /** Which part of Gyan. A function name, or a screen. */
  what?: string;
  /** Anything else worth knowing. NEVER anybody's words -- see the note below. */
  extra?: Record<string, string | number | boolean | null>;
  stack?: string;
};

/**
 * Turns a report into the newline-separated envelope Sentry parses.
 *
 * NOTHING A CUSTOMER WROTE MAY GO IN HERE, and that is not a style preference. Gyan holds
 * recordings of private meetings. An error report containing a transcript, a summary, a chat
 * question or an email address would be a copy of somebody's meeting sitting in a third party's
 * system that no privacy document mentions -- and error reports are exactly the data that gets
 * forgotten about. So the callers pass a FIXED message and identifiers, and `extra` is typed to
 * refuse objects so that nobody can hand it a whole row by accident.
 */
export function envelope(dsn: Dsn, report: Report): string {
  const id = newSentryEventId();
  const sentAt = new Date().toISOString();

  const event: Record<string, unknown> = {
    event_id: id,
    timestamp: sentAt,
    platform: 'javascript',
    level: report.level ?? 'error',
    environment: report.where,
    message: { formatted: report.message },
    tags: { where: report.where, ...(report.what ? { what: report.what } : {}) },
    ...(report.extra ? { extra: report.extra } : {}),
    ...(report.stack
      ? {
          exception: {
            values: [{ type: 'Error', value: report.message, stacktrace: { frames: [] } }],
          },
          // The stack goes in as plain text rather than parsed frames. Parsing them properly
          // needs source maps uploaded at build time, which is its own round of work; a readable
          // string beats a pretend structure.
          extra: { ...(report.extra ?? {}), stack: report.stack.slice(0, 4000) },
        }
      : {}),
  };

  const payload = JSON.stringify(event);
  // `length` is the payload's length in BYTES, not characters. A stack trace with any non-ASCII
  // in it makes those two numbers differ, and a wrong length makes the whole envelope malformed.
  const length = new TextEncoder().encode(payload).length;

  return [
    JSON.stringify({ event_id: id, sent_at: sentAt }),
    JSON.stringify({ type: 'event', length, content_type: 'application/json' }),
    payload,
  ].join('\n');
}

/** The one header Sentry needs to know which project an event belongs to. */
export function authHeader(dsn: Dsn, client: string): string {
  return `Sentry sentry_version=7, sentry_client=${client}, sentry_key=${dsn.publicKey}`;
}

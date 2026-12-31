// Telling somebody when a server function breaks.
//
// WHY THIS IS THE BIGGEST THING IN THIS ROUND. docs/security/audit-2.md, finding 1, top of the
// table: "Nothing watches Gyan. No error monitoring, no alert on a burst of failed sign-ins,
// nothing reading the audit log. The first you hear of a problem is a customer telling you. The
// biggest single gap in this document." The blank screen, the frozen More menu and the stuck
// thirteen-minute recording were all found that way.
//
// THE THREE RULES THIS FILE OBEYS, in order of importance.
//
//   1. IT NEVER BREAKS THE THING IT IS WATCHING. Every call is wrapped, every failure is
//      swallowed, and nothing here is ever awaited in a way that can hold up an answer to a
//      customer. A monitoring tool that can fail a request is a liability. If Sentry is down,
//      Gyan does not notice.
//
//   2. NOTHING A CUSTOMER WROTE EVER LEAVES. Gyan holds recordings of private meetings. A
//      transcript, a summary, a chat question or an email address inside an error report would be
//      a copy of somebody's meeting sitting in a third party's system that no privacy document
//      mentions -- and error reports are exactly the data everyone forgets about. So what goes is
//      a fixed message, which function it came from, and identifiers. See `_shared/sentry.ts`,
//      where `extra` is typed to refuse whole objects so nobody can pass a row by accident.
//
//   3. NOT SET UP MEANS SILENT, NOT BROKEN. With no DSN this does nothing at all and says so once
//      in the log. A project that has never heard of Sentry works exactly as before.
import { authHeader, envelope, parseDsn } from './sentry.ts';

declare const Deno: { env: { get(name: string): string | undefined } };

let warned = false;

/**
 * Reports a problem, and never throws.
 *
 * Deliberately returns void rather than a promise to await. A caller that awaited this would be
 * making a customer wait on a third party, which rule 1 above forbids.
 */
export function report(
  what: string,
  message: string,
  extra?: Record<string, string | number | boolean | null>,
): void {
  try {
    const dsn = parseDsn(Deno.env.get('SENTRY_DSN'));
    if (!dsn) {
      if (!warned) {
        warned = true;
        console.log('[report] no SENTRY_DSN, so nothing is being watched. See docs/runbook.md.');
      }
      return;
    }

    const body = envelope(dsn, {
      message,
      where: Deno.env.get('GYAN_ENVIRONMENT') ?? 'server',
      what,
      extra,
    });

    // Not awaited, and its failure is caught rather than left as an unhandled rejection -- which
    // in Deno would itself be an error, so an unreachable Sentry would become the fault.
    void fetch(dsn.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': authHeader(dsn, 'gyan-server/1'),
      },
      body,
    }).catch(() => {
      /* Sentry's own guidance: drop the event rather than retry. */
    });
  } catch {
    /* Reporting a problem must never become one. */
  }
}

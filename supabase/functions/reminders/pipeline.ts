// The nightly sweep, with everything outside it passed in.
//
// DRY RUN UNLESS ASKED OUT LOUD, exactly like `retention`. An empty body sends nothing at all and
// reports what it WOULD have sent. That is not caution for its own sake: this is a job that runs
// on a timer with nobody watching, and the first time anybody looks at it is when a customer asks
// why they got forty emails.

import { MailboxFull, mailboxHasRoom } from '../_shared/sender.ts';
import { render, type ReminderItem, type ReminderKind } from './email.ts';
import { unsubscribeUrlFor } from './token.ts';

export type AdminLike = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: unknown): {
        maybeSingle<T>(): PromiseLike<{ data: T | null; error: unknown }>;
      };
    };
  };
};

export type OutgoingEmail = { to: string; subject: string; text: string; html: string };
export type SendLike = (message: OutgoingEmail) => Promise<void>;

export type Options = {
  admin: AdminLike;
  send: SendLike;
  appUrl: string;
  tokenSecret: string;
  now?: Date;
};

export type Outcome = {
  kind: ReminderKind;
  considered: number;
  sent: number;
  failed: number;
  /** People skipped because they had already had this reminder very recently. */
  skipped: number;
  /** True when the sweep stopped early because the mailbox had sent all it may today. */
  mailboxFull: boolean;
  dryRun: boolean;
};

type Candidate = {
  user_id: string;
  email: string;
  display_name: string | null;
  language: string;
  account_id: string;
  items: ReminderItem[];
  overdue_count: number;
  open_count: number;
};

/** Does this account let a to-do's words leave Gyan? Read once per account, not once per person. */
async function mayNameThem(admin: AdminLike, accountId: string, cache: Map<string, boolean>): Promise<boolean> {
  const known = cache.get(accountId);
  if (known !== undefined) return known;
  const { data } = await admin
    .from('account_privacy')
    .select('email_summaries')
    .eq('account_id', accountId)
    .maybeSingle<{ email_summaries: boolean }>();
  // Absent means allowed, which is the column's own default. Fail OPEN here is the right way
  // round only because the alternative -- a workspace that has never touched the setting getting
  // contentless reminders for ever -- is a silent wrong answer rather than a loud one.
  const allowed = !(data && data.email_summaries === false);
  cache.set(accountId, allowed);
  return allowed;
}

/**
 * A failure that says WHICH PART failed, rather than only that something did.
 *
 * The first version threw a plain Error and the function above turned every one of them into
 * `{"ok":false,"error":"failed"}`, logging `e.name` -- which for almost every JavaScript error
 * is the bare word "Error". On 22 December that is exactly what happened: the sweep refused to
 * run and neither the founder nor the logs could say why, so the only way forward was to guess.
 * A job that runs on a timer with nobody watching is the LAST place to be stingy with the
 * reason it stopped.
 *
 * `stage` is one of a short, fixed list, so it is safe to show anywhere. `detail` is quoted
 * from the database and names functions, columns and types -- the shape of the schema, never a
 * person's work. It is only ever returned to a caller who already proved it holds the project's
 * master key, which is to say our own server or the founder.
 */
export class SweepFailed extends Error {
  constructor(
    public readonly stage: 'reading the list' | 'writing an email',
    public readonly detail: string,
  ) {
    super(`${stage}: ${detail}`);
    this.name = 'SweepFailed';
  }
}

export async function runReminders(
  o: Options,
  kind: ReminderKind,
  confirm: boolean,
): Promise<Outcome> {
  const now = o.now ?? new Date();
  const { data, error } = await o.admin.rpc('reminders_due', {
    p_kind: kind,
    p_now: now.toISOString(),
  });
  if (error) throw new SweepFailed('reading the list', error.message);

  const people = (Array.isArray(data) ? data : []) as Candidate[];
  const privacy = new Map<string, boolean>();
  const outcome: Outcome = {
    kind,
    considered: people.length,
    sent: 0,
    failed: 0,
    skipped: 0,
    mailboxFull: false,
    dryRun: !confirm,
  };
  const today = now.toISOString().slice(0, 10);

  for (const person of people) {
    // THE DETAIL IS THE ERROR'S NAME, NOT ITS MESSAGE, and the difference matters here. A
    // message thrown while building somebody's email could carry a line of their to-do with it;
    // a name cannot. The stage alone is enough to know where to look.
    let email: ReturnType<typeof render>;
    try {
      const allowed = await mayNameThem(o.admin, person.account_id, privacy);
      email = render({
        kind,
        name: (person.display_name ?? '').trim(),
        items: person.items ?? [],
        openCount: person.open_count,
        overdueCount: person.overdue_count,
        appUrl: o.appUrl,
        unsubscribeUrl: await unsubscribeUrlFor(o.appUrl, person.user_id, o.tokenSecret),
        mayNameThem: allowed,
        today,
      });
    } catch (e) {
      throw new SweepFailed('writing an email', e instanceof Error ? e.name : 'error');
    }

    if (!confirm) continue;

    // THE MAILBOX'S OWN DAILY CEILING, counted one email at a time rather than a batch at a
    // time, so the count matches what really went rather than what was hoped for.
    //
    // When it runs out the sweep STOPS rather than carrying on and failing every remaining
    // person: a person skipped now is still due their reminder, and the de-duplication in
    // `reminders_due` means the next sweep picks them up. A person written down as 'failed'
    // looks like a bad address for ever.
    try {
      await mailboxHasRoom(o.admin, 1);
    } catch (e) {
      if (e instanceof MailboxFull) {
        outcome.mailboxFull = true;
        break;
      }
      throw e;
    }

    // A SECOND BACKSTOP, from a table that had been sitting there unread since the day reminders
    // were built. `security_settings` carries a `reminder_send` row -- 20 a person an hour, 200
    // an account -- and nothing in this function had ever looked at it. It is a backstop rather
    // than the main defence (that is the de-duplication in SQL), so hitting it SKIPS that person
    // rather than throwing: a sweep must not stop because one person's counter is high.
    const limit = await o.admin.rpc('check_rate_limit', {
      p_kind: 'reminder_send',
      p_user_id: person.user_id,
      p_account_id: person.account_id,
    });
    if (limit.error) {
      // ONLY A REAL REFUSAL SKIPS SOMEBODY. The first version of this treated every error the
      // same, which meant a database hiccup silently dropped that person's reminder and said
      // nothing -- fail-closed on a counter, which is the opposite of what the rest of Gyan does
      // and is argued against in `underRateLimit`: availability beats an exact count, and a
      // reminder has the de-duplication above behind it either way.
      if ((limit.error.message ?? '').includes('rate_limited')) {
        outcome.skipped += 1;
        continue;
      }
      // Anything else is the counter itself being unreachable. Carry on and send: the worst case
      // is one person getting a reminder they were slightly over their allowance for, and the
      // ceiling that actually matters -- the mailbox -- was checked a few lines above and does
      // not fail open.
      console.error('could not check the reminder allowance; sending anyway');
    }

    try {
      await o.send({ to: person.email, subject: email.subject, text: email.text, html: email.html });
      outcome.sent += 1;
      await o.admin.rpc('log_reminder_email', {
        p_account_id: person.account_id,
        p_user_id: person.user_id,
        p_email: person.email,
        p_language: person.language,
        // WHICH REMINDER THIS WAS, and it is what makes the de-duplication in `reminders_due`
        // possible at all. Without it a Monday digest and that Monday's due-soon email are the
        // same word in the log, and each would block the other.
        p_kind: kind,
        p_result: 'sent',
        p_error: null,
      });
    } catch (e) {
      // ONE PERSON'S FAILURE MUST NOT STOP EVERYBODY ELSE'S. A single bad address would
      // otherwise silently cancel the rest of the run, and the people who got nothing would
      // have no idea anything had happened.
      outcome.failed += 1;
      await o.admin.rpc('log_reminder_email', {
        p_account_id: person.account_id,
        p_user_id: person.user_id,
        p_email: person.email,
        p_language: person.language,
        p_kind: kind,
        p_result: 'failed',
        p_error: e instanceof Error ? e.name : 'error',
      });
    }
  }

  return outcome;
}

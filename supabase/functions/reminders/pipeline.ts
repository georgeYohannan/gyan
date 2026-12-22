// The nightly sweep, with everything outside it passed in.
//
// DRY RUN UNLESS ASKED OUT LOUD, exactly like `retention`. An empty body sends nothing at all and
// reports what it WOULD have sent. That is not caution for its own sake: this is a job that runs
// on a timer with nobody watching, and the first time anybody looks at it is when a customer asks
// why they got forty emails.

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
  const outcome: Outcome = { kind, considered: people.length, sent: 0, failed: 0, dryRun: !confirm };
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

    try {
      await o.send({ to: person.email, subject: email.subject, text: email.text, html: email.html });
      outcome.sent += 1;
      await o.admin.rpc('log_reminder_email', {
        p_account_id: person.account_id,
        p_user_id: person.user_id,
        p_email: person.email,
        p_language: person.language,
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
        p_result: 'failed',
        p_error: e instanceof Error ? e.name : 'error',
      });
    }
  }

  return outcome;
}

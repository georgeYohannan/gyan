/**
 * The reminder sweep, with a fake database and a FAKE mail server.
 *
 * Three promises are being checked here, in order of how much they matter:
 *
 *   1. NOTHING IS SENT UNLESS THE SWEEP IS ASKED OUT LOUD. It runs on a timer with nobody
 *      watching, so a dry run that quietly sent email would be found by a customer, not by us.
 *   2. The privacy setting reaches it. A reminder LISTS TO-DOS, and a to-do is something
 *      somebody said in a meeting -- so this is the easiest place in Gyan to leak a meeting
 *      without noticing, and `account_privacy.email_summaries` has to bite here as it does on a
 *      recap.
 *   3. One person's failure does not stop everybody else's. A single bad address silently
 *      cancelling the rest of a run is the kind of fault nobody reports, because the people who
 *      got nothing have no idea anything happened.
 */
import { render, subjectFor, dueLabel, HELD_BACK_LINE } from '../supabase/functions/reminders/email';
import {
  SweepFailed,
  runReminders,
  type AdminLike,
  type OutgoingEmail,
} from '../supabase/functions/reminders/pipeline';
import { readUnsubscribe, signUnsubscribe, unsubscribeUrlFor } from '../supabase/functions/reminders/token';
import { base64Url, mac } from '../supabase/functions/_shared/signing';

const APP = 'https://gyan.expo.app';
const SECRET = 'a-server-secret-nobody-outside-gyan-has';
const PERSON = '11111111-2222-4333-8444-555555555555';
const MATE = '22222222-2222-4333-8444-555555555555';
const ACCOUNT = 'aaaaaaaa-2222-4333-8444-555555555555';

const ITEMS = [
  { text: 'Send the pricing deck to Acme', due_date: '2027-01-02', note_id: 'n1', note_title: 'Weekly team call', overdue: true },
  { text: 'Confirm the data clause', due_date: '2027-01-08', note_id: 'n2', note_title: 'Customer call', overdue: false },
];

function candidate(over: Record<string, unknown> = {}) {
  return {
    user_id: PERSON,
    email: 'sam@example.com',
    display_name: 'Sam',
    language: 'en',
    account_id: ACCOUNT,
    items: ITEMS,
    overdue_count: 1,
    open_count: 2,
    ...over,
  };
}

function fake(
  options: {
    people?: unknown[];
    emailSummaries?: boolean;
    failFor?: string;
    dueError?: string;
    /** The mailbox has nothing left today, from the Nth call onwards (1 = straight away). */
    mailboxFullFrom?: number;
    /** This person's hourly reminder allowance is used up. */
    rateLimited?: string;
    /** The counter itself cannot be reached -- a database hiccup, not a refusal. */
    limitUnreachable?: boolean;
  } = {},
) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const sent: OutgoingEmail[] = [];

  const admin: AdminLike = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      if (name === 'reminders_due') {
        if (options.dueError) {
          return Promise.resolve({ data: null, error: { message: options.dueError } });
        }
        return Promise.resolve({ data: options.people ?? [candidate()], error: null });
      }
      if (name === 'check_mailbox_day_limit' && options.mailboxFullFrom !== undefined) {
        const soFar = calls.filter((c) => c.name === 'check_mailbox_day_limit').length;
        if (soFar >= options.mailboxFullFrom) {
          return Promise.resolve({ data: null, error: { message: 'mailbox_full' } });
        }
      }
      if (name === 'check_rate_limit' && options.rateLimited === args.p_user_id) {
        return Promise.resolve({ data: null, error: { message: 'rate_limited' } });
      }
      if (name === 'check_rate_limit' && options.limitUnreachable) {
        return Promise.resolve({ data: null, error: { message: 'could not connect' } });
      }
      return Promise.resolve({ data: null, error: null });
    },
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle<T>() {
                  const row = options.emailSummaries === undefined
                    ? null
                    : ({ email_summaries: options.emailSummaries } as unknown as T);
                  return Promise.resolve({ data: row, error: null });
                },
              };
            },
          };
        },
      };
    },
  };

  const send = async (message: OutgoingEmail): Promise<void> => {
    if (options.failFor && message.to === options.failFor) throw new Error('mailbox refused');
    sent.push(message);
  };

  return { opts: { admin, send, appUrl: APP, tokenSecret: SECRET, now: new Date('2027-01-05T08:00:00Z') }, calls, sent };
}

describe('nothing is sent unless the sweep is asked out loud', () => {
  test('a dry run sends nothing at all, and still reports what it would have sent', async () => {
    const { opts, sent } = fake();
    const outcome = await runReminders(opts, 'due_soon', false);

    expect(sent).toHaveLength(0);
    expect(outcome.dryRun).toBe(true);
    expect(outcome.considered).toBe(1);
    expect(outcome.sent).toBe(0);
  });

  test('a dry run writes nothing to the email record either', async () => {
    const { opts, calls } = fake();
    await runReminders(opts, 'weekly', false);
    expect(calls.filter((c) => c.name === 'log_reminder_email')).toHaveLength(0);
  });

  test('confirm: true really sends, and writes it down', async () => {
    const { opts, calls, sent } = fake();
    const outcome = await runReminders(opts, 'due_soon', true);

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('sam@example.com');
    expect(outcome.sent).toBe(1);
    expect(calls.find((c) => c.name === 'log_reminder_email')?.args).toMatchObject({
      p_user_id: PERSON,
      p_result: 'sent',
    });
  });
});

describe('the privacy setting bites here too', () => {
  test('with it OFF, no to-do is named anywhere in the email', async () => {
    const { opts, sent } = fake({ emailSummaries: false });
    await runReminders(opts, 'due_soon', true);

    const whole = `${sent[0].html} ${sent[0].text} ${sent[0].subject}`;
    expect(whole).not.toContain('Send the pricing deck');
    expect(whole).not.toContain('Confirm the data clause');
    expect(whole).not.toContain('Weekly team call');
    // It still says how much is waiting, and says why it says no more.
    expect(whole).toContain('2 things');
    expect(whole).toContain(HELD_BACK_LINE);
  });

  test('with it ON, the to-dos are named', async () => {
    const { opts, sent } = fake({ emailSummaries: true });
    await runReminders(opts, 'due_soon', true);
    expect(sent[0].text).toContain('Send the pricing deck');
  });

  test('a workspace that never touched the setting gets the full email', async () => {
    const { opts, sent } = fake();
    await runReminders(opts, 'due_soon', true);
    expect(sent[0].text).toContain('Send the pricing deck');
  });

  test('the setting is read ONCE per account, not once per person', async () => {
    // Four people on one account is four reads of the same row, every night, for ever.
    const people = Array.from({ length: 4 }, (_, i) =>
      candidate({ user_id: `${i}1111111-2222-4333-8444-555555555555`, email: `p${i}@example.com` }),
    );
    let reads = 0;
    const { opts } = fake({ people });
    const realFrom = opts.admin.from.bind(opts.admin);
    opts.admin.from = (table: string) => {
      reads += 1;
      return realFrom(table);
    };
    await runReminders(opts, 'due_soon', true);
    expect(reads).toBe(1);
  });
});

describe('one person failing does not stop the rest', () => {
  test('a refused address is counted and everybody after it still gets theirs', async () => {
    const people = [
      candidate({ user_id: PERSON, email: 'broken@example.com' }),
      candidate({ user_id: MATE, email: 'fine@example.com' }),
    ];
    const { opts, calls, sent } = fake({ people, failFor: 'broken@example.com' });
    const outcome = await runReminders(opts, 'due_soon', true);

    expect(outcome.failed).toBe(1);
    expect(outcome.sent).toBe(1);
    expect(sent.map((s) => s.to)).toEqual(['fine@example.com']);

    const failure = calls.find((c) => c.name === 'log_reminder_email' && c.args.p_result === 'failed');
    expect(failure?.args.p_email).toBe('broken@example.com');
  });
});

describe('what the email says', () => {
  const base = {
    kind: 'due_soon' as const,
    name: 'Sam',
    items: ITEMS,
    openCount: 2,
    overdueCount: 1,
    appUrl: APP,
    unsubscribeUrl: `${APP}/unsubscribe/abc.def`,
    mayNameThem: true,
    today: '2027-01-05',
  };

  test('EVERY reminder carries a way out, in both the html and the plain words', () => {
    const email = render(base);
    expect(email.html).toContain(`${APP}/unsubscribe/abc.def`);
    expect(email.text).toContain(`${APP}/unsubscribe/abc.def`);
    expect(email.html).toContain('Turn reminders off');
  });

  test('the subject leads with the number, because that is the only question it has to answer', () => {
    expect(subjectFor({ kind: 'due_soon', openCount: 3, overdueCount: 2 })).toBe('2 things are overdue');
    expect(subjectFor({ kind: 'due_soon', openCount: 1, overdueCount: 0 })).toBe('1 thing due soon');
    expect(subjectFor({ kind: 'weekly', openCount: 1, overdueCount: 0 })).toBe('1 thing still open');
    expect(subjectFor({ kind: 'weekly', openCount: 7, overdueCount: 2 })).toBe('7 things still open');
  });

  test('a date is written as a person would say it, not as a date', () => {
    const item = (due: string | null) => ({ ...ITEMS[0], due_date: due });
    expect(dueLabel(item('2027-01-05'), '2027-01-05')).toBe('due today');
    expect(dueLabel(item('2027-01-06'), '2027-01-05')).toBe('due tomorrow');
    expect(dueLabel(item('2027-01-04'), '2027-01-05')).toBe('overdue by a day');
    expect(dueLabel(item('2027-01-01'), '2027-01-05')).toBe('overdue by 4 days');
    expect(dueLabel(item(null), '2027-01-05')).toBe('no date');
    expect(dueLabel(item('not a date'), '2027-01-05')).toBe('no date');
  });

  test('the plain words say everything the html says', () => {
    // The plain half is the one nobody looks at, so it is the one that quietly starts saying
    // something different.
    const email = render(base);
    for (const item of ITEMS) {
      expect(email.html).toContain(item.text);
      expect(email.text).toContain(item.text);
    }
    expect(email.text).toContain('/action-items');
    expect(email.html).toContain('/action-items');
  });

  test('somebody with no name gets a greeting, not "Hello ,"', () => {
    expect(render({ ...base, name: '' }).text.startsWith('Hello,')).toBe(true);
  });
});

describe('the unsubscribe token', () => {
  test('it round-trips', async () => {
    const token = await signUnsubscribe(PERSON, SECRET);
    await expect(readUnsubscribe(token, SECRET)).resolves.toBe(PERSON);
  });

  test('ANOTHER SECRET CANNOT MAKE ONE', async () => {
    const token = await signUnsubscribe(PERSON, 'somebody else’s secret');
    await expect(readUnsubscribe(token, SECRET)).resolves.toBeNull();
  });

  test('swapping in another person’s id breaks the signature', async () => {
    const token = await signUnsubscribe(PERSON, SECRET);
    const forged = `${Buffer.from(`unsub:${MATE}`).toString('base64url')}.${token.split('.')[1]}`;
    await expect(readUnsubscribe(forged, SECRET)).resolves.toBeNull();
  });

  test.each([
    ['nothing', ''],
    ['no dot', 'abc'],
    ['no signature', 'abc.'],
    ['a made-up signature', `${Buffer.from(`unsub:${PERSON}`).toString('base64url')}.nope`],
    ['a very long string', `${'a'.repeat(3000)}.b`],
  ])('%s is refused', async (_why, token) => {
    await expect(readUnsubscribe(token, SECRET)).resolves.toBeNull();
  });

  test('a token for some other purpose is refused even when signed with the same secret', async () => {
    // The `unsub:` prefix is what stops a signed thing from elsewhere being spent here.
    const body = base64Url(new TextEncoder().encode(`other:${PERSON}`));
    const token = `${body}.${base64Url(await mac(body, SECRET))}`;
    await expect(readUnsubscribe(token, SECRET)).resolves.toBeNull();
  });

  test('something that is not an id is refused even when properly signed', async () => {
    const body = base64Url(new TextEncoder().encode('unsub:not-a-uuid'));
    const token = `${body}.${base64Url(await mac(body, SECRET))}`;
    await expect(readUnsubscribe(token, SECRET)).resolves.toBeNull();
  });

  test('the link is a real address and survives being one', async () => {
    const link = await unsubscribeUrlFor(`${APP}/`, PERSON, SECRET);
    expect(() => new URL(link)).not.toThrow();
    expect(link).toContain('/unsubscribe/');
    expect(link).not.toContain('//unsubscribe');
    const token = link.split('/unsubscribe/')[1];
    await expect(readUnsubscribe(token, SECRET)).resolves.toBe(PERSON);
  });
});


/**
 * THE SWEEP HAS TO SAY WHICH PART BROKE.
 *
 * These exist because of a real morning. The function answered `{"ok":false,"error":"failed"}`
 * and logged the bare word "Error", so the founder was stuck and the only way forward was to
 * read the code and guess. Every check below would have turned that morning into one sentence.
 */
describe('a sweep that fails says where it failed', () => {
  test('the database refusing names the stage and quotes the complaint', async () => {
    const { opts } = fake({
      dueError: 'Could not find the function public.reminders_due in the schema cache',
    });

    await expect(runReminders(opts, 'due_soon', false)).rejects.toThrow(SweepFailed);
    // The thing a person actually needs: which part, and what the database said about it.
    await expect(runReminders(opts, 'due_soon', false)).rejects.toMatchObject({
      stage: 'reading the list',
      detail: 'Could not find the function public.reminders_due in the schema cache',
    });
  });

  test('a failure while building somebody\'s email gives the stage but NOT the message', async () => {
    // A to-do whose words would end up in the thrown message if anything quoted it.
    const secret = 'Tell the board about the layoffs';
    const { opts } = fake({ people: [candidate({ items: ITEMS })] });
    const exploding = {
      ...opts,
      admin: {
        ...opts.admin,
        from() {
          throw new Error(`could not read privacy while handling: ${secret}`);
        },
      } as AdminLike,
    };

    const failure = await runReminders(exploding, 'due_soon', false).catch((e) => e);
    expect(failure).toBeInstanceOf(SweepFailed);
    expect(failure.stage).toBe('writing an email');
    // The error's NAME, never its message -- or a to-do rides out in a 500.
    expect(failure.detail).toBe('Error');
    expect(JSON.stringify(failure)).not.toContain('layoffs');
    expect(failure.message).not.toContain('layoffs');
  });

  test('a run that works still reports no stage at all', async () => {
    const { opts } = fake();
    const outcome = await runReminders(opts, 'due_soon', false);
    expect(outcome).not.toHaveProperty('stage');
    expect(outcome.considered).toBe(1);
  });
});

/**
 * THE FOURTH PROMISE, added 2026-12-22 by the second security audit, and it is now the one that
 * matters most: THE SWEEP MUST NOT SEND THE SAME REMINDER TWICE.
 *
 * The de-duplication itself lives in SQL, inside `reminders_due`, and is proved against a real
 * Postgres by scripts/db-check/02-behaviour-checks.sql -- that is the right place for it, because
 * whatever decides WHO gets an email has to be the same thing that decides who has already had
 * one. What is checked here is the half this file owns: that the sweep tells the log WHICH
 * reminder it sent, because without that word the SQL cannot tell a Monday digest from that
 * Monday's due-soon email and each would block the other.
 */
describe('the sweep says which reminder it sent', () => {
  test('a due-soon send is written down as due_soon', async () => {
    const f = fake();
    await runReminders(f.opts, 'due_soon', true);
    const logged = f.calls.filter((c) => c.name === 'log_reminder_email');
    expect(logged).toHaveLength(1);
    expect(logged[0].args.p_kind).toBe('due_soon');
    expect(logged[0].args.p_result).toBe('sent');
  });

  test('a weekly send is written down as weekly, so the two cannot block each other', async () => {
    const f = fake();
    await runReminders(f.opts, 'weekly', true);
    expect(f.calls.filter((c) => c.name === 'log_reminder_email')[0].args.p_kind).toBe('weekly');
  });

  test('a send that did not work is written down with its kind too', async () => {
    const f = fake({ failFor: 'sam@example.com' });
    await runReminders(f.opts, 'due_soon', true);
    const logged = f.calls.filter((c) => c.name === 'log_reminder_email');
    expect(logged[0].args.p_result).toBe('failed');
    // Without the kind here, a failed send would be invisible to the de-duplication -- which is
    // the right answer (it should be retried) only if the word is there to look for.
    expect(logged[0].args.p_kind).toBe('due_soon');
  });
});

/**
 * THE MAILBOX'S OWN CEILING. Hostinger allows this mailbox 1,000 emails a day, shared by recaps,
 * invites, follow-ups and reminders, and until this round nothing counted towards it: the number
 * sat in a comment in _shared/sender.ts saying out loud that it enforced nothing.
 *
 * Going past it costs no money. It costs deliverability, which is worse: a throttled mailbox
 * stops delivering the emails Gyan cannot afford to lose -- a password reset, an invite -- and
 * says nothing to anybody.
 */
describe('the sweep stops when the mailbox is full', () => {
  test('it asks before every single send, not once per run', async () => {
    const f = fake({ people: [candidate(), candidate({ user_id: MATE, email: 'dev@example.com' })] });
    await runReminders(f.opts, 'due_soon', true);
    expect(f.calls.filter((c) => c.name === 'check_mailbox_day_limit')).toHaveLength(2);
    expect(f.sent).toHaveLength(2);
  });

  test('a full mailbox stops the run and says so', async () => {
    const f = fake({
      people: [candidate(), candidate({ user_id: MATE, email: 'dev@example.com' })],
      mailboxFullFrom: 1,
    });
    const out = await runReminders(f.opts, 'due_soon', true);
    expect(f.sent).toHaveLength(0);
    expect(out.mailboxFull).toBe(true);
    // NOBODY IS WRITTEN DOWN AS FAILED. A person skipped because the mailbox is full is still
    // due their reminder, and the next sweep picks them up. A person recorded as 'failed' reads
    // like a bad address for ever.
    expect(f.calls.filter((c) => c.name === 'log_reminder_email')).toHaveLength(0);
    expect(out.failed).toBe(0);
  });

  test('it stops rather than carrying on, so the rest are not burned through', async () => {
    const f = fake({
      people: [candidate(), candidate({ user_id: MATE, email: 'dev@example.com' })],
      mailboxFullFrom: 2,
    });
    const out = await runReminders(f.opts, 'due_soon', true);
    expect(out.sent).toBe(1);
    expect(out.mailboxFull).toBe(true);
    expect(f.sent.map((m) => m.to)).toEqual(['sam@example.com']);
  });

  test('a dry run asks the mailbox for nothing at all', async () => {
    const f = fake();
    const out = await runReminders(f.opts, 'due_soon', false);
    expect(out.dryRun).toBe(true);
    expect(f.calls.filter((c) => c.name === 'check_mailbox_day_limit')).toHaveLength(0);
    expect(f.sent).toHaveLength(0);
  });
});

/**
 * THE LIMIT ROW NOBODY WAS READING. `security_settings` has carried a `reminder_send` row -- 20
 * a person an hour, 200 an account -- since the day reminders were built, and this function had
 * never once looked at it. It is a backstop behind the de-duplication rather than the main
 * defence, which is why hitting it skips that person instead of throwing: a whole sweep must not
 * stop because one person's counter is high.
 */
describe('the hourly allowance is read at last', () => {
  test('it is counted for every person', async () => {
    const f = fake();
    await runReminders(f.opts, 'due_soon', true);
    const limits = f.calls.filter((c) => c.name === 'check_rate_limit');
    expect(limits).toHaveLength(1);
    expect(limits[0].args.p_kind).toBe('reminder_send');
    expect(limits[0].args.p_user_id).toBe(PERSON);
  });

  test('somebody over their allowance is skipped, and everybody else still gets theirs', async () => {
    const f = fake({
      people: [candidate(), candidate({ user_id: MATE, email: 'dev@example.com' })],
      rateLimited: PERSON,
    });
    const out = await runReminders(f.opts, 'due_soon', true);
    expect(out.skipped).toBe(1);
    expect(out.sent).toBe(1);
    expect(f.sent.map((m) => m.to)).toEqual(['dev@example.com']);
    // Skipped is not failed: nothing is written down against them, so the next sweep tries again.
    expect(f.calls.filter((c) => c.name === 'log_reminder_email')).toHaveLength(1);
  });
});

/**
 * AND WHICH WAY IT FAILS WHEN THE COUNTER ITSELF IS UNREACHABLE.
 *
 * This is a deliberate choice rather than an accident, and the first version of the code got it
 * the other way round: it treated every error from the counter as a refusal, so a database
 * hiccup silently dropped somebody's reminder and said nothing.
 *
 * It fails OPEN, like every other limit in Gyan (`underRateLimit` argues the case: availability
 * beats an exact count). What makes that safe here is what is behind it -- the de-duplication in
 * SQL, which is the real defence, and the mailbox's own daily ceiling, which deliberately fails
 * CLOSED because there is nothing behind that one.
 */
describe('when the allowance cannot be checked at all', () => {
  test('the reminder still goes, rather than being silently dropped', async () => {
    const f = fake({ limitUnreachable: true });
    const out = await runReminders(f.opts, 'due_soon', true);
    expect(out.sent).toBe(1);
    expect(out.skipped).toBe(0);
    expect(f.sent).toHaveLength(1);
  });

  test('but a real refusal still skips that person', async () => {
    const f = fake({ rateLimited: PERSON });
    const out = await runReminders(f.opts, 'due_soon', true);
    expect(out.skipped).toBe(1);
    expect(out.sent).toBe(0);
  });
});

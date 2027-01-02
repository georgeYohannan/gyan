// Supabase server function: warning people before a free plan ends, and sending a waitlist code.
//
// TWO JOBS, ONE FUNCTION, because both of them are "an access code thing that needs the mailbox"
// and neither is big enough to deserve its own deploy.
//
//   "warn-expiring"       Gyan's own server, nightly, proving itself with the service key.
//   "invite-from-waitlist"  The founder, signed in, pressing Invite on the admin screen.
//
// WHAT THIS FUNCTION IS NOT. It does not end grants, and there is no code anywhere that does.
// A grant ends because its end date passed, and private.entitlement reads that date every time
// it is asked. So if this function is never deployed, or the cron job is never created, the
// limits are still exactly right and nobody loses anything -- the only thing missing is the
// warning. That is on purpose: docs/runbook.md records a nightly job in this project that was
// never created, and nothing that matters is built on top of one again.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { corsFor, isOurOwnServer, pickKey } from '../_shared/guard.ts';
import { makeMailer } from '../_shared/mailer.ts';
import { mailboxHasRoom, MailboxFull } from '../_shared/sender.ts';
import { renderGrantEnding, renderWaitlistInvite } from '../access-code/email.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

/** The two moments somebody is told. Seven days out, and the morning it ends. */
const WARN_DAYS = [7, 0] as const;

/** "31 March 2027" -- a date somebody reads, not one a computer sorts by. */
function readableDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  // THROUGH pickKey, NOT Deno.env.get, and the difference is not cosmetic. Supabase hands a
  // project its public key either as one plain SUPABASE_ANON_KEY (older projects) or as a small
  // JSON list in SUPABASE_PUBLISHABLE_KEYS (newer ones) -- and gyan-prod is new enough to be the
  // second kind, which is how an hour went missing on 22 December when a function read only the
  // old name and got nothing. Every other function here already does it this way.
  const publicKey = pickKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const password = Deno.env.get('SMTP_PASSWORD');
  const appUrl = Deno.env.get('GYAN_APP_URL') ?? '';
  if (!url || !secretKey || !password) return reply({ error: 'server_not_set_up' }, 500);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : 'warn-expiring';
  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // ---------------------------------------------------------------------
  // The founder, signed in, inviting somebody off the waitlist.
  // ---------------------------------------------------------------------
  if (action === 'invite-from-waitlist') {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!publicKey) return reply({ error: 'server_not_set_up' }, 500);
    const asThem = createClient(url, publicKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const id = typeof body.id === 'string' ? body.id : '';
    if (id === '') return reply({ error: 'bad_request' }, 400);

    // THE ADMIN CHECK IS THE DATABASE'S, not this function's. admin_invite_from_waitlist raises
    // not_admin in SQL, so the lock is the same one every other admin door uses and there is no
    // second copy of it here to drift out of step.
    const { data, error } = await asThem.rpc('admin_invite_from_waitlist', { p_id: id });
    if (error) {
      if (String(error.message ?? '').includes('not_admin')) {
        return reply({ error: 'not_allowed' }, 403);
      }
      console.error('grants could not make a waitlist invite');
      return reply({ error: 'failed' }, 500);
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.email || !row?.code) return reply({ error: 'failed' }, 500);

    try {
      await mailboxHasRoom(admin, 1);
      const mailer = makeMailer(password);
      try {
        const message = renderWaitlistInvite(row.code, `${appUrl}/sign-up`);
        await mailer.send({
          to: row.email,
          subject: message.subject,
          text: message.text,
          html: message.html,
        });
        await admin.rpc('log_simple_email', {
          p_account_id: null,
          p_kind: 'waitlist_invite',
          p_recipient_email: row.email,
          p_result: 'sent',
          p_error_message: null,
        });
      } finally {
        await mailer.close();
      }
    } catch (e) {
      const why = e instanceof MailboxFull ? 'mailbox full' : 'send failed';
      console.error('grants could not send a waitlist invite: ' + why);
      await admin.rpc('log_simple_email', {
        p_account_id: null,
        p_kind: 'waitlist_invite',
        p_recipient_email: row.email,
        p_result: 'failed',
        p_error_message: why,
      });
      // THE CODE WAS STILL MADE and the person is still marked invited, so this says so rather
      // than claiming nothing happened. The founder can read the code off the admin screen and
      // send it by hand, which is better than a second code being made on the next press.
      return reply({ ok: false, made: true, sent: false, code: row.code, reason: why });
    }

    return reply({ ok: true, made: true, sent: true });
  }

  // ---------------------------------------------------------------------
  // The nightly sweep.
  // ---------------------------------------------------------------------
  // NOBODY'S LOGIN OPENS THIS. It is Gyan's own server, proving it with the service key, exactly
  // as `reminders` and `retention` do.
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!(await isOurOwnServer(authHeader, secretKey))) return reply({ error: 'not_allowed' }, 403);

  // A DRY RUN UNLESS TOLD OTHERWISE, like the retention sweep and the recordings backup. The
  // first thing anybody does with a new sweep is run it to see what it would do.
  const confirm = body.confirm === true;

  const { data: grants, error } = await admin.rpc('grants_needing_warning', {
    p_days: [...WARN_DAYS],
  });
  if (error) {
    console.error('grants could not list the grants that need warning');
    return reply({ error: 'failed' }, 500);
  }

  const due = (grants ?? []) as {
    grant_id: string;
    account_id: string;
    owner_email: string;
    plan_name: string;
    ends_at: string;
    days_left: number;
  }[];

  if (!confirm) {
    return reply({ ok: true, dryRun: true, wouldWarn: due.length });
  }

  let sent = 0;
  let failed = 0;
  if (due.length > 0) {
    await mailboxHasRoom(admin, due.length);
    const mailer = makeMailer(password);
    try {
      for (const one of due) {
        const message = renderGrantEnding(one.plan_name, readableDate(one.ends_at), one.days_left);
        try {
          await mailer.send({
            to: one.owner_email,
            subject: message.subject,
            text: message.text,
            html: message.html,
          });
          sent += 1;
          // Written down AFTER the send, so a warning is never recorded as given when it was
          // not -- which would mean nobody is ever told.
          await admin.rpc('record_grant_warning', {
            p_grant_id: one.grant_id,
            p_days_left: one.days_left,
          });
          await admin.rpc('log_simple_email', {
            p_account_id: one.account_id,
            p_kind: 'grant_ending',
            p_recipient_email: one.owner_email,
            p_result: 'sent',
            p_error_message: null,
          });
        } catch {
          failed += 1;
          console.error('grants could not warn one account');
          await admin.rpc('log_simple_email', {
            p_account_id: one.account_id,
            p_kind: 'grant_ending',
            p_recipient_email: one.owner_email,
            p_result: 'failed',
            p_error_message: 'send failed',
          });
        }
      }
    } finally {
      await mailer.close();
    }
  }

  return reply({ ok: true, dryRun: false, warned: sent, failed });
});

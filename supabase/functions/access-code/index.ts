// Supabase server function: the access code box, and the waitlist.
//
// THIS IS THE SEVENTH FUNCTION IN GYAN THAT OPENS WITHOUT A SUPABASE LOGIN, and like the other
// six it has to be. Everybody it serves is signed out by definition: somebody on the sign up
// screen has no account yet, and the whole question they are asking is whether they may make one.
//
//     supabase functions deploy access-code --no-verify-jwt
//
// WHY NOT JUST LET THE APP READ THE TABLE. Because signed-out visitors get no table access in
// Gyan -- __tests__/migrations-test.ts has a standing rule saying so, and the one time `plans`
// was opened to `anon` it was put back the same week (docs/decisions.md, 2026-12-15). A function
// is the house pattern for "something a person with no login needs to know", and it hands out one
// boolean instead of a table.
//
// THE ANSWERS ARE DELIBERATELY THIN. A code either worked or it did not. There is no "no such
// code", no "that one is used up", no "that one expired", because the difference between those
// sentences is a map of which codes exist, drawn one guess at a time. The rate limit in the
// database is the other half of that, and it is counted per email address because there is no
// person to count.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { corsFor, pickKey } from '../_shared/guard.ts';
import { makeMailer } from '../_shared/mailer.ts';
import { mailboxHasRoom, MailboxFull } from '../_shared/sender.ts';
import { renderWaitlistConfirmation } from './email.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

/** What a person is told. One sentence each, and never a reason. */
const MESSAGES = {
  wrongCode: 'That code did not work. Check it and try again.',
  tooMany: 'That is a lot of tries. Wait an hour and try again.',
  badEmail: 'That does not look like an email address. Check it and try again.',
  problem: 'Something went wrong at our end. Try again in a moment.',
} as const;

/** Is this shaped like an email address at all? The real check is the database's. */
function looksLikeEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());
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
  if (!url || !secretKey) return reply({ error: 'server_not_set_up' }, 500);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // ---------------------------------------------------------------------
  // "status": is sign up closed? The one thing the sign up screen asks before it draws itself.
  // ---------------------------------------------------------------------
  if (action === 'status') {
    const { data, error } = await admin.rpc('signup_gate');
    if (error) {
      // Failing OPEN, and on purpose. If this call breaks, the screen simply does not draw a
      // code box -- and the gate still holds, because the gate is the database trigger and not
      // this answer. The worst case is somebody sees no box, tries to sign up, and is told no.
      // The other way round, a broken call would hide the box from people who DO have a code.
      console.error('access-code could not read the sign up gate');
      return reply({ inviteRequired: false });
    }
    return reply({ inviteRequired: data === true });
  }

  // ---------------------------------------------------------------------
  // "check": is this code good, and hold it for half an hour.
  // ---------------------------------------------------------------------
  if (action === 'check') {
    const code = typeof body.code === 'string' ? body.code : '';
    const email = typeof body.email === 'string' ? body.email : '';
    if (!looksLikeEmail(email)) return reply({ ok: false, message: MESSAGES.badEmail });
    if (code.trim().length === 0) return reply({ ok: false, message: MESSAGES.wrongCode });

    const { data, error } = await admin.rpc('reserve_access_code', {
      p_code: code,
      p_email: email,
    });

    if (error) {
      if (String(error.message ?? '').includes('rate_limited')) {
        return reply({ ok: false, message: MESSAGES.tooMany });
      }
      // Never the database's own words: a Postgres error can quote the row it tripped over, and
      // a Supabase function log is readable by anybody with dashboard access.
      console.error('access-code could not check a code');
      return reply({ ok: false, message: MESSAGES.problem }, 500);
    }

    return data === true ? reply({ ok: true }) : reply({ ok: false, message: MESSAGES.wrongCode });
  }

  // ---------------------------------------------------------------------
  // "join-waitlist": leave an address and why.
  // ---------------------------------------------------------------------
  if (action === 'join-waitlist') {
    const email = typeof body.email === 'string' ? body.email : '';
    const reason = typeof body.reason === 'string' ? body.reason : '';
    if (!looksLikeEmail(email)) return reply({ ok: false, message: MESSAGES.badEmail });

    const { data, error } = await admin.rpc('join_waitlist', {
      p_email: email,
      p_reason: reason.slice(0, 2000),
    });

    if (error) {
      if (String(error.message ?? '').includes('rate_limited')) {
        return reply({ ok: false, message: MESSAGES.tooMany });
      }
      console.error('access-code could not add somebody to the waitlist');
      return reply({ ok: false, message: MESSAGES.problem }, 500);
    }
    if (data !== true) return reply({ ok: false, message: MESSAGES.badEmail });

    // THE ROW IS SAVED BEFORE THE EMAIL IS TRIED, and the answer is yes either way. Somebody who
    // joined the waitlist IS on the waitlist even if Hostinger is having a bad morning; telling
    // them it failed would invite them to join again with a second address, which helps nobody.
    const password = Deno.env.get('SMTP_PASSWORD');
    if (password) {
      try {
        await mailboxHasRoom(admin, 1);
        const mailer = makeMailer(password);
        const message = renderWaitlistConfirmation(email);
        try {
          await mailer.send({
            to: email,
            subject: message.subject,
            text: message.text,
            html: message.html,
          });
          await admin.rpc('log_simple_email', {
            p_account_id: null,
            p_kind: 'waitlist_confirm',
            p_recipient_email: email,
            p_result: 'sent',
            p_error_message: null,
          });
        } finally {
          await mailer.close();
        }
      } catch (e) {
        const why = e instanceof MailboxFull ? 'mailbox full' : 'send failed';
        console.error('access-code could not send a waitlist confirmation: ' + why);
        await admin.rpc('log_simple_email', {
          p_account_id: null,
          p_kind: 'waitlist_confirm',
          p_recipient_email: email,
          p_result: 'failed',
          p_error_message: why,
        });
      }
    }

    return reply({ ok: true });
  }

  return reply({ error: 'unknown_action' }, 400);
});

// Supabase server function: the reminder sweep.
//
// Emails people about to-dos that are due soon or overdue, and once a week about everything
// still open. Goes out through Gyan's OWN Hostinger mailbox, gyan@gyantechai.com, the same one
// recaps, invites and follow-ups use -- so there is no new vendor, no new key and no DNS change.
//
// NOTHING RUNS THIS ON A TIMER UNTIL THE FOUNDER SWITCHES IT ON, in Supabase's dashboard under
// Database -> Cron. That is the same decision `retention` was given in prompt 11, and it is the
// same reasoning: a job that emails customers should be switched on by a person, knowingly, not
// found later in a config file. The SQL to switch it on is in docs/testing/prompt-22.md.
//
// IT IS A DRY RUN UNLESS THE BODY SAYS `{"confirm": true}`. An empty body sends nothing and
// reports what it WOULD have sent, which is the only safe way to look at a job like this.
//
//     supabase secrets set REMINDER_TOKEN_SECRET=...
import { createClient } from 'npm:@supabase/supabase-js@2';

import { corsFor, isOurOwnServer, pickKey } from '../_shared/guard.ts';
import { makeMailer } from '../_shared/mailer.ts';
import { SENDER, fromHeader } from '../_shared/sender.ts';
import { runReminders } from './pipeline.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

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
  const password = Deno.env.get('SMTP_PASSWORD');
  const tokenSecret = Deno.env.get('REMINDER_TOKEN_SECRET');
  const appUrl = Deno.env.get('GYAN_APP_URL') ?? '';
  if (!url || !secretKey || !password || !tokenSecret || appUrl === '') {
    return reply({ error: 'server_not_set_up' }, 500);
  }

  // NOBODY'S LOGIN OPENS THIS. It is Gyan's own server, proving it with the service key, exactly
  // as `retention` does. There is no person behind a nightly sweep and no screen that calls it.
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!(await isOurOwnServer(authHeader, secretKey))) return reply({ error: 'not_allowed' }, 403);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const confirm = body.confirm === true;
  const kind = body.kind === 'weekly' ? 'weekly' : 'due_soon';

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });
  // `_shared/mailer.ts` already sets who it is from, who a reply goes to and how to sign in to
  // the mailbox. Nothing here needs to know any of that.
  const mailer = makeMailer(password);

  try {
    const outcome = await runReminders(
      { admin, send: mailer.send, appUrl, tokenSecret },
      kind,
      confirm,
    );
    return reply({ ok: true, from: fromHeader(SENDER), ...outcome });
  } catch (e) {
    // The KIND of problem only. Never an address, never a to-do, never the password.
    console.error('reminder sweep failed', e instanceof Error ? e.name : 'error');
    return reply({ ok: false, error: 'failed' }, 500);
  } finally {
    // Always, or the connection to the mailbox is left open.
    await mailer.close().catch(() => undefined);
  }
});

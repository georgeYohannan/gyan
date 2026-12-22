// Supabase server function: turning somebody's reminders off from a link in an email.
//
// THIS IS THE SIXTH FUNCTION IN GYAN THAT OPENS WITHOUT A SUPABASE LOGIN, and it has to be. An
// unsubscribe link is read in an inbox, on a phone, in a different browser, months later. A link
// that says "sign in first" is not an unsubscribe link, and the people most likely to want out
// are the people least likely to still have a password to hand.
//
//     supabase functions deploy unsubscribe --no-verify-jwt
//
// IT IS THE SMALLEST FUNCTION IN GYAN AND THAT IS THE POINT. It takes one token and does one
// thing. It cannot read a note, cannot list anything, cannot turn a setting ON, and takes no
// other argument -- so the worst a leaked or guessed token can do is stop somebody's reminders,
// which is the thing the link is for. That is why the token is allowed to never expire.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { corsFor, pickKey } from '../_shared/guard.ts';
import { readUnsubscribe } from '../reminders/token.ts';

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
  const tokenSecret = Deno.env.get('REMINDER_TOKEN_SECRET');
  if (!url || !secretKey || !tokenSecret) return reply({ error: 'server_not_set_up' }, 500);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof body.token === 'string' ? body.token : '';

  const userId = await readUnsubscribe(token, tokenSecret);
  if (!userId) {
    // No detail, on purpose, and the same answer for every kind of bad token. Saying WHY one
    // failed helps somebody work out how to make a good one.
    console.error('unsubscribe rejected a token');
    return reply({ ok: false, error: 'bad_token' }, 400);
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc('turn_off_reminders', { p_user_id: userId });
  if (error) {
    // NOT the database's own words, even shortened: a Postgres error can quote the row it
    // tripped over, and a Supabase function log is readable by anybody with dashboard access.
    // There are only two ways this fails -- the person no longer exists, or the database is
    // down -- and neither needs a sentence from Postgres to work out.
    console.error('unsubscribe could not turn reminders off');
    return reply({ ok: false, error: 'failed' }, 500);
  }

  // The name comes back so the page can say "Reminders are off, Sam" rather than a bare notice.
  // No email address is ever returned: the page is open to anybody holding the link, and an
  // address on it would turn a stray token into a way of confirming somebody uses Gyan.
  const row = (Array.isArray(data) ? data[0] : null) as { display_name?: string | null } | null;
  return reply({ ok: true, name: (row?.display_name ?? '').trim() });
});

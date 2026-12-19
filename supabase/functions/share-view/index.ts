// Supabase server function: opens one shared note for somebody with no Gyan login.
//
// THIS IS THE FOURTH AND LAST FUNCTION IN GYAN THAT IS NOT OPENED WITH A SUPABASE LOGIN, and
// the only one meant for an ordinary person rather than another computer. Deploy it with:
//
//     supabase functions deploy share-view --no-verify-jwt
//
// (supabase/config.toml says the same thing, so a plain deploy does the right thing too.)
//
// THE TOKEN IS THE ONLY IDENTITY, and it is 64 random hex characters -- 256 bits, which is not
// guessable. The shape is checked here before anything is looked up, so a malformed address
// costs one regular expression rather than a database query.
//
// WHAT THIS FUNCTION DELIBERATELY DOES NOT DECIDE. It does not decide what a shared page shows.
// `public.read_share_link` does, it is granted to `service_role` and nothing else, and it is
// never asked what to include -- so this file cannot widen a link by mistake, now or after
// somebody edits it in a hurry. See the top of
// supabase/migrations/20261216100000_highlights_and_sharing.sql.
//
// NOTHING ABOUT THE READER IS KEPT. No address, no browser, no country. The only thing written
// down is that the link was opened, once an hour, against the account that made it.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { RATE_LIMIT_MESSAGE, corsFor, pickKey } from '../_shared/guard.ts';
import { MESSAGES, TOKEN_PATTERN, type FailReason } from './settings.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  if (!url || !secretKey) return reply({ error: 'server_not_set_up' }, 500);

  let token = '';
  try {
    const body = (await req.json()) as { token?: unknown };
    token = typeof body.token === 'string' ? body.token.trim().toLowerCase() : '';
  } catch {
    token = '';
  }

  // The shape, before anything is looked up. An address of the wrong length is answered exactly
  // as an address nobody made, so the two cannot be told apart from outside.
  if (!TOKEN_PATTERN.test(token)) {
    return reply({ ok: false, reason: 'not_found' satisfies FailReason, message: MESSAGES.not_found });
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // THE LIMIT IS COUNTED INSIDE `read_share_link`, NOT HERE, and that is the one interesting
  // thing about this file. A shared page has no person behind it, and
  // `private.check_rate_limit` does nothing at all when handed neither a person nor an account
  // -- so a check made here, before the token has been looked up, would have been a limit that
  // never counted anything. The SQL knows which account the link belongs to and counts against
  // that. All this file has to do is turn the refusal into a 429.
  const { data, error } = await admin.rpc('read_share_link', { p_token: token });
  if (error) {
    if (String(error.message ?? '').includes('rate_limited')) {
      return reply({ ok: false, reason: 'problem', message: RATE_LIMIT_MESSAGE }, 429);
    }
    // The kind of problem only. Never the token, never the note, never the account.
    console.error('share view failed');
    return reply({ ok: false, reason: 'problem', message: MESSAGES.problem }, 500);
  }

  const answer = (data ?? {}) as { ok?: boolean; reason?: FailReason };
  if (!answer.ok) {
    const reason: FailReason = answer.reason && answer.reason in MESSAGES ? answer.reason : 'not_found';
    return reply({ ok: false, reason, message: MESSAGES[reason] });
  }

  // Straight through. Whatever the database decided to include is exactly what goes out.
  return reply(answer as unknown as Record<string, unknown>);
});

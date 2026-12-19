// Supabase server function: turns an account owner's description of the sections they want
// into a list of sections, for a custom summary template.
//
// IT SAVES NOTHING. The owner reads what comes back, edits it, and only then presses Save,
// which goes to `create_summary_template`. That is deliberate: the headings end up inside the
// SYSTEM prompt of every summary that template writes, and "you chose these words" is a much
// better story than "the AI chose them and we used them".
//
// THE DESCRIPTION IS UNTRUSTED TEXT. It is somebody's own typing, and what it produces becomes
// part of a prompt, so it is fenced with `untrustedRules` exactly as a transcript is, and
// everything that comes back is flattened and length-checked before it leaves this file.
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

import { RATE_LIMIT_MESSAGE, RateLimited, UUID, corsFor, pickKey, underRateLimit } from '../_shared/guard.ts';
import { fence, untrustedRules } from '../_shared/untrusted.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Response | Promise<Response>): void };

const MODEL = 'claude-sonnet-5-5';
const EFFORT = 'low' as const;
const MAX_TOKENS = 1500;
const USD_PER_MTOK_IN = 2.0;
const USD_PER_MTOK_OUT = 10.0;
const MAX_DESCRIPTION = 2000;
const MAX_SECTIONS = 8;

const SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: { heading: { type: 'string' }, guidance: { type: 'string' } },
        required: ['heading', 'guidance'],
        additionalProperties: false,
      },
    },
  },
  required: ['name', 'sections'],
  additionalProperties: false,
} as const;

const SYSTEM = `You turn somebody's description of a meeting write-up into a list of sections.

${untrustedRules('DESCRIPTION', 'description of the sections somebody wants')}

Return JSON only, in this shape:
{
  "name": "a short name for this kind of meeting, at most 4 words",
  "sections": [{"heading": "...", "guidance": "..."}]
}

RULES
- Between one and ${MAX_SECTIONS} sections. Fewer is better than more.
- A heading is at most 5 words, written in plain words, with no punctuation at the end.
- guidance is one sentence telling a note-taker what belongs in that section.
- Use the person's own words for a heading wherever they gave one.
- Put the sections in the order somebody would read them.
- Never add a section the description does not ask for.`;

/** Flattens one line of text, the way a note title is flattened before it reaches a prompt. */
function flatten(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, max);
}

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = pickKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY');
  const authHeader = req.headers.get('Authorization');
  if (!url || !publicKey || !secretKey) return reply({ error: 'server_not_set_up' }, 500);
  if (!authHeader) return reply({ error: 'not_signed_in' }, 401);

  let accountId: string | undefined;
  let description = '';
  try {
    const body = (await req.json()) ?? {};
    accountId = body.account_id;
    description = typeof body.description === 'string' ? body.description : '';
  } catch {
    /* handled below */
  }
  if (!accountId || !UUID.test(accountId)) return reply({ error: 'bad_request' }, 400);
  if (description.trim() === '') return reply({ error: 'bad_request' }, 400);
  description = description.slice(0, MAX_DESCRIPTION);

  const asUser = createClient(url, publicKey, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authError } = await asUser.auth.getUser();
  if (authError || !auth.user) return reply({ error: 'not_signed_in' }, 401);
  const userId = auth.user.id;

  // OWNER ONLY, checked here and again by create_summary_template when it is saved. Asking the
  // membership table with the person's own login, so the row rules decide what they can see.
  const { data: seat } = await asUser
    .from('account_members')
    .select('role')
    .eq('account_id', accountId)
    .eq('user_id', userId)
    .maybeSingle();
  if ((seat as { role?: string } | null)?.role !== 'owner') return reply({ error: 'not_allowed' }, 403);

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });
  try {
    await underRateLimit(admin, 'summary_template', userId, accountId);
  } catch (e) {
    if (e instanceof RateLimited) return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
    throw e;
  }
  if (!anthropicKey) return reply({ error: 'server_not_set_up' }, 500);

  const client = new Anthropic({ apiKey: anthropicKey });
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      system: SYSTEM,
      messages: [{ role: 'user' as const, content: fence('DESCRIPTION', description).block }],
      max_tokens: MAX_TOKENS,
      output_config: { effort: EFFORT, format: { type: 'json_schema' as const, schema: SCHEMA } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    if (res.stop_reason === 'refusal') return reply({ ok: false, message: 'Gyan could not turn that into sections.' }, 400);

    const text = (res.content ?? [])
      .filter((block: { type: string }) => block.type === 'text')
      .map((block: { text: string }) => block.text)
      .join('');

    const parsed = JSON.parse(text) as { name?: unknown; sections?: unknown };
    const rows = Array.isArray(parsed.sections) ? parsed.sections : [];
    const sections: { key: string; heading: string; guidance: string }[] = [];
    for (const raw of rows) {
      if (typeof raw !== 'object' || raw === null) continue;
      const row = raw as Record<string, unknown>;
      const heading = flatten(row.heading, 60);
      if (heading === '') continue;
      // THE SLUG IS OURS. Never the model's words and never the owner's -- it decides a property
      // name in the schema handed to the API, so it can only ever be s1...sn.
      sections.push({ key: `s${sections.length + 1}`, heading, guidance: flatten(row.guidance, 200) });
      if (sections.length === MAX_SECTIONS) break;
    }
    if (sections.length === 0) return reply({ ok: false, message: 'Gyan could not find any sections in that.' }, 400);

    const tokensIn = (res.usage?.input_tokens ?? 0) + (res.usage?.cache_read_input_tokens ?? 0);
    const tokensOut = res.usage?.output_tokens ?? 0;
    const cost =
      Math.round(((tokensIn / 1_000_000) * USD_PER_MTOK_IN + (tokensOut / 1_000_000) * USD_PER_MTOK_OUT) * 1_000_000) /
      1_000_000;

    // Written down like every other Claude call. No meeting is involved, so meeting_id is null,
    // exactly as an Ask question's row is.
    await admin.rpc('log_template_cost', { p_account_id: accountId, p_tokens: tokensIn + tokensOut, p_cost: cost });

    return reply({ ok: true, name: flatten(parsed.name, 60) || 'My template', sections });
  } catch (e) {
    if (e instanceof Anthropic.APIError && typeof e.status === 'number') {
      const status = e.status;
      console.error('summary-template: the writing service refused with status', status);
    }
    return reply({ ok: false, message: 'Gyan could not turn that into sections just now.' }, 502);
  }
});

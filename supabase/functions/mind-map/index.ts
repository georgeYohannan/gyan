// Supabase server function: draws the mind map for one note.
// Runs on Supabase's servers, so the Anthropic key never reaches the app.
// The key is the same one summaries use:  supabase secrets set ANTHROPIC_API_KEY=...
//
// WHEN THIS IS CALLED. Only when somebody opens a note's Mind map tab and there is no map yet,
// or presses Regenerate. The founder chose that over drawing one for every note (2026-12-09),
// because a map costs about the same again as a summary and most notes are never opened as one.
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  RATE_LIMIT_MESSAGE,
  RateLimited,
  UUID,
  corsFor,
  isOurOwnServer,
  pickKey,
  underRateLimit,
} from '../_shared/guard.ts';
import { MESSAGES, messageForStatus, MIND_MAP_SCHEMA, MindMapError } from './claude.ts';
import { runMindMap, type Ask, type Reply } from './pipeline.ts';
import {
  CLAUDE_EFFORT,
  CLAUDE_MAX_TOKENS,
  CLAUDE_MODEL,
  MAX_INPUT_TOKENS,
  USD_PER_MTOK_IN,
  USD_PER_MTOK_OUT,
  USE_REFUSAL_FALLBACK,
} from './settings.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Response | Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const BUCKET = 'notes-files';

/** The request we send Claude. Same for the real call and for counting tokens first. */
function requestFor(ask: Ask) {
  return {
    model: CLAUDE_MODEL,
    system: ask.system,
    messages: [{ role: 'user' as const, content: ask.user }],
  };
}

/** Turns an Anthropic problem into a plain message a person can read. */
function toMindMapError(e: unknown): Error {
  if (e instanceof Anthropic.APIError && typeof e.status === 'number') {
    // THE NUMBER ONLY, never the service's own wording -- that can quote the request, and the
    // request holds the meeting. The number is here because without it a refused request is
    // invisible: the reason below is worked out, shown to nobody, and thrown away by
    // fail_mind_map, so the screen can only say "could not be drawn". That is how a rejected
    // schema cost an afternoon on 2026-12-10. A status in the log names the next one in seconds.
    const status = e.status;
    console.error('mind map: the writing service refused with status', status);
    return new MindMapError(messageForStatus(status));
  }
  if (e instanceof Anthropic.APIConnectionError) return new MindMapError(MESSAGES.busy);
  return e instanceof Error ? e : new MindMapError(MESSAGES.unknown);
}

/** Asks Claude for the map, in the strict shape from claude.ts. */
function makeCaller(client: Anthropic) {
  return async function call(ask: Ask): Promise<Reply> {
    const base = {
      ...requestFor(ask),
      max_tokens: CLAUDE_MAX_TOKENS,
      // effort sets how hard the model thinks; format makes it answer in our exact shape.
      output_config: { effort: CLAUDE_EFFORT, format: { type: 'json_schema' as const, schema: MIND_MAP_SCHEMA } },
    };
    try {
      // With the fallback on, a rare safety decline is retried on another model inside this call.
      const res = USE_REFUSAL_FALLBACK
        ? await client.beta.messages.create({
            ...base,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
          })
        : await client.messages.create(base);

      const text = (res.content ?? [])
        .filter((block: { type: string }) => block.type === 'text')
        .map((block: { text: string }) => block.text)
        .join('');
      return {
        text,
        refused: res.stop_reason === 'refusal',
        tokensIn: (res.usage?.input_tokens ?? 0) + (res.usage?.cache_read_input_tokens ?? 0),
        tokensOut: res.usage?.output_tokens ?? 0,
      };
    } catch (e) {
      throw toMindMapError(e);
    }
  };
}

/** Counts the tokens of a request before we send it, so a huge note is refused, never cut short. */
function makeCounter(client: Anthropic) {
  return async function countTokens(ask: Ask): Promise<number> {
    try {
      const res = await client.messages.countTokens(requestFor(ask));
      return res.input_tokens ?? 0;
    } catch {
      // If counting is not available, let the request itself decide. We still never cut text off.
      return 0;
    }
  };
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

  let meetingId: string | undefined;
  let bodyUserId: string | undefined;
  let wantedLanguage: string | undefined;
  try {
    const body = (await req.json()) ?? {};
    meetingId = body.meeting_id;
    bodyUserId = body.user_id;
    wantedLanguage = typeof body.language === 'string' ? body.language : undefined;
  } catch {
    /* handled below */
  }
  if (!meetingId || !UUID.test(meetingId)) return reply({ error: 'bad_request' }, 400);

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // 1. Who is calling? Either a signed-in person, or one of our own server functions.
  // The second door is here only so the same shape as every other function is kept; nothing in
  // Gyan calls this one from the server today. It widens nothing: the caller must name the
  // person it acts for, and claim_mind_map still checks in SQL that that person is on the
  // note's account.
  let userId: string;
  let accountId: string | null = null;
  let language = wantedLanguage ?? null;
  if (await isOurOwnServer(authHeader, secretKey)) {
    if (!bodyUserId || !UUID.test(bodyUserId)) return reply({ error: 'bad_request' }, 400);
    userId = bodyUserId;
    const { data: note } = await admin.from('meetings').select('account_id').eq('id', meetingId).maybeSingle();
    accountId = (note as { account_id?: string } | null)?.account_id ?? null;
  } else {
    // A person. Ask with THEIR login, so the database rules decide what they may see.
    const asUser = createClient(url, publicKey, { global: { headers: { Authorization: authHeader } } });
    const { data: auth, error: authError } = await asUser.auth.getUser();
    if (authError || !auth.user) return reply({ error: 'not_signed_in' }, 401);
    userId = auth.user.id;
    const { data: visible } = await asUser.from('meetings').select('id, account_id').eq('id', meetingId).maybeSingle();
    if (!visible) return reply({ error: 'not_allowed' }, 403);
    accountId = (visible as { account_id?: string }).account_id ?? null;

    // The map is written in the language this person reads, which is a column on their own
    // profile rather than anything the app sends. The app may ask for a language in the body,
    // but their profile wins, so a hand-made request cannot buy a map in a language nobody
    // wanted. A map per language is what the unique index on mind_maps allows.
    const { data: profile } = await asUser.from('profiles').select('preferred_language').eq('id', userId).maybeSingle();
    language = (profile as { preferred_language?: string | null } | null)?.preferred_language ?? language;
  }

  // 2. Has this person had their turn for the hour? Counted BEFORE anything is spent. Every
  // number comes from the security_settings table, never from this file.
  try {
    await underRateLimit(admin, 'mind_map', userId, accountId);
  } catch (e) {
    if (e instanceof RateLimited) return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
    throw e;
  }

  // 3. Take the lock. Only one run can win, so we never pay for two maps of the same note.
  // The note's STATUS does not change: a Ready note stays Ready while its map is drawn.
  const { data: claimed, error: claimError } = await admin
    .rpc('claim_mind_map', { p_meeting_id: meetingId, p_user_id: userId, p_language: language ?? 'en' })
    .single<{ source: string; file_path: string | null; language: string }>();
  if (claimError || !claimed) {
    const m = claimError?.message ?? '';
    if (m.includes('wrong_status')) return reply({ error: 'already_started' }, 409);
    if (m.includes('no_transcript')) return reply({ error: 'no_transcript', message: MESSAGES.noWords }, 400);
    return reply({ error: 'not_allowed' }, 403);
  }

  // 4. No key means Gyan cannot draw maps at all. Let the lock go and say so, rather than
  // leaving a tab spinning for ever.
  if (!anthropicKey) {
    await admin.rpc('fail_mind_map', { p_meeting_id: meetingId, p_message: MESSAGES.notSetUp });
    return reply({ error: 'server_not_set_up', message: MESSAGES.notSetUp }, 500);
  }

  // 5. Do the slow work in the background and answer now. The tab watches the map row and
  // shows it the moment it appears, so walking away from the screen does not lose the work.
  const client = new Anthropic({ apiKey: anthropicKey });
  const work = runMindMap({
    admin,
    meetingId,
    accountId: accountId ?? undefined,
    source: claimed.source,
    filePath: claimed.file_path,
    language: claimed.language,
    bucket: BUCKET,
    maxInputTokens: MAX_INPUT_TOKENS,
    usdPerMtokIn: USD_PER_MTOK_IN,
    usdPerMtokOut: USD_PER_MTOK_OUT,
    call: makeCaller(client),
    countTokens: makeCounter(client),
  });
  EdgeRuntime.waitUntil(work);

  return reply({ status: 'drawing', language: claimed.language }, 202);
});

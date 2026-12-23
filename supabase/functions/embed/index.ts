// Supabase server function: Gyan's "by meaning" half.
//
// It does three jobs, which sound different and are the same one thing -- turning words into
// numbers with a key that must never reach the app:
//
//   1. { meeting_id }        build one note's passages. Called by `summarize` the moment a note
//                            becomes Ready, in the background, so new notes index themselves.
//   2. { query, ... }        search by meaning. Embeds the words somebody typed and then asks
//                            find_chunks AS THAT PERSON, so the database rules decide what they
//                            may see. One round trip, and the key stays here.
//   3. { backfill: true }    work through the notes that have no passages yet. The one command
//                            in docs/testing/prompt-16.md, and safe to run again at any time.
//
// Set the key once with:  supabase secrets set OPENAI_API_KEY=...   (see docs/testing/prompt-16.md)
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
import { EMBED_MESSAGES, EmbeddingError, embedBatch, embedOne, embeddingKey } from '../_shared/embeddings.ts';
import { runBackfill, runEmbed } from './pipeline.ts';
import {
  BACKFILL_BATCH,
  BATCH_SIZE,
  EMBED_DIMENSIONS,
  EMBED_MODEL,
  MAX_QUERY_LENGTH,
  USD_PER_MTOK,
} from './settings.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Response | Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const BUCKET = 'notes-files';

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = pickKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const openAiKey = embeddingKey();
  const authHeader = req.headers.get('Authorization');
  if (!url || !publicKey || !secretKey) return reply({ error: 'server_not_set_up' }, 500);
  if (!authHeader) return reply({ error: 'not_signed_in' }, 401);

  let body: Record<string, unknown> = {};
  try {
    body = ((await req.json()) ?? {}) as Record<string, unknown>;
  } catch {
    /* handled below */
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });
  const ours = await isOurOwnServer(authHeader, secretKey);

  const embedOptions = { model: EMBED_MODEL, dimensions: EMBED_DIMENSIONS, apiKey: openAiKey };

  // ---------------------------------------------------------------------------
  // 3. The backfill. Our own server only, because it spends money across every account.
  // ---------------------------------------------------------------------------
  if (body.backfill === true) {
    if (!ours) return reply({ error: 'not_allowed' }, 403);
    if (!openAiKey) return reply({ error: 'server_not_set_up', message: EMBED_MESSAGES.notSetUp }, 500);

    const limit = typeof body.limit === 'number' ? Math.min(Math.max(body.limit, 1), 50) : BACKFILL_BATCH;
    try {
      const done = await runBackfill(
        {
          admin,
          bucket: BUCKET,
          model: EMBED_MODEL,
          batchSize: BATCH_SIZE,
          usdPerMtok: USD_PER_MTOK,
          embed: (texts) => embedBatch(texts, embedOptions),
        },
        limit,
      );
      // `looked` is what tells the founder whether to run it again: more than zero means there
      // may be more waiting, zero means everything is indexed.
      return reply({ ok: true, ...done, more: done.looked === limit });
    } catch (e) {
      console.error('backfill failed', e instanceof Error ? e.name : 'error');
      return reply({ ok: false, message: e instanceof EmbeddingError ? e.message : EMBED_MESSAGES.unknown }, 502);
    }
  }

  // ---------------------------------------------------------------------------
  // 1. Build one note's passages. Our own server only: `summarize` calls this when a note
  //    becomes Ready. Nobody is waiting, so it answers at once and works in the background.
  // ---------------------------------------------------------------------------
  const meetingId = typeof body.meeting_id === 'string' ? body.meeting_id : undefined;
  if (meetingId) {
    if (!ours) return reply({ error: 'not_allowed' }, 403);
    if (!UUID.test(meetingId)) return reply({ error: 'bad_request' }, 400);
    if (!openAiKey) {
      // No key means Gyan cannot index at all. Say so in the log and leave the note alone --
      // it is Ready, it has everything else, and keyword search still finds it.
      console.error('no embedding key, so', meetingId, 'was not indexed');
      return reply({ error: 'server_not_set_up', message: EMBED_MESSAGES.notSetUp }, 500);
    }

    // THE INDEXING PATH IS COUNTED TOO, now. Added 2026-12-22 by the second audit.
    //
    // This was the one paid path in Gyan with no limit on it at all. The SEARCH path below has
    // always had one; this one had `isOurOwnServer` and nothing else -- and `summarize` fires it
    // automatically for every note that becomes Ready, up to eight paid OpenAI requests a note
    // (MAX_CHUNKS_PER_NOTE / BATCH_SIZE), with no per-account ceiling of any kind.
    //
    // It is counted against the note's own ACCOUNT and against nobody in particular, because
    // there is no person here: a note indexes itself. A limit that counted it against whoever
    // happened to upload would punish the wrong thing.
    //
    // IT IS COUNTED BEFORE THE WORK IS STARTED, not inside it. Once `waitUntil` has the work, the
    // answer has already gone back and there is nothing left to refuse with.
    const { data: note } = await admin
      .from('meetings')
      .select('account_id')
      .eq('id', meetingId)
      .maybeSingle();
    const forAccount = (note as { account_id?: string } | null)?.account_id ?? null;
    try {
      await underRateLimit(admin, 'embed', null, forAccount);
    } catch (e) {
      if (e instanceof RateLimited) {
        // 429, and the note is LEFT ALONE rather than failed. It is Ready, it has its transcript
        // and its summary, and keyword search still finds it -- exactly what happens when there
        // is no embedding key at all. Being findable by meaning is the only thing missing, and
        // the backfill door can give it that later.
        console.error('indexing', meetingId, 'was put off: the account is over its embed limit');
        return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
      }
      throw e;
    }

    EdgeRuntime.waitUntil(
      runEmbed({
        admin,
        meetingId,
        bucket: BUCKET,
        model: EMBED_MODEL,
        batchSize: BATCH_SIZE,
        usdPerMtok: USD_PER_MTOK,
        embed: (texts) => embedBatch(texts, embedOptions),
      }),
    );
    return reply({ status: 'indexing' }, 202);
  }

  // ---------------------------------------------------------------------------
  // 2. Search by meaning.
  // ---------------------------------------------------------------------------
  const asked = typeof body.query === 'string' ? body.query.trim() : '';
  if (asked === '') return reply({ error: 'bad_request' }, 400);
  if (asked.length > MAX_QUERY_LENGTH) return reply({ ok: false, message: EMBED_MESSAGES.tooLong }, 400);

  // A person. Ask with THEIR login, so the database rules decide what they may see -- the same
  // shape the chat function uses for find_ask_notes, and the reason find_chunks is
  // `security invoker` rather than a function with a check of its own.
  const asUser = createClient(url, publicKey, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authError } = await asUser.auth.getUser();
  if (authError || !auth.user) return reply({ error: 'not_signed_in' }, 401);
  const userId = auth.user.id;

  const { data: member } = await asUser.from('account_members').select('account_id').eq('user_id', userId).limit(1);
  const accountId = (member as { account_id?: string }[] | null)?.[0]?.account_id ?? null;

  try {
    await underRateLimit(admin, 'embed', userId, accountId);
  } catch (e) {
    if (e instanceof RateLimited) return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
    throw e;
  }

  if (!openAiKey) return reply({ ok: false, message: EMBED_MESSAGES.notSetUp }, 500);

  let vector: number[];
  let tokens = 0;
  try {
    const got = await embedOne(asked, embedOptions);
    vector = got.vectors[0];
    tokens = got.tokens;
  } catch (e) {
    console.error('could not embed a search', e instanceof Error ? e.name : 'error');
    return reply({ ok: false, message: e instanceof EmbeddingError ? e.message : EMBED_MESSAGES.unknown }, 502);
  }

  const filters = (body.filters ?? {}) as Record<string, unknown>;
  const { data, error } = await asUser.rpc('find_chunks', {
    // A vector goes over as its own text form. PostgREST has no vector of its own to send, so a
    // JSON array would arrive as an array and be refused; "[0.1,0.2,...]" is what the type reads.
    p_embedding: JSON.stringify(vector),
    p_query: asked,
    p_from: typeof filters.from === 'string' ? filters.from : null,
    p_to: typeof filters.to === 'string' ? filters.to : null,
    p_statuses: Array.isArray(filters.statuses) && filters.statuses.length > 0 ? filters.statuses : null,
    p_sources: Array.isArray(filters.sources) && filters.sources.length > 0 ? filters.sources : null,
    p_open_actions: filters.open_actions === true,
    p_limit: typeof body.limit === 'number' ? body.limit : 10,
    p_offset: typeof body.offset === 'number' ? body.offset : 0,
  });

  if (error) {
    // The CODE, never the message. A database error's own wording can quote the query, and the
    // query holds what somebody searched for -- which in Gyan is a line out of a meeting.
    // __tests__/server-logging-test.ts is what holds this rule down across every function.
    console.error('a search by meaning failed', (error as { code?: string }).code ?? 'unknown');
    return reply({ ok: false, message: EMBED_MESSAGES.unknown }, 502);
  }

  // The cost of embedding a search is logged against the account, the same as every other call
  // Gyan pays for. It is a fraction of a cent, and a cost nobody can see is a cost nobody can
  // control.
  if (accountId) {
    EdgeRuntime.waitUntil(
      Promise.resolve(
        admin.rpc('record_search_cost', {
          p_account_id: accountId,
          p_tokens: tokens,
          p_cost: (tokens / 1_000_000) * USD_PER_MTOK,
        }),
      ).catch(() => undefined),
    );
  }

  return reply({ ok: true, results: data ?? [] });
});

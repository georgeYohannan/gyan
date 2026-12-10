-- Search by meaning: the chunks table, at last, and the two functions that read it.
--
-- WHAT WAS MISSING. `docs/data-model.md` has listed a `chunks` table since the first week and it
-- has never existed, because it needs a vector size and the vector size depends on which
-- embedding model Gyan uses -- an open decision since 2026-11-16. Without it, searching finds a
-- note where somebody SAID a word, never a note about the same thing worded differently. Asking
-- about "cost" has never reached a meeting that only ever said "pricing". `docs/product-spec.md`
-- feature 7 has been marked part built for that reason, and the help text apologises for it.
--
-- THE DECISION, made with the founder on 2026-12-09: OpenAI `text-embedding-3-large`, asked for
-- 1024 numbers per passage. Chosen on PRIVACY rather than on price or benchmark. OpenAI's own
-- pages say they do not train on API data by default, retain for 30 days, offer zero retention
-- and will sign a BAA. Voyage was cheaper and claims better multilingual quality and was turned
-- down because its pages read the way Deepgram's did in November: storage and training as a
-- one-way opt-out, with its terms and security pages both returning 404. Cost is not a factor
-- for any of them -- about a sixth of a cent per hour-long meeting, against 31 cents for
-- Deepgram and 4 to 6 cents for the Claude summary on that same hour.
--
-- WHY 1024 AND NOT ITS FULL 3072. Three reasons, in order. Postgres can index a `vector` of up
-- to 2,000 dimensions directly; above that needs a `halfvec` cast in the index, which is a
-- workaround to carry for ever. 1024 numbers is 4 KB a passage, about 140 KB for an hour-long
-- meeting, and the free Supabase database is 500 MB. And the model supports being asked for
-- fewer on purpose. What that costs in quality is not something OpenAI publishes, which is
-- written down in docs/decisions.md rather than guessed at here.
--
-- WHAT THIS CHANGES
--   1. The `vector` extension, in the `extensions` schema Supabase's own docs recommend.
--   2. `public.chunks`: one row per passage of about 90 seconds, with its embedding AND its own
--      tsvector, so the word half and the meaning half of a search live in one table.
--   3. Three columns on `meetings`: the lock, whether it is done, and which model did it.
--   4. Four server-only functions: claim, save, fail, and "which notes still need this".
--   5. Two functions the app may call: `find_chunks` for the Search screen and
--      `find_ask_chunks` for Ask. Both `security invoker`, like `find_notes`.
--   6. `retranscribe` throws the chunks away too, for the reason it throws the summary away.
--
-- It adds things. The only thing it deletes is inside retranscribe, which already deleted five
-- other things built from a transcript that is being replaced.

-- ---------------------------------------------------------------------------
-- 1. The extension.
--
-- In `extensions`, which is where Supabase's own pgvector guide puts it, and which also keeps
-- every function here honest: with `set search_path = ''` pinned on all of them, the type has
-- to be written `extensions.vector` and the operators `OPERATOR(extensions.<=>)` out loud.
-- That is not decoration. An unqualified `<=>` simply does not resolve with an empty search
-- path, and the failure is at query time rather than at migration time.
-- ---------------------------------------------------------------------------
create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- 2. The chunks.
-- ---------------------------------------------------------------------------
create table public.chunks (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  -- Denormalised on purpose. Every search filters by it, and a join to meetings on every row of
  -- a vector scan is the difference between a fast search and a slow one. audit_log and
  -- bot_attempts carry the account the same way and for the same reason.
  account_id uuid not null references public.accounts (id) on delete cascade,
  -- Where this passage sits in the note, counting from 0.
  idx integer not null,
  start_ms integer not null,
  end_ms integer not null,
  -- Who was speaking, when it was one person for the whole passage. Null when it was several.
  speaker_label text,
  -- THE LINE THIS PASSAGE STARTS AT, as text rather than a uuid. A recording's lines have uuid
  -- ids; a pasted-text note has no lines at all and its paragraphs carry made-up ids like 'p1'.
  -- This is the value that goes into "?line=" to open a note at a moment, and that path has
  -- always taken both. A uuid column here would quietly exclude every pasted note.
  first_segment_id text,
  text text not null,
  -- What this passage cost to embed, kept so Ask can fit as many passages as will go into one
  -- request without counting them all again.
  token_count integer,
  embedding extensions.vector(1024) not null,
  -- Which model made it. A model change is then something the database can SEE, rather than a
  -- silent mixture of old and new numbers that no longer mean the same thing.
  model text not null,
  created_at timestamptz not null default now(),
  unique (meeting_id, idx)
);

-- The words of the passage, tokenised twice: once for English, which knows word endings, and
-- once for everything else, which matches a word exactly. The same two-in-one column
-- `meetings.search_tsv` has carried since 2026-11-21, for the same reason -- and here it means
-- the word half of a blended search never has to leave this table.
alter table public.chunks
  add column search_tsv tsvector
  generated always as (
    to_tsvector('english', left(coalesce(text, ''), 200000)) ||
    to_tsvector('simple', left(coalesce(text, ''), 200000))
  ) stored;

create index chunks_meeting_id_idx on public.chunks (meeting_id);
create index chunks_account_id_idx on public.chunks (account_id);
create index chunks_search_tsv_idx on public.chunks using gin (search_tsv);
-- Cosine distance, which is what `<=>` is and what the embeddings are normalised for.
create index chunks_embedding_idx on public.chunks using hnsw (embedding extensions.vector_cosine_ops);

alter table public.chunks enable row level security;

-- Read only, and only your own account's notes. There is no insert, update or delete policy and
-- no write grant, so the only way a row gets here is through save_chunks below, which only the
-- server may call.
create policy "Read chunks of own meetings" on public.chunks
  for select to authenticated using ((select private.can_read_meeting(meeting_id)));

revoke all on public.chunks from anon, authenticated;
grant select on public.chunks to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Three columns on meetings.
-- ---------------------------------------------------------------------------
-- The lock, exactly as summary_started_at and mind_map_started_at are.
alter table public.meetings add column if not exists chunks_started_at timestamptz;
-- When the passages were last built. Null means this note cannot be found by meaning yet, which
-- is a thing the screen says out loud rather than a note that silently never turns up.
alter table public.meetings add column if not exists chunks_built_at timestamptz;
-- Which model built them, so moving model later is a question the database can answer.
alter table public.meetings add column if not exists chunks_model text;

-- The notes still waiting, newest first. Used by the one backfill command in the checklist.
create index meetings_needs_chunks_idx on public.meetings (created_at desc)
  where chunks_built_at is null;

-- ---------------------------------------------------------------------------
-- 4. Building them. Server only.
-- ---------------------------------------------------------------------------

-- Take the note. One run wins, and a run that died is picked up again after 3 minutes --
-- the same window and the same shape claim_summary has used since prompt 6.
create function public.claim_chunks(p_meeting_id uuid)
returns table (account_id uuid, source text, file_path text, status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
begin
  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  -- Only a note that has words. A note still being transcribed has nothing to cut up yet, and
  -- a failed note's words are whatever survived, which is still worth finding.
  if note.status not in ('ready', 'summarizing', 'failed') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  if note.chunks_started_at is not null
     and note.chunks_started_at > (pg_catalog.now() - interval '3 minutes') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  update public.meetings m
  set chunks_started_at = pg_catalog.now()
  where m.id = p_meeting_id
    and (m.chunks_started_at is null
         or m.chunks_started_at <= (pg_catalog.now() - interval '3 minutes'));
  if not found then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- The note's STATUS does not change. Passages are built beside a Ready note and it stays
  -- Ready throughout, so Home never shows a note as busy because it is being indexed.
  return query select note.account_id, note.source, note.file_path, note.status;
end;
$$;

-- Save the lot, in ONE step.
--
-- The delete and the insert are one transaction, so a half-built set of passages never exists
-- for a search to find. Running it again simply replaces what is there, which is what makes the
-- whole job safe to retry: the embed function can die at any point and the worst case is a note
-- that still has its old passages, or none.
create function public.save_chunks(
  p_meeting_id uuid,
  p_model text,
  p_chunks jsonb,
  p_tokens numeric,
  p_cost numeric
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  written integer;
begin
  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found or note.chunks_started_at is null then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  if p_chunks is null or pg_catalog.jsonb_typeof(p_chunks) <> 'array' then
    raise exception 'bad_chunks' using errcode = 'P0001';
  end if;

  delete from public.chunks c where c.meeting_id = p_meeting_id;

  insert into public.chunks
    (meeting_id, account_id, idx, start_ms, end_ms, speaker_label, first_segment_id, text, token_count, embedding, model)
  select
    p_meeting_id, note.account_id, x.idx, x.start_ms, x.end_ms, x.speaker_label,
    x.first_segment_id, x.text, x.token_count,
    -- A jsonb array of numbers prints as "[0.1, 0.2, ...]", which is exactly what a vector
    -- reads. Going through text is the documented way in and costs nothing here.
    x.embedding::text::extensions.vector(1024),
    p_model
  from pg_catalog.jsonb_to_recordset(p_chunks)
    as x(idx integer, start_ms integer, end_ms integer, speaker_label text,
         first_segment_id text, text text, token_count integer, embedding jsonb);
  get diagnostics written = row_count;

  update public.meetings m
  set chunks_started_at = null,
      chunks_built_at = pg_catalog.now(),
      chunks_model = p_model
  where m.id = p_meeting_id;

  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (note.account_id, p_meeting_id, 'embedding', 'openai', p_tokens, p_cost);

  return written;
end;
$$;

-- Problem: let the lock go, and NOTHING ELSE.
--
-- THIS IS THE WHOLE "a failure does not break the note" REQUIREMENT, said in SQL rather than
-- left as a habit. A note with no passages is a note that keyword search still finds, that still
-- has its summary, its transcript, its to-dos, its chat and its mind map. It simply cannot be
-- found by meaning yet, and the screen says so. Compare fail_summary, which marks the note
-- Failed, because there the summary IS the note.
create function public.fail_chunks(p_meeting_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Taken for the sake of the shape every other fail_* has, and so that a caller cannot be
  -- tempted to write it somewhere it would be read as the note having failed.
  perform left(coalesce(p_message, ''), 300);
  update public.meetings m
  set chunks_started_at = null
  where m.id = p_meeting_id;
end;
$$;

-- Which notes still need doing. The backfill asks this, does a few, and asks again, so it is
-- resumable by construction: stop it half way and the next run picks up where it left off.
create function public.notes_needing_chunks(p_limit integer default 20, p_model text default null)
returns table (id uuid, account_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 200);
begin
  return query
  select m.id, m.account_id
  from public.meetings m
  where m.status in ('ready', 'summarizing', 'failed')
    and (m.chunks_built_at is null
         -- A note built by a different model is as good as not built: the numbers from two
         -- models do not mean the same thing and cannot be compared to one another.
         or (p_model is not null and m.chunks_model is distinct from p_model))
    and (m.chunks_started_at is null
         or m.chunks_started_at <= (pg_catalog.now() - interval '3 minutes'))
  order by m.created_at desc
  limit lim;
end;
$$;

revoke execute on function public.claim_chunks(uuid) from public, anon, authenticated;
revoke execute on function public.save_chunks(uuid, text, jsonb, numeric, numeric) from public, anon, authenticated;
revoke execute on function public.fail_chunks(uuid, text) from public, anon, authenticated;
revoke execute on function public.notes_needing_chunks(integer, text) from public, anon, authenticated;
grant execute on function public.claim_chunks(uuid) to service_role;
grant execute on function public.save_chunks(uuid, text, jsonb, numeric, numeric) to service_role;
grant execute on function public.fail_chunks(uuid, text) to service_role;
grant execute on function public.notes_needing_chunks(integer, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Reading them.
-- ---------------------------------------------------------------------------

-- Ask pgvector to keep looking when a filter throws most of its answers away.
--
-- WHY THIS EXISTS. An index scan finds the nearest N rows and THEN the filters are applied, so
-- on a table holding every account's passages, a search of one account can come back with fewer
-- rows than it asked for -- pgvector's own documentation warns about exactly this shape, and
-- row level security is exactly this shape. Iterative scans make it keep going until it has
-- enough. It needs pgvector 0.8 or later, so it is attempted and not insisted upon: an older
-- version simply does not get it, and the over-fetching below covers that case anyway.
create function private.keep_looking()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.set_config('hnsw.iterative_scan', 'relaxed_order', true);
exception when others then
  null;
end;
$$;

grant execute on function private.keep_looking() to authenticated;

-- Search by meaning AND by words, blended.
--
-- `security invoker`, like `find_notes` and for the reason written down on 2026-11-21: the
-- caller's own row level security is what keeps accounts apart, which is stronger than a check
-- this function makes, because it cannot be edited later into seeing more than the person can.
-- The explicit is_account_member in the WHERE keeps the house argument as well.
--
-- THE BLEND is Reciprocal Rank Fusion, the shape Supabase's own hybrid search guide uses: each
-- passage scores 1/(k + its rank) in each of the two lists, and the two scores are added. It
-- needs no tuning against the sizes of two numbers that are not comparable (a cosine distance
-- and a ts_rank), which is the whole reason to rank rather than to score.
create function public.find_chunks(
  p_embedding extensions.vector(1024),
  p_query text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_statuses text[] default null,
  p_sources text[] default null,
  p_open_actions boolean default false,
  p_limit integer default 10,
  p_offset integer default 0
)
returns table (
  chunk_id uuid,
  meeting_id uuid,
  note_title text,
  note_created_at timestamptz,
  start_ms integer,
  end_ms integer,
  speaker_label text,
  first_segment_id text,
  snippet text,
  score real,
  total_count integer,
  note_count integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  asked text := nullif(btrim(coalesce(p_query, '')), '');
  q tsquery;
  lim integer := least(greatest(coalesce(p_limit, 10), 1), 30);
  skip integer := greatest(coalesce(p_offset, 0), 0);
  -- Four times what is asked for, from each half. The filters below cut the lists down, and a
  -- list that has been cut below the limit is a short page of results for no reason the person
  -- could understand.
  reach integer := least(lim * 4 + skip, 200);
  k constant real := 50;
  opts text := private.highlight_options();
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if p_embedding is null then
    raise exception 'no_question' using errcode = 'P0001';
  end if;

  perform private.keep_looking();

  if asked is not null then
    q := websearch_to_tsquery('english', asked) || websearch_to_tsquery('simple', asked);
    if q is null or q::text = '' then
      q := null;
    end if;
  end if;

  return query
  with allowed as (
    select c.id, c.meeting_id, c.start_ms, c.end_ms, c.speaker_label, c.first_segment_id,
           c.text, c.embedding, c.search_tsv, m.title, m.created_at
    from public.chunks c
    join public.meetings m on m.id = c.meeting_id
    where (select private.is_account_member(c.account_id))
      and (p_from is null or m.created_at >= p_from)
      and (p_to is null or m.created_at < p_to)
      and (p_statuses is null or m.status = any (p_statuses))
      and (p_sources is null or m.source = any (p_sources))
      and (not coalesce(p_open_actions, false) or m.open_action_count > 0)
  ),
  by_meaning as (
    select a.id, pg_catalog.row_number() over (
             order by a.embedding OPERATOR(extensions.<=>) p_embedding
           ) as rank
    from allowed a
    order by a.embedding OPERATOR(extensions.<=>) p_embedding
    limit reach
  ),
  by_words as (
    select a.id, pg_catalog.row_number() over (
             order by ts_rank_cd(a.search_tsv, q) desc
           ) as rank
    from allowed a
    where q is not null and a.search_tsv @@ q
    order by ts_rank_cd(a.search_tsv, q) desc
    limit reach
  ),
  blended as (
    select
      coalesce(m.id, w.id) as id,
      (coalesce(1.0 / (k + m.rank), 0.0) + coalesce(1.0 / (k + w.rank), 0.0))::real as score
    from by_meaning m
    full outer join by_words w on w.id = m.id
  ),
  -- Counted in a step of its own, NOT as a window function over the rows above.
  -- `count(distinct ...) over ()` is not something Postgres implements, and it fails when
  -- somebody searches rather than when this file is applied -- which is exactly how the live
  -- database check found it. The counts are over every match, not over the page, because what
  -- the screen says is "47 passages in 9 notes" and not "10 passages in 3 notes".
  counted as (
    select count(*)::integer as total_count,
           count(distinct a.meeting_id)::integer as note_count
    from blended b
    join allowed a on a.id = b.id
  )
  select
    a.id, a.meeting_id, a.title, a.created_at, a.start_ms, a.end_ms, a.speaker_label,
    a.first_segment_id,
    -- Marked with the two private-use characters, never with html: ts_headline's own default is
    -- <b> tags and Postgres' manual says plainly that its output is not safe to put in a page.
    -- With no words to mark, the opening of the passage is shown unmarked.
    case when q is null then left(a.text, 300)
         else ts_headline('english', a.text, q, opts) end,
    b.score, c.total_count, c.note_count
  from blended b
  join allowed a on a.id = b.id
  cross join counted c
  order by b.score desc, a.created_at desc, a.id desc
  limit lim
  offset skip;
end;
$$;

-- The same blend, for Ask: no filters, and the passage's own words rather than a snippet of
-- them, because what comes back goes into a prompt rather than onto a screen.
create function public.find_ask_chunks(
  p_embedding extensions.vector(1024),
  p_question text default null,
  p_limit integer default 24
)
returns table (
  chunk_id uuid,
  meeting_id uuid,
  note_title text,
  note_created_at timestamptz,
  start_ms integer,
  speaker_label text,
  first_segment_id text,
  text text,
  token_count integer,
  score real
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  asked text := nullif(btrim(coalesce(p_question, '')), '');
  q tsquery;
  lim integer := least(greatest(coalesce(p_limit, 24), 1), 60);
  reach integer := least(lim * 4, 240);
  k constant real := 50;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if p_embedding is null then
    raise exception 'no_question' using errcode = 'P0001';
  end if;

  perform private.keep_looking();

  if asked is not null then
    -- OR-ed, not AND-ed, the same way find_ask_notes treats a question: somebody asking a
    -- question in a sentence is not asking for every word of it to appear.
    q := private.ask_query(asked);
  end if;

  return query
  with allowed as (
    select c.id, c.meeting_id, c.start_ms, c.speaker_label, c.first_segment_id, c.text,
           c.token_count, c.embedding, c.search_tsv, m.title, m.created_at
    from public.chunks c
    join public.meetings m on m.id = c.meeting_id
    where (select private.is_account_member(c.account_id))
      and m.status <> 'failed'
  ),
  by_meaning as (
    select a.id, pg_catalog.row_number() over (
             order by a.embedding OPERATOR(extensions.<=>) p_embedding
           ) as rank
    from allowed a
    order by a.embedding OPERATOR(extensions.<=>) p_embedding
    limit reach
  ),
  by_words as (
    select a.id, pg_catalog.row_number() over (
             order by ts_rank_cd(a.search_tsv, q) desc
           ) as rank
    from allowed a
    where q is not null and a.search_tsv @@ q
    order by ts_rank_cd(a.search_tsv, q) desc
    limit reach
  ),
  blended as (
    select
      coalesce(m.id, w.id) as id,
      (coalesce(1.0 / (k + m.rank), 0.0) + coalesce(1.0 / (k + w.rank), 0.0))::real as score
    from by_meaning m
    full outer join by_words w on w.id = m.id
  )
  select
    a.id, a.meeting_id, a.title, a.created_at, a.start_ms, a.speaker_label, a.first_segment_id,
    a.text, a.token_count, b.score
  from blended b
  join allowed a on a.id = b.id
  order by b.score desc, a.created_at desc, a.start_ms asc
  limit lim;
end;
$$;

revoke execute on function public.find_chunks(
  extensions.vector, text, timestamptz, timestamptz, text[], text[], boolean, integer, integer
) from public, anon;
revoke execute on function public.find_ask_chunks(extensions.vector, text, integer) from public, anon;
grant execute on function public.find_chunks(
  extensions.vector, text, timestamptz, timestamptz, text[], text[], boolean, integer, integer
) to authenticated;
grant execute on function public.find_ask_chunks(extensions.vector, text, integer) to authenticated;

-- A search by meaning costs a fraction of a cent, and a cost nobody can see is a cost nobody
-- can control. It goes in the same table every other call Gyan pays for goes in, with no
-- meeting against it, the way `finish_ask_message` already writes a question that spans notes.
create function public.record_search_cost(p_account_id uuid, p_tokens numeric, p_cost numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_account_id is null then
    return;
  end if;
  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (p_account_id, null, 'embedding', 'openai', coalesce(p_tokens, 0), coalesce(p_cost, 0));
end;
$$;

revoke execute on function public.record_search_cost(uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.record_search_cost(uuid, numeric, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- 6. The limit on asking for embeddings, in the one table limits live in.
-- ---------------------------------------------------------------------------
insert into public.security_settings (kind, per_person_per_hour, per_account_per_hour, description)
values
  ('embed', 120, 400, 'Searching by meaning, and building a note''s passages. Each one embeds a little text.')
on conflict (kind) do nothing;

-- ---------------------------------------------------------------------------
-- 7. retranscribe throws the passages away too.
--
-- Same one-line kind of change as the mind map's, and the same reason: passages describe words
-- the note is about to stop having, and a passage left behind would be found by a search and
-- would open a note at a moment that no longer says what it said. Clearing `chunks_built_at`
-- puts the note back in the queue the backfill reads, so it is indexed again by itself.
-- Everything else below is the 2026-12-10 definition, copied unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.retranscribe(p_meeting_id uuid, p_user_id uuid, p_language text)
returns table (account_id uuid, file_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  wanted text;
begin
  wanted := nullif(btrim(coalesce(p_language, '')), '');
  if wanted is null then
    raise exception 'bad_language' using errcode = 'P0001';
  end if;

  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found
     or not exists (
       select 1 from public.account_members am
       where am.account_id = note.account_id and am.user_id = p_user_id
     ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if note.source not in ('upload', 'bot', 'browser') or note.file_path is null then
    raise exception 'no_audio' using errcode = 'P0001';
  end if;

  if note.status not in ('ready', 'failed') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  delete from public.transcript_segments ts where ts.meeting_id = p_meeting_id;
  delete from public.summaries s where s.meeting_id = p_meeting_id;
  delete from public.action_items ai where ai.meeting_id = p_meeting_id;
  delete from public.mind_maps mm where mm.meeting_id = p_meeting_id;
  delete from public.translations t where t.meeting_id = p_meeting_id;
  -- Added 2026-12-10, with the chunks table.
  delete from public.chunks c where c.meeting_id = p_meeting_id;

  update public.meetings m
  set status = 'transcribing',
      error_message = null,
      spoken_language = wanted,
      search_summary = null,
      search_transcript = null,
      mind_map_started_at = null,
      -- Back in the queue to be indexed again, and not findable by meaning until it has been.
      chunks_started_at = null,
      chunks_built_at = null,
      chunks_model = null
  where m.id = p_meeting_id and m.status in ('ready', 'failed');
  if not found then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  return query select note.account_id, note.file_path;
end;
$$;

revoke execute on function public.retranscribe(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.retranscribe(uuid, uuid, text) to service_role;

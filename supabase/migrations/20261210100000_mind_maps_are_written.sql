-- The mind map is written at last. The table has been waiting since day one.
--
-- WHAT WAS WRONG. `public.mind_maps` was created on 2026-11-16, given a read rule, and wired
-- into every delete path -- and NOTHING HAS EVER WRITTEN TO IT. `docs/data-model.md` lists the
-- mind map prompt as one of five, and it is the one of the five that was never built;
-- `src/app/(app)/(home)/note/[id].tsx` has carried the comment "Mind map comes later" since
-- prompt 5, and `docs/product-spec.md` feature 6 has been unbuilt for as long. A table with a
-- read rule and no writer looks finished from the schema and is a dead end from the app.
--
-- WHEN THE MAP IS WRITTEN. ON DEMAND -- the first time somebody opens the Mind map tab, and
-- again when they press Regenerate. The founder chose this on 2026-12-09 over writing one for
-- every note. `docs/data-model.md` step 3 said the map was written during Summarizing beside the
-- summary; that sentence is now wrong and is corrected in the same commit. The reason is money:
-- a map costs roughly the same again as the summary, and most notes are never opened as a map.
--
-- ONE MAP PER NOTE PER LANGUAGE. `mind_maps` already carries a `language` column, so a teammate
-- who reads Hindi gets a Hindi map without translating anything, and the unique index below is
-- what makes Regenerate replace a map instead of piling a second one beside it.
--
-- A MAP THAT FAILS MUST NEVER FAIL THE NOTE. This is the one place this migration differs in
-- shape from `claim_summary`/`finish_summary`/`fail_summary`, which it otherwise copies. The
-- summary IS the note, so `fail_summary` sets the note to Failed. A map is an extra view of a
-- note whose summary, transcript, to-dos and chat are all fine, so `fail_mind_map` clears the
-- lock and touches nothing else. Said in SQL rather than left as a habit.
--
-- WHAT THIS CHANGES
--   1. One new column on `meetings`: `mind_map_started_at`, the same lock `summary_started_at` is.
--   2. A unique index on `mind_maps (meeting_id, language)`.
--   3. Three server-only functions: claim, finish, fail.
--   4. A `security_settings` row, so the rate limit on building maps is a real number somebody
--      can change in the dashboard rather than a number written in code.
--   5. `public.retranscribe` is redefined to clear the new lock. This is the ONLY existing
--      function this file touches, and the single added line is explained where it sits.
--
-- It adds things and deletes nothing.

-- ---------------------------------------------------------------------------
-- 1. The lock.
-- The same column `summary_started_at` is, for the same two jobs: "somebody is already building
-- one of these, leave it alone", and "this one got stuck, let somebody pick it up again".
-- ---------------------------------------------------------------------------
alter table public.meetings add column if not exists mind_map_started_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. One map per note per language.
-- Without this, Regenerate would leave the old map sitting beside the new one and the screen
-- would have to guess which was meant.
-- ---------------------------------------------------------------------------
create unique index if not exists mind_maps_one_per_note_per_language_idx
  on public.mind_maps (meeting_id, language);

-- ---------------------------------------------------------------------------
-- 3. Start a map. One step, so two taps can never pay for two maps.
--
-- Allowed from: 'ready' (the normal case -- somebody opened the tab), 'summarizing' (a note
-- whose summary is still being written already has its transcript, so a map can be built from
-- it), and 'failed' (a note whose SUMMARY failed still has a transcript worth mapping).
-- Deliberately NOT allowed from 'queued' or any of the bot's live phases: there are no words yet.
-- ---------------------------------------------------------------------------
create function public.claim_mind_map(p_meeting_id uuid, p_user_id uuid, p_language text)
returns table (account_id uuid, source text, file_path text, language text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  wanted text;
begin
  wanted := pg_catalog.lower(pg_catalog.btrim(coalesce(p_language, '')));
  if wanted = '' then
    wanted := 'en';
  end if;

  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found
     or not exists (
       select 1 from public.account_members am
       where am.account_id = note.account_id and am.user_id = p_user_id
     ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if note.status not in ('ready', 'summarizing', 'failed') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- Somebody else started one less than 3 minutes ago. Leave it alone. The same window
  -- claim_summary uses, and for the same reason: a server stopped halfway must not lock a note
  -- out for ever.
  if note.mind_map_started_at is not null
     and note.mind_map_started_at > (pg_catalog.now() - interval '3 minutes') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- There has to be something to map. A pasted-text note has no transcript lines and its words
  -- live in its file, so it is allowed through on its file_path instead.
  if note.source = 'text' then
    if note.file_path is null then
      raise exception 'no_transcript' using errcode = 'P0001';
    end if;
  elsif not exists (select 1 from public.transcript_segments s where s.meeting_id = p_meeting_id) then
    raise exception 'no_transcript' using errcode = 'P0001';
  end if;

  -- Taking the lock is the atomic step. Note that the note's STATUS does not change: a map is
  -- built beside a Ready note and the note stays Ready throughout, so Home never shows a note
  -- as busy because somebody opened its map.
  update public.meetings m
  set mind_map_started_at = pg_catalog.now()
  where m.id = p_meeting_id
    and (m.mind_map_started_at is null
         or m.mind_map_started_at <= (pg_catalog.now() - interval '3 minutes'));
  if not found then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- A map is NOT counted against the monthly meeting limit. The meeting was already counted when
  -- the note became Ready, and looking at one from a different angle is not another meeting.
  return query select note.account_id, note.source, note.file_path, wanted;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Done: save the tree, and log what it cost.
--
-- IT REFUSES WHEN THE LOCK HAS BEEN CLEARED. That is not belt-and-braces; it is the guard
-- against one real sequence: somebody opens the map, and while Claude is still writing it they
-- press "Transcribe again as...". `retranscribe` throws the old transcript away and clears this
-- lock (see section 7), so this function then refuses rather than saving a map of words the
-- note no longer contains.
-- ---------------------------------------------------------------------------
create function public.finish_mind_map(
  p_meeting_id uuid,
  p_language text,
  p_tree jsonb,
  p_tokens numeric,
  p_cost numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
begin
  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found or note.mind_map_started_at is null then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  if p_tree is null or pg_catalog.jsonb_typeof(p_tree) <> 'object' then
    raise exception 'bad_tree' using errcode = 'P0001';
  end if;

  insert into public.mind_maps (meeting_id, language, tree)
  values (p_meeting_id, p_language, p_tree)
  on conflict (meeting_id, language) do update set tree = excluded.tree;

  update public.meetings m
  set mind_map_started_at = null
  where m.id = p_meeting_id;

  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (note.account_id, p_meeting_id, 'mind_map', 'anthropic', p_tokens, p_cost);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Problem: let the lock go, and NOTHING ELSE.
--
-- Read this next to `fail_summary`, which sets the note to Failed. The difference is the whole
-- point. A summary IS the note. A map is one more way of looking at a note whose summary,
-- transcript, to-dos and chat are all fine, so a map that could not be written must leave a
-- Ready note Ready. The message goes back to the person who pressed the button and is not
-- written onto the note, because `meetings.error_message` is shown as the note having failed.
-- ---------------------------------------------------------------------------
create function public.fail_mind_map(p_meeting_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- p_message is taken for the sake of the same shape every other fail_* has, and so a caller
  -- cannot be tempted to write it somewhere it would be read as the note failing.
  perform left(coalesce(p_message, ''), 300);
  update public.meetings m
  set mind_map_started_at = null
  where m.id = p_meeting_id;
end;
$$;

-- Only the server may run these three. The app reads `mind_maps` through its existing
-- "Read mind maps of own meetings" rule and writes nothing.
revoke execute on function public.claim_mind_map(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.finish_mind_map(uuid, text, jsonb, numeric, numeric) from public, anon, authenticated;
revoke execute on function public.fail_mind_map(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_mind_map(uuid, uuid, text) to service_role;
grant execute on function public.finish_mind_map(uuid, text, jsonb, numeric, numeric) to service_role;
grant execute on function public.fail_mind_map(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 6. The limit on building maps, in the one table every limit lives in.
--
-- Generous on purpose, like every other row here: this exists to stop a bug or a bored person
-- running up a bill, not to get in the way. A map is about the price of a summary, so the
-- numbers match 'summarize'.
-- ---------------------------------------------------------------------------
insert into public.security_settings (kind, per_person_per_hour, per_account_per_hour, description)
values
  ('mind_map', 30, 120, 'Writing a note''s mind map. Costs money per note, about the same as its summary.')
on conflict (kind) do nothing;

-- ---------------------------------------------------------------------------
-- 7. retranscribe lets the map lock go too.
--
-- This is the only existing function this file changes, and the change is ONE LINE:
-- `mind_map_started_at = null` in the update at the end. Everything else below is the
-- 2026-12-01 definition, copied unchanged.
--
-- WHY IT MATTERS. retranscribe already deletes the note's mind maps, because they describe words
-- the note is about to stop having. Until now there was no lock to clear. With one, a map being
-- written at the moment somebody re-transcribes would finish afterwards and insert itself as a
-- map of the discarded transcript. Clearing the lock here is what makes `finish_mind_map`'s
-- refusal above fire, so the stale map is dropped on the floor where it belongs.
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

  -- The same rule claim_transcription uses: there has to be a recording to listen to again.
  -- A pasted-text note has no audio and never will. 'browser' added in prompt 14.6.
  if note.source not in ('upload', 'bot', 'browser') or note.file_path is null then
    raise exception 'no_audio' using errcode = 'P0001';
  end if;

  -- Only a note that has finished one way or the other. A note mid-flight is left alone, so
  -- two taps cannot have two transcripts running over each other.
  if note.status not in ('ready', 'failed') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- Everything built from the old words. The order does not matter; none of them reference
  -- each other.
  delete from public.transcript_segments ts where ts.meeting_id = p_meeting_id;
  delete from public.summaries s where s.meeting_id = p_meeting_id;
  delete from public.action_items ai where ai.meeting_id = p_meeting_id;
  delete from public.mind_maps mm where mm.meeting_id = p_meeting_id;
  -- A translation is bought once and kept for ever, so one of the OLD words would otherwise sit
  -- there for the life of the note, looking like a translation of the new transcript.
  delete from public.translations t where t.meeting_id = p_meeting_id;

  -- The search columns are plain text that feeds the generated tsvector. finish_transcription
  -- and finish_summary write them again; emptying them means a note being redone cannot be
  -- found by words it no longer contains.
  update public.meetings m
  set status = 'transcribing',
      error_message = null,
      spoken_language = wanted,
      search_summary = null,
      search_transcript = null,
      -- Added 2026-12-10. Lets go of the map lock, so a map still being written for the OLD
      -- transcript is refused by finish_mind_map instead of saving itself over the new one.
      mind_map_started_at = null
  where m.id = p_meeting_id and m.status in ('ready', 'failed');
  if not found then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  return query select note.account_id, note.file_path;
end;
$$;

revoke execute on function public.retranscribe(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.retranscribe(uuid, uuid, text) to service_role;

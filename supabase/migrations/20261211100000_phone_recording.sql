-- ===========================================================================
-- PROMPT 17: recording the people in the room with you, on the phone's own microphone.
-- ===========================================================================
-- 'phone' has been a legal meetings.source since the very first migration, on 2026-11-16, and
-- nothing has ever written one. docs/product-spec.md feature 2 has promised it for as long.
-- This migration is what lets one exist, and it is deliberately small: four changes, one of
-- which is the whole point and three of which are plumbing.
--
-- WHY THERE IS NO NEW TABLE. browser_recordings was given a side table on 2026-11-30 with the
-- reasoning that every column on it -- the consent, the piece count, the seconds, the container,
-- what the plan allowed, how it ended -- "is meaningless for an upload, A PHONE RECORDING and
-- pasted text". That sentence named this feature, and every one of those twelve columns turns out
-- to mean exactly the same thing for a phone recording as for a browser one. A second
-- near-identical table would mean five duplicated functions, a second read rule, a second entry
-- in the table list three tests assert, and two copies of every behaviour check -- all to hold
-- the same columns under a different name. So the table gains a `kind` and keeps its name, which
-- is now a historical name rather than a description. The table comment says so.
--
-- WHY THERE IS NO has_consent FUNCTION, which the plan said there would be. There is already a
-- "Read own consent records" policy on consent_records, granted to authenticated, from the
-- security baseline on 2026-11-20. The app can ask "have I agreed to version p1" with an
-- ordinary read that the existing rule already keeps to the person's own rows. A new
-- security-definer function would have been a second way to do something the database already
-- does safely.

-- ---------------------------------------------------------------------------
-- 1. Which kind of recording a row is.
-- ---------------------------------------------------------------------------
-- Defaulted to 'browser' so every row written before today reads correctly, and the app's
-- listUnfinished reads a missing value the same way for the same reason.
alter table public.browser_recordings
  add column if not exists kind text not null default 'browser'
  check (kind in ('browser', 'phone'));

comment on table public.browser_recordings is
  'One row per recording somebody made themselves, rather than uploaded or sent a bot to. '
  'Two kinds since prompt 17: kind = ''browser'' is a meeting captured from a computer browser '
  'with no bot in the call (prompt 14.6), and kind = ''phone'' is the people in the room with '
  'you, on the phone''s own microphone (prompt 17). The table keeps its original name because '
  'renaming it would touch five functions, a read rule, three tests and the behaviour checks '
  'without changing what any of them do.';

comment on column public.browser_recordings.kind is
  'browser or phone. Matches the note''s own meetings.source, so there is one word for it rather '
  'than two that could disagree.';

-- ---------------------------------------------------------------------------
-- 2. start_browser_recording learns which kind it is starting.
-- ---------------------------------------------------------------------------
-- Dropped and recreated rather than overloaded: adding a parameter with a default to an existing
-- function makes two functions, and two functions with defaults are ambiguous to call.
--
-- EVERY EXISTING CHECK IS KEPT VERBATIM. The path rule in particular is the one from
-- 2026-11-21, written after the security review of that round found that a prefix check is not a
-- path check and that `<mine>/<mine>/../../<yours>/<yours>/recording.m4a` passed one. It is
-- copied, not retyped from memory, and not loosened by a character.
--
-- THE CONSENT CHECK IS STILL "NOT BLANK", NOT "IS THE CURRENT WORDING", for the reason written
-- out in the 2026-11-30 migration: pinning a fingerprint in SQL means a lawyer rewording a DRAFT
-- sentence silently refuses every recording until a migration is pushed. The exact wording is
-- verified by the join-recording function, per kind, before a note is ever queued.
drop function if exists public.start_browser_recording(uuid, uuid, text, text, text, text, text);

create function public.start_browser_recording(
  p_meeting_id uuid,
  p_account_id uuid,
  p_file_path text,
  p_title text,
  p_consent_version text,
  p_consent_hash text,
  p_mime text,
  p_kind text default 'browser'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed integer;
  which text;
begin
  if (select auth.uid()) is null or not (select private.is_account_member(p_account_id)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- NEW (prompt 17). Refused here rather than left to the column's own check, so the app gets
  -- a named error it can act on instead of a constraint violation it has to parse.
  which := coalesce(btrim(p_kind), 'browser');
  if which not in ('browser', 'phone') then
    raise exception 'bad_kind' using errcode = 'P0001';
  end if;

  if coalesce(btrim(p_consent_version), '') = '' or coalesce(btrim(p_consent_hash), '') = '' then
    raise exception 'no_consent' using errcode = 'P0001';
  end if;
  if pg_catalog.length(p_consent_version) > 40 or pg_catalog.length(p_consent_hash) > 128 then
    raise exception 'no_consent' using errcode = 'P0001';
  end if;

  if coalesce(btrim(p_mime), '') = '' or pg_catalog.length(p_mime) > 80 then
    raise exception 'bad_mime' using errcode = 'P0001';
  end if;

  -- The same path rule create_note enforces, and for the same reason: the join-recording
  -- function reads these paths with the service key, which skips every storage rule.
  if p_file_path is null
     or p_file_path not like (p_account_id::text || '/' || p_meeting_id::text || '/%')
     or p_file_path ~ '(^|/)\.{1,2}(/|$)'
     or p_file_path like '%//%'
     or p_file_path like '%\\%'
     or p_file_path like '/%' then
    raise exception 'bad_file_path' using errcode = 'P0001';
  end if;

  -- CHECKED NOW, BEFORE A SECOND IS RECORDED. A recording counts as one meeting exactly like an
  -- upload, so somebody at their limit must be told before they spend an hour in a call.
  perform private.assert_under_limit(p_account_id);

  select p.max_meeting_minutes into allowed
  from public.accounts a
  join public.plans p on p.id = a.plan_id
  where a.id = p_account_id;

  -- The kind IS the source. One word, not two that could drift.
  insert into public.meetings (id, account_id, created_by, title, source, status, file_path)
  values (p_meeting_id, p_account_id, (select auth.uid()), nullif(btrim(p_title), ''),
          which, 'recording', p_file_path);

  insert into public.browser_recordings
    (meeting_id, account_id, recorded_by, consent_version, consent_text_hash, mime_type,
     max_minutes, kind)
  values (p_meeting_id, p_account_id, (select auth.uid()), btrim(p_consent_version),
          btrim(p_consent_hash), btrim(p_mime), allowed, which);

  -- Handed straight back, so the screen can count down to the limit without a second round trip.
  return allowed;
end;
$$;

revoke execute on function
  public.start_browser_recording(uuid, uuid, text, text, text, text, text, text)
  from public, anon;
grant execute on function
  public.start_browser_recording(uuid, uuid, text, text, text, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 3. THE LINE THIS WHOLE MIGRATION IS FOR: 'phone' can be transcribed.
-- ---------------------------------------------------------------------------
-- This is the 2026-12-01 bug, and it is written down in docs/decisions.md so that it is not made
-- a third time:
--
--   "Proving a note reaches the same STATUS as an upload is not the same as proving it is treated
--    like one. A browser recording reached `queued`, which is exactly where an upload starts. But
--    claim_transcription does not branch on status -- it branches on SOURCE, keeping its own list
--    of which sources have audio -- and 'browser' was not on it, so every browser recording was
--    refused with `no_audio` and sat at Queued for ever."
--
-- A phone recording is an audio file in our own bucket, exactly like an upload, a bot's and a
-- browser recording. Pasted text is still the only source with no audio and still the only one
-- refused. Both bodies below are copied from their NEWEST definitions -- claim_transcription from
-- 20261201090000 and retranscribe from 20261210110000, which has been recreated four times --
-- with one list changed in each and nothing else touched.
create or replace function public.claim_transcription(p_meeting_id uuid, p_user_id uuid)
returns table (account_id uuid, file_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
begin
  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found
     or not exists (
       select 1 from public.account_members am
       where am.account_id = note.account_id and am.user_id = p_user_id
     ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  -- CHANGED (prompt 17): 'phone' added, beside 'browser' from prompt 14.6.
  if note.source not in ('upload', 'bot', 'browser', 'phone') or note.file_path is null then
    raise exception 'no_audio' using errcode = 'P0001';
  end if;
  if note.status not in ('queued', 'failed') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  -- The monthly limit comes from the plans table (checked again, like on upload).
  perform private.assert_under_limit(note.account_id);

  update public.meetings m
  set status = 'transcribing', error_message = null
  where m.id = p_meeting_id and m.status in ('queued', 'failed');
  if not found then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  return query select note.account_id, note.file_path;
end;
$$;

revoke execute on function public.claim_transcription(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_transcription(uuid, uuid) to service_role;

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

  -- CHANGED (prompt 17): 'phone' added.
  if note.source not in ('upload', 'bot', 'browser', 'phone') or note.file_path is null then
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

-- ---------------------------------------------------------------------------
-- 4. What is deliberately NOT changed.
-- ---------------------------------------------------------------------------
-- record_recording_part, finish_browser_recording, browser_recording_ready and
-- fail_browser_recording are untouched. Every one of them keys on the meeting id and none of them
-- reads the source or the kind, so a phone recording goes through all four exactly as it is.
--
-- create_note is untouched, for the reason given on 2026-11-30: its path-climbing check is the
-- most security-sensitive function in the project, and a feature that has its own door has no
-- business editing it.
--
-- The notes-files bucket is untouched. It already allows audio/* and video/* up to 50 MB, which
-- covers audio/mp4, and supabase/functions/_shared/filetype.ts already sniffs ftyp...M4A as audio.

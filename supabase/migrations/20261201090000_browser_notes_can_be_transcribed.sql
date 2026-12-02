-- A browser recording could never be transcribed. Found by the founder, on the first real call.
--
-- WHAT WENT WRONG. Yesterday's migration added 'browser' as a note source and gave it its own
-- doors to make a note, count the pieces, finish and join them. All of that worked: the real
-- recording reached the bucket, the pieces were joined, and the note arrived at Queued -- which
-- is exactly where an upload starts.
--
-- And then it stopped for ever, because the door that STARTS a transcript keeps its own list of
-- which sources have audio:
--
--     if note.source not in ('upload', 'bot') or note.file_path is null then
--       raise exception 'no_audio'
--
-- 'browser' was never added to it. claim_transcription refused the note, and so did retranscribe,
-- which copies the same rule. The note sat at Queued saying "waiting for its turn" -- true, and
-- it would have stayed true for ever. Pressing "Start now" failed the same way, which is what
-- the founder saw.
--
-- WHY NO TEST CAUGHT IT, which is the part worth keeping. The live check written yesterday ends
-- at "once the pieces are joined the note is queued, exactly like an upload", and stops there.
-- The meeting-bot round made this same change to this same function and DID write the next
-- check: "a bot note can be transcribed like any other recording". That is the check this round
-- was missing, and it is added below for 'browser'.
--
-- The lesson worth keeping: proving a note reaches the same STATUS as an upload is not the same
-- as proving it is then treated like one. The status was never what mattered; the source was.
--
-- Both functions below are the existing ones with ONE line changed each. They are copied rather
-- than rewritten, because rewriting from memory lost `spoken_language = wanted` on the first
-- attempt -- which is the entire point of "Transcribe again as...".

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
  -- CHANGED (prompt 14.6): 'browser' added. A browser recording is an audio file in our own
  -- bucket, exactly like an upload and exactly like a bot's. Pasted text is still the only
  -- source with no audio, and still the only one refused here.
  if note.source not in ('upload', 'bot', 'browser') or note.file_path is null then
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
      search_transcript = null
  where m.id = p_meeting_id and m.status in ('ready', 'failed');
  if not found then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  return query select note.account_id, note.file_path;
end;
$$;

revoke execute on function public.claim_transcription(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_transcription(uuid, uuid) to service_role;
revoke execute on function public.retranscribe(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.retranscribe(uuid, uuid, text) to service_role;

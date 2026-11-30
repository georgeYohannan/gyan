-- Transcribe a finished note again, in a language somebody names.
--
-- WHY THIS EXISTS. Gyan asks Deepgram to work out the spoken language by itself
-- (detect_language=true, a decision from 2026-11-17). That covers 35 languages and needs nobody
-- to think about it. It does NOT cover Malayalam, Tamil, Telugu, Kannada, Bengali, Gujarati,
-- Punjabi or Urdu -- although Nova-3 transcribes every one of them perfectly well once it is
-- told which. On 2026-11-30 a Malayalam meeting came back as English nonsense: detection could
-- not find the language, picked one it knew, and wrote down the sounds as English words.
--
-- docs/product-spec.md already promises "the transcript stays in the language people spoke", so
-- this is a broken promise being mended, not a new feature.
--
-- THE SHAPE OF THE FIX, which is the founder's choice of three offered on 2026-11-30: detection
-- stays on for everybody, and a note that came back wrong can be done again in a named language.
-- The honest cost, accepted with the choice in front of them: a Malayalam meeting is paid for
-- twice, every time, until somebody asks for the language to be remembered.
--
-- THIS FILE ONLY ADDS. It changes no existing function and no existing rule.

-- ---------------------------------------------------------------------------
-- 1. retranscribe: throw away what the old words produced, and start again.
-- ---------------------------------------------------------------------------
-- It is deliberately NOT part of claim_transcription, which exists for a note that has never
-- been transcribed. Three things differ, and each of them matters:
--
--   1. The status it accepts. claim_transcription takes 'queued' or 'failed' -- a note waiting
--      its turn. This takes 'ready' or 'failed' -- a note that already has words, or had a go
--      and could not. The overlap on 'failed' is on purpose: a note that failed for a reason
--      that has nothing to do with language can still be retried the ordinary way.
--
--   2. IT DOES NOT COUNT THE MEETING AGAIN. private.assert_under_limit is not called and
--      usage.meetings_used is not touched. The meeting was counted the first time it finished.
--      Charging somebody a second meeting for Gyan mishearing their language would be wrong.
--      The MONEY is still spent and still written down: finish_transcription writes its ai_usage
--      row exactly as it always does, so a second transcript shows up in the cost page.
--
--   3. It deletes what the old words produced. A summary, action items and a mind map built
--      from English nonsense are nonsense, and a translation of nonsense is worse, because it
--      reads as though somebody meant it. All of it goes.
--
-- WHAT IT KEEPS, deliberately: chat_threads and chat_messages. Those are the person's own
-- questions in their own words. Gyan may throw away its own output; it may not throw away
-- somebody's writing because a setting was wrong.
create function public.retranscribe(p_meeting_id uuid, p_user_id uuid, p_language text)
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
  -- A pasted-text note has no audio and never will.
  if note.source not in ('upload', 'bot') or note.file_path is null then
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

-- Only our own server may do this. The app asks the transcribe function, which holds the key.
revoke execute on function public.retranscribe(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.retranscribe(uuid, uuid, text) to service_role;

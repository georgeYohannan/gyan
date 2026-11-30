-- A tenth note status: 'processing', shown as "Getting the recording".
--
-- WHY. When a call ends, the bot service spends up to a minute putting the recording together and
-- handing it over. Until tonight that whole stretch was shown as **Recording**, because
-- record_bot_phase mapped the bot's 'processing' phase to the note status 'recording'.
--
-- The reasoning behind that was sound and is written down at 20261125120000_meeting_bot.sql:565:
-- 'queued' is a promise that a file exists, and until the audio is really in Gyan's bucket there
-- is no file, so the note could not be moved on. 'recording' was the only honest alternative
-- available, and it was honest about the DATABASE while lying to the PERSON: the founder watched
-- a note say "Recording" for a call that had already ended, on 2026-11-30, and reasonably
-- concluded something was stuck.
--
-- The answer is not to bend one of the existing words. It is to have a word for the thing that is
-- actually happening.
--
-- THIS FILE CHANGES TWO EXISTING THINGS ON PURPOSE:
--
--   1. public.meetings.status gains a tenth value, 'processing'.
--   2. public.record_bot_phase maps the bot phase 'processing' to it, instead of to 'recording',
--      and public.bot_recording_ready accepts a note sitting in it. Without the second change a
--      note would reach 'processing' and never be able to leave.

-- ---------------------------------------------------------------------------
-- 1. The tenth status.
-- ---------------------------------------------------------------------------
alter table public.meetings drop constraint if exists meetings_status_check;
alter table public.meetings add constraint meetings_status_check
  check (status in ('uploading', 'joining', 'waiting', 'recording', 'processing',
                    'queued', 'transcribing', 'summarizing', 'ready', 'failed'));

-- ---------------------------------------------------------------------------
-- 2. The phase that now has its own word.
-- ---------------------------------------------------------------------------
-- Everything here is as it was except the one line in note_status, and the extra value in the
-- two status lists so a note already in 'processing' can still be moved on.
create or replace function public.record_bot_phase(
  p_meeting_id uuid,
  p_phase text,
  p_reason text default null
)
returns table (meeting_id uuid, account_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  bot public.meeting_bots;
  new_rank smallint;
  note_status text;
begin
  new_rank := case p_phase
    when 'joining' then 0 when 'waiting' then 1 when 'recording' then 2
    when 'processing' then 3 when 'ready' then 4 when 'failed' then 5 else null end;
  if new_rank is null then
    raise exception 'bad_phase' using errcode = 'P0001';
  end if;

  select * into bot from public.meeting_bots mb where mb.meeting_id = p_meeting_id;
  if not found then
    return;
  end if;

  -- Already finished, or an event that would move it backwards. Both are ignored rather than
  -- believed: status events really do arrive out of order, and 'failed' must stick.
  if bot.phase in ('ready', 'failed') then
    return;
  end if;
  if new_rank <= bot.phase_rank and p_phase <> 'failed' then
    return;
  end if;

  note_status := case p_phase
    when 'joining' then 'joining'
    when 'waiting' then 'waiting'
    when 'recording' then 'recording'
    -- CHANGED 2026-11-30. The call has ended and the service is putting the recording together.
    -- This used to say 'recording', which told somebody their finished call was still being
    -- recorded. It cannot say 'queued' either, because 'queued' promises a file that does not
    -- exist yet. So it says what is true: Gyan is getting the recording.
    when 'processing' then 'processing'
    when 'failed' then 'failed'
    else null end;

  update public.meeting_bots mb
  set phase = p_phase,
      phase_rank = new_rank,
      failure_reason = case when p_phase = 'failed' then pg_catalog.left(p_reason, 300) else mb.failure_reason end,
      joined_at = case when p_phase in ('waiting', 'recording') and mb.joined_at is null
                       then pg_catalog.now() else mb.joined_at end,
      recording_started_at = case when p_phase = 'recording' and mb.recording_started_at is null
                                  then pg_catalog.now() else mb.recording_started_at end,
      ended_at = case when p_phase in ('processing', 'failed') and mb.ended_at is null
                      then pg_catalog.now() else mb.ended_at end,
      -- The link lets anybody join the call. Once the bot is in, Gyan never needs it again.
      meeting_url = case when p_phase in ('recording', 'processing', 'failed') then null
                         else mb.meeting_url end,
      updated_at = pg_catalog.now()
  where mb.meeting_id = p_meeting_id;

  if note_status is not null then
    update public.meetings m
    set status = note_status,
        error_message = case when p_phase = 'failed' then pg_catalog.left(p_reason, 300) else null end
    where m.id = p_meeting_id
      -- 'processing' joins the list so a bot that fails while the recording is being fetched can
      -- still be marked failed.
      and m.status in ('joining', 'waiting', 'recording', 'processing');
  end if;

  return query select bot.meeting_id, bot.account_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. And the note has to be able to LEAVE the new status.
-- ---------------------------------------------------------------------------
-- bot_recording_ready only moved a note on from 'joining', 'waiting' or 'recording'. A note now
-- sits in 'processing' at exactly the moment the audio arrives, so without this it would reach
-- the new status and stay there for ever, with its recording safely in the bucket and nothing
-- ever transcribing it. The rest of the function is untouched.
create or replace function public.bot_recording_ready(
  p_meeting_id uuid,
  p_file_path text,
  p_recording_seconds integer,
  p_cost numeric,
  p_provider text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  bot public.meeting_bots;
  minutes numeric;
begin
  select * into bot from public.meeting_bots mb where mb.meeting_id = p_meeting_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if bot.phase in ('ready', 'failed') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- The same path rule create_note enforces, and for the same reason: three server functions
  -- read this path with the service key, which skips every storage rule.
  if p_file_path is null
     or p_file_path not like (bot.account_id::text || '/' || p_meeting_id::text || '/%')
     or p_file_path ~ '(^|/)\.{1,2}(/|$)'
     or p_file_path like '%//%'
     or p_file_path like '%\\%'
     or p_file_path like '/%' then
    raise exception 'bad_file_path' using errcode = 'P0001';
  end if;

  minutes := round(coalesce(p_recording_seconds, 0)::numeric / 60.0, 4);

  update public.meeting_bots mb
  set phase = 'ready', phase_rank = 4,
      recording_seconds = p_recording_seconds,
      ended_at = coalesce(mb.ended_at, pg_catalog.now()),
      updated_at = pg_catalog.now()
  where mb.meeting_id = p_meeting_id;

  -- 'queued' is where an upload starts. From here the note is an ordinary note.
  -- 'processing' added 2026-11-30: it is the status a bot note is actually in by this point.
  update public.meetings m
  set status = 'queued', error_message = null, file_path = p_file_path
  where m.id = p_meeting_id and m.status in ('joining', 'waiting', 'recording', 'processing');

  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (bot.account_id, p_meeting_id, 'bot', p_provider, minutes, p_cost);
end;
$$;

-- Replaced above, so their permissions are set again from nothing.
revoke execute on function public.record_bot_phase(uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_bot_phase(uuid, text, text) to service_role;
revoke execute on function public.bot_recording_ready(uuid, text, integer, numeric, text)
  from public, anon, authenticated;
grant execute on function public.bot_recording_ready(uuid, text, integer, numeric, text) to service_role;

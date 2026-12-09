-- A bot that is IN the call, and not recording yet, gets its own word.
--
-- WHAT WENT WRONG. On 2026-12-09 a notetaker joined a real GoTo Meeting call -- the first time a
-- Gyan bot has ever been inside one -- and the note went on saying "In waiting room", under a
-- heading that asked the founder to go and let in a bot that was already sitting in the meeting.
--
-- The bot service has eight statuses. One of them, "in the call but not recording yet", was being
-- read as 'joining', which is Gyan's word for "asking to be let in" and ranks BELOW 'waiting'.
-- record_bot_phase exists to ignore events that would drag a bot backwards, so it did exactly
-- what it was built to do and threw the news away. The screen kept the last thing it believed.
--
-- The service's own documentation says, in so many words, to prefer that status as the signal
-- that the bot has entered the meeting. Gyan had it ranked as if it meant the opposite.
--
-- WHY THIS IS NOT A COSMETIC FIX. On Zoom that status is where the interesting thing happens: the
-- bot is in the call and the HOST is being asked to allow recording, with about a minute to
-- answer. Telling somebody to go and admit a bot at that moment points them at the wrong window,
-- and the one prompt they actually have to answer times out while they look for the other one.
--
-- WHAT THIS CHANGES
--   1. A seventh phase, 'joined', and a note status to match. The app shows "In the call".
--   2. It SHARES rank 1 with 'waiting' rather than renumbering every rank, which is the same
--      choice 20261204100000 made for 'scheduled' and for the same reason: renumbering means
--      rewriting history to buy nothing. One explicit clause lets waiting -> joined through, and
--      nothing else moves backwards.
--   3. Every list of "a bot that is still in a call" gains the new word: the index the caps read,
--      both hour sums, the stale sweep, and the two functions that move a note on. Leaving the
--      new phase out of any one of them would lose a bot's reserved hours or strand its note.
--   4. meeting_platforms gains `record_advice`: what the person should expect at that moment, in
--      that platform's own terms. Null everywhere but Zoom, which is the only platform where it
--      asks something of them.
--
-- Nothing here changes what a bot does. It changes what Gyan says a bot is doing.

-- ---------------------------------------------------------------------------
-- 1. The word itself.
-- ---------------------------------------------------------------------------
alter table public.meeting_bots drop constraint if exists meeting_bots_phase_check;
alter table public.meeting_bots add constraint meeting_bots_phase_check
  check (phase in ('scheduled', 'joining', 'waiting', 'joined', 'recording',
                   'processing', 'ready', 'failed'));

alter table public.meetings drop constraint if exists meetings_status_check;
alter table public.meetings add constraint meetings_status_check
  check (status in ('scheduled', 'uploading', 'joining', 'waiting', 'joined', 'recording',
                    'processing', 'queued', 'transcribing', 'summarizing', 'ready', 'failed'));

-- ---------------------------------------------------------------------------
-- 2. Every "still in a call" list gains it.
-- ---------------------------------------------------------------------------
-- These four are the money. A bot whose phase is missing from them stops holding the hours it is
-- about to spend, and two bots could then be sent on an allowance that only covers one.
drop index if exists meeting_bots_live_idx;
create index meeting_bots_live_idx
  on public.meeting_bots (account_id, created_at)
  where phase in ('scheduled', 'joining', 'waiting', 'joined', 'recording');

create or replace function private.bot_hours_used(p_account uuid, p_since timestamptz)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((
      select sum(au.units) / 60.0
      from public.ai_usage au
      where au.kind = 'bot'
        and au.created_at >= p_since
        and (p_account is null or au.account_id = p_account)
    ), 0)
    +
    coalesce((
      select sum(coalesce(mb.reserved_minutes, mb.max_minutes, 60)) / 60.0
      from public.meeting_bots mb
      where mb.phase in ('scheduled', 'joining', 'waiting', 'joined', 'recording')
        and mb.created_at >= p_since
        and (p_account is null or mb.account_id = p_account)
    ), 0);
$$;

revoke execute on function private.bot_hours_used(uuid, timestamptz) from public, anon, authenticated;

create or replace function private.bot_hours_today(p_account uuid, p_day_start timestamptz)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((
      select sum(au.units) / 60.0
      from public.ai_usage au
      where au.kind = 'bot'
        and au.created_at >= p_day_start
        and au.created_at < p_day_start + interval '1 day'
        and (p_account is null or au.account_id = p_account)
    ), 0)
    +
    coalesce((
      select sum(coalesce(mb.reserved_minutes, mb.max_minutes, 60)) / 60.0
      from public.meeting_bots mb
      where mb.phase in ('scheduled', 'joining', 'waiting', 'joined', 'recording')
        -- A bot with no meeting time is one sent from a pasted link, which is happening now.
        and coalesce(mb.scheduled_start, mb.created_at) >= p_day_start
        and coalesce(mb.scheduled_start, mb.created_at) < p_day_start + interval '1 day'
        and (p_account is null or mb.account_id = p_account)
    ), 0);
$$;

revoke execute on function private.bot_hours_today(uuid, timestamptz) from public, anon, authenticated;

-- Without the new word here, a bot that got into a call and then went quiet would hold its hours
-- until the end of time -- which is the exact bug this function was written to end.
create or replace function public.release_stale_bots()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  one record;
  gone integer := 0;
begin
  for one in
    select mb.meeting_id
    from public.meeting_bots mb
    where mb.phase in ('scheduled', 'joining', 'waiting', 'joined', 'recording')
      and pg_catalog.now() >
            coalesce(mb.scheduled_start, mb.created_at)
            + pg_catalog.make_interval(mins => coalesce(mb.max_minutes, 60))
            + interval '6 hours'
  loop
    -- Through the ordinary door, so the note gets a plain reason and every phase rule still holds.
    perform public.fail_bot(
      one.meeting_id,
      'Gyan never heard back about this meeting, so the notetaker was cancelled.');
    gone := gone + 1;
  end loop;
  return gone;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. record_bot_phase: one new rank, and one new way forward.
-- ---------------------------------------------------------------------------
-- The ONLY changes are the rank line, the one extra clause that lets waiting -> joined through,
-- the note status, and the new word in the status list at the bottom. The out-of-order defence,
-- the counting and the failure codes are exactly as 20261208120000 left them.
create or replace function public.record_bot_phase(
  p_meeting_id uuid,
  p_phase text,
  p_reason text default null,
  p_failure_code text default null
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
  -- 'joined' SHARES rank 1 with 'waiting'. They are two ways of not recording yet, and neither is
  -- further along than the other in any way that matters to this function: what matters is that
  -- neither can follow 'recording'. The one move between them that is real -- the bot being let
  -- out of the waiting room and into the call -- is named outright below.
  new_rank := case p_phase
    when 'joining' then 0 when 'waiting' then 1 when 'joined' then 1 when 'recording' then 2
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
  -- Two exceptions to "a lower rank is a step backwards", both named rather than inferred:
  --   'scheduled' shares rank 0 with 'joining', so without it a booking could never start.
  --   'waiting' -> 'joined' is the bot being admitted, which is the whole point of this file.
  -- Written one way round on purpose: 'joined' -> 'waiting' is NOT allowed, because a bot that is
  -- in the call does not go back to the lobby, and a late event saying so must be ignored.
  if bot.phase <> 'scheduled'
     and not (bot.phase = 'waiting' and p_phase = 'joined')
     and new_rank <= bot.phase_rank
     and p_phase <> 'failed' then
    return;
  end if;

  note_status := case p_phase
    when 'joining' then 'joining'
    when 'waiting' then 'waiting'
    -- In the call, not recording yet. Its own word since 2026-12-09, because the alternative was
    -- telling somebody to go and admit a bot that was already sitting in their meeting.
    when 'joined' then 'joined'
    when 'recording' then 'recording'
    -- Its own note status since 2026-11-30: the call has ended and the service is handing the
    -- audio over, which is not the same thing as still recording somebody.
    when 'processing' then 'processing'
    when 'failed' then 'failed'
    else null end;

  update public.meeting_bots mb
  set phase = p_phase,
      phase_rank = new_rank,
      failure_reason = case when p_phase = 'failed' then pg_catalog.left(p_reason, 300) else mb.failure_reason end,
      failure_code = case when p_phase = 'failed'
                          then nullif(pg_catalog.btrim(pg_catalog.left(coalesce(p_failure_code, ''), 40)), '')
                          else mb.failure_code end,
      joined_at = case when p_phase in ('waiting', 'joined', 'recording') and mb.joined_at is null
                       then pg_catalog.now() else mb.joined_at end,
      recording_started_at = case when p_phase = 'recording' and mb.recording_started_at is null
                                  then pg_catalog.now() else mb.recording_started_at end,
      ended_at = case when p_phase in ('processing', 'failed') and mb.ended_at is null
                      then pg_catalog.now() else mb.ended_at end,
      -- The link lets anybody join the call. Once the bot is in, Gyan never needs it again -- and
      -- 'joined' is the first moment Gyan KNOWS it is in, which is why the link goes now and not
      -- at 'recording' as it did before.
      meeting_url = case when p_phase in ('joined', 'recording', 'processing', 'failed') then null
                         else mb.meeting_url end,
      updated_at = pg_catalog.now()
  where mb.meeting_id = p_meeting_id;

  if note_status is not null then
    update public.meetings m
    set status = note_status,
        error_message = case when p_phase = 'failed' then pg_catalog.left(p_reason, 300) else null end
    where m.id = p_meeting_id
      and m.status in ('scheduled', 'joining', 'waiting', 'joined', 'recording', 'processing');
  end if;

  -- The count. Only the two outcomes that mean something: it recorded, or it did not.
  if p_phase = 'recording' then
    perform public.record_bot_attempt(bot.account_id, bot.meeting_id, bot.platform, 'recording', null);
  elsif p_phase = 'failed' then
    perform public.record_bot_attempt(
      bot.account_id, bot.meeting_id, bot.platform,
      case when coalesce(p_failure_code, '') = 'not_admitted' then 'never_admitted' else 'failed' end,
      p_failure_code);
  end if;

  return query select bot.meeting_id, bot.account_id;
end;
$$;

revoke execute on function public.record_bot_phase(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_bot_phase(uuid, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. bot_recording_ready: the new word in its status list.
-- ---------------------------------------------------------------------------
-- THIS IS THE ONE THAT WOULD HAVE HURT. The recording arrives, this hands the note on to the
-- ordinary transcribe queue -- but only for a note whose status is in its list. A note sitting in
-- the new 'joined' status, with no new word here, would have had its audio arrive and its note
-- stay where it was for ever. Everything else about this function is unchanged.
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

  update public.meetings m
  set status = 'queued', error_message = null, file_path = p_file_path
  where m.id = p_meeting_id
    and m.status in ('scheduled', 'joining', 'waiting', 'joined', 'recording', 'processing');

  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (bot.account_id, p_meeting_id, 'bot', p_provider, minutes, p_cost);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. What to expect at that moment, per platform.
-- ---------------------------------------------------------------------------
-- admit_advice answers "how does the bot get in". This answers the next question, which only
-- exists now that there is a phase between getting in and recording: "it is in -- so what now?"
--
-- NULL ON FOUR OF THE FIVE, on purpose. On Google Meet, Teams, Webex and GoTo the answer is
-- "nothing, it is about to record", and the app says that for itself. Zoom is the one platform
-- that asks the host a question at this moment, and it is the one that gets a sentence.
alter table public.meeting_platforms add column if not exists record_advice text;

update public.meeting_platforms
set record_advice = 'Zoom now asks you to allow recording. Look for the prompt in Zoom and press Allow — it only waits about a minute.',
    updated_at = now()
where key = 'zoom';

-- ===========================================================================
-- Bot hours: reserve what a meeting will use, not what the plan allows.
-- ===========================================================================
-- WHAT WENT WRONG, so the next person does not put it back.
--
-- private.bot_hours_used counts hours really recorded PLUS a reservation for every bot that has
-- not finished. Since prompt 14 that reservation has been `max_minutes` -- the plan's LONGEST
-- ALLOWED MEETING. On the stand-in Pro plan that is 180 minutes.
--
-- That was fine while a bot was created seconds before it joined and was finished within the
-- hour. Prompt 15 broke the assumption without noticing: a calendar booking is made the moment
-- somebody flips "Record this meeting", days ahead, and holds three hours until the meeting ends.
-- Four switched-on meetings came to twelve hours against a ten-hour allowance, and Gyan refused
-- the fourth having recorded nothing at all. The daily cap was worse: at two hours a day, one
-- booking used it up.
--
-- Three changes, all of them the same idea -- a number should mean one thing:
--
--   1. `reserved_minutes` is what a booking EXPECTS to use. `max_minutes` keeps its own job
--      unchanged: the hard stop that makes a bot leave a call that runs away. Two questions, two
--      numbers. Conflating them is what caused this.
--   2. A booking for next Tuesday no longer counts against TODAY's cap. The daily caps exist to
--      stop a large bill in one day; a meeting next week spends nothing today. The monthly
--      allowance still counts every booking whenever it is for, so this opens no hole.
--   3. `release_stale_bots` ends bots that never finished. Until now nothing did, so a bot stuck
--      in 'joining' held its hours for ever, and no screen ever said why the allowance had gone.
--
-- And one honest state: a meeting that has not happened yet is 'scheduled', not 'joining'. A note
-- used to appear on Home saying Joining days before the call, with Home politely asking it for
-- news every few seconds.
--
-- Nothing in here deletes a row. Both new columns are nullable, so every bot that already exists
-- keeps exactly the behaviour it has today.

-- ---------------------------------------------------------------------------
-- 1. Two new columns.
-- ---------------------------------------------------------------------------
alter table public.meeting_bots
  add column if not exists reserved_minutes integer
    check (reserved_minutes is null or reserved_minutes > 0);

-- When the meeting is due to start. Needed so a booking can be counted against the right DAY,
-- and so a stale bot can be recognised by its own meeting rather than by when it was booked.
--
-- THIS IS NOT CALENDAR CONTENT. It is a timestamp. No title, no attendee, no meeting link; see
-- docs/decisions.md 2026-12-03 for the rule and 2026-12-04 for why a time does not break it.
alter table public.meeting_bots
  add column if not exists scheduled_start timestamptz;

-- ---------------------------------------------------------------------------
-- 2. 'scheduled': a meeting that has not happened yet.
-- ---------------------------------------------------------------------------
alter table public.meeting_bots drop constraint if exists meeting_bots_phase_check;
alter table public.meeting_bots add constraint meeting_bots_phase_check
  check (phase in ('scheduled', 'joining', 'waiting', 'recording', 'processing', 'ready', 'failed'));

alter table public.meetings drop constraint if exists meetings_status_check;
alter table public.meetings add constraint meetings_status_check
  check (status in ('scheduled', 'uploading', 'joining', 'waiting', 'recording', 'processing',
                    'queued', 'transcribing', 'summarizing', 'ready', 'failed'));

-- phase_rank is deliberately NOT renumbered. 'scheduled' shares rank 0 with 'joining', and
-- record_bot_phase below gets one extra condition so the first real event can still move it on.
-- Renumbering would mean rewriting every historical row to buy nothing.

-- The index the caps read. Recreated with the new phase in its predicate, so both the reservation
-- sum and the stale sweep stay indexed.
drop index if exists meeting_bots_live_idx;
create index meeting_bots_live_idx
  on public.meeting_bots (account_id, created_at)
  where phase in ('scheduled', 'joining', 'waiting', 'recording');

-- ---------------------------------------------------------------------------
-- 3. The monthly sum: reserve the expectation, not the ceiling.
-- ---------------------------------------------------------------------------
-- Same signature as before, so plan_and_usage and everything else keeps working untouched. Two
-- changes inside: the reservation prefers reserved_minutes, and 'scheduled' is counted -- a
-- booking still holds budget, it just holds less of it.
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
      where mb.phase in ('scheduled', 'joining', 'waiting', 'recording')
        and mb.created_at >= p_since
        and (p_account is null or mb.account_id = p_account)
    ), 0);
$$;

revoke execute on function private.bot_hours_used(uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The daily sum: only what is actually spent that day.
-- ---------------------------------------------------------------------------
-- A separate function rather than a third argument on the one above, so no existing call has to
-- change and no call becomes ambiguous.
--
-- The difference that matters is the reservation: a booking is counted on the day its MEETING is,
-- not the day somebody pressed the switch. Turning on ten meetings for next week spends nothing
-- today, and the daily caps are there to stop a large bill in one day.
create function private.bot_hours_today(p_account uuid, p_day_start timestamptz)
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
      where mb.phase in ('scheduled', 'joining', 'waiting', 'recording')
        -- A bot with no meeting time is one sent from a pasted link, which is happening now.
        and coalesce(mb.scheduled_start, mb.created_at) >= p_day_start
        and coalesce(mb.scheduled_start, mb.created_at) < p_day_start + interval '1 day'
        and (p_account is null or mb.account_id = p_account)
    ), 0);
$$;

revoke execute on function private.bot_hours_today(uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. release_stale_bots: nothing holds budget for ever.
-- ---------------------------------------------------------------------------
-- A bot that never reached 'ready' or 'failed' used to hold its hours until the end of time, and
-- no screen ever explained where the allowance had gone.
--
-- GENEROUS ON PURPOSE. A bot really sitting in a three-hour call must never be killed by this, so
-- it waits for the meeting's own start, plus everything the plan would ever let the bot record,
-- plus six hours on top. Anything still unfinished by then is not coming back.
create function public.release_stale_bots()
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
    where mb.phase in ('scheduled', 'joining', 'waiting', 'recording')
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
-- 6. assert_bot_allowed: same five refusals, honest arithmetic.
-- ---------------------------------------------------------------------------
-- Only the two daily lines change, and they change to bot_hours_today.
create or replace function private.assert_bot_allowed(p_account uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  month_hours numeric;
  used_month numeric;
  rule public.security_settings;
  day_start timestamptz := pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'utc')
                           at time zone 'utc';
  month_start timestamptz := pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'utc')
                             at time zone 'utc';
begin
  -- 1. The switch. This is first, so a refusal is never about money when the feature is simply off.
  if not (select private.meeting_bot_enabled(p_account)) then
    raise exception 'bot_not_enabled' using errcode = 'P0001';
  end if;

  -- 2. The plan's hours for the month. Every booking counts here, whenever its meeting is, so
  --    the day-by-day view below cannot be used to book a year's worth in one afternoon.
  select p.bot_hours_per_month into month_hours
  from public.accounts a
  join public.plans p on p.id = a.plan_id
  where a.id = p_account;

  if month_hours is null or month_hours <= 0 then
    raise exception 'bot_no_hours' using errcode = 'P0001';
  end if;

  used_month := (select private.bot_hours_used(p_account, month_start));
  if used_month >= month_hours then
    raise exception 'bot_hours_used' using errcode = 'P0001';
  end if;

  -- 3 and 4. The two safety caps, so a mistake cannot run up a large bill in one day. TODAY is
  -- the word that matters: a booking for next Tuesday belongs to next Tuesday's cap.
  select * into rule from public.security_settings where kind = 'meeting_bot';
  if not found then
    return;
  end if;

  if rule.bot_hours_per_day_account is not null
     and (select private.bot_hours_today(p_account, day_start)) >= rule.bot_hours_per_day_account then
    raise exception 'bot_day_cap_account' using errcode = 'P0001';
  end if;

  if rule.bot_hours_per_day_service is not null
     and (select private.bot_hours_today(null, day_start)) >= rule.bot_hours_per_day_service then
    raise exception 'bot_day_cap_service' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function private.assert_bot_allowed(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. record_bot_phase: let a scheduled booking start.
-- ---------------------------------------------------------------------------
-- Everything is as it was except two lines: the out-of-order guard lets 'scheduled' move to
-- 'joining' although they share a rank, and the note's status may now leave 'scheduled'.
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

  if bot.phase in ('ready', 'failed') then
    return;
  end if;
  -- 'scheduled' and 'joining' share rank 0, so without the first clause a booking could never
  -- start. 'scheduled' is never passed INTO this function; it only exists as a starting state.
  if bot.phase <> 'scheduled' and new_rank <= bot.phase_rank and p_phase <> 'failed' then
    return;
  end if;

  note_status := case p_phase
    when 'joining' then 'joining'
    when 'waiting' then 'waiting'
    when 'recording' then 'recording'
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
      meeting_url = case when p_phase in ('recording', 'processing', 'failed') then null
                         else mb.meeting_url end,
      updated_at = pg_catalog.now()
  where mb.meeting_id = p_meeting_id;

  if note_status is not null then
    update public.meetings m
    set status = note_status,
        error_message = case when p_phase = 'failed' then pg_catalog.left(p_reason, 300) else null end
    where m.id = p_meeting_id
      and m.status in ('scheduled', 'joining', 'waiting', 'recording', 'processing');
  end if;

  return query select bot.meeting_id, bot.account_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. bot_recording_ready: and the note has to be able to leave 'scheduled' too.
-- ---------------------------------------------------------------------------
-- A bot should always pass through 'joining' first, so this should never be needed. It is here
-- because a note stuck in a status it cannot leave -- recording safely stored and nothing ever
-- transcribing it -- is the exact bug 20261130220000 was written to fix.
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
    and m.status in ('scheduled', 'joining', 'waiting', 'recording', 'processing');

  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (bot.account_id, p_meeting_id, 'bot', p_provider, minutes, p_cost);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. start_bot_note: sweep the stale ones before counting the money.
-- ---------------------------------------------------------------------------
-- Self-healing at the one moment it matters. You only care about a reservation nobody is using
-- when you are trying to book, and that is exactly when this runs -- so there is no scheduled job
-- to set up and nothing to remember to deploy.
--
-- Otherwise unchanged. A pasted-link bot passes no expected minutes and no meeting time, so it
-- reserves precisely what it reserved before.
create or replace function public.start_bot_note(
  p_meeting_id uuid,
  p_account_id uuid,
  p_user_id uuid,
  p_provider text,
  p_platform text,
  p_meeting_url text,
  p_consent_version text,
  p_consent_hash text
)
returns table (bot_name text, max_minutes integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  the_name text;
  the_minutes integer;
begin
  if p_user_id is null or not exists (
    select 1 from public.account_members am
    where am.account_id = p_account_id and am.user_id = p_user_id
  ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if p_platform not in ('zoom', 'meet', 'teams') then
    raise exception 'bad_platform' using errcode = 'P0001';
  end if;
  if p_meeting_url is null or pg_catalog.btrim(p_meeting_url) = ''
     or pg_catalog.length(p_meeting_url) > 2000 then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if p_consent_version is null or pg_catalog.btrim(p_consent_version) = ''
     or p_consent_hash is null or pg_catalog.btrim(p_consent_hash) = '' then
    raise exception 'no_consent' using errcode = 'P0001';
  end if;
  if p_provider is null or pg_catalog.btrim(p_provider) = '' then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  -- Give back what nobody is using, THEN count.
  perform public.release_stale_bots();

  -- The switch and the money, in that order.
  perform private.assert_bot_allowed(p_account_id);
  perform private.assert_under_limit(p_account_id);

  the_name := (select private.effective_bot_name(p_account_id));
  select p.max_meeting_minutes into the_minutes
  from public.accounts a
  join public.plans p on p.id = a.plan_id
  where a.id = p_account_id;

  insert into public.meetings (id, account_id, created_by, title, source, status)
  values (p_meeting_id, p_account_id, p_user_id, null, 'bot', 'joining');

  insert into public.meeting_bots
    (meeting_id, account_id, requested_by, provider, platform, meeting_url, bot_name,
     phase, phase_rank, consent_version, consent_text_hash, max_minutes)
  values
    (p_meeting_id, p_account_id, p_user_id, p_provider, p_platform, p_meeting_url, the_name,
     'joining', 0, p_consent_version, p_consent_hash, the_minutes);

  return query select the_name, the_minutes;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. start_calendar_bot_note: book the meeting's own length.
-- ---------------------------------------------------------------------------
-- Dropped and recreated rather than replaced, because it takes two more arguments. Everything
-- else about it -- the consent it demands, the five gates, the calendar columns it writes -- is
-- exactly as it was in 20261203100000.
drop function if exists public.start_calendar_bot_note(uuid, uuid, text, text, text, text, text, text);

create function public.start_calendar_bot_note(
  p_meeting_id uuid,
  p_connection_id uuid,
  p_provider text,
  p_platform text,
  p_meeting_url text,
  p_event_id text,
  p_shared_bot_key text,
  p_title text default null,
  p_starts_at timestamptz default null,
  p_expected_minutes integer default null
)
returns table (bot_name text, max_minutes integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  conn public.calendar_connections;
  the_name text;
  the_minutes integer;
  the_reserved integer;
  the_phase text;
begin
  select * into conn from public.calendar_connections c where c.id = p_connection_id;
  if not found then
    raise exception 'no_calendar' using errcode = 'P0001';
  end if;

  if p_platform not in ('zoom', 'meet', 'teams') then
    raise exception 'bad_platform' using errcode = 'P0001';
  end if;
  if p_meeting_url is null or pg_catalog.btrim(p_meeting_url) = ''
     or pg_catalog.length(p_meeting_url) > 2000 then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if p_event_id is null or pg_catalog.btrim(p_event_id) = '' then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if p_provider is null or pg_catalog.btrim(p_provider) = '' then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  if conn.consent_version is null or pg_catalog.btrim(conn.consent_version) = ''
     or conn.consent_text_hash is null or pg_catalog.btrim(conn.consent_text_hash) = '' then
    raise exception 'no_consent' using errcode = 'P0001';
  end if;

  if conn.status <> 'connected' then
    raise exception 'calendar_disconnected' using errcode = 'P0001';
  end if;

  perform public.release_stale_bots();

  perform private.assert_bot_allowed(conn.account_id);
  perform private.assert_under_limit(conn.account_id);

  the_name := (select private.effective_bot_name(conn.account_id));
  select p.max_meeting_minutes into the_minutes
  from public.accounts a
  join public.plans p on p.id = a.plan_id
  where a.id = conn.account_id;

  -- The meeting's own length plus half an hour, never under thirty minutes, never over what the
  -- plan allows. The half hour is for meetings that run late: this is a budget estimate, and
  -- max_minutes above is still the thing that actually stops the bot.
  --
  -- No expected length (a calendar with no end time) falls back to the old number rather than
  -- guessing low, because guessing low would let somebody book past their allowance.
  the_reserved := case
    when p_expected_minutes is null or p_expected_minutes <= 0 then the_minutes
    -- The cap is applied last, so a reservation can never be larger than the plan's own ceiling.
    else least(greatest(30, p_expected_minutes + 30), coalesce(the_minutes, p_expected_minutes + 30))
  end;

  -- 'scheduled', not 'joining'. The meeting has not happened yet, and a note that claims to be
  -- joining a call four days from now is a lie that Home then politely asks for news about.
  -- Inside ten minutes the bot really is on its way, so the old word is the true one.
  the_phase := case
    when p_starts_at is not null and p_starts_at > pg_catalog.now() + interval '10 minutes'
    then 'scheduled' else 'joining' end;

  insert into public.meetings (id, account_id, created_by, title, source, status)
  values (p_meeting_id, conn.account_id, conn.user_id,
          nullif(pg_catalog.btrim(pg_catalog.left(coalesce(p_title, ''), 300)), ''),
          'bot', the_phase);

  insert into public.meeting_bots
    (meeting_id, account_id, requested_by, provider, platform, meeting_url, bot_name,
     phase, phase_rank, consent_version, consent_text_hash, consented_at, max_minutes,
     reserved_minutes, scheduled_start,
     calendar_connection_id, calendar_event_id, shared_bot_key)
  values
    (p_meeting_id, conn.account_id, conn.user_id, p_provider, p_platform, p_meeting_url, the_name,
     the_phase, 0, conn.consent_version, conn.consent_text_hash,
     coalesce(conn.consented_at, pg_catalog.now()), the_minutes,
     the_reserved, p_starts_at,
     conn.id, p_event_id, p_shared_bot_key);

  return query select the_name, the_minutes;
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. update_calendar_bot: a moved meeting moves its time with it.
-- ---------------------------------------------------------------------------
-- Without this, a meeting dragged to next week would keep the old start time, and both the daily
-- cap and the stale sweep would go on reasoning about a time nobody is coming to.
drop function if exists public.update_calendar_bot(uuid, text, text);

create function public.update_calendar_bot(
  p_meeting_id uuid,
  p_shared_bot_key text,
  p_external_id text default null,
  p_starts_at timestamptz default null,
  p_expected_minutes integer default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ceiling integer;
begin
  select mb.max_minutes into ceiling
  from public.meeting_bots mb where mb.meeting_id = p_meeting_id;

  update public.meeting_bots mb
  set shared_bot_key = coalesce(p_shared_bot_key, mb.shared_bot_key),
      external_id = coalesce(p_external_id, mb.external_id),
      scheduled_start = coalesce(p_starts_at, mb.scheduled_start),
      reserved_minutes = case
        when p_expected_minutes is null or p_expected_minutes <= 0 then mb.reserved_minutes
        else least(greatest(30, p_expected_minutes + 30),
                   coalesce(ceiling, p_expected_minutes + 30))
      end,
      updated_at = pg_catalog.now()
  where mb.meeting_id = p_meeting_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. Who may run what.
-- ---------------------------------------------------------------------------
revoke execute on function public.release_stale_bots() from public, anon, authenticated;
grant execute on function public.release_stale_bots() to service_role;

-- Recreated with two more arguments, so its permissions are set again from nothing.
revoke execute on function public.start_calendar_bot_note(
    uuid, uuid, text, text, text, text, text, text, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.start_calendar_bot_note(
    uuid, uuid, text, text, text, text, text, text, timestamptz, integer)
  to service_role;

revoke execute on function public.update_calendar_bot(uuid, text, text, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.update_calendar_bot(uuid, text, text, timestamptz, integer)
  to service_role;

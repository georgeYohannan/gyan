-- Stop recording has to work from the new phase too.
--
-- FOUND BY THE FOUNDER, minutes after the phase it depends on went live. A notetaker was in a
-- real GoTo Meeting call, the note correctly said "In the call" -- and pressing **Stop recording**
-- answered "That bot has already finished." while the bot sat there in the participant list.
--
-- `bot_for_stop` keeps its own list of the phases a bot can be stopped in, and it is written as
-- `not in (...)`, which is why it was missed when every other list gained the new word on
-- 2026-12-09: a search for the phases it allows does not find a list of the phases it refuses.
--
-- WHY THIS IS WORSE THAN A WRONG LABEL. Everything else that went wrong that day was Gyan
-- describing a bot badly. This was Gyan refusing to get a notetaker out of somebody's meeting
-- when they asked it to. "Stop recording" is the one control the people in a call have, and a
-- recording nobody can stop is the thing hard rule 8 is about.
--
-- Nothing else changes. The function still checks membership, still refuses a bot with no id yet,
-- and still leaves every phase change to record_bot_phase.
create or replace function public.bot_for_stop(p_meeting_id uuid, p_user_id uuid)
returns table (external_id text, provider text, phase text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  bot public.meeting_bots;
begin
  select * into bot from public.meeting_bots mb where mb.meeting_id = p_meeting_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_user_id is null or not exists (
    select 1 from public.account_members am
    where am.account_id = bot.account_id and am.user_id = p_user_id
  ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  -- EVERY PHASE WHERE A BOT IS STILL IN SOMEBODY'S CALL. 'joined' is the one added on 2026-12-09:
  -- in the call, not recording yet. 'scheduled' is deliberately NOT here -- a booking that has
  -- not started has no bot to stop, and is cancelled from Upcoming meetings instead; it would
  -- fall at the next line anyway, having no id.
  if bot.phase not in ('joining', 'waiting', 'joined', 'recording') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  if bot.external_id is null then
    raise exception 'not_started' using errcode = 'P0001';
  end if;

  return query select bot.external_id, bot.provider, bot.phase;
end;
$$;

revoke execute on function public.bot_for_stop(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bot_for_stop(uuid, uuid) to service_role;

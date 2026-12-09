-- More meeting platforms (prompt 15.5): Webex and GoTo Meeting, and the list stops living in code.
--
-- WHAT WAS WRONG. Which platforms Gyan can send a bot to was written down in THREE places: twice
-- in TypeScript (src/lib/meeting-links.ts and supabase/functions/_shared/meeting-bot/platforms.ts)
-- and once here, as `check (platform in ('zoom', 'meet', 'teams'))` on meeting_bots. So a platform
-- that broke could only be switched off by shipping a new release, which on a phone means waiting
-- for Apple. The founder asked for a switch per platform, and this is it.
--
-- AFTER THIS FILE, public.meeting_platforms IS THE LIST. A row is a platform: what it is called,
-- whether it is on, which links belong to it, what to tell somebody about getting the bot admitted,
-- what it cannot do, and whether the founder has really tested it. Turning one off is one click in
-- the Supabase dashboard and takes effect on the next screen draw -- and, because start_bot_note
-- reads the same row, no client can get round it.
--
-- THIS FILE BREAKS THE RULE THAT MIGRATIONS ONLY ADD THINGS, IN THREE PLACES, ALL ON PURPOSE:
--   1. meeting_bots.platform loses its `check (platform in (...))` and gains a foreign key to
--      meeting_platforms (key). The three words that were allowed are seeded below first, so no
--      existing row can be left behind.
--   2. public.record_bot_phase and public.fail_bot are DROPPED and recreated, because each takes
--      one more argument (the failure code). Everything else about them is unchanged.
--   3. public.start_bot_note and public.start_calendar_bot_note are replaced, because the platform
--      check becomes a lookup. `bad_platform` is still raised for a word nobody knows; a platform
--      that exists but is switched off raises `platform_off`, which is a different message.
-- Nothing is deleted and no data is touched.
--
-- WHY THE LINK PATTERNS ARE DATA AND NOT A REGULAR EXPRESSION. It would be shorter to store a
-- regex per platform and run it. It would also mean a typo in the dashboard could hang the app on
-- every keystroke, and the founder cannot be expected to write a safe regex. So a pattern is a
-- small list of hosts and a small list of path rules, each one of four shapes the code knows how
-- to run. The worst a bad row can do is stop matching.
--
-- WHY GoTo MEETING NEEDS ITS OWN CONSENT WORDING. GoTo does not let a bot send chat messages, so
-- the notice Gyan says in the meeting cannot be said there. `chat_notice` is false on that row, and
-- the Meeting link screen then asks for a different confirmation (src/content/bot-consent.ts,
-- QUIET_BOT_CONSENT_LINES). The founder chose this on 2026-12-08 having been shown the gap.

-- ---------------------------------------------------------------------------
-- 1. The platforms themselves.
-- ---------------------------------------------------------------------------
create table public.meeting_platforms (
  -- The word that goes in meeting_bots.platform. Short, lower case, never shown to anybody.
  key text primary key check (key = pg_catalog.lower(key) and pg_catalog.length(key) between 2 and 20),
  -- What people call it. This is what appears on a screen.
  label text not null check (pg_catalog.btrim(label) <> ''),
  -- OFF stops everything: the link is not recognised, and start_bot_note refuses.
  enabled boolean not null default false,
  -- 'tested' only after the founder has held a real meeting on it and said so. Nothing else may
  -- move this. The app shows it as a Tested or Beta badge beside the platform's name.
  maturity text not null default 'beta' check (maturity in ('tested', 'beta')),
  sort_order integer not null default 100,
  -- WHICH LINKS BELONG TO THIS PLATFORM. See the note at the top of this file for why these are
  -- lists rather than a regular expression.
  --
  --   hosts       [{"match": "exact" | "suffix", "value": "zoom.us"}]
  --   path_rules  [{"kind": "prefix", "value": "/j/"},        the path starts with this
  --               {"kind": "query",  "value": "MTID"},        the link carries this parameter
  --               {"kind": "code"},                           the Google Meet abc-defg-hij shape
  --               {"kind": "slug", "min": 6}]                 one path segment, at least this long
  --
  -- A path rule may carry "host": "app.goto.com" to apply to one of the hosts only. Without it, it
  -- applies to all of them. Any ONE rule matching is enough.
  hosts jsonb not null default '[]'::jsonb,
  path_rules jsonb not null default '[]'::jsonb,
  -- How somebody gets the bot let in, in plain words. This replaces WAITING_ROOM_ADVICE, which
  -- used to be a hardcoded list in src/lib/meeting-bot.ts.
  admit_advice text not null check (pg_catalog.btrim(admit_advice) <> ''),
  -- What this platform cannot do, as short plain lines. Shown on the Meeting link screen.
  limits jsonb not null default '[]'::jsonb,
  -- CAN THE BOT SAY IN THE MEETING THAT IT IS RECORDING? False on GoTo Meeting, which does not
  -- allow a bot to write in the chat at all. A false here changes which consent is asked for.
  chat_notice boolean not null default true,
  -- How long the bot may sit in a waiting room before it gives up. Null means the service's own
  -- default. This replaces WAITING_ROOM_SECONDS, which was hardcoded in the vendor's file.
  waiting_room_seconds integer check (waiting_room_seconds is null or waiting_room_seconds between 60 and 3600),
  -- The founder's own working notes. NEVER shown in the app.
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index meeting_platforms_on_idx on public.meeting_platforms (sort_order) where enabled;

alter table public.meeting_platforms enable row level security;

-- Everybody signed in can read the list, exactly like plans: it is what Gyan offers, not anybody's
-- data. Nobody can write it from the app -- there is no insert, update or delete grant below, so
-- the only way to change a row is the Supabase dashboard, the same way the bot switch works.
create policy "Read meeting platforms" on public.meeting_platforms
  for select to authenticated using (true);

revoke all on public.meeting_platforms from anon, authenticated;
grant select on public.meeting_platforms to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The five platforms, as rows.
-- ---------------------------------------------------------------------------
-- The three patterns that were in code are copied here EXACTLY, so nothing a person could paste
-- before stops working today. Webex and GoTo are new, written from the bot service's own
-- meeting-URL page read on 2026-12-08.
--
-- MATURITY IS WHAT HAS REALLY BEEN TESTED, not what we hope. docs/product-spec.md feature 10 says
-- Google Meet and Teams have joined a real call and that "Zoom is untested against a real call",
-- so Zoom starts on 'beta' alongside the two new ones. Only the founder moves a row to 'tested'.
insert into public.meeting_platforms
  (key, label, enabled, maturity, sort_order, hosts, path_rules, admit_advice, limits,
   chat_notice, waiting_room_seconds, notes)
values
  ('meet', 'Google Meet', true, 'tested', 10,
   '[{"match": "exact", "value": "meet.google.com"}]'::jsonb,
   '[{"kind": "code"}, {"kind": "prefix", "value": "/lookup/"}, {"kind": "slug", "min": 6}]'::jsonb,
   'Somebody already in the call has to let Gyan in. In Google Meet that has to be somebody signed in to the host’s Google Workspace, so often only the host or a co-host sees the request.',
   '["Livestreams and breakout rooms cannot be recorded.", "A meeting that needs people to sign in with a Google account cannot be joined."]'::jsonb,
   true, 600,
   'Tested against a real call in prompt 14. The waiting room times out after 10 minutes, which is Meet''s own limit.'),

  ('teams', 'Microsoft Teams', true, 'tested', 20,
   '[{"match": "exact", "value": "teams.microsoft.com"},
     {"match": "exact", "value": "teams.cloud.microsoft"},
     {"match": "exact", "value": "teams.microsoft.us"},
     {"match": "suffix", "value": ".teams.microsoft.us"},
     {"match": "exact", "value": "teams.live.com"}]'::jsonb,
   '[{"kind": "prefix", "value": "/l/meetup-join/"},
     {"kind": "prefix", "value": "/l/meeting/join"},
     {"kind": "prefix", "value": "/meet/"},
     {"kind": "prefix", "value": "/v2/"},
     {"kind": "prefix", "value": "/light-meetings/launch"}]'::jsonb,
   'Somebody already in the call has to let Gyan in from the lobby. If the organiser has blocked outside people, Gyan cannot join at all.',
   '["Town halls, live events and meetings that need registration cannot be joined.", "Breakout rooms cannot be recorded."]'::jsonb,
   true, 1800,
   'Tested against a real call in prompt 14. The gov and dod hosts are the United States government clouds.'),

  ('zoom', 'Zoom', true, 'beta', 30,
   '[{"match": "exact", "value": "zoom.us"},
     {"match": "suffix", "value": ".zoom.us"},
     {"match": "exact", "value": "zoom.com"},
     {"match": "suffix", "value": ".zoom.com"}]'::jsonb,
   '[{"kind": "prefix", "value": "/j/"},
     {"kind": "prefix", "value": "/w/"},
     {"kind": "prefix", "value": "/s/"},
     {"kind": "prefix", "value": "/my/"}]'::jsonb,
   'Somebody already in the call has to let Gyan in from the waiting room, and the host has to allow recording.',
   '["The host has to approve the request to record, and gets about 60 seconds to answer.", "Meetings that only allow signed-in people cannot be joined.", "Zoom webinars that need registration cannot be joined."]'::jsonb,
   true, 1200,
   'BETA because no real Zoom call has ever been tested (docs/product-spec.md feature 10). Zoom is the only platform where recording needs the host to say yes.'),

  ('webex', 'Webex', true, 'beta', 40,
   '[{"match": "suffix", "value": ".webex.com"}]'::jsonb,
   '[{"kind": "prefix", "value": "/wbxmjs/joinservice/"},
     {"kind": "query", "value": "MTID"},
     {"kind": "prefix", "value": "/meet/"},
     {"kind": "prefix", "value": "/join/"}]'::jsonb,
   'Somebody already in the call has to let Gyan in. Webex needs no permission to record once it is in.',
   '["A meeting that needs a PIN or a password cannot be joined.", "Webex webinars cannot be joined.", "Speaker names can come back missing if the host is on a free Webex plan with captions turned off."]'::jsonb,
   true, 1200,
   'Added 2026-12-08. No credentials needed. A Webex administrator can block bots org-wide under Control Hub, Services, Meeting, Settings. Cisco allows 100 bots in calls at once across the whole of Gyan.'),

  ('goto', 'GoTo Meeting', true, 'beta', 50,
   '[{"match": "exact", "value": "app.goto.com"},
     {"match": "exact", "value": "meet.goto.com"},
     {"match": "exact", "value": "gotomeet.me"},
     {"match": "exact", "value": "global.gotomeeting.com"}]'::jsonb,
   '[{"kind": "prefix", "value": "/meeting/", "host": "app.goto.com"},
     {"kind": "slug", "min": 4, "host": "meet.goto.com"},
     {"kind": "slug", "min": 3, "host": "gotomeet.me"},
     {"kind": "prefix", "value": "/join/", "host": "global.gotomeeting.com"}]'::jsonb,
   'Gyan joins the call and starts recording straight away. GoTo needs no permission to record.',
   '["Gyan cannot write in the GoTo chat, so its name in the participant list is the only notice the other people get.", "A meeting with a password cannot be joined.", "GoTo webinars cannot be joined."]'::jsonb,
   false, 1200,
   'Added 2026-12-08, and the bot service calls it Beta itself. chat_notice is FALSE: GoTo does not let a bot send chat messages, so the Meeting link screen asks for the quiet consent wording instead.');

-- ---------------------------------------------------------------------------
-- 3. One place that reads a platform row, and refuses for the right reason.
-- ---------------------------------------------------------------------------
-- Three outcomes, three different things to say: a word nobody knows (`bad_platform`), a platform
-- that exists but the founder has switched off (`platform_off`), or the row.
create function private.platform_or_raise(p_key text)
returns public.meeting_platforms
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  the_row public.meeting_platforms;
begin
  select * into the_row from public.meeting_platforms mp where mp.key = p_key;
  if not found then
    raise exception 'bad_platform' using errcode = 'P0001';
  end if;
  if not the_row.enabled then
    raise exception 'platform_off' using errcode = 'P0001';
  end if;
  return the_row;
end;
$$;

revoke execute on function private.platform_or_raise(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. meeting_bots: the platform is a reference now, and a failure carries a code.
-- ---------------------------------------------------------------------------
-- The check constraint goes and a foreign key takes its place. The seeds above ran first, so every
-- row that already exists ('zoom', 'meet' or 'teams') has something to point at.
alter table public.meeting_bots drop constraint if exists meeting_bots_platform_check;
alter table public.meeting_bots
  add constraint meeting_bots_platform_fkey
  foreign key (platform) references public.meeting_platforms (key);

-- WHY A CODE AS WELL AS A SENTENCE. failure_reason is the words somebody reads, and it is written
-- by the server so an old copy of the app still shows something true. But a sentence cannot be
-- looked up, so the app cannot offer the right way forward for it. The code can: the app turns it
-- into a message AND three things to do next (src/content/bot-failures.ts).
alter table public.meeting_bots add column if not exists failure_code text;

-- ---------------------------------------------------------------------------
-- 5. Every bot attempt, and nothing anybody said.
-- ---------------------------------------------------------------------------
-- The founder asked to be able to see how often a bot actually works, per platform. This is the
-- only table in Gyan whose whole purpose is counting.
--
-- NO WORDS FROM ANY MEETING EVER GO IN HERE. Not a title, not a link, not a transcript, not a
-- participant, not an email address. Four facts: which platform, what happened, why, and when.
-- meeting_id is here so one bad attempt can be traced back to its note, and carries NO foreign
-- key -- the same choice audit_log makes, so deleting a note never rewrites history.
create table public.bot_attempts (
  id bigint generated always as identity primary key,
  account_id uuid not null,
  meeting_id uuid,
  platform text not null references public.meeting_platforms (key),
  -- recording      the bot got in and recorded. This is the only success.
  -- never_admitted nobody let it in.
  -- refused        it never left the ground: a limit, the switch, a platform that is off.
  -- failed         it got as far as the service and then did not record.
  result text not null check (result in ('recording', 'never_admitted', 'refused', 'failed')),
  -- Gyan's own short code, never the vendor's. Null when there is nothing to add.
  reason_code text check (reason_code is null or pg_catalog.length(reason_code) <= 40),
  at timestamptz not null default now()
);

create index bot_attempts_platform_idx on public.bot_attempts (platform, at);
create index bot_attempts_account_idx on public.bot_attempts (account_id, at);

alter table public.bot_attempts enable row level security;

create policy "Read bot attempts of own accounts" on public.bot_attempts
  for select to authenticated using ((select private.is_account_member(account_id)));

revoke all on public.bot_attempts from anon, authenticated;
grant select on public.bot_attempts to authenticated;

-- Written from the server and from the phase recorder. Never from the app.
create function public.record_bot_attempt(
  p_account_id uuid,
  p_meeting_id uuid,
  p_platform text,
  p_result text,
  p_reason_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A platform nobody knows is counted as nothing rather than refused. This function exists to
  -- keep a count; it must never be the thing that breaks a bot.
  if p_account_id is null or p_platform is null
     or not exists (select 1 from public.meeting_platforms mp where mp.key = p_platform) then
    return;
  end if;
  if p_result not in ('recording', 'never_admitted', 'refused', 'failed') then
    return;
  end if;
  insert into public.bot_attempts (account_id, meeting_id, platform, result, reason_code)
  values (p_account_id, p_meeting_id, p_platform, p_result,
          nullif(pg_catalog.btrim(pg_catalog.left(coalesce(p_reason_code, ''), 40)), ''));
end;
$$;

revoke execute on function public.record_bot_attempt(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_bot_attempt(uuid, uuid, text, text, text) to service_role;

-- HOW THE FOUNDER SEES THE SUCCESS RATE. In the Supabase dashboard: SQL Editor, then
--     select * from private.bot_success_by_platform;
--
-- It is deliberately NOT granted to the app. A success rate across every account is a number for
-- whoever runs Gyan, not for a customer, and a view that nobody can reach from the app is one
-- fewer thing to reason about.
create view private.bot_success_by_platform as
select
  p.label as platform,
  p.maturity,
  pg_catalog.count(*) as attempts,
  pg_catalog.count(*) filter (where a.result = 'recording') as recorded,
  pg_catalog.count(*) filter (where a.result = 'never_admitted') as never_let_in,
  pg_catalog.count(*) filter (where a.result = 'refused') as refused,
  pg_catalog.count(*) filter (where a.result = 'failed') as failed,
  pg_catalog.round(
    100.0 * pg_catalog.count(*) filter (where a.result = 'recording') / pg_catalog.count(*), 1
  ) as success_percent,
  pg_catalog.max(a.at) as last_attempt
from public.bot_attempts a
join public.meeting_platforms p on p.key = a.platform
group by p.label, p.maturity, p.sort_order
order by p.sort_order;

revoke all on private.bot_success_by_platform from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. record_bot_phase: carries the failure code, and counts the attempt.
-- ---------------------------------------------------------------------------
-- Dropped and recreated rather than replaced, because it takes one more argument. Everything else
-- about it is unchanged, including the out-of-order defence that is the whole reason it exists.
--
-- THE COUNT HAPPENS HERE because this is the one place a phase changes, so it is the one place
-- that knows the outcome exactly once. A bot that goes joining -> waiting -> recording is counted
-- the moment it starts recording and never again, because the row is already past that rank by the
-- time a second event arrives.
drop function if exists public.record_bot_phase(uuid, text, text);

create function public.record_bot_phase(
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
  -- 'scheduled' and 'joining' share rank 0, so without the first clause a booking could never
  -- start. 'scheduled' is never passed INTO this function; it only exists as a starting state.
  if bot.phase <> 'scheduled' and new_rank <= bot.phase_rank and p_phase <> 'failed' then
    return;
  end if;

  note_status := case p_phase
    when 'joining' then 'joining'
    when 'waiting' then 'waiting'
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
      and m.status in ('scheduled', 'joining', 'waiting', 'recording', 'processing');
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
-- 7. fail_bot: the same, with a code.
-- ---------------------------------------------------------------------------
drop function if exists public.fail_bot(uuid, text);

create function public.fail_bot(p_meeting_id uuid, p_reason text, p_failure_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.record_bot_phase(p_meeting_id, 'failed', p_reason, p_failure_code);
end;
$$;

revoke execute on function public.fail_bot(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fail_bot(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 8. start_bot_note: the platform is looked up, not listed.
-- ---------------------------------------------------------------------------
-- The ONLY change is the three lines where `p_platform not in ('zoom', 'meet', 'teams')` used to
-- be. Everything else -- the membership check, the stale sweep, the four gates, the rows written --
-- is exactly as it was in 20261204100000.
--
-- THIS IS WHAT MAKES THE SWITCH REAL. The screen also hides a platform that is off, but a screen
-- is only a suggestion: anybody can post to a server function. Refusing here means a platform that
-- is off cannot be used by anything, ever.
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

  -- Raises bad_platform for a word nobody knows, platform_off for one the founder has turned off.
  perform private.platform_or_raise(p_platform);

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
-- 9. start_calendar_bot_note: the same one change.
-- ---------------------------------------------------------------------------
-- A meeting Gyan books by itself goes through the same gate. A platform that is switched off is
-- not booked from a calendar either, which is the point: turning Webex off has to mean off.
create or replace function public.start_calendar_bot_note(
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

  perform private.platform_or_raise(p_platform);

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

  the_reserved := case
    when p_expected_minutes is null or p_expected_minutes <= 0 then the_minutes
    else least(greatest(30, p_expected_minutes + 30), coalesce(the_minutes, p_expected_minutes + 30))
  end;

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

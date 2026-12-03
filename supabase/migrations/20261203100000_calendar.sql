-- Connect a calendar (prompt 15): the bot joins chosen meetings on its own.
--
-- THE SWITCH STILL DECIDES EVERYTHING. Every door here calls private.assert_bot_allowed, which
-- refuses first of all when the meeting_bot switch is off. Connecting a calendar on an account
-- with the switch off schedules nothing, ever. That is the hard rule from the brief and it is
-- kept in SQL rather than in the app.
--
-- THIS FILE REVERSES A WRITTEN PRODUCT DECISION, ON THE FOUNDER'S INSTRUCTION.
-- docs/decisions.md 2026-11-21 said: "Auto-join only ever records meetings the person has turned
-- on, one at a time. There is no 'record everything in my calendar' setting, and there will not
-- be one in version 1." There now is one -- calendar_connections.rule may be 'organizer' or
-- 'any_link'. The founder was shown the consent argument in that decision and chose to build it
-- anyway (docs/decisions.md 2026-12-03). The brakes that remain are the switch, a one-time
-- auto-join consent stored on the connection, skip_words, and skip_without_outside_guests.
-- The default is still 'chosen', which is the old behaviour exactly.
--
-- THIS FILE BREAKS THE RULE THAT MIGRATIONS ONLY ADD THINGS, IN TWO PLACES, BOTH ON PURPOSE:
--
--   1. meeting_bots_external_idx was UNIQUE on (provider, external_id). It is now a plain index.
--      One bot may now be shared by several notes. That is forced by the deduplication rule the
--      founder chose: one bot per meeting across the whole of Gyan, so two different accounts in
--      one call share a single bot (and a single $0.50/hour). Without this change the second
--      account's note would sit at 'joining' for ever and never get any audio -- the unique index
--      would refuse to write its provider id at all. Nothing is lost by dropping it: the thing it
--      protected against was two rows claiming one bot, and that is now the point.
--
--   2. public.bot_note_for_event returned ONE uuid. It now `returns setof uuid` -- every note
--      that bot feeds. The old signature is dropped and recreated, so the webhook has to loop.
--      Returning one row and silently ignoring the rest would be the same bug as (1).
--
-- Everything else here only adds. No data is touched.
--
-- WHAT GYAN STORES, AND WHAT IT DELIBERATELY DOES NOT.
-- The founder's choice was to keep no calendar content at all. So these two tables hold the
-- provider's id for the calendar, the connected email address, the rules, and the on/off choices.
-- They hold NO meeting titles, NO times beyond the one timestamp needed to purge an old row, NO
-- attendees, NO meeting URLs -- and NOT EVEN THE REFRESH TOKEN. The OAuth callback hands that
-- straight to the bot service and forgets it (supabase/functions/calendar-oauth/index.ts). There
-- is therefore no token on this account to leak, and nothing to encrypt. Titles and attendees
-- are read live for the duration of one screen draw and never written down.

-- ---------------------------------------------------------------------------
-- 1. calendar_connections: one row per person per provider.
-- ---------------------------------------------------------------------------
-- NOT a row on `integrations`, which is where recap_email and meeting_bot live. integrations is
-- unique on (account_id, kind), so it can hold one row per ACCOUNT. A calendar belongs to a
-- PERSON: every team member connects their own, and two people on one account must be able to
-- have one each. That is the whole reason this is a table of its own.
create table public.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  -- Not nullable, unlike meetings.created_by: a connection with nobody behind it is meaningless,
  -- and deleting the person should take their calendar with them.
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  -- The bot service's own id for this calendar. Free text, like meeting_bots.provider, so
  -- swapping service needs no migration.
  external_id text not null,
  -- Which mailbox was connected. Shown back to the person so they can see which account it is,
  -- and used to work out who the organizer is and which attendees are outside guests.
  connected_email text not null,
  status text not null default 'connecting'
    check (status in ('connecting', 'connected', 'disconnected')),
  -- 'chosen'    -- only meetings the person turned on. THE DEFAULT, and the old behaviour.
  -- 'organizer' -- every meeting with a video link that this person organized.
  -- 'any_link'  -- every meeting with a video link.
  rule text not null default 'chosen' check (rule in ('chosen', 'organizer', 'any_link')),
  -- Skip a meeting if its title contains any of these, compared lowercased. A brake, so it only
  -- ever reduces what is recorded.
  skip_words text[] not null default '{}',
  -- Skip a meeting where every attendee shares the connected address's domain -- an internal
  -- stand-up, usually. Also only ever a brake.
  skip_without_outside_guests boolean not null default false,
  -- The one-time auto-join consent. Null until the person switches a broad rule on, and
  -- set_calendar_rules REFUSES a broad rule while it is null (see section 4). Copied onto every
  -- meeting_bots row a rule creates, so no recording ever exists without a consent behind it.
  consent_version text,
  consent_text_hash text,
  consented_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One calendar per person per provider. Connecting the same provider again replaces the row
  -- rather than making a second one.
  unique (user_id, provider)
);

-- The read the webhook makes on every sync event, by the service's own id.
create unique index calendar_connections_external_idx
  on public.calendar_connections (external_id);

alter table public.calendar_connections enable row level security;

-- A PERSON READS THEIR OWN, NOT THEIR ACCOUNT'S. This is narrower than every other read rule in
-- Gyan, and deliberately so: notes are shared across an account because that is the product, but
-- which mailbox a colleague connected is nobody else's business.
create policy "Read your own calendar connections" on public.calendar_connections
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.calendar_connections from anon, authenticated;
grant select on public.calendar_connections to authenticated;

-- ---------------------------------------------------------------------------
-- 2. calendar_choices: the on/off overrides, and nothing else.
-- ---------------------------------------------------------------------------
-- A row exists only where the person has overruled the rule. Under the default 'chosen' rule an
-- 'on' row is how a meeting gets recorded at all; under a broad rule an 'off' row is how one is
-- kept out, and it has to be written down or the next sync would put the bot straight back.
--
-- starts_at IS THE ONLY THING ABOUT THE MEETING ITSELF THAT IS STORED, and it is here for one
-- reason: so the retention function can delete the row once the meeting is past. It is not shown
-- to anybody and nothing reads it but the purge.
create table public.calendar_choices (
  connection_id uuid not null references public.calendar_connections (id) on delete cascade,
  event_external_id text not null,
  -- The provider's stable id for a recurring series. Kept so that turning one instance on can
  -- later be offered for the whole series without a second table.
  ical_uid text,
  decision text not null check (decision in ('on', 'off')),
  starts_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (connection_id, event_external_id)
);

create index calendar_choices_purge_idx on public.calendar_choices (starts_at);

alter table public.calendar_choices enable row level security;

create policy "Read your own meeting choices" on public.calendar_choices
  for select to authenticated using (
    exists (
      select 1 from public.calendar_connections c
      where c.id = connection_id and c.user_id = (select auth.uid())
    )
  );

revoke all on public.calendar_choices from anon, authenticated;
grant select on public.calendar_choices to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The audit log learns two new words.
-- ---------------------------------------------------------------------------
-- Connecting and disconnecting a calendar is exactly the kind of thing the owner should be able
-- to see afterwards. Both are written by the server with record_audit, because record_my_action
-- accepts only three actions on purpose and this is not one of them.
--
-- The check constraint has to be dropped and remade; there is no "add a value" for a text check.
alter table public.audit_log drop constraint if exists audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check check (action in (
  'sign_in',
  'note_view',
  'note_export',
  'note_share',
  'note_delete',
  'settings_change',
  'team_change',
  'account_delete',
  'retention_delete',
  'consent_accept',
  'two_factor_on',
  'two_factor_off',
  'data_export',
  'calendar_connect',
  'calendar_disconnect'
));

-- ---------------------------------------------------------------------------
-- 4. The doors the app may open.
-- ---------------------------------------------------------------------------

-- What the Integrations screen draws. Returns the person's own connection or no rows at all.
-- is_owner comes back too, because renaming the bot is still owner-only and that row sits on the
-- same screen.
create function public.get_my_calendar()
returns table (
  id uuid,
  provider text,
  connected_email text,
  status text,
  rule text,
  skip_words text[],
  skip_without_outside_guests boolean,
  has_consent boolean,
  bot_enabled boolean,
  is_owner boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_account uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  -- The owner's account first, the same order pickAccount uses in the server functions, so a
  -- person who owns one account and is a member of another gets their own.
  select am.account_id into my_account
  from public.account_members am
  where am.user_id = me
  order by case when am.role = 'owner' then 0 else 1 end, am.account_id
  limit 1;

  if my_account is null then
    raise exception 'no_account' using errcode = 'P0001';
  end if;

  return query
  select c.id, c.provider, c.connected_email, c.status, c.rule, c.skip_words,
         c.skip_without_outside_guests,
         (c.consent_version is not null and c.consent_text_hash is not null) as has_consent,
         (select private.meeting_bot_enabled(my_account)) as bot_enabled,
         (select private.is_account_owner(my_account)) as is_owner
  from public.calendar_connections c
  where c.user_id = me
  order by c.created_at
  limit 1;
end;
$$;

-- Change the rules. The person's OWN connection only -- the row is found by auth.uid(), never by
-- an id the caller passes, so there is no id to tamper with.
--
-- A BROAD RULE CANNOT BE SET WITHOUT THE AUTO-JOIN CONSENT. That is checked here, in SQL, so an
-- old copy of the app cannot switch one on without asking. The consent words are checked against
-- the ones currently on screen by the server function before it gets here; this only insists that
-- there is one.
create function public.save_calendar_rules(
  p_rule text,
  p_skip_words text[],
  p_skip_without_outside_guests boolean,
  p_consent_version text default null,
  p_consent_hash text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  row_id uuid;
  have_version text;
  have_hash text;
  clean_words text[];
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if p_rule is null or p_rule not in ('chosen', 'organizer', 'any_link') then
    raise exception 'bad_rule' using errcode = 'P0001';
  end if;

  select c.id, c.consent_version, c.consent_text_hash
    into row_id, have_version, have_hash
  from public.calendar_connections c
  where c.user_id = me
  order by c.created_at
  limit 1;

  if row_id is null then
    raise exception 'no_calendar' using errcode = 'P0001';
  end if;

  -- A new consent may arrive with this call. Keep whichever we end up with.
  if p_consent_version is not null and pg_catalog.btrim(p_consent_version) <> ''
     and p_consent_hash is not null and pg_catalog.btrim(p_consent_hash) <> '' then
    have_version := p_consent_version;
    have_hash := p_consent_hash;
  end if;

  if p_rule <> 'chosen' and (have_version is null or have_hash is null) then
    raise exception 'no_auto_join_consent' using errcode = 'P0001';
  end if;

  -- Trim, lowercase, drop the blanks, cap each word and the list. A skip word is matched
  -- lowercased, so storing it lowercased means the comparison cannot be got wrong later.
  select pg_catalog.array_agg(w) into clean_words
  from (
    select distinct pg_catalog.left(pg_catalog.lower(pg_catalog.btrim(x)), 100) as w
    from pg_catalog.unnest(coalesce(p_skip_words, '{}'::text[])) as x
    where pg_catalog.btrim(x) <> ''
    limit 50
  ) as kept;

  update public.calendar_connections
  set rule = p_rule,
      skip_words = coalesce(clean_words, '{}'::text[]),
      skip_without_outside_guests = coalesce(p_skip_without_outside_guests, false),
      consent_version = have_version,
      consent_text_hash = have_hash,
      consented_at = case
        when have_version is not null and consented_at is null then pg_catalog.now()
        else consented_at
      end,
      updated_at = pg_catalog.now()
  where id = row_id;
end;
$$;

-- Turn one meeting on or off. Writes only the override; the bot itself is scheduled by the server
-- function afterwards, because only that can talk to the bot service.
--
-- p_decision null REMOVES the override, putting the meeting back under whatever the rule says.
create function public.set_calendar_choice(
  p_event_id text,
  p_ical_uid text,
  p_decision text,
  p_starts_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  row_id uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if p_event_id is null or pg_catalog.btrim(p_event_id) = ''
     or pg_catalog.length(p_event_id) > 500 then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if p_decision is not null and p_decision not in ('on', 'off') then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  select c.id into row_id
  from public.calendar_connections c
  where c.user_id = me
  order by c.created_at
  limit 1;

  if row_id is null then
    raise exception 'no_calendar' using errcode = 'P0001';
  end if;

  if p_decision is null then
    delete from public.calendar_choices
    where connection_id = row_id and event_external_id = p_event_id;
    return;
  end if;

  if p_starts_at is null then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  insert into public.calendar_choices
    (connection_id, event_external_id, ical_uid, decision, starts_at)
  values (row_id, p_event_id, nullif(pg_catalog.btrim(p_ical_uid), ''), p_decision, p_starts_at)
  on conflict (connection_id, event_external_id) do update
  set decision = excluded.decision,
      ical_uid = excluded.ical_uid,
      starts_at = excluded.starts_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The doors only the server may open.
-- ---------------------------------------------------------------------------
--
-- EVERY ONE OF THESE TAKES WHO IT IS ACTING FOR AS AN ARGUMENT, because `auth.uid()` is null
-- when a server function calls with the project's secret key. A function that read auth.uid()
-- and was called that way would raise 'not_signed_in' and the whole feature would be dead on the
-- first press -- which is exactly what happened on 2026-12-03 before this section was split out.
-- The rule: a door the app opens reads auth.uid(); a door the server opens is handed the person.

-- Write down a connection the OAuth callback has just made at the bot service. Upserts, so
-- connecting the same provider twice replaces the row rather than stacking up.
--
-- NOTHING HERE TAKES A TOKEN. There is no column for one. The refresh token went to the bot
-- service and was forgotten in the same function call.
create function public.connect_calendar(
  p_account_id uuid,
  p_user_id uuid,
  p_provider text,
  p_external_id text,
  p_email text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if p_user_id is null or not exists (
    select 1 from public.account_members am
    where am.account_id = p_account_id and am.user_id = p_user_id
  ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if p_provider not in ('google', 'microsoft') then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if p_external_id is null or pg_catalog.btrim(p_external_id) = ''
     or p_email is null or pg_catalog.btrim(p_email) = '' then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  insert into public.calendar_connections
    (account_id, user_id, provider, external_id, connected_email, status)
  values (p_account_id, p_user_id, p_provider, p_external_id,
          pg_catalog.lower(pg_catalog.btrim(p_email)), 'connected')
  on conflict (user_id, provider) do update
  set external_id = excluded.external_id,
      connected_email = excluded.connected_email,
      account_id = excluded.account_id,
      status = 'connected',
      updated_at = pg_catalog.now()
  returning id into new_id;

  return new_id;
end;
$$;

-- Everything the webhook needs to decide what to do with one calendar's events, found by the bot
-- service's own id for it.
create function public.calendar_for_event(p_external_id text)
returns table (
  id uuid,
  external_id text,
  account_id uuid,
  user_id uuid,
  provider text,
  connected_email text,
  status text,
  rule text,
  skip_words text[],
  skip_without_outside_guests boolean,
  consent_version text,
  consent_text_hash boolean,
  bot_enabled boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select c.id, c.external_id, c.account_id, c.user_id, c.provider, c.connected_email, c.status,
         c.rule, c.skip_words, c.skip_without_outside_guests, c.consent_version,
         (c.consent_text_hash is not null) as consent_text_hash,
         (select private.meeting_bot_enabled(c.account_id)) as bot_enabled
  from public.calendar_connections c
  where c.external_id = p_external_id;
end;
$$;

-- The same thing, found by the person instead of by the service's id. This is what the screens go
-- through: they never learn the service's own id for the calendar, and have no use for it.
create function public.calendar_for_user(p_user_id uuid)
returns table (
  id uuid,
  external_id text,
  account_id uuid,
  user_id uuid,
  provider text,
  connected_email text,
  status text,
  rule text,
  skip_words text[],
  skip_without_outside_guests boolean,
  consent_version text,
  consent_text_hash boolean,
  bot_enabled boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select c.id, c.external_id, c.account_id, c.user_id, c.provider, c.connected_email, c.status,
         c.rule, c.skip_words, c.skip_without_outside_guests, c.consent_version,
         (c.consent_text_hash is not null) as consent_text_hash,
         (select private.meeting_bot_enabled(c.account_id)) as bot_enabled
  from public.calendar_connections c
  where c.user_id = p_user_id
  order by c.created_at
  limit 1;
end;
$$;

-- The overrides for one connection, for the events the sync is looking at.
create function public.calendar_choices_for(p_connection_id uuid, p_event_ids text[])
returns table (event_external_id text, decision text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select ch.event_external_id, ch.decision
  from public.calendar_choices ch
  where ch.connection_id = p_connection_id
    and ch.event_external_id = any(coalesce(p_event_ids, '{}'::text[]));
end;
$$;

-- Mirror a status change from the bot service.
create function public.set_calendar_status(p_external_id text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('connecting', 'connected', 'disconnected') then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  update public.calendar_connections
  set status = p_status, updated_at = pg_catalog.now()
  where external_id = p_external_id;
end;
$$;

-- Remove the connection and everything stored under it. The calendar at the bot service is
-- deleted first, by the server function; this is the part that is ours.
--
-- Returns what the audit entry needs, because after this runs there is nothing left to read.
create function public.disconnect_calendar(p_user_id uuid, p_connection_id uuid)
returns table (account_id uuid, provider text, external_id text, connected_email text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- NOT called `found`. plpgsql has a special boolean of that name, and a variable called `found`
  -- shadows it, so `if not found` then tries to negate a whole row and the function dies with
  -- "argument of NOT must be type boolean". Caught by npm run check:db on 2026-12-03.
  mine public.calendar_connections;
begin
  select * into mine
  from public.calendar_connections c
  where c.id = p_connection_id and c.user_id = p_user_id;

  if mine.id is null then
    raise exception 'no_calendar' using errcode = 'P0001';
  end if;

  -- calendar_choices goes with it, by the cascade on its foreign key.
  delete from public.calendar_connections where id = p_connection_id;

  return query select mine.account_id, mine.provider, mine.external_id, mine.connected_email;
end;
$$;

-- Turn one meeting on or off, on behalf of somebody.
--
-- The same thing as set_calendar_choice, for the server. It takes the connection rather than
-- finding it from auth.uid(), and the SERVER has already proved that connection is this person's
-- -- it got it from calendar_for_user, keyed by their id.
create function public.set_calendar_choice_for(
  p_connection_id uuid,
  p_event_id text,
  p_ical_uid text,
  p_decision text,
  p_starts_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_event_id is null or pg_catalog.btrim(p_event_id) = ''
     or pg_catalog.length(p_event_id) > 500 then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if p_decision is not null and p_decision not in ('on', 'off') then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.calendar_connections c where c.id = p_connection_id) then
    raise exception 'no_calendar' using errcode = 'P0001';
  end if;

  if p_decision is null then
    delete from public.calendar_choices
    where connection_id = p_connection_id and event_external_id = p_event_id;
    return;
  end if;

  if p_starts_at is null then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  insert into public.calendar_choices
    (connection_id, event_external_id, ical_uid, decision, starts_at)
  values (p_connection_id, p_event_id, nullif(pg_catalog.btrim(p_ical_uid), ''), p_decision,
          p_starts_at)
  on conflict (connection_id, event_external_id) do update
  set decision = excluded.decision,
      ical_uid = excluded.ical_uid,
      starts_at = excluded.starts_at;
end;
$$;

-- Change the rules, on behalf of somebody. Same reasoning as above: the server is handed the
-- person rather than reading auth.uid(), which is null when it calls.
create function public.save_calendar_rules_for(
  p_user_id uuid,
  p_rule text,
  p_skip_words text[],
  p_skip_without_outside_guests boolean,
  p_consent_version text default null,
  p_consent_hash text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_id uuid;
  have_version text;
  have_hash text;
  clean_words text[];
begin
  if p_rule is null or p_rule not in ('chosen', 'organizer', 'any_link') then
    raise exception 'bad_rule' using errcode = 'P0001';
  end if;

  select c.id, c.consent_version, c.consent_text_hash
    into row_id, have_version, have_hash
  from public.calendar_connections c
  where c.user_id = p_user_id
  order by c.created_at
  limit 1;

  if row_id is null then
    raise exception 'no_calendar' using errcode = 'P0001';
  end if;

  if p_consent_version is not null and pg_catalog.btrim(p_consent_version) <> ''
     and p_consent_hash is not null and pg_catalog.btrim(p_consent_hash) <> '' then
    have_version := p_consent_version;
    have_hash := p_consent_hash;
  end if;

  -- A BROAD RULE STILL CANNOT BE SET WITHOUT THE CONSENT, whoever is asking.
  if p_rule <> 'chosen' and (have_version is null or have_hash is null) then
    raise exception 'no_auto_join_consent' using errcode = 'P0001';
  end if;

  select pg_catalog.array_agg(w) into clean_words
  from (
    select distinct pg_catalog.left(pg_catalog.lower(pg_catalog.btrim(x)), 100) as w
    from pg_catalog.unnest(coalesce(p_skip_words, '{}'::text[])) as x
    where pg_catalog.btrim(x) <> ''
    limit 50
  ) as kept;

  update public.calendar_connections
  set rule = p_rule,
      skip_words = coalesce(clean_words, '{}'::text[]),
      skip_without_outside_guests = coalesce(p_skip_without_outside_guests, false),
      consent_version = have_version,
      consent_text_hash = have_hash,
      consented_at = case
        when have_version is not null and consented_at is null then pg_catalog.now()
        else consented_at
      end,
      updated_at = pg_catalog.now()
  where id = row_id;
end;
$$;

-- Whether this account may send a bot at all, asked by the server for one person. The app has
-- get_meeting_bot_settings, which reads auth.uid() and so cannot be used from a server function.
create function public.bot_enabled_for_user(p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  my_account uuid;
begin
  select am.account_id into my_account
  from public.account_members am
  where am.user_id = p_user_id
  order by case when am.role = 'owner' then 0 else 1 end, am.account_id
  limit 1;

  if my_account is null then return false; end if;
  return (select private.meeting_bot_enabled(my_account));
end;
$$;

-- Which note, if any, already has a bot for this calendar event.
--
-- Three things come back, and each one is needed:
--   * meeting_id    -- so a sync does not send a SECOND bot for a meeting that already has one.
--   * shared_bot_key -- so a meeting whose TIME HAS MOVED can be spotted. The key contains the
--                       start time, so a key that no longer matches the event means the booking is
--                       against a time nobody is coming to any more.
--   * phase         -- so a bot that is already in the call is not treated like one that has not
--                       set off yet. Cancelling the first needs the bot told to leave; cancelling
--                       the second is only a booking.
create function public.bot_note_for_calendar_event(p_connection_id uuid, p_event_id text)
returns table (
  meeting_id uuid,
  shared_bot_key text,
  phase text,
  external_id text,
  bot_name text,
  max_minutes integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  -- bot_name and max_minutes come back too, so moving a booking needs no second question: they
  -- were decided when the bot was first asked for and must not be worked out again, or a plan
  -- change between the two would quietly rewrite history.
  select mb.meeting_id, mb.shared_bot_key, mb.phase, mb.external_id, mb.bot_name, mb.max_minutes
  from public.meeting_bots mb
  where mb.calendar_connection_id = p_connection_id
    and mb.calendar_event_id = p_event_id
    and mb.phase <> 'failed';
end;
$$;

-- The same thing for a whole screenful at once.
--
-- The Upcoming screen draws up to four weeks of meetings, and asking one at a time meant one
-- round trip per row -- fifty on a busy calendar, in a server function with a 150-second ceiling,
-- on a screen somebody opens every day. One call instead. `calendar_choices_for` is the same
-- shape, for the same reason.
create function public.bot_notes_for_calendar_events(p_connection_id uuid, p_event_ids text[])
returns table (
  calendar_event_id text,
  meeting_id uuid,
  shared_bot_key text,
  phase text,
  external_id text,
  bot_name text,
  max_minutes integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select mb.calendar_event_id, mb.meeting_id, mb.shared_bot_key, mb.phase, mb.external_id,
         mb.bot_name, mb.max_minutes
  from public.meeting_bots mb
  where mb.calendar_connection_id = p_connection_id
    and mb.calendar_event_id = any(coalesce(p_event_ids, '{}'::text[]))
    and mb.phase <> 'failed';
end;
$$;

-- A meeting moved, so its booking was made again under a new key. Write down the new one, or the
-- next sync would think it had moved all over again and book it a third time.
create function public.update_calendar_bot(
  p_meeting_id uuid,
  p_shared_bot_key text,
  p_external_id text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.meeting_bots
  set shared_bot_key = coalesce(p_shared_bot_key, shared_bot_key),
      external_id = coalesce(p_external_id, external_id),
      updated_at = pg_catalog.now()
  where meeting_id = p_meeting_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. meeting_bots learns where a bot came from.
-- ---------------------------------------------------------------------------
-- Three nullable columns. Null on all three means what every existing row means: somebody pasted
-- a link by hand.
alter table public.meeting_bots
  add column if not exists calendar_connection_id uuid
    references public.calendar_connections (id) on delete set null,
  add column if not exists calendar_event_id text,
  -- The key that decides which meetings share one bot. Deliberately NOT named after the field the
  -- bot service calls it on the wire: a column spelled the same as a vendor's JSON is exactly the
  -- kind of thing that makes a swap stop being one edit, and
  -- __tests__/one-file-names-recall-test.ts now refuses that spelling outside the one file.
  --
  -- Kept so that a meeting whose time moved can have its OLD bot removed: the key contains the
  -- start time, so a moved meeting gets a new one and the old bot would otherwise sit waiting for
  -- a meeting nobody is coming to.
  add column if not exists shared_bot_key text;

-- One LIVE bot per calendar meeting.
--
-- `phase <> 'failed'` is in the predicate on purpose. Cancelling a meeting marks its note failed
-- but leaves the calendar and event on the row, as the history of what happened. Without this,
-- that dead row would hold the slot for ever and turning the same meeting back on would be
-- refused with a duplicate key -- which is a thing a person does all the time: cancel, change
-- their mind, turn it on again. A partial index on a column that changes is fine; a row simply
-- leaves the index when its phase becomes 'failed'.
create unique index if not exists meeting_bots_calendar_event_idx
  on public.meeting_bots (calendar_connection_id, calendar_event_id)
  where calendar_connection_id is not null and calendar_event_id is not null
    and phase <> 'failed';

-- ---------------------------------------------------------------------------
-- 7. One bot may now feed several notes. THIS CHANGES TWO EXISTING THINGS.
-- ---------------------------------------------------------------------------
-- See the second half of the header. The founder chose one bot per meeting across the whole of
-- Gyan, which is the bot service's own recommended default and means one bot in any call ever.
-- The price of it is here.

-- Was UNIQUE. A shared bot means several rows legitimately carry the same provider id, and a
-- unique index would refuse to write the second one at all.
drop index if exists meeting_bots_external_idx;
create index meeting_bots_external_idx
  on public.meeting_bots (provider, external_id)
  where external_id is not null;

-- Was `returns uuid`. Now every note that bot feeds, so the webhook can move all of them.
-- The old signature is dropped rather than replaced because the return type changes.
drop function if exists public.bot_note_for_event(text, text, uuid);

create function public.bot_note_for_event(
  p_provider text,
  p_external_id text,
  p_note_id uuid default null
)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  any_found boolean := false;
  one_id uuid;
begin
  for one_id in
    select mb.meeting_id
    from public.meeting_bots mb
    where mb.provider = p_provider and mb.external_id = p_external_id
    order by mb.created_at
  loop
    any_found := true;
    return next one_id;
  end loop;

  if any_found or p_note_id is null then
    return;
  end if;

  -- The window before attach_bot has run: a bot's first event can arrive before its id has been
  -- written down. Only accepted while that row has no id yet, so a verified-but-stale event can
  -- never be pointed at somebody else's bot. Unchanged from the original.
  for one_id in
    select mb.meeting_id
    from public.meeting_bots mb
    where mb.meeting_id = p_note_id and mb.provider = p_provider and mb.external_id is null
  loop
    return next one_id;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. start_calendar_bot_note: start_bot_note, for a meeting out of a calendar.
-- ---------------------------------------------------------------------------
-- The same single transaction, the same five gates, the same monthly meeting limit. Three
-- differences, and that is all:
--
--   * the consent comes from the connection, not from a box somebody just ticked, because a rule
--     joins meetings nobody looked at one by one. It is still required and still stored on the
--     bot's own row, so no recording exists without one.
--   * which calendar and which event are written down, so the next sync can find this bot again
--     instead of sending a second one.
--   * the deduplication key is stored, so a moved meeting's old bot can be removed.
create function public.start_calendar_bot_note(
  p_meeting_id uuid,
  p_connection_id uuid,
  p_provider text,
  p_platform text,
  p_meeting_url text,
  p_event_id text,
  p_shared_bot_key text,
  p_title text default null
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

  -- A BOT STILL CANNOT EXIST WITHOUT CONSENT. For a calendar meeting it is the one-time auto-join
  -- consent on the connection. There is no way to reach this function without it: save_calendar_
  -- rules refuses a broad rule while it is null, and the server function refuses a per-meeting
  -- toggle the same way.
  if conn.consent_version is null or pg_catalog.btrim(conn.consent_version) = ''
     or conn.consent_text_hash is null or pg_catalog.btrim(conn.consent_text_hash) = '' then
    raise exception 'no_consent' using errcode = 'P0001';
  end if;

  if conn.status <> 'connected' then
    raise exception 'calendar_disconnected' using errcode = 'P0001';
  end if;

  -- The switch and the money, in that order. Same function, same five refusals, same codes.
  perform private.assert_bot_allowed(conn.account_id);
  perform private.assert_under_limit(conn.account_id);

  the_name := (select private.effective_bot_name(conn.account_id));
  select p.max_meeting_minutes into the_minutes
  from public.accounts a
  join public.plans p on p.id = a.plan_id
  where a.id = conn.account_id;

  insert into public.meetings (id, account_id, created_by, title, source, status)
  values (p_meeting_id, conn.account_id, conn.user_id,
          nullif(pg_catalog.btrim(pg_catalog.left(coalesce(p_title, ''), 300)), ''),
          'bot', 'joining');

  insert into public.meeting_bots
    (meeting_id, account_id, requested_by, provider, platform, meeting_url, bot_name,
     phase, phase_rank, consent_version, consent_text_hash, consented_at, max_minutes,
     calendar_connection_id, calendar_event_id, shared_bot_key)
  values
    (p_meeting_id, conn.account_id, conn.user_id, p_provider, p_platform, p_meeting_url, the_name,
     'joining', 0, conn.consent_version, conn.consent_text_hash,
     coalesce(conn.consented_at, pg_catalog.now()), the_minutes,
     conn.id, p_event_id, p_shared_bot_key);

  return query select the_name, the_minutes;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Old choices are swept up with everything else.
-- ---------------------------------------------------------------------------
-- A choice about a meeting that has already happened is dead weight, and starts_at exists only so
-- it can be found. A day's grace, so a meeting that over-ran is not swept out from under a bot
-- still sitting in it.
create function public.purge_calendar_choices()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  gone integer;
begin
  delete from public.calendar_choices
  where starts_at < pg_catalog.now() - interval '1 day';
  get diagnostics gone = row_count;
  return gone;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Who may run what.
-- ---------------------------------------------------------------------------
-- Three doors for the app: read your own, change your rules, turn one meeting on. Everything that
-- can spend money or reach the bot service is the server's alone.
revoke execute on function public.get_my_calendar() from public, anon;
grant execute on function public.get_my_calendar() to authenticated;

revoke execute on function public.save_calendar_rules(text, text[], boolean, text, text)
  from public, anon;
grant execute on function public.save_calendar_rules(text, text[], boolean, text, text)
  to authenticated;

revoke execute on function public.set_calendar_choice(text, text, text, timestamptz)
  from public, anon;
grant execute on function public.set_calendar_choice(text, text, text, timestamptz)
  to authenticated;

revoke execute on function public.connect_calendar(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.connect_calendar(uuid, uuid, text, text, text) to service_role;

revoke execute on function public.calendar_for_event(text) from public, anon, authenticated;
grant execute on function public.calendar_for_event(text) to service_role;

revoke execute on function public.calendar_for_user(uuid) from public, anon, authenticated;
grant execute on function public.calendar_for_user(uuid) to service_role;

revoke execute on function public.calendar_choices_for(uuid, text[])
  from public, anon, authenticated;
grant execute on function public.calendar_choices_for(uuid, text[]) to service_role;

revoke execute on function public.set_calendar_status(text, text) from public, anon, authenticated;
grant execute on function public.set_calendar_status(text, text) to service_role;

revoke execute on function public.disconnect_calendar(uuid, uuid) from public, anon, authenticated;
grant execute on function public.disconnect_calendar(uuid, uuid) to service_role;

revoke execute on function public.bot_note_for_calendar_event(uuid, text)
  from public, anon, authenticated;
grant execute on function public.bot_note_for_calendar_event(uuid, text) to service_role;

revoke execute on function public.bot_notes_for_calendar_events(uuid, text[])
  from public, anon, authenticated;
grant execute on function public.bot_notes_for_calendar_events(uuid, text[]) to service_role;

revoke execute on function public.update_calendar_bot(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.update_calendar_bot(uuid, text, text) to service_role;

revoke execute on function public.set_calendar_choice_for(uuid, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.set_calendar_choice_for(uuid, text, text, text, timestamptz)
  to service_role;

revoke execute on function public.save_calendar_rules_for(uuid, text, text[], boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.save_calendar_rules_for(uuid, text, text[], boolean, text, text)
  to service_role;

revoke execute on function public.bot_enabled_for_user(uuid) from public, anon, authenticated;
grant execute on function public.bot_enabled_for_user(uuid) to service_role;

revoke execute on function public.start_calendar_bot_note(uuid, uuid, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.start_calendar_bot_note(uuid, uuid, text, text, text, text, text, text)
  to service_role;

revoke execute on function public.purge_calendar_choices() from public, anon, authenticated;
grant execute on function public.purge_calendar_choices() to service_role;

-- Recreated above with a new return type, so its permissions are set again from nothing.
revoke execute on function public.bot_note_for_event(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.bot_note_for_event(text, text, uuid) to service_role;

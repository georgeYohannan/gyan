-- Access codes, free plan grants, and a waitlist.
--
-- WHAT THIS IS FOR. Gyan is going into early testing. The founder needs a door he can close
-- ("you cannot sign up without a code"), a way to give a chosen person a paid plan for nothing,
-- and a list of the people asking to be let in. Billing does not exist yet, so a "paid plan for
-- nothing" has to be something Gyan records itself. It is NEVER a pretend subscription at
-- Stripe, Apple or Google: nothing in this file talks to any of them.
--
-- FOUR THINGS HERE ARE DELIBERATE AND SHOULD NOT BE "TIDIED UP" LATER.
--
-- 1. THE GATE IS THE TRIGGER, NOT THE SCREEN. Somebody can sign up two ways: with an email and
--    a password, or with Continue with Google. Google never touches Gyan's sign up form, so a
--    code box on that form alone would be walked round by one tap. Both ways end at one insert
--    into auth.users, so public.handle_new_user is where the gate goes. There is no second door.
--
-- 2. EXPIRY IS COMPUTED, NEVER APPLIED. A grant has an end date, and private.entitlement asks
--    "does a grant cover right now?" every time it is called. Nothing has to run for a grant to
--    end correctly. This is not a style choice: every scheduled job in this project is a pg_cron
--    job somebody has to create by hand in the dashboard, and one of them was never created at
--    all (docs/runbook.md says so, in those words). A design where the limits are only right if
--    a nightly job ran would be repeating a mistake this project has already paid for. The job
--    added alongside this file sends two warning emails and nothing else. If it never runs, the
--    limits are still exactly right and nobody loses anything.
--
-- 3. ONE FUNCTION ANSWERS WHAT AN ACCOUNT IS ENTITLED TO. Before this file, five separate gates
--    each did their own `join public.plans`. private.entitlement now combines two sources -- the
--    plan on the account, which is where a paid subscription will land when billing is built,
--    and any live grant -- and the better one wins. When billing arrives it changes THIS ONE
--    FUNCTION, not fourteen call sites.
--
-- 4. NOBODY EVER LOSES ANYTHING WHEN A GRANT ENDS. No note is touched; notes have no plan on
--    them and nothing here deletes one. No person is removed either: an account that drops to a
--    smaller plan keeps everybody it has and simply cannot add another. That is why the seat
--    checks below compare against seats_included only when somebody NEW is being added.

-- ---------------------------------------------------------------------------
-- 1. The switch, and the two others beside it.
-- ---------------------------------------------------------------------------
-- security_settings is already "the ONE table every rate limit lives in", changed by hand in the
-- Supabase dashboard and writable by nobody from the app. A switch belongs there for the same
-- reason a limit does: the founder can change it in either project without a code change and
-- without a new build. It grew a column for bot hours and another for per-service caps; this is
-- the third time, and the shape is the same.
alter table public.security_settings add column if not exists switched_on boolean;

comment on column public.security_settings.switched_on is
  'For a row that is a yes/no switch rather than a limit. Null means this row is not a switch.';

insert into public.security_settings (kind, switched_on, description) values
  ('invite_required', false,
   'When on, somebody can only finish signing up with a valid access code. Off means sign up is open to anybody. Existing accounts are never affected either way.'),
  ('grant_box_on_phones', true,
   'When on, the "Have a code?" box appears on the iPhone and Android apps as well as the web. Turn it off if an App Store reviewer ever objects to it: the web box keeps working and no new build is needed.')
on conflict (kind) do nothing;

insert into public.security_settings
  (kind, per_person_per_hour, per_account_per_hour, description) values
  ('access_code_attempt', 10, 20,
   'How many times one email address, or one signed-in account, may try an access code in an hour. Low on purpose: a code is short, and this is what stops somebody guessing one.')
on conflict (kind) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Which plan is better than which.
-- ---------------------------------------------------------------------------
-- entitlement has to choose between two plans, and "better" cannot be read off the limits: a
-- plan could have more meetings but fewer seats, and then there is no answer. One number
-- settles it, and an admin can renumber plans in the dashboard without touching code.
alter table public.plans add column if not exists rank integer not null default 0;

comment on column public.plans.rank is
  'Bigger is better. Used by private.entitlement to choose between the account plan and a grant. Nothing else reads it.';

update public.plans set rank = 0 where name = 'Free';
update public.plans set rank = 10 where name = 'Pro';
update public.plans set rank = 20 where name = 'Team';

-- ---------------------------------------------------------------------------
-- 3. access_codes.
-- ---------------------------------------------------------------------------
-- THREE KINDS, KEPT APART. 'access' lets somebody sign up and leaves them on Free.
-- 'access_grant' lets somebody sign up AND puts them on a named plan free for a number of
-- months. 'grant' is for an account that already exists: it is typed in on Plan and billing and
-- changes that account's plan. A kind is never inferred from whether grant_plan_id happens to be
-- filled in; the column says which it is, and the check constraint below makes the three shapes
-- impossible to mix up.
create table public.access_codes (
  id uuid primary key default gen_random_uuid(),
  -- The code itself, as it is typed. Stored as written rather than hashed, because the founder
  -- has to be able to READ a code to send it to somebody, and an admin-only table he can read is
  -- the whole point. Nobody else can reach this table at all: see the revoke below.
  code text not null unique,
  kind text not null check (kind in ('access', 'access_grant', 'grant')),
  -- Only for the two kinds that grant something.
  grant_plan_id uuid references public.plans (id),
  grant_months integer check (grant_months is null or grant_months > 0),
  -- How many times this code may be used in total, across everybody.
  max_uses integer not null default 1 check (max_uses > 0),
  uses_used integer not null default 0 check (uses_used >= 0),
  -- Null means it never expires. The reviewer code is the reason that is allowed.
  expires_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  -- What this batch was for, in the founder's own words. Shown on the admin screen.
  note text,
  -- 'access' grants nothing and must carry no plan. The other two must carry both a plan and a
  -- number of months, or they would silently grant nothing at all.
  constraint access_codes_grant_shape check (
    (kind = 'access' and grant_plan_id is null and grant_months is null)
    or (kind in ('access_grant', 'grant') and grant_plan_id is not null and grant_months is not null)
  )
);

create index access_codes_live_idx on public.access_codes (revoked_at, expires_at);

alter table public.access_codes enable row level security;

-- No policy and no grant: nobody reads or writes this from the app, not even the founder. Every
-- door is an admin_* function below, which checks profiles.is_admin in SQL. A code is a
-- credential, and a table of credentials with a read policy is one mistake away from a leak.
revoke all on public.access_codes from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. access_code_reservations.
-- ---------------------------------------------------------------------------
-- The half-second between "the code is good" and "the account exists".
--
-- WHY THIS EXISTS AT ALL. The code is checked by a server function that answers people with no
-- login, before there is any account to attach anything to. The account is made later, by a
-- trigger, inside Supabase's own sign-up. Nothing is passed between the two: the trigger sees an
-- auth user and nothing else. So the check leaves a note here saying "this email address has a
-- good code", and the trigger looks for it. Thirty minutes is long enough to type a password and
-- short enough that a reservation is not a way to hold a place open.
create table public.access_code_reservations (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.access_codes (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);

create index access_code_reservations_email_idx
  on public.access_code_reservations (email, consumed_at, expires_at);

alter table public.access_code_reservations enable row level security;

-- Exactly like rate_limits: no policy and no permission at all. Only the server touches it.
revoke all on public.access_code_reservations from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. plan_grants.
-- ---------------------------------------------------------------------------
-- A plan, a start date and an end date. That is the whole of what a free paid plan is in Gyan.
-- It is not a subscription and nothing outside this database knows it exists.
create table public.plan_grants (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  plan_id uuid not null references public.plans (id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  source_code_id uuid references public.access_codes (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint plan_grants_ends_after_start check (ends_at > starts_at)
);

create index plan_grants_live_idx on public.plan_grants (account_id, revoked_at, ends_at);

alter table public.plan_grants enable row level security;

-- An account's own members may read their own grant, so Plan and billing can say "free until
-- 31 March" without a round trip through a function. Nobody writes from the app: a grant is made
-- by redeeming a code or by the founder, both of which are functions below.
create policy "Read own grants" on public.plan_grants
  for select to authenticated
  using ((select private.is_account_member(account_id)));

revoke all on public.plan_grants from anon, authenticated;
grant select on public.plan_grants to authenticated;

-- ---------------------------------------------------------------------------
-- 6. waitlist.
-- ---------------------------------------------------------------------------
-- Somebody with no code leaves their email and why they want Gyan. ONLY AN ADMIN MAY READ THIS.
-- It is a list of people's addresses and their own words about their work, and it belongs to
-- nobody but the founder.
create table public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  reason text,
  created_at timestamptz not null default now(),
  invited_at timestamptz,
  invited_code_id uuid references public.access_codes (id) on delete set null
);

create index waitlist_waiting_idx on public.waitlist (invited_at, created_at);

alter table public.waitlist enable row level security;

-- Same as access_codes: no policy, no grant, every door is an admin_* function. The row is
-- written by the server function that answers people with no login.
revoke all on public.waitlist from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. private.entitlement: the one function that answers what an account may do.
-- ---------------------------------------------------------------------------
-- IT COMBINES TWO SOURCES AND THE BETTER ONE WINS.
--
--   Source 1, the plan on the account. Today that is Free for everybody, because nothing can
--            change it. When billing is built, a paid subscription will set it. THAT is the hook
--            this function exists to leave: billing changes this function and nothing else.
--   Source 2, a grant: a row saying "this account is on Pro, free, until this date".
--
-- Better is decided by plans.rank, one integer, because the limits cannot decide it between
-- them: a plan with more meetings but fewer seats is not obviously better or worse.
--
-- THE DATE IS READ HERE, EVERY TIME. That is what makes a grant end correctly without anything
-- having to run. There is no "expire the grants" job, and a grant that ended a second ago simply
-- stops being returned. Nothing is written and nothing is deleted when that happens.
create function private.entitlement(p_account_id uuid)
returns public.plans
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  base public.plans;
  granted public.plans;
begin
  select p.* into base
  from public.accounts a
  join public.plans p on p.id = a.plan_id
  where a.id = p_account_id;

  select p.* into granted
  from public.plan_grants g
  join public.plans p on p.id = g.plan_id
  where g.account_id = p_account_id
    and g.revoked_at is null
    and g.starts_at <= pg_catalog.now()
    and g.ends_at > pg_catalog.now()
  order by p.rank desc, g.ends_at desc
  limit 1;

  if granted.id is null then
    return base;
  end if;
  if base.id is null then
    return granted;
  end if;
  if coalesce(granted.rank, 0) > coalesce(base.rank, 0) then
    return granted;
  end if;
  return base;
end;
$$;

revoke execute on function private.entitlement(uuid) from public, anon;
grant execute on function private.entitlement(uuid) to authenticated;

-- The live grant itself, for the screen that has to say "free until 31 March". Separate from
-- entitlement because entitlement answers "what may this account do", which is a different
-- question from "why". A grant that has been beaten by a better paid plan is still shown.
create function private.live_grant(p_account_id uuid)
returns public.plan_grants
language sql
stable
security definer
set search_path = ''
as $$
  select g.*
  from public.plan_grants g
  where g.account_id = p_account_id
    and g.revoked_at is null
    and g.starts_at <= pg_catalog.now()
    and g.ends_at > pg_catalog.now()
  order by g.ends_at desc
  limit 1;
$$;

revoke execute on function private.live_grant(uuid) from public, anon;
grant execute on function private.live_grant(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Every gate now asks entitlement instead of joining plans itself.
-- ---------------------------------------------------------------------------
-- THESE CHANGE EXISTING FUNCTIONS. In each one the only change is the lookup at the top: the
-- `join public.plans` becomes a call to private.entitlement. The arithmetic, the error names and
-- the comments are exactly as they were, because nothing about them is wrong -- they were just
-- each asking the question separately.
--
-- The DOORS do not change. private.assert_under_limit alone is called from fourteen places; not
-- one of them is touched, because they all go through this one function.

create or replace function private.assert_under_limit(target_account uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  the_plan public.plans;
  used integer;
begin
  the_plan := private.entitlement(target_account);

  select coalesce(sum(u.meetings_used), 0) into used
  from public.usage u
  where u.account_id = target_account
    and u.month = date_trunc('month', now() at time zone 'utc')::date;

  if used >= the_plan.meetings_per_month then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function private.chat_questions_left(target_account uuid, target_user uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  the_plan public.plans;
  used integer;
begin
  the_plan := private.entitlement(target_account);

  select count(*) into used
  from public.chat_messages cm
  join public.chat_threads t on t.id = cm.thread_id
  where t.user_id = target_user
    and t.account_id = target_account
    and cm.role = 'user'
    and cm.created_at >= date_trunc('day', now() at time zone 'utc');

  return greatest(coalesce(the_plan.chat_messages_per_day, 0) - coalesce(used, 0), 0);
end;
$$;

create or replace function private.over_meeting_limit(p_account uuid, p_seconds numeric)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  allowed integer;
begin
  allowed := (private.entitlement(p_account)).max_meeting_minutes;

  -- No limit on this plan.
  if allowed is null then
    return null;
  end if;
  -- A little slack, so a 60 minute limit is not failed by a recording that measures 60:00.4.
  if coalesce(p_seconds, 0) > (allowed::numeric * 60) + 30 then
    return allowed;
  end if;
  return null;
end;
$$;

create or replace function public.meeting_minutes_allowed()
returns integer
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
  select am.account_id into my_account
  from public.account_members am
  where am.user_id = me
  order by (am.role = 'owner') desc
  limit 1;
  if my_account is null then
    raise exception 'no_account' using errcode = 'P0001';
  end if;

  return (private.entitlement(my_account)).max_meeting_minutes;
end;
$$;

-- assert_bot_allowed: only the plan lookup changes. The switch, the two daily caps and the five
-- refusal names are exactly as they were.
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
  if not (select private.meeting_bot_enabled(p_account)) then
    raise exception 'bot_not_enabled' using errcode = 'P0001';
  end if;

  month_hours := (private.entitlement(p_account)).bot_hours_per_month;

  if month_hours is null or month_hours <= 0 then
    raise exception 'bot_no_hours' using errcode = 'P0001';
  end if;

  used_month := (select private.bot_hours_used(p_account, month_start));
  if used_month >= month_hours then
    raise exception 'bot_hours_used' using errcode = 'P0001';
  end if;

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

-- The seats number, so the three places that ask for it all ask the same way. NOTE WHAT THIS IS
-- FOR: it is only ever compared against somebody NEW being added. An account that drops to a
-- smaller plan keeps every person it already has -- see the note at the top of this file.
create function private.seats_allowed(p_account uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((private.entitlement(p_account)).seats_included, 1);
$$;

revoke execute on function private.seats_allowed(uuid) from public, anon;
grant execute on function private.seats_allowed(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. The three places that read the seat count.
-- ---------------------------------------------------------------------------
-- THESE CHANGE EXISTING FUNCTIONS, and they are reproduced in full because Postgres has no way
-- to change one line of a function body. Each one is byte for byte what it was except for a
-- single statement: the three-line `join public.plans` that read seats_included is now one call
-- to private.seats_allowed, which asks entitlement. They were extracted from
-- 20261119140000_settings_and_team.sql rather than retyped, so nothing else can have drifted.
--
-- Without this a Team grant would raise every limit except the one the founder would notice
-- first, because the seat count would still be read off the Free plan on the account.

create or replace function public.list_team()
returns table (
  account_id uuid,
  is_owner boolean,
  seats_included integer,
  seats_used integer,
  members jsonb,
  pending_invites jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_account uuid;
  my_role text;
  seats integer;
  people jsonb;
  waiting jsonb;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select am.account_id, am.role into my_account, my_role
  from public.account_members am
  where am.user_id = me
  order by (am.role = 'owner') desc
  limit 1;

  if my_account is null then
    raise exception 'no_account' using errcode = 'P0001';
  end if;

  seats := private.seats_allowed(my_account);

  -- THE SERVER says which row is you, so the screen never has to work it out from an address.
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', am.user_id,
           'email', u.email,
           'name', coalesce(nullif(btrim(coalesce(pr.display_name, '')), ''), split_part(u.email, '@', 1)),
           'role', am.role,
           'is_you', am.user_id = me
         ) order by (am.role = 'owner') desc, u.email), '[]'::jsonb)
  into people
  from public.account_members am
  join public.profiles pr on pr.id = am.user_id
  join auth.users u on u.id = am.user_id
  where am.account_id = my_account and u.email is not null;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', i.id,
           'email', i.email,
           'created_at', i.created_at
         ) order by i.created_at desc), '[]'::jsonb)
  into waiting
  from public.invites i
  where i.account_id = my_account and i.status = 'pending';

  return query select my_account, my_role = 'owner', seats, private.seats_used(my_account), people, waiting;
end;
$$;

create or replace function public.claim_invite(p_user_id uuid, p_email text)
returns table (
  invite_id uuid,
  invite_account_id uuid,
  invite_email text,
  invite_token text,
  owner_name text,
  seats_included integer,
  seats_used integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  my_account uuid;
  clean_email text := lower(btrim(coalesce(p_email, '')));
  seats integer;
  new_token text;
  new_id uuid;
  who text;
begin
  if p_user_id is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  -- The owner check is the first thing that happens, before anything is read or written.
  select am.account_id into my_account
  from public.account_members am
  where am.user_id = p_user_id and am.role = 'owner'
  limit 1;
  if my_account is null then
    raise exception 'not_owner' using errcode = 'P0001';
  end if;

  if clean_email = '' or clean_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'bad_email' using errcode = 'P0001';
  end if;

  -- Comparing the LOGIN address, and case does not matter.
  if exists (
    select 1 from public.account_members am
    join auth.users u on u.id = am.user_id
    where am.account_id = my_account and lower(btrim(u.email)) = clean_email
  ) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.invites i
    where i.account_id = my_account and lower(btrim(i.email)) = clean_email and i.status = 'pending'
  ) then
    raise exception 'already_invited' using errcode = 'P0001';
  end if;

  seats := private.seats_allowed(my_account);

  -- Checked BEFORE the invite exists, because a waiting invite itself holds a seat.
  if private.seats_used(my_account) >= coalesce(seats, 1) then
    raise exception 'seats_full' using errcode = 'P0001';
  end if;

  -- 64 characters of randomness, from two random ids with their dashes taken out. Built with a
  -- function Postgres has itself, so this needs no extra extension and works in a new project.
  new_token := replace(pg_catalog.gen_random_uuid()::text, '-', '')
            || replace(pg_catalog.gen_random_uuid()::text, '-', '');

  insert into public.invites (account_id, email, token, status, invited_by)
  values (my_account, clean_email, new_token, 'pending', p_user_id)
  returning id into new_id;

  select coalesce(nullif(btrim(coalesce(pr.display_name, '')), ''), 'your workspace')
  into who
  from public.accounts a join public.profiles pr on pr.id = a.owner_id
  where a.id = my_account;

  return query select new_id, my_account, clean_email, new_token, who,
                      coalesce(seats, 1), private.seats_used(my_account);
end;
$$;

create or replace function public.accept_invite(p_token text)
returns table (joined_account uuid, owner_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_email text;
  inv public.invites;
  seats integer;
  who text;
  solo uuid;
  solo_notes integer;
  solo_others integer;
  solo_invites integer;
  solo_plan_ok boolean;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  -- The address on the login, read here and nowhere else. An address is never an input.
  select lower(btrim(u.email)) into my_email from auth.users u where u.id = me;
  if my_email is null or my_email = '' then
    raise exception 'no_email' using errcode = 'P0001';
  end if;

  select i.* into inv from public.invites i
  where i.token = btrim(coalesce(p_token, '')) and i.status = 'pending';
  if inv.id is null then
    raise exception 'bad_invite' using errcode = 'P0001';
  end if;

  -- A key that never goes stale is a permanent way into somebody's workspace.
  if inv.created_at < now() - interval '14 days' then
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;

  -- THE INVITE BELONGS TO AN ADDRESS, not to whoever is holding the link. A forwarded link is
  -- useless to anybody but the person it was sent to.
  if lower(btrim(inv.email)) <> my_email then
    raise exception 'wrong_email' using errcode = 'P0001';
  end if;

  seats := private.seats_allowed(inv.account_id);

  select coalesce(nullif(btrim(coalesce(pr.display_name, '')), ''), 'your workspace')
  into who
  from public.accounts a join public.profiles pr on pr.id = a.owner_id
  where a.id = inv.account_id;

  -- Already on it. Tidy the invite away and say yes, rather than failing on a second tap.
  if exists (
    select 1 from public.account_members am
    where am.account_id = inv.account_id and am.user_id = me
  ) then
    update public.invites set status = 'accepted', accepted_at = now() where id = inv.id;
    return query select inv.account_id, who;
    return;
  end if;

  -- Checked AGAIN at the moment of joining, because seats can change after an invite goes out.
  if private.seats_used(inv.account_id) > coalesce(seats, 1) then
    raise exception 'seats_full' using errcode = 'P0001';
  end if;

  -- THEIR OWN WORKSPACE HAS TO GO, and this is why: every function that asks "which account am
  -- I on?" takes the one they OWN first. Leaving it behind would show them their own empty
  -- workspace for ever instead of the team's notes, and nothing would look broken.
  select a.id into solo from public.accounts a where a.owner_id = me limit 1;

  if solo is not null then
    select count(*) into solo_notes from public.meetings m where m.account_id = solo;
    select count(*) into solo_others from public.account_members am
      where am.account_id = solo and am.user_id <> me;
    select count(*) into solo_invites from public.invites i
      where i.account_id = solo and i.status = 'pending';
    select (p.name = 'Free' or p.is_test) into solo_plan_ok
      from public.accounts a join public.plans p on p.id = a.plan_id where a.id = solo;

    -- Four things make a workspace worth keeping. Any one of them and joining is refused,
    -- rather than quietly throwing somebody's work, team or subscription away.
    if solo_notes > 0 then raise exception 'own_notes' using errcode = 'P0001'; end if;
    if solo_others > 0 then raise exception 'own_team' using errcode = 'P0001'; end if;
    if solo_invites > 0 then raise exception 'own_invites' using errcode = 'P0001'; end if;
    if not coalesce(solo_plan_ok, true) then raise exception 'own_plan' using errcode = 'P0001'; end if;
  end if;

  insert into public.account_members (account_id, user_id, role)
  values (inv.account_id, me, 'member');

  update public.invites set status = 'accepted', accepted_at = now() where id = inv.id;

  -- The one delete of data in this file: an empty workspace, with nothing in it, that this
  -- person has just chosen to leave. The four checks above prove it is empty.
  if solo is not null then
    delete from public.accounts where id = solo;
  end if;

  return query select inv.account_id, who;
end;
$$;


-- ---------------------------------------------------------------------------
-- 10. get_plan_and_usage: the effective plan, and why.
-- ---------------------------------------------------------------------------
-- THIS CHANGES AN EXISTING FUNCTION, in two ways.
--
-- First, every plan number now comes from private.entitlement rather than from the account's own
-- plan row, so a granted account sees the granted limits the moment the grant starts.
--
-- Second, three columns are added at the end describing the grant itself. The screen needs them
-- to say "free until 31 March" and to count the days, and they are returned from here rather
-- than fetched separately so the plan shown and the reason for it can never disagree.
-- grant_days_left is rounded UP: with eleven hours to go, "1 day left" is honest and "0 days
-- left" reads as already over.
drop function if exists public.get_plan_and_usage();
create function public.get_plan_and_usage()
returns table (
  account_id uuid,
  is_owner boolean,
  plan_name text,
  plan_description text,
  plan_features jsonb,
  is_test_plan boolean,
  meetings_per_month integer,
  chat_messages_per_day integer,
  seats_included integer,
  max_meeting_minutes integer,
  meetings_used integer,
  chat_messages_used integer,
  chat_messages_left integer,
  seats_used integer,
  members_count integer,
  invites_pending integer,
  bot_hours_per_month numeric,
  bot_hours_used numeric,
  grant_plan_name text,
  grant_ends_at timestamptz,
  grant_days_left integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_account uuid;
  my_role text;
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  the_plan public.plans;
  the_grant public.plan_grants;
  grant_plan public.plans;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select am.account_id, am.role into my_account, my_role
  from public.account_members am
  where am.user_id = me
  order by (am.role = 'owner') desc
  limit 1;

  if my_account is null then
    raise exception 'no_account' using errcode = 'P0001';
  end if;

  the_plan := private.entitlement(my_account);
  the_grant := private.live_grant(my_account);

  if the_grant.id is not null then
    select * into grant_plan from public.plans p where p.id = the_grant.plan_id;
  end if;

  return query
  select my_account,
         my_role = 'owner',
         the_plan.name,
         the_plan.description,
         the_plan.features,
         the_plan.is_test,
         the_plan.meetings_per_month,
         the_plan.chat_messages_per_day,
         the_plan.seats_included,
         the_plan.max_meeting_minutes,
         -- The same month boundary private.assert_under_limit uses, so the number on the screen
         -- and the number that blocks an upload can never differ.
         (select coalesce(sum(u.meetings_used), 0)::integer
          from public.usage u
          where u.account_id = my_account and u.month = this_month),
         -- The same day boundary private.chat_questions_left uses: midnight, UTC.
         (select count(*)::integer
          from public.chat_messages cm
          join public.chat_threads t on t.id = cm.thread_id
          where t.user_id = me
            and t.account_id = my_account
            and cm.role = 'user'
            and cm.created_at >= date_trunc('day', now() at time zone 'utc')),
         -- How many are left comes from the one function that decides the daily limit, never
         -- from subtracting here. If the screen did its own sum it could disagree with the gate.
         private.chat_questions_left(my_account, me),
         private.seats_used(my_account),
         (select count(*)::integer from public.account_members am where am.account_id = my_account),
         (select count(*)::integer from public.invites i
          where i.account_id = my_account and i.status = 'pending'),
         the_plan.bot_hours_per_month,
         -- Again from the one function the gate uses, including the reservation for any bot that
         -- is in a call right now. So the meter on the screen is what the cap really sees.
         round(private.bot_hours_used(
                 my_account,
                 date_trunc('month', now() at time zone 'utc') at time zone 'utc'), 2),
         grant_plan.name,
         the_grant.ends_at,
         case
           when the_grant.id is null then null
           else ceil(extract(epoch from (the_grant.ends_at - now())) / 86400.0)::integer
         end;
end;
$$;

-- SAID AGAIN BECAUSE THE FUNCTION WAS DROPPED, not replaced. `create or replace` keeps the
-- permissions of the function it replaces; `drop` and `create` do not, and a freshly created
-- function in Postgres is executable by PUBLIC -- which includes `anon`, a signed-out visitor.
-- The migration that last dropped this one (20261125120000_meeting_bot.sql) carries the same two
-- lines for the same reason. Leaving them out would quietly open a door that
-- __tests__/migrations-test.ts's standing rule -- signed out visitors get no access -- exists to
-- keep shut.
revoke execute on function public.get_plan_and_usage() from public, anon;
grant execute on function public.get_plan_and_usage() to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Counting attempts from somebody with no login.
-- ---------------------------------------------------------------------------
-- rate_limits counts per person or per account, and both are uuids. Somebody typing a code into
-- the sign up screen is neither: they have no account yet and no user id. So the scope grows a
-- third kind, and the counter's id is the MD5 of the lowercased address as a uuid.
--
-- Hashing is not for secrecy -- an address is not a secret to the server that was just handed it
-- -- it is so that this table, which has no read policy and is never shown to anybody, does not
-- quietly become a list of everybody who ever tried a code.
alter table public.rate_limits drop constraint if exists rate_limits_scope_check;
alter table public.rate_limits add constraint rate_limits_scope_check
  check (scope in ('person', 'account', 'service', 'email'));

create function private.check_email_rate_limit(p_kind text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rule public.security_settings;
  window_at timestamptz := pg_catalog.date_trunc('hour', pg_catalog.now());
  who uuid := pg_catalog.md5(pg_catalog.lower(pg_catalog.btrim(p_email)))::uuid;
  count_now int;
begin
  select * into rule from public.security_settings where kind = p_kind;

  -- Same choice as private.check_rate_limit: a kind nobody wrote a limit for is not limited.
  if not found or rule.per_person_per_hour is null then
    return;
  end if;

  insert into public.rate_limits (scope, scope_id, kind, window_start, used)
  values ('email', who, p_kind, window_at, 1)
  on conflict (scope, scope_id, kind, window_start)
    do update set used = public.rate_limits.used + 1
  returning used into count_now;

  if count_now > rule.per_person_per_hour then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function private.check_email_rate_limit(text, text) from public, anon, authenticated;
grant execute on function private.check_email_rate_limit(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 12. The audit log learns seven more words.
-- ---------------------------------------------------------------------------
-- A text check has no "add one value", so the whole list is written out again. THREE PLACES MOVE
-- TOGETHER, as src/lib/audit.ts says at the top: this constraint, the `AuditAction` union, and
-- the `sentenceFor()` switch beside it.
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
  'calendar_disconnect',
  'share_create',
  'share_view',
  'share_revoke',
  'channel_connect',
  'channel_disconnect',
  'channel_post',
  'action_item_change',
  'reminder_unsubscribe',
  'access_code_create',
  'access_code_use',
  'access_code_revoke',
  'grant_start',
  'grant_end',
  'waitlist_join',
  'waitlist_invite'
));

-- ---------------------------------------------------------------------------
-- 13. A waitlist email has no account behind it.
-- ---------------------------------------------------------------------------
-- email_log.account_id has been `not null` since the recap email, because until now every email
-- Gyan sent was about somebody's own notes. A waitlist confirmation goes to a stranger. The
-- column becomes nullable rather than the log growing a second table: one row per attempt, sent
-- or failed, is the thing that makes the mailbox auditable at all.
alter table public.email_log alter column account_id drop not null;

-- ---------------------------------------------------------------------------
-- 14. Making a code nobody can guess.
-- ---------------------------------------------------------------------------
-- Thirty-one letters and digits with no 0, O, 1, I or L in them, so a code can be read down a
-- telephone without a spelling argument. Ten of them is about forty-nine bits: nothing about one
-- code says anything about another, and they are not a sequence.
--
-- The randomness is gen_random_uuid's, which is the server's cryptographic source, rather than
-- random(), which is predictable from its own earlier output. A byte of 248 or more is THROWN
-- AWAY rather than folded back in with a modulo, because folding would make the first eight
-- letters of the alphabet very slightly likelier than the rest.
create function private.new_access_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  body text := '';
  buf bytea;
  b int;
  i int;
begin
  while pg_catalog.length(body) < 10 loop
    buf := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
    i := 0;
    while i < 16 and pg_catalog.length(body) < 10 loop
      b := pg_catalog.get_byte(buf, i);
      if b < 248 then
        body := body || pg_catalog.substr(alphabet, (b % 31) + 1, 1);
      end if;
      i := i + 1;
    end loop;
  end loop;
  return 'GYAN-' || body;
end;
$$;

revoke execute on function private.new_access_code() from public, anon, authenticated;

-- Tidies what somebody typed: spaces off both ends, upper case, and the GYAN- front put back if
-- they left it off. So "gyan-7qx4m2kp9d", "7QX4M2KP9D" and " GYAN-7QX4M2KP9D " are one code.
create function private.tidy_code(p_code text)
returns text
language sql
immutable
as $$
  select case
    when pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, ''))) like 'GYAN-%'
      then pg_catalog.upper(pg_catalog.btrim(p_code))
    else 'GYAN-' || pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))
  end;
$$;

revoke execute on function private.tidy_code(text) from public, anon;
grant execute on function private.tidy_code(text) to authenticated, service_role;

-- Is this code usable right now? One place decides, so the sign up door and the Plan and billing
-- door can never disagree about what "used up" means.
--
-- A WAITING RESERVATION HOLDS A USE, exactly as a waiting team invite holds a seat. Without that,
-- a code with one use left could be reserved by two people in the same half hour and both would
-- be told yes; the second would then fail at the trigger, after typing a password, with nothing
-- to do about it. Counting the reservation means the second is turned away at the code box,
-- which is the moment they can still act on it. A reservation that expires unused frees its hold
-- again, because the clause below only counts the live ones.
create function private.usable_code(p_code text)
returns public.access_codes
language sql
stable
security definer
set search_path = ''
as $$
  select c.*
  from public.access_codes c
  where c.code = private.tidy_code(p_code)
    and c.revoked_at is null
    and (c.expires_at is null or c.expires_at > pg_catalog.now())
    and c.uses_used + (
          select pg_catalog.count(*)
          from public.access_code_reservations r
          where r.code_id = c.id
            and r.consumed_at is null
            and r.expires_at > pg_catalog.now()
        ) < c.max_uses
  limit 1;
$$;

revoke execute on function private.usable_code(text) from public, anon, authenticated;
grant execute on function private.usable_code(text) to service_role;

-- ---------------------------------------------------------------------------
-- 15. Starting a grant.
-- ---------------------------------------------------------------------------
-- One place makes a grant, so a code redeemed at sign up and a code typed into Plan and billing
-- produce exactly the same row. NOTHING IS SENT ANYWHERE: no Stripe customer, no Apple
-- transaction, no Play purchase. A grant is a row in this database and nothing else, which is
-- the whole point of building it this way while billing does not exist.
create function private.start_grant(
  p_account uuid,
  p_plan_id uuid,
  p_months integer,
  p_code_id uuid,
  p_actor uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_grant uuid;
  starts timestamptz := pg_catalog.now();
begin
  insert into public.plan_grants
    (account_id, plan_id, starts_at, ends_at, source_code_id, created_by)
  values
    (p_account, p_plan_id, starts, starts + (p_months || ' months')::interval, p_code_id, p_actor)
  returning id into new_grant;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, detail)
  values (p_account, p_actor, 'grant_start', 'plan_grant', new_grant,
          jsonb_build_object('months', p_months));

  return new_grant;
end;
$$;

revoke execute on function private.start_grant(uuid, uuid, integer, uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 16. THE GATE. handle_new_user decides whether an account may exist at all.
-- ---------------------------------------------------------------------------
-- THIS CHANGES THE MOST IMPORTANT FUNCTION IN GYAN, so read the reason before changing it back.
--
-- Signing up happens two ways: an email and a password, and Continue with Google. Google never
-- touches Gyan's own sign up form. A code box on that form, checked by the app before it calls
-- signUp, would therefore be walked round by one tap on the Google button -- the form was never
-- submitted, so nothing checked anything.
--
-- Both ways end at ONE insert into auth.users, and this trigger runs on it. So this is the gate,
-- and there is no second door to keep in step with it.
--
-- WHAT IT DOES NOT DO. It does not touch anybody who already has an account: a trigger on insert
-- never fires for them. Turning invite_required on locks nobody out. That is worth knowing,
-- because it is the fear, and it is unfounded.
--
-- Everything about the Google name handling below is exactly as 20261215100000 left it.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  free_plan_id uuid;
  new_account_id uuid;
  gate_on boolean;
  held public.access_code_reservations;
  the_code public.access_codes;
begin
  select coalesce(s.switched_on, false) into gate_on
  from public.security_settings s where s.kind = 'invite_required';

  -- A missing row means the switch was never installed, which means sign up is open. Failing
  -- OPEN here is deliberate and is the opposite of what the rate limiter does: a broken switch
  -- that silently locked everybody out of signing up would be indistinguishable from the app
  -- being down, and there is nothing to spend and nothing to steal by signing up.
  gate_on := coalesce(gate_on, false);

  if gate_on then
    select r.* into held
    from public.access_code_reservations r
    where r.email = pg_catalog.lower(pg_catalog.btrim(new.email))
      and r.consumed_at is null
      and r.expires_at > pg_catalog.now()
    order by r.created_at desc
    limit 1;

    if held.id is null then
      -- Reached by somebody who signed in with a Google address other than the one they put the
      -- code against, or by somebody who got to signUp without the form. The app turns this into
      -- plain words; it is named rather than numbered so it can be told apart from a real fault.
      raise exception 'access_code_required' using errcode = 'P0001';
    end if;

    select c.* into the_code from public.access_codes c where c.id = held.code_id;
  end if;

  select id into free_plan_id
  from public.plans
  where name = 'Free' and is_active
  limit 1;

  if free_plan_id is null then
    raise exception 'The Free plan is missing from the plans table';
  end if;

  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', '')
    )
  );

  insert into public.accounts (owner_id, plan_id)
  values (new.id, free_plan_id)
  returning id into new_account_id;

  insert into public.account_members (account_id, user_id, role)
  values (new_account_id, new.id, 'owner');

  -- The code is spent here and nowhere else, in the same transaction that made the account. So a
  -- sign up that fails for any later reason does not quietly burn a use, and two people racing
  -- on the last use of a code cannot both get in: the row lock on access_codes settles it.
  if gate_on and held.id is not null then
    update public.access_code_reservations
      set consumed_at = pg_catalog.now()
      where id = held.id;

    update public.access_codes
      set uses_used = uses_used + 1
      where id = held.code_id
        and uses_used < max_uses;

    if not found then
      raise exception 'access_code_required' using errcode = 'P0001';
    end if;

    insert into public.audit_log
      (account_id, actor_user_id, action, target_type, target_id, detail)
    values (new_account_id, new.id, 'access_code_use', 'access_code', held.code_id,
            jsonb_build_object('kind', the_code.kind));

    if the_code.kind = 'access_grant' then
      perform private.start_grant(
        new_account_id, the_code.grant_plan_id, the_code.grant_months, the_code.id, new.id);
    end if;
  end if;

  return new;
end;
$$;

-- `create or replace` keeps the grants of the function it replaces, but say it anyway: this is
-- the one function in Gyan that must never be callable from the app.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 17. The three doors the public server function knocks on.
-- ---------------------------------------------------------------------------
-- All three are service_role only. They are reached by supabase/functions/access-code, which is
-- the pattern the six existing no-login functions already use: a signed-out visitor never
-- touches a table, and __tests__/migrations-test.ts has a standing rule saying so.

-- Is sign up closed? One boolean, and nothing else about the settings table goes out.
create function public.signup_gate()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.switched_on from public.security_settings s where s.kind = 'invite_required'),
    false);
$$;

revoke execute on function public.signup_gate() from public, anon, authenticated;
grant execute on function public.signup_gate() to service_role;

-- Check a code and hold it for half an hour.
--
-- IT ANSWERS ONLY YES OR NO. Not "no such code", not "that code is used up", not "that one
-- expired" -- because each of those is a fact about which codes exist, and somebody working
-- through guesses would learn from the difference. The rate limit above is the other half of
-- that: ten tries an hour from one address.
create function public.reserve_access_code(p_code text, p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
  the_code public.access_codes;
begin
  if clean_email = '' then
    return false;
  end if;

  -- Counted BEFORE the lookup, so a wrong guess costs a try. Raises 'rate_limited', which the
  -- server function turns into its own plain sentence rather than this one.
  perform private.check_email_rate_limit('access_code_attempt', clean_email);

  -- THE CODE ROW IS LOCKED BEFORE ITS USES ARE COUNTED, and the lock is held until this
  -- transaction ends. Without it, two people typing the last use of one code at the same moment
  -- both read "0 used, 0 held", both are told yes, and the second fails at the trigger with a
  -- password already typed -- which is exactly the failure counting reservations was added to
  -- prevent, arriving by a different door. Locking the code serialises the pair, so the second
  -- one counts the first one's reservation and is turned away at the box.
  --
  -- It locks nothing when the code does not exist, which is the common case for a guess, so this
  -- costs nothing on the path that is actually busy.
  perform 1 from public.access_codes c
    where c.code = private.tidy_code(p_code) for update;

  the_code := private.usable_code(p_code);
  if the_code.id is null then
    return false;
  end if;

  -- 'grant' codes are for an account that already exists and are not a way in. Saying no here
  -- is what keeps the three kinds apart.
  if the_code.kind not in ('access', 'access_grant') then
    return false;
  end if;

  insert into public.access_code_reservations (code_id, email, expires_at)
  values (the_code.id, clean_email, pg_catalog.now() + interval '30 minutes');

  return true;
end;
$$;

revoke execute on function public.reserve_access_code(text, text) from public, anon, authenticated;
grant execute on function public.reserve_access_code(text, text) to service_role;

-- Join the waitlist. Asking twice is not an error: the second one updates the reason and keeps
-- the original place in the queue, because somebody who writes a better answer should not lose
-- their turn for it, and telling them "you are already on the list" invites them to use another
-- address.
create function public.join_waitlist(p_email text, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
begin
  if clean_email = '' or clean_email not like '%_@_%._%' then
    return false;
  end if;

  perform private.check_email_rate_limit('access_code_attempt', clean_email);

  insert into public.waitlist (email, reason)
  values (clean_email, nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''))
  on conflict (email) do update
    set reason = coalesce(excluded.reason, public.waitlist.reason);

  insert into public.audit_log (account_id, actor_user_id, action, target_type, detail)
  values (null, null, 'waitlist_join', 'waitlist', jsonb_build_object('new', true));

  return true;
end;
$$;

revoke execute on function public.join_waitlist(text, text) from public, anon, authenticated;
grant execute on function public.join_waitlist(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 18. Redeeming a grant code from inside the app.
-- ---------------------------------------------------------------------------
-- For an account that already exists: the box on Plan and billing. Owner only, because a plan
-- belongs to the account rather than to one of the people on it.
--
-- The same plain answer as the sign up door, for the same reason: yes or no, never why.
create function public.redeem_grant_code(p_code text)
returns table (ok boolean, plan_name text, ends_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_account uuid;
  my_role text;
  the_code public.access_codes;
  the_plan public.plans;
  new_grant uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select am.account_id, am.role into my_account, my_role
  from public.account_members am
  where am.user_id = me
  order by (am.role = 'owner') desc
  limit 1;

  if my_account is null then
    raise exception 'no_account' using errcode = 'P0001';
  end if;
  if my_role <> 'owner' then
    raise exception 'not_owner' using errcode = 'P0001';
  end if;

  perform private.check_rate_limit('access_code_attempt', me, my_account);

  select c.* into the_code
  from public.access_codes c
  where c.code = private.tidy_code(p_code)
    and c.revoked_at is null
    and (c.expires_at is null or c.expires_at > pg_catalog.now())
    and c.uses_used < c.max_uses
  for update;

  -- Only a 'grant' code works here. An 'access' or 'access_grant' code is for somebody who has
  -- not signed up yet, and using one twice -- once to get in, once to top the plan up -- would
  -- be a second helping nobody meant to offer.
  if the_code.id is null or the_code.kind <> 'grant' then
    return query select false, null::text, null::timestamptz;
    return;
  end if;

  update public.access_codes
    set uses_used = uses_used + 1
    where id = the_code.id and uses_used < max_uses;

  if not found then
    return query select false, null::text, null::timestamptz;
    return;
  end if;

  new_grant := private.start_grant(
    my_account, the_code.grant_plan_id, the_code.grant_months, the_code.id, me);

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, detail)
  values (my_account, me, 'access_code_use', 'access_code', the_code.id,
          jsonb_build_object('kind', the_code.kind));

  select * into the_plan from public.plans p where p.id = the_code.grant_plan_id;

  return query
  select true, the_plan.name, g.ends_at from public.plan_grants g where g.id = new_grant;
end;
$$;

revoke execute on function public.redeem_grant_code(text) from public, anon;
grant execute on function public.redeem_grant_code(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 19. The founder's own doors.
-- ---------------------------------------------------------------------------
-- Every one of these checks profiles.is_admin in SQL and raises 'not_admin', the same lock
-- public.set_test_plan has used since the Plan screen was built. Two things about it matter:
-- no migration ever sets is_admin, and the app cannot write it (the grant in
-- 20261116220100_row_level_security.sql names the two columns it may write and says
-- "-- never is_admin"). So in a brand new project nobody is an admin until somebody turns it on
-- by hand in the dashboard, and an admin screen cannot be reached by asking nicely.
create function private.assert_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  am_admin boolean;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  select coalesce(pr.is_admin, false) into am_admin
  from public.profiles pr where pr.id = me;
  if not am_admin then
    raise exception 'not_admin' using errcode = 'P0001';
  end if;
  return me;
end;
$$;

revoke execute on function private.assert_admin() from public, anon;
grant execute on function private.assert_admin() to authenticated;

-- Can I open the admin screen? The screen asks this before it draws anything, and it is the
-- only one of these that answers rather than raising, because "no" is a normal answer here.
create function public.am_i_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select pr.is_admin from public.profiles pr where pr.id = (select auth.uid())), false);
$$;

revoke execute on function public.am_i_admin() from public, anon;
grant execute on function public.am_i_admin() to authenticated;

-- Make a batch of codes. Returns the codes themselves, because this is the one moment they are
-- handed over; after this they are read back from the list below.
create function public.admin_create_codes(
  p_how_many integer,
  p_kind text,
  p_plan_id uuid,
  p_months integer,
  p_max_uses integer,
  p_expires_at timestamptz,
  p_note text
)
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.assert_admin();
  made integer := 0;
  one text;
  new_id uuid;
begin
  if p_how_many is null or p_how_many < 1 or p_how_many > 200 then
    raise exception 'bad_count' using errcode = 'P0001';
  end if;
  if p_kind not in ('access', 'access_grant', 'grant') then
    raise exception 'bad_kind' using errcode = 'P0001';
  end if;
  -- The shape rule from the table, said again here so the founder gets a word rather than a
  -- constraint violation.
  if p_kind = 'access' and (p_plan_id is not null or p_months is not null) then
    raise exception 'access_code_grants_nothing' using errcode = 'P0001';
  end if;
  if p_kind in ('access_grant', 'grant') and (p_plan_id is null or p_months is null) then
    raise exception 'grant_needs_plan_and_months' using errcode = 'P0001';
  end if;

  while made < p_how_many loop
    one := private.new_access_code();
    begin
      insert into public.access_codes
        (code, kind, grant_plan_id, grant_months, max_uses, expires_at, created_by, note)
      values
        (one, p_kind, p_plan_id, p_months, coalesce(p_max_uses, 1), p_expires_at, me, p_note)
      returning id into new_id;
    exception when unique_violation then
      -- Forty-nine bits makes this essentially impossible, but "essentially" is not "never" and
      -- the recovery is to draw again rather than to fail the whole batch.
      continue;
    end;

    insert into public.audit_log
      (account_id, actor_user_id, action, target_type, target_id, detail)
    values (null, me, 'access_code_create', 'access_code', new_id,
            jsonb_build_object('kind', p_kind, 'max_uses', coalesce(p_max_uses, 1)));

    made := made + 1;
    return query select one, p_expires_at;
  end loop;
end;
$$;

revoke execute on function
  public.admin_create_codes(integer, text, uuid, integer, integer, timestamptz, text)
  from public, anon;
grant execute on function
  public.admin_create_codes(integer, text, uuid, integer, integer, timestamptz, text)
  to authenticated;

-- Every code, newest first, with who used each one. A code used three times names three people.
create function public.admin_list_codes(p_limit integer default 100)
returns table (
  id uuid,
  code text,
  kind text,
  plan_name text,
  grant_months integer,
  max_uses integer,
  uses_used integer,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz,
  note text,
  used_by jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_admin();
  return query
  select c.id, c.code, c.kind, p.name, c.grant_months, c.max_uses, c.uses_used,
         c.expires_at, c.revoked_at, c.created_at, c.note,
         coalesce((
           select jsonb_agg(jsonb_build_object('email', u.email, 'at', r.consumed_at)
                            order by r.consumed_at)
           from public.access_code_reservations r
           join auth.users u on pg_catalog.lower(u.email) = r.email
           where r.code_id = c.id and r.consumed_at is not null
         ), '[]'::jsonb)
  from public.access_codes c
  left join public.plans p on p.id = c.grant_plan_id
  order by c.created_at desc
  limit least(coalesce(p_limit, 100), 500);
end;
$$;

revoke execute on function public.admin_list_codes(integer) from public, anon;
grant execute on function public.admin_list_codes(integer) to authenticated;

-- Revoking is not deleting. The row stays, struck through on the screen, so that "this code
-- stopped working" and "this code never existed" are different things a month later.
create function public.admin_revoke_code(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.assert_admin();
begin
  update public.access_codes set revoked_at = pg_catalog.now()
    where id = p_id and revoked_at is null;

  insert into public.audit_log
    (account_id, actor_user_id, action, target_type, target_id, detail)
  values (null, me, 'access_code_revoke', 'access_code', p_id, '{}'::jsonb);
end;
$$;

revoke execute on function public.admin_revoke_code(uuid) from public, anon;
grant execute on function public.admin_revoke_code(uuid) to authenticated;

-- The waitlist, longest wait first, still-waiting people before invited ones.
create function public.admin_list_waitlist(p_limit integer default 200)
returns table (
  id uuid,
  email text,
  reason text,
  created_at timestamptz,
  invited_at timestamptz,
  invited_code text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_admin();
  return query
  select w.id, w.email, w.reason, w.created_at, w.invited_at, c.code
  from public.waitlist w
  left join public.access_codes c on c.id = w.invited_code_id
  order by (w.invited_at is not null), w.created_at
  limit least(coalesce(p_limit, 200), 1000);
end;
$$;

revoke execute on function public.admin_list_waitlist(integer) from public, anon;
grant execute on function public.admin_list_waitlist(integer) to authenticated;

-- Make one person a code and mark them invited. The EMAIL is sent by the server function, which
-- is the only thing that can reach a mailbox; this records the decision and hands back the code
-- for it to send.
create function public.admin_invite_from_waitlist(p_id uuid)
returns table (email text, code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.assert_admin();
  row_to_invite public.waitlist;
  one text;
  new_id uuid;
begin
  select * into row_to_invite from public.waitlist w where w.id = p_id;
  if row_to_invite.id is null then
    raise exception 'no_such_row' using errcode = 'P0001';
  end if;

  one := private.new_access_code();
  insert into public.access_codes (code, kind, max_uses, created_by, note)
  values (one, 'access', 1, me, 'Invited from the waitlist')
  returning id into new_id;

  update public.waitlist
    set invited_at = pg_catalog.now(), invited_code_id = new_id
    where id = p_id;

  insert into public.audit_log
    (account_id, actor_user_id, action, target_type, target_id, detail)
  values (null, me, 'access_code_create', 'access_code', new_id,
          jsonb_build_object('kind', 'access', 'from_waitlist', true));
  insert into public.audit_log
    (account_id, actor_user_id, action, target_type, target_id, detail)
  values (null, me, 'waitlist_invite', 'waitlist', p_id, '{}'::jsonb);

  return query select row_to_invite.email, one;
end;
$$;

revoke execute on function public.admin_invite_from_waitlist(uuid) from public, anon;
grant execute on function public.admin_invite_from_waitlist(uuid) to authenticated;

-- Which accounts are on a free paid plan right now, soonest to end first.
create function public.admin_list_grants()
returns table (
  id uuid,
  account_id uuid,
  owner_email text,
  plan_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  days_left integer,
  from_code text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_admin();
  return query
  select g.id, g.account_id, u.email, p.name, g.starts_at, g.ends_at,
         ceil(extract(epoch from (g.ends_at - now())) / 86400.0)::integer,
         c.code
  from public.plan_grants g
  join public.plans p on p.id = g.plan_id
  join public.accounts a on a.id = g.account_id
  join auth.users u on u.id = a.owner_id
  left join public.access_codes c on c.id = g.source_code_id
  where g.revoked_at is null and g.ends_at > pg_catalog.now()
  order by g.ends_at;
end;
$$;

revoke execute on function public.admin_list_grants() from public, anon;
grant execute on function public.admin_list_grants() to authenticated;

-- Is sign up closed? The admin screen asks so it can show the reviewer warning. Admin only,
-- because public.signup_gate above is service_role and a signed-in person has no other reason
-- to know.
create function public.admin_signup_gate()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_admin();
  return public.signup_gate();
end;
$$;

revoke execute on function public.admin_signup_gate() from public, anon;
grant execute on function public.admin_signup_gate() to authenticated;

-- ---------------------------------------------------------------------------
-- 20. The nightly warning, and the only thing it is allowed to matter for.
-- ---------------------------------------------------------------------------
-- READ THIS BEFORE CHANGING ANYTHING BELOW. Nothing here ends a grant. A grant ends because its
-- end date passed and private.entitlement reads that date every time it is asked. These three
-- functions exist so somebody is TOLD, and that is all they do. If the cron job is never
-- created, every limit is still exactly right and nobody loses anything.
--
-- Which warnings have already gone out is kept on the grant itself rather than worked out from
-- the email log, because the email log records attempts and a failed send must be tried again
-- tomorrow rather than counted as done.
alter table public.plan_grants
  add column if not exists warned_days integer[] not null default '{}';

comment on column public.plan_grants.warned_days is
  'Which warnings have been SENT for this grant, as days-left numbers. Written only after a send succeeds.';

-- Grants that want a warning today. p_days is the list of days-left the sweep cares about, which
-- is 7 and 0 today; passing it in means the two moments are decided by the function that sends
-- rather than buried here.
create function public.grants_needing_warning(p_days integer[])
returns table (
  grant_id uuid,
  account_id uuid,
  owner_email text,
  plan_name text,
  ends_at timestamptz,
  days_left integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.account_id, u.email, p.name, g.ends_at,
         ceil(extract(epoch from (g.ends_at - pg_catalog.now())) / 86400.0)::integer
  from public.plan_grants g
  join public.plans p on p.id = g.plan_id
  join public.accounts a on a.id = g.account_id
  join auth.users u on u.id = a.owner_id
  where g.revoked_at is null
    and g.ends_at > pg_catalog.now()
    and ceil(extract(epoch from (g.ends_at - pg_catalog.now())) / 86400.0)::integer = any(p_days)
    and not (ceil(extract(epoch from (g.ends_at - pg_catalog.now())) / 86400.0)::integer
             = any(g.warned_days))
  order by g.ends_at;
$$;

revoke execute on function public.grants_needing_warning(integer[]) from public, anon, authenticated;
grant execute on function public.grants_needing_warning(integer[]) to service_role;

create function public.record_grant_warning(p_grant_id uuid, p_days_left integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.plan_grants
    set warned_days = array_append(warned_days, p_days_left)
    where id = p_grant_id and not (p_days_left = any(warned_days));

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, detail)
  select g.account_id, null, 'grant_end', 'plan_grant', g.id,
         jsonb_build_object('warning_days_left', p_days_left)
  from public.plan_grants g where g.id = p_grant_id;
end;
$$;

revoke execute on function public.record_grant_warning(uuid, integer) from public, anon, authenticated;
grant execute on function public.record_grant_warning(uuid, integer) to service_role;

-- One row in the email log for an email that belongs to no account and no note. log_email cannot
-- take these: it wants a meeting, a language and a sender, and a waitlist confirmation has none
-- of the three. Same table, so the mailbox is still auditable in one place.
create function public.log_simple_email(
  p_account_id uuid,
  p_kind text,
  p_recipient_email text,
  p_result text,
  p_error_message text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.email_log (account_id, kind, recipient_email, result, error_message)
  values (p_account_id, p_kind, p_recipient_email, p_result, p_error_message);
end;
$$;

revoke execute on function
  public.log_simple_email(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function
  public.log_simple_email(uuid, text, text, text, text) to service_role;

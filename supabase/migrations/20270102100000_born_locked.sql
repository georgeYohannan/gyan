-- ===========================================================================
-- BORN LOCKED. An account with no code is no longer refused; it is let in and
-- can do nothing until a code is typed.
-- ===========================================================================
--
-- WHY THIS EXISTS, because it undoes a decision made two days ago and the reason matters.
--
-- 20261231220000 put the gate in handle_new_user: with invite_required on, an insert into
-- auth.users with no live reservation RAISED, and no account was made. That is a strong gate and
-- it worked exactly as designed. It was also unusable with Google.
--
-- Signing up with Google does not pass through Gyan's form. The page goes to Google and Google
-- hands the account back to Supabase, which creates it. At the moment handle_new_user runs, the
-- ONLY thing it can see about the person is their email address -- there is no way to carry a
-- code through that round trip. So the code had to be reserved against an address typed into a
-- box BEFORE leaving, and then matched against whatever address the person picked at Google.
--
-- Those two are not the same string often enough. `george.k@gmail.com` and `georgek@gmail.com`
-- are one inbox and two strings. The founder hit it twice on 1 January, with a Team code and
-- then with a Pro code, and was then locked out of logging in as well, because every Google
-- login was another attempt to create the account that kept being refused.
--
-- THE CHANGE. The gate moves from "may this account exist" to "may this account do anything".
--
--   invite_required off                  -> admitted, as before, nothing to see here
--   invite_required on, reservation held -> admitted, code spent, grant applied, all as before
--   invite_required on, no reservation   -> THE ACCOUNT IS MADE AND LEFT LOCKED
--
-- A locked account can sign in and can do nothing at all. It cannot make a note, ask the chat,
-- send a bot, record past a zero limit or add a person. `public.admit_with_code` is the only way
-- out of it, and the app puts that screen in front of everything else.
--
-- WHAT THIS COSTS, said plainly so nobody has to rediscover it. With invite_required on, anybody
-- with a Google account can now create a locked, empty account. Before this they could create
-- nothing. That is a real change and it was taken deliberately, with the founder's agreement, in
-- exchange for a sign-up that works. `public.admin_list_locked` exists so those accounts are
-- visible rather than invisible.
--
-- ONE RULE, NO PROVIDER SNIFFING. It would be narrower to leave the hard refusal in place for
-- email-and-password sign-ups and only soften it for Google, by reading
-- `raw_app_meta_data ->> 'provider'`. It is not done, because what GoTrue puts in that field at
-- INSERT time for a Google sign-up cannot be verified from here, and a gate that turns on an
-- unverified field is the kind of thing that fails silently and is found out months later. One
-- rule for both paths is a rule that can be tested. In practice the password path is unchanged
-- anyway: the form still reserves the code before it calls signUp.

-- ---------------------------------------------------------------------------
-- 1. The column, and the backfill that goes with it.
-- ---------------------------------------------------------------------------
-- THE BACKFILL IS THE WHOLE POINT OF PUTTING IT FIRST. Everybody who already has an account is
-- admitted, here, before a single function that could refuse them is replaced. Being locked out
-- by a migration is the fear, and it is answered in the second statement of the file.
alter table public.accounts add column if not exists admitted_at timestamptz;

update public.accounts set admitted_at = coalesce(admitted_at, created_at, now())
where admitted_at is null;

comment on column public.accounts.admitted_at is
  'When this account was let in. Null means locked: it exists and can do nothing until a code is '
  'typed. Only ever null when invite_required was on at the moment it was created.';

-- Locked accounts are a handful among all accounts, and every read of them asks for exactly the
-- null ones, so the index holds only those.
create index if not exists accounts_locked_idx on public.accounts (created_at desc)
  where admitted_at is null;

-- ---------------------------------------------------------------------------
-- 2. assert_admitted, and the five places that now ask it.
-- ---------------------------------------------------------------------------
create or replace function private.is_admitted(p_account uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- An account that does not exist is not admitted. Returning false rather than null matters:
  -- every caller below treats this as a plain yes or no, and a null would quietly read as "no
  -- limit" in an `if not ... then` the wrong way round.
  select coalesce((select a.admitted_at is not null from public.accounts a where a.id = p_account), false);
$$;

revoke execute on function private.is_admitted(uuid) from public, anon;
grant execute on function private.is_admitted(uuid) to authenticated;

-- WHY NOT INSIDE private.entitlement, which would be one place instead of five.
--
-- Because entitlement is also the DISPLAY read -- public.get_plan_and_usage and
-- public.meeting_minutes_allowed both call it -- and a display read that raises hands somebody a
-- broken screen instead of the screen asking for their code. The five below are the enforcement
-- points, they are the complete list of entitlement's callers that decide whether something may
-- happen, and scripts/db-check proves each one of them refuses a locked account by trying it.
--
-- Two of the five RETURN A NUMBER rather than raising, for the same reason: they are read by
-- get_plan_and_usage on the way to drawing a screen. Zero questions and zero seats refuse just
-- as firmly as an exception does, and nothing breaks on the way past.

-- Every creation door in Gyan -- all fourteen of them -- goes through this one function.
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
  if not private.is_admitted(target_account) then
    raise exception 'not_admitted' using errcode = 'P0001';
  end if;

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
  -- No exception: this number is also read to draw the usage panel.
  if not private.is_admitted(target_account) then
    return 0;
  end if;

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
  -- Zero minutes allowed, so any recording at all is over it. This returns the ALLOWANCE when
  -- over and null when under, which is why 0 is the refusal and null would be the opposite.
  if not private.is_admitted(p_account) then
    return 0;
  end if;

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

create or replace function private.seats_allowed(p_account uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.is_admitted(p_account)
      then coalesce((private.entitlement(p_account)).seats_included, 1)
    else 0
  end;
$$;

-- assert_bot_allowed is reproduced in full because Postgres has no way to change one line of a
-- function body. Everything below the new first check is byte for byte what 20261231220000 left.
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
  if not private.is_admitted(p_account) then
    raise exception 'not_admitted' using errcode = 'P0001';
  end if;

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

-- ---------------------------------------------------------------------------
-- 3. The gate itself, rewritten. It no longer refuses anybody.
-- ---------------------------------------------------------------------------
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
  let_in boolean;
begin
  select coalesce(s.switched_on, false) into gate_on
  from public.security_settings s where s.kind = 'invite_required';

  -- A missing row means the switch was never installed, which means sign up is open. Failing
  -- OPEN here is deliberate: a broken switch that silently locked everybody out would be
  -- indistinguishable from the app being down.
  gate_on := coalesce(gate_on, false);

  if gate_on then
    select r.* into held
    from public.access_code_reservations r
    where r.email = pg_catalog.lower(pg_catalog.btrim(new.email))
      and r.consumed_at is null
      and r.expires_at > pg_catalog.now()
    order by r.created_at desc
    limit 1;

    if held.id is not null then
      select c.* into the_code from public.access_codes c where c.id = held.code_id;
    end if;
  end if;

  -- The one decision this function makes now. With the gate off everybody is in; with it on, a
  -- held code lets somebody in and no code leaves them locked. Nothing raises.
  let_in := (not gate_on) or (held.id is not null);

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

  insert into public.accounts (owner_id, plan_id, admitted_at)
  values (new.id, free_plan_id, case when let_in then pg_catalog.now() else null end)
  returning id into new_account_id;

  insert into public.account_members (account_id, user_id, role)
  values (new_account_id, new.id, 'owner');

  -- The code is spent here and nowhere else, in the same transaction that made the account, so
  -- a sign up that fails later does not quietly burn a use.
  if gate_on and held.id is not null then
    update public.access_code_reservations
      set consumed_at = pg_catalog.now()
      where id = held.id;

    update public.access_codes
      set uses_used = uses_used + 1
      where id = held.code_id
        and uses_used < max_uses;

    -- THE LAST USE OF A CODE WENT TO SOMEBODY ELSE between the hold and here. This used to raise
    -- and refuse the account. It no longer can, because refusing is the thing this migration
    -- removes -- so the account is made and left locked instead, and the person is asked for a
    -- code like anybody else. Their own hold is consumed either way, above, so it cannot be
    -- spent twice.
    if not found then
      update public.accounts set admitted_at = null where id = new_account_id;
      return new;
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

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The audit log learns one more word.
-- ---------------------------------------------------------------------------
-- THREE PLACES MOVE TOGETHER, as src/lib/audit.ts says at the top: this constraint, the
-- `AuditAction` union, and the `sentenceFor()` switch beside it.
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
  'waitlist_invite',
  'account_admitted'
));

-- ---------------------------------------------------------------------------
-- 5. am_admitted: the one thing a locked person's app is allowed to ask.
-- ---------------------------------------------------------------------------
-- A whole separate function rather than a column on get_plan_and_usage, because the screen that
-- asks this is drawn in front of every other screen, before anything else has loaded, and
-- get_plan_and_usage is a hundred lines of counting that nobody behind this gate needs.
create or replace function public.am_admitted()
returns boolean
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

  -- BEING IN ANY ADMITTED ACCOUNT IS ENOUGH, and that is not a shortcut. Somebody invited to a
  -- seat on a team signs up like anybody else, so with the gate on their OWN account is born
  -- locked -- and a team that is already in, inviting them by name, is an invitation. Reading
  -- only the owner account would leave them staring at a code box for a code nobody sent them.
  --
  -- This is also the half of the old design that was simply broken: before this migration, an
  -- invited team member could not sign up AT ALL while invite_required was on.
  select am.account_id into my_account
  from public.account_members am
  join public.accounts a on a.id = am.account_id
  where am.user_id = me and a.admitted_at is not null
  limit 1;

  return my_account is not null;
end;
$$;

revoke execute on function public.am_admitted() from public, anon;
grant execute on function public.am_admitted() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. admit_with_code: the only way out of a locked account.
-- ---------------------------------------------------------------------------
-- Modelled on public.redeem_grant_code, which does the same job for an account that is already
-- in. The differences are deliberate and there are three: this one takes 'access' and
-- 'access_grant' (the two kinds that are a way IN) and refuses 'grant'; it sets admitted_at; and
-- it may be called by somebody whose account has no plan worth speaking of.
create or replace function public.admit_with_code(p_code text)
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

  -- Counted BEFORE the lookup, so a wrong guess costs a try. This is the one door in Gyan that
  -- a stranger can stand in front of with an account of their own, so it is the one that most
  -- needs counting.
  perform private.check_rate_limit('access_code_attempt', me, my_account);

  -- ALREADY IN. Said yes rather than raised, because the gate screen redeems a remembered code
  -- by itself the moment it loads, and two copies of a screen both doing that at once must not
  -- turn the second one into an error the person has to read.
  if private.is_admitted(my_account) then
    return query select true, null::text, null::timestamptz;
    return;
  end if;

  select c.* into the_code
  from public.access_codes c
  where c.code = private.tidy_code(p_code)
    and c.revoked_at is null
    and (c.expires_at is null or c.expires_at > pg_catalog.now())
    and c.uses_used < c.max_uses
  for update;

  -- A 'grant' code tops up an account that is already in. It is not a way through the door, and
  -- letting it be one would hand out a second helping nobody meant to offer.
  if the_code.id is null or the_code.kind not in ('access', 'access_grant') then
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

  update public.accounts set admitted_at = pg_catalog.now() where id = my_account;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, detail)
  values (my_account, me, 'account_admitted', 'access_code', the_code.id,
          jsonb_build_object('kind', the_code.kind));

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, detail)
  values (my_account, me, 'access_code_use', 'access_code', the_code.id,
          jsonb_build_object('kind', the_code.kind));

  if the_code.kind <> 'access_grant' then
    return query select true, null::text, null::timestamptz;
    return;
  end if;

  new_grant := private.start_grant(
    my_account, the_code.grant_plan_id, the_code.grant_months, the_code.id, me);

  select * into the_plan from public.plans p where p.id = the_code.grant_plan_id;

  return query
  select true, the_plan.name, g.ends_at from public.plan_grants g where g.id = new_grant;
end;
$$;

revoke execute on function public.admit_with_code(text) from public, anon;
grant execute on function public.admit_with_code(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. admin_list_locked: so the accounts waiting on a code are not invisible.
-- ---------------------------------------------------------------------------
-- `u.email::text` and not `u.email`. auth.users.email is varchar(255) in a real Supabase
-- project, a function promising `text` and handing back a varchar raises 42804, and that has
-- now cost this project two separate evenings -- admin_list_grants on 1 January and
-- grants_needing_warning, which would have failed at three in the morning with nobody watching.
create or replace function public.admin_list_locked(p_limit integer default 100)
returns table (
  account_id uuid,
  owner_email text,
  display_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_admin();
  return query
  select a.id, u.email::text, pr.display_name, a.created_at
  from public.accounts a
  join auth.users u on u.id = a.owner_id
  left join public.profiles pr on pr.id = a.owner_id
  where a.admitted_at is null
  order by a.created_at desc
  limit least(coalesce(p_limit, 100), 500);
end;
$$;

revoke execute on function public.admin_list_locked(integer) from public, anon;
grant execute on function public.admin_list_locked(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. A code may now be checked without an address, so it is counted by address of a
--    different kind.
-- ---------------------------------------------------------------------------
-- The sign up screen no longer asks for an email address before Continue with Google, so the
-- `check` call that catches a typo has no address to count attempts against. Without something
-- counting it, "is this code good?" with no rate limit is a code-guessing oracle with unlimited
-- goes, which is the one thing the thin answers in supabase/functions/access-code were written
-- to avoid.
--
-- So it is counted per IP. Same shape as 'email', added last week: the address is hashed into
-- the id column and never stored, so the table counts without holding anybody's address.
--
-- AN IP IS A WEAK IDENTIFIER and this does not pretend otherwise. A shared office leaves one
-- address for everybody in it, and anybody determined can change theirs. It is a speed bump on
-- guessing, not an identity, and the real protection is still that a code is forty-nine bits of
-- randomness out of an alphabet with no lookalike characters.
alter table public.rate_limits drop constraint if exists rate_limits_scope_check;
alter table public.rate_limits add constraint rate_limits_scope_check
  check (scope in ('person', 'account', 'service', 'email', 'ip'));

create or replace function private.check_ip_rate_limit(p_kind text, p_ip text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rule public.security_settings;
  window_at timestamptz := pg_catalog.date_trunc('hour', pg_catalog.now());
  who uuid;
  count_now int;
begin
  -- No address to count means no counting. The caller has already decided whether it minds.
  if p_ip is null or pg_catalog.btrim(p_ip) = '' then
    return;
  end if;

  who := pg_catalog.md5(pg_catalog.lower(pg_catalog.btrim(p_ip)))::uuid;

  select * into rule from public.security_settings where kind = p_kind;

  -- Same choice as the other two: a kind nobody wrote a limit for is not limited.
  if not found or rule.per_person_per_hour is null then
    return;
  end if;

  insert into public.rate_limits (scope, scope_id, kind, window_start, used)
  values ('ip', who, p_kind, window_at, 1)
  on conflict (scope, scope_id, kind, window_start)
    do update set used = public.rate_limits.used + 1
  returning used into count_now;

  -- Deliberately looser than the per-address limit, because one address can legitimately be a
  -- whole office. Three times, rather than a number of its own in security_settings, so there is
  -- one row to change and not two that can drift apart.
  if count_now > (rule.per_person_per_hour * 3) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function private.check_ip_rate_limit(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. validate_access_code: is this code good? Nothing is held and nothing is written.
-- ---------------------------------------------------------------------------
-- The sign up screen calls this before it sends somebody to Google, so a mistyped code is found
-- out at the box instead of after a round trip to Google and back. It deliberately does NOT
-- reserve: there is no address to reserve it against, and a hold that belongs to nobody is a
-- hold that can be taken by anybody.
create or replace function public.validate_access_code(p_code text, p_ip text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  the_code public.access_codes;
begin
  perform private.check_ip_rate_limit('access_code_attempt', p_ip);

  the_code := private.usable_code(p_code);
  if the_code.id is null then
    return false;
  end if;

  -- The same two kinds admit_with_code takes. A 'grant' code is not a way in, and saying yes to
  -- one here would send somebody to Google only to be stopped on the other side.
  return the_code.kind in ('access', 'access_grant');
end;
$$;

-- service_role only, exactly like reserve_access_code and signup_gate: it is reached through
-- the access-code server function, which is the only thing that knows the caller's IP.
--
-- The GRANT is written out even though `alter default privileges ... grant execute on functions
-- to service_role` already covers every new function in public. It is said here so that the two
-- lines that decide who may call this sit next to each other and can be read as a pair, rather
-- than one of them being a default set up in another file years earlier.
revoke execute on function public.validate_access_code(text, text)
  from public, anon, authenticated;
grant execute on function public.validate_access_code(text, text) to service_role;

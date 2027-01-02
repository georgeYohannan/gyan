-- An expiry date in the past makes a code that never worked.
--
-- `admin_create_codes` took whatever timestamp it was handed. Until today nothing could send one
-- -- the admin screen had no expiry box at all, which is how the founder found the checklist
-- describing a field that did not exist -- and now that it has one, the database gets the rule
-- too rather than trusting the screen. The screen asks for a whole number of DAYS from today,
-- between 1 and 730, so it cannot produce a past date; this is here for everything that is not
-- the screen.
--
-- `create or replace` keeps the grants. The function is otherwise unchanged, word for word.

create or replace function public.admin_create_codes(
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
  -- A CODE CANNOT BE BORN DEAD. The screen already refuses anything but a whole number of days
  -- from today, so reaching here with a date in the past means something other than the screen
  -- asked -- and a code that is refused the moment it is handed over is worse than no code: the
  -- person typing it is told only that it did not work, which is the same answer a guess gets.
  if p_expires_at is not null and p_expires_at <= pg_catalog.now() then
    raise exception 'expiry_in_the_past' using errcode = 'P0001';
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

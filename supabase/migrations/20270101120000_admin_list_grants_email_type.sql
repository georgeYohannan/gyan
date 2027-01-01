-- Two functions promised `owner_email text` and handed back `auth.users.email`, which Supabase
-- declares as varchar(255). Postgres refuses that:
--
--     42804  structure of query does not match function result type
--     Returned type character varying(255) does not match expected type text in column 3.
--
-- The cast `u.email::text` is the whole fix, and the house already knew it: the same line in
-- 20261222120000_the_review_round.sql:605 reads `u.email::text` for exactly this reason, and
-- scripts/db-check/01-supabase-stand-ins.sql declares the stand-in column varchar(255) with a
-- comment saying a stand-in kinder than the real thing "manufactures confidence".
--
-- SO WHY DID 438 CHECKS PASS. Because every call to these two in 02-behaviour-checks.sql sat
-- inside a block that was trying to prove the door was LOCKED:
--
--     begin perform public.admin_list_grants(); exception when others then refused := refused + 1; end;
--
-- `when others` counts a broken function as a refusal. The checks proved the six admin doors
-- were shut and never once proved they opened. Section 43l, added in this round, calls every one
-- of them as a real admin with real rows behind them, and the refusal block above now insists the
-- reason was `not_admin` rather than anything at all.
--
-- `create or replace` keeps the grants that are already on these two. Nothing else changes: the
-- same rows, the same order, the same admin check.

create or replace function public.admin_list_grants()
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
  select g.id, g.account_id, u.email::text, p.name, g.starts_at, g.ends_at,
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

-- The same mistake, and this one would have failed in the nightly sweep rather than on a screen:
-- nobody would have seen it, and the warning emails would simply never have gone.
create or replace function public.grants_needing_warning(p_days integer[])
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
  select g.id, g.account_id, u.email::text, p.name, g.ends_at,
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

-- Prompt 22, the morning after: the reminder sweep could not run at all.
--
-- `reminders_due` was created on 21 December promising `email text` and selecting
-- auth.users.email, which Supabase declares as varchar(255). Postgres refuses that pairing
-- outright: "structure of query does not match function result type". So step 27 of
-- docs/testing/prompt-22.md answered {"ok":false,"error":"failed"} and no reminder could ever
-- have gone out.
--
-- WHY NOTHING CAUGHT IT. The live database checks build a stand-in auth.users, and it declared
-- email as `text`. Every one of the fourteen reminder checks passed against a column that was
-- kinder than the real one. The stand-in is corrected in the same commit as this file; with
-- that correction and without this file, those checks fail.
--
-- This is a replacement, not an edit of 20261221100000, because that migration has already run
-- on the founder's project and an applied migration does not run again.

create or replace function public.reminders_due(p_kind text, p_now timestamptz default now())
returns table (
  user_id uuid,
  email text,
  display_name text,
  language text,
  account_id uuid,
  items jsonb,
  overdue_count int,
  open_count int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  rules public.reminder_rules;
  cap int;
begin
  if p_kind not in ('due_soon', 'weekly') then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  select * into rules from public.reminder_rules limit 1;
  cap := coalesce(rules.max_items_per_email, 20);

  return query
  -- ONE ROW PER PERSON, NOT ONE PER MEMBERSHIP, and that is a fix rather than a tidy-up. The
  -- first version joined `account_members` here, so somebody who is on two accounts appeared
  -- twice -- which made a later subquery return two rows and threw the WHOLE SWEEP for
  -- everybody, not just for them. A live database check found it; nothing in Jest could have,
  -- because it needs a real person on two real accounts.
  --
  -- One email per person is also the right answer on its own terms: a reminder is about THEIR
  -- work, and somebody on two accounts has one inbox. The to-dos below are gathered across
  -- every account they are on, exactly as the hub gathers them.
  with people as (
    select
      -- `::text` IS THE WHOLE FIX, and it is worth the three lines of explanation.
      --
      -- Supabase declares auth.users.email as varchar(255). This function promises
      -- `returns table (email text)`. Postgres does not quietly widen one to the other inside
      -- RETURN QUERY -- it refuses the whole function with "structure of query does not match
      -- function result type", which is what the founder saw on 22 December. Nothing was wrong
      -- with the arithmetic below; the sweep never got as far as running it.
      --
      -- It passed every local check because scripts/db-check/01-supabase-stand-ins.sql declared
      -- the column as `text`. That file now says varchar(255), so this can never hide again.
      pr.id, u.email::text, pr.display_name,
      coalesce(nullif(btrim(coalesce(pr.preferred_language, '')), ''), 'en') as language,
      -- Their main account, picked the same way `get_channel_settings` picks one: owner first.
      -- It is only used to write the email down against something.
      (select am.account_id from public.account_members am
       where am.user_id = pr.id order by (am.role = 'owner') desc limit 1) as account_id,
      -- Their local clock. An unknown zone falls back to UTC rather than throwing, because one
      -- bad row must not stop everybody else's reminders going out.
      (p_now at time zone coalesce(
        (select pr.reminder_zone where exists (
           select 1 from pg_catalog.pg_timezone_names tz where tz.name = pr.reminder_zone)),
        'UTC')) as local_now,
      pr.reminder_hour
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where u.email is not null
      and case p_kind when 'due_soon' then pr.reminder_due_soon else pr.reminder_weekly end
      and exists (select 1 from public.account_members am where am.user_id = pr.id)
  ),
  ready as (
    select * from people p
    where extract(hour from p.local_now)::int = p.reminder_hour
      and extract(hour from p.local_now)::int >= coalesce(rules.quiet_before_hour, 6)
      and extract(hour from p.local_now)::int <= coalesce(rules.quiet_after_hour, 21)
      and (p_kind <> 'weekly'
           or extract(isodow from p.local_now)::int = coalesce(rules.digest_weekday, 1))
  ),
  -- THE OWNER FALLBACK, and it is the whole reason an un-owned to-do is not forgotten: an item
  -- with nobody picked belongs to whoever made the note. Chosen on 2026-12-21 over "remind
  -- nobody", because the items nobody claimed are exactly the ones that get forgotten.
  --
  -- `local_now` travels WITH the row rather than being looked up again below. That is what
  -- stops the two-rows-from-a-subquery fault coming back by another route.
  theirs as (
    select r.id as user_id, r.local_now, a.id as item_id, a.text, a.due_date,
           m.id as meeting_id, m.title,
           a.due_date < r.local_now::date as overdue
    from ready r
    join public.account_members mine on mine.user_id = r.id
    join public.meetings m on m.account_id = mine.account_id
    join public.action_items a on a.meeting_id = m.id
    where not a.done
      and (a.owner_user_id = r.id or (a.owner_user_id is null and m.created_by = r.id))
  ),
  wanted as (
    select distinct on (t.user_id, t.item_id) t.*
    from theirs t
    where p_kind = 'weekly'
       or (t.due_date is not null
           and t.due_date <= t.local_now::date + coalesce(rules.due_soon_days, 2))
  ),
  ranked as (
    select w.*, row_number() over (
      partition by w.user_id order by w.due_date asc nulls last, w.item_id) as rank
    from wanted w
  )
  select
    r.id, r.email, r.display_name, r.language, r.account_id,
    coalesce((select jsonb_agg(jsonb_build_object(
                'id', k.item_id, 'text', k.text, 'due_date', k.due_date,
                'note_id', k.meeting_id, 'note_title', k.title, 'overdue', k.overdue)
              order by k.rank)
              from ranked k where k.user_id = r.id and k.rank <= cap), '[]'::jsonb),
    (select count(*) from ranked k where k.user_id = r.id and k.overdue)::int,
    (select count(*) from ranked k where k.user_id = r.id)::int
  from ready r
  -- Nobody is emailed to be told they have nothing to do.
  where exists (select 1 from ranked k where k.user_id = r.id);
end;
$$;

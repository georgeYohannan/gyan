-- A person who signs up with Google arrives with a name. Use it.
--
-- `handle_new_user` has read `raw_user_meta_data ->> 'display_name'` since the first week,
-- which is the key GYAN's own sign up writes. Google writes `full_name` and `name` and nothing
-- called display_name at all, so every Google sign up would have landed with a null
-- display_name: no name on their own notes, no name beside them on a shared account, and the
-- Team screen showing them as an email address until they went and typed it in.
--
-- The order matters. Gyan's own key is read FIRST, so nothing about an email sign up changes,
-- and Google's two are a fallback behind it. `nullif(..., '')` is kept on each one because an
-- empty string is not a name, and a profile holding '' reads as somebody called nothing rather
-- than as somebody who has not said.
--
-- This is the whole of the database side of signing in with Google. There is no new table, no
-- new column and no new policy: Supabase makes the auth user, this trigger has always run for
-- every new auth user however they arrived, and the Free-plan account and owner row it builds
-- are the same ones an email sign up gets.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  free_plan_id uuid;
  new_account_id uuid;
begin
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

  return new;
end;
$$;

-- `create or replace` keeps the grants of the function it replaces, but say it anyway: this is
-- the one function in Gyan that must never be callable from the app.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

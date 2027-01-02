-- ===========================================================================
-- BEING TAKEN OFF A TEAM IS NOT A REASON TO BE LOCKED OUT OF GYAN.
-- ===========================================================================
--
-- THE BUG, AND HOW IT GOT HERE. 20270102100000_born_locked.sql added
-- public.accounts.admitted_at: null means the account is locked and can do nothing until a code
-- is typed. That migration was careful about the two places an account is BORN -- it backfilled
-- every account that already existed, and it rewrote handle_new_user to set admitted_at
-- deliberately. It missed the third.
--
-- public.remove_member creates an account too. When the owner takes somebody off a team, that
-- person is left belonging to nothing, so remove_member hands them a fresh Free workspace -- its
-- own comment says why: "A person with no account at all would open gyan to a dead screen with
-- no way out." That insert names owner_id and plan_id and nothing else, which was complete in
-- November and became incomplete this morning. admitted_at came out null.
--
-- WHAT THAT DID. Somebody who had been using Gyan perfectly well on a team was removed from it
-- and landed on "One last step -- enter your access code", holding no code, with nobody to ask
-- for one. The account they were just using was admitted; the one they were handed was not.
--
-- AND THE INVITE-ONLY SWITCH MADE NO DIFFERENCE. private.is_admitted and public.am_admitted read
-- admitted_at alone; neither looks at security_settings. That is correct and deliberate -- an
-- account locked while the gate was on must not be admitted wholesale the moment the gate is
-- switched off -- but it means this lockout happened with the gate OFF as well. It was not a
-- quirk of invite-only testing. It was everybody.
--
-- Found on 2027-01-01 while answering a different question, by walking every `insert into
-- public.accounts` in the migrations. There were five; four were versions of handle_new_user and
-- the fifth was this one.
--
-- THE RULE THE FIX FOLLOWS: this person could use Gyan a second ago, so they still can. The
-- fresh workspace inherits the admission of the one they are leaving, which is not the same as
-- "always admitted" -- if the team account was itself locked, nothing is being taken away and
-- nothing should be handed out. Inheriting says exactly what is meant and closes that door
-- without anybody having to prove the state is unreachable.
--
-- Everything else in this function is character for character what it was.
-- ---------------------------------------------------------------------------
create or replace function public.remove_member(p_user_id uuid)
returns table (new_account_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_account uuid;
  their_role text;
  free_plan_id uuid;
  fresh_account uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select am.account_id into my_account
  from public.account_members am
  where am.user_id = me and am.role = 'owner'
  limit 1;
  if my_account is null then
    raise exception 'not_owner' using errcode = 'P0001';
  end if;

  if p_user_id = me then
    raise exception 'cannot_remove_yourself' using errcode = 'P0001';
  end if;

  select am.role into their_role
  from public.account_members am
  where am.account_id = my_account and am.user_id = p_user_id;

  if their_role is null then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  if their_role = 'owner' then
    raise exception 'cannot_remove_owner' using errcode = 'P0001';
  end if;

  delete from public.account_members
  where account_id = my_account and user_id = p_user_id;

  -- A person with no account at all would open gyan to a dead screen with no way out. So if
  -- this was their only one, they get a fresh Free workspace, exactly like a new sign up.
  if not exists (select 1 from public.account_members am where am.user_id = p_user_id) then
    select p.id into free_plan_id from public.plans p where p.name = 'Free' and p.is_active limit 1;
    if free_plan_id is null then
      raise exception 'no_free_plan' using errcode = 'P0001';
    end if;
    -- THE ONE CHANGED LINE IN THIS FUNCTION. admitted_at is read from the account they are
    -- leaving: they could use Gyan a moment ago, so they still can. Without it the column
    -- defaulted to null and being removed from a team locked somebody out of Gyan entirely.
    insert into public.accounts (owner_id, plan_id, admitted_at)
    values (
      p_user_id,
      free_plan_id,
      case when private.is_admitted(my_account) then pg_catalog.now() else null end
    )
    returning id into fresh_account;
    insert into public.account_members (account_id, user_id, role)
    values (fresh_account, p_user_id, 'owner');
  end if;

  return query select fresh_account;
end;
$$;

revoke execute on function public.remove_member(uuid) from public, anon;
grant execute on function public.remove_member(uuid) to authenticated;

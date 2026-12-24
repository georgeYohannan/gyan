-- The review round: what the second full audit found, fixed at the root.
--
-- docs/security/audit-2.md is the document. This file is the half of it that lives in the
-- database. Every item below is a real gap found by reading the whole system at once, and each
-- one is written up there in plain words with what it could and could not have done.
--
-- Nothing here changes what any feature DOES. It closes doors that were open, writes down things
-- that were happening unrecorded, and stops two paid things from being bought twice.

-- ---------------------------------------------------------------------------
-- 1. The encrypted channel webhook stops coming back out of the app's door.
-- ---------------------------------------------------------------------------
-- 20261221100000 says, in a comment on the function that reads channel settings:
--
--   THE CIPHER NEVER COMES BACK OUT THROUGH THE APP'S DOOR. get_channel_settings is built from
--   named fields rather than by handing back settings, because handing back a blob is how a
--   secret escapes the day somebody adds a field.
--
-- That was true of the FUNCTION and untrue of the TABLE. 20261120100000 closed the write door on
-- `integrations` and said so out loud -- "Reading is untouched" -- which was the right call in
-- November, when the table held three switches. It now holds `webhook_cipher` and `webhook_iv`,
-- so an account owner could ask the REST API for `integrations?select=settings` and be handed the
-- ciphertext.
--
-- HOW BAD IT WAS, honestly: not very. It is ciphertext, the key is a function secret and is not
-- in this database, and the person who could read it is the person who connected the webhook and
-- can read the real address in Slack whenever they like. What makes it worth fixing is not the
-- blast radius, it is that the comment above described a system that did not exist -- and the
-- failure it names, "the day somebody adds a field", had already happened.
--
-- Nothing in the app breaks: every read goes through get_channel_settings, get_sharing_settings
-- or get_meeting_bot_settings, each of which names its fields.
drop policy if exists "Owner reads integrations" on public.integrations;
revoke select on public.integrations from authenticated;

-- ---------------------------------------------------------------------------
-- 2. A webhook cannot be replayed.
-- ---------------------------------------------------------------------------
-- The bot service signs every event with an id, a timestamp and an HMAC, and Gyan checks all
-- three. What it did not do is REMEMBER the id, so inside the five-minute freshness window the
-- same event could be sent again and again, and each time it would be believed.
--
-- For a phase event that is harmless by design: `record_bot_phase` only ever moves a note
-- forward, which is the property `bot-webhook` leans on for its own retries. For the "the call
-- has finished" event it is not harmless -- it would fetch and re-upload the recording -- and
-- while nothing is double-BILLED (the bot service charges for the call, not for our download),
-- two copies racing to write the same file is not a thing to leave lying around.
--
-- The id is already in hand. It is already inside the signed string. All that was missing was a
-- place to put it.
create table public.seen_webhooks (
  -- The service's own id for this delivery. Not a uuid: it is their string, their shape.
  id text primary key,
  source text not null check (source in ('bot', 'calendar')),
  received_at timestamptz not null default now()
);

alter table public.seen_webhooks enable row level security;

-- No policy and no permission, exactly like `rate_limits`. The app has no business here and the
-- two webhook functions hold the server key.
revoke all on public.seen_webhooks from anon, authenticated;

create index seen_webhooks_received_idx on public.seen_webhooks (received_at);

-- Returns true the FIRST time it is asked about an id, and false every time after.
--
-- The insert is the test. Asking "is it there?" and then writing it is two steps with a gap
-- between them, and two deliveries arriving together would both find nothing and both proceed --
-- which is precisely the case this exists for. `on conflict do nothing` plus "did a row land?"
-- is one step, and the primary key is what makes it true.
create function public.claim_webhook(p_id text, p_source text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  landed int;
begin
  -- An event with no id at all is let through rather than refused. This function is here to stop
  -- a repeat, not to become a new way for every webhook to fail: if the service ever stops
  -- sending an id, Gyan should keep working and the signature is still checked.
  if p_id is null or pg_catalog.btrim(p_id) = '' then
    return true;
  end if;

  -- THE ID IS STORED WHOLE, NOT CUT TO A LENGTH, and the first version of this did cut it.
  --
  -- It read `pg_catalog.left(..., 200)`, which meant two different ids sharing their first 200
  -- characters would collide and the second would be suppressed as a replay. That was never
  -- reachable -- the id is inside the HMAC-signed string, so only the service can choose one, and
  -- its ids are about 27 characters -- but it is a trap left lying for whoever reads this next,
  -- or for the day the service changes its id format. There is no reason to cut it at all.
  --
  -- An absurdly long id is refused instead of stored, because a btree index has its own limit of
  -- roughly 2,700 bytes and hitting it raises rather than returning. Refused means LET THROUGH:
  -- the signature has already been checked, and this guard must not become a new way for a real
  -- event to be dropped.
  if pg_catalog.length(pg_catalog.btrim(p_id)) > 500 then
    return true;
  end if;

  insert into public.seen_webhooks (id, source)
  values (pg_catalog.btrim(p_id),
          case when p_source = 'calendar' then 'calendar' else 'bot' end)
  on conflict (id) do nothing;

  get diagnostics landed = row_count;
  return landed = 1;
end;
$$;

revoke execute on function public.claim_webhook(text, text) from public, anon, authenticated;
grant   execute on function public.claim_webhook(text, text) to service_role;

-- Old ids are not kept for ever. A week is far more than the five-minute freshness window needs
-- and leaves enough to look at if somebody is ever wondering what arrived when.
create function public.forget_old_webhooks()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  gone int;
begin
  delete from public.seen_webhooks where received_at < pg_catalog.now() - interval '7 days';
  get diagnostics gone = row_count;
  return gone;
end;
$$;

revoke execute on function public.forget_old_webhooks() from public, anon, authenticated;
grant   execute on function public.forget_old_webhooks() to service_role;

-- ---------------------------------------------------------------------------
-- 3. Three actions the record of what happened PROMISED to hold, and never held.
-- ---------------------------------------------------------------------------
-- `audit_log`'s own check constraint has allowed 'note_delete', 'two_factor_on' and
-- 'two_factor_off' since the table was built on 2026-11-21. Nothing has ever written one of the
-- three. docs/security/audit-1.md goes further and states, of two-factor sign in, "Turning it on
-- and off is written to the audit log" -- which was not true when it was written and is the kind
-- of sentence a security document must not contain.
--
-- 'note_export' was in the same state for a month and was fixed in prompt 20. These three are the
-- rest of it.
--
-- Deleting a note is written HERE, inside the function that deletes it, rather than by the app.
-- That is the stronger place: the row cannot be forged, cannot be forgotten by a caller, and is
-- written BEFORE the delete so it survives the thing it describes -- the same order `run_retention`
-- uses, and for the same reason.
create or replace function public.delete_note(p_meeting_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  note public.meetings;
  path text;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select m.* into note from public.meetings m where m.id = p_meeting_id;
  if note.id is null or not (select private.is_account_member(note.account_id)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if note.created_by is distinct from me and not (select private.is_account_owner(note.account_id)) then
    raise exception 'not_yours' using errcode = 'P0001';
  end if;

  -- Everything that hangs off the note goes with it: the transcript, the summary, the to-dos,
  -- the mind map, the translations and the chats about it. Two things deliberately SURVIVE,
  -- with the note taken off them: what the AI cost (ai_usage) and the record of any recap email
  -- that went out (email_log). The money really was spent and the email really was sent.
  --
  -- THE MONTH'S MEETING COUNT IS NOT GIVEN BACK. The transcript and summary were already paid
  -- for, so deleting a note is not a way around the limit. The screen says so before it asks.
  path := note.file_path;

  -- Written down BEFORE the delete, so the record outlives the note. Added 2026-12-22.
  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, meeting_id)
  values (note.account_id, me, 'note_delete', 'meeting', p_meeting_id, p_meeting_id);

  delete from public.meetings where id = p_meeting_id;

  -- The recording itself lives in storage, not here. The app removes it with the permission it
  -- already has ("Delete files of own accounts"), using this path.
  return path;
end;
$$;

-- Deleting several at once, from Select mode on Home. The same row, once per note that really
-- went -- not once per note that was asked for, because this function answers note by note and
-- refuses some of them.
create or replace function public.delete_notes(p_ids uuid[])
returns table (id uuid, file_path text, error_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  wanted uuid[];
  one uuid;
  note public.meetings;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  wanted := array(select distinct x from unnest(coalesce(p_ids, '{}'::uuid[])) as x where x is not null);
  if cardinality(wanted) = 0 then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  -- A ceiling, like every other list in this project has one.
  if cardinality(wanted) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;

  foreach one in array wanted loop
    select m.* into note from public.meetings m where m.id = one;

    if note.id is null or not (select private.is_account_member(note.account_id)) then
      return query select one, null::text, 'no_such_note'::text;
    elsif note.created_by is distinct from me
          and not (select private.is_account_owner(note.account_id)) then
      return query select one, null::text, 'not_yours'::text;
    else
      -- Before the delete, for the reason delete_note gives. Added 2026-12-22.
      insert into public.audit_log
        (account_id, actor_user_id, action, target_type, target_id, meeting_id)
      values (note.account_id, me, 'note_delete', 'meeting', one, one);

      delete from public.meetings where public.meetings.id = one;
      -- The recording itself lives in storage, not here. The app removes it with the permission
      -- it already has, using this path.
      return query select one, note.file_path, null::text;
    end if;
  end loop;
end;
$$;

-- Two-factor sign in is turned on and off by Supabase's own login service, not by any function of
-- Gyan's -- so there is no server call to hang a record off, exactly as there was none for
-- exporting a note. It goes on `record_my_action` for that reason, and it is safe there for the
-- same four reasons exporting was: the person comes from their LOGIN and never from the request,
-- the list of words is fixed and short, a note named has to be one they can really read, and the
-- same thing is not written twice in a minute.
--
-- Written out in full because Postgres cannot edit one line of a function body.
create or replace function public.record_my_action(p_action text, p_meeting_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_account uuid;
begin
  if me is null then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- 'note_export' added 2026-12-15 (prompt 20). 'two_factor_on' and 'two_factor_off' added
  -- 2026-12-22: both have been allowed by audit_log's own check since the table was built and
  -- neither had ever been written. Still a short, fixed list: the app can never forge a record
  -- of somebody else deleting something.
  if p_action not in (
    'sign_in', 'note_view', 'consent_accept', 'note_export', 'two_factor_on', 'two_factor_off'
  ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  select am.account_id into my_account
  from public.account_members am
  where am.user_id = me
  order by (am.role = 'owner') desc
  limit 1;

  -- A note has to be one this person can really read before it is named in the log.
  if p_meeting_id is not null and not (select private.can_read_meeting(p_meeting_id)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.audit_log l
    where l.actor_user_id = me
      and l.action = p_action
      and l.meeting_id is not distinct from p_meeting_id
      and l.created_at > pg_catalog.now() - interval '1 minute'
  ) then
    return;
  end if;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, meeting_id)
  values (my_account, me, p_action,
          case when p_meeting_id is null then null else 'meeting' end,
          p_meeting_id, p_meeting_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. A retry cannot get round the day's question allowance.
-- ---------------------------------------------------------------------------
-- `plans.chat_messages_per_day` counts QUESTIONS -- rows in chat_messages with role 'user' made
-- today. A retry deliberately reuses the question that is already saved, which is what makes it a
-- retry and not a new question. The consequence nobody had followed through: once the day's
-- twenty are used up, every one of those twenty can be retried, and each retry pays Claude again.
-- The hourly limit (60 a person) was the only thing in the way.
--
-- The fix is a refusal, not a charge. A retry still does not USE a question -- you should not
-- lose one of your twenty because the first answer came back wrong -- but you cannot retry at all
-- once the day is spent, which is the same sentence `claim_chat_message` has always said.
create or replace function public.claim_chat_retry(p_message_id uuid, p_user_id uuid)
returns table (thread_id uuid, message_id uuid, account_id uuid, language text, remaining integer, meeting_id uuid, question text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  msg public.chat_messages;
  thread public.chat_threads;
begin
  select * into msg from public.chat_messages cm where cm.id = p_message_id and cm.role = 'user';
  if not found then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  select * into thread from public.chat_threads t where t.id = msg.thread_id;
  if not found or thread.user_id <> p_user_id or thread.meeting_id is null then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- The day's allowance. Added 2026-12-22. Same word, same errcode and therefore the same plain
  -- sentence on screen as asking a fresh question past the limit.
  if private.chat_questions_left(thread.account_id, p_user_id) <= 0 then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;

  return query select
    thread.id,
    msg.id,
    thread.account_id,
    coalesce(msg.language, 'en'),
    private.chat_questions_left(thread.account_id, p_user_id),
    thread.meeting_id,
    msg.content;
end;
$$;

-- The same hole, in the Ask-across-all-notes half. A thread with no meeting on it is an Ask
-- thread; that is the one line of difference between the two.
create or replace function public.claim_ask_retry(p_message_id uuid, p_user_id uuid)
returns table (thread_id uuid, message_id uuid, account_id uuid, language text, remaining integer, question text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  msg public.chat_messages;
  thread public.chat_threads;
begin
  select * into msg from public.chat_messages cm where cm.id = p_message_id and cm.role = 'user';
  if not found then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  select * into thread from public.chat_threads t where t.id = msg.thread_id;
  if not found or thread.user_id <> p_user_id or thread.meeting_id is not null then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- The day's allowance. Added 2026-12-22, for the reason claim_chat_retry gives.
  if private.chat_questions_left(thread.account_id, p_user_id) <= 0 then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;

  return query select
    thread.id,
    msg.id,
    thread.account_id,
    coalesce(msg.language, 'en'),
    private.chat_questions_left(thread.account_id, p_user_id),
    msg.content;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The mailbox gets a real daily ceiling, read from a table.
-- ---------------------------------------------------------------------------
-- `_shared/sender.ts` has carried this line since recaps were built:
--
--   export const MAILBOX_DAILY_LIMIT = 1_000;
--   // Nothing in the code enforces it; it is written down here so the number is somewhere
--   // when sends start being refused.
--
-- It is the mailbox's real ceiling, shared by recaps, invites, follow-ups and reminders, and
-- nothing counted towards it. Going past it does not cost money -- it costs DELIVERABILITY, which
-- is worse, because a mailbox that Hostinger has throttled stops delivering the emails that
-- matter without saying so.
--
-- It is a whole-service number rather than a per-person one, so it needs a scope the counters
-- did not have and a window that is a day rather than an hour.
alter table public.rate_limits drop constraint if exists rate_limits_scope_check;
alter table public.rate_limits add constraint rate_limits_scope_check
  check (scope in ('person', 'account', 'service'));

alter table public.security_settings
  add column if not exists per_service_per_day int
  check (per_service_per_day is null or per_service_per_day >= 0);

comment on column public.security_settings.per_service_per_day is
  'A ceiling for the whole of Gyan in one day, not for one person or one account. Only the mailbox has one today. Counted in rate_limits under scope = ''service''.';

insert into public.security_settings (kind, per_service_per_day, description)
values ('mailbox_send', 1000,
  'Every email Gyan sends from gyan@gyantechai.com in one day -- recaps, invites, follow-ups and reminders together. This is the MAILBOX''s own ceiling, not a cost cap: going past it gets the mailbox throttled, which silently stops the emails that matter. Lower it if Hostinger ever says a smaller number.')
on conflict (kind) do update set
  per_service_per_day = excluded.per_service_per_day,
  description = excluded.description;

-- Counts one more email against the whole day, and refuses once the mailbox has had enough.
--
-- The scope_id is a fixed, meaningless uuid because the counter table's key wants one and there
-- is no person or account this belongs to. It is written out rather than generated so the row
-- can be found by hand in the dashboard.
create function private.check_mailbox_day_limit(p_how_many int default 1)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rule public.security_settings;
  day_at timestamptz := pg_catalog.date_trunc('day', pg_catalog.now());
  whole_service constant uuid := '00000000-0000-0000-0000-000000000001';
  count_now int;
begin
  select * into rule from public.security_settings where kind = 'mailbox_send';
  if not found or rule.per_service_per_day is null then
    return;
  end if;

  insert into public.rate_limits (scope, scope_id, kind, window_start, used)
  values ('service', whole_service, 'mailbox_send', day_at, greatest(coalesce(p_how_many, 1), 1))
  on conflict (scope, scope_id, kind, window_start)
    do update set used = public.rate_limits.used + greatest(coalesce(p_how_many, 1), 1)
  returning used into count_now;

  if count_now > rule.per_service_per_day then
    raise exception 'mailbox_full' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function private.check_mailbox_day_limit(int) from public, anon, authenticated;
grant   execute on function private.check_mailbox_day_limit(int) to service_role;

-- The public door, for the same reason check_rate_limit needed one: only a public function can be
-- called over the API, and it is the server functions that are about to send.
create function public.check_mailbox_day_limit(p_how_many int default 1)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_mailbox_day_limit(p_how_many);
end;
$$;

revoke execute on function public.check_mailbox_day_limit(int) from public, anon, authenticated;
grant   execute on function public.check_mailbox_day_limit(int) to service_role;

-- How much of today is left, for the sweep to look at before it starts and for the founder to
-- read in the dashboard. Reads only; it counts nothing.
create function public.mailbox_sends_left()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  rule public.security_settings;
  whole_service constant uuid := '00000000-0000-0000-0000-000000000001';
  used int;
begin
  select * into rule from public.security_settings where kind = 'mailbox_send';
  if not found or rule.per_service_per_day is null then
    return 2147483647;
  end if;

  select coalesce(rl.used, 0) into used
  from public.rate_limits rl
  where rl.scope = 'service' and rl.scope_id = whole_service and rl.kind = 'mailbox_send'
    and rl.window_start = pg_catalog.date_trunc('day', pg_catalog.now());

  return greatest(rule.per_service_per_day - coalesce(used, 0), 0);
end;
$$;

revoke execute on function public.mailbox_sends_left() from public, anon, authenticated;
grant   execute on function public.mailbox_sends_left() to service_role;

-- ---------------------------------------------------------------------------
-- 6. THE BIG ONE: the reminder sweep could email everybody twice.
-- ---------------------------------------------------------------------------
-- `reminders_due` decided who to email by one condition and one only:
--
--     where extract(hour from p.local_now)::int = p.reminder_hour
--
-- "Is it their hour?" -- with nothing anywhere asking "and have they already had this one?".
-- Call the sweep twice inside that hour, with {"confirm": true}, and every eligible person is
-- emailed again. Nothing in the function, the server function or the mailbox would notice.
--
-- HOW THAT HAPPENS IN REAL LIFE, which is the part that matters, because this is not a
-- theoretical loop:
--
--   * The founder is being told, in docs/testing/prompt-22.md, to create an HOURLY cron job that
--     calls it with confirm true. A cron job that overlaps, or is created twice, or is run by
--     hand while it is also scheduled, sends everything twice.
--   * The obvious thing to do when a sweep looks like it did not work is to run it again. That
--     is exactly what happened on 22 December, three times, while four separate faults were
--     being found -- and it was harmless only because the sweep was broken and sent nothing.
--   * `security_settings` has carried a `reminder_send` row (20 a person, 200 an account) since
--     the day reminders were built, and NOTHING HAS EVER READ IT. The function that would have
--     read it, `underRateLimit`, is not called by `reminders` at all.
--
-- And the ceiling it runs into is not a bill, it is the mailbox: 1,000 a day shared with recaps,
-- invites and follow-ups, with no counter until section 5 above.
--
-- THE FIX IS HERE, IN SQL, AND NOT IN THE SERVER FUNCTION. A sweep that decides who to email in
-- one place must decide "already had it" in the same place, or the two answers can disagree. It
-- is the shape `claim_recap` has used since prompt 9 for the automatic recap -- "has an automatic
-- one already gone for this note?" -- and the shape is right for the same reason.
--
-- The window, and why it is a number of hours rather than "today":
--
--   * due_soon is a daily email that only ever goes out in the person's own chosen hour, so
--     "has one gone in the last 20 hours?" blocks every repeat inside that hour and still allows
--     tomorrow's at the same hour. 20 is comfortably under 24 and comfortably over 1.
--   * weekly is a Monday email, so 6 days blocks a repeat and allows next week.
--   * A FAILED send does not block anything. If the mail server refused it, the person has not
--     been told, and the next sweep should try again. Only `result = 'sent'` counts.
--
-- It reads p_now rather than now() so a test can drive the clock, like everything else here.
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
  already interval;
  log_kind text;
begin
  if p_kind not in ('due_soon', 'weekly') then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  select * into rules from public.reminder_rules limit 1;
  cap := coalesce(rules.max_items_per_email, 20);

  -- Added 2026-12-22. See the note above this function for why each number is what it is.
  already := case p_kind when 'weekly' then interval '6 days' else interval '20 hours' end;
  log_kind := 'reminder_' || p_kind;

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
      -- `::text` IS A FIX, and it is worth the three lines of explanation.
      --
      -- Supabase declares auth.users.email as varchar(255). This function promises
      -- `returns table (email text)`. Postgres does not quietly widen one to the other inside
      -- RETURN QUERY -- it refuses the whole function with "structure of query does not match
      -- function result type", which is what the founder saw on 22 December.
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
      -- AND HAVE THEY ALREADY HAD THIS ONE. The condition that was missing. Added 2026-12-22.
      and not exists (
        select 1 from public.email_log e
        where e.recipient_user_id = p.id
          and e.kind = log_kind
          and e.result = 'sent'
          and e.created_at > p_now - already
      )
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

-- The log has to be able to tell the two reminders apart, or the check above cannot work: a
-- Monday digest and that Monday's due-soon email would each block the other.
--
-- `email_log.kind` is free text, so this is not a schema change -- the same thing prompt 21 found
-- when follow-ups needed their own word. It is a NEW function with a seventh argument rather than
-- a default added to the old one, because Postgres would then have two candidates for a six-
-- argument call and refuse it as ambiguous. The six-argument version is dropped in the same
-- breath so there is exactly one door, and `reminders` is redeployed with this file.
drop function if exists public.log_reminder_email(uuid, uuid, text, text, text, text);

create function public.log_reminder_email(
  p_account_id uuid,
  p_user_id uuid,
  p_email text,
  p_language text,
  p_kind text,
  p_result text,
  p_error text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.email_log
    (account_id, meeting_id, kind, recipient_user_id, recipient_email, language,
     translated, result, error_message, sent_by, auto)
  -- `meeting_id` is null and `auto` is true on purpose: a reminder is about several notes at
  -- once and nobody pressed anything, which is exactly what those two columns are for.
  --
  -- The kind is pinned to one of two words here rather than trusted from the caller. If it were
  -- taken as given, a typo in the server function would write a word the de-duplication above
  -- does not look for -- and the only symptom would be everybody being emailed twice, which is
  -- the exact fault this is here to stop.
  values (p_account_id, null,
          case when p_kind = 'weekly' then 'reminder_weekly' else 'reminder_due_soon' end,
          p_user_id, p_email, p_language,
          false, p_result, p_error, null, true);
end;
$$;

revoke execute on function public.log_reminder_email(uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated;
grant   execute on function public.log_reminder_email(uuid, uuid, text, text, text, text, text)
  to service_role;

-- Any reminder written down before today carried the undifferentiated word 'reminder'. There are
-- none on the founder's project -- the sweep has never successfully sent one -- but a test
-- project may have rows, and leaving them as 'reminder' would mean the de-duplication above
-- cannot see them. They are read as due-soon, which is the only kind that was ever attempted.
update public.email_log set kind = 'reminder_due_soon' where kind = 'reminder';

-- ---------------------------------------------------------------------------
-- 7. Joining a recording gets its own allowance, instead of eating transcription's.
-- ---------------------------------------------------------------------------
-- `join-recording` counted every call against `transcribe`, which is 30 a person an hour. A long
-- recording calls it up to 24 times -- once per block of five-second pieces it glues together --
-- so ONE two-hour meeting could eat eighty per cent of that person's transcription allowance
-- before a single second of audio had been sent anywhere, and the next thing they did would be
-- refused with "Gyan is catching up".
--
-- Joining costs nothing. It reads pieces out of Gyan's own bucket and writes one file back. The
-- paid step is the transcription at the end, and the `transcribe` function counts that itself --
-- so the old arrangement charged a paid allowance for free work, up to twenty-four times over.
--
-- The numbers are generous on purpose: this is here to stop a loop, not to get in the way of a
-- three-hour meeting. 150 a person is six full-length recordings an hour.
insert into public.security_settings (kind, per_person_per_hour, per_account_per_hour, description)
values ('join_recording', 150, 600,
  'Gluing the pieces of a browser or phone recording into one file. COSTS NOTHING -- it reads from Gyan''s own bucket and writes back to it. A long recording needs up to 24 of these, so the numbers are high: this is here to stop a loop, not to get in the way of a long meeting. The paid step is the transcription afterwards, which `transcribe` counts on its own.')
on conflict (kind) do nothing;

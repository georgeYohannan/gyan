-- Prompt 22: posting a summary into a Slack or Teams channel, and turning action items from
-- words in one note into work you can see, assign and be reminded about.
--
-- READ THIS FIRST, because two things here are unlike anything else in Gyan.
--
-- 1. THIS IS THE FIRST TABLE ROW IN GYAN THAT HOLDS AN ENCRYPTED SECRET. Every other vendor
--    credential is a server secret: Deepgram's key, Anthropic's, the mailbox password. The
--    calendar went further and keeps NO token at all -- it hands the refresh token to the bot
--    service and forgets it, so there is nothing on the account to leak. A Slack webhook has
--    nobody to hand it to: it is a long-lived credential that must come back out again every
--    time a note is posted. So `integrations.settings` holds it as ciphertext, and the key that
--    decrypts it lives in Supabase's function secrets and NEVER in this database. A dump of
--    this database on its own decrypts nothing. The first migration's own comment asked for
--    exactly this: "Slack, Teams, and email settings. Any token kept here must be encrypted."
--
-- 2. ACTION ITEMS GAIN HAND-EDITED COLUMNS, WHICH MAKES `finish_summary` DANGEROUS. It deletes
--    every action item and re-inserts the AI's answer, which until today only ever cost you the
--    ticks. From now on it would throw away owners and due dates somebody typed -- and "Write it
--    as another kind of meeting" is a one-tap button on every note. Section 2 fixes that.
--
-- The two spoken fields are NOT touched. `owner_name` stays as what somebody actually said
-- ("Priya"), `due_text` stays as what was actually said ("by Friday"), and the new columns sit
-- beside them. That is the same rule as speaker names (prompt 21): the transcript is never
-- rewritten, the name is drawn over it. A rename is then free and undoable, and the note and
-- the recording can never end up disagreeing about what was said.

-- ---------------------------------------------------------------------------
-- 1. Action items gain a real person and a real date.
--
-- `owner_name` is a NAME. A reminder email needs an ADDRESS, which means a row in profiles, so
-- `owner_user_id` is the one Gyan reminds and `owner_name` is the one it shows beside it when
-- nobody has been picked. Likewise `due_text` is "by Friday" and cannot be compared to today;
-- `due_date` can.
--
-- `edited_at` is the flag section 2 reads. It means "a person touched this", which is the only
-- thing that distinguishes work worth keeping from the AI's own guess.
-- ---------------------------------------------------------------------------
alter table public.action_items
  add column if not exists owner_user_id uuid references public.profiles (id) on delete set null,
  add column if not exists due_date      date,
  add column if not exists done_at       timestamptz,
  add column if not exists done_by       uuid references public.profiles (id) on delete set null,
  add column if not exists edited_at      timestamptz;

-- Partial, because the hub and the nightly sweep only ever ask about what is still open, and an
-- account that has been using Gyan for a year has far more done rows than open ones.
create index if not exists action_items_due_open_idx
  on public.action_items (due_date) where not done;
create index if not exists action_items_owner_open_idx
  on public.action_items (owner_user_id) where not done;

-- NO `account_id` COLUMN, deliberately. The hub and the sweep join `meetings`, which already has
-- `meetings_account_id_created_at_idx`. A denormalised copy would be a second answer to "whose
-- is this" that nothing keeps honest.

-- ---------------------------------------------------------------------------
-- 2. A re-summarize keeps what a person typed.
--
-- Same signature, so `create or replace` rather than a drop. Every existing guard is unchanged:
-- the status check, the second `if not found` after the update that is the real defence against
-- two runs finishing at once, the person's own title beating the AI's, and counted_at under the
-- identical condition so that re-running under a different template still costs no meeting.
--
-- What is added is the snapshot. Before the delete, every row a person has touched (`edited_at`
-- set) or ticked is remembered; after the insert, those values are put back on rows whose `text`
-- MATCHES EXACTLY.
--
-- MATCHING ON THE WORDS IS THE HONEST LIMIT AND IT HAS TO BE SAID OUT LOUD: an action item has
-- no stable identity across two separate readings of a transcript. The AI may word the same
-- promise differently under a sales-call template than under a general one, and when it does,
-- that row is a new row and its owner and due date are gone. Matching more loosely -- on a
-- prefix, or on similarity -- would quietly attach somebody's due date to a different promise,
-- which is worse than losing it. The help text says so rather than leaving people to find out.
-- ---------------------------------------------------------------------------
create or replace function public.finish_summary(
  p_meeting_id uuid,
  p_language text,
  p_title text,
  p_overview text,
  p_template_id uuid,
  p_sections jsonb,
  p_action_items jsonb,
  p_tokens numeric,
  p_cost numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  the_sections jsonb := coalesce(p_sections, '[]'::jsonb);
  kept jsonb;
begin
  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found or note.status <> 'summarizing' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  if p_template_id is not null and not exists (
    select 1 from public.summary_templates t
    where t.id = p_template_id
      and (t.account_id is null or t.account_id = note.account_id)
  ) then
    raise exception 'bad_template' using errcode = 'P0001';
  end if;

  -- Not even the server may store a heading with a newline in it.
  if jsonb_array_length(the_sections) > 0
     and not private.valid_template_sections(
           (select jsonb_agg(jsonb_build_object(
                     'key', e.value ->> 'key',
                     'heading', e.value ->> 'heading',
                     'guidance', ''))
            from jsonb_array_elements(the_sections) as e(value))
         ) then
    raise exception 'bad_sections' using errcode = 'P0001';
  end if;

  update public.meetings m
  set status = 'ready',
      error_message = null,
      summary_started_at = null,
      -- Only fill in the AI's title when the person did not give the note one.
      title = coalesce(nullif(btrim(coalesce(m.title, '')), ''), nullif(btrim(coalesce(p_title, '')), '')),
      counted_at = case
        when note.counted_at is null and note.source <> 'text' then now()
        else note.counted_at
      end
  where m.id = p_meeting_id and m.status = 'summarizing';
  if not found then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  delete from public.summaries s where s.meeting_id = p_meeting_id;
  insert into public.summaries
    (meeting_id, language, template_id, sections, overview, key_points, decisions, open_questions)
  values (
    p_meeting_id, p_language, p_template_id, the_sections, p_overview,
    coalesce((select e.value -> 'items' from jsonb_array_elements(the_sections) as e(value)
              where e.value ->> 'key' = 'key_points'), '[]'::jsonb),
    coalesce((select e.value -> 'items' from jsonb_array_elements(the_sections) as e(value)
              where e.value ->> 'key' = 'decisions'), '[]'::jsonb),
    coalesce((select e.value -> 'items' from jsonb_array_elements(the_sections) as e(value)
              where e.value ->> 'key' = 'open_questions'), '[]'::jsonb)
  );

  -- Remember the human half before throwing the rows away. Keyed by the words, because that is
  -- the only thing two readings of one transcript have in common. `distinct on` guards the case
  -- of a transcript that really does contain the same sentence twice: the first wins, rather
  -- than the insert below failing on an ambiguous match.
  select coalesce(jsonb_object_agg(k.text, to_jsonb(k) - 'text'), '{}'::jsonb)
  into kept
  from (
    select distinct on (a.text)
           a.text, a.owner_user_id, a.due_date, a.done, a.done_at, a.done_by, a.edited_at
    from public.action_items a
    where a.meeting_id = p_meeting_id
      and (a.edited_at is not null or a.done)
    order by a.text, a.edited_at desc nulls last
  ) k;

  delete from public.action_items a where a.meeting_id = p_meeting_id;
  insert into public.action_items
    (meeting_id, text, owner_name, due_text, start_ms,
     owner_user_id, due_date, done, done_at, done_by, edited_at)
  select
    p_meeting_id, x.text, x.owner, x.due, x.start_ms,
    ((kept -> x.text) ->> 'owner_user_id')::uuid,
    ((kept -> x.text) ->> 'due_date')::date,
    coalesce(((kept -> x.text) ->> 'done')::boolean, false),
    ((kept -> x.text) ->> 'done_at')::timestamptz,
    ((kept -> x.text) ->> 'done_by')::uuid,
    ((kept -> x.text) ->> 'edited_at')::timestamptz
  from jsonb_to_recordset(coalesce(p_action_items, '[]'::jsonb))
    as x(text text, owner text, due text, start_ms integer);

  -- Count the meeting only the first time, and never for pasted text.
  if note.counted_at is null and note.source <> 'text' then
    insert into public.usage (account_id, month, meetings_used)
    values (note.account_id, date_trunc('month', now() at time zone 'utc')::date, 1)
    on conflict (account_id, month) do update set meetings_used = public.usage.meetings_used + 1;
  end if;

  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (note.account_id, p_meeting_id, 'summary', 'anthropic', p_tokens, p_cost);
end;
$$;

revoke execute on function public.finish_summary(uuid, text, text, text, uuid, jsonb, jsonb, numeric, numeric) from public, anon, authenticated;
grant   execute on function public.finish_summary(uuid, text, text, text, uuid, jsonb, jsonb, numeric, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- 3. When reminders go out, and how many -- as settings, not as code.
--
-- The same shape and the same reasoning as `security_settings` (prompt 11): everybody signed in
-- may read it, NOBODY may write it from the app, and it is changed by hand in the Supabase
-- dashboard. A number written into code is a number nobody can change without a release, and
-- `_shared/guard.ts` says so about rate limits in as many words.
--
-- One row, enforced by the `only_row` primary key, because these are settings for the whole of
-- Gyan rather than per account. Per-person choice lives on `profiles` (section 7); this table is
-- the envelope those choices sit inside.
-- ---------------------------------------------------------------------------
create table public.reminder_rules (
  only_row boolean primary key default true check (only_row),
  -- How many days ahead counts as "due soon". The hub's Due soon pill and the reminder email
  -- read the SAME number, so the screen cannot promise something the email does not do.
  due_soon_days int not null default 2 check (due_soon_days between 0 and 30),
  -- 1 = Monday, matching ISO day-of-week, which is what `extract(isodow ...)` returns.
  digest_weekday int not null default 1 check (digest_weekday between 1 and 7),
  -- An email naming fifty to-dos is not a reminder, it is a wall. The rest are counted instead.
  max_items_per_email int not null default 20 check (max_items_per_email between 1 and 100),
  -- Nothing is sent to anybody before this hour or after it, in THEIR zone, whatever hour they
  -- picked. A reminder that wakes somebody up is worse than no reminder.
  quiet_before_hour int not null default 6 check (quiet_before_hour between 0 and 23),
  quiet_after_hour  int not null default 21 check (quiet_after_hour between 0 and 23),
  updated_at timestamptz not null default now()
);

insert into public.reminder_rules (only_row) values (true) on conflict (only_row) do nothing;

alter table public.reminder_rules enable row level security;
revoke all on public.reminder_rules from public, anon, authenticated;
grant select on public.reminder_rules to authenticated;
create policy "Anybody signed in may read the reminder rules" on public.reminder_rules
  for select to authenticated using (true);
-- No insert, update or delete policy and no grant, on purpose. There is nothing secret in a
-- rule, and nothing in the app that should be able to change one.

-- ---------------------------------------------------------------------------
-- 4. The action item hub: reading every to-do across every note.
--
-- One read, paged the way Home is paged (prompt 12 measured it: asking for everything at once
-- was the slow screen, and 30 is the ceiling). It joins `meetings` for the title and for whose
-- account this is, so the row rules decide what comes back rather than a filter in the app.
--
-- `p_scope` is the quick pills: 'open', 'mine', 'soon', 'overdue', 'done'. It is one word rather
-- than four booleans because the pills answer ONE question -- which of my work am I looking at --
-- and two answers to one question is a filter nobody can read back. That is the same reasoning
-- `src/components/notes/filter-bar.tsx` gives for the pills on Home.
--
-- "Due soon" means within `reminder_rules.due_soon_days`, the same number the reminder email
-- uses, so the hub and the email can never disagree about what soon means.
-- ---------------------------------------------------------------------------
create function public.list_action_items(
  p_scope text default 'open',
  p_owner uuid default null,
  p_unassigned boolean default false,
  p_from date default null,
  p_to date default null,
  p_limit int default 30,
  p_offset int default 0
)
returns table (
  id uuid,
  meeting_id uuid,
  note_title text,
  item_text text,
  owner_user_id uuid,
  owner_display_name text,
  owner_name text,
  due_date date,
  due_text text,
  start_ms integer,
  done boolean,
  edited boolean,
  total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  soon_days int := coalesce((select r.due_soon_days from public.reminder_rules r), 2);
  today date := (now() at time zone 'utc')::date;
  take int := least(greatest(coalesce(p_limit, 30), 1), 30);
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if p_scope is not null and p_scope not in ('open', 'mine', 'soon', 'overdue', 'done', 'all') then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  return query
  with mine as (
    select a.*, m.title as note_title, m.account_id
    from public.action_items a
    join public.meetings m on m.id = a.meeting_id
    join public.account_members am on am.account_id = m.account_id
    where am.user_id = me
  ),
  picked as (
    select * from mine x
    where
      case coalesce(p_scope, 'open')
        when 'open'    then not x.done
        when 'done'    then x.done
        when 'mine'    then not x.done and x.owner_user_id = me
        when 'soon'    then not x.done and x.due_date is not null
                              and x.due_date between today and today + soon_days
        when 'overdue' then not x.done and x.due_date is not null and x.due_date < today
        else true
      end
      and (p_owner is null or x.owner_user_id = p_owner)
      and (not coalesce(p_unassigned, false) or x.owner_user_id is null)
      and (p_from is null or (x.due_date is not null and x.due_date >= p_from))
      and (p_to   is null or (x.due_date is not null and x.due_date <= p_to))
  )
  select
    p.id, p.meeting_id, p.note_title, p.text,
    p.owner_user_id, pr.display_name, p.owner_name,
    p.due_date, p.due_text, p.start_ms, p.done,
    p.edited_at is not null,
    (select count(*) from picked)
  from picked p
  left join public.profiles pr on pr.id = p.owner_user_id
  -- Overdue first, then soonest; an item with no date sits after every item with one, because a
  -- date is a promise to somebody and no date is not.
  order by p.done, p.due_date asc nulls last, p.start_ms asc nulls last, p.id
  limit take offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.list_action_items(text, uuid, boolean, date, date, int, int) from public, anon;
grant   execute on function public.list_action_items(text, uuid, boolean, date, date, int, int) to authenticated;

-- The three numbers the card at the top of Home shows. Its own function rather than a count from
-- the list above, because Home must not fetch thirty rows to print "7 things to do".
create function public.count_action_items()
returns table (open_count int, overdue_count int, mine_count int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'utc')::date;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  return query
  select
    count(*) filter (where not a.done)::int,
    count(*) filter (where not a.done and a.due_date is not null and a.due_date < today)::int,
    count(*) filter (where not a.done and a.owner_user_id = me)::int
  from public.action_items a
  join public.meetings m on m.id = a.meeting_id
  join public.account_members am on am.account_id = m.account_id and am.user_id = me;
end;
$$;

revoke execute on function public.count_action_items() from public, anon;
grant   execute on function public.count_action_items() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Ticking, and editing the owner and the date.
--
-- TICKING MOVES OUT OF A COLUMN GRANT AND INTO A FUNCTION. Since prompt 6 the app has had
-- `grant update (done) on public.action_items`, which was right while `done` was the only thing
-- a person could change. It cannot stay: `done`, `done_at` and `done_by` have to move together,
-- and a column grant cannot make three columns agree. The grant is revoked at the end of this
-- section, so there is exactly one way to tick something off.
--
-- The owner must be SOMEBODY ON THIS ACCOUNT, and that is checked here rather than on screen.
-- The screen only ever offers people from the account, but a screen is a suggestion; this is
-- the rule. Without it, anybody could point a to-do at any user id in Gyan and -- once reminders
-- are on -- make Gyan email a stranger about a meeting they were never in.
-- ---------------------------------------------------------------------------
create function public.tick_action_item(p_id uuid, p_done boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  wanted boolean := coalesce(p_done, false);
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  update public.action_items a
  set done = wanted,
      done_at = case when wanted then now() else null end,
      done_by = case when wanted then me else null end
  where a.id = p_id
    and (select private.can_read_meeting(a.meeting_id));
  if not found then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  return wanted;
end;
$$;

revoke execute on function public.tick_action_item(uuid, boolean) from public, anon;
grant   execute on function public.tick_action_item(uuid, boolean) to authenticated;

create function public.set_action_item(
  p_id uuid,
  p_owner_user_id uuid default null,
  p_due_date date default null,
  p_clear_owner boolean default false,
  p_clear_due boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  item_account uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select m.account_id into item_account
  from public.action_items a
  join public.meetings m on m.id = a.meeting_id
  where a.id = p_id and (select private.can_read_meeting(a.meeting_id));
  if item_account is null then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- An owner Gyan could not reach is not an owner. Checked in SQL, not on the screen.
  if p_owner_user_id is not null and not exists (
    select 1 from public.account_members am
    where am.account_id = item_account and am.user_id = p_owner_user_id
  ) then
    raise exception 'not_on_this_account' using errcode = 'P0001';
  end if;

  -- An absent argument means LEAVE IT ALONE; clearing is asked for out loud. Without the two
  -- clear flags there would be no way to say "nobody" at all, because null already means
  -- "unchanged" -- the same shape save_account_privacy uses for its three settings.
  update public.action_items a
  set owner_user_id = case
        when coalesce(p_clear_owner, false) then null
        when p_owner_user_id is not null then p_owner_user_id
        else a.owner_user_id
      end,
      due_date = case
        when coalesce(p_clear_due, false) then null
        when p_due_date is not null then p_due_date
        else a.due_date
      end,
      edited_at = now()
  where a.id = p_id;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, detail)
  values (item_account, me, 'action_item_change', 'action_item', p_id,
          jsonb_build_object(
            'owner_set', p_owner_user_id is not null,
            'owner_cleared', coalesce(p_clear_owner, false),
            'due_set', p_due_date is not null,
            'due_cleared', coalesce(p_clear_due, false)));
end;
$$;

revoke execute on function public.set_action_item(uuid, uuid, date, boolean, boolean) from public, anon;
grant   execute on function public.set_action_item(uuid, uuid, date, boolean, boolean) to authenticated;

-- The old door closes. One way in, so three columns cannot disagree.
revoke update (done) on public.action_items from authenticated;
drop policy if exists "Tick action items of own meetings" on public.action_items;

-- ---------------------------------------------------------------------------
-- 6. Slack and Teams connections, on the integrations table that has been waiting for them.
--
-- `integrations` already holds `recap_email`, `meeting_bot` and `sharing`, keyed uniquely by
-- (account_id, kind). Two more kinds join them: 'slack' and 'teams'. The table is already
-- owner-only to read, and the app's direct write was already revoked in the security baseline --
-- with a comment naming this exact day: "the one table the notes say will hold Slack and Teams
-- tokens one day... So the direct door closes."
--
-- WHAT A ROW HOLDS:
--   { "where": "#general", "webhook_cipher": "<base64>", "webhook_iv": "<base64>",
--     "connected_at": "...", "connected_by": "<uuid>", "auto_post": false }
--
-- `webhook_cipher` is AES-256-GCM, encrypted in the server function. The key is a Supabase
-- function secret and is NOT in this database, so a dump of this table decrypts to nothing.
--
-- THE CIPHER NEVER COMES BACK OUT THROUGH THE APP'S DOOR. `get_channel_settings` is built from
-- named fields rather than by handing back `settings`, because handing back a blob is how a
-- secret escapes the day somebody adds a field. Only `private.channel_webhook`, which is
-- service_role alone, can see it.
-- ---------------------------------------------------------------------------
create function private.channel_kind_ok(p_kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_kind in ('slack', 'teams'); $$;

-- Read the connections. ANY MEMBER may, so one screen draws both the owner's version and the
-- member's read-only one -- the same shape get_sharing_settings and get_meeting_bot_settings use.
create function public.get_channel_settings()
returns table (
  account_id uuid,
  is_owner boolean,
  kind text,
  connected boolean,
  posting_to text,
  auto_post boolean,
  connected_at timestamptz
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

  -- One row per kind ALWAYS, connected or not, so the screen draws both panels from one answer
  -- and never has to guess that a missing row means "not connected".
  return query
  select
    my_account,
    my_role = 'owner',
    k.kind,
    i.id is not null,
    i.settings ->> 'where',
    coalesce((i.settings ->> 'auto_post')::boolean, false),
    (i.settings ->> 'connected_at')::timestamptz
  from (values ('slack'), ('teams')) as k(kind)
  left join public.integrations i
    on i.account_id = my_account and i.kind = k.kind
  order by k.kind;
end;
$$;

revoke execute on function public.get_channel_settings() from public, anon;
grant   execute on function public.get_channel_settings() to authenticated;

-- Store a connection. SERVICE ROLE ONLY, because only the server ever holds a cipher: the app
-- has no key and must never be handed one. For Slack the server gets the webhook from Slack's
-- own install flow; for Teams the person pastes an address and the server encrypts it.
create function public.save_channel_connection(
  p_account_id uuid,
  p_user_id uuid,
  p_kind text,
  p_where text,
  p_cipher text,
  p_iv text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.channel_kind_ok(p_kind) then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_cipher), '') = '' or coalesce(btrim(p_iv), '') = '' then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.account_members am
    where am.account_id = p_account_id and am.user_id = p_user_id and am.role = 'owner'
  ) then
    raise exception 'not_owner' using errcode = 'P0001';
  end if;

  insert into public.integrations (account_id, kind, settings)
  values (p_account_id, p_kind, jsonb_build_object(
    'where', p_where,
    'webhook_cipher', p_cipher,
    'webhook_iv', p_iv,
    'connected_at', now(),
    'connected_by', p_user_id,
    -- RECONNECTING NEVER TURNS AUTOMATIC POSTING ON. Keeping the old value would be friendlier
    -- and wrong: somebody who disconnects and reconnects is making a fresh choice, and the
    -- choice that posts a meeting summary into a room full of people starts at no.
    'auto_post', false))
  on conflict (account_id, kind) do update set settings = excluded.settings;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, detail)
  values (p_account_id, p_user_id, 'channel_connect', 'integration',
          -- WHICH SERVICE, NOT WHICH CHANNEL. The audit log holds no meeting words and no
          -- contact details, and the name of a private channel is close enough to both.
          jsonb_build_object('service', p_kind));
end;
$$;

revoke execute on function public.save_channel_connection(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant   execute on function public.save_channel_connection(uuid, uuid, text, text, text, text) to service_role;

-- The automatic-post switch. OWNER ONLY: it is the one setting that posts into a room full of
-- people without anybody pressing anything, so it is not a member's to flip.
create function public.set_channel_auto_post(p_kind text, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_account uuid;
  wanted boolean := coalesce(p_on, false);
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if not private.channel_kind_ok(p_kind) then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  select am.account_id into my_account
  from public.account_members am
  where am.user_id = me and am.role = 'owner'
  limit 1;
  if my_account is null then
    raise exception 'not_owner' using errcode = 'P0001';
  end if;

  update public.integrations i
  set settings = i.settings || jsonb_build_object('auto_post', wanted)
  where i.account_id = my_account and i.kind = p_kind;
  if not found then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, detail)
  values (my_account, me, 'settings_change', 'integration',
          jsonb_build_object('setting', 'auto_post', 'service', p_kind, 'value', wanted));

  return wanted;
end;
$$;

revoke execute on function public.set_channel_auto_post(text, boolean) from public, anon;
grant   execute on function public.set_channel_auto_post(text, boolean) to authenticated;

-- Disconnecting. OWNER ONLY, and it really deletes the row -- so the cipher goes with it rather
-- than sitting in the database marked inactive, which is the shape that leaks years later.
create function public.disconnect_channel(p_kind text)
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
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if not private.channel_kind_ok(p_kind) then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  select am.account_id into my_account
  from public.account_members am
  where am.user_id = me and am.role = 'owner'
  limit 1;
  if my_account is null then
    raise exception 'not_owner' using errcode = 'P0001';
  end if;

  delete from public.integrations i
  where i.account_id = my_account and i.kind = p_kind;
  if not found then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, detail)
  values (my_account, me, 'channel_disconnect', 'integration',
          jsonb_build_object('service', p_kind));
end;
$$;

revoke execute on function public.disconnect_channel(text) from public, anon;
grant   execute on function public.disconnect_channel(text) to authenticated;

-- The only way to the cipher, and nothing the app can call.
create function private.channel_webhook(p_account_id uuid, p_kind text)
returns table (cipher text, iv text, posting_to text, auto_post boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select i.settings ->> 'webhook_cipher',
         i.settings ->> 'webhook_iv',
         i.settings ->> 'where',
         coalesce((i.settings ->> 'auto_post')::boolean, false)
  from public.integrations i
  where i.account_id = p_account_id and i.kind = p_kind;
$$;

revoke execute on function private.channel_webhook(uuid, text) from public, anon, authenticated;
grant   execute on function private.channel_webhook(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. claim_channel_post: the one gate a post has to pass through. SERVER ONLY.
--
-- The same shape as claim_recap, and for the same reason: everything that has to be true before
-- a note leaves Gyan is checked in ONE place, in SQL, rather than spread across a screen and a
-- function. The person is on the account, the note is finished, the channel is connected -- and
-- for an automatic post, the owner really did turn automatic posting on.
--
-- IT ALSO ANSWERS WITH `summaries_allowed`, read from account_privacy, which is the privacy
-- setting from prompt 11. When it is off, the caller must post the title, the date and a link
-- and NOTHING THAT WAS SAID. Returning it from here rather than letting the function look it up
-- separately means a post can never be built without the answer in hand.
-- ---------------------------------------------------------------------------
create function public.claim_channel_post(
  p_meeting_id uuid,
  p_user_id uuid,
  p_kind text,
  p_auto boolean
)
returns table (
  account_id uuid,
  note_title text,
  note_date timestamptz,
  duration_seconds integer,
  summary_language text,
  overview text,
  sections jsonb,
  action_items jsonb,
  posting_to text,
  webhook_cipher text,
  webhook_iv text,
  summaries_allowed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  the_summary public.summaries;
  items jsonb;
  channel record;
  allowed boolean;
begin
  if not private.channel_kind_ok(p_kind) then
    raise exception 'bad_request' using errcode = 'P0001';
  end if;

  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- A person asking has to be on the account. The automatic post has no person behind it.
  if not p_auto then
    if p_user_id is null
       or not exists (
         select 1 from public.account_members am
         where am.account_id = note.account_id and am.user_id = p_user_id
       ) then
      raise exception 'not_allowed' using errcode = 'P0001';
    end if;
  end if;

  if note.status <> 'ready' then
    raise exception 'not_ready' using errcode = 'P0001';
  end if;

  select * into the_summary from public.summaries s where s.meeting_id = p_meeting_id;
  if not found then
    raise exception 'no_summary' using errcode = 'P0001';
  end if;

  select * into channel from private.channel_webhook(note.account_id, p_kind);
  if channel.cipher is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;

  -- THE SWITCH THAT MAKES AN AUTOMATIC POST LEGAL, checked here and not in the function that
  -- calls this. An automatic post is the only way a note leaves Gyan with nobody pressing
  -- anything, so the thing that permits it is a database fact.
  if p_auto and not channel.auto_post then
    raise exception 'auto_post_off' using errcode = 'P0001';
  end if;

  select coalesce(p.email_summaries, true) into allowed
  from public.account_privacy p where p.account_id = note.account_id;
  allowed := coalesce(allowed, true);

  -- The same order as claim_recap, for the same reason: a translated to-do is lined up against
  -- its original by position, so two readers disagreeing about order misattributes a promise.
  select coalesce(jsonb_agg(jsonb_build_object(
           'text', a.text,
           'owner', coalesce(nullif(btrim(coalesce(pr.display_name, '')), ''), a.owner_name),
           'due', a.due_text,
           'due_date', a.due_date)
         order by a.start_ms nulls last, a.id), '[]'::jsonb)
  into items
  from public.action_items a
  left join public.profiles pr on pr.id = a.owner_user_id
  where a.meeting_id = p_meeting_id and not a.done;

  return query
  select note.account_id,
         note.title,
         note.created_at,
         note.duration_seconds,
         the_summary.language,
         the_summary.overview,
         private.summary_sections(the_summary),
         items,
         channel.posting_to,
         channel.cipher,
         channel.iv,
         allowed;
end;
$$;

revoke execute on function public.claim_channel_post(uuid, uuid, text, boolean) from public, anon, authenticated;
grant   execute on function public.claim_channel_post(uuid, uuid, text, boolean) to service_role;

-- Writing down that a post really happened. SERVER ONLY, like record_audit itself.
create function public.log_channel_post(
  p_account_id uuid,
  p_user_id uuid,
  p_meeting_id uuid,
  p_kind text,
  p_auto boolean,
  p_held_back boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log
    (account_id, actor_user_id, action, target_type, target_id, meeting_id, detail)
  values (p_account_id, p_user_id, 'channel_post', 'integration', null, p_meeting_id,
          -- No channel name and no note title: an audit row says WHAT happened, never what was
          -- in it. `held_back` records that the privacy setting shortened this post, which is
          -- the one thing somebody reading the log later will want to know.
          jsonb_build_object('service', p_kind, 'auto', coalesce(p_auto, false),
                             'held_back', coalesce(p_held_back, false)));
end;
$$;

revoke execute on function public.log_channel_post(uuid, uuid, uuid, text, boolean, boolean) from public, anon, authenticated;
grant   execute on function public.log_channel_post(uuid, uuid, uuid, text, boolean, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 8. Reminders are each person's own choice.
--
-- Columns on `profiles`, beside `preferred_language` and `default_template_id`, which is the
-- shape prompt 21 settled on for exactly this: a salesperson and a recruiter sharing one account
-- each get their own. Everything else about channels on this page is owner-only and
-- per-workspace; reminders are the opposite and the table they live on says so.
--
-- OFF BY DEFAULT, like the meeting bot and like automatic recaps. Gyan does not start emailing
-- somebody because a feature shipped.
--
-- A SEPARATE `grant` STATEMENT, not an edit of the original. `__tests__/migrations-test.ts`
-- asserts the first grant on profiles by exact substring and refuses any grant naming the admin
-- flag, so folding these four columns into that line would fail the build -- correctly.
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists reminder_due_soon boolean not null default false,
  add column if not exists reminder_weekly   boolean not null default false,
  add column if not exists reminder_hour     int not null default 8 check (reminder_hour between 0 and 23),
  add column if not exists reminder_zone     text not null default 'UTC';

grant update (reminder_due_soon, reminder_weekly, reminder_hour, reminder_zone)
  on public.profiles to authenticated;

-- No audit row for a person changing their own reminders, and that is deliberate rather than an
-- omission: `preferred_language` and `default_template_id` are written the same way and audited
-- the same amount. The audit log records what happens to an ACCOUNT. Unsubscribing is different
-- and is audited below, because it happens with nobody signed in.

-- Turning them off from a link in an email. SERVER ONLY -- the function behind the link is the
-- only caller, and it has checked a signed token before it gets here.
--
-- IT CAN ONLY EVER TURN THINGS OFF. There is no `p_on`. A token that leaked could cost somebody
-- their reminders and could never be used to start emailing anybody, which is the whole reason
-- the link needs no login.
create function public.turn_off_reminders(p_user_id uuid)
returns table (display_name text, account_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  who public.profiles;
  their_account uuid;
begin
  update public.profiles p
  set reminder_due_soon = false, reminder_weekly = false
  where p.id = p_user_id
  returning * into who;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  select am.account_id into their_account
  from public.account_members am where am.user_id = p_user_id
  order by (am.role = 'owner') desc limit 1;

  if their_account is not null then
    insert into public.audit_log (account_id, actor_user_id, action, target_type, detail)
    values (their_account, p_user_id, 'reminder_unsubscribe', 'profile',
            jsonb_build_object('via', 'email_link'));
  end if;

  return query select who.display_name, their_account;
end;
$$;

revoke execute on function public.turn_off_reminders(uuid) from public, anon, authenticated;
grant   execute on function public.turn_off_reminders(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 9. What the nightly sweep reads.
--
-- One function, so the decision of WHO gets an email and WHICH to-dos go in it is made in SQL
-- once, rather than by a server function filtering a larger answer -- which is the shape that
-- accidentally emails somebody about an account they left.
--
-- `p_kind` is 'due_soon' or 'weekly'. The hour and the zone are the person's own; the quiet
-- hours are Gyan's. A person who picks an hour inside somebody's quiet window simply does not
-- get that email, rather than getting it at a different hour than they chose -- a reminder that
-- arrives at an hour you did not pick is a reminder you stop trusting.
-- ---------------------------------------------------------------------------
create function public.reminders_due(p_kind text, p_now timestamptz default now())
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
      pr.id, u.email, pr.display_name,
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

revoke execute on function public.reminders_due(text, timestamptz) from public, anon, authenticated;
grant   execute on function public.reminders_due(text, timestamptz) to service_role;

-- A fourth sibling of log_email, for the same reason the other three exist: `log_email`
-- hardcodes kind = 'recap' (20261119100000_recap_email.sql:244), so an invite needed
-- log_invite_email and a follow-up needed log_follow_up_email. A reminder needs this.
create function public.log_reminder_email(
  p_account_id uuid,
  p_user_id uuid,
  p_email text,
  p_language text,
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
  values (p_account_id, null, 'reminder', p_user_id, p_email, p_language,
          false, p_result, p_error, null, true);
end;
$$;

revoke execute on function public.log_reminder_email(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant   execute on function public.log_reminder_email(uuid, uuid, text, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 10. The audit log learns five words, and two new limits are written down.
--
-- A text check has no "add one value", so the whole list is written out again. THREE PLACES MOVE
-- TOGETHER, as src/lib/audit.ts says at the top: this constraint, the `AuditAction` union, and
-- the `sentenceFor()` switch beside it. A word in one and not the others is either a row the
-- database refuses to write or a row the screen cannot read.
-- ---------------------------------------------------------------------------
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
  'reminder_unsubscribe'
));

insert into public.security_settings (kind, per_person_per_hour, per_account_per_hour, description)
values
  ('channel_post', 30, 120,
   'Posting a note into a Slack or Teams channel. Generous, because a busy workspace really does finish several meetings in an hour, and a post costs Gyan nothing.'),
  ('reminder_send', 20, 200,
   'Reminder emails. Counted against the account the person belongs to. The mailbox itself caps at 1,000 a day, which is the real ceiling.')
on conflict (kind) do nothing;

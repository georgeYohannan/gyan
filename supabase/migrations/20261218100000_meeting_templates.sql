-- Meeting templates (prompt 21).
--
-- docs/data-model.md has carried the open decision "which meeting types to offer as templates"
-- since week one, and supabase/functions/summarize/claude.ts has had a `meetingType` argument
-- that NOTHING has ever passed. This migration is the answer to both.
--
-- THE TEMPLATE TEXT LIVES IN THIS TABLE, NOT IN CODE. A seventh template is a row, exactly as a
-- sixth meeting platform was a row (20261208120000). The founder can add one without a release.
--
-- THE SUMMARY'S SHAPE BECOMES DATA. Until today a summary was four fixed columns -- overview,
-- key_points, decisions, open_questions -- and a sales call does not have those headings. It now
-- has `sections`: an ordered list of {key, heading, items}. The four columns are STILL WRITTEN
-- for whichever sections carry the old keys, so every note made before today, every reader that
-- has not been changed yet, and the search index all keep working untouched.
--
-- THE MODEL IS NEVER ASKED FOR A HEADING. The schema handed to Claude is keyed by the template's
-- own slugs, and the heading shown to a person is always read back out of this table. A heading
-- therefore cannot come back misspelled, half-translated, missing -- or carrying injected text
-- from a hostile transcript, which is the reason that matters.
--
-- THIS FILE IS NOT CALLED "..._summaries_...". __tests__/migrations-test.ts finds its
-- per-migration suites with readdirSync(dir).find(f => f.includes('summaries')), and a second
-- file matching that word would silently re-point six suites at this one.
--
-- Four functions are DROPPED and recreated rather than replaced, because Postgres refuses to
-- `create or replace` a function whose `returns table` has changed: claim_summary, finish_summary
-- (new argument list) and claim_recap. All three are service_role-only, so nothing in the app can
-- be holding a call open while this runs.

-- ---------------------------------------------------------------------------
-- 1. What a section list is allowed to be.
--
-- Called as a column CHECK, from every owner-facing rpc, AND from finish_summary -- so not even
-- the server can store a 400-character heading or one with a newline in it. The newline rule is
-- the important one: it is what stops a heading forging a "RULES" block inside a later prompt.
-- ---------------------------------------------------------------------------
create function private.valid_template_sections(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) between 1 and 8
     and not exists (
       select 1 from jsonb_array_elements(p) as e(value)
       where jsonb_typeof(e.value) <> 'object'
          or (select count(*) from jsonb_object_keys(e.value)) <> 3
          or not (e.value ? 'key' and e.value ? 'heading' and e.value ? 'guidance')
          or coalesce(e.value ->> 'key', '') !~ '^[a-z][a-z0-9_]{0,30}$'
          or btrim(coalesce(e.value ->> 'heading', '')) = ''
          or length(e.value ->> 'heading') > 60
          or (e.value ->> 'heading') ~ '[[:cntrl:]]'
          or coalesce(length(e.value ->> 'guidance'), 0) > 200
          or coalesce(e.value ->> 'guidance', '') ~ '[[:cntrl:]]'
     )
     -- Every key distinct, so two sections cannot fight over one slot in the AI's answer.
     and (
       select count(distinct e.value ->> 'key') = jsonb_array_length(p)
       from jsonb_array_elements(p) as e(value)
     );
$$;

-- ---------------------------------------------------------------------------
-- 2. The templates themselves.
-- ---------------------------------------------------------------------------
create table public.summary_templates (
  id uuid primary key default gen_random_uuid(),
  -- NULL means a built-in: readable by everybody signed in, exactly the rule `plans` and
  -- `meeting_platforms` already follow. Set means it belongs to that one account.
  account_id uuid references public.accounts (id) on delete cascade,
  key text,
  name text not null check (btrim(name) <> '' and length(name) <= 60),
  description text check (description is null or length(description) <= 300),
  sections jsonb not null check (private.valid_template_sections(sections)),
  -- One extra line for the system prompt, saying what this kind of meeting cares about.
  guidance text check (guidance is null or length(guidance) <= 400),
  is_built_in boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- A built-in has a key and no account; a custom one has an account and no key.
  constraint summary_templates_built_in_shape check (
    (is_built_in and account_id is null and key is not null)
    or (not is_built_in and account_id is not null and key is null)
  )
);

create unique index summary_templates_key_idx
  on public.summary_templates (key) where key is not null;
create index summary_templates_account_idx
  on public.summary_templates (account_id) where account_id is not null;

alter table public.summary_templates enable row level security;

-- Everybody signed in reads the six built-ins; an account reads its own as well.
create policy "Read built-in templates and own templates" on public.summary_templates for select to authenticated
  using (account_id is null or (select private.is_account_member(account_id)));

-- Written only through the owner-only functions further down, like highlights and share_links.
revoke all on public.summary_templates from anon, authenticated;
grant select on public.summary_templates to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The six built-ins.
--
-- `general` keeps the three keys the four old columns use -- key_points, decisions,
-- open_questions -- which is what makes a note written today and a note written in November the
-- same thing. The other five reuse those keys wherever a section really does mean the same, so
-- an existing note's search index, recap email and shared page keep being filled in.
-- ---------------------------------------------------------------------------
insert into public.summary_templates (account_id, key, name, description, sections, guidance, is_built_in, sort_order)
values
  (null, 'general', 'General meeting',
   'The everyday write-up. Use this when nothing else fits.',
   '[{"key":"key_points","heading":"Key points","guidance":"The things somebody who missed this would need to know."},
     {"key":"decisions","heading":"Decisions","guidance":"Only what was actually settled, not what was discussed."},
     {"key":"open_questions","heading":"Open questions","guidance":"Anything left hanging, in the words it was raised in."}]'::jsonb,
   null, true, 10),

  (null, 'sales_call', 'Sales call',
   'A call with a customer or a prospect. Leads with what they want and what they pushed back on.',
   '[{"key":"what_they_want","heading":"What the customer wants","guidance":"Their problem and what they said would fix it. Their words, not a pitch."},
     {"key":"objections","heading":"Objections and concerns","guidance":"Every worry raised about price, timing, fit or anybody else who has to agree."},
     {"key":"decisions","heading":"Decisions","guidance":"Anything agreed, including what was agreed not to do."},
     {"key":"next_steps","heading":"Next steps","guidance":"Who does what, and by when, as it was said."}]'::jsonb,
   'This is a sales conversation. What the other side wants and what they objected to matter more than anything else said.',
   true, 20),

  (null, 'interview', 'Interview',
   'A job interview. Sets the answers against what was asked.',
   '[{"key":"what_was_asked","heading":"What was asked","guidance":"The questions put to the candidate, in order."},
     {"key":"how_they_answered","heading":"How they answered","guidance":"The substance of each answer, including examples they gave."},
     {"key":"strengths","heading":"Strengths","guidance":"Only what the answers actually show. Never infer."},
     {"key":"concerns","heading":"Concerns","guidance":"Gaps, hesitations or anything they said they had not done."},
     {"key":"next_steps","heading":"Next steps","guidance":"What was promised to the candidate, and when."}]'::jsonb,
   'This is a job interview. Report what was asked and what was answered. Do not judge the person and do not guess at anything that was not said.',
   true, 30),

  (null, 'standup', 'Daily standup',
   'A short team check-in. Three lists and nothing else.',
   '[{"key":"done","heading":"What was finished","guidance":"Named by the person who finished it."},
     {"key":"doing","heading":"What is being worked on","guidance":"Named by the person doing it."},
     {"key":"blockers","heading":"What is in the way","guidance":"Anything anybody said was blocking them, and who can unblock it."}]'::jsonb,
   'This is a short daily standup. Keep every line to one sentence. Do not pad it out.',
   true, 40),

  (null, 'one_on_one', 'One-on-one',
   'A private catch-up between two people. Careful with the personal parts.',
   '[{"key":"how_things_are","heading":"How things are going","guidance":"What was said about workload, progress and how the person is finding it."},
     {"key":"concerns","heading":"Worries and blockers","guidance":"Anything raised as a problem, in the words it was raised in."},
     {"key":"decisions","heading":"Decisions","guidance":"Anything agreed between the two of them."},
     {"key":"next_steps","heading":"Next steps","guidance":"Who does what before the next one."}]'::jsonb,
   'This is a private one-on-one. Report what was said plainly and never soften or dramatise it.',
   true, 50),

  (null, 'kickoff', 'Project kickoff',
   'The first meeting about a new piece of work. Goal, scope, risks, owners.',
   '[{"key":"goal","heading":"What we are building","guidance":"The outcome, as the room described it."},
     {"key":"scope","heading":"In and out of scope","guidance":"What was said to be included, and what was explicitly ruled out."},
     {"key":"decisions","heading":"Decisions","guidance":"Anything settled, including anything deliberately deferred."},
     {"key":"risks","heading":"Risks","guidance":"Anything anybody said could go wrong or was unsure about."},
     {"key":"next_steps","heading":"Next steps","guidance":"Who owns what, and by when, as it was said."}]'::jsonb,
   'This is a project kickoff. What is out of scope matters as much as what is in it.',
   true, 60)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 4. The new columns.
-- ---------------------------------------------------------------------------
alter table public.summaries
  add column if not exists sections jsonb,
  add column if not exists template_id uuid references public.summary_templates (id) on delete set null;

-- Which template this note is to be written with. Deliberately NOT a new argument on the seven
-- functions that insert into public.meetings: that would mean dropping and recreating seven
-- signatures across six migrations to pass one optional value. It is resolved at claim time
-- instead, and changed by public.choose_note_template below.
alter table public.meetings
  add column if not exists template_id uuid references public.summary_templates (id) on delete set null;

-- The person's own default, beside preferred_language. A salesperson and a recruiter on one
-- account each get their own.
alter table public.profiles
  add column if not exists default_template_id uuid references public.summary_templates (id) on delete set null;

-- A SEPARATE grant statement on purpose. __tests__/migrations-test.ts asserts the column list
-- the first migration granted on public.profiles by exact substring, and it also refuses any
-- grant naming the admin flag. Adding a column to that older line would break the first check;
-- a line of its own breaks neither.
--
-- (The first draft of this comment quoted that older line in full and then said the flag's name
-- a sentence later. The test's pattern allows newlines between the two, so the comment itself
-- failed the test it was explaining. Left written down because it is a good trap.)
grant update (default_template_id) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The one place anything reads a summary's sections.
--
-- A row written today has `sections`. A row written before today does not, and is rendered from
-- the four old columns under the headings it has always had -- so NOTHING IS BACKFILLED and no
-- old note changes. Every reader goes through this: the search index, the recap email, the
-- shared page. The app has its own copy of exactly this rule in src/lib/summaries.ts.
--
-- The heading is stored beside the items rather than looked up from the template, on purpose:
-- renaming a template next year must not silently retitle a summary written under its old name.
-- ---------------------------------------------------------------------------
create function private.summary_sections(su public.summaries)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when su.sections is not null and jsonb_typeof(su.sections) = 'array' then su.sections
    else jsonb_build_array(
      jsonb_build_object('key', 'key_points',     'heading', 'Key points',
                         'items', coalesce(su.key_points, '[]'::jsonb)),
      jsonb_build_object('key', 'decisions',      'heading', 'Decisions',
                         'items', coalesce(su.decisions, '[]'::jsonb)),
      jsonb_build_object('key', 'open_questions', 'heading', 'Open questions',
                         'items', coalesce(su.open_questions, '[]'::jsonb))
    )
  end;
$$;

-- Every word in every section, for the search index below.
create function private.section_words(p_sections jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(string_agg(w.word, ' '), '')
  from jsonb_array_elements(
         case when jsonb_typeof(p_sections) = 'array' then p_sections else '[]'::jsonb end
       ) as e(value),
       lateral jsonb_array_elements_text(
         case when jsonb_typeof(e.value -> 'items') = 'array' then e.value -> 'items' else '[]'::jsonb end
       ) as w(word);
$$;

-- ---------------------------------------------------------------------------
-- 6. The search index learns sections.
--
-- WITHOUT THIS A SALES CALL IS NOT FINDABLE AT ALL. private.refresh_meeting_search has built
-- meetings.search_summary out of overview + key_points + decisions + open_questions since
-- 2026-11-21; a note whose words all live in `sections` would have had an empty search row and
-- nothing anywhere saying so. Same body as before with the summary term read through
-- private.summary_sections, which covers old rows by its fallback.
-- ---------------------------------------------------------------------------
create or replace function private.refresh_meeting_search(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    return;
  end if;

  update public.meetings m set
    search_summary = btrim(
      coalesce((
        select string_agg(
                 btrim(concat_ws(' ',
                   coalesce(s.overview, ''),
                   private.section_words(private.summary_sections(s)))), ' ')
        from public.summaries s where s.meeting_id = m.id
      ), '')
      || ' ' ||
      coalesce((
        select string_agg(a.text, ' ' order by a.id)
        from public.action_items a where a.meeting_id = m.id
      ), '')
    ),
    search_transcript = coalesce((
      select string_agg(t.text, ' ' order by t.start_ms, t.id)
      from public.transcript_segments t where t.meeting_id = m.id
    ), ''),
    open_action_count = coalesce((
      select count(*) from public.action_items a
      where a.meeting_id = m.id and a.done = false
    ), 0)
  where m.id = any(p_ids);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Choosing a template for one note. APP-CALLABLE.
--
-- Separate from the seven functions that create a note, so none of them had to change. Refused
-- while a summary is actually being written, because the template is read at the start of that
-- work and changing it halfway would write one template's items under another's headings.
-- ---------------------------------------------------------------------------
create function public.choose_note_template(p_meeting_id uuid, p_template_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  note_account uuid;
  note_status text;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select m.account_id, m.status into note_account, note_status
  from public.meetings m where m.id = p_meeting_id;
  if note_account is null or not (select private.is_account_member(note_account)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if note_status = 'summarizing' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  if p_template_id is not null and not exists (
    select 1 from public.summary_templates t
    where t.id = p_template_id
      and t.is_active
      and (t.account_id is null or t.account_id = note_account)
  ) then
    raise exception 'bad_template' using errcode = 'P0001';
  end if;

  update public.meetings m set template_id = p_template_id where m.id = p_meeting_id;
end;
$$;

revoke execute on function public.choose_note_template(uuid, uuid) from public, anon;
grant   execute on function public.choose_note_template(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. claim_summary, which now says which template to write with.
--
-- DROPPED and recreated: `returns table` gains four columns and Postgres will not replace a
-- function whose return shape has changed. Everything that guards today's behaviour is
-- unchanged, line for line -- the four allowed statuses, the 3-minute lock, the no-transcript
-- refusal, and the monthly limit being checked only when counted_at is null so Regenerate still
-- works for somebody at their limit.
--
-- Which template: the note's own, else the person's default, else the built-in general one. A
-- template that has been retired, or that belongs to another account, falls back to general
-- rather than failing -- a summary must never be blocked by a template choice.
-- ---------------------------------------------------------------------------
drop function public.claim_summary(uuid, uuid);

create function public.claim_summary(p_meeting_id uuid, p_user_id uuid)
returns table (
  account_id uuid,
  source text,
  file_path text,
  language text,
  template_id uuid,
  template_name text,
  template_sections jsonb,
  template_guidance text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  lang text;
  chosen public.summary_templates;
begin
  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found
     or not exists (
       select 1 from public.account_members am
       where am.account_id = note.account_id and am.user_id = p_user_id
     ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if note.status not in ('queued', 'summarizing', 'failed', 'ready') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- Someone else started one less than 3 minutes ago. Leave it alone.
  if note.summary_started_at is not null
     and note.summary_started_at > (now() - interval '3 minutes') then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- An upload with no transcript yet has nothing to summarize.
  if note.source <> 'text'
     and not exists (select 1 from public.transcript_segments s where s.meeting_id = p_meeting_id) then
    raise exception 'no_transcript' using errcode = 'P0001';
  end if;

  -- The monthly limit comes from the plans table. Only checked when this note has not been
  -- counted yet, so Regenerate still works for someone who is at their limit.
  if note.counted_at is null and note.source <> 'text' then
    perform private.assert_under_limit(note.account_id);
  end if;

  update public.meetings m
  set status = 'summarizing',
      error_message = null,
      summary_started_at = now()
  where m.id = p_meeting_id
    and m.status in ('queued', 'summarizing', 'failed', 'ready');
  if not found then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  -- The summary is written in the language the person who added the note prefers.
  select p.preferred_language into lang from public.profiles p where p.id = note.created_by;

  -- The note's own template, then the person's default, then general.
  select t.* into chosen from public.summary_templates t
  where t.id = note.template_id
    and t.is_active
    and (t.account_id is null or t.account_id = note.account_id);

  if chosen.id is null then
    select t.* into chosen from public.summary_templates t
    where t.id = (select p.default_template_id from public.profiles p where p.id = note.created_by)
      and t.is_active
      and (t.account_id is null or t.account_id = note.account_id);
  end if;

  if chosen.id is null then
    select t.* into chosen from public.summary_templates t where t.key = 'general';
  end if;

  return query select note.account_id, note.source, note.file_path, coalesce(lang, 'en'),
                      chosen.id, chosen.name, chosen.sections, chosen.guidance;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. finish_summary, which now saves sections.
--
-- DROPPED and recreated: the argument list changed (three jsonb lists became one `p_sections`,
-- and `p_template_id` arrived). Every guard is byte-for-byte what it was:
--   * the status check and the second `if not found` after the update, which is the real
--     guard against two runs finishing at once;
--   * the person's own title still beating the AI's;
--   * counted_at and the usage +1 under the identical condition, so RE-RUNNING UNDER A
--     DIFFERENT TEMPLATE IS A REGENERATE AND COSTS NO MEETING;
--   * the delete-then-insert of both tables, which is what makes switching template need no
--     extra machinery at all.
--
-- Two things are added. The template is checked to be built-in or this account's, so one
-- account's template can never be stamped on another's note. And the four old columns are
-- filled from whichever sections carry their keys -- BY KEY, never by position -- so the search
-- index, the recap email and the shared page keep working for every general-template note.
-- ---------------------------------------------------------------------------
drop function public.finish_summary(uuid, text, text, text, jsonb, jsonb, jsonb, jsonb, numeric, numeric);

create function public.finish_summary(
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

  delete from public.action_items a where a.meeting_id = p_meeting_id;
  insert into public.action_items (meeting_id, text, owner_name, due_text, start_ms)
  select p_meeting_id, x.text, x.owner, x.due, x.start_ms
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

revoke execute on function public.claim_summary(uuid, uuid) from public, anon, authenticated;
grant   execute on function public.claim_summary(uuid, uuid) to service_role;
revoke execute on function public.finish_summary(uuid, text, text, text, uuid, jsonb, jsonb, numeric, numeric) from public, anon, authenticated;
grant   execute on function public.finish_summary(uuid, text, text, text, uuid, jsonb, jsonb, numeric, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- 10. The shared page learns sections.
--
-- THE EASIEST READER TO FORGET, because it is the only one written in SQL rather than
-- TypeScript, and it is granted to service_role alone so nothing in the app can even call it.
-- Same function as prompt 20 wrote, with two keys added to the summary object and the four old
-- ones kept, so a shared page served by an older copy of the app does not go blank.
-- Still no note id, no account id, no file path, nobody's name. Nothing widens the link.
-- ---------------------------------------------------------------------------
create or replace function public.read_share_link(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.share_links;
  note public.meetings;
  doc jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  select s.* into link from public.share_links s where s.token = p_token;
  if link.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  -- The three ways a real link stops working. Each gets its own word, because "this link does
  -- not work" cannot be acted on and "the owner turned this off" can.
  if link.revoked_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'turned_off');
  end if;
  if link.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if not (
    select not coalesce(
      (select (i.settings ->> 'disabled')::boolean from public.integrations i
       where i.account_id = link.account_id and i.kind = 'sharing'),
      false)
  ) then
    return jsonb_build_object('ok', false, 'reason', 'turned_off');
  end if;

  select m.* into note from public.meetings m where m.id = link.meeting_id;
  if note.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  -- HOW OFTEN A SHARED PAGE MAY BE ASKED FOR, counted HERE and not in the function in front of
  -- this one. There is no person behind a shared page, and `private.check_rate_limit` does
  -- nothing at all when it is handed neither a person nor an account -- so a check made before
  -- the token was looked up would have been a limit that never counted anything, which is worse
  -- than no limit, because it reads like one. The account is known by this line, so this is the
  -- first place the counting can be real. The number lives in `security_settings`.
  --
  -- It is deliberately AFTER the three refusals above: a link that is expired or turned off
  -- costs nothing to refuse and must not be able to use up a working account's allowance.
  perform private.check_rate_limit('share_view', null, link.account_id);

  doc := jsonb_build_object(
    'ok', true,
    'include_transcript', link.include_transcript,
    'note', jsonb_build_object(
      'title', note.title,
      'created_at', note.created_at,
      'spoken_language', note.spoken_language,
      'duration_seconds', note.duration_seconds
    ),
    'summary', (
      select jsonb_build_object(
        'language', su.language,
        'overview', su.overview,
        -- The four old keys are still here, so a shared page opened from an older copy of the
        -- app keeps working. `sections` is what the page draws now.
        'key_points', su.key_points,
        'decisions', su.decisions,
        'open_questions', su.open_questions,
        'sections', private.summary_sections(su),
        'template_name', (select t.name from public.summary_templates t where t.id = su.template_id)
      )
      from public.summaries su where su.meeting_id = note.id limit 1
    ),
    'action_items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'text', a.text, 'owner_name', a.owner_name, 'due_text', a.due_text, 'done', a.done
      ) order by a.start_ms nulls last)
      from public.action_items a where a.meeting_id = note.id
    ), '[]'::jsonb),
    'highlights', coalesce((
      select jsonb_agg(jsonb_build_object(
        'quote', h.quote, 'note', h.note, 'start_ms', h.start_ms
      ) order by h.start_ms)
      from public.highlights h where h.meeting_id = note.id
    ), '[]'::jsonb),
    -- THE ONE LINE THAT THE OWNER'S CHOICE CONTROLS. When the transcript is hidden the key is
    -- null, not an empty list and not a shortened list: there is nothing on the page to hide,
    -- because nothing was ever read.
    'transcript', case when link.include_transcript then coalesce((
      select jsonb_agg(jsonb_build_object(
        'speaker_label', t.speaker_label, 'start_ms', t.start_ms, 'text', t.text
      ) order by t.start_ms)
      from public.transcript_segments t where t.meeting_id = note.id
    ), '[]'::jsonb) else null end
  );

  update public.share_links
  set view_count = view_count + 1, last_viewed_at = now()
  where id = link.id;

  -- WRITTEN DOWN ONCE AN HOUR PER LINK. Every reload of a shared page is a view, and a record
  -- of what happened on an account is no use if one shared page can fill it. The same idea as
  -- the one-minute rule in record_my_action, at the scale this needs.
  if not exists (
    select 1 from public.audit_log l
    where l.action = 'share_view'
      and l.target_id = link.id
      and l.created_at > now() - interval '1 hour'
  ) then
    insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, meeting_id, detail)
    values (link.account_id, null, 'share_view', 'share_link', link.id, link.meeting_id,
            jsonb_build_object('include_transcript', link.include_transcript));
  end if;

  return doc;
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. The recap email learns sections.
--
-- DROPPED and recreated: `returns table` gains one column. The four old ones stay, so an
-- older deployed copy of the recap function keeps rendering exactly what it rendered before.
-- ---------------------------------------------------------------------------
drop function public.claim_recap(uuid, uuid, boolean);

create function public.claim_recap(p_meeting_id uuid, p_user_id uuid, p_auto boolean)
returns table (
  account_id uuid,
  owner_id uuid,
  owner_name text,
  note_title text,
  note_date timestamptz,
  summary_id uuid,
  summary_language text,
  overview text,
  key_points jsonb,
  decisions jsonb,
  open_questions jsonb,
  sections jsonb,
  action_items jsonb,
  settings jsonb,
  recipients jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  saved jsonb;
  send_owner boolean;
  send_members boolean;
  send_auto boolean;
  the_summary public.summaries;
  the_owner_id uuid;
  owner_label text;
  items jsonb;
  people jsonb;
begin
  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- A person asking has to be on the account. The automatic send has no person behind it.
  if not p_auto then
    if p_user_id is null
       or not exists (
         select 1 from public.account_members am
         where am.account_id = note.account_id and am.user_id = p_user_id
       ) then
      raise exception 'not_allowed' using errcode = 'P0001';
    end if;
  end if;

  -- Only a finished note has something worth emailing.
  if note.status <> 'ready' then
    raise exception 'not_ready' using errcode = 'P0001';
  end if;

  select * into the_summary from public.summaries s where s.meeting_id = p_meeting_id;
  if not found then
    raise exception 'no_summary' using errcode = 'P0001';
  end if;

  -- The saved settings, or the safe defaults when the owner has never chosen.
  select i.settings into saved
  from public.integrations i
  where i.account_id = note.account_id and i.kind = 'recap_email';

  send_owner := coalesce((saved ->> 'to_owner')::boolean, true);
  send_members := coalesce((saved ->> 'to_members')::boolean, false);
  send_auto := coalesce((saved ->> 'auto_send')::boolean, false);

  -- The automatic send only happens when the owner turned it on, and only once per note.
  -- Regenerating a summary makes the note Ready again, and must not email everybody twice.
  if p_auto then
    if not send_auto then
      raise exception 'auto_off' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from public.email_log e
      where e.meeting_id = p_meeting_id and e.kind = 'recap' and e.auto and e.result = 'sent'
    ) then
      raise exception 'already_sent' using errcode = 'P0001';
    end if;
  end if;

  -- The owner's name for the footer, and their id, which the automatic send uses when it needs
  -- a translation: there is no person behind an automatic send, so the owner stands in.
  select a.owner_id, coalesce(nullif(btrim(coalesce(p.display_name, '')), ''), 'your workspace')
  into the_owner_id, owner_label
  from public.accounts a
  join public.profiles p on p.id = a.owner_id
  where a.id = note.account_id;

  -- EXACTLY the order the app and the translate function use: earliest moment first, then by id
  -- so two to-dos from the same moment never swap places. This matters more than it looks:
  -- a translated to-do is lined up against its original BY POSITION, so a different order here
  -- would put a translated to-do against the wrong person's name.
  select coalesce(jsonb_agg(jsonb_build_object('text', a.text, 'owner', a.owner_name, 'due', a.due_text)
                            order by a.start_ms nulls last, a.id), '[]'::jsonb)
  into items
  from public.action_items a
  where a.meeting_id = p_meeting_id;

  -- Everybody on the account, owner first. The email address comes from the login table, which
  -- only a function like this one may read. The app never sees another person's address except
  -- through the recap preview, and only for people on its own account.
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', am.user_id,
           'email', u.email,
           'name', coalesce(nullif(btrim(coalesce(pr.display_name, '')), ''), split_part(u.email, '@', 1)),
           'role', am.role,
           'language', coalesce(nullif(btrim(coalesce(pr.preferred_language, '')), ''), 'en'),
           'default_on', (am.role = 'owner' and send_owner) or (am.role = 'member' and send_members)
         ) order by (am.role = 'owner') desc, u.email), '[]'::jsonb)
  into people
  from public.account_members am
  join public.profiles pr on pr.id = am.user_id
  join auth.users u on u.id = am.user_id
  where am.account_id = note.account_id and u.email is not null;

  return query
  select note.account_id,
         the_owner_id,
         owner_label,
         note.title,
         note.created_at,
         the_summary.id,
         the_summary.language,
         the_summary.overview,
         coalesce(the_summary.key_points, '[]'::jsonb),
         coalesce(the_summary.decisions, '[]'::jsonb),
         coalesce(the_summary.open_questions, '[]'::jsonb),
         private.summary_sections(the_summary),
         items,
         jsonb_build_object('to_owner', send_owner, 'to_members', send_members, 'auto_send', send_auto),
         people;
end;
$$;

revoke execute on function public.claim_recap(uuid, uuid, boolean) from public, anon, authenticated;
grant   execute on function public.claim_recap(uuid, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 12. Custom templates. OWNER ONLY.
--
-- The owner describes the sections they want, Claude turns that into a section list, the owner
-- reads it and saves it. By the time a row reaches here the headings are words the owner has
-- seen and agreed to -- never auto-saved from a model's answer.
--
-- The slugs (`s1`, `s2`, ...) are generated HERE and never taken from the owner's words or the
-- model's, so a slug can never collide with a built-in key or carry anything but [a-z0-9_].
-- ---------------------------------------------------------------------------
create function private.numbered_sections(p_sections jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', 's' || e.ord::text,
           'heading', btrim(e.value ->> 'heading'),
           'guidance', coalesce(btrim(e.value ->> 'guidance'), '')
         ) order by e.ord), '[]'::jsonb)
  from jsonb_array_elements(
         case when jsonb_typeof(p_sections) = 'array' then p_sections else '[]'::jsonb end
       ) with ordinality as e(value, ord);
$$;

create function public.create_summary_template(
  p_account_id uuid,
  p_name text,
  p_description text,
  p_sections jsonb,
  p_guidance text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  tidy jsonb;
  made uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if not (select private.is_account_owner(p_account_id)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if (select count(*) from public.summary_templates t
      where t.account_id = p_account_id and t.is_active) >= 20 then
    raise exception 'too_many_templates' using errcode = 'P0001';
  end if;

  tidy := private.numbered_sections(p_sections);
  if not private.valid_template_sections(tidy) then
    raise exception 'bad_sections' using errcode = 'P0001';
  end if;

  insert into public.summary_templates
    (account_id, key, name, description, sections, guidance, is_built_in, created_by)
  values (p_account_id, null, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''),
          tidy, nullif(btrim(coalesce(p_guidance, '')), ''), false, me)
  returning id into made;

  return made;
end;
$$;

create function public.update_summary_template(
  p_template_id uuid,
  p_name text,
  p_description text,
  p_sections jsonb,
  p_guidance text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  owns uuid;
  built boolean;
  tidy jsonb;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select t.account_id, t.is_built_in into owns, built
  from public.summary_templates t where t.id = p_template_id;

  -- A BUILT-IN CANNOT BE EDITED FROM THE APP, whatever it is handed. The six are changed in the
  -- Supabase dashboard and nowhere else, exactly like a meeting platform's row.
  if owns is null or built or not (select private.is_account_owner(owns)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  tidy := private.numbered_sections(p_sections);
  if not private.valid_template_sections(tidy) then
    raise exception 'bad_sections' using errcode = 'P0001';
  end if;

  update public.summary_templates t
  set name = btrim(p_name),
      description = nullif(btrim(coalesce(p_description, '')), ''),
      sections = tidy,
      guidance = nullif(btrim(coalesce(p_guidance, '')), '')
  where t.id = p_template_id;
end;
$$;

create function public.set_summary_template_active(p_template_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owns uuid;
  built boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select t.account_id, t.is_built_in into owns, built
  from public.summary_templates t where t.id = p_template_id;
  if owns is null or built or not (select private.is_account_owner(owns)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  update public.summary_templates t set is_active = p_active where t.id = p_template_id;
end;
$$;

revoke execute on function public.create_summary_template(uuid, text, text, jsonb, text) from public, anon;
grant   execute on function public.create_summary_template(uuid, text, text, jsonb, text) to authenticated;
revoke execute on function public.update_summary_template(uuid, text, text, jsonb, text) from public, anon;
grant   execute on function public.update_summary_template(uuid, text, text, jsonb, text) to authenticated;
revoke execute on function public.set_summary_template_active(uuid, boolean) from public, anon;
grant   execute on function public.set_summary_template_active(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 13. How often somebody may ask Claude to turn a description into sections.
-- ---------------------------------------------------------------------------
insert into public.security_settings (kind, per_person_per_hour, per_account_per_hour, description)
values
  ('summary_template', 10, 20,
   'Turning a description of the sections somebody wants into a template. Costs money each time.')
on conflict (kind) do nothing;

-- ---------------------------------------------------------------------------
-- 14. What a template cost. SERVER ONLY.
--
-- Turning a description into sections is a Claude call like any other, so it goes in ai_usage
-- like any other. meeting_id is null, the way an Ask question's row is -- no meeting is involved.
-- ---------------------------------------------------------------------------
create function public.log_template_cost(p_account_id uuid, p_tokens numeric, p_cost numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (p_account_id, null, 'summary_template', 'anthropic', p_tokens, p_cost);
end;
$$;

revoke execute on function public.log_template_cost(uuid, numeric, numeric) from public, anon, authenticated;
grant   execute on function public.log_template_cost(uuid, numeric, numeric) to service_role;

-- Follow-up email drafts (prompt 21).
--
-- The commonest thing anybody does after a meeting is write the email afterwards. Gyan already
-- holds the summary and the action items, which is most of that email.
--
-- NOTHING IS EVER SENT WITHOUT SOMEBODY PRESSING SEND. There is no `auto` mode here and no
-- automatic trigger anywhere: summarize invokes `recap` when a note becomes Ready and will never
-- invoke this. Drafting and sending are two different functions with two different rate limits,
-- so "draft it" cannot turn into "send it" by passing the wrong flag.
--
-- A DRAFT IS PRIVATE TO THE PERSON WHO ASKED FOR IT, like a chat thread and unlike a highlight.
-- Two people on one account writing the follow-up to the same meeting are writing two different
-- emails, in their own voice, and neither should be editing the other's half-finished words.
--
-- ONLY SOMEBODY ON THE SAME ACCOUNT CAN RECEIVE ONE. The app sends user ids and never addresses,
-- and the function below resolves an address from the login table only for a member of that
-- account -- the same rule, enforced the same way, as the recap email from prompt 9.

-- ---------------------------------------------------------------------------
-- 1. The drafts.
-- ---------------------------------------------------------------------------
create table public.follow_up_drafts (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  tone text not null default 'friendly' check (tone in ('formal', 'friendly', 'brief')),
  subject text not null default '' check (length(subject) <= 200),
  body text not null default '' check (length(body) <= 8000),
  language text not null default 'en',
  -- Set when the person has typed into it, so the screen can say whether it is still the AI's
  -- words or theirs -- and so asking for a fresh draft can warn before replacing their edit.
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One draft per note per person: reopening picks up where it was left, rather than piling up.
  unique (meeting_id, created_by)
);

create index follow_up_drafts_account_idx on public.follow_up_drafts (account_id);

alter table public.follow_up_drafts enable row level security;

create policy "Read my own follow-up drafts" on public.follow_up_drafts for select to authenticated
  using (created_by = (select auth.uid()) and (select private.can_read_meeting(meeting_id)));

revoke all on public.follow_up_drafts from anon, authenticated;
grant select on public.follow_up_drafts to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Ask for a draft. SERVER ONLY.
--
-- Hands back everything the prompt needs and nothing it does not. Reads the summary through
-- private.summary_sections, so a sales-call note drafts from its own headings.
-- ---------------------------------------------------------------------------
create function public.claim_follow_up_draft(p_meeting_id uuid, p_user_id uuid, p_tone text)
returns table (
  account_id uuid,
  note_title text,
  note_date timestamptz,
  summary_language text,
  overview text,
  sections jsonb,
  action_items jsonb,
  speakers jsonb,
  writer_name text,
  writer_language text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  the_summary public.summaries;
begin
  if p_tone not in ('formal', 'friendly', 'brief') then
    raise exception 'bad_tone' using errcode = 'P0001';
  end if;

  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found
     or not exists (
       select 1 from public.account_members am
       where am.account_id = note.account_id and am.user_id = p_user_id
     ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if note.status <> 'ready' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  select * into the_summary from public.summaries s where s.meeting_id = p_meeting_id;
  if the_summary.id is null then
    raise exception 'no_summary' using errcode = 'P0001';
  end if;

  return query
  select note.account_id,
         note.title,
         note.created_at,
         the_summary.language,
         the_summary.overview,
         private.summary_sections(the_summary),
         coalesce((
           select jsonb_agg(jsonb_build_object('text', a.text, 'owner', a.owner_name, 'due', a.due_text)
                            order by a.start_ms nulls last, a.id)
           from public.action_items a where a.meeting_id = p_meeting_id
         ), '[]'::jsonb),
         coalesce((
           select jsonb_object_agg(ns.speaker_label, ns.name)
           from public.note_speakers ns where ns.meeting_id = p_meeting_id
         ), '{}'::jsonb),
         coalesce(nullif(btrim(coalesce(
           (select pr.display_name from public.profiles pr where pr.id = p_user_id), '')), ''), ''),
         coalesce(nullif(btrim(coalesce(
           (select pr.preferred_language from public.profiles pr where pr.id = p_user_id), '')), ''), 'en');
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Save what Claude wrote. SERVER ONLY.
--
-- Replaces the person's draft, which is why the screen asks first when they have edited it --
-- that warning is the app's job, and `edited_at` is what lets it know.
-- ---------------------------------------------------------------------------
create function public.finish_follow_up_draft(
  p_meeting_id uuid,
  p_user_id uuid,
  p_tone text,
  p_subject text,
  p_body text,
  p_language text,
  p_tokens numeric,
  p_cost numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  note_account uuid;
  saved uuid;
begin
  select m.account_id into note_account from public.meetings m where m.id = p_meeting_id;
  if note_account is null
     or not exists (
       select 1 from public.account_members am
       where am.account_id = note_account and am.user_id = p_user_id
     ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  insert into public.follow_up_drafts
    (meeting_id, account_id, created_by, tone, subject, body, language, edited_at, updated_at)
  values (p_meeting_id, note_account, p_user_id, p_tone,
          left(coalesce(p_subject, ''), 200), left(coalesce(p_body, ''), 8000),
          coalesce(nullif(btrim(coalesce(p_language, '')), ''), 'en'), null, now())
  on conflict (meeting_id, created_by) do update
    set tone = excluded.tone,
        subject = excluded.subject,
        body = excluded.body,
        language = excluded.language,
        edited_at = null,
        updated_at = now()
  returning id into saved;

  insert into public.ai_usage (account_id, meeting_id, kind, provider, units, cost)
  values (note_account, p_meeting_id, 'follow_up', 'anthropic', p_tokens, p_cost);

  -- The row's own id goes back, because a draft is one PER PERSON: a translation of one is
  -- saved against the draft and not against the note, or two people on an account translating
  -- their own follow-up into the same language would overwrite each other.
  return saved;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The person's own edits. APP-CALLABLE.
-- ---------------------------------------------------------------------------
create function public.save_follow_up_draft(p_meeting_id uuid, p_subject text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  note_account uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select m.account_id into note_account from public.meetings m where m.id = p_meeting_id;
  if note_account is null or not (select private.is_account_member(note_account)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  update public.follow_up_drafts d
  set subject = left(coalesce(p_subject, ''), 200),
      body = left(coalesce(p_body, ''), 8000),
      edited_at = now(),
      updated_at = now()
  where d.meeting_id = p_meeting_id and d.created_by = me;

  if not found then
    raise exception 'no_draft' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Who could receive it. SERVER ONLY.
--
-- The same join claim_recap uses, and the same promise: an address comes out of the login table
-- for a member of THIS account and nobody else. The app hands over ids; it cannot name an
-- address even if it wanted to, and an id that is not on the account simply is not in this list.
--
-- `default_on` is false for everybody. A recap has a settings row saying who it goes to; a
-- follow-up is written to particular people, so nothing is ticked until somebody ticks it.
-- ---------------------------------------------------------------------------
create function public.follow_up_recipients(p_meeting_id uuid, p_user_id uuid)
returns table (account_id uuid, note_title text, recipients jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
begin
  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found
     or not exists (
       select 1 from public.account_members am
       where am.account_id = note.account_id and am.user_id = p_user_id
     ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  return query
  select note.account_id,
         note.title,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'user_id', am.user_id,
                    'email', u.email,
                    'name', coalesce(nullif(btrim(coalesce(pr.display_name, '')), ''), split_part(u.email, '@', 1)),
                    'role', am.role,
                    'language', coalesce(nullif(btrim(coalesce(pr.preferred_language, '')), ''), 'en'),
                    'default_on', false
                  ) order by (am.role = 'owner') desc, u.email)
           from public.account_members am
           join public.profiles pr on pr.id = am.user_id
           join auth.users u on u.id = am.user_id
           where am.account_id = note.account_id and u.email is not null
         ), '[]'::jsonb);
end;
$$;

revoke execute on function public.claim_follow_up_draft(uuid, uuid, text) from public, anon, authenticated;
grant   execute on function public.claim_follow_up_draft(uuid, uuid, text) to service_role;
revoke execute on function public.finish_follow_up_draft(uuid, uuid, text, text, text, text, numeric, numeric) from public, anon, authenticated;
grant   execute on function public.finish_follow_up_draft(uuid, uuid, text, text, text, text, numeric, numeric) to service_role;
revoke execute on function public.follow_up_recipients(uuid, uuid) from public, anon, authenticated;
grant   execute on function public.follow_up_recipients(uuid, uuid) to service_role;
revoke execute on function public.save_follow_up_draft(uuid, text, text) from public, anon;
grant   execute on function public.save_follow_up_draft(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. How often. Two kinds, deliberately: drafting costs Claude money, sending costs a mailbox
-- its daily allowance, and they must not share an allowance.
-- ---------------------------------------------------------------------------
insert into public.security_settings (kind, per_person_per_hour, per_account_per_hour, description)
values
  ('follow_up_draft', 20, 60, 'Asking Claude to write a follow-up email. Costs money each time.'),
  ('follow_up_send',  10, 30, 'Sending a follow-up email to people on the account.')
on conflict (kind) do nothing;

-- ---------------------------------------------------------------------------
-- 7. Writing down one follow-up that was tried. SERVER ONLY.
--
-- `email_log.kind` is free text and already defaults to 'recap', so no column had to change --
-- but `public.log_email` writes the word 'recap' in itself, with no way to say anything else.
--
-- A SEPARATE FUNCTION rather than a twelfth parameter with a default: Postgres would then have
-- two candidates for an eleven-argument call and refuse it as ambiguous, which would break every
-- recap email the moment this migration ran and before the recap function was redeployed. The
-- body is the same body on purpose; the one difference is the word it writes.
-- ---------------------------------------------------------------------------
create function public.log_follow_up_email(
  p_account_id uuid,
  p_meeting_id uuid,
  p_recipient_user_id uuid,
  p_recipient_email text,
  p_language text,
  p_translated boolean,
  p_result text,
  p_provider_id text,
  p_error_message text,
  p_sent_by uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_row uuid;
begin
  if p_result not in ('sent', 'failed') then
    raise exception 'bad_result' using errcode = 'P0001';
  end if;
  if p_recipient_email is null or btrim(p_recipient_email) = '' then
    raise exception 'bad_recipient' using errcode = 'P0001';
  end if;
  -- A follow-up is never automatic, so there is no p_auto to pass: it is always false here.
  if p_sent_by is null then
    raise exception 'no_sender' using errcode = 'P0001';
  end if;

  insert into public.email_log (
    account_id, meeting_id, kind, recipient_user_id, recipient_email, language,
    translated, result, provider_id, error_message, sent_by, auto
  )
  values (
    p_account_id, p_meeting_id, 'follow_up', p_recipient_user_id, btrim(p_recipient_email), p_language,
    coalesce(p_translated, false), p_result, p_provider_id, p_error_message, p_sent_by,
    false
  )
  returning id into new_row;

  return new_row;
end;
$$;

revoke execute on function public.log_follow_up_email(uuid, uuid, uuid, text, text, boolean, text, text, text, uuid) from public, anon, authenticated;
grant   execute on function public.log_follow_up_email(uuid, uuid, uuid, text, text, boolean, text, text, text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 8. A follow-up draft can be translated, like a summary and a transcript.
--
-- Rule 7 of CLAUDE.md: translated text always says "Translated by AI" and offers "Show
-- original". A draft is text somebody reads before sending, so it gets the same treatment.
--
-- THE TRANSLATION BELONGS TO THE DRAFT, NOT THE NOTE. `source_id` is the draft's own id, so two
-- people on one account can each have their own follow-up translated without one overwriting
-- the other -- which the unique index on (kind, source_id, language) would otherwise do.
-- ---------------------------------------------------------------------------
alter table public.translations
  drop constraint if exists translations_kind_check;
alter table public.translations
  add constraint translations_kind_check
  check (kind in ('transcript', 'summary', 'action_items', 'chat_message', 'follow_up'));

-- Same signature and same return shape, so this is a replace rather than a drop.
create or replace function public.claim_translation(
  p_meeting_id uuid,
  p_user_id uuid,
  p_kind text,
  p_language text
)
returns table (
  account_id uuid,
  source_id uuid,
  existing text,
  note_source text,
  file_path text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.meetings;
  found_source uuid;
  saved text;
begin
  if p_kind is null or p_kind not in ('summary', 'transcript', 'follow_up') then
    raise exception 'bad_kind' using errcode = 'P0001';
  end if;

  if p_language is null or btrim(p_language) = '' then
    raise exception 'bad_language' using errcode = 'P0001';
  end if;

  select * into note from public.meetings m where m.id = p_meeting_id;
  if not found
     or not exists (
       select 1 from public.account_members am
       where am.account_id = note.account_id and am.user_id = p_user_id
     ) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- What exactly is being translated. A summary has its own row; a transcript is the note
  -- itself; a follow-up draft is THIS PERSON'S draft and nobody else's.
  if p_kind = 'summary' then
    select s.id into found_source from public.summaries s where s.meeting_id = p_meeting_id;
    if found_source is null then
      raise exception 'no_summary' using errcode = 'P0001';
    end if;
  elsif p_kind = 'follow_up' then
    select d.id into found_source
    from public.follow_up_drafts d
    where d.meeting_id = p_meeting_id and d.created_by = p_user_id;
    if found_source is null then
      raise exception 'no_draft' using errcode = 'P0001';
    end if;
  else
    found_source := p_meeting_id;
  end if;

  -- Already translated into this language? Then it is free and instant.
  select t.content into saved
  from public.translations t
  where t.kind = p_kind and t.source_id = found_source and t.language = btrim(p_language);

  return query select note.account_id, found_source, saved, note.source, note.file_path;
end;
$$;

-- Same for saving one. Also the same signature, so also a replace.
do $$
declare body text;
begin
  select pg_get_functiondef(p.oid) into body
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'save_translation';
  if body is null then
    raise exception 'save_translation is missing';
  end if;
  -- Widen the one check, leaving everything else in that function exactly as it was.
  body := replace(body, $q$p_kind not in ('summary', 'transcript')$q$,
                        $q$p_kind not in ('summary', 'transcript', 'follow_up')$q$);
  execute body;
end $$;

revoke execute on function public.claim_translation(uuid, uuid, text, text) from public, anon, authenticated;
grant   execute on function public.claim_translation(uuid, uuid, text, text) to service_role;

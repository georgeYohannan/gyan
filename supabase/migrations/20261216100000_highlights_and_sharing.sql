-- Highlights, and showing one note to somebody who has no Gyan login.
--
-- Two tables, and they are in one file because they are one round of work and the share page
-- shows the highlights.
--
-- WHAT A SHARE LINK IS. The owner of a note makes a long random address that shows that one
-- note, read only, to anybody holding it, until a date they choose or until they turn it off.
-- There is no login on the other end, which is the whole point of it and also the whole risk,
-- so three things about the design are deliberate and must not be "tidied up" later:
--
--   a) ONE FUNCTION DECIDES WHAT COMES BACK. `public.read_share_link` is the only way in, it
--      is the only thing that knows whether the owner allowed the transcript, and it is
--      granted to `service_role` and nobody else. The TypeScript in front of it is never
--      asked what to include, so it cannot widen anything by mistake.
--
--   b) THERE IS NO `anon` RULE ANYWHERE, and there must never be one. The whole point of the
--      database rules is that a signed-out visitor reaches nothing at all, and
--      __tests__/migrations-test.ts fails the build if any migration ever grants a table to
--      `anon` or writes a policy for it. A shared page is therefore a server function holding
--      the server key, which checks the token itself, and not a loosened rule.
--
--   c) THE RECORDING IS NEVER SHARED. The founder chose that on 2026-12-15 and it is enforced
--      here rather than on a screen: this function returns no file path, so there is nothing
--      a shared page could ask storage to sign even if it wanted to. It also returns no note
--      id and no account id, so nothing on that page carries a Gyan id that could be tried
--      somewhere else.
--
-- SHARING IS ALLOWED BY DEFAULT, AND THAT IS THE OPPOSITE OF THE MEETING BOT. A missing
-- `meeting_bot` row means OFF, because a bot records people who did not ask to be recorded. A
-- missing `sharing` row means ON, because nothing is shared until an owner deliberately makes
-- a link with an expiry date on it, and a feature that is invisible until somebody finds a
-- switch is a feature nobody uses. The switch exists so a workspace can refuse it outright,
-- and it is checked when a link is MADE and again every time one is OPENED -- so turning it
-- off stops links that already exist, at once.

-- ---------------------------------------------------------------------------
-- 1. highlights: a line of a transcript somebody marked, with an optional note.
-- ---------------------------------------------------------------------------
-- `segment_id` is TEXT and not a reference to transcript_segments, for the reason
-- `chunks.first_segment_id` is text: a pasted note has no transcript rows at all, and its
-- paragraphs have ids like `p1`. Both kinds of note can be highlighted.
--
-- A HIGHLIGHT BELONGS TO THE ACCOUNT, NOT THE PERSON. Notes, summaries and to-dos are shared
-- with everybody on an account and the side chat is not; a highlight is an annotation ON the
-- note, it goes into the note's export and onto its shared page, so it follows the note.
-- `created_by` says who made it, and only they or the account owner can remove it -- the same
-- rule `delete_note` uses.
create table public.highlights (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  -- Denormalised, like chunks.account_id: the rules and the exports filter by account, and a
  -- highlight whose note has been deleted should not exist at all, which the cascade handles.
  account_id uuid not null references public.accounts (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  segment_id text not null,
  -- Where in the recording, so tapping a highlight can play from there. 0 for a pasted note,
  -- which has no times because nobody spoke it.
  start_ms integer not null default 0,
  -- The words marked. The whole line when somebody tapped the star, or just the part they
  -- dragged across on a computer.
  quote text not null check (pg_catalog.length(quote) between 1 and 2000),
  -- What they wanted to say about it. Optional, and theirs to write, so it is not checked
  -- against anything.
  note text check (note is null or pg_catalog.length(note) <= 1000),
  created_at timestamptz not null default now(),
  -- One highlight per line per person. Starring a line twice is not two highlights, and the
  -- star is a toggle, so this is what makes pressing it again idempotent rather than a pile.
  unique (meeting_id, segment_id, created_by)
);

create index highlights_meeting_idx on public.highlights (meeting_id, start_ms);

alter table public.highlights enable row level security;

create policy "Read highlights of own meetings" on public.highlights
  for select to authenticated using ((select private.can_read_meeting(meeting_id)));

revoke all on public.highlights from anon, authenticated;
grant select on public.highlights to authenticated;

-- ---------------------------------------------------------------------------
-- 2. save_highlight: mark a line, or change what was marked. APP.
-- ---------------------------------------------------------------------------
-- THE QUOTE IS CHECKED AGAINST THE LINE when there is a line to check it against. A highlight
-- travels into an export and onto a page somebody outside Gyan can read, so a quote that was
-- never said is a sentence put into somebody's mouth with Gyan's name on it. A pasted note has
-- no transcript rows, so there is nothing to check it against and the length cap is all there
-- is -- which is said out loud here rather than left looking like an oversight.
create function public.save_highlight(
  p_meeting_id uuid,
  p_segment_id text,
  p_quote text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  note_account uuid;
  line_text text;
  line_start integer;
  saved uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select m.account_id into note_account from public.meetings m where m.id = p_meeting_id;
  if note_account is null or not (select private.is_account_member(note_account)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if p_quote is null or pg_catalog.btrim(p_quote) = '' then
    raise exception 'empty_quote' using errcode = 'P0001';
  end if;

  -- The line this is on, when the note has real transcript rows.
  select s.text, s.start_ms into line_text, line_start
  from public.transcript_segments s
  where s.id::text = p_segment_id and s.meeting_id = p_meeting_id;

  -- `strpos` rather than `position(... in ...)`: the latter is special SQL syntax that cannot
  -- be written as `pg_catalog.position`, and every function in this project is called with its
  -- schema spelled out because `search_path` is empty.
  if line_text is not null and pg_catalog.strpos(line_text, pg_catalog.btrim(p_quote)) = 0 then
    raise exception 'quote_not_in_line' using errcode = 'P0001';
  end if;

  insert into public.highlights (meeting_id, account_id, created_by, segment_id, start_ms, quote, note)
  values (
    p_meeting_id,
    note_account,
    me,
    p_segment_id,
    coalesce(line_start, 0),
    pg_catalog.btrim(p_quote),
    nullif(pg_catalog.btrim(coalesce(p_note, '')), '')
  )
  on conflict (meeting_id, segment_id, created_by) do update
    set quote = excluded.quote,
        note = coalesce(excluded.note, public.highlights.note)
  returning id into saved;

  return saved;
end;
$$;

revoke execute on function public.save_highlight(uuid, text, text, text) from public, anon;
grant execute on function public.save_highlight(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. set_highlight_note: write, change or clear the note on one highlight. APP.
-- ---------------------------------------------------------------------------
create function public.set_highlight_note(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  row_account uuid;
  row_author uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select h.account_id, h.created_by into row_account, row_author
  from public.highlights h where h.id = p_id;
  if row_account is null or not (select private.is_account_member(row_account)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if row_author is distinct from me and not (select private.is_account_owner(row_account)) then
    raise exception 'not_yours' using errcode = 'P0001';
  end if;

  update public.highlights
  set note = nullif(pg_catalog.btrim(coalesce(p_note, '')), '')
  where id = p_id;
end;
$$;

revoke execute on function public.set_highlight_note(uuid, text) from public, anon;
grant execute on function public.set_highlight_note(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. delete_highlight: take one off. APP.
-- ---------------------------------------------------------------------------
create function public.delete_highlight(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  row_account uuid;
  row_author uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select h.account_id, h.created_by into row_account, row_author
  from public.highlights h where h.id = p_id;
  if row_account is null or not (select private.is_account_member(row_account)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if row_author is distinct from me and not (select private.is_account_owner(row_account)) then
    raise exception 'not_yours' using errcode = 'P0001';
  end if;

  delete from public.highlights where id = p_id;
end;
$$;

revoke execute on function public.delete_highlight(uuid) from public, anon;
grant execute on function public.delete_highlight(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. share_links: one view-only address for one note.
-- ---------------------------------------------------------------------------
create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  -- 64 hex characters, made the way an invite token is made: two random uuids with their
  -- dashes taken out. Not a word of it is guessable, and it needs no extension that might not
  -- be installed in the same schema on a different project.
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  -- The owner's one choice about what is on the page. False means summary, to-dos and
  -- highlights only.
  include_transcript boolean not null default false,
  -- NOT NULL on purpose. A link that never expires is the one kind that is still working in
  -- five years in somebody's forwarded email, and nobody meant that.
  expires_at timestamptz not null,
  revoked_at timestamptz,
  view_count integer not null default 0,
  last_viewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index share_links_meeting_idx on public.share_links (meeting_id, created_at desc);

alter table public.share_links enable row level security;

-- Everybody on the account can SEE the links on a note they can already read, because notes
-- are shared on purpose and an owner has to be able to find a link somebody else made in order
-- to turn it off. Turning one off is a narrower rule; see revoke_share_link.
create policy "Read share links of own meetings" on public.share_links
  for select to authenticated using ((select private.can_read_meeting(meeting_id)));

revoke all on public.share_links from anon, authenticated;
grant select on public.share_links to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The account switch: may this account share notes by link at all?
-- ---------------------------------------------------------------------------
-- A row on `integrations`, kind 'sharing', exactly as recap emails and the meeting bot are.
-- Missing means ALLOWED -- see the note at the top of this file for why this default is the
-- other way round from the bot's.
create function private.sharing_allowed(p_account uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce(
    (
      select (i.settings ->> 'disabled')::boolean
      from public.integrations i
      where i.account_id = p_account and i.kind = 'sharing'
    ),
    false
  );
$$;

revoke execute on function private.sharing_allowed(uuid) from public, anon;
grant execute on function private.sharing_allowed(uuid) to authenticated;

-- Read the switch. Any member may, so one screen can draw both the owner's version and the
-- member's read-only one -- the same shape as get_meeting_bot_settings.
create function public.get_sharing_settings()
returns table (account_id uuid, is_owner boolean, sharing_allowed boolean)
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

  return query
  select my_account, my_role = 'owner', (select private.sharing_allowed(my_account));
end;
$$;

revoke execute on function public.get_sharing_settings() from public, anon;
grant execute on function public.get_sharing_settings() to authenticated;

-- Change the switch. OWNER ONLY, and it writes down that it happened.
create function public.save_sharing_settings(p_allowed boolean)
returns boolean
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
  if p_allowed is null then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  select am.account_id into my_account
  from public.account_members am
  where am.user_id = me and am.role = 'owner'
  limit 1;
  if my_account is null then
    raise exception 'not_owner' using errcode = 'P0001';
  end if;

  insert into public.integrations (account_id, kind, settings)
  values (my_account, 'sharing', jsonb_build_object('disabled', not p_allowed))
  on conflict (account_id, kind) do update set settings = excluded.settings;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, detail)
  values (my_account, me, 'settings_change', 'account',
          jsonb_build_object('setting', 'sharing_allowed', 'value', p_allowed));

  return p_allowed;
end;
$$;

revoke execute on function public.save_sharing_settings(boolean) from public, anon;
grant execute on function public.save_sharing_settings(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. create_share_link: make one. APP.
-- ---------------------------------------------------------------------------
-- Who may: the person who made the note, or the account owner. The same rule as deleting one,
-- because both are things done TO a note rather than with it.
create function public.create_share_link(
  p_meeting_id uuid,
  p_include_transcript boolean default false,
  p_expires_at timestamptz default null
)
returns table (id uuid, token text, expires_at timestamptz, include_transcript boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  note public.meetings;
  new_token text;
  ends_at timestamptz;
  made uuid;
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
  if not (select private.sharing_allowed(note.account_id)) then
    raise exception 'sharing_off' using errcode = 'P0001';
  end if;

  ends_at := coalesce(p_expires_at, now() + interval '7 days');
  if ends_at <= now() then
    raise exception 'already_past' using errcode = 'P0001';
  end if;
  -- A year is the longest anybody may choose. Past that it is a link that never expires with
  -- extra steps.
  if ends_at > now() + interval '365 days' then
    raise exception 'too_far_ahead' using errcode = 'P0001';
  end if;

  new_token := replace(pg_catalog.gen_random_uuid()::text, '-', '')
            || replace(pg_catalog.gen_random_uuid()::text, '-', '');

  insert into public.share_links (account_id, meeting_id, created_by, token, include_transcript, expires_at)
  values (note.account_id, p_meeting_id, me, new_token, coalesce(p_include_transcript, false), ends_at)
  returning public.share_links.id into made;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, meeting_id, detail)
  values (note.account_id, me, 'share_create', 'share_link', made, p_meeting_id,
          jsonb_build_object('include_transcript', coalesce(p_include_transcript, false),
                             'expires_at', ends_at));

  return query
  select made, new_token, ends_at, coalesce(p_include_transcript, false);
end;
$$;

revoke execute on function public.create_share_link(uuid, boolean, timestamptz) from public, anon;
grant execute on function public.create_share_link(uuid, boolean, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. revoke_share_link: turn one off, now. APP.
-- ---------------------------------------------------------------------------
create function public.revoke_share_link(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  row_account uuid;
  row_author uuid;
  row_meeting uuid;
  already timestamptz;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select s.account_id, s.created_by, s.meeting_id, s.revoked_at
    into row_account, row_author, row_meeting, already
  from public.share_links s where s.id = p_id;
  if row_account is null or not (select private.is_account_member(row_account)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if row_author is distinct from me and not (select private.is_account_owner(row_account)) then
    raise exception 'not_yours' using errcode = 'P0001';
  end if;

  -- Turning off a link that is already off changes nothing and writes nothing, so pressing it
  -- twice does not fill the record with the same sentence.
  if already is not null then
    return;
  end if;

  update public.share_links set revoked_at = now() where id = p_id;

  insert into public.audit_log (account_id, actor_user_id, action, target_type, target_id, meeting_id)
  values (row_account, me, 'share_revoke', 'share_link', p_id, row_meeting);
end;
$$;

revoke execute on function public.revoke_share_link(uuid) from public, anon;
grant execute on function public.revoke_share_link(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. read_share_link: what a shared page is allowed to show. SERVER ONLY.
-- ---------------------------------------------------------------------------
-- THE ONE PLACE THAT DECIDES WHAT A LINK EXPOSES. It is granted to `service_role` and nothing
-- else, so the only way to reach it is the `share-view` function, which holds the server key
-- and has no login of its own.
--
-- It returns one jsonb document rather than a set of rows, so there is exactly one place where
-- the transcript is either included or not, and the function in front of it is never asked
-- what to include.
--
-- WHAT IS DELIBERATELY NOT IN IT: the note id, the account id, the file path, anybody's name
-- or email, the mind map and the chat. A page outside the login should carry nothing that
-- could be tried anywhere else.
create function public.read_share_link(p_token text)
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
        'key_points', su.key_points,
        'decisions', su.decisions,
        'open_questions', su.open_questions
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

revoke execute on function public.read_share_link(text) from public, anon, authenticated;
grant execute on function public.read_share_link(text) to service_role;

-- ---------------------------------------------------------------------------
-- 10. Three new words for the record of what happened.
-- ---------------------------------------------------------------------------
-- A text check has no "add one value", so the whole list is written out again. `note_share`
-- stays and still means "emailed a recap", which is why these three have their own words
-- rather than being folded into it.
--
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
  'share_revoke'
));

-- ---------------------------------------------------------------------------
-- 11. How often a shared page may be asked for.
-- ---------------------------------------------------------------------------
-- The number lives in the table, like every other limit, so it can be changed in the Supabase
-- dashboard without a release. There is no person behind a shared page, so this one is counted
-- against the ACCOUNT the link belongs to.
insert into public.security_settings (kind, per_person_per_hour, per_account_per_hour, description)
values ('share_view', 600, 600, 'Opening a shared note link. No login, so it is counted against the account the link belongs to.')
on conflict (kind) do nothing;

-- ---------------------------------------------------------------------------
-- 12. The app may now write down that it exported a note.
-- ---------------------------------------------------------------------------
-- `note_export` has been an allowed action on audit_log since the table was made on
-- 2026-11-21, and NOTHING HAS EVER WRITTEN ONE -- the same situation `mind_maps` was in for a
-- month. It was waiting for exporting to exist, and now it does.
--
-- It belongs on `record_my_action` rather than on `record_audit` because the file is built on
-- the device: there is no server call to hang it off. That is safe for the same reasons the
-- other three are -- the actor comes from the login and never from the request, the note has to
-- be one this person can really read, and the same action is not written twice in a minute --
-- and it is why this function hard-codes its list rather than taking one.
--
-- Everything else about the function is unchanged, and it is written out in full because
-- Postgres has no way to edit one line of a function body.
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

  -- 'note_export' added 2026-12-15 (prompt 20). Still a short, fixed list: the app can never
  -- forge a record of somebody else deleting something.
  if p_action not in ('sign_in', 'note_view', 'consent_accept', 'note_export') then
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

-- Real speaker names (prompt 21).
--
-- Deepgram hands back "Speaker 0", "Speaker 1". A note that says "Speaker 1 will send the
-- contract" is worth much less than one that says "Priya will send the contract".
--
-- THE TRANSCRIPT IS NEVER REWRITTEN. transcript_segments.speaker_label keeps saying "Speaker 0"
-- for ever, and the name is applied when the words are SHOWN and when they are SENT TO CLAUDE.
-- That makes a rename instant, free and reversible -- and it means the recording, the transcript
-- and the note can never end up disagreeing about what was actually said. Renaming the rows
-- would have been a one-way door through 60,000 lines of somebody's meetings.
--
-- A NAME BELONGS TO THE NOTE, NOT THE PERSON, exactly like a highlight (prompt 20): everybody on
-- the account sees it, because it goes into the summary, the export and the shared page.
--
-- Note on privacy, written down rather than assumed: a shared link now carries the names the
-- owner typed. That is the owner's own text about their own meeting, the same as a highlight's
-- note, and the share dialog and the help both say so. Nothing else about anybody is added --
-- still no Gyan id, no email, no account.

-- ---------------------------------------------------------------------------
-- 1. The names.
-- ---------------------------------------------------------------------------
create table public.note_speakers (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  -- Denormalised, like chunks.account_id and highlights.account_id, so the "names I have used
  -- before" lookup filters without joining meetings on every row.
  account_id uuid not null references public.accounts (id) on delete cascade,
  -- The label exactly as the transcript holds it. TEXT and not a reference to anything, for the
  -- reason chunks.first_segment_id is text: a pasted note has no transcript rows at all.
  speaker_label text not null check (btrim(speaker_label) <> '' and length(speaker_label) <= 80),
  name text not null check (btrim(name) <> '' and length(name) <= 80 and name !~ '[[:cntrl:]]'),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  -- What makes renaming a replacement rather than a pile.
  unique (meeting_id, speaker_label)
);

create index note_speakers_account_name_idx on public.note_speakers (account_id, name);

alter table public.note_speakers enable row level security;

create policy "Read speaker names of own meetings" on public.note_speakers for select to authenticated
  using ((select private.can_read_meeting(meeting_id)));

revoke all on public.note_speakers from anon, authenticated;
grant select on public.note_speakers to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Naming somebody, and taking the name back off.
-- ---------------------------------------------------------------------------
create function public.save_speaker_name(p_meeting_id uuid, p_speaker_label text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  note_account uuid;
  tidy text;
  saved uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select m.account_id into note_account from public.meetings m where m.id = p_meeting_id;
  if note_account is null or not (select private.is_account_member(note_account)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- Flattened here as well as in the app, because a name goes into a prompt and a newline in it
  -- is the one character that could forge an instruction. Same rule as a note title.
  tidy := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]+', ' ', 'g'), '\s{2,}', ' ', 'g'));
  if tidy = '' then
    raise exception 'empty_name' using errcode = 'P0001';
  end if;
  tidy := left(tidy, 80);

  if btrim(coalesce(p_speaker_label, '')) = '' then
    raise exception 'no_label' using errcode = 'P0001';
  end if;

  -- THE LABEL HAS TO BE ONE THIS NOTE REALLY HAS. Without this, a name could be hung on a label
  -- that appears nowhere, which is the same class of mistake save_highlight guards against by
  -- checking a quote really is part of the line it claims.
  if exists (select 1 from public.transcript_segments s where s.meeting_id = p_meeting_id)
     and not exists (
       select 1 from public.transcript_segments s
       where s.meeting_id = p_meeting_id and s.speaker_label = p_speaker_label
     ) then
    raise exception 'unknown_speaker' using errcode = 'P0001';
  end if;

  insert into public.note_speakers (meeting_id, account_id, speaker_label, name, created_by, updated_at)
  values (p_meeting_id, note_account, p_speaker_label, tidy, me, now())
  on conflict (meeting_id, speaker_label)
    do update set name = excluded.name, created_by = excluded.created_by, updated_at = now()
  returning id into saved;

  return saved;
end;
$$;

create function public.clear_speaker_name(p_meeting_id uuid, p_speaker_label text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  note_account uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select m.account_id into note_account from public.meetings m where m.id = p_meeting_id;
  if note_account is null or not (select private.is_account_member(note_account)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  delete from public.note_speakers ns
  where ns.meeting_id = p_meeting_id and ns.speaker_label = p_speaker_label;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The names this account uses often.
--
-- NO NEW TABLE for this. "Remember the names the person uses often" falls straight out of the
-- rows above, grouped. These are names SOMEBODY TYPED -- never anything read from a calendar,
-- which Gyan stores none of.
-- ---------------------------------------------------------------------------
create function public.speaker_name_suggestions(p_account_id uuid, p_limit integer default 8)
returns table (name text, times_used bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select ns.name, count(*) as times_used
  from public.note_speakers ns
  where ns.account_id = p_account_id
    and (select private.is_account_member(p_account_id))
  group by ns.name
  order by count(*) desc, max(ns.updated_at) desc
  limit least(greatest(coalesce(p_limit, 8), 1), 25);
$$;

revoke execute on function public.save_speaker_name(uuid, text, text) from public, anon;
grant   execute on function public.save_speaker_name(uuid, text, text) to authenticated;
revoke execute on function public.clear_speaker_name(uuid, text) from public, anon;
grant   execute on function public.clear_speaker_name(uuid, text) to authenticated;
revoke execute on function public.speaker_name_suggestions(uuid, integer) from public, anon;
grant   execute on function public.speaker_name_suggestions(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The shared page uses the names too.
--
-- Recreated a second time in one round, which is worth a word: the templates migration added
-- `sections` to the summary an hour before this, and a shared page that drew "Priya" in the
-- summary and "Speaker 1" in the transcript below it would be the one place the rename looked
-- broken. Two small replacements, each stating its own reason, beats one that does two jobs.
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
    -- The names the owner typed, so the shared page cannot say "Priya" in the summary and
    -- "Speaker 1" three lines further down. It is the owner's own text about their own
    -- meeting, like a highlight's note; the share dialog says so before a link is made.
    'speakers', coalesce((
      select jsonb_object_agg(ns.speaker_label, ns.name)
      from public.note_speakers ns where ns.meeting_id = note.id
    ), '{}'::jsonb),
    'transcript', case when link.include_transcript then coalesce((
      select jsonb_agg(jsonb_build_object(
        'speaker_label', coalesce(ns.name, t.speaker_label), 'start_ms', t.start_ms, 'text', t.text
      ) order by t.start_ms)
      from public.transcript_segments t
      left join public.note_speakers ns
        on ns.meeting_id = t.meeting_id and ns.speaker_label = t.speaker_label
      where t.meeting_id = note.id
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

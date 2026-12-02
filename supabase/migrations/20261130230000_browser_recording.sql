-- Recording a meeting from the browser, with no bot.
--
-- WHAT IS DIFFERENT ABOUT THIS SOURCE, and why it needs its own doors rather than reusing
-- create_note. An upload is one thing arriving in one go: make the note, send the file, queue it.
-- A browser recording is a note that exists for an HOUR before its file does. The audio arrives
-- in five-second pieces while the person is still in the call, each piece uploaded as it is made
-- so that closing the tab or losing the connection cannot lose the meeting.
--
-- That gives three things create_note cannot express:
--
--   1. The note must exist, and the monthly limit must be checked, BEFORE any audio exists.
--      Somebody at their limit has to be told now, not after recording for fifty minutes.
--   2. The consent given for THIS recording has to be written in the same breath as the note, or
--      there is a window in which a recording exists with no record of what was agreed.
--   3. Something has to keep count of the pieces as they land, because that count is what makes
--      an interrupted recording recoverable, and it is also where plans.max_meeting_minutes is
--      enforced on the server side.
--
-- So create_note is deliberately NOT touched. Its path-climbing check (20261121110000) is the
-- most security-sensitive function in the project and this feature has no business widening it.
--
-- WHAT IS REUSED, WHICH IS ALMOST EVERYTHING. The status 'recording' already exists, from the
-- bot. The moment the pieces are joined the note becomes 'queued', which is exactly where an
-- upload starts, so transcribe, summarize, chat, translation and recap carry on unchanged and
-- not one of them knows this source exists.

-- ---------------------------------------------------------------------------
-- 1. A fifth source.
-- ---------------------------------------------------------------------------
-- 'phone' has been in this list since the first migration and is still not built. 'browser' is
-- the one being built now: recorded by the person's own browser, no bot in the call.
alter table public.meetings drop constraint if exists meetings_source_check;
alter table public.meetings add constraint meetings_source_check
  check (source in ('upload', 'phone', 'bot', 'browser', 'text'));

-- ---------------------------------------------------------------------------
-- 2. browser_recordings: one row per browser-recorded note.
-- ---------------------------------------------------------------------------
-- A side table, not more columns on meetings, for the same reason meeting_bots is one
-- (docs/decisions.md, 2026-11-25): every column here is meaningless for an upload, a phone
-- recording and pasted text.
create table public.browser_recordings (
  meeting_id uuid primary key references public.meetings (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  -- Nullable with the same delete rule meetings.created_by was given on 2026-11-19: a note has
  -- to be able to outlive the person who made it, or deleting somebody becomes impossible.
  recorded_by uuid references public.profiles (id) on delete set null,

  -- THE CONSENT GIVEN FOR THIS RECORDING, and the exact words it was given to.
  --
  -- On this row rather than in consent_records, because consent_records is unique on
  -- (person, version) -- right for a one-off notice, wrong for a statement about one particular
  -- call. The founder chose on 2026-11-30 to ask before EVERY recording, which is stricter than
  -- the bot (per meeting, but a bot is one meeting) and stricter than this prompt asked for.
  --
  -- The fingerprint is here because a version number is something a person types and could
  -- forget to raise, while a fingerprint is worked out from the words themselves and cannot
  -- disagree with what was on the screen.
  consent_version text not null,
  consent_text_hash text not null,
  consented_at timestamptz not null default now(),

  -- How many five-second pieces have reached storage, and how much audio they hold. These are
  -- what make an interrupted recording recoverable: the pieces are already in the bucket, so
  -- finishing one later is a matter of joining what is there.
  parts_uploaded integer not null default 0 check (parts_uploaded >= 0),
  seconds_recorded numeric not null default 0 check (seconds_recorded >= 0),
  last_part_at timestamptz,

  -- What the browser actually produced. Recorded rather than assumed, because the container
  -- decides how the pieces are joined and what Deepgram is handed.
  mime_type text not null,

  -- What the plan allowed when recording started. Kept so a later change to the plan cannot
  -- rewrite history, the same reason meeting_bots.max_minutes is kept.
  max_minutes integer check (max_minutes is null or max_minutes > 0),

  -- Set when the person pressed Stop, or when the length limit stopped it for them. Null means
  -- the recording is still going, or the tab was closed and nobody has finished it yet.
  finished_at timestamptz,
  -- Why it stopped, in the app's own words. 'stopped' | 'limit' | 'interrupted'.
  finished_reason text check (finished_reason is null
    or finished_reason in ('stopped', 'limit', 'interrupted')),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- For the "is anything still recording?" read Home does on the way in.
create index browser_recordings_live_idx
  on public.browser_recordings (account_id, created_at)
  where finished_at is null;

alter table public.browser_recordings enable row level security;

-- Everybody on the account may read it, the same rule the notes themselves follow.
create policy "Read browser recordings of own accounts" on public.browser_recordings
  for select to authenticated using ((select private.is_account_member(account_id)));

revoke all on public.browser_recordings from anon, authenticated;
grant select on public.browser_recordings to authenticated;

-- ---------------------------------------------------------------------------
-- 3. start_browser_recording: the note and the consent, in one step.
-- ---------------------------------------------------------------------------
-- App-callable, like create_note and unlike start_bot_note. A bot is started by a server
-- function because an outside service has to be called; a browser recording is started by the
-- browser itself, and routing it through a server call would mean a recording could not begin
-- while the connection was briefly unavailable.
--
-- THE CONSENT CHECK HERE IS "NOT BLANK", NOT "IS THE CURRENT WORDING". That is on purpose and
-- the reasoning is written down rather than left to be guessed at. Pinning the expected
-- fingerprint in SQL would mean a lawyer rewording a DRAFT sentence needs a database migration,
-- and it would silently refuse every recording until that migration was pushed. Instead the
-- version and the fingerprint are verified against the shipped wording by the join-recording
-- function before the note is ever queued, so a recording made against stale or forged wording
-- never becomes a note. Blank is refused outright here, because a row with no consent on it must
-- not be creatable at all.
create function public.start_browser_recording(
  p_meeting_id uuid,
  p_account_id uuid,
  p_file_path text,
  p_title text,
  p_consent_version text,
  p_consent_hash text,
  p_mime text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed integer;
begin
  if (select auth.uid()) is null or not (select private.is_account_member(p_account_id)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if coalesce(btrim(p_consent_version), '') = '' or coalesce(btrim(p_consent_hash), '') = '' then
    raise exception 'no_consent' using errcode = 'P0001';
  end if;
  if pg_catalog.length(p_consent_version) > 40 or pg_catalog.length(p_consent_hash) > 128 then
    raise exception 'no_consent' using errcode = 'P0001';
  end if;

  if coalesce(btrim(p_mime), '') = '' or pg_catalog.length(p_mime) > 80 then
    raise exception 'bad_mime' using errcode = 'P0001';
  end if;

  -- The same path rule create_note enforces, and for the same reason: the join-recording
  -- function reads these paths with the service key, which skips every storage rule.
  if p_file_path is null
     or p_file_path not like (p_account_id::text || '/' || p_meeting_id::text || '/%')
     or p_file_path ~ '(^|/)\.{1,2}(/|$)'
     or p_file_path like '%//%'
     or p_file_path like '%\\%'
     or p_file_path like '/%' then
    raise exception 'bad_file_path' using errcode = 'P0001';
  end if;

  -- CHECKED NOW, BEFORE A SECOND IS RECORDED. A recording counts as one meeting exactly like an
  -- upload, so somebody at their limit must be told before they spend an hour in a call.
  perform private.assert_under_limit(p_account_id);

  select p.max_meeting_minutes into allowed
  from public.accounts a
  join public.plans p on p.id = a.plan_id
  where a.id = p_account_id;

  insert into public.meetings (id, account_id, created_by, title, source, status, file_path)
  values (p_meeting_id, p_account_id, (select auth.uid()), nullif(btrim(p_title), ''),
          'browser', 'recording', p_file_path);

  insert into public.browser_recordings
    (meeting_id, account_id, recorded_by, consent_version, consent_text_hash, mime_type, max_minutes)
  values (p_meeting_id, p_account_id, (select auth.uid()), btrim(p_consent_version),
          btrim(p_consent_hash), btrim(p_mime), allowed);

  -- Handed straight back, so the screen can count down to the limit without a second round trip.
  return allowed;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. record_recording_part: a piece landed.
-- ---------------------------------------------------------------------------
-- Returns the plan's limit in minutes when the recording has passed it, and null while it has
-- not -- the same shape and the same meaning as private.over_meeting_limit, so the screen gets
-- one answer it can act on rather than having to work the arithmetic out itself.
--
-- MOVES FORWARD ONLY. The count and the seconds are sent as totals rather than increments, so a
-- retried call after a flaky connection cannot double-count, and an answer that arrives out of
-- order cannot wind the count backwards.
create function public.record_recording_part(
  p_meeting_id uuid,
  p_parts integer,
  p_seconds numeric
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.browser_recordings;
begin
  select * into rec from public.browser_recordings br where br.meeting_id = p_meeting_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select auth.uid()) is null or not (select private.is_account_member(rec.account_id)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if rec.finished_at is not null then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;

  update public.browser_recordings br
  set parts_uploaded = greatest(br.parts_uploaded, coalesce(p_parts, 0)),
      seconds_recorded = greatest(br.seconds_recorded, coalesce(p_seconds, 0)),
      last_part_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where br.meeting_id = p_meeting_id;

  return private.over_meeting_limit(rec.account_id, coalesce(p_seconds, 0));
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. finish_browser_recording: Recording -> Uploading.
-- ---------------------------------------------------------------------------
-- Pressed Stop, stopped by the length limit, or picked up again after the tab was closed. The
-- note is not queued here: the pieces still have to be joined into one file, and that is the
-- join-recording function's job, running with the service key.
create function public.finish_browser_recording(p_meeting_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.browser_recordings;
begin
  select * into rec from public.browser_recordings br where br.meeting_id = p_meeting_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select auth.uid()) is null or not (select private.is_account_member(rec.account_id)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- Finishing twice is not an error. The tab closing and the person pressing Stop can both
  -- happen, and a second call must not refuse a recording that is already safely on its way.
  update public.browser_recordings br
  set finished_at = coalesce(br.finished_at, pg_catalog.now()),
      finished_reason = coalesce(br.finished_reason, p_reason),
      updated_at = pg_catalog.now()
  where br.meeting_id = p_meeting_id;

  update public.meetings m
  set status = 'uploading', error_message = null
  where m.id = p_meeting_id and m.status = 'recording';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. browser_recording_ready: Uploading -> Queued, with the joined file.
-- ---------------------------------------------------------------------------
-- The server's alone. Modelled on bot_recording_ready, minus the ai_usage row: there is no
-- vendor to pay for a browser recording. Deepgram's cost is written by finish_transcription as
-- it is for every other source.
create function public.browser_recording_ready(
  p_meeting_id uuid,
  p_file_path text,
  p_seconds numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.browser_recordings;
begin
  select * into rec from public.browser_recordings br where br.meeting_id = p_meeting_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  if p_file_path is null
     or p_file_path not like (rec.account_id::text || '/' || p_meeting_id::text || '/%')
     or p_file_path ~ '(^|/)\.{1,2}(/|$)'
     or p_file_path like '%//%'
     or p_file_path like '%\\%'
     or p_file_path like '/%' then
    raise exception 'bad_file_path' using errcode = 'P0001';
  end if;

  update public.browser_recordings br
  set seconds_recorded = greatest(br.seconds_recorded, coalesce(p_seconds, 0)),
      finished_at = coalesce(br.finished_at, pg_catalog.now()),
      updated_at = pg_catalog.now()
  where br.meeting_id = p_meeting_id;

  update public.meetings m
  set status = 'queued', error_message = null, file_path = p_file_path
  where m.id = p_meeting_id and m.status in ('recording', 'uploading');
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. fail_browser_recording: it cannot be made into a note.
-- ---------------------------------------------------------------------------
-- Both the app and the server need this one. The app fails a recording that never got any
-- sound; the server fails one whose pieces cannot be joined. A failed note never counts toward
-- the month, which is why no usage row is touched here.
--
-- The member check is skipped for the service key, which is the only caller that has no login.
-- That is the same shape claim_transcription and the other trusted-internal doors already use.
create function public.fail_browser_recording(p_meeting_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.browser_recordings;
begin
  select * into rec from public.browser_recordings br where br.meeting_id = p_meeting_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select auth.uid()) is not null
     and not (select private.is_account_member(rec.account_id)) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if (select auth.uid()) is null and pg_catalog.current_setting('role', true) <> 'service_role' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  update public.browser_recordings br
  set finished_at = coalesce(br.finished_at, pg_catalog.now()),
      updated_at = pg_catalog.now()
  where br.meeting_id = p_meeting_id;

  update public.meetings m
  set status = 'failed', error_message = pg_catalog.left(coalesce(p_message, ''), 300)
  where m.id = p_meeting_id and m.status in ('recording', 'uploading');
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Who may run what.
-- ---------------------------------------------------------------------------
revoke execute on function public.start_browser_recording(uuid, uuid, text, text, text, text, text)
  from public, anon;
grant execute on function public.start_browser_recording(uuid, uuid, text, text, text, text, text)
  to authenticated;

revoke execute on function public.record_recording_part(uuid, integer, numeric) from public, anon;
grant execute on function public.record_recording_part(uuid, integer, numeric) to authenticated;

revoke execute on function public.finish_browser_recording(uuid, text) from public, anon;
grant execute on function public.finish_browser_recording(uuid, text) to authenticated;

-- The server's alone. The app can never queue a note it has not had joined for it.
revoke execute on function public.browser_recording_ready(uuid, text, numeric)
  from public, anon, authenticated;
grant execute on function public.browser_recording_ready(uuid, text, numeric) to service_role;

revoke execute on function public.fail_browser_recording(uuid, text) from public, anon;
grant execute on function public.fail_browser_recording(uuid, text) to authenticated, service_role;

-- A NOTE ON greatest(). Every function here pins search_path = '', so almost every call has to
-- be schema-qualified. greatest() and least() are the exception: they are SQL constructs rather
-- than functions in pg_catalog, so pg_catalog.greatest() does not exist and writing it refuses
-- every piece at runtime. Found by npm run check:db, which is the only thing that would have.

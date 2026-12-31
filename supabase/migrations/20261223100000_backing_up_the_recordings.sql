-- Keeping track of which recordings have been copied somewhere Supabase does not control.
--
-- THE PROBLEM THIS EXISTS FOR, in Supabase's own words, on their backups page, about every plan
-- they sell including Enterprise:
--
--     "Database backups do not include objects you store via the Storage API, as the database
--      only includes metadata about these objects."
--
--     "Restoring an old backup does not restore objects you deleted after that backup."
--
-- Gyan keeps every recording and every uploaded file in the `notes-files` bucket. So on the day a
-- restore is needed, the daily backup brings back the ROW that says a recording exists and the
-- recording itself stays deleted. That is worse than a clean failure: the app shows a note with a
-- player that cannot play, and the person is told their meeting is there when it is not.
--
-- docs/launch-checklist.md has listed this since it was written as one of three things with "no
-- owner and no date", and the only item on the whole list that cannot be fixed afterwards. This
-- is the database half of fixing it. The other half is the `backup-files` server function, which
-- does the copying, and the nightly job in docs/runbook.md that wakes it up.
--
-- WHAT IS DELIBERATELY NOT HERE. No recording is copied BY this file. Databases cannot reach
-- storage, which is the whole reason the recordings were never covered in the first place. All
-- this does is remember what has been copied, so that a nightly run costs one request per NEW
-- file rather than re-uploading the whole bucket every night.

-- ---------------------------------------------------------------------------
-- 1. What has been copied, and when.
-- ---------------------------------------------------------------------------
-- In `private`, not `public`. Nothing in the app ever reads this and nobody signed in has any
-- business seeing a list of every file in the system -- which is what this table is.
create table if not exists private.file_backups (
  object_id         uuid primary key,
  bucket            text        not null,
  path              text        not null,
  size              bigint      not null,
  -- The source's own last-modified time at the moment it was copied. A file replaced in place
  -- gets a newer one, which is how the next run knows to copy it again.
  source_updated_at timestamptz not null,
  copied_at         timestamptz not null default now(),
  -- What the store said back. Kept so a copy can be spot-checked against the original without
  -- downloading either of them.
  remote_etag       text
);

comment on table private.file_backups is
  'One row per file already copied off Supabase Storage. Written only by the backup-files server function.';

create index if not exists file_backups_copied_at_idx on private.file_backups (copied_at desc);

-- ---------------------------------------------------------------------------
-- 2. Which files still need copying.
-- ---------------------------------------------------------------------------
-- A file needs copying if it has never been copied, or if it has changed since it was.
--
-- THE LIMIT IS NOT OPTIONAL AND NOT A ROUND NUMBER FOR ITS OWN SAKE. A server function has a
-- wall-clock budget, and each file here is a download and an upload. A run that tried to do the
-- whole bucket would be killed part way through, having copied some unknowable prefix of it --
-- and because nothing would have been written down, the next run would start again from the
-- beginning and be killed in the same place for ever. Taking a bounded bite and recording each
-- one as it lands means a run that dies has still made progress.
--
-- Oldest first, so the backlog drains in a predictable order rather than by whatever the planner
-- felt like.
create or replace function private.files_needing_backup(p_limit int default 200)
returns table (object_id uuid, path text, size bigint, source_updated_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  select o.id,
         o.name,
         coalesce((o.metadata ->> 'size')::bigint, 0),
         coalesce(o.updated_at, o.created_at)
    from storage.objects o
    left join private.file_backups b on b.object_id = o.id
   where o.bucket_id = 'notes-files'
     and (
       b.object_id is null
       or coalesce(o.updated_at, o.created_at) > b.source_updated_at
     )
   order by coalesce(o.updated_at, o.created_at) asc
   limit greatest(1, least(p_limit, 1000));
$$;

revoke execute on function private.files_needing_backup(int) from public, anon, authenticated;
grant execute on function private.files_needing_backup(int) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Writing down that one file is safely elsewhere.
-- ---------------------------------------------------------------------------
-- Called once per file, as it lands, rather than once per run. See the note above about a run
-- that is killed part way through.
create or replace function private.record_file_backup(
  p_object_id uuid,
  p_path text,
  p_size bigint,
  p_source_updated_at timestamptz,
  p_etag text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.file_backups (object_id, bucket, path, size, source_updated_at, copied_at, remote_etag)
  values (p_object_id, 'notes-files', p_path, p_size, p_source_updated_at, now(), p_etag)
  on conflict (object_id) do update
    set path              = excluded.path,
        size              = excluded.size,
        source_updated_at = excluded.source_updated_at,
        copied_at         = excluded.copied_at,
        remote_etag       = excluded.remote_etag;
$$;

revoke execute on function private.record_file_backup(uuid, text, bigint, timestamptz, text) from public, anon, authenticated;
grant execute on function private.record_file_backup(uuid, text, bigint, timestamptz, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. One question, answerable in plain words: are the recordings backed up?
-- ---------------------------------------------------------------------------
-- This is the thing to look at before trusting the backup, and the thing the runbook tells the
-- founder to run. A backup nobody has ever looked at is a belief, not a backup.
create or replace function private.backup_health()
returns table (
  files_in_storage    bigint,
  files_copied        bigint,
  files_waiting       bigint,
  bytes_waiting       bigint,
  oldest_waiting      timestamptz,
  last_copy_at        timestamptz
)
language sql
security definer
set search_path = ''
as $$
  with source as (
    select o.id,
           coalesce((o.metadata ->> 'size')::bigint, 0) as size,
           coalesce(o.updated_at, o.created_at) as changed_at
      from storage.objects o
     where o.bucket_id = 'notes-files'
  ),
  waiting as (
    select s.*
      from source s
      left join private.file_backups b on b.object_id = s.id
     where b.object_id is null or s.changed_at > b.source_updated_at
  )
  select (select count(*) from source),
         (select count(*) from private.file_backups),
         (select count(*) from waiting),
         (select coalesce(sum(size), 0) from waiting),
         (select min(changed_at) from waiting),
         (select max(copied_at) from private.file_backups);
$$;

revoke execute on function private.backup_health() from public, anon, authenticated;
grant execute on function private.backup_health() to service_role;

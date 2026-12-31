-- Three public doors for the recordings backup, because it could never be called.
--
-- WHAT WAS WRONG. `supabase/functions/backup-files` asked the database for its work through
-- `.schema('private')`. The Supabase API exposes two schemas, `public` and `graphql_public`, and
-- `private` is not one of them -- deliberately, which is the whole point of the name. So every
-- call the function made came back as:
--
--     {"code":"PGRST106","message":"Invalid schema: private",
--      "hint":"Only the following schemas are exposed: public, graphql_public"}
--
-- MEASURED IN BOTH PROJECTS on 31 December rather than assumed. Production answered
-- `files_needing_backup_failed: Invalid schema: private`. The test project, asked directly,
-- answered PGRST106 with the list of exposed schemas above. **So the nightly recordings backup
-- had never completed a single run anywhere** since it was written on 23 December, and
-- docs/progress.md's claim that it "copies the bucket nightly" was never true of either project.
--
-- WHY THE TESTS DID NOT CATCH IT. They check the request signing, which was never the broken
-- part, and they check it well -- against Amazon's own published vector. Nothing ever called the
-- function end to end, because doing so needs an off-site store, and until tonight there was not
-- one. A unit test cannot find a door that is locked in a place it never visits.
--
-- WHY A WRAPPER AND NOT AN EXPOSED SCHEMA. Adding `private` to the API's exposed schemas is one
-- setting and would have fixed this in a minute. It would also have put every private helper that
-- a logged-in person may execute -- `ask_query`, `can_use_file_path`, `seats_used`,
-- `chat_questions_left` -- straight onto the public API, because
-- 20261116220100_row_level_security.sql grants `usage on schema private to authenticated`. That
-- is a very wide door opened to fix one latch, and it would have been invisible afterwards.
--
-- This is the pattern 20261120100000_security_baseline.sql already set for `check_rate_limit`,
-- and its comment says it in one line: only public functions can be called over the API. The work
-- stays in `private`, where other database functions can still use it from the inside, and a thin
-- public door exists for our own server to knock on.
--
-- SERVER ONLY. Every function below is revoked from anon and authenticated and granted to
-- `service_role` alone -- the key only our own server functions hold. Nobody signed in can call
-- any of these, and that matters: between them they list every file in the system.

-- ---------------------------------------------------------------------------
-- 1. What still needs copying.
-- ---------------------------------------------------------------------------
create or replace function public.files_needing_backup(p_limit int default 200)
returns table (object_id uuid, path text, size bigint, source_updated_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  select * from private.files_needing_backup(p_limit);
$$;

revoke execute on function public.files_needing_backup(int) from public, anon, authenticated;
grant execute on function public.files_needing_backup(int) to service_role;

comment on function public.files_needing_backup(int) is
  'Server-only door to private.files_needing_backup. The API cannot reach the private schema.';

-- ---------------------------------------------------------------------------
-- 2. Writing down that one file is safely elsewhere.
-- ---------------------------------------------------------------------------
create or replace function public.record_file_backup(
  p_object_id uuid,
  p_path text,
  p_size bigint,
  p_source_updated_at timestamptz,
  p_etag text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.record_file_backup(p_object_id, p_path, p_size, p_source_updated_at, p_etag);
end;
$$;

revoke execute on function public.record_file_backup(uuid, text, bigint, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.record_file_backup(uuid, text, bigint, timestamptz, text)
  to service_role;

comment on function public.record_file_backup(uuid, text, bigint, timestamptz, text) is
  'Server-only door to private.record_file_backup. Called once per file, as it lands.';

-- ---------------------------------------------------------------------------
-- 3. Are the recordings backed up?
-- ---------------------------------------------------------------------------
create or replace function public.backup_health()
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
  select * from private.backup_health();
$$;

revoke execute on function public.backup_health() from public, anon, authenticated;
grant execute on function public.backup_health() to service_role;

comment on function public.backup_health() is
  'Server-only door to private.backup_health. The runbook tells the founder to run the private one in the SQL editor, which still works.';

-- Stand-ins for the parts Supabase provides, so the migrations can be applied to a
-- plain Postgres and checked. Not part of the project; validation only.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator noinherit login password 'x'; end if;
end $$;
grant anon, authenticated, service_role to authenticator;

-- Supabase provides this schema on every project and puts extensions in it. The migrations
-- enable pgvector into it, so it has to exist before they run.
create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role;

create schema if not exists auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  -- varchar(255), NOT text, because that is what Supabase really declares -- and the difference
  -- is not cosmetic. A function that promises `returns table (email text)` and hands back this
  -- column is refused by Postgres with "structure of query does not match function result
  -- type". With `text` here, every such function passed this check and then failed on the real
  -- project, which is exactly what happened to `reminders_due` on 22 December: 374 checks green
  -- and the sweep dead. A stand-in that is kinder than the real thing is worse than no
  -- stand-in, because it manufactures confidence.
  email varchar(255) unique,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Supabase reads the signed-in person from the request. Here it is a session setting so
-- the checks can be driven by hand.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

create schema if not exists storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz not null default now(),
  -- The real storage.objects has this and this stand-in did not, which is the sort of gap that
  -- makes a local check pass and the real push fail. Added 2026-12-23 when the recordings backup
  -- needed to ask "has this file changed since it was copied?", a question only this column can
  -- answer. A file replaced in place keeps its id and its created_at and gets a new updated_at.
  updated_at timestamptz not null default now(),
  metadata jsonb
);
alter table storage.objects enable row level security;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant select on auth.users to service_role;
grant all on storage.objects, storage.buckets to authenticated, service_role;

-- Supabase grants these by default on new objects in public; migration 2 takes them away
-- again. Recreating that starting point so the revoke is really exercised.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

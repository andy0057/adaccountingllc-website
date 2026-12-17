-- AD Accounting client portal: database schema.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Every client-facing table has row-level security (RLS): a signed-in user can
-- only read rows for the clients they are a member of, and only after
-- completing two-step sign-in (MFA, "aal2"). All writes go through the
-- server with the service key, after the server checks the user is an admin.

create extension if not exists pgcrypto;

-- One row per person who can sign in. is_admin = Andrew (and staff he adds).
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- One row per business whose books are in the portal.
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  book_key text unique,              -- key from the Client Books bundle (e.g. "apex")
  entity_type text,                  -- sole, smllc, partnership, scorp
  settings jsonb not null default '{}'::jsonb,  -- categories, trucks, toggles
  is_sample boolean not null default false,     -- made-up test data
  synced_at timestamptz,
  created_at timestamptz not null default now()
);

-- Which people can see which client's books.
create table if not exists public.client_members (
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'viewer' check (role in ('viewer', 'owner')),
  created_at timestamptz not null default now(),
  primary key (client_id, user_id)
);

-- Every record from a client's book, one row each, kept as the book stored it.
create table if not exists public.book_records (
  client_id uuid not null references public.clients(id) on delete cascade,
  collection text not null check (collection in
    ('entries','invoices','materials','labor','subs','equity','reserve','trips','fuel','places')),
  id text not null,
  date text,                         -- YYYY-MM-DD when the record has one
  record jsonb not null,
  primary key (client_id, collection, id)
);
create index if not exists book_records_client_date on public.book_records (client_id, collection, date);

-- Who did what, when. Kept for the FTC Safeguards Rule.
create table if not exists public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid,
  client_id uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists audit_log_at on public.audit_log (at desc);

-- Helpers -------------------------------------------------------------------
create or replace function public.mfa_ok() returns boolean
language sql stable as $$ select coalesce((auth.jwt() ->> 'aal') = 'aal2', false) $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.is_admin)
$$;

create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.client_members m where m.client_id = c and m.user_id = auth.uid())
$$;

-- Row-level security ----------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.client_members enable row level security;
alter table public.book_records enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select to authenticated
  using (user_id = auth.uid() or (public.mfa_ok() and public.is_admin()));

drop policy if exists "member clients" on public.clients;
create policy "member clients" on public.clients for select to authenticated
  using (public.mfa_ok() and (public.is_admin() or public.is_member(id)));

drop policy if exists "own memberships" on public.client_members;
create policy "own memberships" on public.client_members for select to authenticated
  using (public.mfa_ok() and (user_id = auth.uid() or public.is_admin()));

drop policy if exists "member records" on public.book_records;
create policy "member records" on public.book_records for select to authenticated
  using (public.mfa_ok() and (public.is_admin() or public.is_member(client_id)));

drop policy if exists "write own audit" on public.audit_log;
create policy "write own audit" on public.audit_log for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "admin reads audit" on public.audit_log;
create policy "admin reads audit" on public.audit_log for select to authenticated
  using (public.mfa_ok() and public.is_admin());

-- No insert/update/delete policies on clients, members or records: only the
-- server (service key) can change them. Audit rows can never be edited.
revoke update, delete on public.audit_log from authenticated, anon;

-- Create a profile row automatically when someone is invited.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, email) values (new.id, new.email)
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Table permissions. Newer Supabase projects don't grant these automatically;
-- row-level security above still decides which rows each person sees.
grant usage on schema public to authenticated, service_role;
grant select on public.profiles, public.clients, public.client_members, public.book_records to authenticated;
grant insert on public.audit_log to authenticated;
grant usage, select on sequence public.audit_log_id_seq to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function public.mfa_ok(), public.is_admin(), public.is_member(uuid) to authenticated, service_role;

-- Client editing and the change log live in 002_client_edits.sql (run it next).

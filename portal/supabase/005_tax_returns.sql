-- AD Accounting: "Request a copy of my tax return" (public page on the website).
-- Run once in Supabase after 004_lock_periods.sql: SQL Editor > New query > paste > Run.
-- Nothing here can be read or changed from a browser. Only the portal's server
-- (service key) touches these tables and the "returns" bucket, after it checks
-- that the person is you (admin + two-step sign-in) or, for the public form,
-- that every detail matches.

-- People who can request a return copy. Separate from portal businesses.
create table if not exists public.return_clients (
  id uuid primary key default gen_random_uuid(),
  first_name text not null default '',
  last_name text not null,
  spouse_last_name text,             -- optional: a joint return where the spouse's last name differs
  zip text not null,                 -- 5 digits
  email text not null,               -- the ONLY address a return is ever sent to
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists return_clients_email on public.return_clients (lower(email));

-- One locked PDF per client per tax year, kept in the private "returns" bucket.
create table if not exists public.tax_returns (
  client_id uuid not null references public.return_clients(id) on delete cascade,
  tax_year int not null check (tax_year between 2000 and 2100),
  path text not null,
  size_bytes int,
  uploaded_at timestamptz not null default now(),
  primary key (client_id, tax_year)
);

-- Every request from the public form, matched or not.
create table if not exists public.return_requests (
  id bigserial primary key,
  at timestamptz not null default now(),
  ip text,
  email_typed text,
  last_name_typed text,
  zip_typed text,
  tax_year int,
  result text not null,              -- sent, no_match, no_return, limited_ip, limited_client, robot_check, paused, test_mode, error
  client_id uuid references public.return_clients(id) on delete set null,
  sent_to text
);
create index if not exists return_requests_at on public.return_requests (at desc);
create index if not exists return_requests_ip on public.return_requests (ip, at desc);
create index if not exists return_requests_client on public.return_requests (client_id, at desc);

-- On/off switch for the public page (off until you turn it on in Admin > Returns).
create table if not exists public.return_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.return_settings (id, enabled) values (1, false) on conflict (id) do nothing;

-- Row-level security on, with no policies: browsers get nothing.
alter table public.return_clients enable row level security;
alter table public.tax_returns enable row level security;
alter table public.return_requests enable row level security;
alter table public.return_settings enable row level security;
revoke all on public.return_clients, public.tax_returns, public.return_requests, public.return_settings from anon, authenticated;
grant all on public.return_clients, public.tax_returns, public.return_requests, public.return_settings to service_role;
grant usage, select on sequence public.return_requests_id_seq to service_role;

-- Private bucket for the locked PDFs. PDFs only, up to 20 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('returns', 'returns', false, 20971520, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

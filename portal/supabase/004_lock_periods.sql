-- AD Accounting client portal: close the books through a date.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
-- Clients can't add, change or delete anything dated on or before this date.
alter table public.clients add column if not exists locked_through date;

-- AD Accounting client portal: receipt photos and PDFs.
-- Run once in Supabase after 002_client_edits.sql: SQL Editor > New query > paste > Run.
-- A private storage bucket. Nobody can read or write it directly; the portal's
-- server checks the person belongs to the business, then hands out a
-- short-lived link for that one file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

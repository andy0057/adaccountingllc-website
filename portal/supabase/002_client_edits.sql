-- AD Accounting client portal: let clients add and change their own entries,
-- with a change log Andrew can review. Run once in Supabase after schema.sql:
-- Dashboard > SQL Editor > New query > paste > Run. Safe to run again.

-- Every add, edit or delete of a book record, with the before and after.
create table if not exists public.book_changes (
  id bigserial primary key,
  at timestamptz not null default now(),
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid,
  user_email text,
  collection text not null,
  record_id text not null,
  action text not null check (action in ('add', 'edit', 'delete')),
  before jsonb,
  after jsonb,
  reviewed_at timestamptz,
  reviewed_by uuid
);
create index if not exists book_changes_client_at on public.book_changes (client_id, at desc);
create index if not exists book_changes_unreviewed on public.book_changes (at desc) where reviewed_at is null;

alter table public.book_changes enable row level security;
-- Andrew sees every change; a client sees the history of their own business.
drop policy if exists "read changes" on public.book_changes;
create policy "read changes" on public.book_changes for select to authenticated
  using (public.mfa_ok() and (public.is_admin() or public.is_member(client_id)));
grant select on public.book_changes to authenticated;
revoke insert, update, delete on public.book_changes from authenticated, anon;
grant all on public.book_changes to service_role;
grant all on sequence public.book_changes_id_seq to service_role;

-- Makes one change and logs it in the same step, so a change can never be
-- saved without its log row. Only the server (service key) may call it, after
-- it has checked that the person belongs to this business.
create or replace function public.apply_book_change(
  p_client uuid, p_user uuid, p_email text, p_collection text,
  p_id text, p_action text, p_record jsonb
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_change bigint;
begin
  select record into v_before from public.book_records
    where client_id = p_client and collection = p_collection and id = p_id for update;

  if p_action = 'add' then
    if found then raise exception 'record already exists'; end if;
    v_after := p_record;
    insert into public.book_records (client_id, collection, id, date, record)
      values (p_client, p_collection, p_id, p_record ->> 'date', p_record);
  elsif p_action = 'edit' then
    if not found or coalesce((v_before ->> 'deleted')::boolean, false) then raise exception 'record not found'; end if;
    v_after := p_record;
    update public.book_records set record = p_record, date = p_record ->> 'date'
      where client_id = p_client and collection = p_collection and id = p_id;
  elsif p_action = 'delete' then
    if not found or coalesce((v_before ->> 'deleted')::boolean, false) then raise exception 'record not found'; end if;
    -- Kept, marked deleted, so nothing is ever lost.
    v_after := v_before || jsonb_build_object('deleted', true) || coalesce(p_record, '{}'::jsonb);
    update public.book_records set record = v_after
      where client_id = p_client and collection = p_collection and id = p_id;
  else
    raise exception 'unknown action';
  end if;

  insert into public.book_changes (client_id, user_id, user_email, collection, record_id, action, before, after)
    values (p_client, p_user, p_email, p_collection, p_id, p_action, v_before, v_after)
    returning id into v_change;
  return v_change;
end $$;
revoke execute on function public.apply_book_change(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.apply_book_change(uuid, uuid, text, text, text, text, jsonb) to service_role;

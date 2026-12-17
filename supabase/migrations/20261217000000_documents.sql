-- Documents synced between a user's devices (docs/accounts-and-sync-proposal.md §5).
--
-- The client keeps its own IDs, so the key is (user_id, id): two accounts can
-- use the same ID without seeing each other. `revision` is assigned only by the
-- server and is what conflict detection compares; client clocks are never
-- trusted for ordering. Deletions are tombstones (`deleted_at`).

create table public.documents (
  user_id           uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id                text        not null,
  content           text        not null default '',
  title             text        not null default '',
  created_at        timestamptz not null,
  updated_at        timestamptz not null,
  revision          bigint      not null default 1,
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint documents_id_length check (char_length(id) between 1 and 128),
  constraint documents_title_length check (char_length(title) <= 256),
  constraint documents_content_size check (octet_length(content) <= 1048576)
);

alter table public.documents enable row level security;

create policy "owner can read" on public.documents
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "owner can insert" on public.documents
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "owner can update" on public.documents
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- No delete policy: deleting is an update that sets `deleted_at`. Rows are
-- removed only with the account (on delete cascade).

revoke all on table public.documents from anon;
grant select, insert, update on table public.documents to authenticated;

-- Every write from the app goes through this function: one atomic
-- compare-and-set on `revision`.
--
--   row missing,  tombstone pushed        → nothing to keep → ok, revision 0
--   row missing,  any base revision       → insert, revision 1 → ok
--   row present,  base = revision         → update, revision + 1 → ok
--   row present,  base null or different  → no write → conflict (current revision)
create or replace function public.push_document(
  p_id            text,
  p_base_revision bigint,
  p_content       text,
  p_title         text,
  p_created_at    timestamptz,
  p_updated_at    timestamptz,
  p_deleted       boolean
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_current bigint;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select d.revision into v_current
  from public.documents d
  where d.user_id = v_user and d.id = p_id
  for update;

  if not found then
    if p_deleted then
      return jsonb_build_object('status', 'ok', 'revision', 0);
    end if;
    insert into public.documents (user_id, id, content, title, created_at, updated_at, revision)
    values (v_user, p_id, p_content, coalesce(p_title, ''), p_created_at, p_updated_at, 1)
    on conflict (user_id, id) do nothing;
    if not found then
      -- Another device inserted it a moment ago.
      select d.revision into v_current from public.documents d where d.user_id = v_user and d.id = p_id;
      return jsonb_build_object('status', 'conflict', 'revision', v_current);
    end if;
    return jsonb_build_object('status', 'ok', 'revision', 1);
  end if;

  if p_base_revision is null or p_base_revision <> v_current then
    return jsonb_build_object('status', 'conflict', 'revision', v_current);
  end if;

  update public.documents d
  set content           = case when p_deleted then '' else p_content end,
      title             = case when p_deleted then '' else coalesce(p_title, '') end,
      updated_at        = p_updated_at,
      deleted_at        = case when p_deleted then now() else null end,
      revision          = v_current + 1,
      server_updated_at = now()
  where d.user_id = v_user and d.id = p_id;

  return jsonb_build_object('status', 'ok', 'revision', v_current + 1);
end;
$$;

revoke execute on function public.push_document(text, bigint, text, text, timestamptz, timestamptz, boolean) from public, anon;
grant execute on function public.push_document(text, bigint, text, text, timestamptz, timestamptz, boolean) to authenticated;

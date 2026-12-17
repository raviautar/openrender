-- Renders: a signed-in person's OpenRender artifacts, hosted. Each row is one artifact folder.
--
--   id        the artifact id, 12 base58 characters like the local store's (lib/store.mjs newId)
--   kind      the artifact type (design, doc, ...), as in artifact.json
--   content   {files: {"<path>": "<text>"}, blobs: {"<path>": {size, type}}}
--             the folder's text files as they are on disk (canvas.json, boards, doc.json, doc/t1.md, ...);
--             binary files live in the render-assets bucket under <owner>/<id>/<path> and are listed in blobs
--   rev       bumped by every content write, so two writers can't overwrite each other unseen
--
-- Only the owner reads or writes a row or its files; there is no sharing yet.

create schema if not exists private;
revoke all on schema private from public;

-- A render id: 12 base58 characters, drawn without bias (same alphabet as lib/store.mjs).
create or replace function private.new_render_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  out_id text := '';
  b int;
begin
  while char_length(out_id) < 12 loop
    b := get_byte(extensions.gen_random_bytes(1), 0);
    if b < 232 then
      out_id := out_id || substr(alphabet, (b % 58) + 1, 1);
    end if;
  end loop;
  return out_id;
end;
$$;

create table public.renders (
  id text primary key default private.new_render_id()
    constraint renders_id_format check (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null
    constraint renders_kind_known check (kind in ('design', 'whiteboard', 'doc', 'slides', 'sheet', 'data', 'design-system')),
  title text not null default ''
    constraint renders_title_length check (char_length(title) <= 300),
  content jsonb not null default '{"files": {}, "blobs": {}}'::jsonb
    constraint renders_content_object check (jsonb_typeof(content) = 'object')
    constraint renders_content_size check (pg_column_size(content) <= 20 * 1024 * 1024),
  rev bigint not null default 1,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  opened_at timestamptz
);

comment on table public.renders is 'A person''s OpenRender artifacts (designs, docs, ...), one row per artifact folder.';

-- Your renders: newest first, per owner. Also serves the RLS owner check.
create index renders_owner_updated_idx on public.renders (owner_id, updated_at desc);

-- updated_at follows real changes (content, title); opening or pinning doesn't move a render up the list.
create or replace function private.renders_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.content is distinct from old.content or new.title is distinct from old.title or new.kind is distinct from old.kind then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger renders_touch
before update on public.renders
for each row execute function private.renders_touch();

-- Row level security: each person sees and changes only their own rows.
alter table public.renders enable row level security;

create policy renders_select_own on public.renders
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy renders_insert_own on public.renders
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

create policy renders_update_own on public.renders
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create policy renders_delete_own on public.renders
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- Least privilege: nothing for anon; signed-in people can't move a row to someone else or rewrite its history.
revoke all on public.renders from anon, authenticated;
grant select, delete on public.renders to authenticated;
grant insert (id, kind, title, content, pinned) on public.renders to authenticated;
grant update (title, content, rev, pinned, opened_at) on public.renders to authenticated;

-- Assets: a private bucket, files under <owner id>/<render id>/<path>; only the owner's folder is reachable.
insert into storage.buckets (id, name, public, file_size_limit)
values ('render-assets', 'render-assets', false, 50 * 1024 * 1024)
on conflict (id) do nothing;

create policy render_assets_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy render_assets_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy render_assets_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy render_assets_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

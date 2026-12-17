-- Agent tokens: a person makes a token in the signed-in area and gives it to their agent (the hosted MCP, the CLI),
-- which then makes and edits that person's renders, and nobody else's.
--
-- Only a token's SHA-256 is stored. The site passes the token on to Supabase in the x-openrender-token header, and
-- private.current_owner() turns it back into its person inside Postgres, so row level security still decides every
-- read and write: a token reaches exactly what its person reaches.

create table public.agent_tokens (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'My agent'
    constraint agent_tokens_name_length check (char_length(name) between 1 and 80),
  token_hash text not null unique
    constraint agent_tokens_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
  prefix text not null
    constraint agent_tokens_prefix_format check (prefix ~ '^ort_[A-Za-z0-9]{4,8}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

comment on table public.agent_tokens is 'Tokens a person gives their agent to work on their renders; only the hash is kept.';

create index agent_tokens_owner_idx on public.agent_tokens (owner_id, created_at desc);

-- Tokens are managed with a signed-in session only, never with another token.
alter table public.agent_tokens enable row level security;

create policy agent_tokens_select_own on public.agent_tokens
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy agent_tokens_insert_own on public.agent_tokens
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy agent_tokens_delete_own on public.agent_tokens
  for delete to authenticated using ((select auth.uid()) = owner_id);

revoke all on public.agent_tokens from anon, authenticated;
grant select (id, name, prefix, created_at, last_used_at), delete on public.agent_tokens to authenticated;
grant insert (name, token_hash, prefix) on public.agent_tokens to authenticated;

-- Who the request acts for: the signed-in person, else the owner of a valid token in the x-openrender-token header.
create or replace function private.current_owner()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  tok text;
  found uuid;
begin
  if uid is not null then
    return uid;
  end if;
  begin
    tok := nullif(current_setting('request.headers', true), '')::json ->> 'x-openrender-token';
  exception when others then
    return null;
  end;
  if tok is null or tok !~ '^ort_[A-Za-z0-9]{40}$' then
    return null;
  end if;
  select t.owner_id into found
  from public.agent_tokens t
  where t.token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex');
  return found;
end;
$$;

revoke all on function private.current_owner() from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.current_owner() to anon, authenticated;

-- The token's person, for the site to know who it acts for; also marks the token used (at most once a minute).
create or replace function public.agent_whoami()
returns table (id uuid, email text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := private.current_owner();
  tok text;
begin
  if me is null then
    return;
  end if;
  tok := nullif(current_setting('request.headers', true), '')::json ->> 'x-openrender-token';
  if tok is not null then
    update public.agent_tokens t set last_used_at = now()
    where t.token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex')
      and (t.last_used_at is null or t.last_used_at < now() - interval '1 minute');
  end if;
  return query select u.id, u.email::text from auth.users u where u.id = me;
end;
$$;

revoke all on function public.agent_whoami() from public;
grant execute on function public.agent_whoami() to anon, authenticated;

-- Renders: the same rules, now for "the signed-in person or their token". anon gets the same column rights as
-- authenticated; without a valid token current_owner() is null and anon sees and changes nothing.
alter table public.renders alter column owner_id set default private.current_owner();

drop policy renders_select_own on public.renders;
drop policy renders_insert_own on public.renders;
drop policy renders_update_own on public.renders;
drop policy renders_delete_own on public.renders;

create policy renders_select_own on public.renders
  for select to anon, authenticated
  using ((select private.current_owner()) = owner_id);
create policy renders_insert_own on public.renders
  for insert to anon, authenticated
  with check ((select private.current_owner()) = owner_id);
create policy renders_update_own on public.renders
  for update to anon, authenticated
  using ((select private.current_owner()) = owner_id)
  with check ((select private.current_owner()) = owner_id);
create policy renders_delete_own on public.renders
  for delete to anon, authenticated
  using ((select private.current_owner()) = owner_id);

grant select, delete on public.renders to anon;
grant insert (id, kind, title, content, pinned) on public.renders to anon;
grant update (title, content, rev, pinned, opened_at) on public.renders to anon;

-- Assets: the owner's folder, for their session or their token.
drop policy render_assets_select_own on storage.objects;
drop policy render_assets_insert_own on storage.objects;
drop policy render_assets_update_own on storage.objects;
drop policy render_assets_delete_own on storage.objects;

create policy render_assets_select_own on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select private.current_owner())::text);
create policy render_assets_insert_own on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select private.current_owner())::text);
create policy render_assets_update_own on storage.objects
  for update to anon, authenticated
  using (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select private.current_owner())::text)
  with check (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select private.current_owner())::text);
create policy render_assets_delete_own on storage.objects
  for delete to anon, authenticated
  using (bucket_id = 'render-assets' and (storage.foldername(name))[1] = (select private.current_owner())::text);

-- Renders: a trash, and a line of text to show in the list.
--
--   deleted_at  set when someone deletes a render: it leaves the list at once and can be brought back (Undo) for
--               30 days; the site removes it for good after that
--   summary     a doc's first line, for the list (designs have none)

alter table public.renders add column deleted_at timestamptz;

alter table public.renders add column summary text generated always as (
  left(
    btrim(regexp_replace(
      split_part(ltrim(coalesce(content -> 'files' ->> 'doc/t1.md', ''), E'\n\r\t '), E'\n', 1),
      '^[#>*+\-\s]+', ''
    )),
    160
  )
) stored;

-- The list shows live renders, newest first; the trash is looked up per owner too.
drop index public.renders_owner_updated_idx;
create index renders_owner_live_idx on public.renders (owner_id, updated_at desc) where deleted_at is null;
create index renders_owner_trash_idx on public.renders (owner_id, deleted_at) where deleted_at is not null;

grant update (deleted_at) on public.renders to anon, authenticated;

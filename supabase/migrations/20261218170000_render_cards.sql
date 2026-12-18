-- Renders: the picture a render's card shows in Your renders, as the laptop's home draws it (a design's first page as
-- boxes, a doc's first lines, a sheet's top left, a dashboard's outline, a design system's colours, or the board set as
-- its thumbnail). Worked out by OpenRender's own store when the render changes, so the list never loads a render.
--
--   card  {preview, thumbnail} as lib/store.mjs lists them; null until it's first worked out

alter table public.renders add column card jsonb
  constraint renders_card_size check (card is null or pg_column_size(card) <= 64 * 1024);

grant insert (card), update (card) on public.renders to anon, authenticated;

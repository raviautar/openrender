-- Renders: who opened them and when, for a render's Details (views, viewers, the last 30 days), as the laptop keeps in
-- <data>/activity/<id>.json.
--
--   activity  {views, days: {"YYYY-MM-DD": n}, viewers: {key: {name, views, first, last}}}
--
-- A view is one open of the render's page (the page posts it; an agent's reads never count). public.record_view adds
-- one in a single statement, so two tabs opening at once both count, and moves opened_at along. Days older than 400
-- go, as on the laptop.

alter table public.renders add column activity jsonb not null default '{}'::jsonb
  constraint renders_activity_object check (jsonb_typeof(activity) = 'object');

grant update (activity) on public.renders to anon, authenticated;

create or replace function public.record_view(render_id text, viewer text default null)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  who text := left(btrim(regexp_replace(coalesce(viewer, ''), '\s+', ' ', 'g')), 60);
  key text;
  day text := to_char(now() at time zone 'utc', 'YYYY-MM-DD');
  at text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  out jsonb;
begin
  if who = '' then who := 'You'; end if;
  key := 'name:' || lower(who);
  update public.renders r
  set opened_at = now(),
      activity = jsonb_build_object(
        'views', coalesce((r.activity ->> 'views')::int, 0) + 1,
        'days', (
          select coalesce(jsonb_object_agg(d.key, d.value), '{}'::jsonb)
          from jsonb_each(coalesce(r.activity -> 'days', '{}'::jsonb) || jsonb_build_object(day, coalesce((r.activity -> 'days' ->> day)::int, 0) + 1)) d
          where d.key >= to_char((now() at time zone 'utc') - interval '400 days', 'YYYY-MM-DD')
        ),
        'viewers', coalesce(r.activity -> 'viewers', '{}'::jsonb) || jsonb_build_object(key, jsonb_build_object(
          'name', who,
          'views', coalesce((r.activity -> 'viewers' -> key ->> 'views')::int, 0) + 1,
          'first', coalesce(r.activity -> 'viewers' -> key ->> 'first', at),
          'last', at
        ))
      )
  where r.id = render_id and r.deleted_at is null
  returning r.activity into out;
  return out;
end;
$$;

revoke all on function public.record_view(text, text) from public;
grant execute on function public.record_view(text, text) to anon, authenticated;

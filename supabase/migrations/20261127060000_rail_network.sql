-- The railway as the map draws it: which stations are next to each other,
-- worked out from the timetable (consecutive stops of every train).
-- Run after 20261127050000_finish_station.sql.
create or replace function public.rail_edges()
returns table (a text, b text, trains int)
language sql stable security definer set search_path = public, timetable as $$
  select least(x.crs, y.crs)::text, greatest(x.crs, y.crs)::text, count(*)::int
  from timetable.calls x
  join timetable.calls y on y.service_id = x.service_id and y.seq = x.seq + 1
  where x.crs <> y.crs
  group by 1, 2;
$$;
revoke all on function public.rail_edges() from public;
grant execute on function public.rail_edges() to authenticated;

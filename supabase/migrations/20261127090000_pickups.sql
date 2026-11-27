-- Pick-ups along the way: stations where people join the first train.
-- Run after 20261127080000_my_admin_tours.sql.

-- [{"crs":"PLC","name":"Pluckley","dep":"08:37"}, ...]
alter table public.crawls add column if not exists pickups jsonb not null default '[]'::jsonb;
grant select (pickups) on public.crawls to authenticated;

-- The stations a train stops at between two stations (not including them),
-- found by the train leaving p_from at p_dep (minutes) on p_date.
create or replace function public.train_stops(p_from text, p_to text, p_date date, p_dep int)
returns table (crs text, dep_min int)
language sql stable security definer set search_path = public, timetable as $$
  with svc as (
    select s.id, a.seq as from_seq, b.seq as to_seq
    from timetable.running_on(p_date) s
    join timetable.calls a on a.service_id = s.id and a.crs = upper(p_from) and a.dep_min = p_dep
    join timetable.calls b on b.service_id = s.id and b.crs = upper(p_to) and b.seq > a.seq
    limit 1
  )
  select c.crs::text, c.dep_min
  from svc join timetable.calls c on c.service_id = svc.id
  where c.seq > svc.from_seq and c.seq < svc.to_seq and c.dep_min is not null
  order by c.seq;
$$;
revoke all on function public.train_stops(text, text, date, int) from public;
grant execute on function public.train_stops(text, text, date, int) to authenticated;

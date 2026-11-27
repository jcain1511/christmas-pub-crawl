-- Planned timetable (Network Rail SCHEDULE feed), South East only.
-- Loaded nightly by the GitHub "Timetable import" job; read by the app only
-- through the functions below. Lives in its own schema, which the app's API
-- can't reach directly.

create schema if not exists timetable;

-- One row per schedule (a train's pattern over a date range). Several rows
-- can share a uid: STP overlays (O), new (N) and cancellations (C) take
-- priority over the permanent (P) one on the dates they cover.
create table if not exists timetable.services (
  id          int primary key,
  uid         text not null,
  stp         char(1) not null,          -- P, N, O or C
  start_date  date not null,
  end_date    date not null,
  days        char(7) not null,          -- Mon..Sun, '1' = runs
  toc         text,                      -- ATOC code, e.g. SE, SN, TL
  is_bus      boolean not null default false,
  dest        text                       -- where the train is going
);
create index if not exists services_uid on timetable.services (uid);
create index if not exists services_dates on timetable.services (start_date, end_date);

-- Its public calls at South East stations, in order. Minutes from midnight
-- of the day the train starts (can go past 1440 after midnight).
create table if not exists timetable.calls (
  service_id  int not null references timetable.services(id) on delete cascade,
  seq         int not null,
  crs         char(3) not null,
  arr_min     int,
  dep_min     int,
  primary key (service_id, seq)
);
create index if not exists calls_crs on timetable.calls (crs, service_id);

create table if not exists timetable.meta (
  key         text primary key,
  value       text,
  updated_at  timestamptz not null default now()
);

-- The nightly job's login: can only replace the timetable, nothing else.
-- (Its password is set separately in the SQL editor, never stored here.)
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'timetable_loader') then
    create role timetable_loader login;
  end if;
end $$;
grant usage on schema timetable to timetable_loader;
grant select, insert, delete, truncate on timetable.services, timetable.calls, timetable.meta to timetable_loader;
grant update on timetable.meta to timetable_loader;
revoke all on schema timetable from anon, authenticated;

-- ---------------------------------------------------------------
-- Which schedule runs on a given date: for each train (uid), the highest
-- priority one valid that day; a cancellation means it doesn't run.
-- ---------------------------------------------------------------
create or replace function timetable.running_on(p_date date)
returns setof timetable.services language sql stable as $$
  select s.* from (
    select distinct on (uid) *
    from timetable.services
    where p_date between start_date and end_date
      and substr(days, extract(isodow from p_date)::int, 1) = '1'
    order by uid, case stp when 'C' then 0 when 'O' then 1 when 'N' then 2 else 3 end
  ) s
  where s.stp <> 'C';
$$;

-- Trains from one station that stop at another, on a date, between two times.
create or replace function public.trains_between(
  p_from text, p_to text, p_date date, p_after int default 0, p_before int default 1800
)
returns table (uid text, dep_min int, arr_min int, minutes int, toc text, dest text, is_bus boolean)
language sql stable security definer set search_path = public, timetable as $$
  select s.uid, a.dep_min, b.arr_min, b.arr_min - a.dep_min, s.toc, s.dest, s.is_bus
  from timetable.running_on(p_date) s
  join timetable.calls a on a.service_id = s.id and a.crs = upper(p_from) and a.dep_min is not null
  join timetable.calls b on b.service_id = s.id and b.crs = upper(p_to) and b.seq > a.seq and b.arr_min is not null
  where a.dep_min between p_after and p_before
  order by a.dep_min, b.arr_min;
$$;
revoke all on function public.trains_between(text, text, date, int, int) from public;
grant execute on function public.trains_between(text, text, date, int, int) to authenticated;

-- Stations you can reach without changing from a station on a date, with
-- the quickest journey and how many trains, grouped by where they head.
create or replace function public.direct_from(p_from text, p_date date)
returns table (crs text, minutes int, trains int, towards text)
language sql stable security definer set search_path = public, timetable as $$
  select b.crs::text,
         min(b.arr_min - a.dep_min)::int,
         count(*)::int,
         mode() within group (order by s.dest)
  from timetable.running_on(p_date) s
  join timetable.calls a on a.service_id = s.id and a.crs = upper(p_from) and a.dep_min is not null
  join timetable.calls b on b.service_id = s.id and b.seq > a.seq and b.arr_min is not null
  where b.crs <> a.crs
  group by b.crs
  order by 2;
$$;
revoke all on function public.direct_from(text, date) from public;
grant execute on function public.direct_from(text, date) to authenticated;

-- When the timetable was last loaded, and how far ahead it goes.
create or replace function public.timetable_status()
returns table (loaded_at timestamptz, valid_to date, services int)
language sql stable security definer set search_path = public, timetable as $$
  select (select updated_at from timetable.meta where key = 'loaded'),
         (select value::date from timetable.meta where key = 'valid_to'),
         (select count(*)::int from timetable.services);
$$;
grant execute on function public.timetable_status() to authenticated;

-- Live train results written by the live-trains Edge Function.
alter table public.service_cache
  add column if not exists matched_std   time,     -- the real train we matched (may differ on test tours)
  add column if not exists matched_sta   time,
  add column if not exists delay_dep_min int,      -- minutes late leaving, vs that train's own timetable
  add column if not exists delay_arr_min int,      -- minutes late arriving
  add column if not exists status_text   text,     -- e.g. "On time", "Delayed", "Cancelled"
  add column if not exists found         boolean not null default true;

-- Lets pg_cron call the Edge Function.
create extension if not exists pg_net;

-- Testers (just you for now) can make a daily test copy of a built tour.
-- Test copies are moved to today every night (and ticks and train changes
-- reset), by the same nightly job as the existing test tour, so alerts can
-- be tested daily.
-- Run after 20261127090000_pickups.sql. Put YOUR sign-in email at the bottom.

alter table public.profiles add column if not exists is_tester boolean not null default false;

create or replace function public.am_tester()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_tester from profiles where user_id = auth.uid()), false);
$$;
grant execute on function public.am_tester() to authenticated;

create or replace function public.make_daily_test(p_crawl uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_new uuid;
begin
  if not public.am_tester() then raise exception 'Testers only'; end if;
  if not public.is_crawl_admin(p_crawl) then raise exception 'Organisers only'; end if;

  insert into crawls (owner_id, name, crawl_date, station_buffer_min, tight_stay_min, is_test,
                      region, finish_by, planned_trains, finish_crs, pickups)
  select auth.uid(), name || ' (daily test)', public.london_today(), station_buffer_min, tight_stay_min, true,
         region, finish_by, planned_trains, finish_crs, pickups
  from crawls where id = p_crawl
  returning id into v_new;

  insert into crawl_nodes (crawl_id, position, type, label, venue_id, station_crs, available_from, weight,
                           fixed_stay_min, min_stay_min, default_stay_min, walk_from_min, walk_to_min)
  select v_new, position, type, label, venue_id, station_crs, available_from, weight,
         fixed_stay_min, min_stay_min, default_stay_min, walk_from_min, walk_to_min
  from crawl_nodes where crawl_id = p_crawl;

  insert into crawl_connections (crawl_id, position, kind, walk_minutes, walk_to_station, walk_from_station,
                                 from_crs, to_crs, scheduled_dep, scheduled_arr, provider, is_last_train_home, also_board_at)
  select v_new, position, kind, walk_minutes, walk_to_station, walk_from_station,
         from_crs, to_crs, coalesce(original_dep, scheduled_dep), coalesce(original_arr, scheduled_arr),
         provider, is_last_train_home, also_board_at
  from crawl_connections where crawl_id = p_crawl;

  return v_new;
end $$;
revoke all on function public.make_daily_test(uuid) from public;
grant execute on function public.make_daily_test(uuid) to authenticated;

-- Make your account a tester: your sign-in email between the quotes.
update public.profiles set is_tester = true where lower(email) = lower('YOUR-EMAIL-HERE');
select email, is_tester from public.profiles where is_tester;

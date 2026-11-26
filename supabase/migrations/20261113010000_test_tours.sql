-- Test tours: a copy of a real tour that is always "today".
-- Every night (03:00 UTC) the date moves to today and all ticks are cleared.

alter table public.crawls add column is_test boolean not null default false;
-- Members read crawls column by column (they must never see admin_code), so
-- the new column needs its own grant.
grant select (is_test) on public.crawls to authenticated;

create or replace function public.london_today()
returns date language sql stable as $$
  select (now() at time zone 'Europe/London')::date;
$$;

-- Copy a tour (its places and connections) as a test tour dated today.
create or replace function public.copy_crawl_as_test(p_source uuid, p_name text)
returns table (crawl_id uuid, share_code text, admin_code text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_new uuid;
begin
  insert into crawls (owner_id, name, crawl_date, station_buffer_min, tight_stay_min, is_test)
  select null, p_name, public.london_today(), station_buffer_min, tight_stay_min, true
  from crawls where id = p_source
  returning id into v_new;
  if v_new is null then raise exception 'No tour with id %', p_source; end if;

  insert into crawl_nodes (crawl_id, position, type, label, venue_id, station_crs, available_from,
                           weight, fixed_stay_min, min_stay_min, default_stay_min)
  select v_new, position, type, label, venue_id, station_crs, available_from,
         weight, fixed_stay_min, min_stay_min, default_stay_min
  from crawl_nodes where crawl_id = p_source;

  insert into crawl_connections (crawl_id, position, kind, walk_minutes, walk_to_station, walk_from_station,
                                 from_crs, to_crs, scheduled_dep, scheduled_arr, provider,
                                 is_last_train_home, also_board_at)
  select v_new, position, kind, walk_minutes, walk_to_station, walk_from_station,
         from_crs, to_crs, scheduled_dep, scheduled_arr, provider,
         is_last_train_home, also_board_at
  from crawl_connections where crawl_id = p_source;

  return query select c.id, c.share_code, c.admin_code from crawls c where c.id = v_new;
end $$;

-- Nightly: move test tours to today and clear their ticks.
create or replace function public.reset_test_tours()
returns void language plpgsql security definer set search_path = public as $$
begin
  update crawls set crawl_date = public.london_today() where is_test;
  update crawl_nodes set completed_at = null
  where completed_at is not null and crawl_id in (select id from crawls where is_test);
end $$;

revoke all on function public.copy_crawl_as_test(uuid, text) from public, authenticated, anon;
revoke all on function public.reset_test_tours() from public, authenticated, anon;

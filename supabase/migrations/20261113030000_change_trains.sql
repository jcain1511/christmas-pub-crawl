-- Admins can swap a leg to a different train on the day. We keep the
-- original times so the app can show "changed from 13:29" and offer an undo.
alter table public.crawl_connections
  add column if not exists original_dep time,
  add column if not exists original_arr time;

-- Test tours also go back to their original trains each night.
create or replace function public.reset_test_tours()
returns void language plpgsql security definer set search_path = public as $$
begin
  update crawls set crawl_date = public.london_today() where is_test;
  update crawl_nodes set completed_at = null
  where completed_at is not null and crawl_id in (select id from crawls where is_test);
  update crawl_connections
     set scheduled_dep = original_dep, scheduled_arr = original_arr,
         original_dep = null, original_arr = null, service_id = null
   where original_dep is not null and crawl_id in (select id from crawls where is_test);
end $$;
revoke all on function public.reset_test_tours() from public, authenticated, anon;

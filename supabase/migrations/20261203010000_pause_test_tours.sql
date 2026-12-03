-- Test tours can be switched off (and back on) from My tours.
-- Off: it stops moving to today each night, is set to yesterday (so no alerts,
-- and it reads as a finished tour), and is tucked under "Paused tests".
-- On: back to today, with ticks and train changes reset, and moving daily again.

alter table public.crawls add column if not exists test_paused boolean not null default false;
grant select (test_paused) on public.crawls to authenticated;

-- The nightly reset skips paused test tours.
create or replace function public.reset_test_tours()
returns void language plpgsql security definer set search_path = public as $$
begin
  update crawls set crawl_date = public.london_today() where is_test and not test_paused;
  update crawl_nodes set completed_at = null
  where completed_at is not null and crawl_id in (select id from crawls where is_test and not test_paused);
  update crawl_connections
     set scheduled_dep = original_dep, scheduled_arr = original_arr,
         original_dep = null, original_arr = null, service_id = null
   where original_dep is not null and crawl_id in (select id from crawls where is_test and not test_paused);
end $$;
revoke all on function public.reset_test_tours() from public, authenticated, anon;

create or replace function public.set_test_paused(p_crawl uuid, p_paused boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_crawl_admin(p_crawl) then raise exception 'Organisers only'; end if;
  if not exists (select 1 from crawls where id = p_crawl and is_test) then raise exception 'Only test tours can be paused'; end if;

  if p_paused then
    update crawls set test_paused = true, crawl_date = public.london_today() - 1 where id = p_crawl;
  else
    update crawls set test_paused = false, crawl_date = public.london_today() where id = p_crawl;
    update crawl_nodes set completed_at = null where crawl_id = p_crawl and completed_at is not null;
    update crawl_connections
       set scheduled_dep = original_dep, scheduled_arr = original_arr,
           original_dep = null, original_arr = null, service_id = null
     where crawl_id = p_crawl and original_dep is not null;
  end if;
end $$;
revoke all on function public.set_test_paused(uuid, boolean) from public;
grant execute on function public.set_test_paused(uuid, boolean) to authenticated;

-- My tours also says which tours are tests, and whether they're paused.
drop function if exists public.my_tours();
create or replace function public.my_tours()
returns table (id uuid, name text, crawl_date date, region text, status text,
               share_code text, admin_code text, stops int, role text, is_owner boolean, people int,
               is_test boolean, test_paused boolean)
language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id, 'admin'::text as role from crawls c where c.owner_id = auth.uid()
    union
    select a.crawl_id, a.role from tour_attendance a
    where a.user_id = auth.uid() and not a.hidden and a.left_at is null
  ), best as (
    select m.id, case when bool_or(m.role = 'admin') then 'admin' else 'member' end as role
    from mine m group by m.id
  )
  select c.id, c.name, c.crawl_date, c.region, c.status, c.share_code,
         case when b.role = 'admin' then c.admin_code end,
         (select count(*)::int from crawl_nodes n where n.crawl_id = c.id and n.type = 'pub'),
         b.role,
         c.owner_id is not distinct from auth.uid(),
         case when b.role = 'admin'
              then (select count(*)::int from tour_attendance a where a.crawl_id = c.id and a.left_at is null) end,
         c.is_test,
         c.test_paused
  from best b join crawls c on c.id = b.id
  where coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  order by c.crawl_date desc, c.created_at desc;
$$;
revoke all on function public.my_tours() from public;
grant execute on function public.my_tours() to authenticated;

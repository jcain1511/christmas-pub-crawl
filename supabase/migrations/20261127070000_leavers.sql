-- Remember who left a tour before its date (instead of forgetting them), so
-- organisers can see it. They no longer count as coming; joining again
-- brings them back. Leaving on or after the day still counts as having been.
-- Run after 20261127060000_rail_network.sql.

alter table public.tour_attendance add column if not exists left_at timestamptz;

create or replace function public.track_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if (select crawl_date from crawls where id = old.crawl_id) > public.london_today() then
      update tour_attendance set left_at = now() where crawl_id = old.crawl_id and user_id = old.user_id;
    end if;
    return old;
  end if;
  insert into tour_attendance (crawl_id, user_id, role, joined_at, display_name)
  values (new.crawl_id, new.user_id, new.role, new.joined_at, new.display_name)
  on conflict (crawl_id, user_id) do update
    set role = excluded.role, hidden = false, left_at = null,
        display_name = coalesce(excluded.display_name, tour_attendance.display_name);
  return new;
exception when others then
  return coalesce(new, old);
end $$;

-- Counts: only people still coming.
create or replace function public.tour_people(p_crawl uuid)
returns table (total int, with_account int, admins int)
language sql stable security definer set search_path = public as $$
  select count(*)::int,
         count(*) filter (where u.id is not null and not coalesce(u.is_anonymous, false))::int,
         count(*) filter (where a.role = 'admin')::int
  from tour_attendance a left join auth.users u on u.id = a.user_id
  where a.crawl_id = p_crawl and a.left_at is null and public.is_crawl_admin(p_crawl);
$$;

-- The list now includes people who've left (marked), for organisers.
drop function if exists public.tour_people_list(uuid);
create or replace function public.tour_people_list(p_crawl uuid)
returns table (name text, role text, is_you boolean, has_account boolean, joined_at timestamptz, left_at timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(a.display_name, p.display_name, 'Someone'),
         a.role,
         a.user_id = auth.uid(),
         u.id is not null and not coalesce(u.is_anonymous, false),
         a.joined_at,
         a.left_at
  from tour_attendance a
  left join auth.users u on u.id = a.user_id
  left join profiles p on p.user_id = a.user_id
  where a.crawl_id = p_crawl and public.is_crawl_admin(p_crawl)
  order by a.left_at is not null, a.role = 'admin' desc, a.joined_at;
$$;
revoke all on function public.tour_people_list(uuid) from public;
grant execute on function public.tour_people_list(uuid) to authenticated;

-- My tours: people counts leave out leavers; your own left tours aren't listed.
drop function if exists public.my_tours();
create or replace function public.my_tours()
returns table (id uuid, name text, crawl_date date, region text, status text,
               share_code text, admin_code text, stops int, role text, is_owner boolean, people int)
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
              then (select count(*)::int from tour_attendance a where a.crawl_id = c.id and a.left_at is null) end
  from best b join crawls c on c.id = b.id
  where coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  order by c.crawl_date desc, c.created_at desc;
$$;
revoke all on function public.my_tours() from public;
grant execute on function public.my_tours() to authenticated;

drop view if exists public.stats_tours;
create view public.stats_tours with (security_invoker = true) as
select c.id, c.name, c.crawl_date, c.is_test,
       (select count(*) from tour_attendance a where a.crawl_id = c.id and a.left_at is null) as people,
       (select count(*) from tour_attendance a where a.crawl_id = c.id and a.left_at is not null) as left_before,
       (select count(*) from crawl_nodes n where n.crawl_id = c.id and n.type = 'pub') as pubs,
       c.created_at
from crawls c;
revoke all on public.stats_tours from anon, authenticated;

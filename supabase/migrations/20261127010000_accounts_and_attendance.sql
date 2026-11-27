-- Accounts, attendance and "My tours" for joined tours.
-- Run after 20261127000000_tour_builder.sql.

-- ---------------------------------------------------------------
-- Profiles: one per real (email) account. Holds what the mailing list and
-- pricing need: when they signed up (early adopters) and marketing consent.
-- ---------------------------------------------------------------
create table if not exists public.profiles (
  user_id              uuid primary key references auth.users(id) on delete cascade,
  email                text not null,
  marketing_opt_in     boolean not null default false,
  marketing_opt_in_at  timestamptz,
  created_at           timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists profiles_own_read on public.profiles;
create policy profiles_own_read on public.profiles for select to authenticated using (user_id = auth.uid());
drop policy if exists profiles_own_update on public.profiles;
create policy profiles_own_update on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- New email accounts get a profile automatically (consent comes from sign-up).
create or replace function public.create_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_opt boolean;
begin
  if coalesce(new.is_anonymous, false) or new.email is null then return new; end if;
  v_opt := coalesce(new.raw_user_meta_data ->> 'marketing_opt_in', 'false') = 'true';
  insert into profiles (user_id, email, marketing_opt_in, marketing_opt_in_at)
  values (new.id, new.email, v_opt, case when v_opt then now() end)
  on conflict (user_id) do nothing;
  return new;
exception when others then
  -- Never let this stop anyone signing in (including code-only sign-ins on tour day).
  return new;
end $$;
drop trigger if exists auth_user_profile on auth.users;
create trigger auth_user_profile after insert on auth.users
for each row execute function public.create_profile();

-- ---------------------------------------------------------------
-- Attendance: everyone who joined a tour. Leaving BEFORE the tour date
-- removes you; on or after the date you still count as having been on it
-- (leaving then just hides it from your list).
-- ---------------------------------------------------------------
create table if not exists public.tour_attendance (
  id         uuid primary key default gen_random_uuid(),
  crawl_id   uuid not null references public.crawls(id) on delete cascade,
  user_id    uuid references auth.users(id) on delete set null,
  role       text not null default 'member',
  joined_at  timestamptz not null default now(),
  hidden     boolean not null default false,
  unique (crawl_id, user_id)
);
create index if not exists tour_attendance_crawl on public.tour_attendance (crawl_id);
alter table public.tour_attendance enable row level security;
drop policy if exists attendance_own on public.tour_attendance;
create policy attendance_own on public.tour_attendance for select to authenticated using (user_id = auth.uid());
-- (Written only by the triggers below; organisers see totals via tour_people().)

create or replace function public.track_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if (select crawl_date from crawls where id = old.crawl_id) > public.london_today() then
      delete from tour_attendance where crawl_id = old.crawl_id and user_id = old.user_id;
    end if;
    return old;
  end if;
  insert into tour_attendance (crawl_id, user_id, role, joined_at)
  values (new.crawl_id, new.user_id, new.role, new.joined_at)
  on conflict (crawl_id, user_id) do update set role = excluded.role, hidden = false;
  return new;
exception when others then
  -- Counting must never stop anyone joining or leaving a tour.
  return coalesce(new, old);
end $$;
drop trigger if exists members_attendance on public.crawl_members;
create trigger members_attendance after insert or update of role or delete on public.crawl_members
for each row execute function public.track_attendance();

-- Everyone already on a tour counts too.
insert into public.tour_attendance (crawl_id, user_id, role, joined_at)
select crawl_id, user_id, role, joined_at from public.crawl_members
on conflict (crawl_id, user_id) do nothing;

-- ---------------------------------------------------------------
-- My tours: ones you own, run (admin) or joined. Accounts only.
-- Codes: the group code for everyone, the admin code only for admins.
-- ---------------------------------------------------------------
drop function if exists public.my_tours();
create or replace function public.my_tours()
returns table (id uuid, name text, crawl_date date, region text, status text,
               share_code text, admin_code text, stops int, role text, is_owner boolean, people int)
language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id, 'admin'::text as role from crawls c where c.owner_id = auth.uid()
    union
    select a.crawl_id, a.role from tour_attendance a where a.user_id = auth.uid() and not a.hidden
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
              then (select count(*)::int from tour_attendance a where a.crawl_id = c.id) end
  from best b join crawls c on c.id = b.id
  where coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  order by c.crawl_date desc, c.created_at desc;
$$;
revoke all on function public.my_tours() from public;
grant execute on function public.my_tours() to authenticated;

-- Leave a tour from "My tours". Owners delete their tour instead.
create or replace function public.leave_my_tour(p_crawl uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from crawls where id = p_crawl and owner_id = auth.uid()) then
    raise exception 'You own this tour';
  end if;
  delete from crawl_members where crawl_id = p_crawl and user_id = auth.uid();
  -- On or after the tour date the attendance stays; just hide it from the list.
  update tour_attendance set hidden = true where crawl_id = p_crawl and user_id = auth.uid();
end $$;
revoke all on function public.leave_my_tour(uuid) from public;
grant execute on function public.leave_my_tour(uuid) to authenticated;

-- Organisers: who's on the tour, in numbers.
create or replace function public.tour_people(p_crawl uuid)
returns table (total int, with_account int, admins int)
language sql stable security definer set search_path = public as $$
  select count(*)::int,
         count(*) filter (where u.id is not null and not coalesce(u.is_anonymous, false))::int,
         count(*) filter (where a.role = 'admin')::int
  from tour_attendance a left join auth.users u on u.id = a.user_id
  where a.crawl_id = p_crawl and public.is_crawl_admin(p_crawl);
$$;
revoke all on function public.tour_people(uuid) from public;
grant execute on function public.tour_people(uuid) to authenticated;

-- ---------------------------------------------------------------
-- Your numbers (read in the dashboard's SQL editor; not visible to the app).
-- ---------------------------------------------------------------
create or replace view public.stats_tours with (security_invoker = true) as
select c.id, c.name, c.crawl_date, c.is_test,
       (select count(*) from tour_attendance a where a.crawl_id = c.id) as people,
       (select count(*) from crawl_nodes n where n.crawl_id = c.id and n.type = 'pub') as pubs,
       c.created_at
from crawls c;
revoke all on public.stats_tours from anon, authenticated;

create or replace view public.stats_accounts with (security_invoker = true) as
select date_trunc('month', p.created_at)::date as month,
       count(*) as new_accounts,
       count(*) filter (where p.marketing_opt_in) as opted_in
from profiles p group by 1 order by 1;
revoke all on public.stats_accounts from anon, authenticated;

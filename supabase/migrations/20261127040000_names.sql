-- Names for everyone on a tour (no account needed), shown instead of emails.
-- Run after 20261127030000_timetable.sql.

alter table public.profiles        add column if not exists display_name text;
alter table public.crawl_members   add column if not exists display_name text;
alter table public.tour_attendance add column if not exists display_name text;

-- New accounts: their name comes from sign-up.
create or replace function public.create_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_opt boolean;
begin
  if coalesce(new.is_anonymous, false) or new.email is null then return new; end if;
  v_opt := coalesce(new.raw_user_meta_data ->> 'marketing_opt_in', 'false') = 'true';
  insert into profiles (user_id, email, marketing_opt_in, marketing_opt_in_at, display_name)
  values (new.id, new.email, v_opt, case when v_opt then now() end,
          nullif(left(trim(new.raw_user_meta_data ->> 'name'), 40), ''))
  on conflict (user_id) do nothing;
  return new;
exception when others then
  return new; -- never stop anyone signing in
end $$;

-- Attendance keeps the name too.
create or replace function public.track_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if (select crawl_date from crawls where id = old.crawl_id) > public.london_today() then
      delete from tour_attendance where crawl_id = old.crawl_id and user_id = old.user_id;
    end if;
    return old;
  end if;
  insert into tour_attendance (crawl_id, user_id, role, joined_at, display_name)
  values (new.crawl_id, new.user_id, new.role, new.joined_at, new.display_name)
  on conflict (crawl_id, user_id) do update
    set role = excluded.role, hidden = false,
        display_name = coalesce(excluded.display_name, tour_attendance.display_name);
  return new;
exception when others then
  return coalesce(new, old);
end $$;
drop trigger if exists members_attendance on public.crawl_members;
create trigger members_attendance after insert or update of role, display_name or delete on public.crawl_members
for each row execute function public.track_attendance();

-- Whoever builds a tour joins it as organiser, with their profile name.
create or replace function public.add_owner_as_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_id is not null then
    insert into crawl_members (crawl_id, user_id, role, display_name)
    values (new.id, new.owner_id, 'admin', (select display_name from profiles where user_id = new.owner_id))
    on conflict do nothing;
  end if;
  return new;
end $$;

-- Joining now takes an optional name. (Older app versions send only the
-- code and keep working.) Signed-in people get their profile name.
drop function if exists public.join_crawl(text);
create or replace function public.join_crawl(p_code text, p_name text default null)
returns table (crawl_id uuid, role text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_code  text := upper(trim(p_code));
  v_name  text := nullif(left(trim(coalesce(p_name, '')), 40), '');
  v_crawl uuid;
  v_role  text;
  v_owned boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;

  select c.id, 'admin', c.owner_id is not null into v_crawl, v_role, v_owned from crawls c where c.admin_code = v_code;
  if v_crawl is null then
    select c.id, 'member' into v_crawl, v_role from crawls c where c.share_code = v_code;
  end if;
  if v_crawl is null then raise exception 'No crawl with that code'; end if;

  if v_role = 'admin' and v_owned and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Organiser code needs an account';
  end if;

  if v_name is null then
    select p.display_name into v_name from profiles p where p.user_id = auth.uid();
  end if;

  insert into crawl_members as m (crawl_id, user_id, role, display_name)
  values (v_crawl, auth.uid(), v_role, v_name)
  on conflict (crawl_id, user_id) do update
    set role = case when excluded.role = 'admin' then 'admin' else m.role end,
        display_name = coalesce(excluded.display_name, m.display_name);

  return query select v_crawl, (select cm.role from crawl_members cm
                                where cm.crawl_id = v_crawl and cm.user_id = auth.uid());
end $$;
revoke all on function public.join_crawl(text, text) from public;
grant execute on function public.join_crawl(text, text) to authenticated;

-- Your own name (accounts): read and change it. Changing it also updates
-- the tours you're on.
create or replace function public.my_name()
returns text language sql stable security definer set search_path = public as $$
  select display_name from profiles where user_id = auth.uid();
$$;
grant execute on function public.my_name() to authenticated;

create or replace function public.set_my_name(p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text := nullif(left(trim(coalesce(p_name, '')), 40), '');
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in first';
  end if;
  if v_name is null then raise exception 'Name needed'; end if;
  insert into profiles (user_id, email, display_name)
  select id, email, v_name from auth.users where id = auth.uid()
  on conflict (user_id) do update set display_name = v_name;
  update crawl_members set display_name = v_name where user_id = auth.uid();
end $$;
revoke all on function public.set_my_name(text) from public;
grant execute on function public.set_my_name(text) to authenticated;

-- Organisers: everyone on the tour, by name (never emails).
create or replace function public.tour_people_list(p_crawl uuid)
returns table (name text, role text, is_you boolean, has_account boolean, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(a.display_name, p.display_name, 'Someone'),
         a.role,
         a.user_id = auth.uid(),
         u.id is not null and not coalesce(u.is_anonymous, false),
         a.joined_at
  from tour_attendance a
  left join auth.users u on u.id = a.user_id
  left join profiles p on p.user_id = a.user_id
  where a.crawl_id = p_crawl and public.is_crawl_admin(p_crawl)
  order by a.role = 'admin' desc, a.joined_at;
$$;
revoke all on function public.tour_people_list(uuid) from public;
grant execute on function public.tour_people_list(uuid) to authenticated;

-- Organisers list: names instead of emails.
drop function if exists public.tour_organisers(uuid);
create or replace function public.tour_organisers(p_crawl uuid)
returns table (name text, is_owner boolean, is_you boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(m.display_name, p.display_name, 'Organiser'),
         c.owner_id is not distinct from m.user_id,
         m.user_id = auth.uid()
  from crawl_members m
  join crawls c on c.id = m.crawl_id
  left join profiles p on p.user_id = m.user_id
  where m.crawl_id = p_crawl and m.role = 'admin' and public.is_crawl_admin(p_crawl)
  order by (c.owner_id is not distinct from m.user_id) desc, m.joined_at;
$$;
revoke all on function public.tour_organisers(uuid) from public;
grant execute on function public.tour_organisers(uuid) to authenticated;

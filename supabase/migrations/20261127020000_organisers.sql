-- Co-organisers, and where chosen trains will be kept while a tour is built.
-- Run after 20261127010000_accounts_and_attendance.sql.

-- Trains picked in the builder, by journey ("AFK>RYE"): {"AFK>RYE": {"dep":"11:02","arr":"11:40"}}
alter table public.crawls add column if not exists planned_trains jsonb not null default '{}'::jsonb;
grant select (planned_trains) on public.crawls to authenticated;

-- Entering a code: the admin (organiser) code makes you an organiser, the
-- group code a member. Tours made in the builder (they have an owner) only
-- take new organisers who are signed in to an account, so every organiser
-- is a real person we can count. Older tours (no owner, like 12 December)
-- work exactly as before.
create or replace function public.join_crawl(p_code text)
returns table (crawl_id uuid, role text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_code  text := upper(trim(p_code));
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

  insert into crawl_members as m (crawl_id, user_id, role)
  values (v_crawl, auth.uid(), v_role)
  on conflict (crawl_id, user_id) do update
    set role = case when excluded.role = 'admin' then 'admin' else m.role end;

  return query select v_crawl, (select cm.role from crawl_members cm
                                where cm.crawl_id = v_crawl and cm.user_id = auth.uid());
end $$;
revoke all on function public.join_crawl(text) from public;
grant execute on function public.join_crawl(text) to authenticated;

-- Organisers of a tour (owner first), for the tour's organisers to see.
create or replace function public.tour_organisers(p_crawl uuid)
returns table (email text, is_owner boolean, is_you boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(u.email, 'Code only (no account)'),
         c.owner_id is not distinct from m.user_id,
         m.user_id = auth.uid()
  from crawl_members m
  join crawls c on c.id = m.crawl_id
  left join auth.users u on u.id = m.user_id
  where m.crawl_id = p_crawl and m.role = 'admin' and public.is_crawl_admin(p_crawl)
  order by (c.owner_id is not distinct from m.user_id) desc, m.joined_at;
$$;
revoke all on function public.tour_organisers(uuid) from public;
grant execute on function public.tour_organisers(uuid) to authenticated;

-- Two codes per crawl, joining-station times, and the 12 December tour.

-- ---------------------------------------------------------------
-- Admin code (separate from the group share code)
-- ---------------------------------------------------------------
alter table public.crawls
  add column admin_code text unique
    default upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 10));

update public.crawls set admin_code = upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 10))
where admin_code is null;

alter table public.crawls alter column admin_code set not null;

-- Members must never be able to read the admin code. Column-level grant:
-- everyone can read every crawls column EXCEPT admin_code.
revoke select on public.crawls from authenticated, anon;
grant select (id, owner_id, name, crawl_date, share_code, station_buffer_min,
              tight_stay_min, status, created_at, updated_at)
  on public.crawls to authenticated;

-- Admins read the admin code through this instead.
create or replace function public.crawl_admin_code(p_crawl uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when public.is_crawl_admin(p_crawl) then admin_code end
  from crawls where id = p_crawl;
$$;
grant execute on function public.crawl_admin_code(uuid) to authenticated;

-- Entering a code: the admin code makes you an admin, the group code a member.
drop function if exists public.join_crawl(text);  -- return type changes, so drop first
create or replace function public.join_crawl(p_code text)
returns table (crawl_id uuid, role text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_code  text := upper(trim(p_code));
  v_crawl uuid;
  v_role  text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;

  select c.id, 'admin' into v_crawl, v_role from crawls c where c.admin_code = v_code;
  if v_crawl is null then
    select c.id, 'member' into v_crawl, v_role from crawls c where c.share_code = v_code;
  end if;
  if v_crawl is null then raise exception 'No crawl with that code'; end if;

  insert into crawl_members as m (crawl_id, user_id, role)
  values (v_crawl, auth.uid(), v_role)
  on conflict (crawl_id, user_id) do update
    set role = case when excluded.role = 'admin' then 'admin' else m.role end;

  return query select v_crawl, (select cm.role from crawl_members cm
                                where cm.crawl_id = v_crawl and cm.user_id = auth.uid());
end $$;
revoke all on function public.join_crawl(text) from public;
grant execute on function public.join_crawl(text) to authenticated;

-- ---------------------------------------------------------------
-- People joining the first train at earlier stations
-- ---------------------------------------------------------------
alter table public.crawl_connections
  add column also_board_at jsonb not null default '[]'::jsonb;
-- shape: [{"crs":"PLC","name":"Pluckley","dep":"08:37"}, ...]

-- ---------------------------------------------------------------
-- Stations for the December route
-- ---------------------------------------------------------------
insert into public.stations (crs, name) values
  ('TON','Tonbridge'),
  ('TBW','Tunbridge Wells'),
  ('SLQ','St Leonards Warrior Square'),
  ('EBN','Eastbourne'),
  ('BEX','Bexhill'),
  ('HGS','Hastings'),
  ('RYE','Rye'),
  ('PLC','Pluckley'),
  ('HCN','Headcorn'),
  ('SPU','Staplehurst'),
  ('MRN','Marden'),
  ('PDW','Paddock Wood')
on conflict (crs) do nothing;

-- ---------------------------------------------------------------
-- The 12 December tour. Run once, as the owner:
--   select * from public.create_december_tour();
-- (the app's admin will do this; or run it in the SQL editor with an owner id
--  via create_december_tour_for(owner uuid) below)
-- Times: Realtime Trains timetable for 12/12/2026, checked 12 Nov 2026.
-- Walking minutes are estimates — edit after checking a map.
-- ---------------------------------------------------------------
create or replace function public.create_december_tour_for(p_owner uuid)
returns table (crawl_id uuid, share_code text, admin_code text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_crawl uuid;
  v_venue uuid;
  pubs text[][] := array[
    -- name, town, nearest crs
    ['The Humphrey Bean', 'Tonbridge', 'TON'],
    ['The Opera House', 'Tunbridge Wells', 'TBW'],
    ['Pub to choose', 'St Leonards', 'SLQ'],
    ['The London & County', 'Eastbourne', 'EBN'],
    ['The Picture Playhouse', 'Bexhill', 'BEX'],
    ['The John Logie Baird', 'Hastings', 'HGS'],
    ['Pub to choose', 'Rye', 'RYE'],
    ['The County Hotel', 'Ashford', 'AFK']
  ];
  venue_ids uuid[] := '{}';
  i int;
begin
  insert into crawls (owner_id, name, crawl_date, station_buffer_min)
  values (p_owner, 'Christmas Spoons Tour', date '2026-12-12', 5)
  returning id into v_crawl;

  for i in 1 .. array_length(pubs, 1) loop
    insert into venues (name, address, nearest_crs, source, created_by)
    values (pubs[i][1], pubs[i][2], pubs[i][3], 'manual', p_owner)
    returning id into v_venue;
    venue_ids := venue_ids || v_venue;
  end loop;

  -- Places, in order
  insert into crawl_nodes (crawl_id, position, type, label, venue_id, station_crs, default_stay_min) values
    (v_crawl, 0, 'origin', 'Ashford International',             null,         'AFK', null),
    (v_crawl, 1, 'pub',    'The Humphrey Bean, Tonbridge',      venue_ids[1], 'TON', null),
    (v_crawl, 2, 'pub',    'The Opera House, Tunbridge Wells',  venue_ids[2], 'TBW', null),
    (v_crawl, 3, 'pub',    'Pub to choose, St Leonards',        venue_ids[3], 'SLQ', null),
    (v_crawl, 4, 'pub',    'The London & County, Eastbourne',   venue_ids[4], 'EBN', null),
    (v_crawl, 5, 'pub',    'The Picture Playhouse, Bexhill',    venue_ids[5], 'BEX', null),
    (v_crawl, 6, 'pub',    'The John Logie Baird, Hastings',    venue_ids[6], 'HGS', null),
    (v_crawl, 7, 'pub',    'Pub to choose, Rye',                venue_ids[7], 'RYE', null),
    (v_crawl, 8, 'pub',    'The County Hotel, Ashford',         venue_ids[8], 'AFK', 60);

  -- Connections: position k joins node k to node k+1
  -- Times: Realtime Trains, 12/12/2026, checked 13 Nov 2026.
  insert into crawl_connections
    (crawl_id, position, kind, walk_minutes, walk_to_station, walk_from_station,
     from_crs, to_crs, scheduled_dep, scheduled_arr, provider, also_board_at)
  values
    (v_crawl, 0, 'train', null, 0, 7,  'AFK','TON', '08:30','09:06', 'manual',
       '[{"crs":"PLC","name":"Pluckley","dep":"08:37"},
         {"crs":"HCN","name":"Headcorn","dep":"08:43"},
         {"crs":"SPU","name":"Staplehurst","dep":"08:48"},
         {"crs":"MRN","name":"Marden","dep":"08:53"},
         {"crs":"PDW","name":"Paddock Wood","dep":"08:59"}]'::jsonb),
    (v_crawl, 1, 'train', null, 7, 6,  'TON','TBW', '10:31','10:40', 'manual', '[]'),
    (v_crawl, 2, 'train', null, 6, 5,  'TBW','SLQ', '11:41','12:26', 'manual', '[]'),
    (v_crawl, 3, 'train', null, 5, 3,  'SLQ','EBN', '13:29','13:59', 'manual', '[]'),
    (v_crawl, 4, 'train', null, 3, 3,  'EBN','BEX', '15:50','16:13', 'manual', '[]'),
    (v_crawl, 5, 'train', null, 3, 4,  'BEX','HGS', '17:13','17:24', 'manual', '[]'),
    (v_crawl, 6, 'train', null, 4, 5,  'HGS','RYE', '18:25','18:47', 'manual', '[]'),
    (v_crawl, 7, 'train', null, 5, 12, 'RYE','AFK', '19:48','20:10', 'manual', '[]');

  return query select c2.id, c2.share_code, c2.admin_code from crawls c2 where c2.id = v_crawl;
end $$;

revoke all on function public.create_december_tour_for(uuid) from public, authenticated, anon;

-- Signed-in version: the caller becomes the owner/admin.
create or replace function public.create_december_tour()
returns table (crawl_id uuid, share_code text, admin_code text)
language sql security definer set search_path = public as $$
  select * from public.create_december_tour_for(auth.uid());
$$;
grant execute on function public.create_december_tour() to authenticated;

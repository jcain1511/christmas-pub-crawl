-- Mind the Pub — initial schema
-- ================================
-- Principle: store CHOICES (pubs, trains, buffer), never computed times.
-- Times come from engine/schedule.ts every time something changes.
--
-- Roles: the crawl's admin(s) edit; everyone else who joined with the share
-- code can only read. Enforced by row-level security below, not just the UI.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------

create table public.stations (
  crs        char(3) primary key,
  name       text not null,
  lat        double precision,
  lng        double precision
);

-- Our own pub table. External IDs are references only (Google's terms let
-- us keep a place_id, not its details; OpenStreetMap data we may store).
create table public.venues (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  address          text,
  lat              double precision,
  lng              double precision,
  nearest_crs      char(3) references public.stations(crs),
  osm_id           text,
  google_place_id  text,
  source           text not null default 'manual' check (source in ('manual','osm','google')),
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Crawls
-- ---------------------------------------------------------------

create table public.crawls (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null references auth.users(id) on delete cascade,
  name                text not null,
  crawl_date          date not null,
  share_code          text not null unique
                        default upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 6)),
  station_buffer_min  int  not null default 5 check (station_buffer_min between 0 and 20),
  tight_stay_min      int  not null default 15 check (tight_stay_min between 0 and 120),
  status              text not null default 'planning' check (status in ('planning','live','finished')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table public.crawl_members (
  crawl_id   uuid not null references public.crawls(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'member' check (role in ('admin','member')),
  joined_at  timestamptz not null default now(),
  primary key (crawl_id, user_id)
);

-- The places in order: origin, pubs, interchanges, end.
-- Mirrors PlanNode in engine/schedule.ts.
create table public.crawl_nodes (
  id               uuid primary key default gen_random_uuid(),
  crawl_id         uuid not null references public.crawls(id) on delete cascade,
  position         int  not null,
  type             text not null check (type in ('origin','pub','interchange','end')),
  label            text not null,
  venue_id         uuid references public.venues(id) on delete set null,
  station_crs      char(3) references public.stations(crs),
  available_from   time,          -- origin only
  weight           numeric not null default 1 check (weight > 0),
  fixed_stay_min   int check (fixed_stay_min >= 0),
  min_stay_min     int check (min_stay_min >= 0),
  default_stay_min int check (default_stay_min >= 0),
  completed_at     timestamptz,   -- admin ticks a stop off
  unique (crawl_id, position) deferrable initially deferred
);

-- How you get from node[position] to node[position + 1].
-- Mirrors Connection in engine/schedule.ts.
create table public.crawl_connections (
  id                 uuid primary key default gen_random_uuid(),
  crawl_id           uuid not null references public.crawls(id) on delete cascade,
  position           int  not null,
  kind               text not null check (kind in ('walk','train','bus')),
  walk_minutes       int check (walk_minutes >= 0),          -- walk
  walk_to_station    int check (walk_to_station >= 0),       -- train/bus
  walk_from_station  int check (walk_from_station >= 0),     -- train/bus
  from_crs           char(3) references public.stations(crs),
  to_crs             char(3) references public.stations(crs),
  scheduled_dep      time,
  scheduled_arr      time,
  -- Darwin IDs. serviceID is short-lived; RID is stable for the day.
  service_id         text,
  rid                text,
  provider           text not null default 'manual' check (provider in ('manual','darwin','transportapi')),
  is_last_train_home boolean not null default false,
  unique (crawl_id, position) deferrable initially deferred,
  check (
    (kind = 'walk'  and walk_minutes is not null) or
    (kind <> 'walk' and from_crs is not null and to_crs is not null
                    and scheduled_dep is not null and scheduled_arr is not null)
  )
);

-- ---------------------------------------------------------------
-- Live data: written ONLY by the background job (service role).
-- One row per train per day, shared by every crawl on that train.
-- ---------------------------------------------------------------

create table public.service_cache (
  id             uuid primary key default gen_random_uuid(),
  provider       text not null default 'darwin',
  service_key    text not null,     -- RID, or from|to|sched_dep for manual matches
  service_date   date not null,
  from_crs       char(3),
  to_crs         char(3),
  scheduled_dep  time,
  scheduled_arr  time,
  expected_dep   time,
  expected_arr   time,
  cancelled      boolean not null default false,
  platform       text,
  delay_reason   text,
  raw            jsonb,
  fetched_at     timestamptz not null default now(),
  next_check_at  timestamptz,
  unique (provider, service_key, service_date)
);

-- So we only notify on CHANGES, not every check.
create table public.notification_log (
  id          uuid primary key default gen_random_uuid(),
  crawl_id    uuid not null references public.crawls(id) on delete cascade,
  kind        text not null check (kind in ('delay','cancellation','leave_time','day_before','morning')),
  dedupe_key  text not null,
  title       text,
  body        text,
  sent_at     timestamptz not null default now(),
  unique (crawl_id, dedupe_key)
);

create table public.push_tokens (
  user_id     uuid not null references auth.users(id) on delete cascade,
  expo_token  text not null,
  platform    text check (platform in ('ios','android','web')),
  updated_at  timestamptz not null default now(),
  primary key (user_id, expo_token)
);

create index on public.crawl_nodes (crawl_id, position);
create index on public.crawl_connections (crawl_id, position);
create index on public.crawls (crawl_date);
create index on public.service_cache (service_date, next_check_at);

-- ---------------------------------------------------------------
-- Helpers (security definer so policies don't recurse)
-- ---------------------------------------------------------------

create or replace function public.is_crawl_member(p_crawl uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from crawl_members where crawl_id = p_crawl and user_id = auth.uid());
$$;

create or replace function public.is_crawl_admin(p_crawl uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from crawl_members
                 where crawl_id = p_crawl and user_id = auth.uid() and role = 'admin');
$$;

-- Whoever creates a crawl becomes its admin.
create or replace function public.add_owner_as_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into crawl_members (crawl_id, user_id, role) values (new.id, new.owner_id, 'admin')
  on conflict do nothing;
  return new;
end $$;

create trigger crawls_owner_admin after insert on public.crawls
for each row execute function public.add_owner_as_admin();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger crawls_touch before update on public.crawls
for each row execute function public.touch_updated_at();

-- Join a crawl with its share code. Always as a read-only member.
create or replace function public.join_crawl(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_crawl uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select id into v_crawl from crawls where share_code = upper(trim(p_code));
  if v_crawl is null then raise exception 'No crawl with that code'; end if;
  insert into crawl_members (crawl_id, user_id, role) values (v_crawl, auth.uid(), 'member')
  on conflict do nothing;
  return v_crawl;
end $$;

revoke all on function public.join_crawl(text) from public;
grant execute on function public.join_crawl(text) to authenticated;

-- ---------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------

alter table public.stations          enable row level security;
alter table public.venues            enable row level security;
alter table public.crawls            enable row level security;
alter table public.crawl_members     enable row level security;
alter table public.crawl_nodes       enable row level security;
alter table public.crawl_connections enable row level security;
alter table public.service_cache     enable row level security;
alter table public.notification_log  enable row level security;
alter table public.push_tokens       enable row level security;

-- Reference data: readable by signed-in users.
create policy stations_read on public.stations for select to authenticated using (true);
create policy venues_read   on public.venues   for select to authenticated using (true);
create policy venues_add    on public.venues   for insert to authenticated with check (created_by = auth.uid());

-- Crawls
-- owner_id check matters: insert ... returning runs before the trigger adds the owner as a member.
create policy crawls_read   on public.crawls for select to authenticated
  using (owner_id = auth.uid() or public.is_crawl_member(id));
create policy crawls_create on public.crawls for insert to authenticated with check (owner_id = auth.uid());
create policy crawls_edit   on public.crawls for update to authenticated
  using (public.is_crawl_admin(id)) with check (public.is_crawl_admin(id));
create policy crawls_delete on public.crawls for delete to authenticated using (owner_id = auth.uid());

-- Members: see who's on your crawl; admins manage; anyone can leave.
create policy members_read   on public.crawl_members for select to authenticated using (public.is_crawl_member(crawl_id));
create policy members_admin  on public.crawl_members for update to authenticated
  using (public.is_crawl_admin(crawl_id)) with check (public.is_crawl_admin(crawl_id));
create policy members_leave  on public.crawl_members for delete to authenticated
  using (user_id = auth.uid() or public.is_crawl_admin(crawl_id));
-- (No insert policy: joining goes through join_crawl(), creating through the trigger.)

-- Plan: members read, admins write.
create policy nodes_read  on public.crawl_nodes for select to authenticated using (public.is_crawl_member(crawl_id));
create policy nodes_write on public.crawl_nodes for all to authenticated
  using (public.is_crawl_admin(crawl_id)) with check (public.is_crawl_admin(crawl_id));

create policy conns_read  on public.crawl_connections for select to authenticated using (public.is_crawl_member(crawl_id));
create policy conns_write on public.crawl_connections for all to authenticated
  using (public.is_crawl_admin(crawl_id)) with check (public.is_crawl_admin(crawl_id));

-- Live data: anyone signed in can read; only the service role writes (no policy).
create policy cache_read on public.service_cache for select to authenticated using (true);

create policy notif_read on public.notification_log for select to authenticated using (public.is_crawl_member(crawl_id));

create policy tokens_own on public.push_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------
-- Realtime: phones subscribe to these instead of polling the rail API.
-- ---------------------------------------------------------------

alter publication supabase_realtime add table
  public.crawls, public.crawl_nodes, public.crawl_connections, public.service_cache;

-- ---------------------------------------------------------------
-- Starter stations (the summer tour's). Add more as needed.
-- ---------------------------------------------------------------

insert into public.stations (crs, name) values
  ('AFK','Ashford International'),
  ('CBW','Canterbury West'),
  ('CBE','Canterbury East'),
  ('FAV','Faversham'),
  ('WHI','Whitstable'),
  ('HNB','Herne Bay'),
  ('MAR','Margate'),
  ('RAM','Ramsgate'),
  ('DEA','Deal'),
  ('DVP','Dover Priory'),
  ('FKC','Folkestone Central'),
  ('STP','London St Pancras International'),
  ('CHX','London Charing Cross')
on conflict (crs) do nothing;

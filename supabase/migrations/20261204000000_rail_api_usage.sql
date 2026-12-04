-- Rail data request counter, so Jodie hears about it by email before the live
-- feed's limits become a problem. One row per day. Only the server functions
-- (service role) write it; nobody else can read or call it.
create table if not exists public.rail_api_daily (
  day           date primary key,
  requests      int not null default 0,   -- calls to the rail data feeds
  errors        int not null default 0,   -- calls that failed
  rate_limited  int not null default 0,   -- "too many requests" refusals (429)
  peak_run      int not null default 0,   -- most calls made in one run (about a minute)
  alerts_sent   text[] not null default '{}'
);
alter table public.rail_api_daily enable row level security;

-- Adds one run's counts and returns any warnings that have just become due
-- (each kind is sent at most once a day).
create or replace function public.record_rail_usage(p_requests int, p_errors int, p_rate_limited int)
returns table (due text[], requests int, errors int, rate_limited int, peak_run int)
language plpgsql security definer set search_path = public as $$
declare
  r rail_api_daily;
  d text[] := '{}';
begin
  insert into rail_api_daily as t (day, requests, errors, rate_limited, peak_run)
  values (public.london_today(), p_requests, p_errors, p_rate_limited, p_requests)
  on conflict (day) do update
    set requests = t.requests + excluded.requests,
        errors = t.errors + excluded.errors,
        rate_limited = t.rate_limited + excluded.rate_limited,
        peak_run = greatest(t.peak_run, excluded.peak_run)
  returning * into r;

  if r.rate_limited > 0 then d := d || 'rate_limited'::text; end if;      -- the feed has started refusing requests
  if r.errors >= 10 then d := d || 'errors'::text; end if;                -- lots of failures today
  if r.requests >= 50000 then d := d || 'daily_volume'::text; end if;     -- a very busy day
  if p_requests >= 600 then d := d || 'busy_minute'::text; end if;        -- 10+ a second in one run
  d := array(select unnest(d) except select unnest(r.alerts_sent));

  if array_length(d, 1) > 0 then
    update rail_api_daily set alerts_sent = alerts_sent || d where day = r.day;
  end if;
  return query select d, r.requests, r.errors, r.rate_limited, r.peak_run;
end $$;
revoke all on function public.record_rail_usage(int, int, int) from public, anon, authenticated;

-- "Your train time has changed" pushes from the server, to everyone on a tour,
-- so they arrive even when phones are locked and the app is closed.
-- This remembers, per train leg, the leave time everyone was last told about,
-- so we only push again when it moves by more than 5 minutes.
-- Only the server (service role) uses it.
create table if not exists public.leave_announced (
  connection_id uuid primary key references public.crawl_connections(id) on delete cascade,
  crawl_id      uuid not null references public.crawls(id) on delete cascade,
  leave_min     int not null,           -- minutes after midnight
  updated_at    timestamptz not null default now()
);
alter table public.leave_announced enable row level security;

-- The nightly test-tour reset starts them afresh.
create or replace function public.clear_leave_announced_for_tests() returns void
language sql security definer set search_path = public as $$
  delete from leave_announced where crawl_id in (select id from crawls where is_test);
$$;
revoke all on function public.clear_leave_announced_for_tests() from public, anon, authenticated;
select cron.schedule('clear-test-leave-announced', '1 3 * * *', $$select public.clear_leave_announced_for_tests()$$);

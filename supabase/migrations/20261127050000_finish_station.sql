-- Tours can finish at a different station from where they start.
-- Run after 20261127040000_names.sql.
alter table public.crawls add column if not exists finish_crs char(3) references public.stations(crs);
grant select (finish_crs) on public.crawls to authenticated;

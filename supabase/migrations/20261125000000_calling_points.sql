-- Live times at every stop a train calls at (for people joining along the way).
alter table public.service_cache add column if not exists calling_points jsonb;

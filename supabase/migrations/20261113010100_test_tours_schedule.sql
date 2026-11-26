-- Supabase only: run reset_test_tours() every night at 03:00 UTC.
create extension if not exists pg_cron;
select cron.schedule('reset-test-tours', '0 3 * * *', $$select public.reset_test_tours()$$);

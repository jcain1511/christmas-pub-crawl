-- Supabase only: call the live-trains function every minute.
-- It does nothing unless a tour is happening today, and never checks the
-- same train more than once every ~50 seconds.
select cron.schedule(
  'live-trains',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://lwoffbpdvbeousbhwokn.supabase.co/functions/v1/live-trains',
       -- The function checks for a valid project JWT; the public anon key is enough.
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx3b2ZmYnBkdmJlb3VzYmh3b2tuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ1NDI4ODEsImV4cCI6MjExMDExODg4MX0.N9EBcPvyEz6MBx_jVhChL8jCBEBGlCDLgv_Jzk-WjS8'
       ),
       body := '{}'::jsonb,
       timeout_milliseconds := 30000
     ) $$
);

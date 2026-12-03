-- Chugalong website builder: people build a tour before they have an account,
-- so the public timetable lookups are opened to signed-out visitors too.
-- These only read the published rail timetable (no tours, no people), through
-- the same security-definer functions the app already uses.
grant execute on function public.trains_between(text, text, date, int, int) to anon;
grant execute on function public.train_stops(text, text, date, int) to anon;
grant execute on function public.timetable_status() to anon;
grant execute on function public.rail_edges() to anon;

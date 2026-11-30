-- Belt and braces for the train timetable tables.
-- They only hold public train times (no personal data), and the app can't reach them directly:
-- the timetable schema isn't exposed to the API and the app's roles have no access to it.
-- The app reads trains only through functions that run with the owner's rights.
-- This switches row-level security on anyway, so they pass security checks, and lets the
-- nightly import account (timetable_loader) keep loading them.

alter table timetable.services enable row level security;
alter table timetable.calls    enable row level security;
alter table timetable.meta     enable row level security;

drop policy if exists loader_all on timetable.services;
drop policy if exists loader_all on timetable.calls;
drop policy if exists loader_all on timetable.meta;
create policy loader_all on timetable.services for all to timetable_loader using (true) with check (true);
create policy loader_all on timetable.calls    for all to timetable_loader using (true) with check (true);
create policy loader_all on timetable.meta     for all to timetable_loader using (true) with check (true);

revoke all on all tables in schema timetable from anon, authenticated;
revoke usage on schema timetable from anon, authenticated;

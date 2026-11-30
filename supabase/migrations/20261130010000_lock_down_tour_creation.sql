-- Security tidy-up before launch.
-- 1. The old one-off "create the December tour" function could be called by anyone signed in
--    (including guests). The app never uses it, so it's switched off.
-- 2. Creating tours is now enforced by the database, not just hidden in the app:
--    guests (no account) can never create tours, and while the builder isn't public
--    only testers (you) can. To open the builder to everyone later, change
--    "select false" to "select true" in builder_open() below and run just that part.

revoke execute on function public.create_december_tour() from public, anon, authenticated;

-- True for people signed in with an email account (not guests who only entered a code).
create or replace function public.has_account()
returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u where u.id = auth.uid() and not coalesce(u.is_anonymous, false));
$$;
revoke all on function public.has_account() from public, anon;
grant execute on function public.has_account() to authenticated;

create or replace function public.builder_open()
returns boolean language sql stable as $$ select false $$;

drop policy if exists crawls_create on public.crawls;
create policy crawls_create on public.crawls for insert to authenticated
  with check (
    owner_id = auth.uid()
    and public.has_account()
    and (public.builder_open() or public.am_tester())
  );

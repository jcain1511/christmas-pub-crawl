-- A crawl can exist before anyone has signed in (e.g. set up from the SQL editor).
-- Whoever first enters its admin code becomes an admin via join_crawl().
alter table public.crawls alter column owner_id drop not null;

create or replace function public.add_owner_as_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_id is not null then
    insert into crawl_members (crawl_id, user_id, role) values (new.id, new.owner_id, 'admin')
    on conflict do nothing;
  end if;
  return new;
end $$;

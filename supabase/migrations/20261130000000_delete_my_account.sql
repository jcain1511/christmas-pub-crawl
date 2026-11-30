-- In-app account deletion (required by Apple for apps that let people create accounts).
-- Deleting the auth user cascades to: their profile, their memberships, and tours they OWN
-- (with all of those tours' stops and trains). Attendance rows keep the count but lose the link
-- (on delete set null). Tours with no owner (the hand-made 12 Dec tour) are never touched.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from auth.users where id = v_uid and is_anonymous) then
    raise exception 'no account to delete';
  end if;

  delete from public.crawls where owner_id = v_uid;
  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

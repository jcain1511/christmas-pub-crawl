-- Add your account as an organiser of every tour (except the nightly test
-- tours, which are rebuilt each night). Owners stay as they are, so tour
-- codes keep working exactly as before. Safe to run again.
--
-- Put YOUR sign-in email between the quotes on the next line, then Run.
with me as (
  select u.id, p.display_name
  from auth.users u left join public.profiles p on p.user_id = u.id
  where lower(u.email) = lower('YOUR-EMAIL-HERE')
)
insert into public.crawl_members (crawl_id, user_id, role, display_name)
select c.id, me.id, 'admin', me.display_name
from public.crawls c cross join me
where not coalesce(c.is_test, false)
on conflict (crawl_id, user_id) do update set role = 'admin';

-- Check: the tours your account now organises.
select c.name, c.crawl_date, m.role
from public.crawl_members m
join public.crawls c on c.id = m.crawl_id
join auth.users u on u.id = m.user_id
where lower(u.email) = lower('YOUR-EMAIL-HERE')
order by c.crawl_date;

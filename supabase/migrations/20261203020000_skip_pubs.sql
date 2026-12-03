-- Skipped pubs: when a train change leaves no time in a pub, the organiser can
-- skip it. It's ticked off like a finished pub (so the tour moves on), but marked
-- as missed: no celebration for the group, and it shows red.
alter table public.crawl_nodes add column if not exists skipped boolean not null default false;

-- Un-ticking a stop (or the nightly test-tour reset) clears the skip too.
create or replace function public.clear_skip_on_untick() returns trigger
language plpgsql as $$
begin
  if new.completed_at is null then
    new.skipped := false;
  end if;
  return new;
end;
$$;

drop trigger if exists crawl_nodes_clear_skip on public.crawl_nodes;
create trigger crawl_nodes_clear_skip
  before update of completed_at on public.crawl_nodes
  for each row execute function public.clear_skip_on_untick();

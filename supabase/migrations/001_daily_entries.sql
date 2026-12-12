-- Daily habits and tracker values. Safe to rerun.
-- The habit name check below is dropped again by 004 (custom habits).
create table if not exists public.daily_entries (
  user_id uuid not null references auth.users (id) on delete cascade,
  log_date date not null,
  completed_habits text[] not null default '{}'
    check (completed_habits <@ array['Sups', 'Sport', 'Walk', 'Stretch', 'Bed']::text[]),
  weight numeric(7, 2),
  sleep numeric(4, 2),
  kcal numeric(8, 1),
  protein numeric(7, 1),
  carbs numeric(7, 1),
  fat numeric(7, 1),
  primary key (user_id, log_date)
);

alter table public.daily_entries enable row level security;
revoke all on table public.daily_entries from anon;
grant select, insert, update, delete on table public.daily_entries to authenticated;

drop policy if exists "Users manage their own daily entries" on public.daily_entries;
create policy "Users manage their own daily entries"
  on public.daily_entries
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

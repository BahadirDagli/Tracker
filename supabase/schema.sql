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

create table if not exists public.todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  scope text not null check (scope in ('day', 'week')),
  due_date date,
  week_start date,
  is_completed boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (
    (scope = 'day' and due_date is not null and week_start is null)
    or (scope = 'week' and due_date is null and week_start is not null)
  )
);

alter table public.todos add column if not exists deleted_at timestamptz;

create index if not exists todos_user_due_date_idx
  on public.todos (user_id, due_date)
  where scope = 'day';

create index if not exists todos_user_week_start_idx
  on public.todos (user_id, week_start)
  where scope = 'week';

alter table public.todos enable row level security;
revoke all on table public.todos from anon;
grant select, insert, update, delete on table public.todos to authenticated;

drop policy if exists "Users manage their own todos" on public.todos;
create policy "Users manage their own todos"
  on public.todos
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

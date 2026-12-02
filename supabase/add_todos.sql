-- Run this once in the Supabase SQL Editor to enable cross-device todo sync.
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

-- Safe to rerun for projects where the todos table already exists.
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

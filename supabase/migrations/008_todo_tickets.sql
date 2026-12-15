-- Turns todos into tickets: status, priority, description, labels and a ticket number.
-- Also allows todos without a due date (scope 'none', the backlog). Safe to rerun.

alter table public.todos add column if not exists number integer check (number > 0);
alter table public.todos add column if not exists description text check (char_length(description) <= 4000);
alter table public.todos add column if not exists status text not null default 'todo'
  check (status in ('backlog', 'todo', 'in_progress', 'done'));
alter table public.todos add column if not exists priority smallint not null default 0 check (priority between 0 and 4);
alter table public.todos add column if not exists labels text[] not null default '{}'
  check (cardinality(labels) <= 8);
alter table public.todos add column if not exists updated_at timestamptz not null default now();

-- Completed todos from before this migration become "done".
update public.todos set status = 'done' where is_completed and status <> 'done';

-- Replace the old day/week checks with ones that also allow 'none'.
alter table public.todos drop constraint if exists todos_scope_check;
alter table public.todos drop constraint if exists todos_check;
alter table public.todos drop constraint if exists todos_scope_dates_check;
alter table public.todos add constraint todos_scope_check check (scope in ('day', 'week', 'none'));
alter table public.todos add constraint todos_scope_dates_check check (
  (scope = 'day' and due_date is not null and week_start is null)
  or (scope = 'week' and due_date is null and week_start is not null)
  or (scope = 'none' and due_date is null and week_start is null)
);

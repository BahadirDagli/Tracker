-- "Abnehmen fürs Bouldern": plan settings, weekly check-ins, calorie checks,
-- diet breaks and manually ticked training days, one row each. Safe to rerun.
-- Weight, calories and macros stay in daily_entries.

create table if not exists public.cut_entries (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('settings', 'checkin', 'review', 'pause', 'training')),
  entry_date date not null,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 20000),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists cut_entries_user_date_idx
  on public.cut_entries (user_id, entry_date);

alter table public.cut_entries enable row level security;
revoke all on table public.cut_entries from anon;
grant select, insert, update, delete on table public.cut_entries to authenticated;

drop policy if exists "Users manage their own cut entries" on public.cut_entries;
create policy "Users manage their own cut entries"
  on public.cut_entries for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

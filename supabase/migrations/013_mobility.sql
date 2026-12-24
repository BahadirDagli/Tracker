-- Mobility (stretching) sessions. Safe to rerun.
-- The routines themselves (stretches and hold times) live in the app.

create table if not exists public.mobility_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  routine_id text not null check (char_length(routine_id) between 1 and 64),
  session_date date not null,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  completed boolean not null default false,
  holds_done smallint not null default 0 check (holds_done between 0 and 500),
  holds_total smallint not null default 0 check (holds_total between 0 and 500),
  hold_seconds integer not null default 0 check (hold_seconds between 0 and 36000),
  note text check (char_length(note) <= 1000),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists mobility_sessions_user_date_idx
  on public.mobility_sessions (user_id, session_date);

alter table public.mobility_sessions enable row level security;
revoke all on table public.mobility_sessions from anon;
grant select, insert, update, delete on table public.mobility_sessions to authenticated;

drop policy if exists "Users manage their own mobility sessions" on public.mobility_sessions;
create policy "Users manage their own mobility sessions"
  on public.mobility_sessions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

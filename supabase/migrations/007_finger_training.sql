-- Finger training (fingerboard) sessions with effort rating. Safe to rerun.
-- The workouts themselves (grips, hang and rest times) live in the app.

create table if not exists public.finger_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  workout_id text not null check (char_length(workout_id) between 1 and 64),
  session_date date not null,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  completed boolean not null default false,
  hangs_done smallint not null default 0 check (hangs_done between 0 and 500),
  hangs_total smallint not null default 0 check (hangs_total between 0 and 500),
  hang_seconds integer not null default 0 check (hang_seconds between 0 and 36000),
  effort smallint check (effort between 1 and 5),
  hold_mm smallint check (hold_mm between 1 and 100),
  added_kg numeric(5, 1) check (added_kg between -200 and 200),
  note text check (char_length(note) <= 1000),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists finger_sessions_user_date_idx
  on public.finger_sessions (user_id, session_date);

alter table public.finger_sessions enable row level security;
revoke all on table public.finger_sessions from anon;
grant select, insert, update, delete on table public.finger_sessions to authenticated;

drop policy if exists "Users manage their own finger sessions" on public.finger_sessions;
create policy "Users manage their own finger sessions"
  on public.finger_sessions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Bouldering sessions: session type from the training rotation, board, effort, pain,
-- the climbed boulders (Fb grades) and optional benchmark results. Safe to rerun.

create table if not exists public.boulder_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  session_date date not null,
  session_type text not null check (char_length(session_type) between 1 and 32),
  plan_slot smallint check (plan_slot between 0 and 63),
  location text check (char_length(location) <= 60),
  board text check (board is null or board in ('moon', 'kilter')),
  board_angle smallint check (board_angle between 0 and 70),
  duration_min smallint check (duration_min between 1 and 600),
  rpe smallint check (rpe between 1 and 10),
  pain smallint check (pain between 0 and 10),
  note text check (char_length(note) <= 1000),
  -- [{ "id": "...", "grade": "6B+", "result": "flash" | "top" | "project", "attempts": 3, "board": true }]
  climbs jsonb not null default '[]'::jsonb check (jsonb_typeof(climbs) = 'array' and pg_column_size(climbs) <= 100000),
  -- { "bodyKg": 72, "hangKg": 20, "pullKg": 25, "enduranceSec": 45 }
  benchmark jsonb check (benchmark is null or jsonb_typeof(benchmark) = 'object'),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists boulder_sessions_user_date_idx
  on public.boulder_sessions (user_id, session_date);

alter table public.boulder_sessions enable row level security;
revoke all on table public.boulder_sessions from anon;
grant select, insert, update, delete on table public.boulder_sessions to authenticated;

drop policy if exists "Users manage their own boulder sessions" on public.boulder_sessions;
create policy "Users manage their own boulder sessions"
  on public.boulder_sessions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

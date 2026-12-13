-- Gym training log: workouts with exercises and sets, plus custom exercises. Safe to rerun.

-- 1. Own exercises (the built-in exercise library lives in the app).
create table if not exists public.gym_exercises (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  muscle_group text not null default 'other' check (char_length(muscle_group) <= 20),
  kind text not null default 'weight' check (kind in ('weight', 'bodyweight')),
  archived boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.gym_exercises enable row level security;
revoke all on table public.gym_exercises from anon;
grant select, insert, update, delete on table public.gym_exercises to authenticated;

drop policy if exists "Users manage their own gym exercises" on public.gym_exercises;
create policy "Users manage their own gym exercises"
  on public.gym_exercises for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 2. Workouts. Exercises and sets are stored together as JSON:
--    [{ "id": "...", "exerciseId": "bench-press", "note": "", "sets": [{ "id": "...", "weight": 60, "reps": 8, "done": true, "type": "normal" }] }]
create table if not exists public.gym_workouts (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  workout_date date not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  note text check (char_length(note) <= 1000),
  exercises jsonb not null default '[]'::jsonb check (jsonb_typeof(exercises) = 'array' and pg_column_size(exercises) <= 200000),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists gym_workouts_user_date_idx
  on public.gym_workouts (user_id, workout_date);

alter table public.gym_workouts enable row level security;
revoke all on table public.gym_workouts from anon;
grant select, insert, update, delete on table public.gym_workouts to authenticated;

drop policy if exists "Users manage their own gym workouts" on public.gym_workouts;
create policy "Users manage their own gym workouts"
  on public.gym_workouts for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

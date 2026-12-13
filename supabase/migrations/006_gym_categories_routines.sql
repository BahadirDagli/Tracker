-- Workout categories (Push, Pull, Legs …), routines (templates) and the training split. Safe to rerun.

-- 1. Category per workout.
alter table public.gym_workouts
  add column if not exists category text check (category is null or char_length(category) <= 20);

-- 2. Routines: saved workouts to start from, grouped by category.
--    exercises: [{ "exerciseId": "bench-press", "sets": 3, "reps": "6-10", "note": "" }]
create table if not exists public.gym_routines (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  category text check (category is null or char_length(category) <= 20),
  exercises jsonb not null default '[]'::jsonb check (jsonb_typeof(exercises) = 'array' and pg_column_size(exercises) <= 50000),
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

alter table public.gym_routines enable row level security;
revoke all on table public.gym_routines from anon;
grant select, insert, update, delete on table public.gym_routines to authenticated;

drop policy if exists "Users manage their own gym routines" on public.gym_routines;
create policy "Users manage their own gym routines"
  on public.gym_routines for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 3. Training split, e.g. ["push", "pull", "legs"], used to suggest the next workout.
create table if not exists public.gym_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  split jsonb not null default '[]'::jsonb check (jsonb_typeof(split) = 'array' and jsonb_array_length(split) <= 14),
  updated_at timestamptz not null default now()
);

alter table public.gym_settings enable row level security;
revoke all on table public.gym_settings from anon;
grant select, insert, update, delete on table public.gym_settings to authenticated;

drop policy if exists "Users manage their own gym settings" on public.gym_settings;
create policy "Users manage their own gym settings"
  on public.gym_settings for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

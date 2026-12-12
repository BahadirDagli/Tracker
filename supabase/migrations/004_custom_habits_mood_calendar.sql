-- Custom habits, mood + notes per day, and appointments. Safe to rerun.

-- 1. Habits are no longer a fixed list: completed_habits now stores habit ids.
--    The five original habits keep their names as ids, so existing history stays valid.
alter table public.daily_entries
  drop constraint if exists daily_entries_completed_habits_check;

alter table public.daily_entries
  add column if not exists mood smallint check (mood between 1 and 5),
  add column if not exists note text check (char_length(note) <= 2000);

create table if not exists public.habits (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  detail text check (char_length(detail) <= 80),
  icon text not null default 'target',
  weekly_target smallint not null default 7 check (weekly_target between 1 and 7),
  sort_order integer not null default 0,
  archived boolean not null default false,
  start_date date,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.habits enable row level security;
revoke all on table public.habits from anon;
grant select, insert, update, delete on table public.habits to authenticated;

drop policy if exists "Users manage their own habits" on public.habits;
create policy "Users manage their own habits"
  on public.habits for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 2. Appointments created in the app.
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  event_date date not null,
  start_time time,
  end_time time,
  location text check (char_length(location) <= 120),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_time is null or (start_time is not null and end_time > start_time))
);

create index if not exists calendar_events_user_date_idx
  on public.calendar_events (user_id, event_date);

alter table public.calendar_events enable row level security;
revoke all on table public.calendar_events from anon;
grant select, insert, update, delete on table public.calendar_events to authenticated;

drop policy if exists "Users manage their own calendar events" on public.calendar_events;
create policy "Users manage their own calendar events"
  on public.calendar_events for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 3. Subscribed calendars (iCal / ICS links from Google, Apple, Outlook …).
create table if not exists public.calendar_feeds (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  url text not null check (url like 'https://%' and char_length(url) <= 2000),
  color text not null default '#4f7cac' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);

alter table public.calendar_feeds enable row level security;
revoke all on table public.calendar_feeds from anon;
grant select, insert, update, delete on table public.calendar_feeds to authenticated;

drop policy if exists "Users manage their own calendar feeds" on public.calendar_feeds;
create policy "Users manage their own calendar feeds"
  on public.calendar_feeds for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

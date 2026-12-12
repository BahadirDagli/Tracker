-- Apple Health sleep stages, written by /api/health/sleep. Safe to rerun.
create table if not exists public.sleep_samples (
  user_id uuid not null references auth.users (id) on delete cascade,
  sleep_date date not null,
  start timestamptz not null,
  end_at timestamptz not null,
  stage text not null check (stage in ('awake', 'rem', 'core', 'deep', 'asleep')),
  check (end_at > start),
  primary key (user_id, sleep_date, start, end_at, stage)
);

create index if not exists sleep_samples_user_date_idx
  on public.sleep_samples (user_id, sleep_date, start);

alter table public.sleep_samples enable row level security;
revoke all on table public.sleep_samples from anon;
grant select on table public.sleep_samples to authenticated;

drop policy if exists "Users read their own sleep samples" on public.sleep_samples;
create policy "Users read their own sleep samples"
  on public.sleep_samples for select to authenticated
  using ((select auth.uid()) = user_id);

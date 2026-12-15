-- Sleep rating per day (1 = schlecht … 5 = erholt). Safe to rerun.
alter table public.daily_entries
  add column if not exists sleep_quality smallint check (sleep_quality between 1 and 5);

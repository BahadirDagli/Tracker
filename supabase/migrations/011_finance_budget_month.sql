-- Lets a booking count for another month than the one it was booked in,
-- e.g. December salary paid at the end of November. Safe to rerun.
alter table public.finance_transactions add column if not exists budget_month text
  check (budget_month is null or budget_month ~ '^\d{4}-(0[1-9]|1[0-2])$');

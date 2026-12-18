-- Finances (Haushaltsbuch): transactions plus the small lists around them
-- (accounts, categories, rules, budgets, fixed costs, savings goals). Safe to rerun.

-- 1. Transactions, one row per booking. Amounts are whole cents (negative = money out).
create table if not exists public.finance_transactions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text not null check (char_length(account_id) between 1 and 64),
  booked_on date not null,
  amount_cents bigint not null check (abs(amount_cents) <= 100000000000),
  counterparty text not null default '' check (char_length(counterparty) <= 200),
  purpose text not null default '' check (char_length(purpose) <= 500),
  category_id text check (char_length(category_id) <= 64),
  note text not null default '' check (char_length(note) <= 500),
  import_hash text check (char_length(import_hash) <= 128),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists finance_transactions_user_date_idx
  on public.finance_transactions (user_id, booked_on);

alter table public.finance_transactions enable row level security;
revoke all on table public.finance_transactions from anon;
grant select, insert, update, delete on table public.finance_transactions to authenticated;

drop policy if exists "Users manage their own finance transactions" on public.finance_transactions;
create policy "Users manage their own finance transactions"
  on public.finance_transactions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 2. Accounts, categories, rules, budgets, fixed costs and goals. Each list is small,
--    so every entry is stored as JSON under its kind.
create table if not exists public.finance_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('account', 'category', 'rule', 'budget', 'recurring', 'goal')),
  id text not null check (char_length(id) between 1 and 64),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 20000),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, kind, id)
);

alter table public.finance_items enable row level security;
revoke all on table public.finance_items from anon;
grant select, insert, update, delete on table public.finance_items to authenticated;

drop policy if exists "Users manage their own finance items" on public.finance_items;
create policy "Users manage their own finance items"
  on public.finance_items for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

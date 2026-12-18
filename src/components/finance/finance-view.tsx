"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, ChevronRight, Landmark, Settings2, Target, Wallet } from "lucide-react";
import { Card, CardHeader, SegmentedControl, StatTile } from "@/components/ui/card";
import {
  accountBalance,
  formatEuro,
  goalProgress,
  monthSummary,
  nextDueFrom,
  shiftMonth,
  type FinanceSnapshot,
} from "@/lib/finance";
import { BudgetPanel, GoalsPanel, RecurringPanel } from "./finance-plan";
import { FinanceSettingsSheet } from "./finance-settings";
import { TransactionsPanel } from "./finance-transactions";
import { Bar, CategoryDot, EmptyState, formatDateShort, Money, monthLabel, MonthSwitcher } from "./finance-ui";

type Tab = "overview" | "transactions" | "budget" | "recurring" | "goals";

const tabs: readonly (readonly [Tab, string])[] = [
  ["overview", "Übersicht"],
  ["transactions", "Buchungen"],
  ["budget", "Budget"],
  ["recurring", "Fixkosten"],
  ["goals", "Sparziele"],
];

export function FinanceView({
  finance,
  todayKey,
  migrationNote,
  onWrite,
}: {
  finance: FinanceSnapshot;
  todayKey: string;
  migrationNote: boolean;
  onWrite: (write: Promise<void>) => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [monthKey, setMonthKey] = useState(todayKey.slice(0, 7));
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Finanzen</h1>
          <p className="text-sm text-muted">Wohin dein Geld geht und wie viel du sparst</p>
        </div>
        <button type="button" onClick={() => setSettingsOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-forest hover:bg-surface-2"><Settings2 size={14} />Konten & Kategorien</button>
      </div>

      {migrationNote && (
        <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>Die Datenbank-Migration 010 fehlt noch. Finanzdaten bleiben bis dahin nur auf diesem Gerät. Führe <code className="rounded bg-amber-500/15 px-1">supabase/migrations/010_finance.sql</code> im Supabase SQL-Editor aus.</span>
        </div>
      )}

      <div className="-mx-1 overflow-x-auto px-1">
        <SegmentedControl label="Finanzbereich" value={tab} onChange={setTab} options={tabs} />
      </div>

      {tab === "overview" && <Overview finance={finance} monthKey={monthKey} todayKey={todayKey} onMonthChange={setMonthKey} onOpen={setTab} onOpenSettings={() => setSettingsOpen(true)} />}
      {tab === "transactions" && <TransactionsPanel finance={finance} monthKey={monthKey} todayKey={todayKey} onMonthChange={setMonthKey} onWrite={onWrite} onOpenSettings={() => setSettingsOpen(true)} />}
      {tab === "budget" && <BudgetPanel finance={finance} monthKey={monthKey} todayKey={todayKey} onMonthChange={setMonthKey} onWrite={onWrite} />}
      {tab === "recurring" && <RecurringPanel finance={finance} todayKey={todayKey} onWrite={onWrite} />}
      {tab === "goals" && <GoalsPanel finance={finance} todayKey={todayKey} onWrite={onWrite} />}

      <FinanceSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} finance={finance} onWrite={onWrite} />
    </div>
  );
}

function Overview({
  finance, monthKey, todayKey, onMonthChange, onOpen, onOpenSettings,
}: {
  finance: FinanceSnapshot;
  monthKey: string;
  todayKey: string;
  onMonthChange: (monthKey: string) => void;
  onOpen: (tab: Tab) => void;
  onOpenSettings: () => void;
}) {
  const summary = useMemo(() => monthSummary(finance.transactions, finance.category, monthKey), [finance.transactions, finance.category, monthKey]);
  const history = useMemo(() => Array.from({ length: 12 }, (_, index) => {
    const key = shiftMonth(monthKey, index - 11);
    const month = monthSummary(finance.transactions, finance.category, key);
    return { key, income: month.income, expenses: month.expenses };
  }), [finance.transactions, finance.category, monthKey]);
  const accounts = finance.account.filter((account) => !account.archived);
  const netWorth = accounts.reduce((sum, account) => sum + accountBalance(account, finance.transactions), 0);
  const categories = new Map(finance.category.map((category) => [category.id, category]));
  const spending = [...summary.byCategory.entries()].filter(([, value]) => value > 0).sort((first, second) => second[1] - first[1]);
  const topSpending = spending.slice(0, 8);
  const maxSpending = topSpending[0]?.[1] ?? 1;
  const budgets = new Map(finance.budget.map((budget) => [budget.categoryId, budget.amountCents]));
  const goals = finance.goal.filter((goal) => !goal.archived).map((goal) => ({ goal, progress: goalProgress(goal, finance.account, finance.transactions, todayKey) }));
  const in14 = (() => { const date = new Date(`${todayKey}T00:00:00`); date.setDate(date.getDate() + 14); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; })();
  const upcoming = finance.recurring.filter((item) => item.active).map((item) => ({ item, due: nextDueFrom(item, todayKey) }))
    .filter(({ due }) => due <= in14).sort((first, second) => first.due.localeCompare(second.due));

  if (!accounts.length && !finance.transactions.length) {
    return (
      <Card>
        <EmptyState title="Leg los mit deinem ersten Konto" action={<button type="button" onClick={onOpenSettings} className="rounded-xl bg-forest px-4 py-2 text-sm font-semibold text-forest-contrast hover:bg-forest/90">Konto anlegen</button>}>
          Lege dein Sparkasse-Girokonto mit dem aktuellen Kontostand an und importiere danach die Umsätze als CSV. Kategorien und Regeln für typische Händler sind schon vorbereitet.
        </EmptyState>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <MonthSwitcher monthKey={monthKey} maxMonth={shiftMonth(todayKey.slice(0, 7), 1)} onChange={onMonthChange} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Vermögen" value={formatEuro(netWorth, true)} tone="accent" icon={<Landmark size={13} />} caption={`${accounts.length} ${accounts.length === 1 ? "Konto" : "Konten"} heute`} />
        <StatTile label="Einnahmen" value={formatEuro(summary.income, true)} caption={monthLabel(monthKey)} />
        <StatTile label="Ausgaben" value={formatEuro(summary.expenses, true)} caption={summary.saving ? `+ ${formatEuro(summary.saving, true)} gespart` : monthLabel(monthKey)} />
        <StatTile
          label="Sparquote"
          value={summary.savingsRate === null || summary.savingsRate < -1 ? "—" : `${Math.round(summary.savingsRate * 100)}`}
          unit={summary.savingsRate === null || summary.savingsRate < -1 ? undefined : "%"}
          caption={summary.net >= 0 ? `${formatEuro(summary.net, true)} übrig` : `${formatEuro(-summary.net, true)} mehr ausgegeben`}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <Card>
            <CardHeader title="Ausgaben nach Kategorie" icon={<Wallet size={17} />} subtitle={monthLabel(monthKey)}>
              <button type="button" onClick={() => onOpen("budget")} className="inline-flex items-center gap-0.5 text-xs font-medium text-forest hover:underline">Budget<ChevronRight size={14} /></button>
            </CardHeader>
            {topSpending.length === 0 ? (
              <p className="text-sm text-muted">In diesem Monat gibt es noch keine Ausgaben.</p>
            ) : (
              <ul className="grid gap-3">
                {topSpending.map(([categoryId, value]) => {
                  const category = categoryId ? categories.get(categoryId) : null;
                  const budget = categoryId ? budgets.get(categoryId) : undefined;
                  return (
                    <li key={categoryId ?? "none"} className="grid gap-1">
                      <div className="flex items-center gap-2 text-sm">
                        <CategoryDot category={category} />
                        <span className="min-w-0 flex-1 truncate text-ink">{category?.name ?? "Ohne Kategorie"}</span>
                        <Money cents={value} round className="font-semibold text-ink" />
                        {budget ? <span className="w-20 text-right text-xs text-muted">von {formatEuro(budget, true)}</span> : null}
                      </div>
                      <Bar ratio={budget ? value / budget : value / maxSpending} color={budget ? category?.color : category?.color ?? "var(--muted)"} />
                    </li>
                  );
                })}
                {spending.length > topSpending.length && <li className="text-xs text-muted">und {spending.length - topSpending.length} weitere Kategorien</li>}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Einnahmen und Ausgaben" subtitle="Letzte 12 Monate" />
            <CashflowChart months={history} />
          </Card>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <Card>
            <CardHeader title="Sparziele" icon={<Target size={17} />}>
              <button type="button" onClick={() => onOpen("goals")} className="inline-flex items-center gap-0.5 text-xs font-medium text-forest hover:underline">Alle<ChevronRight size={14} /></button>
            </CardHeader>
            {goals.length === 0 ? (
              <button type="button" onClick={() => onOpen("goals")} className="text-sm text-forest hover:underline">Erstes Sparziel anlegen</button>
            ) : (
              <ul className="grid gap-3">
                {goals.map(({ goal, progress }) => (
                  <li key={goal.id} className="grid gap-1">
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="truncate font-medium text-ink">{goal.name}</span>
                      <span className="shrink-0 text-muted">{formatEuro(progress.saved, true)} / {formatEuro(goal.targetCents, true)}</span>
                    </div>
                    <Bar ratio={progress.ratio} color={goal.color} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Fällig in 14 Tagen" icon={<CalendarClock size={17} />}>
              <button type="button" onClick={() => onOpen("recurring")} className="inline-flex items-center gap-0.5 text-xs font-medium text-forest hover:underline">Fixkosten<ChevronRight size={14} /></button>
            </CardHeader>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted">{finance.recurring.length ? "Keine festen Zahlungen in den nächsten 14 Tagen." : "Trage deine Fixkosten ein, dann siehst du hier, was bald abgeht."}</p>
            ) : (
              <ul className="divide-y divide-line">
                {upcoming.map(({ item, due }) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0"><span className="block truncate text-ink">{item.name}</span><span className="text-xs text-muted">{formatDateShort(due)}</span></span>
                    <Money cents={item.amountCents} signed className="font-semibold" />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Konten" icon={<Landmark size={17} />}>
              <button type="button" onClick={onOpenSettings} className="text-xs font-medium text-forest hover:underline">Verwalten</button>
            </CardHeader>
            <ul className="divide-y divide-line">
              {accounts.map((account) => (
                <li key={account.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span className="truncate text-ink">{account.name}</span>
                  <Money cents={accountBalance(account, finance.transactions)} className="font-semibold text-ink" />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** Paired bars per month: income (green) and expenses (red-ish). */
function CashflowChart({ months }: { months: { key: string; income: number; expenses: number }[] }) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(1, ...months.flatMap((month) => [month.income, month.expenses]));
  const shown = months.find((month) => month.key === active) ?? months[months.length - 1];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="font-medium capitalize text-ink">{monthLabel(shown.key)}</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-forest" />Einnahmen {formatEuro(shown.income, true)}</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-[#e5484d]" />Ausgaben {formatEuro(shown.expenses, true)}</span>
      </div>
      <div className="flex h-36 items-end gap-1 sm:gap-2" onMouseLeave={() => setActive(null)}>
        {months.map((month) => (
          <button
            key={month.key}
            type="button"
            aria-label={`${monthLabel(month.key)}: Einnahmen ${formatEuro(month.income, true)}, Ausgaben ${formatEuro(month.expenses, true)}`}
            onMouseEnter={() => setActive(month.key)}
            onFocus={() => setActive(month.key)}
            onClick={() => setActive(month.key)}
            className={`flex h-full flex-1 items-end justify-center gap-0.5 rounded-md transition-colors ${shown.key === month.key ? "bg-surface-2" : ""}`}
          >
            <span className="w-1/3 max-w-3 rounded-t-sm bg-forest" style={{ height: `${(month.income / max) * 100}%` }} />
            <span className="w-1/3 max-w-3 rounded-t-sm bg-[#e5484d]" style={{ height: `${(month.expenses / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-1 sm:gap-2">
        {months.map((month) => (
          <span key={month.key} className="flex-1 text-center text-[10px] text-muted">{monthLabel(month.key).slice(0, 3)}</span>
        ))}
      </div>
    </div>
  );
}

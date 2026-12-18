"use client";

import { useMemo, useState, type FormEvent } from "react";
import { CalendarClock, PiggyBank, Plus, Target, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Sheet, StatTile } from "@/components/ui/card";
import {
  categoryPalette,
  centsToInput,
  deleteFinanceItem,
  formatEuro,
  goalProgress,
  monthlyEquivalent,
  monthSummary,
  newFinanceId,
  nextDueFrom,
  parseEuro,
  recurringIntervals,
  saveFinanceItem,
  shiftMonth,
  type FinanceGoal,
  type FinanceRecurring,
  type FinanceSnapshot,
  type RecurringInterval,
} from "@/lib/finance";
import { cn } from "@/lib/utils";
import { CategoryOptions } from "./finance-transactions";
import { Bar, CategoryDot, EmptyState, Field, formatDateShort, Money, monthLabel, MonthSwitcher, Select, TextInput } from "./finance-ui";

type Write = (write: Promise<void>) => void;

/* ------------------------------------------------------------------ */
/* Budget                                                              */
/* ------------------------------------------------------------------ */

export function BudgetPanel({ finance, monthKey, todayKey, onMonthChange, onWrite }: { finance: FinanceSnapshot; monthKey: string; todayKey: string; onMonthChange: (monthKey: string) => void; onWrite: Write }) {
  const summary = useMemo(() => monthSummary(finance.transactions, finance.category, monthKey), [finance.transactions, finance.category, monthKey]);
  const average = useMemo(() => {
    const months = [1, 2, 3].map((offset) => monthSummary(finance.transactions, finance.category, shiftMonth(monthKey, -offset)));
    const result = new Map<string | null, number>();
    for (const month of months) month.byCategory.forEach((value, key) => result.set(key, (result.get(key) ?? 0) + value / 3));
    return result;
  }, [finance.transactions, finance.category, monthKey]);
  const budgets = new Map(finance.budget.map((budget) => [budget.categoryId, budget.amountCents]));
  const expenseCategories = finance.category.filter((category) => category.kind === "expense" && !category.archived);
  const totalBudget = expenseCategories.reduce((sum, category) => sum + (budgets.get(category.id) ?? 0), 0);
  const budgetedSpent = expenseCategories.reduce((sum, category) => sum + (budgets.get(category.id) ? summary.byCategory.get(category.id) ?? 0 : 0), 0);
  const uncategorized = summary.byCategory.get(null) ?? 0;
  const rows = [...expenseCategories].sort((first, second) =>
    Number(Boolean(budgets.get(second.id))) - Number(Boolean(budgets.get(first.id)))
    || (summary.byCategory.get(second.id) ?? 0) - (summary.byCategory.get(first.id) ?? 0));

  function setBudget(categoryId: string, value: string) {
    const cents = value.trim() === "" ? 0 : parseEuro(value);
    if (cents === null || cents === (budgets.get(categoryId) ?? 0)) return;
    if (cents <= 0) onWrite(deleteFinanceItem("budget", categoryId));
    else onWrite(saveFinanceItem("budget", { id: categoryId, categoryId, amountCents: Math.abs(cents), updatedAt: "" }));
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <MonthSwitcher monthKey={monthKey} maxMonth={shiftMonth(todayKey.slice(0, 7), 1)} onChange={onMonthChange} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Budget gesamt" value={formatEuro(totalBudget, true)} caption="pro Monat" />
        <StatTile label="Davon ausgegeben" value={formatEuro(budgetedSpent, true)} caption={totalBudget ? `${Math.round((budgetedSpent / totalBudget) * 100)} % verbraucht` : "Noch kein Budget"} />
        <StatTile label="Noch verfügbar" value={formatEuro(totalBudget - budgetedSpent, true)} tone="accent" caption={monthLabel(monthKey)} />
        <StatTile label="Einnahmen" value={formatEuro(summary.income, true)} caption={summary.income ? `${formatEuro(summary.income - totalBudget, true)} nach Budget` : "in diesem Monat"} />
      </div>
      <Card>
        <CardHeader title="Budget pro Kategorie" subtitle="Betrag eintragen, um ein Monatsbudget festzulegen. Daneben steht dein Durchschnitt der letzten 3 Monate." />
        {expenseCategories.length === 0 ? (
          <EmptyState title="Keine Ausgaben-Kategorien">Lege unter „Konten & Kategorien“ Kategorien an.</EmptyState>
        ) : (
          <ul className="grid gap-3">
            {rows.map((category) => {
              const spent = summary.byCategory.get(category.id) ?? 0;
              const budget = budgets.get(category.id) ?? 0;
              return (
                <li key={category.id} className="grid gap-1.5">
                  <div className="flex items-center gap-2">
                    <CategoryDot category={category} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{category.name}</span>
                    <span className="hidden text-xs text-muted sm:inline">Ø {formatEuro(Math.round(average.get(category.id) ?? 0), true)}</span>
                    <Money cents={spent} round className="w-20 text-right text-sm font-semibold text-ink" />
                    <span className="text-xs text-muted">von</span>
                    <input
                      key={`${category.id}-${budget}`}
                      aria-label={`Budget für ${category.name}`}
                      inputMode="decimal"
                      defaultValue={budget ? centsToInput(budget).replace(/,00$/, "") : ""}
                      placeholder="—"
                      onBlur={(event) => setBudget(category.id, event.target.value)}
                      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                      className="h-8 w-20 rounded-lg border border-line bg-surface px-2 text-right text-base tabular-nums text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest sm:text-sm"
                    />
                  </div>
                  {budget > 0 && <Bar ratio={spent / budget} color={category.color} />}
                </li>
              );
            })}
          </ul>
        )}
        {uncategorized > 0 && <p className="mt-4 text-xs text-muted">Dazu kommen <Money cents={uncategorized} className="font-semibold text-ink" /> Ausgaben ohne Kategorie.</p>}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Fixed costs                                                         */
/* ------------------------------------------------------------------ */

export function RecurringPanel({ finance, todayKey, onWrite }: { finance: FinanceSnapshot; todayKey: string; onWrite: Write }) {
  const [editing, setEditing] = useState<FinanceRecurring | null>(null);
  const [creating, setCreating] = useState(false);
  const categories = new Map(finance.category.map((category) => [category.id, category]));
  const active = finance.recurring.filter((item) => item.active);
  const items = [...finance.recurring].map((item) => ({ item, due: nextDueFrom(item, todayKey) }))
    .sort((first, second) => Number(second.item.active) - Number(first.item.active) || first.due.localeCompare(second.due));
  const monthlyCosts = -active.filter((item) => item.amountCents < 0).reduce((sum, item) => sum + monthlyEquivalent(item), 0);
  const monthlyIncome = active.filter((item) => item.amountCents > 0).reduce((sum, item) => sum + monthlyEquivalent(item), 0);
  const in30 = shiftDays(todayKey, 30);
  const dueSoon = items.filter(({ item, due }) => item.active && item.amountCents < 0 && due <= in30).reduce((sum, { item }) => sum - item.amountCents, 0);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Fixkosten pro Monat" value={formatEuro(monthlyCosts, true)} tone="accent" caption="Jahresbeträge anteilig" />
        <StatTile label="Pro Jahr" value={formatEuro(monthlyCosts * 12, true)} />
        <StatTile label="Fällig in 30 Tagen" value={formatEuro(dueSoon, true)} />
        <StatTile label="Feste Einnahmen" value={formatEuro(monthlyIncome, true)} caption={monthlyIncome ? `${formatEuro(monthlyIncome - monthlyCosts, true)} bleiben frei` : "z. B. Gehalt eintragen"} />
      </div>
      <Card>
        <CardHeader title="Verträge, Abos & feste Zahlungen" icon={<CalendarClock size={17} />}>
          <Button size="sm" variant="primary" className="gap-1.5" onClick={() => setCreating(true)}><Plus size={14} />Hinzufügen</Button>
        </CardHeader>
        {items.length === 0 ? (
          <EmptyState title="Noch keine Fixkosten" action={<Button size="sm" variant="primary" onClick={() => setCreating(true)}>Erste Zahlung eintragen</Button>}>
            Trage Miete, Versicherungen, Handyvertrag, Streaming-Abos und dein Gehalt ein. Dann siehst du, was jeden Monat sicher weggeht.
          </EmptyState>
        ) : (
          <ul className="-mx-1 divide-y divide-line">
            {items.map(({ item, due }) => {
              const category = item.categoryId ? categories.get(item.categoryId) : null;
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => setEditing(item)} className={cn("flex w-full items-center gap-3 px-1 py-2.5 text-left", !item.active && "opacity-50")}>
                    <CategoryDot category={category} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{item.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {recurringIntervals.find(([months]) => months === item.intervalMonths)?.[1]}
                        {item.active ? ` · nächste am ${formatDateShort(due)}` : " · pausiert"}
                        {category && ` · ${category.name}`}
                      </span>
                    </span>
                    <span className="text-right">
                      <Money cents={item.amountCents} signed className="block text-sm font-semibold" />
                      {item.intervalMonths > 1 && <span className="block text-[11px] text-muted">{formatEuro(Math.abs(monthlyEquivalent(item)))}/Monat</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Sheet
        open={creating || Boolean(editing)}
        onClose={() => { setCreating(false); setEditing(null); }}
        title={editing ? "Zahlung bearbeiten" : "Feste Zahlung"}
        footer={(
          <div className="flex items-center gap-2">
            {editing && <Button type="button" variant="ghost" className="gap-1.5 text-red-600 hover:bg-red-500/10 hover:text-red-600" onClick={() => { onWrite(deleteFinanceItem("recurring", editing.id)); setEditing(null); }}><Trash2 size={15} />Löschen</Button>}
            <Button type="submit" form="recurring-form" variant="primary" className="ml-auto">Speichern</Button>
          </div>
        )}
      >
        {(creating || editing) && (
          <RecurringForm key={editing?.id ?? "new"} item={editing} finance={finance} todayKey={todayKey} onSave={(item) => { onWrite(saveFinanceItem("recurring", item)); setCreating(false); setEditing(null); }} />
        )}
      </Sheet>
    </div>
  );
}

function shiftDays(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function RecurringForm({ item, finance, todayKey, onSave }: { item: FinanceRecurring | null; finance: FinanceSnapshot; todayKey: string; onSave: (item: FinanceRecurring) => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [direction, setDirection] = useState<"out" | "in">(item && item.amountCents > 0 ? "in" : "out");
  const [amount, setAmount] = useState(item ? centsToInput(Math.abs(item.amountCents)) : "");
  const [interval, setIntervalMonths] = useState<RecurringInterval>(item?.intervalMonths ?? 1);
  const [nextDue, setNextDue] = useState(item?.nextDue ?? todayKey);
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? "");
  const [active, setActive] = useState(item?.active ?? true);
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseEuro(amount);
    if (!name.trim()) { setError("Gib einen Namen ein."); return; }
    if (cents === null || cents === 0) { setError("Gib einen Betrag ein."); return; }
    onSave({ id: item?.id ?? newFinanceId(), name: name.trim(), amountCents: Math.abs(cents) * (direction === "out" ? -1 : 1), intervalMonths: interval, nextDue, categoryId: categoryId || null, active, updatedAt: "" });
  }

  return (
    <form id="recurring-form" onSubmit={submit} className="grid gap-4">
      <Field label="Name"><TextInput autoFocus={!item} value={name} maxLength={60} onChange={(event) => { setName(event.target.value); setError(""); }} placeholder="z. B. Miete, Netflix, Haftpflicht" /></Field>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Art">
        {([["out", "Kosten"], ["in", "Einnahme"]] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={direction === value} onClick={() => setDirection(value)} className={cn("h-10 rounded-xl border text-sm font-medium", direction === value ? "border-forest bg-sage text-forest" : "border-line text-muted hover:text-ink")}>{label}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Betrag in €"><TextInput inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setError(""); }} placeholder="0,00" /></Field>
        <Field label="Turnus">
          <Select value={interval} onChange={(event) => setIntervalMonths(Number(event.target.value) as RecurringInterval)}>
            {recurringIntervals.map(([months, label]) => <option key={months} value={months}>{label}</option>)}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nächste Fälligkeit"><TextInput type="date" required value={nextDue} onChange={(event) => setNextDue(event.target.value)} /></Field>
        <Field label="Kategorie">
          <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">Ohne Kategorie</option>
            <CategoryOptions categories={finance.category} />
          </Select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="accent-[var(--forest)]" />Aktiv (abwählen, wenn gekündigt oder pausiert)
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Savings goals                                                       */
/* ------------------------------------------------------------------ */

export function GoalsPanel({ finance, todayKey, onWrite }: { finance: FinanceSnapshot; todayKey: string; onWrite: Write }) {
  const [editing, setEditing] = useState<FinanceGoal | null>(null);
  const [creating, setCreating] = useState(false);
  const [depositFor, setDepositFor] = useState<FinanceGoal | null>(null);
  const goals = finance.goal.filter((goal) => !goal.archived);
  const progress = goals.map((goal) => ({ goal, progress: goalProgress(goal, finance.account, finance.transactions, todayKey) }));
  const totalSaved = progress.reduce((sum, entry) => sum + entry.progress.saved, 0);
  const totalTarget = goals.reduce((sum, goal) => sum + goal.targetCents, 0);
  const monthly = goals.reduce((sum, goal) => sum + goal.monthlyCents, 0);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile label="Gespart für Ziele" value={formatEuro(totalSaved, true)} tone="accent" caption={totalTarget ? `von ${formatEuro(totalTarget, true)}` : undefined} />
        <StatTile label="Geplante Sparrate" value={formatEuro(monthly, true)} caption="pro Monat, alle Ziele" />
        <StatTile label="Aktive Ziele" value={String(goals.length)} />
      </div>
      <div className="flex justify-end">
        <Button size="sm" variant="primary" className="gap-1.5" onClick={() => setCreating(true)}><Plus size={14} />Neues Sparziel</Button>
      </div>
      {goals.length === 0 ? (
        <EmptyState title="Noch keine Sparziele" action={<Button size="sm" variant="primary" onClick={() => setCreating(true)}>Sparziel anlegen</Button>}>
          Zum Beispiel ein Notgroschen von drei Monatsausgaben, Urlaub oder ein neues Auto. Verknüpfe ein Tagesgeldkonto, dann zählt dessen Kontostand automatisch.
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {progress.map(({ goal, progress: state }) => {
            const account = goal.accountId ? finance.account.find((entry) => entry.id === goal.accountId) : null;
            return (
              <Card key={goal.id} className="grid gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-2 text-base font-semibold text-ink"><Target size={16} style={{ color: goal.color }} /><span className="truncate">{goal.name}</span></h3>
                    <p className="mt-0.5 text-xs text-muted">{account ? `Kontostand von ${account.name}` : "Manuell erfasst"}{goal.targetDate && ` · Ziel bis ${formatDateShort(goal.targetDate)}`}</p>
                  </div>
                  <button type="button" onClick={() => setEditing(goal)} className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium text-forest hover:bg-surface-2">Bearbeiten</button>
                </div>
                <div>
                  <p className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-semibold tabular-nums tracking-tight text-ink">{formatEuro(state.saved, true)}</span>
                    <span className="text-sm text-muted">von {formatEuro(goal.targetCents, true)} · {Math.round(state.ratio * 100)} %</span>
                  </p>
                  <Bar ratio={state.ratio} color={goal.color} className="mt-2 h-2.5" />
                </div>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-surface-2 px-3 py-2">
                    <dt className="text-muted">Sparrate</dt>
                    <dd className="mt-0.5 font-semibold text-ink">{goal.monthlyCents ? `${formatEuro(goal.monthlyCents, true)} / Monat` : "nicht festgelegt"}</dd>
                  </div>
                  <div className="rounded-xl bg-surface-2 px-3 py-2">
                    <dt className="text-muted">Erreicht</dt>
                    <dd className="mt-0.5 font-semibold text-ink">
                      {state.remaining === 0 ? "Geschafft" : state.projectedDate ? `${monthLabel(state.projectedDate.slice(0, 7))} (${state.monthsLeft} Mon.)` : "—"}
                    </dd>
                  </div>
                </dl>
                {goal.targetDate && state.remaining > 0 && state.neededMonthly !== null && (
                  <p className={cn("rounded-xl px-3 py-2 text-xs", state.onTrack ? "bg-sage text-forest" : "bg-amber-500/10 text-amber-900 dark:text-amber-200")}>
                    {state.onTrack ? "Im Plan: " : "Nicht im Plan: "}Für das Zieldatum brauchst du {formatEuro(state.neededMonthly, true)} pro Monat.
                  </p>
                )}
                {!account && (
                  <Button size="sm" className="justify-self-start gap-1.5" onClick={() => setDepositFor(goal)}><PiggyBank size={14} />Betrag einzahlen</Button>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Sheet
        open={creating || Boolean(editing)}
        onClose={() => { setCreating(false); setEditing(null); }}
        title={editing ? "Sparziel bearbeiten" : "Neues Sparziel"}
        footer={(
          <div className="flex items-center gap-2">
            {editing && <Button type="button" variant="ghost" className="gap-1.5 text-red-600 hover:bg-red-500/10 hover:text-red-600" onClick={() => { onWrite(deleteFinanceItem("goal", editing.id)); setEditing(null); }}><Trash2 size={15} />Löschen</Button>}
            <Button type="submit" form="goal-form" variant="primary" className="ml-auto">Speichern</Button>
          </div>
        )}
      >
        {(creating || editing) && (
          <GoalForm key={editing?.id ?? "new"} goal={editing} finance={finance} onSave={(goal) => { onWrite(saveFinanceItem("goal", goal)); setCreating(false); setEditing(null); }} />
        )}
      </Sheet>
      <Sheet open={Boolean(depositFor)} onClose={() => setDepositFor(null)} title={depositFor ? `Einzahlen: ${depositFor.name}` : "Einzahlen"}>
        {depositFor && <DepositForm key={depositFor.id} goal={depositFor} onSave={(cents) => { onWrite(saveFinanceItem("goal", { ...depositFor, savedCents: depositFor.savedCents + cents })); setDepositFor(null); }} />}
      </Sheet>
    </div>
  );
}

function DepositForm({ goal, onSave }: { goal: FinanceGoal; onSave: (cents: number) => void }) {
  const [amount, setAmount] = useState(goal.monthlyCents ? centsToInput(goal.monthlyCents) : "");
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseEuro(amount);
    if (!cents) { setError("Gib einen Betrag ein."); return; }
    onSave(Math.abs(cents) * (direction === "in" ? 1 : -1));
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Richtung">
        {([["in", "Einzahlen"], ["out", "Entnehmen"]] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={direction === value} onClick={() => setDirection(value)} className={cn("h-10 rounded-xl border text-sm font-medium", direction === value ? "border-forest bg-sage text-forest" : "border-line text-muted hover:text-ink")}>{label}</button>
        ))}
      </div>
      <Field label="Betrag in €" hint={`Aktuell gespart: ${formatEuro(goal.savedCents)}`}><TextInput autoFocus inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setError(""); }} /></Field>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button type="submit" variant="primary">Speichern</Button>
    </form>
  );
}

function GoalForm({ goal, finance, onSave }: { goal: FinanceGoal | null; finance: FinanceSnapshot; onSave: (goal: FinanceGoal) => void }) {
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? centsToInput(goal.targetCents) : "");
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [accountId, setAccountId] = useState(goal?.accountId ?? "");
  const [saved, setSaved] = useState(goal ? centsToInput(goal.savedCents) : "");
  const [monthly, setMonthly] = useState(goal?.monthlyCents ? centsToInput(goal.monthlyCents) : "");
  const [color, setColor] = useState(goal?.color ?? categoryPalette[finance.goal.length % categoryPalette.length]);
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const targetCents = parseEuro(target);
    if (!name.trim()) { setError("Gib einen Namen ein."); return; }
    if (!targetCents || targetCents <= 0) { setError("Gib einen Zielbetrag ein."); return; }
    onSave({
      id: goal?.id ?? newFinanceId(), name: name.trim(), targetCents, targetDate: targetDate || null, accountId: accountId || null,
      savedCents: parseEuro(saved) ?? 0, monthlyCents: Math.abs(parseEuro(monthly) ?? 0), color, archived: false, updatedAt: "",
    });
  }

  return (
    <form id="goal-form" onSubmit={submit} className="grid gap-4">
      <Field label="Name"><TextInput autoFocus={!goal} value={name} maxLength={60} onChange={(event) => { setName(event.target.value); setError(""); }} placeholder="z. B. Notgroschen, Urlaub, Auto" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Zielbetrag in €"><TextInput inputMode="decimal" value={target} onChange={(event) => { setTarget(event.target.value); setError(""); }} placeholder="10.000" /></Field>
        <Field label="Zieldatum"><TextInput type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} /></Field>
      </div>
      <Field label="Sparrate pro Monat in €" hint="Daraus berechnet die App, wann du das Ziel erreichst."><TextInput inputMode="decimal" value={monthly} onChange={(event) => setMonthly(event.target.value)} placeholder="200" /></Field>
      <Field label="Verknüpftes Konto" hint="Mit Konto zählt dessen Kontostand als gespart. Ohne Konto trägst du Einzahlungen selbst ein.">
        <Select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
          <option value="">Kein Konto (manuell)</option>
          {finance.account.filter((account) => !account.archived).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        </Select>
      </Field>
      {!accountId && <Field label="Bereits gespart in €"><TextInput inputMode="decimal" value={saved} onChange={(event) => setSaved(event.target.value)} placeholder="0" /></Field>}
      <div className="grid gap-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Farbe</span>
        <div className="flex flex-wrap gap-2">
          {categoryPalette.map((option) => (
            <button key={option} type="button" aria-label={`Farbe ${option}`} aria-pressed={color === option} onClick={() => setColor(option)} className={cn("size-7 rounded-full border-2", color === option ? "border-ink" : "border-transparent")} style={{ background: option }} />
          ))}
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </form>
  );
}

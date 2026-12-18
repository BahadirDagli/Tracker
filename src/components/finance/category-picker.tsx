"use client";

import { useMemo, useState } from "react";
import { Check, Search, Sparkles, X } from "lucide-react";
import { Sheet } from "@/components/ui/card";
import {
  categorize,
  categoryKinds,
  formatEuro,
  merchantKeyword,
  type FinanceCategory,
  type FinanceRule,
  type FinanceTransaction,
} from "@/lib/finance";
import { cn } from "@/lib/utils";
import { inputClass } from "./finance-ui";

export type CategoryChoice = { categoryId: string | null; rulePattern: string | null };

/** Button that shows a category as a coloured chip; used in lists and forms. */
export function CategoryChip({ category, onClick, label, className }: { category?: FinanceCategory | null; onClick: () => void; label?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest",
        category ? "border-transparent text-ink hover:brightness-95" : "border-dashed border-amber-500/60 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300",
        className,
      )}
      style={category ? { background: `color-mix(in srgb, ${category.color} 16%, transparent)` } : undefined}
    >
      <i aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: category?.color ?? "currentColor" }} />
      <span className="truncate">{category?.name ?? "Kategorie wählen"}</span>
    </button>
  );
}

/**
 * Large, colourful category picker in a sheet. With a transaction it also
 * offers to remember the merchant as a rule.
 */
export function CategoryPicker({
  open,
  onClose,
  categories,
  transactions,
  rules,
  transaction,
  selectedId,
  offerRule = true,
  preferIncome,
  onChoose,
}: {
  open: boolean;
  onClose: () => void;
  categories: FinanceCategory[];
  transactions: FinanceTransaction[];
  rules: FinanceRule[];
  transaction?: Pick<FinanceTransaction, "id" | "counterparty" | "purpose" | "amountCents"> | null;
  selectedId: string | null;
  offerRule?: boolean;
  preferIncome?: boolean;
  onChoose: (choice: CategoryChoice) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Kategorie wählen">
      {open && (
        <PickerBody
          key={transaction?.id ?? "form"}
          categories={categories}
          transactions={transactions}
          rules={rules}
          transaction={transaction ?? null}
          selectedId={selectedId}
          offerRule={offerRule}
          preferIncome={preferIncome ?? (transaction?.amountCents ?? -1) > 0}
          onChoose={(choice) => { onChoose(choice); onClose(); }}
        />
      )}
    </Sheet>
  );
}

function PickerBody({
  categories, transactions, rules, transaction, selectedId, offerRule, preferIncome, onChoose,
}: {
  categories: FinanceCategory[];
  transactions: FinanceTransaction[];
  rules: FinanceRule[];
  transaction: Pick<FinanceTransaction, "id" | "counterparty" | "purpose" | "amountCents"> | null;
  selectedId: string | null;
  offerRule: boolean;
  preferIncome: boolean;
  onChoose: (choice: CategoryChoice) => void;
}) {
  const [query, setQuery] = useState("");
  const suggestedKeyword = transaction ? merchantKeyword(transaction.counterparty, transaction.purpose) : "";
  const hasRule = Boolean(transaction && categorize(rules, [transaction.counterparty, transaction.purpose]));
  const [remember, setRemember] = useState(Boolean(suggestedKeyword) && !hasRule);
  const [keyword, setKeyword] = useState(suggestedKeyword);
  const showRule = offerRule && Boolean(transaction) && Boolean(suggestedKeyword);

  // Most used categories first within each group.
  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of transactions) if (entry.categoryId) counts.set(entry.categoryId, (counts.get(entry.categoryId) ?? 0) + 1);
    return counts;
  }, [transactions]);

  const needle = query.trim().toLowerCase();
  const visible = categories.filter((category) => !category.archived && (!needle || category.name.toLowerCase().includes(needle)));
  const incomeFirst = preferIncome;
  const groups = [...categoryKinds]
    .sort(([first], [second]) => incomeFirst ? Number(second === "income") - Number(first === "income") : 0)
    .map(([kind, label]) => ({
      kind,
      label,
      list: visible.filter((category) => category.kind === kind)
        .sort((first, second) => (usage.get(second.id) ?? 0) - (usage.get(first.id) ?? 0) || first.name.localeCompare(second.name, "de")),
    }))
    .filter((group) => group.list.length);

  const pattern = keyword.trim().toLowerCase();
  const sameMerchant = showRule && remember && pattern
    ? transactions.filter((entry) => entry.id !== transaction?.id && !entry.categoryId && `${entry.counterparty} ${entry.purpose}`.toLowerCase().includes(pattern)).length
    : 0;

  function choose(categoryId: string | null) {
    onChoose({ categoryId, rulePattern: showRule && remember && categoryId && pattern.length >= 3 ? pattern : null });
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {transaction && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 px-3 py-2.5">
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-ink">{transaction.counterparty || transaction.purpose || "Buchung"}</span>
            {transaction.counterparty && transaction.purpose && <span className="block truncate text-xs text-muted">{transaction.purpose}</span>}
          </span>
          <span className={cn("shrink-0 text-sm font-semibold tabular-nums", transaction.amountCents > 0 ? "text-forest" : "text-ink")}>
            {transaction.amountCents > 0 ? "+" : ""}{formatEuro(transaction.amountCents)}
          </span>
        </div>
      )}

      <label className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Kategorie suchen" aria-label="Kategorie suchen" className={cn(inputClass, "pl-9")} />
      </label>

      {groups.map((group) => (
        <section key={group.kind}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            {group.label}
            {groupHint(group.kind, transaction?.amountCents ?? null) && <span className="ml-2 font-normal normal-case tracking-normal">{groupHint(group.kind, transaction?.amountCents ?? null)}</span>}
          </h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {group.list.map((category) => {
              const selected = category.id === selectedId;
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => choose(category.id)}
                  className={cn(
                    "flex min-h-12 items-center gap-2.5 rounded-2xl border-2 px-3 py-2 text-left text-sm font-medium text-ink transition-[transform,filter] hover:brightness-95 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest",
                    selected ? "border-current" : "border-transparent",
                  )}
                  style={{ background: `color-mix(in srgb, ${category.color} 16%, transparent)`, color: selected ? category.color : undefined }}
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-full text-white" style={{ background: category.color }}>
                    {selected ? <Check size={14} strokeWidth={3} /> : null}
                  </span>
                  <span className="min-w-0 break-words leading-tight text-ink">{category.name}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {groups.length === 0 && <p className="text-sm text-muted">Keine Kategorie passt zu „{query}“. Neue Kategorien legst du unter „Konten & Kategorien“ an.</p>}

      {selectedId && (
        <button type="button" onClick={() => choose(null)} className="inline-flex items-center gap-1.5 justify-self-start rounded-full px-3 py-1.5 text-xs font-medium text-muted hover:bg-surface-2 hover:text-ink">
          <X size={13} />Kategorie entfernen
        </button>
      )}

      {showRule && (
        <div className="grid gap-2 rounded-2xl border border-line p-3">
          <label className="flex items-start gap-2.5 text-sm text-ink">
            <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="mt-0.5 size-4 accent-[var(--forest)]" />
            <span>
              <span className="flex items-center gap-1.5 font-medium"><Sparkles size={14} className="text-forest" />Regel für diesen Händler merken</span>
              <span className="mt-0.5 block text-xs text-muted">Künftige Buchungen mit diesem Text bekommen automatisch dieselbe Kategorie.</span>
            </span>
          </label>
          {remember && (
            <>
              <input value={keyword} onChange={(event) => setKeyword(event.target.value)} maxLength={60} aria-label="Text, an dem der Händler erkannt wird" className={cn(inputClass, "font-mono")} />
              <p className="text-xs text-muted">
                {pattern.length < 3 ? "Mindestens 3 Zeichen, sonst passt die Regel auf zu viele Buchungen."
                  : sameMerchant ? sameMerchant === 1 ? "Eine weitere Buchung ohne Kategorie passt dazu und wird gleich mit zugeordnet." : `${sameMerchant} weitere Buchungen ohne Kategorie passen dazu und werden gleich mit zugeordnet.`
                    : "Wird bei Empfänger und Verwendungszweck gesucht."}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function groupHint(kind: string, amountCents: number | null) {
  if (kind === "transfer") return "Geld zwischen eigenen Konten, z. B. aufs Tagesgeld, Depot oder zu PayPal";
  if (kind === "income" && amountCents !== null && amountCents < 0) return "Nur für Geldeingänge, das hier ist eine Ausgabe";
  return null;
}

"use client";

import { useState, type FormEvent } from "react";
import { Archive, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl, Sheet } from "@/components/ui/card";
import {
  accountBalance,
  accountTypes,
  categoryKinds,
  categoryPalette,
  centsToInput,
  deleteFinanceItem,
  newFinanceId,
  parseEuro,
  saveFinanceItem,
  type AccountType,
  type CategoryKind,
  type FinanceAccount,
  type FinanceCategory,
  type FinanceSnapshot,
} from "@/lib/finance";
import { getLocalDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { CategoryOptions } from "./finance-transactions";
import { CategoryDot, Field, Money, Select, TextInput } from "./finance-ui";

type Write = (write: Promise<void>) => void;
type Tab = "accounts" | "categories" | "rules";

export function FinanceSettingsSheet({ open, onClose, finance, onWrite }: { open: boolean; onClose: () => void; finance: FinanceSnapshot; onWrite: Write }) {
  const [tab, setTab] = useState<Tab>("accounts");
  return (
    <Sheet open={open} onClose={onClose} title="Konten & Kategorien">
      <SegmentedControl label="Bereich" value={tab} onChange={setTab} options={[["accounts", "Konten"], ["categories", "Kategorien"], ["rules", "Regeln"]]} className="mb-4" />
      {open && tab === "accounts" && <Accounts finance={finance} onWrite={onWrite} />}
      {open && tab === "categories" && <Categories finance={finance} onWrite={onWrite} />}
      {open && tab === "rules" && <Rules finance={finance} onWrite={onWrite} />}
    </Sheet>
  );
}

function Accounts({ finance, onWrite }: { finance: FinanceSnapshot; onWrite: Write }) {
  const [editing, setEditing] = useState<FinanceAccount | "new" | null>(finance.account.length ? null : "new");
  if (editing) {
    return <AccountForm key={editing === "new" ? "new" : editing.id} account={editing === "new" ? null : editing} finance={finance} onDone={() => setEditing(null)} onWrite={onWrite} />;
  }
  return (
    <div className="grid gap-3">
      <ul className="divide-y divide-line">
        {finance.account.map((account) => (
          <li key={account.id}>
            <button type="button" onClick={() => setEditing(account)} className={cn("flex w-full items-center justify-between gap-3 py-2.5 text-left", account.archived && "opacity-50")}>
              <span>
                <span className="block text-sm font-medium text-ink">{account.name}</span>
                <span className="block text-xs text-muted">{accountTypes.find(([type]) => type === account.type)?.[1]}{account.archived && " · archiviert"}</span>
              </span>
              <Money cents={accountBalance(account, finance.transactions)} className="text-sm font-semibold text-ink" />
            </button>
          </li>
        ))}
      </ul>
      <Button size="sm" className="justify-self-start gap-1.5" onClick={() => setEditing("new")}><Plus size={14} />Konto hinzufügen</Button>
    </div>
  );
}

function AccountForm({ account, finance, onDone, onWrite }: { account: FinanceAccount | null; finance: FinanceSnapshot; onDone: () => void; onWrite: Write }) {
  const current = account ? accountBalance(account, finance.transactions) : 0;
  const [name, setName] = useState(account?.name ?? (finance.account.length ? "" : "Sparkasse Girokonto"));
  const [type, setType] = useState<AccountType>(account?.type ?? "giro");
  const [balance, setBalance] = useState(account ? centsToInput(current) : "");
  const [error, setError] = useState("");
  const transactionCount = account ? finance.transactions.filter((transaction) => transaction.accountId === account.id).length : 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) { setError("Gib einen Namen ein."); return; }
    const entered = balance.trim() ? parseEuro(balance) : 0;
    if (entered === null) { setError("Der Kontostand ist keine Zahl."); return; }
    // A changed balance is taken as today's balance; an unchanged one keeps its date.
    const anchor = account && entered === current ? { balanceCents: account.balanceCents, balanceDate: account.balanceDate } : { balanceCents: entered, balanceDate: getLocalDateKey(0) };
    onWrite(saveFinanceItem("account", { id: account?.id ?? newFinanceId(), name: name.trim(), type, ...anchor, archived: account?.archived ?? false, updatedAt: "" }));
    onDone();
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label="Name"><TextInput autoFocus value={name} maxLength={60} onChange={(event) => { setName(event.target.value); setError(""); }} placeholder="z. B. Sparkasse Girokonto" /></Field>
      <Field label="Kontoart">
        <Select value={type} onChange={(event) => setType(event.target.value as AccountType)}>
          {accountTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </Field>
      <Field label="Aktueller Kontostand in €" hint="So wie er heute im Online-Banking steht. Importierte Buchungen bis heute sind darin schon enthalten, spätere werden dazugerechnet.">
        <TextInput inputMode="decimal" value={balance} onChange={(event) => { setBalance(event.target.value); setError(""); }} placeholder="0,00" />
      </Field>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {account && (
          <>
            <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={() => { onWrite(saveFinanceItem("account", { ...account, archived: !account.archived })); onDone(); }}>
              <Archive size={14} />{account.archived ? "Wiederherstellen" : "Archivieren"}
            </Button>
            {transactionCount === 0 && (
              <Button type="button" variant="ghost" size="sm" className="gap-1.5 text-red-600 hover:bg-red-500/10 hover:text-red-600" onClick={() => { onWrite(deleteFinanceItem("account", account.id)); onDone(); }}><Trash2 size={14} />Löschen</Button>
            )}
          </>
        )}
        {finance.account.length > 0 && <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={onDone}>Abbrechen</Button>}
        <Button type="submit" size="sm" variant="primary" className={cn(finance.account.length === 0 && "ml-auto")}>Speichern</Button>
      </div>
    </form>
  );
}

function Categories({ finance, onWrite }: { finance: FinanceSnapshot; onWrite: Write }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CategoryKind>("expense");

  function add(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    onWrite(saveFinanceItem("category", { id: newFinanceId(), name: name.trim(), kind, color: categoryPalette[finance.category.length % categoryPalette.length], shiftFromDay: null, archived: false, updatedAt: "" }));
    setName("");
  }

  function update(category: FinanceCategory, change: Partial<FinanceCategory>) {
    onWrite(saveFinanceItem("category", { ...category, ...change }));
  }

  return (
    <div className="grid gap-4">
      {categoryKinds.map(([groupKind, label]) => {
        const list = finance.category.filter((category) => category.kind === groupKind);
        if (!list.length) return null;
        return (
          <section key={groupKind}>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{label}</h3>
            <ul className="divide-y divide-line">
              {list.map((category) => (
                <li key={category.id} className={cn("py-1.5", category.archived && "opacity-50")}>
                  <div className="flex items-center gap-2">
                  <label className="relative grid size-6 shrink-0 cursor-pointer place-items-center">
                    <CategoryDot category={category} className="size-4" />
                    <input type="color" aria-label={`Farbe von ${category.name}`} value={category.color} onChange={(event) => update(category, { color: event.target.value })} className="absolute inset-0 cursor-pointer opacity-0" />
                  </label>
                  <input
                    key={`${category.id}-${category.name}`}
                    aria-label="Name der Kategorie"
                    defaultValue={category.name}
                    maxLength={40}
                    onBlur={(event) => { const next = event.target.value.trim(); if (next && next !== category.name) update(category, { name: next }); }}
                    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                    className="h-9 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-base text-ink outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-forest sm:text-sm"
                  />
                  <button type="button" onClick={() => update(category, { archived: !category.archived })} className="rounded-lg px-2 py-1 text-xs font-medium text-muted hover:bg-surface-2 hover:text-ink">{category.archived ? "Aktivieren" : "Ausblenden"}</button>
                  </div>
                  {category.kind === "income" && (
                    <label className="ml-8 mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <input
                        type="checkbox"
                        checked={category.shiftFromDay !== null}
                        onChange={(event) => update(category, { shiftFromDay: event.target.checked ? 20 : null })}
                        className="accent-[var(--forest)]"
                      />
                      Eingänge ab Tag
                      <input
                        key={`${category.id}-${category.shiftFromDay}`}
                        type="number"
                        min={1}
                        max={31}
                        aria-label={`Ab welchem Tag ${category.name} für den Folgemonat zählt`}
                        disabled={category.shiftFromDay === null}
                        defaultValue={category.shiftFromDay ?? 20}
                        onBlur={(event) => { const day = Math.round(Number(event.target.value)); if (day >= 1 && day <= 31 && day !== category.shiftFromDay) update(category, { shiftFromDay: day }); }}
                        className="h-7 w-12 rounded-md border border-line bg-surface px-1.5 text-center text-base text-ink disabled:opacity-50 sm:text-xs"
                      />
                      zählen für den Folgemonat
                    </label>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <form onSubmit={add} className="grid gap-2 rounded-2xl bg-surface-2 p-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Neue Kategorie</span>
        <div className="flex gap-2">
          <TextInput value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder="Name" aria-label="Name der neuen Kategorie" />
          <Select value={kind} onChange={(event) => setKind(event.target.value as CategoryKind)} aria-label="Art" className="w-36">
            {categoryKinds.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
          <Button type="submit" size="icon" variant="primary" aria-label="Kategorie hinzufügen"><Plus size={16} /></Button>
        </div>
      </form>
    </div>
  );
}

function Rules({ finance, onWrite }: { finance: FinanceSnapshot; onWrite: Write }) {
  const [pattern, setPattern] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const categories = new Map(finance.category.map((category) => [category.id, category]));
  const rules = [...finance.rule].sort((first, second) => first.order - second.order);

  function add(event: FormEvent) {
    event.preventDefault();
    if (!pattern.trim() || !categoryId) return;
    onWrite(saveFinanceItem("rule", { id: newFinanceId(), pattern: pattern.trim().toLowerCase(), categoryId, order: -1 - finance.rule.length, updatedAt: "" }));
    setPattern("");
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">Enthält Empfänger oder Verwendungszweck eines der Wörter, bekommt die Buchung beim Import diese Kategorie. Mehrere Wörter mit „|“ trennen. Neuere Regeln gewinnen.</p>
      <ul className="divide-y divide-line">
        {rules.map((rule) => {
          const category = categories.get(rule.categoryId);
          return (
            <li key={rule.id} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="block break-words font-mono text-xs text-ink">{rule.pattern}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted"><CategoryDot category={category} />{category?.name ?? "Kategorie gelöscht"}</span>
              </span>
              <button type="button" aria-label="Regel löschen" onClick={() => onWrite(deleteFinanceItem("rule", rule.id))} className="grid size-8 place-items-center rounded-full text-muted hover:bg-red-500/10 hover:text-red-600"><Trash2 size={14} /></button>
            </li>
          );
        })}
      </ul>
      <form onSubmit={add} className="grid gap-2 rounded-2xl bg-surface-2 p-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Neue Regel</span>
        <TextInput value={pattern} maxLength={300} onChange={(event) => setPattern(event.target.value)} placeholder="z. B. edeka|rewe" aria-label="Suchwörter" />
        <div className="flex gap-2">
          <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} aria-label="Kategorie">
            <option value="">Kategorie wählen</option>
            <CategoryOptions categories={finance.category} />
          </Select>
          <Button type="submit" size="icon" variant="primary" aria-label="Regel hinzufügen"><Plus size={16} /></Button>
        </div>
      </form>
    </div>
  );
}

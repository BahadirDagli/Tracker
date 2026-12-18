"use client";

import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { FileUp, Plus, Search, Trash2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Sheet } from "@/components/ui/card";
import {
  categorize,
  centsToInput,
  countMonth,
  deleteTransactions,
  merchantKeyword,
  newFinanceId,
  parseEuro,
  saveFinanceItem,
  saveTransactions,
  shiftDays,
  shiftMonth,
  type FinanceCategory,
  type FinanceRule,
  type FinanceSnapshot,
  type FinanceTransaction,
} from "@/lib/finance";
import { CategoryChip, CategoryPicker, type CategoryChoice } from "./category-picker";
import { buildImportPreview, decodeCsv, type ImportPreview } from "@/lib/finance-import";
import { cn } from "@/lib/utils";
import { EmptyState, Field, formatDateShort, Money, monthLabel, MonthSwitcher, Select, TextInput } from "./finance-ui";

type Write = (write: Promise<void>) => void;

const UNCATEGORIZED = "__none";

export function CategoryOptions({ categories }: { categories: FinanceCategory[] }) {
  const groups = [["expense", "Ausgaben"], ["income", "Einnahmen"], ["saving", "Sparen"], ["transfer", "Umbuchung"]] as const;
  return groups.map(([kind, label]) => {
    const list = categories.filter((category) => category.kind === kind && !category.archived);
    return list.length ? (
      <optgroup key={kind} label={label}>
        {list.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </optgroup>
    ) : null;
  });
}

export function TransactionsPanel({
  finance,
  monthKey,
  todayKey,
  onMonthChange,
  onWrite,
  onOpenSettings,
}: {
  finance: FinanceSnapshot;
  monthKey: string;
  todayKey: string;
  onMonthChange: (monthKey: string) => void;
  onWrite: Write;
  onOpenSettings: () => void;
}) {
  const [accountFilter, setAccountFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [allMonths, setAllMonths] = useState(false);
  const [editing, setEditing] = useState<FinanceTransaction | null>(null);
  const [creating, setCreating] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [notice, setNotice] = useState("");

  const categories = useMemo(() => new Map(finance.category.map((category) => [category.id, category])), [finance.category]);
  const shifts = useMemo(() => shiftDays(finance.category), [finance.category]);
  const accounts = useMemo(() => new Map(finance.account.map((account) => [account.id, account])), [finance.account]);
  const uncategorizedCount = finance.transactions.filter((transaction) => !transaction.categoryId).length;

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return finance.transactions.filter((transaction) =>
      (allMonths || countMonth(transaction, shifts) === monthKey)
      && (accountFilter === "all" || transaction.accountId === accountFilter)
      && (categoryFilter === "all" || (categoryFilter === UNCATEGORIZED ? !transaction.categoryId : transaction.categoryId === categoryFilter))
      && (!needle || `${transaction.counterparty} ${transaction.purpose} ${transaction.note}`.toLowerCase().includes(needle)));
  }, [finance.transactions, shifts, allMonths, monthKey, accountFilter, categoryFilter, query]);
  const shown = list.slice(0, 300);
  const total = list.reduce((sum, transaction) => sum + transaction.amountCents, 0);

  const [picking, setPicking] = useState<FinanceTransaction | null>(null);

  function applyChoice(transaction: FinanceTransaction, choice: CategoryChoice) {
    const changes = [{ ...transaction, categoryId: choice.categoryId }];
    if (choice.rulePattern && choice.categoryId) {
      const rule = rememberRule(finance.rule, choice.rulePattern, choice.categoryId);
      onWrite(saveFinanceItem("rule", rule));
      for (const other of finance.transactions) {
        if (other.id !== transaction.id && !other.categoryId && categorize([rule], [other.counterparty, other.purpose], { amountCents: other.amountCents, categories: finance.category })) changes.push({ ...other, categoryId: choice.categoryId });
      }
      setNotice(changes.length > 1 ? `Regel „${rule.pattern}“ gespeichert. ${changes.length === 2 ? "Eine weitere Buchung wurde" : `${changes.length - 1} weitere Buchungen wurden`} mit zugeordnet.` : `Regel „${rule.pattern}“ gespeichert.`);
    }
    onWrite(saveTransactions(changes));
  }

  function applyRules() {
    const changed = finance.transactions.flatMap((transaction) => {
      if (transaction.categoryId) return [];
      const categoryId = categorize(finance.rule, [transaction.counterparty, transaction.purpose], { amountCents: transaction.amountCents, categories: finance.category });
      return categoryId ? [{ ...transaction, categoryId }] : [];
    });
    if (changed.length) onWrite(saveTransactions(changed));
    setNotice(changed.length ? `${changed.length} Buchungen wurden über Regeln kategorisiert.` : "Keine offene Buchung passt zu einer Regel.");
  }

  const hasAccounts = finance.account.some((account) => !account.archived);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {!allMonths && <MonthSwitcher monthKey={monthKey} maxMonth={shiftMonth(todayKey.slice(0, 7), 1)} onChange={onMonthChange} />}
        <label className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-2 text-xs font-medium text-muted">
          <input type="checkbox" checked={allMonths} onChange={(event) => setAllMonths(event.target.checked)} className="accent-[var(--forest)]" />Alle Monate
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" className="gap-1.5" onClick={() => (hasAccounts ? setImportOpen(true) : onOpenSettings())}><FileUp size={14} />CSV importieren</Button>
          <Button size="sm" variant="primary" className="gap-1.5" onClick={() => (hasAccounts ? setCreating(true) : onOpenSettings())}><Plus size={14} />Buchung</Button>
        </div>
      </div>

      <Card className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <label className="relative">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <TextInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Empfänger oder Verwendungszweck suchen" aria-label="Buchungen durchsuchen" className="pl-9" />
          </label>
          <Select aria-label="Konto" value={accountFilter} onChange={(event) => setAccountFilter(event.target.value)}>
            <option value="all">Alle Konten</option>
            {finance.account.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </Select>
          <Select aria-label="Kategorie" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
            <option value="all">Alle Kategorien</option>
            <option value={UNCATEGORIZED}>Ohne Kategorie ({uncategorizedCount})</option>
            <CategoryOptions categories={finance.category} />
          </Select>
        </div>
        {uncategorizedCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-2 px-3 py-2 text-xs text-muted">
            <span>{uncategorizedCount === 1 ? "1 Buchung hat" : `${uncategorizedCount} Buchungen haben`} noch keine Kategorie.</span>
            <button type="button" onClick={applyRules} className="inline-flex items-center gap-1 font-semibold text-forest hover:underline"><Wand2 size={13} />Regeln anwenden</button>
          </div>
        )}
        {notice && <p role="status" className="text-xs text-forest">{notice}</p>}

        {!hasAccounts ? (
          <EmptyState title="Noch kein Konto angelegt" action={<Button size="sm" variant="primary" onClick={onOpenSettings}>Konto anlegen</Button>}>
            Lege zuerst dein Sparkasse-Girokonto an. Danach kannst du die Umsätze als CSV importieren.
          </EmptyState>
        ) : list.length === 0 ? (
          <EmptyState title="Keine Buchungen" action={<Button size="sm" className="gap-1.5" onClick={() => setImportOpen(true)}><FileUp size={14} />CSV importieren</Button>}>
            {query || accountFilter !== "all" || categoryFilter !== "all" ? "Für diese Filter gibt es keine Buchungen." : "In diesem Monat ist noch nichts erfasst."}
          </EmptyState>
        ) : (
          <>
            <ul className="-mx-1 divide-y divide-line">
              {shown.map((transaction) => {
                const category = transaction.categoryId ? categories.get(transaction.categoryId) : null;
                return (
                  <li key={transaction.id} className="flex items-center gap-3 px-1 py-2.5">
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => setEditing(transaction)} className="block w-full min-w-0 text-left">
                        <span className="block truncate text-sm font-medium text-ink">{transaction.counterparty || transaction.purpose || "Ohne Empfänger"}</span>
                        <span className="block truncate text-xs text-muted">
                          {formatDateShort(transaction.dateKey)}
                          {countMonth(transaction, shifts) !== transaction.dateKey.slice(0, 7) && <span className="font-semibold text-forest"> · zählt für {monthLabel(countMonth(transaction, shifts))}</span>}
                          {finance.account.length > 1 && ` · ${accounts.get(transaction.accountId)?.name ?? "Konto gelöscht"}`}
                          {transaction.counterparty && transaction.purpose && ` · ${transaction.purpose}`}
                        </span>
                      </button>
                      <CategoryChip category={category} onClick={() => setPicking(transaction)} label={`Kategorie für ${transaction.counterparty || "Buchung"}: ${category?.name ?? "keine"}`} className="mt-1.5 sm:hidden" />
                    </div>
                    <CategoryChip category={category} onClick={() => setPicking(transaction)} label={`Kategorie für ${transaction.counterparty || "Buchung"}: ${category?.name ?? "keine"}`} className="hidden w-44 shrink-0 sm:inline-flex" />
                    <Money cents={transaction.amountCents} signed className="w-24 shrink-0 text-right text-sm font-semibold" />
                  </li>
                );
              })}
            </ul>
            <p className="flex justify-between text-xs text-muted">
              <span>{list.length} Buchungen{list.length > shown.length ? `, die ersten ${shown.length} werden angezeigt` : ""}</span>
              <span>Summe <Money cents={total} signed className="font-semibold" /></span>
            </p>
          </>
        )}
      </Card>

      <TransactionSheet
        open={creating || Boolean(editing)}
        transaction={editing}
        finance={finance}
        todayKey={todayKey}
        onClose={() => { setEditing(null); setCreating(false); }}
        onWrite={onWrite}
      />
      <CategoryPicker
        open={Boolean(picking)}
        onClose={() => setPicking(null)}
        categories={finance.category}
        transactions={finance.transactions}
        rules={finance.rule}
        transaction={picking}
        selectedId={picking?.categoryId ?? null}
        onChoose={(choice) => { if (picking) applyChoice(picking, choice); }}
      />
      <ImportSheet open={importOpen} finance={finance} onClose={() => setImportOpen(false)} onWrite={onWrite} onImported={(message) => { setNotice(message); setAllMonths(true); }} />
    </div>
  );
}

function TransactionSheet({
  open, transaction, finance, todayKey, onClose, onWrite,
}: {
  open: boolean;
  transaction: FinanceTransaction | null;
  finance: FinanceSnapshot;
  todayKey: string;
  onClose: () => void;
  onWrite: Write;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={transaction ? "Buchung bearbeiten" : "Neue Buchung"}
      footer={(
        <div className="flex items-center gap-2">
          {transaction && (
            <Button type="button" variant="ghost" className="gap-1.5 text-red-600 hover:bg-red-500/10 hover:text-red-600" onClick={() => { onWrite(deleteTransactions([transaction.id])); onClose(); }}>
              <Trash2 size={15} />Löschen
            </Button>
          )}
          <Button type="submit" form="transaction-form" variant="primary" className="ml-auto">Speichern</Button>
        </div>
      )}
    >
      {open && <TransactionForm key={transaction?.id ?? "new"} transaction={transaction} finance={finance} todayKey={todayKey} onDone={onClose} onWrite={onWrite} />}
    </Sheet>
  );
}

function TransactionForm({ transaction, finance, todayKey, onDone, onWrite }: { transaction: FinanceTransaction | null; finance: FinanceSnapshot; todayKey: string; onDone: () => void; onWrite: Write }) {
  const activeAccounts = finance.account.filter((account) => !account.archived || account.id === transaction?.accountId);
  const [direction, setDirection] = useState<"out" | "in">(transaction && transaction.amountCents > 0 ? "in" : "out");
  const [amount, setAmount] = useState(transaction ? centsToInput(Math.abs(transaction.amountCents)) : "");
  const [dateKey, setDateKey] = useState(transaction?.dateKey ?? todayKey);
  const [accountId, setAccountId] = useState(transaction?.accountId ?? activeAccounts[0]?.id ?? "");
  const [counterparty, setCounterparty] = useState(transaction?.counterparty ?? "");
  const [purpose, setPurpose] = useState(transaction?.purpose ?? "");
  const [categoryId, setCategoryId] = useState(transaction?.categoryId ?? "");
  const [note, setNote] = useState(transaction?.note ?? "");
  const [budgetMonth, setBudgetMonth] = useState(transaction?.budgetMonth ?? "");
  const bookedMonth = dateKey.slice(0, 7);
  const autoMonth = countMonth({ ...(transaction ?? {}), dateKey, amountCents: direction === "in" ? 1 : -1, categoryId: categoryId || null, budgetMonth: null } as FinanceTransaction, shiftDays(finance.category));
  const [makeRule, setMakeRule] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const keyword = merchantKeyword(counterparty, purpose);
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseEuro(amount);
    if (cents === null || cents === 0) { setError("Gib einen Betrag ein, z. B. 12,50."); return; }
    if (!accountId) { setError("Wähle ein Konto."); return; }
    const signed = Math.abs(cents) * (direction === "out" ? -1 : 1);
    const next: FinanceTransaction = {
      id: transaction?.id ?? newFinanceId(), accountId, dateKey, amountCents: signed, counterparty: counterparty.trim(), purpose: purpose.trim(),
      categoryId: categoryId || null, note: note.trim(), importHash: transaction?.importHash ?? null, budgetMonth: budgetMonth || null, updatedAt: "",
    };
    const changes = [next];
    if (makeRule && categoryId && keyword.length >= 3) {
      const rule = rememberRule(finance.rule, keyword, categoryId);
      onWrite(saveFinanceItem("rule", rule));
      for (const other of finance.transactions) {
        if (other.id !== next.id && !other.categoryId && categorize([rule], [other.counterparty, other.purpose], { amountCents: other.amountCents, categories: finance.category })) changes.push({ ...other, categoryId });
      }
    }
    onWrite(saveTransactions(changes));
    onDone();
  }

  return (
    <form id="transaction-form" onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Art der Buchung">
        {([["out", "Ausgabe"], ["in", "Einnahme"]] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={direction === value} onClick={() => setDirection(value)} className={cn("h-10 rounded-xl border text-sm font-medium", direction === value ? "border-forest bg-sage text-forest" : "border-line text-muted hover:text-ink")}>{label}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Betrag in €"><TextInput inputMode="decimal" autoFocus={!transaction} value={amount} onChange={(event) => { setAmount(event.target.value); setError(""); }} placeholder="0,00" /></Field>
        <Field label="Datum"><TextInput type="date" required value={dateKey} onChange={(event) => setDateKey(event.target.value)} /></Field>
      </div>
      <Field label="Empfänger / Auftraggeber"><TextInput value={counterparty} maxLength={200} onChange={(event) => setCounterparty(event.target.value)} placeholder="z. B. REWE" /></Field>
      <Field label="Verwendungszweck"><TextInput value={purpose} maxLength={500} onChange={(event) => setPurpose(event.target.value)} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted">Kategorie</span>
          <CategoryChip category={finance.category.find((category) => category.id === categoryId)} onClick={() => setPickerOpen(true)} className="h-10 justify-self-start px-3.5 text-sm" />
        </div>
        <Field label="Konto">
          <Select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            {activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </Select>
        </Field>
      </div>
      {categoryId && keyword.length >= 3 && (
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" checked={makeRule} onChange={(event) => setMakeRule(event.target.checked)} className="mt-1 accent-[var(--forest)]" />
          <span>Regel merken: Buchungen mit „{keyword}“ immer so einordnen<span className="block text-xs text-muted">Legt eine Regel an und ordnet passende Buchungen ohne Kategorie sofort zu.</span></span>
        </label>
      )}
      <Field label="Zählt für Monat" hint="Zum Beispiel, wenn das Dezember-Gehalt schon Ende November kommt.">
        <Select value={budgetMonth} onChange={(event) => setBudgetMonth(event.target.value)}>
          <option value="">Automatisch ({monthLabel(autoMonth)})</option>
          {[-1, 0, 1].map((offset) => {
            const month = shiftMonth(bookedMonth, offset);
            return <option key={offset} value={month}>{monthLabel(month)}{offset === 0 ? " (Buchungsmonat)" : ""}</option>;
          })}
        </Select>
      </Field>
      <Field label="Notiz"><TextInput value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} placeholder="optional" /></Field>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <CategoryPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        categories={finance.category}
        transactions={finance.transactions}
        rules={finance.rule}
        transaction={null}
        preferIncome={direction === "in"}
        selectedId={categoryId || null}
        offerRule={false}
        onChoose={(choice) => setCategoryId(choice.categoryId ?? "")}
      />
    </form>
  );
}

/** A new rule for the pattern, or the existing one with that pattern pointed at the category. */
function rememberRule(rules: FinanceRule[], pattern: string, categoryId: string): FinanceRule {
  const existing = rules.find((rule) => rule.pattern === pattern);
  const order = Math.min(0, ...rules.map((rule) => rule.order)) - 1;
  return existing ? { ...existing, categoryId, order } : { id: newFinanceId(), pattern, categoryId, order, updatedAt: "" };
}

function ImportSheet({ open, finance, onClose, onWrite, onImported }: { open: boolean; finance: FinanceSnapshot; onClose: () => void; onWrite: Write; onImported: (message: string) => void }) {
  const accounts = finance.account.filter((account) => !account.archived);
  const [accountId, setAccountId] = useState("");
  const [fileText, setFileText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const selectedAccount = accounts.find((account) => account.id === accountId) ?? accounts[0];
  const selectedId = selectedAccount?.id ?? "";
  const preview: ImportPreview | null = fileText !== null && selectedId ? buildImportPreview(fileText, selectedId, finance.transactions, finance.rule, finance.category) : null;
  const fresh = preview?.bookings.filter((booking) => !booking.duplicate) ?? [];

  function close() {
    setFileText(null);
    setFileName("");
    onClose();
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setFileName(file.name);
    setFileText(decodeCsv(await file.arrayBuffer()));
  }

  function runImport() {
    if (!selectedAccount || !fresh.length) return;
    const list: FinanceTransaction[] = fresh.map((booking) => ({
      id: newFinanceId(), accountId: selectedAccount.id, dateKey: booking.dateKey, amountCents: booking.amountCents, counterparty: booking.counterparty,
      purpose: booking.purpose, categoryId: booking.categoryId, note: "", importHash: booking.importHash, budgetMonth: null, updatedAt: "",
    }));
    onWrite(saveTransactions(list));
    const categorized = list.filter((transaction) => transaction.categoryId).length;
    onImported(`${list.length} Buchungen importiert, ${categorized} davon automatisch kategorisiert.`);
    close();
  }

  const range = fresh.length ? `${formatDateShort(fresh.reduce((min, booking) => booking.dateKey < min ? booking.dateKey : min, fresh[0].dateKey))} bis ${formatDateShort(fresh.reduce((max, booking) => booking.dateKey > max ? booking.dateKey : max, fresh[0].dateKey))}` : "";

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Umsätze importieren"
      footer={<Button variant="primary" className="w-full" disabled={!fresh.length} onClick={runImport}>{fresh.length ? `${fresh.length} Buchungen importieren` : "Importieren"}</Button>}
    >
      <div className="grid gap-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>Im Sparkasse-Online-Banking unter <strong className="text-ink">Umsätze</strong> den Zeitraum wählen.</li>
          <li>Unten auf <strong className="text-ink">Export</strong> und das Format <strong className="text-ink">CSV-CAMT</strong> (oder CSV-MT940) wählen.</li>
          <li>Die Datei hier hochladen. Bereits importierte Buchungen werden erkannt und übersprungen.</li>
        </ol>
        <Field label="In Konto importieren">
          <Select value={selectedAccount?.id ?? ""} onChange={(event) => setAccountId(event.target.value)}>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </Select>
        </Field>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-line px-4 py-6 text-center hover:border-forest/50">
          <FileUp size={22} className="text-forest" />
          <span className="text-sm font-medium text-ink">{fileName || "CSV-Datei auswählen"}</span>
          <span className="text-xs text-muted">.csv aus dem Online-Banking</span>
          <input type="file" accept=".csv,text/csv" onChange={onFile} className="sr-only" />
        </label>
        {preview?.error && <p role="alert" className="text-sm text-red-600">{preview.error}</p>}
        {preview && !preview.error && (
          <div className="grid gap-2 rounded-2xl bg-surface-2 p-3 text-sm">
            <p className="font-semibold text-ink">{fresh.length} neue Buchungen{range && <span className="font-normal text-muted"> · {range}</span>}</p>
            <p className="text-xs text-muted">
              {preview.bookings.length - fresh.length} schon vorhanden · {fresh.filter((booking) => booking.categoryId).length} automatisch kategorisiert
              {preview.skippedPending > 0 && ` · ${preview.skippedPending} vorgemerkte übersprungen`}
              {preview.invalidRows > 0 && ` · ${preview.invalidRows} Zeilen nicht lesbar`}
            </p>
            <ul className="mt-1 divide-y divide-line">
              {fresh.slice(0, 6).map((booking) => (
                <li key={booking.importHash} className="flex justify-between gap-3 py-1.5 text-xs">
                  <span className="min-w-0 truncate text-ink">{formatDateShort(booking.dateKey)} · {booking.counterparty || booking.purpose}</span>
                  <Money cents={booking.amountCents} signed className="shrink-0 font-semibold" />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}


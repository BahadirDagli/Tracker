/**
 * Finances (Haushaltsbuch): accounts, transactions, categories with matching
 * rules, monthly budgets, fixed costs and savings goals. Local first, synced to
 * Supabase once migration 010 exists.
 */
import { createPendingSet, enqueueCloudWrite, getActiveCloudUserId, isMissingSchema } from "@/lib/cloud-sync";
import { getDateKey, isDateKeyFormat, parseDateKey } from "@/lib/dates";
import { notifyChange, readStorage, removeStorage, writeStorage } from "@/lib/local-store";
import { supabase } from "@/lib/supabase";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export const accountTypes = [
  ["giro", "Girokonto"],
  ["tagesgeld", "Tagesgeld"],
  ["depot", "Depot"],
  ["kreditkarte", "Kreditkarte"],
  ["bar", "Bargeld"],
  ["sonstiges", "Sonstiges"],
] as const;
export type AccountType = (typeof accountTypes)[number][0];

export type FinanceAccount = {
  id: string;
  name: string;
  type: AccountType;
  /** Balance known on `balanceDate`, in cents; later transactions are added to it. */
  balanceCents: number;
  balanceDate: string;
  archived: boolean;
  updatedAt: string;
};

export const categoryKinds = [
  ["expense", "Ausgabe"],
  ["income", "Einnahme"],
  ["saving", "Sparen"],
  ["transfer", "Umbuchung"],
] as const;
export type CategoryKind = (typeof categoryKinds)[number][0];

export type FinanceCategory = {
  id: string;
  name: string;
  kind: CategoryKind;
  color: string;
  /** Income categories: money arriving on or after this day of the month counts for the next month. */
  shiftFromDay: number | null;
  archived: boolean;
  updatedAt: string;
};

export type FinanceRule = {
  id: string;
  /** Words separated by "|"; a rule matches when counterparty or purpose contains one of them. */
  pattern: string;
  categoryId: string;
  order: number;
  updatedAt: string;
};

/** Monthly budget of one category; the id is the category id. */
export type FinanceBudget = { id: string; categoryId: string; amountCents: number; updatedAt: string };

export const recurringIntervals = [
  [1, "monatlich"],
  [3, "vierteljährlich"],
  [6, "halbjährlich"],
  [12, "jährlich"],
] as const;
export type RecurringInterval = (typeof recurringIntervals)[number][0];

export type FinanceRecurring = {
  id: string;
  name: string;
  /** Negative for costs, positive for regular income. */
  amountCents: number;
  intervalMonths: RecurringInterval;
  nextDue: string;
  categoryId: string | null;
  active: boolean;
  updatedAt: string;
};

export type FinanceGoal = {
  id: string;
  name: string;
  targetCents: number;
  targetDate: string | null;
  /** When set, the account balance is the saved amount. */
  accountId: string | null;
  /** Saved amount for goals without an account. */
  savedCents: number;
  monthlyCents: number;
  color: string;
  archived: boolean;
  updatedAt: string;
};

export type FinanceTransaction = {
  id: string;
  accountId: string;
  dateKey: string;
  amountCents: number;
  counterparty: string;
  purpose: string;
  categoryId: string | null;
  note: string;
  importHash: string | null;
  /** "YYYY-MM" when the booking counts for another month than its date, e.g. salary paid early. */
  budgetMonth: string | null;
  updatedAt: string;
};

export type FinanceItems = {
  account: FinanceAccount[];
  category: FinanceCategory[];
  rule: FinanceRule[];
  budget: FinanceBudget[];
  recurring: FinanceRecurring[];
  goal: FinanceGoal[];
};
export type ItemKind = keyof FinanceItems;
export const itemKinds: ItemKind[] = ["account", "category", "rule", "budget", "recurring", "goal"];

export type FinanceSnapshot = FinanceItems & {
  transactions: FinanceTransaction[];
  cloudReady: boolean;
  cloudChecked: boolean;
};

/* ------------------------------------------------------------------ */
/* Normalising                                                         */
/* ------------------------------------------------------------------ */

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const cents = (value: unknown) => {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? Math.max(-1e11, Math.min(1e11, Math.round(number))) : 0;
};
const id = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 64) : "");
const stamp = (value: unknown) => (typeof value === "string" ? value : "");
const oneOf = <T extends string | number>(value: unknown, options: readonly (readonly [T, string])[], fallback: T): T =>
  options.some(([option]) => option === value) ? value as T : fallback;
const color = (value: unknown) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#8a8f98");

function records(value: unknown) {
  return Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object") : [];
}

const normalizers: { [K in ItemKind]: (entry: Record<string, unknown>) => FinanceItems[K][number] | null } = {
  account: (entry) => {
    const name = text(entry.name, 60);
    if (!id(entry.id) || !name) return null;
    return { id: id(entry.id), name, type: oneOf(entry.type, accountTypes, "giro"), balanceCents: cents(entry.balanceCents),
      balanceDate: isDateKeyFormat(entry.balanceDate) ? entry.balanceDate : "1970-01-01", archived: entry.archived === true, updatedAt: stamp(entry.updatedAt) };
  },
  category: (entry) => {
    const name = text(entry.name, 40);
    if (!id(entry.id) || !name) return null;
    return { id: id(entry.id), name, kind: oneOf(entry.kind, categoryKinds, "expense"), color: color(entry.color),
      shiftFromDay: typeof entry.shiftFromDay === "number" && Number.isInteger(entry.shiftFromDay) && entry.shiftFromDay >= 1 && entry.shiftFromDay <= 31 ? entry.shiftFromDay : null, archived: entry.archived === true, updatedAt: stamp(entry.updatedAt) };
  },
  rule: (entry) => {
    const pattern = text(entry.pattern, 300);
    if (!id(entry.id) || !pattern || !id(entry.categoryId)) return null;
    return { id: id(entry.id), pattern, categoryId: id(entry.categoryId), order: cents(entry.order), updatedAt: stamp(entry.updatedAt) };
  },
  budget: (entry) => {
    if (!id(entry.id) || !id(entry.categoryId)) return null;
    return { id: id(entry.id), categoryId: id(entry.categoryId), amountCents: Math.max(0, cents(entry.amountCents)), updatedAt: stamp(entry.updatedAt) };
  },
  recurring: (entry) => {
    const name = text(entry.name, 60);
    if (!id(entry.id) || !name || !isDateKeyFormat(entry.nextDue)) return null;
    return {
      id: id(entry.id), name, amountCents: cents(entry.amountCents), intervalMonths: oneOf(entry.intervalMonths, recurringIntervals, 1),
      nextDue: entry.nextDue, categoryId: id(entry.categoryId) || null, active: entry.active !== false, updatedAt: stamp(entry.updatedAt),
    };
  },
  goal: (entry) => {
    const name = text(entry.name, 60);
    if (!id(entry.id) || !name) return null;
    return {
      id: id(entry.id), name, targetCents: Math.max(0, cents(entry.targetCents)), targetDate: isDateKeyFormat(entry.targetDate) ? entry.targetDate : null,
      accountId: id(entry.accountId) || null, savedCents: cents(entry.savedCents), monthlyCents: Math.max(0, cents(entry.monthlyCents)),
      color: color(entry.color), archived: entry.archived === true, updatedAt: stamp(entry.updatedAt),
    };
  },
};

function normalizeItems<K extends ItemKind>(kind: K, value: unknown): FinanceItems[K] {
  return records(value).flatMap((entry) => {
    const item = normalizers[kind](entry);
    return item ? [item] : [];
  }) as FinanceItems[K];
}

function normalizeTransaction(entry: Record<string, unknown>): FinanceTransaction | null {
  if (!id(entry.id) || !id(entry.accountId) || !isDateKeyFormat(entry.dateKey)) return null;
  return {
    id: id(entry.id),
    accountId: id(entry.accountId),
    dateKey: entry.dateKey,
    amountCents: cents(entry.amountCents),
    counterparty: text(entry.counterparty, 200),
    purpose: text(entry.purpose, 500),
    categoryId: id(entry.categoryId) || null,
    note: text(entry.note, 500),
    importHash: typeof entry.importHash === "string" && entry.importHash ? entry.importHash.slice(0, 128) : null,
    budgetMonth: typeof entry.budgetMonth === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(entry.budgetMonth) ? entry.budgetMonth : null,
    updatedAt: stamp(entry.updatedAt),
  };
}

function sortTransactions(list: FinanceTransaction[]) {
  return list.sort((first, second) => second.dateKey.localeCompare(first.dateKey) || first.id.localeCompare(second.id));
}

/* ------------------------------------------------------------------ */
/* Local store                                                         */
/* ------------------------------------------------------------------ */

const STORE_KEY = "daymark-finance";
const USER_KEY = "daymark-finance-user";

type FinanceState = FinanceItems & { transactions: FinanceTransaction[] };

const emptyState = (): FinanceState => ({ account: [], category: [], rule: [], budget: [], recurring: [], goal: [], transactions: [] });

let state: FinanceState = emptyState();
let loaded = false;
let cloudReady = false;
let cloudChecked = false;
let snapshot: FinanceSnapshot = { ...state, cloudReady, cloudChecked };

export const emptyFinanceSnapshot: FinanceSnapshot = { ...emptyState(), cloudReady: false, cloudChecked: false };

function parseState(raw: string | null): FinanceState {
  if (!raw) return emptyState();
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const next = emptyState();
    for (const kind of itemKinds) (next[kind] as unknown) = normalizeItems(kind, value[kind]);
    next.transactions = sortTransactions(records(value.transactions).flatMap((entry) => {
      const transaction = normalizeTransaction(entry);
      return transaction ? [transaction] : [];
    }));
    return next;
  } catch {
    return emptyState();
  }
}

function refreshSnapshot() {
  snapshot = { ...state, cloudReady, cloudChecked };
}

function ensureLoaded() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  state = parseState(readStorage(STORE_KEY));
  refreshSnapshot();
}

function commit(next: FinanceState) {
  state = next;
  writeStorage(STORE_KEY, JSON.stringify(state));
  refreshSnapshot();
  notifyChange();
}

/** Same object until the finance data changes, so it is cheap for useSyncExternalStore. */
export function getFinanceSnapshot(): FinanceSnapshot {
  ensureLoaded();
  return snapshot;
}

export function getServerFinanceSnapshot(): FinanceSnapshot {
  return emptyFinanceSnapshot;
}

export function subscribeToFinance(callback: () => void) {
  const onChange = () => callback();
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORE_KEY) return;
    state = parseState(event.newValue);
    refreshSnapshot();
    callback();
  };
  window.addEventListener("daymark:finance", onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener("daymark:finance", onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function publish() {
  window.dispatchEvent(new Event("daymark:finance"));
}

export function clearFinanceLocal() {
  state = emptyState();
  cloudReady = false;
  cloudChecked = false;
  refreshSnapshot();
  [STORE_KEY, USER_KEY].forEach(removeStorage);
  publish();
}

/* ------------------------------------------------------------------ */
/* Cloud sync                                                          */
/* ------------------------------------------------------------------ */

type ItemRow = { kind: ItemKind; id: string; data: Record<string, unknown>; updated_at: string; deleted_at: string | null };
type TransactionRow = {
  id: string; account_id: string; booked_on: string; amount_cents: number | string; counterparty: string; purpose: string;
  category_id: string | null; note: string; import_hash: string | null; budget_month?: string | null; updated_at: string; deleted_at: string | null;
};

const TRANSACTION_COLUMNS = "id, account_id, booked_on, amount_cents, counterparty, purpose, category_id, note, import_hash, budget_month, updated_at, deleted_at";
const PAGE = 1000;

const pendingItems = createPendingSet("daymark-pending-finance-items");
const pendingItemDeletes = createPendingSet("daymark-pending-finance-item-deletes");
const pendingTransactions = createPendingSet("daymark-pending-finance-tx");
const pendingTransactionDeletes = createPendingSet("daymark-pending-finance-tx-deletes");

const itemKey = (kind: ItemKind, itemId: string) => `${kind}:${itemId}`;
function splitItemKey(key: string) {
  const index = key.indexOf(":");
  return { kind: key.slice(0, index) as ItemKind, id: key.slice(index + 1) };
}

function toItemRow(userId: string, kind: ItemKind, item: { id: string; updatedAt: string }) {
  return { user_id: userId, kind, id: item.id, data: item, updated_at: item.updatedAt || new Date().toISOString(), deleted_at: null };
}

function toTransactionRow(userId: string, transaction: FinanceTransaction) {
  return {
    id: transaction.id,
    user_id: userId,
    account_id: transaction.accountId,
    booked_on: transaction.dateKey,
    amount_cents: transaction.amountCents,
    counterparty: transaction.counterparty,
    purpose: transaction.purpose,
    category_id: transaction.categoryId,
    note: transaction.note,
    import_hash: transaction.importHash,
    budget_month: transaction.budgetMonth,
    updated_at: transaction.updatedAt || new Date().toISOString(),
    deleted_at: null,
  };
}

function fromTransactionRow(row: TransactionRow) {
  return normalizeTransaction({
    id: row.id, accountId: row.account_id, dateKey: row.booked_on, amountCents: Number(row.amount_cents), counterparty: row.counterparty,
    purpose: row.purpose, categoryId: row.category_id, note: row.note, importHash: row.import_hash, budgetMonth: row.budget_month ?? null, updatedAt: row.updated_at,
  });
}

async function upsertChunks<T>(rows: T[], write: (chunk: T[]) => PromiseLike<{ error: unknown }>) {
  for (let start = 0; start < rows.length; start += 500) {
    const { error } = await write(rows.slice(start, start + 500));
    if (error) throw error;
  }
}

/** Loads finances from Supabase and uploads entries that only exist on this device. */
export async function loadFinanceCloud(userId: string, signal: AbortSignal) {
  if (!supabase) return;
  ensureLoaded();
  const owner = readStorage(USER_KEY);
  const mine = !owner || owner === userId;
  const transactionRows: TransactionRow[] = [];
  const loadTransactions = async () => {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase!.from("finance_transactions").select(TRANSACTION_COLUMNS)
        .order("id").range(from, from + PAGE - 1).abortSignal(signal);
      if (error) return error;
      transactionRows.push(...(data as TransactionRow[]));
      if (!data || data.length < PAGE) return null;
    }
  };
  const [itemResult, transactionError] = await Promise.all([
    supabase.from("finance_items").select("kind, id, data, updated_at, deleted_at").abortSignal(signal),
    loadTransactions(),
  ]);
  // Read local data only now and store the result right away, so edits made during the requests are kept.
  const local = mine ? state : emptyState();
  if (itemResult.error) {
    if (!isMissingSchema(itemResult.error)) throw itemResult.error;
    cloudReady = false;
    cloudChecked = true;
    writeStorage(USER_KEY, userId);
    commit(local);
    publish();
    return;
  }
  if (transactionError) throw transactionError;

  const none = new Set<string>();
  const itemDeletes = mine ? pendingItemDeletes.get(userId) : none;
  const transactionDeletes = mine ? pendingTransactionDeletes.get(userId) : none;
  const itemPending = mine ? pendingItems.get(userId) : none;
  const transactionPending = mine ? pendingTransactions.get(userId) : none;

  // Items
  const merged = emptyState();
  const rows = (itemResult.data ?? []) as ItemRow[];
  const remoteKeys = new Set(rows.map((row) => itemKey(row.kind, row.id)));
  const deletedKeys = new Set([...rows.filter((row) => row.deleted_at).map((row) => itemKey(row.kind, row.id)), ...itemDeletes]);
  const itemUploads: ReturnType<typeof toItemRow>[] = [];
  for (const kind of itemKinds) {
    const byId = new Map<string, { id: string; updatedAt: string }>();
    for (const item of normalizeItems(kind, rows.filter((row) => row.kind === kind && !row.deleted_at).map((row) => ({ ...row.data, id: row.id })))) {
      if (!deletedKeys.has(itemKey(kind, item.id))) byId.set(item.id, item);
    }
    for (const item of local[kind] as { id: string; updatedAt: string }[]) {
      const key = itemKey(kind, item.id);
      if (deletedKeys.has(key) || (remoteKeys.has(key) && !itemPending.has(key))) continue;
      byId.set(item.id, item);
      itemUploads.push(toItemRow(userId, kind, item));
    }
    (merged[kind] as unknown) = [...byId.values()];
  }

  // Transactions
  const remoteIds = new Set(transactionRows.map((row) => row.id));
  const deletedIds = new Set([...transactionRows.filter((row) => row.deleted_at).map((row) => row.id), ...transactionDeletes]);
  const transactions = new Map<string, FinanceTransaction>();
  for (const row of transactionRows) {
    if (row.deleted_at || deletedIds.has(row.id)) continue;
    const transaction = fromTransactionRow(row);
    if (transaction) transactions.set(transaction.id, transaction);
  }
  const transactionUploads = local.transactions.filter((transaction) => !deletedIds.has(transaction.id) && (transactionPending.has(transaction.id) || !remoteIds.has(transaction.id)));
  transactionUploads.forEach((transaction) => transactions.set(transaction.id, transaction));
  merged.transactions = sortTransactions([...transactions.values()]);

  cloudReady = true;
  cloudChecked = true;
  writeStorage(USER_KEY, userId);
  commit(merged);
  publish();

  const now = new Date().toISOString();

  for (const key of itemDeletes) {
    const { kind, id: itemId } = splitItemKey(key);
    const { error } = await supabase.from("finance_items").update({ deleted_at: now }).eq("user_id", userId).eq("kind", kind).eq("id", itemId).abortSignal(signal);
    if (error) throw error;
    pendingItemDeletes.remove(userId, key);
  }
  for (let start = 0; start < transactionDeletes.size; start += 200) {
    const chunk = [...transactionDeletes].slice(start, start + 200);
    const { error } = await supabase.from("finance_transactions").update({ deleted_at: now }).eq("user_id", userId).in("id", chunk).abortSignal(signal);
    if (error) throw error;
    chunk.forEach((transactionId) => pendingTransactionDeletes.remove(userId, transactionId));
  }

  await upsertChunks(itemUploads, (chunk) => supabase!.from("finance_items").upsert(chunk, { onConflict: "user_id,kind,id" }).abortSignal(signal));
  const unchangedItems = new Map(itemKinds.flatMap((kind) => (state[kind] as { id: string; updatedAt: string }[]).map((item) => [itemKey(kind, item.id), item.updatedAt])));
  itemUploads.forEach((row) => {
    const key = itemKey(row.kind, row.id);
    if (unchangedItems.get(key) === row.data.updatedAt) pendingItems.remove(userId, key);
  });
  await upsertChunks(transactionUploads.map((transaction) => toTransactionRow(userId, transaction)),
    (chunk) => supabase!.from("finance_transactions").upsert(chunk, { onConflict: "id" }).abortSignal(signal));
  const updatedAt = new Map(state.transactions.map((transaction) => [transaction.id, transaction.updatedAt]));
  transactionUploads.forEach((transaction) => {
    if (updatedAt.get(transaction.id) === transaction.updatedAt) pendingTransactions.remove(userId, transaction.id);
  });
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export function saveFinanceItems<K extends ItemKind>(kind: K, items: FinanceItems[K]): Promise<void> {
  ensureLoaded();
  const now = new Date().toISOString();
  const updated = normalizeItems(kind, (items as { id: string }[]).map((item) => ({ ...item, updatedAt: now })));
  const ids = new Set(updated.map((item) => (item as { id: string }).id));
  commit({ ...state, [kind]: [...(state[kind] as { id: string }[]).filter((item) => !ids.has(item.id)), ...updated] });
  publish();
  const userId = getActiveCloudUserId();
  if (userId) ids.forEach((itemId) => pendingItems.add(userId, itemKey(kind, itemId)));
  if (!updated.length) return Promise.resolve();
  return enqueueCloudWrite({ ready: () => cloudReady }, async (client, writerId) => {
    const current = (state[kind] as { id: string; updatedAt: string }[]).filter((item) => ids.has(item.id));
    await upsertChunks(current.map((item) => toItemRow(writerId, kind, item)), (chunk) => client.from("finance_items").upsert(chunk, { onConflict: "user_id,kind,id" }));
    current.forEach((item) => pendingItems.remove(writerId, itemKey(kind, item.id)));
  });
}

export function saveFinanceItem<K extends ItemKind>(kind: K, item: FinanceItems[K][number]) {
  return saveFinanceItems(kind, [item] as FinanceItems[K]);
}

export function deleteFinanceItem(kind: ItemKind, itemId: string): Promise<void> {
  ensureLoaded();
  commit({ ...state, [kind]: (state[kind] as { id: string }[]).filter((item) => item.id !== itemId) });
  publish();
  const key = itemKey(kind, itemId);
  const userId = getActiveCloudUserId();
  if (userId) { pendingItemDeletes.add(userId, key); pendingItems.remove(userId, key); }
  return enqueueCloudWrite({ ready: () => cloudReady }, async (client, writerId) => {
    const { error } = await client.from("finance_items").update({ deleted_at: new Date().toISOString() }).eq("user_id", writerId).eq("kind", kind).eq("id", itemId);
    if (error) throw error;
    pendingItemDeletes.remove(writerId, key);
  });
}

export function saveTransactions(list: FinanceTransaction[]): Promise<void> {
  ensureLoaded();
  const now = new Date().toISOString();
  const updated = list.flatMap((transaction) => {
    const normalized = normalizeTransaction({ ...transaction, updatedAt: now });
    return normalized ? [normalized] : [];
  });
  const ids = new Set(updated.map((transaction) => transaction.id));
  commit({ ...state, transactions: sortTransactions([...state.transactions.filter((transaction) => !ids.has(transaction.id)), ...updated]) });
  publish();
  const userId = getActiveCloudUserId();
  if (userId) ids.forEach((transactionId) => pendingTransactions.add(userId, transactionId));
  if (!updated.length) return Promise.resolve();
  return enqueueCloudWrite({ ready: () => cloudReady }, async (client, writerId) => {
    const current = state.transactions.filter((transaction) => ids.has(transaction.id));
    await upsertChunks(current.map((transaction) => toTransactionRow(writerId, transaction)), (chunk) => client.from("finance_transactions").upsert(chunk, { onConflict: "id" }));
    current.forEach((transaction) => pendingTransactions.remove(writerId, transaction.id));
  });
}

export function deleteTransactions(idsToDelete: string[]): Promise<void> {
  ensureLoaded();
  const ids = new Set(idsToDelete);
  commit({ ...state, transactions: state.transactions.filter((transaction) => !ids.has(transaction.id)) });
  publish();
  const userId = getActiveCloudUserId();
  if (userId) ids.forEach((transactionId) => { pendingTransactionDeletes.add(userId, transactionId); pendingTransactions.remove(userId, transactionId); });
  if (!ids.size) return Promise.resolve();
  return enqueueCloudWrite({ ready: () => cloudReady }, async (client, writerId) => {
    const list = [...ids];
    for (let start = 0; start < list.length; start += 200) {
      const chunk = list.slice(start, start + 200);
      const { error } = await client.from("finance_transactions").update({ deleted_at: new Date().toISOString() }).eq("user_id", writerId).in("id", chunk);
      if (error) throw error;
      chunk.forEach((transactionId) => pendingTransactionDeletes.remove(writerId, transactionId));
    }
  });
}

/* ------------------------------------------------------------------ */
/* Defaults                                                            */
/* ------------------------------------------------------------------ */

export const categoryPalette = ["#2f7d5b", "#257de0", "#f47230", "#6a4ce2", "#ee7fac", "#d28e05", "#0ea5b7", "#e5484d", "#7c8a3a", "#8a8f98"];

const defaultCategories: [string, string, CategoryKind, string][] = [
  ["cat-wohnen", "Wohnen & Nebenkosten", "expense", "#257de0"],
  ["cat-lebensmittel", "Lebensmittel", "expense", "#2f7d5b"],
  ["cat-essen", "Restaurant & Lieferdienst", "expense", "#f47230"],
  ["cat-mobilitaet", "Mobilität", "expense", "#0ea5b7"],
  ["cat-versicherung", "Versicherungen", "expense", "#6a4ce2"],
  ["cat-abos", "Abos & Verträge", "expense", "#ee7fac"],
  ["cat-shopping", "Shopping", "expense", "#d28e05"],
  ["cat-gesundheit", "Gesundheit & Sport", "expense", "#7c8a3a"],
  ["cat-freizeit", "Freizeit & Reisen", "expense", "#e5484d"],
  ["cat-bargeld", "Bargeld", "expense", "#8a8f98"],
  ["cat-sonstiges", "Sonstiges", "expense", "#8a8f98"],
  ["cat-gehalt", "Gehalt", "income", "#2f7d5b"],
  ["cat-einnahmen", "Sonstige Einnahmen", "income", "#0ea5b7"],
  ["cat-sparen", "Sparen & Investieren", "saving", "#6a4ce2"],
  ["cat-umbuchung", "Umbuchung eigene Konten", "transfer", "#8a8f98"],
];

const defaultRules: [string, string, string][] = [
  ["rule-lebensmittel", "rewe|edeka|aldi|lidl|netto|kaufland|penny|norma|dm-drogerie|rossmann", "cat-lebensmittel"],
  ["rule-essen", "lieferando|wolt|uber eats|mcdonalds|burger king", "cat-essen"],
  ["rule-mobilitaet", "deutsche bahn|db vertrieb|aral|shell|esso|tankstelle|totalenergies|bvg|mvg|vvs|kvv", "cat-mobilitaet"],
  ["rule-versicherung", "versicherung|allianz|huk-coburg|ergo|axa|debeka|signal iduna", "cat-versicherung"],
  ["rule-abos", "netflix|spotify|disney|amazon prime|apple.com|youtube|telekom|vodafone|o2 |1&1", "cat-abos"],
  ["rule-gesundheit", "mcfit|fitx|urban sports|apotheke", "cat-gesundheit"],
  ["rule-wohnen", "miete|stadtwerke|strom|rundfunk", "cat-wohnen"],
  ["rule-bargeld", "bargeldauszahlung|geldautomat|auszahlung gaa", "cat-bargeld"],
  ["rule-gehalt", "lohn|gehalt|bezüge", "cat-gehalt"],
];

/** Adds the default categories and rules once, when there are none yet. */
export function ensureFinanceDefaults(): Promise<void> {
  ensureLoaded();
  if (state.category.length) return Promise.resolve();
  const now = new Date().toISOString();
  const categories = defaultCategories.map(([categoryId, name, kind, categoryColor]) => ({ id: categoryId, name, kind, color: categoryColor, shiftFromDay: null, archived: false, updatedAt: now }));
  const rules = state.rule.length ? [] : defaultRules.map(([ruleId, pattern, categoryId], order) => ({ id: ruleId, pattern, categoryId, order, updatedAt: now }));
  return Promise.all([saveFinanceItems("category", categories), saveFinanceItems("rule", rules)]).then(() => undefined);
}

/* ------------------------------------------------------------------ */
/* Calculations                                                        */
/* ------------------------------------------------------------------ */

const euroFormat = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const euroRound = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export function formatEuro(valueCents: number, round = false) {
  return (round ? euroRound : euroFormat).format(valueCents / 100);
}

/** Parses "1.234,56", "1234.56" or "-12" into cents; null when it is not a number. */
export function parseEuro(value: string): number | null {
  let raw = value.replace(/[€\s]/g, "").replace(/^\+/, "");
  if (!raw) return null;
  if (raw.includes(",")) raw = raw.replace(/\./g, "").replace(",", ".");
  const number = Number(raw);
  return Number.isFinite(number) ? Math.round(number * 100) : null;
}

export function centsToInput(valueCents: number) {
  return (valueCents / 100).toFixed(2).replace(".", ",");
}

export function newFinanceId() {
  return crypto.randomUUID();
}

const placeholderNames = /^(notprovided|not provided|n\/a|unbekannt)$/i;

/**
 * A short, lower-case merchant name for a rule, e.g.
 * "REWE SAGT DANKE. 45400270/Ubstadter /DE" -> "rewe sagt danke".
 */
export function merchantKeyword(counterparty: string, purpose: string) {
  const source = counterparty.trim() && !placeholderNames.test(counterparty.trim()) ? counterparty : purpose;
  const head = source.split("/").map((part) => part.trim()).find(Boolean) ?? "";
  const words = head.toLowerCase()
    .replace(/[.,;:*]+(\s|$)/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^\d+(?=[a-zäöüß])/, ""))
    .filter((word) => word && !/\d/.test(word));
  // Branch markers such as "Fil 0041" or "Filiale 12" say nothing about the merchant.
  while (words.length > 1 && /^(fil|filiale|nr|sagt|danke)$/.test(words[words.length - 1])) words.pop();
  return words.join(" ").slice(0, 40);
}

/**
 * Category of the first matching rule. With the booking's amount and the
 * categories, rules for income categories are skipped for money going out,
 * so a transfer to yourself never ends up as "Gehalt".
 */
export function categorize(rules: FinanceRule[], texts: string[], context?: { amountCents: number; categories: FinanceCategory[] }): string | null {
  const haystack = texts.join(" ").toLowerCase();
  const kinds = context ? new Map(context.categories.map((category) => [category.id, category.kind])) : null;
  const sorted = [...rules].sort((first, second) => first.order - second.order);
  for (const rule of sorted) {
    if (kinds && context!.amountCents < 0 && kinds.get(rule.categoryId) === "income") continue;
    const words = rule.pattern.toLowerCase().split("|").map((word) => word.trim()).filter(Boolean);
    if (words.some((word) => haystack.includes(word))) return rule.categoryId;
  }
  return null;
}

/** Balance today: the known balance plus everything booked after that day. */
export function accountBalance(account: FinanceAccount, transactions: FinanceTransaction[]) {
  return transactions.reduce((sum, transaction) =>
    transaction.accountId === account.id && transaction.dateKey > account.balanceDate ? sum + transaction.amountCents : sum, account.balanceCents);
}

/** Day from which incoming money of a category counts for the next month, by category id. */
export function shiftDays(categories: FinanceCategory[]) {
  return new Map(categories.flatMap((category) => category.kind === "income" && category.shiftFromDay ? [[category.id, category.shiftFromDay] as const] : []));
}

/**
 * The month ("YYYY-MM") a booking counts for: its own choice, else the next
 * month for income that arrives on or after the category's shift day, else its date.
 */
export function countMonth(transaction: FinanceTransaction, shifts: Map<string, number>) {
  if (transaction.budgetMonth) return transaction.budgetMonth;
  const shiftDay = transaction.categoryId ? shifts.get(transaction.categoryId) : undefined;
  if (shiftDay && transaction.amountCents > 0 && Number(transaction.dateKey.slice(8, 10)) >= shiftDay) return shiftMonth(transaction.dateKey.slice(0, 7), 1);
  return transaction.dateKey.slice(0, 7);
}

export type MonthSummary = { income: number; expenses: number; saving: number; net: number; savingsRate: number | null; byCategory: Map<string | null, number> };

/** Income, spending and savings of one month ("YYYY-MM"). Transfers between own accounts are left out. */
export function monthSummary(transactions: FinanceTransaction[], categories: FinanceCategory[], monthKey: string): MonthSummary {
  const kinds = new Map(categories.map((category) => [category.id, category.kind]));
  const shifts = shiftDays(categories);
  let income = 0;
  let expenses = 0;
  let saving = 0;
  const byCategory = new Map<string | null, number>();
  for (const transaction of transactions) {
    if (countMonth(transaction, shifts) !== monthKey) continue;
    const kind = transaction.categoryId ? kinds.get(transaction.categoryId) : undefined;
    if (kind === "transfer") continue;
    if (kind === "saving") { saving -= transaction.amountCents; continue; }
    // Money in counts as income unless it is a refund in an expense category.
    // Money out is always spending, even when it was filed under an income category.
    if (transaction.amountCents > 0 && kind !== "expense") { income += transaction.amountCents; continue; }
    expenses -= transaction.amountCents;
    byCategory.set(transaction.categoryId, (byCategory.get(transaction.categoryId) ?? 0) - transaction.amountCents);
  }
  const net = income - expenses;
  return { income, expenses, saving, net, savingsRate: income > 0 ? net / income : null, byCategory };
}

export function shiftMonth(monthKey: string, months: number) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(year, month - 1 + months, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function addMonths(dateKey: string, months: number) {
  const date = parseDateKey(dateKey);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return getDateKey(date);
}

/** Next due date on or after today. */
export function nextDueFrom(item: FinanceRecurring, todayKey: string) {
  let due = item.nextDue;
  for (let guard = 0; due < todayKey && guard < 600; guard += 1) due = addMonths(due, item.intervalMonths);
  return due;
}

export function monthlyEquivalent(item: FinanceRecurring) {
  return Math.round(item.amountCents / item.intervalMonths);
}

export function monthsBetween(fromKey: string, toKey: string) {
  const from = parseDateKey(fromKey);
  const to = parseDateKey(toKey);
  return (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() + (to.getDate() >= from.getDate() ? 0 : -1);
}

export type GoalProgress = {
  saved: number;
  remaining: number;
  ratio: number;
  /** Months until done at the planned monthly rate; null without a rate. */
  monthsLeft: number | null;
  projectedDate: string | null;
  /** Monthly amount needed to reach the target date. */
  neededMonthly: number | null;
  onTrack: boolean | null;
};

export function goalProgress(goal: FinanceGoal, accounts: FinanceAccount[], transactions: FinanceTransaction[], todayKey: string): GoalProgress {
  const account = goal.accountId ? accounts.find((entry) => entry.id === goal.accountId) : undefined;
  const saved = account ? accountBalance(account, transactions) : goal.savedCents;
  const remaining = Math.max(0, goal.targetCents - saved);
  const ratio = goal.targetCents > 0 ? Math.min(1, Math.max(0, saved / goal.targetCents)) : 0;
  const monthsLeft = remaining === 0 ? 0 : goal.monthlyCents > 0 ? Math.ceil(remaining / goal.monthlyCents) : null;
  const projectedDate = monthsLeft === null ? null : addMonths(todayKey, monthsLeft);
  const monthsToTarget = goal.targetDate ? Math.max(0, monthsBetween(todayKey, goal.targetDate)) : null;
  const neededMonthly = monthsToTarget === null ? null : remaining === 0 ? 0 : monthsToTarget === 0 ? remaining : Math.ceil(remaining / monthsToTarget);
  const onTrack = goal.targetDate && projectedDate ? projectedDate <= goal.targetDate : goal.targetDate && remaining === 0 ? true : goal.targetDate ? false : null;
  return { saved, remaining, ratio, monthsLeft, projectedDate, neededMonthly, onTrack };
}

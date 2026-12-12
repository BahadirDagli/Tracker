/**
 * Synchronisation between the local store and Supabase.
 * Writes are serialised through one queue; changes that have not reached the
 * cloud yet are remembered per user so the next load can retry them.
 */
import { supabase } from "@/lib/supabase";
import {
  clearLocalHistories,
  cloudUserStorageKey,
  getStoredDays,
  getStoredTodos,
  getStoredTrackerDays,
  normalizeHabits,
  normalizeTodos,
  normalizeTrackerValues,
  readStorage,
  storeLocalHistories,
  writeStorage,
  type TodoItem,
  type TodoScope,
} from "@/lib/local-store";
import { emptyTrackerValues, trackerFields, type TrackerField, type TrackerValues } from "@/lib/tracker-config";

type CloudMetrics = Record<TrackerField, number | null>;

type CloudDailyEntry = CloudMetrics & {
  log_date: string;
  completed_habits: string[] | null;
};

type CloudTodoRow = {
  id: string;
  title: string;
  scope: TodoScope;
  due_date: string | null;
  week_start: string | null;
  is_completed: boolean;
  created_at: string;
  deleted_at: string | null;
};

let activeCloudUserId: string | null = null;
let cloudTodosReady = false;
let cloudWriteQueue: Promise<void> = Promise.resolve();
const cloudChangeVersions: Record<string, number> = {};

export function getActiveCloudUserId() {
  return activeCloudUserId;
}

export function setActiveCloudUserId(userId: string | null) {
  activeCloudUserId = userId;
}

export function isCloudTodosReady() {
  return cloudTodosReady;
}

/** Sends debounced writes right away, then resolves once every queued cloud write has finished. */
export function waitForCloudWrites() {
  flushDebouncedDaySyncs();
  return cloudWriteQueue;
}

export function clearLocalCloudCopy() {
  cloudTodosReady = false;
  clearLocalHistories();
}

/* ------------------------------------------------------------------ */
/* Pending changes per user                                            */
/* ------------------------------------------------------------------ */

/** A set of ids persisted per user, e.g. dates or todo ids still to sync. */
function createPendingSet(storageKey: string) {
  const memory: Record<string, string[]> = {};
  const persist = (userId: string) => writeStorage(`${storageKey}:${userId}`, JSON.stringify(memory[userId]));

  function get(userId: string) {
    try {
      const saved = readStorage(`${storageKey}:${userId}`);
      const parsed: unknown = saved ? JSON.parse(saved) : memory[userId] ?? [];
      memory[userId] = Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
    } catch {
      memory[userId] ??= [];
    }
    return new Set(memory[userId]);
  }

  return {
    get,
    add(userId: string, value: string) {
      memory[userId] = [...get(userId).add(value)];
      persist(userId);
    },
    remove(userId: string, value: string) {
      memory[userId] = [...get(userId)].filter((entry) => entry !== value);
      persist(userId);
    },
  };
}

const pendingSyncDates = createPendingSet("daymark-pending-sync");
const pendingTodoDeletes = createPendingSet("daymark-pending-todo-deletes");

/* ------------------------------------------------------------------ */
/* Row mapping                                                         */
/* ------------------------------------------------------------------ */

function toNullableNumber(value: string) {
  if (value.trim() === "") return null;
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function toCloudMetrics(values: TrackerValues): CloudMetrics {
  return Object.fromEntries(trackerFields.map((field) => [field, toNullableNumber(values[field])])) as CloudMetrics;
}

function makeCloudEntry(userId: string, dateKey: string) {
  return {
    user_id: userId,
    log_date: dateKey,
    completed_habits: getStoredDays()[dateKey] ?? [],
    ...toCloudMetrics(getStoredTrackerDays()[dateKey] ?? emptyTrackerValues),
  };
}

function makeCloudTodo(userId: string, item: TodoItem) {
  return {
    id: item.id,
    user_id: userId,
    title: item.title,
    scope: item.scope,
    due_date: item.dateKey,
    week_start: item.weekStart,
    is_completed: item.completed,
    created_at: item.createdAt || new Date().toISOString(),
    deleted_at: null,
  };
}

function fromCloudTodo(row: CloudTodoRow) {
  return normalizeTodos([{
    id: row.id,
    title: row.title,
    scope: row.scope,
    dateKey: row.due_date,
    weekStart: row.week_start,
    completed: row.is_completed,
    createdAt: row.created_at,
  }])[0];
}

function localCacheBelongsToUser(userId: string) {
  const cachedUserId = readStorage(cloudUserStorageKey);
  return !cachedUserId || cachedUserId === userId;
}

/* ------------------------------------------------------------------ */
/* Initial load and migration of local data                            */
/* ------------------------------------------------------------------ */

export async function loadAndMigrateCloudHistory(userId: string, signal: AbortSignal) {
  if (!supabase) throw new Error("Supabase ist nicht konfiguriert.");
  cloudTodosReady = false;

  const { data, error } = await supabase
    .from("daily_entries")
    .select(["log_date", "completed_habits", ...trackerFields].join(", "))
    .order("log_date", { ascending: true })
    .abortSignal(signal);
  if (error) throw error;

  const remoteRows = (data ?? []) as unknown as CloudDailyEntry[];
  const remoteDates = new Set(remoteRows.map((row) => row.log_date));
  const localBelongsToUser = localCacheBelongsToUser(userId);
  const localHabits = localBelongsToUser ? getStoredDays() : {};
  const localMetrics = localBelongsToUser ? getStoredTrackerDays() : {};
  const localDates = new Set([...Object.keys(localHabits), ...Object.keys(localMetrics)]);
  const pendingDates = localBelongsToUser ? pendingSyncDates.get(userId) : new Set<string>();

  // Days that exist only locally, or have local changes not yet uploaded.
  const localOnlyRows = [...localDates]
    .filter((dateKey) => !remoteDates.has(dateKey) || pendingDates.has(dateKey))
    .map((dateKey) => makeCloudEntry(userId, dateKey));
  const localRowDates = new Set(localOnlyRows.map((row) => row.log_date));

  // Remote days keep their values; empty remote metrics are filled from local values.
  const localValuesForRemoteDays = remoteRows.map((row) => {
    const localValues = localMetrics[row.log_date];
    if (!localValues || pendingDates.has(row.log_date)) return { ...row, user_id: userId };
    const localCloudMetrics = toCloudMetrics(localValues);
    const filled = Object.fromEntries(trackerFields.map((field) => [field, row[field] ?? localCloudMetrics[field]])) as CloudMetrics;
    return { ...row, user_id: userId, ...filled };
  });
  const missingMetricRows = localValuesForRemoteDays.filter((row, index) =>
    !localRowDates.has(row.log_date) && trackerFields.some((field) => row[field] !== remoteRows[index][field]),
  );
  const rowsToUpload = [...localOnlyRows, ...missingMetricRows];

  if (rowsToUpload.length > 0) {
    const { error: uploadError } = await supabase
      .from("daily_entries")
      .upsert(rowsToUpload, { onConflict: "user_id,log_date" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
    localOnlyRows.forEach((row) => pendingSyncDates.remove(userId, row.log_date));
  }

  const mergedRows = [
    ...localValuesForRemoteDays.filter((row) => !localRowDates.has(row.log_date)),
    ...localOnlyRows,
  ];
  const mergedHabits: Record<string, string[]> = {};
  const mergedMetrics: Record<string, TrackerValues> = {};
  for (const row of mergedRows) {
    mergedHabits[row.log_date] = normalizeHabits(row.completed_habits);
    mergedMetrics[row.log_date] = normalizeTrackerValues(row);
  }

  const mergedTodos = await loadAndMigrateCloudTodos(userId, signal, localBelongsToUser);
  storeLocalHistories(mergedHabits, mergedMetrics, mergedTodos, userId);
}

async function loadAndMigrateCloudTodos(userId: string, signal: AbortSignal, includeLocal: boolean) {
  if (!supabase) return [];
  const localTodos = includeLocal ? getStoredTodos() : [];
  const { data, error } = await supabase
    .from("todos")
    .select("id, title, scope, due_date, week_start, is_completed, created_at, deleted_at")
    .order("created_at", { ascending: true })
    .abortSignal(signal);
  if (error) {
    // The todos table is optional; without it todos stay local.
    if (error.code === "42P01" || error.code === "PGRST205") {
      cloudTodosReady = false;
      return localTodos;
    }
    throw error;
  }

  cloudTodosReady = true;
  const pendingDeletes = includeLocal ? pendingTodoDeletes.get(userId) : new Set<string>();
  if (pendingDeletes.size > 0) {
    const { error: deleteError } = await supabase
      .from("todos")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("id", [...pendingDeletes])
      .abortSignal(signal);
    if (deleteError) throw deleteError;
    pendingDeletes.forEach((id) => pendingTodoDeletes.remove(userId, id));
  }

  const merged = new Map<string, TodoItem>();
  const remoteRows = (data ?? []) as unknown as CloudTodoRow[];
  const remoteIds = new Set(remoteRows.map((row) => row.id));
  const deletedIds = new Set([...remoteRows.filter((row) => row.deleted_at).map((row) => row.id), ...pendingDeletes]);

  for (const row of remoteRows) {
    if (row.deleted_at) continue;
    const item = fromCloudTodo(row);
    if (item) merged.set(item.id, item);
  }
  const localOnlyTodos = localTodos.filter((item) => !remoteIds.has(item.id) && !deletedIds.has(item.id));
  localOnlyTodos.forEach((item) => merged.set(item.id, item));

  if (localOnlyTodos.length) {
    const { error: uploadError } = await supabase
      .from("todos")
      .upsert(localOnlyTodos.map((item) => makeCloudTodo(userId, item)), { onConflict: "id" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
  }
  return [...merged.values()].sort((first, second) => first.createdAt.localeCompare(second.createdAt));
}

/* ------------------------------------------------------------------ */
/* Incremental writes                                                  */
/* ------------------------------------------------------------------ */

type CloudClient = NonNullable<typeof supabase>;

/**
 * Appends a write to the shared queue. The write is skipped if the user signed
 * out (or todos are not set up, for todo writes) before it gets its turn.
 */
function enqueueCloudWrite(
  options: { requiresTodos?: boolean; before?: (userId: string) => void },
  write: (client: CloudClient, userId: string) => Promise<void>,
): Promise<void> {
  const client = supabase;
  const userId = activeCloudUserId;
  const canWrite = () => activeCloudUserId === userId && (!options.requiresTodos || cloudTodosReady);
  if (!client || !userId || !canWrite()) return Promise.resolve();
  options.before?.(userId);
  cloudWriteQueue = cloudWriteQueue.catch(() => undefined).then(async () => {
    if (!canWrite()) return;
    await write(client, userId);
  });
  return cloudWriteQueue;
}

type DebouncedDaySync = {
  userId: string;
  timer: ReturnType<typeof setTimeout>;
  waiters: { resolve: () => void; reject: (error: unknown) => void }[];
};

const debouncedDaySyncs = new Map<string, DebouncedDaySync>();

/** Delay before typed values are sent, so a value is not uploaded on every keystroke. */
export const TYPING_SYNC_DELAY_MS = 800;

function runDebouncedDaySync(dateKey: string) {
  const entry = debouncedDaySyncs.get(dateKey);
  if (!entry) return;
  clearTimeout(entry.timer);
  debouncedDaySyncs.delete(dateKey);
  // Skip if another account signed in meanwhile; the pending marker set
  // below makes the next load of the original account retry this day.
  const write = activeCloudUserId === entry.userId ? syncCloudDay(dateKey) : Promise.resolve();
  write.then(
    () => entry.waiters.forEach(({ resolve }) => resolve()),
    (error: unknown) => entry.waiters.forEach(({ reject }) => reject(error)),
  );
}

/**
 * Like syncCloudDay, but waits until no further change to the same day has
 * happened for `delay` ms. The day is marked as pending immediately, so a
 * reload before the upload still retries it.
 */
export function syncCloudDayDebounced(dateKey: string, delay = TYPING_SYNC_DELAY_MS): Promise<void> {
  const userId = activeCloudUserId;
  if (!supabase || !userId) return Promise.resolve();
  pendingSyncDates.add(userId, dateKey);
  const existing = debouncedDaySyncs.get(dateKey);
  if (existing && existing.userId !== userId) runDebouncedDaySync(dateKey);
  return new Promise((resolve, reject) => {
    const entry = debouncedDaySyncs.get(dateKey);
    if (entry) clearTimeout(entry.timer);
    const waiters = [...(entry?.waiters ?? []), { resolve, reject }];
    debouncedDaySyncs.set(dateKey, { userId, waiters, timer: setTimeout(() => runDebouncedDaySync(dateKey), delay) });
  });
}

/** Sends every debounced day write now, e.g. before sign-out or when the page is hidden. */
export function flushDebouncedDaySyncs() {
  [...debouncedDaySyncs.keys()].forEach(runDebouncedDaySync);
}

export function syncCloudDay(dateKey: string): Promise<void> {
  // An immediate write already contains the latest values of a debounced one.
  const debounced = debouncedDaySyncs.get(dateKey);
  if (debounced && debounced.userId === activeCloudUserId) {
    clearTimeout(debounced.timer);
    debouncedDaySyncs.delete(dateKey);
    const write = syncCloudDay(dateKey);
    write.then(
      () => debounced.waiters.forEach(({ resolve }) => resolve()),
      (error: unknown) => debounced.waiters.forEach(({ reject }) => reject(error)),
    );
    return write;
  }
  let changeVersion = 0;
  return enqueueCloudWrite({
    before: (userId) => {
      pendingSyncDates.add(userId, dateKey);
      const versionKey = `${userId}:${dateKey}`;
      changeVersion = (cloudChangeVersions[versionKey] ?? 0) + 1;
      cloudChangeVersions[versionKey] = changeVersion;
    },
  }, async (client, userId) => {
    const { error } = await client
      .from("daily_entries")
      .upsert(makeCloudEntry(userId, dateKey), { onConflict: "user_id,log_date" });
    if (error) throw error;
    // Only clear the marker if no newer change for this day is still queued.
    if (cloudChangeVersions[`${userId}:${dateKey}`] === changeVersion) {
      pendingSyncDates.remove(userId, dateKey);
    }
  });
}

export function syncCloudTodo(item: TodoItem) {
  return enqueueCloudWrite({ requiresTodos: true }, async (client, userId) => {
    const { error } = await client.from("todos").upsert(makeCloudTodo(userId, item), { onConflict: "id" });
    if (error) throw error;
  });
}

export function removeCloudTodo(id: string) {
  return enqueueCloudWrite({
    requiresTodos: true,
    before: (userId) => pendingTodoDeletes.add(userId, id),
  }, async (client, userId) => {
    const { error } = await client.from("todos").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
    if (error) throw error;
    pendingTodoDeletes.remove(userId, id);
  });
}

/* ------------------------------------------------------------------ */
/* Snapshot for useSyncExternalStore                                   */
/* ------------------------------------------------------------------ */

export type HistorySnapshot = {
  habits: Record<string, string[]>;
  trackers: Record<string, TrackerValues>;
  todos: TodoItem[];
  todosCloudReady: boolean;
};

export const emptyHistorySnapshot = '{"habits":{},"trackers":{},"todos":[],"todosCloudReady":false}';

export function getHistorySnapshot() {
  const snapshot: HistorySnapshot = {
    habits: getStoredDays(),
    trackers: getStoredTrackerDays(),
    todos: getStoredTodos(),
    todosCloudReady: cloudTodosReady,
  };
  return JSON.stringify(snapshot);
}

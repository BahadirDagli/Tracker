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
  getStoredEvents,
  getStoredFeeds,
  getStoredHabitDefinitions,
  getStoredTodos,
  getStoredTrackerDays,
  hasCustomHabitDefinitions,
  normalizeEvents,
  normalizeFeeds,
  normalizeHabitDefinitions,
  normalizeHabits,
  normalizeTodos,
  normalizeTrackerValues,
  readStorage,
  storeLocalHistories,
  writeStorage,
  type CalendarEvent,
  type CalendarFeed,
  type TodoItem,
  type TodoPriority,
  type TodoScope,
  type TodoStatus,
} from "@/lib/local-store";
import {
  defaultHabits,
  emptyTrackerValues,
  extendedFields,
  numericFields,
  sleepRatingFields,
  trackerFields,
  type HabitDefinition,
  type TrackerField,
  type TrackerValues,
} from "@/lib/tracker-config";

type CloudMetrics = Partial<Record<TrackerField, number | string | null>>;

type CloudDailyEntry = CloudMetrics & {
  log_date: string;
  completed_habits: string[] | null;
};

type CloudHabitRow = {
  id: string;
  name: string;
  detail: string | null;
  icon: string;
  weekly_target: number;
  sort_order: number;
  archived: boolean;
  start_date: string | null;
  updated_at: string;
};

type CloudEventRow = {
  id: string;
  title: string;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  created_at: string;
  deleted_at: string | null;
};

type CloudFeedRow = { id: string; name: string; url: string; color: string };

/** Postgres / PostgREST codes for a table or column that does not exist yet. */
const MISSING_CODES = new Set(["42P01", "PGRST205", "42703", "PGRST204"]);
export const isMissingSchema = (error: { code?: string } | null) => Boolean(error?.code && MISSING_CODES.has(error.code));

type CloudTodoRow = {
  id: string;
  title: string;
  scope: TodoScope;
  due_date: string | null;
  week_start: string | null;
  is_completed: boolean;
  created_at: string;
  deleted_at: string | null;
  // Added by migration 008 (ticket fields).
  number?: number | null;
  description?: string | null;
  status?: TodoStatus;
  priority?: TodoPriority;
  labels?: string[] | null;
  updated_at?: string | null;
};

const TODO_COLUMNS = "id, title, scope, due_date, week_start, is_completed, created_at, deleted_at";
const TICKET_COLUMNS = `${TODO_COLUMNS}, number, description, status, priority, labels, updated_at`;

let activeCloudUserId: string | null = null;
let cloudTodosReady = false;
/** True once migration 008 (ticket fields: status, priority, labels …) is in the database. */
let cloudTicketsReady = false;
/** True once migration 004 (custom habits, mood/notes, appointments) is in the database. */
let cloudV4Ready = false;
/** True once migration 009 (sleep rating) is in the database. */
let cloudV9Ready = false;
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

export function isCloudTicketsReady() {
  return cloudTicketsReady;
}

export function isCloudV4Ready() {
  return cloudV4Ready;
}

export function isCloudSleepRatingReady() {
  return cloudV9Ready;
}

/** Sends debounced writes right away, then resolves once every queued cloud write has finished. */
export function waitForCloudWrites() {
  flushDebouncedDaySyncs();
  return cloudWriteQueue;
}

export function clearLocalCloudCopy() {
  cloudTodosReady = false;
  cloudTicketsReady = false;
  cloudV4Ready = false;
  cloudV9Ready = false;
  clearLocalHistories();
}

/* ------------------------------------------------------------------ */
/* Pending changes per user                                            */
/* ------------------------------------------------------------------ */

/** A set of ids persisted per user, e.g. dates or todo ids still to sync. */
export function createPendingSet(storageKey: string) {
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
const pendingEventDeletes = createPendingSet("daymark-pending-event-deletes");
const pendingFeedDeletes = createPendingSet("daymark-pending-feed-deletes");
/** Contains "all" while local habit definition changes have not reached the cloud. */
const pendingHabitDefinitions = createPendingSet("daymark-pending-habit-defs");

/* ------------------------------------------------------------------ */
/* Row mapping                                                         */
/* ------------------------------------------------------------------ */

function toNullableNumber(value: string) {
  if (value.trim() === "") return null;
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

/** The daily_entries columns this database has. */
function cloudFields(): readonly TrackerField[] {
  const missing: readonly string[] = [...(cloudV4Ready ? [] : extendedFields), ...(cloudV9Ready ? [] : sleepRatingFields)];
  return missing.length === 0 ? trackerFields : trackerFields.filter((field) => !missing.includes(field));
}

function toCloudMetrics(values: TrackerValues): CloudMetrics {
  return Object.fromEntries(cloudFields().map((field) => [
    field,
    (numericFields as readonly string[]).includes(field) ? toNullableNumber(values[field]) : values[field].trim() || null,
  ])) as CloudMetrics;
}

const legacyHabitIds = new Set(defaultHabits.map((habit) => habit.id));

/** Before migration 004 the database only accepts the five original habit ids. */
function cloudHabitIds(ids: string[]) {
  return cloudV4Ready ? ids : ids.filter((id) => legacyHabitIds.has(id));
}

function makeCloudEntry(userId: string, dateKey: string) {
  return {
    user_id: userId,
    log_date: dateKey,
    completed_habits: cloudHabitIds(getStoredDays()[dateKey] ?? []),
    ...toCloudMetrics(getStoredTrackerDays()[dateKey] ?? emptyTrackerValues),
  };
}

/** Without migration 008 the database only knows day and week todos. */
function canStoreTodoInCloud(item: TodoItem) {
  return cloudTicketsReady || item.scope !== "none";
}

function makeCloudTodo(userId: string, item: TodoItem) {
  const base = {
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
  if (!cloudTicketsReady) return base;
  return {
    ...base,
    number: item.number || null,
    description: item.description || null,
    status: item.status,
    priority: item.priority,
    labels: item.labels,
    updated_at: item.updatedAt || new Date().toISOString(),
  };
}

/** `local` fills in ticket fields that an older database does not store. */
function fromCloudTodo(row: CloudTodoRow, local?: TodoItem) {
  const keepLocal = !cloudTicketsReady && local;
  const localStatusFits = keepLocal && (local.status === "done") === row.is_completed;
  return normalizeTodos([{
    id: row.id,
    title: row.title,
    scope: row.scope,
    dateKey: row.due_date,
    weekStart: row.week_start,
    completed: row.is_completed,
    createdAt: row.created_at,
    number: row.number ?? (keepLocal ? local.number : undefined),
    description: row.description ?? (keepLocal ? local.description : ""),
    status: row.status ?? (localStatusFits ? local.status : undefined),
    priority: row.priority ?? (keepLocal ? local.priority : 0),
    labels: row.labels ?? (keepLocal ? local.labels : []),
    updatedAt: row.updated_at ?? (keepLocal ? local.updatedAt : row.created_at),
  }])[0];
}

function makeCloudHabit(userId: string, habit: HabitDefinition) {
  return {
    user_id: userId,
    id: habit.id,
    name: habit.name,
    detail: habit.detail || null,
    icon: habit.icon,
    weekly_target: habit.weeklyTarget,
    sort_order: habit.sortOrder,
    archived: habit.archived,
    start_date: habit.startDate || null,
    updated_at: habit.updatedAt || new Date().toISOString(),
  };
}

function fromCloudHabits(rows: CloudHabitRow[]) {
  return normalizeHabitDefinitions(rows.map((row) => ({
    id: row.id,
    name: row.name,
    detail: row.detail ?? "",
    icon: row.icon,
    weeklyTarget: row.weekly_target,
    sortOrder: row.sort_order,
    archived: row.archived,
    startDate: row.start_date ?? "",
    updatedAt: row.updated_at,
  })));
}

function makeCloudEvent(userId: string, event: CalendarEvent) {
  return {
    id: event.id,
    user_id: userId,
    title: event.title,
    event_date: event.dateKey,
    start_time: event.startTime,
    end_time: event.endTime,
    location: event.location || null,
    created_at: event.createdAt || new Date().toISOString(),
    deleted_at: null,
  };
}

function fromCloudEvent(row: CloudEventRow) {
  return normalizeEvents([{
    id: row.id,
    title: row.title,
    dateKey: row.event_date,
    startTime: row.start_time?.slice(0, 5) ?? null,
    endTime: row.end_time?.slice(0, 5) ?? null,
    location: row.location ?? "",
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

  // Probe for migration 004 so an app update never breaks an older database.
  const probe = await supabase.from("habits").select("id").limit(1).abortSignal(signal);
  if (probe.error && !isMissingSchema(probe.error)) throw probe.error;
  cloudV4Ready = !probe.error;
  if (cloudV4Ready) {
    const columns = await supabase.from("daily_entries").select("mood, note").limit(1).abortSignal(signal);
    if (columns.error && !isMissingSchema(columns.error)) throw columns.error;
    cloudV4Ready = !columns.error;
  }
  // Probe for migration 009 (sleep rating).
  const sleepColumn = await supabase.from("daily_entries").select("sleep_quality").limit(1).abortSignal(signal);
  if (sleepColumn.error && !isMissingSchema(sleepColumn.error)) throw sleepColumn.error;
  cloudV9Ready = !sleepColumn.error;

  const { data, error } = await supabase
    .from("daily_entries")
    .select(["log_date", "completed_habits", ...cloudFields()].join(", "))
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
    const filled = Object.fromEntries(cloudFields().map((field) => [field, row[field] ?? localCloudMetrics[field] ?? null])) as CloudMetrics;
    return { ...row, user_id: userId, ...filled };
  });
  const missingMetricRows = localValuesForRemoteDays.filter((row, index) =>
    !localRowDates.has(row.log_date) && cloudFields().some((field) => (row[field] ?? null) !== (remoteRows[index][field] ?? null)),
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
    const remoteHabits = normalizeHabits(row.completed_habits);
    // Custom habits cannot be stored before migration 004; keep their local check marks.
    const localOnlyHabits = cloudV4Ready ? [] : (localHabits[row.log_date] ?? []).filter((id) => !legacyHabitIds.has(id));
    mergedHabits[row.log_date] = [...new Set([...remoteHabits, ...localOnlyHabits])];
    // Keep a local mood/note/sleep rating if the database cannot store it yet.
    const local = localMetrics[row.log_date];
    mergedMetrics[row.log_date] = {
      ...normalizeTrackerValues(row),
      ...(cloudV4Ready ? {} : { mood: local?.mood ?? "", note: local?.note ?? "" }),
      ...(cloudV9Ready ? {} : { sleep_quality: local?.sleep_quality ?? "" }),
    };
  }

  const mergedTodos = await loadAndMigrateCloudTodos(userId, signal, localBelongsToUser);
  const habitDefinitions = cloudV4Ready ? await loadAndMigrateCloudHabits(userId, signal, localBelongsToUser) : null;
  const events = cloudV4Ready ? await loadAndMigrateCloudEvents(userId, signal, localBelongsToUser) : localBelongsToUser ? getStoredEvents() : [];
  const feeds = cloudV4Ready ? await loadAndMigrateCloudFeeds(userId, signal, localBelongsToUser) : localBelongsToUser ? getStoredFeeds() : [];
  storeLocalHistories({
    habitDays: mergedHabits,
    trackerDays: mergedMetrics,
    todos: mergedTodos,
    // Without the habits table keep this account's local definitions; drop another account's.
    habitDefinitions: habitDefinitions ?? (localBelongsToUser ? undefined : null),
    events,
    feeds,
  }, userId);
}

async function loadAndMigrateCloudHabits(userId: string, signal: AbortSignal, includeLocal: boolean) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("habits")
    .select("id, name, detail, icon, weekly_target, sort_order, archived, start_date, updated_at")
    .order("sort_order", { ascending: true })
    .abortSignal(signal);
  if (error) throw error;
  const remote = fromCloudHabits((data ?? []) as unknown as CloudHabitRow[]);
  const localCustom = includeLocal && hasCustomHabitDefinitions();
  const localPending = localCustom && pendingHabitDefinitions.get(userId).has("all");
  if (remote.length > 0 && !localPending) return remote;

  // First start in the cloud, or local edits that have not been uploaded: local wins per habit.
  const merged = new Map(remote.map((habit) => [habit.id, habit]));
  (localCustom ? getStoredHabitDefinitions() : defaultHabits).forEach((habit) => merged.set(habit.id, habit));
  const toUpload = [...merged.values()].sort((first, second) => first.sortOrder - second.sortOrder);
  const { error: uploadError } = await supabase
    .from("habits")
    .upsert(toUpload.map((habit) => makeCloudHabit(userId, habit)), { onConflict: "user_id,id" })
    .abortSignal(signal);
  if (uploadError) throw uploadError;
  pendingHabitDefinitions.remove(userId, "all");
  return toUpload;
}

async function loadAndMigrateCloudEvents(userId: string, signal: AbortSignal, includeLocal: boolean) {
  if (!supabase) return [];
  const localEvents = includeLocal ? getStoredEvents() : [];
  const { data, error } = await supabase
    .from("calendar_events")
    .select("id, title, event_date, start_time, end_time, location, created_at, deleted_at")
    .order("event_date", { ascending: true })
    .abortSignal(signal);
  if (error) throw error;

  const pendingDeletes = includeLocal ? pendingEventDeletes.get(userId) : new Set<string>();
  if (pendingDeletes.size > 0) {
    const { error: deleteError } = await supabase
      .from("calendar_events")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("id", [...pendingDeletes])
      .abortSignal(signal);
    if (deleteError) throw deleteError;
    pendingDeletes.forEach((id) => pendingEventDeletes.remove(userId, id));
  }

  const remoteRows = (data ?? []) as unknown as CloudEventRow[];
  const remoteIds = new Set(remoteRows.map((row) => row.id));
  const deletedIds = new Set([...remoteRows.filter((row) => row.deleted_at).map((row) => row.id), ...pendingDeletes]);
  const merged = new Map<string, CalendarEvent>();
  for (const row of remoteRows) {
    if (row.deleted_at || deletedIds.has(row.id)) continue;
    const event = fromCloudEvent(row);
    if (event) merged.set(event.id, event);
  }
  const localOnly = localEvents.filter((event) => !remoteIds.has(event.id) && !deletedIds.has(event.id));
  localOnly.forEach((event) => merged.set(event.id, event));
  if (localOnly.length) {
    const { error: uploadError } = await supabase
      .from("calendar_events")
      .upsert(localOnly.map((event) => makeCloudEvent(userId, event)), { onConflict: "id" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
  }
  return [...merged.values()];
}

async function loadAndMigrateCloudFeeds(userId: string, signal: AbortSignal, includeLocal: boolean) {
  if (!supabase) return [];
  const localFeeds = includeLocal ? getStoredFeeds() : [];
  const pendingDeletes = includeLocal ? pendingFeedDeletes.get(userId) : new Set<string>();
  if (pendingDeletes.size > 0) {
    const { error: deleteError } = await supabase
      .from("calendar_feeds").delete().eq("user_id", userId).in("id", [...pendingDeletes]).abortSignal(signal);
    if (deleteError) throw deleteError;
    pendingDeletes.forEach((id) => pendingFeedDeletes.remove(userId, id));
  }
  const { data, error } = await supabase
    .from("calendar_feeds")
    .select("id, name, url, color")
    .order("created_at", { ascending: true })
    .abortSignal(signal);
  if (error) throw error;
  const remote = normalizeFeeds((data ?? []) as unknown as CloudFeedRow[]);
  const remoteIds = new Set(remote.map((feed) => feed.id));
  const localOnly = localFeeds.filter((feed) => !remoteIds.has(feed.id) && !pendingDeletes.has(feed.id));
  if (localOnly.length) {
    const { error: uploadError } = await supabase
      .from("calendar_feeds")
      .upsert(localOnly.map((feed) => ({ ...feed, user_id: userId })), { onConflict: "id" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
  }
  return [...remote, ...localOnly];
}

async function loadAndMigrateCloudTodos(userId: string, signal: AbortSignal, includeLocal: boolean) {
  if (!supabase) return [];
  const localTodos = includeLocal ? getStoredTodos() : [];
  const query = (columns: string) => supabase!
    .from("todos")
    .select(columns)
    .order("created_at", { ascending: true })
    .abortSignal(signal);
  let { data, error } = await query(TICKET_COLUMNS);
  cloudTicketsReady = !error;
  if (error && isMissingSchema(error) && error.code !== "42P01" && error.code !== "PGRST205") {
    // The table exists, but migration 008 is missing: fall back to the old columns.
    ({ data, error } = await query(TODO_COLUMNS));
  }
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

  const localById = new Map(localTodos.map((item) => [item.id, item]));
  for (const row of remoteRows) {
    if (row.deleted_at) continue;
    const item = fromCloudTodo(row, localById.get(row.id));
    if (item) merged.set(item.id, item);
  }
  const localOnlyTodos = localTodos.filter((item) => !remoteIds.has(item.id) && !deletedIds.has(item.id));
  localOnlyTodos.forEach((item) => merged.set(item.id, item));

  const uploadable = localOnlyTodos.filter(canStoreTodoInCloud);
  if (uploadable.length) {
    const { error: uploadError } = await supabase
      .from("todos")
      .upsert(uploadable.map((item) => makeCloudTodo(userId, item)), { onConflict: "id" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
  }
  return normalizeTodos([...merged.values()].sort((first, second) => first.createdAt.localeCompare(second.createdAt)));
}

/* ------------------------------------------------------------------ */
/* Incremental writes                                                  */
/* ------------------------------------------------------------------ */

type CloudClient = NonNullable<typeof supabase>;

/**
 * Appends a write to the shared queue. The write is skipped if the user signed
 * out (or todos are not set up, for todo writes) before it gets its turn.
 */
export function enqueueCloudWrite(
  options: { requiresTodos?: boolean; requiresV4?: boolean; before?: (userId: string) => void },
  write: (client: CloudClient, userId: string) => Promise<void>,
): Promise<void> {
  const client = supabase;
  const userId = activeCloudUserId;
  const canWrite = () => activeCloudUserId === userId
    && (!options.requiresTodos || cloudTodosReady)
    && (!options.requiresV4 || cloudV4Ready);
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
  if (!canStoreTodoInCloud(item)) return Promise.resolve();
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

export function syncCloudHabitDefinitions(definitions: HabitDefinition[]) {
  return enqueueCloudWrite({
    requiresV4: true,
    before: (userId) => pendingHabitDefinitions.add(userId, "all"),
  }, async (client, userId) => {
    const { error } = await client
      .from("habits")
      .upsert(definitions.map((habit) => makeCloudHabit(userId, habit)), { onConflict: "user_id,id" });
    if (error) throw error;
    pendingHabitDefinitions.remove(userId, "all");
  });
}

export function syncCloudEvent(event: CalendarEvent) {
  return enqueueCloudWrite({ requiresV4: true }, async (client, userId) => {
    const { error } = await client.from("calendar_events").upsert(makeCloudEvent(userId, event), { onConflict: "id" });
    if (error) throw error;
  });
}

export function removeCloudEvent(id: string) {
  return enqueueCloudWrite({
    requiresV4: true,
    before: (userId) => pendingEventDeletes.add(userId, id),
  }, async (client, userId) => {
    const { error } = await client.from("calendar_events").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
    if (error) throw error;
    pendingEventDeletes.remove(userId, id);
  });
}

export function syncCloudFeed(feed: CalendarFeed) {
  return enqueueCloudWrite({ requiresV4: true }, async (client, userId) => {
    const { error } = await client.from("calendar_feeds").upsert({ ...feed, user_id: userId }, { onConflict: "id" });
    if (error) throw error;
  });
}

export function removeCloudFeed(id: string) {
  return enqueueCloudWrite({
    requiresV4: true,
    before: (userId) => pendingFeedDeletes.add(userId, id),
  }, async (client, userId) => {
    const { error } = await client.from("calendar_feeds").delete().eq("id", id).eq("user_id", userId);
    if (error) throw error;
    pendingFeedDeletes.remove(userId, id);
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
  ticketsCloudReady: boolean;
  habitDefinitions: HabitDefinition[];
  events: CalendarEvent[];
  feeds: CalendarFeed[];
  v4Ready: boolean;
  sleepRatingReady: boolean;
};

export const emptyHistorySnapshot = JSON.stringify({
  habits: {}, trackers: {}, todos: [], todosCloudReady: false, ticketsCloudReady: false, habitDefinitions: [], events: [], feeds: [], v4Ready: false, sleepRatingReady: false,
} satisfies HistorySnapshot);

export function getHistorySnapshot() {
  const snapshot: HistorySnapshot = {
    habits: getStoredDays(),
    trackers: getStoredTrackerDays(),
    todos: getStoredTodos(),
    todosCloudReady: cloudTodosReady,
    ticketsCloudReady: cloudTicketsReady,
    habitDefinitions: getStoredHabitDefinitions(),
    events: getStoredEvents(),
    feeds: getStoredFeeds(),
    v4Ready: cloudV4Ready,
    sleepRatingReady: cloudV9Ready,
  };
  return JSON.stringify(snapshot);
}

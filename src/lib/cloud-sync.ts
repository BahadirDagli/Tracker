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
  saveEvents,
  saveFeeds,
  saveHabitDefinitions,
  saveTodos,
  storeDayHistories,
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
/** True once the days have been loaded from the cloud since sign-in. */
let cloudDaysReady = false;
let cloudTodosReady = false;
/** True once migration 008 (ticket fields: status, priority, labels …) is in the database. */
let cloudTicketsReady = false;
/** True once migration 004 (custom habits, mood/notes, appointments) is in the database. */
let cloudV4Ready = false;
/** True once migration 009 (sleep rating) is in the database. */
let cloudV9Ready = false;
let cloudWriteQueue: Promise<void> = Promise.resolve();

export function getActiveCloudUserId() {
  return activeCloudUserId;
}

export function setActiveCloudUserId(userId: string | null) {
  activeCloudUserId = userId;
}

export function isCloudHistoryReady() {
  return cloudDaysReady;
}

/** Sends debounced writes right away, then resolves once every queued cloud write has finished. */
export function waitForCloudWrites() {
  flushDebouncedDaySyncs();
  return cloudWriteQueue;
}

export function clearLocalCloudCopy(userId: string) {
  // Markers without their local values would overwrite the cloud with empty values.
  clearDayChanges(userId);
  cloudDaysReady = false;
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

/** Whole days marked by older app versions; converted to single changes on the next load. */
const legacyPendingDates = createPendingSet("daymark-pending-sync");
/** Changed values of a day that have not reached the cloud, see dayChangeKey(). */
const pendingDayChanges = createPendingSet("daymark-pending-day-changes");
const pendingTodos = createPendingSet("daymark-pending-todos");
const pendingTodoDeletes = createPendingSet("daymark-pending-todo-deletes");
const pendingEventDeletes = createPendingSet("daymark-pending-event-deletes");
const pendingFeeds = createPendingSet("daymark-pending-feeds");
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

/** The daily_entries columns a database has with or without migrations 004 and 009. */
function dayFields(v4: boolean, v9: boolean): readonly TrackerField[] {
  const missing: readonly string[] = [...(v4 ? [] : extendedFields), ...(v9 ? [] : sleepRatingFields)];
  return missing.length === 0 ? trackerFields : trackerFields.filter((field) => !missing.includes(field));
}

const cloudFields = () => dayFields(cloudV4Ready, cloudV9Ready);
const dayColumns = (fields: readonly TrackerField[]) => ["log_date", "completed_habits", ...fields].join(", ");

function toCloudMetric(field: TrackerField, value: string) {
  return (numericFields as readonly string[]).includes(field) ? toNullableNumber(value) : value.trim() || null;
}

function toCloudMetrics(values: TrackerValues): CloudMetrics {
  return Object.fromEntries(cloudFields().map((field) => [field, toCloudMetric(field, values[field])])) as CloudMetrics;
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

/* ------------------------------------------------------------------ */
/* Changes of a single day                                             */
/* ------------------------------------------------------------------ */

export type DayChanges = { fields?: readonly TrackerField[]; habits?: readonly string[] };

/** "2026-01-31|f|weight" for a value, "2026-01-31|h|<habit id>" for a check mark. */
const dayChangeKey = (dateKey: string, type: "f" | "h", name: string) => `${dateKey}|${type}|${name}`;

function markDayChanges(userId: string, dateKey: string, { fields = [], habits = [] }: DayChanges) {
  fields.forEach((field) => pendingDayChanges.add(userId, dayChangeKey(dateKey, "f", field)));
  habits.forEach((id) => pendingDayChanges.add(userId, dayChangeKey(dateKey, "h", id)));
}

/** Pending change keys grouped by day. */
function getDayChanges(userId: string) {
  const days = new Map<string, Set<string>>();
  for (const key of pendingDayChanges.get(userId)) {
    const dateKey = key.slice(0, 10);
    days.set(dateKey, (days.get(dateKey) ?? new Set()).add(key));
  }
  return days;
}

function clearDayChanges(userId: string) {
  pendingDayChanges.get(userId).forEach((key) => pendingDayChanges.remove(userId, key));
  legacyPendingDates.get(userId).forEach((key) => legacyPendingDates.remove(userId, key));
}

/** The local value behind a change key, in the form the database stores. */
function localChangeValue(key: string) {
  const dateKey = key.slice(0, 10);
  const name = key.slice(13);
  if (key[11] === "h") return (getStoredDays()[dateKey] ?? []).includes(name);
  return toCloudMetric(name as TrackerField, (getStoredTrackerDays()[dateKey] ?? emptyTrackerValues)[name as TrackerField] ?? "");
}

/** True if the database can store the change behind this key. */
function canStoreChange(key: string) {
  const name = key.slice(13);
  return key[11] === "h" ? cloudHabitIds([name]).length > 0 : (cloudFields() as readonly string[]).includes(name);
}

export function hasPendingDayChanges(userId: string) {
  return [...pendingDayChanges.get(userId)].some(canStoreChange);
}

/** A cloud day with the local values behind `keep` (and of columns the database lacks) on top. */
function mergeDay(row: CloudDailyEntry, keep: ReadonlySet<string>) {
  const dateKey = row.log_date;
  const localHabits = getStoredDays()[dateKey] ?? [];
  const localValues = getStoredTrackerDays()[dateKey] ?? emptyTrackerValues;
  const habits = new Set(normalizeHabits(row.completed_habits));
  for (const key of keep) {
    if (key[11] !== "h") continue;
    if (localChangeValue(key)) habits.add(key.slice(13));
    else habits.delete(key.slice(13));
  }
  // Custom habits cannot be stored before migration 004; keep their local check marks.
  if (!cloudV4Ready) localHabits.filter((id) => !legacyHabitIds.has(id)).forEach((id) => habits.add(id));
  const values = normalizeTrackerValues(row);
  for (const field of trackerFields) {
    if (keep.has(dayChangeKey(dateKey, "f", field)) || !cloudFields().includes(field)) values[field] = localValues[field];
  }
  return { habits: [...habits], values };
}

/** Sends the pending changes of one day and takes over what other devices changed on that day. */
async function uploadDayChanges(client: CloudClient, userId: string, dateKey: string, signal?: AbortSignal) {
  const keys = [...getDayChanges(userId).get(dateKey) ?? []].filter(canStoreChange);
  if (keys.length === 0) return;
  const sent = new Map(keys.map((key) => [key, localChangeValue(key)]));
  const row: Record<string, unknown> = { user_id: userId, log_date: dateKey };
  for (const [key, value] of sent) if (key[11] === "f") row[key.slice(13)] = value;

  const habitKeys = keys.filter((key) => key[11] === "h");
  if (habitKeys.length > 0) {
    // All check marks share one column, so apply ours to the current cloud state.
    const query = client.from("daily_entries").select("completed_habits").eq("user_id", userId).eq("log_date", dateKey);
    const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
    if (error) throw error;
    const habits = new Set(normalizeHabits((data as { completed_habits: unknown } | null)?.completed_habits));
    for (const key of habitKeys) {
      if (sent.get(key)) habits.add(key.slice(13));
      else habits.delete(key.slice(13));
    }
    row.completed_habits = [...habits];
  }

  const query = client.from("daily_entries").upsert(row, { onConflict: "user_id,log_date" }).select(dayColumns(cloudFields()));
  const { data, error } = await (signal ? query.abortSignal(signal) : query).single();
  if (error) throw error;
  clearSentChanges(userId, sent);
  if (activeCloudUserId !== userId) return;
  // Keep the sent values as typed, and newer ones that are still waiting.
  const merged = mergeDay(data as unknown as CloudDailyEntry, new Set([...keys, ...getDayChanges(userId).get(dateKey) ?? []]));
  storeDayHistories({ ...getStoredDays(), [dateKey]: merged.habits }, { ...getStoredTrackerDays(), [dateKey]: merged.values });
}

/** Removes markers, except for values that changed again during the upload. */
function clearSentChanges(userId: string, sent: ReadonlyMap<string, unknown>) {
  sent.forEach((value, key) => {
    if (localChangeValue(key) === value) pendingDayChanges.remove(userId, key);
  });
}

/* ------------------------------------------------------------------ */
/* Load and migration of local data                                    */
/* ------------------------------------------------------------------ */

/**
 * Loads days, todos, habits and calendars at the same time. Each part is shown
 * as soon as it arrives. Local data is read only after the response is there
 * and merged without waiting in between, so edits made meanwhile are kept.
 */
export async function loadCloudHistory(userId: string, signal: AbortSignal) {
  const client = supabase;
  if (!client) throw new Error("Supabase ist nicht konfiguriert.");
  const owner = readStorage(cloudUserStorageKey);
  if (owner && owner !== userId) {
    clearDayChanges(owner);
    clearLocalHistories();
    cloudDaysReady = false;
  }
  const [hasV4Tables] = await settleAll([
    Promise.all([loadCloudHabits(client, userId, signal), loadCloudEvents(client, userId, signal), loadCloudFeeds(client, userId, signal, !owner)])
      .then((ready) => ready.every(Boolean)),
    loadCloudDays(client, userId, signal, !owner).then(() => true),
    loadCloudTodos(client, userId, signal).then(() => true),
  ]);
  if (!hasV4Tables) cloudV4Ready = false;
  writeStorage(cloudUserStorageKey, userId);
}

/** Like Promise.all, but only fails after every promise has finished. */
export async function settleAll<T>(promises: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(promises);
  return results.map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

async function loadCloudDays(client: CloudClient, userId: string, signal: AbortSignal, firstMerge: boolean) {
  const query = (v4: boolean, v9: boolean) => client
    .from("daily_entries")
    .select(dayColumns(dayFields(v4, v9)))
    .order("log_date", { ascending: true })
    .abortSignal(signal);
  let [v4, v9] = [true, true];
  let { data, error } = await query(v4, v9);
  // An older database lacks columns: try again without them.
  if (isMissingSchema(error)) { v9 = false; ({ data, error } = await query(v4, v9)); }
  if (isMissingSchema(error)) { v4 = false; ({ data, error } = await query(v4, v9)); }
  if (error) throw error;
  cloudV4Ready = v4;
  cloudV9Ready = v9;

  const rows = (data ?? []) as unknown as CloudDailyEntry[];
  const remoteDates = new Set(rows.map((row) => row.log_date));
  const localHabits = getStoredDays();
  const localMetrics = getStoredTrackerDays();

  for (const dateKey of legacyPendingDates.get(userId)) {
    markDayChanges(userId, dateKey, {
      fields: trackerFields.filter((field) => localMetrics[dateKey]?.[field]),
      habits: localHabits[dateKey] ?? [],
    });
    legacyPendingDates.remove(userId, dateKey);
  }
  if (firstMerge) {
    // Values entered before the first sign-in fill gaps in the cloud.
    for (const row of rows) {
      const fields = cloudFields().filter((field) => (row[field] ?? null) === null && localMetrics[row.log_date]?.[field]);
      markDayChanges(userId, row.log_date, { fields });
    }
  }

  const changes = getDayChanges(userId);
  const habitDays = { ...localHabits };
  const trackerDays = { ...localMetrics };
  for (const row of rows) {
    const merged = mergeDay(row, changes.get(row.log_date) ?? new Set());
    habitDays[row.log_date] = merged.habits;
    trackerDays[row.log_date] = merged.values;
  }
  storeDayHistories(habitDays, trackerDays);
  cloudDaysReady = true;

  // Days that exist only on this device.
  const localOnly = [...new Set([...Object.keys(localHabits), ...Object.keys(localMetrics)])].filter((dateKey) => !remoteDates.has(dateKey));
  if (localOnly.length > 0) {
    const sent = new Map(localOnly.flatMap((dateKey) => [...changes.get(dateKey) ?? []].filter(canStoreChange)).map((key) => [key, localChangeValue(key)]));
    const { error: uploadError } = await client
      .from("daily_entries")
      .upsert(localOnly.map((dateKey) => makeCloudEntry(userId, dateKey)), { onConflict: "user_id,log_date" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
    clearSentChanges(userId, sent);
  }
  await settleAll([...changes.keys()].filter((dateKey) => remoteDates.has(dateKey)).map((dateKey) => uploadDayChanges(client, userId, dateKey, signal)));
}

/** Returns false if the table does not exist yet (migration 004). */
async function loadCloudHabits(client: CloudClient, userId: string, signal: AbortSignal) {
  const { data, error } = await client
    .from("habits")
    .select("id, name, detail, icon, weekly_target, sort_order, archived, start_date, updated_at")
    .order("sort_order", { ascending: true })
    .abortSignal(signal);
  if (isMissingSchema(error)) return false;
  if (error) throw error;
  const remote = fromCloudHabits((data ?? []) as unknown as CloudHabitRow[]);
  const localCustom = hasCustomHabitDefinitions();
  const localPending = localCustom && pendingHabitDefinitions.get(userId).has("all");
  if (remote.length > 0 && !localPending) {
    saveHabitDefinitions(remote);
    return true;
  }

  // First start in the cloud, or local edits that have not been uploaded: local wins per habit.
  const merged = new Map(remote.map((habit) => [habit.id, habit]));
  (localCustom ? getStoredHabitDefinitions() : defaultHabits).forEach((habit) => merged.set(habit.id, habit));
  const toUpload = [...merged.values()].sort((first, second) => first.sortOrder - second.sortOrder);
  saveHabitDefinitions(toUpload);
  await uploadHabitDefinitions(client, userId, signal);
  return true;
}

async function uploadHabitDefinitions(client: CloudClient, userId: string, signal?: AbortSignal) {
  const definitions = getStoredHabitDefinitions();
  const query = client
    .from("habits")
    .upsert(definitions.map((habit) => makeCloudHabit(userId, habit)), { onConflict: "user_id,id" });
  const { error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw error;
  if (JSON.stringify(getStoredHabitDefinitions()) === JSON.stringify(definitions)) pendingHabitDefinitions.remove(userId, "all");
}

async function loadCloudEvents(client: CloudClient, userId: string, signal: AbortSignal) {
  const { data, error } = await client
    .from("calendar_events")
    .select("id, title, event_date, start_time, end_time, location, created_at, deleted_at")
    .order("event_date", { ascending: true })
    .abortSignal(signal);
  if (isMissingSchema(error)) return false;
  if (error) throw error;

  const pendingDeletes = pendingEventDeletes.get(userId);
  const remoteRows = (data ?? []) as unknown as CloudEventRow[];
  const remoteIds = new Set(remoteRows.map((row) => row.id));
  const merged = new Map<string, CalendarEvent>();
  for (const row of remoteRows) {
    if (row.deleted_at || pendingDeletes.has(row.id)) continue;
    const event = fromCloudEvent(row);
    if (event) merged.set(event.id, event);
  }
  const localOnly = getStoredEvents().filter((event) => !remoteIds.has(event.id) && !pendingDeletes.has(event.id));
  localOnly.forEach((event) => merged.set(event.id, event));
  saveEvents([...merged.values()]);

  if (pendingDeletes.size > 0) {
    const { error: deleteError } = await client
      .from("calendar_events")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("id", [...pendingDeletes])
      .abortSignal(signal);
    if (deleteError) throw deleteError;
    pendingDeletes.forEach((id) => pendingEventDeletes.remove(userId, id));
  }
  if (localOnly.length) {
    const { error: uploadError } = await client
      .from("calendar_events")
      .upsert(localOnly.map((event) => makeCloudEvent(userId, event)), { onConflict: "id" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
  }
  return true;
}

async function loadCloudFeeds(client: CloudClient, userId: string, signal: AbortSignal, firstMerge: boolean) {
  const { data, error } = await client
    .from("calendar_feeds")
    .select("id, name, url, color")
    .order("created_at", { ascending: true })
    .abortSignal(signal);
  if (isMissingSchema(error)) return false;
  if (error) throw error;
  const pendingDeletes = pendingFeedDeletes.get(userId);
  const remote = normalizeFeeds((data ?? []) as unknown as CloudFeedRow[]).filter((feed) => !pendingDeletes.has(feed.id));
  const remoteIds = new Set(remote.map((feed) => feed.id));
  // Feeds are deleted for good, so a feed missing in the cloud is only new here if it is marked.
  const pending = pendingFeeds.get(userId);
  const localOnly = getStoredFeeds().filter((feed) => !remoteIds.has(feed.id) && !pendingDeletes.has(feed.id) && (firstMerge || pending.has(feed.id)));
  saveFeeds([...remote, ...localOnly]);

  if (pendingDeletes.size > 0) {
    const { error: deleteError } = await client
      .from("calendar_feeds").delete().eq("user_id", userId).in("id", [...pendingDeletes]).abortSignal(signal);
    if (deleteError) throw deleteError;
    pendingDeletes.forEach((id) => pendingFeedDeletes.remove(userId, id));
  }
  if (localOnly.length) {
    const { error: uploadError } = await client
      .from("calendar_feeds")
      .upsert(localOnly.map((feed) => ({ ...feed, user_id: userId })), { onConflict: "id" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
    localOnly.forEach((feed) => pendingFeeds.remove(userId, feed.id));
  }
  return true;
}

async function loadCloudTodos(client: CloudClient, userId: string, signal: AbortSignal) {
  const query = (columns: string) => client
    .from("todos")
    .select(columns)
    .order("created_at", { ascending: true })
    .abortSignal(signal);
  let { data, error } = await query(TICKET_COLUMNS);
  const ticketsReady = !error;
  if (error && isMissingSchema(error) && error.code !== "42P01" && error.code !== "PGRST205") {
    // The table exists, but migration 008 is missing: fall back to the old columns.
    ({ data, error } = await query(TODO_COLUMNS));
  }
  if (error) {
    // The todos table is optional; without it todos stay local.
    if (error.code === "42P01" || error.code === "PGRST205") {
      cloudTodosReady = false;
      return;
    }
    throw error;
  }
  cloudTicketsReady = ticketsReady;
  cloudTodosReady = true;

  const localTodos = getStoredTodos();
  const pendingDeletes = pendingTodoDeletes.get(userId);
  const pending = pendingTodos.get(userId);
  const merged = new Map<string, TodoItem>();
  const remoteRows = (data ?? []) as unknown as CloudTodoRow[];
  const remoteIds = new Set(remoteRows.map((row) => row.id));
  const deletedIds = new Set([...remoteRows.filter((row) => row.deleted_at).map((row) => row.id), ...pendingDeletes]);

  const localById = new Map(localTodos.map((item) => [item.id, item]));
  for (const row of remoteRows) {
    if (deletedIds.has(row.id)) continue;
    const item = fromCloudTodo(row, localById.get(row.id));
    if (item) merged.set(item.id, item);
  }
  const toUpload = localTodos.filter((item) => !deletedIds.has(item.id) && (pending.has(item.id) || !remoteIds.has(item.id)));
  toUpload.forEach((item) => merged.set(item.id, item));
  saveTodos([...merged.values()].sort((first, second) => first.createdAt.localeCompare(second.createdAt)));

  if (pendingDeletes.size > 0) {
    const { error: deleteError } = await client
      .from("todos")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("id", [...pendingDeletes])
      .abortSignal(signal);
    if (deleteError) throw deleteError;
    pendingDeletes.forEach((id) => pendingTodoDeletes.remove(userId, id));
  }
  await uploadTodos(client, userId, toUpload.map((item) => item.id), signal);
}

/** Uploads the stored version of these todos. */
async function uploadTodos(client: CloudClient, userId: string, ids: readonly string[], signal?: AbortSignal) {
  const find = (id: string) => getStoredTodos().find((item) => item.id === id);
  const items = ids.flatMap((id) => find(id) ?? []).filter(canStoreTodoInCloud);
  if (items.length === 0) return;
  const query = client.from("todos").upsert(items.map((item) => makeCloudTodo(userId, item)), { onConflict: "id" });
  const { error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw error;
  items.forEach((item) => {
    if (JSON.stringify(find(item.id)) === JSON.stringify(item)) pendingTodos.remove(userId, item.id);
  });
}

/* ------------------------------------------------------------------ */
/* Write queue                                                         */
/* ------------------------------------------------------------------ */

type CloudClient = NonNullable<typeof supabase>;

/** A write that hangs (e.g. after standby) must not block the queue forever. */
const WRITE_TIMEOUT_MS = 30_000;

function withTimeout(write: Promise<void>) {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Das Speichern hat zu lange gedauert.")), WRITE_TIMEOUT_MS);
  });
  return Promise.race([write, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Appends a write to the shared queue. `before` marks the change as pending
 * right away. The write itself is skipped if the user signed out or the data
 * is not `ready` when it gets its turn; the marker makes the next load retry it.
 */
export function enqueueCloudWrite(
  options: { ready?: () => boolean; before?: (userId: string) => void },
  write: (client: CloudClient, userId: string) => Promise<void>,
): Promise<void> {
  const client = supabase;
  const userId = activeCloudUserId;
  if (!client || !userId) return Promise.resolve();
  options.before?.(userId);
  cloudWriteQueue = cloudWriteQueue.catch(() => undefined).then(async () => {
    if (activeCloudUserId !== userId || (options.ready && !options.ready())) return;
    await withTimeout(write(client, userId));
  });
  return cloudWriteQueue;
}

/**
 * Runs a load in the write queue: it sees every earlier write, and writes made
 * while it runs wait for it, so neither can undo the other.
 */
export function enqueueCloudLoad(load: () => Promise<void>): Promise<void> {
  const run = cloudWriteQueue.catch(() => undefined).then(load);
  cloudWriteQueue = run.catch(() => undefined);
  return run;
}

/* ------------------------------------------------------------------ */
/* Incremental writes                                                  */
/* ------------------------------------------------------------------ */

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
  // Skip if another account signed in meanwhile; the pending markers set
  // below make the next load of the original account retry these changes.
  const write = activeCloudUserId === entry.userId ? syncCloudDay(dateKey) : Promise.resolve();
  write.then(
    () => entry.waiters.forEach(({ resolve }) => resolve()),
    (error: unknown) => entry.waiters.forEach(({ reject }) => reject(error)),
  );
}

/**
 * Like syncCloudDay, but waits until no further change to the same day has
 * happened for `delay` ms. The changes are marked as pending immediately, so a
 * reload before the upload still retries them.
 */
export function syncCloudDayDebounced(dateKey: string, changes: DayChanges, delay = TYPING_SYNC_DELAY_MS): Promise<void> {
  const userId = activeCloudUserId;
  if (!supabase || !userId) return Promise.resolve();
  markDayChanges(userId, dateKey, changes);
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

/** Uploads only the changed values of a day, so newer values from other devices stay. */
export function syncCloudDay(dateKey: string, changes: DayChanges = {}): Promise<void> {
  // An immediate write already contains the latest values of a debounced one.
  const debounced = debouncedDaySyncs.get(dateKey);
  if (debounced && debounced.userId === activeCloudUserId) {
    clearTimeout(debounced.timer);
    debouncedDaySyncs.delete(dateKey);
    const write = syncCloudDay(dateKey, changes);
    write.then(
      () => debounced.waiters.forEach(({ resolve }) => resolve()),
      (error: unknown) => debounced.waiters.forEach(({ reject }) => reject(error)),
    );
    return write;
  }
  return enqueueCloudWrite({
    before: (userId) => markDayChanges(userId, dateKey, changes),
  }, async (client, userId) => {
    if (!cloudDaysReady) throw new Error("Die Cloud-Daten sind noch nicht geladen.");
    await uploadDayChanges(client, userId, dateKey);
  });
}

const todosReady = () => cloudTodosReady;
const v4Ready = () => cloudV4Ready;

export function syncCloudTodo(item: TodoItem) {
  return enqueueCloudWrite({
    ready: todosReady,
    before: (userId) => pendingTodos.add(userId, item.id),
  }, (client, userId) => uploadTodos(client, userId, [item.id]));
}

export function removeCloudTodo(id: string) {
  return enqueueCloudWrite({
    ready: todosReady,
    before: (userId) => { pendingTodoDeletes.add(userId, id); pendingTodos.remove(userId, id); },
  }, async (client, userId) => {
    const { error } = await client.from("todos").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
    if (error) throw error;
    pendingTodoDeletes.remove(userId, id);
  });
}

/** Uploads the stored habit definitions. */
export function syncCloudHabitDefinitions() {
  return enqueueCloudWrite({
    ready: v4Ready,
    before: (userId) => pendingHabitDefinitions.add(userId, "all"),
  }, (client, userId) => uploadHabitDefinitions(client, userId));
}

export function syncCloudEvent(event: CalendarEvent) {
  return enqueueCloudWrite({ ready: v4Ready }, async (client, userId) => {
    // Deleted again before this write got its turn.
    if (pendingEventDeletes.get(userId).has(event.id)) return;
    const { error } = await client.from("calendar_events").upsert(makeCloudEvent(userId, event), { onConflict: "id" });
    if (error) throw error;
  });
}

export function removeCloudEvent(id: string) {
  return enqueueCloudWrite({
    ready: v4Ready,
    before: (userId) => pendingEventDeletes.add(userId, id),
  }, async (client, userId) => {
    const { error } = await client.from("calendar_events").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
    if (error) throw error;
    pendingEventDeletes.remove(userId, id);
  });
}

export function syncCloudFeed(feed: CalendarFeed) {
  return enqueueCloudWrite({
    ready: v4Ready,
    before: (userId) => pendingFeeds.add(userId, feed.id),
  }, async (client, userId) => {
    if (pendingFeedDeletes.get(userId).has(feed.id)) return;
    const { error } = await client.from("calendar_feeds").upsert({ ...feed, user_id: userId }, { onConflict: "id" });
    if (error) throw error;
    pendingFeeds.remove(userId, feed.id);
  });
}

export function removeCloudFeed(id: string) {
  return enqueueCloudWrite({
    ready: v4Ready,
    before: (userId) => { pendingFeedDeletes.add(userId, id); pendingFeeds.remove(userId, id); },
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

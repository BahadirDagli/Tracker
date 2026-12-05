"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import {
  BedDouble,
  ArrowRight,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Dumbbell,
  Footprints,
  ListTodo,
  Pill,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase, supabaseConfigured } from "@/lib/supabase";

const habits = [
  { name: "Sups", detail: "Supplements einnehmen", Icon: Pill },
  { name: "Sport", detail: "Bewegung für den Körper", Icon: Dumbbell },
  { name: "Walk", detail: "Eine Runde an der frischen Luft", Icon: Footprints },
  { name: "Stretch", detail: "Kurz dehnen und durchatmen", Icon: Sparkles },
  { name: "Bed", detail: "Rechtzeitig zur Ruhe kommen", Icon: BedDouble },
];

const storageKey = "daymark-habits";
const changeEvent = "daymark-habits-change";
const emptySnapshot = "[]";
const emptyHistorySnapshot = '{"habits":{},"trackers":{},"todos":[],"todosCloudReady":false}';
const habitNames = new Set(habits.map(({ name }) => name));
let memoryDays: Record<string, string[]> = {};
const todoStorageKey = "daymark-todos";
let memoryTodos: TodoItem[] = [];
let cloudTodosReady = false;
const trackerStorageKey = "daymark-trackers";
const cloudUserStorageKey = "daymark-cloud-user";
const pendingSyncStorageKey = "daymark-pending-sync";
const pendingTodoDeletesStorageKey = "daymark-pending-todo-deletes";
const emptyTrackerValues = {
  weight: "",
  sleep: "",
  kcal: "",
  protein: "",
  carbs: "",
  fat: "",
};
type TrackerValues = typeof emptyTrackerValues;
type TrackerField = keyof TrackerValues;
let memoryTrackerDays: Record<string, TrackerValues> = {};
let activeCloudUserId: string | null = null;
let cloudWriteQueue: Promise<void> = Promise.resolve();
const cloudChangeVersions: Record<string, number> = {};
const pendingSyncDates: Record<string, string[]> = {};
const pendingTodoDeletes: Record<string, string[]> = {};

type WeekDay = {
  key: string;
  weekday: string;
  dayNumber: number;
  isToday: boolean;
  completed: string[];
};

type TrackerWeekDay = {
  key: string;
  weekday: string;
  dayNumber: number;
  isToday: boolean;
  values: TrackerValues;
};

type MonthPoint = {
  key: string;
  day: number;
  label?: string;
  value: number | null;
};

type GraphRange = "week" | "month" | "quarter";
type SleepStageSample = { start: string; end: string; stage: "awake" | "rem" | "core" | "deep" | "asleep" };

type TodoScope = "day" | "week";
type TodoListView = TodoScope | "overdue";

type TodoItem = {
  id: string;
  title: string;
  scope: TodoScope;
  dateKey: string | null;
  weekStart: string | null;
  completed: boolean;
  createdAt: string;
};

function getDateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function getBerlinDateKey(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + offsetDays))
    .toISOString().slice(0, 10);
}

function getMonthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function getIsoWeekValue(dateKey: string) {
  const date = new Date(`${dateKey}T12:00:00`);
  const mondayOffset = (date.getDay() + 6) % 7;
  const thursday = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 3 - mondayOffset);
  const weekYear = thursday.getFullYear();
  const januaryFourth = new Date(weekYear, 0, 4);
  const firstMonday = new Date(weekYear, 0, januaryFourth.getDate() - ((januaryFourth.getDay() + 6) % 7));
  const weekNumber = 1 + Math.round((new Date(weekYear, thursday.getMonth(), thursday.getDate()).getTime() - firstMonday.getTime()) / 604_800_000);
  return `${weekYear}-W${String(weekNumber).padStart(2, "0")}`;
}

function getIsoWeekStart(weekValue: string) {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekValue);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (week < 1 || week > 53) return null;
  const januaryFourth = new Date(year, 0, 4);
  const start = new Date(year, 0, januaryFourth.getDate() - ((januaryFourth.getDay() + 6) % 7) + (week - 1) * 7);
  if (getIsoWeekValue(getDateKey(start)) !== weekValue) return null;
  return getDateKey(start);
}

function formatIsoWeek(weekStart: string) {
  const value = getIsoWeekValue(weekStart);
  const [, year, week] = /^(\d{4})-W(\d{2})$/.exec(value) ?? [];
  return `KW ${week ?? "—"} / ${year ?? "—"}`;
}

function normalizeTodos(value: unknown): TodoItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): TodoItem[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.title !== "string" || !item.title.trim()) return [];
    if (item.scope === "day" && typeof item.dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey)) {
      return [{ id: item.id, title: item.title.trim().slice(0, 160), scope: "day", dateKey: item.dateKey, weekStart: null, completed: item.completed === true, createdAt: typeof item.createdAt === "string" ? item.createdAt : "" }];
    }
    if (item.scope === "week" && typeof item.weekStart === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.weekStart)) {
      return [{ id: item.id, title: item.title.trim().slice(0, 160), scope: "week", dateKey: null, weekStart: item.weekStart, completed: item.completed === true, createdAt: typeof item.createdAt === "string" ? item.createdAt : "" }];
    }
    return [];
  });
}

function normalizeHabits(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(
    (name): name is string => typeof name === "string" && habitNames.has(name),
  ))];
}

function normalizeHistory(value: unknown): Record<string, string[]> {
  if (typeof value !== "object" || value === null) return {};

  if (
    "days" in value &&
    typeof value.days === "object" &&
    value.days !== null
  ) {
    return Object.fromEntries(
      Object.entries(value.days).flatMap(([key, completed]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(key) && Array.isArray(completed)
          ? [[key, normalizeHabits(completed)]]
          : [],
      ),
    );
  }

  // Sprint 2 stored only today's habits. Keep that record during the upgrade.
  if (
    "date" in value &&
    typeof value.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
    "completed" in value
  ) {
    return { [value.date]: normalizeHabits(value.completed) };
  }

  return {};
}

function getStoredDays() {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return memoryDays;
    memoryDays = normalizeHistory(JSON.parse(saved) as unknown);
    return memoryDays;
  } catch {
    return memoryDays;
  }
}

function getStoredTodos() {
  try {
    const saved = localStorage.getItem(todoStorageKey);
    if (!saved) return memoryTodos;
    memoryTodos = normalizeTodos(JSON.parse(saved) as unknown);
    return memoryTodos;
  } catch {
    return memoryTodos;
  }
}

function getHistorySnapshot() {
  return JSON.stringify({ habits: getStoredDays(), trackers: getStoredTrackerDays(), todos: getStoredTodos(), todosCloudReady: cloudTodosReady });
}

function getWeekSnapshot() {
  const today = new Date();
  const todayKey = getDateKey(today);
  const storedDays = getStoredDays();
  const week: WeekDay[] = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    const key = getDateKey(date);

    return {
      key,
      weekday: new Intl.DateTimeFormat("de-DE", { weekday: "short" })
        .format(date)
        .replace(".", "")
        .slice(0, 2),
      dayNumber: date.getDate(),
      isToday: key === todayKey,
      completed: storedDays[key] ?? [],
    };
  });

  return JSON.stringify(week);
}

function saveCompleted(dateKey: string, completed: string[]) {
  memoryDays = { ...getStoredDays(), [dateKey]: completed };
  try {
    localStorage.setItem(storageKey, JSON.stringify({ days: memoryDays }));
  } catch {
    // Das Dashboard bleibt auch nutzbar, wenn der Browser Speicher blockiert.
  }
  window.dispatchEvent(new Event(changeEvent));
  return syncCloudDay(dateKey);
}

function saveTodos(items: TodoItem[]) {
  memoryTodos = normalizeTodos(items);
  try {
    localStorage.setItem(todoStorageKey, JSON.stringify(memoryTodos));
  } catch {
    // Aufgaben bleiben in dieser Sitzung nutzbar, falls lokaler Speicher blockiert ist.
  }
  window.dispatchEvent(new Event(changeEvent));
  return Promise.resolve();
}

function subscribeToCompleted(callback: () => void) {
  window.addEventListener(changeEvent, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(changeEvent, callback);
    window.removeEventListener("storage", callback);
  };
}

function normalizeTrackerValues(value: unknown): TrackerValues {
  if (typeof value !== "object" || value === null) return { ...emptyTrackerValues };
  return Object.fromEntries(
    Object.keys(emptyTrackerValues).map((key) => {
      const candidate = (value as Record<string, unknown>)[key];
      return [key, typeof candidate === "string" || typeof candidate === "number" ? String(candidate) : ""];
    }),
  ) as TrackerValues;
}

function normalizeTrackerHistory(value: unknown): Record<string, TrackerValues> {
  if (typeof value !== "object" || value === null) return {};

  if (
    "days" in value &&
    typeof value.days === "object" &&
    value.days !== null
  ) {
    return Object.fromEntries(
      Object.entries(value.days).flatMap(([key, values]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(key)
          ? [[key, normalizeTrackerValues(values)]]
          : [],
      ),
    );
  }

  // Keep today's entries from the previous single-day format.
  if (
    "date" in value &&
    typeof value.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
    "values" in value
  ) {
    return { [value.date]: normalizeTrackerValues(value.values) };
  }

  return {};
}

function getStoredTrackerDays() {
  try {
    const saved = localStorage.getItem(trackerStorageKey);
    if (!saved) return memoryTrackerDays;
    memoryTrackerDays = normalizeTrackerHistory(JSON.parse(saved) as unknown);
    return memoryTrackerDays;
  } catch {
    return memoryTrackerDays;
  }
}

type CloudDailyEntry = {
  log_date: string;
  completed_habits: string[] | null;
  weight: number | null;
  sleep: number | null;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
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

function toNullableNumber(value: string) {
  if (value.trim() === "") return null;
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function makeCloudEntry(userId: string, dateKey: string) {
  const metrics = getStoredTrackerDays()[dateKey] ?? emptyTrackerValues;
  return {
    user_id: userId,
    log_date: dateKey,
    completed_habits: getStoredDays()[dateKey] ?? [],
    weight: toNullableNumber(metrics.weight),
    sleep: toNullableNumber(metrics.sleep),
    kcal: toNullableNumber(metrics.kcal),
    protein: toNullableNumber(metrics.protein),
    carbs: toNullableNumber(metrics.carbs),
    fat: toNullableNumber(metrics.fat),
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

function storeLocalHistories(
  habitDays: Record<string, string[]>,
  trackerDays: Record<string, TrackerValues>,
  todos: TodoItem[],
  userId: string,
) {
  memoryDays = habitDays;
  memoryTrackerDays = trackerDays;
  memoryTodos = todos;
  try {
    localStorage.setItem(storageKey, JSON.stringify({ days: habitDays }));
    localStorage.setItem(trackerStorageKey, JSON.stringify({ days: trackerDays }));
    localStorage.setItem(todoStorageKey, JSON.stringify(todos));
    localStorage.setItem(cloudUserStorageKey, userId);
  } catch {
    // Die Cloud-Daten bleiben auch nutzbar, wenn der Browser Speicher blockiert.
  }
  window.dispatchEvent(new Event(changeEvent));
}

function clearLocalHistories() {
  memoryDays = {};
  memoryTrackerDays = {};
  memoryTodos = [];
  cloudTodosReady = false;
  try {
    localStorage.removeItem(storageKey);
    localStorage.removeItem(trackerStorageKey);
    localStorage.removeItem(todoStorageKey);
  } catch {
    // Die Cloud-Kopie bleibt bestehen, wenn lokaler Speicher nicht verfügbar ist.
  }
  window.dispatchEvent(new Event(changeEvent));
}

async function loadAndMigrateCloudHistory(userId: string, signal: AbortSignal) {
  if (!supabase) throw new Error("Supabase ist nicht konfiguriert.");
  cloudTodosReady = false;

  const { data, error } = await supabase
    .from("daily_entries")
    .select("log_date, completed_habits, weight, sleep, kcal, protein, carbs, fat")
    .order("log_date", { ascending: true })
    .abortSignal(signal);
  if (error) throw error;

  const remoteRows = (data ?? []) as unknown as CloudDailyEntry[];
  const remoteDates = new Set(remoteRows.map((row) => row.log_date));
  const localBelongsToUser = localCacheBelongsToUser(userId);
  const localHabits = localBelongsToUser ? getStoredDays() : {};
  const localMetrics = localBelongsToUser ? getStoredTrackerDays() : {};
  const localDates = new Set([...Object.keys(localHabits), ...Object.keys(localMetrics)]);
  const pendingDates = localBelongsToUser ? getPendingSyncDates(userId) : new Set<string>();
  const localOnlyRows = [...localDates]
    .filter((dateKey) => !remoteDates.has(dateKey) || pendingDates.has(dateKey))
    .map((dateKey) => makeCloudEntry(userId, dateKey));

    const localValuesForRemoteDays = remoteRows.map((row) => {
      const localValues = localMetrics[row.log_date];
      if (!localValues || pendingDates.has(row.log_date)) return { ...row, user_id: userId };
      return {
        ...row,
        user_id: userId,
        weight: row.weight ?? toNullableNumber(localValues.weight),
        sleep: row.sleep ?? toNullableNumber(localValues.sleep),
        kcal: row.kcal ?? toNullableNumber(localValues.kcal),
        protein: row.protein ?? toNullableNumber(localValues.protein),
        carbs: row.carbs ?? toNullableNumber(localValues.carbs),
        fat: row.fat ?? toNullableNumber(localValues.fat),
      };
    });
    const localRowDates = new Set(localOnlyRows.map((row) => row.log_date));
    const missingMetricRows = localValuesForRemoteDays.filter((row, index) => {
      if (localRowDates.has(row.log_date)) return false;
      const original = remoteRows[index];
      return row.weight !== original.weight || row.sleep !== original.sleep ||
        row.kcal !== original.kcal || row.protein !== original.protein ||
        row.carbs !== original.carbs || row.fat !== original.fat;
    });
    const rowsToUpload = [...localOnlyRows, ...missingMetricRows];

    if (rowsToUpload.length > 0) {
    const { error: uploadError } = await supabase
      .from("daily_entries")
        .upsert(rowsToUpload, { onConflict: "user_id,log_date" })
        .abortSignal(signal);
    if (uploadError) throw uploadError;
    localOnlyRows.forEach((row) => clearPendingSyncDate(userId, row.log_date));
  }

  const mergedRows = [
      ...localValuesForRemoteDays.filter((row) => !localRowDates.has(row.log_date)),
    ...localOnlyRows,
  ];
  const mergedHabits: Record<string, string[]> = {};
  const mergedMetrics: Record<string, TrackerValues> = {};

  for (const row of mergedRows) {
    mergedHabits[row.log_date] = normalizeHabits(row.completed_habits);
    mergedMetrics[row.log_date] = normalizeTrackerValues({
      weight: row.weight,
      sleep: row.sleep,
      kcal: row.kcal,
      protein: row.protein,
      carbs: row.carbs,
      fat: row.fat,
    });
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
    if (error.code === "42P01" || error.code === "PGRST205") {
      cloudTodosReady = false;
      return localTodos;
    }
    throw error;
  }

  cloudTodosReady = true;
  const pendingDeletes = includeLocal ? getPendingTodoDeletes(userId) : new Set<string>();
  if (pendingDeletes.size > 0) {
    const { error: deleteError } = await supabase
      .from("todos")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("id", [...pendingDeletes])
      .abortSignal(signal);
    if (deleteError) throw deleteError;
    pendingDeletes.forEach((id) => clearPendingTodoDelete(userId, id));
  }

  const merged = new Map<string, TodoItem>();
  const remoteRows = (data ?? []) as unknown as CloudTodoRow[];
  const remoteIds = new Set(remoteRows.map((row) => row.id));
  const deletedIds = new Set(remoteRows.filter((row) => row.deleted_at).map((row) => row.id));
  pendingDeletes.forEach((id) => deletedIds.add(id));

  for (const row of remoteRows) {
    if (row.deleted_at) continue;
    const item = normalizeTodos([{
      id: row.id,
      title: row.title,
      scope: row.scope,
      dateKey: row.due_date,
      weekStart: row.week_start,
      completed: row.is_completed,
      createdAt: row.created_at,
    }])[0];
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

function localCacheBelongsToUser(userId: string) {
  try {
    const cachedUserId = localStorage.getItem(cloudUserStorageKey);
    return !cachedUserId || cachedUserId === userId;
  } catch {
    return true;
  }
}

function getPendingSyncDates(userId: string) {
  try {
    const saved = localStorage.getItem(`${pendingSyncStorageKey}:${userId}`);
    const parsed: unknown = saved ? JSON.parse(saved) : pendingSyncDates[userId] ?? [];
    const dates = Array.isArray(parsed) ? parsed.filter((date): date is string => typeof date === "string") : [];
    pendingSyncDates[userId] = dates;
    return new Set(dates);
  } catch {
    return new Set(pendingSyncDates[userId] ?? []);
  }
}

function markPendingSyncDate(userId: string, dateKey: string) {
  const dates = getPendingSyncDates(userId);
  dates.add(dateKey);
  pendingSyncDates[userId] = [...dates];
  try {
    localStorage.setItem(`${pendingSyncStorageKey}:${userId}`, JSON.stringify(pendingSyncDates[userId]));
  } catch {
    // Keep the pending marker in memory if browser storage is unavailable.
  }
}

function clearPendingSyncDate(userId: string, dateKey: string) {
  pendingSyncDates[userId] = [...getPendingSyncDates(userId)].filter((date) => date !== dateKey);
  try {
    localStorage.setItem(`${pendingSyncStorageKey}:${userId}`, JSON.stringify(pendingSyncDates[userId]));
  } catch {
    // The next successful cloud load can reconcile the local copy.
  }
}

function getPendingTodoDeletes(userId: string) {
  try {
    const saved = localStorage.getItem(`${pendingTodoDeletesStorageKey}:${userId}`);
    const parsed: unknown = saved ? JSON.parse(saved) : pendingTodoDeletes[userId] ?? [];
    const ids = Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
    pendingTodoDeletes[userId] = ids;
    return new Set(ids);
  } catch {
    return new Set(pendingTodoDeletes[userId] ?? []);
  }
}

function markPendingTodoDelete(userId: string, id: string) {
  const ids = getPendingTodoDeletes(userId);
  ids.add(id);
  pendingTodoDeletes[userId] = [...ids];
  try {
    localStorage.setItem(`${pendingTodoDeletesStorageKey}:${userId}`, JSON.stringify(pendingTodoDeletes[userId]));
  } catch {
    // Keep the delete queued in memory if browser storage is unavailable.
  }
}

function clearPendingTodoDelete(userId: string, id: string) {
  pendingTodoDeletes[userId] = [...getPendingTodoDeletes(userId)].filter((pendingId) => pendingId !== id);
  try {
    localStorage.setItem(`${pendingTodoDeletesStorageKey}:${userId}`, JSON.stringify(pendingTodoDeletes[userId]));
  } catch {
    // The next successful cloud load can retry the delete.
  }
}

function syncCloudDay(dateKey: string): Promise<void> {
  const client = supabase;
  const userId = activeCloudUserId;
  if (!client || !userId) return Promise.resolve();
  markPendingSyncDate(userId, dateKey);
  const versionKey = `${userId}:${dateKey}`;
  const changeVersion = (cloudChangeVersions[versionKey] ?? 0) + 1;
  cloudChangeVersions[versionKey] = changeVersion;

  cloudWriteQueue = cloudWriteQueue.catch(() => undefined).then(async () => {
    if (activeCloudUserId !== userId) return;
    const { error } = await client
      .from("daily_entries")
      .upsert(makeCloudEntry(userId, dateKey), { onConflict: "user_id,log_date" });
    if (error) throw error;
    if (cloudChangeVersions[versionKey] === changeVersion) {
      clearPendingSyncDate(userId, dateKey);
    }
  });
  return cloudWriteQueue;
}

function syncCloudTodo(item: TodoItem): Promise<void> {
  const client = supabase;
  const userId = activeCloudUserId;
  if (!client || !userId || !cloudTodosReady) return Promise.resolve();
  cloudWriteQueue = cloudWriteQueue.catch(() => undefined).then(async () => {
    if (activeCloudUserId !== userId || !cloudTodosReady) return;
    const { error } = await client.from("todos").upsert(makeCloudTodo(userId, item), { onConflict: "id" });
    if (error) throw error;
  });
  return cloudWriteQueue;
}

function removeCloudTodo(id: string): Promise<void> {
  const client = supabase;
  const userId = activeCloudUserId;
  if (!client || !userId || !cloudTodosReady) return Promise.resolve();
  markPendingTodoDelete(userId, id);
  cloudWriteQueue = cloudWriteQueue.catch(() => undefined).then(async () => {
    if (activeCloudUserId !== userId || !cloudTodosReady) return;
    const { error } = await client.from("todos").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
    if (error) throw error;
    clearPendingTodoDelete(userId, id);
  });
  return cloudWriteQueue;
}

function getTrackerWeekSnapshot() {
  const today = new Date();
  const todayKey = getDateKey(today);
  const storedDays = getStoredTrackerDays();
  const week: TrackerWeekDay[] = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    const key = getDateKey(date);

    return {
      key,
      weekday: new Intl.DateTimeFormat("de-DE", { weekday: "short" })
        .format(date)
        .replace(".", "")
        .slice(0, 2),
      dayNumber: date.getDate(),
      isToday: key === todayKey,
      values: storedDays[key] ?? { ...emptyTrackerValues },
    };
  });

  return JSON.stringify(week);
}

function getTrendHeight(values: string[], index: number) {
  const numericValues = values.map((value) => value.trim() === "" ? null : Number(value));
  const current = numericValues[index];
  const filled = numericValues.filter((value): value is number => value !== null && Number.isFinite(value));
  if (current === null || current === undefined || !Number.isFinite(current) || filled.length === 0) return 0;

  const min = Math.min(...filled);
  const max = Math.max(...filled);
  return max === min ? 68 : 24 + ((current - min) / (max - min)) * 68;
}

function saveTrackerValue(dateKey: string, field: TrackerField, value: string) {
  const currentValues = getStoredTrackerDays()[dateKey] ?? { ...emptyTrackerValues };
  memoryTrackerDays = {
    ...getStoredTrackerDays(),
    [dateKey]: { ...currentValues, [field]: value },
  };
  try {
    localStorage.setItem(trackerStorageKey, JSON.stringify({ days: memoryTrackerDays }));
  } catch {
    // Die Eingaben bleiben auch nutzbar, wenn der Browser Speicher blockiert.
  }
  window.dispatchEvent(new Event(changeEvent));
  return syncCloudDay(dateKey);
}

function saveTrackerValues(dateKey: string, imported: Pick<TrackerValues, "kcal" | "protein" | "carbs" | "fat">) {
  const currentValues = getStoredTrackerDays()[dateKey] ?? { ...emptyTrackerValues };
  memoryTrackerDays = {
    ...getStoredTrackerDays(),
    [dateKey]: { ...currentValues, ...imported },
  };
  try {
    localStorage.setItem(trackerStorageKey, JSON.stringify({ days: memoryTrackerDays }));
  } catch {
    // Keep imported values in memory if browser storage is unavailable.
  }
  window.dispatchEvent(new Event(changeEvent));
  return syncCloudDay(dateKey);
}

function MetricTrendCard({
  field,
  label,
  unit,
  week,
}: {
  field: TrackerField;
  label: string;
  unit: string;
  week: TrackerWeekDay[];
}) {
  const values = week.map((day) => day.values[field]);
  const todayValue = week.find((day) => day.isToday)?.values[field] ?? "";

  return (
    <article className="rounded-2xl border border-line bg-white p-4">
      <div className="mb-4 flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{label}</h3>
        <p className="text-right text-sm font-semibold tabular-nums text-forest">
          {todayValue || "—"}<span className="ml-1 text-[10px] font-medium text-muted">{unit}</span>
        </p>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {week.map((day, index) => {
          const value = values[index];
          const height = getTrendHeight(values, index);
          return (
            <div key={day.key} className="flex min-w-0 flex-col items-center gap-2">
              <div className="flex h-12 w-full items-end" title={`${day.weekday} ${day.dayNumber}: ${value || "keine Angabe"} ${unit}`}>
                <span
                  aria-hidden="true"
                  className={`w-full rounded-t-md ${value ? "bg-forest/75" : "bg-mist"}`}
                  style={{ height: value ? `${height}%` : "3px" }}
                />
              </div>
              <span className={`text-[9px] ${day.isToday ? "font-semibold text-forest" : "text-muted"}`}>{day.weekday}</span>
            </div>
          );
        })}
      </div>
    </article>
  );
}

function MacroTrendCard({ week }: { week: TrackerWeekDay[] }) {
  const fields = [
    ["protein", "Protein"],
    ["carbs", "Kohlenhydrate"],
    ["fat", "Fett"],
  ] as const;

  return (
    <article className="col-span-2 rounded-2xl border border-line bg-white p-4 lg:col-span-3">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink">Makros</h3>
        <span className="text-[10px] text-muted">Gramm pro Tag</span>
      </div>
      <div className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] gap-x-1.5 gap-y-3 sm:gap-x-2">
        <span aria-hidden="true" />
        {week.map((day) => (
          <span key={day.key} className={`text-center text-[9px] ${day.isToday ? "font-semibold text-forest" : "text-muted"}`}>{day.weekday}</span>
        ))}
        {fields.map(([field, label]) => {
          const values = week.map((day) => day.values[field]);
          return (
            <div key={field} className="contents">
              <span className="flex items-center truncate text-[10px] text-muted sm:text-xs">{label}</span>
              {week.map((day, index) => {
                const value = values[index];
                const height = getTrendHeight(values, index);
                return (
                  <span key={day.key} className="flex min-w-0 flex-col items-center justify-end gap-1" title={`${label} · ${day.weekday} ${day.dayNumber}: ${value || "keine Angabe"} g`}>
                    <span className="max-w-full truncate text-[8px] tabular-nums text-muted">{value || "—"}</span>
                    <span className="flex h-5 w-full items-end">
                      <span aria-hidden="true" className={`w-full rounded-t-sm ${value ? "bg-forest/75" : "bg-mist"}`} style={{ height: value ? `${height}%` : "2px" }} />
                    </span>
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>
    </article>
  );
}

function TodoListCard({
  todos,
  selectedDayKey,
  onSelectDay,
  onAdd,
  onToggle,
  onDelete,
  onReschedule,
  cloudReady,
  cloudConfigured,
  signedIn,
  todayKey,
  currentWeekStart,
}: {
  todos: TodoItem[];
  selectedDayKey: string;
  onSelectDay: (key: string) => void;
  onAdd: (item: TodoItem) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onReschedule: (item: TodoItem) => void;
  cloudReady: boolean;
  cloudConfigured: boolean;
  signedIn: boolean;
  todayKey: string;
  currentWeekStart: string;
}) {
  const [scope, setScope] = useState<TodoListView>("day");
  const [title, setTitle] = useState("");
  const [weekSelection, setWeekSelection] = useState<{ dateKey: string; value: string } | null>(null);
  const weekValue = selectedDayKey
    ? weekSelection?.dateKey === selectedDayKey ? weekSelection.value : getIsoWeekValue(selectedDayKey)
    : "";

  const weekStart = getIsoWeekStart(weekValue);
  const overdueTodos = todos.filter((item) => !item.completed && (
    (item.scope === "day" && item.dateKey !== null && item.dateKey < todayKey) ||
    (item.scope === "week" && item.weekStart !== null && item.weekStart < currentWeekStart)
  ));
  const visibleTodos = (scope === "overdue"
    ? overdueTodos
    : todos.filter((item) => scope === "day" ? item.scope === "day" && item.dateKey === selectedDayKey : item.scope === "week" && item.weekStart === weekStart))
    .sort((first, second) => Number(first.completed) - Number(second.completed) || first.createdAt.localeCompare(second.createdAt));
  const openCount = visibleTodos.filter((item) => !item.completed).length;
  const scopeLabel = scope === "overdue"
    ? "Offene Aufgaben mit vergangenem Termin"
    : scope === "day" && selectedDayKey
    ? new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "long", year: "numeric" }).format(new Date(`${selectedDayKey}T12:00:00`))
    : scope === "week" && weekStart ? formatIsoWeek(weekStart) : "Datum auswählen";

  function submitTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || trimmedTitle.length > 160) return;
    if (scope === "overdue") return;
    if (scope === "day" && !/^\d{4}-\d{2}-\d{2}$/.test(selectedDayKey)) return;
    if (scope === "week" && !weekStart) return;
    onAdd({
      id: crypto.randomUUID(),
      title: trimmedTitle,
      scope,
      dateKey: scope === "day" ? selectedDayKey : null,
      weekStart: scope === "week" ? weekStart : null,
      completed: false,
      createdAt: new Date().toISOString(),
    });
    setTitle("");
  }

  const storageLabel = cloudReady
    ? "Geräteübergreifend synchronisiert"
    : signedIn
      ? "Lokal gespeichert · Cloud-Setup fehlt"
      : cloudConfigured
        ? "Lokal gespeichert · Anmeldung zum Synchronisieren"
        : "Lokal auf diesem Gerät gespeichert";

  return (
    <article className="rounded-[1.5rem] border border-line bg-white p-4 sm:p-5 xl:col-span-3">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-forest"><ListTodo size={17} /><h3 className="text-sm font-semibold text-ink">Aufgabenliste</h3></div>
          <p className="mt-1 text-[10px] text-muted sm:text-xs">Plane Aufgaben für einen Tag oder eine ganze Woche.</p>
        </div>
        <span className="rounded-full bg-sage px-2.5 py-1 text-[10px] font-semibold text-forest">{openCount} offen</span>
      </div>

      <div role="tablist" aria-label="Aufgaben-Zeitraum" className="mb-3 inline-flex rounded-full border border-line bg-mist/60 p-1">
        <button type="button" role="tab" aria-selected={scope === "day"} onClick={() => setScope("day")} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${scope === "day" ? "bg-forest text-white" : "text-muted hover:text-ink"}`}><CalendarDays size={14} />Tag</button>
        <button type="button" role="tab" aria-selected={scope === "week"} onClick={() => setScope("week")} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${scope === "week" ? "bg-forest text-white" : "text-muted hover:text-ink"}`}><CalendarRange size={14} />Woche</button>
        <button type="button" role="tab" aria-selected={scope === "overdue"} onClick={() => setScope("overdue")} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${scope === "overdue" ? "bg-forest text-white" : "text-muted hover:text-ink"}`}><Clock3 size={14} />Überfällig{overdueTodos.length > 0 && <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[9px] ${scope === "overdue" ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800"}`}>{overdueTodos.length}</span>}</button>
      </div>

      {scope !== "overdue" && (
        <form onSubmit={submitTodo} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <label className="sr-only" htmlFor="todo-title">Neue Aufgabe</label>
          <input id="todo-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Was möchtest du erledigen?" className="h-11 min-w-0 rounded-xl border border-line bg-white px-3 text-sm text-ink outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest" />
          <div className="flex min-w-0 gap-2">
            {scope === "day" ? (
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-white px-3 text-xs text-muted sm:max-w-48">
                <CalendarDays size={15} className="shrink-0" />
                <span className="sr-only">Aufgabentag</span>
                <input type="date" required value={selectedDayKey} onChange={(event) => { if (event.target.value) onSelectDay(event.target.value); }} className="h-11 min-w-0 w-full bg-transparent text-xs text-ink outline-none" />
              </label>
            ) : (
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-white px-3 text-xs text-muted sm:max-w-48">
                <CalendarRange size={15} className="shrink-0" />
                <span className="sr-only">Kalenderwoche für Aufgabe</span>
                <input type="week" required value={weekValue} onChange={(event) => setWeekSelection({ dateKey: selectedDayKey, value: event.target.value })} className="h-11 min-w-0 w-full bg-transparent text-xs text-ink outline-none" />
              </label>
            )}
            <Button type="submit" disabled={!title.trim() || (scope === "week" && !weekStart)} className="h-11 shrink-0 gap-2 rounded-xl px-4"><Plus size={16} /><span>Hinzufügen</span></Button>
          </div>
        </form>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <p className="text-xs font-semibold text-ink">{scope === "overdue" ? "Überfällige Aufgaben" : `${scope === "day" ? "Tag" : "Woche"} · ${scopeLabel}`}</p>
        <p className="text-[10px] text-muted">{storageLabel}</p>
      </div>
      {visibleTodos.length ? (
        <ul className="mt-2 divide-y divide-line">
          {visibleTodos.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-2.5">
              <button type="button" aria-label={item.completed ? `Als offen markieren: ${item.title}` : `Als erledigt markieren: ${item.title}`} aria-pressed={item.completed} onClick={() => onToggle(item.id)} className={`grid size-6 shrink-0 place-items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${item.completed ? "border-forest bg-forest text-white" : "border-[#c9cec4] bg-white text-transparent hover:border-forest"}`}><Check size={14} strokeWidth={2.5} /></button>
              <div className="min-w-0 flex-1">
                <p className={`break-words text-sm ${item.completed ? "text-muted line-through" : "text-ink"}`}>{item.title}</p>
                {scope === "overdue" && <p className="mt-0.5 text-[10px] text-muted">{item.scope === "day" && item.dateKey ? `War geplant für ${new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${item.dateKey}T12:00:00`))}` : item.weekStart ? `War geplant für ${formatIsoWeek(item.weekStart)}` : "Alter Termin"}</p>}
              </div>
              {scope === "overdue" && <button type="button" onClick={() => { onReschedule(item); setScope(item.scope); if (item.scope === "day") onSelectDay(todayKey); else setWeekSelection({ dateKey: selectedDayKey, value: getIsoWeekValue(todayKey) }); }} aria-label={`${item.scope === "day" ? "Auf heute" : "In diese Woche"} verschieben: ${item.title}`} className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-sage/60 px-2 text-[10px] font-medium text-forest transition-colors hover:bg-sage focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"><ArrowRight size={14} /><span>{item.scope === "day" ? "Heute" : "Diese Woche"}</span></button>}
              <button type="button" aria-label={`Aufgabe löschen: ${item.title}`} onClick={() => onDelete(item.id)} className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="grid min-h-24 place-items-center px-4 text-center text-sm text-muted">{scope === "overdue" ? "Keine überfälligen Aufgaben. Offene Aufgaben aus vergangenen Tagen und Wochen erscheinen hier automatisch." : `Noch keine Aufgaben für ${scope === "day" ? "diesen Tag" : "diese Woche"}. Füge oben die erste hinzu.`}</p>
      )}
    </article>
  );
}

function MonthMetricChart({
  title,
  unit,
  points,
  color,
  rangeLabel,
}: {
  title: string;
  unit: string;
  points: MonthPoint[];
  color: string;
  rangeLabel: string;
}) {
  const chartLeft = 78;
  const chartRight = 650;
  const chartTop = 24;
  const chartBottom = 142;
  const validPoints = points.filter((point): point is MonthPoint & { value: number } => point.value !== null);
  const xLabelIndexes = new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]);
  const values = validPoints.map((point) => point.value);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const spread = max - min || Math.max(Math.abs(max) * 0.08, 1);
  const low = min - spread * 0.15;
  const high = max + spread * 0.15;
  const xAt = (index: number) => chartLeft + (points.length <= 1 ? 0 : index * (chartRight - chartLeft) / (points.length - 1));
  const yAt = (value: number) => chartBottom - ((value - low) / (high - low)) * (chartBottom - chartTop);
  const path = points.flatMap((point, index) => point.value === null
    ? []
    : [`${validPoints.findIndex((validPoint) => validPoint.key === point.key) === 0 ? "M" : "L"} ${xAt(index)} ${yAt(point.value)}`]).join(" ");
  const latest = validPoints.at(-1)?.value;
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const formatValue = (value: number) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(value);
  const valueLabelIndexes = new Set<number>();
  const valueLabelStep = Math.max(1, Math.ceil((validPoints.length - 1) / 7));
  validPoints.forEach((_, index) => {
    if (validPoints.length <= 8 || index % valueLabelStep === 0 || index === validPoints.length - 1) valueLabelIndexes.add(index);
  });

  return (
    <article className="rounded-[1.5rem] border border-line bg-white p-4 sm:p-5">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          <p className="mt-1 text-[10px] text-muted">{rangeLabel}</p>
        </div>
        <div className="text-right"><p className="text-sm font-semibold tabular-nums text-ink">Ø {average === null ? "—" : formatValue(average)}<span className="ml-1 text-[10px] font-medium text-muted">{unit}</span></p><p className="mt-0.5 text-[10px] tabular-nums text-muted">Zuletzt {latest === undefined ? "—" : formatValue(latest)} {unit}</p></div>
      </div>
      {validPoints.length ? (
        <svg viewBox="0 0 680 198" role="img" aria-label={`${title}: ${rangeLabel}, Durchschnitt ${average === null ? "keine Werte" : `${formatValue(average)} ${unit}`}`} className="h-40 w-full overflow-visible sm:h-44">
          {[0, 1, 2, 3].map((tick) => {
            const y = chartTop + tick * (chartBottom - chartTop) / 3;
            const axisValue = high - tick * (high - low) / 3;
            return <g key={tick}>
              <line x1={chartLeft} x2={chartRight} y1={y} y2={y} stroke="#e8e9e2" strokeDasharray="3 5" />
              <text x={chartLeft - 9} y={y + 4} textAnchor="end" fill="#68736b" fontSize="11" fontVariant="tabular-nums">{formatValue(axisValue)}</text>
            </g>;
          })}
          <path d={path} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {validPoints.map((point, valueIndex) => {
            const index = points.findIndex((candidate) => candidate.key === point.key);
            const x = xAt(index);
            const y = yAt(point.value);
            const textAnchor = x < chartLeft + 44 ? "start" : x > chartRight - 44 ? "end" : "middle";
            return <g key={point.key}>
              <circle cx={x} cy={y} r="4" fill="white" stroke={color} strokeWidth="2"><title>{`${point.label ?? point.day} · ${formatValue(point.value)} ${unit}`}</title></circle>
              {valueLabelIndexes.has(valueIndex) && <text x={x} y={y - 10} textAnchor={textAnchor} fill={color} fontSize="12" fontWeight="700" stroke="white" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke">{formatValue(point.value)}</text>}
            </g>;
          })}
          {points.filter((_, index) => xLabelIndexes.has(index)).map((point) => (
            <text key={`label-${point.key}`} x={xAt(points.findIndex((candidate) => candidate.key === point.key))} y="176" textAnchor="middle" fill="#566259" fontSize="12" fontWeight="500">{point.label ?? `${point.day}.`}</text>
          ))}
        </svg>
      ) : (
        <p className="grid h-36 place-items-center text-sm text-muted">Noch keine Werte für diesen Zeitraum.</p>
      )}
    </article>
  );
}

function SleepStagesChart({ samples }: { samples: SleepStageSample[] }) {
  const stages = { awake: ["Wach", "#d8a56a"], rem: ["REM", "#b59ad8"], core: ["Kern", "#6e9bd2"], deep: ["Tief", "#365b91"], asleep: ["Schlaf", "#6e9bd2"] } as const;
  const start = Math.min(...samples.map((sample) => Date.parse(sample.start)));
  const end = Math.max(...samples.map((sample) => Date.parse(sample.end)));
  const span = Math.max(1, end - start);
  const time = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
  return <section aria-label="Schlafphasen aus Apple Health" className="col-span-2 rounded-2xl border border-line bg-white p-4">
    <div className="mb-4"><h3 className="font-semibold text-ink">Schlafphasen</h3><p className="text-xs text-muted">Apple-Health-Aufzeichnung dieser Nacht</p></div>
    <div className="relative h-12 overflow-hidden rounded-xl bg-mist" role="img" aria-label={`${samples.length} Schlafphasen von ${time.format(start)} bis ${time.format(end)}`}>
      {samples.map((sample, index) => { const left = ((Date.parse(sample.start) - start) / span) * 100; const width = Math.max(0.7, ((Date.parse(sample.end) - Date.parse(sample.start)) / span) * 100); return <span key={`${sample.start}-${index}`} title={`${stages[sample.stage][0]} · ${time.format(Date.parse(sample.start))}–${time.format(Date.parse(sample.end))}`} className="absolute inset-y-0" style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%`, backgroundColor: stages[sample.stage][1] }} />; })}
    </div>
    <div className="mt-2 flex justify-between text-[10px] tabular-nums text-muted"><span>{time.format(start)}</span><span>{time.format(end)}</span></div>
    <div className="mt-3 flex flex-wrap gap-4">{(["awake", "rem", "core", "deep"] as const).map((stage) => <span key={stage} className="inline-flex items-center gap-1.5 text-xs text-muted"><i className="size-2.5 rounded-sm" style={{ backgroundColor: stages[stage][1] }} />{stages[stage][0]}</span>)}</div>
  </section>;
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!supabaseConfigured);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [syncStatus, setSyncStatus] = useState(supabaseConfigured ? "checking" : "local");
  const [cloudError, setCloudError] = useState("");
  const [mfpImportMessage, setMfpImportMessage] = useState("");
  const [mfpImportError, setMfpImportError] = useState("");
  const [syncAttempt, setSyncAttempt] = useState(0);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState("");
  const [graphRange, setGraphRange] = useState<GraphRange>("month");
  const [sleepSamples, setSleepSamples] = useState<SleepStageSample[]>([]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setCalendarMonth(getMonthKey(new Date())));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      const sessionUser = session?.user ?? null;
      setUser((current) => current?.id === sessionUser?.id ? current : sessionUser);
      setAuthReady(true);
      if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
        setCloudError("");
        setSyncStatus(sessionUser ? "syncing" : "signed-out");
        if (sessionUser) setSyncAttempt((attempt) => attempt + 1);
      }
      if (event === "SIGNED_OUT" || !sessionUser) {
        setSyncStatus("signed-out");
        activeCloudUserId = null;
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    function handleMfpImport(event: Event) {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail;
      if (!detail || typeof detail.requestId !== "string") return;
      const respond = (status: string, message?: string) => {
        window.dispatchEvent(new CustomEvent("daymark:mfp-import-result", {
          detail: { requestId: detail.requestId, status, message },
        }));
      };

      if (!supabaseConfigured || !supabase) {
        setMfpImportError("Für die automatische Übernahme muss die Cloud-Synchronisierung eingerichtet sein.");
        respond("not_ready");
        return;
      }
      if (!user) {
        setMfpImportError("Melde dich in Daymark an, bevor du Werte importierst.");
        respond("signed_out");
        return;
      }
      if (activeCloudUserId !== user.id) {
        respond("not_ready");
        return;
      }

      const date = detail.date;
      if (typeof date !== "string" || ![getBerlinDateKey(-1), getBerlinDateKey(0)].includes(date)) {
        setMfpImportError("Der Import nimmt nur Werte von heute oder gestern an.");
        respond("invalid_date");
        return;
      }
      const metrics = [detail.kcal, detail.carbs, detail.fat, detail.protein];
      if (metrics.some((value) => typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
        setMfpImportError("MyFitnessPal hat keine gültigen Tageswerte geliefert.");
        respond("invalid_values");
        return;
      }

      setMfpImportError("");
      setMfpImportMessage(`Übernehme MyFitnessPal-Werte für ${date} …`);
      void saveTrackerValues(date, {
        kcal: String(metrics[0]),
        carbs: String(metrics[1]),
        fat: String(metrics[2]),
        protein: String(metrics[3]),
      }).then(() => {
        setMfpImportMessage(`Vier Werte für ${date} wurden in Daymark gespeichert.`);
        respond("ok");
      }).catch(() => {
        setMfpImportError("Die Werte wurden gelesen, aber nicht mit Supabase gespeichert.");
        respond("save_failed");
      });
    }

    window.addEventListener("daymark:mfp-import", handleMfpImport);
    return () => window.removeEventListener("daymark:mfp-import", handleMfpImport);
  }, [user]);

  useEffect(() => {
    if (!supabase || !user) {
      activeCloudUserId = null;
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15_000);

    loadAndMigrateCloudHistory(user.id, controller.signal)
      .then(() => {
        if (cancelled) return;
        activeCloudUserId = user.id;
        setCloudError("");
        setSyncStatus("synced");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        activeCloudUserId = null;
        setCloudError(
          controller.signal.aborted
            ? "Die Anfrage hat zu lange gedauert. Prüfe deine Verbindung und versuche es erneut."
            : error instanceof Error ? error.message : "Cloud-Synchronisierung fehlgeschlagen.",
        );
        setSyncStatus("error");
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
      if (activeCloudUserId === user.id) activeCloudUserId = null;
    };
  }, [user, syncAttempt]);

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setAuthBusy(true);
    setAuthError("");
    setAuthMessage("");

    try {
      const result = authMode === "signin"
        ? await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword })
        : await supabase.auth.signUp({
            email: authEmail,
            password: authPassword,
            options: { emailRedirectTo: window.location.origin },
          });

      if (result.error) {
        setAuthError(result.error.message);
      } else if (authMode === "signup" && !result.data.session) {
        setAuthMessage("Konto angelegt. Bitte bestätige zuerst den Link in deiner E-Mail.");
      } else {
        setAuthMessage("Anmeldung erfolgreich. Deine Daten werden synchronisiert …");
      }
    } catch {
      setAuthError("Verbindung fehlgeschlagen. Prüfe deine Internetverbindung und versuche es erneut.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    setAuthError("");
    try {
      if (user && activeCloudUserId !== user.id) {
        throw new Error("Abmelden erst möglich, wenn die Cloud-Daten erfolgreich geladen wurden.");
      }
      await cloudWriteQueue;
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      activeCloudUserId = null;
      clearLocalHistories();
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : "Abmelden fehlgeschlagen.");
      setSyncStatus("error");
    }
  }

  function watchCloudWrite(write: Promise<void>) {
    if (!user || activeCloudUserId !== user.id) return;
    setSyncStatus("saving");
    void write
      .then(() => setSyncStatus("synced"))
      .catch((error: unknown) => {
        setCloudError(error instanceof Error ? error.message : "Cloud-Synchronisierung fehlgeschlagen.");
        setSyncStatus("error");
      });
  }

  const weekSnapshot = useSyncExternalStore(
    subscribeToCompleted,
    getWeekSnapshot,
    () => emptySnapshot,
  );
  const week = JSON.parse(weekSnapshot) as WeekDay[];
  const todayKey = week.find((day) => day.isToday)?.key ?? "";
  const activeDayKey = selectedDayKey ?? todayKey;
  useEffect(() => {
    let active = true;
    if (!supabase || !user || !activeDayKey) return;
    void supabase.from("sleep_samples").select("start, end_at, stage")
      .eq("user_id", user.id).eq("sleep_date", activeDayKey).order("start", { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { setSleepSamples([]); return; }
        setSleepSamples((data ?? []).map((row) => ({ start: row.start, end: row.end_at, stage: row.stage })) as SleepStageSample[]);
      });
    return () => { active = false; };
  }, [user, activeDayKey, syncAttempt]);
  const trackerWeekSnapshot = useSyncExternalStore(
    subscribeToCompleted,
    getTrackerWeekSnapshot,
    () => emptySnapshot,
  );
  const trackerWeek = JSON.parse(trackerWeekSnapshot) as TrackerWeekDay[];
  const historySnapshot = useSyncExternalStore(
    subscribeToCompleted,
    getHistorySnapshot,
    () => emptyHistorySnapshot,
  );
  const history = JSON.parse(historySnapshot) as {
    habits: Record<string, string[]>;
    trackers: Record<string, TrackerValues>;
    todos: TodoItem[];
    todosCloudReady: boolean;
  };
  const selectedDate = new Date(activeDayKey ? `${activeDayKey}T12:00:00` : "2000-01-01T12:00:00");
  const activeDayLabel = activeDayKey !== "" && activeDayKey === todayKey
    ? "Heute"
    : activeDayKey
      ? new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "short" }).format(selectedDate)
      : "Heute";
  const completed = history.habits[activeDayKey] ?? [];
  const doneCount = completed.length;
  const trackerValues = history.trackers[activeDayKey] ?? emptyTrackerValues;
  const calendarDate = new Date(`${calendarMonth || "2000-01"}-01T12:00:00`);
  const calendarYear = calendarDate.getFullYear();
  const calendarMonthIndex = calendarDate.getMonth();
  const calendarDayCount = new Date(calendarYear, calendarMonthIndex + 1, 0).getDate();
  const calendarStartOffset = (new Date(calendarYear, calendarMonthIndex, 1).getDay() + 6) % 7;
  const calendarTitle = calendarMonth
    ? new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" }).format(calendarDate)
    : "";
  const weekCompletedHabitCount = week.reduce((sum, day) => sum + (history.habits[day.key]?.length ?? 0), 0);
  const weekPossibleHabitCount = week.length * habits.length;
  const weekHabitCompletionRate = weekPossibleHabitCount
    ? Math.round((weekCompletedHabitCount / weekPossibleHabitCount) * 100)
    : null;
  const metricValuesForWeek = (field: TrackerField) => trackerWeek
    .map((day) => day.values[field] ?? "")
    .filter((value) => value.trim() !== "")
    .map(Number)
    .filter(Number.isFinite);
  const weekMetricAverage = (field: TrackerField) => {
    const values = metricValuesForWeek(field);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  const weekWeightValues = metricValuesForWeek("weight");
  const weekWeightChange = weekWeightValues.length > 1
    ? weekWeightValues[weekWeightValues.length - 1] - weekWeightValues[0]
    : null;
  const weekRangeLabel = week.length
    ? `${new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short" }).format(new Date(`${week[0].key}T12:00:00`))} – ${new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${week[week.length - 1].key}T12:00:00`))}`
    : "Letzte 7 Tage";
  const currentWeekStart = todayKey ? getIsoWeekStart(getIsoWeekValue(todayKey)) ?? "" : "";
  const graphRangeDays: Record<GraphRange, number> = { week: 7, month: 30, quarter: 90 };
  const graphRangeLabels: Record<GraphRange, string> = { week: "Letzte 7 Tage", month: "Letzte 30 Tage", quarter: "Letzte 90 Tage" };
  const graphEndDate = new Date(`${activeDayKey || todayKey || `${calendarMonth || "2000-01"}-01`}T12:00:00`);
  const graphDateKeys = Array.from({ length: graphRangeDays[graphRange] }, (_, index) => {
    const date = new Date(graphEndDate.getFullYear(), graphEndDate.getMonth(), graphEndDate.getDate() - graphRangeDays[graphRange] + index + 1);
    return getDateKey(date);
  });
  const graphMetricPoints = (field: TrackerField): MonthPoint[] => graphDateKeys.map((key, index) => {
    const date = new Date(`${key}T12:00:00`);
    const rawValue = history.trackers[key]?.[field] ?? "";
    const value = rawValue.trim() === "" ? null : Number(rawValue);
    const label = graphRange === "week"
      ? new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit" }).format(date)
      : graphRange === "month"
        ? new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short" }).format(date)
        : new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit" }).format(date);
    return { key, day: index + 1, label, value: value !== null && Number.isFinite(value) ? value : null };
  });
  const formatMetric = (value: number | null, digits = 1) => value === null
    ? "—"
    : new Intl.NumberFormat("de-DE", { maximumFractionDigits: digits }).format(value);

  function selectDay(dateKey: string) {
    setSelectedDayKey(dateKey);
    setCalendarMonth(dateKey.slice(0, 7));
  }

  function changeCalendarMonth(offset: number) {
    const nextMonth = new Date(calendarYear, calendarMonthIndex + offset, 1);
    const currentSelection = selectedDayKey ? Number(selectedDayKey.slice(8, 10)) : new Date().getDate();
    const nextDay = Math.min(currentSelection, new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate());
    setCalendarMonth(getMonthKey(nextMonth));
    setSelectedDayKey(getDateKey(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), nextDay)));
  }

  function toggleHabit(name: string) {
    if (!activeDayKey) return;
    watchCloudWrite(saveCompleted(
      activeDayKey,
      completed.includes(name)
        ? completed.filter((habit) => habit !== name)
        : [...completed, name],
    ));
  }

  function updateTracker(field: TrackerField, value: string) {
    if (!activeDayKey) return;
    watchCloudWrite(saveTrackerValue(activeDayKey, field, value));
  }

  function addTodo(item: TodoItem) {
    saveTodos([...getStoredTodos(), item]);
    watchCloudWrite(syncCloudTodo(item));
  }

  function toggleTodo(id: string) {
    const updatedTodos = getStoredTodos().map((item) => item.id === id ? { ...item, completed: !item.completed } : item);
    saveTodos(updatedTodos);
    const updatedItem = updatedTodos.find((item) => item.id === id);
    if (updatedItem) watchCloudWrite(syncCloudTodo(updatedItem));
  }

  function deleteTodo(id: string) {
    saveTodos(getStoredTodos().filter((item) => item.id !== id));
    watchCloudWrite(removeCloudTodo(id));
  }

  function rescheduleTodo(item: TodoItem) {
    const updatedItem = item.scope === "day"
      ? { ...item, dateKey: todayKey }
      : { ...item, weekStart: currentWeekStart };
    saveTodos(getStoredTodos().map((current) => current.id === item.id ? updatedItem : current));
    watchCloudWrite(syncCloudTodo(updatedItem));
  }

  function retryCloudSync() {
    if (!user) return;
    setCloudError("");
    setSyncStatus("syncing");
    setSyncAttempt((attempt) => attempt + 1);
  }

  if (process.env.NODE_ENV === "production" && !supabaseConfigured) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-10">
        <div className="max-w-md rounded-[2rem] border border-line bg-white p-8 text-center shadow-card">
          <h1 className="text-xl font-semibold text-ink">Cloud-Verbindung fehlt noch</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Die Supabase-URL und der Publishable Key müssen als Umgebungsvariablen eingerichtet werden, bevor das Dashboard online verfügbar ist.</p>
        </div>
      </main>
    );
  }

  if (supabaseConfigured && !authReady) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-10">
        <p className="text-sm text-muted">Anmeldung wird geprüft …</p>
      </main>
    );
  }

  if (supabaseConfigured && !user) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-10">
        <form onSubmit={handleAuthSubmit} className="w-full max-w-md rounded-[2rem] border border-line bg-white p-7 shadow-card sm:p-9">
          <span className="grid size-11 place-items-center rounded-2xl bg-forest text-white">
            <Sparkles size={20} />
          </span>
          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-muted">daymark · Cloud</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{authMode === "signin" ? "Willkommen zurück" : "Konto erstellen"}</h1>
          <p className="mt-2 text-sm text-muted">Melde dich an, um deine Tageswerte zwischen PC und Handy zu synchronisieren.</p>

          <label className="mt-6 grid gap-1.5 text-sm font-medium text-ink">
            E-Mail
            <input type="email" autoComplete="email" required value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} className="h-11 rounded-xl border border-line px-3 outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          <label className="mt-4 grid gap-1.5 text-sm font-medium text-ink">
            Passwort
            <input type="password" autoComplete={authMode === "signin" ? "current-password" : "new-password"} minLength={8} required value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} className="h-11 rounded-xl border border-line px-3 outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>

          {authError && <p role="alert" className="mt-4 text-sm text-red-700">{authError}</p>}
          {authMessage && <p role="status" className="mt-4 text-sm text-forest">{authMessage}</p>}

          <button type="submit" disabled={authBusy} className="mt-6 h-11 w-full rounded-xl bg-forest px-4 text-sm font-semibold text-white transition-colors hover:bg-forest/90 disabled:opacity-60">
            {authBusy ? "Einen Moment …" : authMode === "signin" ? "Anmelden" : "Konto erstellen"}
          </button>
          <button type="button" onClick={() => { setAuthMode(authMode === "signin" ? "signup" : "signin"); setAuthError(""); setAuthMessage(""); }} className="mt-4 w-full text-sm font-medium text-forest hover:underline">
            {authMode === "signin" ? "Noch kein Konto? Konto erstellen" : "Schon ein Konto? Anmelden"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-5 py-8 sm:px-8 sm:py-12">
      <div className="mx-auto w-full max-w-5xl">
        <header className="mb-10 flex items-center justify-between sm:mb-14">
          <a href="#heute" className="flex items-center gap-3" aria-label="Daymark Startseite">
            <span className="grid size-10 place-items-center rounded-2xl bg-forest text-white shadow-sm">
              <Sparkles size={19} strokeWidth={1.8} />
            </span>
            <span className="text-lg font-semibold tracking-tight text-ink">daymark</span>
          </a>
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <span className="hidden max-w-40 truncate text-xs text-muted sm:block">{user.email}</span>
                <span className="rounded-full border border-line bg-white/70 px-3 py-2 text-[10px] font-medium text-forest sm:px-4 sm:text-xs">{syncStatus === "error" ? "Sync-Fehler" : syncStatus === "saving" ? "Speichert …" : syncStatus === "syncing" || syncStatus === "checking" ? "Synchronisiert …" : "Synchronisiert"}</span>
                <button type="button" onClick={handleSignOut} className="rounded-full border border-line bg-white/70 px-3 py-2 text-[10px] font-medium text-muted hover:text-ink sm:text-xs">Abmelden</button>
              </>
            ) : (
              <span className="rounded-full border border-line bg-white/70 px-3.5 py-2 text-xs font-medium capitalize text-muted shadow-sm sm:px-4 sm:text-sm">Heute</span>
            )}
          </div>
        </header>

        {syncStatus === "syncing" && (
          <div role="status" className="mb-6 rounded-2xl border border-line bg-white/70 px-4 py-3 text-sm text-muted">
            Deine Daten werden im Hintergrund synchronisiert. Du kannst das Dashboard schon verwenden.
          </div>
        )}

        {syncStatus === "error" && cloudError && (
          <div role="alert" className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Cloud-Synchronisierung fehlgeschlagen. Änderungen bleiben vorerst auf diesem Gerät. {cloudError}</span>
              <button type="button" onClick={retryCloudSync} className="shrink-0 rounded-full border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100">
                Erneut versuchen
              </button>
            </div>
          </div>
        )}

        <section aria-labelledby="weekly-overview-heading" className="mb-6 sm:mb-8">
          <div className="mb-3 flex items-end justify-between gap-3 px-1">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Dein Fortschritt</p>
              <h2 id="weekly-overview-heading" className="mt-1 text-xl font-semibold tracking-tight text-ink sm:text-2xl">Wochenübersicht <span className="font-medium capitalize text-muted">{weekRangeLabel}</span></h2>
            </div>
            <span className="hidden text-xs text-muted sm:block">Werte aus deinen gespeicherten Einträgen</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <article className="rounded-2xl border border-line bg-white/80 p-3.5 shadow-card sm:p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted sm:text-xs">Habit-Konstanz</p>
              <p className="mt-2 text-xl font-semibold tabular-nums text-forest sm:text-2xl">{weekHabitCompletionRate === null ? "—" : `${weekHabitCompletionRate}%`}</p>
              <p className="mt-1 text-[10px] text-muted sm:text-xs">{week.length ? `${weekCompletedHabitCount} von ${weekPossibleHabitCount} möglichen Häkchen` : "Noch keine Einträge"}</p>
            </article>
            <article className="rounded-2xl border border-line bg-white/80 p-3.5 shadow-card sm:p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted sm:text-xs">Gewicht zuletzt</p>
              <p className="mt-2 text-xl font-semibold tabular-nums text-ink sm:text-2xl">{formatMetric(weekWeightValues.at(-1) ?? null)}<span className="ml-1 text-xs font-medium text-muted">kg</span></p>
              <p className="mt-1 text-[10px] text-muted sm:text-xs">{weekWeightChange === null ? "Zu wenig Wochenwerte für Vergleich" : `${weekWeightChange > 0 ? "+" : ""}${formatMetric(weekWeightChange)} kg diese Woche`}</p>
            </article>
            <article className="rounded-2xl border border-line bg-white/80 p-3.5 shadow-card sm:p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted sm:text-xs">Schlaf im Schnitt</p>
              <p className="mt-2 text-xl font-semibold tabular-nums text-ink sm:text-2xl">{formatMetric(weekMetricAverage("sleep"))}<span className="ml-1 text-xs font-medium text-muted">Std.</span></p>
              <p className="mt-1 text-[10px] text-muted sm:text-xs">Durchschnitt der letzten 7 Tage</p>
            </article>
            <article className="rounded-2xl border border-line bg-white/80 p-3.5 shadow-card sm:p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted sm:text-xs">Kalorien im Schnitt</p>
              <p className="mt-2 text-xl font-semibold tabular-nums text-ink sm:text-2xl">{formatMetric(weekMetricAverage("kcal"), 0)}<span className="ml-1 text-xs font-medium text-muted">kcal</span></p>
              <p className="mt-1 text-[10px] text-muted sm:text-xs">Durchschnitt der letzten 7 Tage</p>
            </article>
          </div>

          <div className="mt-3">
            <TodoListCard
              todos={history.todos}
              selectedDayKey={activeDayKey}
              onSelectDay={selectDay}
              onAdd={addTodo}
              onToggle={toggleTodo}
              onDelete={deleteTodo}
              onReschedule={rescheduleTodo}
              cloudReady={history.todosCloudReady}
              cloudConfigured={supabaseConfigured}
              signedIn={Boolean(user)}
              todayKey={todayKey}
              currentWeekStart={currentWeekStart}
            />
          </div>
        </section>

        <section id="heute" className="space-y-6">
          <section aria-labelledby="tracker-heading" className="rounded-[2rem] border border-line bg-white/80 p-5 shadow-card sm:p-7">
            <div className="mb-5 flex items-end justify-between px-1">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">{activeDayLabel}</p>
                <h1 id="tracker-heading" className="mt-1 text-2xl font-semibold tracking-tight text-ink">Tages-Tracker</h1>
              </div>
              <span className="pb-1 text-xs text-muted">Speichert automatisch</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1.5 rounded-2xl border border-line bg-white p-3">
                <span className="text-xs font-medium text-muted">Gewicht <span className="text-[10px]">kg</span></span>
                <input type="number" min="0" step="0.1" inputMode="decimal" value={trackerValues.weight} onChange={(event) => updateTracker("weight", event.target.value)} placeholder="—" aria-label="Gewicht in Kilogramm" className="h-9 w-full bg-transparent text-lg font-semibold text-ink outline-none placeholder:text-[#c4c8c0]" />
              </label>
              <label className="grid gap-1.5 rounded-2xl border border-line bg-white p-3">
                <span className="text-xs font-medium text-muted">Schlaf <span className="text-[10px]">Std. · manuell oder Apple Health</span></span>
                <input type="number" min="0" max="24" step="0.1" inputMode="decimal" value={trackerValues.sleep} onChange={(event) => updateTracker("sleep", event.target.value)} placeholder="—" aria-label="Schlafdauer in Stunden" className="h-9 w-full bg-transparent text-lg font-semibold text-ink outline-none placeholder:text-[#c4c8c0]" />
              </label>
              <label className="grid gap-1.5 rounded-2xl border border-line bg-white p-3">
                <span className="text-xs font-medium text-muted">Kalorien <span className="text-[10px]">kcal</span></span>
                <input type="number" min="0" step="1" inputMode="numeric" value={trackerValues.kcal} onChange={(event) => updateTracker("kcal", event.target.value)} placeholder="—" aria-label="Kalorien in Kilokalorien" className="h-9 w-full bg-transparent text-lg font-semibold text-ink outline-none placeholder:text-[#c4c8c0]" />
              </label>
              <div className="col-span-2 rounded-2xl border border-line bg-white p-3">
                <p className="mb-2 text-xs font-medium text-muted">Makros <span className="text-[10px]">g</span></p>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ["protein", "Protein"],
                    ["carbs", "Kohlenhydrate"],
                    ["fat", "Fett"],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="min-w-0">
                        <span className="mb-1 block truncate text-[10px] text-muted sm:text-xs">{label}</span>
                        <input type="number" min="0" step="1" inputMode="numeric" value={trackerValues[field]} onChange={(event) => updateTracker(field, event.target.value)} placeholder="—" aria-label={`${label} in Gramm`} className="h-9 w-full min-w-0 rounded-lg bg-mist px-2 text-sm font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest sm:px-3" />
                    </label>
                  ))}
                </div>
              </div>
            </div>
            {user && sleepSamples.length > 0 && <SleepStagesChart samples={sleepSamples} />}
            {mfpImportMessage && <p role="status" className="mt-3 px-1 text-xs text-forest">{mfpImportMessage}</p>}
            {mfpImportError && <p role="alert" className="mt-3 px-1 text-xs text-red-700">{mfpImportError}</p>}
          </section>

          <section aria-labelledby="habits-heading" className="rounded-[2rem] border border-line bg-white/80 p-5 shadow-card sm:p-7">
            <div className="mb-5 flex items-end justify-between px-1">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">{activeDayLabel}</p>
                <h2 id="habits-heading" className="mt-1 text-2xl font-semibold tracking-tight text-ink">Deine Habits</h2>
              </div>
              <span className="pb-1 text-sm font-medium text-muted">{doneCount === habits.length ? "Alles geschafft" : `${habits.length - doneCount} offen`}</span>
            </div>

            <ul className="space-y-2.5">
              {habits.map(({ name, detail, Icon }) => {
                const isDone = completed.includes(name);
                return (
                  <li key={name}>
                    <div className={`flex items-center gap-3 rounded-2xl border p-3 transition-all sm:gap-4 sm:p-3.5 ${isDone ? "border-sage bg-sage/40" : "border-line bg-white hover:border-[#d5d9cf]"}`}>
                      <span className={`grid size-11 shrink-0 place-items-center rounded-xl transition-colors ${isDone ? "bg-forest text-white" : "bg-mist text-forest"}`}>
                        <Icon size={20} strokeWidth={1.8} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`font-semibold ${isDone ? "text-forest" : "text-ink"}`}>{name}</p>
                        <p className="mt-0.5 truncate text-xs text-muted sm:text-sm">{detail}</p>
                      </div>
                      <Button
                        variant={isDone ? "done" : "outline"}
                        size="icon"
                        aria-label={`${name} ${isDone ? "als offen markieren" : "als erledigt markieren"}`}
                        aria-pressed={isDone}
                        onClick={() => toggleHabit(name)}
                      >
                        {isDone ? <Check size={18} strokeWidth={2.5} /> : <span className="size-2 rounded-full bg-current opacity-35" />}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-5 px-1 text-center text-xs text-muted">Ein Tippen genügt, um deinen Fortschritt festzuhalten.</p>
          </section>
        </section>

        <section aria-labelledby="charts-heading" className="mt-6 rounded-[2rem] border border-line bg-white/80 p-4 shadow-card sm:mt-8 sm:p-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-1">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Auswertung</p>
              <h2 id="charts-heading" className="mt-1 text-xl font-semibold tracking-tight text-ink sm:text-2xl">Verlauf bis {activeDayLabel.toLowerCase()}</h2>
            </div>
            <div role="group" aria-label="Zeitraum für Diagramme" className="inline-flex rounded-full border border-line bg-white p-1">
              {([ ["week", "1 Woche"], ["month", "1 Monat"], ["quarter", "3 Monate"] ] as const).map(([range, label]) => (
                <button key={range} type="button" aria-pressed={graphRange === range} onClick={() => setGraphRange(range)} className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${graphRange === range ? "bg-forest text-white" : "text-muted hover:bg-mist hover:text-ink"}`}>{label}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <MonthMetricChart title="Gewicht" unit="kg" points={graphMetricPoints("weight")} color="#294b3c" rangeLabel={graphRangeLabels[graphRange]} />
            <MonthMetricChart title="Schlaf" unit="Std." points={graphMetricPoints("sleep")} color="#68876f" rangeLabel={graphRangeLabels[graphRange]} />
            <MonthMetricChart title="Kalorien" unit="kcal" points={graphMetricPoints("kcal")} color="#9cae64" rangeLabel={graphRangeLabels[graphRange]} />
          </div>
        </section>

        <section aria-labelledby="calendar-heading" className="mt-6 rounded-[2rem] border border-line bg-white/80 p-4 shadow-card sm:mt-8 sm:p-7">
          <div className="mb-5 flex items-center justify-between gap-3 px-1">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Tage auswählen und bearbeiten</p>
              <h2 id="calendar-heading" className="mt-1 text-xl font-semibold tracking-tight text-ink sm:text-2xl">Kalender</h2>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => changeCalendarMonth(-1)} disabled={!calendarMonth} aria-label="Vorheriger Monat" className="grid size-9 place-items-center rounded-full border border-line bg-white text-ink transition-colors hover:bg-mist disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
                <ChevronLeft size={18} />
              </button>
              <span aria-live="polite" className="min-w-28 text-center text-sm font-semibold capitalize text-ink sm:min-w-36 sm:text-base">{calendarTitle || "Lädt …"}</span>
              <button type="button" onClick={() => changeCalendarMonth(1)} disabled={!calendarMonth} aria-label="Nächster Monat" className="grid size-9 place-items-center rounded-full border border-line bg-white text-ink transition-colors hover:bg-mist disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-2" aria-label={`Kalender ${calendarTitle}`}>
            {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((weekday) => (
              <span key={weekday} className="pb-2 text-center text-[10px] font-semibold uppercase tracking-wide text-muted sm:text-xs">{weekday}</span>
            ))}
            {calendarMonth && Array.from({ length: calendarStartOffset }, (_, index) => (
              <span key={`blank-${calendarMonth}-${index}`} aria-hidden="true" />
            ))}
            {calendarMonth && Array.from({ length: calendarDayCount }, (_, index) => {
              const date = new Date(calendarYear, calendarMonthIndex, index + 1);
              const dateKey = getDateKey(date);
              const dayHabits = history.habits[dateKey] ?? [];
              const isSelected = activeDayKey === dateKey;
              const isToday = dateKey === todayKey;
              return (
                <button
                  key={dateKey}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${index + 1}. ${calendarTitle}: ${dayHabits.length} von ${habits.length} Habits erledigt`}
                  onClick={() => selectDay(dateKey)}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-xl border px-1 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest sm:min-h-16 ${isSelected ? "border-forest bg-forest text-white" : isToday ? "border-sage bg-sage/60 text-forest" : "border-transparent bg-white/50 text-ink hover:border-line hover:bg-white"}`}
                >
                  <span className="text-xs font-semibold sm:text-sm">{index + 1}</span>
                  <span className={`mt-0.5 text-[8px] tabular-nums sm:text-[10px] ${isSelected ? "text-white/80" : "text-muted"}`}>{dayHabits.length ? `${dayHabits.length}/${habits.length}` : " "}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-center text-[10px] text-muted sm:text-xs">Erledigte Habits pro Tag · Ein Datum antippen, um es oben zu bearbeiten.</p>
        </section>

        <section aria-labelledby="week-heading" className="mt-6 rounded-[2rem] border border-line bg-white/80 p-4 shadow-card sm:mt-8 sm:p-7">
          <div className="mb-5 flex items-end justify-between px-1">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Letzte sieben Tage</p>
              <h2 id="week-heading" className="mt-1 text-xl font-semibold tracking-tight text-ink sm:text-2xl">Dein Wochenüberblick</h2>
            </div>
            <span className="pb-1 text-right text-[10px] text-muted sm:text-xs">Tag wählen zum Bearbeiten</span>
          </div>

          {week.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted">Wochenübersicht wird geladen …</p>
          ) : (
            <div className="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] gap-x-1 gap-y-3 sm:gap-x-2 sm:gap-y-4" aria-label="Erledigte Habits der letzten sieben Tage">
              <span aria-hidden="true" />
              {week.map((day) => (
                <button
                  key={day.key}
                  type="button"
                  aria-pressed={activeDayKey === day.key}
                  aria-label={`${day.weekday}, ${day.dayNumber}. ${day.isToday ? "Heute" : "Tag auswählen"}`}
                  onClick={() => selectDay(day.key)}
                  className={`flex flex-col items-center gap-1 rounded-xl px-1 py-1 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest sm:text-xs ${activeDayKey === day.key ? "font-semibold text-forest" : "text-muted hover:text-forest"}`}
                >
                  <span>{day.weekday}</span>
                  <span className={`grid size-6 place-items-center rounded-full ${activeDayKey === day.key ? "bg-forest text-white" : day.isToday ? "bg-sage text-forest" : ""}`}>{day.dayNumber}</span>
                </button>
              ))}

              {habits.map(({ name }) => (
                <div key={name} className="contents">
                  <span className="flex items-center text-[10px] font-medium text-muted sm:text-xs">{name}</span>
                  {week.map((day) => {
                    const isDone = day.completed.includes(name);
                    return (
                      <span key={`${day.key}-${name}`} className="flex items-center justify-center">
                        <span
                          aria-label={`${name}: ${isDone ? "erledigt" : "offen"} am ${day.dayNumber}.`}
                          className={`size-2.5 rounded-full sm:size-3 ${isDone ? "bg-forest" : "bg-[#e7e9e1]"}`}
                          title={`${name} · ${day.weekday}, ${day.dayNumber}. · ${isDone ? "erledigt" : "offen"}`}
                        />
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="tracker-history-heading" className="mt-6 rounded-[2rem] border border-line bg-white/80 p-4 shadow-card sm:mt-8 sm:p-7">
          <div className="mb-5 flex items-end justify-between px-1">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Letzte sieben Tage</p>
              <h2 id="tracker-history-heading" className="mt-1 text-xl font-semibold tracking-tight text-ink sm:text-2xl">Verlauf deiner Tageswerte</h2>
            </div>
            <span className="pb-1 text-[10px] text-muted sm:text-xs">Leer = kein Eintrag</span>
          </div>

          {trackerWeek.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted">Tageswerte werden geladen …</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 sm:gap-4">
              <MetricTrendCard field="weight" label="Gewicht" unit="kg" week={trackerWeek} />
              <MetricTrendCard field="sleep" label="Schlaf" unit="Std." week={trackerWeek} />
              <MetricTrendCard field="kcal" label="Kalorien" unit="kcal" week={trackerWeek} />
              <MacroTrendCard week={trackerWeek} />
            </div>
          )}
        </section>

        <footer className="mt-8 text-center text-xs text-muted">Ein Tag nach dem anderen.</footer>
      </div>
    </main>
  );
}

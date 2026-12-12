/**
 * Local (browser) persistence for habits, tracker values and todos.
 * Every value is kept in memory as well, so the dashboard keeps working when
 * localStorage is blocked.
 */
import { DATE_KEY_PATTERN, getDateKey, getWeekdayAbbreviation, isDateKeyFormat } from "@/lib/dates";
import { emptyTrackerValues, habitNames, trackerFields, type TrackerValues } from "@/lib/tracker-config";

export type TodoScope = "day" | "week";

export type TodoItem = {
  id: string;
  title: string;
  scope: TodoScope;
  dateKey: string | null;
  weekStart: string | null;
  completed: boolean;
  createdAt: string;
};

export type DayHistory<T> = Record<string, T>;

export type WeekDay = {
  key: string;
  weekday: string;
  dayNumber: number;
  isToday: boolean;
  completed: string[];
  values: TrackerValues;
};

const changeEvent = "daymark-habits-change";
export const cloudUserStorageKey = "daymark-cloud-user";

/* ------------------------------------------------------------------ */
/* Safe localStorage helpers                                           */
/* ------------------------------------------------------------------ */

export function readStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes to localStorage and ignores failures (blocked or full storage). */
export function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The in-memory copy stays usable if browser storage is unavailable.
  }
}

export function removeStorage(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to clean up if browser storage is unavailable.
  }
}

export function notifyChange() {
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeToChanges(callback: () => void) {
  window.addEventListener(changeEvent, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(changeEvent, callback);
    window.removeEventListener("storage", callback);
  };
}

/**
 * A value cached in memory and persisted as JSON in localStorage.
 * `read()` re-parses localStorage so changes from other tabs are picked up.
 */
function createStoredValue<T>(key: string, normalize: (raw: unknown) => T, serialize: (value: T) => unknown, initial: T) {
  let memory = initial;
  return {
    read(): T {
      try {
        const saved = localStorage.getItem(key);
        if (!saved) return memory;
        memory = normalize(JSON.parse(saved) as unknown);
        return memory;
      } catch {
        return memory;
      }
    },
    /** Updates memory and storage without notifying subscribers. */
    write(value: T) {
      memory = value;
      writeStorage(key, JSON.stringify(serialize(value)));
    },
    reset(value: T) {
      memory = value;
      removeStorage(key);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Normalizers                                                         */
/* ------------------------------------------------------------------ */

export function normalizeHabits(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(
    (name): name is string => typeof name === "string" && habitNames.has(name),
  ))];
}

export function normalizeTrackerValues(value: unknown): TrackerValues {
  if (typeof value !== "object" || value === null) return { ...emptyTrackerValues };
  return Object.fromEntries(
    trackerFields.map((key) => {
      const candidate = (value as Record<string, unknown>)[key];
      return [key, typeof candidate === "string" || typeof candidate === "number" ? String(candidate) : ""];
    }),
  ) as TrackerValues;
}

/**
 * Reads `{ days: { [dateKey]: value } }`. Older versions stored only one day as
 * `{ date, [legacyValueKey]: value }`; that record is kept during the upgrade.
 */
function normalizeDayHistory<T>(value: unknown, normalizeDay: (day: unknown) => T, legacyValueKey: string): DayHistory<T> {
  if (typeof value !== "object" || value === null) return {};
  const record = value as Record<string, unknown>;

  if (typeof record.days === "object" && record.days !== null) {
    return Object.fromEntries(
      Object.entries(record.days).flatMap(([key, day]) =>
        DATE_KEY_PATTERN.test(key) ? [[key, normalizeDay(day)]] : [],
      ),
    );
  }

  if (isDateKeyFormat(record.date) && legacyValueKey in record) {
    return { [record.date]: normalizeDay(record[legacyValueKey]) };
  }

  return {};
}

export function normalizeTodos(value: unknown): TodoItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): TodoItem[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.title !== "string" || !item.title.trim()) return [];
    const isDay = item.scope === "day" && isDateKeyFormat(item.dateKey);
    const isWeek = item.scope === "week" && isDateKeyFormat(item.weekStart);
    if (!isDay && !isWeek) return [];
    return [{
      id: item.id,
      title: item.title.trim().slice(0, 160),
      scope: isDay ? "day" : "week",
      dateKey: isDay ? item.dateKey as string : null,
      weekStart: isWeek ? item.weekStart as string : null,
      completed: item.completed === true,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
    }];
  });
}

/* ------------------------------------------------------------------ */
/* Stores                                                              */
/* ------------------------------------------------------------------ */

const habitStore = createStoredValue<DayHistory<string[]>>(
  "daymark-habits",
  (raw) => normalizeDayHistory(raw, normalizeHabits, "completed"),
  (days) => ({ days }),
  {},
);

const trackerStore = createStoredValue<DayHistory<TrackerValues>>(
  "daymark-trackers",
  (raw) => normalizeDayHistory(raw, normalizeTrackerValues, "values"),
  (days) => ({ days }),
  {},
);

const todoStore = createStoredValue<TodoItem[]>("daymark-todos", normalizeTodos, (todos) => todos, []);

export const getStoredDays = habitStore.read;
export const getStoredTrackerDays = trackerStore.read;
export const getStoredTodos = todoStore.read;

export function saveCompleted(dateKey: string, completed: string[]) {
  habitStore.write({ ...getStoredDays(), [dateKey]: completed });
  notifyChange();
}

export function saveTrackerValues(dateKey: string, values: Partial<TrackerValues>) {
  const days = getStoredTrackerDays();
  trackerStore.write({ ...days, [dateKey]: { ...emptyTrackerValues, ...days[dateKey], ...values } });
  notifyChange();
}

export function saveTodos(items: TodoItem[]) {
  todoStore.write(normalizeTodos(items));
  notifyChange();
}

export function storeLocalHistories(
  habitDays: DayHistory<string[]>,
  trackerDays: DayHistory<TrackerValues>,
  todos: TodoItem[],
  userId: string,
) {
  habitStore.write(habitDays);
  trackerStore.write(trackerDays);
  todoStore.write(todos);
  writeStorage(cloudUserStorageKey, userId);
  notifyChange();
}

export function clearLocalHistories() {
  habitStore.reset({});
  trackerStore.reset({});
  todoStore.reset([]);
  notifyChange();
}

/* ------------------------------------------------------------------ */
/* Snapshots for useSyncExternalStore                                  */
/* ------------------------------------------------------------------ */

export const emptyWeekSnapshot = "[]";

/** The last seven days (oldest first) with their habits and tracker values. */
export function getWeekSnapshot() {
  const today = new Date();
  const todayKey = getDateKey(today);
  const habitDays = getStoredDays();
  const trackerDays = getStoredTrackerDays();
  const week: WeekDay[] = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    const key = getDateKey(date);
    return {
      key,
      weekday: getWeekdayAbbreviation(date),
      dayNumber: date.getDate(),
      isToday: key === todayKey,
      completed: habitDays[key] ?? [],
      values: trackerDays[key] ?? { ...emptyTrackerValues },
    };
  });
  return JSON.stringify(week);
}

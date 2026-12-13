/**
 * Local (browser) persistence for habits, tracker values and todos.
 * Every value is kept in memory as well, so the dashboard keeps working when
 * localStorage is blocked.
 */
import { DATE_KEY_PATTERN, isDateKeyFormat } from "@/lib/dates";
import {
  defaultHabits,
  emptyTrackerValues,
  HABIT_DETAIL_MAX,
  HABIT_ID_MAX,
  HABIT_NAME_MAX,
  isHabitIconKey,
  NOTE_MAX,
  trackerFields,
  type HabitDefinition,
  type TrackerValues,
} from "@/lib/tracker-config";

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

export type CalendarEvent = {
  id: string;
  title: string;
  dateKey: string;
  /** "HH:MM" or null for an all-day event. */
  startTime: string | null;
  endTime: string | null;
  location: string;
  createdAt: string;
};

export type CalendarFeed = {
  id: string;
  name: string;
  url: string;
  color: string;
};

export const EVENT_TITLE_MAX = 120;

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

/** Completed habit ids of one day. */
export function normalizeHabits(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(
    (id): id is string => typeof id === "string" && id.length > 0 && id.length <= HABIT_ID_MAX,
  ))];
}

export function normalizeHabitDefinitions(value: unknown): HabitDefinition[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((entry, index): HabitDefinition[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id : "";
    const name = typeof item.name === "string" ? item.name.trim().slice(0, HABIT_NAME_MAX) : "";
    if (!id || id.length > HABIT_ID_MAX || !name || seen.has(id)) return [];
    seen.add(id);
    const target = Number(item.weeklyTarget);
    return [{
      id,
      name,
      detail: typeof item.detail === "string" ? item.detail.trim().slice(0, HABIT_DETAIL_MAX) : "",
      icon: isHabitIconKey(item.icon) ? item.icon : "target",
      weeklyTarget: Number.isInteger(target) && target >= 1 && target <= 7 ? target : 7,
      sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : index,
      archived: item.archived === true,
      startDate: isDateKeyFormat(item.startDate) ? item.startDate : "",
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
    }];
  }).sort((first, second) => first.sortOrder - second.sortOrder);
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizeEvents(value: unknown): CalendarEvent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): CalendarEvent[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const title = typeof item.title === "string" ? item.title.trim().slice(0, EVENT_TITLE_MAX) : "";
    if (typeof item.id !== "string" || !title || !isDateKeyFormat(item.dateKey)) return [];
    const startTime = typeof item.startTime === "string" && TIME_PATTERN.test(item.startTime) ? item.startTime : null;
    const endTime = startTime && typeof item.endTime === "string" && TIME_PATTERN.test(item.endTime) && item.endTime > startTime ? item.endTime : null;
    return [{
      id: item.id,
      title,
      dateKey: item.dateKey,
      startTime,
      endTime,
      location: typeof item.location === "string" ? item.location.trim().slice(0, 120) : "",
      createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
    }];
  });
}

export function normalizeFeeds(value: unknown): CalendarFeed[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): CalendarFeed[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.url !== "string") return [];
    const url = normalizeFeedUrl(item.url);
    if (!url) return [];
    return [{
      id: item.id,
      name: typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 40) : "Kalender",
      url,
      color: typeof item.color === "string" && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : "#4f7cac",
    }];
  });
}

/** Accepts https:// and webcal:// links and returns them as https. */
export function normalizeFeedUrl(value: string) {
  const trimmed = value.trim().replace(/^webcals?:\/\//i, "https://");
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" && trimmed.length <= 2000 ? url.toString() : null;
  } catch {
    return null;
  }
}

export function normalizeTrackerValues(value: unknown): TrackerValues {
  if (typeof value !== "object" || value === null) return { ...emptyTrackerValues };
  return Object.fromEntries(
    trackerFields.map((key) => {
      const candidate = (value as Record<string, unknown>)[key];
      const text = typeof candidate === "string" || typeof candidate === "number" ? String(candidate) : "";
      return [key, key === "note" ? text.slice(0, NOTE_MAX) : text];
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

/** null = never customised, so the default habits apply. */
const habitDefinitionStore = createStoredValue<HabitDefinition[] | null>(
  "daymark-habit-defs",
  (raw) => Array.isArray(raw) ? normalizeHabitDefinitions(raw) : null,
  (definitions) => definitions,
  null,
);

const eventStore = createStoredValue<CalendarEvent[]>("daymark-events", normalizeEvents, (events) => events, []);
const feedStore = createStoredValue<CalendarFeed[]>("daymark-calendar-feeds", normalizeFeeds, (feeds) => feeds, []);

export const getStoredDays = habitStore.read;
export const getStoredTrackerDays = trackerStore.read;
export const getStoredTodos = todoStore.read;
export const getStoredEvents = eventStore.read;
export const getStoredFeeds = feedStore.read;

/** All habit definitions including archived ones, sorted. */
export function getStoredHabitDefinitions() {
  return habitDefinitionStore.read() ?? defaultHabits;
}

export function hasCustomHabitDefinitions() {
  return habitDefinitionStore.read() !== null;
}

export function saveHabitDefinitions(definitions: HabitDefinition[]) {
  habitDefinitionStore.write(normalizeHabitDefinitions(definitions));
  notifyChange();
}

export function saveEvents(events: CalendarEvent[]) {
  eventStore.write(normalizeEvents(events));
  notifyChange();
}

export function saveFeeds(feeds: CalendarFeed[]) {
  feedStore.write(normalizeFeeds(feeds));
  notifyChange();
}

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
  data: {
    habitDays: DayHistory<string[]>;
    trackerDays: DayHistory<TrackerValues>;
    todos: TodoItem[];
    /** undefined keeps the stored definitions, null resets them to the defaults. */
    habitDefinitions?: HabitDefinition[] | null;
    events: CalendarEvent[];
    feeds: CalendarFeed[];
  },
  userId: string,
) {
  habitStore.write(data.habitDays);
  trackerStore.write(data.trackerDays);
  todoStore.write(data.todos);
  if (data.habitDefinitions) habitDefinitionStore.write(data.habitDefinitions);
  else if (data.habitDefinitions === null) habitDefinitionStore.reset(null);
  eventStore.write(data.events);
  feedStore.write(data.feeds);
  writeStorage(cloudUserStorageKey, userId);
  notifyChange();
}

export function clearLocalHistories() {
  habitStore.reset({});
  trackerStore.reset({});
  todoStore.reset([]);
  habitDefinitionStore.reset(null);
  eventStore.reset([]);
  feedStore.reset([]);
  notifyChange();
}

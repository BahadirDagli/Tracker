/** Streaks and completion rates for habits, computed from the local history. */
import { getDateKey, getIsoWeekStart, getIsoWeekValue, parseDateKey } from "@/lib/dates";
import type { HabitDefinition } from "@/lib/tracker-config";

export type HabitHistory = Record<string, string[]>;

export function activeHabits(definitions: HabitDefinition[]) {
  return definitions.filter((habit) => !habit.archived);
}

/** Whether the habit already existed on that day. */
export function habitCountsOn(habit: HabitDefinition, dateKey: string) {
  return !habit.startDate || habit.startDate <= dateKey;
}

export function isDone(history: HabitHistory, habitId: string, dateKey: string) {
  return history[dateKey]?.includes(habitId) ?? false;
}

function shiftDays(dateKey: string, offset: number) {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + offset);
  return getDateKey(date);
}

function weekStartOf(dateKey: string) {
  return getIsoWeekStart(getIsoWeekValue(dateKey)) ?? dateKey;
}

/** Completed and scheduled habits for one day. */
export function dayProgress(definitions: HabitDefinition[], history: HabitHistory, dateKey: string) {
  const habits = activeHabits(definitions).filter((habit) => habitCountsOn(habit, dateKey));
  const done = habits.filter((habit) => isDone(history, habit.id, dateKey)).length;
  return { done, total: habits.length, ratio: habits.length ? done / habits.length : 0 };
}

function countInWeek(history: HabitHistory, habitId: string, weekStart: string, untilKey: string) {
  let count = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const key = shiftDays(weekStart, offset);
    if (key > untilKey) break;
    if (isDone(history, habitId, key)) count += 1;
  }
  return count;
}

export type Streak = { value: number; unit: "Tag" | "Woche" };

export function formatStreak({ value, unit }: Streak) {
  if (unit === "Tag") return `${value} ${value === 1 ? "Tag" : "Tage"}`;
  return `${value} ${value === 1 ? "Woche" : "Wochen"}`;
}

/**
 * Daily habits: consecutive days ending today (today may still be open).
 * Habits with a weekly target: consecutive weeks in which the target was met.
 */
export function currentStreak(habit: HabitDefinition, history: HabitHistory, todayKey: string): Streak {
  if (habit.weeklyTarget >= 7) {
    let key = isDone(history, habit.id, todayKey) ? todayKey : shiftDays(todayKey, -1);
    let value = 0;
    while (isDone(history, habit.id, key) && value < 3650) {
      value += 1;
      key = shiftDays(key, -1);
    }
    return { value, unit: "Tag" };
  }
  let weekStart = weekStartOf(todayKey);
  let value = 0;
  if (countInWeek(history, habit.id, weekStart, todayKey) >= habit.weeklyTarget) value += 1;
  weekStart = shiftDays(weekStart, -7);
  while (countInWeek(history, habit.id, weekStart, todayKey) >= habit.weeklyTarget && value < 520) {
    value += 1;
    weekStart = shiftDays(weekStart, -7);
  }
  return { value, unit: "Woche" };
}

/** Longest streak within the given days (oldest first). */
export function bestStreak(habit: HabitDefinition, history: HabitHistory, dateKeys: string[]): Streak {
  if (habit.weeklyTarget >= 7) {
    let best = 0;
    let run = 0;
    for (const key of dateKeys) {
      run = isDone(history, habit.id, key) ? run + 1 : 0;
      best = Math.max(best, run);
    }
    return { value: best, unit: "Tag" };
  }
  const lastKey = dateKeys.at(-1) ?? "";
  const weeks = [...new Set(dateKeys.map(weekStartOf))];
  let best = 0;
  let run = 0;
  for (const week of weeks) {
    run = countInWeek(history, habit.id, week, lastKey) >= habit.weeklyTarget ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { value: best, unit: "Woche" };
}

/**
 * Share of the target reached in the given days. A habit with a target of
 * 3×/week is at 100 % when it was done three times in every week.
 */
export function completionRate(habit: HabitDefinition, history: HabitHistory, dateKeys: string[]) {
  const days = dateKeys.filter((key) => habitCountsOn(habit, key));
  if (!days.length) return null;
  const done = days.filter((key) => isDone(history, habit.id, key)).length;
  const expected = (days.length * habit.weeklyTarget) / 7;
  return Math.min(1, done / Math.max(1, expected));
}

/** Done count this week for the habit, e.g. for "2/3 diese Woche". */
export function doneThisWeek(habit: HabitDefinition, history: HabitHistory, dateKey: string) {
  return countInWeek(history, habit.id, weekStartOf(dateKey), dateKey);
}

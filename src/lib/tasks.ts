/**
 * Ticket helpers for the tasks tab: status and priority metadata, due dates,
 * sorting and filters. Inspired by issue trackers such as Jira and Linear.
 */
import { formatIsoWeek, formatters, getDateKey, parseDateKey } from "@/lib/dates";
import type { TodoItem, TodoPriority, TodoStatus } from "@/lib/local-store";

export const statusMeta: Record<TodoStatus, { label: string; short: string; hint: string }> = {
  backlog: { label: "Backlog", short: "Backlog", hint: "Irgendwann, noch nicht eingeplant" },
  todo: { label: "Zu erledigen", short: "To do", hint: "Als Nächstes dran" },
  in_progress: { label: "In Arbeit", short: "In Arbeit", hint: "Gerade dabei" },
  done: { label: "Erledigt", short: "Erledigt", hint: "Abgeschlossen" },
};

export const priorityMeta: Record<TodoPriority, { label: string; color: string }> = {
  0: { label: "Keine Priorität", color: "var(--muted)" },
  1: { label: "Dringend", color: "#e5484d" },
  2: { label: "Hoch", color: "#f47230" },
  3: { label: "Mittel", color: "#d28e05" },
  4: { label: "Niedrig", color: "#257de0" },
};

/** Urgent first, "no priority" last. */
export const priorityOrder: TodoPriority[] = [1, 2, 3, 4, 0];

export function ticketKey(item: Pick<TodoItem, "number">) {
  return `T-${item.number}`;
}

const labelPalette = ["#257de0", "#f47230", "#00b894", "#6a4ce2", "#ee7fac", "#d28e05", "#2f5d48", "#0ea5b7"];

export function labelColor(label: string) {
  let hash = 0;
  for (const char of label.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return labelPalette[hash % labelPalette.length];
}

/** Last day the ticket is due: the date itself, or the Sunday of its week. */
export function dueEndKey(item: TodoItem) {
  if (item.scope === "day") return item.dateKey;
  if (item.scope === "week" && item.weekStart) {
    const sunday = parseDateKey(item.weekStart);
    sunday.setDate(sunday.getDate() + 6);
    return getDateKey(sunday);
  }
  return null;
}

export function isOverdue(item: TodoItem, todayKey: string) {
  const end = dueEndKey(item);
  return !item.completed && end !== null && end < todayKey;
}

export type DueInfo = { label: string; tone: "overdue" | "today" | "soon" | "normal" | "none" };

export function dueInfo(item: TodoItem, todayKey: string): DueInfo {
  if (item.scope === "none") return { label: "Kein Datum", tone: "none" };
  const end = dueEndKey(item)!;
  const days = Math.round((parseDateKey(end).getTime() - parseDateKey(todayKey).getTime()) / 86_400_000);
  if (item.scope === "week" && item.weekStart) {
    const label = formatIsoWeek(item.weekStart).split(" / ")[0];
    if (item.completed) return { label, tone: "normal" };
    if (days < 0) return { label: `${label} · überfällig`, tone: "overdue" };
    return { label: item.weekStart <= todayKey ? `${label} · diese Woche` : label, tone: item.weekStart <= todayKey ? "soon" : "normal" };
  }
  if (item.completed) return { label: formatters.dayMonthShort.format(parseDateKey(end)), tone: "normal" };
  if (days < 0) return { label: days === -1 ? "Seit gestern" : `Seit ${-days} Tagen`, tone: "overdue" };
  if (days === 0) return { label: "Heute", tone: "today" };
  if (days === 1) return { label: "Morgen", tone: "soon" };
  if (days < 7) return { label: formatters.weekdayDayMonth.format(parseDateKey(end)), tone: "soon" };
  return { label: formatters.dayMonthShort.format(parseDateKey(end)), tone: "normal" };
}

/** Priority first, then the earliest due date, then the oldest ticket. */
export function compareTickets(first: TodoItem, second: TodoItem) {
  const priority = priorityOrder.indexOf(first.priority) - priorityOrder.indexOf(second.priority);
  if (priority) return priority;
  const firstDue = dueEndKey(first) ?? "9999";
  const secondDue = dueEndKey(second) ?? "9999";
  return firstDue.localeCompare(secondDue) || first.number - second.number;
}

export type TicketFilter = "all" | "today" | "week" | "overdue" | "nodate";

export const ticketFilters: readonly (readonly [TicketFilter, string])[] = [
  ["all", "Alle"],
  ["today", "Heute"],
  ["week", "Diese Woche"],
  ["overdue", "Überfällig"],
  ["nodate", "Ohne Datum"],
];

export function matchesFilter(item: TodoItem, filter: TicketFilter, todayKey: string, weekStart: string) {
  const end = dueEndKey(item);
  switch (filter) {
    case "all": return true;
    case "today": return (item.scope === "day" && item.dateKey === todayKey) || (!item.completed && end !== null && end < todayKey);
    case "week": {
      if (item.scope === "week") return item.weekStart === weekStart;
      const sunday = parseDateKey(weekStart);
      sunday.setDate(sunday.getDate() + 6);
      return item.scope === "day" && item.dateKey! >= weekStart && item.dateKey! <= getDateKey(sunday);
    }
    case "overdue": return isOverdue(item, todayKey);
    case "nodate": return item.scope === "none";
  }
}

export function matchesSearch(item: TodoItem, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return item.title.toLowerCase().includes(needle)
    || item.description.toLowerCase().includes(needle)
    || ticketKey(item).toLowerCase() === needle
    || item.labels.some((label) => label.toLowerCase().includes(needle));
}

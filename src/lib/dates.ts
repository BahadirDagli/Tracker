/** Date keys are local calendar dates in the form YYYY-MM-DD. */
export const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKeyFormat(value: unknown): value is string {
  return typeof value === "string" && DATE_KEY_PATTERN.test(value);
}

export function getDateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Parses a date key at local noon, which avoids DST edge cases. */
export function parseDateKey(dateKey: string) {
  return new Date(`${dateKey}T12:00:00`);
}

export function getBerlinDateKey(offsetDays = 0) {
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

export function getMonthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** Returns the date keys of the `count` days ending with `endDate` (inclusive), oldest first. */
export function getDateKeysEndingAt(endDate: Date, count: number) {
  return Array.from({ length: count }, (_, index) =>
    getDateKey(new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() - count + index + 1)),
  );
}

export function getIsoWeekValue(dateKey: string) {
  const date = parseDateKey(dateKey);
  const mondayOffset = (date.getDay() + 6) % 7;
  const thursday = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 3 - mondayOffset);
  const weekYear = thursday.getFullYear();
  const januaryFourth = new Date(weekYear, 0, 4);
  const firstMonday = new Date(weekYear, 0, januaryFourth.getDate() - ((januaryFourth.getDay() + 6) % 7));
  const weekNumber = 1 + Math.round((new Date(weekYear, thursday.getMonth(), thursday.getDate()).getTime() - firstMonday.getTime()) / 604_800_000);
  return `${weekYear}-W${String(weekNumber).padStart(2, "0")}`;
}

export function getIsoWeekStart(weekValue: string) {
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

export function formatIsoWeek(weekStart: string) {
  const value = getIsoWeekValue(weekStart);
  const [, year, week] = /^(\d{4})-W(\d{2})$/.exec(value) ?? [];
  return `KW ${week ?? "—"} / ${year ?? "—"}`;
}

/** Shared German formatters, created once instead of on every render. */
export const formatters = {
  weekdayShort: new Intl.DateTimeFormat("de-DE", { weekday: "short" }),
  weekdayDay: new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit" }),
  dayMonthShort: new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short" }),
  dayMonthYearShort: new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", year: "numeric" }),
  dayMonthNumeric: new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit" }),
  weekdayDayMonth: new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "short" }),
  weekdayFullDate: new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "long", year: "numeric" }),
  weekdayShortDate: new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }),
  monthYear: new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" }),
  time: new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" }),
};

/** Two-letter German weekday abbreviation, e.g. "Mo". */
export function getWeekdayAbbreviation(date: Date) {
  return formatters.weekdayShort.format(date).replace(".", "").slice(0, 2);
}

export function formatNumber(value: number | null, digits = 1) {
  return value === null ? "—" : new Intl.NumberFormat("de-DE", { maximumFractionDigits: digits }).format(value);
}

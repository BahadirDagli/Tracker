/**
 * "Abnehmen fürs Bouldern": energy needs, day targets, weight trend and the
 * rules for suggestions. Only calculations, no storage (see cut-store.ts).
 * Weight, calories and macros come from the normal daily values.
 */
import { getIsoWeekStart, getIsoWeekValue, isDateKeyFormat, getDateKey, parseDateKey } from "@/lib/dates";
import type { TrackerValues } from "@/lib/tracker-config";

/** Never suggest more than this deficit per day. */
export const MAX_DEFICIT = 500;
/** Deficit behind the suggested target: about 0.4 kg per week. */
const SUGGESTED_DEFICIT = 450;
export const REVIEW_DAYS = 14;
export const COMP_DAYS = 7;
export const PAUSE_DAYS = 7;
/** Weigh-ins a 7-day average needs before the app acts on it. */
export const MIN_WEIGH_INS = 3;
export const LOSS_RANGE = { min: 0.3, max: 0.6 };
export const EVENT_NAME = "Boulder Bundesliga Malmsheim";
export const EVENT_WINDOW = { from: "2027-02-06", to: "2027-03-21" };

export type Sex = "male" | "female";
export type ActivityId = "sitting" | "light" | "active" | "physical";

/** Everyday life without sport; training is added separately. */
export const activityLevels: { id: ActivityId; label: string; hint: string; factor: number }[] = [
  { id: "sitting", label: "Meist sitzend", hint: "Büro oder Uni, unter 5.000 Schritte", factor: 1.3 },
  { id: "light", label: "Etwas Bewegung", hint: "5.000 bis 8.000 Schritte", factor: 1.4 },
  { id: "active", label: "Viel auf den Beinen", hint: "über 8.000 Schritte", factor: 1.5 },
  { id: "physical", label: "Körperliche Arbeit", hint: "zum Beispiel Bau, Lager oder Pflege", factor: 1.7 },
];

/** Metabolic equivalents including the breaks of a normal session. */
const MET = { boulder: 5, strength: 3.5 };

export type CutSettings = {
  startDate: string;
  startWeight: number;
  goalDate: string;
  /** Reaching the lower end switches to holding the weight. */
  targetMin: number;
  targetMax: number;
  heightCm: number;
  age: number | null;
  sex: Sex | null;
  activity: ActivityId | null;
  /** Weekly goal. */
  boulderPerWeek: number;
  /** Usual sessions per week for the calorie formula, e.g. 1.5 for "once or twice". */
  boulderUsual: number;
  boulderMinutes: number;
  strengthPerWeek: number;
  strengthMinutes: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  meals: number;
  /** Calories without a deficit: diet break and holding. */
  maintainKcal: number;
  /** Calories in the comp week. */
  compKcal: number;
  compDate: string | null;
  /** Set when the user goes back to losing weight after holding. */
  resumedAt: string | null;
};

export const PROTEIN_RANGE = { min: 140, max: 175 };

export const defaultCutSettings: CutSettings = {
  startDate: "2026-12-28",
  startWeight: 79,
  goalDate: "2027-03-14",
  targetMin: 74,
  targetMax: 75,
  heightCm: 175,
  age: null,
  sex: null,
  activity: null,
  boulderPerWeek: 2,
  boulderUsual: 1.5,
  boulderMinutes: 120,
  strengthPerWeek: 2,
  strengthMinutes: 60,
  kcal: 2250,
  protein: 160,
  carbs: 240,
  fat: 70,
  meals: 4,
  maintainKcal: 2650,
  compKcal: 2650,
  compDate: null,
  resumedAt: null,
};

/** Allowed range per number, used by the form and when reading stored data. */
export const settingLimits = {
  startWeight: [40, 200], targetMin: [40, 200], targetMax: [40, 200], heightCm: [130, 220], age: [18, 90],
  boulderPerWeek: [0, 7], boulderUsual: [0, 7], boulderMinutes: [15, 360], strengthPerWeek: [0, 7], strengthMinutes: [15, 240],
  kcal: [1200, 6000], protein: [40, 400], carbs: [40, 900], fat: [20, 300], meals: [3, 5], maintainKcal: [1200, 6000], compKcal: [1200, 6000],
} as const satisfies Partial<Record<keyof CutSettings, readonly [number, number]>>;

export type NumericSetting = keyof typeof settingLimits;

export function inLimits(field: NumericSetting, value: unknown): value is number {
  const [min, max] = settingLimits[field];
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

/** Lowest target weight the app accepts (BMI 18.5). */
export function minHealthyWeight(heightCm: number) {
  return Math.ceil(18.5 * (heightCm / 100) ** 2 * 10) / 10;
}

export type CheckinValues = { energy: number; sleep: number; strength: number };
export type ReviewData = { type: "kcal" | "fatigue"; accepted: boolean; rate: number | null; from: number; to: number };

type EntryBase = { id: string; dateKey: string; updatedAt: string };
export type SettingsEntry = EntryBase & { kind: "settings"; data: CutSettings };
/** dateKey is the Monday of the rated week. */
export type CheckinEntry = EntryBase & { kind: "checkin"; data: CheckinValues };
/** A calorie check (dateKey = day) or an answered recovery warning (dateKey = Monday of the week). */
export type ReviewEntry = EntryBase & { kind: "review"; data: ReviewData };
/** Diet break from dateKey to `until`, both included. */
export type PauseEntry = EntryBase & { kind: "pause"; data: { until: string } };
/** Training ticked by hand, without a detailed log. */
export type TrainingEntry = EntryBase & { kind: "training"; data: { strength: boolean; boulder: boolean } };
/** Something eaten on dateKey. The day total in daily_entries is kept separately. */
export type MealEntry = EntryBase & { kind: "meal"; data: MealData };
export type CutEntry = SettingsEntry | CheckinEntry | ReviewEntry | PauseEntry | TrainingEntry | MealEntry;

export type MealSlot = "morning" | "noon" | "evening" | "snack";
export const mealSlots: { id: MealSlot; label: string }[] = [
  { id: "morning", label: "Morgens" },
  { id: "noon", label: "Mittags" },
  { id: "evening", label: "Abends" },
  { id: "snack", label: "Snacks" },
];

export type Nutrients = { kcal: number; protein: number; carbs: number; fat: number };
export const nutrientFields = ["kcal", "protein", "carbs", "fat"] as const satisfies readonly (keyof Nutrients)[];
export const MEAL_NAME_MAX = 120;
export type MealData = Nutrients & {
  slot: MealSlot;
  name: string;
  /** The time of day was only estimated when the meal was added. */
  slotGuessed: boolean;
  /** Keeps the order when a meal is edited later. */
  addedAt: string;
};

export function sumNutrients(items: Nutrients[]): Nutrients {
  const total = (field: keyof Nutrients) => Math.round(items.reduce((sum, item) => sum + item[field], 0) * 10) / 10;
  return { kcal: total("kcal"), protein: total("protein"), carbs: total("carbs"), fat: total("fat") };
}

/** Meals of each day in the order they were added. */
export function mealsByDay(entries: CutEntry[]) {
  const days = new Map<string, MealEntry[]>();
  for (const entry of entries) {
    if (entry.kind === "meal") days.set(entry.dateKey, [...(days.get(entry.dateKey) ?? []), entry]);
  }
  days.forEach((meals) => meals.sort((first, second) => first.data.addedAt.localeCompare(second.data.addedAt)));
  return days;
}

function normalizeSettings(value: Record<string, unknown>): CutSettings {
  const result: CutSettings = { ...defaultCutSettings };
  for (const field of Object.keys(settingLimits) as NumericSetting[]) {
    if (inLimits(field, value[field])) result[field] = value[field];
  }
  if (isDateKeyFormat(value.startDate)) result.startDate = value.startDate;
  if (isDateKeyFormat(value.goalDate)) result.goalDate = value.goalDate;
  if (isDateKeyFormat(value.compDate)) result.compDate = value.compDate;
  if (isDateKeyFormat(value.resumedAt)) result.resumedAt = value.resumedAt;
  if (value.sex === "male" || value.sex === "female") result.sex = value.sex;
  result.activity = activityLevels.find((level) => level.id === value.activity)?.id ?? null;
  return result;
}

export function normalizeCutEntries(value: unknown): CutEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): CutEntry[] => {
    if (!raw || typeof raw !== "object") return [];
    const entry = raw as Record<string, unknown>;
    if (typeof entry.id !== "string" || !isDateKeyFormat(entry.dateKey) || !entry.data || typeof entry.data !== "object") return [];
    const base = { id: entry.id, dateKey: entry.dateKey, updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : "" };
    const data = entry.data as Record<string, unknown>;
    if (entry.kind === "settings") return [{ ...base, kind: "settings", data: normalizeSettings(data) }];
    if (entry.kind === "checkin") {
      const rating = (field: unknown) => typeof field === "number" && field >= 1 && field <= 5 ? Math.round(field) : null;
      const [energy, sleep, strength] = [rating(data.energy), rating(data.sleep), rating(data.strength)];
      return energy && sleep && strength ? [{ ...base, kind: "checkin", data: { energy, sleep, strength } }] : [];
    }
    if (entry.kind === "review") {
      const number = (field: unknown) => typeof field === "number" && Number.isFinite(field) ? field : 0;
      return [{ ...base, kind: "review", data: { type: data.type === "fatigue" ? "fatigue" : "kcal", accepted: data.accepted === true, rate: typeof data.rate === "number" ? data.rate : null, from: number(data.from), to: number(data.to) } }];
    }
    if (entry.kind === "pause") return isDateKeyFormat(data.until) ? [{ ...base, kind: "pause", data: { until: data.until } }] : [];
    if (entry.kind === "meal") {
      const slot = mealSlots.find((option) => option.id === data.slot)?.id;
      const name = typeof data.name === "string" ? data.name.trim().slice(0, MEAL_NAME_MAX) : "";
      const amount = (field: unknown) => typeof field === "number" && Number.isFinite(field) && field > 0 ? Math.min(field, 20_000) : 0;
      if (!slot || !name) return [];
      return [{ ...base, kind: "meal", data: {
        slot, name, slotGuessed: data.slotGuessed === true, addedAt: typeof data.addedAt === "string" ? data.addedAt : "",
        kcal: amount(data.kcal), protein: amount(data.protein), carbs: amount(data.carbs), fat: amount(data.fat),
      } }];
    }
    if (entry.kind === "training") return [{ ...base, kind: "training", data: { strength: data.strength === true, boulder: data.boulder === true } }];
    return [];
  });
}

/** Everything the area needs, sorted out of the flat entry list. */
export function groupEntries(entries: CutEntry[]) {
  const newest = [...entries].sort((first, second) => (Date.parse(second.updatedAt) || 0) - (Date.parse(first.updatedAt) || 0));
  const checkins = new Map<string, CheckinEntry>();
  const training = new Map<string, TrainingEntry>();
  for (const entry of newest) {
    if (entry.kind === "checkin" && !checkins.has(entry.dateKey)) checkins.set(entry.dateKey, entry);
    if (entry.kind === "training" && !training.has(entry.dateKey)) training.set(entry.dateKey, entry);
  }
  const byDate = (first: CutEntry, second: CutEntry) => second.dateKey.localeCompare(first.dateKey);
  return {
    settingsEntry: newest.find((entry): entry is SettingsEntry => entry.kind === "settings") ?? null,
    checkins,
    training,
    reviews: newest.filter((entry): entry is ReviewEntry => entry.kind === "review").sort(byDate),
    pauses: newest.filter((entry): entry is PauseEntry => entry.kind === "pause").sort(byDate),
  };
}

/* ------------------------------------------------------------------ */
/* Dates and daily values                                              */
/* ------------------------------------------------------------------ */

export function addDays(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + days);
  return getDateKey(date);
}

export function daysBetween(from: string, to: string) {
  return Math.round((parseDateKey(to).getTime() - parseDateKey(from).getTime()) / 86_400_000);
}

export function weekStartOf(dateKey: string) {
  return getIsoWeekStart(getIsoWeekValue(dateKey)) ?? dateKey;
}

export type Trackers = Record<string, TrackerValues>;

export function dayValue(trackers: Trackers, dateKey: string, field: "weight" | "kcal" | "protein" | "carbs" | "fat" | "sleep_quality") {
  const raw = trackers[dateKey]?.[field] ?? "";
  if (raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Average of the logged values in the `days` days ending with `endKey`. */
export function averageOver(trackers: Trackers, endKey: string, field: Parameters<typeof dayValue>[2], days = 7) {
  let sum = 0;
  let count = 0;
  for (let offset = 0; offset < days; offset += 1) {
    const value = dayValue(trackers, addDays(endKey, -offset), field);
    if (value !== null) { sum += value; count += 1; }
  }
  return { value: count ? sum / count : null, count };
}

/** Kilograms lost per week: previous 7-day average minus the current one. */
export function weeklyLoss(trackers: Trackers, endKey: string) {
  const current = averageOver(trackers, endKey, "weight");
  const before = averageOver(trackers, addDays(endKey, -7), "weight");
  const enough = current.count >= MIN_WEIGH_INS && before.count >= MIN_WEIGH_INS;
  return {
    current,
    before,
    loss: enough && current.value !== null && before.value !== null ? Math.round((before.value - current.value) * 100) / 100 : null,
  };
}

/** Weight on the straight line from the start weight to the middle of the target range. */
export function plannedWeight(settings: CutSettings, dateKey: string) {
  const goal = (settings.targetMin + settings.targetMax) / 2;
  const total = Math.max(1, daysBetween(settings.startDate, settings.goalDate));
  const progress = Math.max(0, Math.min(1, daysBetween(settings.startDate, dateKey) / total));
  return settings.startWeight + (goal - settings.startWeight) * progress;
}

/* ------------------------------------------------------------------ */
/* Energy needs                                                        */
/* ------------------------------------------------------------------ */

export type EnergyNeeds = {
  /** Resting metabolic rate (Mifflin-St Jeor). */
  resting: number;
  /** Everyday movement on top of the resting rate. */
  everyday: number;
  /** Training, averaged over the week. */
  training: number;
  maintenance: number;
  /** Lowest target with a deficit of at most 500 kcal. */
  floor: number;
  suggested: number;
};

export function energyNeeds(settings: CutSettings, weightKg: number): EnergyNeeds | null {
  const level = activityLevels.find((entry) => entry.id === settings.activity);
  if (!settings.age || !settings.sex || !level) return null;
  const resting = 10 * weightKg + 6.25 * settings.heightCm - 5 * settings.age + (settings.sex === "male" ? 5 : -161);
  // One MET is already part of the everyday calories.
  const perWeek = (sessions: number, minutes: number, met: number) => sessions * (minutes / 60) * (met - 1) * weightKg;
  const training = (perWeek(settings.boulderUsual, settings.boulderMinutes, MET.boulder) + perWeek(settings.strengthPerWeek, settings.strengthMinutes, MET.strength)) / 7;
  const maintenance = Math.round((resting * level.factor + training) / 10) * 10;
  return {
    resting: Math.round(resting),
    everyday: Math.round(resting * (level.factor - 1)),
    training: Math.round(training),
    maintenance,
    floor: maintenance - MAX_DEFICIT,
    suggested: maintenance - SUGGESTED_DEFICIT,
  };
}

/** Changes the calorie target; carbohydrates take the difference, protein and fat stay. */
export function withKcal(settings: CutSettings, kcal: number): CutSettings {
  return { ...settings, kcal, carbs: carbsFor(settings, kcal) };
}

function carbsFor(settings: CutSettings, kcal: number) {
  const [min, max] = settingLimits.carbs;
  return Math.max(min, Math.min(max, Math.round((settings.carbs + (kcal - settings.kcal) / 4) / 5) * 5));
}

/* ------------------------------------------------------------------ */
/* Phases                                                              */
/* ------------------------------------------------------------------ */

export type CutPhase = "deficit" | "comp" | "pause" | "hold";

/** First day on which the 7-day average reached the lower target weight. */
export function holdStart(settings: CutSettings, trackers: Trackers, todayKey: string) {
  const from = settings.resumedAt && settings.resumedAt > settings.startDate ? settings.resumedAt : settings.startDate;
  for (let key = from; key <= todayKey; key = addDays(key, 1)) {
    const average = averageOver(trackers, key, "weight");
    if (average.value !== null && average.count >= MIN_WEIGH_INS && average.value <= settings.targetMin) return key;
  }
  return null;
}

export function phaseOn(settings: CutSettings, pauses: PauseEntry[], holdSince: string | null, dateKey: string): CutPhase {
  if (settings.compDate && dateKey >= addDays(settings.compDate, -COMP_DAYS) && dateKey <= settings.compDate) return "comp";
  if (holdSince && dateKey >= holdSince) return "hold";
  if (pauses.some((pause) => dateKey >= pause.dateKey && dateKey <= pause.data.until)) return "pause";
  return "deficit";
}

export type DayTargets = { kcal: number; protein: number; carbs: number; fat: number };

export function targetsFor(settings: CutSettings, phase: CutPhase): DayTargets {
  const kcal = phase === "deficit" ? settings.kcal : phase === "comp" ? settings.compKcal : settings.maintainKcal;
  return { kcal, protein: settings.protein, carbs: carbsFor(settings, kcal), fat: settings.fat };
}

/* ------------------------------------------------------------------ */
/* Calorie check every two weeks                                       */
/* ------------------------------------------------------------------ */

export type KcalReview =
  | { status: "off" }
  | { status: "waiting"; dueDate: string }
  | { status: "missing"; current: number; before: number }
  | { status: "ready"; loss: number; from: number; to: number; verdict: "slow" | "fast" | "ok" | "limit" };

export function kcalReview({ settings, trackers, reviews, pauses, phase, maintenance, todayKey }: {
  settings: CutSettings;
  trackers: Trackers;
  reviews: ReviewEntry[];
  pauses: PauseEntry[];
  /** Phase of today. */
  phase: CutPhase;
  maintenance: number;
  todayKey: string;
}): KcalReview {
  if (phase !== "deficit") return { status: "off" };
  // Both compared weeks must lie in the same stretch of deficit, so breaks restart the 14 days.
  const anchors = [
    settings.startDate,
    settings.resumedAt,
    ...reviews.filter((review) => review.data.type === "kcal").map((review) => review.dateKey),
    ...pauses.map((pause) => addDays(pause.data.until, 1)),
    settings.compDate && addDays(settings.compDate, 1),
  ].filter((key): key is string => Boolean(key) && key! <= todayKey);
  const anchor = anchors.sort().at(-1) ?? settings.startDate;
  const dueDate = addDays(anchor, REVIEW_DAYS);
  if (todayKey < dueDate) return { status: "waiting", dueDate };

  const { loss, current, before } = weeklyLoss(trackers, todayKey);
  if (loss === null) return { status: "missing", current: current.count, before: before.count };
  const from = settings.kcal;
  if (loss < LOSS_RANGE.min) {
    // Whole tens, between 100 and 200 kcal, and never below the 500 kcal deficit.
    const to = Math.max(from - stepFor(LOSS_RANGE.min - loss), Math.ceil((maintenance - MAX_DEFICIT) / 10) * 10, settingLimits.kcal[0]);
    return from - to >= 100 ? { status: "ready", loss, from, to, verdict: "slow" } : { status: "ready", loss, from, to: from, verdict: "limit" };
  }
  if (loss > LOSS_RANGE.max) return { status: "ready", loss, from, to: from + stepFor(loss - LOSS_RANGE.max), verdict: "fast" };
  return { status: "ready", loss, from, to: from, verdict: "ok" };
}

/** 100, 150 or 200 kcal, depending on how far the loss is outside the range. */
function stepFor(distance: number) {
  return distance <= 0.1 ? 100 : distance <= 0.2 ? 150 : 200;
}

/* ------------------------------------------------------------------ */
/* Weekly check-in                                                     */
/* ------------------------------------------------------------------ */

/** The week to rate: from Sunday on the running week, before that the last one. */
export function checkinWeek(settings: CutSettings, todayKey: string) {
  const current = weekStartOf(todayKey);
  const week = parseDateKey(todayKey).getDay() === 0 ? current : addDays(current, -7);
  return week >= weekStartOf(settings.startDate) ? week : null;
}

export function checkinAverage({ energy, sleep, strength }: CheckinValues) {
  return (energy + sleep + strength) / 3;
}

/** A bad week: average of 2.5 or less, or at least two of three ratings at 1 or 2. */
export function isBadWeek(values: CheckinValues) {
  return checkinAverage(values) <= 2.5 || [values.energy, values.sleep, values.strength].filter((value) => value <= 2).length >= 2;
}

/** Monday of the second bad week in a row that has not been answered yet. */
export function fatigueWeek(checkins: Map<string, CheckinEntry>, reviews: ReviewEntry[], todayKey: string) {
  const current = weekStartOf(todayKey);
  const week = checkins.has(current) ? current : addDays(current, -7);
  const pair = [checkins.get(week), checkins.get(addDays(week, -7))];
  if (!pair.every((entry) => entry && isBadWeek(entry.data))) return null;
  return reviews.some((review) => review.data.type === "fatigue" && review.dateKey === week) ? null : week;
}

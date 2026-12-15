import {
  Apple,
  BedDouble,
  BookOpen,
  Brain,
  CloudDrizzle,
  CloudLightning,
  CloudMoon,
  Coffee,
  Droplets,
  Dumbbell,
  Footprints,
  Frown,
  Annoyed,
  Hand,
  Heart,
  Laugh,
  Leaf,
  Meh,
  Moon,
  MoonStar,
  Music,
  PenLine,
  Pill,
  Smartphone,
  Smile,
  Sparkles,
  Sun,
  Target,
  type LucideIcon,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/* Habits                                                              */
/* ------------------------------------------------------------------ */

export const habitIcons = {
  pill: Pill,
  dumbbell: Dumbbell,
  footprints: Footprints,
  sparkles: Sparkles,
  bed: BedDouble,
  droplets: Droplets,
  book: BookOpen,
  brain: Brain,
  apple: Apple,
  coffee: Coffee,
  heart: Heart,
  leaf: Leaf,
  moon: Moon,
  sun: Sun,
  music: Music,
  pen: PenLine,
  phone: Smartphone,
  target: Target,
  hand: Hand,
} as const satisfies Record<string, LucideIcon>;

export type HabitIconKey = keyof typeof habitIcons;

export function isHabitIconKey(value: unknown): value is HabitIconKey {
  return typeof value === "string" && value in habitIcons;
}

export type HabitDefinition = {
  /** Stable id stored in daily_entries.completed_habits. The five original habits use their name as id. */
  id: string;
  name: string;
  detail: string;
  icon: HabitIconKey;
  /** How many days per week the habit should be done (1–7). */
  weeklyTarget: number;
  sortOrder: number;
  archived: boolean;
  /** Local date key from which the habit counts in statistics; empty = always. */
  startDate: string;
  updatedAt: string;
};

export const HABIT_NAME_MAX = 40;
export const HABIT_DETAIL_MAX = 80;
export const HABIT_ID_MAX = 64;

/** The habits every account starts with. Their ids match the old fixed names, so history stays intact. */
export const defaultHabits: HabitDefinition[] = [
  { id: "Sups", name: "Sups", detail: "Supplements einnehmen", icon: "pill" },
  { id: "Sport", name: "Sport", detail: "Bewegung für den Körper", icon: "dumbbell" },
  { id: "Walk", name: "Walk", detail: "Eine Runde an der frischen Luft", icon: "footprints" },
  { id: "Stretch", name: "Stretch", detail: "Kurz dehnen und durchatmen", icon: "sparkles" },
  { id: "Bed", name: "Bed", detail: "Rechtzeitig zur Ruhe kommen", icon: "bed" },
].map((habit, index) => ({ ...habit, icon: habit.icon as HabitIconKey, weeklyTarget: 7, sortOrder: index, archived: false, startDate: "", updatedAt: "" }));

/* ------------------------------------------------------------------ */
/* Daily values                                                        */
/* ------------------------------------------------------------------ */

/** Values stored as numbers in public.daily_entries. */
export const numericFields = ["weight", "sleep", "kcal", "protein", "carbs", "fat", "mood", "sleep_quality"] as const;
/** Columns added by migration 004; older databases do not have them yet. */
export const extendedFields = ["mood", "note"] as const;
/** Column added by migration 009 (sleep rating). */
export const sleepRatingFields = ["sleep_quality"] as const;
export const trackerFields = [...numericFields, "note"] as const;
export type NumericField = (typeof numericFields)[number];
export type TrackerField = (typeof trackerFields)[number];
export type TrackerValues = Record<TrackerField, string>;

export const NOTE_MAX = 2000;

export const emptyTrackerValues: TrackerValues = Object.freeze({
  weight: "",
  sleep: "",
  kcal: "",
  protein: "",
  carbs: "",
  fat: "",
  mood: "",
  sleep_quality: "",
  note: "",
});

/** Daily values that get their own input, card and chart. */
export const mainMetrics = [
  {
    field: "weight", label: "Gewicht", unit: "kg", chart: "area", digits: 1,
    input: { hint: "kg", ariaLabel: "Gewicht in Kilogramm", step: "0.1", inputMode: "decimal" },
  },
  {
    field: "sleep", label: "Schlaf", unit: "Std.", chart: "bar", digits: 1,
    input: { hint: "Std.", ariaLabel: "Schlafdauer in Stunden", step: "0.1", max: "24", inputMode: "decimal" },
  },
  {
    field: "kcal", label: "Kalorien", unit: "kcal", chart: "bar", digits: 0,
    input: { hint: "kcal", ariaLabel: "Kalorien in Kilokalorien", step: "1", inputMode: "numeric" },
  },
] as const satisfies readonly {
  field: NumericField;
  label: string;
  unit: string;
  chart: "area" | "bar";
  digits: number;
  input: { hint: string; ariaLabel: string; step: string; max?: string; inputMode: "decimal" | "numeric" };
}[];

/** Macro nutrients, all in grams. */
export const macroMetrics = [
  { field: "protein", label: "Protein", short: "P", color: "var(--chart-2)" },
  { field: "carbs", label: "Kohlenhydrate", short: "K", color: "var(--chart-3)" },
  { field: "fat", label: "Fett", short: "F", color: "var(--chart-4)" },
] as const satisfies readonly { field: NumericField; label: string; short: string; color: string }[];

export type MacroField = (typeof macroMetrics)[number]["field"];

export type RatingOption = { value: number; label: string; icon: LucideIcon };

export const moodOptions: readonly RatingOption[] = [
  { value: 1, label: "Schlecht", icon: Frown },
  { value: 2, label: "Mäßig", icon: Annoyed },
  { value: 3, label: "Okay", icon: Meh },
  { value: 4, label: "Gut", icon: Smile },
  { value: 5, label: "Super", icon: Laugh },
];

export const sleepQualityOptions: readonly RatingOption[] = [
  { value: 1, label: "Schlecht", icon: CloudLightning },
  { value: 2, label: "Unruhig", icon: CloudDrizzle },
  { value: 3, label: "Okay", icon: CloudMoon },
  { value: 4, label: "Gut", icon: Moon },
  { value: 5, label: "Erholt", icon: MoonStar },
];

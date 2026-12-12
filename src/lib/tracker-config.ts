import { BedDouble, Dumbbell, Footprints, Pill, Sparkles } from "lucide-react";

/**
 * Habit definitions. Keep the names in sync with the check constraint on
 * public.daily_entries.completed_habits (supabase/migrations).
 */
export const habits = [
  { name: "Sups", detail: "Supplements einnehmen", Icon: Pill },
  { name: "Sport", detail: "Bewegung für den Körper", Icon: Dumbbell },
  { name: "Walk", detail: "Eine Runde an der frischen Luft", Icon: Footprints },
  { name: "Stretch", detail: "Kurz dehnen und durchatmen", Icon: Sparkles },
  { name: "Bed", detail: "Rechtzeitig zur Ruhe kommen", Icon: BedDouble },
];

export const habitNames = new Set(habits.map(({ name }) => name));

export const trackerFields = ["weight", "sleep", "kcal", "protein", "carbs", "fat"] as const;
export type TrackerField = (typeof trackerFields)[number];
export type TrackerValues = Record<TrackerField, string>;

export const emptyTrackerValues: TrackerValues = Object.freeze({
  weight: "",
  sleep: "",
  kcal: "",
  protein: "",
  carbs: "",
  fat: "",
});

/** Daily values that get their own input, card and chart. */
export const mainMetrics = [
  {
    field: "weight", label: "Gewicht", unit: "kg", chartColor: "#294b3c",
    input: { hint: "kg", ariaLabel: "Gewicht in Kilogramm", step: "0.1", inputMode: "decimal" },
  },
  {
    field: "sleep", label: "Schlaf", unit: "Std.", chartColor: "#68876f",
    input: { hint: "Std. · manuell oder Apple Health", ariaLabel: "Schlafdauer in Stunden", step: "0.1", max: "24", inputMode: "decimal" },
  },
  {
    field: "kcal", label: "Kalorien", unit: "kcal", chartColor: "#9cae64",
    input: { hint: "kcal", ariaLabel: "Kalorien in Kilokalorien", step: "1", inputMode: "numeric" },
  },
] as const satisfies readonly {
  field: TrackerField;
  label: string;
  unit: string;
  chartColor: string;
  input: { hint: string; ariaLabel: string; step: string; max?: string; inputMode: "decimal" | "numeric" };
}[];

/** Macro nutrients, all in grams. */
export const macroMetrics = [
  { field: "protein", label: "Protein" },
  { field: "carbs", label: "Kohlenhydrate" },
  { field: "fat", label: "Fett" },
] as const satisfies readonly { field: TrackerField; label: string }[];

export type MacroField = (typeof macroMetrics)[number]["field"];

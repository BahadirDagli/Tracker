"use client";

import { useState } from "react";
import { Cookie, Moon, Plus, Sun, Sunrise, Utensils, type LucideIcon } from "lucide-react";
import { inputClass, primaryButton } from "@/components/cut/cut-forms";
import { Card, CardHeader, SegmentedControl, Sheet } from "@/components/ui/card";
import {
  addDays,
  dayValue,
  mealsByDay,
  mealSlots,
  nutrientFields,
  sumNutrients,
  weekStartOf,
  MEAL_NAME_MAX,
  type CutEntry,
  type MealEntry,
  type MealSlot,
  type Nutrients,
  type Trackers,
} from "@/lib/cut";
import { formatNumber, formatters, parseDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const slotIcons: Record<MealSlot, LucideIcon> = { morning: Sunrise, noon: Sun, evening: Moon, snack: Cookie };
const nutrientLabels: Record<keyof Nutrients, string> = { kcal: "Kalorien (kcal)", protein: "Protein (g)", carbs: "Kohlenhydrate (g)", fat: "Fett (g)" };
const macroText = (value: Nutrients) => `P ${formatNumber(value.protein, 0)} · K ${formatNumber(value.carbs, 0)} · F ${formatNumber(value.fat, 0)} g`;

type Props = {
  entries: CutEntry[];
  trackers: Trackers;
  dayKey: string;
  todayKey: string;
  onChangeDay: (dateKey: string) => void;
  onSave: (entry: CutEntry) => void;
  onDelete: (id: string) => void;
  onAddToDay: (dateKey: string, change: Nutrients) => void;
};

const RANGE_KEY = "daymark-meals-range";
type Range = "day" | "week";

/** What was eaten when: one day in detail or the whole week. */
export function MealsCard({ entries, trackers, dayKey, todayKey, onChangeDay, onSave, onDelete, onAddToDay }: Props) {
  const [range, setRange] = useState<Range>(() => {
    try { return sessionStorage.getItem(RANGE_KEY) === "week" ? "week" : "day"; } catch { return "day"; }
  });
  const [editing, setEditing] = useState<{ slot: MealSlot; meal: MealEntry | null } | null>(null);
  const days = mealsByDay(entries);

  function changeRange(next: Range) {
    setRange(next);
    try { sessionStorage.setItem(RANGE_KEY, next); } catch { /* only a convenience */ }
  }

  function save(slot: MealSlot, name: string, values: Nutrients) {
    const before = editing?.meal;
    onSave({
      id: before?.id ?? crypto.randomUUID(),
      dateKey: dayKey,
      updatedAt: "",
      kind: "meal",
      data: { ...values, slot, name, slotGuessed: false, addedAt: before?.data.addedAt || new Date().toISOString() },
    });
    onAddToDay(dayKey, difference(values, before?.data));
    setEditing(null);
  }

  function remove(meal: MealEntry) {
    onDelete(meal.id);
    onAddToDay(dayKey, difference({ kcal: 0, protein: 0, carbs: 0, fat: 0 }, meal.data));
    setEditing(null);
  }

  return (
    <Card aria-labelledby="cut-meals">
      <CardHeader id="cut-meals" title="Gegessen" icon={<Utensils size={18} />} subtitle={range === "day" ? formatters.weekdayDayMonth.format(parseDateKey(dayKey)) : "Tag antippen für Details"}>
        <SegmentedControl label="Mahlzeiten anzeigen" value={range} options={[["day", "Tag"], ["week", "Woche"]] as const} onChange={changeRange} className="shrink-0" />
      </CardHeader>
      {range === "day"
        ? <DayMeals meals={days.get(dayKey) ?? []} total={dayValue(trackers, dayKey, "kcal")} onAdd={(slot) => setEditing({ slot, meal: null })} onEdit={(meal) => setEditing({ slot: meal.data.slot, meal })} />
        : <WeekMeals days={days} trackers={trackers} dayKey={dayKey} todayKey={todayKey} onSelect={(key) => { changeRange("day"); onChangeDay(key); }} />}
      {editing && <MealSheet slot={editing.slot} meal={editing.meal} onSave={save} onDelete={remove} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function difference(next: Nutrients, before?: Nutrients): Nutrients {
  const change = (field: keyof Nutrients) => next[field] - (before?.[field] ?? 0);
  return { kcal: change("kcal"), protein: change("protein"), carbs: change("carbs"), fat: change("fat") };
}

function DayMeals({ meals, total, onAdd, onEdit }: { meals: MealEntry[]; total: number | null; onAdd: (slot: MealSlot) => void; onEdit: (meal: MealEntry) => void }) {
  const unassigned = Math.round((total ?? 0) - sumNutrients(meals.map((meal) => meal.data)).kcal);
  return (
    <>
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {mealSlots.map(({ id, label }) => {
          const items = meals.filter((meal) => meal.data.slot === id);
          const sum = sumNutrients(items.map((meal) => meal.data));
          const Icon = slotIcons[id];
          return (
            <section key={id} aria-label={label} className="rounded-2xl bg-surface-2 p-3">
              <div className="flex items-center gap-2">
                <Icon size={16} className="shrink-0 text-forest" />
                <h3 className="flex-1 text-sm font-semibold text-ink">{label}</h3>
                {items.length > 0 && <span className="text-sm font-semibold tabular-nums text-ink">{formatNumber(sum.kcal, 0)} kcal</span>}
                <button type="button" onClick={() => onAdd(id)} aria-label={`${label}: Essen hinzufügen`} className="-my-1.5 -mr-1.5 grid size-9 shrink-0 place-items-center rounded-full text-forest hover:bg-sage focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"><Plus size={18} /></button>
              </div>
              {items.length === 0 ? <p className="mt-1 text-xs text-muted">Nichts eingetragen</p> : (
                <>
                  <p className="mt-0.5 text-[11px] tabular-nums text-muted">{macroText(sum)}</p>
                  <ul className="mt-2 divide-y divide-line border-t border-line">
                    {items.map((meal) => (
                      <li key={meal.id}>
                        <button type="button" onClick={() => onEdit(meal)} className="flex w-full items-baseline gap-3 rounded-lg py-2 text-left hover:text-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
                          <span className="min-w-0 flex-1 text-sm text-ink">
                            {meal.data.name}
                            {meal.data.slotGuessed && <span className="block text-[11px] text-muted">Tageszeit geschätzt</span>}
                          </span>
                          <span className="shrink-0 text-xs tabular-nums text-muted">{formatNumber(meal.data.kcal, 0)} kcal</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          );
        })}
      </div>
      {Math.abs(unassigned) >= 5 && (
        <p className="mt-3 px-1 text-xs text-muted">
          {meals.length === 0
            ? `Für diesen Tag ist nur die Summe von ${formatNumber(total, 0)} kcal gespeichert, ohne einzelne Mahlzeiten.`
            : unassigned > 0
              ? `Deine Tagessumme ist ${formatNumber(unassigned, 0)} kcal höher als diese Mahlzeiten zusammen.`
              : `Deine Tagessumme ist ${formatNumber(-unassigned, 0)} kcal niedriger als diese Mahlzeiten zusammen.`}
        </p>
      )}
    </>
  );
}

function WeekMeals({ days, trackers, dayKey, todayKey, onSelect }: { days: Map<string, MealEntry[]>; trackers: Trackers; dayKey: string; todayKey: string; onSelect: (dateKey: string) => void }) {
  const start = weekStartOf(dayKey);
  const keys = Array.from({ length: 7 }, (_, index) => addDays(start, index)).filter((key) => key <= todayKey);
  return (
    <ul className="grid gap-2.5">
      {keys.map((key) => {
        const meals = days.get(key) ?? [];
        const total = dayValue(trackers, key, "kcal");
        return (
          <li key={key}>
            <button type="button" onClick={() => onSelect(key)} className={cn("w-full rounded-2xl border bg-surface-2 p-3 text-left transition-colors hover:border-forest/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest", key === dayKey ? "border-forest/40" : "border-transparent")}>
              <span className="flex items-baseline justify-between gap-3 text-sm font-semibold text-ink">
                {formatters.weekdayDayMonth.format(parseDateKey(key))}
                <span className="tabular-nums">{total === null ? "—" : `${formatNumber(total, 0)} kcal`}</span>
              </span>
              {meals.length === 0 ? <span className="mt-1 block text-xs text-muted">Keine Mahlzeiten eingetragen</span> : (
                <span className="mt-2 grid gap-1.5">
                  {mealSlots.map(({ id, label }) => {
                    const items = meals.filter((meal) => meal.data.slot === id);
                    return items.length > 0 && (
                      <span key={id} className="grid grid-cols-[4.25rem_minmax(0,1fr)] gap-2 text-xs">
                        <span className="font-medium text-forest">{label}</span>
                        <span className="text-ink">{items.map((meal) => meal.data.name).join(" · ")}</span>
                      </span>
                    );
                  })}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function MealSheet({ slot: initialSlot, meal, onSave, onDelete, onClose }: { slot: MealSlot; meal: MealEntry | null; onSave: (slot: MealSlot, name: string, values: Nutrients) => void; onDelete: (meal: MealEntry) => void; onClose: () => void }) {
  const [slot, setSlot] = useState(initialSlot);
  const [name, setName] = useState(meal?.data.name ?? "");
  const [drafts, setDrafts] = useState<Record<keyof Nutrients, string>>(() => {
    const text = (field: keyof Nutrients) => meal ? String(meal.data[field]) : "";
    return { kcal: text("kcal"), protein: text("protein"), carbs: text("carbs"), fat: text("fat") };
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const values = Object.fromEntries(nutrientFields.map((field) => [field, Number(drafts[field].replace(",", ".") || 0)])) as Nutrients;
  const valid = name.trim() !== "" && nutrientFields.every((field) => Number.isFinite(values[field]) && values[field] >= 0 && values[field] <= 20_000);

  return (
    <Sheet
      open
      onClose={onClose}
      title={meal ? "Essen bearbeiten" : "Essen hinzufügen"}
      footer={(
        <div className="flex gap-2">
          {meal && (confirmDelete
            ? <button type="button" onClick={() => onDelete(meal)} className="min-h-11 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">Wirklich löschen</button>
            : <button type="button" onClick={() => setConfirmDelete(true)} className="min-h-11 rounded-xl px-4 text-sm font-semibold text-red-600 hover:bg-surface-2">Löschen</button>)}
          <button type="submit" form="meal-form" disabled={!valid} className={cn(primaryButton, "flex-1")}>Speichern</button>
        </div>
      )}
    >
      <form id="meal-form" className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (valid) onSave(slot, name.trim(), values); }}>
        <div role="radiogroup" aria-label="Tageszeit" className="grid grid-cols-4 gap-1.5">
          {mealSlots.map(({ id, label }) => (
            <button key={id} type="button" role="radio" aria-checked={slot === id} onClick={() => setSlot(id)} className={cn("h-11 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest", slot === id ? "bg-forest text-forest-contrast" : "bg-surface-2 text-ink hover:bg-sage")}>{label}</button>
          ))}
        </div>
        <label className="grid gap-1.5 text-xs font-medium text-muted">
          Was hast du gegessen?
          <input type="text" value={name} maxLength={MEAL_NAME_MAX} onChange={(event) => setName(event.target.value)} placeholder="z. B. 2 Eier, 1 Brötchen" className={inputClass} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          {nutrientFields.map((field) => (
            <label key={field} className="grid gap-1.5 text-xs font-medium text-muted">
              {nutrientLabels[field]}
              <input type="number" min="0" step="any" inputMode="decimal" value={drafts[field]} onChange={(event) => setDrafts({ ...drafts, [field]: event.target.value })} placeholder="0" className={inputClass} />
            </label>
          ))}
        </div>
        <p className="text-xs text-muted">Die Werte ändern auch deine Tagessumme.</p>
      </form>
    </Sheet>
  );
}

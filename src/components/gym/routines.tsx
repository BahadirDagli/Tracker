"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Minus, Plus, Trash2, X } from "lucide-react";
import { ExercisePicker } from "@/components/gym/exercise-picker";
import { Sheet } from "@/components/ui/card";
import {
  categoryInfo,
  inferCategory,
  normalizeRepTarget,
  splitPresets,
  workoutCategories,
  WORKOUT_NAME_MAX,
  type GymExercise,
  type GymRoutine,
  type GymWorkout,
  type WorkoutCategory,
} from "@/lib/gym";
import { cn } from "@/lib/utils";

export function CategoryBadge({ category, suggested = false, className }: { category: WorkoutCategory | null | undefined; suggested?: boolean; className?: string }) {
  const info = categoryInfo(category);
  if (!info) return null;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", suggested && "border border-dashed", className)}
      style={{ color: info.color, background: suggested ? "transparent" : `color-mix(in srgb, ${info.color} 14%, transparent)`, borderColor: suggested ? info.color : undefined }}
      title={suggested ? "Vorschlag aus den Übungen" : info.hint}
    >
      <i className="size-1.5 rounded-full" style={{ background: info.color }} />
      {info.label}
    </span>
  );
}

/** Row of category chips. `suggested` is highlighted with a dashed outline while nothing is picked. */
export function CategoryPicker({
  value,
  onChange,
  suggested,
  allowNone = true,
  label = "Kategorie",
}: {
  value: WorkoutCategory | null;
  onChange: (category: WorkoutCategory | null) => void;
  suggested?: WorkoutCategory | null;
  allowNone?: boolean;
  label?: string;
}) {
  return (
    <div role="group" aria-label={label} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {workoutCategories.map((category) => {
        const active = value === category.id;
        const hinted = !value && suggested === category.id;
        return (
          <button
            key={category.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(active && allowNone ? null : category.id)}
            title={hinted ? "Vorschlag aus deinen Übungen" : category.hint}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              active ? "text-white" : hinted ? "border-dashed" : "border-line text-muted hover:text-ink",
            )}
            style={active ? { background: category.color, borderColor: category.color } : hinted ? { borderColor: category.color, color: category.color } : undefined}
          >
            {!active && <i className="size-1.5 rounded-full" style={{ background: category.color }} />}
            {category.label}
            {hinted && <span className="font-normal opacity-80">· Vorschlag</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Choose a preset split (PPL, Upper/Lower …) or build an own rotation. */
export function SplitSheet({ open, onClose, split, onSave }: { open: boolean; onClose: () => void; split: WorkoutCategory[]; onSave: (split: WorkoutCategory[]) => void }) {
  const [draft, setDraft] = useState<WorkoutCategory[]>(split);
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setDraft(split);
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Dein Split"
      footer={(
        <div className="flex gap-2">
          {split.length > 0 && <button type="button" onClick={() => { onSave([]); onClose(); }} className="h-11 rounded-xl border border-line px-4 text-sm font-medium text-muted hover:text-ink">Kein Split</button>}
          <button type="button" disabled={!draft.length} onClick={() => { onSave(draft); onClose(); }} className="h-11 flex-1 rounded-xl bg-forest text-sm font-semibold text-forest-contrast hover:bg-forest/90 disabled:opacity-50">Speichern</button>
        </div>
      )}
    >
      <p className="text-sm text-muted">Der Split ist deine Reihenfolge. Die App schlägt dir danach immer die nächste Einheit vor, z. B. nach Push kommt Pull.</p>
      <div className="mt-4 grid gap-2">
        {splitPresets.map((preset) => {
          const active = preset.split.join() === draft.join();
          return (
            <button key={preset.id} type="button" aria-pressed={active} onClick={() => setDraft(preset.split)} className={cn("flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left", active ? "border-forest bg-sage" : "border-line hover:bg-surface-2")}>
              <span className="text-sm font-semibold text-ink">{preset.label}</span>
              <span className="flex flex-wrap justify-end gap-1">{preset.split.map((category, index) => <CategoryBadge key={index} category={category} />)}</span>
            </button>
          );
        })}
      </div>
      <h3 className="mt-6 text-sm font-semibold text-ink">Eigene Reihenfolge</h3>
      <p className="mt-0.5 text-xs text-muted">Tippe Kategorien in der Reihenfolge an, in der du trainierst.</p>
      <div className="mt-2 flex min-h-11 flex-wrap items-center gap-1.5 rounded-2xl bg-surface-2 p-2">
        {draft.length ? draft.map((category, index) => (
          <button key={index} type="button" onClick={() => setDraft(draft.filter((_, position) => position !== index))} aria-label={`${categoryInfo(category)?.label} entfernen`} className="inline-flex items-center gap-1">
            <span className="text-[11px] text-muted">{index + 1}.</span>
            <CategoryBadge category={category} />
            <X size={12} className="text-muted" />
          </button>
        )) : <span className="px-1 text-xs text-muted">Noch leer</span>}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {workoutCategories.map((category) => (
          <button key={category.id} type="button" disabled={draft.length >= 14} onClick={() => setDraft([...draft, category.id])} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2 disabled:opacity-50">
            <Plus size={12} />{category.label}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Create or edit a routine: name, category, exercises with sets and a rep target. */
export function RoutineEditor({
  routine,
  onClose,
  onSave,
  onDelete,
  exercises,
  exerciseMap,
  workouts,
  onCreateExercise,
}: {
  routine: GymRoutine | null;
  onClose: () => void;
  onSave: (routine: GymRoutine) => void;
  onDelete?: (id: string) => void;
  exercises: GymExercise[];
  exerciseMap: Map<string, GymExercise>;
  workouts: GymWorkout[];
  onCreateExercise: (exercise: GymExercise) => void;
}) {
  const [draft, setDraft] = useState<GymRoutine | null>(routine);
  const [lastRoutine, setLastRoutine] = useState(routine);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (routine !== lastRoutine) {
    setLastRoutine(routine);
    setDraft(routine);
    setConfirmDelete(false);
  }
  const open = Boolean(routine);
  const current = draft ?? routine;
  if (!current) return <Sheet open={false} onClose={onClose} title="Vorlage">{null}</Sheet>;

  const update = (changes: Partial<GymRoutine>) => setDraft({ ...current, ...changes });
  const suggested = inferCategory(current.exercises, exerciseMap);
  const move = (index: number, delta: number) => {
    const next = [...current.exercises];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    update({ exercises: next });
  };
  const valid = current.name.trim() && current.exercises.length > 0;

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={onDelete ? "Vorlage bearbeiten" : "Neue Vorlage"}
        footer={(
          <div className="flex gap-2">
            {onDelete && (confirmDelete
              ? <button type="button" onClick={() => { onDelete(current.id); onClose(); }} className="h-11 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">Wirklich löschen</button>
              : <button type="button" onClick={() => setConfirmDelete(true)} aria-label="Vorlage löschen" className="grid size-11 place-items-center rounded-xl border border-line text-red-600 hover:bg-red-500/10"><Trash2 size={16} /></button>)}
            <button type="button" disabled={!valid} onClick={() => { onSave({ ...current, name: current.name.trim(), category: current.category ?? suggested }); onClose(); }} className="h-11 flex-1 rounded-xl bg-forest text-sm font-semibold text-forest-contrast hover:bg-forest/90 disabled:opacity-50">Vorlage speichern</button>
          </div>
        )}
      >
        <div className="grid gap-4">
          <label className="grid gap-1.5 text-sm font-medium text-ink">
            Name
            <input required maxLength={WORKOUT_NAME_MAX} value={current.name} onChange={(event) => update({ name: event.target.value })} placeholder="z. B. Push A" className="h-11 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium text-ink">Kategorie</span>
            <CategoryPicker value={current.category} suggested={suggested} onChange={(category) => update({ category })} />
          </div>
          <div className="grid gap-2">
            <span className="text-sm font-medium text-ink">Übungen</span>
            {current.exercises.length === 0 && <p className="rounded-xl bg-surface-2 px-3 py-4 text-center text-sm text-muted">Noch keine Übungen.</p>}
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
              {current.exercises.map((item, index) => (
                <li key={`${item.exerciseId}-${index}`} className="rounded-2xl border border-line p-3">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{exerciseMap.get(item.exerciseId)?.name ?? "Gelöschte Übung"}</span>
                    <button type="button" disabled={index === 0} onClick={() => move(index, -1)} aria-label="Nach oben" className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowUp size={14} /></button>
                    <button type="button" disabled={index === current.exercises.length - 1} onClick={() => move(index, 1)} aria-label="Nach unten" className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowDown size={14} /></button>
                    <button type="button" onClick={() => update({ exercises: current.exercises.filter((_, position) => position !== index) })} aria-label="Entfernen" className="grid size-7 place-items-center rounded-full text-muted hover:text-red-600"><X size={14} /></button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                    <span className="inline-flex items-center gap-1">
                      <button type="button" onClick={() => update({ exercises: current.exercises.map((entry, position) => position === index ? { ...entry, sets: Math.max(1, entry.sets - 1) } : entry) })} aria-label="Ein Satz weniger" className="grid size-8 place-items-center rounded-lg border border-line text-muted hover:text-ink"><Minus size={14} /></button>
                      <span className="w-16 text-center tabular-nums text-ink">{item.sets} {item.sets === 1 ? "Satz" : "Sätze"}</span>
                      <button type="button" onClick={() => update({ exercises: current.exercises.map((entry, position) => position === index ? { ...entry, sets: Math.min(20, entry.sets + 1) } : entry) })} aria-label="Ein Satz mehr" className="grid size-8 place-items-center rounded-lg border border-line text-muted hover:text-ink"><Plus size={14} /></button>
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-muted">
                      Ziel
                      <input
                        value={item.reps}
                        inputMode="numeric"
                        placeholder="8-12"
                        onChange={(event) => update({ exercises: current.exercises.map((entry, position) => position === index ? { ...entry, reps: event.target.value.replace(/[^0-9-–]/g, "").slice(0, 7) } : entry) })}
                        onBlur={() => update({ exercises: current.exercises.map((entry, position) => position === index ? { ...entry, reps: normalizeRepTarget(entry.reps) } : entry) })}
                        className="h-8 w-20 rounded-lg border border-line bg-surface px-1 text-center text-base tabular-nums text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest sm:text-sm"
                      />
                      Wdh
                    </label>
                  </div>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setPickerOpen(true)} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-dashed border-forest/50 text-sm font-semibold text-forest hover:bg-sage/50"><Plus size={16} />Übung hinzufügen</button>
          </div>
        </div>
      </Sheet>
      <ExercisePicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        exercises={exercises}
        workouts={workouts}
        onPick={(exerciseId) => update({ exercises: [...current.exercises, { exerciseId, sets: 3, reps: "" }] })}
        onCreate={(exercise) => { onCreateExercise(exercise); update({ exercises: [...current.exercises, { exerciseId: exercise.id, sets: 3, reps: "" }] }); }}
      />
    </>
  );
}

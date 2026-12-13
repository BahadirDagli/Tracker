"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Plus, Search } from "lucide-react";
import { Sheet } from "@/components/ui/card";
import { formatters, parseDateKey } from "@/lib/dates";
import { EXERCISE_NAME_MAX, muscleGroups, patternForGroup, type ExerciseKind, type GymExercise, type GymWorkout, type MuscleGroup } from "@/lib/gym";
import { cn } from "@/lib/utils";

/** Bottom sheet to pick an exercise or create an own one. */
export function ExercisePicker({
  open,
  onClose,
  exercises,
  workouts,
  onPick,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  exercises: GymExercise[];
  workouts: GymWorkout[];
  onPick: (exerciseId: string) => void;
  onCreate: (exercise: GymExercise) => void;
}) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<MuscleGroup | "all" | "recent">("recent");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [newGroup, setNewGroup] = useState<MuscleGroup>("chest");
  const [kind, setKind] = useState<ExerciseKind>("weight");

  /** Last date per exercise, newest first. */
  const lastDone = useMemo(() => {
    const result = new Map<string, string>();
    for (const workout of [...workouts].sort((a, b) => b.dateKey.localeCompare(a.dateKey))) {
      for (const exercise of workout.exercises) if (!result.has(exercise.exerciseId)) result.set(exercise.exerciseId, workout.dateKey);
    }
    return result;
  }, [workouts]);

  const hasRecent = lastDone.size > 0;
  const activeGroup = group === "recent" && !hasRecent ? "all" : group;
  const search = query.trim().toLowerCase();
  const visible = exercises
    .filter((exercise) => !exercise.archived)
    .filter((exercise) => !search || exercise.name.toLowerCase().includes(search))
    .filter((exercise) => search || activeGroup === "all" || (activeGroup === "recent" ? lastDone.has(exercise.id) : exercise.muscleGroup === activeGroup))
    .sort((a, b) => activeGroup === "recent" && !search
      ? (lastDone.get(b.id) ?? "").localeCompare(lastDone.get(a.id) ?? "")
      : a.name.localeCompare(b.name, "de"));

  function close() {
    setQuery("");
    setCreating(false);
    onClose();
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim().slice(0, EXERCISE_NAME_MAX);
    if (!trimmed) return;
    onCreate({ id: `custom-${crypto.randomUUID()}`, name: trimmed, muscleGroup: newGroup, kind, pattern: patternForGroup(newGroup), custom: true, archived: false });
    setName("");
    setCreating(false);
    setQuery("");
  }

  const chips: [typeof group, string][] = [
    ...(hasRecent ? [["recent", "Zuletzt"] as [typeof group, string]] : []),
    ["all", "Alle"],
    ...muscleGroups.map((entry) => [entry.id, entry.label] as [typeof group, string]),
  ];

  return (
    <Sheet open={open} onClose={close} title="Übung hinzufügen">
      {creating ? (
        <form onSubmit={create} className="grid gap-4">
          <label className="grid gap-1.5 text-sm font-medium text-ink">
            Name
            <input autoFocus required maxLength={EXERCISE_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} placeholder="z. B. Kabelrudern einarmig" className="h-11 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-sm font-medium text-ink">Muskelgruppe</legend>
            <div className="flex flex-wrap gap-1.5">
              {muscleGroups.map((entry) => (
                <button key={entry.id} type="button" aria-pressed={newGroup === entry.id} onClick={() => setNewGroup(entry.id)} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", newGroup === entry.id ? "border-forest bg-sage text-forest" : "border-line text-muted hover:text-ink")}>{entry.label}</button>
              ))}
            </div>
          </fieldset>
          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-sm font-medium text-ink">Art</legend>
            <div className="flex flex-wrap gap-1.5">
              {([["weight", "Mit Gewicht"], ["bodyweight", "Körpergewicht"]] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", kind === value ? "border-forest bg-sage text-forest" : "border-line text-muted hover:text-ink")}>{label}</button>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <button type="button" onClick={() => setCreating(false)} className="h-11 flex-1 rounded-xl border border-line text-sm font-semibold text-ink hover:bg-surface-2">Zurück</button>
            <button type="submit" className="h-11 flex-1 rounded-xl bg-forest text-sm font-semibold text-forest-contrast hover:bg-forest/90">Anlegen und hinzufügen</button>
          </div>
        </form>
      ) : (
        <div className="grid gap-3">
          <label className="relative block">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <span className="sr-only">Übung suchen</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Übung suchen" className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          {!search && (
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {chips.map(([value, label]) => (
                <button key={value} type="button" aria-pressed={activeGroup === value} onClick={() => setGroup(value)} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium", activeGroup === value ? "border-forest bg-sage text-forest" : "border-line text-muted hover:text-ink")}>{label}</button>
              ))}
            </div>
          )}
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-1">
            {visible.map((exercise) => {
              const last = lastDone.get(exercise.id);
              return (
                <li key={exercise.id}>
                  <button type="button" onClick={() => { onPick(exercise.id); close(); }} className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{exercise.name}</span>
                      <span className="block text-xs text-muted">
                        {muscleGroups.find((entry) => entry.id === exercise.muscleGroup)?.label}
                        {exercise.kind === "bodyweight" && " · Körpergewicht"}
                        {exercise.custom && " · eigene"}
                      </span>
                    </span>
                    {last && <span className="shrink-0 text-xs text-muted">{formatters.dayMonthShort.format(parseDateKey(last))}</span>}
                  </button>
                </li>
              );
            })}
            {!visible.length && <li className="px-3 py-6 text-center text-sm text-muted">Keine passende Übung gefunden.</li>}
          </ul>
          <button type="button" onClick={() => { setName(query.trim()); setCreating(true); }} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line text-sm font-medium text-forest hover:bg-surface-2">
            <Plus size={16} />Eigene Übung anlegen
          </button>
        </div>
      )}
    </Sheet>
  );
}

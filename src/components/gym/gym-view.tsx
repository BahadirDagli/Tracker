"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, BookmarkPlus, CalendarDays, Check, ChevronDown, Copy, Dumbbell, History, Hourglass, Layers, Minus, Pencil, Play, Plus, Repeat, Target, Timer, Trash2, TrendingUp, Trophy, X } from "lucide-react";
import { ExercisePicker } from "@/components/gym/exercise-picker";
import { CategoryBadge, CategoryPicker, RoutineEditor, SplitSheet } from "@/components/gym/routines";
import { formatWhen, MuscleRecovery } from "@/components/gym/muscle-recovery";
import { formatClock, useMinuteClock, useSecondClock } from "@/components/gym/use-clock";
import { Card, CardHeader, StatTile } from "@/components/ui/card";
import type { BoulderSession } from "@/lib/boulder";
import { formatNumber, formatters, parseDateKey } from "@/lib/dates";
import type { FingerSession } from "@/lib/finger";
import {
  categoryFromName,
  categoryInfo,
  effectiveCategory,
  estimateOneRepMax,
  inferCategory,
  nextInSplit,
  routineFromWorkout,
  workoutCategories,
  workoutFromRoutine,
  workoutPlanOf,
  exerciseSessions,
  filledSets,
  formatDuration,
  newSet,
  newWorkout,
  newWorkoutExercise,
  parseAmount,
  previousPerformance,
  repeatWorkout,
  withoutEmptySets,
  WORKOUT_NAME_MAX,
  workoutMinutes,
  workoutSetCount,
  workoutVolume,
  type GymExercise,
  type GymRoutine,
  type GymSet,
  type GymWorkout,
  type SetValues,
  type WorkoutCategory,
  type WorkoutExercise,
} from "@/lib/gym";
import { readStorage, writeStorage } from "@/lib/local-store";
import { bestCategory, categoryReadiness, muscleLoads, muscleStates, progressCount, WEEK_TARGET } from "@/lib/muscles";
import { cn } from "@/lib/utils";

const REST_KEY = "daymark-gym-rest-seconds";

function formatKg(value: number) {
  return formatNumber(value, 2);
}

/** Number as it would be typed in a German input, e.g. "72,5". */
function amountInput(value: number) {
  return String(value).replace(".", ",");
}

function formatSet(set: SetValues, bodyweight: boolean) {
  if (bodyweight) return set.weight > 0 ? `+${formatKg(set.weight)} × ${set.reps}` : `${set.reps} Wdh`;
  return `${formatKg(set.weight)} × ${set.reps}`;
}

export function GymNote({ level }: { level: "005" | "006" }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      {level === "005" ? (
        <span>Die Datenbank-Migration 005 fehlt noch. Trainings bleiben bis dahin nur auf diesem Gerät. Führe <code className="rounded bg-amber-500/15 px-1">supabase/migrations/005_gym.sql</code> und danach <code className="rounded bg-amber-500/15 px-1">006_gym_categories_routines.sql</code> im Supabase SQL-Editor aus.</span>
      ) : (
        <span>Die Datenbank-Migration 006 fehlt noch. Kategorien, Vorlagen und dein Split bleiben bis dahin nur auf diesem Gerät. Führe <code className="rounded bg-amber-500/15 px-1">supabase/migrations/006_gym_categories_routines.sql</code> im Supabase SQL-Editor aus.</span>
      )}
    </div>
  );
}

export function GymView({
  workouts,
  exercises,
  routines,
  split,
  boulderSessions,
  fingerSessions,
  todayKey,
  migrationNote,
  calendar,
  onSaveWorkout,
  onDeleteWorkout,
  onCreateExercise,
  onSaveRoutine,
  onDeleteRoutine,
  onSaveSplit,
  onOpenProgress,
}: {
  workouts: GymWorkout[];
  exercises: GymExercise[];
  routines: GymRoutine[];
  split: WorkoutCategory[];
  /** Climbing loads forearms, back and biceps too, so it counts for the recovery of the muscles. */
  boulderSessions: BoulderSession[];
  fingerSessions: FingerSession[];
  todayKey: string;
  migrationNote: "005" | "006" | null;
  calendar: ReactNode;
  onSaveWorkout: (workout: GymWorkout, immediate?: boolean) => void;
  onDeleteWorkout: (id: string) => void;
  onCreateExercise: (exercise: GymExercise) => void;
  onSaveRoutine: (routine: GymRoutine) => void;
  onDeleteRoutine: (id: string) => void;
  onSaveSplit: (split: WorkoutCategory[]) => void;
  onOpenProgress: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [routineDraft, setRoutineDraft] = useState<{ routine: GymRoutine; isNew: boolean } | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<WorkoutCategory | "all">("all");
  const [routineFilter, setRoutineFilter] = useState<WorkoutCategory | "all">("all");
  const running = workouts.filter((workout) => !workout.finishedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
  const editing = (editingId && workouts.find((workout) => workout.id === editingId)) || running;
  const exerciseMap = useMemo(() => new Map(exercises.map((exercise) => [exercise.id, exercise])), [exercises]);
  const finished = useMemo(() => workouts
    .filter((workout) => workout.finishedAt)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.startedAt.localeCompare(a.startedAt))
    .map((workout) => ({ workout, category: effectiveCategory(workout, exerciseMap), suggested: !workout.category })), [workouts, exerciseMap]);

  // Recent workouts with different names, to repeat with one tap when there are no routines yet.
  const recentByName = useMemo(() => {
    const seen = new Set<string>();
    return finished.filter(({ workout }) => {
      const key = workout.name.trim().toLowerCase();
      if (seen.has(key) || !workout.exercises.length) return false;
      seen.add(key);
      return true;
    }).slice(0, 4);
  }, [finished]);

  const next = nextInSplit(split, workouts, exerciseMap);
  const now = useMinuteClock();
  const loads = useMemo(() => muscleLoads(workouts, exercises, boulderSessions, fingerSessions), [workouts, exercises, boulderSessions, fingerSessions]);
  const states = useMemo(() => muscleStates(loads, now), [loads, now]);
  /** Without any stimulus there is nothing to recommend yet. */
  const hasCycles = states.some((state) => state.current);
  const best = bestCategory(split, next, states);
  const nextReadiness = next ? categoryReadiness(next, states) : null;
  const nextReady = states
    .filter((state) => state.phase === "fatigue" || state.phase === "recovery")
    .sort((a, b) => (a.current?.recovered ?? 0) - (b.current?.recovered ?? 0))[0];
  // Adductors are trained along with the legs and need no weekly target of their own.
  const targetMuscles = states.filter((state) => state.id !== "adductors");
  const onTarget = targetMuscles.filter((state) => state.weekSets >= WEEK_TARGET.min);
  const progress = useMemo(() => progressCount(workouts, exercises, now), [workouts, exercises, now]);
  const nextRoutines = next ? routines.filter((routine) => routine.category === next) : [];
  const nextLast = next ? finished.find(({ category }) => category === next)?.workout : undefined;
  const routineCategories = workoutCategories.filter((category) => routines.some((routine) => routine.category === category.id));
  const visibleRoutines = routines.filter((routine) => routineFilter === "all" || routine.category === routineFilter);
  const historyCategories = workoutCategories.filter((category) => finished.some((entry) => entry.category === category.id));
  const visibleHistory = finished.filter((entry) => historyFilter === "all" || entry.category === historyFilter);

  function start(workout: GymWorkout) {
    onSaveWorkout(workout, true);
    setEditingId(null);
    window.scrollTo({ top: 0 });
  }

  function startNext() {
    if (!next) return;
    if (nextRoutines[0]) start(workoutFromRoutine(nextRoutines[0], todayKey, workouts));
    else if (nextLast) start(repeatWorkout(nextLast, todayKey, workouts, exerciseMap));
    else start(newWorkout(todayKey, categoryInfo(next)?.label ?? "Training", next));
  }

  function saveAsRoutine(workout: GymWorkout) {
    setRoutineDraft({ routine: routineFromWorkout(workout, effectiveCategory(workout, exerciseMap), routines.length), isNew: true });
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Gym</h1>
          <p className="text-sm text-muted">Trainings mit Sätzen, Gewicht und Wiederholungen</p>
        </div>
        <button type="button" onClick={onOpenProgress} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-forest hover:bg-surface-2"><TrendingUp size={14} />Progress ansehen</button>
      </div>

      {migrationNote && <GymNote level={migrationNote} />}

      {editing ? (
        <WorkoutEditor
          key={editing.id}
          workout={editing}
          workouts={workouts}
          exercises={exercises}
          exerciseMap={exerciseMap}
          onChange={onSaveWorkout}
          onCreateExercise={onCreateExercise}
          onSaveAsRoutine={() => saveAsRoutine(editing)}
          onDone={(result) => {
            const cleaned = withoutEmptySets(result);
            if (!cleaned.exercises.length) onDeleteWorkout(result.id);
            else onSaveWorkout({ ...cleaned, category: cleaned.category ?? effectiveCategory(cleaned, exerciseMap), finishedAt: result.finishedAt ?? new Date().toISOString() }, true);
            setEditingId(null);
            window.scrollTo({ top: 0 });
          }}
          onDiscard={() => { onDeleteWorkout(editing.id); setEditingId(null); }}
          onCancelEdit={editing.finishedAt ? () => setEditingId(null) : undefined}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label="Heute am besten"
              icon={<Target size={14} />}
              value={!hasCycles ? "—" : best ? categoryInfo(best.category)?.label ?? "—" : "Pause"}
              caption={!hasCycles ? "noch kein Training" : best ? best.resting.length ? `${best.ready.length} von ${best.ready.length + best.resting.length} Muskeln erholt` : "alle Muskeln erholt" : "alles erholt sich noch"}
            />
            <StatTile
              label="Als Nächstes erholt"
              icon={<Hourglass size={14} />}
              value={nextReady ? nextReady.label : hasCycles ? "Alles bereit" : "—"}
              caption={nextReady?.current ? formatWhen(nextReady.current.recovered, now) : hasCycles ? "kein Muskel braucht Pause" : "noch kein Training"}
            />
            <StatTile
              label="Wochensätze im Ziel"
              icon={<Layers size={14} />}
              value={String(onTarget.length)}
              unit={`von ${targetMuscles.length} Muskeln`}
              caption={`mindestens ${WEEK_TARGET.min} Sätze in 7 Tagen`}
            />
            <StatTile
              label="Gesteigert"
              icon={<TrendingUp size={14} />}
              value={progress.total ? String(progress.improved.length) : "—"}
              unit={progress.total ? `von ${progress.total} Übungen` : undefined}
              caption="gegenüber dem Mal davor"
            />
          </div>

          <MuscleRecovery states={states} now={now} />

          <Card aria-labelledby="gym-calendar-heading">
            <CardHeader id="gym-calendar-heading" title="Sportkalender" icon={<CalendarDays size={16} />} subtitle={split.length ? `Split: ${split.map((category) => categoryInfo(category)?.label).join(" → ")}` : "Noch kein Split festgelegt"}>
              <button type="button" onClick={() => setSplitOpen(true)} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-forest hover:bg-surface-2"><Repeat size={13} />{split.length ? "Split ändern" : "Split wählen"}</button>
            </CardHeader>
            {calendar}
            {next && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line px-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted">Als Nächstes laut Split</p>
                  <p className="mt-0.5 flex items-center gap-2 text-sm font-semibold text-ink">
                    <CategoryBadge category={next} />
                    <span className="truncate">{nextRoutines[0]?.name ?? nextLast?.name ?? "Neues Training"}</span>
                  </p>
                  {nextReadiness && nextReadiness.resting.length > 0 && <p className="mt-0.5 text-xs text-muted">Noch nicht erholt: {nextReadiness.resting.map((state) => state.label).join(", ")}</p>}
                </div>
                <button type="button" onClick={startNext} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-forest px-4 text-sm font-semibold text-forest-contrast hover:bg-forest/90"><Play size={15} />Starten</button>
              </div>
            )}
          </Card>

          <Card aria-labelledby="gym-start-heading">
            <CardHeader id="gym-start-heading" title="Vorlagen" icon={<Play size={16} />} subtitle="Deine Trainings nach Kategorie. Beim Eintragen siehst du die Werte vom letzten Mal.">
              <button type="button" onClick={() => setRoutineDraft({ routine: { id: crypto.randomUUID(), name: "", category: routineFilter === "all" ? null : routineFilter, exercises: [], sortOrder: routines.length, updatedAt: "" }, isNew: true })} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-forest hover:bg-surface-2"><Plus size={13} />Neu</button>
            </CardHeader>
            {routineCategories.length > 1 && <FilterChips value={routineFilter} onChange={setRoutineFilter} categories={routineCategories} />}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
              {visibleRoutines.map((routine) => (
                <div key={routine.id} className="flex items-center gap-2 rounded-2xl border border-line p-2 pl-3" style={{ borderLeft: `4px solid ${categoryInfo(routine.category)?.color ?? "var(--line)"}` }}>
                  <button type="button" onClick={() => setRoutineDraft({ routine, isNew: false })} className="min-w-0 flex-1 text-left">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate text-sm font-semibold text-ink">{routine.name}</span>
                      <CategoryBadge category={routine.category} />
                    </span>
                    <span className="block truncate text-xs text-muted">{routine.exercises.map((entry) => exerciseMap.get(entry.exerciseId)?.name ?? "?").join(", ")}</span>
                  </button>
                  <button type="button" disabled={Boolean(running)} onClick={() => start(workoutFromRoutine(routine, todayKey, workouts))} aria-label={`${routine.name} starten`} className="grid size-10 shrink-0 place-items-center rounded-xl bg-forest text-forest-contrast hover:bg-forest/90 disabled:opacity-40"><Play size={16} /></button>
                </div>
              ))}
              {!routines.length && recentByName.map(({ workout, category }) => (
                <button key={workout.id} type="button" onClick={() => start(repeatWorkout(workout, todayKey, workouts, exerciseMap))} className="flex h-14 items-center gap-3 rounded-2xl border border-line px-4 text-left hover:border-forest/40 hover:bg-surface-2">
                  <Copy size={16} className="shrink-0 text-forest" />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2"><span className="min-w-0 truncate text-sm font-semibold text-ink">{workout.name}</span><CategoryBadge category={category} /></span>
                    <span className="block truncate text-xs text-muted">Wiederholen · {workout.exercises.length} Übungen · {formatters.dayMonthShort.format(parseDateKey(workout.dateKey))}</span>
                  </span>
                </button>
              ))}
              <button type="button" onClick={() => start(newWorkout(todayKey, routineFilter === "all" ? "Training" : categoryInfo(routineFilter)?.label, routineFilter === "all" ? null : routineFilter))} className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-dashed border-line px-4 text-sm font-semibold text-forest hover:bg-surface-2">
                <Plus size={18} />Leeres Training
              </button>
            </div>
            {!routines.length && <p className="mt-3 text-xs text-muted">Tipp: Lege mit „Neu“ Vorlagen wie Push A, Pull A, Legs an, oder speichere ein Training aus dem Verlauf als Vorlage.</p>}
          </Card>

          <Card aria-labelledby="gym-history-heading">
            <CardHeader id="gym-history-heading" title="Verlauf" icon={<History size={16} />} subtitle={finished.length ? `${visibleHistory.length} Trainings` : undefined} />
            {historyCategories.length > 1 && <FilterChips value={historyFilter} onChange={setHistoryFilter} categories={historyCategories} />}
            {visibleHistory.length ? (
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
                {visibleHistory.slice(0, 60).map(({ workout, category, suggested }) => (
                  <WorkoutHistoryItem
                    key={workout.id}
                    workout={workout}
                    category={category}
                    suggested={suggested}
                    exerciseMap={exerciseMap}
                    onEdit={() => { setEditingId(workout.id); window.scrollTo({ top: 0 }); }}
                    onRepeat={() => start(repeatWorkout(workout, todayKey, workouts, exerciseMap))}
                    onSaveAsRoutine={() => saveAsRoutine(workout)}
                    onDelete={() => onDeleteWorkout(workout.id)}
                    canRepeat={!running}
                  />
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl bg-surface-2 px-4 py-6 text-center text-sm text-muted">{finished.length ? "Keine Trainings in dieser Kategorie." : "Noch kein Training eingetragen. Starte dein erstes Training oben."}</p>
            )}
          </Card>
        </>
      )}

      <RoutineEditor
        routine={routineDraft?.routine ?? null}
        onClose={() => setRoutineDraft(null)}
        onSave={onSaveRoutine}
        onDelete={routineDraft && !routineDraft.isNew ? onDeleteRoutine : undefined}
        exercises={exercises}
        exerciseMap={exerciseMap}
        workouts={workouts}
        onCreateExercise={onCreateExercise}
      />
      <SplitSheet open={splitOpen} onClose={() => setSplitOpen(false)} split={split} onSave={onSaveSplit} />
    </div>
  );
}

function FilterChips({ value, onChange, categories }: { value: WorkoutCategory | "all"; onChange: (value: WorkoutCategory | "all") => void; categories: typeof workoutCategories }) {
  return (
    <div role="group" aria-label="Nach Kategorie filtern" className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
      <button type="button" aria-pressed={value === "all"} onClick={() => onChange("all")} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium", value === "all" ? "border-forest bg-sage text-forest" : "border-line text-muted hover:text-ink")}>Alle</button>
      {categories.map((category) => (
        <button
          key={category.id}
          type="button"
          aria-pressed={value === category.id}
          onClick={() => onChange(value === category.id ? "all" : category.id)}
          className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium", value === category.id ? "text-white" : "border-line text-muted hover:text-ink")}
          style={value === category.id ? { background: category.color, borderColor: category.color } : undefined}
        >
          {value !== category.id && <i className="size-1.5 rounded-full" style={{ background: category.color }} />}
          {category.label}
        </button>
      ))}
    </div>
  );
}

function WorkoutHistoryItem({
  workout,
  category,
  suggested,
  exerciseMap,
  onEdit,
  onRepeat,
  onSaveAsRoutine,
  onDelete,
  canRepeat,
}: {
  workout: GymWorkout;
  category: WorkoutCategory | null;
  suggested: boolean;
  exerciseMap: Map<string, GymExercise>;
  onEdit: () => void;
  onRepeat: () => void;
  onSaveAsRoutine: () => void;
  onDelete: () => void;
  canRepeat: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const volume = workoutVolume(workout);
  const color = categoryInfo(category)?.color;
  return (
    <li className="rounded-2xl border border-line">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: color ? `color-mix(in srgb, ${color} 16%, transparent)` : "var(--sage)", color: color ?? "var(--forest)" }}><Dumbbell size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2"><span className="min-w-0 truncate text-sm font-semibold text-ink">{workout.name}</span><CategoryBadge category={category} suggested={suggested} /></span>
          <span className="block truncate text-xs text-muted">
            {formatters.weekdayDayMonth.format(parseDateKey(workout.dateKey))} · {formatDuration(workoutMinutes(workout))} · {workoutSetCount(workout)} Sätze{volume > 0 && ` · ${formatNumber(volume, 0)} kg`}
          </span>
        </span>
        <ChevronDown size={18} className={cn("shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t border-line px-3.5 pb-3 pt-2">
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
            {workout.exercises.map((block) => {
              const exercise = exerciseMap.get(block.exerciseId);
              const sets = filledSets(block.sets);
              return (
                <li key={block.id} className="text-sm">
                  <span className="font-medium text-ink">{exercise?.name ?? "Gelöschte Übung"}</span>
                  <span className="block text-xs text-muted">{sets.map((set) => `${set.type === "warmup" ? "W " : ""}${formatSet(set, exercise?.kind === "bodyweight")}`).join(" · ") || "keine Sätze"}</span>
                </li>
              );
            })}
          </ul>
          {workout.note && <p className="mt-2 text-xs italic text-muted">{workout.note}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2"><Pencil size={13} />Bearbeiten</button>
            {canRepeat && <button type="button" onClick={onRepeat} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2"><Copy size={13} />Wiederholen</button>}
            <button type="button" onClick={onSaveAsRoutine} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2"><BookmarkPlus size={13} />Als Vorlage</button>
            {confirmDelete ? (
              <span className="inline-flex items-center gap-1.5">
                <button type="button" onClick={onDelete} className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700">Wirklich löschen</button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-full px-2 py-1.5 text-xs text-muted hover:text-ink">Abbrechen</button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-500/10"><Trash2 size={13} />Löschen</button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Editor for a running or finished workout                            */
/* ------------------------------------------------------------------ */

function WorkoutEditor({
  workout,
  workouts,
  exercises,
  exerciseMap,
  onChange,
  onCreateExercise,
  onDone,
  onDiscard,
  onCancelEdit,
  onSaveAsRoutine,
}: {
  workout: GymWorkout;
  workouts: GymWorkout[];
  exercises: GymExercise[];
  exerciseMap: Map<string, GymExercise>;
  onChange: (workout: GymWorkout, immediate?: boolean) => void;
  onCreateExercise: (exercise: GymExercise) => void;
  onDone: (workout: GymWorkout) => void;
  onDiscard: () => void;
  onCancelEdit?: () => void;
  onSaveAsRoutine: () => void;
}) {
  const isRunning = !workout.finishedAt;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [restSeconds, setRestSeconds] = useState(() => {
    const saved = Number(readStorage(REST_KEY));
    return Number.isInteger(saved) && saved >= 15 && saved <= 600 ? saved : 90;
  });
  const now = useSecondClock(isRunning);
  const elapsed = now - Math.floor(Date.parse(workout.startedAt) / 1000);
  const restLeft = restEnd === null ? 0 : restEnd - now;

  const update = (changes: Partial<GymWorkout>, immediate = false) => onChange({ ...workout, ...changes }, immediate);
  const updateBlock = (blockId: string, change: (block: WorkoutExercise) => WorkoutExercise, immediate = false) =>
    update({ exercises: workout.exercises.map((block) => block.id === blockId ? change(block) : block) }, immediate);

  function adjustRest(delta: number) {
    const next = Math.max(15, Math.min(600, restSeconds + delta));
    setRestSeconds(next);
    writeStorage(REST_KEY, String(next));
    if (restEnd !== null) setRestEnd(restEnd + (next - restSeconds));
  }

  const volume = workoutVolume(workout);
  const doneSets = workout.exercises.reduce((sum, block) => sum + block.sets.filter((set) => set.done).length, 0);

  return (
    <div className="grid w-full max-w-3xl grid-cols-[minmax(0,1fr)] gap-4">
      <Card className="grid gap-3">
        <div className="flex items-start justify-between gap-3">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Name des Trainings</span>
            <input value={workout.name} maxLength={WORKOUT_NAME_MAX} onChange={(event) => update({ name: event.target.value })} onBlur={() => { if (!workout.name.trim()) update({ name: "Training" }, true); }} className="w-full rounded-lg bg-transparent text-xl font-semibold tracking-tight text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          {isRunning ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-sage px-3 py-1 text-sm font-semibold tabular-nums text-forest"><Timer size={14} />{formatClock(elapsed)}</span>
          ) : (
            <input type="date" value={workout.dateKey} max={undefined} onChange={(event) => event.target.value && update({ dateKey: event.target.value }, true)} aria-label="Datum" className="h-9 shrink-0 rounded-xl border border-line bg-surface px-2 text-sm text-ink" />
          )}
        </div>
        <CategoryPicker value={workout.category} suggested={categoryFromName(workout.name) ?? inferCategory(workoutPlanOf(workout), exerciseMap)} onChange={(category) => update({ category }, true)} />
        <p className="text-xs text-muted">
          {formatters.weekdayFullDate.format(parseDateKey(workout.dateKey))} · {doneSets} Sätze abgehakt{volume > 0 && ` · ${formatNumber(volume, 0)} kg Volumen`}
        </p>
        <textarea value={workout.note} maxLength={1000} rows={1} onChange={(event) => update({ note: event.target.value })} placeholder="Notiz zum Training (optional)" className="min-h-9 resize-none rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest" />
      </Card>

      {workout.exercises.map((block) => (
        <ExerciseBlock
          key={block.id}
          block={block}
          workout={workout}
          workouts={workouts}
          exercise={exerciseMap.get(block.exerciseId)}
          onChange={(change, immediate) => updateBlock(block.id, change, immediate)}
          onRemove={() => update({ exercises: workout.exercises.filter((entry) => entry.id !== block.id) }, true)}
          onSetDone={() => { if (isRunning) setRestEnd(Math.floor(Date.now() / 1000) + restSeconds); }}
        />
      ))}

      <button type="button" onClick={() => setPickerOpen(true)} className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-dashed border-forest/50 text-sm font-semibold text-forest hover:bg-sage/50">
        <Plus size={18} />Übung hinzufügen
      </button>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
        <button type="button" onClick={() => onDone(workout)} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-forest text-sm font-semibold text-forest-contrast hover:bg-forest/90">
          <Check size={18} />{isRunning ? "Training beenden" : "Fertig"}
        </button>
        {onCancelEdit ? (
          <div className="flex gap-2">
            <button type="button" onClick={onSaveAsRoutine} className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl border border-line text-sm font-semibold text-ink hover:bg-surface-2"><BookmarkPlus size={16} />Als Vorlage</button>
            <button type="button" onClick={onCancelEdit} className="h-12 flex-1 rounded-2xl border border-line text-sm font-semibold text-ink hover:bg-surface-2">Schließen</button>
          </div>
        ) : confirmDiscard ? (
          <div className="flex gap-2">
            <button type="button" onClick={onDiscard} className="h-12 flex-1 rounded-2xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700">Wirklich verwerfen</button>
            <button type="button" onClick={() => setConfirmDiscard(false)} className="h-12 rounded-2xl border border-line px-4 text-sm text-muted hover:text-ink">Nein</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDiscard(true)} className="h-12 rounded-2xl border border-line text-sm font-semibold text-red-600 hover:bg-red-500/10">Training verwerfen</button>
        )}
      </div>
      {isRunning && <p className="-mt-2 text-center text-xs text-muted">Beim Beenden werden Sätze ohne Wiederholungen entfernt.</p>}

      {restEnd !== null && restLeft > -3 && (
        <div role="timer" aria-live="off" className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex w-fit items-center gap-1 rounded-full border border-line bg-surface px-2 py-1.5 shadow-2xl lg:bottom-6 lg:ml-[calc(50%+7.5rem)] lg:-translate-x-1/2">
          <span className={cn("px-2 text-sm font-semibold tabular-nums", restLeft <= 0 ? "text-forest" : "text-ink")}>{restLeft > 0 ? `Pause ${formatClock(restLeft)}` : "Weiter geht's!"}</span>
          <button type="button" onClick={() => adjustRest(-15)} aria-label="15 Sekunden weniger" className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><Minus size={15} /></button>
          <button type="button" onClick={() => adjustRest(15)} aria-label="15 Sekunden mehr" className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><Plus size={15} /></button>
          <button type="button" onClick={() => setRestEnd(null)} aria-label="Pause beenden" className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><X size={15} /></button>
        </div>
      )}

      <ExercisePicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        exercises={exercises}
        workouts={workouts}
        onPick={(exerciseId) => update({ exercises: [...workout.exercises, newWorkoutExercise(exerciseId, workouts, workout)] }, true)}
        onCreate={(exercise) => {
          onCreateExercise(exercise);
          update({ exercises: [...workout.exercises, newWorkoutExercise(exercise.id, workouts, workout)] }, true);
        }}
      />
    </div>
  );
}

function ExerciseBlock({
  block,
  workout,
  workouts,
  exercise,
  onChange,
  onRemove,
  onSetDone,
}: {
  block: WorkoutExercise;
  workout: GymWorkout;
  workouts: GymWorkout[];
  exercise: GymExercise | undefined;
  onChange: (change: (block: WorkoutExercise) => WorkoutExercise, immediate?: boolean) => void;
  onRemove: () => void;
  onSetDone: () => void;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const bodyweight = exercise?.kind === "bodyweight";
  const previous = useMemo(() => previousPerformance(workouts, block.exerciseId, workout), [workouts, block.exerciseId, workout]);
  // Best estimated 1RM before this workout, for the PR badge.
  const bestBefore = useMemo(() => {
    const sessions = exerciseSessions(workouts.filter((entry) => entry.id !== workout.id && (entry.dateKey < workout.dateKey || (entry.dateKey === workout.dateKey && entry.startedAt < workout.startedAt))), block.exerciseId);
    return Math.max(0, ...sessions.map((session) => (bodyweight ? session.maxReps : session.bestOneRepMax) ?? 0));
  }, [workouts, workout, block.exerciseId, bodyweight]);

  // Previous sets lined up by type: warm-ups with warm-ups, work sets with work sets.
  const previousFor = (set: GymSet, index: number) => {
    if (!previous) return null;
    const sameType = previous.sets.filter((entry) => entry.type === set.type);
    const position = block.sets.slice(0, index).filter((entry) => entry.type === set.type).length;
    return sameType[position] ?? null;
  };

  const updateSet = (setId: string, changes: Partial<GymSet>, immediate = false) =>
    onChange((current) => ({ ...current, sets: current.sets.map((set) => set.id === setId ? { ...set, ...changes } : set) }), immediate);

  const setLabels = block.sets.map((set, index) => set.type === "warmup" ? "W" : String(block.sets.slice(0, index + 1).filter((entry) => entry.type === "normal").length));

  return (
    <Card className="p-3 sm:p-4">
      <div className="mb-2 flex items-start justify-between gap-2 px-1">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-forest">{exercise?.name ?? "Gelöschte Übung"}</h3>
          <p className="text-xs text-muted">
            {previous
              ? <>Letztes Mal ({formatters.dayMonthShort.format(parseDateKey(previous.workout.dateKey))}): {previous.sets.filter((set) => set.type === "normal").map((set) => formatSet(set, bodyweight)).join(", ")}</>
              : "Zum ersten Mal dabei"}
          </p>
          {block.targetReps && <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-forest"><Target size={12} />Ziel: {block.sets.filter((set) => set.type === "normal").length} × {block.targetReps.replace("-", "–")} Wdh</p>}
        </div>
        {confirmRemove ? (
          <span className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={onRemove} className="rounded-full bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">Entfernen</button>
            <button type="button" onClick={() => setConfirmRemove(false)} aria-label="Abbrechen" className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-2"><X size={14} /></button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmRemove(true)} aria-label="Übung entfernen" className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-red-600"><Trash2 size={15} /></button>
        )}
      </div>

      <div className="grid grid-cols-[2rem_minmax(0,1fr)_4.25rem_3.5rem_2.25rem_1.5rem] items-center gap-x-1.5 gap-y-1.5 text-sm">
        <span className="text-center text-[11px] font-semibold uppercase tracking-wide text-muted">Satz</span>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Vorher</span>
        <span className="text-center text-[11px] font-semibold uppercase tracking-wide text-muted">{bodyweight ? "+kg" : "kg"}</span>
        <span className="text-center text-[11px] font-semibold uppercase tracking-wide text-muted">Wdh</span>
        <span className="text-center text-[11px] font-semibold uppercase tracking-wide text-muted"><Check size={13} className="mx-auto" /></span>
        <span />

        {block.sets.map((set, index) => {
          const prev = previousFor(set, index);
          const weight = parseAmount(set.weight) ?? 0;
          const reps = parseAmount(set.reps) ?? 0;
          const score = bodyweight ? reps : estimateOneRepMax(weight, reps) ?? 0;
          const isRecord = set.done && set.type === "normal" && bestBefore > 0 && score > bestBefore;
          const rowTone = set.done ? "bg-sage" : "";
          return (
            <div key={set.id} className="contents">
              <button
                type="button"
                onClick={() => updateSet(set.id, { type: set.type === "warmup" ? "normal" : "warmup" }, true)}
                title="Tippen: Aufwärmsatz an/aus"
                className={cn("grid h-9 place-items-center rounded-lg text-sm font-semibold", set.type === "warmup" ? "text-amber-600 dark:text-amber-400" : "text-ink", rowTone)}
              >
                {setLabels[index]}
              </button>
              <button
                type="button"
                disabled={!prev}
                onClick={() => prev && updateSet(set.id, { weight: prev.weight > 0 ? amountInput(prev.weight) : bodyweight ? "" : "0", reps: String(prev.reps) })}
                title={prev ? "Tippen: Werte übernehmen" : undefined}
                className={cn("flex h-9 min-w-0 items-center gap-1 truncate rounded-lg px-1.5 text-left text-xs tabular-nums text-muted enabled:hover:bg-surface-2 enabled:hover:text-ink", rowTone)}
              >
                <span className="truncate">{prev ? formatSet(prev, bodyweight) : "—"}</span>
                {isRecord && <Trophy size={13} className="shrink-0 text-amber-500" aria-label="Neuer Rekord" />}
              </button>
              <input
                inputMode="decimal"
                aria-label={`Gewicht Satz ${index + 1}`}
                value={set.weight}
                placeholder={prev && (prev.weight > 0 || !bodyweight) ? formatKg(prev.weight) : bodyweight ? "0" : "kg"}
                onChange={(event) => updateSet(set.id, { weight: event.target.value.replace(/[^0-9.,]/g, "").slice(0, 7) })}
                className={cn("h-9 w-full min-w-0 rounded-lg border border-line bg-surface px-1 text-center text-base tabular-nums text-ink outline-none placeholder:text-muted/60 focus-visible:ring-2 focus-visible:ring-forest sm:text-sm", set.done && "border-transparent bg-sage font-semibold")}
              />
              <input
                inputMode="numeric"
                aria-label={`Wiederholungen Satz ${index + 1}`}
                value={set.reps}
                placeholder={prev ? String(prev.reps) : block.targetReps ? block.targetReps.split("-").at(-1) : "0"}
                onChange={(event) => updateSet(set.id, { reps: event.target.value.replace(/\D/g, "").slice(0, 4) })}
                className={cn("h-9 w-full min-w-0 rounded-lg border border-line bg-surface px-1 text-center text-base tabular-nums text-ink outline-none placeholder:text-muted/60 focus-visible:ring-2 focus-visible:ring-forest sm:text-sm", set.done && "border-transparent bg-sage font-semibold")}
              />
              <button
                type="button"
                aria-label={set.done ? `Satz ${index + 1} nicht mehr abhaken` : `Satz ${index + 1} abhaken`}
                aria-pressed={set.done}
                onClick={() => {
                  if (set.done) { updateSet(set.id, { done: false }, true); return; }
                  // Like Strong and Hevy: ticking an empty set takes the shown preview values.
                  const fill: Partial<GymSet> = { done: true };
                  if (!set.reps && prev) fill.reps = String(prev.reps);
                  if (!set.weight && prev && prev.weight > 0) fill.weight = amountInput(prev.weight);
                  if (!set.reps && !prev && block.targetReps) fill.reps = block.targetReps.split("-").at(-1);
                  if (!(fill.reps ?? set.reps)) return;
                  updateSet(set.id, fill, true);
                  onSetDone();
                }}
                className={cn("grid h-9 place-items-center rounded-lg border transition-colors", set.done ? "border-forest bg-forest text-forest-contrast" : "border-line text-muted hover:border-forest hover:text-forest")}
              >
                <Check size={16} strokeWidth={2.5} />
              </button>
              <button
                type="button"
                aria-label={`Satz ${index + 1} löschen`}
                onClick={() => onChange((current) => ({ ...current, sets: current.sets.filter((entry) => entry.id !== set.id) }), true)}
                className="grid h-9 place-items-center rounded-lg text-muted/70 hover:text-red-600"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => onChange((current) => ({ ...current, sets: [...current.sets, newSet(current.sets.at(-1))] }), true)}
        className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-surface-2 text-sm font-medium text-ink hover:bg-sage"
      >
        <Plus size={15} />Satz hinzufügen
      </button>
    </Card>
  );
}

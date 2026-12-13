/**
 * Gym training log: exercise library, workouts with sets, local storage,
 * Supabase sync (migration 005) and the numbers behind the progress charts.
 */
import { createPendingSet, enqueueCloudWrite, getActiveCloudUserId, isMissingSchema, TYPING_SYNC_DELAY_MS } from "@/lib/cloud-sync";
import { isDateKeyFormat } from "@/lib/dates";
import { notifyChange, readStorage, removeStorage, writeStorage } from "@/lib/local-store";
import { supabase } from "@/lib/supabase";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type MuscleGroup = "chest" | "back" | "legs" | "shoulders" | "arms" | "core" | "other";
export type ExerciseKind = "weight" | "bodyweight";
export type SetType = "normal" | "warmup";

export type GymExercise = {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  kind: ExerciseKind;
  custom: boolean;
  archived: boolean;
};

/** Weight and reps are kept as typed text, so "62," stays editable. */
export type GymSet = { id: string; weight: string; reps: string; done: boolean; type: SetType };

export type WorkoutExercise = { id: string; exerciseId: string; note: string; sets: GymSet[] };

export type GymWorkout = {
  id: string;
  name: string;
  dateKey: string;
  startedAt: string;
  /** null while the workout is still running. */
  finishedAt: string | null;
  note: string;
  exercises: WorkoutExercise[];
  updatedAt: string;
};

export const muscleGroups: { id: MuscleGroup; label: string }[] = [
  { id: "chest", label: "Brust" },
  { id: "back", label: "Rücken" },
  { id: "legs", label: "Beine" },
  { id: "shoulders", label: "Schultern" },
  { id: "arms", label: "Arme" },
  { id: "core", label: "Bauch" },
  { id: "other", label: "Sonstiges" },
];

const muscleGroupIds = new Set<string>(muscleGroups.map((group) => group.id));
export const EXERCISE_NAME_MAX = 60;
export const WORKOUT_NAME_MAX = 60;

/* ------------------------------------------------------------------ */
/* Built-in exercise library                                           */
/* ------------------------------------------------------------------ */

const library: [string, string, MuscleGroup, ExerciseKind?][] = [
  ["bench-press", "Bankdrücken (Langhantel)", "chest"],
  ["incline-bench-press", "Schrägbankdrücken (Langhantel)", "chest"],
  ["db-bench-press", "Bankdrücken (Kurzhantel)", "chest"],
  ["incline-db-press", "Schrägbankdrücken (Kurzhantel)", "chest"],
  ["chest-press-machine", "Brustpresse (Maschine)", "chest"],
  ["chest-fly", "Butterfly (Maschine)", "chest"],
  ["cable-crossover", "Cable Crossover", "chest"],
  ["dips", "Dips", "chest", "bodyweight"],
  ["push-up", "Liegestütze", "chest", "bodyweight"],
  ["deadlift", "Kreuzheben", "back"],
  ["pull-up", "Klimmzüge", "back", "bodyweight"],
  ["chin-up", "Klimmzüge (Untergriff)", "back", "bodyweight"],
  ["lat-pulldown", "Latzug", "back"],
  ["barbell-row", "Rudern (Langhantel)", "back"],
  ["db-row", "Rudern einarmig (Kurzhantel)", "back"],
  ["seated-cable-row", "Rudern am Kabel (sitzend)", "back"],
  ["t-bar-row", "T-Bar-Rudern", "back"],
  ["back-extension", "Hyperextensions", "back"],
  ["squat", "Kniebeuge (Langhantel)", "legs"],
  ["front-squat", "Frontkniebeuge", "legs"],
  ["hack-squat", "Hackenschmidt-Kniebeuge", "legs"],
  ["leg-press", "Beinpresse", "legs"],
  ["romanian-deadlift", "Rumänisches Kreuzheben", "legs"],
  ["bulgarian-split-squat", "Bulgarian Split Squat", "legs"],
  ["lunge", "Ausfallschritte", "legs"],
  ["hip-thrust", "Hip Thrust", "legs"],
  ["leg-extension", "Beinstrecker", "legs"],
  ["leg-curl", "Beinbeuger", "legs"],
  ["calf-raise", "Wadenheben", "legs"],
  ["overhead-press", "Schulterdrücken (Langhantel)", "shoulders"],
  ["db-shoulder-press", "Schulterdrücken (Kurzhantel)", "shoulders"],
  ["lateral-raise", "Seitheben", "shoulders"],
  ["rear-delt-fly", "Reverse Butterfly", "shoulders"],
  ["face-pull", "Face Pulls", "shoulders"],
  ["shrug", "Shrugs", "shoulders"],
  ["barbell-curl", "Bizepscurls (Langhantel)", "arms"],
  ["db-curl", "Bizepscurls (Kurzhantel)", "arms"],
  ["hammer-curl", "Hammercurls", "arms"],
  ["preacher-curl", "Scottcurls", "arms"],
  ["triceps-pushdown", "Trizepsdrücken am Kabel", "arms"],
  ["overhead-triceps", "Trizeps über Kopf (Kabel)", "arms"],
  ["skull-crusher", "French Press", "arms"],
  ["cable-crunch", "Crunches am Kabel", "core"],
  ["hanging-leg-raise", "Beinheben hängend", "core", "bodyweight"],
  ["ab-wheel", "Ab Wheel", "core", "bodyweight"],
];

export const builtInExercises: GymExercise[] = library.map(([id, name, muscleGroup, kind = "weight"]) => ({
  id, name, muscleGroup, kind, custom: false, archived: false,
}));

/* ------------------------------------------------------------------ */
/* Parsing and normalizing                                             */
/* ------------------------------------------------------------------ */

/** Accepts "62,5" and "62.5". Returns null for empty or invalid input. */
export function parseAmount(value: string) {
  const trimmed = value.trim().replace(",", ".");
  if (trimmed === "") return null;
  const number = Number(trimmed);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function amountText(value: unknown, max: number) {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 && value <= max ? String(value) : "";
  if (typeof value !== "string") return "";
  return value.replace(/[^0-9.,]/g, "").slice(0, 7);
}

function normalizeSets(value: unknown): GymSet[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).flatMap((entry): GymSet[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    return [{
      id: typeof item.id === "string" && item.id ? item.id.slice(0, 64) : crypto.randomUUID(),
      weight: amountText(item.weight, 2000),
      reps: amountText(item.reps, 1000).replace(/[.,].*/, ""),
      done: item.done === true,
      type: item.type === "warmup" ? "warmup" : "normal",
    }];
  });
}

function normalizeWorkoutExercises(value: unknown): WorkoutExercise[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 40).flatMap((entry): WorkoutExercise[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.exerciseId !== "string" || !item.exerciseId || item.exerciseId.length > 64) return [];
    return [{
      id: typeof item.id === "string" && item.id ? item.id.slice(0, 64) : crypto.randomUUID(),
      exerciseId: item.exerciseId,
      note: typeof item.note === "string" ? item.note.slice(0, 200) : "",
      sets: normalizeSets(item.sets),
    }];
  });
}

export function normalizeWorkouts(value: unknown): GymWorkout[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((entry): GymWorkout[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || seen.has(item.id) || !isDateKeyFormat(item.dateKey) || typeof item.startedAt !== "string") return [];
    seen.add(item.id);
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, WORKOUT_NAME_MAX) : "Training";
    return [{
      id: item.id,
      name,
      dateKey: item.dateKey,
      startedAt: item.startedAt,
      finishedAt: typeof item.finishedAt === "string" ? item.finishedAt : null,
      note: typeof item.note === "string" ? item.note.slice(0, 1000) : "",
      exercises: normalizeWorkoutExercises(item.exercises),
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
    }];
  }).sort(compareWorkouts);
}

export function normalizeCustomExercises(value: unknown): GymExercise[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>(builtInExercises.map((exercise) => exercise.id));
  return value.flatMap((entry): GymExercise[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name.trim().slice(0, EXERCISE_NAME_MAX) : "";
    if (typeof item.id !== "string" || !item.id || item.id.length > 64 || !name || seen.has(item.id)) return [];
    seen.add(item.id);
    return [{
      id: item.id,
      name,
      muscleGroup: typeof item.muscleGroup === "string" && muscleGroupIds.has(item.muscleGroup) ? item.muscleGroup as MuscleGroup : "other",
      kind: item.kind === "bodyweight" ? "bodyweight" : "weight",
      custom: true,
      archived: item.archived === true,
    }];
  });
}

/** Oldest first. */
function compareWorkouts(first: GymWorkout, second: GymWorkout) {
  return first.dateKey.localeCompare(second.dateKey) || first.startedAt.localeCompare(second.startedAt);
}

/* ------------------------------------------------------------------ */
/* Local store                                                         */
/* ------------------------------------------------------------------ */

const WORKOUTS_KEY = "daymark-gym-workouts";
const EXERCISES_KEY = "daymark-gym-exercises";
const GYM_USER_KEY = "daymark-gym-user";

let workoutMemory: GymWorkout[] = [];
let exerciseMemory: GymExercise[] = [];
let gymCloudReady = false;
/** True once the gym tables were checked for the signed-in user. */
let gymCloudChecked = false;

function readJson<T>(key: string, normalize: (raw: unknown) => T, fallback: T) {
  try {
    const saved = readStorage(key);
    return saved ? normalize(JSON.parse(saved) as unknown) : fallback;
  } catch {
    return fallback;
  }
}

export function getStoredWorkouts() {
  workoutMemory = readJson(WORKOUTS_KEY, normalizeWorkouts, workoutMemory);
  return workoutMemory;
}

export function getCustomExercises() {
  exerciseMemory = readJson(EXERCISES_KEY, normalizeCustomExercises, exerciseMemory);
  return exerciseMemory;
}

function writeWorkouts(workouts: GymWorkout[]) {
  workoutMemory = normalizeWorkouts(workouts);
  writeStorage(WORKOUTS_KEY, JSON.stringify(workoutMemory));
}

function writeCustomExercises(exercises: GymExercise[]) {
  exerciseMemory = normalizeCustomExercises(exercises);
  writeStorage(EXERCISES_KEY, JSON.stringify(exerciseMemory));
}

export function clearGymLocal() {
  workoutMemory = [];
  exerciseMemory = [];
  gymCloudReady = false;
  gymCloudChecked = false;
  removeStorage(WORKOUTS_KEY);
  removeStorage(EXERCISES_KEY);
  removeStorage(GYM_USER_KEY);
  notifyChange();
}

export type GymSnapshot = {
  workouts: GymWorkout[];
  customExercises: GymExercise[];
  cloudReady: boolean;
  cloudChecked: boolean;
};

export const emptyGymSnapshot = JSON.stringify({ workouts: [], customExercises: [], cloudReady: false, cloudChecked: false } satisfies GymSnapshot);

export function getGymSnapshot() {
  return JSON.stringify({
    workouts: getStoredWorkouts(),
    customExercises: getCustomExercises(),
    cloudReady: gymCloudReady,
    cloudChecked: gymCloudChecked,
  } satisfies GymSnapshot);
}

/* ------------------------------------------------------------------ */
/* Cloud sync                                                          */
/* ------------------------------------------------------------------ */

type CloudWorkoutRow = {
  id: string;
  name: string;
  workout_date: string;
  started_at: string;
  finished_at: string | null;
  note: string | null;
  exercises: unknown;
  updated_at: string;
  deleted_at: string | null;
};

type CloudExerciseRow = { id: string; name: string; muscle_group: string; kind: string; archived: boolean };

const pendingWorkouts = createPendingSet("daymark-pending-gym-workouts");
const pendingWorkoutDeletes = createPendingSet("daymark-pending-gym-deletes");
const pendingExercises = createPendingSet("daymark-pending-gym-exercises");

function toCloudWorkout(userId: string, workout: GymWorkout) {
  return {
    id: workout.id,
    user_id: userId,
    name: workout.name,
    workout_date: workout.dateKey,
    started_at: workout.startedAt,
    finished_at: workout.finishedAt,
    note: workout.note || null,
    exercises: workout.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set, weight: parseAmount(set.weight), reps: parseAmount(set.reps) })),
    })),
    updated_at: workout.updatedAt || new Date().toISOString(),
    deleted_at: null,
  };
}

function fromCloudWorkout(row: CloudWorkoutRow) {
  return normalizeWorkouts([{
    id: row.id,
    name: row.name,
    dateKey: row.workout_date,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    note: row.note ?? "",
    exercises: row.exercises,
    updatedAt: row.updated_at,
  }])[0];
}

function toCloudExercise(userId: string, exercise: GymExercise) {
  return {
    user_id: userId,
    id: exercise.id,
    name: exercise.name,
    muscle_group: exercise.muscleGroup,
    kind: exercise.kind,
    archived: exercise.archived,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Loads workouts and custom exercises for the signed-in user and uploads local
 * changes that have not reached the cloud yet. Without migration 005 the gym
 * log stays on this device.
 */
export async function loadGymCloud(userId: string, signal: AbortSignal) {
  if (!supabase) return;
  const loadStarted = new Date().toISOString();
  const localBelongsToUser = (() => {
    const owner = readStorage(GYM_USER_KEY);
    return !owner || owner === userId;
  })();
  const localWorkouts = localBelongsToUser ? getStoredWorkouts() : [];
  const localExercises = localBelongsToUser ? getCustomExercises() : [];

  const exerciseResult = await supabase.from("gym_exercises").select("id, name, muscle_group, kind, archived").abortSignal(signal);
  if (exerciseResult.error) {
    if (!isMissingSchema(exerciseResult.error)) throw exerciseResult.error;
    gymCloudReady = false;
    gymCloudChecked = true;
    if (!localBelongsToUser) { writeWorkouts([]); writeCustomExercises([]); }
    writeStorage(GYM_USER_KEY, userId);
    notifyChange();
    return;
  }

  // Custom exercises: remote wins unless local edits are still pending.
  const remoteExercises = normalizeCustomExercises(((exerciseResult.data ?? []) as CloudExerciseRow[]).map((row) => ({
    id: row.id, name: row.name, muscleGroup: row.muscle_group, kind: row.kind, archived: row.archived,
  })));
  const exercisePending = localBelongsToUser && pendingExercises.get(userId).has("all");
  const mergedExercises = new Map(remoteExercises.map((exercise) => [exercise.id, exercise]));
  const exercisesToUpload = localExercises.filter((exercise) => exercisePending || !mergedExercises.has(exercise.id));
  exercisesToUpload.forEach((exercise) => mergedExercises.set(exercise.id, exercise));
  if (exercisesToUpload.length) {
    const { error } = await supabase.from("gym_exercises")
      .upsert(exercisesToUpload.map((exercise) => toCloudExercise(userId, exercise)), { onConflict: "user_id,id" })
      .abortSignal(signal);
    if (error) throw error;
  }
  pendingExercises.remove(userId, "all");

  const deletes = localBelongsToUser ? pendingWorkoutDeletes.get(userId) : new Set<string>();
  if (deletes.size) {
    const { error } = await supabase.from("gym_workouts")
      .update({ deleted_at: new Date().toISOString() }).eq("user_id", userId).in("id", [...deletes]).abortSignal(signal);
    if (error) throw error;
    deletes.forEach((id) => pendingWorkoutDeletes.remove(userId, id));
  }

  const { data, error } = await supabase.from("gym_workouts")
    .select("id, name, workout_date, started_at, finished_at, note, exercises, updated_at, deleted_at")
    .order("workout_date", { ascending: true })
    .abortSignal(signal);
  if (error) throw error;

  const rows = (data ?? []) as CloudWorkoutRow[];
  const remoteIds = new Set(rows.map((row) => row.id));
  const deletedIds = new Set([...rows.filter((row) => row.deleted_at).map((row) => row.id), ...deletes]);
  const pending = localBelongsToUser ? pendingWorkouts.get(userId) : new Set<string>();
  const merged = new Map<string, GymWorkout>();
  for (const row of rows) {
    if (row.deleted_at) continue;
    const workout = fromCloudWorkout(row);
    if (workout) merged.set(workout.id, workout);
  }
  const workoutsToUpload = localWorkouts.filter((workout) => !deletedIds.has(workout.id) && (pending.has(workout.id) || !remoteIds.has(workout.id)));
  workoutsToUpload.forEach((workout) => merged.set(workout.id, workout));
  if (workoutsToUpload.length) {
    const { error: uploadError } = await supabase.from("gym_workouts")
      .upsert(workoutsToUpload.map((workout) => toCloudWorkout(userId, workout)), { onConflict: "id" })
      .abortSignal(signal);
    if (uploadError) throw uploadError;
    workoutsToUpload.forEach((workout) => pendingWorkouts.remove(userId, workout.id));
  }

  // Workouts edited while this load was running keep their local version and upload on the next save or load.
  for (const workout of getStoredWorkouts()) {
    if (workout.updatedAt > loadStarted) {
      merged.set(workout.id, workout);
      pendingWorkouts.add(userId, workout.id);
    }
  }

  gymCloudReady = true;
  gymCloudChecked = true;
  writeWorkouts([...merged.values()]);
  writeCustomExercises([...mergedExercises.values()]);
  writeStorage(GYM_USER_KEY, userId);
  notifyChange();
}

const workoutVersions: Record<string, number> = {};

function uploadWorkout(id: string): Promise<void> {
  let version = 0;
  return enqueueCloudWrite({
    before: (userId) => {
      pendingWorkouts.add(userId, id);
      version = (workoutVersions[id] ?? 0) + 1;
      workoutVersions[id] = version;
    },
  }, async (client, userId) => {
    if (!gymCloudReady) return;
    const workout = getStoredWorkouts().find((entry) => entry.id === id);
    if (!workout) return;
    const { error } = await client.from("gym_workouts").upsert(toCloudWorkout(userId, workout), { onConflict: "id" });
    if (error) throw error;
    if (workoutVersions[id] === version) pendingWorkouts.remove(userId, id);
  });
}

const workoutTimers = new Map<string, { timer: ReturnType<typeof setTimeout>; waiters: { resolve: () => void; reject: (error: unknown) => void }[] }>();

function runWorkoutUpload(id: string) {
  const entry = workoutTimers.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  workoutTimers.delete(id);
  uploadWorkout(id).then(
    () => entry.waiters.forEach(({ resolve }) => resolve()),
    (error: unknown) => entry.waiters.forEach(({ reject }) => reject(error)),
  );
}

/** Sends typed set values that are still waiting for the debounce. */
export function flushGymSyncs() {
  [...workoutTimers.keys()].forEach(runWorkoutUpload);
}

/** Saves a workout locally and uploads it once typing pauses (or right away). */
export function saveWorkout(workout: GymWorkout, options: { immediate?: boolean } = {}): Promise<void> {
  const updated = { ...workout, updatedAt: new Date().toISOString() };
  const others = getStoredWorkouts().filter((entry) => entry.id !== workout.id);
  writeWorkouts([...others, updated]);
  notifyChange();

  const userId = getActiveCloudUserId();
  if (!supabase || !userId || !gymCloudReady) return Promise.resolve();
  pendingWorkouts.add(userId, workout.id);
  if (options.immediate) {
    // An immediate write already contains the latest values of a debounced one.
    const existing = workoutTimers.get(workout.id);
    if (existing) { clearTimeout(existing.timer); workoutTimers.delete(workout.id); }
    const write = uploadWorkout(workout.id);
    write.then(
      () => existing?.waiters.forEach(({ resolve }) => resolve()),
      (error: unknown) => existing?.waiters.forEach(({ reject }) => reject(error)),
    );
    return write;
  }
  return new Promise((resolve, reject) => {
    const entry = workoutTimers.get(workout.id);
    if (entry) clearTimeout(entry.timer);
    workoutTimers.set(workout.id, {
      waiters: [...(entry?.waiters ?? []), { resolve, reject }],
      timer: setTimeout(() => runWorkoutUpload(workout.id), TYPING_SYNC_DELAY_MS),
    });
  });
}

export function deleteWorkout(id: string): Promise<void> {
  const timer = workoutTimers.get(id);
  if (timer) { clearTimeout(timer.timer); workoutTimers.delete(id); timer.waiters.forEach(({ resolve }) => resolve()); }
  writeWorkouts(getStoredWorkouts().filter((entry) => entry.id !== id));
  notifyChange();
  if (!gymCloudReady) return Promise.resolve();
  return enqueueCloudWrite({
    before: (userId) => { pendingWorkoutDeletes.add(userId, id); pendingWorkouts.remove(userId, id); },
  }, async (client, userId) => {
    const { error } = await client.from("gym_workouts").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
    if (error) throw error;
    pendingWorkoutDeletes.remove(userId, id);
  });
}

export function saveCustomExercises(exercises: GymExercise[]): Promise<void> {
  writeCustomExercises(exercises);
  notifyChange();
  if (!gymCloudReady) return Promise.resolve();
  const snapshot = getCustomExercises();
  return enqueueCloudWrite({
    before: (userId) => pendingExercises.add(userId, "all"),
  }, async (client, userId) => {
    if (!snapshot.length) { pendingExercises.remove(userId, "all"); return; }
    const { error } = await client.from("gym_exercises").upsert(snapshot.map((exercise) => toCloudExercise(userId, exercise)), { onConflict: "user_id,id" });
    if (error) throw error;
    pendingExercises.remove(userId, "all");
  });
}

/* ------------------------------------------------------------------ */
/* Building workouts                                                   */
/* ------------------------------------------------------------------ */

export function newSet(previous?: GymSet): GymSet {
  return { id: crypto.randomUUID(), weight: previous?.weight ?? "", reps: "", done: false, type: "normal" };
}

export function newWorkout(dateKey: string, name = "Training", exercises: WorkoutExercise[] = []): GymWorkout {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), name, dateKey, startedAt: now, finishedAt: null, note: "", exercises, updatedAt: now };
}

/** A new exercise block with as many empty sets as last time (at least one). */
export function newWorkoutExercise(exerciseId: string, workouts: GymWorkout[], before?: GymWorkout): WorkoutExercise {
  const previous = previousPerformance(workouts, exerciseId, before);
  const count = Math.max(1, Math.min(10, previous?.sets.length ?? 3));
  return {
    id: crypto.randomUUID(),
    exerciseId,
    note: "",
    sets: Array.from({ length: count }, (_, index) => ({ ...newSet(), type: previous?.sets[index]?.type ?? "normal" })),
  };
}

/** Same exercises and number of sets as `template`, with empty values. */
export function repeatWorkout(template: GymWorkout, dateKey: string, workouts: GymWorkout[]) {
  const draft = newWorkout(dateKey, template.name);
  draft.exercises = template.exercises.map((exercise) => {
    const block = newWorkoutExercise(exercise.exerciseId, workouts, draft);
    const count = Math.max(1, exercise.sets.length);
    block.sets = Array.from({ length: count }, (_, index) => ({ ...newSet(), type: exercise.sets[index]?.type ?? "normal" }));
    return block;
  });
  return draft;
}

/* ------------------------------------------------------------------ */
/* Analysis                                                            */
/* ------------------------------------------------------------------ */

export type SetValues = { weight: number; reps: number; type: SetType };

/** Sets with reps entered. Bodyweight sets may have no weight (counted as 0 kg extra). */
export function filledSets(sets: GymSet[]): SetValues[] {
  return sets.flatMap((set) => {
    const reps = parseAmount(set.reps);
    if (reps === null || reps <= 0) return [];
    return [{ weight: parseAmount(set.weight) ?? 0, reps: Math.round(reps), type: set.type }];
  });
}

/** Estimated one-rep max (Epley). Sets above 12 reps are too unreliable to count. */
export function estimateOneRepMax(weight: number, reps: number) {
  if (weight <= 0 || reps <= 0 || reps > 12) return null;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export type PreviousPerformance = { workout: GymWorkout; sets: SetValues[] };

/** The latest earlier workout that has filled sets for this exercise. */
export function previousPerformance(workouts: GymWorkout[], exerciseId: string, before?: GymWorkout): PreviousPerformance | null {
  const sorted = [...workouts].sort(compareWorkouts).reverse();
  for (const workout of sorted) {
    if (before && (workout.id === before.id || compareWorkouts(workout, before) > 0)) continue;
    const sets = workout.exercises.filter((exercise) => exercise.exerciseId === exerciseId).flatMap((exercise) => filledSets(exercise.sets));
    if (sets.length) return { workout, sets };
  }
  return null;
}

export type ExerciseSession = {
  workoutId: string;
  dateKey: string;
  bestOneRepMax: number | null;
  maxWeight: number;
  volume: number;
  maxReps: number;
  totalReps: number;
  sets: SetValues[];
};

/** One entry per workout that contains the exercise, oldest first. Warm-up sets are ignored. */
export function exerciseSessions(workouts: GymWorkout[], exerciseId: string): ExerciseSession[] {
  return [...workouts].sort(compareWorkouts).flatMap((workout) => {
    const sets = workout.exercises
      .filter((exercise) => exercise.exerciseId === exerciseId)
      .flatMap((exercise) => filledSets(exercise.sets))
      .filter((set) => set.type === "normal");
    if (!sets.length) return [];
    const oneRepMaxes = sets.flatMap((set) => { const value = estimateOneRepMax(set.weight, set.reps); return value === null ? [] : [value]; });
    return [{
      workoutId: workout.id,
      dateKey: workout.dateKey,
      bestOneRepMax: oneRepMaxes.length ? Math.max(...oneRepMaxes) : null,
      maxWeight: Math.max(...sets.map((set) => set.weight)),
      volume: sets.reduce((sum, set) => sum + set.weight * set.reps, 0),
      maxReps: Math.max(...sets.map((set) => set.reps)),
      totalReps: sets.reduce((sum, set) => sum + set.reps, 0),
      sets,
    }];
  });
}

export type ExerciseRecords = {
  bestOneRepMax: { value: number; dateKey: string } | null;
  maxWeight: { value: number; reps: number; dateKey: string } | null;
  bestSetVolume: { value: number; weight: number; reps: number; dateKey: string } | null;
  bestSessionVolume: { value: number; dateKey: string } | null;
  maxReps: { value: number; dateKey: string } | null;
  /** Heaviest weight per rep count (1–12). */
  repRecords: { reps: number; weight: number; dateKey: string }[];
};

export function exerciseRecords(sessions: ExerciseSession[]): ExerciseRecords {
  const records: ExerciseRecords = { bestOneRepMax: null, maxWeight: null, bestSetVolume: null, bestSessionVolume: null, maxReps: null, repRecords: [] };
  const byReps = new Map<number, { weight: number; dateKey: string }>();
  for (const session of sessions) {
    if (session.bestOneRepMax !== null && session.bestOneRepMax > (records.bestOneRepMax?.value ?? 0)) {
      records.bestOneRepMax = { value: session.bestOneRepMax, dateKey: session.dateKey };
    }
    if (session.volume > (records.bestSessionVolume?.value ?? 0)) records.bestSessionVolume = { value: session.volume, dateKey: session.dateKey };
    if (session.maxReps > (records.maxReps?.value ?? 0)) records.maxReps = { value: session.maxReps, dateKey: session.dateKey };
    for (const set of session.sets) {
      if (set.weight > 0 && (set.weight > (records.maxWeight?.value ?? 0) || (set.weight === records.maxWeight?.value && set.reps > records.maxWeight.reps))) {
        records.maxWeight = { value: set.weight, reps: set.reps, dateKey: session.dateKey };
      }
      const volume = set.weight * set.reps;
      if (volume > (records.bestSetVolume?.value ?? 0)) records.bestSetVolume = { value: volume, weight: set.weight, reps: set.reps, dateKey: session.dateKey };
      if (set.weight > 0 && set.reps <= 12 && set.weight > (byReps.get(set.reps)?.weight ?? 0)) byReps.set(set.reps, { weight: set.weight, dateKey: session.dateKey });
    }
  }
  records.repRecords = [...byReps.entries()].sort(([a], [b]) => a - b).map(([reps, value]) => ({ reps, ...value }));
  return records;
}

/** Total kg × reps of a workout, without warm-ups. */
export function workoutVolume(workout: GymWorkout) {
  return workout.exercises.reduce((sum, exercise) => sum + filledSets(exercise.sets)
    .filter((set) => set.type === "normal")
    .reduce((setSum, set) => setSum + set.weight * set.reps, 0), 0);
}

export function workoutSetCount(workout: GymWorkout) {
  return workout.exercises.reduce((sum, exercise) => sum + filledSets(exercise.sets).filter((set) => set.type === "normal").length, 0);
}

/** Minutes between start and end (or now while running). */
export function workoutMinutes(workout: GymWorkout, now = Date.now()) {
  const start = Date.parse(workout.startedAt);
  const end = workout.finishedAt ? Date.parse(workout.finishedAt) : now;
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, Math.round((end - start) / 60_000)) : 0;
}

/** Workout without sets that have no reps, and without exercises left empty. */
export function withoutEmptySets(workout: GymWorkout): GymWorkout {
  return {
    ...workout,
    exercises: workout.exercises
      .map((exercise) => ({ ...exercise, sets: exercise.sets.filter((set) => parseAmount(set.reps) !== null && (parseAmount(set.reps) ?? 0) > 0) }))
      .filter((exercise) => exercise.sets.length > 0),
  };
}

export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

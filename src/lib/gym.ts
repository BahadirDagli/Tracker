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

export type MovementPattern = "push" | "pull" | "legs" | "core";

export type GymExercise = {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  kind: ExerciseKind;
  pattern: MovementPattern;
  custom: boolean;
  archived: boolean;
};

/** Weight and reps are kept as typed text, so "62," stays editable. */
export type GymSet = { id: string; weight: string; reps: string; done: boolean; type: SetType };

export type WorkoutExercise = {
  id: string;
  exerciseId: string;
  note: string;
  /** Rep target from the routine, e.g. "8-12" (shown as a hint). */
  targetReps: string;
  sets: GymSet[];
};

export type RoutineExercise = { exerciseId: string; sets: number; reps: string };

/** A saved workout plan (Hevy: routine, Strong: template). */
export type GymRoutine = {
  id: string;
  name: string;
  category: WorkoutCategory | null;
  exercises: RoutineExercise[];
  sortOrder: number;
  updatedAt: string;
};

export type WorkoutCategory = "push" | "pull" | "legs" | "upper" | "lower" | "full" | "accessory" | "other";

export const workoutCategories: { id: WorkoutCategory; label: string; color: string; hint: string }[] = [
  { id: "push", label: "Push", color: "#f47230", hint: "Brust, Schultern, Trizeps" },
  { id: "pull", label: "Pull", color: "#257de0", hint: "Rücken, Bizeps" },
  { id: "legs", label: "Legs", color: "#2f9e6e", hint: "Beine, Po, Waden" },
  { id: "upper", label: "Oberkörper", color: "#8b5cf6", hint: "Push und Pull" },
  { id: "lower", label: "Unterkörper", color: "#0e9f9c", hint: "Beine und unterer Rücken" },
  { id: "full", label: "Ganzkörper", color: "#d99a00", hint: "Alles in einer Einheit" },
  { id: "accessory", label: "Accessory", color: "#d6457a", hint: "Arme, Bauch, Schwachstellen" },
  { id: "other", label: "Sonstiges", color: "#8a938c", hint: "" },
];

const categoryIds = new Set<string>(workoutCategories.map((category) => category.id));

export function isWorkoutCategory(value: unknown): value is WorkoutCategory {
  return typeof value === "string" && categoryIds.has(value);
}

export function categoryInfo(category: WorkoutCategory | null | undefined) {
  return workoutCategories.find((entry) => entry.id === category) ?? null;
}

/** Common splits, as in Liftoff and Hevy. */
export const splitPresets: { id: string; label: string; split: WorkoutCategory[] }[] = [
  { id: "ppl", label: "Push / Pull / Legs", split: ["push", "pull", "legs"] },
  { id: "ppla", label: "Push / Pull / Legs / Accessory", split: ["push", "pull", "legs", "accessory"] },
  { id: "ul", label: "Oberkörper / Unterkörper", split: ["upper", "lower"] },
  { id: "full", label: "Ganzkörper", split: ["full"] },
  { id: "ppl-ul", label: "PPL + Ober / Unter", split: ["push", "pull", "legs", "upper", "lower"] },
];

export type GymWorkout = {
  id: string;
  name: string;
  /** Push, Pull, Legs … null = not set (the app then shows a suggestion). */
  category: WorkoutCategory | null;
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

const library: [string, string, MuscleGroup, ExerciseKind?, MovementPattern?][] = [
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
  ["assisted-pull-up", "Klimmzüge (unterstützt)", "back"],
  ["straight-arm-pulldown", "Überzüge am Kabel", "back"],
  ["reverse-fly-cable", "Reverse Flys am Kabel", "shoulders", "weight", "pull"],
  ["lat-pulldown", "Latzug", "back"],
  ["barbell-row", "Rudern (Langhantel)", "back"],
  ["db-row", "Rudern einarmig (Kurzhantel)", "back"],
  ["seated-cable-row", "Rudern am Kabel (sitzend)", "back"],
  ["t-bar-row", "T-Bar-Rudern", "back"],
  ["back-extension", "Hyperextensions", "back", "weight", "legs"],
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
  ["seated-calf-raise", "Wadenheben sitzend", "legs"],
  ["hip-abduction", "Abduktoren (Maschine)", "legs"],
  ["hip-adduction", "Adduktoren (Maschine)", "legs"],
  ["goblet-squat", "Goblet Squat", "legs"],
  ["overhead-press", "Schulterdrücken (Langhantel)", "shoulders"],
  ["db-shoulder-press", "Schulterdrücken (Kurzhantel)", "shoulders"],
  ["lateral-raise", "Seitheben", "shoulders"],
  ["rear-delt-fly", "Reverse Butterfly", "shoulders", "weight", "pull"],
  ["face-pull", "Face Pulls", "shoulders", "weight", "pull"],
  ["shrug", "Shrugs", "shoulders", "weight", "pull"],
  ["barbell-curl", "Bizepscurls (Langhantel)", "arms", "weight", "pull"],
  ["db-curl", "Bizepscurls (Kurzhantel)", "arms", "weight", "pull"],
  ["hammer-curl", "Hammercurls", "arms", "weight", "pull"],
  ["preacher-curl", "Scottcurls", "arms", "weight", "pull"],
  ["triceps-pushdown", "Trizepsdrücken am Kabel", "arms", "weight", "push"],
  ["overhead-triceps", "Trizeps über Kopf (Kabel)", "arms", "weight", "push"],
  ["skull-crusher", "French Press", "arms", "weight", "push"],
  ["cable-curl", "Bizepscurls am Kabel", "arms", "weight", "pull"],
  ["dips-bench", "Bankdips", "arms", "bodyweight", "push"],
  ["wrist-curl", "Unterarmcurls", "arms", "weight", "pull"],
  ["cable-crunch", "Crunches am Kabel", "core"],
  ["hanging-leg-raise", "Beinheben hängend", "core", "bodyweight"],
  ["ab-wheel", "Ab Wheel", "core", "bodyweight"],
  ["crunch", "Crunches", "core", "bodyweight"],
  ["russian-twist", "Russian Twists", "core"],
];

/** Movement pattern from the muscle group, for own exercises. */
export function patternForGroup(group: MuscleGroup): MovementPattern {
  if (group === "chest" || group === "shoulders") return "push";
  if (group === "back") return "pull";
  if (group === "legs") return "legs";
  return "core";
}

export const builtInExercises: GymExercise[] = library.map(([id, name, muscleGroup, kind = "weight", pattern]) => ({
  id, name, muscleGroup, kind, pattern: pattern ?? patternForGroup(muscleGroup), custom: false, archived: false,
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

/** "8", "8-12" or "" */
export function normalizeRepTarget(value: unknown) {
  if (typeof value !== "string") return "";
  const match = /^\s*(\d{1,3})\s*(?:[-–]\s*(\d{1,3}))?\s*$/.exec(value);
  if (!match) return "";
  return match[2] && Number(match[2]) > Number(match[1]) ? `${match[1]}-${match[2]}` : match[1];
}

export function normalizeRoutines(value: unknown): GymRoutine[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((entry, index): GymRoutine[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name.trim().slice(0, WORKOUT_NAME_MAX) : "";
    if (typeof item.id !== "string" || !item.id || seen.has(item.id) || !name) return [];
    seen.add(item.id);
    const exercises = Array.isArray(item.exercises) ? item.exercises.slice(0, 40).flatMap((raw): RoutineExercise[] => {
      if (typeof raw !== "object" || raw === null) return [];
      const exercise = raw as Record<string, unknown>;
      if (typeof exercise.exerciseId !== "string" || !exercise.exerciseId || exercise.exerciseId.length > 64) return [];
      const sets = Number(exercise.sets);
      return [{ exerciseId: exercise.exerciseId, sets: Number.isInteger(sets) && sets >= 1 && sets <= 20 ? sets : 3, reps: normalizeRepTarget(exercise.reps) }];
    }) : [];
    return [{
      id: item.id,
      name,
      category: isWorkoutCategory(item.category) ? item.category : null,
      exercises,
      sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : index,
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
    }];
  }).sort((a, b) => a.sortOrder - b.sortOrder);
}

export function normalizeSplit(value: unknown): WorkoutCategory[] {
  return Array.isArray(value) ? value.filter(isWorkoutCategory).slice(0, 14) : [];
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
      targetReps: normalizeRepTarget(item.targetReps),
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
      category: isWorkoutCategory(item.category) ? item.category : null,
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
    const muscleGroup = typeof item.muscleGroup === "string" && muscleGroupIds.has(item.muscleGroup) ? item.muscleGroup as MuscleGroup : "other";
    return [{
      id: item.id,
      name,
      muscleGroup,
      kind: item.kind === "bodyweight" ? "bodyweight" : "weight",
      pattern: patternForGroup(muscleGroup),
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
const ROUTINES_KEY = "daymark-gym-routines";
const SPLIT_KEY = "daymark-gym-split";
const GYM_USER_KEY = "daymark-gym-user";

let workoutMemory: GymWorkout[] = [];
let exerciseMemory: GymExercise[] = [];
let routineMemory: GymRoutine[] = [];
let splitMemory: WorkoutCategory[] = [];
/** Migration 005 (workouts, exercises) is in the database. */
let gymCloudReady = false;
/** Migration 006 (categories, routines, split) is in the database. */
let gymV6Ready = false;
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

export function getStoredRoutines() {
  routineMemory = readJson(ROUTINES_KEY, normalizeRoutines, routineMemory);
  return routineMemory;
}

export function getStoredSplit() {
  splitMemory = readJson(SPLIT_KEY, normalizeSplit, splitMemory);
  return splitMemory;
}

function writeWorkouts(workouts: GymWorkout[]) {
  workoutMemory = normalizeWorkouts(workouts);
  writeStorage(WORKOUTS_KEY, JSON.stringify(workoutMemory));
}

function writeCustomExercises(exercises: GymExercise[]) {
  exerciseMemory = normalizeCustomExercises(exercises);
  writeStorage(EXERCISES_KEY, JSON.stringify(exerciseMemory));
}

function writeRoutines(routines: GymRoutine[]) {
  routineMemory = normalizeRoutines(routines);
  writeStorage(ROUTINES_KEY, JSON.stringify(routineMemory));
}

function writeSplit(split: WorkoutCategory[]) {
  splitMemory = normalizeSplit(split);
  writeStorage(SPLIT_KEY, JSON.stringify(splitMemory));
}

export function clearGymLocal() {
  workoutMemory = [];
  exerciseMemory = [];
  routineMemory = [];
  splitMemory = [];
  gymCloudReady = false;
  gymV6Ready = false;
  gymCloudChecked = false;
  [WORKOUTS_KEY, EXERCISES_KEY, ROUTINES_KEY, SPLIT_KEY, GYM_USER_KEY].forEach(removeStorage);
  notifyChange();
}

export type GymSnapshot = {
  workouts: GymWorkout[];
  customExercises: GymExercise[];
  routines: GymRoutine[];
  split: WorkoutCategory[];
  cloudReady: boolean;
  v6Ready: boolean;
  cloudChecked: boolean;
};

export const emptyGymSnapshot = JSON.stringify({
  workouts: [], customExercises: [], routines: [], split: [], cloudReady: false, v6Ready: false, cloudChecked: false,
} satisfies GymSnapshot);

export function getGymSnapshot() {
  return JSON.stringify({
    workouts: getStoredWorkouts(),
    customExercises: getCustomExercises(),
    routines: getStoredRoutines(),
    split: getStoredSplit(),
    cloudReady: gymCloudReady,
    v6Ready: gymV6Ready,
    cloudChecked: gymCloudChecked,
  } satisfies GymSnapshot);
}

/* ------------------------------------------------------------------ */
/* Cloud sync                                                          */
/* ------------------------------------------------------------------ */

type CloudWorkoutRow = {
  id: string;
  name: string;
  category?: string | null;
  workout_date: string;
  started_at: string;
  finished_at: string | null;
  note: string | null;
  exercises: unknown;
  updated_at: string;
  deleted_at: string | null;
};

type CloudExerciseRow = { id: string; name: string; muscle_group: string; kind: string; archived: boolean };

type CloudRoutineRow = { id: string; name: string; category: string | null; exercises: unknown; sort_order: number; updated_at: string; deleted_at: string | null };

const pendingWorkouts = createPendingSet("daymark-pending-gym-workouts");
const pendingWorkoutDeletes = createPendingSet("daymark-pending-gym-deletes");
const pendingExercises = createPendingSet("daymark-pending-gym-exercises");
const pendingRoutines = createPendingSet("daymark-pending-gym-routines");
const pendingRoutineDeletes = createPendingSet("daymark-pending-gym-routine-deletes");
/** Contains "split" while a split change has not reached the cloud. */
const pendingSettings = createPendingSet("daymark-pending-gym-settings");

function toCloudWorkout(userId: string, workout: GymWorkout) {
  return {
    id: workout.id,
    user_id: userId,
    name: workout.name,
    // The column only exists after migration 006.
    ...(gymV6Ready ? { category: workout.category } : {}),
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

function fromCloudWorkout(row: CloudWorkoutRow, local?: GymWorkout) {
  return normalizeWorkouts([{
    id: row.id,
    name: row.name,
    // Before migration 006 the category only lives on this device.
    category: gymV6Ready ? row.category : local?.category ?? null,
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

function toCloudRoutine(userId: string, routine: GymRoutine) {
  return {
    id: routine.id,
    user_id: userId,
    name: routine.name,
    category: routine.category,
    exercises: routine.exercises,
    sort_order: routine.sortOrder,
    updated_at: routine.updatedAt || new Date().toISOString(),
    deleted_at: null,
  };
}

/**
 * Loads workouts, custom exercises, routines and the split for the signed-in
 * user and uploads local changes that have not reached the cloud yet. Without
 * migration 005 the gym log stays on this device; without 006 categories,
 * routines and the split do.
 */
export async function loadGymCloud(userId: string, signal: AbortSignal) {
  const client = supabase;
  if (!client) return;
  const owner = readStorage(GYM_USER_KEY);
  const localBelongsToUser = !owner || owner === userId;

  const workoutQuery = (withCategory: boolean) => client.from("gym_workouts")
    .select(["id", "name", ...(withCategory ? ["category"] : []), "workout_date", "started_at", "finished_at", "note", "exercises", "updated_at", "deleted_at"].join(", "))
    .order("workout_date", { ascending: true })
    .abortSignal(signal);
  const [exerciseResult, firstWorkoutResult, routineResult, settingsResult] = await Promise.all([
    client.from("gym_exercises").select("id, name, muscle_group, kind, archived").abortSignal(signal),
    workoutQuery(true),
    client.from("gym_routines").select("id, name, category, exercises, sort_order, updated_at, deleted_at").abortSignal(signal),
    client.from("gym_settings").select("split").eq("user_id", userId).abortSignal(signal).maybeSingle(),
  ]);

  if (exerciseResult.error) {
    if (!isMissingSchema(exerciseResult.error)) throw exerciseResult.error;
    gymCloudReady = false;
    gymV6Ready = false;
    gymCloudChecked = true;
    if (!localBelongsToUser) { writeWorkouts([]); writeCustomExercises([]); writeRoutines([]); writeSplit([]); }
    writeStorage(GYM_USER_KEY, userId);
    notifyChange();
    return;
  }
  const v6Missing = [firstWorkoutResult, routineResult, settingsResult].some((result) => isMissingSchema(result.error));
  const workoutResult = isMissingSchema(firstWorkoutResult.error) ? await workoutQuery(false) : firstWorkoutResult;
  if (workoutResult.error) throw workoutResult.error;
  if (!v6Missing && routineResult.error) throw routineResult.error;
  if (!v6Missing && settingsResult.error) throw settingsResult.error;
  gymV6Ready = !v6Missing;

  // Everything up to notifyChange() runs without waiting, so edits made during the requests are kept.
  const none = new Set<string>();
  const localWorkouts = localBelongsToUser ? getStoredWorkouts() : [];
  const localExercises = localBelongsToUser ? getCustomExercises() : [];
  const localRoutines = localBelongsToUser ? getStoredRoutines() : [];
  const localSplit = localBelongsToUser ? getStoredSplit() : [];

  // Custom exercises: remote wins unless local edits are still pending.
  const remoteExercises = normalizeCustomExercises(((exerciseResult.data ?? []) as CloudExerciseRow[]).map((row) => ({
    id: row.id, name: row.name, muscleGroup: row.muscle_group, kind: row.kind, archived: row.archived,
  })));
  const exercisePending = localBelongsToUser && pendingExercises.get(userId).has("all");
  const mergedExercises = new Map(remoteExercises.map((exercise) => [exercise.id, exercise]));
  const exercisesToUpload = localExercises.filter((exercise) => exercisePending || !mergedExercises.has(exercise.id));
  exercisesToUpload.forEach((exercise) => mergedExercises.set(exercise.id, exercise));

  // Workouts
  const deletes = localBelongsToUser ? pendingWorkoutDeletes.get(userId) : none;
  const rows = (workoutResult.data ?? []) as unknown as CloudWorkoutRow[];
  const localById = new Map(localWorkouts.map((workout) => [workout.id, workout]));
  const remoteIds = new Set(rows.map((row) => row.id));
  const deletedIds = new Set([...rows.filter((row) => row.deleted_at).map((row) => row.id), ...deletes]);
  const pending = localBelongsToUser ? pendingWorkouts.get(userId) : none;
  const merged = new Map<string, GymWorkout>();
  for (const row of rows) {
    if (deletedIds.has(row.id)) continue;
    const workout = fromCloudWorkout(row, localById.get(row.id));
    if (workout) merged.set(workout.id, workout);
  }
  // Workouts that only exist here, or have local changes, and (once) workouts whose
  // category was set on this device before migration 006.
  const workoutsToUpload = localWorkouts.filter((workout) => !deletedIds.has(workout.id) && (
    pending.has(workout.id)
    || !remoteIds.has(workout.id)
    || (gymV6Ready && workout.category !== null && rows.some((row) => row.id === workout.id && !row.category && !row.deleted_at))
  ));
  workoutsToUpload.forEach((workout) => merged.set(workout.id, workout));

  // Routines and split
  const routineDeletes = localBelongsToUser ? pendingRoutineDeletes.get(userId) : none;
  const routineRows = (gymV6Ready ? routineResult.data ?? [] : []) as CloudRoutineRow[];
  const remoteRoutineIds = new Set(routineRows.map((row) => row.id));
  const deletedRoutineIds = new Set([...routineRows.filter((row) => row.deleted_at).map((row) => row.id), ...routineDeletes]);
  const routinesPending = localBelongsToUser ? pendingRoutines.get(userId) : none;
  const mergedRoutines = new Map(normalizeRoutines(routineRows.filter((row) => !deletedRoutineIds.has(row.id)).map((row) => ({
    id: row.id, name: row.name, category: row.category, exercises: row.exercises, sortOrder: row.sort_order, updatedAt: row.updated_at,
  }))).map((routine) => [routine.id, routine]));
  const routinesToUpload = localRoutines.filter((routine) => !deletedRoutineIds.has(routine.id) && (routinesPending.has(routine.id) || !remoteRoutineIds.has(routine.id)));
  routinesToUpload.forEach((routine) => mergedRoutines.set(routine.id, routine));

  const splitPending = localBelongsToUser && pendingSettings.get(userId).has("split");
  const remoteSplit = gymV6Ready && settingsResult.data ? normalizeSplit((settingsResult.data as { split: unknown }).split) : null;
  const uploadSplit = splitPending || (!remoteSplit && localSplit.length > 0);
  const split = uploadSplit ? localSplit : remoteSplit ?? localSplit;

  gymCloudReady = true;
  gymCloudChecked = true;
  writeWorkouts([...merged.values()]);
  writeCustomExercises([...mergedExercises.values()]);
  writeRoutines([...mergedRoutines.values()]);
  writeSplit(split);
  writeStorage(GYM_USER_KEY, userId);
  notifyChange();

  // Send what has not reached the cloud yet. Markers of data edited again meanwhile stay.
  if (exercisesToUpload.length) {
    const { error } = await client.from("gym_exercises")
      .upsert(exercisesToUpload.map((exercise) => toCloudExercise(userId, exercise)), { onConflict: "user_id,id" })
      .abortSignal(signal);
    if (error) throw error;
  }
  if (JSON.stringify(getCustomExercises()) === JSON.stringify([...mergedExercises.values()])) pendingExercises.remove(userId, "all");
  if (deletes.size) {
    const { error } = await client.from("gym_workouts")
      .update({ deleted_at: new Date().toISOString() }).eq("user_id", userId).in("id", [...deletes]).abortSignal(signal);
    if (error) throw error;
    deletes.forEach((id) => pendingWorkoutDeletes.remove(userId, id));
  }
  if (workoutsToUpload.length) {
    const { error } = await client.from("gym_workouts")
      .upsert(workoutsToUpload.map((workout) => toCloudWorkout(userId, workout)), { onConflict: "id" })
      .abortSignal(signal);
    if (error) throw error;
    const current = new Map(getStoredWorkouts().map((workout) => [workout.id, workout.updatedAt]));
    workoutsToUpload.forEach((workout) => { if (current.get(workout.id) === workout.updatedAt) pendingWorkouts.remove(userId, workout.id); });
  }
  if (!gymV6Ready) return;
  if (routineDeletes.size) {
    const { error } = await client.from("gym_routines")
      .update({ deleted_at: new Date().toISOString() }).eq("user_id", userId).in("id", [...routineDeletes]).abortSignal(signal);
    if (error) throw error;
    routineDeletes.forEach((id) => pendingRoutineDeletes.remove(userId, id));
  }
  if (routinesToUpload.length) {
    const { error } = await client.from("gym_routines")
      .upsert(routinesToUpload.map((routine) => toCloudRoutine(userId, routine)), { onConflict: "id" }).abortSignal(signal);
    if (error) throw error;
    const current = new Map(getStoredRoutines().map((routine) => [routine.id, routine.updatedAt]));
    routinesToUpload.forEach((routine) => { if (current.get(routine.id) === routine.updatedAt) pendingRoutines.remove(userId, routine.id); });
  }
  if (uploadSplit) {
    const { error } = await client.from("gym_settings")
      .upsert({ user_id: userId, split, updated_at: new Date().toISOString() }, { onConflict: "user_id" }).abortSignal(signal);
    if (error) throw error;
    if (JSON.stringify(getStoredSplit()) === JSON.stringify(split)) pendingSettings.remove(userId, "split");
  }
}

const workoutVersions: Record<string, number> = {};

function uploadWorkout(id: string): Promise<void> {
  let version = 0;
  return enqueueCloudWrite({
    ready: () => gymCloudReady,
    before: (userId) => {
      pendingWorkouts.add(userId, id);
      version = (workoutVersions[id] ?? 0) + 1;
      workoutVersions[id] = version;
    },
  }, async (client, userId) => {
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
  if (!supabase || !userId) return Promise.resolve();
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
  return enqueueCloudWrite({
    ready: () => gymCloudReady,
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
  const snapshot = getCustomExercises();
  return enqueueCloudWrite({
    ready: () => gymCloudReady,
    before: (userId) => pendingExercises.add(userId, "all"),
  }, async (client, userId) => {
    if (!snapshot.length) { pendingExercises.remove(userId, "all"); return; }
    const { error } = await client.from("gym_exercises").upsert(snapshot.map((exercise) => toCloudExercise(userId, exercise)), { onConflict: "user_id,id" });
    if (error) throw error;
    pendingExercises.remove(userId, "all");
  });
}

export function saveRoutine(routine: GymRoutine): Promise<void> {
  const updated = { ...routine, updatedAt: new Date().toISOString() };
  writeRoutines([...getStoredRoutines().filter((entry) => entry.id !== routine.id), updated]);
  notifyChange();
  const userId = getActiveCloudUserId();
  if (userId) pendingRoutines.add(userId, routine.id);
  return enqueueCloudWrite({ ready: () => gymV6Ready }, async (client, writerId) => {
    const current = getStoredRoutines().find((entry) => entry.id === routine.id);
    if (!current) return;
    const { error } = await client.from("gym_routines").upsert(toCloudRoutine(writerId, current), { onConflict: "id" });
    if (error) throw error;
    pendingRoutines.remove(writerId, routine.id);
  });
}

export function deleteRoutine(id: string): Promise<void> {
  writeRoutines(getStoredRoutines().filter((entry) => entry.id !== id));
  notifyChange();
  return enqueueCloudWrite({
    ready: () => gymV6Ready,
    before: (userId) => { pendingRoutineDeletes.add(userId, id); pendingRoutines.remove(userId, id); },
  }, async (client, userId) => {
    const { error } = await client.from("gym_routines").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
    if (error) throw error;
    pendingRoutineDeletes.remove(userId, id);
  });
}

export function saveSplit(split: WorkoutCategory[]): Promise<void> {
  writeSplit(split);
  notifyChange();
  const userId = getActiveCloudUserId();
  if (userId) pendingSettings.add(userId, "split");
  const snapshot = getStoredSplit();
  return enqueueCloudWrite({ ready: () => gymV6Ready }, async (client, writerId) => {
    const { error } = await client.from("gym_settings").upsert({ user_id: writerId, split: snapshot, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) throw error;
    pendingSettings.remove(writerId, "split");
  });
}

/* ------------------------------------------------------------------ */
/* Categories and split                                                */
/* ------------------------------------------------------------------ */

/**
 * Category suggested from the exercises: mostly push → Push, mostly pull → Pull,
 * mostly legs → Legs, push + pull → Oberkörper, everything → Ganzkörper,
 * only arms or core → Accessory.
 */
export function inferCategory(exercises: { exerciseId: string; sets: number }[], exerciseMap: Map<string, GymExercise>): WorkoutCategory | null {
  const counts: Record<MovementPattern, number> = { push: 0, pull: 0, legs: 0, core: 0 };
  let arms = 0;
  for (const { exerciseId, sets } of exercises) {
    const exercise = exerciseMap.get(exerciseId);
    if (!exercise || sets <= 0) continue;
    counts[exercise.pattern] += sets;
    if (exercise.muscleGroup === "arms") arms += sets;
  }
  const main = counts.push + counts.pull + counts.legs;
  const total = main + counts.core;
  if (!total) return null;
  // Mostly arms and core: an accessory day.
  if ((counts.core + arms) / total >= 0.6) return "accessory";
  const share = (value: number) => value / main;
  if (share(counts.legs) >= 0.7) return "legs";
  if (share(counts.push) >= 0.7) return "push";
  if (share(counts.pull) >= 0.7) return "pull";
  if (share(counts.legs) <= 0.15) return "upper";
  if (share(counts.push) + share(counts.pull) <= 0.3) return "lower";
  return "full";
}

export function workoutPlanOf(workout: GymWorkout) {
  return workout.exercises.map((exercise) => ({ exerciseId: exercise.exerciseId, sets: Math.max(1, filledSets(exercise.sets).length || exercise.sets.length) }));
}

const nameHints: [RegExp, WorkoutCategory][] = [
  [/\bpush\b|drück/i, "push"],
  [/\bpull\b|zieh/i, "pull"],
  [/\blegs?\b|\bbeine?\b|leg ?day/i, "legs"],
  [/\bupper\b|oberkörper/i, "upper"],
  [/\blower\b|unterkörper/i, "lower"],
  [/full ?body|ganzkörper/i, "full"],
  [/accessor|\barme?\b|\barms?\b|bauch|\babs?\b|core/i, "accessory"],
];

/** Category from a workout name like "Push A" or "Beine". */
export function categoryFromName(name: string): WorkoutCategory | null {
  return nameHints.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

/** The workout's own category, or the one its name or exercises suggest. */
export function effectiveCategory(workout: GymWorkout, exerciseMap: Map<string, GymExercise>) {
  return workout.category ?? categoryFromName(workout.name) ?? inferCategory(workoutPlanOf(workout), exerciseMap);
}

/** Next category in the split after the latest finished workout. */
export function nextInSplit(split: WorkoutCategory[], workouts: GymWorkout[], exerciseMap: Map<string, GymExercise>): WorkoutCategory | null {
  if (!split.length) return null;
  const finished = workouts.filter((workout) => workout.finishedAt).sort(compareWorkouts).reverse();
  for (const workout of finished) {
    const category = effectiveCategory(workout, exerciseMap);
    const index = category ? split.indexOf(category) : -1;
    if (index >= 0) return split[(index + 1) % split.length];
  }
  return split[0];
}

/* ------------------------------------------------------------------ */
/* Building workouts                                                   */
/* ------------------------------------------------------------------ */

export function newSet(previous?: GymSet): GymSet {
  return { id: crypto.randomUUID(), weight: previous?.weight ?? "", reps: "", done: false, type: "normal" };
}

export function newWorkout(dateKey: string, name = "Training", category: WorkoutCategory | null = null): GymWorkout {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), name, category, dateKey, startedAt: now, finishedAt: null, note: "", exercises: [], updatedAt: now };
}

/** A new exercise block with as many empty sets as last time (at least one). */
export function newWorkoutExercise(exerciseId: string, workouts: GymWorkout[], before?: GymWorkout, plan?: { sets: number; reps: string }): WorkoutExercise {
  const previous = previousPerformance(workouts, exerciseId, before);
  const count = Math.max(1, Math.min(20, plan?.sets ?? previous?.sets.length ?? 3));
  return {
    id: crypto.randomUUID(),
    exerciseId,
    note: "",
    targetReps: plan?.reps ?? "",
    sets: Array.from({ length: count }, (_, index) => ({ ...newSet(), type: plan ? "normal" : previous?.sets[index]?.type ?? "normal" })),
  };
}

/** Same exercises and number of sets as `template`, with empty values. */
export function repeatWorkout(template: GymWorkout, dateKey: string, workouts: GymWorkout[], exerciseMap: Map<string, GymExercise>) {
  const draft = newWorkout(dateKey, template.name, effectiveCategory(template, exerciseMap));
  draft.exercises = template.exercises.map((exercise) => {
    const block = newWorkoutExercise(exercise.exerciseId, workouts, draft);
    const count = Math.max(1, exercise.sets.length);
    block.targetReps = exercise.targetReps;
    block.sets = Array.from({ length: count }, (_, index) => ({ ...newSet(), type: exercise.sets[index]?.type ?? "normal" }));
    return block;
  });
  return draft;
}

/** A workout started from a routine: its category, exercises, set counts and rep targets. */
export function workoutFromRoutine(routine: GymRoutine, dateKey: string, workouts: GymWorkout[]) {
  const draft = newWorkout(dateKey, routine.name, routine.category);
  draft.exercises = routine.exercises.map((exercise) => newWorkoutExercise(exercise.exerciseId, workouts, draft, exercise));
  return draft;
}

/** A routine from a finished workout: exercises with their number of work sets and the rep range done. */
export function routineFromWorkout(workout: GymWorkout, category: WorkoutCategory | null, sortOrder: number): GymRoutine {
  return {
    id: crypto.randomUUID(),
    name: workout.name,
    category,
    sortOrder,
    updatedAt: "",
    exercises: workout.exercises.map((exercise) => {
      const sets = filledSets(exercise.sets).filter((set) => set.type === "normal");
      const reps = sets.map((set) => set.reps);
      const low = reps.length ? Math.min(...reps) : 0;
      const high = reps.length ? Math.max(...reps) : 0;
      return {
        exerciseId: exercise.exerciseId,
        sets: Math.max(1, sets.length || exercise.sets.length),
        reps: exercise.targetReps || (low ? (high > low ? `${low}-${high}` : String(low)) : ""),
      };
    }),
  };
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

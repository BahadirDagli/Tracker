/**
 * Muscle load and recovery: which muscles every session trains, how many sets they
 * got, and where each muscle is in the supercompensation cycle.
 *
 * The timing is a rule-of-thumb model, not a measurement. What it is based on:
 * - Muscle protein synthesis is raised for about 24-48 h after lifting (MacDougall 1995).
 * - Common advice is about 48 h of rest for the same muscle, 2-4 days after hard strength
 *   work, and each muscle at least twice a week (Schoenfeld 2016).
 * - More work sets close to failure take longer to recover from (Morán-Navarro 2017).
 * - Indirect sets (triceps in a bench press) count half (Pelland 2024, "fractional sets").
 */
import { sessionTypeById, type BoulderSession } from "@/lib/boulder";
import { parseDateKey, getDateKey } from "@/lib/dates";
import { fingerWorkoutById, type FingerSession } from "@/lib/finger";
import { exerciseSessions, filledSets, type ExerciseSession, type GymExercise, type GymWorkout, type MuscleGroup, type WorkoutCategory } from "@/lib/gym";

export type MuscleId =
  | "chest" | "shoulders" | "rearDelts" | "lats" | "traps" | "lowerBack" | "biceps" | "triceps"
  | "forearms" | "core" | "glutes" | "quads" | "hamstrings" | "adductors" | "calves";

/** `recoveryHours`: time back to the starting level after a normal session (about 5 sets). */
export const muscles: { id: MuscleId; label: string; recoveryHours: number }[] = [
  { id: "chest", label: "Brust", recoveryHours: 48 },
  { id: "shoulders", label: "Schultern", recoveryHours: 48 },
  { id: "rearDelts", label: "Hintere Schulter", recoveryHours: 40 },
  { id: "lats", label: "Rücken", recoveryHours: 48 },
  { id: "traps", label: "Trapez", recoveryHours: 48 },
  { id: "lowerBack", label: "Unterer Rücken", recoveryHours: 60 },
  { id: "biceps", label: "Bizeps", recoveryHours: 40 },
  { id: "triceps", label: "Trizeps", recoveryHours: 40 },
  { id: "forearms", label: "Unterarme", recoveryHours: 40 },
  { id: "core", label: "Bauch", recoveryHours: 40 },
  { id: "glutes", label: "Po", recoveryHours: 60 },
  { id: "quads", label: "Quadrizeps", recoveryHours: 60 },
  { id: "hamstrings", label: "Beinbeuger", recoveryHours: 60 },
  { id: "adductors", label: "Adduktoren", recoveryHours: 48 },
  { id: "calves", label: "Waden", recoveryHours: 40 },
];

const muscleById = new Map(muscles.map((muscle) => [muscle.id, muscle]));

export function muscleLabel(id: MuscleId) {
  return muscleById.get(id)?.label ?? id;
}

/* ------------------------------------------------------------------ */
/* Which exercise trains which muscle                                  */
/* ------------------------------------------------------------------ */

/** Sets credited per work set: 1 = main muscle, 0.5 = helping muscle. */
type MuscleShares = Partial<Record<MuscleId, number>>;

function shares(main: MuscleId[], helping: MuscleId[] = []): MuscleShares {
  return { ...Object.fromEntries(helping.map((id) => [id, 0.5])), ...Object.fromEntries(main.map((id) => [id, 1])) };
}

const press = shares(["chest"], ["shoulders", "triceps"]);
const row = shares(["lats"], ["traps", "rearDelts", "biceps"]);
const pullUp = shares(["lats"], ["biceps", "forearms", "traps"]);
const rearDelt = shares(["rearDelts"], ["traps"]);
const squat = shares(["quads", "glutes"], ["adductors", "lowerBack"]);
const singleLeg = shares(["quads", "glutes"], ["adductors", "hamstrings"]);
const curl = shares(["biceps"], ["forearms"]);
const triceps = shares(["triceps"]);

const exerciseMuscles: Record<string, MuscleShares> = {
  "bench-press": press,
  "incline-bench-press": press,
  "db-bench-press": press,
  "incline-db-press": press,
  "chest-press-machine": press,
  "chest-fly": shares(["chest"]),
  "cable-crossover": shares(["chest"]),
  "dips": shares(["chest", "triceps"], ["shoulders"]),
  "push-up": press,
  "deadlift": shares(["lowerBack", "glutes", "hamstrings"], ["traps", "forearms", "quads", "lats"]),
  "pull-up": pullUp,
  "chin-up": shares(["lats", "biceps"], ["forearms", "traps"]),
  "assisted-pull-up": pullUp,
  "straight-arm-pulldown": shares(["lats"]),
  "reverse-fly-cable": rearDelt,
  "lat-pulldown": shares(["lats"], ["biceps", "traps"]),
  "barbell-row": shares(["lats"], ["traps", "rearDelts", "biceps", "lowerBack"]),
  "db-row": row,
  "seated-cable-row": row,
  "t-bar-row": row,
  "back-extension": shares(["lowerBack"], ["glutes", "hamstrings"]),
  "squat": squat,
  "front-squat": squat,
  "hack-squat": shares(["quads"], ["glutes", "adductors"]),
  "leg-press": shares(["quads"], ["glutes", "adductors"]),
  "romanian-deadlift": shares(["hamstrings", "glutes"], ["lowerBack", "forearms"]),
  "bulgarian-split-squat": singleLeg,
  "lunge": singleLeg,
  "hip-thrust": shares(["glutes"], ["hamstrings"]),
  "leg-extension": shares(["quads"]),
  "leg-curl": shares(["hamstrings"]),
  "calf-raise": shares(["calves"]),
  "seated-calf-raise": shares(["calves"]),
  "hip-abduction": shares(["glutes"]),
  "hip-adduction": shares(["adductors"]),
  "goblet-squat": squat,
  "overhead-press": shares(["shoulders"], ["triceps", "traps"]),
  "db-shoulder-press": shares(["shoulders"], ["triceps", "traps"]),
  "lateral-raise": shares(["shoulders"]),
  "rear-delt-fly": rearDelt,
  "face-pull": rearDelt,
  "shrug": shares(["traps"], ["forearms"]),
  "barbell-curl": curl,
  "db-curl": curl,
  "hammer-curl": shares(["biceps", "forearms"]),
  "preacher-curl": curl,
  "triceps-pushdown": triceps,
  "overhead-triceps": triceps,
  "skull-crusher": triceps,
  "cable-curl": curl,
  "dips-bench": shares(["triceps"], ["chest", "shoulders"]),
  "wrist-curl": shares(["forearms"]),
  "cable-crunch": shares(["core"]),
  "hanging-leg-raise": shares(["core"], ["forearms"]),
  "ab-wheel": shares(["core"]),
  "crunch": shares(["core"]),
  "russian-twist": shares(["core"]),
};

/** Own exercises are matched by name. The first hit wins, so specific words come first. */
const nameRules: [RegExp, MuscleShares][] = [
  [/rotator/i, shares([], ["rearDelts"])],
  [/leg ?curl|beinbeuger|hamstring/i, shares(["hamstrings"])],
  [/wrist|unterarm|forearm|handgelenk/i, shares(["forearms"])],
  [/reverse.?(fly|butterfly)|rear.?delt|face.?pull|hintere schulter/i, rearDelt],
  [/hammer/i, shares(["biceps", "forearms"])],
  [/tri[cz]eps|pushdown|skull|french press/i, triceps],
  [/curl|bi[cz]eps/i, curl],
  [/seitheben|lateral.?raise/i, shares(["shoulders"])],
  [/shoulder|schulterdr|overhead|military|\bohp\b/i, shares(["shoulders"], ["triceps", "traps"])],
  [/shrug|nacken|trapez/i, shares(["traps"])],
  [/fly|flies|butterfly|crossover/i, shares(["chest"])],
  [/\bdips?\b/i, shares(["chest", "triceps"], ["shoulders"])],
  [/leg ?press|beinpresse/i, shares(["quads"], ["glutes", "adductors"])],
  [/bench|bankdr|brust|chest|push.?up|liegest/i, press],
  [/pull.?up|chin.?up|klimmz/i, pullUp],
  [/lat.?(zug|pull)|pulldown|überzug|pullover/i, shares(["lats"], ["biceps"])],
  [/romanian|rumän|\brdl\b/i, shares(["hamstrings", "glutes"], ["lowerBack", "forearms"])],
  [/deadlift|kreuzheben/i, shares(["lowerBack", "glutes", "hamstrings"], ["traps", "forearms", "quads"])],
  [/\brow|ruder/i, row],
  [/hyperext|back.?ext|rückenstrecker/i, shares(["lowerBack"], ["glutes", "hamstrings"])],
  [/leg.?ext|beinstrecker/i, shares(["quads"])],
  [/calf|calves|wade/i, shares(["calves"])],
  [/adduk|adduct/i, shares(["adductors"])],
  [/abduk|abduct|glute|hip.?thrust|\bpo\b/i, shares(["glutes"])],
  [/squat|kniebeuge|lunge|ausfallschritt|step.?up/i, squat],
];

const groupFallback: Record<MuscleGroup, MuscleShares> = {
  chest: press,
  back: row,
  legs: shares(["quads"], ["glutes", "hamstrings"]),
  shoulders: shares(["shoulders"]),
  arms: shares([], ["biceps", "triceps"]),
  core: shares(["core"]),
  other: {},
};

export function musclesOfExercise(exercise: GymExercise): MuscleShares {
  return exerciseMuscles[exercise.id]
    ?? nameRules.find(([pattern]) => pattern.test(exercise.name))?.[1]
    ?? groupFallback[exercise.muscleGroup];
}

/* ------------------------------------------------------------------ */
/* Load per session                                                    */
/* ------------------------------------------------------------------ */

export type MuscleLoad = { id: string; at: number; title: string; kind: "gym" | "boulder" | "finger"; sets: number };
export type MuscleLoads = Record<MuscleId, MuscleLoad[]>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Sets a hard two-hour boulder session (RPE 8) is worth. An estimate: climbing has no sets. */
const boulderShares: MuscleShares = { forearms: 6, lats: 4, biceps: 3, core: 2, traps: 2, rearDelts: 1.5 };

/** Share of a work set per fingerboard hang, by effort 1-5. Light daily hangs stay below a training stimulus. */
const hangShare = [0.05, 0.1, 0.4, 0.6, 0.75];

/** Local time on a day, for sessions that were logged without one. */
function atHour(dateKey: string, hour: number) {
  const date = parseDateKey(dateKey);
  date.setHours(hour);
  return date.getTime();
}

/** End of a workout. Falls back to the evening when the date was changed afterwards. */
function workoutEnd(workout: GymWorkout) {
  const start = Date.parse(workout.startedAt);
  const end = Date.parse(workout.finishedAt ?? "");
  if (!Number.isFinite(start) || getDateKey(new Date(start)) !== workout.dateKey) return atHour(workout.dateKey, 18);
  // A workout that was left running overnight did not last that long.
  return Number.isFinite(end) ? Math.max(start, Math.min(end, start + 3 * HOUR)) : start;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/** Every finished session as sets per muscle, oldest first. */
export function muscleLoads(workouts: GymWorkout[], exercises: GymExercise[], boulderSessions: BoulderSession[], fingerSessions: FingerSession[]): MuscleLoads {
  const exerciseMap = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const loads = Object.fromEntries(muscles.map(({ id }) => [id, []])) as unknown as MuscleLoads;
  const add = (session: Omit<MuscleLoad, "sets">, totals: MuscleShares, factor = 1) => {
    for (const { id } of muscles) {
      const sets = (totals[id] ?? 0) * factor;
      if (sets > 0) loads[id].push({ ...session, sets });
    }
  };

  for (const workout of workouts) {
    if (!workout.finishedAt) continue;
    const totals: MuscleShares = {};
    for (const block of workout.exercises) {
      const exercise = exerciseMap.get(block.exerciseId);
      if (!exercise) continue;
      const sets = filledSets(block.sets).filter((set) => set.type === "normal").length;
      for (const [id, share] of Object.entries(musclesOfExercise(exercise)) as [MuscleId, number][]) totals[id] = (totals[id] ?? 0) + sets * share;
    }
    add({ id: workout.id, at: workoutEnd(workout), title: workout.name, kind: "gym" }, totals);
  }
  for (const session of boulderSessions) {
    const factor = clamp((session.durationMin ?? 90) / 120, 0.4, 1.5) * clamp(((session.rpe ?? 7) - 2) / 6, 0.15, 1.35);
    add({ id: session.id, at: atHour(session.dateKey, 20), title: `Bouldern: ${sessionTypeById(session.type)?.name ?? session.type}`, kind: "boulder" }, boulderShares, factor);
  }
  for (const session of fingerSessions) {
    const workout = fingerWorkoutById(session.workoutId);
    const effort = session.effort ?? workout?.effort ?? 3;
    const at = Date.parse(session.finishedAt);
    add({ id: session.id, at: Number.isFinite(at) && getDateKey(new Date(at)) === session.dateKey ? at : atHour(session.dateKey, 18), title: `Fingerboard: ${workout?.short ?? session.workoutId}`, kind: "finger" }, { forearms: Math.min(8, session.hangsDone) * hangShare[effort - 1] });
  }
  for (const { id } of muscles) loads[id].sort((a, b) => a.at - b.at);
  return loads;
}

/* ------------------------------------------------------------------ */
/* Supercompensation                                                   */
/* ------------------------------------------------------------------ */

export type RecoveryPhase = "fatigue" | "recovery" | "super" | "lapsed" | "none";

export const phaseInfo: Record<RecoveryPhase, { label: string; short: string; color: string; hint: string }> = {
  fatigue: { label: "Ermüdung", short: "Ermüdet", color: "var(--phase-fatigue)", hint: "Frisch belastet. Der Muskel ist schwächer als vorher, jetzt pausieren." },
  recovery: { label: "Erholung", short: "Erholt sich", color: "var(--phase-recovery)", hint: "Der Muskel repariert sich und kommt zurück auf sein Ausgangsniveau." },
  super: { label: "Superkompensation", short: "Fällig", color: "var(--phase-super)", hint: "Über dem Ausgangsniveau. Jetzt lohnt sich der nächste Reiz am meisten." },
  lapsed: { label: "Reiz verpufft", short: "Überfällig", color: "var(--phase-lapsed)", hint: "Der Zugewinn geht ohne neuen Reiz wieder zurück. Möglichst bald trainieren." },
  none: { label: "Noch kein Reiz", short: "Kein Reiz", color: "var(--heat-0)", hint: "Noch kein Training mit genug Sätzen für diesen Muskel eingetragen." },
};

/** One stimulus and what follows; all times in epoch ms. */
export type RecoveryCycle = { start: number; dose: number; fatigueEnd: number; recovered: number; peak: number; end: number };

/** Fewer sets than this count for the week, but do not start a new cycle. */
export const MIN_STIMULUS_SETS = 1.5;

/** 1-2 sets recover faster, 10 and more slower than a normal session. */
function doseFactor(dose: number) {
  return clamp(0.75 + dose * 0.05, 0.8, 1.35);
}

export function recoveryCycles(muscle: MuscleId, loads: MuscleLoad[]): RecoveryCycle[] {
  const base = (muscleById.get(muscle)?.recoveryHours ?? 48) * HOUR;
  const cycles: RecoveryCycle[] = [];
  for (const load of loads) {
    if (load.sets < MIN_STIMULUS_SETS) continue;
    const previous = cycles.at(-1);
    // Training a muscle that has not recovered yet: what is left of the old fatigue adds up.
    const left = previous && load.at < previous.recovered ? previous.dose * (previous.recovered - load.at) / (previous.recovered - previous.start) : 0;
    const dose = load.sets + left;
    const recovery = base * doseFactor(dose);
    cycles.push({
      start: load.at,
      dose,
      fatigueEnd: load.at + recovery * 0.4,
      recovered: load.at + recovery,
      peak: load.at + recovery * 1.5,
      end: load.at + recovery * 2.5,
    });
  }
  return cycles;
}

function cycleAt(cycles: RecoveryCycle[], time: number) {
  return cycles.findLast((cycle) => cycle.start <= time) ?? null;
}

export function phaseAt(cycles: RecoveryCycle[], time: number): RecoveryPhase {
  const cycle = cycleAt(cycles, time);
  if (!cycle) return "none";
  if (time < cycle.fatigueEnd) return "fatigue";
  if (time < cycle.recovered) return "recovery";
  return time < cycle.end ? "super" : "lapsed";
}

/** Eases from 0 to 1. */
function ease(value: number) {
  return (1 - Math.cos(Math.PI * clamp(value, 0, 1))) / 2;
}

/** Model curve: 0 = starting level, below = tired (down to -1), above = supercompensation (up to 0.6). */
export function levelAt(cycles: RecoveryCycle[], time: number) {
  const cycle = cycleAt(cycles, time);
  if (!cycle) return 0;
  const drop = -clamp(0.45 + cycle.dose * 0.06, 0.5, 1);
  const gain = clamp(0.25 + cycle.dose * 0.05, 0.3, 0.6);
  if (time < cycle.recovered) {
    const progress = (time - cycle.start) / (cycle.recovered - cycle.start);
    return drop * (1 - progress) ** 1.4;
  }
  if (time < cycle.peak) return gain * ease((time - cycle.recovered) / (cycle.peak - cycle.recovered));
  return gain * (1 - ease((time - cycle.peak) / (cycle.end - cycle.peak)));
}

export type PhaseSegment = { phase: RecoveryPhase; from: number; to: number };

/** Phases between two times, without gaps. */
export function phaseSegments(cycles: RecoveryCycle[], from: number, to: number): PhaseSegment[] {
  const cuts = [from, ...cycles.flatMap((cycle) => [cycle.start, cycle.fatigueEnd, cycle.recovered, cycle.end]).filter((time) => time > from && time < to), to].sort((a, b) => a - b);
  const segments: PhaseSegment[] = [];
  for (let index = 0; index < cuts.length - 1; index += 1) {
    if (cuts[index] === cuts[index + 1]) continue;
    const phase = phaseAt(cycles, cuts[index]);
    const last = segments.at(-1);
    // A new session starts a new block even when the phase stays the same.
    if (last?.phase === phase && !cycles.some((cycle) => cycle.start === cuts[index])) last.to = cuts[index + 1];
    else segments.push({ phase, from: cuts[index], to: cuts[index + 1] });
  }
  return segments;
}

export type MuscleState = {
  id: MuscleId;
  label: string;
  phase: RecoveryPhase;
  loads: MuscleLoad[];
  cycles: RecoveryCycle[];
  /** Latest cycle, or null when the muscle was never trained. */
  current: RecoveryCycle | null;
  /** Sets in the last 7 days. */
  weekSets: number;
};

export function muscleStates(loads: MuscleLoads, now: number): MuscleState[] {
  return muscles.map(({ id, label }) => {
    // Sessions logged for tonight count as just finished.
    const past = loads[id].filter((load) => load.at < now + DAY).map((load) => load.at > now ? { ...load, at: now } : load);
    const cycles = recoveryCycles(id, past);
    return {
      id,
      label,
      phase: phaseAt(cycles, now),
      loads: past,
      cycles,
      current: cycles.at(-1) ?? null,
      weekSets: past.reduce((sum, load) => load.at > now - 7 * DAY ? sum + load.sets : sum, 0),
    };
  });
}

export function isDue(state: MuscleState) {
  return state.phase === "super" || state.phase === "lapsed";
}

/* ------------------------------------------------------------------ */
/* Weekly load                                                         */
/* ------------------------------------------------------------------ */

export const WEEK_TARGET = { min: 10, max: 20 };

/** Colour steps of the load heatmap; `from` is the lowest number of weekly sets. */
export const loadSteps = [
  { from: 0, label: "0", color: "var(--heat-0)" },
  { from: 0.5, label: "1–4", color: "var(--heat-1)" },
  { from: 5, label: "5–9", color: "var(--heat-2)" },
  { from: 10, label: "10–20", color: "var(--heat-3)" },
  { from: 20.5, label: "über 20", color: "var(--heat-4)" },
];

export function loadColor(sets: number) {
  return loadSteps.findLast((step) => sets >= step.from)?.color ?? loadSteps[0].color;
}

/* ------------------------------------------------------------------ */
/* What to train next                                                  */
/* ------------------------------------------------------------------ */

const categoryMuscles: Partial<Record<WorkoutCategory, MuscleId[]>> = {
  push: ["chest", "shoulders", "triceps"],
  pull: ["lats", "traps", "rearDelts", "biceps"],
  legs: ["quads", "hamstrings", "glutes", "calves"],
  upper: ["chest", "shoulders", "triceps", "lats", "rearDelts", "biceps"],
  lower: ["quads", "hamstrings", "glutes", "calves", "lowerBack"],
  full: ["chest", "shoulders", "triceps", "lats", "biceps", "quads", "hamstrings", "glutes"],
};

export type CategoryReadiness = { category: WorkoutCategory; ready: MuscleState[]; resting: MuscleState[] };

/** Main muscles of a category that can be trained again, and those that still need rest. */
export function categoryReadiness(category: WorkoutCategory, states: MuscleState[]): CategoryReadiness | null {
  const ids = categoryMuscles[category];
  if (!ids) return null;
  const own = states.filter((state) => ids.includes(state.id));
  const resting = own.filter((state) => state.phase === "fatigue" || state.phase === "recovery");
  return { category, resting, ready: own.filter((state) => !resting.includes(state)) };
}

/** Category whose muscles are recovered best. With equal values the split decides, starting at `next`. */
export function bestCategory(split: WorkoutCategory[], next: WorkoutCategory | null, states: MuscleState[]): CategoryReadiness | null {
  const start = next ? Math.max(0, split.indexOf(next)) : 0;
  const order: WorkoutCategory[] = split.length ? [...split.slice(start), ...split.slice(0, start)] : ["push", "pull", "legs"];
  let best: CategoryReadiness | null = null;
  const share = (entry: CategoryReadiness) => entry.ready.length / (entry.ready.length + entry.resting.length);
  for (const category of new Set(order)) {
    const readiness = categoryReadiness(category, states);
    if (readiness && (!best || share(readiness) > share(best))) best = readiness;
  }
  return best && best.ready.length ? best : null;
}

/* ------------------------------------------------------------------ */
/* Progress since the previous session                                 */
/* ------------------------------------------------------------------ */

function compareSessions(first: ExerciseSession, second: ExerciseSession, bodyweight: boolean) {
  if (!bodyweight && first.bestOneRepMax !== null && second.bestOneRepMax !== null) return second.bestOneRepMax - first.bestOneRepMax;
  const topReps = (session: ExerciseSession) => Math.max(...session.sets.filter((set) => set.weight === session.maxWeight).map((set) => set.reps));
  return second.maxWeight - first.maxWeight || topReps(second) - topReps(first);
}

/** Exercises of the last 4 weeks that were better in their latest session than in the one before. */
export function progressCount(workouts: GymWorkout[], exercises: GymExercise[], now: number) {
  const finished = workouts.filter((workout) => workout.finishedAt);
  const since = getDateKey(new Date(now - 28 * DAY));
  const ids = new Set(finished.filter((workout) => workout.dateKey >= since).flatMap((workout) => workout.exercises.map((block) => block.exerciseId)));
  let total = 0;
  const improved: string[] = [];
  for (const exercise of exercises) {
    if (!ids.has(exercise.id)) continue;
    const [previous, latest] = exerciseSessions(finished, exercise.id).slice(-2);
    if (!previous || !latest) continue;
    total += 1;
    if (compareSessions(previous, latest, exercise.kind === "bodyweight") > 0) improved.push(exercise.name);
  }
  return { total, improved };
}

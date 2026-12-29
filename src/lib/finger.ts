/**
 * Finger training: fixed fingerboard workouts, the interval plan the timer
 * runs through, and saved sessions (local first, synced to Supabase once
 * migration 007 exists).
 */
import { createPendingSet, enqueueCloudWrite, getActiveCloudUserId, isMissingSchema } from "@/lib/cloud-sync";
import { isDateKeyFormat } from "@/lib/dates";
import { notifyChange, readStorage, removeStorage, writeStorage } from "@/lib/local-store";
import { supabase } from "@/lib/supabase";

/* ------------------------------------------------------------------ */
/* Workouts                                                            */
/* ------------------------------------------------------------------ */

export type FingerExercise = {
  name: string;
  grip: string;
  sets: number;
  reps: number;
  hangSeconds: number;
  /** Rest between reps of one set. */
  restRepSeconds: number;
  /** Rest between sets. */
  restSetSeconds: number;
};

export type FingerWorkout = {
  id: string;
  name: string;
  short: string;
  summary: string;
  holdMm: number;
  load: string;
  effort: Effort;
  /** Countdown before the first hang. */
  prepSeconds: number;
  /** Time to change grip between two exercises. */
  switchSeconds: number;
  /** Whether the session uses added weight or assistance worth logging. */
  tracksLoad: boolean;
  notes: string[];
  exercises: FingerExercise[];
};

const submaxHang = (grip: string, reps: number): FingerExercise => ({
  name: "Isometrischer Hang", grip, sets: 1, reps, hangSeconds: 10, restRepSeconds: 20, restSetSeconds: 0,
});

export const fingerWorkouts: FingerWorkout[] = [
  {
    id: "emil-submax-daily",
    name: "Emil's Sub-max Daily",
    short: "Sub-max Daily",
    summary: "Leichte isometrische Hänge, 10 s an / 20 s Pause, mit wechselnden Griffen. Füße bleiben am Boden.",
    holdMm: 20,
    load: "Sehr leicht (RPE 2/10)",
    effort: 1,
    prepSeconds: 10,
    switchSeconds: 5,
    tracksLoad: false,
    notes: [
      "Leiste mit 18–22 mm, Füße immer am Boden.",
      "Nur so fest ziehen, dass du eine leichte Spannung im Unterarm spürst.",
      "Mindestens 6 Stunden Abstand zur nächsten Einheit oder zum Klettern.",
    ],
    exercises: [
      submaxHang("4 Finger offen", 6),
      submaxHang("Front 3 offen", 6),
      submaxHang("Front 2 offen", 2),
      submaxHang("Mitte 2 offen", 2),
      submaxHang("Front 2 Half Crimp", 2),
      submaxHang("Mitte 2 Half Crimp", 2),
    ],
  },
  {
    id: "small-edges-10-13",
    name: "Small Edges 10–13 mm",
    short: "Small Edges",
    summary: "6 maximale Deadhangs à 7 s an einer kleinen Leiste, 2 min Pause zwischen den Sätzen.",
    holdMm: 12,
    load: "Maximal (Zusatzgewicht oder Entlastung)",
    effort: 4,
    prepSeconds: 10,
    switchSeconds: 0,
    tracksLoad: true,
    notes: [
      "Vorher gründlich aufwärmen, von größeren zu kleineren Leisten.",
      "Gewicht so wählen, dass die vollen 7 s gerade noch klappen.",
      "Sinnvoll nach 4–8 Wochen Max Hangs. Sehr hart für die Haut.",
    ],
    exercises: [
      { name: "Deadhang", grip: "Kleine Leiste 10–13 mm", sets: 6, reps: 1, hangSeconds: 7, restRepSeconds: 0, restSetSeconds: 120 },
    ],
  },
];

export function fingerWorkoutById(id: string) {
  return fingerWorkouts.find((workout) => workout.id === id) ?? null;
}

export type Effort = 1 | 2 | 3 | 4 | 5;

export const effortLevels: { value: Effort; label: string }[] = [
  { value: 1, label: "Leicht" },
  { value: 2, label: "Moderat" },
  { value: 3, label: "Schwer" },
  { value: 4, label: "Sehr schwer" },
  { value: 5, label: "Maximal" },
];

export function effortLabel(value: number | null) {
  return effortLevels.find((level) => level.value === value)?.label ?? "Ohne Bewertung";
}

/* ------------------------------------------------------------------ */
/* Interval plan                                                       */
/* ------------------------------------------------------------------ */

/** The timing of a workout; all the interval timer needs. Also used for mobility routines. */
export type IntervalPlan = {
  prepSeconds: number;
  switchSeconds: number;
  exercises: Pick<FingerExercise, "sets" | "reps" | "hangSeconds" | "restRepSeconds" | "restSetSeconds">[];
};

export type PhaseKind = "prep" | "hang" | "rest" | "switch";

export type Phase = {
  kind: PhaseKind;
  seconds: number;
  exerciseIndex: number;
  set: number;
  rep: number;
};

/** Every interval of a workout in order: get ready, hang, rest, … */
export function buildPhases(workout: IntervalPlan): Phase[] {
  const phases: Phase[] = [];
  workout.exercises.forEach((exercise, exerciseIndex) => {
    const lead = exerciseIndex === 0 ? workout.prepSeconds : workout.switchSeconds;
    if (lead > 0) phases.push({ kind: exerciseIndex === 0 ? "prep" : "switch", seconds: lead, exerciseIndex, set: 1, rep: 1 });
    for (let set = 1; set <= exercise.sets; set += 1) {
      for (let rep = 1; rep <= exercise.reps; rep += 1) {
        phases.push({ kind: "hang", seconds: exercise.hangSeconds, exerciseIndex, set, rep });
        const lastRep = rep === exercise.reps;
        const lastSet = set === exercise.sets;
        const rest = !lastRep ? exercise.restRepSeconds : !lastSet ? exercise.restSetSeconds : 0;
        if (rest > 0) phases.push({ kind: "rest", seconds: rest, exerciseIndex, set: lastRep ? set + 1 : set, rep: lastRep ? 1 : rep + 1 });
      }
    }
  });
  return phases;
}

export function workoutSeconds(workout: IntervalPlan) {
  return buildPhases(workout).reduce((sum, phase) => sum + phase.seconds, 0);
}

export function hangCount(workout: IntervalPlan) {
  return workout.exercises.reduce((sum, exercise) => sum + exercise.sets * exercise.reps, 0);
}

/* ------------------------------------------------------------------ */
/* Running workout (survives reloads)                                  */
/* ------------------------------------------------------------------ */

export type RunState = {
  workoutId: string;
  startedAt: string;
  phaseIndex: number;
  /** Epoch ms when the current phase ends while running; null while paused. */
  endsAt: number | null;
  /** Remaining ms of the current phase while paused. */
  remainingMs: number;
  /** Indexes of hang phases that ran to the end. */
  doneHangs: number[];
  finishedAt: string | null;
};

export const FINGER_RUN_KEY = "daymark-finger-run";

export function readRunState(key: string, findWorkout: (id: string) => IntervalPlan | null): RunState | null {
  try {
    const saved = readStorage(key);
    if (!saved) return null;
    const value = JSON.parse(saved) as RunState;
    return value && findWorkout(value.workoutId) && Array.isArray(value.doneHangs) ? value : null;
  } catch {
    return null;
  }
}

export function writeRunState(key: string, state: RunState | null) {
  if (state) writeStorage(key, JSON.stringify(state));
  else removeStorage(key);
}

/* ------------------------------------------------------------------ */
/* Saved sessions                                                      */
/* ------------------------------------------------------------------ */

export type FingerSession = {
  id: string;
  workoutId: string;
  dateKey: string;
  startedAt: string;
  finishedAt: string;
  completed: boolean;
  hangsDone: number;
  hangsTotal: number;
  hangSeconds: number;
  effort: Effort | null;
  holdMm: number | null;
  addedKg: number | null;
  note: string;
  updatedAt: string;
};

export const FINGER_NOTE_MAX = 1000;

function finiteOrNull(value: unknown, min: number, max: number) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= min && number <= max ? number : null;
}

export function normalizeSessions(value: unknown): FingerSession[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const entry = raw as Record<string, unknown>;
    if (typeof entry.id !== "string" || typeof entry.workoutId !== "string" || !isDateKeyFormat(entry.dateKey)) return [];
    if (typeof entry.startedAt !== "string" || typeof entry.finishedAt !== "string") return [];
    const effort = finiteOrNull(entry.effort, 1, 5);
    return [{
      id: entry.id,
      workoutId: entry.workoutId,
      dateKey: entry.dateKey,
      startedAt: entry.startedAt,
      finishedAt: entry.finishedAt,
      completed: entry.completed === true,
      hangsDone: Math.round(finiteOrNull(entry.hangsDone, 0, 500) ?? 0),
      hangsTotal: Math.round(finiteOrNull(entry.hangsTotal, 0, 500) ?? 0),
      hangSeconds: Math.round(finiteOrNull(entry.hangSeconds, 0, 36000) ?? 0),
      effort: effort === null ? null : Math.round(effort) as Effort,
      holdMm: finiteOrNull(entry.holdMm, 1, 100),
      addedKg: finiteOrNull(entry.addedKg, -200, 200),
      note: typeof entry.note === "string" ? entry.note.slice(0, FINGER_NOTE_MAX) : "",
      updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : "",
    }];
  }).sort((first, second) => second.startedAt.localeCompare(first.startedAt));
}

const SESSIONS_KEY = "daymark-finger-sessions";
const FINGER_USER_KEY = "daymark-finger-user";

let sessionMemory: FingerSession[] = [];
/** Migration 007 is in the database. */
let fingerCloudReady = false;
let fingerCloudChecked = false;

export function getStoredSessions() {
  try {
    const saved = readStorage(SESSIONS_KEY);
    sessionMemory = saved ? normalizeSessions(JSON.parse(saved) as unknown) : sessionMemory;
  } catch {
    // keep memory
  }
  return sessionMemory;
}

function writeSessions(sessions: FingerSession[]) {
  sessionMemory = normalizeSessions(sessions);
  writeStorage(SESSIONS_KEY, JSON.stringify(sessionMemory));
}

export function clearFingerLocal() {
  sessionMemory = [];
  fingerCloudReady = false;
  fingerCloudChecked = false;
  [SESSIONS_KEY, FINGER_USER_KEY, FINGER_RUN_KEY].forEach(removeStorage);
  notifyChange();
}

export type FingerSnapshot = { sessions: FingerSession[]; cloudReady: boolean; cloudChecked: boolean };

export const emptyFingerSnapshot = JSON.stringify({ sessions: [], cloudReady: false, cloudChecked: false } satisfies FingerSnapshot);

export function getFingerSnapshot() {
  return JSON.stringify({ sessions: getStoredSessions(), cloudReady: fingerCloudReady, cloudChecked: fingerCloudChecked } satisfies FingerSnapshot);
}

type CloudSessionRow = {
  id: string;
  workout_id: string;
  session_date: string;
  started_at: string;
  finished_at: string;
  completed: boolean;
  hangs_done: number;
  hangs_total: number;
  hang_seconds: number;
  effort: number | null;
  hold_mm: number | null;
  added_kg: number | string | null;
  note: string | null;
  updated_at: string;
  deleted_at: string | null;
};

const pendingSessions = createPendingSet("daymark-pending-finger-sessions");
const pendingSessionDeletes = createPendingSet("daymark-pending-finger-deletes");

function toCloudSession(userId: string, session: FingerSession) {
  return {
    id: session.id,
    user_id: userId,
    workout_id: session.workoutId,
    session_date: session.dateKey,
    started_at: session.startedAt,
    finished_at: session.finishedAt,
    completed: session.completed,
    hangs_done: session.hangsDone,
    hangs_total: session.hangsTotal,
    hang_seconds: session.hangSeconds,
    effort: session.effort,
    hold_mm: session.holdMm,
    added_kg: session.addedKg,
    note: session.note.trim() || null,
    updated_at: session.updatedAt || new Date().toISOString(),
  };
}

function fromCloudSession(row: CloudSessionRow) {
  return normalizeSessions([{
    id: row.id,
    workoutId: row.workout_id,
    dateKey: row.session_date,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    completed: row.completed,
    hangsDone: row.hangs_done,
    hangsTotal: row.hangs_total,
    hangSeconds: row.hang_seconds,
    effort: row.effort,
    holdMm: row.hold_mm,
    addedKg: row.added_kg === null ? null : Number(row.added_kg),
    note: row.note ?? "",
    updatedAt: row.updated_at,
  }])[0];
}

/** Loads saved sessions and uploads ones that only exist on this device. */
export async function loadFingerCloud(userId: string, signal: AbortSignal) {
  if (!supabase) return;
  const owner = readStorage(FINGER_USER_KEY);
  const localBelongsToUser = !owner || owner === userId;
  const { data, error } = await supabase.from("finger_sessions")
    .select("id, workout_id, session_date, started_at, finished_at, completed, hangs_done, hangs_total, hang_seconds, effort, hold_mm, added_kg, note, updated_at, deleted_at")
    .abortSignal(signal);
  if (error) {
    if (!isMissingSchema(error)) throw error;
    fingerCloudReady = false;
    fingerCloudChecked = true;
    if (!localBelongsToUser) writeSessions([]);
    writeStorage(FINGER_USER_KEY, userId);
    notifyChange();
    return;
  }

  // Read local data only now and store the result right away, so edits made during the request are kept.
  const localSessions = localBelongsToUser ? getStoredSessions() : [];
  const deletes = localBelongsToUser ? pendingSessionDeletes.get(userId) : new Set<string>();
  const rows = (data ?? []) as CloudSessionRow[];
  const remoteIds = new Set(rows.map((row) => row.id));
  const deletedIds = new Set([...rows.filter((row) => row.deleted_at).map((row) => row.id), ...deletes]);
  const pending = localBelongsToUser ? pendingSessions.get(userId) : new Set<string>();
  const merged = new Map<string, FingerSession>();
  for (const row of rows) {
    if (row.deleted_at || deletes.has(row.id)) continue;
    const session = fromCloudSession(row);
    if (session) merged.set(session.id, session);
  }
  const toUpload = localSessions.filter((session) => !deletedIds.has(session.id) && (pending.has(session.id) || !remoteIds.has(session.id)));
  toUpload.forEach((session) => merged.set(session.id, session));

  fingerCloudReady = true;
  fingerCloudChecked = true;
  writeSessions([...merged.values()]);
  writeStorage(FINGER_USER_KEY, userId);
  notifyChange();

  if (deletes.size) {
    const { error: deleteError } = await supabase.from("finger_sessions")
      .update({ deleted_at: new Date().toISOString() }).eq("user_id", userId).in("id", [...deletes]).abortSignal(signal);
    if (deleteError) throw deleteError;
    deletes.forEach((id) => pendingSessionDeletes.remove(userId, id));
  }

  if (toUpload.length) {
    const { error: uploadError } = await supabase.from("finger_sessions")
      .upsert(toUpload.map((session) => toCloudSession(userId, session)), { onConflict: "id" }).abortSignal(signal);
    if (uploadError) throw uploadError;
    toUpload.forEach((session) => {
      if (getStoredSessions().find((entry) => entry.id === session.id)?.updatedAt === session.updatedAt) pendingSessions.remove(userId, session.id);
    });
  }
}

export function saveSession(session: FingerSession): Promise<void> {
  const updated = { ...session, updatedAt: new Date().toISOString() };
  writeSessions([...getStoredSessions().filter((entry) => entry.id !== session.id), updated]);
  notifyChange();
  const userId = getActiveCloudUserId();
  if (userId) pendingSessions.add(userId, session.id);
  return enqueueCloudWrite({ ready: () => fingerCloudReady }, async (client, writerId) => {
    const current = getStoredSessions().find((entry) => entry.id === session.id);
    if (!current) return;
    const { error } = await client.from("finger_sessions").upsert(toCloudSession(writerId, current), { onConflict: "id" });
    if (error) throw error;
    pendingSessions.remove(writerId, session.id);
  });
}

export function deleteSession(id: string): Promise<void> {
  writeSessions(getStoredSessions().filter((entry) => entry.id !== id));
  notifyChange();
  const userId = getActiveCloudUserId();
  if (userId) { pendingSessionDeletes.add(userId, id); pendingSessions.remove(userId, id); }
  return enqueueCloudWrite({ ready: () => fingerCloudReady }, async (client, writerId) => {
    const { error } = await client.from("finger_sessions").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", writerId);
    if (error) throw error;
    pendingSessionDeletes.remove(writerId, id);
  });
}

/* ------------------------------------------------------------------ */
/* Habit                                                               */
/* ------------------------------------------------------------------ */

/** Id of the habit that is ticked automatically after a completed workout. */
export const FINGER_HABIT_ID = "Fingertraining";

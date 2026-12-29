/**
 * Bouldering: session types of the training rotation, Fb grades, logged
 * sessions with their boulders and benchmark results (local first, synced to
 * Supabase once migration 012 exists).
 */
import { createPendingSet, enqueueCloudWrite, getActiveCloudUserId, isMissingSchema } from "@/lib/cloud-sync";
import { isDateKeyFormat } from "@/lib/dates";
import { notifyChange, readStorage, removeStorage, writeStorage } from "@/lib/local-store";
import { supabase } from "@/lib/supabase";

/* ------------------------------------------------------------------ */
/* Session types and rotation                                          */
/* ------------------------------------------------------------------ */

export type BoulderSessionType = {
  id: string;
  name: string;
  goal: string;
  protocol: string;
  intensity: string;
  rest: string;
  /** Board sessions ask for Moon/Kilter. */
  usesBoard?: boolean;
};

export const boulderSessionTypes: BoulderSessionType[] = [
  { id: "limit", name: "Limit", goal: "Maximalkraft, harte Einzelzüge", protocol: "3–5 Projekte, je 4–6 Versuche oder Einzelzüge", intensity: "Max-Grad bis +1", rest: "3–5 min" },
  { id: "board", name: "Board", goal: "Finger- und Zugkraft, standardisiert", protocol: "3–6 Benchmarks, je bis 5 Versuche, danach Board-Projekt", intensity: "Board-Max bis −1", rest: "3 min", usesBoard: true },
  { id: "strength", name: "Strength Intervals", goal: "Kraft mit Volumen", protocol: "6 Sätze × 3 Boulder, 6 verschiedene", intensity: "Max −1 bis −2", rest: "3 min" },
  { id: "power", name: "Power", goal: "Explosivität, Dynos, Deadpoints", protocol: "4 Sätze × 3 Wdh. eines dynamischen Boulders", intensity: "Max −5 bis −6, gute Griffe", rest: "3 min" },
  { id: "endurance", name: "Kraftausdauer 4×4", goal: "Viele harte Züge am Stück", protocol: "4 Boulder direkt hintereinander, 4 Runden", intensity: "Max −3 bis −4", rest: "0 zwischen Bouldern, 4 min zwischen Runden" },
  { id: "volume", name: "Volumen / Technik", goal: "Bewegungsrepertoire, Footwork", protocol: "15–25 Boulder, alle Stile, leise treten", intensity: "Max −2 bis −4", rest: "kurz" },
  { id: "benchmark", name: "Benchmark-Tag", goal: "Fortschritt messen", protocol: "Max Hang 20 mm (7 s), Klimmzug 2RM, Hängen bei 60 %, Grad-Pyramide 60 min", intensity: "Maximal", rest: "3 min zwischen Versuchen" },
  { id: "free", name: "Freies Bouldern", goal: "Spaß, Projekte", protocol: "Ohne festen Plan", intensity: "Nach Gefühl", rest: "Nach Gefühl" },
];

export function sessionTypeById(id: string) {
  return boulderSessionTypes.find((type) => type.id === id) ?? null;
}

/** 8-week cycle, two sessions per week. Strength in weeks 1–4, power and power endurance in 5–8. */
export const boulderPlan: { week: number; type: string; light?: boolean }[] = [
  { week: 1, type: "limit" }, { week: 1, type: "volume" },
  { week: 2, type: "board" }, { week: 2, type: "strength" },
  { week: 3, type: "limit" }, { week: 3, type: "board" },
  { week: 4, type: "volume", light: true },
  { week: 5, type: "board" }, { week: 5, type: "power" },
  { week: 6, type: "limit" }, { week: 6, type: "endurance" },
  { week: 7, type: "power" }, { week: 7, type: "endurance" },
  { week: 8, type: "benchmark" }, { week: 8, type: "volume", light: true },
];

/** The plan slot after the last session that followed the plan. */
export function nextPlanSlot(sessions: BoulderSession[]) {
  const last = sessions.find((session) => session.planSlot !== null);
  return last && last.planSlot !== null ? (last.planSlot + 1) % boulderPlan.length : 0;
}

/* ------------------------------------------------------------------ */
/* Grades                                                              */
/* ------------------------------------------------------------------ */

export const fbGrades = [
  "3", "4", "4+", "5", "5+", "6A", "6A+", "6B", "6B+", "6C", "6C+",
  "7A", "7A+", "7B", "7B+", "7C", "7C+", "8A", "8A+", "8B", "8B+", "8C", "8C+", "9A",
] as const;

export function gradeIndex(grade: string) {
  return fbGrades.indexOf(grade as (typeof fbGrades)[number]);
}

export type ClimbResult = "flash" | "top" | "project";

export const climbResults: { value: ClimbResult; label: string }[] = [
  { value: "flash", label: "Flash" },
  { value: "top", label: "Top" },
  { value: "project", label: "Projekt" },
];

export type Climb = {
  id: string;
  grade: string;
  result: ClimbResult;
  attempts: number;
  board: boolean;
};

export type BoardName = "moon" | "kilter";

export const boardNames: Record<BoardName, string> = { moon: "MoonBoard", kilter: "Kilter" };

export type Benchmark = {
  bodyKg: number | null;
  /** Added load for a 7 s two-arm hang on 20 mm, half crimp (negative = assistance). */
  hangKg: number | null;
  /** Added load for two pull-ups. */
  pullKg: number | null;
  /** Hang time at 60 % of the max-hang load. */
  enduranceSec: number | null;
};

/** (Body + added) / body, in percent. */
export function percentOfBody(bodyKg: number | null, addedKg: number | null) {
  if (!bodyKg || addedKg === null) return null;
  return Math.round(((bodyKg + addedKg) / bodyKg) * 100);
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

export type BoulderSession = {
  id: string;
  dateKey: string;
  type: string;
  planSlot: number | null;
  location: string;
  board: BoardName | null;
  boardAngle: number | null;
  durationMin: number | null;
  rpe: number | null;
  pain: number | null;
  note: string;
  climbs: Climb[];
  benchmark: Benchmark | null;
  updatedAt: string;
};

export const BOULDER_NOTE_MAX = 1000;

function finiteOrNull(value: unknown, min: number, max: number) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= min && number <= max ? number : null;
}

function intOrNull(value: unknown, min: number, max: number) {
  const number = finiteOrNull(value, min, max);
  return number === null ? null : Math.round(number);
}

function normalizeClimbs(value: unknown): Climb[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const entry = raw as Record<string, unknown>;
    if (typeof entry.grade !== "string" || gradeIndex(entry.grade) < 0) return [];
    const result = climbResults.some((item) => item.value === entry.result) ? entry.result as ClimbResult : "top";
    return [{
      id: typeof entry.id === "string" && entry.id ? entry.id.slice(0, 64) : crypto.randomUUID(),
      grade: entry.grade,
      result,
      attempts: Math.max(1, intOrNull(entry.attempts, 1, 999) ?? 1),
      board: entry.board === true,
    }];
  }).slice(0, 200);
}

function normalizeBenchmark(value: unknown): Benchmark | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as Record<string, unknown>;
  const benchmark = {
    bodyKg: finiteOrNull(entry.bodyKg, 20, 250),
    hangKg: finiteOrNull(entry.hangKg, -150, 200),
    pullKg: finiteOrNull(entry.pullKg, -150, 200),
    enduranceSec: intOrNull(entry.enduranceSec, 0, 3600),
  };
  return Object.values(benchmark).some((item) => item !== null) ? benchmark : null;
}

export function normalizeBoulderSessions(value: unknown): BoulderSession[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): BoulderSession[] => {
    if (!raw || typeof raw !== "object") return [];
    const entry = raw as Record<string, unknown>;
    if (typeof entry.id !== "string" || !isDateKeyFormat(entry.dateKey) || typeof entry.type !== "string" || !entry.type) return [];
    return [{
      id: entry.id,
      dateKey: entry.dateKey,
      type: entry.type.slice(0, 32),
      planSlot: intOrNull(entry.planSlot, 0, 63),
      location: typeof entry.location === "string" ? entry.location.slice(0, 60) : "",
      board: entry.board === "moon" || entry.board === "kilter" ? entry.board as BoardName : null,
      boardAngle: intOrNull(entry.boardAngle, 0, 70),
      durationMin: intOrNull(entry.durationMin, 1, 600),
      rpe: intOrNull(entry.rpe, 1, 10),
      pain: intOrNull(entry.pain, 0, 10),
      note: typeof entry.note === "string" ? entry.note.slice(0, BOULDER_NOTE_MAX) : "",
      climbs: normalizeClimbs(entry.climbs),
      benchmark: normalizeBenchmark(entry.benchmark),
      updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : "",
    }];
  }).sort((first, second) => second.dateKey.localeCompare(first.dateKey) || second.updatedAt.localeCompare(first.updatedAt));
}

const SESSIONS_KEY = "daymark-boulder-sessions";
const BOULDER_USER_KEY = "daymark-boulder-user";

let sessionMemory: BoulderSession[] = [];
/** Migration 012 is in the database. */
let boulderCloudReady = false;
let boulderCloudChecked = false;

export function getStoredBoulderSessions() {
  try {
    const saved = readStorage(SESSIONS_KEY);
    sessionMemory = saved ? normalizeBoulderSessions(JSON.parse(saved) as unknown) : sessionMemory;
  } catch {
    // keep memory
  }
  return sessionMemory;
}

function writeSessions(sessions: BoulderSession[]) {
  sessionMemory = normalizeBoulderSessions(sessions);
  writeStorage(SESSIONS_KEY, JSON.stringify(sessionMemory));
}

export function clearBoulderLocal() {
  sessionMemory = [];
  boulderCloudReady = false;
  boulderCloudChecked = false;
  [SESSIONS_KEY, BOULDER_USER_KEY].forEach(removeStorage);
  notifyChange();
}

export type BoulderSnapshot = { sessions: BoulderSession[]; cloudReady: boolean; cloudChecked: boolean };

export const emptyBoulderSnapshot = JSON.stringify({ sessions: [], cloudReady: false, cloudChecked: false } satisfies BoulderSnapshot);

export function getBoulderSnapshot() {
  return JSON.stringify({ sessions: getStoredBoulderSessions(), cloudReady: boulderCloudReady, cloudChecked: boulderCloudChecked } satisfies BoulderSnapshot);
}

type CloudBoulderRow = {
  id: string;
  session_date: string;
  session_type: string;
  plan_slot: number | null;
  location: string | null;
  board: string | null;
  board_angle: number | null;
  duration_min: number | null;
  rpe: number | null;
  pain: number | null;
  note: string | null;
  climbs: unknown;
  benchmark: unknown;
  updated_at: string;
  deleted_at: string | null;
};

const pendingSessions = createPendingSet("daymark-pending-boulder-sessions");
const pendingSessionDeletes = createPendingSet("daymark-pending-boulder-deletes");

function toCloudSession(userId: string, session: BoulderSession) {
  return {
    id: session.id,
    user_id: userId,
    session_date: session.dateKey,
    session_type: session.type,
    plan_slot: session.planSlot,
    location: session.location.trim() || null,
    board: session.board,
    board_angle: session.boardAngle,
    duration_min: session.durationMin,
    rpe: session.rpe,
    pain: session.pain,
    note: session.note.trim() || null,
    climbs: session.climbs,
    benchmark: session.benchmark,
    updated_at: session.updatedAt || new Date().toISOString(),
  };
}

function fromCloudSession(row: CloudBoulderRow) {
  return normalizeBoulderSessions([{
    id: row.id,
    dateKey: row.session_date,
    type: row.session_type,
    planSlot: row.plan_slot,
    location: row.location ?? "",
    board: row.board,
    boardAngle: row.board_angle,
    durationMin: row.duration_min,
    rpe: row.rpe,
    pain: row.pain,
    note: row.note ?? "",
    climbs: row.climbs,
    benchmark: row.benchmark,
    updatedAt: row.updated_at,
  }])[0];
}

/** Loads saved sessions and uploads ones that only exist on this device. */
export async function loadBoulderCloud(userId: string, signal: AbortSignal) {
  if (!supabase) return;
  const owner = readStorage(BOULDER_USER_KEY);
  const localBelongsToUser = !owner || owner === userId;
  const { data, error } = await supabase.from("boulder_sessions")
    .select("id, session_date, session_type, plan_slot, location, board, board_angle, duration_min, rpe, pain, note, climbs, benchmark, updated_at, deleted_at")
    .abortSignal(signal);
  if (error) {
    if (!isMissingSchema(error)) throw error;
    boulderCloudReady = false;
    boulderCloudChecked = true;
    if (!localBelongsToUser) writeSessions([]);
    writeStorage(BOULDER_USER_KEY, userId);
    notifyChange();
    return;
  }

  // Read local data only now and store the result right away, so edits made during the request are kept.
  const localSessions = localBelongsToUser ? getStoredBoulderSessions() : [];
  const deletes = localBelongsToUser ? pendingSessionDeletes.get(userId) : new Set<string>();
  const rows = (data ?? []) as CloudBoulderRow[];
  const remote = new Map(rows.map((row) => [row.id, row]));
  const deletedIds = new Set([...rows.filter((row) => row.deleted_at).map((row) => row.id), ...deletes]);
  const pending = localBelongsToUser ? pendingSessions.get(userId) : new Set<string>();
  const merged = new Map<string, BoulderSession>();
  for (const row of rows) {
    if (row.deleted_at || deletes.has(row.id)) continue;
    const session = fromCloudSession(row);
    if (session) merged.set(session.id, session);
  }
  const toUpload = localSessions.filter((session) => !deletedIds.has(session.id) && (pending.has(session.id) || !remote.has(session.id)));
  toUpload.forEach((session) => merged.set(session.id, session));

  boulderCloudReady = true;
  boulderCloudChecked = true;
  writeSessions([...merged.values()]);
  writeStorage(BOULDER_USER_KEY, userId);
  notifyChange();

  if (deletes.size) {
    const { error: deleteError } = await supabase.from("boulder_sessions")
      .update({ deleted_at: new Date().toISOString() }).eq("user_id", userId).in("id", [...deletes]).abortSignal(signal);
    if (deleteError) throw deleteError;
    deletes.forEach((id) => pendingSessionDeletes.remove(userId, id));
  }

  if (toUpload.length) {
    const { error: uploadError } = await supabase.from("boulder_sessions")
      .upsert(toUpload.map((session) => toCloudSession(userId, session)), { onConflict: "id" }).abortSignal(signal);
    if (uploadError) throw uploadError;
    toUpload.forEach((session) => {
      if (getStoredBoulderSessions().find((entry) => entry.id === session.id)?.updatedAt === session.updatedAt) pendingSessions.remove(userId, session.id);
    });
  }
}

export function saveBoulderSession(session: BoulderSession): Promise<void> {
  const updated = { ...session, updatedAt: new Date().toISOString() };
  writeSessions([...getStoredBoulderSessions().filter((entry) => entry.id !== session.id), updated]);
  notifyChange();
  const userId = getActiveCloudUserId();
  if (userId) pendingSessions.add(userId, session.id);
  return enqueueCloudWrite({ ready: () => boulderCloudReady }, async (client, writerId) => {
    const current = getStoredBoulderSessions().find((entry) => entry.id === session.id);
    if (!current) return;
    const { error } = await client.from("boulder_sessions").upsert(toCloudSession(writerId, current), { onConflict: "id" });
    if (error) throw error;
    pendingSessions.remove(writerId, session.id);
  });
}

export function deleteBoulderSession(id: string): Promise<void> {
  writeSessions(getStoredBoulderSessions().filter((entry) => entry.id !== id));
  notifyChange();
  const userId = getActiveCloudUserId();
  if (userId) { pendingSessionDeletes.add(userId, id); pendingSessions.remove(userId, id); }
  return enqueueCloudWrite({ ready: () => boulderCloudReady }, async (client, writerId) => {
    const { error } = await client.from("boulder_sessions").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", writerId);
    if (error) throw error;
    pendingSessionDeletes.remove(writerId, id);
  });
}

/* ------------------------------------------------------------------ */
/* Progress                                                            */
/* ------------------------------------------------------------------ */

/** Hardest grade among the given results, or null. */
export function hardestGrade(sessions: BoulderSession[], results: ClimbResult[]) {
  let best = -1;
  sessions.forEach((session) => session.climbs.forEach((climb) => {
    if (results.includes(climb.result)) best = Math.max(best, gradeIndex(climb.grade));
  }));
  return best >= 0 ? fbGrades[best] : null;
}

/** Sends (flash + top) per grade, hardest first. */
export function gradePyramid(sessions: BoulderSession[]) {
  const counts = new Map<number, { flash: number; top: number }>();
  sessions.forEach((session) => session.climbs.forEach((climb) => {
    if (climb.result === "project") return;
    const index = gradeIndex(climb.grade);
    const entry = counts.get(index) ?? { flash: 0, top: 0 };
    entry[climb.result] += 1;
    counts.set(index, entry);
  }));
  return [...counts.entries()].sort(([first], [second]) => second - first).map(([index, value]) => ({ grade: fbGrades[index], ...value }));
}

/** Session load = minutes × RPE. */
export function sessionLoad(session: BoulderSession) {
  return session.durationMin && session.rpe ? session.durationMin * session.rpe : 0;
}

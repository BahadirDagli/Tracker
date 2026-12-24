/**
 * Lower-body mobility: fixed stretching routines and saved sessions (local first,
 * synced to Supabase once migration 013 exists). The interval timer is shared
 * with the finger training.
 */
import { isDateKeyFormat } from "@/lib/dates";
import type { FingerExercise, IntervalPlan } from "@/lib/finger";
import { createSessionStore, type SessionSnapshot } from "@/lib/session-store";

/* ------------------------------------------------------------------ */
/* Routines                                                            */
/* ------------------------------------------------------------------ */

export type StretchId = "squat" | "calf" | "hipFlexor" | "hamstring" | "pigeon" | "ninety" | "frog";

type Stretch = {
  id: StretchId;
  name: string;
  /** What it stretches. */
  target: string;
  cue: string;
  /** Held once per leg instead of once with both. */
  perSide: boolean;
};

/** One rep is one hold; stretches per side have two reps, left then right. */
export type MobilityExercise = Stretch & Pick<FingerExercise, "sets" | "reps" | "hangSeconds" | "restRepSeconds" | "restSetSeconds">;

export type MobilityRoutine = Omit<IntervalPlan, "exercises"> & {
  id: string;
  name: string;
  summary: string;
  notes: string[];
  exercises: MobilityExercise[];
};

const stretches = {
  squat: { id: "squat", name: "Tiefe Hocke", target: "Hüfte und Sprunggelenke", perSide: false, cue: "Füße schulterbreit, Fersen am Boden, Brust aufrecht. Halte dich bei Bedarf irgendwo fest." },
  calf: { id: "calf", name: "Wade an der Wand", target: "Waden und Sprunggelenk", perSide: true, cue: "Hände an die Wand, hinteres Bein gestreckt, Ferse fest am Boden. Hüfte nach vorn schieben." },
  hipFlexor: { id: "hipFlexor", name: "Hüftbeuger im Kniestand", target: "Hüftbeuger und Quadrizeps", perSide: true, cue: "Hinteres Knie am Boden, Po anspannen, Hüfte nach vorn. Mehr Zug: hinteren Fuß zum Po ziehen." },
  hamstring: { id: "hamstring", name: "Beinrückseite", target: "Beinbeuger", perSide: true, cue: "Ein Bein gestreckt nach vorn, Ferse aufgestellt. Mit geradem Rücken aus der Hüfte vorbeugen." },
  pigeon: { id: "pigeon", name: "Taube", target: "Po und Außenrotatoren", perSide: true, cue: "Vorderes Bein angewinkelt vor dir, hinteres lang. Zieht es im Knie, mach die Figur 4 in Rückenlage." },
  ninety: { id: "ninety", name: "90/90-Sitz", target: "Hüftrotation", perSide: true, cue: "Beide Knie im rechten Winkel, eines vorn, eines seitlich. Aufrecht über das vordere Schienbein lehnen." },
  frog: { id: "frog", name: "Frosch", target: "Adduktoren", perSide: false, cue: "Auf die Unterarme, Knie weit auseinander, Schienbeine parallel. Po langsam nach hinten schieben." },
} satisfies Record<StretchId, Stretch>;

function hold(stretch: Stretch, seconds: number): MobilityExercise {
  return { ...stretch, sets: 1, reps: stretch.perSide ? 2 : 1, hangSeconds: seconds, restRepSeconds: stretch.perSide ? 5 : 0, restSetSeconds: 0 };
}

export const mobilityRoutines: MobilityRoutine[] = [
  {
    id: "lower-body-daily",
    name: "Daily Unterkörper",
    summary: "Einmal alles von der Hüfte bis zur Wade, 60 s pro Dehnung und Seite.",
    prepSeconds: 10,
    switchSeconds: 10,
    notes: [
      "Am besten warm: nach dem Training, nach einem Spaziergang oder abends.",
      "Bis zu einem deutlichen Ziehen dehnen, nie in den Schmerz. Ruhig weiteratmen.",
      "Nicht direkt vor schweren Sätzen oder harten Boulderversuchen.",
    ],
    exercises: [
      hold(stretches.squat, 60),
      hold(stretches.calf, 60),
      hold(stretches.hipFlexor, 60),
      hold(stretches.hamstring, 60),
      hold(stretches.pigeon, 60),
      hold(stretches.ninety, 60),
      hold(stretches.frog, 60),
    ],
  },
  {
    id: "lower-body-short",
    name: "Kurz-Routine",
    summary: "Die fünf wichtigsten Dehnungen mit je 30 s, für Tage mit wenig Zeit.",
    prepSeconds: 10,
    switchSeconds: 8,
    notes: [
      "Hält die Gewohnheit am Laufen, wenn die lange Routine nicht passt.",
      "Bis zu einem deutlichen Ziehen dehnen, nie in den Schmerz.",
    ],
    exercises: [
      hold(stretches.squat, 30),
      hold(stretches.hipFlexor, 30),
      hold(stretches.hamstring, 30),
      hold(stretches.pigeon, 30),
      hold(stretches.frog, 30),
    ],
  },
];

export function mobilityRoutineById(id: string) {
  return mobilityRoutines.find((routine) => routine.id === id) ?? null;
}

/** The existing "Stretch" habit is ticked automatically after a completed routine. */
export const MOBILITY_HABIT_ID = "Stretch";

/* ------------------------------------------------------------------ */
/* Saved sessions                                                      */
/* ------------------------------------------------------------------ */

export type MobilitySession = {
  id: string;
  routineId: string;
  dateKey: string;
  startedAt: string;
  finishedAt: string;
  completed: boolean;
  holdsDone: number;
  holdsTotal: number;
  holdSeconds: number;
  note: string;
  updatedAt: string;
};

export const MOBILITY_NOTE_MAX = 1000;
export const MOBILITY_RUN_KEY = "daymark-mobility-run";

function count(value: unknown, max: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(Math.max(0, Math.min(max, value))) : 0;
}

function normalizeMobilitySessions(value: unknown): MobilitySession[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): MobilitySession[] => {
    if (!raw || typeof raw !== "object") return [];
    const entry = raw as Record<string, unknown>;
    if (typeof entry.id !== "string" || typeof entry.routineId !== "string" || !isDateKeyFormat(entry.dateKey)) return [];
    if (typeof entry.startedAt !== "string" || typeof entry.finishedAt !== "string") return [];
    return [{
      id: entry.id,
      routineId: entry.routineId,
      dateKey: entry.dateKey,
      startedAt: entry.startedAt,
      finishedAt: entry.finishedAt,
      completed: entry.completed === true,
      holdsDone: count(entry.holdsDone, 500),
      holdsTotal: count(entry.holdsTotal, 500),
      holdSeconds: count(entry.holdSeconds, 36000),
      note: typeof entry.note === "string" ? entry.note.slice(0, MOBILITY_NOTE_MAX) : "",
      updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : "",
    }];
  }).sort((first, second) => Date.parse(second.startedAt) - Date.parse(first.startedAt));
}

type CloudMobilityRow = {
  id: string;
  routine_id: string;
  session_date: string;
  started_at: string;
  finished_at: string;
  completed: boolean;
  holds_done: number;
  holds_total: number;
  hold_seconds: number;
  note: string | null;
  updated_at: string;
  deleted_at: string | null;
};

export const mobilityStore = createSessionStore<MobilitySession, CloudMobilityRow>({
  name: "mobility",
  table: "mobility_sessions",
  extraKeys: [MOBILITY_RUN_KEY],
  normalize: normalizeMobilitySessions,
  toCloud: (userId, session) => ({
    id: session.id,
    user_id: userId,
    routine_id: session.routineId,
    session_date: session.dateKey,
    started_at: session.startedAt,
    finished_at: session.finishedAt,
    completed: session.completed,
    holds_done: session.holdsDone,
    holds_total: session.holdsTotal,
    hold_seconds: session.holdSeconds,
    note: session.note.trim() || null,
    updated_at: session.updatedAt || new Date().toISOString(),
  }),
  fromCloud: (row) => normalizeMobilitySessions([{
    id: row.id,
    routineId: row.routine_id,
    dateKey: row.session_date,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    completed: row.completed,
    holdsDone: row.holds_done,
    holdsTotal: row.holds_total,
    holdSeconds: row.hold_seconds,
    note: row.note ?? "",
    updatedAt: row.updated_at,
  }])[0],
});

export type MobilitySnapshot = SessionSnapshot<MobilitySession>;

export const emptyMobilitySnapshot = JSON.stringify({ sessions: [], cloudReady: false, cloudChecked: false } satisfies MobilitySnapshot);

export function getMobilitySnapshot() {
  return JSON.stringify(mobilityStore.snapshot());
}

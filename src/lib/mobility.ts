/**
 * Mobility: fixed stretching routines and saved sessions (local first,
 * synced to Supabase once migration 013 exists). The interval timer is shared
 * with the finger training.
 */
import { isDateKeyFormat } from "@/lib/dates";
import type { FingerExercise, IntervalPlan } from "@/lib/finger";
import { createSessionStore, type SessionSnapshot } from "@/lib/session-store";

/* ------------------------------------------------------------------ */
/* Routines                                                            */
/* ------------------------------------------------------------------ */

export type StretchId =
  | "squat" | "calf" | "hipFlexor" | "hamstring" | "pigeon" | "ninety" | "frog"
  | "kneeToWall" | "soleus" | "shinRaise" | "calfRaise" | "wallSit" | "heelBridge" | "figureFour" | "butterfly"
  | "catCow" | "birdDog"
  | "thoracicTurn" | "wristFlexor" | "scapPush" | "wallSlide" | "latWall" | "doorPec" | "fingerSpread";

type Stretch = {
  id: StretchId;
  name: string;
  /** What it stretches or strengthens. */
  target: string;
  cue: string;
  /** Held once per side instead of once with both. */
  perSide: boolean;
  /** Strengthening instead of stretching. */
  strength?: boolean;
};

/** One rep is one hold; stretches per side have two reps, left then right. */
export type MobilityExercise = Stretch & Pick<FingerExercise, "sets" | "reps" | "hangSeconds" | "restRepSeconds" | "restSetSeconds">;

export type MobilityRoutine = Omit<IntervalPlan, "exercises"> & {
  id: string;
  name: string;
  summary: string;
  notes: string[];
  /** Shown on the card without opening the details. */
  caution?: string;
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
  kneeToWall: { id: "kneeToWall", name: "Knie zur Wand", target: "Sprunggelenk", perSide: true, cue: "Vorderer Fuß knapp vor der Wand, Ferse bleibt unten. Knie langsam über die Zehen zur Wand schieben und wieder zurück." },
  soleus: { id: "soleus", name: "Tiefe Wade mit gebeugtem Knie", target: "Tiefe Wade (Soleus)", perSide: true, cue: "Schrittstellung, hinteres Knie beugen und nach vorn schieben. Die hintere Ferse bleibt fest am Boden." },
  shinRaise: { id: "shinRaise", name: "Zehenheben an der Wand", target: "Schienbeinmuskel", perSide: false, strength: true, cue: "Po an die Wand, Füße ein Stück davor. Zehen hochziehen und langsam wieder absenken." },
  calfRaise: { id: "calfRaise", name: "Langsames Wadenheben", target: "Waden und Achillessehne", perSide: false, strength: true, cue: "Mit beiden Beinen auf die Zehenspitzen, dann in etwa 3 Sekunden absenken. Wand nur zum Balancieren." },
  wallSit: { id: "wallSit", name: "Halber Wandsitz", target: "Quadrizeps", perSide: false, strength: true, cue: "Rücken an die Wand und nur so tief, wie das Knie ruhig bleibt. Knie zeigen über die Zehen." },
  heelBridge: { id: "heelBridge", name: "Brücke auf den Fersen", target: "Beinbeuger und Po", perSide: false, strength: true, cue: "Rückenlage, Fersen etwas weiter weg aufstellen, Hüfte heben und halten. Zieht es im Knie, Füße näher zum Po." },
  figureFour: { id: "figureFour", name: "Figur 4 im Sitzen", target: "Po und Außenrotatoren", perSide: true, cue: "Knöchel auf das andere Knie legen, Fuß anziehen. Mit geradem Rücken vorbeugen, Knie nicht herunterdrücken." },
  catCow: { id: "catCow", name: "Katze-Kuh", target: "Unterer Rücken", perSide: false, cue: "Vierfüßlerstand. Rücken langsam rund machen und wieder sanft durchhängen lassen, nur so weit es angenehm ist." },
  birdDog: { id: "birdDog", name: "Bird Dog", target: "Rumpf und unterer Rücken", perSide: true, strength: true, cue: "Vierfüßlerstand. Dieses Bein und den Gegenarm lang ausstrecken, Rücken gerade halten, Becken nicht kippen." },
  thoracicTurn: { id: "thoracicTurn", name: "Aufdrehen im Vierfüßlerstand", target: "Brustwirbelsäule", perSide: true, cue: "Diesen Arm langsam zur Decke öffnen, der Blick folgt der Hand, dann zurück zum Boden. Das Becken bleibt ruhig." },
  wristFlexor: { id: "wristFlexor", name: "Unterarmbeuger am Boden", target: "Unterarme und Handgelenke", perSide: false, cue: "Vierfüßlerstand, Finger zeigen zu den Knien, Handflächen flach. Po sanft nach hinten schieben, bis es im Unterarm zieht." },
  scapPush: { id: "scapPush", name: "Schulterblatt-Liegestütz", target: "Schulterblatt-Stabilität", perSide: false, strength: true, cue: "Stütz mit gestreckten Armen. Brust zwischen die Schulterblätter sinken lassen, dann den Boden wegdrücken. Leichter: im Vierfüßlerstand." },
  wallSlide: { id: "wallSlide", name: "Wandgleiten", target: "Schultern und unterer Trapez", perSide: false, strength: true, cue: "Unterarme an die Wand, leicht andrücken und langsam hoch und runter gleiten. Schultern weg von den Ohren, kein Hohlkreuz." },
  latWall: { id: "latWall", name: "Latissimus an der Wand", target: "Latissimus und Schultern", perSide: false, cue: "Hände auf Brusthöhe an die Wand, Hüfte nach hinten, Brust sinken lassen. Knie leicht gebeugt, Rücken lang." },
  doorPec: { id: "doorPec", name: "Brust im Türrahmen", target: "Brust und vordere Schulter", perSide: true, cue: "Diesen Unterarm an den Rahmen, Ellenbogen auf Schulterhöhe. Einen Schritt nach vorn, ohne ins Hohlkreuz zu gehen." },
  fingerSpread: { id: "fingerSpread", name: "Finger spreizen", target: "Fingerstrecker", perSide: false, strength: true, cue: "Beide Hände: Finger langsam weit öffnen, kurz halten, wieder schließen. Schwerer mit einem Gummiband um die Finger." },
  butterfly: { id: "butterfly", name: "Schmetterling", target: "Adduktoren", perSide: false, cue: "Fußsohlen aneinander, aufrecht sitzen, Knie locker sinken lassen. Bei Druck im Knie die Füße weiter weg." },
} satisfies Record<StretchId, Stretch>;

function hold(stretch: Stretch, seconds: number): MobilityExercise {
  return { ...stretch, sets: 1, reps: stretch.perSide ? 2 : 1, hangSeconds: seconds, restRepSeconds: stretch.perSide ? 5 : 0, restSetSeconds: 0 };
}

const boulderNotes = [
  "Am besten nach dem Bouldern oder abends, nicht direkt vor harten Versuchen.",
  "Ziehen im Muskel ist in Ordnung. Bei stechendem Schmerz oder Schmerz im Gelenk weniger tief gehen oder die Übung überspringen.",
  "Ist es am nächsten Morgen schlimmer als vorher, die Kräftigung einen Tag auslassen.",
  "Zügig abklären: Knie blockiert, gibt nach oder schwillt an, das Schienbein tut in Ruhe oder an einem Punkt weh, oder die Wade ist geschwollen, warm oder gerötet.",
  "Rücken: Strahlt der Schmerz ins Bein aus oder kribbelt es dort, zeitnah abklären. Bei Taubheit im Schritt, Schwäche in den Beinen oder Problemen mit Blase oder Darm sofort in die Notaufnahme.",
];

const ankleTest = "Fortschritt messen: einmal pro Woche den größten Abstand von der großen Zehe zur Wand notieren, bei dem das Knie mit Ferse am Boden noch die Wand berührt.";

/** Kneeling with a sore knee needs padding. */
const softHipFlexor: Stretch = { ...stretches.hipFlexor, cue: "Weiches Polster unter das hintere Knie, Po anspannen, Hüfte nach vorn. Drückt es im Knie, die Übung überspringen." };

export const mobilityRoutines: MobilityRoutine[] = [
  {
    id: "boulder-daily",
    name: "Daily Bouldern",
    summary: "Einmal der ganze Körper: Schultern, Brust, Rücken, Unterarme, Hüfte und Sprunggelenke. Dehnen und leichte Kräftigung.",
    caution: "Alles nur schmerzfrei. Heelhooks pausieren, solange sie im Knie wehtun. Halten die Schmerzen an, lass sie ärztlich oder physiotherapeutisch abklären.",
    prepSeconds: 10,
    switchSeconds: 10,
    notes: [
      ...boulderNotes,
      "Schulter und Ellenbogen: Bei Schmerz nachts, Kraftverlust, Taubheit im Arm oder Instabilität abklären lassen.",
      ankleTest,
    ],
    exercises: [
      hold(stretches.catCow, 45),
      hold(stretches.thoracicTurn, 30),
      hold(stretches.wristFlexor, 40),
      hold(stretches.birdDog, 30),
      hold(stretches.scapPush, 30),
      hold(stretches.wallSlide, 45),
      hold(stretches.latWall, 45),
      hold(stretches.doorPec, 30),
      hold(stretches.fingerSpread, 30),
      hold(stretches.kneeToWall, 45),
      hold(stretches.shinRaise, 40),
      hold(stretches.calfRaise, 40),
      hold(stretches.heelBridge, 40),
      hold(softHipFlexor, 40),
      hold(stretches.figureFour, 40),
      hold(stretches.butterfly, 45),
    ],
  },
  {
    id: "boulder-lower",
    name: "Bouldern Unterkörper",
    summary: "Der Schwerpunkt für Knie, Sprunggelenke und Hüfte, mit tiefer Wade und Wandsitz. Für Tage, an denen du unten mehr machen willst.",
    caution: "Alles nur schmerzfrei. Heelhooks pausieren, solange sie im Knie wehtun. Halten die Schmerzen an, lass sie ärztlich oder physiotherapeutisch abklären.",
    prepSeconds: 10,
    switchSeconds: 10,
    notes: [...boulderNotes, ankleTest],
    exercises: [
      hold(stretches.catCow, 45),
      hold(stretches.kneeToWall, 45),
      hold(stretches.soleus, 60),
      hold(stretches.shinRaise, 45),
      hold(stretches.calfRaise, 45),
      hold(stretches.wallSit, 30),
      hold(stretches.heelBridge, 40),
      hold(stretches.birdDog, 30),
      hold(softHipFlexor, 45),
      hold(stretches.figureFour, 45),
      hold(stretches.butterfly, 60),
    ],
  },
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

"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarDays, Check, ChevronDown, Clock, Hand, History, Pause, Play, SkipBack, SkipForward, Square, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { useIntervalTimer } from "@/components/finger/use-interval-timer";
import { Card, CardHeader, StatTile } from "@/components/ui/card";
import { formatters, getDateKey, getIsoWeekStart, getIsoWeekValue, parseDateKey } from "@/lib/dates";
import {
  FINGER_NOTE_MAX,
  effortLabel,
  effortLevels,
  fingerWorkoutById,
  fingerWorkouts,
  hangCount,
  workoutSeconds,
  type Effort,
  type FingerSession,
  type FingerWorkout,
  type Phase,
  type RunState,
} from "@/lib/finger";
import { cn } from "@/lib/utils";

function formatMinutes(seconds: number) {
  const minutes = Math.round(seconds / 60);
  return `${minutes} min`;
}

function formatTut(seconds: number) {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

const phaseLabels: Record<Phase["kind"], string> = { prep: "Bereit machen", hang: "Hängen", rest: "Pause", switch: "Griff wechseln" };

/* ------------------------------------------------------------------ */
/* Main view                                                           */
/* ------------------------------------------------------------------ */

export function FingerView({
  sessions,
  todayKey,
  migrationNote,
  calendar,
  onSave,
  onDelete,
}: {
  sessions: FingerSession[];
  todayKey: string;
  migrationNote: boolean;
  calendar: ReactNode;
  onSave: (session: FingerSession) => void;
  onDelete: (id: string) => void;
}) {
  const timer = useIntervalTimer();
  const overlayOpen = Boolean(timer.run && timer.workout);
  const [openDetails, setOpenDetails] = useState<string | null>(null);

  // The timer and save screens cover the app; keep the page behind them still.
  useEffect(() => {
    if (!overlayOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [overlayOpen]);

  const weekStart = getIsoWeekStart(getIsoWeekValue(todayKey)) ?? todayKey;
  const weekSessions = sessions.filter((session) => session.dateKey >= weekStart);
  const doneToday = sessions.some((session) => session.dateKey === todayKey && session.completed);

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Fingertraining</h1>
        <p className="text-sm text-muted">Fingerboard-Workouts mit Intervall-Timer</p>
      </div>

      {migrationNote && (
        <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>Die Datenbank-Migration 007 fehlt noch. Workouts werden bis dahin nur auf diesem Gerät gespeichert. Führe <code className="rounded bg-amber-500/15 px-1">supabase/migrations/007_finger_training.sql</code> im Supabase SQL-Editor aus.</span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Heute" value={doneToday ? "Erledigt" : "Offen"} tone={doneToday ? "accent" : "default"} icon={<Hand size={13} />} />
        <StatTile label="Diese Woche" value={String(weekSessions.length)} unit={weekSessions.length === 1 ? "Workout" : "Workouts"} />
        <StatTile label="Unter Spannung" value={formatTut(weekSessions.reduce((sum, session) => sum + session.hangSeconds, 0))} caption="diese Woche" />
      </div>

      <Card aria-labelledby="finger-calendar">
        <CardHeader id="finger-calendar" title="Sportkalender" icon={<CalendarDays size={18} />} />
        {calendar}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {fingerWorkouts.map((workout) => {
          const history = sessions.filter((session) => session.workoutId === workout.id);
          const last = history[0];
          const open = openDetails === workout.id;
          return (
            <Card key={workout.id} aria-labelledby={`finger-${workout.id}`}>
              <CardHeader
                id={`finger-${workout.id}`}
                title={workout.name}
                icon={<Hand size={18} />}
                subtitle={last ? `Zuletzt ${formatters.weekdayDayMonth.format(parseDateKey(last.dateKey))} · ${history.length}× gemacht` : "Noch nicht gemacht"}
              />
              <p className="text-sm text-ink">{workout.summary}</p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs text-muted">
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1"><Clock size={12} />{formatMinutes(workoutSeconds(workout))}</span>
                <span className="rounded-full bg-surface-2 px-2.5 py-1">{hangCount(workout)} Hänge</span>
                <span className="rounded-full bg-surface-2 px-2.5 py-1">{workout.holdMm} mm</span>
                <span className="rounded-full bg-surface-2 px-2.5 py-1">{effortLabel(workout.effort)}</span>
              </div>

              <button type="button" onClick={() => setOpenDetails(open ? null : workout.id)} aria-expanded={open} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-forest hover:underline">
                Ablauf {open ? "ausblenden" : "anzeigen"}<ChevronDown size={14} className={cn("transition-transform", open && "rotate-180")} />
              </button>
              {open && <WorkoutDetails workout={workout} />}

              <button
                type="button"
                onClick={() => timer.start(workout.id)}
                disabled={Boolean(timer.run)}
                className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-forest px-4 text-sm font-semibold text-forest-contrast transition-colors hover:bg-forest/90 disabled:opacity-60"
              >
                <Play size={16} />Workout starten
              </button>
            </Card>
          );
        })}
      </div>

      <SessionHistory sessions={sessions} onDelete={onDelete} />

      {timer.run && timer.workout && !timer.run.finishedAt && (
        <RunnerOverlay
          run={timer.run}
          workout={timer.workout}
          phases={timer.phases}
          remainingMs={timer.remainingMs}
          running={timer.running}
          muted={timer.muted}
          onTogglePause={timer.togglePause}
          onPrevious={() => timer.jump(-1)}
          onNext={() => timer.jump(1)}
          onStop={timer.stop}
          onToggleMute={timer.toggleMute}
        />
      )}

      {timer.run && timer.workout && timer.run.finishedAt && (
        <FinishOverlay
          key={timer.run.startedAt}
          run={timer.run}
          workout={timer.workout}
          phases={timer.phases}
          onSave={(session) => { onSave(session); timer.clear(); }}
          onDiscard={timer.clear}
        />
      )}
    </div>
  );
}

function WorkoutDetails({ workout }: { workout: FingerWorkout }) {
  return (
    <div className="mt-3 grid gap-3 rounded-2xl bg-surface-2 p-3 text-sm">
      <ol className="grid gap-2">
        {workout.exercises.map((exercise, index) => (
          <li key={index} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block font-medium text-ink">{exercise.grip}</span>
              <span className="block text-xs text-muted">{exercise.name}</span>
            </span>
            <span className="shrink-0 text-right text-xs tabular-nums text-muted">
              {exercise.sets > 1 ? `${exercise.sets} Sätze × ${exercise.reps}` : `${exercise.reps} Wdh`} · {exercise.hangSeconds} s
              <span className="block">Pause {exercise.sets > 1 ? `${exercise.restSetSeconds / 60} min` : `${exercise.restRepSeconds} s`}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="border-t border-line pt-2 text-xs text-muted">
        <p className="font-medium text-ink">Belastung: {workout.load}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {workout.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Timer screen                                                        */
/* ------------------------------------------------------------------ */

function RunnerOverlay({
  run,
  workout,
  phases,
  remainingMs,
  running,
  muted,
  onTogglePause,
  onPrevious,
  onNext,
  onStop,
  onToggleMute,
}: {
  run: RunState;
  workout: FingerWorkout;
  phases: Phase[];
  remainingMs: number;
  running: boolean;
  muted: boolean;
  onTogglePause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onStop: () => void;
  onToggleMute: () => void;
}) {
  const [confirmStop, setConfirmStop] = useState(false);
  const phase = phases[run.phaseIndex];
  const exercise = workout.exercises[phase.exerciseIndex];
  const upcoming = phases.slice(run.phaseIndex + 1).find((entry) => entry.kind === "hang");
  const nextExercise = upcoming ? workout.exercises[upcoming.exerciseIndex] : null;
  const seconds = Math.floor(remainingMs / 1000);
  const tenths = Math.floor((remainingMs % 1000) / 100);
  const progress = 1 - remainingMs / (phase.seconds * 1000);
  const totalHangs = hangCount(workout);
  const hangsBefore = phases.slice(0, run.phaseIndex).filter((entry) => entry.kind === "hang").length;
  const tone = phase.kind === "hang" ? "bg-forest text-forest-contrast" : phase.kind === "rest" ? "bg-surface text-ink" : "bg-amber-400 text-amber-950";

  return (
    <div role="dialog" aria-modal="true" aria-label={`${workout.name} läuft`} className={cn("fixed inset-0 z-50 flex flex-col transition-colors duration-300", tone)}>
      <div className="flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onToggleMute} aria-label={muted ? "Ton an" : "Ton aus"} className="grid size-11 place-items-center rounded-full bg-black/10 dark:bg-white/10">
          {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </button>
        <p className="min-w-0 truncate text-sm font-semibold opacity-90">{workout.name}</p>
        <button type="button" onClick={() => setConfirmStop(true)} aria-label="Workout beenden" className="grid size-11 place-items-center rounded-full bg-black/10 dark:bg-white/10">
          <Square size={18} />
        </button>
      </div>

      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.2em] opacity-80">{phaseLabels[phase.kind]}</p>
          <p className="mt-2 text-xl font-semibold">{phase.kind === "rest" || phase.kind === "switch" || phase.kind === "prep" ? `Nächster: ${(nextExercise ?? exercise).grip}` : exercise.grip}</p>
          <p className="text-sm opacity-75">{exercise.name} · {workout.holdMm} mm</p>
        </div>

        <p role="timer" aria-live="off" className="font-semibold tabular-nums leading-none tracking-tight">
          <span className="text-[6.5rem] sm:text-[8rem]">{String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}</span>
          <span className="text-4xl opacity-70">{tenths}</span>
        </p>

        <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
          <div className="h-full rounded-full bg-current opacity-80" style={{ width: `${Math.max(0, Math.min(1, progress)) * 100}%` }} />
        </div>

        <div className="grid w-full grid-cols-3 gap-2 rounded-2xl bg-black/5 p-3 dark:bg-white/5">
          <Counter label="Übung" value={phase.exerciseIndex + 1} total={workout.exercises.length} />
          <Counter label="Satz" value={phase.set} total={exercise.sets} />
          <Counter label="Wdh" value={phase.rep} total={exercise.reps} />
        </div>
        <p className="text-xs opacity-75">Hang {Math.min(totalHangs, hangsBefore + (phase.kind === "hang" ? 1 : 0))} von {totalHangs} · {run.doneHangs.length} geschafft</p>
      </div>

      <div className="pb-safe flex items-center justify-center gap-6 px-6 pb-8">
        <button type="button" onClick={onPrevious} aria-label="Zurück" className="grid size-14 place-items-center rounded-full bg-black/10 dark:bg-white/10"><SkipBack size={22} /></button>
        <button type="button" onClick={onTogglePause} aria-label={running ? "Pausieren" : "Fortsetzen"} className="grid size-20 place-items-center rounded-full bg-ink text-background shadow-xl">
          {running ? <Pause size={32} /> : <Play size={32} className="translate-x-0.5" />}
        </button>
        <button type="button" onClick={onNext} aria-label="Überspringen" className="grid size-14 place-items-center rounded-full bg-black/10 dark:bg-white/10"><SkipForward size={22} /></button>
      </div>

      {confirmStop && (
        <div className="absolute inset-0 grid place-items-center bg-black/50 px-6">
          <div className="w-full max-w-sm rounded-3xl border border-line bg-surface p-5 text-ink shadow-2xl">
            <p className="text-base font-semibold">Workout beenden?</p>
            <p className="mt-1 text-sm text-muted">Du kannst die bisherigen Hänge danach speichern oder verwerfen.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmStop(false)} className="h-11 rounded-xl border border-line text-sm font-semibold">Weitermachen</button>
              <button type="button" onClick={onStop} className="h-11 rounded-xl bg-forest text-sm font-semibold text-forest-contrast">Beenden</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Counter({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <div>
      <p className="text-2xl font-semibold tabular-nums">{value}<span className="text-base opacity-60"> / {total}</span></p>
      <p className="text-[11px] font-semibold uppercase tracking-wider opacity-70">{label}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Save screen                                                         */
/* ------------------------------------------------------------------ */

function FinishOverlay({
  run,
  workout,
  phases,
  onSave,
  onDiscard,
}: {
  run: RunState;
  workout: FingerWorkout;
  phases: Phase[];
  onSave: (session: FingerSession) => void;
  onDiscard: () => void;
}) {
  const totalHangs = hangCount(workout);
  const hangSeconds = run.doneHangs.reduce((sum, index) => sum + (phases[index]?.seconds ?? 0), 0);
  const allDone = run.doneHangs.length >= totalHangs;
  const finishedAt = run.finishedAt ?? new Date().toISOString();
  const durationSeconds = Math.max(0, Math.round((Date.parse(finishedAt) - Date.parse(run.startedAt)) / 1000));

  const [effort, setEffort] = useState<Effort | null>(null);
  const [holdMm, setHoldMm] = useState(String(workout.holdMm));
  const [addedKg, setAddedKg] = useState("");
  const [note, setNote] = useState("");
  const [completed, setCompleted] = useState(allDone);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  function save() {
    const hold = Number(holdMm.replace(",", "."));
    const kg = Number(addedKg.replace(",", "."));
    onSave({
      id: crypto.randomUUID(),
      workoutId: workout.id,
      dateKey: getDateKey(new Date(run.startedAt)),
      startedAt: run.startedAt,
      finishedAt,
      completed,
      hangsDone: run.doneHangs.length,
      hangsTotal: totalHangs,
      hangSeconds,
      effort,
      holdMm: holdMm.trim() && Number.isFinite(hold) && hold >= 1 && hold <= 100 ? Math.round(hold) : null,
      addedKg: addedKg.trim() && Number.isFinite(kg) && Math.abs(kg) <= 200 ? Math.round(kg * 10) / 10 : null,
      note: note.trim().slice(0, FINGER_NOTE_MAX),
      updatedAt: "",
    });
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Workout speichern" className="fixed inset-0 z-50 overflow-y-auto bg-background">
      <div className="mx-auto grid w-full max-w-lg gap-4 px-4 pb-12 pt-[max(1.5rem,env(safe-area-inset-top))]">
        <div className="text-center">
          <span className={cn("mx-auto grid size-14 place-items-center rounded-full", allDone ? "bg-forest text-forest-contrast" : "bg-amber-400 text-amber-950")}>
            {allDone ? <Check size={28} /> : <Square size={22} />}
          </span>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-ink">{allDone ? "Workout geschafft" : "Workout beendet"}</h2>
          <p className="text-sm text-muted">{workout.name}</p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <StatTile label="Hänge" value={`${run.doneHangs.length}/${totalHangs}`} />
          <StatTile label="Unter Spannung" value={formatTut(hangSeconds)} />
          <StatTile label="Dauer" value={formatMinutes(durationSeconds)} />
        </div>

        <Card>
          <p className="text-sm font-semibold text-ink">Wie anstrengend war es?</p>
          <div role="radiogroup" aria-label="Anstrengung" className="mt-3 grid grid-cols-5 gap-1.5">
            {effortLevels.map((level) => (
              <button
                key={level.value}
                type="button"
                role="radio"
                aria-checked={effort === level.value}
                onClick={() => setEffort(effort === level.value ? null : level.value)}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-2xl border px-1 py-2.5 text-[11px] font-medium leading-tight transition-colors",
                  effort === level.value ? "border-forest bg-forest text-forest-contrast" : "border-line text-muted hover:border-forest/40 hover:text-ink",
                )}
              >
                <span className="text-lg font-semibold tabular-nums">{level.value}</span>
                {level.label}
              </button>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-xs font-medium text-muted">
              Leiste (mm)
              <input inputMode="numeric" value={holdMm} onChange={(event) => setHoldMm(event.target.value)} className="h-11 rounded-xl border border-line bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest" />
            </label>
            {workout.tracksLoad && (
              <label className="grid gap-1.5 text-xs font-medium text-muted">
                Zusatzgewicht (kg, − = Entlastung)
                <input inputMode="decimal" value={addedKg} onChange={(event) => setAddedKg(event.target.value)} placeholder="z. B. 10 oder -5" className="h-11 rounded-xl border border-line bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest" />
              </label>
            )}
          </div>

          <label className="mt-3 grid gap-1.5 text-xs font-medium text-muted">
            Notiz
            <textarea value={note} maxLength={FINGER_NOTE_MAX} rows={3} onChange={(event) => setNote(event.target.value)} placeholder="Wie hat es sich angefühlt?" className="rounded-xl border border-line bg-surface px-3 py-2 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>

          <label className="mt-4 flex items-start gap-3 rounded-2xl bg-surface-2 p-3 text-sm text-ink">
            <input type="checkbox" checked={completed} onChange={(event) => setCompleted(event.target.checked)} className="mt-0.5 size-4 accent-[var(--forest)]" />
            <span>
              <span className="block font-medium">Workout vollständig geschafft</span>
              <span className="block text-xs text-muted">Hakt das Habit „Fingertraining“ für diesen Tag automatisch ab.</span>
            </span>
          </label>
        </Card>

        <button type="button" onClick={save} className="h-12 w-full rounded-xl bg-forest text-sm font-semibold text-forest-contrast hover:bg-forest/90">Workout speichern</button>
        {confirmDiscard ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirmDiscard(false)} className="h-11 rounded-xl border border-line text-sm font-semibold text-ink">Abbrechen</button>
            <button type="button" onClick={onDiscard} className="h-11 rounded-xl bg-red-600 text-sm font-semibold text-white">Wirklich verwerfen</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDiscard(true)} className="h-11 w-full rounded-xl text-sm font-semibold text-muted hover:text-ink">Verwerfen</button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

function SessionHistory({ sessions, onDelete }: { sessions: FingerSession[]; onDelete: (id: string) => void }) {
  const [filter, setFilter] = useState<string>("all");
  const [limit, setLimit] = useState(15);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const shown = useMemo(() => sessions.filter((session) => filter === "all" || session.workoutId === filter), [sessions, filter]);

  return (
    <Card aria-labelledby="finger-history">
      <CardHeader id="finger-history" title="Verlauf" icon={<History size={18} />} subtitle={`${shown.length} ${shown.length === 1 ? "Workout" : "Workouts"}`}>
        <select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Workout filtern" className="h-9 rounded-full border border-line bg-surface px-3 text-xs font-medium text-ink">
          <option value="all">Alle</option>
          {fingerWorkouts.map((workout) => <option key={workout.id} value={workout.id}>{workout.short}</option>)}
        </select>
      </CardHeader>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">Noch keine gespeicherten Workouts.</p>
      ) : (
        <ul className="grid divide-y divide-line">
          {shown.slice(0, limit).map((session) => {
            const workout = fingerWorkoutById(session.workoutId);
            const minutes = Math.max(1, Math.round((Date.parse(session.finishedAt) - Date.parse(session.startedAt)) / 60000));
            return (
              <li key={session.id} className="flex items-start gap-3 py-3">
                <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl", session.completed ? "bg-sage text-forest" : "bg-amber-500/15 text-amber-700 dark:text-amber-300")}>
                  {session.completed ? <Check size={16} /> : <X size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{workout?.short ?? session.workoutId}</p>
                  <p className="text-xs text-muted">
                    {formatters.weekdayDayMonth.format(parseDateKey(session.dateKey))} · {formatters.time.format(new Date(session.startedAt))} · {effortLabel(session.effort)}
                  </p>
                  <p className="text-xs text-muted">
                    {[
                      `${session.hangsDone}/${session.hangsTotal} Hänge`,
                      formatTut(session.hangSeconds),
                      session.holdMm ? `${session.holdMm} mm` : null,
                      session.addedKg !== null ? `${session.addedKg > 0 ? "+" : ""}${String(session.addedKg).replace(".", ",")} kg` : null,
                      `${minutes} min`,
                    ].filter(Boolean).join(" · ")}
                  </p>
                  {session.note && <p className="mt-1 text-xs text-ink">{session.note}</p>}
                </div>
                {pendingDelete === session.id ? (
                  <span className="flex shrink-0 gap-1">
                    <button type="button" onClick={() => setPendingDelete(null)} className="rounded-full border border-line px-2.5 py-1 text-xs font-medium text-muted">Nein</button>
                    <button type="button" onClick={() => { onDelete(session.id); setPendingDelete(null); }} className="rounded-full bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">Löschen</button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setPendingDelete(session.id)} aria-label="Workout löschen" className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-red-600"><Trash2 size={15} /></button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > limit && (
        <button type="button" onClick={() => setLimit(limit + 15)} className="mt-2 w-full rounded-xl py-2 text-xs font-medium text-forest hover:bg-surface-2">Mehr anzeigen</button>
      )}
    </Card>
  );
}

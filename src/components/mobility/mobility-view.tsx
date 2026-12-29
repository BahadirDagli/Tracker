"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarDays, Check, ChevronDown, Clock, History, PersonStanding, Play, Square, Trash2, X } from "lucide-react";
import { StretchFigure } from "@/components/mobility/stretch-figure";
import { RunnerOverlay } from "@/components/timer/runner-overlay";
import { useIntervalTimer } from "@/components/timer/use-interval-timer";
import { Card, CardHeader, StatTile } from "@/components/ui/card";
import { formatters, getDateKey, getIsoWeekStart, getIsoWeekValue, parseDateKey } from "@/lib/dates";
import { hangCount, workoutSeconds, type Phase, type RunState } from "@/lib/finger";
import {
  MOBILITY_NOTE_MAX,
  MOBILITY_RUN_KEY,
  mobilityRoutineById,
  mobilityRoutines,
  type MobilityExercise,
  type MobilityRoutine,
  type MobilitySession,
} from "@/lib/mobility";
import { cn } from "@/lib/utils";

const phaseLabels: Record<Phase["kind"], string> = { prep: "Bereit machen", hang: "Dehnen", rest: "Seite wechseln", switch: "Übung wechseln" };

function formatMinutes(seconds: number) {
  return `${Math.round(seconds / 60)} min`;
}

function describe(exercise: MobilityExercise, rep: number) {
  return { heading: exercise.perSide ? `${exercise.name}, ${rep === 1 ? "links" : "rechts"}` : exercise.name, detail: exercise.cue, activeLabel: exercise.strength ? "Kräftigen" : undefined };
}

function illustrate(exercise: MobilityExercise, rep: number) {
  return (
    <figure className="w-full rounded-3xl bg-surface px-4 pb-2 pt-3 text-ink shadow-card">
      <StretchFigure id={exercise.id} label={exercise.name} side={exercise.perSide ? rep === 1 ? "left" : "right" : undefined} className="h-[min(12rem,24dvh)]" />
      <figcaption className="mt-1 text-[11px] text-muted"><i className="mr-1.5 inline-block size-2 rounded-full bg-[#e8590c]" />{exercise.strength ? "Hier arbeitet es" : "Hier zieht es"}: {exercise.target}</figcaption>
    </figure>
  );
}

export function MobilityView({
  sessions,
  todayKey,
  migrationNote,
  calendar,
  onSave,
  onDelete,
}: {
  sessions: MobilitySession[];
  todayKey: string;
  migrationNote: boolean;
  calendar: ReactNode;
  onSave: (session: MobilitySession) => void;
  onDelete: (id: string) => void;
}) {
  const timer = useIntervalTimer(MOBILITY_RUN_KEY, mobilityRoutineById);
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
  const weekDays = new Set(weekSessions.filter((session) => session.completed).map((session) => session.dateKey)).size;
  const doneToday = sessions.some((session) => session.dateKey === todayKey && session.completed);

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Mobility</h1>
        <p className="text-sm text-muted">Tägliche Routinen für den ganzen Körper mit Intervall-Timer</p>
      </div>

      {migrationNote && (
        <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>Die Datenbank-Migration 013 fehlt noch. Einheiten werden bis dahin nur auf diesem Gerät gespeichert. Führe <code className="rounded bg-amber-500/15 px-1">supabase/migrations/013_mobility.sql</code> im Supabase SQL-Editor aus.</span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Heute" value={doneToday ? "Erledigt" : "Offen"} tone={doneToday ? "accent" : "default"} icon={<PersonStanding size={13} />} />
        <StatTile label="Diese Woche" value={`${weekDays}/7`} unit="Tage" />
        <StatTile label="Übungszeit" value={formatMinutes(weekSessions.reduce((sum, session) => sum + session.holdSeconds, 0))} caption="diese Woche" />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {mobilityRoutines.map((routine) => {
          const history = sessions.filter((session) => session.routineId === routine.id);
          const open = openDetails === routine.id;
          return (
            <Card key={routine.id} aria-labelledby={`mobility-${routine.id}`}>
              <CardHeader
                id={`mobility-${routine.id}`}
                title={routine.name}
                icon={<PersonStanding size={18} />}
                subtitle={history[0] ? `Zuletzt ${formatters.weekdayDayMonth.format(parseDateKey(history[0].dateKey))} · ${history.length}× gemacht` : "Noch nicht gemacht"}
              />
              <p className="text-sm text-ink">{routine.summary}</p>
              {routine.caution && (
                <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"><AlertTriangle size={14} className="mt-px shrink-0" />{routine.caution}</p>
              )}
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs text-muted">
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1"><Clock size={12} />{formatMinutes(workoutSeconds(routine))}</span>
                <span className="rounded-full bg-surface-2 px-2.5 py-1">{routine.exercises.length} Übungen</span>
              </div>

              <button type="button" onClick={() => setOpenDetails(open ? null : routine.id)} aria-expanded={open} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-forest hover:underline">
                Ablauf {open ? "ausblenden" : "anzeigen"}<ChevronDown size={14} className={cn("transition-transform", open && "rotate-180")} />
              </button>
              {open && <RoutineDetails routine={routine} />}

              <button
                type="button"
                onClick={() => timer.start(routine.id)}
                disabled={Boolean(timer.run)}
                className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-forest px-4 text-sm font-semibold text-forest-contrast transition-colors hover:bg-forest/90 disabled:opacity-60"
              >
                <Play size={16} />Routine starten
              </button>
            </Card>
          );
        })}
      </div>

      <Card aria-labelledby="mobility-calendar">
        <CardHeader id="mobility-calendar" title="Sportkalender" icon={<CalendarDays size={18} />} />
        {calendar}
      </Card>

      <SessionHistory sessions={sessions} onDelete={onDelete} />

      {timer.run && timer.workout && !timer.run.finishedAt && (
        <RunnerOverlay
          run={timer.run}
          workout={timer.workout}
          phases={timer.phases}
          phaseLabels={phaseLabels}
          describe={describe}
          illustrate={illustrate}
          countLabel="Durchgang"
          repLabel="Seite"
          stopHint="Du kannst die bisherigen Durchgänge danach speichern oder verwerfen."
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
          routine={timer.workout}
          phases={timer.phases}
          onSave={(session) => { onSave(session); timer.clear(); }}
          onDiscard={timer.clear}
        />
      )}
    </div>
  );
}

function RoutineDetails({ routine }: { routine: MobilityRoutine }) {
  return (
    <div className="mt-3 grid gap-3 rounded-2xl bg-surface-2 p-3 text-sm">
      <ol className="grid gap-3">
        {routine.exercises.map((exercise) => (
          <li key={exercise.name} className="flex items-start gap-3">
            <div className="w-20 shrink-0 text-center text-xs tabular-nums text-muted">
              <StretchFigure id={exercise.id} label={exercise.name} still className="mb-1 h-15 rounded-xl bg-surface p-1 text-ink" />
              {exercise.hangSeconds} s{exercise.perSide && " pro Seite"}
            </div>
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-ink">{exercise.name}</span>
              <span className="block text-xs font-medium text-forest">{exercise.target}</span>
              <span className="mt-0.5 block text-xs text-muted">{exercise.cue}</span>
            </span>
          </li>
        ))}
      </ol>
      <ul className="list-disc space-y-0.5 border-t border-line pl-4 pt-2 text-xs text-muted">
        {routine.notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </div>
  );
}

function FinishOverlay({
  run,
  routine,
  phases,
  onSave,
  onDiscard,
}: {
  run: RunState;
  routine: MobilityRoutine;
  phases: Phase[];
  onSave: (session: MobilitySession) => void;
  onDiscard: () => void;
}) {
  const holdsTotal = hangCount(routine);
  const holdsDone = run.doneHangs.length;
  const holdSeconds = run.doneHangs.reduce((sum, index) => sum + (phases[index]?.seconds ?? 0), 0);
  const allDone = holdsDone >= holdsTotal;
  const finishedAt = run.finishedAt ?? run.startedAt;
  const [note, setNote] = useState("");
  const [completed, setCompleted] = useState(allDone);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  function save() {
    onSave({
      id: crypto.randomUUID(),
      routineId: routine.id,
      dateKey: getDateKey(new Date(run.startedAt)),
      startedAt: run.startedAt,
      finishedAt,
      completed,
      holdsDone,
      holdsTotal,
      holdSeconds,
      note: note.trim(),
      updatedAt: "",
    });
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Einheit speichern" className="fixed inset-0 z-50 overflow-y-auto bg-background">
      <div className="mx-auto grid w-full max-w-lg gap-4 px-4 pb-12 pt-[max(1.5rem,env(safe-area-inset-top))]">
        <div className="text-center">
          <span className={cn("mx-auto grid size-14 place-items-center rounded-full", allDone ? "bg-forest text-forest-contrast" : "bg-amber-400 text-amber-950")}>
            {allDone ? <Check size={28} /> : <Square size={22} />}
          </span>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-ink">{allDone ? "Routine geschafft" : "Routine beendet"}</h2>
          <p className="text-sm text-muted">{routine.name}</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <StatTile label="Durchgänge" value={`${holdsDone}/${holdsTotal}`} />
          <StatTile label="Übungszeit" value={formatMinutes(holdSeconds)} />
        </div>

        <Card>
          <label className="grid gap-1.5 text-xs font-medium text-muted">
            Notiz
            <textarea value={note} maxLength={MOBILITY_NOTE_MAX} rows={3} onChange={(event) => setNote(event.target.value)} placeholder="Wo war es besonders fest?" className="rounded-xl border border-line bg-surface px-3 py-2 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          <label className="mt-4 flex items-start gap-3 rounded-2xl bg-surface-2 p-3 text-sm text-ink">
            <input type="checkbox" checked={completed} onChange={(event) => setCompleted(event.target.checked)} className="mt-0.5 size-4 accent-[var(--forest)]" />
            <span>
              <span className="block font-medium">Als erledigt zählen</span>
              <span className="block text-xs text-muted">Hakt das Habit „Stretch“ für diesen Tag automatisch ab.</span>
            </span>
          </label>
        </Card>

        <button type="button" onClick={save} className="h-12 w-full rounded-xl bg-forest text-sm font-semibold text-forest-contrast hover:bg-forest/90">Einheit speichern</button>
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

function SessionHistory({ sessions, onDelete }: { sessions: MobilitySession[]; onDelete: (id: string) => void }) {
  const [limit, setLimit] = useState(15);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  return (
    <Card aria-labelledby="mobility-history">
      <CardHeader id="mobility-history" title="Verlauf" icon={<History size={18} />} subtitle={`${sessions.length} ${sessions.length === 1 ? "Einheit" : "Einheiten"}`} />
      {sessions.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">Noch keine gespeicherten Einheiten.</p>
      ) : (
        <ul className="grid divide-y divide-line">
          {sessions.slice(0, limit).map((session) => (
            <li key={session.id} className="flex items-start gap-3 py-3">
              <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl", session.completed ? "bg-sage text-forest" : "bg-amber-500/15 text-amber-700 dark:text-amber-300")}>
                {session.completed ? <Check size={16} /> : <X size={16} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{mobilityRoutineById(session.routineId)?.name ?? session.routineId}</p>
                <p className="text-xs text-muted">
                  {formatters.weekdayDayMonth.format(parseDateKey(session.dateKey))} · {formatters.time.format(new Date(session.startedAt))} · {session.holdsDone}/{session.holdsTotal} Durchgänge · {formatMinutes(session.holdSeconds)}
                </p>
                {session.note && <p className="mt-1 text-xs text-ink">{session.note}</p>}
              </div>
              {pendingDelete === session.id ? (
                <span className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => setPendingDelete(null)} className="rounded-full border border-line px-2.5 py-1 text-xs font-medium text-muted">Nein</button>
                  <button type="button" onClick={() => { onDelete(session.id); setPendingDelete(null); }} className="rounded-full bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">Löschen</button>
                </span>
              ) : (
                <button type="button" onClick={() => setPendingDelete(session.id)} aria-label="Einheit löschen" className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-red-600"><Trash2 size={15} /></button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions.length > limit && (
        <button type="button" onClick={() => setLimit(limit + 15)} className="mt-2 w-full rounded-xl py-2 text-xs font-medium text-forest hover:bg-surface-2">Mehr anzeigen</button>
      )}
    </Card>
  );
}

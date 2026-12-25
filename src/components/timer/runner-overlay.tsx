"use client";

import { useState, type ReactNode } from "react";
import { Pause, Play, SkipBack, SkipForward, Square, Volume2, VolumeX } from "lucide-react";
import { hangCount, type IntervalPlan, type Phase, type PhaseKind, type RunState } from "@/lib/finger";
import { cn } from "@/lib/utils";

/** Full-screen interval timer. `describe` names an exercise; `rep` is the repetition (or body side) it is about. */
export function RunnerOverlay<E extends IntervalPlan["exercises"][number]>({
  run,
  workout,
  phases,
  phaseLabels,
  describe,
  illustrate,
  countLabel,
  repLabel = "Wdh",
  stopHint,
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
  workout: Omit<IntervalPlan, "exercises"> & { name: string; exercises: E[] };
  phases: Phase[];
  phaseLabels: Record<PhaseKind, string>;
  describe: (exercise: E, rep: number) => { heading: string; detail: string; /** Replaces the label of the hang phase. */ activeLabel?: string };
  /** Drawing of the exercise, shown between its name and the clock. */
  illustrate?: (exercise: E, rep: number) => ReactNode;
  countLabel: string;
  repLabel?: string;
  stopHint: string;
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
  // Between two holds, show what comes next so there is time to get into position.
  const shown = phase.kind === "hang" ? phase : upcoming ?? phase;
  const { heading, detail, activeLabel } = describe(workout.exercises[shown.exerciseIndex], shown.rep);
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

      <div className={cn("mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 text-center", illustrate ? "gap-4" : "gap-6")}>
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.2em] opacity-80">{(phase.kind === "hang" && activeLabel) || phaseLabels[phase.kind]}</p>
          <p className="mt-2 text-xl font-semibold">{phase.kind === "hang" ? heading : `Als Nächstes: ${heading}`}</p>
          <p className="mt-1 text-sm opacity-75">{detail}</p>
        </div>

        {illustrate?.(workout.exercises[shown.exerciseIndex], shown.rep)}

        <p role="timer" aria-live="off" className="font-semibold tabular-nums leading-none tracking-tight">
          <span className={illustrate ? "text-[5rem]" : "text-[6.5rem] sm:text-[8rem]"}>{String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}</span>
          <span className="text-4xl opacity-70">{tenths}</span>
        </p>

        <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
          <div className="h-full rounded-full bg-current opacity-80" style={{ width: `${Math.max(0, Math.min(1, progress)) * 100}%` }} />
        </div>

        <div className={cn("grid w-full grid-cols-3 gap-2 rounded-2xl bg-black/5 p-3 dark:bg-white/5", illustrate && "[@media(max-height:780px)]:hidden")}>
          <Counter label="Übung" value={phase.exerciseIndex + 1} total={workout.exercises.length} />
          <Counter label="Satz" value={phase.set} total={exercise.sets} />
          <Counter label={repLabel} value={phase.rep} total={exercise.reps} />
        </div>
        <p className="text-xs opacity-75">{countLabel} {Math.min(totalHangs, hangsBefore + (phase.kind === "hang" ? 1 : 0))} von {totalHangs} · {run.doneHangs.length} geschafft</p>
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
            <p className="mt-1 text-sm text-muted">{stopHint}</p>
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

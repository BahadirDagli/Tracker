"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildPhases, readRunState, writeRunState, type IntervalPlan, type Phase, type RunState } from "@/lib/finger";
import { readStorage, writeStorage } from "@/lib/local-store";

const MUTE_KEY = "daymark-finger-muted";

/* ------------------------------------------------------------------ */
/* Sound, vibration and screen wake                                    */
/* ------------------------------------------------------------------ */

let audioContext: AudioContext | null = null;

/** Must first run inside a tap so iOS allows sound. */
function unlockAudio() {
  try {
    const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    audioContext ??= new AudioCtor();
    if (audioContext.state === "suspended") void audioContext.resume();
  } catch {
    audioContext = null;
  }
}

function beep(frequency: number, durationMs: number, volume = 0.25) {
  if (!audioContext) return;
  const start = audioContext.currentTime;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationMs / 1000);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start(start);
  oscillator.stop(start + durationMs / 1000 + 0.02);
}

function vibrate(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern); } catch { /* not supported (iOS) */ }
}

function cue(kind: Phase["kind"] | "done", muted: boolean) {
  if (kind === "hang") { if (!muted) beep(1320, 450, 0.35); vibrate(300); }
  else if (kind === "done") { if (!muted) { beep(880, 200); setTimeout(() => beep(1320, 500), 220); } vibrate([200, 100, 200, 100, 400]); }
  else { if (!muted) beep(660, 350); vibrate([120, 80, 120]); }
}

type WakeLockLike = { release: () => Promise<void> };

function useScreenWake(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockLike | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        const next = await (navigator as unknown as { wakeLock: { request: (type: "screen") => Promise<WakeLockLike> } }).wakeLock.request("screen");
        if (cancelled) void next.release(); else lock = next;
      } catch { /* denied, e.g. low battery */ }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void request(); };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}

/* ------------------------------------------------------------------ */
/* Timer                                                               */
/* ------------------------------------------------------------------ */

/** Moves past every phase whose end lies in the past (also after the tab slept). */
function advance(state: RunState, phases: Phase[], now: number): { state: RunState; changed: boolean } {
  let next = state;
  let changed = false;
  while (next.endsAt !== null && next.endsAt <= now && !next.finishedAt) {
    const phase = phases[next.phaseIndex];
    const doneHangs = phase?.kind === "hang" && !next.doneHangs.includes(next.phaseIndex) ? [...next.doneHangs, next.phaseIndex] : next.doneHangs;
    const index = next.phaseIndex + 1;
    changed = true;
    if (index >= phases.length) {
      next = { ...next, doneHangs, phaseIndex: phases.length - 1, endsAt: null, remainingMs: 0, finishedAt: new Date(next.endsAt).toISOString() };
    } else {
      next = { ...next, doneHangs, phaseIndex: index, endsAt: next.endsAt + phases[index].seconds * 1000, remainingMs: phases[index].seconds * 1000 };
    }
  }
  return { state: next, changed };
}

/** `runKey` and `findWorkout` must be stable (module-level) values. */
export function useIntervalTimer<W extends IntervalPlan>(runKey: string, findWorkout: (id: string) => W | null) {
  const [run, setRunState] = useState<RunState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [muted, setMuted] = useState(false);
  const lastCue = useRef<string>("");

  useEffect(() => {
    // Restore a workout that was running before a reload; it continues paused.
    const saved = readRunState(runKey, findWorkout);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
    setMuted(readStorage(MUTE_KEY) === "1");
    if (saved && !saved.finishedAt && saved.endsAt !== null) {
      const remainingMs = Math.max(0, saved.endsAt - Date.now());
      setRunState(remainingMs > 0 ? { ...saved, endsAt: null, remainingMs } : advance(saved, buildPhases(findWorkout(saved.workoutId)!), Date.now()).state);
    } else {
      setRunState(saved);
    }
  }, [runKey, findWorkout]);

  const setRun = useCallback((next: RunState | null) => {
    writeRunState(runKey, next);
    setRunState(next);
  }, [runKey]);

  const workoutId = run?.workoutId ?? null;
  const workout = useMemo(() => workoutId ? findWorkout(workoutId) : null, [workoutId, findWorkout]);
  const phases = useMemo(() => workout ? buildPhases(workout) : [], [workout]);
  const running = Boolean(run && run.endsAt !== null && !run.finishedAt);

  useScreenWake(Boolean(run && !run.finishedAt));

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(interval);
  }, [running]);

  // Advance phases, count down and play cues.
  useEffect(() => {
    if (!run || !workout || run.endsAt === null || run.finishedAt) return;
    const { state, changed } = advance(run, phases, now);
    if (changed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock drives the state machine
      setRun(state);
      const kind = state.finishedAt ? "done" : phases[state.phaseIndex].kind;
      const key = `${state.phaseIndex}:${kind}`;
      if (lastCue.current !== key) { lastCue.current = key; cue(kind, muted); }
      return;
    }
    const secondsLeft = Math.ceil((run.endsAt - now) / 1000);
    const key = `${run.phaseIndex}:${secondsLeft}`;
    if (secondsLeft >= 1 && secondsLeft <= 3 && lastCue.current !== key) {
      lastCue.current = key;
      if (!muted) beep(880, 120, 0.2);
    }
  }, [now, run, workout, phases, muted, setRun]);

  const start = useCallback((workoutId: string) => {
    const target = findWorkout(workoutId);
    if (!target) return;
    unlockAudio();
    const first = buildPhases(target)[0];
    const current = Date.now();
    lastCue.current = "";
    setNow(current);
    setRun({ workoutId, startedAt: new Date(current).toISOString(), phaseIndex: 0, endsAt: current + first.seconds * 1000, remainingMs: first.seconds * 1000, doneHangs: [], finishedAt: null });
  }, [setRun, findWorkout]);

  const togglePause = useCallback(() => {
    if (!run || run.finishedAt) return;
    unlockAudio();
    const current = Date.now();
    setNow(current);
    if (run.endsAt === null) setRun({ ...run, endsAt: current + run.remainingMs });
    else setRun({ ...run, endsAt: null, remainingMs: Math.max(0, run.endsAt - current) });
  }, [run, setRun]);

  /** Jumps to a phase and restarts it. Skipped hangs do not count. */
  const jump = useCallback((offset: number) => {
    if (!run || run.finishedAt) return;
    unlockAudio();
    const index = Math.max(0, Math.min(phases.length, run.phaseIndex + offset));
    const current = Date.now();
    setNow(current);
    if (index >= phases.length) {
      setRun({ ...run, endsAt: null, remainingMs: 0, finishedAt: new Date(current).toISOString() });
      cue("done", muted);
      return;
    }
    const ms = phases[index].seconds * 1000;
    lastCue.current = `${index}:${phases[index].kind}`;
    setRun({ ...run, phaseIndex: index, endsAt: run.endsAt === null ? null : current + ms, remainingMs: ms, doneHangs: run.doneHangs.filter((done) => done < index) });
    if (run.endsAt !== null) cue(phases[index].kind, muted);
  }, [run, phases, muted, setRun]);

  const stop = useCallback(() => {
    if (!run) return;
    setRun({ ...run, endsAt: null, finishedAt: new Date().toISOString() });
  }, [run, setRun]);

  const clear = useCallback(() => setRun(null), [setRun]);

  const toggleMute = useCallback(() => {
    setMuted((value) => {
      writeStorage(MUTE_KEY, value ? "0" : "1");
      return !value;
    });
  }, []);

  const remainingMs = run ? (run.endsAt === null ? run.remainingMs : Math.max(0, run.endsAt - now)) : 0;

  return { run, workout, phases, running, remainingMs, muted, start, togglePause, jump, stop, clear, toggleMute };
}

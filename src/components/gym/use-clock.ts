"use client";

import { useSyncExternalStore } from "react";

function subscribeToSeconds(callback: () => void) {
  const interval = window.setInterval(callback, 1000);
  document.addEventListener("visibilitychange", callback);
  return () => {
    window.clearInterval(interval);
    document.removeEventListener("visibilitychange", callback);
  };
}

const ignore = () => () => {};

/** Current time in whole seconds, updated every second while `active`. */
export function useSecondClock(active = true) {
  return useSyncExternalStore(active ? subscribeToSeconds : ignore, () => Math.floor(Date.now() / 1000), () => 0);
}

/** Current time in ms, rounded down to the minute, for values that change slowly. */
export function useMinuteClock() {
  return useSyncExternalStore(subscribeToSeconds, () => Math.floor(Date.now() / 60_000) * 60_000, () => 0);
}

export function formatClock(totalSeconds: number) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

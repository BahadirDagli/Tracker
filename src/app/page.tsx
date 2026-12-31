"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { AlertTriangle, ChevronRight, ListTodo, LogOut, Palette, Sparkles, TrendingDown } from "lucide-react";
import { BottomNav, Logo, Sidebar, viewHashes, type View } from "@/components/app/navigation";
import { ThemeSheet } from "@/components/app/theme-picker";
import { AgendaIcon, AgendaList } from "@/components/calendar/agenda-list";
import { CalendarView, monthGridRange } from "@/components/calendar/calendar-view";
import { FinanceView } from "@/components/finance/finance-view";
import { CutView } from "@/components/cut/cut-view";
import { BoulderView } from "@/components/boulder/boulder-view";
import { FingerView } from "@/components/finger/finger-view";
import { GymProgressView } from "@/components/gym/gym-progress-view";
import { GymView } from "@/components/gym/gym-view";
import { MobilityView } from "@/components/mobility/mobility-view";
import { SportCalendar } from "@/components/sport/sport-calendar";
import { StatsView } from "@/components/stats/stats-view";
import { TasksView } from "@/components/tasks/tasks-view";
import { Card, CardHeader, SegmentedControl } from "@/components/ui/card";
import { DayNavigator } from "@/components/today/day-navigator";
import { HabitList } from "@/components/today/habit-list";
import { HabitManager } from "@/components/today/habit-manager";
import { MetricsForm } from "@/components/today/metrics-form";
import { SleepStagesChart, type SleepStageSample } from "@/components/today/sleep-stages-chart";
import { clearFeedCache, useAgenda } from "@/lib/agenda";
import { cancelCloudLoad, loadCloud } from "@/lib/cloud-load";
import {
  clearLocalCloudCopy,
  emptyHistorySnapshot,
  flushDebouncedDaySyncs,
  getActiveCloudUserId,
  getHistorySnapshot,
  hasPendingDayChanges,
  isCloudHistoryReady,
  removeCloudEvent,
  removeCloudFeed,
  removeCloudTodo,
  setActiveCloudUserId,
  syncCloudDay,
  syncCloudDayDebounced,
  syncCloudEvent,
  syncCloudFeed,
  syncCloudHabitDefinitions,
  syncCloudTodo,
  waitForCloudWrites,
  type HistorySnapshot,
} from "@/lib/cloud-sync";
import { getIsoWeekStart, getIsoWeekValue, getLocalDateKey, parseDateKey } from "@/lib/dates";
import {
  builtInExercises,
  clearGymLocal,
  deleteRoutine,
  deleteWorkout,
  emptyGymSnapshot,
  flushGymSyncs,
  getGymSnapshot,
  saveCustomExercises,
  saveRoutine,
  saveSplit,
  saveWorkout,
  type GymExercise,
  type GymRoutine,
  type WorkoutCategory,
  type GymSnapshot,
  type GymWorkout,
} from "@/lib/gym";
import {
  FINGER_HABIT_ID,
  clearFingerLocal,
  deleteSession,
  emptyFingerSnapshot,
  getFingerSnapshot,
  saveSession,
  type FingerSession,
  type FingerSnapshot,
} from "@/lib/finger";
import {
  clearBoulderLocal,
  deleteBoulderSession,
  emptyBoulderSnapshot,
  getBoulderSnapshot,
  saveBoulderSession,
  type BoulderSession,
  type BoulderSnapshot,
} from "@/lib/boulder";
import {
  MOBILITY_HABIT_ID,
  emptyMobilitySnapshot,
  getMobilitySnapshot,
  mobilityStore,
  type MobilitySession,
  type MobilitySnapshot,
} from "@/lib/mobility";
import { nutrientFields, type Nutrients } from "@/lib/cut";
import { cutStore, emptyCutSnapshot, getCutSnapshot, type CutSnapshot } from "@/lib/cut-store";
import {
  clearFinanceLocal,
  ensureFinanceDefaults,
  getFinanceSnapshot,
  getServerFinanceSnapshot,
  subscribeToFinance,
} from "@/lib/finance";
import { dayProgress } from "@/lib/habit-stats";
import { sportEntries } from "@/lib/sport";
import { isOverdue } from "@/lib/tasks";
import {
  getStoredDays,
  getStoredEvents,
  getStoredHabitDefinitions,
  getStoredTodos,
  getStoredTrackerDays,
  saveCompleted,
  saveEvents,
  saveFeeds,
  saveHabitDefinitions,
  saveTodos,
  saveTrackerValues,
  subscribeToChanges,
  notifyChange,
  readStorage,
  writeStorage,
  type CalendarEvent,
  type CalendarFeed,
  type TodoItem,
} from "@/lib/local-store";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { emptyTrackerValues, mainMetrics, type HabitDefinition, type NumericField, type TrackerField } from "@/lib/tracker-config";

/** Today's date key, refreshed every minute so the app rolls over at midnight. */
function subscribeToClock(callback: () => void) {
  const interval = window.setInterval(callback, 60_000);
  document.addEventListener("visibilitychange", callback);
  return () => {
    window.clearInterval(interval);
    document.removeEventListener("visibilitychange", callback);
  };
}

function viewFromHash(): View {
  const hash = window.location.hash.slice(1);
  return (Object.entries(viewHashes).find(([, value]) => value === hash)?.[0] as View | undefined) ?? "today";
}

const CLIMB_TAB_KEY = "daymark-climb-tab";

type ClimbTab = "boulder" | "finger" | "mobility" | "cut";

function readClimbTab(): ClimbTab {
  const saved = readStorage(CLIMB_TAB_KEY);
  return saved === "finger" || saved === "mobility" || saved === "cut" ? saved : "boulder";
}

const MIGRATION_NOTE = "Die Datenbank-Migration 004 fehlt noch. Eigene Habits, Stimmung, Notizen und Termine bleiben bis dahin nur auf diesem Gerät.";

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!supabaseConfigured);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [syncStatus, setSyncStatus] = useState(supabaseConfigured ? "checking" : "local");
  const [cloudError, setCloudError] = useState("");
  const [mfpImportMessage, setMfpImportMessage] = useState("");
  const [mfpImportError, setMfpImportError] = useState("");
  const [syncAttempt, setSyncAttempt] = useState(0);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [calendarDayKey, setCalendarDayKey] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState<string | null>(null);
  const [view, setView] = useState<View>("today");
  const [habitManagerOpen, setHabitManagerOpen] = useState(false);
  const [designOpen, setDesignOpen] = useState(false);
  const [feedReload, setFeedReload] = useState(0);
  const [sleepSamples, setSleepSamples] = useState<SleepStageSample[]>([]);

  const todayKey = useSyncExternalStore(subscribeToClock, () => getLocalDateKey(0), () => "");

  useEffect(() => {
    const sync = () => setView(viewFromHash());
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const changeView = useCallback((next: View) => {
    setView(next);
    if (window.location.hash.slice(1) !== viewHashes[next]) window.history.pushState(null, "", `#${viewHashes[next]}`);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      const sessionUser = session?.user ?? null;
      setUser((current) => current?.id === sessionUser?.id ? current : sessionUser);
      setAuthReady(true);
      if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
        setCloudError("");
        // The load starts once `user` is set; returning to the tab is handled below.
        if (!sessionUser) setSyncStatus("signed-out");
      }
      if (event === "SIGNED_OUT" || !sessionUser) {
        setSyncStatus("signed-out");
        setActiveCloudUserId(null);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    function handleMfpImport(event: Event) {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail;
      if (!detail || typeof detail.requestId !== "string") return;
      const respond = (status: string, message?: string) => {
        window.dispatchEvent(new CustomEvent("daymark:mfp-import-result", {
          detail: { requestId: detail.requestId, status, message },
        }));
      };

      if (!supabaseConfigured || !supabase) {
        setMfpImportError("Für die automatische Übernahme muss die Cloud-Synchronisierung eingerichtet sein.");
        respond("not_ready");
        return;
      }
      if (!user) {
        setMfpImportError("Melde dich in Daymark an, bevor du Werte importierst.");
        respond("signed_out");
        return;
      }
      if (getActiveCloudUserId() !== user.id) {
        respond("not_ready");
        return;
      }

      const date = detail.date;
      if (typeof date !== "string" || ![getLocalDateKey(-1), getLocalDateKey(0)].includes(date)) {
        setMfpImportError("Der Import nimmt nur Werte von heute oder gestern an.");
        respond("invalid_date");
        return;
      }
      const metrics = [detail.kcal, detail.carbs, detail.fat, detail.protein];
      if (metrics.some((value) => typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
        setMfpImportError("MyFitnessPal hat keine gültigen Tageswerte geliefert.");
        respond("invalid_values");
        return;
      }

      setMfpImportError("");
      setMfpImportMessage(`Übernehme MyFitnessPal-Werte für ${date} …`);
      saveTrackerValues(date, {
        kcal: String(metrics[0]),
        carbs: String(metrics[1]),
        fat: String(metrics[2]),
        protein: String(metrics[3]),
      });
      void syncCloudDay(date, { fields: ["kcal", "carbs", "fat", "protein"] }).then(() => {
        setMfpImportMessage(`Vier Werte für ${date} wurden in Daymark gespeichert.`);
        respond("ok");
      }).catch(() => {
        setMfpImportError("Die Werte wurden gelesen, aber nicht mit Supabase gespeichert.");
        respond("save_failed");
      });
    }

    window.addEventListener("daymark:mfp-import", handleMfpImport);
    return () => window.removeEventListener("daymark:mfp-import", handleMfpImport);
  }, [user]);

  const loadFailed = useRef(false);

  /** Fetches the latest cloud data. Without `force` a load that has just started is enough. */
  const startCloudLoad = useCallback((force = false) => {
    if (!user) return;
    const load = loadCloud(user.id, force);
    if (!load) return;
    setSyncStatus("syncing");
    setSyncAttempt((attempt) => attempt + 1);
    void load.then((result) => {
      if (result === "superseded") return;
      loadFailed.current = result !== "done";
      setCloudError(result === "done" ? "" : result.error);
      setSyncStatus(result === "done" ? "synced" : "error");
    });
  }, [user]);

  useEffect(() => {
    if (!supabase || !user) {
      setActiveCloudUserId(null);
      return;
    }
    // Active from the start, so changes made while loading are marked and uploaded afterwards.
    setActiveCloudUserId(user.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shows the status of the load that starts here
    startCloudLoad(true);

    // Get changes from other devices when the user comes back to this tab.
    const refresh = () => { if (document.visibilityState === "visible") startCloudLoad(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("pageshow", refresh);
      cancelCloudLoad();
      if (getActiveCloudUserId() === user.id) setActiveCloudUserId(null);
    };
  }, [user, startCloudLoad]);

  useEffect(() => {
    // Send typed values that are still waiting for the debounce before the tab goes away.
    const flushAll = () => { flushDebouncedDaySyncs(); flushGymSyncs(); };
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushAll();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flushAll);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flushAll);
    };
  }, []);

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setAuthBusy(true);
    setAuthError("");
    setAuthMessage("");

    try {
      const result = authMode === "signin"
        ? await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword })
        : await supabase.auth.signUp({
            email: authEmail,
            password: authPassword,
            options: { emailRedirectTo: window.location.origin },
          });

      if (result.error) {
        setAuthError(result.error.message);
      } else if (authMode === "signup" && !result.data.session) {
        setAuthMessage("Konto angelegt. Bitte bestätige zuerst den Link in deiner E-Mail.");
      } else {
        setAuthMessage("Anmeldung erfolgreich. Deine Daten werden synchronisiert …");
      }
    } catch {
      setAuthError("Verbindung fehlgeschlagen. Prüfe deine Internetverbindung und versuche es erneut.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    setAuthError("");
    try {
      if (user && !isCloudHistoryReady()) {
        throw new Error("Abmelden erst möglich, wenn die Cloud-Daten erfolgreich geladen wurden.");
      }
      flushGymSyncs();
      await waitForCloudWrites();
      if (user && hasPendingDayChanges(user.id)) {
        throw new Error("Einige Änderungen sind noch nicht in der Cloud gespeichert. Versuche es mit Verbindung erneut.");
      }
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setActiveCloudUserId(null);
      if (user) clearLocalCloudCopy(user.id);
      clearGymLocal();
      clearFingerLocal();
      clearBoulderLocal();
      mobilityStore.clear();
      cutStore.clear();
      clearFinanceLocal();
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : "Abmelden fehlgeschlagen.");
      setSyncStatus("error");
    }
  }

  function watchCloudWrite(write: Promise<void>) {
    if (!user || getActiveCloudUserId() !== user.id) return;
    // Writes made while loading wait for the load, so keep showing that.
    setSyncStatus((status) => status === "syncing" || status === "checking" ? status : "saving");
    void write
      .then(() => {
        // Saving works again after a failed load: get the current data, too.
        if (loadFailed.current) startCloudLoad(true);
        else setSyncStatus((status) => status === "syncing" ? status : "synced");
      })
      .catch((error: unknown) => {
        setCloudError(error instanceof Error ? error.message : "Cloud-Synchronisierung fehlgeschlagen.");
        setSyncStatus("error");
      });
  }

  const historySnapshot = useSyncExternalStore(subscribeToChanges, getHistorySnapshot, () => emptyHistorySnapshot);
  const history = useMemo(() => JSON.parse(historySnapshot) as HistorySnapshot, [historySnapshot]);
  const gymSnapshot = useSyncExternalStore(subscribeToChanges, getGymSnapshot, () => emptyGymSnapshot);
  const gym = useMemo(() => JSON.parse(gymSnapshot) as GymSnapshot, [gymSnapshot]);
  const fingerSnapshot = useSyncExternalStore(subscribeToChanges, getFingerSnapshot, () => emptyFingerSnapshot);
  const finger = useMemo(() => JSON.parse(fingerSnapshot) as FingerSnapshot, [fingerSnapshot]);
  const climbTab = useSyncExternalStore(subscribeToChanges, readClimbTab, () => "boulder" as const);
  const mobilitySnapshot = useSyncExternalStore(subscribeToChanges, getMobilitySnapshot, () => emptyMobilitySnapshot);
  const mobility = useMemo(() => JSON.parse(mobilitySnapshot) as MobilitySnapshot, [mobilitySnapshot]);
  const boulderSnapshot = useSyncExternalStore(subscribeToChanges, getBoulderSnapshot, () => emptyBoulderSnapshot);
  const boulder = useMemo(() => JSON.parse(boulderSnapshot) as BoulderSnapshot, [boulderSnapshot]);
  const cutSnapshot = useSyncExternalStore(subscribeToChanges, getCutSnapshot, () => emptyCutSnapshot);
  const cut = useMemo(() => JSON.parse(cutSnapshot) as CutSnapshot, [cutSnapshot]);
  const finance = useSyncExternalStore(subscribeToFinance, getFinanceSnapshot, getServerFinanceSnapshot);
  const gymExercises = useMemo(() => [...builtInExercises, ...gym.customExercises], [gym.customExercises]);
  const sports = useMemo(() => sportEntries(gym.workouts, gymExercises, boulder.sessions, finger.sessions, mobility.sessions), [gym.workouts, gymExercises, boulder.sessions, finger.sessions, mobility.sessions]);
  const gymNote = !user || !gym.cloudChecked ? null : !gym.cloudReady ? "005" as const : !gym.v6Ready ? "006" as const : null;
  const activeDayKey = selectedDayKey && todayKey && selectedDayKey <= todayKey ? selectedDayKey : todayKey;
  const calendarSelected = calendarDayKey ?? activeDayKey;
  const monthKey = calendarMonth ?? activeDayKey.slice(0, 7);
  const agendaMonth = view === "calendar" ? monthKey : activeDayKey.slice(0, 7);
  const agendaRange = agendaMonth ? monthGridRange(agendaMonth) : { from: "", to: "" };
  const agenda = useAgenda(history.events, history.feeds, agendaRange.from, agendaRange.to, feedReload);
  const completed = history.habits[activeDayKey] ?? [];
  const trackerValues = history.trackers[activeDayKey] ?? emptyTrackerValues;
  const currentWeekStart = todayKey ? getIsoWeekStart(getIsoWeekValue(todayKey)) ?? "" : "";
  const cloudNote = user && syncStatus !== "checking" && syncStatus !== "syncing" && !history.v4Ready ? MIGRATION_NOTE : undefined;
  const overdueCount = history.todos.filter((item) => isOverdue(item, todayKey)).length;
  const sleepRatingNote = user && history.v4Ready && syncStatus !== "checking" && syncStatus !== "syncing" && !history.sleepRatingReady;
  const ticketNote = user && history.todosCloudReady && !history.ticketsCloudReady
    ? "Die Datenbank-Migration 008 fehlt noch. Status, Priorität, Labels und Tickets ohne Datum bleiben bis dahin nur auf diesem Gerät."
    : undefined;
  const todoStorageLabel = history.todosCloudReady
    ? "Geräteübergreifend synchronisiert"
    : user ? "Lokal gespeichert · Cloud-Setup fehlt" : supabaseConfigured ? "Lokal gespeichert · Anmeldung zum Synchronisieren" : "Lokal auf diesem Gerät gespeichert";
  const dayTodos = history.todos.filter((item) => item.scope === "day" && item.dateKey === activeDayKey);

  /** Latest value before the active day, per metric, as an input hint. */
  const previousValues = useMemo(() => {
    const result: Partial<Record<NumericField, number>> = {};
    const keys = Object.keys(history.trackers).filter((key) => key < activeDayKey).sort().reverse();
    for (const { field } of mainMetrics) {
      for (const key of keys) {
        const raw = history.trackers[key]?.[field] ?? "";
        if (raw.trim() !== "" && Number.isFinite(Number(raw))) { result[field] = Number(raw); break; }
      }
    }
    return result;
  }, [history.trackers, activeDayKey]);

  useEffect(() => {
    let active = true;
    if (!supabase || !user || !activeDayKey) return;
    void supabase.from("sleep_samples").select("start, end_at, stage")
      .eq("user_id", user.id).eq("sleep_date", activeDayKey).order("start", { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { setSleepSamples([]); return; }
        setSleepSamples((data ?? []).map((row) => ({ start: row.start, end: row.end_at, stage: row.stage })) as SleepStageSample[]);
      });
    return () => { active = false; };
  }, [user, activeDayKey, syncAttempt]);

  const changeDay = useCallback((dateKey: string) => {
    flushDebouncedDaySyncs();
    setSelectedDayKey(dateKey);
  }, []);

  // Arrow keys switch days in the day view (not while typing).
  useEffect(() => {
    if (view !== "today" || !todayKey) return;
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.altKey || event.ctrlKey || event.metaKey || target?.closest("input, textarea, select, [contenteditable], dialog[open]")) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const date = parseDateKey(activeDayKey);
      date.setDate(date.getDate() + (event.key === "ArrowLeft" ? -1 : 1));
      const next = getLocalDateKey(Math.round((date.getTime() - parseDateKey(todayKey).getTime()) / 86_400_000));
      if (next <= todayKey) { event.preventDefault(); changeDay(next); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, todayKey, activeDayKey, changeDay]);

  function toggleHabit(habitId: string) {
    if (!activeDayKey) return;
    saveCompleted(activeDayKey, completed.includes(habitId) ? completed.filter((id) => id !== habitId) : [...completed, habitId]);
    watchCloudWrite(syncCloudDay(activeDayKey, { habits: [habitId] }));
  }

  function updateTracker(field: TrackerField, value: string) {
    if (!activeDayKey) return;
    saveTrackerValues(activeDayKey, { [field]: value });
    watchCloudWrite(syncCloudDayDebounced(activeDayKey, { fields: [field] }));
  }

  /** Changes a day's calories and macros by a meal that was added, edited or removed. */
  function addToDay(dateKey: string, change: Nutrients) {
    const stored = getStoredTrackerDays()[dateKey] ?? emptyTrackerValues;
    const fields = nutrientFields.filter((field) => change[field] !== 0);
    if (!fields.length) return;
    saveTrackerValues(dateKey, Object.fromEntries(fields.map((field) => {
      const total = Math.max(0, Math.round((Number(stored[field]) + change[field]) * 10) / 10);
      return [field, total ? String(total) : ""];
    })));
    watchCloudWrite(syncCloudDay(dateKey, { fields: [...fields] }));
  }

  function saveHabits(definitions: HabitDefinition[]) {
    saveHabitDefinitions(definitions);
    watchCloudWrite(syncCloudHabitDefinitions());
  }

  function addEvent(event: CalendarEvent) {
    saveEvents([...getStoredEvents(), event]);
    watchCloudWrite(syncCloudEvent(event));
  }

  function deleteEvent(id: string) {
    saveEvents(getStoredEvents().filter((event) => event.id !== id));
    watchCloudWrite(removeCloudEvent(id));
  }

  function updateFeeds(feeds: CalendarFeed[], removedId?: string) {
    const added = feeds.filter((feed) => !history.feeds.some((existing) => existing.id === feed.id));
    saveFeeds(feeds);
    if (removedId) watchCloudWrite(removeCloudFeed(removedId));
    added.forEach((feed) => watchCloudWrite(syncCloudFeed(feed)));
  }

  /** Creates or updates a ticket. */
  function saveTodo(item: TodoItem) {
    const stored = getStoredTodos();
    const exists = stored.some((current) => current.id === item.id);
    saveTodos(exists ? stored.map((current) => current.id === item.id ? item : current) : [...stored, item]);
    // Saving assigns the ticket number, so sync the stored copy.
    const savedItem = getStoredTodos().find((current) => current.id === item.id);
    if (savedItem) watchCloudWrite(syncCloudTodo(savedItem));
  }

  function toggleTodo(id: string) {
    const item = getStoredTodos().find((current) => current.id === id);
    if (!item) return;
    const status = item.completed ? "todo" : "done";
    saveTodo({ ...item, status, completed: status === "done", updatedAt: new Date().toISOString() });
  }

  function deleteTodo(id: string) {
    saveTodos(getStoredTodos().filter((item) => item.id !== id));
    watchCloudWrite(removeCloudTodo(id));
  }

  function saveGymWorkout(workout: GymWorkout, immediate = false) {
    watchCloudWrite(saveWorkout(workout, { immediate }));
  }

  function removeGymWorkout(id: string) {
    watchCloudWrite(deleteWorkout(id));
  }

  function createGymExercise(exercise: GymExercise) {
    watchCloudWrite(saveCustomExercises([...gym.customExercises, exercise]));
  }

  function saveGymRoutine(routine: GymRoutine) {
    watchCloudWrite(saveRoutine(routine));
  }

  function removeGymRoutine(id: string) {
    watchCloudWrite(deleteRoutine(id));
  }

  function saveGymSplit(split: WorkoutCategory[]) {
    watchCloudWrite(saveSplit(split));
  }

  /** Adds the "Fingertraining" habit if it does not exist yet (or brings it back from the archive). */
  const ensureFingerHabit = useCallback(() => {
    const definitions = getStoredHabitDefinitions();
    const existing = definitions.find((habit) => habit.id === FINGER_HABIT_ID);
    if (existing && !existing.archived) return;
    const next = existing
      ? definitions.map((habit) => habit.id === FINGER_HABIT_ID ? { ...habit, archived: false, updatedAt: new Date().toISOString() } : habit)
      : [...definitions, {
          id: FINGER_HABIT_ID,
          name: "Fingertraining",
          detail: "Wird nach einem Fingerboard-Workout automatisch abgehakt",
          icon: "hand" as const,
          weeklyTarget: 7,
          sortOrder: Math.max(-1, ...definitions.map((habit) => habit.sortOrder)) + 1,
          archived: false,
          startDate: getLocalDateKey(0),
          updatedAt: new Date().toISOString(),
        }];
    saveHabitDefinitions(next);
    void syncCloudHabitDefinitions().catch(() => undefined);
  }, []);

  // Create the habit once the finger tab is opened and the cloud data has loaded.
  const historyLoaded = syncStatus === "synced" || syncStatus === "local";
  useEffect(() => {
    if (view === "finger" && historyLoaded) ensureFingerHabit();
  }, [view, historyLoaded, ensureFingerHabit]);

  // Default categories and rules, once the finance tab is opened and the cloud data has loaded.
  useEffect(() => {
    if (view === "finance" && historyLoaded && (finance.cloudChecked || !user)) void ensureFinanceDefaults().catch(() => undefined);
  }, [view, historyLoaded, finance.cloudChecked, user]);

  /** Ticks a habit for a day unless it is already done. */
  function completeHabit(dateKey: string, habitId: string) {
    const done = getStoredDays()[dateKey] ?? [];
    if (done.includes(habitId)) return;
    saveCompleted(dateKey, [...done, habitId]);
    watchCloudWrite(syncCloudDay(dateKey, { habits: [habitId] }));
  }

  function saveFingerSession(session: FingerSession) {
    watchCloudWrite(saveSession(session));
    if (!session.completed) return;
    ensureFingerHabit();
    completeHabit(session.dateKey, FINGER_HABIT_ID);
  }

  function saveMobilitySession(session: MobilitySession) {
    watchCloudWrite(mobilityStore.save(session));
    if (session.completed) completeHabit(session.dateKey, MOBILITY_HABIT_ID);
  }

  function removeMobilitySession(id: string) {
    watchCloudWrite(mobilityStore.remove(id));
  }

  function removeFingerSession(id: string) {
    watchCloudWrite(deleteSession(id));
  }

  function saveBoulder(session: BoulderSession) {
    watchCloudWrite(saveBoulderSession(session));
  }

  function removeBoulder(id: string) {
    watchCloudWrite(deleteBoulderSession(id));
  }

  function changeClimbTab(next: ClimbTab) {
    writeStorage(CLIMB_TAB_KEY, next);
    notifyChange();
  }

  function retryCloudSync() {
    startCloudLoad(true);
  }

  if (process.env.NODE_ENV === "production" && !supabaseConfigured) {
    return (
      <main className="grid min-h-dvh place-items-center px-5 py-10">
        <div className="max-w-md rounded-3xl border border-line bg-surface p-8 text-center shadow-card">
          <h1 className="text-xl font-semibold text-ink">Cloud-Verbindung fehlt noch</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Die Supabase-URL und der Publishable Key müssen als Umgebungsvariablen eingerichtet werden, bevor das Dashboard online verfügbar ist.</p>
        </div>
      </main>
    );
  }

  if (supabaseConfigured && !authReady) {
    return (
      <main className="grid min-h-dvh place-items-center px-5 py-10">
        <p className="text-sm text-muted">Anmeldung wird geprüft …</p>
      </main>
    );
  }

  if (supabaseConfigured && !user) {
    return (
      <main className="grid min-h-dvh place-items-center px-5 py-10">
        <form onSubmit={handleAuthSubmit} className="w-full max-w-md rounded-3xl border border-line bg-surface p-7 shadow-card sm:p-9">
          <span className="grid size-11 place-items-center rounded-2xl bg-forest text-forest-contrast">
            <Sparkles size={20} />
          </span>
          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-muted">daymark · Cloud</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{authMode === "signin" ? "Willkommen zurück" : "Konto erstellen"}</h1>
          <p className="mt-2 text-sm text-muted">Melde dich an, um deine Tageswerte zwischen PC und Handy zu synchronisieren.</p>

          <label className="mt-6 grid gap-1.5 text-sm font-medium text-ink">
            E-Mail
            <input type="email" autoComplete="email" required value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} className="h-11 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          <label className="mt-4 grid gap-1.5 text-sm font-medium text-ink">
            Passwort
            <input type="password" autoComplete={authMode === "signin" ? "current-password" : "new-password"} minLength={8} required value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} className="h-11 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>

          {authError && <p role="alert" className="mt-4 text-sm text-red-600">{authError}</p>}
          {authMessage && <p role="status" className="mt-4 text-sm text-forest">{authMessage}</p>}

          <button type="submit" disabled={authBusy} className="mt-6 h-11 w-full rounded-xl bg-forest px-4 text-sm font-semibold text-forest-contrast transition-colors hover:bg-forest/90 disabled:opacity-60">
            {authBusy ? "Einen Moment …" : authMode === "signin" ? "Anmelden" : "Konto erstellen"}
          </button>
          <button type="button" onClick={() => { setAuthMode(authMode === "signin" ? "signup" : "signin"); setAuthError(""); setAuthMessage(""); }} className="mt-4 w-full text-sm font-medium text-forest hover:underline">
            {authMode === "signin" ? "Noch kein Konto? Konto erstellen" : "Schon ein Konto? Anmelden"}
          </button>
        </form>
      </main>
    );
  }

  // The local date is only known in the browser.
  if (!todayKey) {
    return <main className="grid min-h-dvh place-items-center"><p className="text-sm text-muted">daymark lädt …</p></main>;
  }

  const syncLabel = syncStatus === "error" ? "Sync-Fehler" : syncStatus === "saving" ? "Speichert …" : syncStatus === "syncing" || syncStatus === "checking" ? "Synchronisiert …" : syncStatus === "local" ? "Nur lokal" : "Synchronisiert";
  const syncPill = (
    <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted">
      <i className={`size-1.5 rounded-full ${syncStatus === "error" ? "bg-red-500" : syncStatus === "saving" || syncStatus === "syncing" || syncStatus === "checking" ? "animate-pulse bg-amber-500" : "bg-forest"}`} />
      {syncLabel}
    </span>
  );
  const runningWorkout = gym.workouts.some((workout) => !workout.finishedAt);
  const sportCalendar = <SportCalendar entries={sports} todayKey={todayKey} />;
  const badges = { tasks: overdueCount, gym: runningWorkout && view !== "gym" ? 1 : 0 };

  return (
    <div className="min-h-dvh lg:pl-60">
      <Sidebar view={view} onChange={changeView} badges={badges} account={user?.email} onSignOut={user ? handleSignOut : undefined} onOpenDesign={() => setDesignOpen(true)} syncPill={syncPill} />

      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-background/85 px-4 py-3 backdrop-blur-lg lg:hidden">
        <Logo />
        <div className="flex items-center gap-2">
          {syncPill}
          <button type="button" onClick={() => setDesignOpen(true)} aria-label="Design" className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><Palette size={16} /></button>
          {user && (
            <button type="button" onClick={handleSignOut} aria-label="Abmelden" className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><LogOut size={16} /></button>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-32 pt-4 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
        {syncStatus === "error" && cloudError && (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
            <span>Cloud-Synchronisierung fehlgeschlagen. Änderungen bleiben vorerst auf diesem Gerät. {cloudError}</span>
            <button type="button" onClick={retryCloudSync} className="shrink-0 rounded-full border border-amber-500/40 px-3 py-1.5 text-xs font-semibold hover:bg-amber-500/10">Erneut versuchen</button>
          </div>
        )}
        {cloudNote && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>{cloudNote} Führe <code className="rounded bg-amber-500/15 px-1">supabase/migrations/004_custom_habits_mood_calendar.sql</code> im Supabase SQL-Editor aus.</span>
          </div>
        )}
        {sleepRatingNote && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>Die Datenbank-Migration 009 fehlt noch. Die Schlafbewertung bleibt bis dahin nur auf diesem Gerät. Führe <code className="rounded bg-amber-500/15 px-1">supabase/migrations/009_sleep_quality.sql</code> im Supabase SQL-Editor aus.</span>
          </div>
        )}

        {view === "today" && (
          <div className="grid gap-4">
            <DayNavigator dayKey={activeDayKey} todayKey={todayKey} onChange={changeDay} progressFor={(key) => dayProgress(history.habitDefinitions, history.habits, key).ratio} />
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <div className="grid gap-4">
                <HabitList habits={history.habitDefinitions} history={history.habits} dayKey={activeDayKey} todayKey={todayKey} onToggle={toggleHabit} onManage={() => setHabitManagerOpen(true)} />
                <Card aria-labelledby="day-agenda-heading">
                  <CardHeader id="day-agenda-heading" title="Termine" icon={<AgendaIcon />} subtitle={agenda.loading ? "Kalender werden geladen …" : undefined}>
                    <button type="button" onClick={() => { setCalendarDayKey(activeDayKey); setCalendarMonth(activeDayKey.slice(0, 7)); changeView("calendar"); }} className="inline-flex items-center gap-0.5 text-xs font-medium text-forest hover:underline">Kalender<ChevronRight size={14} /></button>
                  </CardHeader>
                  <AgendaList items={agenda.byDay[activeDayKey] ?? []} dateKey={activeDayKey} onAdd={addEvent} onDelete={deleteEvent} compact emptyText="Keine Termine an diesem Tag." />
                </Card>
                <button type="button" onClick={() => changeView("tasks")} className="flex items-center gap-3 rounded-3xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-forest/40">
                  <span className="grid size-10 place-items-center rounded-xl bg-surface-2 text-forest"><ListTodo size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">Aufgaben</span>
                    <span className="block truncate text-xs text-muted">
                      {dayTodos.length ? `${dayTodos.filter((todo) => !todo.completed).length} offen, ${dayTodos.filter((todo) => todo.completed).length} erledigt an diesem Tag` : "Keine Aufgaben für diesen Tag"}
                      {overdueCount > 0 && ` · ${overdueCount} überfällig`}
                    </span>
                  </span>
                  <ChevronRight size={18} className="text-muted" />
                </button>
                <button type="button" onClick={() => { changeClimbTab("cut"); changeView("finger"); }} className="flex items-center gap-3 rounded-3xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-forest/40">
                  <span className="grid size-10 place-items-center rounded-xl bg-surface-2 text-forest"><TrendingDown size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">Abnehmen fürs Bouldern</span>
                    <span className="block truncate text-xs text-muted">Tagesziele, Woche und Gewichtsverlauf</span>
                  </span>
                  <ChevronRight size={18} className="text-muted" />
                </button>
              </div>
              <MetricsForm
                values={trackerValues}
                previous={previousValues}
                onChange={updateTracker}
                footer={(
                  <>
                    {user && sleepSamples.length > 0 && <SleepStagesChart samples={sleepSamples} />}
                    {mfpImportMessage && <p role="status" className="mt-3 px-1 text-xs text-forest">{mfpImportMessage}</p>}
                    {mfpImportError && <p role="alert" className="mt-3 px-1 text-xs text-red-600">{mfpImportError}</p>}
                  </>
                )}
              />
            </div>
          </div>
        )}

        {view === "stats" && (
          <StatsView
            habits={history.habitDefinitions}
            history={history.habits}
            trackers={history.trackers}
            todayKey={todayKey}
            onSelectDay={(key) => { changeDay(key); changeView("today"); }}
          />
        )}

        {view === "gym" && (
          <GymView
            workouts={gym.workouts}
            exercises={gymExercises}
            routines={gym.routines}
            split={gym.split}
            boulderSessions={boulder.sessions}
            fingerSessions={finger.sessions}
            todayKey={todayKey}
            migrationNote={gymNote}
            calendar={sportCalendar}
            onSaveWorkout={saveGymWorkout}
            onDeleteWorkout={removeGymWorkout}
            onCreateExercise={createGymExercise}
            onSaveRoutine={saveGymRoutine}
            onDeleteRoutine={removeGymRoutine}
            onSaveSplit={saveGymSplit}
            onOpenProgress={() => changeView("progress")}
          />
        )}

        {view === "progress" && (
          <GymProgressView
            workouts={gym.workouts}
            exercises={gymExercises}
            todayKey={todayKey}
            migrationNote={gymNote}
            onOpenGym={() => changeView("gym")}
          />
        )}

        {view === "finger" && (
          <div className="grid gap-4">
            <SegmentedControl
              label="Klettern"
              value={climbTab}
              options={[["boulder", "Bouldern"], ["finger", "Fingerboard"], ["mobility", "Mobility"], ["cut", "Abnehmen"]] as const}
              onChange={changeClimbTab}
              className="justify-self-start"
            />
            {climbTab === "cut" ? (
              // Without this device's own copy, wait for the cloud: defaults must not replace saved goals.
              user && !cut.cloudChecked && !cut.sessions.length ? (
                <p className="py-10 text-center text-sm text-muted">{syncStatus === "error" ? "Deine Ziele konnten nicht geladen werden." : "Ziele werden geladen …"}</p>
              ) : (
                <CutView
                  entries={cut.sessions}
                  trackers={history.trackers}
                  sports={sports}
                  dayKey={activeDayKey}
                  todayKey={todayKey}
                  migrationNote={Boolean(user && cut.cloudChecked && !cut.cloudReady)}
                  onChangeDay={changeDay}
                  onTracker={updateTracker}
                  onAddToDay={addToDay}
                  onSave={(entry) => watchCloudWrite(cutStore.save(entry))}
                  onDelete={(id) => watchCloudWrite(cutStore.remove(id))}
                  onOpenGym={() => changeView("gym")}
                  onOpenBoulder={() => changeClimbTab("boulder")}
                />
              )
            ) : climbTab === "boulder" ? (
              <BoulderView
                sessions={boulder.sessions}
                todayKey={todayKey}
                migrationNote={Boolean(user && boulder.cloudChecked && !boulder.cloudReady)}
                calendar={sportCalendar}
                onSave={saveBoulder}
                onDelete={removeBoulder}
              />
            ) : climbTab === "mobility" ? (
              <MobilityView
                sessions={mobility.sessions}
                todayKey={todayKey}
                migrationNote={Boolean(user && mobility.cloudChecked && !mobility.cloudReady)}
                calendar={sportCalendar}
                onSave={saveMobilitySession}
                onDelete={removeMobilitySession}
              />
            ) : (
              <FingerView
                sessions={finger.sessions}
                todayKey={todayKey}
                migrationNote={Boolean(user && finger.cloudChecked && !finger.cloudReady)}
                calendar={sportCalendar}
                onSave={saveFingerSession}
                onDelete={removeFingerSession}
              />
            )}
          </div>
        )}

        {view === "calendar" && (
          <CalendarView
            monthKey={monthKey}
            onMonthChange={setCalendarMonth}
            selectedKey={calendarSelected}
            onSelect={(key) => { setCalendarDayKey(key); setCalendarMonth(key.slice(0, 7)); }}
            todayKey={todayKey}
            habits={history.habitDefinitions}
            history={history.habits}
            trackers={history.trackers}
            todos={history.todos}
            onToggleTodo={toggleTodo}
            onAddTodo={saveTodo}
            onOpenTasks={() => changeView("tasks")}
            agenda={agenda.byDay}
            agendaErrors={agenda.errors}
            agendaLoading={agenda.loading}
            feeds={history.feeds}
            onAddEvent={addEvent}
            onDeleteEvent={deleteEvent}
            onSaveFeeds={updateFeeds}
            onReloadFeeds={() => { clearFeedCache(); setFeedReload((value) => value + 1); }}
            onEditDay={(key) => { changeDay(key); changeView("today"); }}
            feedsCloudNote={cloudNote}
          />
        )}

        {view === "finance" && (
          <FinanceView
            finance={finance}
            todayKey={todayKey}
            migrationNote={Boolean(user && finance.cloudChecked && !finance.cloudReady)}
            onWrite={watchCloudWrite}
          />
        )}

        {view === "tasks" && (
          <TasksView
            todos={history.todos}
            todayKey={todayKey}
            currentWeekStart={currentWeekStart}
            storageLabel={todoStorageLabel}
            migrationNote={ticketNote && (
              <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>{ticketNote} Führe <code className="rounded bg-amber-500/15 px-1">supabase/migrations/008_todo_tickets.sql</code> im Supabase SQL-Editor aus.</span>
              </div>
            )}
            onSave={saveTodo}
            onDelete={deleteTodo}
          />
        )}
      </main>

      <BottomNav view={view} onChange={changeView} badges={badges} />

      <HabitManager
        open={habitManagerOpen}
        onClose={() => setHabitManagerOpen(false)}
        habits={history.habitDefinitions}
        todayKey={todayKey}
        onSave={saveHabits}
        cloudNote={cloudNote}
      />
      <ThemeSheet open={designOpen} onClose={() => setDesignOpen(false)} />
    </div>
  );
}

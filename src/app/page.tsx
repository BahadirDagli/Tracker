"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { Check, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { Panel, SectionHeading, StatTile } from "@/components/dashboard/layout";
import { MonthMetricChart, type ChartPoint } from "@/components/dashboard/month-metric-chart";
import { SleepStagesChart, type SleepStageSample } from "@/components/dashboard/sleep-stages-chart";
import { TodoListCard } from "@/components/dashboard/todo-list-card";
import { MacroTrendCard, MetricTrendCard } from "@/components/dashboard/trend-cards";
import { Button } from "@/components/ui/button";
import {
  clearLocalCloudCopy,
  emptyHistorySnapshot,
  getActiveCloudUserId,
  getHistorySnapshot,
  loadAndMigrateCloudHistory,
  removeCloudTodo,
  setActiveCloudUserId,
  flushDebouncedDaySyncs,
  syncCloudDay,
  syncCloudDayDebounced,
  syncCloudTodo,
  waitForCloudWrites,
  type HistorySnapshot,
} from "@/lib/cloud-sync";
import {
  formatNumber,
  formatters,
  getDateKey,
  getDateKeysEndingAt,
  getIsoWeekStart,
  getIsoWeekValue,
  getLocalDateKey,
  getMonthKey,
  parseDateKey,
} from "@/lib/dates";
import {
  emptyWeekSnapshot,
  getStoredTodos,
  getWeekSnapshot,
  saveCompleted,
  saveTodos,
  saveTrackerValues,
  subscribeToChanges,
  type TodoItem,
  type WeekDay,
} from "@/lib/local-store";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { emptyTrackerValues, habits, macroMetrics, mainMetrics, type TrackerField } from "@/lib/tracker-config";

type GraphRange = "week" | "month" | "quarter";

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
  const [calendarMonth, setCalendarMonth] = useState("");
  const [graphRange, setGraphRange] = useState<GraphRange>("month");
  const [sleepSamples, setSleepSamples] = useState<SleepStageSample[]>([]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setCalendarMonth(getMonthKey(new Date())));
    return () => window.cancelAnimationFrame(frame);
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
        setSyncStatus(sessionUser ? "syncing" : "signed-out");
        if (sessionUser) setSyncAttempt((attempt) => attempt + 1);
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
      void syncCloudDay(date).then(() => {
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

  useEffect(() => {
    if (!supabase || !user) {
      setActiveCloudUserId(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15_000);

    loadAndMigrateCloudHistory(user.id, controller.signal)
      .then(() => {
        if (cancelled) return;
        setActiveCloudUserId(user.id);
        setCloudError("");
        setSyncStatus("synced");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setActiveCloudUserId(null);
        setCloudError(
          controller.signal.aborted
            ? "Die Anfrage hat zu lange gedauert. Prüfe deine Verbindung und versuche es erneut."
            : error instanceof Error ? error.message : "Cloud-Synchronisierung fehlgeschlagen.",
        );
        setSyncStatus("error");
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
      if (getActiveCloudUserId() === user.id) setActiveCloudUserId(null);
    };
  }, [user, syncAttempt]);

  useEffect(() => {
    // Send typed values that are still waiting for the debounce before the tab goes away.
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushDebouncedDaySyncs();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flushDebouncedDaySyncs);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flushDebouncedDaySyncs);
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
      if (user && getActiveCloudUserId() !== user.id) {
        throw new Error("Abmelden erst möglich, wenn die Cloud-Daten erfolgreich geladen wurden.");
      }
      await waitForCloudWrites();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setActiveCloudUserId(null);
      clearLocalCloudCopy();
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : "Abmelden fehlgeschlagen.");
      setSyncStatus("error");
    }
  }

  function watchCloudWrite(write: Promise<void>) {
    if (!user || getActiveCloudUserId() !== user.id) return;
    setSyncStatus("saving");
    void write
      .then(() => setSyncStatus("synced"))
      .catch((error: unknown) => {
        setCloudError(error instanceof Error ? error.message : "Cloud-Synchronisierung fehlgeschlagen.");
        setSyncStatus("error");
      });
  }

  const weekSnapshot = useSyncExternalStore(
    subscribeToChanges,
    getWeekSnapshot,
    () => emptyWeekSnapshot,
  );
  const week = JSON.parse(weekSnapshot) as WeekDay[];
  const todayKey = week.find((day) => day.isToday)?.key ?? "";
  const activeDayKey = selectedDayKey ?? todayKey;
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
  const historySnapshot = useSyncExternalStore(
    subscribeToChanges,
    getHistorySnapshot,
    () => emptyHistorySnapshot,
  );
  const history = JSON.parse(historySnapshot) as HistorySnapshot;
  const selectedDate = parseDateKey(activeDayKey || "2000-01-01");
  const activeDayLabel = activeDayKey !== "" && activeDayKey === todayKey
    ? "Heute"
    : activeDayKey
      ? formatters.weekdayDayMonth.format(selectedDate)
      : "Heute";
  const completed = history.habits[activeDayKey] ?? [];
  const doneCount = completed.length;
  const trackerValues = history.trackers[activeDayKey] ?? emptyTrackerValues;
  const calendarDate = parseDateKey(`${calendarMonth || "2000-01"}-01`);
  const calendarYear = calendarDate.getFullYear();
  const calendarMonthIndex = calendarDate.getMonth();
  const calendarDayCount = new Date(calendarYear, calendarMonthIndex + 1, 0).getDate();
  const calendarStartOffset = (new Date(calendarYear, calendarMonthIndex, 1).getDay() + 6) % 7;
  const calendarTitle = calendarMonth
    ? formatters.monthYear.format(calendarDate)
    : "";
  const weekCompletedHabitCount = week.reduce((sum, day) => sum + (history.habits[day.key]?.length ?? 0), 0);
  const weekPossibleHabitCount = week.length * habits.length;
  const weekHabitCompletionRate = weekPossibleHabitCount
    ? Math.round((weekCompletedHabitCount / weekPossibleHabitCount) * 100)
    : null;
  const metricValuesForWeek = (field: TrackerField) => week
    .map((day) => day.values[field] ?? "")
    .filter((value) => value.trim() !== "")
    .map(Number)
    .filter(Number.isFinite);
  const weekMetricAverage = (field: TrackerField) => {
    const values = metricValuesForWeek(field);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  const weekWeightValues = metricValuesForWeek("weight");
  const weekWeightChange = weekWeightValues.length > 1
    ? weekWeightValues[weekWeightValues.length - 1] - weekWeightValues[0]
    : null;
  const weekRangeLabel = week.length
    ? `${formatters.dayMonthShort.format(parseDateKey(week[0].key))} – ${formatters.dayMonthYearShort.format(parseDateKey(week[week.length - 1].key))}`
    : "Letzte 7 Tage";
  const currentWeekStart = todayKey ? getIsoWeekStart(getIsoWeekValue(todayKey)) ?? "" : "";
  const graphRangeDays: Record<GraphRange, number> = { week: 7, month: 30, quarter: 90 };
  const graphRangeLabels: Record<GraphRange, string> = { week: "Letzte 7 Tage", month: "Letzte 30 Tage", quarter: "Letzte 90 Tage" };
  const graphEndDate = parseDateKey(activeDayKey || todayKey || `${calendarMonth || "2000-01"}-01`);
  const graphDateKeys = getDateKeysEndingAt(graphEndDate, graphRangeDays[graphRange]);
  const graphMetricPoints = (field: TrackerField): ChartPoint[] => graphDateKeys.map((key, index) => {
    const date = parseDateKey(key);
    const rawValue = history.trackers[key]?.[field] ?? "";
    const value = rawValue.trim() === "" ? null : Number(rawValue);
    const label = graphRange === "week"
      ? formatters.weekdayDay.format(date)
      : graphRange === "month"
        ? formatters.dayMonthShort.format(date)
        : formatters.dayMonthNumeric.format(date);
    return { key, day: index + 1, label, value: value !== null && Number.isFinite(value) ? value : null };
  });

  function selectDay(dateKey: string) {
    setSelectedDayKey(dateKey);
    setCalendarMonth(dateKey.slice(0, 7));
  }

  function changeCalendarMonth(offset: number) {
    const nextMonth = new Date(calendarYear, calendarMonthIndex + offset, 1);
    const currentSelection = selectedDayKey ? Number(selectedDayKey.slice(8, 10)) : new Date().getDate();
    const nextDay = Math.min(currentSelection, new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate());
    setCalendarMonth(getMonthKey(nextMonth));
    setSelectedDayKey(getDateKey(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), nextDay)));
  }

  function toggleHabit(name: string) {
    if (!activeDayKey) return;
    saveCompleted(
      activeDayKey,
      completed.includes(name)
        ? completed.filter((habit) => habit !== name)
        : [...completed, name],
    );
    watchCloudWrite(syncCloudDay(activeDayKey));
  }

  function updateTracker(field: TrackerField, value: string) {
    if (!activeDayKey) return;
    saveTrackerValues(activeDayKey, { [field]: value });
    watchCloudWrite(syncCloudDayDebounced(activeDayKey));
  }

  function addTodo(item: TodoItem) {
    saveTodos([...getStoredTodos(), item]);
    watchCloudWrite(syncCloudTodo(item));
  }

  function toggleTodo(id: string) {
    const updatedTodos = getStoredTodos().map((item) => item.id === id ? { ...item, completed: !item.completed } : item);
    saveTodos(updatedTodos);
    const updatedItem = updatedTodos.find((item) => item.id === id);
    if (updatedItem) watchCloudWrite(syncCloudTodo(updatedItem));
  }

  function deleteTodo(id: string) {
    saveTodos(getStoredTodos().filter((item) => item.id !== id));
    watchCloudWrite(removeCloudTodo(id));
  }

  function rescheduleTodo(item: TodoItem) {
    const updatedItem = item.scope === "day"
      ? { ...item, dateKey: todayKey }
      : { ...item, weekStart: currentWeekStart };
    saveTodos(getStoredTodos().map((current) => current.id === item.id ? updatedItem : current));
    watchCloudWrite(syncCloudTodo(updatedItem));
  }

  function retryCloudSync() {
    if (!user) return;
    setCloudError("");
    setSyncStatus("syncing");
    setSyncAttempt((attempt) => attempt + 1);
  }

  if (process.env.NODE_ENV === "production" && !supabaseConfigured) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-10">
        <div className="max-w-md rounded-[2rem] border border-line bg-white p-8 text-center shadow-card">
          <h1 className="text-xl font-semibold text-ink">Cloud-Verbindung fehlt noch</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Die Supabase-URL und der Publishable Key müssen als Umgebungsvariablen eingerichtet werden, bevor das Dashboard online verfügbar ist.</p>
        </div>
      </main>
    );
  }

  if (supabaseConfigured && !authReady) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-10">
        <p className="text-sm text-muted">Anmeldung wird geprüft …</p>
      </main>
    );
  }

  if (supabaseConfigured && !user) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-10">
        <form onSubmit={handleAuthSubmit} className="w-full max-w-md rounded-[2rem] border border-line bg-white p-7 shadow-card sm:p-9">
          <span className="grid size-11 place-items-center rounded-2xl bg-forest text-white">
            <Sparkles size={20} />
          </span>
          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-muted">daymark · Cloud</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{authMode === "signin" ? "Willkommen zurück" : "Konto erstellen"}</h1>
          <p className="mt-2 text-sm text-muted">Melde dich an, um deine Tageswerte zwischen PC und Handy zu synchronisieren.</p>

          <label className="mt-6 grid gap-1.5 text-sm font-medium text-ink">
            E-Mail
            <input type="email" autoComplete="email" required value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} className="h-11 rounded-xl border border-line px-3 outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          <label className="mt-4 grid gap-1.5 text-sm font-medium text-ink">
            Passwort
            <input type="password" autoComplete={authMode === "signin" ? "current-password" : "new-password"} minLength={8} required value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} className="h-11 rounded-xl border border-line px-3 outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>

          {authError && <p role="alert" className="mt-4 text-sm text-red-700">{authError}</p>}
          {authMessage && <p role="status" className="mt-4 text-sm text-forest">{authMessage}</p>}

          <button type="submit" disabled={authBusy} className="mt-6 h-11 w-full rounded-xl bg-forest px-4 text-sm font-semibold text-white transition-colors hover:bg-forest/90 disabled:opacity-60">
            {authBusy ? "Einen Moment …" : authMode === "signin" ? "Anmelden" : "Konto erstellen"}
          </button>
          <button type="button" onClick={() => { setAuthMode(authMode === "signin" ? "signup" : "signin"); setAuthError(""); setAuthMessage(""); }} className="mt-4 w-full text-sm font-medium text-forest hover:underline">
            {authMode === "signin" ? "Noch kein Konto? Konto erstellen" : "Schon ein Konto? Anmelden"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-5 py-8 sm:px-8 sm:py-12">
      <div className="mx-auto w-full max-w-5xl">
        <header className="mb-10 flex items-center justify-between sm:mb-14">
          <a href="#heute" className="flex items-center gap-3" aria-label="Daymark Startseite">
            <span className="grid size-10 place-items-center rounded-2xl bg-forest text-white shadow-sm">
              <Sparkles size={19} strokeWidth={1.8} />
            </span>
            <span className="text-lg font-semibold tracking-tight text-ink">daymark</span>
          </a>
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <span className="hidden max-w-40 truncate text-xs text-muted sm:block">{user.email}</span>
                <span className="rounded-full border border-line bg-white/70 px-3 py-2 text-[10px] font-medium text-forest sm:px-4 sm:text-xs">{syncStatus === "error" ? "Sync-Fehler" : syncStatus === "saving" ? "Speichert …" : syncStatus === "syncing" || syncStatus === "checking" ? "Synchronisiert …" : "Synchronisiert"}</span>
                <button type="button" onClick={handleSignOut} className="rounded-full border border-line bg-white/70 px-3 py-2 text-[10px] font-medium text-muted hover:text-ink sm:text-xs">Abmelden</button>
              </>
            ) : (
              <span className="rounded-full border border-line bg-white/70 px-3.5 py-2 text-xs font-medium capitalize text-muted shadow-sm sm:px-4 sm:text-sm">Heute</span>
            )}
          </div>
        </header>

        {syncStatus === "syncing" && (
          <div role="status" className="mb-6 rounded-2xl border border-line bg-white/70 px-4 py-3 text-sm text-muted">
            Deine Daten werden im Hintergrund synchronisiert. Du kannst das Dashboard schon verwenden.
          </div>
        )}

        {syncStatus === "error" && cloudError && (
          <div role="alert" className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Cloud-Synchronisierung fehlgeschlagen. Änderungen bleiben vorerst auf diesem Gerät. {cloudError}</span>
              <button type="button" onClick={retryCloudSync} className="shrink-0 rounded-full border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100">
                Erneut versuchen
              </button>
            </div>
          </div>
        )}

        <section aria-labelledby="weekly-overview-heading" className="mb-6 sm:mb-8">
          <SectionHeading id="weekly-overview-heading" eyebrow="Dein Fortschritt" title={<>Wochenübersicht <span className="font-medium capitalize text-muted">{weekRangeLabel}</span></>} className="mb-3 items-end gap-3">
            <span className="hidden text-xs text-muted sm:block">Werte aus deinen gespeicherten Einträgen</span>
          </SectionHeading>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <StatTile
              label="Habit-Konstanz"
              value={weekHabitCompletionRate === null ? "—" : `${weekHabitCompletionRate}%`}
              caption={week.length ? `${weekCompletedHabitCount} von ${weekPossibleHabitCount} möglichen Häkchen` : "Noch keine Einträge"}
              highlight
            />
            <StatTile
              label="Gewicht zuletzt"
              value={formatNumber(weekWeightValues.at(-1) ?? null)}
              unit="kg"
              caption={weekWeightChange === null ? "Zu wenig Wochenwerte für Vergleich" : `${weekWeightChange > 0 ? "+" : ""}${formatNumber(weekWeightChange)} kg diese Woche`}
            />
            <StatTile label="Schlaf im Schnitt" value={formatNumber(weekMetricAverage("sleep"))} unit="Std." caption="Durchschnitt der letzten 7 Tage" />
            <StatTile label="Kalorien im Schnitt" value={formatNumber(weekMetricAverage("kcal"), 0)} unit="kcal" caption="Durchschnitt der letzten 7 Tage" />
          </div>

          <div className="mt-3">
            <TodoListCard
              todos={history.todos}
              selectedDayKey={activeDayKey}
              onSelectDay={selectDay}
              onAdd={addTodo}
              onToggle={toggleTodo}
              onDelete={deleteTodo}
              onReschedule={rescheduleTodo}
              cloudReady={history.todosCloudReady}
              cloudConfigured={supabaseConfigured}
              signedIn={Boolean(user)}
              todayKey={todayKey}
              currentWeekStart={currentWeekStart}
            />
          </div>
        </section>

        <section id="heute" className="space-y-6">
          <Panel aria-labelledby="tracker-heading" className="p-5 sm:p-7">
            <SectionHeading id="tracker-heading" eyebrow={activeDayLabel} title="Tages-Tracker" as="h1" large className="mb-5 items-end">
              <span className="pb-1 text-xs text-muted">Speichert automatisch</span>
            </SectionHeading>

            <div className="grid grid-cols-2 gap-3">
              {mainMetrics.map(({ field, label, input }) => (
                <label key={field} className="grid gap-1.5 rounded-2xl border border-line bg-white p-3">
                  <span className="text-xs font-medium text-muted">{label} <span className="text-[10px]">{input.hint}</span></span>
                  <input type="number" min="0" max={"max" in input ? input.max : undefined} step={input.step} inputMode={input.inputMode} value={trackerValues[field]} onChange={(event) => updateTracker(field, event.target.value)} placeholder="—" aria-label={input.ariaLabel} className="h-9 w-full bg-transparent text-lg font-semibold text-ink outline-none placeholder:text-[#c4c8c0]" />
                </label>
              ))}
              <div className="col-span-2 rounded-2xl border border-line bg-white p-3">
                <p className="mb-2 text-xs font-medium text-muted">Makros <span className="text-[10px]">g</span></p>
                <div className="grid grid-cols-3 gap-2">
                  {macroMetrics.map(({ field, label }) => (
                    <label key={field} className="min-w-0">
                        <span className="mb-1 block truncate text-[10px] text-muted sm:text-xs">{label}</span>
                        <input type="number" min="0" step="1" inputMode="numeric" value={trackerValues[field]} onChange={(event) => updateTracker(field, event.target.value)} placeholder="—" aria-label={`${label} in Gramm`} className="h-9 w-full min-w-0 rounded-lg bg-mist px-2 text-sm font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest sm:px-3" />
                    </label>
                  ))}
                </div>
              </div>
            </div>
            {user && sleepSamples.length > 0 && <SleepStagesChart samples={sleepSamples} />}
            {mfpImportMessage && <p role="status" className="mt-3 px-1 text-xs text-forest">{mfpImportMessage}</p>}
            {mfpImportError && <p role="alert" className="mt-3 px-1 text-xs text-red-700">{mfpImportError}</p>}
          </Panel>

          <Panel aria-labelledby="habits-heading" className="p-5 sm:p-7">
            <SectionHeading id="habits-heading" eyebrow={activeDayLabel} title="Deine Habits" large className="mb-5 items-end">
              <span className="pb-1 text-sm font-medium text-muted">{doneCount === habits.length ? "Alles geschafft" : `${habits.length - doneCount} offen`}</span>
            </SectionHeading>

            <ul className="space-y-2.5">
              {habits.map(({ name, detail, Icon }) => {
                const isDone = completed.includes(name);
                return (
                  <li key={name}>
                    <div className={`flex items-center gap-3 rounded-2xl border p-3 transition-all sm:gap-4 sm:p-3.5 ${isDone ? "border-sage bg-sage/40" : "border-line bg-white hover:border-[#d5d9cf]"}`}>
                      <span className={`grid size-11 shrink-0 place-items-center rounded-xl transition-colors ${isDone ? "bg-forest text-white" : "bg-mist text-forest"}`}>
                        <Icon size={20} strokeWidth={1.8} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`font-semibold ${isDone ? "text-forest" : "text-ink"}`}>{name}</p>
                        <p className="mt-0.5 truncate text-xs text-muted sm:text-sm">{detail}</p>
                      </div>
                      <Button
                        variant={isDone ? "done" : "outline"}
                        size="icon"
                        aria-label={`${name} ${isDone ? "als offen markieren" : "als erledigt markieren"}`}
                        aria-pressed={isDone}
                        onClick={() => toggleHabit(name)}
                      >
                        {isDone ? <Check size={18} strokeWidth={2.5} /> : <span className="size-2 rounded-full bg-current opacity-35" />}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-5 px-1 text-center text-xs text-muted">Ein Tippen genügt, um deinen Fortschritt festzuhalten.</p>
          </Panel>
        </section>

        <Panel aria-labelledby="charts-heading" className="mt-6 p-4 sm:mt-8 sm:p-7">
          <SectionHeading id="charts-heading" eyebrow="Auswertung" title={<>Verlauf bis {activeDayLabel.toLowerCase()}</>} className="mb-4 flex-wrap items-center gap-2">
            <div role="group" aria-label="Zeitraum für Diagramme" className="inline-flex rounded-full border border-line bg-white p-1">
              {([ ["week", "1 Woche"], ["month", "1 Monat"], ["quarter", "3 Monate"] ] as const).map(([range, label]) => (
                <button key={range} type="button" aria-pressed={graphRange === range} onClick={() => setGraphRange(range)} className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${graphRange === range ? "bg-forest text-white" : "text-muted hover:bg-mist hover:text-ink"}`}>{label}</button>
              ))}
            </div>
          </SectionHeading>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {mainMetrics.map(({ field, label, unit, chartColor }) => (
              <MonthMetricChart key={field} title={label} unit={unit} points={graphMetricPoints(field)} color={chartColor} rangeLabel={graphRangeLabels[graphRange]} />
            ))}
          </div>
        </Panel>

        <Panel aria-labelledby="calendar-heading" className="mt-6 p-4 sm:mt-8 sm:p-7">
          <SectionHeading id="calendar-heading" eyebrow="Tage auswählen und bearbeiten" title="Kalender" className="mb-5 items-center gap-3">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => changeCalendarMonth(-1)} disabled={!calendarMonth} aria-label="Vorheriger Monat" className="grid size-9 place-items-center rounded-full border border-line bg-white text-ink transition-colors hover:bg-mist disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
                <ChevronLeft size={18} />
              </button>
              <span aria-live="polite" className="min-w-28 text-center text-sm font-semibold capitalize text-ink sm:min-w-36 sm:text-base">{calendarTitle || "Lädt …"}</span>
              <button type="button" onClick={() => changeCalendarMonth(1)} disabled={!calendarMonth} aria-label="Nächster Monat" className="grid size-9 place-items-center rounded-full border border-line bg-white text-ink transition-colors hover:bg-mist disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
                <ChevronRight size={18} />
              </button>
            </div>
          </SectionHeading>

          <div className="grid grid-cols-7 gap-1 sm:gap-2" aria-label={`Kalender ${calendarTitle}`}>
            {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((weekday) => (
              <span key={weekday} className="pb-2 text-center text-[10px] font-semibold uppercase tracking-wide text-muted sm:text-xs">{weekday}</span>
            ))}
            {calendarMonth && Array.from({ length: calendarStartOffset }, (_, index) => (
              <span key={`blank-${calendarMonth}-${index}`} aria-hidden="true" />
            ))}
            {calendarMonth && Array.from({ length: calendarDayCount }, (_, index) => {
              const date = new Date(calendarYear, calendarMonthIndex, index + 1);
              const dateKey = getDateKey(date);
              const dayHabits = history.habits[dateKey] ?? [];
              const isSelected = activeDayKey === dateKey;
              const isToday = dateKey === todayKey;
              return (
                <button
                  key={dateKey}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${index + 1}. ${calendarTitle}: ${dayHabits.length} von ${habits.length} Habits erledigt`}
                  onClick={() => selectDay(dateKey)}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-xl border px-1 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest sm:min-h-16 ${isSelected ? "border-forest bg-forest text-white" : isToday ? "border-sage bg-sage/60 text-forest" : "border-transparent bg-white/50 text-ink hover:border-line hover:bg-white"}`}
                >
                  <span className="text-xs font-semibold sm:text-sm">{index + 1}</span>
                  <span className={`mt-0.5 text-[8px] tabular-nums sm:text-[10px] ${isSelected ? "text-white/80" : "text-muted"}`}>{dayHabits.length ? `${dayHabits.length}/${habits.length}` : " "}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-center text-[10px] text-muted sm:text-xs">Erledigte Habits pro Tag · Ein Datum antippen, um es oben zu bearbeiten.</p>
        </Panel>

        <Panel aria-labelledby="week-heading" className="mt-6 p-4 sm:mt-8 sm:p-7">
          <SectionHeading id="week-heading" eyebrow="Letzte sieben Tage" title="Dein Wochenüberblick" className="mb-5 items-end">
            <span className="pb-1 text-right text-[10px] text-muted sm:text-xs">Tag wählen zum Bearbeiten</span>
          </SectionHeading>

          {week.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted">Wochenübersicht wird geladen …</p>
          ) : (
            <div className="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] gap-x-1 gap-y-3 sm:gap-x-2 sm:gap-y-4" aria-label="Erledigte Habits der letzten sieben Tage">
              <span aria-hidden="true" />
              {week.map((day) => (
                <button
                  key={day.key}
                  type="button"
                  aria-pressed={activeDayKey === day.key}
                  aria-label={`${day.weekday}, ${day.dayNumber}. ${day.isToday ? "Heute" : "Tag auswählen"}`}
                  onClick={() => selectDay(day.key)}
                  className={`flex flex-col items-center gap-1 rounded-xl px-1 py-1 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest sm:text-xs ${activeDayKey === day.key ? "font-semibold text-forest" : "text-muted hover:text-forest"}`}
                >
                  <span>{day.weekday}</span>
                  <span className={`grid size-6 place-items-center rounded-full ${activeDayKey === day.key ? "bg-forest text-white" : day.isToday ? "bg-sage text-forest" : ""}`}>{day.dayNumber}</span>
                </button>
              ))}

              {habits.map(({ name }) => (
                <div key={name} className="contents">
                  <span className="flex items-center text-[10px] font-medium text-muted sm:text-xs">{name}</span>
                  {week.map((day) => {
                    const isDone = day.completed.includes(name);
                    return (
                      <span key={`${day.key}-${name}`} className="flex items-center justify-center">
                        <span
                          aria-label={`${name}: ${isDone ? "erledigt" : "offen"} am ${day.dayNumber}.`}
                          className={`size-2.5 rounded-full sm:size-3 ${isDone ? "bg-forest" : "bg-[#e7e9e1]"}`}
                          title={`${name} · ${day.weekday}, ${day.dayNumber}. · ${isDone ? "erledigt" : "offen"}`}
                        />
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel aria-labelledby="tracker-history-heading" className="mt-6 p-4 sm:mt-8 sm:p-7">
          <SectionHeading id="tracker-history-heading" eyebrow="Letzte sieben Tage" title="Verlauf deiner Tageswerte" className="mb-5 items-end">
            <span className="pb-1 text-[10px] text-muted sm:text-xs">Leer = kein Eintrag</span>
          </SectionHeading>

          {week.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted">Tageswerte werden geladen …</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 sm:gap-4">
              {mainMetrics.map(({ field, label, unit }) => (
                <MetricTrendCard key={field} field={field} label={label} unit={unit} week={week} />
              ))}
              <MacroTrendCard week={week} />
            </div>
          )}
        </Panel>

        <footer className="mt-8 text-center text-xs text-muted">Ein Tag nach dem anderen.</footer>
      </div>
    </main>
  );
}

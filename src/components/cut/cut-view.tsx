"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, CalendarCheck, Check, ChevronLeft, ChevronRight, Dumbbell, HeartPulse, LineChart, Mountain, Scale, Settings2, TrendingDown, Trophy, Utensils } from "lucide-react";
import { EnergyCard, GoalsSheet, primaryButton, secondaryButton } from "@/components/cut/cut-forms";
import { MealsCard } from "@/components/cut/meals-card";
import { WeightTrendChart } from "@/components/cut/weight-trend-chart";
import { DayNavigator, relativeDayLabel } from "@/components/today/day-navigator";
import { Card, CardHeader, SegmentedControl, StatTile } from "@/components/ui/card";
import {
  addDays,
  averageOver,
  checkinAverage,
  checkinWeek,
  dayValue,
  daysBetween,
  defaultCutSettings,
  energyNeeds,
  fatigueWeek,
  groupEntries,
  holdStart,
  isBadWeek,
  kcalReview,
  phaseOn,
  plannedWeight,
  targetsFor,
  weeklyLoss,
  weekStartOf,
  withKcal,
  COMP_DAYS,
  EVENT_NAME,
  EVENT_WINDOW,
  LOSS_RANGE,
  MAX_DEFICIT,
  MIN_WEIGH_INS,
  PAUSE_DAYS,
  PROTEIN_RANGE,
  REVIEW_DAYS,
  type CheckinEntry,
  type CheckinValues,
  type CutEntry,
  type CutPhase,
  type CutSettings,
  type DayTargets,
  type KcalReview,
  type Nutrients,
  type ReviewData,
  type Trackers,
} from "@/lib/cut";
import { formatIsoWeek, formatNumber, formatters, getWeekdayAbbreviation, parseDateKey } from "@/lib/dates";
import type { SportEntry } from "@/lib/sport";
import { emptyTrackerValues, type TrackerField } from "@/lib/tracker-config";
import { cn } from "@/lib/utils";

const phaseLabels: Record<CutPhase, string> = { deficit: "Abnehmen", comp: "Comp-Woche", pause: "Defizit-Pause", hold: "Gewicht halten" };
const shortDate = (key: string) => formatters.dayMonthShort.format(parseDateKey(key));
const signed = (value: number, digits = 1) => `${value > 0 ? "+" : ""}${formatNumber(value, digits)}`;

type TrainingKind = "strength" | "boulder";
type TrainingOn = (dateKey: string, kind: TrainingKind) => { done: boolean; logged: SportEntry[] };

export function CutView({
  entries,
  trackers,
  sports,
  dayKey,
  todayKey,
  migrationNote,
  onChangeDay,
  onTracker,
  onAddToDay,
  onSave,
  onDelete,
  onOpenGym,
  onOpenBoulder,
}: {
  entries: CutEntry[];
  trackers: Trackers;
  sports: SportEntry[];
  dayKey: string;
  todayKey: string;
  migrationNote: boolean;
  onChangeDay: (dateKey: string) => void;
  onTracker: (field: TrackerField, value: string) => void;
  /** Adds to the saved day total; negative values subtract. */
  onAddToDay: (dateKey: string, change: Nutrients) => void;
  onSave: (entry: CutEntry) => void;
  onDelete: (id: string) => void;
  onOpenGym: () => void;
  onOpenBoulder: () => void;
}) {
  const [goalsOpen, setGoalsOpen] = useState(false);
  const { settingsEntry, checkins, training, reviews, pauses } = groupEntries(entries);
  const settings = settingsEntry?.data ?? defaultCutSettings;

  const trend = weeklyLoss(trackers, todayKey);
  const weight = trend.current.value ?? settings.startWeight;
  const needs = energyNeeds(settings, weight);
  const maintenance = needs?.maintenance ?? settings.maintainKcal;
  const holdSince = holdStart(settings, trackers, todayKey);
  const phase = phaseOn(settings, pauses, holdSince, todayKey);
  const dayPhase = phaseOn(settings, pauses, holdSince, dayKey);
  const targets = targetsFor(settings, dayPhase);
  const review = kcalReview({ settings, trackers, reviews, pauses, phase, maintenance, todayKey });
  const tiredWeek = phase === "deficit" ? fatigueWeek(checkins, reviews, todayKey) : null;
  const askWeek = checkinWeek(settings, todayKey);

  const trainingOn: TrainingOn = (dateKey, kind) => {
    const logged = sports.filter((entry) => entry.dateKey === dateKey && entry.kind === (kind === "strength" ? "gym" : "boulder"));
    return { logged, done: logged.length > 0 || Boolean(training.get(dateKey)?.data[kind]) };
  };

  function saveSettings(next: CutSettings) {
    onSave({ id: settingsEntry?.id ?? crypto.randomUUID(), dateKey: next.startDate, updatedAt: "", kind: "settings", data: next });
  }

  function saveReview(dateKey: string, data: ReviewData) {
    onSave({ id: crypto.randomUUID(), dateKey, updatedAt: "", kind: "review", data });
  }

  function answerKcal(accepted: boolean) {
    if (review.status !== "ready") return;
    if (accepted && review.to !== review.from) saveSettings(withKcal(settings, review.to));
    saveReview(todayKey, { type: "kcal", accepted, rate: review.loss, from: review.from, to: accepted ? review.to : review.from });
  }

  function answerFatigue(accepted: boolean) {
    if (!tiredWeek) return;
    if (accepted) onSave({ id: crypto.randomUUID(), dateKey: todayKey, updatedAt: "", kind: "pause", data: { until: addDays(todayKey, PAUSE_DAYS - 1) } });
    saveReview(tiredWeek, { type: "fatigue", accepted, rate: null, from: settings.kcal, to: accepted ? settings.maintainKcal : settings.kcal });
  }

  function endPause() {
    const running = pauses.find((pause) => todayKey >= pause.dateKey && todayKey <= pause.data.until);
    if (!running) return;
    if (running.dateKey === todayKey) onDelete(running.id);
    else onSave({ ...running, data: { until: addDays(todayKey, -1) } });
  }

  function toggleTraining(kind: TrainingKind) {
    const current = training.get(dayKey);
    const data = { strength: false, boulder: false, ...current?.data };
    onSave({ id: current?.id ?? crypto.randomUUID(), dateKey: dayKey, updatedAt: "", kind: "training", data: { ...data, [kind]: !data[kind] } });
  }

  const planToday = plannedWeight(settings, todayKey);
  const toGoal = weight - settings.targetMax;
  const daysToComp = settings.compDate ? daysBetween(todayKey, settings.compDate) : null;
  const energyCard = <EnergyCard settings={settings} weight={Math.round(weight * 10) / 10} inDeficit={phase === "deficit" && !tiredWeek} beforeFirstReview={todayKey < addDays(settings.startDate, REVIEW_DAYS)} onSave={saveSettings} />;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Abnehmen fürs Bouldern</h1>
          <p className="text-sm text-muted">{formatNumber(settings.targetMin)} bis {formatNumber(settings.targetMax)} kg bis {formatters.dayMonthYearShort.format(parseDateKey(settings.goalDate))}, Kraft und Muskeln halten</p>
        </div>
        <button type="button" onClick={() => setGoalsOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-2"><Settings2 size={14} />Ziele</button>
      </div>

      {migrationNote && (
        <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>Die Datenbank-Migration 014 fehlt noch. Ziele und Wochen-Checks bleiben bis dahin nur auf diesem Gerät.</span>
        </div>
      )}

      {phase !== "deficit" && (
        <Notice icon={phase === "comp" ? <Trophy size={18} /> : <HeartPulse size={18} />} title={phase === "comp" ? daysToComp === 0 ? "Heute ist Comp" : `Comp in ${daysToComp} ${daysToComp === 1 ? "Tag" : "Tagen"}` : phaseLabels[phase]}>
          <p>
            {phase === "comp" && `Das Defizit ist aus. Iss rund ${formatNumber(settings.compKcal, 0)} kcal, damit du mit vollen Speichern startest.`}
            {phase === "pause" && `Das Defizit ist aus, dein Ziel sind ${formatNumber(settings.maintainKcal, 0)} kcal.`}
            {phase === "hold" && `Dein 7-Tage-Schnitt hat ${formatNumber(settings.targetMin)} kg erreicht. Halte dein Gewicht mit ${formatNumber(settings.maintainKcal, 0)} kcal.`}
          </p>
          {phase === "pause" && <button type="button" onClick={endPause} className={cn(secondaryButton, "mt-3")}>Pause beenden</button>}
          {phase === "hold" && weight > settings.targetMin && <button type="button" onClick={() => saveSettings({ ...settings, resumedAt: todayKey })} className={cn(secondaryButton, "mt-3")}>Wieder abnehmen</button>}
        </Notice>
      )}

      {tiredWeek && (
        <Notice warn icon={<AlertTriangle size={18} />} title="Zwei schlechte Wochen in Folge">
          <p>Energie, Schlaf und Kraft waren zweimal niedrig. Mach {PAUSE_DAYS} Tage Pause vom Defizit und iss {formatNumber(settings.maintainKcal, 0)} statt {formatNumber(settings.kcal, 0)} kcal.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => answerFatigue(true)} className={primaryButton}>Pause starten</button>
            <button type="button" onClick={() => answerFatigue(false)} className={secondaryButton}>Weiter im Defizit</button>
          </div>
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatTile tone="accent" icon={<Scale size={14} />} label="7-Tage-Schnitt" value={formatNumber(trend.current.value)} unit="kg" caption={trend.current.value === null ? "Noch nicht gewogen" : `Plan heute ${formatNumber(planToday)} kg`} />
        <StatTile icon={<TrendingDown size={14} />} label="Tempo" value={trend.loss === null ? "—" : signed(-trend.loss, 2)} unit="kg/Woche" caption={trend.loss === null ? `Ab ${MIN_WEIGH_INS}× wiegen pro Woche` : "Ziel −0,4 bis −0,5"} />
        <StatTile icon={<LineChart size={14} />} label="Noch bis Ziel" value={formatNumber(Math.max(0, toGoal))} unit="kg" caption={`${Math.max(0, daysBetween(todayKey, settings.goalDate))} Tage Zeit`} />
        <StatTile icon={<Trophy size={14} />} label="Comp" value={daysToComp === null ? "Offen" : daysToComp < 0 ? "Vorbei" : String(daysToComp)} unit={daysToComp !== null && daysToComp >= 0 ? daysToComp === 1 ? "Tag" : "Tage" : undefined} caption={settings.compDate ? shortDate(settings.compDate) : "Datum fehlt"} />
      </div>

      {!needs && energyCard}

      <DayNavigator dayKey={dayKey} todayKey={todayKey} onChange={onChangeDay} progressFor={(key) => (dayValue(trackers, key, "kcal") ?? 0) / targetsFor(settings, phaseOn(settings, pauses, holdSince, key)).kcal} />

      <MealsCard key={`meals-${dayKey}`} entries={entries} trackers={trackers} dayKey={dayKey} todayKey={todayKey} onChangeDay={onChangeDay} onSave={onSave} onDelete={onDelete} onAddToDay={onAddToDay} />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
        <DayCard
          title={relativeDayLabel(dayKey, todayKey)}
          trackers={trackers}
          dayKey={dayKey}
          targets={targets}
          phase={dayPhase}
          settings={settings}
          trainingOn={trainingOn}
          onTracker={onTracker}
          onToggleTraining={toggleTraining}
          onOpenGym={onOpenGym}
          onOpenBoulder={onOpenBoulder}
        />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <WeightCard trackers={trackers} settings={settings} todayKey={todayKey} />
          {phase === "deficit" && !tiredWeek && <ReviewCard review={review} settings={settings} maintenance={maintenance} eaten={averageOver(trackers, todayKey, "kcal", 14).value} onAnswer={answerKcal} />}
        </div>
      </div>

      <WeekCard key={weekStartOf(dayKey)} initialWeek={weekStartOf(dayKey)} todayKey={todayKey} trackers={trackers} settings={settings} trainingOn={trainingOn} targetsOn={(key) => targetsFor(settings, phaseOn(settings, pauses, holdSince, key))} onChangeDay={onChangeDay} />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
        <CheckinCard key={askWeek ?? "none"} week={askWeek} settings={settings} checkins={checkins} trackers={trackers} onSave={onSave} />
        <CompCard settings={settings} onSave={saveSettings} />
      </div>

      {needs && energyCard}

      {goalsOpen && <GoalsSheet settings={settings} onSave={saveSettings} onClose={() => setGoalsOpen(false)} />}
    </div>
  );
}

function Notice({ icon, title, children, warn }: { icon: ReactNode; title: string; children: ReactNode; warn?: boolean }) {
  return (
    <section role="status" className={cn("flex items-start gap-3 rounded-3xl border p-4 text-sm", warn ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200" : "border-forest/20 bg-sage text-ink")}>
      <span className={cn("mt-0.5 shrink-0", !warn && "text-forest")}>{icon}</span>
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">{title}</h2>
        <div className="mt-0.5">{children}</div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Day                                                                 */
/* ------------------------------------------------------------------ */

const goalRows = [
  { field: "kcal", label: "Kalorien", unit: "kcal", color: "var(--forest)" },
  { field: "protein", label: "Protein", unit: "g", color: "var(--chart-2)" },
  { field: "carbs", label: "Kohlenhydrate", unit: "g", color: "var(--chart-3)" },
  { field: "fat", label: "Fett", unit: "g", color: "var(--chart-4)" },
] as const;

function DayCard({ title, trackers, dayKey, targets, phase, settings, trainingOn, onTracker, onToggleTraining, onOpenGym, onOpenBoulder }: {
  title: string;
  trackers: Trackers;
  dayKey: string;
  targets: DayTargets;
  phase: CutPhase;
  settings: CutSettings;
  trainingOn: TrainingOn;
  onTracker: (field: TrackerField, value: string) => void;
  onToggleTraining: (kind: TrainingKind) => void;
  onOpenGym: () => void;
  onOpenBoulder: () => void;
}) {
  const values = trackers[dayKey] ?? emptyTrackerValues;
  return (
    <Card aria-labelledby="cut-day">
      <CardHeader id="cut-day" title={title} icon={<Utensils size={18} />} subtitle="Dieselben Werte wie unter „Heute“, speichert automatisch">
        <span className="shrink-0 rounded-full bg-sage px-2.5 py-1 text-[11px] font-semibold text-forest">{phaseLabels[phase]}</span>
      </CardHeader>

      <label className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3 focus-within:ring-2 focus-within:ring-forest">
        <span className="flex-1 text-sm font-medium text-ink">Gewicht</span>
        <input type="number" min="0" step="0.1" inputMode="decimal" value={values.weight} onChange={(event) => onTracker("weight", event.target.value)} placeholder="—" aria-label="Gewicht in Kilogramm" className="w-24 bg-transparent text-right text-xl font-semibold tabular-nums text-ink outline-none placeholder:text-muted/50" />
        <span className="w-8 text-xs text-muted">kg</span>
      </label>

      <div className="mt-2 grid gap-3 rounded-2xl bg-surface-2 p-3">
        {goalRows.map(({ field, label, unit, color }) => {
          const value = dayValue(trackers, dayKey, field);
          const target = targets[field];
          const left = target - (value ?? 0);
          return (
            <div key={field}>
              <div className="flex items-center gap-2">
                <label htmlFor={`cut-${field}`} className="min-w-0 flex-1 text-sm font-medium text-ink">{label}</label>
                <input id={`cut-${field}`} type="number" min="0" step="1" inputMode="numeric" value={values[field]} onChange={(event) => onTracker(field, event.target.value)} placeholder="—" className="h-9 w-20 rounded-lg bg-surface px-2 text-right text-base font-semibold tabular-nums text-ink outline-none placeholder:font-normal placeholder:text-muted/60 focus-visible:ring-2 focus-visible:ring-forest" />
                <span className="w-20 text-xs tabular-nums text-muted">/ {formatNumber(target, 0)} {unit}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden="true">
                <span className="block h-full rounded-full transition-[width]" style={{ width: `${Math.min(100, ((value ?? 0) / target) * 100)}%`, background: color }} />
              </div>
              {value !== null && (
                <p className="mt-1 text-[11px] text-muted">{left > 0 ? `Noch ${formatNumber(left, 0)} ${unit}` : left === 0 ? "Genau im Ziel" : `${formatNumber(-left, 0)} ${unit} über dem Ziel`}</p>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-2 px-1 text-xs text-muted">
        Protein: {settings.meals} Mahlzeiten mit je etwa {formatNumber(settings.protein / settings.meals, 0)} g{settings.protein >= PROTEIN_RANGE.min && settings.protein <= PROTEIN_RANGE.max && `, ${PROTEIN_RANGE.min} bis ${PROTEIN_RANGE.max} g am Tag sind gut`}. Kohlenhydrate vor allem vor und nach dem Training.
      </p>

      <h3 className="mb-2 mt-4 text-sm font-semibold text-ink">Training</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <TrainingButton icon={<Dumbbell size={18} />} label="Kraft" hint="Schwer, wenig Umfang" state={trainingOn(dayKey, "strength")} onToggle={() => onToggleTraining("strength")} onOpen={onOpenGym} openLabel="In Gym loggen" />
        <TrainingButton icon={<Mountain size={18} />} label="Bouldern" hint="Zählt fürs Wochenziel" state={trainingOn(dayKey, "boulder")} onToggle={() => onToggleTraining("boulder")} onOpen={onOpenBoulder} openLabel="In Bouldern loggen" />
      </div>
    </Card>
  );
}

function TrainingButton({ icon, label, hint, state, onToggle, onOpen, openLabel }: { icon: ReactNode; label: string; hint: string; state: ReturnType<TrainingOn>; onToggle: () => void; onOpen: () => void; openLabel: string }) {
  const logged = state.logged[0];
  return (
    <div className={cn("rounded-2xl border p-3", state.done ? "border-forest/30 bg-sage" : "border-line")}>
      <button type="button" onClick={onToggle} disabled={Boolean(logged)} aria-pressed={state.done} className="flex w-full items-center gap-2.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
        <span className="shrink-0 text-forest">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">{label}</span>
          <span className="block truncate text-[11px] text-muted">{logged ? logged.title : hint}</span>
        </span>
        <span className={cn("grid size-6 shrink-0 place-items-center rounded-full border", state.done ? "border-forest bg-forest text-forest-contrast" : "border-line")}>{state.done && <Check size={14} />}</span>
      </button>
      <button type="button" onClick={onOpen} className="mt-2 text-xs font-medium text-forest hover:underline">{logged ? "Einheit ansehen" : openLabel}</button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Weight and calorie check                                            */
/* ------------------------------------------------------------------ */

function WeightCard({ trackers, settings, todayKey }: { trackers: Trackers; settings: CutSettings; todayKey: string }) {
  const [range, setRange] = useState<"plan" | "recent">("plan");
  const from = range === "plan" ? addDays(settings.startDate, -7) : addDays(todayKey, -27);
  const to = range === "plan" ? (todayKey > settings.goalDate ? todayKey : settings.goalDate) : todayKey;
  return (
    <Card aria-labelledby="cut-weight">
      <CardHeader id="cut-weight" title="Gewicht" icon={<LineChart size={18} />}>
        <SegmentedControl label="Zeitraum" value={range} options={[["plan", "Bis zum Ziel"], ["recent", "4 Wochen"]] as const} onChange={setRange} className="shrink-0" />
      </CardHeader>
      <WeightTrendChart trackers={trackers} settings={settings} from={from} to={to} todayKey={todayKey} />
    </Card>
  );
}

function ReviewCard({ review, settings, maintenance, eaten, onAnswer }: { review: KcalReview; settings: CutSettings; maintenance: number; eaten: number | null; onAnswer: (accepted: boolean) => void }) {
  if (review.status === "off") return null;
  const change = review.status === "ready" ? review.to - review.from : 0;
  const speed = review.status === "ready" ? review.loss >= 0 ? `Du verlierst ${formatNumber(review.loss, 2)} kg pro Woche.` : `Du nimmst ${formatNumber(-review.loss, 2)} kg pro Woche zu.` : "";
  const overTarget = eaten === null ? 0 : eaten - settings.kcal;
  return (
    <Card aria-labelledby="cut-review">
      <CardHeader id="cut-review" title="Kalorienprüfung" icon={<CalendarCheck size={18} />} subtitle="Erstmals nach 14 Tagen, danach alle 2 Wochen" />
      <div className="text-sm text-ink">
        {review.status === "waiting" && <p>Nächste Prüfung: <strong>{formatters.weekdayDayMonth.format(parseDateKey(review.dueDate))}</strong> Bis dahin bleibt dein Ziel bei {formatNumber(settings.kcal, 0)} kcal.</p>}
        {review.status === "missing" && <p>Die Prüfung ist fällig, aber es fehlen Gewichte. Wiege dich mindestens {MIN_WEIGH_INS}× pro Woche. Letzte 7 Tage: {review.current}×, die 7 Tage davor: {review.before}×.</p>}
        {review.status === "ready" && (
          <>
            <p>
              {speed}{" "}
              {review.verdict === "ok" && `Das liegt zwischen ${formatNumber(LOSS_RANGE.min)} und ${formatNumber(LOSS_RANGE.max)} kg, dein Ziel bleibt bei ${formatNumber(review.from, 0)} kcal.`}
              {review.verdict === "slow" && `Das ist weniger als ${formatNumber(LOSS_RANGE.min)} kg. Vorschlag: ${formatNumber(-change, 0)} kcal weniger.`}
              {review.verdict === "fast" && `Das ist mehr als ${formatNumber(LOSS_RANGE.max)} kg und kostet leicht Kraft. Vorschlag: ${formatNumber(change, 0)} kcal mehr.`}
              {review.verdict === "limit" && `Weniger essen ist trotzdem kein guter Weg: Bei ${formatNumber(review.from, 0)} kcal ist die Grenze von ${MAX_DEFICIT} kcal Defizit fast oder ganz erreicht (Bedarf ${formatNumber(maintenance, 0)} kcal).`}
            </p>
            {review.verdict === "slow" && overTarget > 100 && <p className="mt-2 text-xs text-muted">Du hast im Schnitt {formatNumber(overTarget, 0)} kcal mehr gegessen als geplant. Vielleicht reicht es, erst dein jetziges Ziel zu treffen.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {change !== 0
                ? <>
                    <button type="button" onClick={() => onAnswer(true)} className={primaryButton}>Auf {formatNumber(review.to, 0)} kcal ändern</button>
                    <button type="button" onClick={() => onAnswer(false)} className={secondaryButton}>Bei {formatNumber(review.from, 0)} bleiben</button>
                  </>
                : <button type="button" onClick={() => onAnswer(true)} className={primaryButton}>Verstanden</button>}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Week                                                                */
/* ------------------------------------------------------------------ */

function WeekCard({ initialWeek, todayKey, trackers, settings, trainingOn, targetsOn, onChangeDay }: { initialWeek: string; todayKey: string; trackers: Trackers; settings: CutSettings; trainingOn: TrainingOn; targetsOn: (dateKey: string) => DayTargets; onChangeDay: (dateKey: string) => void }) {
  const [week, setWeek] = useState(initialWeek);
  const days = Array.from({ length: 7 }, (_, index) => addDays(week, index));
  const past = days.filter((key) => key <= todayKey);
  const lastDay = past.at(-1) ?? week;
  const average = (field: "weight" | "kcal" | "protein", end = lastDay, count = past.length) => averageOver(trackers, end, field, count).value;
  const weight = average("weight");
  const before = average("weight", addDays(week, -1), 7);
  const logged = past.filter((key) => dayValue(trackers, key, "kcal") !== null);
  const kcalTarget = logged.length ? logged.reduce((sum, key) => sum + targetsOn(key).kcal, 0) / logged.length : targetsOn(lastDay).kcal;
  const units = (kind: TrainingKind) => days.filter((key) => trainingOn(key, kind).done).length;

  return (
    <Card aria-labelledby="cut-week">
      <CardHeader id="cut-week" title="Woche" icon={<CalendarCheck size={18} />} subtitle={`${formatIsoWeek(week)} · ${shortDate(week)} bis ${shortDate(addDays(week, 6))}`}>
        <span className="flex shrink-0">
          <button type="button" onClick={() => setWeek(addDays(week, -7))} aria-label="Vorherige Woche" className="grid size-9 place-items-center rounded-full text-ink hover:bg-surface-2"><ChevronLeft size={18} /></button>
          <button type="button" onClick={() => setWeek(addDays(week, 7))} disabled={addDays(week, 7) > todayKey} aria-label="Nächste Woche" className="grid size-9 place-items-center rounded-full text-ink hover:bg-surface-2 disabled:opacity-30"><ChevronRight size={18} /></button>
        </span>
      </CardHeader>

      <dl className="grid grid-cols-2 gap-2 *:first:col-span-2 sm:grid-cols-5 sm:*:first:col-span-1">
        <Fact label="Ø Gewicht" value={weight === null ? "—" : `${formatNumber(weight)} kg`} hint={weight !== null && before !== null ? `${signed(weight - before)} kg zur Vorwoche` : undefined} />
        <Fact label="Ø Kalorien" value={`${formatNumber(average("kcal"), 0)} kcal`} hint={`Ziel ${formatNumber(kcalTarget, 0)}`} />
        <Fact label="Ø Protein" value={`${formatNumber(average("protein"), 0)} g`} hint={`Ziel ${formatNumber(settings.protein, 0)}`} />
        <Fact label="Kraft" value={`${units("strength")}/${formatNumber(settings.strengthPerWeek)}`} hint="Einheiten" done={units("strength") >= settings.strengthPerWeek} />
        <Fact label="Bouldern" value={`${units("boulder")}/${formatNumber(settings.boulderPerWeek)}`} hint="Einheiten" done={units("boulder") >= settings.boulderPerWeek} />
      </dl>

      <table className="mt-4 w-full text-right text-xs tabular-nums sm:text-sm">
        <thead className="text-[11px] text-muted">
          <tr><th className="pb-1.5 text-left font-medium">Tag</th><th className="pb-1.5 font-medium">kg</th><th className="pb-1.5 font-medium">kcal</th><th className="pb-1.5 font-medium">Protein</th><th className="pb-1.5 font-medium">Training</th></tr>
        </thead>
        <tbody className="divide-y divide-line border-t border-line">
          {days.map((key) => {
            const kcal = dayValue(trackers, key, "kcal");
            const over = kcal !== null && kcal > targetsOn(key).kcal + 100;
            const strength = trainingOn(key, "strength").done;
            const boulder = trainingOn(key, "boulder").done;
            return (
              <tr key={key} className={cn(key > todayKey && "opacity-40")}>
                <th scope="row" className="py-2 text-left font-medium">
                  <button type="button" disabled={key > todayKey} onClick={() => onChangeDay(key)} className={cn("rounded text-ink enabled:hover:underline", key === todayKey && "font-semibold text-forest")}>{getWeekdayAbbreviation(parseDateKey(key))} {parseDateKey(key).getDate()}.</button>
                </th>
                <td className="text-ink">{formatNumber(dayValue(trackers, key, "weight"))}</td>
                <td className={over ? "font-semibold text-amber-600 dark:text-amber-400" : "text-ink"}>{formatNumber(kcal, 0)}</td>
                <td className="text-ink">{formatNumber(dayValue(trackers, key, "protein"), 0)}</td>
                <td>
                  <span className="inline-flex gap-1 text-forest">
                    {strength && <Dumbbell size={15} role="img" aria-label="Kraft" />}
                    {boulder && <Mountain size={15} role="img" aria-label="Bouldern" />}
                    {!strength && !boulder && <span className="text-muted">—</span>}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function Fact({ label, value, hint, done }: { label: string; value: string; hint?: string; done?: boolean }) {
  return (
    <div className="rounded-2xl bg-surface-2 p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-1.5 text-lg font-semibold tabular-nums text-ink">{value}{done && <Check size={16} className="text-forest" aria-label="erreicht" />}</dd>
      {hint && <dd className="text-[11px] text-muted">{hint}</dd>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Weekly check-in and competition                                     */
/* ------------------------------------------------------------------ */

const questions = [
  { field: "energy", label: "Energie", low: "leer", high: "voll da" },
  { field: "sleep", label: "Schlaf", low: "schlecht", high: "erholt" },
  { field: "strength", label: "Kraft", low: "schwächer", high: "stark" },
] as const satisfies readonly { field: keyof CheckinValues; label: string; low: string; high: string }[];

function CheckinCard({ week, settings, checkins, trackers, onSave }: { week: string | null; settings: CutSettings; checkins: Map<string, CheckinEntry>; trackers: Trackers; onSave: (entry: CutEntry) => void }) {
  const saved = week ? checkins.get(week) : undefined;
  const [draft, setDraft] = useState<Partial<CheckinValues>>({});
  const [editing, setEditing] = useState(false);
  const values = { ...saved?.data, ...draft };
  const complete = values.energy && values.sleep && values.strength ? { energy: values.energy, sleep: values.sleep, strength: values.strength } : null;
  const sleepAverage = week ? averageOver(trackers, addDays(week, 6), "sleep_quality").value : null;
  const history = [...checkins.values()].sort((first, second) => second.dateKey.localeCompare(first.dateKey)).slice(0, 6);
  const firstAsk = addDays(weekStartOf(settings.startDate), 6);

  return (
    <Card aria-labelledby="cut-checkin">
      <CardHeader id="cut-checkin" title="Wochen-Check" icon={<HeartPulse size={18} />} subtitle={week ? `${formatIsoWeek(week)} · ${shortDate(week)} bis ${shortDate(addDays(week, 6))}` : `Startet am ${formatters.weekdayDayMonth.format(parseDateKey(firstAsk))}, dann jede Woche`}>
        {saved && !editing && <button type="button" onClick={() => setEditing(true)} className="shrink-0 text-xs font-medium text-forest hover:underline">Ändern</button>}
      </CardHeader>
      {week && (!saved || editing) ? (
        <div className="grid gap-4">
          {questions.map(({ field, label, low, high }) => (
            <div key={field}>
              <p className="mb-1.5 flex items-baseline justify-between text-sm font-medium text-ink">
                {label}
                {field === "sleep" && sleepAverage !== null && <span className="text-[11px] font-normal text-muted">Ø deiner Schlafbewertung: {formatNumber(sleepAverage)}</span>}
              </p>
              <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button key={value} type="button" role="radio" aria-checked={values[field] === value} onClick={() => setDraft({ ...draft, [field]: value })} className={cn("h-11 rounded-xl text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest", values[field] === value ? "bg-forest text-forest-contrast" : "bg-surface-2 text-ink hover:bg-sage")}>{value}</button>
                ))}
              </div>
              <p className="mt-1 flex justify-between text-[11px] text-muted"><span>{low}</span><span>{high}</span></p>
            </div>
          ))}
          <button
            type="button"
            disabled={!complete}
            onClick={() => {
              if (!complete) return;
              onSave({ id: saved?.id ?? crypto.randomUUID(), dateKey: week, updatedAt: "", kind: "checkin", data: complete });
              setDraft({});
              setEditing(false);
            }}
            className={primaryButton}
          >
            Woche speichern
          </button>
        </div>
      ) : history.length === 0 ? (
        <p className="text-sm text-muted">Einmal pro Woche bewertest du Energie, Schlaf und Kraft von 1 bis 5. Nach zwei schlechten Wochen schlägt die App eine Pause vor.</p>
      ) : null}
      {history.length > 0 && (!week || saved) && !editing && (
        <ul className="grid gap-1.5">
          {history.map((entry) => (
            <li key={entry.id} className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
              <span className="flex-1 font-medium text-ink">{formatIsoWeek(entry.dateKey)}</span>
              <span className="tabular-nums">E {entry.data.energy} · S {entry.data.sleep} · K {entry.data.strength}</span>
              <span className={cn("rounded-full px-2 py-0.5 font-semibold tabular-nums", isBadWeek(entry.data) ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-sage text-forest")}>Ø {formatNumber(checkinAverage(entry.data))}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function CompCard({ settings, onSave }: { settings: CutSettings; onSave: (settings: CutSettings) => void }) {
  return (
    <Card aria-labelledby="cut-comp">
      <CardHeader id="cut-comp" title={EVENT_NAME} icon={<Trophy size={18} />} subtitle={`${formatters.dayMonthNumeric.format(parseDateKey(EVENT_WINDOW.from))} bis ${formatters.dayMonthNumeric.format(parseDateKey(EVENT_WINDOW.to))}${parseDateKey(EVENT_WINDOW.to).getFullYear()}`} />
      <label className="grid gap-1.5 text-xs font-medium text-muted">
        An welchem Tag startest du?
        <input type="date" value={settings.compDate ?? ""} onChange={(event) => onSave({ ...settings, compDate: event.target.value || null })} className="h-11 w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest" />
      </label>
      <p className="mt-3 text-sm text-ink">
        {settings.compDate
          ? <>Ab <strong>{formatters.weekdayDayMonth.format(parseDateKey(addDays(settings.compDate, -COMP_DAYS)))}</strong> ist das Defizit aus und dein Ziel sind rund {formatNumber(settings.compKcal, 0)} kcal.</>
          : `In den ${COMP_DAYS} Tagen vor der Comp schaltet die App das Defizit aus und zeigt rund ${formatNumber(settings.compKcal, 0)} kcal.`}
      </p>
    </Card>
  );
}

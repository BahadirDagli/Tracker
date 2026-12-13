"use client";

import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, CalendarRange, Dumbbell, Medal, TrendingUp } from "lucide-react";
import { GymNote } from "@/components/gym/gym-view";
import { MetricChart, type ChartPoint } from "@/components/charts/metric-chart";
import { Card, CardHeader, SegmentedControl, StatTile } from "@/components/ui/card";
import { formatNumber, formatters, getDateKey, getIsoWeekStart, getIsoWeekValue, parseDateKey } from "@/lib/dates";
import { exerciseRecords, exerciseSessions, muscleGroups, workoutSetCount, workoutVolume, type ExerciseSession, type GymExercise, type GymWorkout } from "@/lib/gym";
import { cn } from "@/lib/utils";

type Metric = "oneRepMax" | "maxWeight" | "volume" | "reps";
type Range = "90" | "365" | "all";
type WeekMetric = "count" | "volume" | "sets";

const rangeOptions = [["90", "3 M"], ["365", "1 J"], ["all", "Alle"]] as const;

function metricValue(session: ExerciseSession, metric: Metric) {
  if (metric === "oneRepMax") return session.bestOneRepMax;
  if (metric === "maxWeight") return session.maxWeight > 0 ? session.maxWeight : null;
  if (metric === "volume") return session.volume > 0 ? session.volume : session.totalReps;
  return session.maxReps;
}

const metricLabels: Record<Metric, { label: string; unit: string; hint: string }> = {
  oneRepMax: { label: "1RM", unit: "kg", hint: "Geschätztes Maximum für eine Wiederholung (Epley), bester Satz pro Training" },
  maxWeight: { label: "Gewicht", unit: "kg", hint: "Schwerstes Gewicht pro Training" },
  volume: { label: "Volumen", unit: "kg", hint: "Gewicht × Wiederholungen aller Arbeitssätze pro Training" },
  reps: { label: "Wdh", unit: "Wdh", hint: "Meiste Wiederholungen in einem Satz pro Training" },
};

function shiftDays(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + days);
  return getDateKey(date);
}

export function GymProgressView({
  workouts,
  exercises,
  todayKey,
  showMigrationNote,
  onOpenGym,
}: {
  workouts: GymWorkout[];
  exercises: GymExercise[];
  todayKey: string;
  showMigrationNote: boolean;
  onOpenGym: () => void;
}) {
  const finished = useMemo(() => workouts.filter((workout) => workout.finishedAt), [workouts]);
  const exerciseMap = useMemo(() => new Map(exercises.map((exercise) => [exercise.id, exercise])), [exercises]);

  // Exercises that have data, most recently trained first.
  const trained = useMemo(() => {
    const result = new Map<string, { sessions: ExerciseSession[]; last: string }>();
    const ids = new Set(finished.flatMap((workout) => workout.exercises.map((block) => block.exerciseId)));
    for (const id of ids) {
      const sessions = exerciseSessions(finished, id);
      if (sessions.length) result.set(id, { sessions, last: sessions.at(-1)!.dateKey });
    }
    return [...result.entries()].sort(([, a], [, b]) => b.last.localeCompare(a.last) || b.sessions.length - a.sessions.length);
  }, [finished]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric>("oneRepMax");
  const [range, setRange] = useState<Range>("365");
  const [weekMetric, setWeekMetric] = useState<WeekMetric>("count");

  const selected = trained.find(([id]) => id === selectedId) ?? trained[0];
  const selectedExercise = selected ? exerciseMap.get(selected[0]) : undefined;
  const bodyweight = selectedExercise?.kind === "bodyweight";
  const activeMetric: Metric = bodyweight && (metric === "oneRepMax" || metric === "maxWeight") ? "reps" : metric;

  // Weekly overview: last 12 ISO weeks.
  const currentWeek = getIsoWeekStart(getIsoWeekValue(todayKey)) ?? todayKey;
  const weeks = Array.from({ length: 12 }, (_, index) => shiftDays(currentWeek, (index - 11) * 7));
  const weekPoints: ChartPoint[] = weeks.map((start) => {
    const end = shiftDays(start, 7);
    const inWeek = finished.filter((workout) => workout.dateKey >= start && workout.dateKey < end);
    const value = weekMetric === "count" ? inWeek.length
      : weekMetric === "sets" ? inWeek.reduce((sum, workout) => sum + workoutSetCount(workout), 0)
        : inWeek.reduce((sum, workout) => sum + workoutVolume(workout), 0) / 1000;
    return { key: start, label: formatters.dayMonthNumeric.format(parseDateKey(start)), tooltipLabel: `Woche ab ${formatters.dayMonthShort.format(parseDateKey(start))}`, value };
  });
  const last30 = finished.filter((workout) => workout.dateKey > shiftDays(todayKey, -30));
  const weeksWithTraining = weekPoints.filter((point) => (finished.some((workout) => workout.dateKey >= point.key && workout.dateKey < shiftDays(point.key, 7)))).length;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Gym-Progress</h1>
          <p className="text-sm text-muted">Fortschritt pro Übung und Trainingswoche</p>
        </div>
        <button type="button" onClick={onOpenGym} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-forest hover:bg-surface-2"><Dumbbell size={14} />Zum Training</button>
      </div>

      {showMigrationNote && <GymNote />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile tone="accent" label="Letzte 30 Tage" value={String(last30.length)} unit="Trainings" icon={<Dumbbell size={14} />} />
        <StatTile label="Ø pro Woche" value={formatNumber(weekPoints.reduce((sum, point) => sum + (finished.filter((workout) => workout.dateKey >= point.key && workout.dateKey < shiftDays(point.key, 7)).length), 0) / 12, 1)} caption="letzte 12 Wochen" />
        <StatTile label="Aktive Wochen" value={`${weeksWithTraining}/12`} caption="mit mindestens 1 Training" />
        <StatTile label="Volumen 30 Tage" value={formatNumber(last30.reduce((sum, workout) => sum + workoutVolume(workout), 0) / 1000, 1)} unit="t" />
      </div>

      <Card aria-labelledby="gym-weeks-heading">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <CardHeader id="gym-weeks-heading" title="Trainingswochen" icon={<CalendarRange size={16} />} subtitle="Letzte 12 Wochen" className="mb-0" />
          <SegmentedControl label="Wochenwert" value={weekMetric} onChange={setWeekMetric} options={[["count", "Trainings"], ["sets", "Sätze"], ["volume", "Tonnen"]]} />
        </div>
        <MetricChart points={weekPoints} type="bar" unit={weekMetric === "count" ? "Trainings" : weekMetric === "sets" ? "Sätze" : "t"} digits={weekMetric === "volume" ? 1 : 0} average={null} color="var(--chart-1)" />
      </Card>

      {trained.length === 0 ? (
        <Card>
          <p className="rounded-2xl bg-surface-2 px-4 py-8 text-center text-sm text-muted">Sobald du ein Training beendet hast, siehst du hier den Verlauf jeder Übung.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <Card aria-labelledby="gym-exercises-heading" className="lg:sticky lg:top-8">
            <CardHeader id="gym-exercises-heading" title="Übungen" icon={<TrendingUp size={16} />} subtitle={`${trained.length} mit Einträgen`} />
            <ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:grid lg:max-h-[60vh] lg:overflow-y-auto">
              {trained.map(([id, data]) => {
                const exercise = exerciseMap.get(id);
                const first = data.sessions.find((session) => session.bestOneRepMax !== null)?.bestOneRepMax ?? null;
                const latest = data.sessions.at(-1)?.bestOneRepMax ?? null;
                const change = first && latest && data.sessions.length > 1 ? (latest - first) / first : null;
                const active = selected?.[0] === id;
                return (
                  <li key={id} className="shrink-0">
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedId(id)}
                      className={cn("flex w-44 items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors lg:w-full", active ? "border-forest bg-sage" : "border-line hover:bg-surface-2")}
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-sm font-medium", active ? "text-forest" : "text-ink")}>{exercise?.name ?? "Gelöschte Übung"}</span>
                        <span className="block truncate text-xs text-muted">{data.sessions.length}× · {formatters.dayMonthShort.format(parseDateKey(data.last))}</span>
                      </span>
                      {change !== null && Math.abs(change) >= 0.005 && (
                        <span className={cn("inline-flex shrink-0 items-center text-xs font-semibold tabular-nums", change > 0 ? "text-forest" : "text-red-600")}>
                          {change > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{formatNumber(Math.abs(change) * 100, 0)}%
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {selected && (
            <ExerciseDetail
              key={selected[0]}
              exercise={selectedExercise}
              sessions={selected[1].sessions}
              metric={activeMetric}
              onMetric={setMetric}
              range={range}
              onRange={setRange}
              todayKey={todayKey}
            />
          )}
        </div>
      )}
    </div>
  );
}

function ExerciseDetail({
  exercise,
  sessions,
  metric,
  onMetric,
  range,
  onRange,
  todayKey,
}: {
  exercise: GymExercise | undefined;
  sessions: ExerciseSession[];
  metric: Metric;
  onMetric: (metric: Metric) => void;
  range: Range;
  onRange: (range: Range) => void;
  todayKey: string;
}) {
  const bodyweight = exercise?.kind === "bodyweight";
  const records = exerciseRecords(sessions);
  const from = range === "all" ? "" : shiftDays(todayKey, -Number(range));
  const visible = sessions.filter((session) => session.dateKey >= from);
  const points: ChartPoint[] = visible.map((session) => ({
    key: session.workoutId,
    label: formatters.dayMonthNumeric.format(parseDateKey(session.dateKey)),
    tooltipLabel: formatters.weekdayDayMonth.format(parseDateKey(session.dateKey)),
    value: metricValue(session, metric),
  }));
  const metricOptions = (bodyweight ? [["reps", "Wdh"], ["volume", "Volumen"]] : [["oneRepMax", "1RM"], ["maxWeight", "Gewicht"], ["volume", "Volumen"], ["reps", "Wdh"]]) as [Metric, string][];
  const values = points.flatMap((point) => point.value === null ? [] : [point.value]);
  const change = values.length > 1 ? values.at(-1)! - values[0] : null;
  const unit = metric === "volume" && visible.every((session) => session.volume === 0) ? "Wdh" : metricLabels[metric].unit;
  const group = muscleGroups.find((entry) => entry.id === exercise?.muscleGroup)?.label;
  const dateText = (key: string) => formatters.dayMonthYearShort.format(parseDateKey(key));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card aria-labelledby="gym-detail-heading">
        <CardHeader id="gym-detail-heading" title={exercise?.name ?? "Gelöschte Übung"} subtitle={`${group ?? ""}${group ? " · " : ""}${metricLabels[metric].hint}`} />
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl label="Kennzahl" value={metric} onChange={onMetric} options={metricOptions} />
          <SegmentedControl label="Zeitraum" value={range} onChange={onRange} options={rangeOptions} />
        </div>
        <MetricChart points={points} type="area" unit={unit} digits={1} average={null} color="var(--chart-1)" />
        {change !== null && (
          <p className="mt-3 text-sm text-muted">
            {change === 0 ? "Unverändert" : <><span className={cn("font-semibold", change > 0 ? "text-forest" : "text-red-600")}>{change > 0 ? "+" : "−"}{formatNumber(Math.abs(change), 1)} {unit}</span> seit {dateText(visible[0].dateKey)}</>}
            {" "}über {visible.length} Trainings
          </p>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {bodyweight ? (
          <>
            <StatTile tone="accent" label="Meiste Wdh" value={records.maxReps ? String(records.maxReps.value) : "—"} caption={records.maxReps && dateText(records.maxReps.dateKey)} icon={<Medal size={14} />} />
            <StatTile label="Meiste Wdh / Training" value={formatNumber(Math.max(0, ...sessions.map((session) => session.totalReps)), 0)} />
            <StatTile label="Max. Zusatzgewicht" value={records.maxWeight ? formatNumber(records.maxWeight.value, 2) : "—"} unit={records.maxWeight ? "kg" : undefined} caption={records.maxWeight && `${records.maxWeight.reps} Wdh · ${dateText(records.maxWeight.dateKey)}`} />
            <StatTile label="Trainings" value={String(sessions.length)} caption={`seit ${dateText(sessions[0].dateKey)}`} />
          </>
        ) : (
          <>
            <StatTile tone="accent" label="Bestes 1RM (geschätzt)" value={records.bestOneRepMax ? formatNumber(records.bestOneRepMax.value, 1) : "—"} unit={records.bestOneRepMax ? "kg" : undefined} caption={records.bestOneRepMax && dateText(records.bestOneRepMax.dateKey)} icon={<Medal size={14} />} />
            <StatTile label="Schwerstes Gewicht" value={records.maxWeight ? formatNumber(records.maxWeight.value, 2) : "—"} unit={records.maxWeight ? "kg" : undefined} caption={records.maxWeight && `${records.maxWeight.reps} Wdh · ${dateText(records.maxWeight.dateKey)}`} />
            <StatTile label="Bester Satz" value={records.bestSetVolume ? `${formatNumber(records.bestSetVolume.weight, 2)} × ${records.bestSetVolume.reps}` : "—"} caption={records.bestSetVolume && `${formatNumber(records.bestSetVolume.value, 0)} kg · ${dateText(records.bestSetVolume.dateKey)}`} />
            <StatTile label="Bestes Trainingsvolumen" value={records.bestSessionVolume ? formatNumber(records.bestSessionVolume.value, 0) : "—"} unit={records.bestSessionVolume ? "kg" : undefined} caption={records.bestSessionVolume && dateText(records.bestSessionVolume.dateKey)} />
          </>
        )}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
        {!bodyweight && records.repRecords.length > 0 && (
          <Card aria-labelledby="gym-rep-records-heading">
            <CardHeader id="gym-rep-records-heading" title="Rekorde nach Wiederholungen" icon={<Medal size={16} />} subtitle="Schwerstes Gewicht je Wiederholungszahl" />
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
                  <th className="pb-2 font-semibold">Wdh</th>
                  <th className="pb-2 font-semibold">Gewicht</th>
                  <th className="pb-2 text-right font-semibold">Datum</th>
                </tr>
              </thead>
              <tbody>
                {records.repRecords.map((record) => (
                  <tr key={record.reps} className="border-t border-line">
                    <td className="py-2 font-medium tabular-nums text-ink">{record.reps}</td>
                    <td className="py-2 tabular-nums text-ink">{formatNumber(record.weight, 2)} kg</td>
                    <td className="py-2 text-right text-muted">{dateText(record.dateKey)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        <Card aria-labelledby="gym-sessions-heading">
          <CardHeader id="gym-sessions-heading" title="Letzte Trainings" icon={<CalendarRange size={16} />} />
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
            {[...sessions].reverse().slice(0, 8).map((session) => (
              <li key={session.workoutId} className="rounded-xl bg-surface-2 px-3 py-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-ink">{formatters.weekdayDayMonth.format(parseDateKey(session.dateKey))}</span>
                  {!bodyweight && session.bestOneRepMax !== null && <span className="tabular-nums text-muted">1RM ≈ {formatNumber(session.bestOneRepMax, 1)} kg</span>}
                </div>
                <p className="mt-0.5 text-sm tabular-nums text-ink">
                  {session.sets.map((set) => bodyweight ? (set.weight > 0 ? `+${formatNumber(set.weight, 2)} × ${set.reps}` : `${set.reps}`) : `${formatNumber(set.weight, 2)} × ${set.reps}`).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

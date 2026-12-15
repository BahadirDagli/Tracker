"use client";

import { useState } from "react";
import { Flame, Moon, Scale, Target } from "lucide-react";
import { Heatmap, HeatmapLegend } from "@/components/charts/heatmap";
import { MetricChart, StackedBarChart, type ChartPoint } from "@/components/charts/metric-chart";
import { Card, CardHeader, SegmentedControl, StatTile } from "@/components/ui/card";
import { formatNumber, formatters, getDateKeysEndingAt, parseDateKey } from "@/lib/dates";
import {
  activeHabits,
  bestStreak,
  completionRate,
  currentStreak,
  dayProgress,
  formatStreak,
  habitCountsOn,
  isDone,
  type HabitHistory,
} from "@/lib/habit-stats";
import { habitIcons, macroMetrics, mainMetrics, moodOptions, sleepQualityOptions, type HabitDefinition, type RatingOption, type NumericField, type TrackerValues } from "@/lib/tracker-config";

type Range = "7" | "30" | "90" | "365";
const rangeOptions = [["7", "7 T"], ["30", "30 T"], ["90", "90 T"], ["365", "1 J"]] as const;

function numeric(values: TrackerValues | undefined, field: NumericField) {
  const raw = values?.[field] ?? "";
  if (raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function StatsView({
  habits,
  history,
  trackers,
  todayKey,
  onSelectDay,
}: {
  habits: HabitDefinition[];
  history: HabitHistory;
  trackers: Record<string, TrackerValues>;
  todayKey: string;
  onSelectDay: (dateKey: string) => void;
}) {
  const [range, setRange] = useState<Range>("30");
  if (!todayKey) return null;
  const days = Number(range);
  const keys = getDateKeysEndingAt(parseDateKey(todayKey), days);
  const yearKeys = getDateKeysEndingAt(parseDateKey(todayKey), 365);
  const active = activeHabits(habits);

  const label = (key: string) => {
    const date = parseDateKey(key);
    if (days <= 7) return formatters.weekdayShort.format(date).replace(".", "");
    if (days <= 90) return formatters.dayMonthNumeric.format(date);
    return formatters.monthYear.format(date).slice(0, 3);
  };
  const points = (field: NumericField): ChartPoint[] => keys.map((key) => ({
    key,
    label: label(key),
    tooltipLabel: formatters.weekdayDayMonth.format(parseDateKey(key)),
    value: numeric(trackers[key], field),
  }));
  const valuesOf = (field: NumericField) => keys.flatMap((key) => { const value = numeric(trackers[key], field); return value === null ? [] : [value]; });

  // Habit completion across all active habits in the range.
  const progress = keys.map((key) => dayProgress(habits, history, key));
  const totalDone = progress.reduce((sum, day) => sum + day.done, 0);
  const totalPossible = progress.reduce((sum, day) => sum + day.total, 0);
  const rate = totalPossible ? Math.round((totalDone / totalPossible) * 100) : null;
  const perfectDays = progress.filter((day) => day.total > 0 && day.done === day.total).length;

  const streaks = active.map((habit) => ({ habit, streak: currentStreak(habit, history, todayKey) }));
  const topStreak = streaks.reduce<(typeof streaks)[number] | null>((best, entry) => !best || entry.streak.value > best.streak.value ? entry : best, null);

  const weights = valuesOf("weight");
  const weightChange = weights.length > 1 ? weights.at(-1)! - weights[0] : null;
  const moodValues = valuesOf("mood");
  const sleepQualityValues = valuesOf("sleep_quality");

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Statistik</h1>
          <p className="text-sm text-muted">Dein Fortschritt auf einen Blick</p>
        </div>
        <SegmentedControl label="Zeitraum" value={range} options={rangeOptions} onChange={setRange} />
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatTile tone="accent" icon={<Target size={14} />} label="Habit-Quote" value={rate === null ? "—" : `${rate}`} unit="%" caption={`${perfectDays} perfekte ${perfectDays === 1 ? "Tag" : "Tage"}`} />
        <StatTile icon={<Flame size={14} />} label="Längste Serie aktuell" value={topStreak && topStreak.streak.value > 0 ? formatStreak(topStreak.streak) : "—"} caption={topStreak && topStreak.streak.value > 0 ? topStreak.habit.name : "Heute starten"} />
        <StatTile icon={<Scale size={14} />} label="Gewicht" value={formatNumber(weights.at(-1) ?? null)} unit="kg" caption={weightChange === null ? "Zu wenig Werte" : `${weightChange > 0 ? "+" : ""}${formatNumber(weightChange)} kg im Zeitraum`} />
        <StatTile icon={<Moon size={14} />} label="Schlaf Ø" value={formatNumber(average(valuesOf("sleep")))} unit="Std." caption={`Kalorien Ø ${formatNumber(average(valuesOf("kcal")), 0)} kcal`} />
      </div>

      <Card aria-labelledby="heatmap-heading">
        <CardHeader id="heatmap-heading" title="Jahresübersicht" subtitle="Anteil erledigter Habits pro Tag · Kachel antippen zum Bearbeiten">
          <HeatmapLegend />
        </CardHeader>
        <div className="overflow-x-auto scrollbar-none">
          <div className="min-w-[640px]">
            <Heatmap
              endKey={todayKey}
              weeks={53}
              maxCell={18}
              level={(key) => {
                const day = dayProgress(habits, history, key);
                if (!day.total) return null;
                return day.done === 0 ? 0 : Math.max(1, Math.ceil(day.ratio * 4));
              }}
              describe={(key) => { const day = dayProgress(habits, history, key); return `${day.done} von ${day.total} Habits`; }}
              onSelect={onSelectDay}
            />
          </div>
        </div>
      </Card>

      <Card aria-labelledby="habit-stats-heading">
        <CardHeader id="habit-stats-heading" title="Habits im Detail" subtitle={`Quote der letzten ${days} Tage, gemessen am Ziel pro Woche`} />
        {active.length === 0 ? <p className="text-sm text-muted">Noch keine Habits.</p> : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {active.map((habit) => {
              const Icon = habitIcons[habit.icon];
              const habitRate = completionRate(habit, history, keys);
              const best = bestStreak(habit, history, yearKeys);
              const current = currentStreak(habit, history, todayKey);
              return (
                <li key={habit.id} className="rounded-2xl bg-surface-2 p-3">
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface text-forest"><Icon size={18} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{habit.name}</p>
                      <p className="text-xs text-muted">
                        {habit.weeklyTarget >= 7 ? "Täglich" : `${habit.weeklyTarget}× pro Woche`} · Serie {formatStreak(current)} · Rekord {formatStreak(best)}
                      </p>
                    </div>
                    <p className="text-lg font-semibold tabular-nums text-ink">{habitRate === null ? "—" : `${Math.round(habitRate * 100)}%`}</p>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden="true">
                    <div className="h-full rounded-full bg-forest transition-[width] duration-500" style={{ width: `${Math.round((habitRate ?? 0) * 100)}%` }} />
                  </div>
                  <div className="mt-3">
                    <Heatmap
                      endKey={todayKey}
                      weeks={26}
                      maxCell={14}
                      level={(key) => habitCountsOn(habit, key) ? (isDone(history, habit.id, key) ? 4 : 0) : null}
                      describe={(key) => isDone(history, habit.id, key) ? "erledigt" : "offen"}
                      onSelect={onSelectDay}
                      cellClassName="rounded-[2px]"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {mainMetrics.map(({ field, label, unit, chart, digits }) => {
          const values = valuesOf(field);
          const avg = average(values);
          return (
            <Card key={field} aria-label={label}>
              <CardHeader title={label} subtitle={`${values.length} von ${days} Tagen eingetragen`}>
                <div className="text-right">
                  <p className="text-lg font-semibold tabular-nums text-ink">{formatNumber(values.at(-1) ?? null, digits)}<span className="ml-1 text-xs font-medium text-muted">{unit}</span></p>
                  <p className="text-xs tabular-nums text-muted">Ø {formatNumber(avg, digits)}</p>
                </div>
              </CardHeader>
              <MetricChart points={points(field)} type={chart} unit={unit} digits={digits} average={avg} />
            </Card>
          );
        })}
        <Card aria-label="Makros">
          <CardHeader title="Makros" subtitle="Gramm pro Tag">
            <div className="text-right text-xs tabular-nums text-muted">
              {macroMetrics.map(({ field, short }) => <p key={field}>{short} Ø {formatNumber(average(valuesOf(field)), 0)} g</p>)}
            </div>
          </CardHeader>
          <StackedBarChart
            unit="g"
            series={macroMetrics.map(({ label, color }) => ({ label, color }))}
            points={keys.map((key) => ({
              key,
              label: label(key),
              tooltipLabel: formatters.weekdayDayMonth.format(parseDateKey(key)),
              values: macroMetrics.map(({ field }) => numeric(trackers[key], field)),
            }))}
          />
        </Card>
        {sleepQualityValues.length > 0 && (
          <Card aria-label="Schlafqualität">
            <CardHeader title="Schlafqualität" subtitle="1 = schlecht · 5 = erholt">
              <RatingIcon option={sleepQualityOptions[Math.round(average(sleepQualityValues)!) - 1]} />
            </CardHeader>
            <MetricChart points={points("sleep_quality")} type="bar" unit="" digits={1} average={average(sleepQualityValues)} />
          </Card>
        )}
        {moodValues.length > 0 && (
          <Card aria-label="Stimmung">
            <CardHeader title="Stimmung" subtitle="1 = schlecht · 5 = super">
              <RatingIcon option={moodOptions[Math.round(average(moodValues)!) - 1]} />
            </CardHeader>
            <MetricChart points={points("mood")} type="bar" unit="" digits={1} average={average(moodValues)} />
          </Card>
        )}
      </div>
    </div>
  );
}

function RatingIcon({ option }: { option: RatingOption | undefined }) {
  if (!option) return null;
  return <span title={option.label} className="text-forest"><option.icon size={26} strokeWidth={1.6} aria-label={option.label} /></span>;
}

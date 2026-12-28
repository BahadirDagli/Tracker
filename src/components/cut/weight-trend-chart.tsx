"use client";

import { useState } from "react";
import { niceTicks, smoothPath, Tooltip, useWidth } from "@/components/charts/metric-chart";
import { addDays, averageOver, dayValue, daysBetween, plannedWeight, type CutSettings, type Trackers } from "@/lib/cut";
import { formatNumber, formatters, parseDateKey } from "@/lib/dates";

const HEIGHT = 240;
const PAD = { top: 14, right: 10, bottom: 24, left: 36 };

/** Weigh-ins as dots, their 7-day average as a line, the plan as a dashed line and the target range as a band. */
export function WeightTrendChart({ trackers, settings, from, to, todayKey }: { trackers: Trackers; settings: CutSettings; from: string; to: string; todayKey: string }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const total = Math.max(1, daysBetween(from, to));
  const points = Array.from({ length: total + 1 }, (_, index) => {
    const key = addDays(from, index);
    const past = key <= todayKey;
    return {
      key,
      weight: past ? dayValue(trackers, key, "weight") : null,
      average: past ? averageOver(trackers, key, "weight").value : null,
      plan: key >= settings.startDate ? plannedWeight(settings, key) : null,
    };
  });

  const values = points.flatMap((point) => [point.weight, point.average, point.plan].filter((value): value is number => value !== null));
  const ticks = niceTicks(Math.min(settings.targetMin, ...values) - 0.3, Math.max(settings.targetMax, ...values) + 0.3, 5);
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const innerWidth = Math.max(0, width - PAD.left - PAD.right);
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const xAt = (index: number) => PAD.left + (index / total) * innerWidth;
  const yAt = (value: number) => PAD.top + innerHeight - ((value - low) / (high - low)) * innerHeight;
  const line = (field: "average" | "plan") => points.flatMap((point, index) => point[field] === null ? [] : [{ x: xAt(index), y: yAt(point[field]) }]);
  const average = line("average");
  const plan = line("plan");
  const labelCount = Math.max(2, Math.min(total, Math.floor(innerWidth / 68)));
  const labels = [...new Set(Array.from({ length: labelCount + 1 }, (_, index) => Math.round((index / labelCount) * total)))];
  const hovered = hover === null ? null : points[hover];

  function pick(clientX: number, target: SVGSVGElement) {
    const index = Math.round(((clientX - target.getBoundingClientRect().left - PAD.left) / (innerWidth || 1)) * total);
    setHover(Math.max(0, Math.min(total, index)));
  }

  return (
    <div>
      <div ref={ref} className="relative min-h-[240px] select-none">
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={`Gewichtsverlauf mit 7-Tage-Schnitt und Ziellinie bis ${formatNumber(settings.targetMin)} bis ${formatNumber(settings.targetMax)} kg`}
            onPointerMove={(event) => pick(event.clientX, event.currentTarget)}
            onPointerDown={(event) => pick(event.clientX, event.currentTarget)}
            onPointerLeave={() => setHover(null)}
            className="touch-pan-y overflow-visible"
          >
            <rect x={PAD.left} width={innerWidth} y={yAt(settings.targetMax)} height={Math.max(2, yAt(settings.targetMin) - yAt(settings.targetMax))} fill="var(--sage)" />
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={yAt(tick)} y2={yAt(tick)} stroke="var(--line)" />
                <text x={PAD.left - 6} y={yAt(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="tabular-nums">{formatNumber(tick)}</text>
              </g>
            ))}
            {hover !== null && <line x1={xAt(hover)} x2={xAt(hover)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--muted)" strokeOpacity="0.5" />}
            {plan.length > 1 && <line x1={plan[0].x} y1={plan[0].y} x2={plan.at(-1)!.x} y2={plan.at(-1)!.y} stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="5 4" />}
            {points.map((point, index) => point.weight !== null && <circle key={point.key} cx={xAt(index)} cy={yAt(point.weight)} r="3" fill="var(--muted)" opacity="0.5" />)}
            {average.length > 1 && <path d={smoothPath(average)} fill="none" stroke="var(--chart-1)" strokeWidth="2.5" strokeLinecap="round" />}
            {average.length > 0 && <circle cx={average.at(-1)!.x} cy={average.at(-1)!.y} r="4.5" fill="var(--chart-1)" stroke="var(--surface)" strokeWidth="2" />}
            {labels.map((index) => (
              <text key={index} x={xAt(index)} y={HEIGHT - 6} textAnchor={index === 0 ? "start" : index === total ? "end" : "middle"} fontSize="11" fill="var(--muted)">{formatters.dayMonthNumeric.format(parseDateKey(points[index].key))}</text>
            ))}
          </svg>
        )}
        {hovered && hover !== null && (
          <Tooltip x={xAt(hover)} width={width}>
            <p className="text-muted">{formatters.weekdayDayMonth.format(parseDateKey(hovered.key))}</p>
            {([["Gewicht", hovered.weight], ["7-Tage-Ø", hovered.average], ["Plan", hovered.plan]] as const).map(([label, value]) => value !== null && (
              <p key={label} className="flex justify-between gap-2 tabular-nums text-ink"><span>{label}</span><span className="font-semibold">{formatNumber(value)} kg</span></p>
            ))}
          </Tooltip>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-4 rounded-full bg-forest" />7-Tage-Schnitt</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-muted opacity-60" />Gewogen</span>
        <span className="inline-flex items-center gap-1.5"><i className="w-4 border-t-2 border-dashed border-muted" />Ziellinie</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-4 rounded-sm bg-sage" />Zielbereich</span>
      </div>
    </div>
  );
}

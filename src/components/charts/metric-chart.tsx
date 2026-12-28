"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatNumber } from "@/lib/dates";

export type ChartPoint = { key: string; label: string; tooltipLabel: string; value: number | null };
export type StackPoint = { key: string; label: string; tooltipLabel: string; values: (number | null)[] };

const HEIGHT = 180;
const PAD = { top: 14, right: 8, bottom: 24, left: 36 };

export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Three round tick values that cover [min, max]. */
export function niceTicks(min: number, max: number, count = 4) {
  if (min === max) { min -= 1; max += 1; }
  const rough = (max - min) / (count - 1);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough) ?? rough;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= end + step / 2; value += step) ticks.push(Number(value.toFixed(6)));
  return ticks;
}

/** Smooth path through points (monotone cubic), so the line never overshoots. */
export function smoothPath(points: { x: number; y: number }[]) {
  if (points.length < 2) return "";
  const slopes = points.slice(0, -1).map((point, index) => (points[index + 1].y - point.y) / (points[index + 1].x - point.x || 1));
  const tangents = points.map((_, index) => {
    if (index === 0) return slopes[0];
    if (index === points.length - 1) return slopes[slopes.length - 1];
    const [a, b] = [slopes[index - 1], slopes[index]];
    return a * b <= 0 ? 0 : (a + b) / 2;
  });
  let path = `M${points[0].x},${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const [p0, p1] = [points[index], points[index + 1]];
    const dx = (p1.x - p0.x) / 3;
    path += ` C${p0.x + dx},${p0.y + tangents[index] * dx} ${p1.x - dx},${p1.y - tangents[index + 1] * dx} ${p1.x},${p1.y}`;
  }
  return path;
}

export function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const left = Math.max(4, Math.min(width - 140, x - 70));
  return (
    <div className="pointer-events-none absolute top-0 z-10 w-[136px] rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs shadow-lg" style={{ left }}>
      {children}
    </div>
  );
}

function xLabelIndexes(count: number, width: number) {
  const max = Math.max(2, Math.floor(width / 64));
  const step = Math.max(1, Math.ceil(count / max));
  const indexes = new Set<number>();
  for (let index = count - 1; index >= 0; index -= step) indexes.add(index);
  return indexes;
}

export function MetricChart({
  points,
  type,
  unit,
  digits = 1,
  color = "var(--chart-1)",
  average,
  domainMin,
}: {
  points: ChartPoint[];
  type: "area" | "bar";
  unit: string;
  digits?: number;
  color?: string;
  average: number | null;
  /** Lower bound of the y axis for bars (default 0). */
  domainMin?: number;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const values = points.flatMap((point) => point.value === null ? [] : [point.value]);
  const innerWidth = Math.max(0, width - PAD.left - PAD.right);
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;

  if (!values.length) {
    return <div ref={ref} className="grid h-[180px] place-items-center rounded-2xl bg-surface-2 text-sm text-muted">Noch keine Werte in diesem Zeitraum</div>;
  }

  const rawMin = type === "bar" ? (domainMin ?? 0) : Math.min(...values);
  const rawMax = Math.max(...values);
  const padding = type === "area" ? Math.max((rawMax - rawMin) * 0.15, rawMax * 0.01, 0.5) : 0;
  const ticks = niceTicks(rawMin - padding, rawMax + padding);
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const band = innerWidth / points.length;
  const xAt = (index: number) => PAD.left + band * index + band / 2;
  const yAt = (value: number) => PAD.top + innerHeight - ((value - low) / (high - low || 1)) * innerHeight;
  const valid = points.flatMap((point, index) => point.value === null ? [] : [{ index, x: xAt(index), y: yAt(point.value), value: point.value }]);
  const line = smoothPath(valid);
  const baseline = PAD.top + innerHeight;
  const area = valid.length > 1 ? `${line} L${valid.at(-1)!.x},${baseline} L${valid[0].x},${baseline} Z` : "";
  const labels = xLabelIndexes(points.length, innerWidth);
  const barWidth = Math.max(2, Math.min(28, band - 2));
  const gradientId = `fill-${points[0]?.key}-${type}-${unit}`.replace(/[^a-z0-9-]/gi, "");
  const hovered = hover !== null ? points[hover] : null;

  function pick(clientX: number, target: SVGSVGElement) {
    const rect = target.getBoundingClientRect();
    const index = Math.floor((clientX - rect.left - PAD.left) / band);
    setHover(index >= 0 && index < points.length ? index : null);
  }

  return (
    <div ref={ref} className="relative select-none">
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`Verlauf, Durchschnitt ${average === null ? "—" : formatNumber(average, digits)} ${unit}`}
          onPointerMove={(event) => pick(event.clientX, event.currentTarget)}
          onPointerDown={(event) => pick(event.clientX, event.currentTarget)}
          onPointerLeave={() => setHover(null)}
          className="touch-pan-y overflow-visible"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={yAt(tick)} y2={yAt(tick)} stroke="var(--line)" strokeWidth="1" />
              <text x={PAD.left - 6} y={yAt(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="tabular-nums">{formatNumber(tick, tick % 1 === 0 ? 0 : 1)}</text>
            </g>
          ))}
          {average !== null && (
            <g>
              <line x1={PAD.left} x2={width - PAD.right} y1={yAt(average)} y2={yAt(average)} stroke="var(--muted)" strokeDasharray="4 4" strokeWidth="1" />
              <text x={width - PAD.right} y={yAt(average) - 4} textAnchor="end" fontSize="10" fill="var(--muted)">Ø {formatNumber(average, digits)}</text>
            </g>
          )}
          {hover !== null && <rect x={PAD.left + band * hover} y={PAD.top} width={band} height={innerHeight} fill="var(--ink)" opacity="0.05" rx="4" />}
          {type === "area" ? (
            <>
              {area && <path d={area} fill={`url(#${gradientId})`} />}
              {line && <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />}
              {valid.map((point) => (
                (points.length <= 31 || point.index === hover || point === valid.at(-1)) && (
                  <circle key={point.index} cx={point.x} cy={point.y} r={point.index === hover ? 5 : 3.5} fill={color} stroke="var(--surface)" strokeWidth="2" />
                )
              ))}
            </>
          ) : (
            valid.map((point) => {
              const height = Math.max(2, baseline - point.y);
              const radius = Math.min(4, barWidth / 2, height);
              const x = point.x - barWidth / 2;
              const y = baseline - height;
              return (
                <path
                  key={point.index}
                  d={`M${x},${baseline} V${y + radius} Q${x},${y} ${x + radius},${y} H${x + barWidth - radius} Q${x + barWidth},${y} ${x + barWidth},${y + radius} V${baseline} Z`}
                  fill={color}
                  opacity={hover === null || hover === point.index ? 1 : 0.55}
                />
              );
            })
          )}
          {points.map((point, index) => labels.has(index) && (
            <text key={point.key} x={xAt(index)} y={HEIGHT - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{point.label}</text>
          ))}
        </svg>
      )}
      {hovered && hover !== null && (
        <Tooltip x={xAt(hover)} width={width}>
          <p className="text-muted">{hovered.tooltipLabel}</p>
          <p className="font-semibold tabular-nums text-ink">{hovered.value === null ? "kein Eintrag" : `${formatNumber(hovered.value, digits)} ${unit}`}</p>
        </Tooltip>
      )}
    </div>
  );
}

/** Stacked bars, e.g. protein / carbs / fat per day. */
export function StackedBarChart({
  points,
  series,
  unit,
}: {
  points: StackPoint[];
  series: readonly { label: string; color: string }[];
  unit: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const totals = points.map((point) => point.values.reduce<number>((sum, value) => sum + (value ?? 0), 0));
  const innerWidth = Math.max(0, width - PAD.left - PAD.right);
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;

  if (!totals.some((total) => total > 0)) {
    return <div ref={ref} className="grid h-[180px] place-items-center rounded-2xl bg-surface-2 text-sm text-muted">Noch keine Werte in diesem Zeitraum</div>;
  }

  const ticks = niceTicks(0, Math.max(...totals));
  const high = ticks[ticks.length - 1];
  const band = innerWidth / points.length;
  const barWidth = Math.max(2, Math.min(28, band - 2));
  const baseline = PAD.top + innerHeight;
  const yAt = (value: number) => baseline - (value / (high || 1)) * innerHeight;
  const labels = xLabelIndexes(points.length, innerWidth);
  const hovered = hover !== null ? points[hover] : null;

  return (
    <div ref={ref} className="relative select-none">
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label="Makros pro Tag"
          onPointerMove={(event) => { const rect = event.currentTarget.getBoundingClientRect(); const index = Math.floor((event.clientX - rect.left - PAD.left) / band); setHover(index >= 0 && index < points.length ? index : null); }}
          onPointerLeave={() => setHover(null)}
          className="touch-pan-y overflow-visible"
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={yAt(tick)} y2={yAt(tick)} stroke="var(--line)" />
              <text x={PAD.left - 6} y={yAt(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{formatNumber(tick, 0)}</text>
            </g>
          ))}
          {points.map((point, index) => {
            const x = PAD.left + band * index + (band - barWidth) / 2;
            let offset = 0;
            const segments = point.values.map((value, seriesIndex) => {
              if (!value) return null;
              const y0 = yAt(offset);
              offset += value;
              const y1 = yAt(offset);
              // 2px gap between stacked segments.
              const height = Math.max(1, y0 - y1 - (offset > value ? 2 : 0));
              return <rect key={seriesIndex} x={x} y={y1} width={barWidth} height={height} rx={Math.min(3, barWidth / 3)} fill={series[seriesIndex].color} />;
            });
            return <g key={point.key} opacity={hover === null || hover === index ? 1 : 0.55}>{segments}</g>;
          })}
          {points.map((point, index) => labels.has(index) && (
            <text key={point.key} x={PAD.left + band * index + band / 2} y={HEIGHT - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{point.label}</text>
          ))}
        </svg>
      )}
      {hovered && hover !== null && (
        <Tooltip x={PAD.left + band * hover + band / 2} width={width}>
          <p className="text-muted">{hovered.tooltipLabel}</p>
          {series.map((entry, index) => (
            <p key={entry.label} className="flex items-center justify-between gap-2 tabular-nums text-ink">
              <span className="flex items-center gap-1"><i className="size-2 rounded-full" style={{ background: entry.color }} />{entry.label}</span>
              <span className="font-semibold">{hovered.values[index] === null ? "—" : `${formatNumber(hovered.values[index], 0)} ${unit}`}</span>
            </p>
          ))}
        </Tooltip>
      )}
      <div className="mt-2 flex flex-wrap gap-3">
        {series.map((entry) => (
          <span key={entry.label} className="inline-flex items-center gap-1.5 text-xs text-muted"><i className="size-2.5 rounded-sm" style={{ background: entry.color }} />{entry.label}</span>
        ))}
      </div>
    </div>
  );
}

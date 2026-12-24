"use client";

import { useState } from "react";
import { useWidth } from "@/components/charts/metric-chart";
import { formatNumber, formatters, getDateKey, getWeekdayAbbreviation } from "@/lib/dates";
import { levelAt, MIN_STIMULUS_SETS, phaseAt, phaseInfo, phaseSegments, type MuscleState } from "@/lib/muscles";

const HEIGHT = 210;
const PAD = { top: 20, right: 8, bottom: 40, left: 8 };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DAYS_BACK = 9;
const DAYS_AHEAD = 5;

/** Midnights inside the range, stepping by calendar day so clock changes do not matter. */
function midnights(from: number, to: number) {
  const day = new Date(from);
  day.setHours(24, 0, 0, 0);
  const result: Date[] = [];
  while (day.getTime() < to) {
    result.push(new Date(day));
    day.setDate(day.getDate() + 1);
  }
  return result;
}

/** Supercompensation curve of one muscle: the last days with their sessions, and the forecast. */
export function RecoveryChart({ state, now }: { state: MuscleState; now: number }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const from = now - DAYS_BACK * DAY;
  const to = now + DAYS_AHEAD * DAY;
  const innerWidth = Math.max(1, width - PAD.left - PAD.right);
  const bottom = HEIGHT - PAD.bottom;
  const xAt = (time: number) => PAD.left + ((time - from) / (to - from)) * innerWidth;
  const yAt = (level: number) => PAD.top + ((0.7 - level) / 1.75) * (bottom - PAD.top);
  const baseline = yAt(0);

  const segments = [...phaseSegments(state.cycles, from, now).map((segment) => ({ ...segment, future: false })), ...phaseSegments(state.cycles, now, to).map((segment) => ({ ...segment, future: true }))];
  const curve = (start: number, end: number) => {
    const steps = Math.max(1, Math.ceil((end - start) / (2 * HOUR)));
    return Array.from({ length: steps + 1 }, (_, index) => {
      // The last point stays just inside this segment: a new session begins exactly at `end`.
      const time = Math.min(start + ((end - start) * index) / steps, end - 1);
      return `${xAt(time).toFixed(1)},${yAt(levelAt(state.cycles, time)).toFixed(1)}`;
    });
  };
  const days = midnights(from, to);
  const dayWidth = innerWidth / (DAYS_BACK + DAYS_AHEAD);
  const labelStep = dayWidth < 34 ? 2 : 1;
  const loads = state.loads.filter((load) => load.at >= from && load.at <= now);
  const hoverTime = hover === null ? null : from + ((hover - PAD.left) / innerWidth) * (to - from);
  const nearLoads = hoverTime === null ? [] : loads.filter((load) => Math.abs(load.at - hoverTime) < 8 * HOUR);
  const hoverPhase = hoverTime === null ? null : phaseInfo[phaseAt(state.cycles, hoverTime)];

  return (
    <div ref={ref} className="relative min-h-[210px] select-none">
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`Superkompensation ${state.label}: aktuell ${phaseInfo[state.phase].label}`}
          onPointerMove={(event) => { const x = event.clientX - event.currentTarget.getBoundingClientRect().left; setHover(Math.max(PAD.left, Math.min(width - PAD.right, x))); }}
          onPointerLeave={() => setHover(null)}
          className="touch-pan-y"
        >
          {days.map((day, index) => (
            <g key={day.getTime()}>
              <line x1={xAt(day.getTime())} x2={xAt(day.getTime())} y1={PAD.top} y2={bottom} stroke="var(--line)" />
              {index % labelStep === 0 && xAt(day.getTime()) + dayWidth / 2 < width - 10 && (
                <text x={xAt(day.getTime()) + dayWidth / 2} y={HEIGHT - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
                  {getWeekdayAbbreviation(day)}{dayWidth >= 44 ? ` ${day.getDate()}.` : ""}
                </text>
              )}
            </g>
          ))}
          {segments.filter((segment) => segment.phase !== "none").map((segment) => {
            const points = curve(segment.from, segment.to);
            const color = phaseInfo[segment.phase].color;
            return (
              <g key={segment.from}>
                <path d={`M${xAt(segment.from)},${baseline} L${points.join(" L")} L${xAt(segment.to)},${baseline} Z`} fill={color} opacity={segment.future ? 0.16 : 0.28} />
                <path d={`M${points.join(" L")}`} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeDasharray={segment.future ? "4 5" : undefined} />
              </g>
            );
          })}
          <line x1={PAD.left} x2={width - PAD.right} y1={baseline} y2={baseline} stroke="var(--muted)" strokeWidth="1" />
          <text x={PAD.left + 2} y={baseline - 5} fontSize="11" fill="var(--muted)">Ausgangsniveau</text>
          <line x1={xAt(now)} x2={xAt(now)} y1={PAD.top - 4} y2={bottom} stroke="var(--ink)" strokeWidth="1.5" />
          <text x={xAt(now)} y={11} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--ink)">Jetzt</text>
          {loads.map((load) => {
            const counts = load.sets >= MIN_STIMULUS_SETS;
            return <circle key={load.id} cx={xAt(load.at)} cy={bottom + 9} r={counts ? 4.5 : 3.5} fill={counts ? "var(--ink)" : "var(--surface)"} stroke={counts ? "var(--surface)" : "var(--muted)"} strokeWidth="1.5" />;
          })}
          {hover !== null && <line x1={hover} x2={hover} y1={PAD.top} y2={bottom} stroke="var(--muted)" strokeDasharray="2 3" />}
        </svg>
      )}
      {hover !== null && hoverTime !== null && hoverPhase && (
        <div className="pointer-events-none absolute top-0 z-10 w-44 rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs shadow-lg" style={{ left: hover > width / 2 ? Math.max(0, hover - 188) : Math.min(width - 176, hover + 12) }}>
          <p className="text-muted">{formatters.weekdayDayMonth.format(new Date(hoverTime))}{getDateKey(new Date(hoverTime)) === getDateKey(new Date(now)) ? " (heute)" : ""}</p>
          <p className="flex items-center gap-1.5 font-semibold text-ink"><i className="size-2 shrink-0 rounded-full" style={{ background: hoverPhase.color }} />{hoverPhase.label}</p>
          {nearLoads.map((load) => <p key={load.id} className="text-ink">{load.title}: {formatNumber(load.sets, 1)} Sätze</p>)}
        </div>
      )}
    </div>
  );
}

import { formatters, getDateKey, parseDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

/** Days of the last `weeks` weeks, Monday first, ending with the week that contains `endKey`. */
export function heatmapWeeks(endKey: string, weeks: number) {
  const end = parseDateKey(endKey);
  const monday = new Date(end);
  monday.setDate(end.getDate() - ((end.getDay() + 6) % 7) - (weeks - 1) * 7);
  return Array.from({ length: weeks }, (_, week) => Array.from({ length: 7 }, (_, day) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + week * 7 + day);
    return getDateKey(date);
  }));
}

/**
 * GitHub-style grid: one column per week, one cell per day.
 * `level` returns 0–4, or null for days that do not count (future, before start).
 */
export function Heatmap({
  endKey,
  weeks,
  level,
  describe,
  onSelect,
  cellClassName,
  maxCell,
}: {
  endKey: string;
  weeks: number;
  level: (dateKey: string) => number | null;
  describe: (dateKey: string) => string;
  onSelect?: (dateKey: string) => void;
  cellClassName?: string;
  /** Largest cell size in px, so short ranges do not turn into huge tiles. */
  maxCell?: number;
}) {
  if (!endKey) return null;
  const columns = heatmapWeeks(endKey, weeks);
  return (
    <div className="flex gap-[3px]" role="grid" aria-label="Verlauf als Kacheln" style={maxCell ? { maxWidth: weeks * (maxCell + 3) } : undefined}>
      {columns.map((column) => (
        <div key={column[0]} className="flex flex-1 flex-col gap-[3px]" role="row">
          {column.map((dateKey) => {
            const value = dateKey > endKey ? null : level(dateKey);
            const label = `${formatters.weekdayDayMonth.format(parseDateKey(dateKey))}: ${describe(dateKey)}`;
            const style = { background: value === null ? "transparent" : `var(--heat-${value})` };
            return onSelect && value !== null ? (
              <button key={dateKey} type="button" role="gridcell" title={label} aria-label={label} onClick={() => onSelect(dateKey)} className={cn("aspect-square w-full rounded-[3px] transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest", cellClassName)} style={style} />
            ) : (
              <span key={dateKey} role="gridcell" title={value === null ? undefined : label} aria-label={value === null ? undefined : label} className={cn("aspect-square w-full rounded-[3px]", value === null && "border border-dashed border-line/60", cellClassName)} style={style} />
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function HeatmapLegend() {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted">
      weniger
      {[0, 1, 2, 3, 4].map((step) => <i key={step} className="size-2.5 rounded-[2px]" style={{ background: `var(--heat-${step})` }} />)}
      mehr
    </span>
  );
}

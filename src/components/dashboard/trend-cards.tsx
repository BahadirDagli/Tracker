import type { WeekDay } from "@/lib/local-store";
import { macroMetrics, type TrackerField } from "@/lib/tracker-config";

/** Bar height in percent, scaled between the week's lowest and highest value. */
function getTrendHeight(values: string[], index: number) {
  const numericValues = values.map((value) => value.trim() === "" ? null : Number(value));
  const current = numericValues[index];
  const filled = numericValues.filter((value): value is number => value !== null && Number.isFinite(value));
  if (current === null || current === undefined || !Number.isFinite(current) || filled.length === 0) return 0;

  const min = Math.min(...filled);
  const max = Math.max(...filled);
  return max === min ? 68 : 24 + ((current - min) / (max - min)) * 68;
}

export function MetricTrendCard({
  field,
  label,
  unit,
  week,
}: {
  field: TrackerField;
  label: string;
  unit: string;
  week: WeekDay[];
}) {
  const values = week.map((day) => day.values[field]);
  const todayValue = week.find((day) => day.isToday)?.values[field] ?? "";

  return (
    <article className="rounded-2xl border border-line bg-white p-4">
      <div className="mb-4 flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{label}</h3>
        <p className="text-right text-sm font-semibold tabular-nums text-forest">
          {todayValue || "—"}<span className="ml-1 text-[10px] font-medium text-muted">{unit}</span>
        </p>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {week.map((day, index) => {
          const value = values[index];
          const height = getTrendHeight(values, index);
          return (
            <div key={day.key} className="flex min-w-0 flex-col items-center gap-2">
              <div className="flex h-12 w-full items-end" title={`${day.weekday} ${day.dayNumber}: ${value || "keine Angabe"} ${unit}`}>
                <span
                  aria-hidden="true"
                  className={`w-full rounded-t-md ${value ? "bg-forest/75" : "bg-mist"}`}
                  style={{ height: value ? `${height}%` : "3px" }}
                />
              </div>
              <span className={`text-[9px] ${day.isToday ? "font-semibold text-forest" : "text-muted"}`}>{day.weekday}</span>
            </div>
          );
        })}
      </div>
    </article>
  );
}

export function MacroTrendCard({ week }: { week: WeekDay[] }) {
  return (
    <article className="col-span-2 rounded-2xl border border-line bg-white p-4 lg:col-span-3">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink">Makros</h3>
        <span className="text-[10px] text-muted">Gramm pro Tag</span>
      </div>
      <div className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] gap-x-1.5 gap-y-3 sm:gap-x-2">
        <span aria-hidden="true" />
        {week.map((day) => (
          <span key={day.key} className={`text-center text-[9px] ${day.isToday ? "font-semibold text-forest" : "text-muted"}`}>{day.weekday}</span>
        ))}
        {macroMetrics.map(({ field, label }) => {
          const values = week.map((day) => day.values[field]);
          return (
            <div key={field} className="contents">
              <span className="flex items-center truncate text-[10px] text-muted sm:text-xs">{label}</span>
              {week.map((day, index) => {
                const value = values[index];
                const height = getTrendHeight(values, index);
                return (
                  <span key={day.key} className="flex min-w-0 flex-col items-center justify-end gap-1" title={`${label} · ${day.weekday} ${day.dayNumber}: ${value || "keine Angabe"} g`}>
                    <span className="max-w-full truncate text-[8px] tabular-nums text-muted">{value || "—"}</span>
                    <span className="flex h-5 w-full items-end">
                      <span aria-hidden="true" className={`w-full rounded-t-sm ${value ? "bg-forest/75" : "bg-mist"}`} style={{ height: value ? `${height}%` : "2px" }} />
                    </span>
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>
    </article>
  );
}


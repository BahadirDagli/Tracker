"use client";

import { useRef } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { ProgressRing } from "@/components/ui/card";
import { formatters, getDateKey, getWeekdayAbbreviation, parseDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

function shift(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + days);
  return getDateKey(date);
}

export function relativeDayLabel(dateKey: string, todayKey: string) {
  if (!dateKey) return "Heute";
  if (dateKey === todayKey) return "Heute";
  if (dateKey === shift(todayKey, -1)) return "Gestern";
  if (dateKey === shift(todayKey, 1)) return "Morgen";
  return formatters.weekdayDayMonth.format(parseDateKey(dateKey));
}

/**
 * Header of the day view: previous / next day, a date picker and a strip with
 * the selected week. Swiping left or right on phones changes the day.
 */
export function DayNavigator({
  dayKey,
  todayKey,
  onChange,
  progressFor,
}: {
  dayKey: string;
  todayKey: string;
  onChange: (dateKey: string) => void;
  progressFor: (dateKey: string) => number;
}) {
  const dateInput = useRef<HTMLInputElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const isToday = dayKey === todayKey;
  const canGoForward = dayKey < todayKey;
  const date = parseDateKey(dayKey || todayKey || "2000-01-01");
  const mondayOffset = (date.getDay() + 6) % 7;
  const weekKeys = Array.from({ length: 7 }, (_, index) => shift(dayKey || todayKey, index - mondayOffset));

  function go(days: number) {
    const next = shift(dayKey, days);
    if (next > todayKey) return;
    onChange(next);
  }

  function openPicker() {
    const input = dateInput.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  }

  return (
    <div
      className="rounded-3xl border border-line bg-surface p-3 shadow-card sm:p-4"
      onTouchStart={(event) => { touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
      onTouchEnd={(event) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start) return;
        const dx = event.changedTouches[0].clientX - start.x;
        const dy = event.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx > 0 ? -1 : 1);
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => go(-1)} aria-label="Vorheriger Tag" className="grid size-11 shrink-0 place-items-center rounded-2xl text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
          <ChevronLeft size={22} />
        </button>
        <div className="relative min-w-0 flex-1 text-center">
          <button type="button" onClick={openPicker} className="group inline-flex max-w-full flex-col items-center rounded-2xl px-3 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest" aria-label="Datum auswählen">
            <span className="flex items-center gap-1.5 text-xl font-semibold tracking-tight text-ink sm:text-2xl">
              {relativeDayLabel(dayKey, todayKey)}
              <CalendarDays size={16} className="text-muted transition-colors group-hover:text-forest" />
            </span>
            <span className="truncate text-xs text-muted">{dayKey ? formatters.weekdayFullDate.format(date) : ""}</span>
          </button>
          <input
            ref={dateInput}
            type="date"
            value={dayKey}
            max={todayKey}
            onChange={(event) => { if (event.target.value && event.target.value <= todayKey) onChange(event.target.value); }}
            className="pointer-events-none absolute inset-0 opacity-0"
            tabIndex={-1}
            aria-hidden="true"
          />
        </div>
        <button type="button" onClick={() => go(1)} disabled={!canGoForward} aria-label="Nächster Tag" className="grid size-11 shrink-0 place-items-center rounded-2xl text-ink transition-colors hover:bg-surface-2 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
          <ChevronRight size={22} />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1">
        {weekKeys.map((key) => {
          const day = parseDateKey(key);
          const selected = key === dayKey;
          const future = key > todayKey;
          return (
            <button
              key={key}
              type="button"
              disabled={future}
              onClick={() => onChange(key)}
              aria-pressed={selected}
              aria-label={formatters.weekdayFullDate.format(day)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-2xl py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest disabled:opacity-35",
                selected ? "bg-sage" : "hover:bg-surface-2",
              )}
            >
              <span className={cn("text-[11px] font-medium", selected ? "text-forest" : "text-muted")}>{getWeekdayAbbreviation(day)}</span>
              <ProgressRing value={future ? 0 : progressFor(key)} size={34} stroke={3}>
                <span className={cn("text-xs font-semibold tabular-nums", key === todayKey ? "text-forest" : "text-ink")}>{day.getDate()}</span>
              </ProgressRing>
            </button>
          );
        })}
      </div>

      {!isToday && todayKey && (
        <div className="mt-2 flex justify-center">
          <button type="button" onClick={() => onChange(todayKey)} className="rounded-full bg-forest px-3 py-1 text-xs font-semibold text-forest-contrast hover:bg-forest/90">
            Zurück zu heute
          </button>
        </div>
      )}
    </div>
  );
}

export { shift as shiftDateKey };

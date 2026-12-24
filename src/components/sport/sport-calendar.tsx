"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Dumbbell, Hand, Mountain, PersonStanding, type LucideIcon } from "lucide-react";
import { monthGridRange } from "@/components/calendar/calendar-view";
import { SegmentedControl } from "@/components/ui/card";
import { formatIsoWeek, formatters, getDateKey, getIsoWeekStart, getIsoWeekValue, getMonthKey, parseDateKey } from "@/lib/dates";
import { notifyChange, readStorage, subscribeToChanges, writeStorage } from "@/lib/local-store";
import { sportKinds, type SportEntry, type SportKind } from "@/lib/sport";
import { cn } from "@/lib/utils";

const RANGE_KEY = "daymark-sport-calendar-range";
const MAX_CHIPS = 4;

type Range = "week" | "month";

const kindIcons: Record<SportKind, LucideIcon> = { gym: Dumbbell, boulder: Mountain, finger: Hand, mobility: PersonStanding };

function readRange(): Range {
  return readStorage(RANGE_KEY) === "week" ? "week" : "month";
}

function shiftKey(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + days);
  return getDateKey(date);
}

function weekStartOf(dateKey: string) {
  return getIsoWeekStart(getIsoWeekValue(dateKey)) ?? dateKey;
}

/** Week or month grid with every sport session. Shared by the gym and climbing pages. */
export function SportCalendar({ entries, todayKey }: { entries: SportEntry[]; todayKey: string }) {
  const range = useSyncExternalStore(subscribeToChanges, readRange, () => "month" as const);
  /** Any day inside the visible period; null follows today. */
  const [anchor, setAnchor] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [filter, setFilter] = useState<SportKind | "all">("all");

  const anchorKey = anchor ?? todayKey;
  const monthKey = anchorKey.slice(0, 7);
  const weekStart = weekStartOf(anchorKey);
  const grid = range === "month" ? monthGridRange(monthKey) : { from: weekStart, days: 7 };
  const days = Array.from({ length: grid.days }, (_, index) => shiftKey(grid.from, index));
  const inPeriod = (key: string) => range === "month" ? key.slice(0, 7) === monthKey : key >= weekStart && key <= shiftKey(weekStart, 6);
  const isCurrent = inPeriod(todayKey);

  const byDay = useMemo(() => {
    const map = new Map<string, SportEntry[]>();
    for (const entry of entries) {
      if (filter !== "all" && entry.kind !== filter) continue;
      map.set(entry.dateKey, [...(map.get(entry.dateKey) ?? []), entry]);
    }
    return map;
  }, [entries, filter]);

  const periodEntries = entries.filter((entry) => inPeriod(entry.dateKey));
  const activeDays = days.filter((key) => inPeriod(key) && byDay.has(key)).length;
  const selectedEntries = selectedKey ? byDay.get(selectedKey) ?? [] : [];

  function changeRange(next: Range) {
    if (selectedKey) setAnchor(selectedKey);
    writeStorage(RANGE_KEY, next);
    notifyChange();
  }

  function move(offset: number) {
    const date = parseDateKey(anchorKey);
    setAnchor(range === "month" ? `${getMonthKey(new Date(date.getFullYear(), date.getMonth() + offset, 1))}-01` : shiftKey(weekStart, offset * 7));
    setSelectedKey(null);
  }

  const title = range === "month" ? formatters.monthYear.format(parseDateKey(`${monthKey}-01`)) : formatIsoWeek(weekStart);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => move(-1)} aria-label={range === "month" ? "Vorheriger Monat" : "Vorherige Woche"} className="grid size-9 place-items-center rounded-full text-ink hover:bg-surface-2"><ChevronLeft size={18} /></button>
          <p aria-live="polite" className="min-w-28 text-center text-sm font-semibold text-ink">{title}</p>
          <button type="button" onClick={() => move(1)} disabled={isCurrent} aria-label={range === "month" ? "Nächster Monat" : "Nächste Woche"} className="grid size-9 place-items-center rounded-full text-ink hover:bg-surface-2 disabled:opacity-30"><ChevronRight size={18} /></button>
          {!isCurrent && <button type="button" onClick={() => { setAnchor(null); setSelectedKey(null); }} className="px-1 text-xs font-medium text-forest hover:underline">Heute</button>}
        </div>
        <SegmentedControl label="Zeitraum" value={range} options={[["week", "Woche"], ["month", "Monat"]] as const} onChange={changeRange} />
      </div>

      <div role="group" aria-label="Nach Sportart filtern" className="mb-3 flex flex-wrap gap-1.5">
        {([{ id: "all", label: "Alle" }, ...sportKinds] as const).map(({ id, label }) => {
          const count = id === "all" ? periodEntries.length : periodEntries.filter((entry) => entry.kind === id).length;
          const Icon = id === "all" ? null : kindIcons[id];
          return (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium", filter === id ? "border-forest bg-sage text-forest" : "border-line text-muted hover:text-ink")}>
              {Icon && <Icon size={12} />}{label}<span className="tabular-nums opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-1 sm:gap-1.5">
        {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((day) => (
          <span key={day} className="text-center text-[11px] font-semibold text-muted">{day}</span>
        ))}
        {days.map((key) => {
          const items = byDay.get(key) ?? [];
          const shown = items.length > MAX_CHIPS ? items.slice(0, MAX_CHIPS - 1) : items;
          const isToday = key === todayKey;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedKey(selectedKey === key ? null : key)}
              aria-pressed={selectedKey === key}
              aria-label={`${formatters.weekdayFullDate.format(parseDateKey(key))}: ${items.map((item) => item.short).join(", ") || "kein Sport"}`}
              className={cn(
                "flex min-h-16 min-w-0 flex-col items-stretch gap-0.5 rounded-xl border p-0.5 pb-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest sm:p-1",
                isToday ? "bg-sage" : "bg-surface-2",
                selectedKey === key ? "border-forest" : "border-transparent hover:border-line",
                !inPeriod(key) && "opacity-40",
              )}
            >
              <span className={cn("text-center text-[11px] font-semibold tabular-nums", isToday ? "text-forest" : "text-muted")}>{Number(key.slice(8))}</span>
              {shown.map((item) => {
                const Icon = kindIcons[item.kind];
                return (
                  <span key={item.id} className="flex h-4 min-w-0 items-center justify-center gap-1 rounded-md px-0.5 text-[10px] font-semibold text-white" style={{ background: item.color }}>
                    {item.kind !== "gym" && <Icon size={11} className="shrink-0" />}
                    <span className={cn("sm:hidden", item.kind !== "gym" && "hidden")}>{item.short.slice(0, 4)}</span>
                    <span className="hidden truncate sm:block">{item.short}</span>
                  </span>
                );
              })}
              {items.length > shown.length && <span className="text-center text-[10px] leading-4 text-muted">+{items.length - shown.length}</span>}
            </button>
          );
        })}
      </div>

      {selectedKey ? (
        <div className="mt-3 rounded-2xl bg-surface-2 px-4 py-3">
          <p className="text-xs font-semibold text-muted">{formatters.weekdayFullDate.format(parseDateKey(selectedKey))}</p>
          {selectedEntries.length ? (
            <ul className="mt-2 grid gap-2">
              {selectedEntries.map((entry) => {
                const Icon = kindIcons[entry.kind];
                return (
                  <li key={entry.id} className="flex min-w-0 items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg text-white" style={{ background: entry.color }}><Icon size={15} /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{entry.title}</span>
                      <span className="block text-xs text-muted">{entry.detail}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="mt-1 text-sm text-muted">{filter === "all" ? "Kein Sport an diesem Tag." : "Nichts in dieser Sportart an diesem Tag."}</p>}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted">{activeDays} {activeDays === 1 ? "aktiver Tag" : "aktive Tage"} · Tippe auf einen Tag für Details</p>
      )}
    </div>
  );
}

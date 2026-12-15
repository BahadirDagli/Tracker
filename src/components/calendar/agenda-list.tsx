"use client";

import { useState, type FormEvent } from "react";
import { CalendarClock, MapPin, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AgendaItem } from "@/lib/agenda";
import { EVENT_TITLE_MAX, type CalendarEvent } from "@/lib/local-store";
import { cn } from "@/lib/utils";

export function AgendaList({
  items,
  dateKey,
  onAdd,
  onDelete,
  compact = false,
  emptyText = "Keine Termine.",
}: {
  items: AgendaItem[];
  dateKey: string;
  onAdd: (event: CalendarEvent) => void;
  onDelete: (eventId: string) => void;
  compact?: boolean;
  emptyText?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [location, setLocation] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim().slice(0, EVENT_TITLE_MAX);
    if (!trimmed) return;
    onAdd({
      id: crypto.randomUUID(),
      title: trimmed,
      dateKey,
      startTime: allDay ? null : startTime || null,
      endTime: allDay || !endTime || endTime <= startTime ? null : endTime,
      location: location.trim(),
      createdAt: new Date().toISOString(),
    });
    setTitle("");
    setLocation("");
    setAdding(false);
  }

  return (
    <div>
      {items.length === 0 && !adding && <p className={cn("text-sm text-muted", compact ? "py-1" : "py-3")}>{emptyText}</p>}
      {items.length > 0 && (
        <ul className="grid grid-cols-1 gap-1.5">
          {items.map((item) => (
            <li key={item.key} className="flex min-w-0 items-start gap-3 rounded-2xl bg-surface-2 px-3 py-2.5">
              <span className="mt-0.5 w-1 shrink-0 self-stretch rounded-full" style={{ background: item.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words text-sm font-semibold leading-snug text-ink">{item.title}</span>
                <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted">
                  <span className="tabular-nums">{item.timeLabel}</span>
                  {item.location && <span className="inline-flex min-w-0 max-w-full items-center gap-0.5"><MapPin size={11} className="shrink-0" /><span className="truncate">{item.location}</span></span>}
                  {item.source === "feed" && <span className="truncate">· {item.sourceName}</span>}
                </span>
              </span>
              {item.eventId && (
                <button type="button" onClick={() => onDelete(item.eventId!)} aria-label={`Termin löschen: ${item.title}`} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-red-500/10 hover:text-red-600">
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <form onSubmit={submit} className="mt-2 grid gap-2 rounded-2xl border border-line p-3">
          <input autoFocus required maxLength={EVENT_TITLE_MAX} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Titel, z. B. Zahnarzt" aria-label="Titel des Termins" className="h-10 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest sm:text-sm" />
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.target.checked)} className="size-4 accent-[var(--forest)]" />
              Ganztägig
            </label>
            {!allDay && (
              <>
                <input type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} aria-label="Beginn" className="h-10 rounded-xl border border-line bg-surface px-2 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-forest" />
                <span className="text-muted">–</span>
                <input type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} aria-label="Ende" className="h-10 rounded-xl border border-line bg-surface px-2 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-forest" />
              </>
            )}
          </div>
          <input maxLength={120} value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Ort (optional)" aria-label="Ort" className="h-10 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest sm:text-sm" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>Abbrechen</Button>
            <Button type="submit" variant="primary" size="sm" disabled={!title.trim()}>Speichern</Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-forest hover:bg-sage">
          <Plus size={14} />Termin hinzufügen
        </button>
      )}
    </div>
  );
}

export function AgendaIcon() {
  return <CalendarClock size={16} />;
}

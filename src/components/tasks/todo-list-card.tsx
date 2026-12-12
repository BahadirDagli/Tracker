"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CalendarDays, CalendarRange, Check, Clock3, ListTodo, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatIsoWeek, formatters, getIsoWeekStart, getIsoWeekValue, isDateKeyFormat, parseDateKey } from "@/lib/dates";
import type { TodoItem, TodoScope } from "@/lib/local-store";

type TodoListView = TodoScope | "overdue";

function ScopeTab({ active, onSelect, children }: { active: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onSelect} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${active ? "bg-forest text-forest-contrast" : "text-muted hover:text-ink"}`}>
      {children}
    </button>
  );
}

export function TodoListCard({
  todos,
  selectedDayKey,
  onSelectDay,
  onAdd,
  onToggle,
  onDelete,
  onReschedule,
  cloudReady,
  cloudConfigured,
  signedIn,
  todayKey,
  currentWeekStart,
}: {
  todos: TodoItem[];
  selectedDayKey: string;
  onSelectDay: (key: string) => void;
  onAdd: (item: TodoItem) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onReschedule: (item: TodoItem) => void;
  cloudReady: boolean;
  cloudConfigured: boolean;
  signedIn: boolean;
  todayKey: string;
  currentWeekStart: string;
}) {
  const [scope, setScope] = useState<TodoListView>("day");
  const [title, setTitle] = useState("");
  const [weekSelection, setWeekSelection] = useState<{ dateKey: string; value: string } | null>(null);
  const weekValue = selectedDayKey
    ? weekSelection?.dateKey === selectedDayKey ? weekSelection.value : getIsoWeekValue(selectedDayKey)
    : "";

  const weekStart = getIsoWeekStart(weekValue);
  const overdueTodos = todos.filter((item) => !item.completed && (
    (item.scope === "day" && item.dateKey !== null && item.dateKey < todayKey) ||
    (item.scope === "week" && item.weekStart !== null && item.weekStart < currentWeekStart)
  ));
  const visibleTodos = (scope === "overdue"
    ? overdueTodos
    : todos.filter((item) => scope === "day" ? item.scope === "day" && item.dateKey === selectedDayKey : item.scope === "week" && item.weekStart === weekStart))
    .sort((first, second) => Number(first.completed) - Number(second.completed) || first.createdAt.localeCompare(second.createdAt));
  const openCount = visibleTodos.filter((item) => !item.completed).length;
  const scopeLabel = scope === "overdue"
    ? "Offene Aufgaben mit vergangenem Termin"
    : scope === "day" && selectedDayKey
    ? formatters.weekdayFullDate.format(parseDateKey(selectedDayKey))
    : scope === "week" && weekStart ? formatIsoWeek(weekStart) : "Datum auswählen";

  function submitTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || trimmedTitle.length > 160) return;
    if (scope === "overdue") return;
    if (scope === "day" && !isDateKeyFormat(selectedDayKey)) return;
    if (scope === "week" && !weekStart) return;
    onAdd({
      id: crypto.randomUUID(),
      title: trimmedTitle,
      scope,
      dateKey: scope === "day" ? selectedDayKey : null,
      weekStart: scope === "week" ? weekStart : null,
      completed: false,
      createdAt: new Date().toISOString(),
    });
    setTitle("");
  }

  const storageLabel = cloudReady
    ? "Geräteübergreifend synchronisiert"
    : signedIn
      ? "Lokal gespeichert · Cloud-Setup fehlt"
      : cloudConfigured
        ? "Lokal gespeichert · Anmeldung zum Synchronisieren"
        : "Lokal auf diesem Gerät gespeichert";

  return (
    <article className="rounded-3xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-forest"><ListTodo size={17} /><h3 className="text-sm font-semibold text-ink">Aufgabenliste</h3></div>
          <p className="mt-1 text-[10px] text-muted sm:text-xs">Plane Aufgaben für einen Tag oder eine ganze Woche.</p>
        </div>
        <span className="rounded-full bg-sage px-2.5 py-1 text-[10px] font-semibold text-forest">{openCount} offen</span>
      </div>

      <div role="tablist" aria-label="Aufgaben-Zeitraum" className="mb-3 inline-flex rounded-full border border-line bg-mist/60 p-1">
        <ScopeTab active={scope === "day"} onSelect={() => setScope("day")}><CalendarDays size={14} />Tag</ScopeTab>
        <ScopeTab active={scope === "week"} onSelect={() => setScope("week")}><CalendarRange size={14} />Woche</ScopeTab>
        <ScopeTab active={scope === "overdue"} onSelect={() => setScope("overdue")}><Clock3 size={14} />Überfällig{overdueTodos.length > 0 && <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[9px] ${scope === "overdue" ? "bg-surface/20 text-forest-contrast" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>{overdueTodos.length}</span>}</ScopeTab>
      </div>

      {scope !== "overdue" && (
        <form onSubmit={submitTodo} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <label className="sr-only" htmlFor="todo-title">Neue Aufgabe</label>
          <input id="todo-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Was möchtest du erledigen?" className="h-11 min-w-0 rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest" />
          <div className="flex min-w-0 gap-2">
            {scope === "day" ? (
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs text-muted sm:max-w-48">
                <CalendarDays size={15} className="shrink-0" />
                <span className="sr-only">Aufgabentag</span>
                <input type="date" required value={selectedDayKey} onChange={(event) => { if (event.target.value) onSelectDay(event.target.value); }} className="h-11 min-w-0 w-full bg-transparent text-xs text-ink outline-none" />
              </label>
            ) : (
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs text-muted sm:max-w-48">
                <CalendarRange size={15} className="shrink-0" />
                <span className="sr-only">Kalenderwoche für Aufgabe</span>
                <input type="week" required value={weekValue} onChange={(event) => setWeekSelection({ dateKey: selectedDayKey, value: event.target.value })} className="h-11 min-w-0 w-full bg-transparent text-xs text-ink outline-none" />
              </label>
            )}
            <Button type="submit" disabled={!title.trim() || (scope === "week" && !weekStart)} className="h-11 shrink-0 gap-2 rounded-xl px-4"><Plus size={16} /><span>Hinzufügen</span></Button>
          </div>
        </form>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <p className="text-xs font-semibold text-ink">{scope === "overdue" ? "Überfällige Aufgaben" : `${scope === "day" ? "Tag" : "Woche"} · ${scopeLabel}`}</p>
        <p className="text-[10px] text-muted">{storageLabel}</p>
      </div>
      {visibleTodos.length ? (
        <ul className="mt-2 divide-y divide-line">
          {visibleTodos.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-2.5">
              <button type="button" aria-label={item.completed ? `Als offen markieren: ${item.title}` : `Als erledigt markieren: ${item.title}`} aria-pressed={item.completed} onClick={() => onToggle(item.id)} className={`grid size-6 shrink-0 place-items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${item.completed ? "border-forest bg-forest text-forest-contrast" : "border-line bg-surface text-transparent hover:border-forest"}`}><Check size={14} strokeWidth={2.5} /></button>
              <div className="min-w-0 flex-1">
                <p className={`break-words text-sm ${item.completed ? "text-muted line-through" : "text-ink"}`}>{item.title}</p>
                {scope === "overdue" && <p className="mt-0.5 text-[10px] text-muted">{item.scope === "day" && item.dateKey ? `War geplant für ${formatters.weekdayShortDate.format(parseDateKey(item.dateKey))}` : item.weekStart ? `War geplant für ${formatIsoWeek(item.weekStart)}` : "Alter Termin"}</p>}
              </div>
              {scope === "overdue" && <button type="button" onClick={() => { onReschedule(item); setScope(item.scope); if (item.scope === "day") onSelectDay(todayKey); else setWeekSelection({ dateKey: selectedDayKey, value: getIsoWeekValue(todayKey) }); }} aria-label={`${item.scope === "day" ? "Auf heute" : "In diese Woche"} verschieben: ${item.title}`} className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-sage/60 px-2 text-[10px] font-medium text-forest transition-colors hover:bg-sage focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"><ArrowRight size={14} /><span>{item.scope === "day" ? "Heute" : "Diese Woche"}</span></button>}
              <button type="button" aria-label={`Aufgabe löschen: ${item.title}`} onClick={() => onDelete(item.id)} className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-red-500/10 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="grid min-h-24 place-items-center px-4 text-center text-sm text-muted">{scope === "overdue" ? "Keine überfälligen Aufgaben. Offene Aufgaben aus vergangenen Tagen und Wochen erscheinen hier automatisch." : `Noch keine Aufgaben für ${scope === "day" ? "diesen Tag" : "diese Woche"}. Füge oben die erste hinzu.`}</p>
      )}
    </article>
  );
}


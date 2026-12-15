"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, ChevronLeft, ChevronRight, Link2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { AgendaList } from "@/components/calendar/agenda-list";
import { DueBadge, PriorityIcon, StatusIcon } from "@/components/tasks/ticket-parts";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, ProgressRing, Sheet } from "@/components/ui/card";
import type { AgendaItem } from "@/lib/agenda";
import { formatIsoWeek, formatNumber, formatters, getDateKey, getIsoWeekStart, getIsoWeekValue, getMonthKey, parseDateKey } from "@/lib/dates";
import { dayProgress, type HabitHistory } from "@/lib/habit-stats";
import { normalizeFeedUrl, TODO_TITLE_MAX, type CalendarEvent, type CalendarFeed, type TodoItem } from "@/lib/local-store";
import { compareTickets, isOverdue, priorityMeta, ticketKey } from "@/lib/tasks";
import { mainMetrics, moodOptions, sleepQualityOptions, type HabitDefinition, type TrackerValues } from "@/lib/tracker-config";
import { cn } from "@/lib/utils";

const feedColors = ["#257de0", "#f47230", "#00b894", "#6a4ce2", "#ee7fac", "#d28e05"];

/** First and last date key shown in the month grid (full weeks, Monday first). */
export function monthGridRange(monthKey: string) {
  const first = parseDateKey(`${monthKey}-01`);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const end = new Date(last);
  end.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)));
  return { from: getDateKey(start), to: getDateKey(end), start, days: Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1 };
}

export function CalendarView({
  monthKey,
  onMonthChange,
  selectedKey,
  onSelect,
  todayKey,
  habits,
  history,
  trackers,
  todos,
  onToggleTodo,
  onAddTodo,
  onOpenTasks,
  agenda,
  agendaErrors,
  agendaLoading,
  feeds,
  onAddEvent,
  onDeleteEvent,
  onSaveFeeds,
  onReloadFeeds,
  onEditDay,
  feedsCloudNote,
}: {
  monthKey: string;
  onMonthChange: (monthKey: string) => void;
  selectedKey: string;
  onSelect: (dateKey: string) => void;
  todayKey: string;
  habits: HabitDefinition[];
  history: HabitHistory;
  trackers: Record<string, TrackerValues>;
  todos: TodoItem[];
  onToggleTodo: (id: string) => void;
  onAddTodo: (item: TodoItem) => void;
  onOpenTasks: () => void;
  agenda: Record<string, AgendaItem[]>;
  agendaErrors: Record<string, string>;
  agendaLoading: boolean;
  feeds: CalendarFeed[];
  onAddEvent: (event: CalendarEvent) => void;
  onDeleteEvent: (id: string) => void;
  onSaveFeeds: (feeds: CalendarFeed[], removedId?: string) => void;
  onReloadFeeds: () => void;
  onEditDay: (dateKey: string) => void;
  feedsCloudNote?: string;
}) {
  const [feedSheet, setFeedSheet] = useState(false);
  if (!monthKey) return null;
  const monthDate = parseDateKey(`${monthKey}-01`);
  const grid = monthGridRange(monthKey);
  const cells = Array.from({ length: grid.days }, (_, index) => {
    const date = new Date(grid.start);
    date.setDate(grid.start.getDate() + index);
    return date;
  });
  const changeMonth = (offset: number) => onMonthChange(getMonthKey(new Date(monthDate.getFullYear(), monthDate.getMonth() + offset, 1)));
  const dueTodos = (key: string) => todos.filter((todo) => todo.scope === "day" && todo.dateKey === key).sort((first, second) => Number(first.completed) - Number(second.completed) || compareTickets(first, second));

  const selected = parseDateKey(selectedKey || todayKey);
  const selectedProgress = dayProgress(habits, history, selectedKey);
  const values = trackers[selectedKey];
  const mood = moodOptions.find((option) => String(option.value) === values?.mood);
  const sleepQuality = sleepQualityOptions.find((option) => String(option.value) === values?.sleep_quality);
  const selectedTodos = dueTodos(selectedKey);
  const selectedWeekStart = getIsoWeekStart(getIsoWeekValue(selectedKey || todayKey)) ?? "";
  const weekTodos = todos.filter((todo) => todo.scope === "week" && todo.weekStart === selectedWeekStart).sort((first, second) => Number(first.completed) - Number(second.completed) || compareTickets(first, second));
  const errorCount = Object.keys(agendaErrors).length;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Kalender</h1>
          <p className="text-sm text-muted">Habits, Werte, Termine und fällige Aufgaben pro Tag</p>
        </div>
        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setFeedSheet(true)}>
          <Link2 size={14} />Kalender-Abos{feeds.length > 0 && <span className="rounded-full bg-sage px-1.5 text-[10px] text-forest">{feeds.length}</span>}
        </Button>
      </div>

      {errorCount > 0 && (
        <p role="alert" className="flex items-center gap-2 rounded-2xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <AlertCircle size={14} className="shrink-0" />
          {errorCount === 1 ? "Ein Kalender-Abo" : `${errorCount} Kalender-Abos`} konnte nicht geladen werden: {Object.values(agendaErrors)[0]}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card aria-labelledby="month-heading" className="min-w-0 p-2 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <button type="button" onClick={() => changeMonth(-1)} aria-label="Vorheriger Monat" className="grid size-10 place-items-center rounded-full hover:bg-surface-2"><ChevronLeft size={20} /></button>
            <div className="text-center">
              <h2 id="month-heading" aria-live="polite" className="text-lg font-semibold capitalize text-ink">{formatters.monthYear.format(monthDate)}</h2>
              {monthKey !== todayKey.slice(0, 7) && (
                <button type="button" onClick={() => { onMonthChange(todayKey.slice(0, 7)); onSelect(todayKey); }} className="text-xs font-medium text-forest hover:underline">Heute</button>
              )}
            </div>
            <button type="button" onClick={() => changeMonth(1)} aria-label="Nächster Monat" className="grid size-10 place-items-center rounded-full hover:bg-surface-2"><ChevronRight size={20} /></button>
          </div>

          <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-0.5 sm:gap-1">
            {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((day) => (
              <span key={day} className="pb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-muted">{day}</span>
            ))}
            {cells.map((date) => {
              const key = getDateKey(date);
              const inMonth = key.slice(0, 7) === monthKey;
              const isSelected = key === selectedKey;
              const isToday = key === todayKey;
              const future = key > todayKey;
              const progress = future ? null : dayProgress(habits, history, key);
              const items = agenda[key] ?? [];
              const dayTodos = dueTodos(key);
              const openTodoCount = dayTodos.filter((todo) => !todo.completed).length;
              const level = progress && progress.total ? (progress.done === 0 ? 0 : Math.max(1, Math.ceil(progress.ratio * 4))) : null;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelect(key)}
                  aria-pressed={isSelected}
                  aria-label={`${formatters.weekdayFullDate.format(date)}${progress ? `, ${progress.done} von ${progress.total} Habits` : ""}${items.length ? `, ${items.length} Termine` : ""}${openTodoCount ? `, ${openTodoCount} Aufgaben fällig` : ""}`}
                  className={cn(
                    "relative flex min-h-14 min-w-0 flex-col items-stretch overflow-hidden rounded-lg border p-1 text-left sm:rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest sm:min-h-24 sm:p-1.5",
                    isSelected ? "border-forest ring-1 ring-forest" : "border-transparent hover:border-line",
                    !inMonth && "opacity-40",
                  )}
                  style={{ background: level === null ? "var(--surface-2)" : `color-mix(in oklab, var(--heat-${level}) ${level === 0 ? 100 : 55}%, var(--surface))` }}
                >
                  <span className="flex items-center justify-between">
                    <span className={cn("grid size-6 place-items-center rounded-full text-xs font-semibold tabular-nums", isToday ? "bg-forest text-forest-contrast" : "text-ink")}>{date.getDate()}</span>
                  </span>
                  {/* Phones: dots. Larger screens: titles. */}
                  <span className="mt-auto flex flex-wrap gap-0.5 pt-1 sm:hidden">
                    {items.slice(0, 3).map((item) => <i key={item.key} className="size-1.5 rounded-full" style={{ background: item.color }} />)}
                    {dayTodos.filter((todo) => !todo.completed).slice(0, 3).map((todo) => <i key={todo.id} className={cn("size-1.5 rounded-[2px] border", isOverdue(todo, todayKey) ? "border-red-500 bg-red-500/40" : "border-forest")} />)}
                  </span>
                  <span className="mt-1 hidden min-w-0 flex-col gap-0.5 sm:flex">
                    {items.slice(0, dayTodos.length ? 1 : 2).map((item) => (
                      <span key={item.key} title={`${item.allDay ? "" : `${item.sortTime} `}${item.title}`} className="line-clamp-2 hyphens-auto break-words rounded border-l-2 px-1 py-px text-[10px] font-medium leading-tight text-ink" style={{ borderColor: item.color, background: `color-mix(in oklab, ${item.color} 18%, var(--surface))` }}>
                        {item.title}
                      </span>
                    ))}
                    {dayTodos.slice(0, items.length ? 1 : 2).map((todo) => (
                      <span key={todo.id} className={cn("flex min-w-0 items-center gap-1 rounded border border-dashed px-1 py-px text-[10px] font-medium", todo.completed ? "border-line text-muted line-through" : isOverdue(todo, todayKey) ? "border-red-500/50 text-red-700 dark:text-red-300" : "border-forest/40 text-ink")}>
                        <StatusIcon status={todo.status} size={9} /><span className="truncate">{todo.title}</span>
                      </span>
                    ))}
                    {(() => {
                      const shown = Math.min(items.length, dayTodos.length ? 1 : 2) + Math.min(dayTodos.length, items.length ? 1 : 2);
                      const rest = items.length + dayTodos.length - shown;
                      return rest > 0 && <span className="px-1 text-[10px] text-muted">+{rest} weitere</span>;
                    })()}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-sm" style={{ background: "color-mix(in oklab, var(--heat-4) 55%, var(--surface))" }} />Alle Habits erledigt</span>
            <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-sm" style={{ background: "var(--forest)" }} />Eigene Termine</span>
            <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-sm border border-dashed border-forest" />Fällige Aufgaben</span>
            {feeds.map((feed) => <span key={feed.id} className="inline-flex items-center gap-1"><i className="size-2.5 rounded-sm" style={{ background: feed.color }} />{feed.name}</span>)}
            {agendaLoading && <span>Termine werden geladen …</span>}
          </p>
        </Card>

        <Card aria-labelledby="day-detail-heading" className="min-w-0 xl:sticky xl:top-6">
          <CardHeader id="day-detail-heading" title={formatters.weekdayDayMonth.format(selected)} subtitle={selectedKey === todayKey ? "Heute" : formatters.weekdayFullDate.format(selected)}>
            {selectedKey <= todayKey && (
              <Button variant="primary" size="sm" className="gap-1.5" onClick={() => onEditDay(selectedKey)}><Pencil size={13} />Bearbeiten</Button>
            )}
          </CardHeader>

          {selectedKey <= todayKey && (
            <div className="mb-4 grid gap-2">
              <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
                <ProgressRing value={selectedProgress.ratio} size={40}><span className="text-[10px] font-semibold tabular-nums">{selectedProgress.done}/{selectedProgress.total}</span></ProgressRing>
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-ink">Habits</p>
                  <p className="truncate text-xs text-muted">
                    {habits.filter((habit) => (history[selectedKey] ?? []).includes(habit.id)).map((habit) => habit.name).join(", ") || "Noch nichts abgehakt"}
                  </p>
                </div>
                {(sleepQuality || mood) && (
                  <span className="ml-auto flex shrink-0 gap-2 text-forest">
                    {sleepQuality && <sleepQuality.icon size={22} strokeWidth={1.6} aria-label={`Schlaf: ${sleepQuality.label}`}><title>{`Schlaf: ${sleepQuality.label}`}</title></sleepQuality.icon>}
                    {mood && <mood.icon size={22} strokeWidth={1.6} aria-label={`Tag: ${mood.label}`}><title>{`Tag: ${mood.label}`}</title></mood.icon>}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {mainMetrics.map(({ field, label, unit, digits }) => (
                  <div key={field} className="rounded-2xl bg-surface-2 px-3 py-2">
                    <p className="text-[11px] text-muted">{label}</p>
                    <p className="text-sm font-semibold tabular-nums text-ink">{values?.[field] ? `${formatNumber(Number(values[field]), digits)} ${unit}` : "—"}</p>
                  </div>
                ))}
              </div>
              {values?.note && <p className="whitespace-pre-wrap rounded-2xl bg-surface-2 px-3 py-2 text-sm text-ink">{values.note}</p>}
            </div>
          )}

          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Termine</p>
          <AgendaList items={agenda[selectedKey] ?? []} dateKey={selectedKey} onAdd={onAddEvent} onDelete={onDeleteEvent} />

          <div className="mb-1 mt-4 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Fällige Aufgaben</p>
            <button type="button" onClick={onOpenTasks} className="inline-flex items-center gap-0.5 text-xs font-medium text-forest hover:underline">Alle<ChevronRight size={13} /></button>
          </div>
          <TaskDayList items={selectedTodos} todayKey={todayKey} onToggle={onToggleTodo} emptyText="Nichts fällig an diesem Tag." />
          <QuickTodo key={selectedKey} dateKey={selectedKey} onAdd={onAddTodo} />
          {weekTodos.length > 0 && (
            <>
              <p className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Fällig in {formatIsoWeek(selectedWeekStart).split(" / ")[0]}</p>
              <TaskDayList items={weekTodos} todayKey={todayKey} onToggle={onToggleTodo} />
            </>
          )}
        </Card>
      </div>

      <FeedManager open={feedSheet} onClose={() => setFeedSheet(false)} feeds={feeds} errors={agendaErrors} onSave={onSaveFeeds} onReload={onReloadFeeds} cloudNote={feedsCloudNote} />
    </div>
  );
}

function TaskDayList({ items, todayKey, onToggle, emptyText }: { items: TodoItem[]; todayKey: string; onToggle: (id: string) => void; emptyText?: string }) {
  if (!items.length) return emptyText ? <p className="py-1 text-sm text-muted">{emptyText}</p> : null;
  return (
    <ul className="grid gap-0.5">
      {items.map((todo) => (
        <li key={todo.id} className="flex items-center gap-2 rounded-xl py-1">
          <button type="button" onClick={() => onToggle(todo.id)} aria-pressed={todo.completed} aria-label={todo.completed ? `Wieder öffnen: ${todo.title}` : `Erledigt: ${todo.title}`} className="-m-1 grid size-8 shrink-0 place-items-center rounded-lg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
            <StatusIcon status={todo.status} />
          </button>
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-sm", todo.completed ? "text-muted line-through" : "text-ink")}>{todo.title}</span>
            <span className="flex items-center gap-1.5 text-[10px] text-muted">
              <span className="tabular-nums">{ticketKey(todo)}</span>
              {todo.priority !== 0 && <span className="inline-flex items-center gap-0.5"><PriorityIcon priority={todo.priority} size={10} />{priorityMeta[todo.priority].label}</span>}
              {isOverdue(todo, todayKey) && <DueBadge item={todo} todayKey={todayKey} />}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function QuickTodo({ dateKey, onAdd }: { dateKey: string; onAdd: (item: TodoItem) => void }) {
  const [title, setTitle] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || !dateKey) return;
    const now = new Date().toISOString();
    onAdd({
      id: crypto.randomUUID(), number: 0, title: trimmed.slice(0, TODO_TITLE_MAX), description: "", status: "todo", priority: 0, labels: [],
      scope: "day", dateKey, weekStart: null, completed: false, createdAt: now, updatedAt: now,
    });
    setTitle("");
  }
  return (
    <form onSubmit={submit} className="mt-1.5 flex gap-1.5">
      <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={TODO_TITLE_MAX} placeholder="Aufgabe für diesen Tag …" aria-label="Aufgabe für diesen Tag anlegen" className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-base text-ink outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest sm:text-sm" />
      <Button type="submit" size="icon" variant="outline" disabled={!title.trim()} aria-label="Aufgabe anlegen" className="size-9"><Plus size={15} /></Button>
    </form>
  );
}

function FeedManager({
  open,
  onClose,
  feeds,
  errors,
  onSave,
  onReload,
  cloudNote,
}: {
  open: boolean;
  onClose: () => void;
  feeds: CalendarFeed[];
  errors: Record<string, string>;
  onSave: (feeds: CalendarFeed[], removedId?: string) => void;
  onReload: () => void;
  cloudNote?: string;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeFeedUrl(url);
    if (!normalized) { setError("Bitte einen https:// oder webcal:// Link einfügen."); return; }
    if (feeds.some((feed) => feed.url === normalized)) { setError("Dieser Kalender ist schon abonniert."); return; }
    onSave([...feeds, { id: crypto.randomUUID(), name: name.trim() || "Kalender", url: normalized, color: feedColors[feeds.length % feedColors.length] }]);
    setName("");
    setUrl("");
    setError("");
  }

  return (
    <Sheet open={open} onClose={onClose} title="Kalender abonnieren">
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          Füge den privaten iCal-Link deines Kalenders ein. Deine Termine werden nur angezeigt, nicht verändert.
        </p>
        <details className="rounded-2xl bg-surface-2 px-3 py-2 text-xs text-muted">
          <summary className="cursor-pointer font-medium text-ink">Wo finde ich den Link?</summary>
          <ul className="mt-2 grid list-disc gap-1 pl-4">
            <li><b>Google:</b> calendar.google.com → Einstellungen → Kalender wählen → „Privatadresse im iCal-Format“.</li>
            <li><b>Apple / iCloud:</b> Kalender-App → Kalender teilen → „Öffentlicher Kalender“ → Link kopieren (webcal://…).</li>
            <li><b>Rapla (DHBW):</b> Den Stundenplan-Link aus dem Browser einfügen (rapla.dhbw.de/rapla/calendar?…). Er wird automatisch in den iCal-Link umgewandelt.</li>
            <li><b>Outlook:</b> outlook.com → Einstellungen → Kalender → Freigegebene Kalender → „Kalender veröffentlichen“ → ICS-Link.</li>
          </ul>
        </details>
        <form onSubmit={submit} className="grid gap-2">
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder="Name, z. B. Arbeit" aria-label="Name des Kalenders" className="h-11 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest sm:text-sm" />
          <input value={url} onChange={(event) => setUrl(event.target.value)} required inputMode="url" placeholder="https://… oder webcal://…" aria-label="iCal-Link" className="h-11 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest sm:text-sm" />
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <Button type="submit" variant="primary" disabled={!url.trim()}>Abonnieren</Button>
        </form>
        {feeds.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Abonniert</p>
              <button type="button" onClick={onReload} className="inline-flex items-center gap-1 text-xs font-medium text-forest hover:underline"><RefreshCw size={12} />Neu laden</button>
            </div>
            <ul className="grid gap-2">
              {feeds.map((feed) => (
                <li key={feed.id} className="flex items-center gap-3 rounded-2xl border border-line p-2.5">
                  <i className="size-3 shrink-0 rounded-full" style={{ background: feed.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{feed.name}</span>
                    <span className={cn("block truncate text-xs", errors[feed.id] ? "text-red-600" : "text-muted")}>{errors[feed.id] ?? new URL(feed.url).hostname}</span>
                  </span>
                  <button type="button" aria-label={`${feed.name} entfernen`} onClick={() => onSave(feeds.filter((entry) => entry.id !== feed.id), feed.id)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-red-500/10 hover:text-red-600"><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {cloudNote && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">{cloudNote}</p>}
      </div>
    </Sheet>
  );
}

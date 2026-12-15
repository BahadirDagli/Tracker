"use client";

import { useMemo, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, ChevronDown, Plus, Search, Text, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/card";
import { todoStatuses, TODO_TITLE_MAX, type TodoItem, type TodoStatus } from "@/lib/local-store";
import {
  compareTickets,
  isOverdue,
  matchesFilter,
  matchesSearch,
  statusMeta,
  ticketFilters,
  ticketKey,
  type TicketFilter,
} from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { DueBadge, LabelChip, PriorityIcon, StatusIcon } from "./ticket-parts";
import { TicketSheet, type TicketDraft } from "./ticket-sheet";

type Layout = "board" | "list";
const LAYOUT_KEY = "daymark-tasks-layout";
const DONE_PREVIEW = 12;
const nextStatus: Record<TodoStatus, TodoStatus> = { backlog: "todo", todo: "in_progress", in_progress: "done", done: "todo" };
/** List order: what is being worked on comes first. */
const listOrder: TodoStatus[] = ["in_progress", "todo", "backlog", "done"];

function readLayout(): Layout {
  try { return window.localStorage.getItem(LAYOUT_KEY) === "list" ? "list" : "board"; } catch { return "board"; }
}

export function TasksView({
  todos,
  todayKey,
  currentWeekStart,
  storageLabel,
  migrationNote,
  onSave,
  onDelete,
}: {
  todos: TodoItem[];
  todayKey: string;
  currentWeekStart: string;
  storageLabel: string;
  migrationNote?: ReactNode;
  onSave: (item: TodoItem) => void;
  onDelete: (id: string) => void;
}) {
  const [layout, setLayoutState] = useState<Layout>(readLayout);
  const [filter, setFilter] = useState<TicketFilter>("all");
  const [query, setQuery] = useState("");
  const [labelFilter, setLabelFilter] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [sheet, setSheet] = useState<{ item: TodoItem | null; draft?: TicketDraft } | null>(null);

  function setLayout(next: Layout) {
    setLayoutState(next);
    try { window.localStorage.setItem(LAYOUT_KEY, next); } catch { /* ignore */ }
  }

  const knownLabels = useMemo(() => {
    const counts = new Map<string, number>();
    todos.forEach((item) => item.labels.forEach((label) => counts.set(label, (counts.get(label) ?? 0) + 1)));
    return [...counts.entries()].sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0])).map(([label]) => label);
  }, [todos]);

  const visible = todos
    .filter((item) => matchesFilter(item, filter, todayKey, currentWeekStart))
    .filter((item) => matchesSearch(item, query))
    .filter((item) => !labelFilter || item.labels.includes(labelFilter));
  const byStatus = Object.fromEntries(todoStatuses.map((status) => [
    status,
    visible.filter((item) => item.status === status).sort(status === "done"
      ? (first, second) => second.updatedAt.localeCompare(first.updatedAt)
      : compareTickets),
  ])) as Record<TodoStatus, TodoItem[]>;

  const open = todos.filter((item) => !item.completed);
  const counts = {
    open: open.length,
    inProgress: open.filter((item) => item.status === "in_progress").length,
    overdue: open.filter((item) => isOverdue(item, todayKey)).length,
    today: open.filter((item) => item.scope === "day" && item.dateKey === todayKey).length,
  };

  /** New tickets take their due date from the active filter. */
  function draftFor(status?: TodoStatus): TicketDraft {
    const due: TicketDraft = filter === "today" ? { scope: "day", dateKey: todayKey }
      : filter === "week" ? { scope: "week", weekStart: currentWeekStart }
      : { scope: "none" };
    return { status: status ?? "todo", labels: labelFilter ? [labelFilter] : [], ...due };
  }

  function quickAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    const draft = draftFor();
    const now = new Date().toISOString();
    onSave({
      id: crypto.randomUUID(),
      number: 0,
      title: title.slice(0, TODO_TITLE_MAX),
      description: "",
      status: draft.status ?? "todo",
      priority: 0,
      labels: draft.labels ?? [],
      scope: draft.scope ?? "none",
      dateKey: draft.dateKey ?? null,
      weekStart: draft.weekStart ?? null,
      completed: false,
      createdAt: now,
      updatedAt: now,
    });
    setQuickTitle("");
  }

  function moveTo(item: TodoItem, status: TodoStatus) {
    if (item.status === status) return;
    onSave({ ...item, status, completed: status === "done", updatedAt: new Date().toISOString() });
  }

  function moveToToday(item: TodoItem) {
    onSave({ ...item, scope: "day", dateKey: todayKey, weekStart: null, updatedAt: new Date().toISOString() });
  }

  const quickHint = filter === "today" ? "fällig heute" : filter === "week" ? "fällig diese Woche" : "ohne Datum";
  const hasFilter = filter !== "all" || query.trim() !== "" || labelFilter !== null;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Aufgaben</h1>
          <p className="text-sm text-muted">Tickets mit Status, Priorität und Fälligkeit</p>
        </div>
        <div className="flex items-center gap-2">
          <SegmentedControl
            label="Ansicht"
            value={layout}
            onChange={setLayout}
            options={[["board", "Board"], ["list", "Liste"]] as const}
          />
          <Button variant="primary" className="gap-1.5" onClick={() => setSheet({ item: null, draft: draftFor() })}><Plus size={16} />Neues Ticket</Button>
        </div>
      </div>

      {migrationNote}

      <div className="grid grid-cols-4 gap-2">
        <StatButton label="Offen" value={counts.open} active={filter === "all"} onClick={() => setFilter("all")} />
        <StatButton label="In Arbeit" value={counts.inProgress} icon={<StatusIcon status="in_progress" size={13} className="hidden sm:block" />} active={false} onClick={() => { setFilter("all"); setLayout("board"); }} />
        <StatButton label="Heute fällig" value={counts.today} active={filter === "today"} onClick={() => setFilter("today")} />
        <StatButton label="Überfällig" value={counts.overdue} tone={counts.overdue ? "warn" : undefined} active={filter === "overdue"} onClick={() => setFilter("overdue")} />
      </div>

      <section aria-label="Tickets filtern und anlegen" className="grid gap-3 rounded-3xl border border-line bg-surface p-3 shadow-card sm:p-4">
        <form onSubmit={quickAdd} className="flex gap-2">
          <label className="sr-only" htmlFor="quick-ticket">Schnell ein Ticket anlegen</label>
          <div className="relative min-w-0 flex-1">
            <Plus size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input id="quick-ticket" value={quickTitle} onChange={(event) => setQuickTitle(event.target.value)} maxLength={TODO_TITLE_MAX} placeholder="Neues Ticket …" className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-base text-ink outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest sm:text-sm" />
          </div>
          <Button type="submit" variant="outline" disabled={!quickTitle.trim()} className="h-11 rounded-xl">Anlegen</Button>
        </form>
        <p className="-mt-1 hidden px-1 text-[11px] text-muted sm:block">Schnell angelegte Tickets landen in „Zu erledigen“, {quickHint}. Für Priorität, Labels und Datum auf das Ticket tippen.</p>

        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Filter" className="-mx-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {ticketFilters.map(([value, text]) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest", filter === value ? "border-forest bg-forest text-forest-contrast" : "border-line text-muted hover:text-ink")}>{text}</button>
            ))}
          </div>
          <label className="relative ml-auto w-full sm:w-56">
            <span className="sr-only">Tickets durchsuchen</span>
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Suchen … (z. B. T-12)" className="h-9 w-full rounded-full border border-line bg-surface pl-8 pr-3 text-base text-ink outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest sm:text-xs" />
          </label>
        </div>
        {knownLabels.length > 0 && (
          <div role="group" aria-label="Nach Label filtern" className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted">Labels:</span>
            {knownLabels.slice(0, 12).map((label) => (
              <button key={label} type="button" aria-pressed={labelFilter === label} onClick={() => setLabelFilter(labelFilter === label ? null : label)} className={cn("rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest", labelFilter === label && "ring-2 ring-forest")}>
                <LabelChip label={label} className="py-0.5 text-[11px]" />
              </button>
            ))}
            {hasFilter && (
              <button type="button" onClick={() => { setFilter("all"); setQuery(""); setLabelFilter(null); }} className="ml-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-forest hover:underline"><X size={11} />Filter zurücksetzen</button>
            )}
          </div>
        )}
      </section>

      {layout === "board" ? (
        <Board byStatus={byStatus} todayKey={todayKey} onOpen={(item) => setSheet({ item })} onMove={moveTo} onAdd={(status) => setSheet({ item: null, draft: draftFor(status) })} />
      ) : (
        <TicketList byStatus={byStatus} todayKey={todayKey} onOpen={(item) => setSheet({ item })} onMove={moveTo} onMoveToToday={moveToToday} />
      )}

      {visible.length === 0 && (
        <p className="rounded-3xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
          {todos.length === 0 ? "Noch keine Tickets. Leg oben dein erstes an." : filter === "overdue" ? "Nichts überfällig. Stark!" : "Keine Tickets für diesen Filter."}
        </p>
      )}

      <p className="text-right text-[11px] text-muted">{storageLabel}</p>

      <TicketSheet
        open={sheet !== null}
        item={sheet?.item ?? null}
        draft={sheet?.draft}
        todayKey={todayKey}
        knownLabels={knownLabels}
        onClose={() => setSheet(null)}
        onSave={onSave}
        onDelete={onDelete}
      />
    </div>
  );
}

function StatButton({ label, value, active, onClick, icon, tone }: { label: string; value: number; active: boolean; onClick: () => void; icon?: ReactNode; tone?: "warn" }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={cn("min-w-0 rounded-2xl border bg-surface px-2.5 py-2 text-left sm:px-3.5 sm:py-2.5 shadow-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest", active ? "border-forest" : "border-line hover:border-forest/40")}>
      <span className="flex items-center gap-1.5 truncate text-[10px] font-medium text-muted sm:text-[11px]">{tone === "warn" ? <AlertTriangle size={12} className="hidden shrink-0 text-red-600 sm:block" /> : icon}{label}</span>
      <span className={cn("mt-0.5 block text-lg font-semibold sm:text-xl tabular-nums", tone === "warn" ? "text-red-600" : "text-ink")}>{value}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

function Board({
  byStatus,
  todayKey,
  onOpen,
  onMove,
  onAdd,
}: {
  byStatus: Record<TodoStatus, TodoItem[]>;
  todayKey: string;
  onOpen: (item: TodoItem) => void;
  onMove: (item: TodoItem, status: TodoStatus) => void;
  onAdd: (status: TodoStatus) => void;
}) {
  const [dragOver, setDragOver] = useState<TodoStatus | null>(null);
  const [showAllDone, setShowAllDone] = useState(false);
  const all = Object.values(byStatus).flat();

  function drop(event: DragEvent, status: TodoStatus) {
    event.preventDefault();
    setDragOver(null);
    const item = all.find((entry) => entry.id === event.dataTransfer.getData("text/plain"));
    if (item) onMove(item, status);
  }

  return (
    <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-4 lg:overflow-visible">
      {todoStatuses.map((status) => {
        const items = byStatus[status];
        const shown = status === "done" && !showAllDone ? items.slice(0, DONE_PREVIEW) : items;
        return (
          <section
            key={status}
            aria-label={statusMeta[status].label}
            onDragOver={(event) => { event.preventDefault(); setDragOver(status); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragOver(null); }}
            onDrop={(event) => drop(event, status)}
            className={cn("flex w-[82%] shrink-0 snap-start flex-col rounded-3xl border bg-surface-2/70 p-2 transition-colors sm:w-72 lg:w-auto", dragOver === status ? "border-forest bg-sage/60" : "border-line")}
          >
            <header className="flex items-center gap-2 px-2 pb-2 pt-1.5">
              <StatusIcon status={status} />
              <h2 className="text-sm font-semibold text-ink">{statusMeta[status].label}</h2>
              <span className="rounded-full bg-surface px-1.5 text-[11px] font-semibold tabular-nums text-muted">{items.length}</span>
              <button type="button" onClick={() => onAdd(status)} aria-label={`Ticket in ${statusMeta[status].label} anlegen`} className="ml-auto grid size-7 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink"><Plus size={15} /></button>
            </header>
            <ul className="grid gap-2">
              {shown.map((item) => <BoardCard key={item.id} item={item} todayKey={todayKey} onOpen={onOpen} onMove={onMove} />)}
            </ul>
            {items.length === 0 && <p className="px-2 py-6 text-center text-xs text-muted">{statusMeta[status].hint}</p>}
            {status === "done" && items.length > DONE_PREVIEW && (
              <button type="button" onClick={() => setShowAllDone(!showAllDone)} className="mt-2 rounded-xl py-2 text-xs font-medium text-forest hover:bg-surface">
                {showAllDone ? "Weniger anzeigen" : `Alle ${items.length} anzeigen`}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function BoardCard({ item, todayKey, onOpen, onMove }: { item: TodoItem; todayKey: string; onOpen: (item: TodoItem) => void; onMove: (item: TodoItem, status: TodoStatus) => void }) {
  const next = nextStatus[item.status];
  return (
    <li
      draggable
      onDragStart={(event) => { event.dataTransfer.setData("text/plain", item.id); event.dataTransfer.effectAllowed = "move"; }}
      className={cn("group relative cursor-grab rounded-2xl border border-line bg-surface p-3 shadow-card transition-colors hover:border-forest/40 active:cursor-grabbing", item.completed && "opacity-70")}
    >
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <button type="button" onClick={() => onMove(item, next)} aria-label={`${ticketKey(item)} verschieben nach ${statusMeta[next].label}`} title={`Weiter: ${statusMeta[next].label}`} className="relative z-10 -m-1 grid size-7 place-items-center rounded-lg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
          <StatusIcon status={item.status} />
        </button>
        <span className="font-medium tabular-nums">{ticketKey(item)}</span>
        <PriorityIcon priority={item.priority} size={14} className="ml-auto" />
      </div>
      {/* The whole card opens the ticket; the status button above sits on top. */}
      <button type="button" onClick={() => onOpen(item)} className="mt-1.5 block w-full text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-forest">
        <span className={cn("line-clamp-3 break-words text-sm font-medium", item.completed ? "text-muted line-through" : "text-ink")}>{item.title}</span>
      </button>
      {(item.scope !== "none" || item.labels.length > 0 || item.description) && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <DueBadge item={item} todayKey={todayKey} />
          {item.labels.map((label) => <LabelChip key={label} label={label} />)}
          {item.description && <Text size={12} className="text-muted" aria-label="Hat eine Beschreibung" />}
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */

function TicketList({
  byStatus,
  todayKey,
  onOpen,
  onMove,
  onMoveToToday,
}: {
  byStatus: Record<TodoStatus, TodoItem[]>;
  todayKey: string;
  onOpen: (item: TodoItem) => void;
  onMove: (item: TodoItem, status: TodoStatus) => void;
  onMoveToToday: (item: TodoItem) => void;
}) {
  const [collapsed, setCollapsed] = useState<Partial<Record<TodoStatus, boolean>>>({ done: true });
  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-surface shadow-card">
      {listOrder.filter((status) => byStatus[status].length > 0).map((status) => {
        const items = byStatus[status];
        const isCollapsed = collapsed[status] === true;
        return (
          <section key={status} aria-label={statusMeta[status].label} className="border-b border-line last:border-b-0">
            <button type="button" aria-expanded={!isCollapsed} onClick={() => setCollapsed({ ...collapsed, [status]: !isCollapsed })} className="flex w-full items-center gap-2 bg-surface-2/70 px-4 py-2 text-left">
              <ChevronDown size={14} className={cn("text-muted transition-transform", isCollapsed && "-rotate-90")} />
              <StatusIcon status={status} size={14} />
              <span className="text-xs font-semibold text-ink">{statusMeta[status].label}</span>
              <span className="text-xs tabular-nums text-muted">{items.length}</span>
            </button>
            {!isCollapsed && (
              <ul className="divide-y divide-line">
                {items.map((item) => (
                  <li key={item.id} className="group relative flex items-center gap-2.5 px-3 py-2.5 hover:bg-surface-2/50 sm:px-4">
                    <button type="button" onClick={() => onMove(item, item.completed ? "todo" : "done")} aria-pressed={item.completed} aria-label={item.completed ? `Wieder öffnen: ${item.title}` : `Erledigt: ${item.title}`} className="relative z-10 -m-1 grid size-8 shrink-0 place-items-center rounded-lg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest">
                      <StatusIcon status={item.status} />
                    </button>
                    <PriorityIcon priority={item.priority} size={14} />
                    <span className="hidden w-11 shrink-0 text-[11px] tabular-nums text-muted sm:block">{ticketKey(item)}</span>
                    <button type="button" onClick={() => onOpen(item)} className="min-w-0 flex-1 text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-forest">
                      <span className={cn("block truncate text-sm", item.completed ? "text-muted line-through" : "text-ink")}>{item.title}</span>
                      {item.labels.length > 0 && (
                        <span className="mt-0.5 flex gap-1 overflow-hidden sm:hidden">{item.labels.slice(0, 2).map((label) => <LabelChip key={label} label={label} />)}</span>
                      )}
                    </button>
                    <span className="hidden shrink-0 gap-1 sm:flex">{item.labels.slice(0, 3).map((label) => <LabelChip key={label} label={label} />)}</span>
                    {isOverdue(item, todayKey) && (
                      <button type="button" onClick={() => onMoveToToday(item)} aria-label={`Auf heute verschieben: ${item.title}`} className="relative z-10 inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-sage/70 px-2 text-[10px] font-medium text-forest hover:bg-sage"><ArrowRight size={12} />Heute</button>
                    )}
                    <DueBadge item={item} todayKey={todayKey} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

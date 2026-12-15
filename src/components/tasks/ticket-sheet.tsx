"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/card";
import { formatters, getIsoWeekStart, getIsoWeekValue } from "@/lib/dates";
import {
  normalizeLabels,
  todoStatuses,
  TODO_DESCRIPTION_MAX,
  TODO_LABELS_MAX,
  TODO_LABEL_MAX,
  TODO_TITLE_MAX,
  type TodoItem,
  type TodoPriority,
  type TodoScope,
  type TodoStatus,
} from "@/lib/local-store";
import { labelColor, priorityMeta, priorityOrder, statusMeta, ticketKey } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { LabelChip, PriorityIcon, StatusIcon } from "./ticket-parts";

export type TicketDraft = Partial<Pick<TodoItem, "status" | "priority" | "scope" | "dateKey" | "weekStart" | "labels">>;

const chip = "inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest";
const chipState = (active: boolean) => active ? "border-forest bg-sage text-forest" : "border-line bg-surface text-muted hover:text-ink";
const fieldLabel = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted";

/** Create or edit a ticket. `item` null = new ticket with the values from `draft`. */
export function TicketSheet({
  open,
  item,
  draft,
  todayKey,
  knownLabels,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  item: TodoItem | null;
  draft?: TicketDraft;
  todayKey: string;
  knownLabels: string[];
  onClose: () => void;
  onSave: (item: TodoItem) => void;
  onDelete: (id: string) => void;
}) {
  const title = item ? `${ticketKey(item)} bearbeiten` : "Neues Ticket";
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      footer={(
        <div className="flex items-center gap-2">
          {item && (
            <Button type="button" variant="ghost" className="gap-1.5 text-red-600 hover:bg-red-500/10 hover:text-red-600" onClick={() => { onDelete(item.id); onClose(); }}>
              <Trash2 size={15} />Löschen
            </Button>
          )}
          <Button type="submit" form="ticket-form" variant="primary" className="ml-auto">{item ? "Speichern" : "Ticket anlegen"}</Button>
        </div>
      )}
    >
      {open && <TicketForm key={item?.id ?? "new"} item={item} draft={draft} todayKey={todayKey} knownLabels={knownLabels} onSave={(next) => { onSave(next); onClose(); }} />}
    </Sheet>
  );
}

function TicketForm({
  item,
  draft,
  todayKey,
  knownLabels,
  onSave,
}: {
  item: TodoItem | null;
  draft?: TicketDraft;
  todayKey: string;
  knownLabels: string[];
  onSave: (item: TodoItem) => void;
}) {
  const start = { ...draft, ...item };
  const [title, setTitle] = useState(item?.title ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [status, setStatus] = useState<TodoStatus>(start.status ?? "todo");
  const [priority, setPriority] = useState<TodoPriority>(start.priority ?? 0);
  const [scope, setScope] = useState<TodoScope>(start.scope ?? "none");
  const [dateKey, setDateKey] = useState(start.dateKey ?? todayKey);
  const [weekValue, setWeekValue] = useState(getIsoWeekValue(start.weekStart ?? todayKey));
  const [labels, setLabels] = useState<string[]>(start.labels ?? []);
  const [labelInput, setLabelInput] = useState("");
  const [error, setError] = useState("");

  function addLabel(raw: string) {
    const next = normalizeLabels([...labels, ...raw.split(",")]);
    setLabels(next);
    setLabelInput("");
  }

  function onLabelKey(event: KeyboardEvent<HTMLInputElement>) {
    if ((event.key === "Enter" || event.key === ",") && labelInput.trim()) {
      event.preventDefault();
      addLabel(labelInput);
    } else if (event.key === "Backspace" && !labelInput && labels.length) {
      setLabels(labels.slice(0, -1));
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) { setError("Bitte gib dem Ticket einen Titel."); return; }
    const weekStart = scope === "week" ? getIsoWeekStart(weekValue) : null;
    if (scope === "week" && !weekStart) { setError("Bitte wähle eine Kalenderwoche."); return; }
    if (scope === "day" && !dateKey) { setError("Bitte wähle ein Datum."); return; }
    const now = new Date().toISOString();
    onSave({
      id: item?.id ?? crypto.randomUUID(),
      number: item?.number ?? 0,
      title: trimmed.slice(0, TODO_TITLE_MAX),
      description: description.slice(0, TODO_DESCRIPTION_MAX),
      status,
      priority,
      labels: normalizeLabels(labelInput.trim() ? [...labels, labelInput] : labels),
      scope,
      dateKey: scope === "day" ? dateKey : null,
      weekStart,
      completed: status === "done",
      createdAt: item?.createdAt ?? now,
      updatedAt: now,
    });
  }

  const suggestions = knownLabels.filter((label) => !labels.some((own) => own.toLowerCase() === label.toLowerCase())).slice(0, 10);

  return (
    <form id="ticket-form" onSubmit={submit} className="grid gap-5">
      <div className="grid gap-2">
        <label className="sr-only" htmlFor="ticket-title">Titel</label>
        <input id="ticket-title" autoFocus={!item} value={title} onChange={(event) => { setTitle(event.target.value); setError(""); }} maxLength={TODO_TITLE_MAX} placeholder="Ticket-Titel" className="h-12 rounded-xl border border-line bg-surface px-3 text-base font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest" />
        <label className="sr-only" htmlFor="ticket-description">Beschreibung</label>
        <textarea id="ticket-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={TODO_DESCRIPTION_MAX} rows={4} placeholder="Beschreibung, Notizen, Links … (optional)" className="resize-y rounded-xl border border-line bg-surface px-3 py-2.5 text-base text-ink outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest sm:text-sm" />
      </div>

      <fieldset>
        <legend className={fieldLabel}>Status</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {todoStatuses.map((option) => (
            <button key={option} type="button" aria-pressed={status === option} onClick={() => setStatus(option)} className={cn(chip, chipState(status === option))}>
              <StatusIcon status={option} size={14} />{statusMeta[option].short}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={fieldLabel}>Priorität</legend>
        <div className="flex flex-wrap gap-2">
          {priorityOrder.map((option) => (
            <button key={option} type="button" aria-pressed={priority === option} onClick={() => setPriority(option)} className={cn(chip, chipState(priority === option))}>
              <PriorityIcon priority={option} size={14} />{option === 0 ? "Keine" : priorityMeta[option].label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={fieldLabel}>Fällig</legend>
        <div className="flex flex-wrap items-center gap-2">
          {([["none", "Kein Datum"], ["day", "Am Tag"], ["week", "In der Woche"]] as const).map(([option, text]) => (
            <button key={option} type="button" aria-pressed={scope === option} onClick={() => setScope(option)} className={cn(chip, chipState(scope === option))}>{text}</button>
          ))}
        </div>
        {scope === "day" && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input type="date" aria-label="Fälligkeitsdatum" value={dateKey} onChange={(event) => setDateKey(event.target.value)} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest" />
            {dateKey && <span className="text-xs text-muted">{formatters.weekdayFullDate.format(new Date(`${dateKey}T12:00:00`))}</span>}
          </div>
        )}
        {scope === "week" && (
          <input type="week" aria-label="Kalenderwoche" value={weekValue} onChange={(event) => setWeekValue(event.target.value)} className="mt-2 h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest" />
        )}
        {scope !== "none" && <p className="mt-1.5 text-[11px] text-muted">Tickets mit Datum erscheinen im Kalender.</p>}
      </fieldset>

      <fieldset>
        <legend className={fieldLabel}>Labels</legend>
        <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface px-2 py-1.5 focus-within:ring-2 focus-within:ring-forest">
          {labels.map((label) => (
            <span key={label} className="inline-flex items-center gap-1 rounded-full border border-line py-0.5 pl-2 pr-0.5 text-xs font-medium text-ink">
              <i className="size-1.5 rounded-full" style={{ background: labelColor(label) }} />{label}
              <button type="button" aria-label={`Label ${label} entfernen`} onClick={() => setLabels(labels.filter((own) => own !== label))} className="grid size-5 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><X size={11} /></button>
            </span>
          ))}
          {labels.length < TODO_LABELS_MAX && (
            <input aria-label="Label hinzufügen" value={labelInput} onChange={(event) => setLabelInput(event.target.value)} onKeyDown={onLabelKey} onBlur={() => labelInput.trim() && addLabel(labelInput)} maxLength={TODO_LABEL_MAX} placeholder={labels.length ? "" : "z. B. Uni, Haushalt, Arbeit"} className="h-8 min-w-24 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted sm:text-sm" />
          )}
        </div>
        {suggestions.length > 0 && labels.length < TODO_LABELS_MAX && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {suggestions.map((label) => (
              <button key={label} type="button" onClick={() => addLabel(label)} className="inline-flex items-center gap-0.5 rounded-full text-muted hover:text-ink" aria-label={`Label ${label} hinzufügen`}>
                <Plus size={11} /><LabelChip label={label} />
              </button>
            ))}
          </div>
        )}
      </fieldset>

      {item && (
        <p className="text-[11px] text-muted">
          Erstellt {item.createdAt ? formatters.dayMonthYearShort.format(new Date(item.createdAt)) : "—"}
          {item.updatedAt && item.updatedAt !== item.createdAt && ` · Zuletzt geändert ${formatters.dayMonthYearShort.format(new Date(item.updatedAt))}`}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </form>
  );
}

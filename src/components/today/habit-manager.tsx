"use client";

import { useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/card";
import { HABIT_DETAIL_MAX, HABIT_NAME_MAX, habitIcons, type HabitDefinition, type HabitIconKey } from "@/lib/tracker-config";
import { cn } from "@/lib/utils";

type Draft = { id: string | null; name: string; detail: string; icon: HabitIconKey; weeklyTarget: number };

const emptyDraft: Draft = { id: null, name: "", detail: "", icon: "target", weeklyTarget: 7 };

function targetLabel(target: number) {
  return target >= 7 ? "Täglich" : `${target}× pro Woche`;
}

export function HabitManager({
  open,
  onClose,
  habits,
  todayKey,
  onSave,
  cloudNote,
}: {
  open: boolean;
  onClose: () => void;
  habits: HabitDefinition[];
  todayKey: string;
  onSave: (habits: HabitDefinition[]) => void;
  cloudNote?: string;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const active = habits.filter((habit) => !habit.archived);
  const archived = habits.filter((habit) => habit.archived);

  function commit(next: HabitDefinition[]) {
    const now = new Date().toISOString();
    onSave(next.map((habit, index) => ({ ...habit, sortOrder: index, updatedAt: habit.updatedAt || now })));
  }

  function touch(habit: HabitDefinition, changes: Partial<HabitDefinition>): HabitDefinition {
    return { ...habit, ...changes, updatedAt: new Date().toISOString() };
  }

  function move(id: string, direction: -1 | 1) {
    const order = [...active];
    const index = order.findIndex((habit) => habit.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    commit([...order.map((habit) => touch(habit, {})), ...archived]);
  }

  function setArchived(id: string, value: boolean) {
    const updated = habits.map((habit) => habit.id === id ? touch(habit, { archived: value }) : habit);
    commit([...updated.filter((habit) => !habit.archived), ...updated.filter((habit) => habit.archived)]);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const name = draft.name.trim().slice(0, HABIT_NAME_MAX);
    if (!name) return;
    const values = { name, detail: draft.detail.trim().slice(0, HABIT_DETAIL_MAX), icon: draft.icon, weeklyTarget: draft.weeklyTarget };
    if (draft.id) {
      commit(habits.map((habit) => habit.id === draft.id ? touch(habit, values) : habit));
    } else {
      const created: HabitDefinition = {
        ...values,
        id: crypto.randomUUID(),
        sortOrder: active.length,
        archived: false,
        // Days before the habit existed do not count against its statistics.
        startDate: todayKey,
        updatedAt: new Date().toISOString(),
      };
      commit([...active, created, ...archived]);
    }
    setDraft(null);
  }

  return (
    <Sheet open={open} onClose={() => { setDraft(null); onClose(); }} title={draft ? (draft.id ? "Habit bearbeiten" : "Neues Habit") : "Habits verwalten"}>
      {draft ? (
        <form onSubmit={submit} className="grid gap-4">
          <label className="grid gap-1.5 text-sm font-medium">
            Name
            <input autoFocus required maxLength={HABIT_NAME_MAX} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="z. B. 2 Liter Wasser" className="h-11 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            <span>Beschreibung <span className="text-xs font-normal text-muted">(optional)</span></span>
            <input maxLength={HABIT_DETAIL_MAX} value={draft.detail} onChange={(event) => setDraft({ ...draft, detail: event.target.value })} placeholder="Warum oder wie?" className="h-11 rounded-xl border border-line bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          </label>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Symbol</legend>
            <div className="grid grid-cols-6 gap-2 sm:grid-cols-9">
              {(Object.keys(habitIcons) as HabitIconKey[]).map((key) => {
                const Icon = habitIcons[key];
                return (
                  <button key={key} type="button" aria-label={key} aria-pressed={draft.icon === key} onClick={() => setDraft({ ...draft, icon: key })} className={cn("grid aspect-square place-items-center rounded-xl border transition-colors", draft.icon === key ? "border-forest bg-forest text-forest-contrast" : "border-line text-forest hover:border-forest/50")}>
                    <Icon size={18} />
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Wie oft?</legend>
            <div className="grid grid-cols-7 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7].map((target) => (
                <button key={target} type="button" aria-pressed={draft.weeklyTarget === target} onClick={() => setDraft({ ...draft, weeklyTarget: target })} className={cn("h-10 rounded-xl border text-sm font-semibold tabular-nums transition-colors", draft.weeklyTarget === target ? "border-forest bg-forest text-forest-contrast" : "border-line text-ink hover:border-forest/50")}>
                  {target === 7 ? "7" : `${target}`}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted">{targetLabel(draft.weeklyTarget)}. Streaks zählen bei Wochenzielen in Wochen.</p>
          </fieldset>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Abbrechen</Button>
            <Button type="submit" variant="primary" disabled={!draft.name.trim()}>{draft.id ? "Speichern" : "Hinzufügen"}</Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-5">
          <Button type="button" variant="primary" className="w-full gap-2" onClick={() => setDraft(emptyDraft)}><Plus size={16} />Neues Habit</Button>
          <ul className="grid gap-2">
            {active.map((habit, index) => {
              const Icon = habitIcons[habit.icon];
              return (
                <li key={habit.id} className="flex items-center gap-2 rounded-2xl border border-line p-2">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-forest"><Icon size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{habit.name}</span>
                    <span className="block truncate text-xs text-muted">{targetLabel(habit.weeklyTarget)}{habit.detail ? ` · ${habit.detail}` : ""}</span>
                  </span>
                  <span className="flex shrink-0 items-center">
                    <button type="button" aria-label={`${habit.name} nach oben`} disabled={index === 0} onClick={() => move(habit.id, -1)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowUp size={15} /></button>
                    <button type="button" aria-label={`${habit.name} nach unten`} disabled={index === active.length - 1} onClick={() => move(habit.id, 1)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowDown size={15} /></button>
                    <button type="button" aria-label={`${habit.name} bearbeiten`} onClick={() => setDraft({ id: habit.id, name: habit.name, detail: habit.detail, icon: habit.icon, weeklyTarget: habit.weeklyTarget })} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"><Pencil size={15} /></button>
                    <button type="button" aria-label={`${habit.name} archivieren`} onClick={() => setArchived(habit.id, true)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"><Archive size={15} /></button>
                  </span>
                </li>
              );
            })}
          </ul>
          {archived.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Archiviert</p>
              <ul className="grid gap-2">
                {archived.map((habit) => (
                  <li key={habit.id} className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-line px-3 py-2 text-sm text-muted">
                    <span className="truncate">{habit.name}</span>
                    <button type="button" onClick={() => setArchived(habit.id, false)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-forest hover:bg-sage"><ArchiveRestore size={14} />Wiederherstellen</button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Archivierte Habits behalten ihren Verlauf, erscheinen aber nicht mehr in der Tagesliste.</p>
            </div>
          )}
          {cloudNote && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">{cloudNote}</p>}
        </div>
      )}
    </Sheet>
  );
}

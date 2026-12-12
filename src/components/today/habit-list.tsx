"use client";

import { Check, Flame, Settings2 } from "lucide-react";
import { Card, CardHeader, ProgressRing } from "@/components/ui/card";
import { currentStreak, doneThisWeek, formatStreak, habitCountsOn, type HabitHistory } from "@/lib/habit-stats";
import { habitIcons, type HabitDefinition } from "@/lib/tracker-config";
import { cn } from "@/lib/utils";

export function HabitList({
  habits,
  history,
  dayKey,
  todayKey,
  onToggle,
  onManage,
}: {
  habits: HabitDefinition[];
  history: HabitHistory;
  dayKey: string;
  todayKey: string;
  onToggle: (habitId: string) => void;
  onManage: () => void;
}) {
  const visible = habits.filter((habit) => !habit.archived && habitCountsOn(habit, dayKey));
  const completed = history[dayKey] ?? [];
  const done = visible.filter((habit) => completed.includes(habit.id)).length;
  const ratio = visible.length ? done / visible.length : 0;

  return (
    <Card aria-labelledby="habits-heading">
      <CardHeader
        id="habits-heading"
        title="Habits"
        subtitle={visible.length === 0 ? "Noch keine Habits" : done === visible.length ? "Alles geschafft, stark!" : `${visible.length - done} von ${visible.length} offen`}
      >
        <div className="flex items-center gap-2">
          <button type="button" onClick={onManage} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-xs font-medium text-muted transition-colors hover:border-forest hover:text-forest">
            <Settings2 size={14} />Bearbeiten
          </button>
          <ProgressRing value={ratio} size={40} stroke={4}>
            <span className="text-[10px] font-semibold tabular-nums text-ink">{done}/{visible.length}</span>
          </ProgressRing>
        </div>
      </CardHeader>

      {visible.length === 0 ? (
        <button type="button" onClick={onManage} className="grid w-full place-items-center rounded-2xl border border-dashed border-line py-8 text-sm text-muted hover:border-forest hover:text-forest">
          Erstes Habit anlegen
        </button>
      ) : (
        <ul className="grid gap-2">
          {visible.map((habit) => {
            const Icon = habitIcons[habit.icon];
            const isDone = completed.includes(habit.id);
            const streak = currentStreak(habit, history, dayKey <= todayKey ? dayKey : todayKey);
            const weekCount = habit.weeklyTarget < 7 ? doneThisWeek(habit, history, dayKey) : null;
            return (
              <li key={habit.id}>
                <button
                  type="button"
                  onClick={() => onToggle(habit.id)}
                  aria-pressed={isDone}
                  aria-label={`${habit.name}: ${isDone ? "erledigt, antippen zum Zurücksetzen" : "offen, antippen zum Abhaken"}`}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest",
                    isDone ? "border-transparent bg-sage" : "border-line bg-surface hover:border-forest/40",
                  )}
                >
                  <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl transition-colors", isDone ? "bg-forest text-forest-contrast" : "bg-surface-2 text-forest")}>
                    <Icon size={20} strokeWidth={1.8} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate font-semibold", isDone ? "text-forest" : "text-ink")}>{habit.name}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                      {weekCount !== null
                        ? <span className="tabular-nums">{weekCount}/{habit.weeklyTarget} diese Woche</span>
                        : habit.detail && <span className="truncate">{habit.detail}</span>}
                      {streak.value > 1 && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-amber-600 dark:text-amber-400">
                          <Flame size={12} />{formatStreak(streak)}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-full border-2 transition-colors", isDone ? "border-forest bg-forest text-forest-contrast" : "border-line text-transparent")}>
                    <Check size={18} strokeWidth={3} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

"use client";

import type { ReactNode } from "react";
import { BarChart3, CalendarDays, CheckCircle2, Dumbbell, ListTodo, Mountain, LogOut, Palette, Sparkles, TrendingUp, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

export type View = "today" | "stats" | "gym" | "progress" | "finger" | "calendar" | "tasks" | "finance";

export const viewHashes: Record<View, string> = { today: "heute", stats: "statistik", gym: "gym", progress: "gym-progress", finger: "fingertraining", calendar: "kalender", tasks: "aufgaben", finance: "finanzen" };

const items: { view: View; label: string; Icon: typeof CheckCircle2; long?: string }[] = [
  { view: "today", label: "Heute", Icon: CheckCircle2 },
  { view: "stats", label: "Statistik", Icon: BarChart3 },
  { view: "gym", label: "Gym", Icon: Dumbbell },
  { view: "progress", label: "Progress", Icon: TrendingUp, long: "Gym-Progress" },
  { view: "finger", label: "Klettern", Icon: Mountain, long: "Klettern" },
  { view: "calendar", label: "Kalender", Icon: CalendarDays },
  { view: "tasks", label: "Aufgaben", Icon: ListTodo },
  { view: "finance", label: "Finanzen", Icon: Wallet },
];

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="grid size-9 place-items-center rounded-xl bg-forest text-forest-contrast shadow-sm"><Sparkles size={17} strokeWidth={1.9} /></span>
      <span className="text-lg font-semibold tracking-tight text-ink">daymark</span>
    </span>
  );
}

/** Left sidebar on desktop (lg and up). */
export function Sidebar({
  view,
  onChange,
  badges,
  account,
  onSignOut,
  onOpenDesign,
  syncPill,
}: {
  view: View;
  onChange: (view: View) => void;
  badges: Partial<Record<View, number>>;
  account?: string;
  onSignOut?: () => void;
  onOpenDesign: () => void;
  syncPill?: ReactNode;
}) {
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-line bg-surface px-4 py-6 lg:flex">
      <div className="px-2"><Logo /></div>
      <nav aria-label="Hauptnavigation" className="mt-8 grid gap-1">
        {items.map(({ view: target, label, long, Icon }) => (
          <button
            key={target}
            type="button"
            onClick={() => onChange(target)}
            aria-current={view === target ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest",
              view === target ? "bg-sage text-forest" : "text-muted hover:bg-surface-2 hover:text-ink",
            )}
          >
            <Icon size={18} />
            <span className="flex-1 text-left">{long ?? label}</span>
            {badges[target] ? <span className="rounded-full bg-amber-500/15 px-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">{badges[target]}</span> : null}
          </button>
        ))}
      </nav>
      <div className="mt-auto grid gap-2 px-2 text-xs text-muted">
        {syncPill}
        <button type="button" onClick={onOpenDesign} className="inline-flex items-center gap-1.5 self-start rounded-lg py-1 font-medium hover:text-ink"><Palette size={13} />Design</button>
        {account && <p className="truncate" title={account}>{account}</p>}
        {onSignOut && (
          <button type="button" onClick={onSignOut} className="inline-flex items-center gap-1.5 self-start rounded-lg py-1 font-medium hover:text-ink"><LogOut size={13} />Abmelden</button>
        )}
        <p className="pt-2 text-[11px] opacity-70">Tipp: ← → wechselt den Tag</p>
      </div>
    </aside>
  );
}

/** Bottom tab bar on phones and tablets. */
export function BottomNav({ view, onChange, badges }: { view: View; onChange: (view: View) => void; badges: Partial<Record<View, number>> }) {
  return (
    <nav aria-label="Hauptnavigation" className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/90 backdrop-blur-lg lg:hidden">
      <div className="mx-auto grid max-w-2xl grid-cols-8">
        {items.map(({ view: target, label, Icon }) => (
          <button
            key={target}
            type="button"
            onClick={() => onChange(target)}
            aria-current={view === target ? "page" : undefined}
            className={cn("relative flex min-w-0 flex-col items-center gap-0.5 pb-2 pt-2.5 text-[10px] font-medium transition-colors sm:text-[11px]", view === target ? "text-forest" : "text-muted")}
          >
            <span className={cn("grid h-7 w-9 place-items-center rounded-full transition-colors sm:w-14", view === target && "bg-sage")}>
              <Icon size={20} strokeWidth={view === target ? 2.2 : 1.8} />
            </span>
            <span className="max-w-full truncate px-0.5">{label}</span>
            {badges[target] ? <span className="absolute right-[calc(50%-22px)] top-1.5 grid min-w-4 place-items-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">{badges[target]}</span> : null}
          </button>
        ))}
      </div>
    </nav>
  );
}

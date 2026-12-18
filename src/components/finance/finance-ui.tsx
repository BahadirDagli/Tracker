"use client";

import type { ComponentProps, ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatters, parseDateKey } from "@/lib/dates";
import { formatEuro, shiftMonth, type FinanceCategory } from "@/lib/finance";
import { cn } from "@/lib/utils";

export const inputClass = "h-10 w-full rounded-xl border border-line bg-surface px-3 text-base text-ink outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-forest sm:text-sm";

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid gap-1.5", className)}>
      <span className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function TextInput(props: ComponentProps<"input">) {
  return <input {...props} className={cn(inputClass, props.className)} />;
}

export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={cn(inputClass, "pr-8", props.className)} />;
}

/** Signed money amount, green for money in. */
export function Money({ cents, className, round, signed }: { cents: number; className?: string; round?: boolean; signed?: boolean }) {
  return (
    <span className={cn("tabular-nums", signed && cents > 0 && "text-forest", className)}>
      {signed && cents > 0 ? "+" : ""}{formatEuro(cents, round)}
    </span>
  );
}

export function CategoryDot({ category, className }: { category?: FinanceCategory | null; className?: string }) {
  return <i aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-full", className)} style={{ background: category?.color ?? "var(--line)" }} />;
}

export function monthLabel(monthKey: string) {
  return formatters.monthYear.format(parseDateKey(`${monthKey}-01`));
}

export function MonthSwitcher({ monthKey, maxMonth, onChange }: { monthKey: string; maxMonth?: string; onChange: (monthKey: string) => void }) {
  const canForward = !maxMonth || monthKey < maxMonth;
  return (
    <div className="inline-flex w-fit items-center gap-1 justify-self-start rounded-full border border-line bg-surface p-1">
      <button type="button" aria-label="Vorheriger Monat" onClick={() => onChange(shiftMonth(monthKey, -1))} className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><ChevronLeft size={16} /></button>
      <span className="min-w-32 text-center text-sm font-medium capitalize text-ink">{monthLabel(monthKey)}</span>
      <button type="button" aria-label="Nächster Monat" disabled={!canForward} onClick={() => onChange(shiftMonth(monthKey, 1))} className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"><ChevronRight size={16} /></button>
    </div>
  );
}

/** Horizontal progress bar; turns red above 100 %. */
export function Bar({ ratio, color, className }: { ratio: number; color?: string; className?: string }) {
  const over = ratio > 1;
  return (
    <div className={cn("h-2 overflow-hidden rounded-full bg-surface-2", className)}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%`, background: over ? "#e5484d" : color ?? "var(--forest)" }} />
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
      <p className="text-sm font-semibold text-ink">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function formatDateShort(dateKey: string) {
  return formatters.dayMonthYearShort.format(parseDateKey(dateKey));
}

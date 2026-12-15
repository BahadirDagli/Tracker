"use client";

import { CalendarClock } from "lucide-react";
import type { TodoItem, TodoPriority, TodoStatus } from "@/lib/local-store";
import { dueInfo, labelColor, priorityMeta, statusMeta } from "@/lib/tasks";
import { cn } from "@/lib/utils";

/** Status icon in the style of issue trackers: dashed, empty, half and checked circle. */
export function StatusIcon({ status, size = 16, className }: { status: TodoStatus; size?: number; className?: string }) {
  const common = { width: size, height: size, viewBox: "0 0 16 16", className: cn("shrink-0", className), "aria-hidden": true } as const;
  if (status === "backlog") {
    return <svg {...common}><circle cx="8" cy="8" r="6.25" fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="2.2 2" /></svg>;
  }
  if (status === "todo") {
    return <svg {...common}><circle cx="8" cy="8" r="6.25" fill="none" stroke="var(--muted)" strokeWidth="1.5" /></svg>;
  }
  if (status === "in_progress") {
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="6.25" fill="none" stroke="#d28e05" strokeWidth="1.5" />
        <path d="M8 4 A4 4 0 0 1 8 12 Z" fill="#d28e05" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="7" fill="var(--forest)" />
      <path d="M5 8.2 7.1 10.2 11 6" fill="none" stroke="var(--forest-contrast)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Priority as signal bars; "urgent" is a filled warning square. */
export function PriorityIcon({ priority, size = 16, className }: { priority: TodoPriority; size?: number; className?: string }) {
  const common = { width: size, height: size, viewBox: "0 0 16 16", className: cn("shrink-0", className), role: "img", "aria-label": priorityMeta[priority].label } as const;
  if (priority === 1) {
    return (
      <svg {...common}>
        <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill={priorityMeta[1].color} />
        <path d="M8 4.5v4.2" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="8" cy="11.3" r="1.05" fill="#fff" />
      </svg>
    );
  }
  if (priority === 0) {
    return (
      <svg {...common}>
        {[3, 8, 13].map((x) => <rect key={x} x={x - 1.25} y="7.25" width="2.5" height="1.5" rx="0.75" fill="var(--muted)" />)}
      </svg>
    );
  }
  const filled = priority === 2 ? 3 : priority === 3 ? 2 : 1;
  return (
    <svg {...common}>
      {[0, 1, 2].map((index) => (
        <rect key={index} x={2 + index * 4.5} y={10 - index * 3.5} width="3" height={4 + index * 3.5} rx="1" fill={index < filled ? "var(--ink)" : "var(--line)"} />
      ))}
    </svg>
  );
}

export function LabelChip({ label, className }: { label: string; className?: string }) {
  const color = labelColor(label);
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full border border-line px-1.5 py-px text-[10px] font-medium text-ink", className)}>
      <i className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{label}</span>
    </span>
  );
}

const dueTone = {
  overdue: "bg-red-500/10 text-red-700 dark:text-red-300",
  today: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  soon: "bg-sage text-forest",
  normal: "bg-surface-2 text-muted",
  none: "text-muted",
} as const;

export function DueBadge({ item, todayKey, className }: { item: TodoItem; todayKey: string; className?: string }) {
  if (item.scope === "none") return null;
  const info = dueInfo(item, todayKey);
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-medium tabular-nums", dueTone[info.tone], className)}>
      <CalendarClock size={11} />{info.label}
    </span>
  );
}

export function statusLabel(status: TodoStatus) {
  return statusMeta[status].label;
}

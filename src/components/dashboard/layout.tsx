import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The rounded, translucent card used for every dashboard section. */
export function Panel({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("rounded-[2rem] border border-line bg-white/80 shadow-card", className)} {...props} />;
}

/** Small uppercase eyebrow line above a heading, plus an optional aside on the right. */
export function SectionHeading({
  id,
  eyebrow,
  title,
  as: Heading = "h2",
  large = false,
  className,
  children,
}: {
  id: string;
  eyebrow: ReactNode;
  title: ReactNode;
  as?: "h1" | "h2";
  large?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("flex justify-between px-1", className)}>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">{eyebrow}</p>
        <Heading id={id} className={cn("mt-1 font-semibold tracking-tight text-ink", large ? "text-2xl" : "text-xl sm:text-2xl")}>{title}</Heading>
      </div>
      {children}
    </div>
  );
}

export function StatTile({
  label,
  value,
  unit,
  caption,
  highlight = false,
}: {
  label: string;
  value: string;
  unit?: string;
  caption: string;
  highlight?: boolean;
}) {
  return (
    <article className="rounded-2xl border border-line bg-white/80 p-3.5 shadow-card sm:p-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted sm:text-xs">{label}</p>
      <p className={cn("mt-2 text-xl font-semibold tabular-nums sm:text-2xl", highlight ? "text-forest" : "text-ink")}>
        {value}{unit && <span className="ml-1 text-xs font-medium text-muted">{unit}</span>}
      </p>
      <p className="mt-1 text-[10px] text-muted sm:text-xs">{caption}</p>
    </article>
  );
}

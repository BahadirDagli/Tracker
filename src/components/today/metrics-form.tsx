"use client";

import { Activity, NotebookPen } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { formatNumber } from "@/lib/dates";
import { macroMetrics, mainMetrics, moodOptions, NOTE_MAX, sleepQualityOptions, type NumericField, type RatingOption, type TrackerField, type TrackerValues } from "@/lib/tracker-config";
import { cn } from "@/lib/utils";

function toNumber(value: string | undefined) {
  if (!value || value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function MetricsForm({
  values,
  previous,
  onChange,
  footer,
}: {
  values: TrackerValues;
  /** Most recent earlier value per field, shown as a hint. */
  previous: Partial<Record<NumericField, number>>;
  onChange: (field: TrackerField, value: string) => void;
  footer?: React.ReactNode;
}) {
  const macros = macroMetrics.map((macro) => ({ ...macro, grams: toNumber(values[macro.field]) ?? 0 }));
  const macroKcal = macros[0].grams * 4 + macros[1].grams * 4 + macros[2].grams * 9;

  return (
    <Card aria-labelledby="metrics-heading">
      <CardHeader id="metrics-heading" title="Tageswerte" icon={<Activity size={16} />} subtitle="Speichert automatisch" />
      <div className="grid grid-cols-3 gap-2">
        {mainMetrics.map(({ field, label, unit, digits, input }) => {
          const current = toNumber(values[field]);
          const before = previous[field];
          const delta = field === "weight" && current !== null && before !== undefined ? current - before : null;
          return (
            <label key={field} className="flex min-w-0 flex-col rounded-2xl bg-surface-2 p-3 focus-within:ring-2 focus-within:ring-forest">
              <span className="truncate text-xs font-medium text-muted">{label}</span>
              <span className="mt-1 flex items-baseline gap-1">
                <input
                  type="number"
                  min="0"
                  max={"max" in input ? input.max : undefined}
                  step={input.step}
                  inputMode={input.inputMode}
                  value={values[field]}
                  onChange={(event) => onChange(field, event.target.value)}
                  placeholder={before !== undefined ? formatNumber(before, digits).replace(/\./g, "") : "—"}
                  aria-label={input.ariaLabel}
                  className="w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums text-ink outline-none placeholder:text-muted/50"
                />
                <span className="shrink-0 text-[11px] text-muted">{unit}</span>
              </span>
              <span className="mt-0.5 h-4 truncate text-[11px] text-muted">
                {delta !== null
                  ? <span className={cn("font-medium", delta > 0 ? "text-amber-600 dark:text-amber-400" : delta < 0 ? "text-forest" : "")}>{delta > 0 ? "+" : ""}{formatNumber(delta)} {unit}</span>
                  : before !== undefined ? `zuletzt ${formatNumber(before, digits)}` : ""}
              </span>
            </label>
          );
        })}
      </div>

      <div className="mt-2 rounded-2xl bg-surface-2 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium text-muted">Makros (g)</span>
          {macroKcal > 0 && <span className="text-[11px] tabular-nums text-muted">≈ {formatNumber(macroKcal, 0)} kcal</span>}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {macros.map(({ field, label, color }) => (
            <label key={field} className="min-w-0">
              <span className="mb-1 flex items-center gap-1.5 truncate text-[11px] text-muted"><i className="size-2 shrink-0 rounded-full" style={{ background: color }} />{label}</span>
              <input type="number" min="0" step="1" inputMode="numeric" value={values[field]} onChange={(event) => onChange(field, event.target.value)} placeholder="—" aria-label={`${label} in Gramm`} className="h-10 w-full min-w-0 rounded-xl bg-surface px-2.5 text-base font-semibold tabular-nums text-ink outline-none placeholder:font-normal placeholder:text-muted/60 focus-visible:ring-2 focus-visible:ring-forest" />
            </label>
          ))}
        </div>
        {macroKcal > 0 && (
          <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-surface" aria-hidden="true">
            {macros.map(({ field, grams, color }, index) => (
              <span key={field} style={{ width: `${((grams * (index === 2 ? 9 : 4)) / macroKcal) * 100}%`, background: color }} />
            ))}
          </div>
        )}
      </div>

      <div className="mt-2 rounded-2xl bg-surface-2 p-3">
        <EmojiRating label="Wie hast du geschlafen?" ariaLabel="Schlafqualität" options={sleepQualityOptions} value={values.sleep_quality} onChange={(value) => onChange("sleep_quality", value)} />
        <EmojiRating className="mt-3" label="Wie war der Tag?" ariaLabel="Stimmung" options={moodOptions} value={values.mood} onChange={(value) => onChange("mood", value)} />
        <label className="mt-3 block">
          <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted"><NotebookPen size={13} />Notiz</span>
          <textarea
            value={values.note}
            maxLength={NOTE_MAX}
            rows={2}
            onChange={(event) => onChange("note", event.target.value)}
            placeholder="Was ist dir heute aufgefallen?"
            className="w-full resize-y rounded-xl bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-muted/60 focus-visible:ring-2 focus-visible:ring-forest"
          />
        </label>
      </div>
      {footer}
    </Card>
  );
}

function EmojiRating({
  label,
  ariaLabel,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  ariaLabel: string;
  options: readonly RatingOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="mb-2 text-xs font-medium text-muted">{label}</p>
      <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={ariaLabel}>
        {options.map((option) => {
          const selected = value === String(option.value);
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={option.label}
              onClick={() => onChange(selected ? "" : String(option.value))}
              className={cn("flex flex-col items-center gap-1 rounded-xl py-2 transition-all", selected ? "bg-surface text-forest shadow-sm ring-2 ring-forest" : "text-muted hover:bg-surface/60 hover:text-ink")}
            >
              <option.icon size={22} strokeWidth={1.6} aria-hidden="true" />
              <span className={cn("text-[10px]", selected ? "font-medium" : "")}>{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

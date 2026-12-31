"use client";

import { useState, type ReactNode } from "react";
import { Calculator } from "lucide-react";
import { Card, CardHeader, Sheet } from "@/components/ui/card";
import {
  activityLevels,
  energyNeeds,
  inLimits,
  minHealthyWeight,
  settingLimits,
  withKcal,
  MAX_DEFICIT,
  PROTEIN_RANGE,
  type ActivityId,
  type CutSettings,
  type EnergyNeeds,
  type NumericSetting,
  type Sex,
} from "@/lib/cut";
import { formatNumber } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const inputClass = "h-11 w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-base tabular-nums text-ink outline-none focus-visible:ring-2 focus-visible:ring-forest";
export const primaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-forest px-4 py-2 text-sm font-semibold text-forest-contrast transition-colors hover:bg-forest/90 disabled:opacity-50";
export const secondaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-2";

type Drafts = Partial<Record<NumericSetting, string>>;

const parse = (value: string | undefined) => value === undefined || value.trim() === "" ? null : Number(value.replace(",", "."));

/** Number fields are edited as text and only checked against their limits. */
function useDrafts(settings: CutSettings, fields: readonly NumericSetting[]) {
  const [drafts, setDrafts] = useState<Drafts>(() => Object.fromEntries(fields.map((field) => [field, settings[field] === null ? "" : String(settings[field])])));
  const invalid = fields.filter((field) => !inLimits(field, parse(drafts[field])));
  const values = Object.fromEntries(fields.filter((field) => !invalid.includes(field)).map((field) => [field, parse(drafts[field])])) as Partial<CutSettings>;
  return { drafts, invalid, values, set: (field: NumericSetting, value: string) => setDrafts((current) => ({ ...current, [field]: value })) };
}

function NumberField({ field, label, unit, step = "1", form, hint }: { field: NumericSetting; label: string; unit?: string; step?: string; form: ReturnType<typeof useDrafts>; hint?: string }) {
  const [min, max] = settingLimits[field];
  const wrong = form.invalid.includes(field) && Boolean(form.drafts[field]);
  return (
    <label className="grid content-start gap-1.5 text-xs font-medium text-muted">
      <span>{label}{unit && ` (${unit})`}</span>
      <input type="number" inputMode="decimal" min={min} max={max} step={step} value={form.drafts[field] ?? ""} onChange={(event) => form.set(field, event.target.value)} aria-invalid={wrong} className={cn(inputClass, wrong && "border-red-500")} />
      {wrong ? <span className="font-normal text-red-600">{formatNumber(min)} bis {formatNumber(max)}</span> : hint && <span className="font-normal">{hint}</span>}
    </label>
  );
}

function Choice<T extends string>({ label, value, options, onChange, columns = "grid-cols-2" }: { label: string; value: T | null; options: { id: T; label: string; hint?: string }[]; onChange: (value: T) => void; columns?: string }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted">{label}</p>
      <div role="radiogroup" aria-label={label} className={cn("grid gap-2", columns)}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            onClick={() => onChange(option.id)}
            className={cn("rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest", value === option.id ? "border-forest bg-sage text-forest" : "border-line text-ink hover:bg-surface-2")}
          >
            {option.label}
            {option.hint && <span className={cn("mt-0.5 block text-[11px] font-normal", value === option.id ? "text-forest" : "text-muted")}>{option.hint}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

const needsFields = ["age", "heightCm", "boulderUsual", "boulderMinutes", "strengthPerWeek", "strengthMinutes"] as const;

/** Asks for everything the calorie formula needs and shows how the result is built. */
export function EnergyCard({ settings, weight, inDeficit, beforeFirstReview, onSave }: { settings: CutSettings; weight: number; inDeficit: boolean; beforeFirstReview: boolean; onSave: (settings: CutSettings) => void }) {
  const saved = energyNeeds(settings, weight);
  const [editing, setEditing] = useState(false);
  const open = editing || !saved;

  return (
    <Card aria-labelledby="cut-energy">
      <CardHeader id="cut-energy" title="Dein Kalorienbedarf" icon={<Calculator size={18} />} subtitle={open ? "Ein paar Angaben, dann rechnet die App aus, mit wie viel kcal du dein Gewicht hältst" : `Gerechnet mit ${formatNumber(weight)} kg`}>
        {!open && <button type="button" onClick={() => setEditing(true)} className="shrink-0 text-xs font-medium text-forest hover:underline">Bearbeiten</button>}
      </CardHeader>
      {open
        ? <EnergyForm settings={settings} weight={weight} onCancel={saved ? () => setEditing(false) : undefined} onSave={(next) => { onSave(next); setEditing(false); }} />
        : <EnergyResult needs={saved} settings={settings} inDeficit={inDeficit} beforeFirstReview={beforeFirstReview} onSave={onSave} />}
    </Card>
  );
}

function EnergyBreakdown({ needs }: { needs: EnergyNeeds }) {
  const parts = [
    { label: "Grundumsatz", value: needs.resting, color: "var(--heat-4)" },
    { label: "Alltag", value: needs.everyday, color: "var(--heat-3)" },
    { label: "Training", value: needs.training, color: "var(--heat-2)" },
  ];
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  return (
    <div>
      <p className="text-xs font-medium text-muted">Gewicht halten</p>
      <p className="text-3xl font-semibold tabular-nums tracking-tight text-ink">{formatNumber(needs.maintenance, 0)} <span className="text-sm font-medium text-muted">kcal pro Tag</span></p>
      <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {parts.map((part) => <span key={part.label} style={{ width: `${(part.value / total) * 100}%`, background: part.color }} />)}
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
        {parts.map((part) => (
          <div key={part.label}>
            <dt className="flex items-center gap-1.5 text-muted"><i className="size-2 rounded-full" style={{ background: part.color }} />{part.label}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-ink">{formatNumber(part.value, 0)} kcal</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function EnergyResult({ needs, settings, inDeficit, beforeFirstReview, onSave }: { needs: EnergyNeeds; settings: CutSettings; inDeficit: boolean; beforeFirstReview: boolean; onSave: (settings: CutSettings) => void }) {
  const deficit = needs.maintenance - settings.kcal;
  const inRange = deficit >= 300 && deficit <= MAX_DEFICIT;
  const suggested = withKcal(settings, needs.suggested);
  // Once real weights decide (every 14 days), the formula only speaks up about a deficit that is too large.
  const showTarget = inDeficit && (inRange || beforeFirstReview || deficit > MAX_DEFICIT);
  return (
    <div className="grid gap-4">
      <EnergyBreakdown needs={needs} />
      {showTarget && <div className={cn("rounded-2xl p-3 text-sm", inRange ? "bg-surface-2 text-ink" : "bg-amber-500/10 text-amber-900 dark:text-amber-200")}>
        <p>
          Dein Ziel von {formatNumber(settings.kcal, 0)} kcal {deficit > 0 ? `ist ein Defizit von ${formatNumber(deficit, 0)} kcal` : "ist kein Defizit"}.
          {inRange ? " Das passt zum Plan von 300 bis 500 kcal." : deficit > MAX_DEFICIT ? " Mehr als 500 kcal sind zu viel, das kostet Kraft und Muskeln." : " Für 0,4 bis 0,5 kg pro Woche ist das zu wenig."}
        </p>
        {!inRange && (
          <button type="button" onClick={() => onSave(suggested)} className={cn(primaryButton, "mt-3 w-full")}>
            Ziel auf {formatNumber(suggested.kcal, 0)} kcal setzen
          </button>
        )}
        {!inRange && <p className="mt-2 text-xs">Kohlenhydrate {formatNumber(settings.carbs, 0)} → {formatNumber(suggested.carbs, 0)} g, Protein und Fett bleiben.</p>}
      </div>}
      {Math.abs(settings.maintainKcal - needs.maintenance) >= 50 && (
        <button type="button" onClick={() => onSave({ ...settings, maintainKcal: needs.maintenance })} className={secondaryButton}>
          {formatNumber(needs.maintenance, 0)} statt {formatNumber(settings.maintainKcal, 0)} kcal für Pause und Halten nutzen
        </button>
      )}
      <p className="text-xs text-muted">Formel: Mifflin-St Jeor mal Alltagsfaktor plus Training im Wochenschnitt. Das ist eine Schätzung. Die Prüfung alle 14 Tage gleicht sie mit deinem echten Gewicht ab.</p>
    </div>
  );
}

function EnergyForm({ settings, weight, onSave, onCancel }: { settings: CutSettings; weight: number; onSave: (settings: CutSettings) => void; onCancel?: () => void }) {
  const form = useDrafts(settings, needsFields);
  const [sex, setSex] = useState<Sex | null>(settings.sex);
  const [activity, setActivity] = useState<ActivityId | null>(settings.activity);
  const next: CutSettings = { ...settings, ...form.values, sex, activity };
  const needs = form.invalid.length === 0 ? energyNeeds(next, weight) : null;

  return (
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (needs) onSave({ ...next, maintainKcal: needs.maintenance }); }}>
      <Choice label="Welches Geschlecht soll die Formel verwenden?" value={sex} onChange={setSex} options={[{ id: "male", label: "Männlich" }, { id: "female", label: "Weiblich" }]} />
      <div className="grid grid-cols-2 gap-3">
        <NumberField field="age" label="Wie alt bist du?" unit="Jahre" form={form} hint="Ab 18 Jahren" />
        <NumberField field="heightCm" label="Wie groß bist du?" unit="cm" form={form} />
      </div>
      <Choice label="Wie sieht dein Alltag ohne Sport aus?" value={activity} onChange={setActivity} options={activityLevels} columns="sm:grid-cols-2" />
      <div className="grid grid-cols-2 gap-3">
        <NumberField field="boulderUsual" label="Bouldern pro Woche" unit="Einheiten" step="0.5" form={form} hint="1- bis 2-mal = 1,5" />
        <NumberField field="boulderMinutes" label="Dauer Bouldern" unit="min" step="5" form={form} />
        <NumberField field="strengthPerWeek" label="Kraft pro Woche" unit="Einheiten" form={form} />
        <NumberField field="strengthMinutes" label="Dauer Kraft" unit="min" step="5" form={form} />
      </div>
      {needs ? <div className="rounded-2xl bg-surface-2 p-3"><EnergyBreakdown needs={needs} /></div> : <p className="rounded-2xl bg-surface-2 p-3 text-sm text-muted">Fülle alle Felder aus, dann erscheint hier dein Bedarf.</p>}
      <div className="flex gap-2">
        {onCancel && <button type="button" onClick={onCancel} className={secondaryButton}>Abbrechen</button>}
        <button type="submit" disabled={!needs} className={cn(primaryButton, "flex-1")}>Angaben speichern</button>
      </div>
    </form>
  );
}

const goalFields = ["startWeight", "targetMin", "targetMax", "kcal", "maintainKcal", "compKcal", "protein", "carbs", "fat", "meals", "strengthPerWeek", "boulderPerWeek"] as const;

function DateField({ label, value, onChange, hint }: { label: string; value: string; onChange: (value: string) => void; hint?: string }) {
  return (
    <label className="grid content-start gap-1.5 text-xs font-medium text-muted">
      <span>{label}</span>
      <input type="date" value={value} onChange={(event) => onChange(event.target.value)} className={inputClass} />
      {hint && <span className="font-normal">{hint}</span>}
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-ink">{title}</legend>
      <div className="grid grid-cols-2 gap-3">{children}</div>
    </fieldset>
  );
}

/** Mount only while open, so it always starts from the saved values. */
export function GoalsSheet({ settings, onSave, onClose }: { settings: CutSettings; onSave: (settings: CutSettings) => void; onClose: () => void }) {
  const form = useDrafts(settings, goalFields);
  const [startDate, setStartDate] = useState(settings.startDate);
  const [goalDate, setGoalDate] = useState(settings.goalDate);
  const [compDate, setCompDate] = useState(settings.compDate ?? "");
  const next: CutSettings = { ...settings, ...form.values, startDate, goalDate, compDate: compDate || null };
  const healthy = minHealthyWeight(settings.heightCm);
  const error = form.invalid.length ? "Prüfe die markierten Felder."
    : !startDate || !goalDate || goalDate <= startDate ? "Das Zieldatum muss nach dem Start liegen."
    : next.targetMin > next.targetMax ? "Das Zielgewicht „von“ darf nicht über „bis“ liegen."
    : next.targetMax >= next.startWeight ? "Das Zielgewicht muss unter dem Startgewicht liegen."
    : next.targetMin < healthy ? `Unter ${formatNumber(healthy)} kg wärst du für deine Größe untergewichtig.`
    : "";
  const macroKcal = next.protein * 4 + next.carbs * 4 + next.fat * 9;

  return (
    <Sheet
      open
      onClose={onClose}
      title="Ziele bearbeiten"
      footer={(
        <div className="grid gap-2">
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <button type="button" disabled={Boolean(error)} onClick={() => { onSave(next); onClose(); }} className={primaryButton}>Speichern</button>
        </div>
      )}
    >
      <div className="grid gap-6">
        <Group title="Gewicht">
          <DateField label="Start" value={startDate} onChange={setStartDate} />
          <NumberField field="startWeight" label="Startgewicht" unit="kg" step="0.1" form={form} />
          <NumberField field="targetMin" label="Zielgewicht von" unit="kg" step="0.1" form={form} hint="Ab hier: Gewicht halten" />
          <NumberField field="targetMax" label="Zielgewicht bis" unit="kg" step="0.1" form={form} />
          <DateField label="Ziel erreicht bis" value={goalDate} onChange={setGoalDate} />
          <DateField label="Comp-Datum" value={compDate} onChange={setCompDate} hint="7 Tage davor kein Defizit" />
        </Group>
        <Group title="Tagesziele">
          <NumberField field="kcal" label="Kalorien" unit="kcal" step="10" form={form} />
          <NumberField field="protein" label="Protein" unit="g" form={form} hint={`Empfohlen ${PROTEIN_RANGE.min} bis ${PROTEIN_RANGE.max} g`} />
          <NumberField field="carbs" label="Kohlenhydrate" unit="g" form={form} />
          <NumberField field="fat" label="Fett" unit="g" form={form} />
          <NumberField field="meals" label="Mahlzeiten mit Protein" form={form} hint="3 bis 5" />
          <p className="self-center text-xs text-muted">Makros ergeben zusammen {formatNumber(macroKcal, 0)} kcal.</p>
        </Group>
        <Group title="Ohne Defizit">
          <NumberField field="compKcal" label="Comp-Woche" unit="kcal" step="10" form={form} />
          <NumberField field="maintainKcal" label="Pause und Halten" unit="kcal" step="10" form={form} />
        </Group>
        <Group title="Wochenziele">
          <NumberField field="strengthPerWeek" label="Krafteinheiten" form={form} hint="Schwer, wenig Umfang" />
          <NumberField field="boulderPerWeek" label="Bouldereinheiten" form={form} />
        </Group>
      </div>
    </Sheet>
  );
}

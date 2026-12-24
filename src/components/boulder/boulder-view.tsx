"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, BarChart3, CalendarDays, Gauge, History, Mountain, Pencil, Plus, Target, Trash2, X } from "lucide-react";
import { MetricChart, type ChartPoint } from "@/components/charts/metric-chart";
import { Card, CardHeader, SegmentedControl, Sheet, StatTile } from "@/components/ui/card";
import { formatNumber, formatters, getDateKey, getIsoWeekStart, getIsoWeekValue, parseDateKey } from "@/lib/dates";
import {
  BOULDER_NOTE_MAX,
  boardNames,
  boulderPlan,
  boulderSessionTypes,
  climbResults,
  fbGrades,
  gradePyramid,
  hardestGrade,
  nextPlanSlot,
  percentOfBody,
  sessionLoad,
  sessionTypeById,
  type Benchmark,
  type BoardName,
  type BoulderSession,
  type Climb,
  type ClimbResult,
} from "@/lib/boulder";
import { cn } from "@/lib/utils";

const inputClass = "h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest";

function daysBefore(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() - days);
  return getDateKey(date);
}

function numberOrNull(value: string) {
  const number = Number(value.replace(",", "."));
  return value.trim() !== "" && Number.isFinite(number) ? number : null;
}

function kg(value: number | null) {
  return value === null ? "—" : `${value > 0 ? "+" : ""}${formatNumber(value)} kg`;
}

/* ------------------------------------------------------------------ */
/* Main view                                                           */
/* ------------------------------------------------------------------ */

export function BoulderView({
  sessions,
  todayKey,
  migrationNote,
  calendar,
  onSave,
  onDelete,
}: {
  sessions: BoulderSession[];
  todayKey: string;
  migrationNote: boolean;
  calendar: ReactNode;
  onSave: (session: BoulderSession) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState<BoulderSession | null>(null);
  const slot = nextPlanSlot(sessions);
  const planned = boulderPlan[slot];
  const plannedType = sessionTypeById(planned.type);

  const weekStart = getIsoWeekStart(getIsoWeekValue(todayKey)) ?? todayKey;
  const weekSessions = sessions.filter((session) => session.dateKey >= weekStart);
  const recent = sessions.filter((session) => session.dateKey >= daysBefore(todayKey, 56));
  const topGrade = hardestGrade(recent, ["flash", "top"]);
  const flashGrade = hardestGrade(recent, ["flash"]);

  function startSession(type: string, planSlot: number | null) {
    setEditing({
      id: crypto.randomUUID(),
      dateKey: todayKey,
      type,
      planSlot,
      location: sessions[0]?.location ?? "",
      board: sessionTypeById(type)?.usesBoard ? sessions.find((session) => session.board)?.board ?? "moon" : null,
      boardAngle: sessionTypeById(type)?.usesBoard ? sessions.find((session) => session.boardAngle)?.boardAngle ?? 40 : null,
      durationMin: 90,
      rpe: null,
      pain: null,
      note: "",
      climbs: [],
      benchmark: type === "benchmark" ? { bodyKg: sessions.find((session) => session.benchmark?.bodyKg)?.benchmark?.bodyKg ?? null, hangKg: null, pullKg: null, enduranceSec: null } : null,
      updatedAt: "",
    });
  }

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Bouldern</h1>
        <p className="text-sm text-muted">Sessions nach Plan loggen, Grade in Fb</p>
      </div>

      {migrationNote && (
        <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>Die Datenbank-Migration 012 fehlt noch. Sessions werden bis dahin nur auf diesem Gerät gespeichert.</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Diese Woche" value={String(weekSessions.length)} unit={weekSessions.length === 1 ? "Session" : "Sessions"} icon={<Mountain size={13} />} tone={weekSessions.length ? "accent" : "default"} />
        <StatTile label="Top-Grad" value={topGrade ?? "—"} caption="letzte 8 Wochen" />
        <StatTile label="Flash-Grad" value={flashGrade ?? "—"} caption="letzte 8 Wochen" />
        <StatTile label="Last" value={String(weekSessions.reduce((sum, session) => sum + sessionLoad(session), 0))} caption="Min × RPE, diese Woche" />
      </div>

      <Card aria-labelledby="boulder-calendar">
        <CardHeader id="boulder-calendar" title="Sportkalender" icon={<CalendarDays size={18} />} />
        {calendar}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card aria-labelledby="boulder-next">
          <CardHeader id="boulder-next" title={`Nächste Session: ${plannedType?.name ?? planned.type}`} icon={<Target size={18} />} subtitle={`Woche ${planned.week} von 8${planned.light ? " · leichte Woche" : ""}`} />
          {plannedType && <TypeDetails type={plannedType.id} />}
          <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
            <button type="button" onClick={() => startSession(planned.type, slot)} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-forest px-4 text-sm font-semibold text-forest-contrast hover:bg-forest/90">
              <Plus size={16} />Session loggen
            </button>
            <button type="button" onClick={() => startSession("free", null)} className="h-11 rounded-xl border border-line px-4 text-sm font-medium text-ink hover:bg-surface-2">Andere</button>
          </div>
          <PlanStrip current={slot} />
        </Card>

        <PyramidCard sessions={recent} />
      </div>

      <BenchmarkCard sessions={sessions} onStart={() => startSession("benchmark", null)} />

      <SessionHistory sessions={sessions} onEdit={setEditing} onDelete={onDelete} />

      {editing && (
        <SessionSheet
          key={editing.id}
          initial={editing}
          onClose={() => setEditing(null)}
          onSave={(session) => { onSave(session); setEditing(null); }}
        />
      )}
    </div>
  );
}

function TypeDetails({ type }: { type: string }) {
  const details = sessionTypeById(type);
  if (!details) return null;
  return (
    <dl className="grid gap-1.5 rounded-2xl bg-surface-2 p-3 text-sm">
      <div className="flex justify-between gap-3"><dt className="text-muted">Ziel</dt><dd className="text-right text-ink">{details.goal}</dd></div>
      <div className="flex justify-between gap-3"><dt className="text-muted">Ablauf</dt><dd className="text-right text-ink">{details.protocol}</dd></div>
      <div className="flex justify-between gap-3"><dt className="text-muted">Schwierigkeit</dt><dd className="text-right text-ink">{details.intensity}</dd></div>
      <div className="flex justify-between gap-3"><dt className="text-muted">Pause</dt><dd className="text-right text-ink">{details.rest}</dd></div>
    </dl>
  );
}

function PlanStrip({ current }: { current: number }) {
  return (
    <ol aria-label="8-Wochen-Plan" className="mt-4 flex flex-wrap gap-1">
      {boulderPlan.map((entry, index) => (
        <li
          key={index}
          title={`Woche ${entry.week}: ${sessionTypeById(entry.type)?.name ?? entry.type}`}
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-medium",
            index === current ? "bg-forest text-forest-contrast" : index < current ? "bg-sage text-forest" : "bg-surface-2 text-muted",
          )}
        >
          {entry.week}·{sessionTypeById(entry.type)?.name.split(" ")[0]}
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Grade pyramid                                                       */
/* ------------------------------------------------------------------ */

function PyramidCard({ sessions }: { sessions: BoulderSession[] }) {
  const rows = gradePyramid(sessions).slice(0, 8);
  const max = Math.max(1, ...rows.map((row) => row.flash + row.top));
  return (
    <Card aria-labelledby="boulder-pyramid">
      <CardHeader id="boulder-pyramid" title="Grad-Pyramide" icon={<BarChart3 size={18} />} subtitle="Tops der letzten 8 Wochen" />
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">Noch keine getoppten Boulder geloggt.</p>
      ) : (
        <>
          <ul className="grid gap-1.5">
            {rows.map((row) => (
              <li key={row.grade} className="grid grid-cols-[3rem_1fr_2rem] items-center gap-2 text-sm">
                <span className="font-semibold tabular-nums text-ink">{row.grade}</span>
                <span className="flex h-5 overflow-hidden rounded-md bg-surface-2">
                  <span className="h-full bg-forest" style={{ width: `${(row.flash / max) * 100}%` }} />
                  <span className="h-full bg-forest/45" style={{ width: `${(row.top / max) * 100}%` }} />
                </span>
                <span className="text-right tabular-nums text-muted">{row.flash + row.top}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex gap-4 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-forest" />Flash</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-forest/45" />Top</span>
          </p>
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Benchmarks                                                          */
/* ------------------------------------------------------------------ */

function BenchmarkCard({ sessions, onStart }: { sessions: BoulderSession[]; onStart: () => void }) {
  const tests = sessions.filter((session) => session.benchmark);
  const [latest, previous] = tests;
  const points: ChartPoint[] = [...tests].reverse().map((session) => {
    const date = parseDateKey(session.dateKey);
    return {
      key: session.id,
      label: formatters.dayMonthShort.format(date),
      tooltipLabel: formatters.weekdayDayMonth.format(date),
      value: percentOfBody(session.benchmark?.bodyKg ?? null, session.benchmark?.hangKg ?? null),
    };
  });

  const rows: { label: string; value: (benchmark: Benchmark) => string; delta: (now: Benchmark, before: Benchmark) => number | null; unit: string }[] = [
    {
      label: "Fingerkraft (20 mm, 7 s)",
      value: (benchmark) => `${kg(benchmark.hangKg)}${percentOfBody(benchmark.bodyKg, benchmark.hangKg) ? ` · ${percentOfBody(benchmark.bodyKg, benchmark.hangKg)} % KG` : ""}`,
      delta: (now, before) => now.hangKg !== null && before.hangKg !== null ? now.hangKg - before.hangKg : null,
      unit: "kg",
    },
    {
      label: "Klimmzug (2 Wdh.)",
      value: (benchmark) => `${kg(benchmark.pullKg)}${percentOfBody(benchmark.bodyKg, benchmark.pullKg) ? ` · ${percentOfBody(benchmark.bodyKg, benchmark.pullKg)} % KG` : ""}`,
      delta: (now, before) => now.pullKg !== null && before.pullKg !== null ? now.pullKg - before.pullKg : null,
      unit: "kg",
    },
    {
      label: "Hängen bei 60 %",
      value: (benchmark) => benchmark.enduranceSec === null ? "—" : `${benchmark.enduranceSec} s`,
      delta: (now, before) => now.enduranceSec !== null && before.enduranceSec !== null ? now.enduranceSec - before.enduranceSec : null,
      unit: "s",
    },
    {
      label: "Körpergewicht",
      value: (benchmark) => benchmark.bodyKg === null ? "—" : `${formatNumber(benchmark.bodyKg)} kg`,
      delta: (now, before) => now.bodyKg !== null && before.bodyKg !== null ? now.bodyKg - before.bodyKg : null,
      unit: "kg",
    },
  ];

  return (
    <Card aria-labelledby="boulder-benchmarks">
      <CardHeader
        id="boulder-benchmarks"
        title="Benchmarks"
        icon={<Gauge size={18} />}
        subtitle={latest ? `Zuletzt ${formatters.dayMonthYearShort.format(parseDateKey(latest.dateKey))} · alle 8 Wochen testen` : "Alle 8 Wochen testen, gleiche Leiste und gleiches Aufwärmen"}
      >
        <button type="button" onClick={onStart} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-xs font-medium text-ink hover:bg-surface-2"><Plus size={14} />Test</button>
      </CardHeader>
      {!latest?.benchmark ? (
        <p className="py-4 text-center text-sm text-muted">Noch kein Benchmark-Tag geloggt.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <ul className="grid divide-y divide-line">
            {rows.map((row) => {
              const delta = previous?.benchmark ? row.delta(latest.benchmark!, previous.benchmark) : null;
              return (
                <li key={row.label} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="text-muted">{row.label}</span>
                  <span className="text-right font-medium tabular-nums text-ink">
                    {row.value(latest.benchmark!)}
                    {delta !== null && delta !== 0 && (
                      <span className={cn("ml-2 text-xs", delta > 0 ? "text-forest" : "text-amber-700 dark:text-amber-300")}>{delta > 0 ? "+" : ""}{formatNumber(delta)} {row.unit}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {points.filter((point) => point.value !== null).length >= 2 && (
            <div>
              <p className="mb-2 text-xs font-medium text-muted">Fingerkraft in % Körpergewicht</p>
              <MetricChart points={points} type="area" unit="%" digits={0} average={null} />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

function climbSummary(climbs: Climb[]) {
  const sends = climbs.filter((climb) => climb.result !== "project");
  const top = hardestGrade([{ climbs } as BoulderSession], ["flash", "top"]);
  return [
    `${sends.length} ${sends.length === 1 ? "Top" : "Tops"}`,
    top ? `max ${top}` : null,
    climbs.length - sends.length ? `${climbs.length - sends.length} Projekt${climbs.length - sends.length === 1 ? "" : "e"}` : null,
  ].filter(Boolean).join(" · ");
}

function SessionHistory({ sessions, onEdit, onDelete }: { sessions: BoulderSession[]; onEdit: (session: BoulderSession) => void; onDelete: (id: string) => void }) {
  const [limit, setLimit] = useState(15);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  return (
    <Card aria-labelledby="boulder-history">
      <CardHeader id="boulder-history" title="Verlauf" icon={<History size={18} />} subtitle={`${sessions.length} ${sessions.length === 1 ? "Session" : "Sessions"}`} />
      {sessions.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">Noch keine Sessions geloggt.</p>
      ) : (
        <ul className="grid divide-y divide-line">
          {sessions.slice(0, limit).map((session) => (
            <li key={session.id} className="flex items-start gap-3 py-3">
              <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-sage text-forest"><Mountain size={16} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{sessionTypeById(session.type)?.name ?? session.type}</p>
                <p className="text-xs text-muted">
                  {[
                    formatters.weekdayDayMonth.format(parseDateKey(session.dateKey)),
                    session.location || null,
                    session.board ? `${boardNames[session.board]}${session.boardAngle !== null ? ` ${session.boardAngle}°` : ""}` : null,
                    session.durationMin ? `${session.durationMin} min` : null,
                    session.rpe ? `RPE ${session.rpe}` : null,
                    session.pain ? `Schmerz ${session.pain}/10` : null,
                  ].filter(Boolean).join(" · ")}
                </p>
                {session.climbs.length > 0 && <p className="text-xs text-muted">{climbSummary(session.climbs)}</p>}
                {session.note && <p className="mt-1 text-xs text-ink">{session.note}</p>}
              </div>
              {pendingDelete === session.id ? (
                <span className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => setPendingDelete(null)} className="rounded-full border border-line px-2.5 py-1 text-xs font-medium text-muted">Nein</button>
                  <button type="button" onClick={() => { onDelete(session.id); setPendingDelete(null); }} className="rounded-full bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">Löschen</button>
                </span>
              ) : (
                <span className="flex shrink-0">
                  <button type="button" onClick={() => onEdit(session)} aria-label="Session bearbeiten" className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><Pencil size={15} /></button>
                  <button type="button" onClick={() => setPendingDelete(session.id)} aria-label="Session löschen" className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-red-600"><Trash2 size={15} /></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions.length > limit && (
        <button type="button" onClick={() => setLimit(limit + 15)} className="mt-2 w-full rounded-xl py-2 text-xs font-medium text-forest hover:bg-surface-2">Mehr anzeigen</button>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Log sheet                                                           */
/* ------------------------------------------------------------------ */

function ScalePicker({ label, value, min, max, onChange }: { label: string; value: number | null; min: number; max: number; onChange: (value: number | null) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-medium text-muted">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {Array.from({ length: max - min + 1 }, (_, index) => min + index).map((number) => (
          <button
            key={number}
            type="button"
            aria-pressed={value === number}
            onClick={() => onChange(value === number ? null : number)}
            className={cn("grid h-8 min-w-8 place-items-center rounded-lg px-1.5 text-xs font-semibold tabular-nums", value === number ? "bg-forest text-forest-contrast" : "bg-surface-2 text-ink hover:bg-sage")}
          >
            {number}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function SessionSheet({ initial, onClose, onSave }: { initial: BoulderSession; onClose: () => void; onSave: (session: BoulderSession) => void }) {
  const [session, setSession] = useState(initial);
  const [grade, setGrade] = useState(() => initial.climbs.at(-1)?.grade ?? "6A");
  const [result, setResult] = useState<ClimbResult>("top");
  const [attempts, setAttempts] = useState("1");
  const [bench, setBench] = useState(() => ({
    bodyKg: initial.benchmark?.bodyKg?.toString() ?? "",
    hangKg: initial.benchmark?.hangKg?.toString() ?? "",
    pullKg: initial.benchmark?.pullKg?.toString() ?? "",
    enduranceSec: initial.benchmark?.enduranceSec?.toString() ?? "",
  }));
  const type = sessionTypeById(session.type);
  const showBoard = Boolean(type?.usesBoard || session.board);
  const showBenchmark = session.type === "benchmark" || initial.benchmark !== null;

  const update = (patch: Partial<BoulderSession>) => setSession((current) => ({ ...current, ...patch }));

  function addClimb() {
    const count = result === "flash" ? 1 : Math.max(1, Math.round(numberOrNull(attempts) ?? 1));
    update({ climbs: [...session.climbs, { id: crypto.randomUUID(), grade, result, attempts: count, board: showBoard && session.board !== null }] });
    setAttempts("1");
  }

  function save() {
    const benchmark: Benchmark = {
      bodyKg: numberOrNull(bench.bodyKg),
      hangKg: numberOrNull(bench.hangKg),
      pullKg: numberOrNull(bench.pullKg),
      enduranceSec: numberOrNull(bench.enduranceSec),
    };
    const hasBenchmark = showBenchmark && Object.values(benchmark).some((value) => value !== null);
    onSave({ ...session, benchmark: hasBenchmark ? benchmark : null });
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={initial.updatedAt ? "Session bearbeiten" : "Session loggen"}
      footer={(
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className="h-11 rounded-xl border border-line text-sm font-medium text-ink hover:bg-surface-2">Abbrechen</button>
          <button type="button" onClick={save} className="h-11 rounded-xl bg-forest text-sm font-semibold text-forest-contrast hover:bg-forest/90">Speichern</button>
        </div>
      )}
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1.5 text-xs font-medium text-muted">
            Datum
            <input type="date" value={session.dateKey} onChange={(event) => event.target.value && update({ dateKey: event.target.value })} className={inputClass} />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-muted">
            Session-Typ
            <select
              value={session.type}
              onChange={(event) => {
                const next = sessionTypeById(event.target.value);
                update({ type: event.target.value, board: next?.usesBoard ? session.board ?? "moon" : session.board, boardAngle: next?.usesBoard ? session.boardAngle ?? 40 : session.boardAngle });
              }}
              className={inputClass}
            >
              {boulderSessionTypes.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </label>
        </div>
        {type && type.id !== "free" && <p className="-mt-2 text-xs text-muted">{type.protocol} · {type.intensity} · Pause {type.rest}</p>}

        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1.5 text-xs font-medium text-muted">
            Halle
            <input value={session.location} maxLength={60} onChange={(event) => update({ location: event.target.value })} placeholder="z. B. Boulderwelt" className={inputClass} />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-muted">
            Dauer (min)
            <input inputMode="numeric" value={session.durationMin ?? ""} onChange={(event) => update({ durationMin: numberOrNull(event.target.value) === null ? null : Math.min(600, Math.max(1, Math.round(numberOrNull(event.target.value)!))) })} className={inputClass} />
          </label>
        </div>

        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-muted">Board</span>
            <SegmentedControl
              label="Board"
              value={session.board ?? "none"}
              options={[["none", "Keins"], ["moon", "Moon"], ["kilter", "Kilter"]] as const}
              onChange={(value) => update({ board: value === "none" ? null : value as BoardName, boardAngle: value === "none" ? null : session.boardAngle ?? 40 })}
            />
          </div>
          {session.board && (
            <label className="flex items-center justify-between gap-3 text-xs font-medium text-muted">
              Winkel (°)
              <input inputMode="numeric" value={session.boardAngle ?? ""} onChange={(event) => { const value = numberOrNull(event.target.value); update({ boardAngle: value === null ? null : Math.min(70, Math.max(0, Math.round(value))) }); }} className={cn(inputClass, "w-24")} />
            </label>
          )}
        </div>

        <ScalePicker label="Anstrengung (RPE 1–10)" value={session.rpe} min={1} max={10} onChange={(rpe) => update({ rpe })} />
        <ScalePicker label="Schmerzen Finger/Schulter (0–10)" value={session.pain} min={0} max={10} onChange={(pain) => update({ pain })} />

        <section aria-label="Boulder" className="grid gap-2 rounded-2xl bg-surface-2 p-3">
          <p className="text-xs font-medium text-muted">Boulder ({session.climbs.length})</p>
          <div className="grid grid-cols-[auto_1fr] items-center gap-2">
            <select value={grade} onChange={(event) => setGrade(event.target.value)} aria-label="Grad (Fb)" className={cn(inputClass, "w-20")}>
              {fbGrades.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            <SegmentedControl label="Ergebnis" value={result} options={climbResults.map((item) => [item.value, item.label] as const)} onChange={setResult} className="justify-self-start" />
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="flex items-center gap-2 text-xs font-medium text-muted">
              Versuche
              <input inputMode="numeric" value={result === "flash" ? "1" : attempts} disabled={result === "flash"} onChange={(event) => setAttempts(event.target.value)} className={cn(inputClass, "w-20 disabled:opacity-60")} />
            </label>
            <button type="button" onClick={addClimb} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-forest px-3 text-sm font-semibold text-forest-contrast"><Plus size={15} />Hinzufügen</button>
          </div>
          {session.climbs.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 pt-1">
              {session.climbs.map((climb) => (
                <li key={climb.id} className={cn("inline-flex items-center gap-1 rounded-full py-1 pl-2.5 pr-1 text-xs font-medium", climb.result === "project" ? "border border-line bg-surface text-muted" : climb.result === "flash" ? "bg-forest text-forest-contrast" : "bg-sage text-forest")}>
                  {climb.grade} {climbResults.find((item) => item.value === climb.result)?.label}{climb.result !== "flash" ? ` · ${climb.attempts}×` : ""}{climb.board ? " · Board" : ""}
                  <button type="button" onClick={() => update({ climbs: session.climbs.filter((entry) => entry.id !== climb.id) })} aria-label={`${climb.grade} entfernen`} className="grid size-5 place-items-center rounded-full hover:bg-black/10"><X size={12} /></button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {showBenchmark && (
          <section aria-label="Benchmark" className="grid gap-2 rounded-2xl border border-line p-3">
            <p className="text-xs font-medium text-muted">Benchmark-Tests (leer lassen, was du nicht getestet hast)</p>
            <div className="grid grid-cols-2 gap-3">
              {([
                ["bodyKg", "Körpergewicht (kg)"],
                ["hangKg", "Max Hang 20 mm, 7 s (+kg)"],
                ["pullKg", "Klimmzug 2 Wdh. (+kg)"],
                ["enduranceSec", "Hängen bei 60 % (s)"],
              ] as const).map(([key, label]) => (
                <label key={key} className="grid gap-1.5 text-xs font-medium text-muted">
                  {label}
                  <input inputMode="decimal" value={bench[key]} onChange={(event) => setBench((current) => ({ ...current, [key]: event.target.value }))} className={inputClass} />
                </label>
              ))}
            </div>
            <p className="text-xs text-muted">Negative Werte = Entlastung. Gleiche Leiste, gleiches Aufwärmen, gleiche Tageszeit.</p>
          </section>
        )}

        <label className="grid gap-1.5 text-xs font-medium text-muted">
          Notiz
          <textarea value={session.note} maxLength={BOULDER_NOTE_MAX} rows={2} onChange={(event) => update({ note: event.target.value })} className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest" />
        </label>
      </div>
    </Sheet>
  );
}

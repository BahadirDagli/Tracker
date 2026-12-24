"use client";

import { useState } from "react";
import { Activity } from "lucide-react";
import { MetricChart, type ChartPoint } from "@/components/charts/metric-chart";
import { BodyMap } from "@/components/gym/body-map";
import { RecoveryChart } from "@/components/gym/recovery-chart";
import { Card, CardHeader, SegmentedControl } from "@/components/ui/card";
import { formatNumber, formatters, getDateKey, getIsoWeekStart, getIsoWeekValue, getWeekdayAbbreviation, parseDateKey } from "@/lib/dates";
import { isDue, loadColor, loadSteps, muscleLabel, phaseInfo, phaseSegments, WEEK_TARGET, type MuscleId, type MuscleState, type RecoveryPhase } from "@/lib/muscles";
import { cn } from "@/lib/utils";

type Mode = "recovery" | "load";

const DAY = 86_400_000;
/** Range of the small bars in the list. */
const STRIP_BACK = 3 * DAY;
const STRIP_AHEAD = 5 * DAY;
const phases: RecoveryPhase[] = ["fatigue", "recovery", "super", "lapsed"];

const sources = [
  { label: "Proteinsynthese nach Krafttraining (MacDougall 1995)", url: "https://pubmed.ncbi.nlm.nih.gov/8563679/" },
  { label: "Häufigkeit pro Muskel (Schoenfeld 2016)", url: "https://pubmed.ncbi.nlm.nih.gov/27102172/" },
  { label: "Erholung nach Sätzen bis zum Versagen (Morán-Navarro 2017)", url: "https://pubmed.ncbi.nlm.nih.gov/28965198/" },
  { label: "Direkte und indirekte Sätze (Pelland 2024)", url: "https://sportrxiv.org/index.php/server/preprint/view/460" },
];

/** "heute Abend", "morgen früh", "Sa Mittag". Hours would suggest a precision the model does not have. */
export function formatWhen(time: number, now: number) {
  const date = new Date(time);
  const key = getDateKey(date);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow = key === getDateKey(tomorrow);
  const day = key === getDateKey(new Date(now)) ? "heute" : isTomorrow ? "morgen" : getWeekdayAbbreviation(date);
  const hour = date.getHours();
  return `${day} ${hour < 11 ? "früh" : hour < 14 ? "Mittag" : hour < 18 ? "Nachmittag" : "Abend"}`;
}

function daysAgo(time: number, now: number) {
  const days = Math.round((parseDateKey(getDateKey(new Date(now))).getTime() - parseDateKey(getDateKey(new Date(time))).getTime()) / DAY);
  return days <= 0 ? "heute" : days === 1 ? "gestern" : `vor ${days} Tagen`;
}

function statusText(state: MuscleState, now: number) {
  if (!state.current) return "";
  if (state.phase === "super") return `Fenster bis ${formatWhen(state.current.end, now)}`;
  if (state.phase === "lapsed") return `zuletzt ${daysAgo(state.current.start, now)}`;
  return `fällig ab ${formatWhen(state.current.recovered, now)}`;
}

/** Windows that close first, then missed ones, then by the time they are ready. */
function byUrgency(first: MuscleState, second: MuscleState) {
  const rank = (state: MuscleState) => state.phase === "super" ? 0 : state.phase === "lapsed" ? 1 : 2;
  const time = (state: MuscleState) => (state.phase === "super" ? state.current?.end : state.current?.recovered) ?? 0;
  return rank(first) - rank(second) || time(first) - time(second);
}

export function MuscleRecovery({ states, now }: { states: MuscleState[]; now: number }) {
  const [mode, setMode] = useState<Mode>("recovery");
  const [selectedId, setSelectedId] = useState<MuscleId | null>(null);
  const [hovered, setHovered] = useState<MuscleId | null>(null);
  const trained = states.filter((state) => state.current).sort(byUrgency);
  const due = trained.filter(isDue);
  const resting = trained.filter((state) => !isDue(state));
  const untrained = states.filter((state) => !state.current);
  const byLoad = [...states].sort((a, b) => b.weekSets - a.weekSets);
  const selected = states.find((state) => state.id === selectedId) ?? trained[0] ?? null;
  const described = states.find((state) => state.id === hovered) ?? selected;
  const maxSets = Math.max(WEEK_TARGET.max, ...states.map((state) => state.weekSets));

  return (
    <Card aria-labelledby="gym-muscles-heading">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <CardHeader
          id="gym-muscles-heading"
          title="Muskeln"
          icon={<Activity size={16} />}
          subtitle={mode === "recovery" ? "Superkompensation: welcher Muskel ist wann wieder dran" : "Sätze in den letzten 7 Tagen"}
          className="mb-0"
        />
        <SegmentedControl label="Ansicht" value={mode} onChange={setMode} options={[["recovery", "Erholung"], ["load", "Auslastung"]]} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div>
          <BodyMap
            describe={mode === "recovery" ? "Muskeln nach Erholungsphase" : "Muskeln nach Sätzen in 7 Tagen"}
            colorOf={(id) => {
              const state = states.find((entry) => entry.id === id);
              return !state ? "var(--heat-0)" : mode === "recovery" ? phaseInfo[state.phase].color : loadColor(state.weekSets);
            }}
            selected={selected?.id ?? null}
            onSelect={setSelectedId}
            onHover={setHovered}
          />
          <p aria-hidden="true" className="mt-2 min-h-5 text-center text-sm text-ink">
            {described && <><span className="font-semibold">{described.label}</span><span className="text-muted"> · {mode === "recovery" ? phaseInfo[described.phase].short : `${formatNumber(described.weekSets, 1)} Sätze`}</span></>}
          </p>
          <ul aria-label="Legende" className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1">
            {(mode === "recovery" ? phases.map((phase) => ({ label: phaseInfo[phase].label, color: phaseInfo[phase].color })) : loadSteps).map((entry) => (
              <li key={entry.label} className="inline-flex items-center gap-1.5 text-xs text-muted"><i className="size-2.5 rounded-sm" style={{ background: entry.color }} />{entry.label}</li>
            ))}
            {mode === "load" && <li className="text-xs text-muted">Sätze</li>}
          </ul>
        </div>

        {mode === "recovery" ? (
          <div className="grid gap-4">
            {trained.length === 0 && <p className="rounded-2xl bg-surface-2 px-4 py-6 text-center text-sm text-muted">Sobald du ein Training beendet hast, siehst du hier, welcher Muskel wann wieder dran ist.</p>}
            {due.length > 0 && <MuscleGroupList title="Jetzt fällig" states={due} selectedId={selected?.id ?? null} onSelect={setSelectedId} now={now} showDays />}
            {resting.length > 0 && <MuscleGroupList title="Erholt sich noch" states={resting} selectedId={selected?.id ?? null} onSelect={setSelectedId} now={now} showDays={!due.length} />}
            {trained.length > 0 && untrained.length > 0 && <p className="px-2 text-xs text-muted"><span className="font-medium text-ink">Noch kein Reiz eingetragen:</span> {untrained.map((state) => state.label).join(", ")}</p>}
          </div>
        ) : (
          <div>
            <ul className="grid gap-0.5">
              {byLoad.map((state) => (
                <li key={state.id}>
                  <button type="button" aria-pressed={selected?.id === state.id} onClick={() => setSelectedId(state.id)} className={cn("grid w-full grid-cols-[7.5rem_minmax(0,1fr)_2.25rem] items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2", selected?.id === state.id && "bg-surface-2")}>
                    <span className="truncate text-ink">{state.label}</span>
                    <span className="relative h-2.5 rounded-full bg-surface-2">
                      <span className="absolute inset-y-0 rounded-full border border-dashed border-muted/50" style={{ left: `${(WEEK_TARGET.min / maxSets) * 100}%`, width: `${((WEEK_TARGET.max - WEEK_TARGET.min) / maxSets) * 100}%` }} />
                      <span className="absolute inset-y-0 left-0 rounded-full bg-forest" style={{ width: `${(state.weekSets / maxSets) * 100}%` }} />
                    </span>
                    <span className="text-right text-xs tabular-nums text-muted">{formatNumber(state.weekSets, 1)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 px-2 text-xs text-muted">Gestrichelt: Zielbereich von {WEEK_TARGET.min}–{WEEK_TARGET.max} Sätzen pro Woche.</p>
          </div>
        )}
      </div>

      {selected && (mode === "recovery" ? <RecoveryDetail state={selected} now={now} /> : <LoadDetail state={selected} now={now} />)}

      <details className="mt-4 text-xs text-muted">
        <summary className="cursor-pointer font-medium text-ink">So wird gerechnet</summary>
        <div className="mt-2 grid max-w-3xl gap-2 leading-relaxed">
          <p>Nach einem Reiz ist ein Muskel erst schwächer, erholt sich dann und liegt kurz über dem Ausgangsniveau. Dieses Fenster heißt Superkompensation. Im Modell liegt der beste Zeitpunkt bei etwa 2 bis 4 Tagen: kleine Muskeln früher, Beine und unterer Rücken später, viele Sätze verlängern die Pause.</p>
          <p>Hauptmuskeln zählen pro Satz voll, mithelfende Muskeln halb. Aufwärmsätze zählen nicht. Bouldern wird aus Dauer und RPE geschätzt, Fingerboard aus Hängen und Anstrengung. Unter 1,5 Sätzen startet kein neuer Zyklus.</p>
          <p>Die Kurve ist eine Faustregel und keine Messung. Schlaf, Ernährung und Trainingsstand verschieben sie. Wenn ein Muskel noch schmerzt, warte länger.</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {sources.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">{source.label}</a></li>)}
          </ul>
        </div>
      </details>
    </Card>
  );
}

function MuscleGroupList({ title, states, selectedId, onSelect, now, showDays }: { title: string; states: MuscleState[]; selectedId: MuscleId | null; onSelect: (id: MuscleId) => void; now: number; showDays: boolean }) {
  const from = now - STRIP_BACK;
  const span = STRIP_BACK + STRIP_AHEAD;
  const left = (time: number) => `${((time - from) / span) * 100}%`;
  const days = Array.from({ length: 8 }, (_, index) => {
    const day = new Date(now);
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() + index - 3);
    return day;
  }).filter((day) => day.getTime() > from + DAY / 4 && day.getTime() < from + span - DAY / 4);
  return (
    <section>
      <div className="mb-1 grid grid-cols-[minmax(0,1fr)] items-end gap-x-3 px-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <h3 className="text-xs font-semibold text-ink">{title} <span className="font-normal text-muted">{states.length}</span></h3>
        {showDays && (
          <div aria-hidden="true" className="relative hidden h-4 text-[11px] text-muted sm:block">
            {days.map((day) => <span key={day.getTime()} className={cn("absolute -translate-x-1/2", getDateKey(day) === getDateKey(new Date(now)) && "font-semibold text-ink")} style={{ left: left(day.getTime()) }}>{getDateKey(day) === getDateKey(new Date(now)) ? "Heute" : getWeekdayAbbreviation(day)}</span>)}
          </div>
        )}
      </div>
      <ul className="grid gap-0.5">
        {states.map((state) => (
          <li key={state.id}>
            <button type="button" aria-pressed={selectedId === state.id} onClick={() => onSelect(state.id)} className={cn("grid w-full grid-cols-[minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2 sm:grid-cols-[11rem_minmax(0,1fr)]", selectedId === state.id && "bg-surface-2")}>
              <span className="flex min-w-0 items-baseline justify-between gap-2 sm:block">
                <span className="flex items-center gap-1.5 text-sm font-medium text-ink"><i className="size-2 shrink-0 rounded-full" style={{ background: phaseInfo[state.phase].color }} />{state.label}</span>
                <span className="truncate text-xs text-muted sm:block sm:pl-3.5">{state.phase === "lapsed" ? "Überfällig, " : ""}{statusText(state, now)}</span>
              </span>
              <span aria-hidden="true" className="relative block h-3">
                {[...phaseSegments(state.cycles, from, now), ...phaseSegments(state.cycles, now, from + span)].map((segment) => segment.phase !== "none" && (
                  <span key={segment.from} className="absolute inset-y-0 rounded-[3px]" style={{ left: left(segment.from), width: `calc(${((segment.to - segment.from) / span) * 100}% - 2px)`, background: phaseInfo[segment.phase].color, opacity: segment.to <= now ? 0.4 : 1 }} />
                ))}
                <span className="absolute -inset-y-1 w-0.5 rounded-full bg-ink" style={{ left: `calc(${left(now)} - 2px)` }} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecoveryDetail({ state, now }: { state: MuscleState; now: number }) {
  const phase = phaseInfo[state.phase];
  const last = state.current && state.loads.findLast((load) => load.at === state.current?.start);
  const day = (time: number) => formatters.weekdayDayMonth.format(new Date(time));
  return (
    <section aria-label={`Verlauf ${state.label}`} className="mt-5 border-t border-line pt-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="text-sm font-semibold text-ink">{state.label}</h3>
        <span className="inline-flex items-center gap-1.5 text-sm text-ink"><i className="size-2 rounded-full" style={{ background: phase.color }} />{phase.label}</span>
        <p className="w-full text-xs text-muted">{phase.hint}</p>
      </div>
      {state.current && (
        <>
          <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
            <Fact label="Letzter Reiz" value={day(state.current.start)} detail={last ? `${last.title}, ${formatNumber(last.sets, 1)} Sätze` : undefined} />
            <Fact label="Erholt" value={day(state.current.recovered)} />
            <Fact label="Bester Zeitpunkt" value={day(state.current.peak)} />
            <Fact label="Fenster endet" value={day(state.current.end)} />
          </dl>
          <RecoveryChart state={state} now={now} />
          <p className="mt-1 text-xs text-muted">Gefüllter Punkt: Training. Leerer Punkt: zu leicht für einen neuen Reiz. Gestrichelt: Prognose ohne weiteres Training.</p>
        </>
      )}
    </section>
  );
}

function Fact({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-semibold text-ink">{value}</dd>
      {detail && <dd className="truncate text-xs text-muted">{detail}</dd>}
    </div>
  );
}

function LoadDetail({ state, now }: { state: MuscleState; now: number }) {
  const thisWeek = parseDateKey(getIsoWeekStart(getIsoWeekValue(getDateKey(new Date(now)))) ?? getDateKey(new Date(now)));
  const points: ChartPoint[] = Array.from({ length: 8 }, (_, index) => {
    const start = new Date(thisWeek);
    start.setDate(start.getDate() + (index - 7) * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const [from, to] = [getDateKey(start), getDateKey(end)];
    const sets = state.loads.reduce((sum, load) => {
      const key = getDateKey(new Date(load.at));
      return key >= from && key < to ? sum + load.sets : sum;
    }, 0);
    return { key: from, label: formatters.dayMonthNumeric.format(start), tooltipLabel: `Woche ab ${formatters.dayMonthShort.format(start)}`, value: Math.round(sets * 10) / 10 };
  });
  return (
    <section aria-label={`Wochensätze ${state.label}`} className="mt-5 border-t border-line pt-4">
      <h3 className="mb-3 text-sm font-semibold text-ink">{muscleLabel(state.id)} <span className="font-normal text-muted">Sätze pro Kalenderwoche</span></h3>
      <MetricChart points={points} type="bar" unit="Sätze" digits={1} average={null} />
    </section>
  );
}

import { formatters } from "@/lib/dates";

export type SleepStageSample = { start: string; end: string; stage: "awake" | "rem" | "core" | "deep" | "asleep" };

export function SleepStagesChart({ samples }: { samples: SleepStageSample[] }) {
  const stages = { awake: ["Wach", "#d8a56a"], rem: ["REM", "#b59ad8"], core: ["Kern", "#6e9bd2"], deep: ["Tief", "#365b91"], asleep: ["Schlaf", "#6e9bd2"] } as const;
  const start = Math.min(...samples.map((sample) => Date.parse(sample.start)));
  const end = Math.max(...samples.map((sample) => Date.parse(sample.end)));
  const span = Math.max(1, end - start);
  const time = formatters.time;
  return <section aria-label="Schlafphasen aus Apple Health" className="col-span-2 rounded-2xl border border-line bg-white p-4">
    <div className="mb-4"><h3 className="font-semibold text-ink">Schlafphasen</h3><p className="text-xs text-muted">Apple-Health-Aufzeichnung dieser Nacht</p></div>
    <div className="relative h-12 overflow-hidden rounded-xl bg-mist" role="img" aria-label={`${samples.length} Schlafphasen von ${time.format(start)} bis ${time.format(end)}`}>
      {samples.map((sample, index) => { const left = ((Date.parse(sample.start) - start) / span) * 100; const width = Math.max(0.7, ((Date.parse(sample.end) - Date.parse(sample.start)) / span) * 100); return <span key={`${sample.start}-${index}`} title={`${stages[sample.stage][0]} · ${time.format(Date.parse(sample.start))}–${time.format(Date.parse(sample.end))}`} className="absolute inset-y-0" style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%`, backgroundColor: stages[sample.stage][1] }} />; })}
    </div>
    <div className="mt-2 flex justify-between text-[10px] tabular-nums text-muted"><span>{time.format(start)}</span><span>{time.format(end)}</span></div>
    <div className="mt-3 flex flex-wrap gap-4">{(["awake", "rem", "core", "deep"] as const).map((stage) => <span key={stage} className="inline-flex items-center gap-1.5 text-xs text-muted"><i className="size-2.5 rounded-sm" style={{ backgroundColor: stages[stage][1] }} />{stages[stage][0]}</span>)}</div>
  </section>;
}


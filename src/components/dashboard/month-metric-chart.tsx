import { formatNumber } from "@/lib/dates";

export type ChartPoint = {
  key: string;
  day: number;
  label?: string;
  value: number | null;
};

export function MonthMetricChart({
  title,
  unit,
  points,
  color,
  rangeLabel,
}: {
  title: string;
  unit: string;
  points: ChartPoint[];
  color: string;
  rangeLabel: string;
}) {
  const chartLeft = 78;
  const chartRight = 650;
  const chartTop = 24;
  const chartBottom = 142;
  const validPoints = points.filter((point): point is ChartPoint & { value: number } => point.value !== null);
  const xLabelIndexes = new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]);
  const values = validPoints.map((point) => point.value);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const spread = max - min || Math.max(Math.abs(max) * 0.08, 1);
  const low = min - spread * 0.15;
  const high = max + spread * 0.15;
  const xAt = (index: number) => chartLeft + (points.length <= 1 ? 0 : index * (chartRight - chartLeft) / (points.length - 1));
  const yAt = (value: number) => chartBottom - ((value - low) / (high - low)) * (chartBottom - chartTop);
  const path = points.flatMap((point, index) => point.value === null
    ? []
    : [`${validPoints.findIndex((validPoint) => validPoint.key === point.key) === 0 ? "M" : "L"} ${xAt(index)} ${yAt(point.value)}`]).join(" ");
  const latest = validPoints.at(-1)?.value;
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const formatValue = (value: number) => formatNumber(value);
  const valueLabelIndexes = new Set<number>();
  const valueLabelStep = Math.max(1, Math.ceil((validPoints.length - 1) / 7));
  validPoints.forEach((_, index) => {
    if (validPoints.length <= 8 || index % valueLabelStep === 0 || index === validPoints.length - 1) valueLabelIndexes.add(index);
  });

  return (
    <article className="rounded-[1.5rem] border border-line bg-white p-4 sm:p-5">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          <p className="mt-1 text-[10px] text-muted">{rangeLabel}</p>
        </div>
        <div className="text-right"><p className="text-sm font-semibold tabular-nums text-ink">Ø {average === null ? "—" : formatValue(average)}<span className="ml-1 text-[10px] font-medium text-muted">{unit}</span></p><p className="mt-0.5 text-[10px] tabular-nums text-muted">Zuletzt {latest === undefined ? "—" : formatValue(latest)} {unit}</p></div>
      </div>
      {validPoints.length ? (
        <svg viewBox="0 0 680 198" role="img" aria-label={`${title}: ${rangeLabel}, Durchschnitt ${average === null ? "keine Werte" : `${formatValue(average)} ${unit}`}`} className="h-40 w-full overflow-visible sm:h-44">
          {[0, 1, 2, 3].map((tick) => {
            const y = chartTop + tick * (chartBottom - chartTop) / 3;
            const axisValue = high - tick * (high - low) / 3;
            return <g key={tick}>
              <line x1={chartLeft} x2={chartRight} y1={y} y2={y} stroke="#e8e9e2" strokeDasharray="3 5" />
              <text x={chartLeft - 9} y={y + 4} textAnchor="end" fill="#68736b" fontSize="11" fontVariant="tabular-nums">{formatValue(axisValue)}</text>
            </g>;
          })}
          <path d={path} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {validPoints.map((point, valueIndex) => {
            const index = points.findIndex((candidate) => candidate.key === point.key);
            const x = xAt(index);
            const y = yAt(point.value);
            const textAnchor = x < chartLeft + 44 ? "start" : x > chartRight - 44 ? "end" : "middle";
            return <g key={point.key}>
              <circle cx={x} cy={y} r="4" fill="white" stroke={color} strokeWidth="2"><title>{`${point.label ?? point.day} · ${formatValue(point.value)} ${unit}`}</title></circle>
              {valueLabelIndexes.has(valueIndex) && <text x={x} y={y - 10} textAnchor={textAnchor} fill={color} fontSize="12" fontWeight="700" stroke="white" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke">{formatValue(point.value)}</text>}
            </g>;
          })}
          {points.filter((_, index) => xLabelIndexes.has(index)).map((point) => (
            <text key={`label-${point.key}`} x={xAt(points.findIndex((candidate) => candidate.key === point.key))} y="176" textAnchor="middle" fill="#566259" fontSize="12" fontWeight="500">{point.label ?? `${point.day}.`}</text>
          ))}
        </svg>
      ) : (
        <p className="grid h-36 place-items-center text-sm text-muted">Noch keine Werte für diesen Zeitraum.</p>
      )}
    </article>
  );
}


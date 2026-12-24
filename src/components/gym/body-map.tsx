import { bodyBack, bodyFront, type BodyShape } from "@/lib/muscle-paths";
import type { MuscleId } from "@/lib/muscles";

const views: { id: string; label: string; viewBox: string; shapes: BodyShape[] }[] = [
  { id: "front", label: "Vorne", viewBox: "46 86 636 1264", shapes: bodyFront },
  { id: "back", label: "Hinten", viewBox: "766 86 636 1264", shapes: bodyBack },
];

/**
 * Front and back of a body with one colour per muscle. The list next to it offers the
 * same choices to keyboard and screen reader users, so the drawing is only an image.
 */
export function BodyMap({
  colorOf,
  describe,
  selected,
  onSelect,
  onHover,
}: {
  colorOf: (id: MuscleId) => string;
  describe: string;
  selected: MuscleId | null;
  onSelect: (id: MuscleId) => void;
  onHover: (id: MuscleId | null) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {views.map((view) => (
        <figure key={view.id} className="min-w-0">
          <svg viewBox={view.viewBox} role="img" aria-label={`${view.label}: ${describe}`} className="mx-auto block h-auto w-full max-w-52" onPointerLeave={() => onHover(null)}>
            {view.shapes.map(({ muscle, paths }) => muscle === null ? (
              <g key="body" fill="var(--line)">{paths.map((path) => <path key={path} d={path} />)}</g>
            ) : (
              <g
                key={muscle}
                data-muscle={muscle}
                onClick={() => onSelect(muscle)}
                onPointerEnter={() => onHover(muscle)}
                className="cursor-pointer transition-[fill,opacity] hover:opacity-80"
                fill={colorOf(muscle)}
                stroke={selected === muscle ? "var(--ink)" : "transparent"}
                strokeWidth={selected === muscle ? 5 : 8}
                strokeLinejoin="round"
              >
                {paths.map((path) => <path key={path} d={path} />)}
              </g>
            ))}
          </svg>
          <figcaption className="mt-1 text-center text-xs text-muted">{view.label}</figcaption>
        </figure>
      ))}
    </div>
  );
}

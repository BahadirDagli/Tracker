"use client";

import { memo, useSyncExternalStore } from "react";
import type { StretchId } from "@/lib/mobility";
import { cn } from "@/lib/utils";

/**
 * Animated drawings of the stretches. Every stretch has a start and an end pose
 * made of a few joints; knees and elbows are calculated so limbs keep their length.
 * The drawing moves slowly between both poses. The stretched muscle is coloured.
 */

type Point = readonly [number, number];
type Shape = {
  /** Joints from the hip or shoulder outwards. */
  points: Point[];
  width: number;
  /** Limb on the far side of the body, drawn paler. */
  far?: boolean;
  /** Thin gap around the limb so it stands out from the body behind it. */
  halo?: boolean;
  /** Marks the stretched area. */
  target?: boolean;
};
type Pose = { shapes: Shape[]; head: Point };
type Figure = {
  /** The leg that is stretched in the drawing as defined; the other side is mirrored. */
  side: "left" | "right" | "both";
  view: keyof typeof viewLabels;
  wallX?: number;
  poses: [Pose, Pose];
};

const viewLabels = { side: "von der Seite", front: "von vorn", top: "von oben" };

const THIGH = 34;
const SHIN = 34;
const UPPER_ARM = 24;
const FOREARM = 22;
const GROUND = 137;
const TARGET_COLOR = "#e8590c";

/** Middle joint between two points; `bend` picks the side it points to. */
function joint([ax, ay]: Point, [bx, by]: Point, first: number, second: number, bend: 1 | -1): Point {
  const dx = bx - ax;
  const dy = by - ay;
  const distance = Math.max(1, Math.min(first + second - 0.1, Math.hypot(dx, dy)));
  const along = (first ** 2 - second ** 2 + distance ** 2) / (2 * distance);
  const height = Math.sqrt(Math.max(0, first ** 2 - along ** 2)) * bend;
  const length = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / length, dy / length];
  return [ax + ux * along + uy * height, ay + uy * along - ux * height];
}

const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const thigh = (points: Point[], far?: boolean): Shape => ({ points, width: 13, far });
const shin = (points: Point[], far?: boolean): Shape => ({ points, width: 10, far });
const arm = (points: Point[], far?: boolean): Shape => ({ points, width: 7.5, far, halo: !far });
const trunk = (hip: Point, shoulder: Point): Shape => ({ points: [hip, shoulder], width: 18 });
const target = (points: Point[], width = 6): Shape => ({ points, width, target: true });

/** Leg seen from the side, foot included. */
function leg(hip: Point, knee: Point, ankle: Point, toe: Point, far?: boolean): Shape[] {
  return [thigh([hip, knee], far), shin([knee, ankle], far), { points: [ankle, toe], width: 7.5, far }];
}

function armTo(shoulder: Point, hand: Point, bend: 1 | -1, far?: boolean): Shape {
  return arm([shoulder, joint(shoulder, hand, UPPER_ARM, FOREARM, bend), hand], far);
}

/** Head in line with the spine. */
function headFrom(hip: Point, shoulder: Point, distance = 19): Point {
  const length = Math.hypot(shoulder[0] - hip[0], shoulder[1] - hip[1]);
  return between(hip, shoulder, (length + distance) / length);
}

function squat(hip: Point, shoulder: Point, hand: Point): Pose {
  const ankle: Point = [98, 131];
  const knee = joint(hip, ankle, THIGH, SHIN, 1);
  return { head: headFrom(hip, shoulder), shapes: [trunk(hip, shoulder), ...leg(hip, knee, ankle, [112, 133]), armTo(shoulder, hand, -1), target([between(hip, knee, 0.05), between(hip, knee, 0.45)], 8), target([between(knee, ankle, 0.8), ankle])] };
}

function calf(hip: Point, shoulder: Point): Pose {
  const back: Point = [58, 131];
  const front: Point = [116, 131];
  const knee = joint(hip, back, THIGH, SHIN, 1);
  const hand: Point = [150, 46];
  return { head: headFrom(hip, shoulder), shapes: [...leg(hip, joint(hip, front, THIGH, SHIN, 1), front, [130, 133], true), trunk(hip, shoulder), ...leg(hip, knee, back, [72, 133]), armTo(shoulder, hand, -1), target([between(knee, back, 0.12), between(knee, back, 0.62)], 7)] };
}

function hipFlexor(hip: Point, shoulder: Point): Pose {
  const front: Point = [126, 131];
  const knee: Point = [80, 130];
  const frontKnee = joint(hip, front, THIGH, SHIN, 1);
  return { head: headFrom(hip, shoulder), shapes: [...leg(hip, frontKnee, front, [140, 133], true), trunk(hip, shoulder), ...leg(hip, knee, [47, 131], [38, 133]), armTo(shoulder, between(hip, frontKnee, 0.85), -1), target([between(hip, shoulder, 0.12), between(hip, knee, 0.55)].map(([x, y]) => [x + 3, y] as Point), 7)] };
}

function hamstring(hip: Point, shoulder: Point): Pose {
  const heel: Point = [122, 129];
  const back: Point = [80, 131];
  const knee = joint(hip, heel, THIGH, SHIN, 1);
  return { head: headFrom(hip, shoulder), shapes: [...leg(hip, joint(hip, back, THIGH, SHIN, 1), back, [94, 133], true), trunk(hip, shoulder), ...leg(hip, knee, heel, [129, 117]), armTo(shoulder, between(hip, knee, 0.8), 1), target([between(hip, knee, 0.2), between(hip, knee, 0.9)].map(([x, y]) => [x - 2, y + 2] as Point), 7)] };
}

function pigeon(shoulder: Point, hand: Point, bend: 1 | -1): Pose {
  const hip: Point = [80, 120];
  return { head: headFrom(hip, shoulder), shapes: [...leg(hip, [47, 127], [14, 131], [5, 133], true), trunk(hip, shoulder), ...leg(hip, [113, 126], [92, 132], [85, 133]), armTo(shoulder, hand, bend), target([[74, 121], [86, 123]], 11)] };
}

/** Seen from above, looking towards the top of the picture. */
function ninetyTop(chest: Point): Pose {
  const [x, y] = chest;
  return {
    head: [x, y - 7],
    shapes: [
      thigh([[108, 96], [142, 90]], true), shin([[142, 90], [148, 123]], true), { points: [[148, 123], [158, 127]], width: 7.5, far: true },
      thigh([[91, 94], [70, 66]]), shin([[70, 66], [98, 46]]), { points: [[98, 46], [101, 35]], width: 7.5 },
      target([[86, 87], [75, 73]], 7),
      { points: [[93, 97], [107, 97]], width: 19 }, { points: [[100, 95], chest], width: 19 },
      arm([[x + 15, y], [x + 20, y - 16], [108, 52]]),
      { points: [[x - 14, y], [x + 14, y]], width: 14, halo: true },
    ],
  };
}

/** Sitting, facing the viewer. */
function ninetyFront(shoulderY: number): Pose {
  return {
    head: [100, shoulderY - 21],
    shapes: [
      thigh([[108, 122], [142, 129]], true), shin([[142, 129], [148, 131]], true),
      { points: [[100, 118], [100, shoulderY + 4]], width: 24 }, { points: [[88, shoulderY], [112, shoulderY]], width: 13 },
      thigh([[92, 121], [68, 127]]), { points: [[68, 128], [101, 132]], width: 10, halo: true }, { points: [[101, 132], [112, 133]], width: 7.5 },
      arm([[85, shoulderY], [75, shoulderY + 22], [80, 122]]), arm([[115, shoulderY], [124, shoulderY + 22], [104, 124]]),
      target([[89, 122], [73, 126]], 7),
    ],
  };
}

/** On knees and forearms. */
function frogSide(hip: Point, shoulder: Point): Pose {
  const knee: Point = [92, 131];
  return { head: headFrom(hip, shoulder), shapes: [trunk(hip, shoulder), ...leg(hip, knee, [58, 131], [49, 133]), arm([shoulder, [130, 131], [152, 133]]), target([between(hip, knee, 0.15), between(hip, knee, 0.8)])] };
}

/** Seen from above, head towards the top of the picture. */
function frogTop(hipY: number): Pose {
  const chestY = hipY - 40;
  const legs = ([-1, 1] as const).flatMap((sign): Shape[] => {
    const hip: Point = [100 + sign * 8, hipY];
    const knee: Point = [100 + sign * 39, 92];
    return [thigh([hip, knee]), shin([knee, [100 + sign * 39, 126]]), { points: [[100 + sign * 39, 126], [100 + sign * 49, 131]], width: 7.5 }, target([between(hip, knee, 0.2), between(hip, knee, 0.85)], 6)];
  });
  const arms = ([-1, 1] as const).map((sign) => arm([[100 + sign * 13, chestY], [100 + sign * 20, 34], [100 + sign * 15, 13]]));
  return { head: [100, chestY - 17], shapes: [...arms, ...legs, { points: [[100, hipY], [100, chestY]], width: 20 }, { points: [[89, chestY], [111, chestY]], width: 13 }] };
}

/** The first view is the one used for the small still picture. */
const figures: Record<StretchId, Figure[]> = {
  squat: [{ side: "both", view: "side", poses: [squat([80, 90], [97, 52], [130, 70]), squat([77, 114], [97, 77], [131, 90])] }],
  calf: [{ side: "right", view: "side", wallX: 157, poses: [calf([88, 71], [103, 32]), calf([98, 77], [114, 38])] }],
  hipFlexor: [{ side: "right", view: "side", poses: [hipFlexor([84, 97], [85, 55]), hipFlexor([99, 103], [100, 61])] }],
  hamstring: [{ side: "right", view: "side", poses: [hamstring([84, 73], [90, 31]), hamstring([77, 78], [115, 60])] }],
  pigeon: [{ side: "right", view: "side", poses: [pigeon([93, 80], [116, 116], -1), pigeon([119, 105], [152, 133], 1)] }],
  ninety: [
    { side: "right", view: "front", poses: [ninetyFront(76), ninetyFront(86)] },
    { side: "left", view: "top", poses: [ninetyTop([100, 94]), ninetyTop([94, 80])] },
  ],
  frog: [
    { side: "both", view: "side", poses: [frogSide([92, 97], [134, 104]), frogSide([74, 102], [116, 108])] },
    { side: "both", view: "top", poses: [frogTop(80), frogTop(97)] },
  ],
};

const round = (value: number) => Math.round(value * 10) / 10;
const pathOf = (points: Point[]) => points.map(([x, y], index) => `${index ? "L" : "M"}${round(x)} ${round(y)}`).join(" ");

function subscribeToMotion(callback: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

/** Start pose, ease into the stretch, hold, ease back. */
function Motion({ attribute, from, to }: { attribute: string; from: string | number; to: string | number }) {
  return <animate attributeName={attribute} dur="6s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.1;0.4;0.8;1" keySplines="0 0 1 1;0.4 0 0.2 1;0 0 1 1;0.4 0 0.2 1" values={[from, from, to, to, from].join(";")} />;
}

function FigureView({ figure, narrow, side, moving }: { figure: Figure; /** Crops the empty sides, for two views next to each other. */ narrow: boolean; side?: "left" | "right"; moving: boolean }) {
  const [start, end] = figure.poses;
  const mirrored = side !== undefined && figure.side !== "both" && figure.side !== side;

  return (
    <svg viewBox={narrow ? "28 0 144 145" : "0 0 200 145"} aria-hidden="true" className="block min-h-0 w-full flex-1" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      <g transform={mirrored ? "translate(200 0) scale(-1 1)" : undefined}>
        {figure.view === "top"
          ? <rect x={36} y={2} width={128} height={141} rx={10} fill="currentColor" stroke="none" opacity={0.08} />
          : <path d={`M4 ${GROUND + 2}H196`} strokeWidth={2} opacity={0.25} />}
        {figure.wallX && <path d={`M${figure.wallX} 6V${GROUND + 2}`} strokeWidth={4} opacity={0.35} />}
        {end.shapes.map((shape, index) => {
          const d = pathOf(shape.points);
          const motion = moving && <Motion attribute="d" from={pathOf(start.shapes[index].points)} to={d} />;
          return (
            <g key={index}>
              {shape.halo && <path d={d} strokeWidth={shape.width + 3} stroke="var(--surface)">{motion}</path>}
              <path d={d} strokeWidth={shape.width} stroke={shape.target ? TARGET_COLOR : undefined} opacity={shape.far ? 0.4 : undefined}>{motion}</path>
            </g>
          );
        })}
        <circle cx={round(end.head[0])} cy={round(end.head[1])} r={9.5} fill="currentColor" stroke="var(--surface)" strokeWidth={figure.view === "top" ? 2 : 0}>
          {moving && <Motion attribute="cx" from={round(start.head[0])} to={round(end.head[0])} />}
          {moving && <Motion attribute="cy" from={round(start.head[1])} to={round(end.head[1])} />}
        </circle>
      </g>
    </svg>
  );
}

/** `still` shows only the end pose of the main view, for small pictures. */
export const StretchFigure = memo(function StretchFigure({ id, label, side, still = false, className }: { id: StretchId; label: string; side?: "left" | "right"; still?: boolean; className?: string }) {
  const reducedMotion = useSyncExternalStore(subscribeToMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => true);
  const views = still ? figures[id].slice(0, 1) : figures[id];

  return (
    <div role="img" aria-label={`So geht die Dehnung: ${label}`} className={cn("flex gap-2", className)}>
      {views.map((figure) => (
        <div key={`${id}-${side}-${figure.view}`} className="flex min-w-0 flex-1 flex-col items-center">
          <FigureView figure={figure} narrow={views.length > 1} side={side} moving={!still && !reducedMotion} />
          {views.length > 1 && <span className="text-[11px] text-muted">{viewLabels[figure.view]}</span>}
        </div>
      ))}
    </div>
  );
});

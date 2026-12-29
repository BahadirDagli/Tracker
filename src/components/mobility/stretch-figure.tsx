"use client";

import { memo, useSyncExternalStore } from "react";
import type { StretchId } from "@/lib/mobility";
import { cn } from "@/lib/utils";

/**
 * Animated drawings of the exercises. Every exercise has a start and an end pose
 * made of a few joints; knees and elbows are calculated so limbs keep their length.
 * The drawing moves slowly between both poses. The working muscle is coloured.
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
type Pose = { shapes: Shape[]; /** Left out when only a hand is shown. */ head?: Point };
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

/** Front foot close to the wall, knee moving over the toes. */
function kneeToWall(hip: Point, shoulder: Point): Pose {
  const front: Point = [120, 131];
  const back: Point = [66, 131];
  const knee = joint(hip, front, THIGH, SHIN, 1);
  return { head: headFrom(hip, shoulder), shapes: [...leg(hip, joint(hip, back, THIGH, SHIN, 1), back, [80, 133], true), trunk(hip, shoulder), ...leg(hip, knee, front, [134, 133]), armTo(shoulder, [144, 56], -1), target([between(knee, front, 0.7), front], 7)] };
}

function soleus(hip: Point, shoulder: Point): Pose {
  const back: Point = [84, 131];
  const front: Point = [106, 131];
  const knee = joint(hip, back, THIGH, SHIN, 1);
  return { head: headFrom(hip, shoulder), shapes: [...leg(hip, joint(hip, front, THIGH, SHIN, 1), front, [120, 133], true), trunk(hip, shoulder), ...leg(hip, knee, back, [98, 133]), armTo(shoulder, [135, 50], -1), target([between(knee, back, 0.4), between(knee, back, 0.9)], 7)] };
}

/** Leaning with the back against a wall, only the toes move. */
function shinRaise(toe: Point): Pose {
  const hip: Point = [74, 74];
  const shoulder: Point = [74, 33];
  const ankle: Point = [96, 131];
  const knee = joint(hip, ankle, THIGH, SHIN, 1);
  return { head: headFrom(hip, shoulder), shapes: [trunk(hip, shoulder), ...leg(hip, knee, ankle, toe), armTo(shoulder, [80, 76], -1), target([between(knee, ankle, 0.15), between(knee, ankle, 0.7)].map(([x, y]) => [x + 3, y] as Point))] };
}

/** `lift` is the height of the heels. */
function calfRaise(lift: number): Pose {
  const hip: Point = [90, 73 - lift];
  const shoulder: Point = [91, 37 - lift];
  const ankle: Point = [90 + lift * 0.4, 131 - lift];
  const knee = joint(hip, ankle, 31, 31, 1);
  return { head: headFrom(hip, shoulder, 17), shapes: [trunk(hip, shoulder), ...leg(hip, knee, ankle, [104, 133]), armTo(shoulder, [130, 56 - lift / 2], -1), target([between(knee, ankle, 0.12), between(knee, ankle, 0.65)].map(([x, y]) => [x - 1, y] as Point), 7)] };
}

function wallSit(hipY: number): Pose {
  const hip: Point = [74, hipY];
  const shoulder: Point = [74, hipY - 42];
  const ankle: Point = [106, 131];
  const knee = joint(hip, ankle, THIGH, SHIN, 1);
  return { head: headFrom(hip, shoulder), shapes: [trunk(hip, shoulder), ...leg(hip, knee, ankle, [120, 133]), armTo(shoulder, between(hip, knee, 0.75), -1), target([between(hip, knee, 0.25), between(hip, knee, 0.9)].map(([x, y]) => [x + 1, y - 2] as Point))] };
}

/** Lying on the back, only the heels on the floor. */
function heelBridge(hip: Point): Pose {
  const shoulder: Point = [52, 127];
  const heel: Point = [138, 130];
  const knee = joint(hip, heel, THIGH, SHIN, 1);
  return { head: [32, 127], shapes: [trunk(hip, shoulder), ...leg(hip, knee, heel, [145, 118]), arm([shoulder, [74, 132], [96, 133]]), target([between(hip, knee, 0.15), between(hip, knee, 0.85)].map(([x, y]) => [x + 2, y + 2] as Point))] };
}

/** On a chair, facing the viewer, one ankle on the other knee. */
function figureFour(shoulderY: number): Pose {
  return {
    head: [100, shoulderY - 21],
    shapes: [
      { points: [[72, 137], [72, 112], [128, 112], [128, 137]], width: 5, far: true },
      { points: [[100, 100], [100, shoulderY + 4]], width: 24 }, { points: [[88, shoulderY], [112, shoulderY]], width: 13 },
      thigh([[92, 102], [84, 106]]), shin([[84, 106], [84, 131]]), { points: [[84, 131], [80, 134]], width: 7.5 },
      thigh([[108, 101], [136, 98]]), { points: [[136, 98], [84, 95]], width: 10, halo: true }, { points: [[84, 95], [73, 91]], width: 7.5 },
      arm([[115, shoulderY], [128, shoulderY + 18], [122, 92]]), arm([[85, shoulderY], [73, shoulderY + 18], [84, 90]]),
      target([[112, 104], [130, 102]], 6),
    ],
  };
}

/** Sitting, facing the viewer, soles together. */
function butterfly(kneeY: number, shoulderY: number): Pose {
  const sides = [-1, 1] as const;
  return {
    head: [100, shoulderY - 21],
    shapes: [
      { points: [[100, 116], [100, shoulderY + 4]], width: 24 }, { points: [[88, shoulderY], [112, shoulderY]], width: 13 },
      ...sides.flatMap((sign): Shape[] => {
        const knee: Point = [100 + sign * 40, kneeY];
        const hip: Point = [100 + sign * 8, 118];
        return [thigh([hip, knee]), { points: [knee, [100 + sign * 5, 131]], width: 10, halo: true }, target([between(hip, knee, 0.15), between(hip, knee, 0.75)])];
      }),
      ...sides.map((sign) => arm([[100 + sign * 15, shoulderY], [100 + sign * 22, shoulderY + 24], [100 + sign * 6, 126]])),
    ],
  };
}

/** On hands and knees; `back` is the height of the middle of the spine. */
function catCow(back: number, head: Point): Pose {
  const hip: Point = [72, 98];
  const shoulder: Point = [116, 96];
  const spine: Point[] = [hip, [83, 98 + (back - 98) * 0.75], [94, back], [105, 97 + (back - 97) * 0.75], shoulder];
  return { head, shapes: [{ points: spine, width: 18 }, ...leg(hip, [72, 131], [40, 132], [31, 133]), arm([shoulder, [118, 114], [118, 133]]), target(spine.slice(0, 3).map(([x, y]) => [x, y - 4] as Point))] };
}

/** On hands and knees, one leg and the opposite arm move out. */
function birdDog(knee: Point, ankle: Point, toe: Point, elbow: Point, hand: Point): Pose {
  const hip: Point = [84, 98];
  const shoulder: Point = [126, 95];
  return { head: [145, 92], shapes: [...leg(hip, [84, 131], [52, 132], [43, 133], true), arm([shoulder, elbow, hand], true), trunk(hip, shoulder), ...leg(hip, knee, ankle, toe), arm([shoulder, [127, 114], [127, 133]]), target([[82, 96], [108, 93]])] };
}

/** On hands and knees, the near arm opens to the ceiling. */
function thoracicTurn(shoulder: Point, elbow: Point, hand: Point, head: Point): Pose {
  const hip: Point = [72, 98];
  return { head, shapes: [arm([[116, 97], [118, 114], [118, 133]], true), trunk(hip, shoulder), ...leg(hip, [72, 131], [40, 132], [31, 133]), arm([shoulder, elbow, hand]), target([between(hip, shoulder, 0.5), between(hip, shoulder, 0.9)].map(([x, y]) => [x, y - 4] as Point))] };
}

/** On hands and knees, fingers pointing back to the knees. */
function wristFlexor(hip: Point, shoulder: Point): Pose {
  const hand: Point = [120, 132];
  return { head: headFrom(hip, shoulder), shapes: [trunk(hip, shoulder), ...leg(hip, [74, 131], [42, 132], [33, 133]), arm([shoulder, hand]), { points: [hand, [107, 134]], width: 6 }, target([between(shoulder, hand, 0.5), between(shoulder, hand, 0.9)], 5)] };
}

/** Push-up position with straight arms, only the chest sinks and rises. */
function scapPush(shoulderY: number): Pose {
  const shoulder: Point = [128, shoulderY];
  const ankle: Point = [20, 126];
  const hip = between(shoulder, ankle, 0.4);
  return { head: [147, shoulderY - 3], shapes: [trunk(hip, shoulder), ...leg(hip, between(shoulder, ankle, 0.7), ankle, [25, 134]), arm([[128, 95], [129, 114], [130, 133]]), target([[108, shoulderY + 1], [120, shoulderY - 4]])] };
}

/** Standing, facing the wall, forearms sliding up. */
function wallSlide(elbow: Point, hand: Point): Pose {
  const hip: Point = [92, 80];
  const shoulder: Point = [96, 46];
  const ankle: Point = [88, 131];
  return { head: headFrom(hip, shoulder, 18), shapes: [trunk(hip, shoulder), ...leg(hip, joint(hip, ankle, 27, 27, 1), ankle, [102, 133]), arm([shoulder, elbow, hand]), target([[90, 50], [90, 66]])] };
}

/** Hands on the wall, hips back, chest sinking. */
function latWall(hip: Point, shoulder: Point): Pose {
  const ankle: Point = [82, 131];
  return { head: headFrom(hip, shoulder), shapes: [trunk(hip, shoulder), ...leg(hip, joint(hip, ankle, 32, 32, 1), ankle, [96, 133]), armTo(shoulder, [154, 66], 1), target([between(hip, shoulder, 0.45), between(hip, shoulder, 0.95)].map(([x, y]) => [x, y + 3] as Point))] };
}

/** Forearm on the door frame, stepping through. */
function doorPec(hip: Point): Pose {
  const shoulder: Point = [hip[0] + 1, hip[1] - 42];
  const front: Point = [126, 131];
  const back: Point = [72, 131];
  return { head: headFrom(hip, shoulder), shapes: [...leg(hip, joint(hip, back, THIGH, SHIN, 1), back, [86, 133], true), trunk(hip, shoulder), ...leg(hip, joint(hip, front, THIGH, SHIN, 1), front, [140, 133]), arm([shoulder, [82, 48], [82, 26]]), target([[shoulder[0] + 4, shoulder[1] + 1], [shoulder[0] + 5, shoulder[1] + 14]])] };
}

/** One hand, back of the hand towards the viewer. `tips` runs from the thumb to the little finger. */
function fingerSpread(tips: Point[]): Pose {
  const bases: Point[] = [[86, 94], [87, 74], [96, 71], [105, 72], [114, 76]];
  return { shapes: [{ points: [[100, 100], [100, 143]], width: 20 }, { points: [[95, 82], [105, 82], [103, 98], [97, 98], [95, 82]], width: 22 }, ...bases.map((base, index): Shape => ({ points: [base, tips[index]], width: index ? 8 : 9 })), target([[100, 114], [100, 134]], 8)] };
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
  kneeToWall: [{ side: "right", view: "side", wallX: 151, poses: [kneeToWall([98, 84], [102, 42]), kneeToWall([110, 92], [114, 50])] }],
  soleus: [{ side: "right", view: "side", wallX: 142, poses: [soleus([82, 70], [91, 30]), soleus([86, 77], [96, 37])] }],
  shinRaise: [{ side: "both", view: "side", wallX: 62, poses: [shinRaise([110, 133]), shinRaise([108, 121])] }],
  calfRaise: [{ side: "both", view: "side", wallX: 136, poses: [calfRaise(0), calfRaise(8)] }],
  wallSit: [{ side: "both", view: "side", wallX: 62, poses: [wallSit(82), wallSit(95)] }],
  heelBridge: [{ side: "both", view: "side", poses: [heelBridge([93, 127]), heelBridge([91, 107])] }],
  catCow: [{ side: "both", view: "side", poses: [catCow(107, [134, 86]), catCow(84, [131, 110])] }],
  birdDog: [{ side: "right", view: "side", poses: [birdDog([84, 131], [52, 132], [43, 133], [127, 114], [127, 133]), birdDog([51, 95], [18, 92], [12, 100], [149, 88], [171, 82])] }],
  thoracicTurn: [{ side: "right", view: "side", poses: [thoracicTurn([116, 97], [116, 115], [114, 133], [135, 97]), thoracicTurn([114, 94], [115, 71], [116, 49], [134, 88])] }],
  wristFlexor: [{ side: "both", view: "side", poses: [wristFlexor([76, 98], [118, 95]), wristFlexor([64, 101], [106, 97])] }],
  scapPush: [{ side: "both", view: "side", poses: [scapPush(101), scapPush(91)] }],
  wallSlide: [{ side: "both", view: "side", wallX: 130, poses: [wallSlide([116, 58], [123, 37]), wallSlide([114, 30], [123, 10])] }],
  latWall: [{ side: "both", view: "side", wallX: 160, poses: [latWall([84, 72], [112, 45]), latWall([68, 74], [110, 76])] }],
  doorPec: [{ side: "right", view: "side", wallX: 76, poses: [doorPec([97, 88]), doorPec([106, 90])] }],
  fingerSpread: [{ side: "both", view: "front", poses: [fingerSpread([[91, 70], [94, 50], [98, 45], [102, 46], [106, 52]]), fingerSpread([[54, 72], [70, 36], [92, 26], [115, 29], [138, 45]])] }],
  figureFour: [{ side: "left", view: "front", poses: [figureFour(54), figureFour(64)] }],
  butterfly: [{ side: "both", view: "front", poses: [butterfly(110, 74), butterfly(124, 76)] }],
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
  const [startHead, endHead] = [start.head, end.head];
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
        {startHead && endHead && (
          <circle cx={round(endHead[0])} cy={round(endHead[1])} r={9.5} fill="currentColor" stroke="var(--surface)" strokeWidth={figure.view === "top" ? 2 : 0}>
            {moving && <Motion attribute="cx" from={round(startHead[0])} to={round(endHead[0])} />}
            {moving && <Motion attribute="cy" from={round(startHead[1])} to={round(endHead[1])} />}
          </circle>
        )}
      </g>
    </svg>
  );
}

/** `still` shows only the end pose of the main view, for small pictures. */
export const StretchFigure = memo(function StretchFigure({ id, label, side, still = false, className }: { id: StretchId; label: string; side?: "left" | "right"; still?: boolean; className?: string }) {
  const reducedMotion = useSyncExternalStore(subscribeToMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => true);
  const views = still ? figures[id].slice(0, 1) : figures[id];

  return (
    <div role="img" aria-label={`So geht die Übung: ${label}`} className={cn("flex gap-2", className)}>
      {views.map((figure) => (
        <div key={`${id}-${side}-${figure.view}`} className="flex min-w-0 flex-1 flex-col items-center">
          <FigureView figure={figure} narrow={views.length > 1} side={side} moving={!still && !reducedMotion} />
          {views.length > 1 && <span className="text-[11px] text-muted">{viewLabels[figure.view]}</span>}
        </div>
      ))}
    </div>
  );
});

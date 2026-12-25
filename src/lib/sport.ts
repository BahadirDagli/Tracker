/** Gym workouts, boulder, fingerboard and mobility sessions in one common shape, for the sport calendar. */
import { boardNames, hardestGrade, sessionTypeById, type BoulderSession } from "@/lib/boulder";
import { fingerWorkoutById, type FingerSession } from "@/lib/finger";
import { mobilityRoutineById, type MobilitySession } from "@/lib/mobility";
import { categoryInfo, effectiveCategory, formatDuration, workoutMinutes, workoutSetCount, type GymExercise, type GymWorkout } from "@/lib/gym";

export type SportKind = "gym" | "boulder" | "finger" | "mobility";

export const sportKinds: { id: SportKind; label: string; color: string }[] = [
  { id: "gym", label: "Gym", color: "var(--forest)" },
  { id: "boulder", label: "Bouldern", color: "#9a5b34" },
  { id: "finger", label: "Fingerboard", color: "#c0392b" },
  { id: "mobility", label: "Mobility", color: "#23788a" },
];

export type SportEntry = {
  id: string;
  kind: SportKind;
  dateKey: string;
  /** Short text inside a calendar cell. */
  short: string;
  title: string;
  detail: string;
  color: string;
};

function joinDetails(parts: (string | null | false)[]) {
  return parts.filter(Boolean).join(" · ");
}

/** All finished sport sessions, ordered by kind (gym, boulder, fingerboard, mobility) within a day. */
export function sportEntries(workouts: GymWorkout[], exercises: GymExercise[], boulderSessions: BoulderSession[], fingerSessions: FingerSession[], mobilitySessions: MobilitySession[]): SportEntry[] {
  const exerciseMap = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const [, boulderKind, fingerKind, mobilityKind] = sportKinds;
  return [
    ...workouts.filter((workout) => workout.finishedAt).sort((a, b) => a.startedAt.localeCompare(b.startedAt)).map((workout): SportEntry => {
      const category = categoryInfo(effectiveCategory(workout, exerciseMap));
      return {
        id: workout.id,
        kind: "gym",
        dateKey: workout.dateKey,
        short: category?.label ?? "Gym",
        title: workout.name,
        detail: joinDetails([category?.label ?? "Gym", formatDuration(workoutMinutes(workout)), `${workoutSetCount(workout)} Sätze`]),
        color: category?.color ?? "#8a938c",
      };
    }),
    ...boulderSessions.map((session): SportEntry => {
      const top = hardestGrade([session], ["flash", "top"]);
      return {
        id: session.id,
        kind: "boulder",
        dateKey: session.dateKey,
        short: boulderKind.label,
        title: sessionTypeById(session.type)?.name ?? session.type,
        detail: joinDetails([boulderKind.label, session.location, session.board && boardNames[session.board], session.durationMin ? formatDuration(session.durationMin) : null, top && `max ${top}`]),
        color: boulderKind.color,
      };
    }),
    ...fingerSessions.map((session): SportEntry => ({
      id: session.id,
      kind: "finger",
      dateKey: session.dateKey,
      short: "Finger",
      title: fingerWorkoutById(session.workoutId)?.short ?? session.workoutId,
      detail: joinDetails([fingerKind.label, `${session.hangsDone}/${session.hangsTotal} Hänge`, !session.completed && "abgebrochen"]),
      color: fingerKind.color,
    })),
    ...mobilitySessions.map((session): SportEntry => ({
      id: session.id,
      kind: "mobility",
      dateKey: session.dateKey,
      short: mobilityKind.label,
      title: mobilityRoutineById(session.routineId)?.name ?? session.routineId,
      detail: joinDetails([mobilityKind.label, `${session.holdsDone}/${session.holdsTotal} Durchgänge`, !session.completed && "abgebrochen"]),
      color: mobilityKind.color,
    })),
  ];
}

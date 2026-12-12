/**
 * Server-side parsing of iCalendar (ICS) feeds into occurrences within a range.
 * Handles recurring events (RRULE, EXDATE, moved occurrences) via ical.js.
 */
import ICAL from "ical.js";

export type IcsOccurrence = {
  uid: string;
  title: string;
  location: string;
  allDay: boolean;
  /** Timed events: ISO timestamp in UTC. All-day events: YYYY-MM-DD. */
  start: string;
  /** Exclusive end, same format as start. */
  end: string;
};

const MAX_OCCURRENCES = 2000;
const MAX_ITERATIONS_PER_EVENT = 5000;

function toOccurrence(event: InstanceType<typeof ICAL.Event>, start: InstanceType<typeof ICAL.Time>, end: InstanceType<typeof ICAL.Time>): IcsOccurrence {
  const allDay = start.isDate;
  const dateKey = (time: InstanceType<typeof ICAL.Time>) =>
    `${time.year}-${String(time.month).padStart(2, "0")}-${String(time.day).padStart(2, "0")}`;
  let endTime = end;
  if (allDay && end.compare(start) <= 0) {
    endTime = start.clone();
    endTime.day += 1;
  }
  return {
    uid: event.uid || "",
    title: (event.summary || "Termin").slice(0, 160),
    location: (event.location || "").slice(0, 160),
    allDay,
    start: allDay ? dateKey(start) : start.toJSDate().toISOString(),
    end: allDay ? dateKey(endTime) : endTime.toJSDate().toISOString(),
  };
}

export function parseIcsOccurrences(text: string, rangeStart: Date, rangeEnd: Date): IcsOccurrence[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const timezone of root.getAllSubcomponents("vtimezone")) {
    try {
      ICAL.TimezoneService.register(timezone);
    } catch {
      // A broken time zone block only affects events that use it.
    }
  }

  const masters: InstanceType<typeof ICAL.Event>[] = [];
  const exceptions: InstanceType<typeof ICAL.Event>[] = [];
  for (const component of root.getAllSubcomponents("vevent")) {
    const event = new ICAL.Event(component);
    if (!event.startDate) continue;
    if (event.isRecurrenceException()) exceptions.push(event);
    else masters.push(event);
  }
  const byUid = new Map<string, InstanceType<typeof ICAL.Event>>();
  masters.forEach((event) => { if (event.isRecurring()) byUid.set(event.uid, event); });
  const unrelated: InstanceType<typeof ICAL.Event>[] = [];
  for (const exception of exceptions) {
    const master = byUid.get(exception.uid);
    if (master) master.relateException(exception);
    else unrelated.push(exception);
  }

  const from = ICAL.Time.fromJSDate(rangeStart, true);
  const to = ICAL.Time.fromJSDate(rangeEnd, true);
  const occurrences: IcsOccurrence[] = [];
  const inRange = (start: InstanceType<typeof ICAL.Time>, end: InstanceType<typeof ICAL.Time>) =>
    start.compare(to) < 0 && (end.compare(from) > 0 || start.compare(from) >= 0);

  for (const event of [...masters, ...unrelated]) {
    if (occurrences.length >= MAX_OCCURRENCES) break;
    if (!event.isRecurring()) {
      if (inRange(event.startDate, event.endDate ?? event.startDate)) {
        occurrences.push(toOccurrence(event, event.startDate, event.endDate ?? event.startDate));
      }
      continue;
    }
    const iterator = event.iterator();
    for (let index = 0; index < MAX_ITERATIONS_PER_EVENT; index += 1) {
      const next = iterator.next();
      if (!next || next.compare(to) >= 0) break;
      const details = event.getOccurrenceDetails(next);
      if (!inRange(details.startDate, details.endDate)) continue;
      occurrences.push(toOccurrence(details.item, details.startDate, details.endDate));
      if (occurrences.length >= MAX_OCCURRENCES) break;
    }
  }
  return occurrences.sort((first, second) => first.start.localeCompare(second.start));
}

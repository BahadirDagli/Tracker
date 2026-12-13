"use client";

/** Appointments from the app and from subscribed iCal feeds, grouped by local day. */
import { useEffect, useMemo, useState } from "react";
import { formatters, getDateKey, parseDateKey } from "@/lib/dates";
import type { CalendarEvent, CalendarFeed } from "@/lib/local-store";
import { supabase } from "@/lib/supabase";

export type AgendaItem = {
  key: string;
  title: string;
  dateKey: string;
  allDay: boolean;
  /** Display time such as "09:00 – 10:00". */
  timeLabel: string;
  /** Sort key within the day. */
  sortTime: string;
  location: string;
  color: string;
  source: "app" | "feed";
  sourceName: string;
  /** Set for appointments created in the app, so they can be deleted. */
  eventId?: string;
};

type IcsOccurrence = { uid: string; title: string; location: string; allDay: boolean; start: string; end: string };

const APP_COLOR = "var(--forest)";
const MAX_SPAN_DAYS = 31;
const cache = new Map<string, { at: number; occurrences: IcsOccurrence[] }>();
const CACHE_MS = 10 * 60 * 1000;

function addDays(dateKey: string, days: number) {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + days);
  return getDateKey(date);
}

function occurrenceToItems(occurrence: IcsOccurrence, feed: CalendarFeed): AgendaItem[] {
  const base = { title: occurrence.title, location: occurrence.location, color: feed.color, source: "feed" as const, sourceName: feed.name };
  if (occurrence.allDay) {
    const items: AgendaItem[] = [];
    for (let key = occurrence.start, index = 0; key < occurrence.end && index < MAX_SPAN_DAYS; key = addDays(key, 1), index += 1) {
      items.push({ ...base, key: `${feed.id}:${occurrence.uid}:${occurrence.start}:${key}`, dateKey: key, allDay: true, timeLabel: "Ganztägig", sortTime: "" });
    }
    return items;
  }
  const start = new Date(occurrence.start);
  const end = new Date(occurrence.end);
  const startKey = getDateKey(start);
  const endKey = getDateKey(new Date(end.getTime() - 1));
  const items: AgendaItem[] = [];
  for (let key = startKey, index = 0; key <= endKey && index < MAX_SPAN_DAYS; key = addDays(key, 1), index += 1) {
    const first = key === startKey;
    const last = key === endKey;
    const timeLabel = first && last
      ? `${formatters.time.format(start)} – ${formatters.time.format(end)}`
      : first ? `ab ${formatters.time.format(start)}` : last ? `bis ${formatters.time.format(end)}` : "Ganztägig";
    items.push({ ...base, key: `${feed.id}:${occurrence.uid}:${occurrence.start}:${key}`, dateKey: key, allDay: !first && !last, timeLabel, sortTime: first ? formatters.time.format(start) : "" });
  }
  return items;
}

export function appEventToItem(event: CalendarEvent): AgendaItem {
  return {
    key: `app:${event.id}`,
    title: event.title,
    dateKey: event.dateKey,
    allDay: !event.startTime,
    timeLabel: event.startTime ? (event.endTime ? `${event.startTime} – ${event.endTime}` : event.startTime) : "Ganztägig",
    sortTime: event.startTime ?? "",
    location: event.location,
    color: APP_COLOR,
    source: "app",
    sourceName: "daymark",
    eventId: event.id,
  };
}

async function fetchFeed(feed: CalendarFeed, from: string, to: string, signal: AbortSignal) {
  const cacheKey = `${feed.url}|${from}|${to}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.occurrences;
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  const response = await fetch("/api/calendar/ics", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify({ url: feed.url, from, to }),
    signal,
  });
  const body = await response.json().catch(() => ({})) as { occurrences?: IcsOccurrence[]; error?: string };
  if (!response.ok || !Array.isArray(body.occurrences)) throw new Error(body.error ?? "Kalender konnte nicht geladen werden.");
  cache.set(cacheKey, { at: Date.now(), occurrences: body.occurrences });
  return body.occurrences;
}

export function clearFeedCache() {
  cache.clear();
}

/**
 * Loads every feed for the range [from, to] and merges it with the app's own
 * appointments. Returns items grouped by date key plus per-feed errors.
 */
export function useAgenda(events: CalendarEvent[], feeds: CalendarFeed[], from: string, to: string, reloadToken = 0) {
  const [feedItems, setFeedItems] = useState<{ range: string; items: AgendaItem[]; errors: Record<string, string> }>({ range: "", items: [], errors: {} });
  const feedKey = feeds.map((feed) => `${feed.id}|${feed.url}|${feed.color}|${feed.name}`).join(",");
  const range = `${from}|${to}|${feedKey}|${reloadToken}`;

  useEffect(() => {
    if (!from || !to || !feeds.length) return;
    const controller = new AbortController();
    void Promise.all(feeds.map(async (feed) => {
      try {
        const occurrences = await fetchFeed(feed, from, to, controller.signal);
        return { feed, items: occurrences.flatMap((occurrence) => occurrenceToItems(occurrence, feed)), error: "" };
      } catch (error) {
        return { feed, items: [] as AgendaItem[], error: error instanceof Error ? error.message : "Fehler" };
      }
    })).then((results) => {
      if (controller.signal.aborted) return;
      setFeedItems({
        range,
        items: results.flatMap((result) => result.items),
        errors: Object.fromEntries(results.filter((result) => result.error).map((result) => [result.feed.id, result.error])),
      });
    });
    return () => controller.abort();
    // feedKey captures every feed property that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  return useMemo(() => {
    const currentFeedItems = feeds.length && feedItems.range === range ? feedItems.items : [];
    const byDay: Record<string, AgendaItem[]> = {};
    for (const item of [...events.map(appEventToItem), ...currentFeedItems]) {
      if (item.dateKey < from || item.dateKey > to) continue;
      (byDay[item.dateKey] ??= []).push(item);
    }
    Object.values(byDay).forEach((items) => items.sort((first, second) =>
      Number(!first.allDay) - Number(!second.allDay) || first.sortTime.localeCompare(second.sortTime) || first.title.localeCompare(second.title)));
    return {
      byDay,
      errors: feeds.length && feedItems.range === range ? feedItems.errors : {},
      loading: feeds.length > 0 && feedItems.range !== range,
    };
  }, [events, feeds.length, feedItems, range, from, to]);
}

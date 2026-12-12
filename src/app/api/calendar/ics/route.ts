import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isDateKeyFormat } from "@/lib/dates";
import { parseIcsOccurrences } from "@/lib/ics";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_RANGE_DAYS = 400;
const FETCH_TIMEOUT_MS = 10_000;

function isPrivateAddress(address: string) {
  if (isIP(address) === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
    return lower === "::1" || lower === "::" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80");
  }
  const [a, b] = address.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Only public https hosts may be fetched, so the route cannot be used to reach internal services. */
async function assertPublicHttpsUrl(raw: string) {
  const url = new URL(raw.trim().replace(/^webcals?:\/\//i, "https://"));
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Nur https-Kalenderlinks sind erlaubt.");
  if (url.port && url.port !== "443") throw new Error("Nur Standard-Port 443 ist erlaubt.");
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal")) throw new Error("Dieser Host ist nicht erlaubt.");
  const addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) throw new Error("Dieser Host ist nicht erlaubt.");
  return url;
}

async function fetchIcs(rawUrl: string) {
  let url = await assertPublicHttpsUrl(rawUrl);
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1", "User-Agent": "daymark-calendar/1.0" },
      cache: "no-store",
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) break;
      url = await assertPublicHttpsUrl(new URL(location, url).toString());
      continue;
    }
    if (!response.ok) throw new Error(`Kalender antwortet mit Status ${response.status}.`);
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_BYTES) throw new Error("Der Kalender ist zu groß.");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Leere Antwort vom Kalender.");
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) { await reader.cancel(); throw new Error("Der Kalender ist zu groß."); }
      chunks.push(value);
    }
    const text = new TextDecoder().decode(Buffer.concat(chunks));
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Der Link liefert keinen iCal-Kalender.");
    return text;
  }
  throw new Error("Zu viele Weiterleitungen.");
}

async function isSignedIn(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // Without Supabase (local development) the app has no accounts.
  if (!supabaseUrl || !publishableKey) return true;
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return false;
  const client = createClient(supabaseUrl, publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await client.auth.getUser(authorization.slice(7));
  return !error && Boolean(data.user);
}

export async function POST(request: Request) {
  if (!(await isSignedIn(request))) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Ungültiger JSON-Inhalt." }, { status: 400 }); }
  const { url, from, to } = (payload ?? {}) as { url?: unknown; from?: unknown; to?: unknown };
  if (typeof url !== "string" || url.length > 2000 || !isDateKeyFormat(from) || !isDateKeyFormat(to)) {
    return NextResponse.json({ error: "Link oder Zeitraum ist ungültig." }, { status: 400 });
  }
  // A day of margin on both sides covers every time zone.
  const rangeStart = new Date(`${from}T00:00:00Z`);
  rangeStart.setUTCDate(rangeStart.getUTCDate() - 1);
  const rangeEnd = new Date(`${to}T00:00:00Z`);
  rangeEnd.setUTCDate(rangeEnd.getUTCDate() + 2);
  if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime()) || rangeEnd <= rangeStart
    || rangeEnd.getTime() - rangeStart.getTime() > MAX_RANGE_DAYS * 86_400_000) {
    return NextResponse.json({ error: "Zeitraum ist ungültig." }, { status: 400 });
  }

  try {
    const text = await fetchIcs(url);
    const occurrences = parseIcsOccurrences(text, rangeStart, rangeEnd);
    return NextResponse.json({ occurrences }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error && /[äöüß]|Kalender|Link|Host|Port|Weiterleitung/.test(error.message)
      ? error.message
      : "Der Kalender konnte nicht geladen werden. Prüfe den Link.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

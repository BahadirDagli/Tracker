import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

function isAuthorized(request: Request, expectedToken: string) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return false;

  const provided = Buffer.from(authorization.slice("Bearer ".length));
  const expected = Buffer.from(expectedToken);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function POST(request: Request) {
  const token = process.env.HEALTH_SYNC_TOKEN;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  const userId = process.env.HEALTH_SYNC_USER_ID;

  if (!token || !supabaseUrl || !supabaseSecretKey || !userId) {
    return NextResponse.json({ error: "Health-Synchronisierung ist serverseitig noch nicht eingerichtet." }, { status: 503 });
  }
  if (!isAuthorized(request, token)) {
    return NextResponse.json({ error: "Nicht autorisiert." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Ungültiger JSON-Inhalt." }, { status: 400 });
  }

  if (typeof payload !== "object" || payload === null) {
    return NextResponse.json({ error: "Ungültige Daten." }, { status: 400 });
  }

  const { date, sleepHours } = payload as { date?: unknown; sleepHours?: unknown };
  if (!isDateKey(date) || typeof sleepHours !== "number" || !Number.isFinite(sleepHours) || sleepHours <= 0 || sleepHours > 24) {
    return NextResponse.json({ error: "Datum oder Schlafdauer ist ungültig." }, { status: 400 });
  }

  const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const roundedSleepHours = Math.round(sleepHours * 100) / 100;

  const { data: updatedEntry, error: updateError } = await supabase
    .from("daily_entries")
    .update({ sleep: roundedSleepHours })
    .eq("user_id", userId)
    .eq("log_date", date)
    .select("log_date")
    .maybeSingle();

  if (updateError) {
    return NextResponse.json({ error: "Der Schlafwert konnte nicht gespeichert werden." }, { status: 500 });
  }
  if (updatedEntry) {
    return NextResponse.json({ ok: true, date, sleepHours: roundedSleepHours, action: "updated" }, { headers: { "Cache-Control": "no-store" } });
  }

  const { error: insertError } = await supabase
    .from("daily_entries")
    .insert({ user_id: userId, log_date: date, sleep: roundedSleepHours });

  if (insertError?.code === "23505") {
    const { error: retryError } = await supabase
      .from("daily_entries")
      .update({ sleep: roundedSleepHours })
      .eq("user_id", userId)
      .eq("log_date", date);
    if (!retryError) {
      return NextResponse.json({ ok: true, date, sleepHours: roundedSleepHours, action: "updated" }, { headers: { "Cache-Control": "no-store" } });
    }
  } else if (!insertError) {
    return NextResponse.json({ ok: true, date, sleepHours: roundedSleepHours, action: "created" }, { headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({ error: "Der Schlafwert konnte nicht gespeichert werden." }, { status: 500 });
}

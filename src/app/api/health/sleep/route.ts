import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

type Stage = "awake" | "rem" | "core" | "deep" | "asleep";
type Sample = { start: string; end: string; stage: Stage };

function isAuthorized(request: Request, expectedToken: string) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return false;
  const provided = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(expectedToken);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parseSamples(value: unknown): Sample[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 500) return null;
  const allowed: Record<string, Stage> = {
    awake: "awake", wach: "awake", rem: "rem", core: "core", kern: "core",
    deep: "deep", tief: "deep", asleep: "asleep", schlaf: "asleep",
  };
  const samples: Sample[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) return null;
    const row = item as Record<string, unknown>;
    if (typeof row.start !== "string" || typeof row.end !== "string" || typeof row.stage !== "string") return null;
    const start = new Date(row.start);
    const end = new Date(row.end);
    const stage = allowed[row.stage.trim().toLowerCase()];
    if (!stage || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start || end.getTime() - start.getTime() > 24 * 60 * 60 * 1000) return null;
    samples.push({ start: start.toISOString(), end: end.toISOString(), stage });
  }
  return samples;
}

export async function POST(request: Request) {
  const token = process.env.HEALTH_SYNC_TOKEN;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  const userId = process.env.HEALTH_SYNC_USER_ID;
  if (!token || !supabaseUrl || !supabaseSecretKey || !userId) return NextResponse.json({ error: "Health-Synchronisierung ist serverseitig noch nicht eingerichtet." }, { status: 503 });
  if (!isAuthorized(request, token)) return NextResponse.json({ error: "Nicht autorisiert." }, { status: 401 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Ungültiger JSON-Inhalt." }, { status: 400 }); }
  if (typeof payload !== "object" || payload === null) return NextResponse.json({ error: "Ungültige Daten." }, { status: 400 });
  const { date, samples: rawSamples } = payload as { date?: unknown; samples?: unknown };
  const samples = parseSamples(rawSamples);
  if (!isDateKey(date) || !samples) return NextResponse.json({ error: "Datum oder Schlafproben sind ungültig." }, { status: 400 });

  const sleepSeconds = samples.reduce((total, sample) => total + (sample.stage === "awake" ? 0 : (Date.parse(sample.end) - Date.parse(sample.start)) / 1000), 0);
  const sleepHours = Math.round((sleepSeconds / 3600) * 100) / 100;
  const supabase = createClient(supabaseUrl, supabaseSecretKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const rows = samples.map((sample) => ({ user_id: userId, sleep_date: date, start: sample.start, end_at: sample.end, stage: sample.stage }));
  const { error: sampleError } = await supabase.from("sleep_samples").upsert(rows, { onConflict: "user_id,sleep_date,start,end_at,stage" });
  if (sampleError) return NextResponse.json({ error: "Schlafphasen konnten nicht gespeichert werden. Prüfe, ob die Supabase-Migration ausgeführt wurde." }, { status: 500 });

  const { data: updated, error: updateError } = await supabase.from("daily_entries").update({ sleep: sleepHours }).eq("user_id", userId).eq("log_date", date).select("log_date").maybeSingle();
  if (updateError) return NextResponse.json({ error: "Gesamtschlafdauer konnte nicht gespeichert werden." }, { status: 500 });
  if (!updated) {
    const { error } = await supabase.from("daily_entries").insert({ user_id: userId, log_date: date, sleep: sleepHours });
    if (error && error.code !== "23505") return NextResponse.json({ error: "Gesamtschlafdauer konnte nicht gespeichert werden." }, { status: 500 });
    if (error?.code === "23505") await supabase.from("daily_entries").update({ sleep: sleepHours }).eq("user_id", userId).eq("log_date", date);
  }
  return NextResponse.json({ ok: true, date, sleepHours, sampleCount: samples.length }, { headers: { "Cache-Control": "no-store" } });
}

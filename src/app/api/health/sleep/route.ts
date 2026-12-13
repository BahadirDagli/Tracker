import { NextResponse } from "next/server";
import { createHealthSyncClient, getHealthSyncConfig, isAuthorized, isDateKey } from "@/lib/health-sync";

type Stage = "awake" | "rem" | "core" | "deep" | "asleep";
type Sample = { start: string; end: string; stage: Stage };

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
  const config = getHealthSyncConfig();
  if (!config) return NextResponse.json({ error: "Health-Synchronisierung ist serverseitig noch nicht eingerichtet." }, { status: 503 });
  const { token, supabaseUrl, supabaseSecretKey, userId } = config;
  if (!isAuthorized(request, token)) return NextResponse.json({ error: "Nicht autorisiert." }, { status: 401 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Ungültiger JSON-Inhalt." }, { status: 400 }); }
  if (typeof payload !== "object" || payload === null) return NextResponse.json({ error: "Ungültige Daten." }, { status: 400 });
  const { date, samples: rawSamples } = payload as { date?: unknown; samples?: unknown };
  const samples = parseSamples(rawSamples);
  if (!isDateKey(date) || !samples) return NextResponse.json({ error: "Datum oder Schlafproben sind ungültig." }, { status: 400 });

  const sleepSeconds = samples.reduce((total, sample) => total + (sample.stage === "awake" ? 0 : (Date.parse(sample.end) - Date.parse(sample.start)) / 1000), 0);
  const sleepHours = Math.round((sleepSeconds / 3600) * 100) / 100;
  const supabase = createHealthSyncClient(supabaseUrl, supabaseSecretKey);
  const rows = samples.map((sample) => ({ user_id: userId, sleep_date: date, start: sample.start, end_at: sample.end, stage: sample.stage }));
  // Replace the whole night: a re-sync with corrected stages must not leave
  // the old intervals behind next to the new ones.
  const { error: deleteError } = await supabase.from("sleep_samples").delete().eq("user_id", userId).eq("sleep_date", date);
  if (deleteError) return NextResponse.json({ error: "Alte Schlafphasen konnten nicht ersetzt werden." }, { status: 500 });
  const { error: sampleError } = await supabase.from("sleep_samples").upsert(rows, { onConflict: "user_id,sleep_date,start,end_at,stage" });
  if (sampleError) return NextResponse.json({ error: "Schlafphasen konnten nicht gespeichert werden. Prüfe, ob die Supabase-Migration ausgeführt wurde." }, { status: 500 });

  const { error: entryError } = await supabase.from("daily_entries").upsert({ user_id: userId, log_date: date, sleep: sleepHours }, { onConflict: "user_id,log_date" });
  if (entryError) return NextResponse.json({ error: "Gesamtschlafdauer konnte nicht gespeichert werden." }, { status: 500 });
  return NextResponse.json({ ok: true, date, sleepHours, sampleCount: samples.length }, { headers: { "Cache-Control": "no-store" } });
}

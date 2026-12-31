import { NextResponse } from "next/server";
import { createHealthSyncClient, getHealthSyncConfig, isAuthorized, isDateKey } from "@/lib/health-sync";

// Apple Health stores what MyFitnessPal writes as "Dietary Energy", "Carbohydrates",
// "Total Fat" and "Protein". The iPhone Shortcut sums them for one day and posts
// them here, so MFP values reach Daymark without the MFP website or API.
const LIMITS = { kcal: 20_000, carbs: 2_000, fat: 2_000, protein: 2_000 } as const;
type Metric = keyof typeof LIMITS;

function parseNumber(value: unknown) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return Number.NaN;
  const normalized = value.trim().replace(/[\s ]/g, "").replace(/[^\d.,-]/g, "");
  // Shortcuts may format numbers with a German decimal comma ("123,4").
  return Number(/,\d{1,2}$/.test(normalized) ? normalized.replace(/\./g, "").replace(",", ".") : normalized.replace(/,/g, ""));
}

// Opening the URL in Safari shows whether the deployment has the route and its variables,
// without revealing any of them. The Shortcut itself always uses POST.
export function GET() {
  return NextResponse.json({ ok: true, route: "nutrition", configured: getHealthSyncConfig() !== null }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const config = getHealthSyncConfig();
  if (!config) return NextResponse.json({ error: "Health-Synchronisierung ist serverseitig noch nicht eingerichtet." }, { status: 503 });
  const { token, supabaseUrl, supabaseSecretKey, userId } = config;
  if (!isAuthorized(request, token)) return NextResponse.json({ error: "Nicht autorisiert." }, { status: 401 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Ungültiger JSON-Inhalt." }, { status: 400 }); }
  if (typeof payload !== "object" || payload === null) return NextResponse.json({ error: "Ungültige Daten." }, { status: 400 });
  const body = payload as Record<string, unknown>;
  if (!isDateKey(body.date)) return NextResponse.json({ error: "Datum ist ungültig." }, { status: 400 });

  const values = {} as Record<Metric, number>;
  for (const metric of Object.keys(LIMITS) as Metric[]) {
    const raw = body[metric];
    // An empty Health query arrives as "" or is missing: treat as 0 for that day.
    const value = raw === undefined || raw === null || raw === "" ? 0 : parseNumber(raw);
    if (!Number.isFinite(value) || value < 0 || value > LIMITS[metric]) {
      return NextResponse.json({ error: `Wert für ${metric} ist ungültig.` }, { status: 400 });
    }
    values[metric] = Math.round(value * 10) / 10;
  }
  if (values.kcal === 0 && values.carbs === 0 && values.fat === 0 && values.protein === 0) {
    // Nothing logged (or Health access missing): keep existing values untouched.
    return NextResponse.json({ ok: true, date: body.date, skipped: "empty" }, { headers: { "Cache-Control": "no-store" } });
  }

  const supabase = createHealthSyncClient(supabaseUrl, supabaseSecretKey);
  const { error } = await supabase
    .from("daily_entries")
    .upsert({ user_id: userId, log_date: body.date, ...values }, { onConflict: "user_id,log_date" });
  if (error) return NextResponse.json({ error: "Ernährungswerte konnten nicht gespeichert werden." }, { status: 500 });
  return NextResponse.json({ ok: true, date: body.date, ...values }, { headers: { "Cache-Control": "no-store" } });
}

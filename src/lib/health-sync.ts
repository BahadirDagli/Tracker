import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { isDateKeyFormat } from "@/lib/dates";

/** Shared setup for the iPhone Shortcut endpoints under /api/health. */
export function getHealthSyncConfig() {
  const token = process.env.HEALTH_SYNC_TOKEN;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  const userId = process.env.HEALTH_SYNC_USER_ID;
  if (!token || !supabaseUrl || !supabaseSecretKey || !userId) return null;
  return { token, supabaseUrl, supabaseSecretKey, userId };
}

export function createHealthSyncClient(supabaseUrl: string, supabaseSecretKey: string) {
  return createClient(supabaseUrl, supabaseSecretKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

export function isAuthorized(request: Request, expectedToken: string) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return false;
  const provided = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(expectedToken);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function isDateKey(value: unknown): value is string {
  if (!isDateKeyFormat(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

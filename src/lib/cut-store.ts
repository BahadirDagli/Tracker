/** Saved entries of "Abnehmen fürs Bouldern": local first, synced once migration 014 exists. */
import { normalizeCutEntries, type CutEntry } from "@/lib/cut";
import { createSessionStore, type SessionSnapshot } from "@/lib/session-store";

type CloudCutRow = {
  id: string;
  kind: string;
  entry_date: string;
  data: unknown;
  updated_at: string;
  deleted_at: string | null;
};

export const cutStore = createSessionStore<CutEntry, CloudCutRow>({
  name: "cut",
  table: "cut_entries",
  normalize: normalizeCutEntries,
  toCloud: (userId, entry) => ({
    id: entry.id,
    user_id: userId,
    kind: entry.kind,
    entry_date: entry.dateKey,
    data: entry.data,
    updated_at: entry.updatedAt || new Date().toISOString(),
  }),
  fromCloud: (row) => normalizeCutEntries([{ id: row.id, kind: row.kind, dateKey: row.entry_date, data: row.data, updatedAt: row.updated_at }])[0],
});

export type CutSnapshot = SessionSnapshot<CutEntry>;

export const emptyCutSnapshot = JSON.stringify({ sessions: [], cloudReady: false, cloudChecked: false } satisfies CutSnapshot);

export function getCutSnapshot() {
  return JSON.stringify(cutStore.snapshot());
}

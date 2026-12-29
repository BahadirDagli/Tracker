/**
 * A list of saved sessions: local first, synced to one Supabase table with soft
 * deletes once its migration exists.
 */
import { createPendingSet, enqueueCloudWrite, getActiveCloudUserId, isMissingSchema } from "@/lib/cloud-sync";
import { notifyChange, readStorage, removeStorage, writeStorage } from "@/lib/local-store";
import { supabase } from "@/lib/supabase";

type StoredSession = { id: string; updatedAt: string };
type CloudRow = { id: string; deleted_at: string | null };

export type SessionSnapshot<T> = { sessions: T[]; cloudReady: boolean; cloudChecked: boolean };

export function createSessionStore<T extends StoredSession, Row extends CloudRow>({
  name,
  table,
  extraKeys = [],
  normalize,
  toCloud,
  fromCloud,
}: {
  /** Part of the localStorage keys, e.g. "mobility". */
  name: string;
  table: string;
  /** More localStorage keys to remove on sign-out. */
  extraKeys?: string[];
  normalize: (value: unknown) => T[];
  toCloud: (userId: string, session: T) => Record<string, unknown>;
  fromCloud: (row: Row) => T | undefined;
}) {
  const sessionsKey = `daymark-${name}-sessions`;
  const userKey = `daymark-${name}-user`;
  const pendingSaves = createPendingSet(`daymark-pending-${name}-sessions`);
  const pendingDeletes = createPendingSet(`daymark-pending-${name}-deletes`);
  let memory: T[] = [];
  let cloudReady = false;
  let cloudChecked = false;

  function read() {
    try {
      const saved = readStorage(sessionsKey);
      memory = saved ? normalize(JSON.parse(saved) as unknown) : memory;
    } catch {
      // keep memory
    }
    return memory;
  }

  function write(sessions: T[]) {
    memory = normalize(sessions);
    writeStorage(sessionsKey, JSON.stringify(memory));
  }

  return {
    snapshot(): SessionSnapshot<T> {
      return { sessions: read(), cloudReady, cloudChecked };
    },

    clear() {
      memory = [];
      cloudReady = false;
      cloudChecked = false;
      [sessionsKey, userKey, ...extraKeys].forEach(removeStorage);
      notifyChange();
    },

    /** Loads saved sessions and uploads ones that only exist on this device. */
    async load(userId: string, signal: AbortSignal) {
      if (!supabase) return;
      const owner = readStorage(userKey);
      const localBelongsToUser = !owner || owner === userId;

      const { data, error } = await supabase.from(table).select("*").abortSignal(signal);
      if (error) {
        if (!isMissingSchema(error)) throw error;
        cloudReady = false;
        cloudChecked = true;
        if (!localBelongsToUser) write([]);
        writeStorage(userKey, userId);
        notifyChange();
        return;
      }

      // Read local data only now and store the result right away, so edits made during the request are kept.
      const localSessions = localBelongsToUser ? read() : [];
      const deletes = localBelongsToUser ? pendingDeletes.get(userId) : new Set<string>();
      const rows = (data ?? []) as Row[];
      const remoteIds = new Set(rows.map((row) => row.id));
      const deletedIds = new Set([...rows.filter((row) => row.deleted_at).map((row) => row.id), ...deletes]);
      const pending = localBelongsToUser ? pendingSaves.get(userId) : new Set<string>();
      const merged = new Map<string, T>();
      for (const row of rows) {
        if (deletedIds.has(row.id)) continue;
        const session = fromCloud(row);
        if (session) merged.set(session.id, session);
      }
      const toUpload = localSessions.filter((session) => !deletedIds.has(session.id) && (pending.has(session.id) || !remoteIds.has(session.id)));
      toUpload.forEach((session) => merged.set(session.id, session));

      cloudReady = true;
      cloudChecked = true;
      write([...merged.values()]);
      writeStorage(userKey, userId);
      notifyChange();

      if (deletes.size) {
        const { error: deleteError } = await supabase.from(table)
          .update({ deleted_at: new Date().toISOString() }).eq("user_id", userId).in("id", [...deletes]).abortSignal(signal);
        if (deleteError) throw deleteError;
        deletes.forEach((id) => pendingDeletes.remove(userId, id));
      }

      if (toUpload.length) {
        const { error: uploadError } = await supabase.from(table)
          .upsert(toUpload.map((session) => toCloud(userId, session)), { onConflict: "id" }).abortSignal(signal);
        if (uploadError) throw uploadError;
        toUpload.forEach((session) => {
          if (read().find((entry) => entry.id === session.id)?.updatedAt === session.updatedAt) pendingSaves.remove(userId, session.id);
        });
      }
    },

    save(session: T): Promise<void> {
      write([...read().filter((entry) => entry.id !== session.id), { ...session, updatedAt: new Date().toISOString() }]);
      notifyChange();
      const userId = getActiveCloudUserId();
      if (userId) pendingSaves.add(userId, session.id);
      return enqueueCloudWrite({ ready: () => cloudReady }, async (client, writerId) => {
        const current = read().find((entry) => entry.id === session.id);
        if (!current) return;
        const { error } = await client.from(table).upsert(toCloud(writerId, current), { onConflict: "id" });
        if (error) throw error;
        pendingSaves.remove(writerId, session.id);
      });
    },

    remove(id: string): Promise<void> {
      write(read().filter((entry) => entry.id !== id));
      notifyChange();
      const userId = getActiveCloudUserId();
      if (userId) { pendingDeletes.add(userId, id); pendingSaves.remove(userId, id); }
      return enqueueCloudWrite({ ready: () => cloudReady }, async (client, writerId) => {
        const { error } = await client.from(table).update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", writerId);
        if (error) throw error;
        pendingDeletes.remove(writerId, id);
      });
    },
  };
}

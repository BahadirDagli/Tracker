/**
 * Loads everything the app keeps in Supabase: at the start and whenever the
 * user comes back to the tab.
 */
import { loadBoulderCloud } from "@/lib/boulder";
import { enqueueCloudLoad, loadCloudHistory, settleAll } from "@/lib/cloud-sync";
import { cutStore } from "@/lib/cut-store";
import { loadFinanceCloud } from "@/lib/finance";
import { loadFingerCloud } from "@/lib/finger";
import { loadGymCloud } from "@/lib/gym";
import { mobilityStore } from "@/lib/mobility";

const LOAD_TIMEOUT_MS = 15_000;
/** Coming back fires several browser events at once; one load is enough for them. */
const MIN_LOAD_INTERVAL_MS = 3_000;

export type CloudLoadResult = "done" | "superseded" | { error: string };

let current: AbortController | null = null;
let lastStart = 0;

/** Stops a running load; changes it has not uploaded yet stay marked as pending. */
export function cancelCloudLoad() {
  current?.abort();
  current = null;
}

/**
 * Starts a load and replaces one that is still running, because its answers may
 * be outdated or stuck after standby. Returns null if one started just now.
 */
export function loadCloud(userId: string, force: boolean): Promise<CloudLoadResult> | null {
  if (!force && Date.now() - lastStart < MIN_LOAD_INTERVAL_MS) return null;
  cancelCloudLoad();
  const controller = new AbortController();
  current = controller;
  lastStart = Date.now();
  let timedOut = false;

  return enqueueCloudLoad(async () => {
    if (controller.signal.aborted) return;
    const { signal } = controller;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, LOAD_TIMEOUT_MS);
    try {
      await settleAll([
        loadCloudHistory(userId, signal),
        loadGymCloud(userId, signal),
        loadFingerCloud(userId, signal),
        loadBoulderCloud(userId, signal),
        mobilityStore.load(userId, signal),
        cutStore.load(userId, signal),
        loadFinanceCloud(userId, signal),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }).then(
    (): CloudLoadResult => current === controller ? "done" : "superseded",
    (error: unknown): CloudLoadResult => {
      if (current !== controller) return "superseded";
      if (timedOut) return { error: "Die Anfrage hat zu lange gedauert. Prüfe deine Verbindung und versuche es erneut." };
      const message = (error as { message?: unknown } | null)?.message;
      return { error: typeof message === "string" && message ? message : "Cloud-Synchronisierung fehlgeschlagen." };
    },
  );
}

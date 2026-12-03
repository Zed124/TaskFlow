import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@/lib/errors";
import { useAccountManager } from "@/features/account/account-context";
import { AuthError } from "@/features/account/firebase-auth";
import { BrokerError } from "@/features/account/broker";
import { RemoteError } from "./remote";
import { UpdateRequiredError } from "./sync-engine";
import { useSyncStatus, type SyncPhase } from "./sync-status";

/** Background sync cadence while the app is open. */
const INTERVAL_MS = 60_000;
/** Wait after a local change before syncing (edits often come in bursts). */
const AFTER_CHANGE_MS = 2_000;

function phaseFor(error: unknown): SyncPhase {
  if (error instanceof RemoteError && error.offline) return "offline";
  if (error instanceof BrokerError && error.code === "offline") return "offline";
  if (error instanceof AuthError && error.code === "offline") return "offline";
  if (error instanceof AuthError && error.code === "session_expired") return "reauth";
  if (error instanceof UpdateRequiredError) return "update_required";
  return "error";
}

/**
 * Keeps a signed-in device in sync: at start, every minute, shortly after local changes, when the
 * window regains focus and when the connection comes back. Refreshes the UI after pulling.
 */
export function useCloudSync(enabled: boolean): void {
  const manager = useAccountManager();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    const status = useSyncStatus.getState();
    const life = { stopped: false };
    const isStopped = () => life.stopped; // a call, so TypeScript doesn't narrow across awaits
    let running = false;
    let again = false;
    let changeTimer: ReturnType<typeof setTimeout> | undefined;

    const round = async () => {
      if (isStopped()) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      status.set({ phase: "syncing" });
      try {
        if (!manager.email && !(await manager.restore())) {
          status.set({ phase: "reauth", error: null });
          return;
        }
        const result = await manager.sync();
        if (result.pulled > 0) {
          await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "settings" });
        } else {
          await queryClient.invalidateQueries({ queryKey: ["account"] });
        }
        status.set({ phase: "idle", lastSyncedAt: Date.now(), error: null });
      } catch (error) {
        status.set({ phase: phaseFor(error), error: errorMessage(error) });
      } finally {
        running = false;
        if (again && !isStopped()) {
          again = false;
          void round();
        }
      }
    };

    const soon = () => {
      clearTimeout(changeTimer);
      changeTimer = setTimeout(() => void round(), AFTER_CHANGE_MS);
    };

    status.set({ requestSync: () => void round() });
    void round();
    const interval = setInterval(() => void round(), INTERVAL_MS);
    const unsubscribe = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.mutation.state.status === "success") soon();
    });
    const onFocus = () => {
      const last = useSyncStatus.getState().lastSyncedAt ?? 0;
      if (Date.now() - last > 15_000) void round();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);

    return () => {
      life.stopped = true;
      clearInterval(interval);
      clearTimeout(changeTimer);
      unsubscribe();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      useSyncStatus.getState().set({ requestSync: () => undefined, phase: "idle" });
    };
  }, [enabled, manager, queryClient]);
}

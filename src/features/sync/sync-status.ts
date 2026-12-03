import { create } from "zustand";

export type SyncPhase =
  /** Up to date (or nothing attempted yet). */
  | "idle"
  | "syncing"
  /** No connection; changes are kept and sent later. */
  | "offline"
  /** The saved sign-in no longer works (e.g. password changed): sign in again. */
  | "reauth"
  /** Another device runs a newer TaskFlow. */
  | "update_required"
  | "error";

interface SyncStatus {
  phase: SyncPhase;
  /** Unix ms of the last successful sync this session. */
  lastSyncedAt: number | null;
  error: string | null;
  /** Ask the running sync loop for a round now. */
  requestSync: () => void;
  set: (patch: Partial<Omit<SyncStatus, "set">>) => void;
}

export const useSyncStatus = create<SyncStatus>((set) => ({
  phase: "idle",
  lastSyncedAt: null,
  error: null,
  requestSync: () => undefined,
  set: (patch) => set(patch),
}));

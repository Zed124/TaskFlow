/**
 * When TaskFlow looks for, downloads and installs updates. Independent of React and Tauri
 * (the updater is injected), so it is tested against fakes.
 *
 * Automatic mode: check → download in the background → "ready"; the update installs when the
 * person restarts (button) or quits TaskFlow (src-tauri `app_exit`). Manual mode stops at
 * "available" until the person asks for it.
 */
import { create } from "zustand";
import { errorMessage } from "@/lib/errors";
import type { UpdateInfo, Updater } from "@/platform/updater";

export type UpdatePhase =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "upToDate"; checkedAt: number }
  | { kind: "available"; info: UpdateInfo }
  | { kind: "downloading"; info: UpdateInfo }
  | { kind: "ready"; info: UpdateInfo }
  | { kind: "error"; message: string };

export const useUpdateStatus = create<{ phase: UpdatePhase; runner: UpdateRunner | null }>(() => ({
  phase: { kind: "idle" },
  runner: null,
}));

export interface RunnerDeps {
  updater: Updater;
  /** Download without asking (the "Install updates automatically" setting). */
  automatic: () => boolean;
  /** Commits edits and waits for writes before the app is replaced. */
  flush: () => Promise<void>;
  onReady?: (info: UpdateInfo) => void;
  now?: () => number;
}

export function createUpdateRunner(deps: RunnerDeps) {
  const set = (phase: UpdatePhase) => useUpdateStatus.setState({ phase });
  const get = () => useUpdateStatus.getState().phase;
  const busy = () => get().kind === "checking" || get().kind === "downloading";

  async function download(info: UpdateInfo): Promise<boolean> {
    set({ kind: "downloading", info });
    try {
      await deps.updater.download();
    } catch (error) {
      set({ kind: "error", message: errorMessage(error) });
      return false;
    }
    const ready = { ...info, downloaded: true };
    set({ kind: "ready", info: ready });
    deps.onReady?.(ready);
    return true;
  }

  return {
    /** Looks for an update (and downloads it in automatic mode). */
    async check(): Promise<void> {
      if (!deps.updater.enabled || busy()) return;
      // A downloaded update stays ready; checking again would only repeat the download.
      if (get().kind === "ready") return;
      set({ kind: "checking" });
      let info: UpdateInfo | null;
      try {
        info = await deps.updater.check();
      } catch (error) {
        set({ kind: "error", message: errorMessage(error) });
        return;
      }
      if (!info) {
        set({ kind: "upToDate", checkedAt: (deps.now ?? Date.now)() });
      } else if (info.downloaded) {
        set({ kind: "ready", info });
      } else if (deps.automatic()) {
        await download(info);
      } else {
        set({ kind: "available", info });
      }
    },

    /** Downloads if needed, then installs and reopens TaskFlow. */
    async installNow(): Promise<void> {
      const phase = get();
      if (phase.kind === "available" && !(await download(phase.info))) return;
      if (get().kind !== "ready") return;
      await deps.flush();
      try {
        await deps.updater.install();
      } catch (error) {
        set({ kind: "error", message: errorMessage(error) });
      }
    },
  };
}

export type UpdateRunner = ReturnType<typeof createUpdateRunner>;

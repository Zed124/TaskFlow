/**
 * Native self-update (src-tauri/src/updates.rs). Outside Tauri, and in development builds,
 * updates are off: `enabled` is false and nothing is ever found.
 */
import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";

export interface UpdateInfo {
  version: string;
  notes: string | null;
  /** Already downloaded and verified: ready to install. */
  downloaded: boolean;
}

export interface Updater {
  enabled: boolean;
  check(): Promise<UpdateInfo | null>;
  download(): Promise<void>;
  /** Installs the downloaded update and reopens TaskFlow (the process exits). */
  install(): Promise<void>;
}

const enabled = isTauri() && !import.meta.env.DEV;

/** The running app's version (what updates compare against); the build's in a browser tab. */
export async function appVersion(): Promise<string> {
  return isTauri() ? getVersion() : __APP_VERSION__;
}

export const nativeUpdater: Updater = {
  enabled,
  check: async () => (enabled ? invoke<UpdateInfo | null>("update_check") : null),
  download: async () => {
    if (enabled) await invoke("update_download");
  },
  install: async () => {
    if (enabled) await invoke("update_install");
  },
};

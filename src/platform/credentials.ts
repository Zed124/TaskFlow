/**
 * Secrets in the OS credential store (Windows Credential Manager), via src-tauri/src/credentials.rs.
 * Outside Tauri (tests) nothing is stored.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";

export type CredentialName = "account-session";

export function credentialStore(name: CredentialName) {
  return {
    get: async (): Promise<string | null> =>
      isTauri() ? invoke<string | null>("credential_get", { name }) : null,
    set: async (value: string): Promise<void> => {
      if (isTauri()) await invoke("credential_set", { name, value });
    },
    delete: async (): Promise<void> => {
      if (isTauri()) await invoke("credential_delete", { name });
    },
  };
}

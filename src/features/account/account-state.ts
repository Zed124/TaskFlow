import type { SqlExecutor } from "@/db/executor";

export type AccountMode = "unset" | "guest" | "cloud";

export interface AccountState {
  mode: AccountMode;
  email: string | null;
  lastSyncedAt: string | null;
}

/** How this device is used (kept in sync_state; see migration 0003). */
export function createAccountStateService(db: SqlExecutor) {
  return {
    async get(): Promise<AccountState> {
      const [row] = await db.select<{
        account_mode: AccountMode;
        account_email: string | null;
        last_synced_at: string | null;
      }>("SELECT account_mode, account_email, last_synced_at FROM sync_state WHERE id = 1");
      return {
        mode: row?.account_mode ?? "unset",
        email: row?.account_email ?? null,
        lastSyncedAt: row?.last_synced_at ?? null,
      };
    },
    async set(mode: AccountMode, email: string | null = null): Promise<void> {
      await db.execute("UPDATE sync_state SET account_mode = ?, account_email = ? WHERE id = 1", [
        mode,
        email,
      ]);
    },
  };
}

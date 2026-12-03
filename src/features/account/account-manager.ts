/**
 * Account + sync orchestration, independent of React and Tauri (everything external is injected,
 * so tests run it against fakes).
 *
 * Sign-in: Firebase email/password → the broker opens this account's own cloud database →
 * on the first sign-in on a device, decide what happens to the tasks already here → sync.
 * Only the Firebase refresh token is persisted (OS credential store); ID and database tokens
 * live in memory and are renewed as needed.
 */
import type { SqlExecutor } from "@/db/executor";
import { Mutex } from "@/lib/mutex";
import { AuthError, type AuthTokens, type FirebaseAuth } from "./firebase-auth";
import { BrokerError, type DatabaseSession } from "./broker";
import { RemoteError, type Remote } from "@/features/sync/remote";
import {
  clearSyncedData,
  enqueueAll,
  linkRemote,
  pendingChanges,
  readSyncState,
  syncOnce,
  type SyncResult,
} from "@/features/sync/sync-engine";

export interface StoredSession {
  refreshToken: string;
  uid: string;
  email: string;
}

export interface CredentialStore {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  delete(): Promise<void>;
}

export interface AccountDeps {
  db: SqlExecutor;
  auth: FirebaseAuth;
  openSession: (idToken: string) => Promise<DatabaseSession>;
  makeRemote: (url: string, token: () => Promise<string>) => Remote;
  credentials: CredentialStore;
  /** Safety copy of the local database before anything is removed from it. */
  snapshot: (name: string) => Promise<unknown>;
  schemaVersion: number;
  /** Unix seconds. */
  now?: () => number;
}

/** What the UI should do after signing in / reconnecting. */
export type ConnectResult =
  | { status: "ready"; email: string }
  | { status: "verify_email"; email: string }
  | { status: "not_allowed"; email: string }
  /** First sign-in on this device while both it and the account have tasks. */
  | { status: "choose"; email: string; localTasks: number; cloudTasks: number };

export type FirstSyncChoice = "merge" | "replace";

function parseStored(raw: string | null): StoredSession | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredSession>;
    return typeof v.refreshToken === "string" && typeof v.uid === "string"
      ? { refreshToken: v.refreshToken, uid: v.uid, email: v.email ?? "" }
      : null;
  } catch {
    return null;
  }
}

function stamp(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace(/[:.]/g, "-");
}

export function createAccountManager(deps: AccountDeps) {
  const now = deps.now ?? (() => Date.now() / 1000);
  let stored: StoredSession | null = null;
  let idToken: { token: string; expiresAt: number } | null = null;
  let dbSession: DatabaseSession | null = null;
  let remote: { url: string; client: Remote } | null = null;
  /** Sync rounds, first-sync setup and sign-out never overlap (a pull after clearing would undo it). */
  const lock = new Mutex();

  async function remember(tokens: AuthTokens): Promise<void> {
    const next = { refreshToken: tokens.refreshToken, uid: tokens.uid, email: tokens.email };
    if (JSON.stringify(next) !== JSON.stringify(stored)) {
      await deps.credentials.set(JSON.stringify(next));
    }
    stored = next;
    idToken = { token: tokens.idToken, expiresAt: tokens.expiresAt };
  }

  function requireStored(): StoredSession {
    if (!stored) throw new AuthError("session_expired", "Not signed in");
    return stored;
  }

  async function currentIdToken(force = false): Promise<string> {
    const s = requireStored();
    if (!force && idToken && idToken.expiresAt - 60 > now()) return idToken.token;
    const tokens = await deps.auth.refresh(s.refreshToken, s.email);
    await remember(tokens);
    return tokens.idToken;
  }

  async function currentDbSession(force = false): Promise<DatabaseSession> {
    if (!force && dbSession && dbSession.expiresAt - 3600 > now()) return dbSession;
    try {
      dbSession = await deps.openSession(await currentIdToken());
    } catch (error) {
      // The ID token may predate clicking the verification link: renew it once and retry.
      if (error instanceof BrokerError && error.code === "email_not_verified") {
        dbSession = await deps.openSession(await currentIdToken(true));
      } else if (error instanceof BrokerError && error.code === "invalid_token") {
        dbSession = await deps.openSession(await currentIdToken(true));
      } else {
        throw error;
      }
    }
    return dbSession;
  }

  async function currentRemote(): Promise<{ url: string; client: Remote }> {
    const session = await currentDbSession();
    if (remote?.url !== session.url) {
      remote = {
        url: session.url,
        client: deps.makeRemote(session.url, async () => (await currentDbSession()).token),
      };
    }
    return remote;
  }

  async function countTasks(): Promise<number> {
    const [row] = await deps.db.select<{ n: number }>(
      "SELECT count(*) AS n FROM tasks WHERE deleted_at IS NULL",
    );
    return row?.n ?? 0;
  }

  /** Opens the account's database; on a device's first sign-in, prepares the first sync. */
  async function connect(): Promise<ConnectResult> {
    const email = requireStored().email;
    let r: { url: string; client: Remote };
    try {
      r = await currentRemote();
    } catch (error) {
      if (error instanceof BrokerError && error.code === "email_not_verified") {
        return { status: "verify_email", email };
      }
      if (error instanceof BrokerError && error.code === "account_not_allowed") {
        return { status: "not_allowed", email };
      }
      throw error;
    }
    const state = await readSyncState(deps.db);
    if (state.remote === r.url) return { status: "ready", email };

    await r.client.ensureSchema();
    const meta = await r.client.meta();
    const localTasks = await countTasks();
    if (meta.liveRows === 0) {
      await enqueueAll(deps.db); // empty account: upload everything here
      await linkRemote(deps.db, r.url);
      return { status: "ready", email };
    }
    const [local] = await deps.db.select<{ n: number }>(
      `SELECT (SELECT count(*) FROM tasks) + (SELECT count(*) FROM projects)
            + (SELECT count(*) FROM categories) AS n`,
    );
    if ((local?.n ?? 0) === 0) {
      await linkRemote(deps.db, r.url); // nothing here: just download
      return { status: "ready", email };
    }
    return { status: "choose", email, localTasks, cloudTasks: meta.taskRows };
  }

  /** One sync round. Renews an expired database token once if the cloud rejects it. */
  async function syncUnlocked(): Promise<SyncResult> {
    const run = async () => {
      const r = await currentRemote();
      return syncOnce({
        db: deps.db,
        remote: r.client,
        remoteId: r.url,
        schemaVersion: deps.schemaVersion,
        now: () => now() * 1000,
      });
    };
    try {
      return await run();
    } catch (error) {
      if (error instanceof RemoteError && error.unauthorized) {
        await currentDbSession(true);
        return run();
      }
      throw error;
    }
  }

  return {
    /** Loads a saved sign-in. Returns its email, or null when signed out. */
    async restore(): Promise<string | null> {
      stored = parseStored(await deps.credentials.get());
      return stored?.email ?? null;
    },

    get email(): string | null {
      return stored?.email ?? null;
    },

    async signIn(email: string, password: string): Promise<ConnectResult> {
      await remember(await deps.auth.signIn(email.trim(), password));
      dbSession = null;
      return connect();
    },

    async signUp(email: string, password: string): Promise<ConnectResult> {
      const tokens = await deps.auth.signUp(email.trim(), password);
      await remember(tokens);
      dbSession = null;
      await deps.auth.sendVerificationEmail(tokens.idToken);
      return { status: "verify_email", email: tokens.email };
    },

    connect,

    async resendVerification(): Promise<void> {
      await deps.auth.sendVerificationEmail(await currentIdToken());
    },

    sendPasswordReset: (email: string) => deps.auth.sendPasswordReset(email.trim()),

    /** Applies the person's answer to "choose" (first sign-in with tasks on both sides). */
    resolveFirstSync: (choice: FirstSyncChoice): Promise<void> =>
      lock.run(async () => {
        const r = await currentRemote();
        if (choice === "merge") {
          await enqueueAll(deps.db);
        } else {
          await deps.snapshot(`before-account-download-${stamp(now())}`);
          await clearSyncedData(deps.db);
        }
        await linkRemote(deps.db, r.url);
      }),

    sync: (): Promise<SyncResult> => lock.run(syncUnlocked),

    pendingChanges: () => pendingChanges(deps.db),

    /**
     * Signs out: pushes what it can, keeps a safety copy, then removes this account's tasks from
     * the device (they stay in the account). With unsynced changes and no connection it refuses
     * unless `discardUnsynced`.
     */
    signOut: (
      options: { discardUnsynced?: boolean } = {},
    ): Promise<{ status: "signed_out" } | { status: "unsynced"; pending: number }> =>
      lock.run(async () => {
        if (stored) {
          try {
            await syncUnlocked();
          } catch {
            // Offline or the account is gone: decided below by what's still pending.
          }
        }
        const pending = await pendingChanges(deps.db);
        if (pending > 0 && !options.discardUnsynced) return { status: "unsynced", pending };
        await deps.snapshot(`before-sign-out-${stamp(now())}`);
        await clearSyncedData(deps.db);
        await deps.credentials.delete();
        stored = null;
        idToken = null;
        dbSession = null;
        remote = null;
        return { status: "signed_out" };
      }),

    /** Forgets the sign-in without touching data (e.g. after signing up but not verifying). */
    async forget(): Promise<void> {
      await deps.credentials.delete();
      stored = null;
      idToken = null;
      dbSession = null;
      remote = null;
    },
  };
}

export type AccountManager = ReturnType<typeof createAccountManager>;

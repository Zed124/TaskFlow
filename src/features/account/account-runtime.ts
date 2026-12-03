import type { SqlExecutor } from "@/db/executor";
import { migrations } from "@/db/migrations";
import { snapshotDatabase } from "@/db/drivers/tauri-driver";
import { credentialStore } from "@/platform/credentials";
import { hranaRemote } from "@/features/sync/remote";
import { createAccountManager } from "./account-manager";
import { openDatabaseSession } from "./broker";
import { cloudConfig } from "./cloud-config";
import { createFirebaseAuth } from "./firebase-auth";

/** The account manager wired to the real services (Firebase, broker, Turso, Credential Manager). */
export function createAppAccountManager(db: SqlExecutor) {
  return createAccountManager({
    db,
    auth: createFirebaseAuth({ apiKey: cloudConfig.firebaseApiKey }),
    openSession: (idToken) => openDatabaseSession(cloudConfig.brokerUrl, idToken),
    makeRemote: (url, token) => hranaRemote({ url, token }),
    credentials: credentialStore("account-session"),
    snapshot: snapshotDatabase,
    schemaVersion: migrations.length,
  });
}

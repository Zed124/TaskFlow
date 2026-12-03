import { beforeEach, describe, expect, it, vi } from "vitest";
import { createServices } from "@/app/services";
import type { Database } from "@/db/executor";
import { migrations } from "@/db/migrations";
import { createFakeCloud, type FakeCloud } from "@/test/fake-hrana";
import { createTestDb } from "@/test/test-db";
import { hranaRemote } from "@/features/sync/remote";
import { pendingChanges } from "@/features/sync/sync-engine";
import { BrokerError, type DatabaseSession } from "./broker";
import { createAccountManager, type CredentialStore } from "./account-manager";
import { AuthError, type FirebaseAuth } from "./firebase-auth";

const URL = "libsql://tf-me.turso.io";

/** A fake Firebase project with one optional existing account. */
function fakeAuth(state: { verified: boolean; password: string }) {
  let n = 0;
  const tokens = (email: string) => ({
    idToken: `id-${++n}-${state.verified ? "v" : "u"}`,
    refreshToken: "refresh-1",
    uid: "uid-1",
    email,
    expiresAt: Date.now() / 1000 + 3600,
  });
  const auth: FirebaseAuth = {
    signUp: vi.fn((email: string) => Promise.resolve(tokens(email))),
    signIn: vi.fn((email: string, password: string) =>
      password === state.password
        ? Promise.resolve(tokens(email))
        : Promise.reject(new AuthError("invalid_credentials", "INVALID_LOGIN_CREDENTIALS")),
    ),
    refresh: vi.fn((_r: string, email: string) => Promise.resolve(tokens(email))),
    sendVerificationEmail: vi.fn(() => Promise.resolve()),
    sendPasswordReset: vi.fn(() => Promise.resolve()),
  };
  return auth;
}

function memoryCredentials(): CredentialStore & { value: string | null } {
  const store = {
    value: null as string | null,
    get: () => Promise.resolve(store.value),
    set: (v: string) => {
      store.value = v;
      return Promise.resolve();
    },
    delete: () => {
      store.value = null;
      return Promise.resolve();
    },
  };
  return store;
}

let cloud: FakeCloud;

function manager(
  db: Database,
  auth: FirebaseAuth,
  credentials = memoryCredentials(),
  snapshot = vi.fn(() => Promise.resolve()),
) {
  const openSession = vi.fn((idToken: string): Promise<DatabaseSession> =>
    idToken.endsWith("-u")
      ? Promise.reject(new BrokerError("email_not_verified"))
      : Promise.resolve({
          url: URL,
          token: "db",
          expiresAt: Date.now() / 1000 + 86400,
          created: false,
        }),
  );
  const m = createAccountManager({
    db,
    auth,
    openSession,
    makeRemote: (url, token) => hranaRemote({ url, token, fetch: cloud.fetch }),
    credentials,
    snapshot,
    schemaVersion: migrations.length,
  });
  return { m, openSession, credentials, snapshot };
}

beforeEach(() => {
  cloud = createFakeCloud();
});

describe("account manager", () => {
  it("sign-up asks for email verification, then connects once verified", async () => {
    const state = { verified: false, password: "pw" };
    const auth = fakeAuth(state);
    const db = await createTestDb();
    const { m, credentials } = manager(db, auth);

    expect(await m.signUp("me@example.com", "pw")).toEqual({
      status: "verify_email",
      email: "me@example.com",
    });
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(auth.sendVerificationEmail).toHaveBeenCalledOnce();
    expect(JSON.parse(credentials.value!)).toMatchObject({ uid: "uid-1", email: "me@example.com" });

    expect((await m.connect()).status).toBe("verify_email");
    state.verified = true; // clicked the link; the next ID token carries the claim
    expect(await m.connect()).toEqual({ status: "ready", email: "me@example.com" });
  });

  it("a wrong password is reported and nothing is stored", async () => {
    const db = await createTestDb();
    const { m, credentials } = manager(db, fakeAuth({ verified: true, password: "right" }));
    await expect(m.signIn("me@example.com", "wrong")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(credentials.value).toBeNull();
  });

  it("first sign-in uploads this device's tasks to an empty account", async () => {
    const db = await createTestDb();
    await createServices(db).tasks.create({ title: "Made as guest" });
    const { m } = manager(db, fakeAuth({ verified: true, password: "pw" }));
    expect((await m.signIn("me@example.com", "pw")).status).toBe("ready");
    await m.sync();
    expect(await pendingChanges(db)).toBe(0);

    const other = await createTestDb();
    const second = manager(other, fakeAuth({ verified: true, password: "pw" })).m;
    expect((await second.signIn("me@example.com", "pw")).status).toBe("ready"); // empty device
    await second.sync();
    expect((await createServices(other).tasks.list()).map((t) => t.title)).toEqual([
      "Made as guest",
    ]);
  });

  it("asks what to do when both the device and the account have tasks", async () => {
    const first = await createTestDb();
    await createServices(first).tasks.create({ title: "In the account" });
    const a = manager(first, fakeAuth({ verified: true, password: "pw" })).m;
    await a.signIn("me@example.com", "pw");
    await a.sync();

    const db = await createTestDb();
    await createServices(db).tasks.create({ title: "On this PC" });
    const { m, snapshot } = manager(db, fakeAuth({ verified: true, password: "pw" }));
    expect(await m.signIn("me@example.com", "pw")).toEqual({
      status: "choose",
      email: "me@example.com",
      localTasks: 1,
      cloudTasks: 1,
    });

    await m.resolveFirstSync("replace");
    expect(snapshot).toHaveBeenCalledOnce();
    await m.sync();
    expect((await createServices(db).tasks.list()).map((t) => t.title)).toEqual(["In the account"]);
    // Already linked: reconnecting doesn't ask again.
    expect((await m.connect()).status).toBe("ready");
  });

  it("merge keeps both sides", async () => {
    const first = await createTestDb();
    await createServices(first).tasks.create({ title: "In the account" });
    const a = manager(first, fakeAuth({ verified: true, password: "pw" })).m;
    await a.signIn("me@example.com", "pw");
    await a.sync();

    const db = await createTestDb();
    await createServices(db).tasks.create({ title: "On this PC" });
    const { m } = manager(db, fakeAuth({ verified: true, password: "pw" }));
    await m.signIn("me@example.com", "pw");
    await m.resolveFirstSync("merge");
    await m.sync();
    await a.sync();
    for (const d of [db, first]) {
      const titles = (await createServices(d).tasks.list()).map((t) => t.title).sort();
      expect(titles).toEqual(["In the account", "On this PC"]);
    }
  });

  it("restores a saved sign-in without asking for the password", async () => {
    const db = await createTestDb();
    const auth = fakeAuth({ verified: true, password: "pw" });
    const credentials = memoryCredentials();
    await manager(db, auth, credentials).m.signIn("me@example.com", "pw");

    const restarted = manager(db, auth, credentials).m;
    expect(await restarted.restore()).toBe("me@example.com");
    expect((await restarted.connect()).status).toBe("ready");
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(auth.refresh).toHaveBeenCalled();
  });

  it("sign-out removes the account's data from the device but not from the cloud", async () => {
    const db = await createTestDb();
    const s = createServices(db);
    const { m, credentials, snapshot } = manager(db, fakeAuth({ verified: true, password: "pw" }));
    await m.signIn("me@example.com", "pw");
    await s.tasks.create({ title: "Synced" });
    await m.sync();
    await s.tasks.create({ title: "Made just before signing out" });

    expect(await m.signOut()).toEqual({ status: "signed_out" });
    expect(snapshot).toHaveBeenCalledOnce();
    expect(credentials.value).toBeNull();
    expect(await s.tasks.count({ includeArchived: true })).toBe(0);
    expect(
      (await hranaRemote({ url: URL, token: () => Promise.resolve(""), fetch: cloud.fetch }).meta())
        .taskRows,
    ).toBe(2);
  });

  it("a sync running when sign-out starts can't bring the data back", async () => {
    const db = await createTestDb();
    const s = createServices(db);
    const { m } = manager(db, fakeAuth({ verified: true, password: "pw" }));
    await m.signIn("me@example.com", "pw");
    await s.tasks.create({ title: "Synced" });
    await m.sync();
    const results = await Promise.allSettled([m.sync(), m.signOut(), m.sync()]);
    expect(results[1]).toMatchObject({ status: "fulfilled", value: { status: "signed_out" } });
    expect(await s.tasks.count({ includeArchived: true })).toBe(0);
  });

  it("sign-out refuses to drop unsynced changes while offline unless told to", async () => {
    const db = await createTestDb();
    const s = createServices(db);
    const { m } = manager(db, fakeAuth({ verified: true, password: "pw" }));
    await m.signIn("me@example.com", "pw");
    await m.sync();
    await s.tasks.create({ title: "Offline edit" });
    cloud.offline = true;
    expect(await m.signOut()).toEqual({ status: "unsynced", pending: 3 }); // task + status interval + activity event;
    expect(await s.tasks.count()).toBe(1);
    expect(await m.signOut({ discardUnsynced: true })).toEqual({ status: "signed_out" });
  });

  it("reports an account that isn't on the allow list", async () => {
    const db = await createTestDb();
    const { m, openSession } = manager(db, fakeAuth({ verified: true, password: "pw" }));
    openSession.mockRejectedValue(new BrokerError("account_not_allowed"));
    expect((await m.signIn("stranger@example.com", "pw")).status).toBe("not_allowed");
  });
});

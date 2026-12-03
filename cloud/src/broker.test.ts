import { beforeAll, describe, expect, it } from "vitest";
import { KeyStore, verifyFirebaseToken } from "./firebase-token";
import { databaseNameFor, handle, type Env } from "./index";

const PROJECT = "taskflow-test";
const NOW = 1_800_000_000;

let signingKey: CryptoKey;
let otherKey: CryptoKey;
let keys: KeyStore;
let keyFetches = 0;

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const b64json = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)));

async function rsaPair() {
  return crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
}

beforeAll(async () => {
  const pair = await rsaPair();
  signingKey = pair.privateKey;
  otherKey = (await rsaPair()).privateKey;
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  keys = new KeyStore(
    () => {
      keyFetches++;
      return Promise.resolve({ keys: [{ ...jwk, kid: "k1" }], maxAge: 3600 });
    },
    () => NOW,
  );
});

function validClaims(overrides: Record<string, unknown> = {}) {
  return {
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    sub: "user-123",
    iat: NOW - 10,
    exp: NOW + 3000,
    auth_time: NOW - 10,
    email: "Me@Example.com",
    email_verified: true,
    ...overrides,
  };
}

async function sign(
  claims: Record<string, unknown>,
  { kid = "k1", alg = "RS256", key = signingKey } = {},
): Promise<string> {
  const body = `${b64json({ alg, kid, typ: "JWT" })}.${b64json(claims)}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(body));
  return `${body}.${b64url(new Uint8Array(sig))}`;
}

describe("verifyFirebaseToken", () => {
  it("accepts a valid token and returns the user", async () => {
    const user = await verifyFirebaseToken(await sign(validClaims()), PROJECT, keys, NOW);
    expect(user).toEqual({ uid: "user-123", email: "Me@Example.com", emailVerified: true });
  });

  it("caches Google's keys", async () => {
    const before = keyFetches;
    await verifyFirebaseToken(await sign(validClaims()), PROJECT, keys, NOW);
    await verifyFirebaseToken(await sign(validClaims()), PROJECT, keys, NOW);
    expect(keyFetches).toBe(before);
  });

  it.each([
    ["another project", { aud: "someone-else" }],
    ["another issuer", { iss: "https://securetoken.google.com/someone-else" }],
    ["an expired token", { exp: NOW - 120 }],
    ["a token issued in the future", { iat: NOW + 600 }],
    ["a missing auth_time", { auth_time: undefined }],
    ["an empty subject", { sub: "" }],
  ])("rejects %s", async (_, overrides) => {
    const token = await sign(validClaims(overrides));
    await expect(verifyFirebaseToken(token, PROJECT, keys, NOW)).rejects.toThrow();
  });

  it("rejects a token signed with someone else's key", async () => {
    const token = await sign(validClaims(), { key: otherKey });
    await expect(verifyFirebaseToken(token, PROJECT, keys, NOW)).rejects.toThrow("bad signature");
  });

  it("rejects unknown key IDs, other algorithms and garbage", async () => {
    await expect(
      verifyFirebaseToken(await sign(validClaims(), { kid: "nope" }), PROJECT, keys, NOW),
    ).rejects.toThrow("unknown signing key");
    await expect(
      verifyFirebaseToken(await sign(validClaims(), { alg: "none" }), PROJECT, keys, NOW),
    ).rejects.toThrow("unexpected token header");
    await expect(verifyFirebaseToken("a.b", PROJECT, keys, NOW)).rejects.toThrow();
    await expect(verifyFirebaseToken("!!.??.**", PROJECT, keys, NOW)).rejects.toThrow();
  });

  it("rejects a tampered payload", async () => {
    const [h, , s] = (await sign(validClaims())).split(".");
    const forged = `${h}.${b64json(validClaims({ sub: "victim" }))}.${s}`;
    await expect(verifyFirebaseToken(forged, PROJECT, keys, NOW)).rejects.toThrow("bad signature");
  });
});

/** A fake Turso Platform API holding databases in a map. */
function fakeTurso() {
  const dbs = new Map<string, string>();
  const calls: string[] = [];
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url.pathname}`);
    const auth = new Headers(init?.headers).get("Authorization");
    const reply = (status: number, body: unknown) =>
      Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (auth !== "Bearer org-secret") return reply(401, { error: "unauthorized" });

    const m = /^\/v1\/organizations\/org1\/databases(?:\/([^/]+))?(\/auth\/tokens)?$/.exec(
      url.pathname,
    );
    if (!m) return reply(404, { error: "no route" });
    const [, name, tokens] = m;
    if (tokens && name) {
      if (!dbs.has(name)) return reply(404, { error: "not found" });
      return reply(200, {
        jwt: `jwt-for-${name}-${url.searchParams.get("expiration")}-${url.searchParams.get("authorization")}`,
      });
    }
    if (name && method === "GET") {
      const host = dbs.get(name);
      return host
        ? reply(200, { database: { Name: name, Hostname: host } })
        : reply(404, { error: `could not find database with name ${name}` });
    }
    if (!name && method === "POST") {
      const body = JSON.parse(init?.body as string) as { name: string; group: string };
      if (body.group !== "eu") return reply(400, { error: "group not found" });
      if (dbs.has(body.name)) return reply(409, { error: "exists" });
      const host = `${body.name}-org1.aws-eu-central-1.turso.io`;
      dbs.set(body.name, host);
      return reply(200, { database: { Name: body.name, Hostname: host, DbId: "x" } });
    }
    return reply(405, { error: "bad method" });
  };
  return { dbs, calls, fetch };
}

const env: Env = {
  FIREBASE_PROJECT_ID: PROJECT,
  FIREBASE_WEB_API_KEY: "web-key",
  TURSO_ORG: "org1",
  TURSO_GROUP: "eu",
  TURSO_API_TOKEN: "org-secret",
};

function sessionRequest(token?: string, origin?: string): Request {
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (origin) headers.set("Origin", origin);
  return new Request("https://broker.example/v1/session", { method: "POST", headers });
}

describe("POST /v1/session", () => {
  it("creates the account's database on first sign-in, then reuses it", async () => {
    const turso = fakeTurso();
    const deps = { keys, fetch: turso.fetch, now: () => NOW };
    const token = await sign(validClaims());
    const name = await databaseNameFor("user-123");

    const first = await handle(sessionRequest(token), env, deps);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      url: `libsql://${name}-org1.aws-eu-central-1.turso.io`,
      token: `jwt-for-${name}-7d-full-access`,
      expiresAt: NOW + 7 * 86400,
      created: true,
    });

    const second = await handle(sessionRequest(token), env, deps);
    expect(((await second.json()) as { created: boolean }).created).toBe(false);
    expect(turso.dbs.size).toBe(1);
  });

  it("gives different accounts different databases", async () => {
    expect(await databaseNameFor("a")).not.toBe(await databaseNameFor("b"));
    expect(await databaseNameFor("a")).toMatch(/^tf-[0-9a-f]{24}$/);
  });

  it("refuses missing or invalid tokens", async () => {
    const deps = { keys, fetch: fakeTurso().fetch, now: () => NOW };
    expect((await handle(sessionRequest(), env, deps)).status).toBe(401);
    const bad = await sign(validClaims({ aud: "other" }));
    const res = await handle(sessionRequest(bad), env, deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid_token" });
  });

  it("requires a verified email", async () => {
    const turso = fakeTurso();
    const token = await sign(validClaims({ email_verified: false }));
    const res = await handle(sessionRequest(token), env, {
      keys,
      fetch: turso.fetch,
      now: () => NOW,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "email_not_verified" });
    expect(turso.calls).toEqual([]);
  });

  it("honours the allow list, ignoring case and spaces", async () => {
    const turso = fakeTurso();
    const deps = { keys, fetch: turso.fetch, now: () => NOW };
    const token = await sign(validClaims());
    const allowed = await handle(
      sessionRequest(token),
      { ...env, ALLOWED_EMAILS: " other@x.com , me@example.com" },
      deps,
    );
    expect(allowed.status).toBe(200);
    const refused = await handle(
      sessionRequest(token),
      { ...env, ALLOWED_EMAILS: "other@x.com" },
      deps,
    );
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "account_not_allowed" });
  });

  it("reports Turso failures without leaking details", async () => {
    const token = await sign(validClaims());
    const res = await handle(
      sessionRequest(token),
      { ...env, TURSO_API_TOKEN: "wrong" },
      { keys, fetch: fakeTurso().fetch, now: () => NOW },
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "database_unavailable" });
  });

  it("answers CORS only for the app's own origins", async () => {
    const deps = { keys, fetch: fakeTurso().fetch, now: () => NOW };
    const preflight = new Request("https://broker.example/v1/session", {
      method: "OPTIONS",
      headers: { Origin: "http://tauri.localhost" },
    });
    const ok = await handle(preflight, env, deps);
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe("http://tauri.localhost");

    const evil = await handle(sessionRequest(undefined, "https://evil.example"), env, deps);
    expect(evil.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("serves /health and 404s anything else", async () => {
    const deps = { keys, now: () => NOW };
    expect((await handle(new Request("https://b/health"), env, deps)).status).toBe(200);
    expect((await handle(new Request("https://b/nope"), env, deps)).status).toBe(404);
    expect((await handle(new Request("https://b/v1/session"), env, deps)).status).toBe(405);
  });
});

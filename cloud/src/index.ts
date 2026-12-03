/**
 * TaskFlow cloud broker (a Cloudflare Worker).
 *
 * The app signs in with Firebase Authentication, then calls `POST /v1/session` with the Firebase
 * ID token. The broker checks the token, finds (or creates on first sign-in) that account's own
 * Turso database, and returns its URL plus a short-lived database token. The Turso organization
 * key never leaves this Worker, so devices only ever need an email and password.
 */

import { handleAuthAction } from "./auth-action";
import { AuthError, fetchGoogleKeys, KeyStore, verifyFirebaseToken } from "./firebase-token";
import { ensureDatabase, mintDatabaseToken, TursoError, type TursoConfig } from "./turso";

export interface Env {
  FIREBASE_PROJECT_ID: string;
  /** Firebase web API key (public), for the email-link page at /auth/action. */
  FIREBASE_WEB_API_KEY: string;
  TURSO_ORG: string;
  TURSO_GROUP: string;
  /** Secret: Turso Platform API token. */
  TURSO_API_TOKEN: string;
  /** Optional secret: comma-separated emails allowed to sign in. Unset = any verified account. */
  ALLOWED_EMAILS?: string;
}

/** How long a database token lasts; the app asks for a new one before it runs out. */
export const TOKEN_LIFETIME_DAYS = 7;

/** Web origins the TaskFlow app runs under (Tauri on Windows/Android, and the dev server). */
const APP_ORIGINS = new Set([
  "http://tauri.localhost",
  "https://tauri.localhost",
  "tauri://localhost",
  "http://localhost:1420",
]);

export interface Deps {
  keys: KeyStore;
  fetch?: typeof fetch;
  now?: () => number;
}

/** The database name for an account: stable, and reveals nothing about the account. */
export async function databaseNameFor(uid: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `tf-${hex.slice(0, 24)}`;
}

function isAllowed(email: string | null, allowList: string | undefined): boolean {
  const allowed = (allowList ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return true;
  return email !== null && allowed.includes(email.toLowerCase());
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin");
  if (!origin || !APP_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(request: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...corsHeaders(request),
    },
  });
}

export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  const { pathname } = new URL(request.url);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (pathname === "/health" && request.method === "GET") {
    return json(request, 200, { ok: true });
  }
  if (pathname === "/auth/action") {
    return handleAuthAction(request, env, deps.fetch ?? fetch);
  }
  if (pathname !== "/v1/session") return json(request, 404, { error: "not_found" });
  if (request.method !== "POST") return json(request, 405, { error: "method_not_allowed" });

  const token = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token) return json(request, 401, { error: "missing_token" });

  const now = deps.now ?? (() => Date.now() / 1000);
  let user;
  try {
    user = await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID, deps.keys, now());
  } catch (e) {
    if (e instanceof AuthError) return json(request, 401, { error: "invalid_token" });
    throw e;
  }
  if (!user.emailVerified) return json(request, 403, { error: "email_not_verified" });
  if (!isAllowed(user.email, env.ALLOWED_EMAILS)) {
    return json(request, 403, { error: "account_not_allowed" });
  }

  const turso: TursoConfig = {
    apiToken: env.TURSO_API_TOKEN,
    org: env.TURSO_ORG,
    group: env.TURSO_GROUP,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  };
  const name = await databaseNameFor(user.uid);
  try {
    const { hostname, created } = await ensureDatabase(turso, name);
    const dbToken = await mintDatabaseToken(turso, name, `${TOKEN_LIFETIME_DAYS}d`);
    return json(request, 200, {
      url: `libsql://${hostname}`,
      token: dbToken,
      expiresAt: Math.floor(now() + TOKEN_LIFETIME_DAYS * 86400),
      created,
    });
  } catch (e) {
    if (e instanceof TursoError) {
      console.error(e.message);
      return json(request, 502, { error: "database_unavailable" });
    }
    throw e;
  }
}

const keys = new KeyStore(fetchGoogleKeys);

export default {
  fetch: (request: Request, env: Env) => handle(request, env, { keys }),
};

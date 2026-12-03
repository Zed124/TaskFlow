/**
 * The few Turso Platform API calls the broker needs: find-or-create a database and mint a token
 * for it. https://docs.turso.tech/api-reference
 */

const API = "https://api.turso.tech";

export interface TursoConfig {
  /** Platform API token (a Worker secret). */
  apiToken: string;
  /** Organization slug, e.g. the part after the database name in its hostname. */
  org: string;
  /** Group new databases are created in (sets their location). */
  group: string;
  fetch?: typeof fetch;
}

export class TursoError extends Error {}

interface DatabaseBody {
  database?: { Hostname?: unknown };
}

async function call(
  cfg: TursoConfig,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const res = await (cfg.fetch ?? fetch)(`${API}/v1/organizations/${cfg.org}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.apiToken}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON error page; status is what matters.
  }
  return { status: res.status, json };
}

function hostnameOf(json: unknown): string {
  const hostname = (json as DatabaseBody | null)?.database?.Hostname;
  if (typeof hostname !== "string" || hostname.length === 0) {
    throw new TursoError("Turso response had no hostname");
  }
  return hostname;
}

/** Returns the database's hostname, creating the database first if it doesn't exist. */
export async function ensureDatabase(
  cfg: TursoConfig,
  name: string,
): Promise<{ hostname: string; created: boolean }> {
  const found = await call(cfg, "GET", `/databases/${name}`);
  if (found.status === 200) return { hostname: hostnameOf(found.json), created: false };
  if (found.status !== 404) throw new TursoError(`Turso lookup failed: HTTP ${found.status}`);

  const made = await call(cfg, "POST", "/databases", { name, group: cfg.group });
  if (made.status === 200) return { hostname: hostnameOf(made.json), created: true };
  if (made.status === 409) {
    // Created by a concurrent request in the meantime.
    const again = await call(cfg, "GET", `/databases/${name}`);
    if (again.status === 200) return { hostname: hostnameOf(again.json), created: false };
  }
  throw new TursoError(`Turso create failed: HTTP ${made.status}`);
}

/** A full-access token for one database, valid for `expiration` (Turso format, e.g. "7d"). */
export async function mintDatabaseToken(
  cfg: TursoConfig,
  name: string,
  expiration: string,
): Promise<string> {
  const query = `expiration=${encodeURIComponent(expiration)}&authorization=full-access`;
  const res = await call(cfg, "POST", `/databases/${name}/auth/tokens?${query}`);
  const jwt = (res.json as { jwt?: unknown } | null)?.jwt;
  if (res.status !== 200 || typeof jwt !== "string") {
    throw new TursoError(`Turso token failed: HTTP ${res.status}`);
  }
  return jwt;
}

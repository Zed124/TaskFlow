/**
 * The account's cloud database, reached over Turso's HTTP API (Hrana v2 "pipeline").
 *
 * The cloud copy is deliberately simple and schema-agnostic: one table of JSON row snapshots,
 * each stamped with when/where it last changed and a server `version` that grows with every push.
 * Devices pull `version > cursor`; conflicts resolve per row, last change wins.
 *
 *   tf_rows(tbl, row_id, data JSON | NULL = deleted, changed_at, device, version)
 *   tf_meta(key, value): 'version' (last push), 'schema' (highest app schema that pushed)
 *
 * Only plain SQL is used (no UPSERT, triggers or extensions), so any libSQL/Turso engine works.
 */

export class RemoteError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 for network failures. */
    readonly status: number,
  ) {
    super(message);
    this.name = "RemoteError";
  }
  get offline(): boolean {
    return this.status === 0;
  }
  get unauthorized(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

export interface RemoteRow {
  tbl: string;
  rowId: string;
  /** JSON object text, or null when the row was deleted. */
  data: string | null;
  changedAt: number;
  device: string;
  version: number;
}

export type PushRow = Omit<RemoteRow, "version">;

export interface RemoteMeta {
  version: number;
  schema: number;
  /** Rows that aren't deletions. */
  liveRows: number;
  /** Task rows that aren't deletions (includes tasks in the trash). */
  taskRows: number;
}

export interface Remote {
  ensureSchema(): Promise<void>;
  meta(): Promise<RemoteMeta>;
  /** Stores rows (each only if newer than the cloud's copy); returns the new version. */
  push(rows: readonly PushRow[], schemaVersion: number): Promise<number>;
  /** Rows changed after `after`, oldest first. */
  pull(after: number, limit: number): Promise<RemoteRow[]>;
}

// ---------------------------------------------------------------------------------------------
// Hrana wire format (https://github.com/tursodatabase/libsql/blob/main/docs/HRANA_3_SPEC.md)

type HValue =
  | { type: "null" }
  | { type: "integer"; value: string }
  | { type: "float"; value: number }
  | { type: "text"; value: string }
  | { type: "blob"; base64: string };

interface HStmt {
  sql: string;
  args?: HValue[];
  want_rows?: boolean;
}

type HCond =
  | { type: "ok"; step: number }
  | { type: "error"; step: number }
  | { type: "not"; cond: HCond }
  | { type: "and"; conds: HCond[] };

interface HStmtResult {
  cols: { name: string | null }[];
  rows: HValue[][];
  affected_row_count: number;
}

interface HError {
  message: string;
  code?: string | null;
}

export type HRequest =
  | { type: "execute"; stmt: HStmt }
  | { type: "batch"; batch: { steps: { condition?: HCond; stmt: HStmt }[] } }
  | { type: "close" };

export type HResult =
  { type: "ok"; response: { type: string; result?: unknown } } | { type: "error"; error: HError };

type Arg = string | number | null;

function toValue(arg: Arg): HValue {
  if (arg === null) return { type: "null" };
  if (typeof arg === "string") return { type: "text", value: arg };
  return Number.isInteger(arg)
    ? { type: "integer", value: String(arg) }
    : { type: "float", value: arg };
}

function fromValue(v: HValue): string | number | null {
  switch (v.type) {
    case "null":
      return null;
    case "integer":
      return Number(v.value);
    case "float":
      return v.value;
    case "text":
      return v.value;
    case "blob":
      return v.base64;
  }
}

function stmt(sql: string, args: Arg[] = []): HStmt {
  return { sql, args: args.map(toValue) };
}

function rowsOf(result: HStmtResult): Record<string, string | number | null>[] {
  const names = result.cols.map((c, i) => c.name ?? String(i));
  return result.rows.map((row) =>
    Object.fromEntries(row.map((v, i) => [names[i] ?? String(i), fromValue(v)])),
  );
}

/** Converts `libsql://host` (what the broker returns) to the HTTPS pipeline endpoint. */
export function pipelineUrl(databaseUrl: string): string {
  const host = databaseUrl.replace(/^(libsql|https?|wss?):\/\//, "").replace(/\/+$/, "");
  return `https://${host}/v2/pipeline`;
}

export interface HranaOptions {
  url: string;
  /** Returns the current database token (called per request, so it can be refreshed). */
  token: () => Promise<string>;
  fetch?: typeof fetch;
}

/** Runs requests in one pipeline call; throws RemoteError on transport or statement errors. */
async function pipeline(options: HranaOptions, requests: HRequest[]): Promise<HResult[]> {
  let res: Response;
  try {
    res = await (options.fetch ?? fetch)(pipelineUrl(options.url), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await options.token()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ baton: null, requests: [...requests, { type: "close" }] }),
    });
  } catch (error) {
    throw new RemoteError(error instanceof Error ? error.message : "Network error", 0);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new RemoteError(`Cloud database: HTTP ${res.status} ${text.slice(0, 200)}`, res.status);
  }
  const body = (await res.json()) as { results?: HResult[] };
  const results = body.results ?? [];
  for (const r of results) {
    if (r.type === "error") throw new RemoteError(`Cloud database: ${r.error.message}`, 500);
  }
  return results;
}

async function query(
  options: HranaOptions,
  sql: string,
  args: Arg[] = [],
): Promise<Record<string, string | number | null>[]> {
  const [first] = await pipeline(options, [{ type: "execute", stmt: stmt(sql, args) }]);
  const result =
    first?.type === "ok" ? (first.response.result as HStmtResult | undefined) : undefined;
  if (!result) throw new RemoteError("Cloud database: empty response", 500);
  return rowsOf(result);
}

/**
 * Runs statements as one transaction: each step only runs if the previous succeeded, and a
 * failure rolls everything back. Returns the result of the step at `want` (if given).
 */
async function transaction(
  options: HranaOptions,
  statements: HStmt[],
  want?: number,
): Promise<HStmtResult | undefined> {
  const steps: { condition?: HCond; stmt: HStmt }[] = [{ stmt: stmt("BEGIN") }];
  for (const s of statements) {
    steps.push({ condition: { type: "ok", step: steps.length - 1 }, stmt: s });
  }
  const commit = steps.length;
  steps.push({ condition: { type: "ok", step: commit - 1 }, stmt: stmt("COMMIT") });
  steps.push({
    condition: { type: "not", cond: { type: "ok", step: commit } },
    stmt: stmt("ROLLBACK"),
  });

  const [first] = await pipeline(options, [{ type: "batch", batch: { steps } }]);
  const result =
    first?.type === "ok"
      ? (first.response.result as {
          step_results: (HStmtResult | null)[];
          step_errors: (HError | null)[];
        })
      : undefined;
  if (!result) throw new RemoteError("Cloud database: empty batch response", 500);
  const error = result.step_errors.find((e) => e !== null);
  if (error || result.step_results[commit] === null) {
    throw new RemoteError(`Cloud database: ${error?.message ?? "transaction failed"}`, 500);
  }
  return want === undefined ? undefined : (result.step_results[want + 1] ?? undefined);
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS tf_rows (
     tbl         TEXT NOT NULL,
     row_id      TEXT NOT NULL,
     data        TEXT,
     changed_at  INTEGER NOT NULL,
     device      TEXT NOT NULL,
     version     INTEGER NOT NULL,
     PRIMARY KEY (tbl, row_id)
   )`,
  "CREATE INDEX IF NOT EXISTS ix_tf_rows_version ON tf_rows(version)",
  "CREATE TABLE IF NOT EXISTS tf_meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL)",
  "INSERT OR IGNORE INTO tf_meta (key, value) VALUES ('version', 0)",
  "INSERT OR IGNORE INTO tf_meta (key, value) VALUES ('schema', 0)",
];

export function hranaRemote(options: HranaOptions): Remote {
  return {
    async ensureSchema() {
      await transaction(
        options,
        SCHEMA.map((sql) => stmt(sql)),
      );
    },

    async meta() {
      const rows = await query(
        options,
        `SELECT
           (SELECT value FROM tf_meta WHERE key = 'version') AS version,
           (SELECT value FROM tf_meta WHERE key = 'schema') AS schema,
           (SELECT count(*) FROM tf_rows WHERE data IS NOT NULL) AS live,
           (SELECT count(*) FROM tf_rows WHERE tbl = 'tasks' AND data IS NOT NULL) AS tasks`,
      );
      const row = rows[0] ?? {};
      return {
        version: Number(row.version ?? 0),
        schema: Number(row.schema ?? 0),
        liveRows: Number(row.live ?? 0),
        taskRows: Number(row.tasks ?? 0),
      };
    },

    async push(rows, schemaVersion) {
      const version = "(SELECT value FROM tf_meta WHERE key = 'version')";
      const statements: HStmt[] = [
        stmt("UPDATE tf_meta SET value = value + 1 WHERE key = 'version'"),
        stmt("UPDATE tf_meta SET value = max(value, ?) WHERE key = 'schema'", [schemaVersion]),
      ];
      for (const r of rows) {
        statements.push(
          stmt(
            `INSERT OR IGNORE INTO tf_rows (tbl, row_id, data, changed_at, device, version)
             VALUES (?, ?, ?, ?, ?, ${version})`,
            [r.tbl, r.rowId, r.data, r.changedAt, r.device],
          ),
          // Newer change wins; equal times are settled by device id so every copy agrees, and
          // from the same device the later push wins (its clock may tick coarsely).
          stmt(
            `UPDATE tf_rows SET data = ?, changed_at = ?, device = ?, version = ${version}
             WHERE tbl = ? AND row_id = ?
               AND (changed_at < ? OR (changed_at = ? AND device <= ?))`,
            [r.data, r.changedAt, r.device, r.tbl, r.rowId, r.changedAt, r.changedAt, r.device],
          ),
        );
      }
      statements.push(stmt(`SELECT ${version} AS version`));
      const result = await transaction(options, statements, statements.length - 1);
      return Number(result ? rowsOf(result)[0]?.version : NaN);
    },

    async pull(after, limit) {
      const rows = await query(
        options,
        `SELECT tbl, row_id, data, changed_at, device, version FROM tf_rows
         WHERE version > ? ORDER BY version, tbl, row_id LIMIT ?`,
        [after, limit],
      );
      return rows.map((r) => ({
        tbl: String(r.tbl),
        rowId: String(r.row_id),
        data: r.data === null ? null : String(r.data),
        changedAt: Number(r.changed_at),
        device: String(r.device),
        version: Number(r.version),
      }));
    },
  };
}

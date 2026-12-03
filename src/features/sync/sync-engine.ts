/**
 * Two-way sync between this device's SQLite database and the account's cloud copy.
 *
 * - Local writes are recorded by triggers in `sync_outbox` (migration 0003).
 * - Pull: cloud rows newer than our cursor are applied, unless this device changed the same row
 *   later (last change wins, per row). Applying happens with `sync_state.applying = 1` so the
 *   triggers don't queue those rows again.
 * - Push: queued rows are sent as JSON snapshots (or deletions); the queue entry is removed only
 *   if the row hasn't changed again meanwhile.
 *
 * Rows that can't be applied yet (a uniqueness rule clashes with a local row, a foreign key
 * points at something not here yet) are parked in `sync_deferred` and retried every sync.
 */
import type { SqlExecutor, SqlValue } from "@/db/executor";
import { backfillSearchText } from "@/db/search-text";
import type { PushRow, Remote, RemoteRow } from "./remote";
import {
  DERIVED_COLUMNS,
  isSyncedTable,
  SYNCED_TABLES,
  tableRank,
  type SyncedTable,
} from "./tables";

/** Rows per push; one push = one cloud version. Must stay well below PULL_PAGE. */
export const PUSH_BATCH = 200;
/** Rows per pull request. */
export const PULL_PAGE = 1000;

export class UpdateRequiredError extends Error {
  constructor() {
    super("Another device uses a newer version of TaskFlow. Update this one to keep syncing.");
    this.name = "UpdateRequiredError";
  }
}

export interface SyncResult {
  pulled: number;
  pushed: number;
  /** Pulled rows still waiting to be applied. */
  deferred: number;
}

export interface SyncOptions {
  db: SqlExecutor;
  remote: Remote;
  /** Identifies the cloud database (its URL); a different one restarts the cursor. */
  remoteId: string;
  schemaVersion: number;
  now?: () => number;
}

interface SyncStateRow {
  device_id: string;
  remote: string | null;
  cursor: number;
  [key: string]: unknown;
}

export async function readSyncState(db: SqlExecutor): Promise<SyncStateRow> {
  const [row] = await db.select<SyncStateRow>(
    "SELECT device_id, remote, cursor FROM sync_state WHERE id = 1",
  );
  if (!row) throw new Error("sync_state is missing");
  return row;
}

/**
 * Whether a change stamped (aTime, aDevice) replaces one stamped (bTime, bDevice). Same rule as
 * the cloud: later time wins; equal times are settled by device id; and from the same device the
 * newer change wins (Windows' clock ticks only every ~15 ms, so one device's edits can tie).
 */
export function replaces(aTime: number, aDevice: string, bTime: number, bDevice: string): boolean {
  return aTime > bTime || (aTime === bTime && aDevice >= bDevice);
}

/** SQL for the next outbox sequence number. */
const NEXT_SEQ = "(SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox)";

/**
 * SQL for "now" in Unix ms, the same clock the change-tracking triggers use. Every outbox stamp
 * must come from it: mixing in JavaScript's (finer) clock could make a later edit look older.
 */
const SQL_NOW_MS = `max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
  (SELECT max_seen + 1 FROM sync_state WHERE id = 1))`;

const columnCache = new Map<string, string[]>();

async function columnsOf(db: SqlExecutor, table: SyncedTable): Promise<string[]> {
  let cols = columnCache.get(table);
  if (!cols) {
    const info = await db.select<{ name: string }>(
      `SELECT name FROM pragma_table_info('${table}')`,
    );
    cols = info.map((c) => c.name);
    columnCache.set(table, cols);
  }
  return cols;
}

/** The row as sent to the cloud: every column except derived ones. */
function serialize(row: Record<string, unknown>): string {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (!DERIVED_COLUMNS.has(key)) out[key] = value;
  }
  return JSON.stringify(out);
}

/** Writes one pulled row (insert/update/delete). Throws if a constraint rejects it. */
async function writeRow(
  tx: SqlExecutor,
  table: SyncedTable,
  rowId: string,
  data: Record<string, unknown> | null,
): Promise<void> {
  if (data === null) {
    await tx.execute(`DELETE FROM ${table} WHERE id = ?`, [rowId]);
    return;
  }
  const local = await columnsOf(tx, table);
  const cols = local.filter((c) => c !== "id" && !DERIVED_COLUMNS.has(c) && c in data);
  const values = cols.map((c) => {
    const v = data[c];
    return typeof v === "string" || typeof v === "number" || v === null ? v : JSON.stringify(v);
  });
  const updates = cols.map((c) => `${c} = excluded.${c}`);
  if (local.includes("search_text")) updates.push("search_text = ''");
  const all = ["id", ...cols];
  await tx.execute(
    `INSERT INTO ${table} (${all.join(", ")}) VALUES (${all.map(() => "?").join(", ")})
     ON CONFLICT (id) DO ${updates.length > 0 ? `UPDATE SET ${updates.join(", ")}` : "NOTHING"}`,
    [rowId, ...(values as SqlValue[])],
  );
}

/** A category whose name is taken locally is renamed "Name (2)" and the rename synced back. */
async function freeCategoryName(tx: SqlExecutor, id: string, name: string): Promise<string> {
  for (let n = 2; n < 100; n++) {
    const candidate = `${name} (${n})`;
    const taken = await tx.select(
      "SELECT 1 FROM categories WHERE name = ? COLLATE NOCASE AND deleted_at IS NULL AND id <> ?",
      [candidate, id],
    );
    if (taken.length === 0) return candidate;
  }
  return `${name} (${id.slice(-6)})`;
}

type ApplyOutcome = "applied" | "skipped" | "deferred";

async function applyOne(
  tx: SqlExecutor,
  row: Omit<RemoteRow, "version">,
  deviceId: string,
): Promise<ApplyOutcome> {
  if (!isSyncedTable(row.tbl)) return "skipped"; // from a newer app version; ignore
  const table = row.tbl;

  const [pending] = await tx.select<{ changed_at: number }>(
    "SELECT changed_at FROM sync_outbox WHERE tbl = ? AND row_id = ?",
    [table, row.rowId],
  );
  // Ties with our own device's stamp keep the local copy: it is the same change or a later one.
  if (pending && replaces(pending.changed_at, deviceId, row.changedAt, row.device)) {
    await tx.execute("DELETE FROM sync_deferred WHERE tbl = ? AND row_id = ?", [table, row.rowId]);
    return "skipped"; // this device changed it later; our version will be pushed
  }

  let data: Record<string, unknown> | null = null;
  if (row.data !== null) {
    try {
      data = JSON.parse(row.data) as Record<string, unknown>;
    } catch {
      return "skipped";
    }
  }

  await tx.executeBatch("SAVEPOINT sync_row");
  let renamed = false;
  try {
    try {
      await writeRow(tx, table, row.rowId, data);
    } catch (error) {
      const name = data?.name;
      const clash =
        table === "categories" &&
        typeof name === "string" &&
        data?.deleted_at == null &&
        /unique/i.test(error instanceof Error ? error.message : "");
      if (!clash || !data) throw error;
      await tx.executeBatch("ROLLBACK TO sync_row");
      data = { ...data, name: await freeCategoryName(tx, row.rowId, name) };
      await writeRow(tx, table, row.rowId, data);
      renamed = true;
    }
    await tx.executeBatch("RELEASE sync_row");
  } catch {
    await tx.executeBatch("ROLLBACK TO sync_row");
    await tx.executeBatch("RELEASE sync_row");
    await tx.execute(
      `INSERT OR REPLACE INTO sync_deferred (tbl, row_id, data, changed_at, device)
       VALUES (?, ?, ?, ?, ?)`,
      [table, row.rowId, row.data, row.changedAt, row.device],
    );
    return "deferred";
  }

  await tx.execute("DELETE FROM sync_deferred WHERE tbl = ? AND row_id = ?", [table, row.rowId]);
  if (renamed) {
    await tx.execute(
      `INSERT OR REPLACE INTO sync_outbox (tbl, row_id, changed_at, seq)
       VALUES (?, ?, max(${SQL_NOW_MS}, ? + 1), ${NEXT_SEQ})`,
      [table, row.rowId, row.changedAt],
    );
  } else {
    await tx.execute("DELETE FROM sync_outbox WHERE tbl = ? AND row_id = ?", [table, row.rowId]);
  }
  return "applied";
}

/** Retries parked rows until no more of them can be applied. Returns how many remain. */
async function retryDeferred(tx: SqlExecutor, deviceId: string): Promise<number> {
  for (;;) {
    const parked = await tx.select<{
      tbl: string;
      row_id: string;
      data: string | null;
      changed_at: number;
      device: string;
    }>("SELECT tbl, row_id, data, changed_at, device FROM sync_deferred");
    parked.sort((a, b) => rank(a.tbl) - rank(b.tbl));
    let progress = false;
    for (const p of parked) {
      const outcome = await applyOne(
        tx,
        { tbl: p.tbl, rowId: p.row_id, data: p.data, changedAt: p.changed_at, device: p.device },
        deviceId,
      );
      if (outcome !== "deferred") progress = true;
      if (outcome === "skipped") {
        await tx.execute("DELETE FROM sync_deferred WHERE tbl = ? AND row_id = ?", [
          p.tbl,
          p.row_id,
        ]);
      }
    }
    if (!progress || parked.length === 0) {
      const [left] = await tx.select<{ n: number }>("SELECT count(*) AS n FROM sync_deferred");
      return left?.n ?? 0;
    }
  }
}

function rank(table: string): number {
  return isSyncedTable(table) ? tableRank(table) : SYNCED_TABLES.length;
}

/**
 * Rows whose parent is missing (deleted on another device while this one still referenced it)
 * get the same treatment SQLite would have given them: SET NULL or delete.
 */
async function repairOrphans(tx: SqlExecutor): Promise<void> {
  for (let pass = 0; pass < 10; pass++) {
    const violations = await tx.select<{ table: string; rowid: number; fkid: number }>(
      "PRAGMA foreign_key_check",
    );
    const relevant = violations.filter(
      (v) => isSyncedTable(v.table) || v.table === "notification_log",
    );
    if (relevant.length === 0) return;
    for (const v of relevant) {
      const [fk] = await tx.select<{ from: string; on_delete: string }>(
        `SELECT "from", on_delete FROM pragma_foreign_key_list('${v.table}') WHERE id = ?`,
        [v.fkid],
      );
      if (fk?.on_delete.toUpperCase() === "SET NULL") {
        await tx.execute(`UPDATE ${v.table} SET ${fk.from} = NULL WHERE rowid = ?`, [v.rowid]);
      } else {
        await tx.execute(`DELETE FROM ${v.table} WHERE rowid = ?`, [v.rowid]);
      }
    }
  }
}

/** Applies a page of pulled rows atomically and moves the cursor to `cursor`. */
async function applyPage(
  db: SqlExecutor,
  rows: readonly RemoteRow[],
  cursor: number,
  deviceId: string,
): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.execute("UPDATE sync_state SET applying = 1 WHERE id = 1");
    await tx.executeBatch("PRAGMA defer_foreign_keys = ON");
    const ordered = [...rows].sort((a, b) => a.version - b.version || rank(a.tbl) - rank(b.tbl));
    for (const row of ordered) await applyOne(tx, row, deviceId);
    const deferred = await retryDeferred(tx, deviceId);
    await repairOrphans(tx);
    await backfillSearchText(tx);
    const seen = rows.reduce((m, r) => Math.max(m, r.changedAt), 0);
    await tx.execute(
      "UPDATE sync_state SET applying = 0, cursor = ?, max_seen = max(max_seen, ?) WHERE id = 1",
      [cursor, seen],
    );
    return deferred;
  });
}

async function pullAll(
  db: SqlExecutor,
  remote: Remote,
  deviceId: string,
): Promise<{ pulled: number; deferred: number }> {
  let pulled = 0;
  let deferred =
    (await db.select<{ n: number }>("SELECT count(*) AS n FROM sync_deferred"))[0]?.n ?? 0;
  for (;;) {
    const { cursor } = await readSyncState(db);
    const rows = await remote.pull(cursor, PULL_PAGE);
    if (rows.length === 0) break;
    const full = rows.length === PULL_PAGE;
    // A full page may cut a version in half; keep that version for the next page.
    const last = rows.at(-1)?.version ?? cursor;
    const page = full ? rows.filter((r) => r.version < last) : rows;
    const take = page.length > 0 ? page : rows; // one version bigger than a page (never pushed by us)
    const next = take.at(-1)?.version ?? cursor;
    deferred = await applyPage(db, take, next, deviceId);
    pulled += take.length;
    if (!full) break;
  }
  if (pulled === 0 && deferred > 0) {
    // Nothing new arrived, but local changes may have cleared what blocked the parked rows.
    const { cursor } = await readSyncState(db);
    deferred = await applyPage(db, [], cursor, deviceId);
  }
  return { pulled, deferred };
}

async function pushAll(
  db: SqlExecutor,
  remote: Remote,
  deviceId: string,
  schemaVersion: number,
): Promise<number> {
  let pushed = 0;
  for (;;) {
    const queued = await db.select<{
      tbl: string;
      row_id: string;
      changed_at: number;
      seq: number;
    }>("SELECT tbl, row_id, changed_at, seq FROM sync_outbox ORDER BY seq LIMIT ?", [PUSH_BATCH]);
    if (queued.length === 0) break;

    const rows: PushRow[] = [];
    const byTable = new Map<SyncedTable, string[]>();
    for (const q of queued) {
      if (!isSyncedTable(q.tbl)) continue;
      byTable.set(q.tbl, [...(byTable.get(q.tbl) ?? []), q.row_id]);
    }
    const current = new Map<string, string>();
    for (const [table, ids] of byTable) {
      const found = await db.select<Record<string, unknown> & { id: string }>(
        `SELECT * FROM ${table} WHERE id IN (${ids.map(() => "?").join(", ")})`,
        ids,
      );
      for (const r of found) current.set(`${table}\u0000${r.id}`, serialize(r));
    }
    for (const q of queued) {
      if (!isSyncedTable(q.tbl)) continue;
      rows.push({
        tbl: q.tbl,
        rowId: q.row_id,
        data: current.get(`${q.tbl}\u0000${q.row_id}`) ?? null,
        changedAt: q.changed_at,
        device: deviceId,
      });
    }

    const { cursor } = await readSyncState(db);
    const version = rows.length > 0 ? await remote.push(rows, schemaVersion) : NaN;
    await db.transaction(async (tx) => {
      for (const q of queued) {
        // Only if the row hasn't changed again while we were pushing.
        await tx.execute("DELETE FROM sync_outbox WHERE tbl = ? AND row_id = ? AND seq = ?", [
          q.tbl,
          q.row_id,
          q.seq,
        ]);
      }
      // Nobody else pushed in between: our own rows needn't be pulled back.
      if (version === cursor + 1) {
        await tx.execute("UPDATE sync_state SET cursor = ? WHERE id = 1", [version]);
      }
    });
    pushed += rows.length;
  }
  return pushed;
}

/** One full sync round: pull, then push. */
export async function syncOnce(options: SyncOptions): Promise<SyncResult> {
  const { db, remote, remoteId, schemaVersion } = options;
  const now = options.now ?? Date.now;

  await remote.ensureSchema();
  const meta = await remote.meta();
  if (meta.schema > schemaVersion) throw new UpdateRequiredError();

  const state = await readSyncState(db);
  if (state.remote !== remoteId) {
    // A cloud database this device hasn't synced with: start from the beginning and offer
    // everything here to it (callers normally decide merge/replace first; see connectAccount).
    await db.transaction(async (tx) => {
      await tx.execute("UPDATE sync_state SET remote = ?, cursor = 0 WHERE id = 1", [remoteId]);
      await tx.execute("DELETE FROM sync_deferred");
      await enqueueAll(tx);
    });
  }

  const { pulled, deferred } = await pullAll(db, remote, state.device_id);
  const pushed = await pushAll(db, remote, state.device_id, schemaVersion);
  await db.execute("UPDATE sync_state SET last_synced_at = ? WHERE id = 1", [
    new Date(now()).toISOString(),
  ]);
  return { pulled, pushed, deferred };
}

// ---------------------------------------------------------------------------------------------
// Helpers for signing in and out

/** Queues every synced row on this device (first upload / merge into an account). */
export async function enqueueAll(db: SqlExecutor): Promise<void> {
  for (const table of SYNCED_TABLES) {
    await db.execute(
      `INSERT OR REPLACE INTO sync_outbox (tbl, row_id, changed_at, seq)
       SELECT '${table}', id, ${SQL_NOW_MS}, ${NEXT_SEQ} + row_number() OVER () FROM ${table}`,
    );
  }
}

/** How much the user has created on this device (tasks, projects, categories). */
export async function localContentCount(db: SqlExecutor): Promise<number> {
  const [row] = await db.select<{ n: number }>(
    `SELECT (SELECT count(*) FROM tasks WHERE deleted_at IS NULL)
          + (SELECT count(*) FROM projects WHERE deleted_at IS NULL)
          + (SELECT count(*) FROM categories WHERE deleted_at IS NULL) AS n`,
  );
  return row?.n ?? 0;
}

/**
 * Removes every synced row from this device without queuing deletions (they must not reach the
 * cloud), and forgets the sync position. Settings are kept. Gives the device a new id.
 */
export async function clearSyncedData(db: SqlExecutor): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute("UPDATE sync_state SET applying = 1 WHERE id = 1");
    await tx.execute("DELETE FROM notification_log");
    for (const table of [...SYNCED_TABLES].reverse()) await tx.execute(`DELETE FROM ${table}`);
    await tx.execute("DELETE FROM sync_outbox");
    await tx.execute("DELETE FROM sync_deferred");
    await tx.execute(
      `UPDATE sync_state SET applying = 0, remote = NULL, cursor = 0, last_synced_at = NULL,
         device_id = lower(hex(randomblob(8))) WHERE id = 1`,
    );
  });
}

/** Marks this device as linked to `remoteId` from the start, without queuing anything. */
export async function linkRemote(db: SqlExecutor, remoteId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute("UPDATE sync_state SET remote = ?, cursor = 0 WHERE id = 1", [remoteId]);
    await tx.execute("DELETE FROM sync_deferred");
  });
}

export async function pendingChanges(db: SqlExecutor): Promise<number> {
  const [row] = await db.select<{ n: number }>("SELECT count(*) AS n FROM sync_outbox");
  return row?.n ?? 0;
}

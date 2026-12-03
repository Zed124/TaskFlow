/**
 * Tables that sync to the cloud, parents before children. Each has a TEXT `id` primary key and
 * change-tracking triggers (migration 0003). Settings, backup history and the notification log
 * stay on each device.
 */
export const SYNCED_TABLES = [
  "projects",
  "categories",
  "tasks",
  "completion_events",
  "status_intervals",
  "work_sessions",
  "work_segments",
  "activity_events",
] as const;

export type SyncedTable = (typeof SYNCED_TABLES)[number];

export function isSyncedTable(name: string): name is SyncedTable {
  return (SYNCED_TABLES as readonly string[]).includes(name);
}

/** Columns computed locally (never sent; recomputed after applying a pulled row). */
export const DERIVED_COLUMNS: ReadonlySet<string> = new Set(["search_text"]);

/** Order for applying pulled rows: parents first, so most foreign keys already resolve. */
export function tableRank(table: SyncedTable): number {
  return SYNCED_TABLES.indexOf(table);
}

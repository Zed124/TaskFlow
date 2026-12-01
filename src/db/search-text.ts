import { foldForSearch } from "@/domain/search-text";
import type { SqlExecutor } from "./executor";

/** Which columns feed each table's `search_text`, and which rows are searchable at all. */
const SOURCES = {
  tasks: { columns: ["title", "description", "notes"], rows: "1 = 1" },
  projects: { columns: ["name", "description"], rows: "1 = 1" },
  categories: { columns: ["name"], rows: "1 = 1" },
  activity_events: { columns: ["body"], rows: "event_type = 'note'" },
} as const;

export type SearchableTable = keyof typeof SOURCES;

/** Recomputes one row's search_text from its current columns (call after updating them). */
export async function refreshSearchText(
  db: SqlExecutor,
  table: SearchableTable,
  id: string,
): Promise<void> {
  const { columns } = SOURCES[table];
  const rows = await db.select<Record<string, string | null>>(
    `SELECT ${columns.join(", ")} FROM ${table} WHERE id = ?`,
    [id],
  );
  const row = rows[0];
  if (!row) return;
  await db.execute(`UPDATE ${table} SET search_text = ? WHERE id = ?`, [
    foldForSearch(...columns.map((c) => row[c])),
    id,
  ]);
}

/**
 * Fills search_text where it is missing: after the migration that introduced it, and after a
 * backup restore (backups don't carry derived columns). Cheap when there is nothing to do.
 */
export async function backfillSearchText(db: SqlExecutor): Promise<number> {
  let filled = 0;
  for (const [table, { columns, rows }] of Object.entries(SOURCES) as [
    SearchableTable,
    (typeof SOURCES)[SearchableTable],
  ][]) {
    const pending = await db.select<Record<string, string | null> & { id: string }>(
      `SELECT id, ${columns.join(", ")} FROM ${table} WHERE search_text = '' AND ${rows}`,
    );
    for (const row of pending) {
      const text = foldForSearch(...columns.map((c) => row[c]));
      if (!text) continue;
      await db.execute(`UPDATE ${table} SET search_text = ? WHERE id = ?`, [text, row.id]);
      filled++;
    }
  }
  return filled;
}

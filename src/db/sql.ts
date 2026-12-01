import type { SqlExecutor, SqlValue } from "./executor";

/**
 * `UPDATE <table> SET a = ?, b = ? WHERE id = ?` for a whitelisted set of columns.
 * Column names come from code (never from user input); values are always bound.
 */
export async function updateById(
  db: SqlExecutor,
  table: "tasks" | "projects" | "categories",
  id: string,
  columns: Readonly<Record<string, SqlValue>>,
): Promise<number> {
  const names = Object.keys(columns);
  if (names.length === 0) return 0;
  for (const name of names) {
    if (!/^[a-z_]+$/.test(name)) throw new Error(`Invalid column name: ${name}`);
  }
  const sets = names.map((n) => `${n} = ?`).join(", ");
  const result = await db.execute(`UPDATE ${table} SET ${sets} WHERE id = ?`, [
    ...names.map((n) => columns[n] ?? null),
    id,
  ]);
  return result.changes;
}

/** `?, ?, ?` for an IN list. */
export function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

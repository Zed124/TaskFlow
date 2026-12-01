import type { TaskStatus } from "@/domain/task";
import type { SqlExecutor } from "../executor";
import { highlight, relevance, searchClause, searchTokens, snippet } from "@/domain/search-text";

/** Markers wrapped around matched text in snippets (private-use characters never typed by users). */
export const HIT_START = "\u{E000}";
export const HIT_END = "\u{E001}";

export type SearchHit =
  | {
      kind: "task";
      id: string;
      title: string;
      snippet: string;
      status: TaskStatus;
      archived: boolean;
      parentTitle: string | null;
    }
  | { kind: "project"; id: string; title: string; snippet: string; archived: boolean }
  | { kind: "category"; id: string; title: string }
  | { kind: "note"; id: string; taskId: string; taskTitle: string; snippet: string };

type HitRow = {
  kind: "task" | "project" | "category" | "note";
  id: string;
  task_id: string | null;
  title: string;
  body: string;
  status: TaskStatus | null;
  archived_at: string | null;
  parent_title: string | null;
};

/** Rows read before ranking; far more than anyone scrolls through in the palette. */
const CANDIDATES = 500;

export function createSearchRepository(db: SqlExecutor) {
  return {
    /**
     * Ranked global search across tasks, projects, categories and timeline notes. Every word of
     * the query must start a word in the item (accents and case ignored). Ranked in TypeScript:
     * title matches outrank body matches (see `relevance`).
     */
    async search(text: string, limit = 30): Promise<SearchHit[]> {
      const tokens = searchTokens(text);
      if (tokens.length === 0) return [];
      const t = searchClause("t.search_text", tokens);
      const p = searchClause("p.search_text", tokens);
      const c = searchClause("c.search_text", tokens);
      const n = searchClause("n.search_text", tokens);
      const rows = await db.select<HitRow>(
        `SELECT 'task' AS kind, t.id, t.id AS task_id, t.title,
                t.description || char(10) || t.notes AS body,
                t.status, t.archived_at, pt.title AS parent_title
           FROM tasks t LEFT JOIN tasks pt ON pt.id = t.parent_id
          WHERE t.deleted_at IS NULL AND ${t.sql}
         UNION ALL
         SELECT 'project', p.id, NULL, p.name, p.description, NULL, p.archived_at, NULL
           FROM projects p
          WHERE p.deleted_at IS NULL AND ${p.sql}
         UNION ALL
         SELECT 'category', c.id, NULL, c.name, '', NULL, NULL, NULL
           FROM categories c
          WHERE c.deleted_at IS NULL AND ${c.sql}
         UNION ALL
         -- Notes on deleted tasks stay in history but are not search results.
         SELECT 'note', n.id, n.task_id, nt.title, n.body, NULL, NULL, NULL
           FROM activity_events n JOIN tasks nt ON nt.id = n.task_id AND nt.deleted_at IS NULL
          WHERE n.event_type = 'note' AND ${n.sql}
         LIMIT ?`,
        [...t.params, ...p.params, ...c.params, ...n.params, CANDIDATES],
      );

      const ranked = rows
        .map((r) => ({
          r,
          // For notes the task title is only context; the note text counts as body.
          score: relevance(r.kind === "note" ? "" : r.title, r.body, tokens),
        }))
        .sort(
          (a, b) =>
            b.score - a.score ||
            // Equal relevance: active before archived, then shorter (more specific) titles.
            Number(a.r.archived_at !== null) - Number(b.r.archived_at !== null) ||
            a.r.title.length - b.r.title.length,
        )
        .slice(0, limit);

      const mark = (value: string) => highlight(value, tokens, HIT_START, HIT_END);
      const cut = (value: string) => snippet(value, tokens, HIT_START, HIT_END);
      return ranked.map(({ r }): SearchHit => {
        switch (r.kind) {
          case "task":
            return {
              kind: "task",
              id: r.id,
              title: mark(r.title),
              snippet: cut(r.body),
              status: r.status ?? "todo",
              archived: r.archived_at !== null,
              parentTitle: r.parent_title,
            };
          case "project":
            return {
              kind: "project",
              id: r.id,
              title: mark(r.title),
              snippet: cut(r.body),
              archived: r.archived_at !== null,
            };
          case "category":
            return { kind: "category", id: r.id, title: mark(r.title) };
          case "note":
            return {
              kind: "note",
              id: r.id,
              taskId: r.task_id ?? "",
              taskTitle: r.title,
              snippet: cut(r.body),
            };
        }
      });
    },
  };
}

export type SearchRepository = ReturnType<typeof createSearchRepository>;

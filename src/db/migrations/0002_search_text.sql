-- Replace the FTS5 search index with a folded search_text column on each searchable table.
-- FTS5 isn't available on every SQLite-compatible engine (Turso has none), and the triggers that
-- kept it in sync are an optional feature there too. search_text is written by the repositories
-- (lowercase, accents removed, words padded with spaces; see src/domain/search-text.ts), and
-- searched with LIKE '% word%'. Existing rows are filled in by the app right after migrating.

DROP TRIGGER trg_tasks_search_ai;
DROP TRIGGER trg_tasks_search_au;
DROP TRIGGER trg_tasks_search_ad;
DROP TRIGGER trg_projects_search_ai;
DROP TRIGGER trg_projects_search_au;
DROP TRIGGER trg_projects_search_ad;
DROP TRIGGER trg_categories_search_ai;
DROP TRIGGER trg_categories_search_au;
DROP TRIGGER trg_categories_search_ad;
DROP TRIGGER trg_notes_search_ai;
DROP TRIGGER trg_notes_search_au;
DROP TRIGGER trg_notes_search_ad;
DROP TABLE search_index;

ALTER TABLE tasks ADD COLUMN search_text TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN search_text TEXT NOT NULL DEFAULT '';
ALTER TABLE categories ADD COLUMN search_text TEXT NOT NULL DEFAULT '';
ALTER TABLE activity_events ADD COLUMN search_text TEXT NOT NULL DEFAULT '';

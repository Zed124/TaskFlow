-- Cloud sync: change tracking.
-- Every insert, update and delete on a synced table records (table, row id, time) in sync_outbox;
-- the sync engine (src/features/sync) pushes those rows to the account's cloud database and pulls
-- other devices' changes. While it applies pulled changes it sets sync_state.applying = 1 so they
-- aren't queued again. Triggers are fine here: the local database is always SQLite (rusqlite);
-- the cloud side only stores JSON copies of rows (see src/features/sync/remote.ts).
-- Change stamps never go below max_seen + 1, so an edit made after seeing another device's change
-- wins over it even if that device's clock runs ahead.
-- The triggers use UPSERT, not INSERT OR REPLACE: inside a foreign-key action (e.g. ON DELETE
-- SET NULL) SQLite applies the outer statement's ABORT policy, so OR REPLACE would fail.
-- The synced tables are listed in src/features/sync/tables.ts; keep the two in step.

CREATE TABLE sync_state (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  applying        INTEGER NOT NULL DEFAULT 0 CHECK (applying IN (0, 1)),
  device_id       TEXT NOT NULL DEFAULT (lower(hex(randomblob(8)))),
  remote          TEXT,                       -- cloud database the cursor belongs to
  cursor          INTEGER NOT NULL DEFAULT 0, -- last cloud version pulled
  max_seen        INTEGER NOT NULL DEFAULT 0, -- latest change stamp pulled from any device
  last_synced_at  TEXT,
  -- How this device is used: not chosen yet, guest (local only) or signed in to an account.
  -- Kept here rather than in settings because backups restore settings.
  account_mode    TEXT NOT NULL DEFAULT 'unset' CHECK (account_mode IN ('unset', 'guest', 'cloud')),
  account_email   TEXT
);
INSERT INTO sync_state (id) VALUES (1);

CREATE TABLE sync_outbox (
  tbl         TEXT NOT NULL,
  row_id      TEXT NOT NULL,
  changed_at  INTEGER NOT NULL, -- Unix ms of the latest local change (the clock may be coarse)
  seq         INTEGER NOT NULL, -- grows with every change, so a push can tell if the row changed again
  PRIMARY KEY (tbl, row_id)
) WITHOUT ROWID;
CREATE INDEX ix_sync_outbox_seq ON sync_outbox(seq);

-- Pulled rows that couldn't be applied yet (e.g. a uniqueness rule clashed with a local row);
-- retried on every sync.
CREATE TABLE sync_deferred (
  tbl         TEXT NOT NULL,
  row_id      TEXT NOT NULL,
  data        TEXT,              -- JSON row, NULL = deleted
  changed_at  INTEGER NOT NULL,
  device      TEXT NOT NULL,
  PRIMARY KEY (tbl, row_id)
) WITHOUT ROWID;

CREATE TRIGGER trg_sync_projects_ai AFTER INSERT ON projects
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('projects', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_projects_au AFTER UPDATE ON projects
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('projects', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_projects_ad AFTER DELETE ON projects
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('projects', OLD.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_categories_ai AFTER INSERT ON categories
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('categories', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_categories_au AFTER UPDATE ON categories
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('categories', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_categories_ad AFTER DELETE ON categories
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('categories', OLD.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_tasks_ai AFTER INSERT ON tasks
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('tasks', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_tasks_au AFTER UPDATE ON tasks
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('tasks', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_tasks_ad AFTER DELETE ON tasks
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('tasks', OLD.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_completion_events_ai AFTER INSERT ON completion_events
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('completion_events', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_completion_events_au AFTER UPDATE ON completion_events
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('completion_events', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_completion_events_ad AFTER DELETE ON completion_events
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('completion_events', OLD.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_status_intervals_ai AFTER INSERT ON status_intervals
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('status_intervals', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_status_intervals_au AFTER UPDATE ON status_intervals
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('status_intervals', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_status_intervals_ad AFTER DELETE ON status_intervals
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('status_intervals', OLD.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_work_sessions_ai AFTER INSERT ON work_sessions
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('work_sessions', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_work_sessions_au AFTER UPDATE ON work_sessions
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('work_sessions', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_work_sessions_ad AFTER DELETE ON work_sessions
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('work_sessions', OLD.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_work_segments_ai AFTER INSERT ON work_segments
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('work_segments', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_work_segments_au AFTER UPDATE ON work_segments
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('work_segments', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_work_segments_ad AFTER DELETE ON work_segments
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('work_segments', OLD.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_activity_events_ai AFTER INSERT ON activity_events
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('activity_events', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_activity_events_au AFTER UPDATE ON activity_events
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('activity_events', NEW.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

CREATE TRIGGER trg_sync_activity_events_ad AFTER DELETE ON activity_events
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0
BEGIN
  INSERT INTO sync_outbox (tbl, row_id, changed_at, seq)
  VALUES ('activity_events', OLD.id, max(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
          (SELECT max_seen + 1 FROM sync_state WHERE id = 1)), (SELECT coalesce(max(seq), 0) + 1 FROM sync_outbox))
  ON CONFLICT (tbl, row_id) DO UPDATE SET changed_at = excluded.changed_at, seq = excluded.seq;
END;

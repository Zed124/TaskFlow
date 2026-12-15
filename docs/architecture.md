# TaskFlow — Architecture

Status: **Proposed (Phase 1)**. Changes to this document that alter layering or persistence need the owner's sign-off.

## 1. Overview

TaskFlow is a local-first desktop app for Windows and macOS. A Tauri 2 shell hosts a React + TypeScript UI in WebView2 (WKWebView on macOS). All business logic runs in TypeScript. Rust is kept to a thin layer for native work: the SQLite connection, the tray, window lifecycle, autostart, notifications, and the file system.

```
┌──────────────────────────── WebView2 (TypeScript) ────────────────────────────┐
│  UI (pages, components)  ──►  hooks (TanStack Query)  ──►  feature services   │
│                                                             │        │        │
│                                     domain (pure rules) ◄───┘        ▼        │
│                                                              repositories     │
│                                                                    │          │
│                                                        SqlExecutor interface  │
└────────────────────────────────────────────────────────────────────┼──────────┘
                                         Tauri IPC (invoke)          │
┌──────────────────────────── Rust (src-tauri) ──────────────────────▼──────────┐
│  db bridge (rusqlite, 1 connection, WAL)   tray   window lifecycle            │
│  plugins: notification · autostart · dialog · fs · single-instance · window-state │
└───────────────────────────────────────────────────────────────────────────────┘
```

## 2. Layers and rules

| Layer        | Folder                                                   | Responsibility                                                                               | May depend on        |
| ------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------- |
| UI           | `src/app`, `src/components`, `src/features/*/components` | Rendering, user interaction, local UI state                                                  | hooks, domain types  |
| Hooks        | `src/features/*/hooks`                                   | TanStack Query queries/mutations, cache invalidation                                         | services             |
| Services     | `src/features/*/service.ts`                              | Use cases ("complete task", "move to project"): validation, transactions, activity recording | repositories, domain |
| Domain       | `src/domain`                                             | Pure types, Zod schemas, rules (status transitions, duration math). No I/O.                  | nothing              |
| Repositories | `src/db/repositories`                                    | SQL for one aggregate. No business rules.                                                    | `SqlExecutor`        |
| DB core      | `src/db`                                                 | `SqlExecutor` interface, adapters, migrator, migrations                                      | —                    |
| Platform     | `src/platform`                                           | Typed wrappers over Tauri APIs (tray, notifications, autostart, dialogs, fs). Mockable.      | Tauri JS APIs        |

Hard rules:

- UI never writes SQL or calls repositories directly. Every write goes through a service.
- Every multi-statement write runs in **one transaction**, and that includes the activity events it produces. History is written atomically with the change it describes.
- Domain code is pure, so it can be unit-tested without a database.

## 3. Database access: a deliberate deviation

**Recommendation: a small custom Rust bridge over `rusqlite` (bundled SQLite), not `tauri-plugin-sql`.**

The reasons:

1. **Transactions.** `tauri-plugin-sql` runs on an sqlx connection _pool_. When `BEGIN`, the writes, and `COMMIT` go out as separate IPC calls, they can land on different connections, so multi-step transactions from JS are unreliable. Atomic history recording is central to this app, so this matters.
2. **Testability.** Business logic lives in TypeScript and has to be tested against real SQLite. The services talk to an interface, so the same logic and the same migration files run under Vitest on Node's built-in `node:sqlite`, and in the app on rusqlite.
3. **Bundled SQLite.** No dependency on the system SQLite. (Search used FTS5 until 1.1; it now uses plain SQL that any SQLite-compatible engine runs, see §9.)

```ts
// src/db/executor.ts (shape, not final code)
interface SqlExecutor {
  execute(sql: string, params?: SqlValue[]): Promise<{ changes: number }>;
  select<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}
```

- **App adapter:** Tauri commands `db_execute`, `db_select`, `db_begin`, `db_commit`, `db_rollback` run against a single `Mutex<Connection>`. On the TS side, an async mutex serializes transactions, so only one runs at a time. A single-user desktop app needs no more concurrency than that.
- **Test adapter:** wraps `node:sqlite` `DatabaseSync`.
- **Connection pragmas:** `foreign_keys=ON`, `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`.
- **DB location:** `%APPDATA%\com.taskflow.app\taskflow.db`, resolved by Tauri's `app_data_dir`.

The cost is roughly 150 lines of Rust that we own. For you, `rusqlite` will feel much like ADO.NET with `SqliteConnection`, and `SqlExecutor` like a minimal Dapper.

## 4. Migrations

- These are plain `.sql` files in `src/db/migrations/NNNN_name.sql`. Vite bundles them with `import.meta.glob('./migrations/*.sql', { query: '?raw' })`.
- A TS migrator records applied versions in `schema_migrations` and applies each pending file in its own transaction at startup, before any UI query runs.
- Migrations are **forward-only** and must never be edited after they are committed. A fix is always a new migration.
- Each migration is tested by migrating an empty DB to head, and by migrating a fixture DB from the previous version.
- Before it applies migrations to a non-empty DB, the app takes an automatic file copy (`taskflow.db.pre-NNNN.bak`).

## 5. Identity, time and dates

| Concern                     | Decision                                                         | Why                                                                                                                       |
| --------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| IDs                         | UUIDv7 strings (`uuid` package)                                  | Unique across devices for future sync. Time-ordered, so they index well.                                                  |
| Instants                    | UTC ISO-8601 with milliseconds, `2026-11-26T14:03:22.118Z`, TEXT | Human-readable, sorts lexicographically in chronological order, JSON-friendly. Produced _only_ by `lib/time.ts#nowIso()`. |
| Date-only values (due date) | `YYYY-MM-DD` TEXT, a local calendar date                         | A due date is a calendar day, not an instant, so it must not shift when the time zone changes.                            |
| Optional due time           | `HH:mm` TEXT, local                                              | Only allowed together with a due date.                                                                                    |
| Reminder                    | `remind_at` as a UTC instant                                     | Notifications fire at an absolute moment.                                                                                 |
| Analytics day buckets       | `completed_on` (local date) stored when the completion happens   | "Completed on Tuesday" stays true even if you later travel or change the time zone.                                       |

Durations are computed from interval rows, never from a single "started at" field.

## 6. Accounts and sync (1.2)

Each device keeps its full SQLite database and works offline. Signing in links it to the
account's own cloud database; guests skip that and keep data on the device only.

```
App ── email + password ──▶ Firebase Authentication (REST, no SDK) ──▶ ID token
App ── POST /v1/session (ID token) ──▶ broker Worker (cloud/) ──▶ { libsql URL, 7-day DB token }
App ◀── push / pull (Hrana HTTP /v2/pipeline) ──▶ Turso: one database per account
```

- **Secrets.** Only the Firebase refresh token is stored, in Windows Credential Manager (the Keychain on macOS)
  (`src-tauri/src/credentials.rs`, allow-listed names). ID and database tokens live in memory. The
  Turso organization key exists only as a Cloudflare secret.
- **Change tracking.** Triggers on every synced table (`features/sync/tables.ts`) upsert
  `(table, id, stamp, seq)` into `sync_outbox`. Stamps are SQLite's clock, raised to
  `max_seen + 1` so an edit made after seeing another device's change wins over it even when that
  device's clock runs ahead; `seq` lets a push tell whether a row changed again meanwhile.
- **Cloud format.** `tf_rows(tbl, row_id, data JSON | NULL, changed_at, device, version)` plus
  `tf_meta` (`version`, highest `schema`). Schema-agnostic: a column added later just travels in
  the JSON. Plain SQL only (no UPSERT/triggers/extensions on the cloud side).
- **Push.** Up to 200 queued rows per transaction (one `version`). A row is replaced only by a
  later stamp (ties: device id; same device: the later push).
- **Pull.** Rows with `version > cursor`, applied in one local transaction with
  `sync_state.applying = 1` (no re-queuing) and deferred foreign keys. A row the device changed
  later is skipped. A pulled category whose name is taken locally becomes "Name (2)". Rows a local
  rule rejects (e.g. two running timers) wait in `sync_deferred` and are retried every sync;
  orphans get their foreign key's own ON DELETE treatment. `search_text` is rebuilt locally.
- **First sign-in on a device.** Empty account: everything here is uploaded. Empty device: the
  account is downloaded. Both have tasks: the person chooses Combine or Use only the account
  (a snapshot is taken first). Sign-out pushes what it can, snapshots, then clears synced tables.
- **Versions.** A device whose schema is older than the cloud's `schema` stops syncing and asks
  for an update instead of dropping columns it doesn't know.
- **When.** At start, every minute, 2 s after a local write, on focus and when the network returns.

What doesn't sync: settings (per device), backup history, the notification log.

## 7. State management (frontend)

- **TanStack Query** caches DB reads. Mutations invalidate by key (`['tasks', ...]`, `['task', id]`, `['activity', taskId]`). This is the main data layer for the UI.
- **Zustand** holds ephemeral UI state: sidebar collapsed, drawer open, command palette, the undo stack.
- **React Router** (memory or hash routing) handles pages. The task drawer is controlled by a `?task=<id>` search param, so it opens over any page without navigating away.

## 8. Undo

- Undo is an in-memory, per-session stack of **compensating commands**. Each undoable service call returns an inverse (for example, `moveTask(id, from→to)` returns `moveTask(id, to→from)`).
- History stays append-only. Undoing a status change records a _new_ status-change event with `payload.undo = true`, and completion records are never deleted. The undone action's effect is reversed, but the fact that it happened stays on record.
- Delete is a soft delete, so undoing a delete is a restore. Deleted tasks are listed on the
  Recently deleted page (`features/tasks/recently-deleted-page.tsx`), where they can be restored
  or deleted forever (the only hard delete of tasks; no undo, so it asks first).
- After a destructive or batch action, a toast offers "Undo" for about 8 seconds. `Ctrl+Z` also triggers undo when focus is not in a text field.

## 9. Search

- Tasks, projects, categories and timeline notes each store a `search_text` column: the searchable text folded to lowercase without accents or punctuation, padded with spaces (`" cafe opening "`). The repositories write it in the same statement or transaction as the text it comes from (`src/db/search-text.ts`), and it is filled in after migration 0002 and after a restore.
- A query matches when every word starts a word in the item: `search_text LIKE '% word%'`, with wildcards escaped. This replaced FTS5 in migration 0002 because FTS5 (and triggers) aren't available on every SQLite-compatible engine, notably Turso, which cloud sync will use. With 10,000 tasks a search takes about 8 ms.
- Ranking (title matches outrank body matches, then active before archived), highlighting and snippets are TypeScript in `src/domain/search-text.ts`, with unit tests. Queries are debounced at 120 ms.
- Structured filters (status, priority, project, category, due range, completion) are plain indexed SQL `WHERE` clauses. A typed `TaskFilter` object builds them.

## 10. Desktop integration (Rust side)

The same code runs on macOS: the tray becomes a menu bar icon, ⌘Q goes through the quit flush
(`desktop::on_run_event`), the Dock icon reopens a hidden window, and autostart uses a LaunchAgent.
The table describes Windows.

| Feature         | Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Close to tray   | Intercept `WindowEvent::CloseRequested`. If the setting is on, call `prevent_close()` and `hide()`. The webview stays alive, so timers and schedulers keep running.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Tray            | Tauri 2 core `TrayIconBuilder` with Open, Quick Add, Pause/Resume timer, and Quit. Left-click restores the window.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Quit            | The tray "Quit" item, or Close with the setting off. Rust first emits `app://before-quit`. The frontend flushes pending edits and acknowledges, then the app exits. A running timer needs no action because it is stored as an open segment in the DB.                                                                                                                                                                                                                                                                                                                                                                          |
| Single instance | `tauri-plugin-single-instance`. Launching a second instance focuses the existing window.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Autostart       | `tauri-plugin-autostart` (HKCU Run key) with a `--minimized` arg, so a Windows-startup launch goes straight to the tray.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Notifications   | `tauri-plugin-notification` (Windows toast). A TS scheduler ticks every 60 s while the app is alive, and `notification_log` dedupe keys prevent repeats across restarts. Note: in `tauri dev`, toasts appear under PowerShell's identity. The real app identity only shows in an installed build.                                                                                                                                                                                                                                                                                                                               |
| Window state    | `tauri-plugin-window-state` restores size and position.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Updates         | `tauri-plugin-updater`, driven from `updates.rs` (check, download, install). The frontend (`features/updates`) checks 20 s after start and every 6 h, downloads in the background, and offers "Restart to update"; quitting with an update downloaded installs it without reopening (`app_exit`). Releases (built by `.github/workflows/release.yml` on Windows and macOS) carry `latest.json` with Windows (NSIS installer) and macOS (Apple Silicon and Intel `.app.tar.gz`) entries, each signed with the owner's key; the public key is in `tauri.conf.json`, so a tampered download is refused. Debug builds never update. |
| Files           | `tauri-plugin-dialog` for pickers, `tauri-plugin-fs` scoped to the backup directory and export targets.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## 11. Backups

- **One format:** a versioned JSON document `{ format: "taskflow-backup", formatVersion, schemaVersion, exportedAt, data: {...all tables} }`.
- **Manual export/restore** and **automatic scheduled backups** both use this format, so any backup can be restored the same way.
- **Restore flow:**
  1. Zod validates the structure and checks referential integrity in memory.
  2. A preview shows the counts.
  3. You confirm explicitly.
  4. A safety backup of the current DB is written automatically.
  5. The restore runs in one transaction.
- **Automatic backups:** the interval (default daily), the folder (default `Documents\TaskFlow Backups`), and retention (default 14 files) are configurable. Each run is logged in `backup_runs`.
- **CSV export** covers tasks only (flat columns, UTF-8 with BOM so Excel opens it correctly).

## 12. UI system

- Tailwind CSS v4 with design tokens as CSS variables (`--color-bg`, `--color-surface`, `--color-border`, `--color-accent-*`). Accent switching changes only the variables.
- Accessible primitives come from **Radix UI** (Dialog, DropdownMenu, Popover, Tooltip, Select, Tabs), styled in-house (the shadcn/ui approach: copy-in components, no runtime theme library).
- `cmdk` for the command palette, `@dnd-kit` for Kanban drag-and-drop, Recharts for charts, Lucide for icons, `date-fns` for dates.
- Density modes (`comfortable`/`compact`) come from a root `data-density` attribute that switches spacing tokens.
- Text goes through `i18next`. All strings live in `src/i18n/en/*.json`. Layout uses logical CSS properties (`ps-*`, `me-*`), so RTL can be added later.

## 13. Testing strategy

| Level                            | Tooling                                                                                                                | Covers                                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Domain unit                      | Vitest                                                                                                                 | Status transitions, duration math, date helpers, filter builders                                                                     |
| Service + repository integration | Vitest + `node:sqlite` adapter + real migrations                                                                       | Task CRUD, history, completion/reopen, subtasks, projects/categories, time tracking, search, backup round-trip, migrations, settings |
| Component                        | Vitest + Testing Library (jsdom)                                                                                       | Drawer editing, Quick Add, palette, Kanban move handlers                                                                             |
| Rust                             | `cargo test`                                                                                                           | DB bridge (transactions, errors), settings plumbing                                                                                  |
| Windows features                 | Scripted manual checklist (`docs/manual-test-checklist.md`), plus optional WebdriverIO + `tauri-driver` E2E in Phase 8 | Tray, close-to-tray, autostart registry entry, toasts, single instance                                                               |

Gate per significant change: `npm run typecheck && npm run lint && npm test && npm run tauri build` (the build runs at milestones).

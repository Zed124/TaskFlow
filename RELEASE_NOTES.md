# TaskFlow 1.3.0: Mac version, full right-click menu, customizable sidebar

## TaskFlow for Mac

TaskFlow now runs on macOS 11 (Big Sur) or later, on Apple Silicon and Intel Macs. Sign in with
the same account and your tasks sync between your Windows PCs and your Macs.

- Download `TaskFlow_1.3.0_aarch64.dmg` (Apple Silicon, M1 and later) or `TaskFlow_1.3.0_x64.dmg`
  (Intel), open it and drag TaskFlow into **Applications**.
- TaskFlow isn't notarized by Apple yet, so the first time macOS says it can't be opened: open
  **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**.
- Shortcuts use ⌘ instead of Ctrl, TaskFlow sits in the menu bar instead of the tray, and your
  sign-in is kept in the Keychain. After an update macOS may ask once whether TaskFlow may use
  it; choose **Always Allow**.
- The Mac version updates itself like the Windows one.

## Full right-click menu for tasks

Right-click any task to:

- **Edit** it (opens the task panel), mark it complete, or start and stop the timer on it
- Change its **status**, **priority**, **due date** (today, tomorrow, next week or none),
  **project** or **category**
- **Duplicate** it (subtasks included), **copy its title**, archive or delete it

## Choose what's in the sidebar

Right-click a sidebar tab and choose **Hide** to remove pages you don't use. Bring them back from
the same menu (**Hidden tabs**) or in **Settings → Sidebar**. The Dashboard always stays; hidden
pages are still reachable from search (Ctrl+K).

## Upgrading

Windows: nothing to do, TaskFlow 1.2.1 updates itself.

---

# TaskFlow 1.2.1

## Automatic updates

TaskFlow now keeps itself up to date. It checks for a new version a little after it starts and
every few hours, downloads it in the background, and installs it the next time you restart or
quit TaskFlow. When an update is ready, a **Restart to update** button appears at the top.

- Updates are signed: TaskFlow only installs versions published by its owner.
- Prefer to choose when? Turn off **Settings → Updates → Install updates automatically**; you'll
  see **Update now** instead.
- **Settings → Updates** shows your version and has **Check for updates**.

## Recently deleted

A new **Recently deleted** page (in the sidebar, above Settings) lists the tasks you deleted, by
the day you deleted them. **Restore** brings a task back with its subtasks and history. **Delete
forever** removes it for good (it asks first); **Delete all forever** empties the page.

## Right-click menu for tasks

Right-click any task (in lists, the board, calendar, timeline or dashboard) to open it, mark it
complete or to do, archive it, or delete it, without opening the task panel.

## Upgrading

Run `TaskFlow_1.2.1_x64-setup.exe` over your existing install. Your tasks, history and settings are
kept. This is the last version you need to install by hand.

---

# TaskFlow 1.2.0

## Accounts and sync

Your tasks can now follow you to every PC. On first launch TaskFlow asks how you want to use it:

- **Sign in or create an account** with an email and password. Sign in on another PC and your
  tasks, projects, categories, history and time tracking are there. Changes sync in the
  background (at start, every minute, a moment after you edit, and when the connection returns),
  and everything still works offline.
- **Continue without an account** keeps your tasks only on this PC, like before. TaskFlow warns
  you first: if the PC is lost or reset, guest data could be gone for good, so keep automatic
  backups on. You can sign in later from **Settings → Account** and bring your tasks with you.

Details:

- New accounts confirm their email address with a link. **Forgot password?** sends a reset email.
  Both links open a TaskFlow page to confirm the email or choose a new password.
- Signing in on a PC that already has tasks asks whether to **combine** them with your account or
  **use only your account's tasks** (a safety copy of this PC's data is kept either way).
- If the same task is edited on two PCs, the later edit wins. Edits to different tasks always
  merge.
- The sync icon at the top shows the state: synced, syncing, offline, or a problem. Click it for
  **Settings → Account**, with **Sync now** and **Sign out**.
- **Sign out** keeps your tasks in your account and removes them from that PC (after a safety
  copy). It warns you if some changes haven't synced yet.
- Each account has its own private cloud database. Your password never touches TaskFlow's servers,
  and the saved sign-in is kept in Windows Credential Manager.
- Settings (theme, notifications, backups) stay per PC.

## Smaller improvements

- Every task row shows when the task was opened ("Opened Nov 21") or, once closed, when
  ("Done 14:05", "Done Yesterday"). Hover for the exact times. The task panel shows
  "Completed …" next to "Created …".
- **All tasks** now lists by status: in progress first, then to do, then completed (most recent
  first) and cancelled. The other sort options are still in the sort menu, which has a new
  **Status** option.

## Upgrading

Run `TaskFlow_1.2.0_x64-setup.exe` over your existing install. Your tasks, history and settings
are kept (a snapshot of the database is taken before it's upgraded). On first start you'll see
the new sign-in screen: sign in to sync, or continue as a guest to keep things as they were.
Every PC you want to sync needs 1.2.0 or later.

---

# TaskFlow 1.1.0

## Themes

TaskFlow now comes in five themes: **Light**, **Dark**, **Midnight** (near-black), **Dusk** (deep
blue) and **Paper** (warm). Choose **System** to follow Windows' light or dark setting
automatically. Pick one in **Settings → Appearance**, or press **Ctrl+K** and type "theme".

- The whole app changes with the theme, including the window title bar, scrollbars, dialogs,
  date and time pickers, project and category colors, and charts.
- The window opens in your theme straight away, with no dark flash on light themes.
- Every accent color works with every theme.
- Dark is still the default, so nothing changes until you choose another theme.
- Text stays readable in every theme: contrast is at least 4.5:1 throughout, and every page
  passes the WCAG 2.1 A/AA accessibility checks in all five themes.

## Upgrading

Run `TaskFlow_1.1.0_x64-setup.exe` over your existing install. Your tasks, history and settings
are kept.

---

# TaskFlow 1.0.0

A local-first personal task manager for Windows. Everything stays on this PC and works offline.

## Install

Run `TaskFlow_1.0.0_x64-setup.exe` (per-user install, no administrator rights needed) or the
`.msi`. Data lives in `%APPDATA%\com.taskflow.app`; backups go to `Documents\TaskFlow Backups`.

## What's in it

- **Tasks:** status, priority, due date with optional time, project, category, description, notes and subtasks. Every change is kept in a per-task history, alongside your own timeline notes.
- **Completion history:** reopening a task never erases earlier completions.
- **Views:** Dashboard (customizable), My Day, Upcoming, Overdue, In progress, Completed, All tasks (filters and sorting), Board (drag and drop), Calendar (month and week), Timeline.
- **Quick Add** (`Call dentist tomorrow 9am !high #health @Home`), **Ctrl+N** to create a task, **Ctrl+K** to search and run commands, **Ctrl+Z** to undo.
- **Projects** with progress tracking and archiving, and **categories**.
- **Time:** "time in progress" is measured automatically from status changes, and a separate manual work timer (start, pause, resume, stop) records actual effort. The two are never mixed.
- **Analytics:** trends by day, week or month, lead time, priority mix, per-project statistics, and tracked work.
- **Windows:** system tray (with timer controls), close to tray, start with Windows, notifications (due-time reminders, newly overdue tasks, daily summary), single instance, remembered window position.
- **Data safety:** automatic daily backups with retention, export and checked restore (with an automatic safety copy first), and CSV export.

## Quality

- 117 automated tests, plus 12 Rust tests:
  - task history, completions and reopening;
  - subtasks, projects and categories;
  - search and filters, and the board;
  - time tracking and analytics;
  - notifications, backup and restore, CSV export;
  - database migrations and settings.
- An optional performance check runs against 10,000 tasks with history (`npm run perf`):
  - most queries finish in under 10 ms, and the slowest analytics query in about 80 ms;
  - lists render only their visible rows, so All tasks opens in about 0.5 s;
  - the Board and Completed views open in about 0.4 s and 0.2 s.
- Accessibility: every page, the task panel, the create dialog and the command palette pass axe-core WCAG 2.1 A/AA checks with no violations (`npm run a11y`). Text contrast is at least 4.5:1 throughout.

## Known limitations

- Clicking a Windows notification doesn't open the related task (the notification plugin doesn't support click actions on Windows desktop).
- Recurring tasks, sync between devices, and languages other than English aren't included in this version. The data model and text resources are ready for them.
- The Timeline lists every task that is currently in progress. With hundreds of tasks in progress at once it becomes long, though it stays responsive.

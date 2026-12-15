<div align="center">

<img src="app-icon.svg" alt="TaskFlow logo" width="96" height="96" />

# TaskFlow

**A fast, keyboard-friendly task manager for Windows and macOS that works offline and syncs when you sign in.**

Sign in with an email and password to have your tasks on every device, or use it as a guest and keep everything on this computer. Either way the app works fully offline, and there's no tracking.

![Version](https://img.shields.io/badge/version-1.3.0-8b5cf6)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011%20%7C%20macOS%2011%2B-0078d4)
![Tauri](https://img.shields.io/badge/Tauri-2-24c8db?logo=tauri&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local-003b57?logo=sqlite&logoColor=white)

**[Download 1.3.0](https://github.com/Zed124/TaskFlow/releases/latest)** · [Features](#features) · [Screenshots](#screenshots) · [Getting started](#getting-started) · [How it works](#how-it-works) · [Docs](#documentation)

<br />

<img src="docs/screenshots/dashboard.png" alt="TaskFlow dashboard with productivity stats, a completion chart, and today's and overdue tasks" width="900" />

</div>

## Why TaskFlow

Most task apps either live in the browser or want your data on their servers. TaskFlow is a native
desktop app for Windows and macOS that starts instantly, sits in the tray (or the menu bar), and remembers everything you did, including
every status change, every completion and every minute you tracked. With an account it syncs to
your own private cloud database and nowhere else; as a guest it never leaves your computer.

- **Your history is kept.** Reopening a task never erases the earlier completion. Every change is recorded in the task's history.
- **Two kinds of time, kept separate.** Time a task spent _in progress_ is measured automatically from status changes. Time you actually _worked_ comes from the manual timer. The two are never added together.
- **Built for the keyboard.** Quick Add understands dates, times, priorities, projects and categories. Ctrl+K (⌘K on a Mac) opens search and commands, and Ctrl+Z (⌘Z) undoes your last change. Right-click any task to edit, reschedule, move, duplicate or delete it.

## Features

|                            |                                                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 📝 **Tasks**               | Status, priority, due date and time, project, category, description, notes and subtasks, with a full change history and your own timeline notes   |
| ⚡ **Quick Add**           | Type `Call dentist tomorrow 9am !high #health @home` and the date, time, priority, category and project are filled in for you                     |
| 🗂️ **Views**               | Dashboard (customizable), My Day, Upcoming, Overdue, In progress, Completed, All tasks with filters, Board, Calendar (month and week), Timeline   |
| 📁 **Organize**            | Projects with progress bars and archiving, color-coded categories                                                                                 |
| ⏱️ **Time tracking**       | Start, pause, resume and stop a work timer from the app or the tray                                                                               |
| 📊 **Analytics**           | Completed vs. created trends, lead time, time in progress, tracked work and priority mix, by day, week or month                                   |
| 🪟 **Desktop integration** | Tray (menu bar on a Mac) with timer controls, close to tray, start at sign-in, due-time reminders, overdue alerts, daily summary, single instance |
| 🛟 **Data safety**         | Automatic daily backups with retention, export, checked restore with a safety copy, CSV export, undo                                              |
| 🎨 **Themes**              | Light, Dark, Midnight, Dusk and Paper, or System to follow your OS. The whole app follows, title bar included, with seven accent colors           |
| ♿ **Accessible**          | Every page passes axe-core WCAG 2.1 A/AA checks, contrast is at least 4.5:1, and everything works by keyboard                                     |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/board.png" alt="Board view with To do, In progress, Completed and Cancelled columns" /></td>
    <td width="50%"><img src="docs/screenshots/task-panel.png" alt="Task panel showing status, priority, due date, project, description and subtasks" /></td>
  </tr>
  <tr>
    <td align="center"><b>Board</b>: drag cards between columns, or use the keyboard</td>
    <td align="center"><b>Task panel</b>: details, subtasks, notes and history</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/analytics.png" alt="Analytics page with completed and created tasks per day, lead time and tracked work" /></td>
    <td><img src="docs/screenshots/calendar.png" alt="Month calendar with tasks placed on their due dates" /></td>
  </tr>
  <tr>
    <td align="center"><b>Analytics</b>: trends, lead time and tracked work</td>
    <td align="center"><b>Calendar</b>: month and week views</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/command-palette.png" alt="Command palette searching tasks, projects and commands" /></td>
    <td><img src="docs/screenshots/projects.png" alt="Projects page with progress bars per project" /></td>
  </tr>
  <tr>
    <td align="center"><b>Ctrl+K</b>: search everything and run commands</td>
    <td align="center"><b>Projects</b>: progress at a glance</td>
  </tr>
</table>

### Themes

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/theme-light.png" alt="Dashboard in the Light theme" /></td>
    <td width="50%"><img src="docs/screenshots/theme-dusk.png" alt="Board in the Dusk theme" /></td>
  </tr>
  <tr>
    <td align="center"><b>Light</b></td>
    <td align="center"><b>Dusk</b></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/theme-paper.png" alt="Analytics in the Paper theme" /></td>
    <td><img src="docs/screenshots/theme-picker.png" alt="Theme picker in Settings with previews of every theme" /></td>
  </tr>
  <tr>
    <td align="center"><b>Paper</b></td>
    <td align="center"><b>Settings → Appearance</b>: pick a theme, or System to follow Windows</td>
  </tr>
</table>

## Keyboard

On a Mac, use <kbd>⌘</kbd> wherever this table says <kbd>Ctrl</kbd>.

| Shortcut                          | Action                                  |
| --------------------------------- | --------------------------------------- |
| <kbd>Ctrl</kbd> + <kbd>K</kbd>    | Search tasks and projects, run commands |
| <kbd>Ctrl</kbd> + <kbd>N</kbd>    | New task                                |
| <kbd>Ctrl</kbd> + <kbd>Z</kbd>    | Undo the last change                    |
| <kbd>Ctrl</kbd> + <kbd>B</kbd>    | Show or hide the sidebar                |
| <kbd>Space</kbd>, then arrow keys | Pick up and move a card on the Board    |

### Quick Add syntax

All parts are optional and can go anywhere in the text.

| Type     | Examples                                                       |
| -------- | -------------------------------------------------------------- |
| Date     | `today`, `tomorrow`, `mon`…`sun`, `2026-12-01`, `+3d`, `+2w`   |
| Time     | `14:30`, `9am`, `5:15pm` (a time without a date means today)   |
| Priority | `!low`, `!medium`, `!high`, `!urgent` (or `!l` `!m` `!h` `!u`) |
| Project  | `@Website`                                                     |
| Category | `#Work`                                                        |

## Getting started

### Install

**Windows:** download `TaskFlow_<version>_x64-setup.exe` from the
[latest release](https://github.com/Zed124/TaskFlow/releases/latest) and run it. It installs for
your user only, so no administrator rights are needed. An `.msi` is also available. The installer
isn't code-signed yet, so Windows SmartScreen may say "Windows protected your PC". Choose
**More info**, then **Run anyway**.

**macOS (11 Big Sur or later):** download `TaskFlow_<version>_aarch64.dmg` for Apple Silicon
(M1 and later) or `TaskFlow_<version>_x64.dmg` for an Intel Mac, open it and drag TaskFlow into
**Applications** (updates can't install while it runs from the disk image). TaskFlow isn't
notarized by Apple yet, so the first time macOS says it can't be opened: open
**System Settings → Privacy & Security**, scroll down and choose **Open Anyway**. After an update,
macOS may ask once whether TaskFlow may use your saved sign-in in the Keychain; choose
**Always Allow**.

TaskFlow updates itself on both: it downloads new versions in the background and installs them the
next time you restart or quit it (Settings → Updates).

### Your tasks on every computer

On first launch, sign in or create an account (email and password), and TaskFlow keeps your tasks
in sync on every computer you sign in on, Windows or Mac. It still works offline; changes sync when you're back online.
If you already have tasks on a computer, TaskFlow asks whether to combine them with your account.

Prefer not to have an account? Choose **Continue without an account**. Your tasks then stay only on
that computer, so keep automatic backups on. You can sign in later from **Settings → Account** and your
tasks come with you. A backup file (**Settings → Backups and data → Export backup…**) still works
for a one-time copy.

### Build from source

These steps set up a Windows PC to develop and build TaskFlow. You only install the tools once,
which takes about 15 to 20 minutes, mostly for the Visual Studio Build Tools.

#### 1. Install the tools

Run each command in PowerShell:

```powershell
winget install --id Git.Git -e
winget install --id GitHub.cli -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Rustlang.Rustup -e
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

| Tool                                 | Why it's needed                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| Git and GitHub CLI                   | Get the code and sign in to GitHub (the repository is private)                         |
| Node.js 22.13 or later               | Runs the build tools and the TypeScript tests                                          |
| Rust (stable, MSVC)                  | Compiles the native Tauri app                                                          |
| Visual Studio 2022 Build Tools (C++) | The C++ compiler and linker Rust uses on Windows                                       |
| WebView2                             | Renders the app. Built into Windows 11; the installer adds it on Windows 10 if missing |

Close and reopen PowerShell afterwards so it finds the new tools.

#### 2. Sign in and get the code

```powershell
gh auth login
gh repo clone Zed124/TaskFlow
cd TaskFlow
npm install
```

For `gh auth login`, choose **GitHub.com**, **HTTPS**, and **Login with a web browser**.

#### 3. Run, test and build

```powershell
npm run tauri dev      # run the app in development
npm run check          # typecheck, lint and tests
npm run test:rust      # Rust tests
npm run tauri build    # build the installers
```

The first `npm run tauri dev` takes several minutes while Rust compiles everything. Later runs
start in seconds. `npm run tauri build` puts the setup `.exe` and the `.msi` in
`src-tauri\target\release\bundle\`.

Your data lives in `%APPDATA%\com.taskflow.app` (on a Mac,
`~/Library/Application Support/com.taskflow.desktop`), and automatic backups go to
`Documents\TaskFlow Backups`. The development app and an installed copy on the same PC share
that data. Building for macOS needs a Mac with Xcode's command line tools; releases are built by
GitHub Actions instead (below).

#### Releasing

Releases are built by GitHub Actions on Windows and macOS (`.github/workflows/release.yml`). Bump
the version in `package.json` and `src-tauri/Cargo.toml`, add a `# TaskFlow <version>: <title>`
section at the top of `RELEASE_NOTES.md`, commit, push, then run:

```powershell
powershell -File scripts/release.ps1
```

It checks everything and pushes the version tag; about 15 minutes later the release is published
with `latest.json`, and installed copies update to it. Once, before the first release, store the
update signing key as a repository secret (GitHub → Settings → Secrets and variables → Actions →
New repository secret, named `TAURI_SIGNING_PRIVATE_KEY`, with the contents of
`%USERPROFILE%\.tauri\taskflow-updater.key`). To check that everything still builds without
releasing, run the **Release** workflow by hand from the Actions tab.

#### Working on more than one PC

Pull before you start and push when you finish, so both PCs stay on the same code:

```powershell
git pull     # before you start
git push     # after you commit
```

## How it works

```mermaid
flowchart LR
    UI["React UI<br/>pages and components"] --> Hooks["Hooks<br/>TanStack Query"]
    Hooks --> Services["Services<br/>validation, history, undo"]
    Services --> Repos["Repositories<br/>typed SQL"]
    Repos --> Bridge["Tauri bridge<br/>Rust + rusqlite"]
    Bridge --> DB[("SQLite<br/>WAL")]
```

- **The UI never touches SQL.** Pages call hooks, hooks call services, services call repositories.
- **Every write is one transaction**, including the history events it produces.
- **History is append-only.** Completions, status intervals and work sessions are never rewritten, and undo writes a new compensating change instead of deleting anything.
- **Rust stays thin.** It handles the database bridge, tray, window and file access. All business logic is TypeScript, so it is tested against the real migrations on an in-memory SQLite database.

**Stack:** Tauri 2 · React 19 · TypeScript (strict) · Vite · Tailwind CSS v4 · SQLite (rusqlite) · TanStack Query · Zustand · Zod · Radix UI · cmdk · dnd-kit · Recharts · i18next

## Quality

- **121 TypeScript tests and 14 Rust tests**, covering task history, completions, subtasks, search, filters, the board, time tracking, analytics, notifications, backup and restore, CSV export, migrations and settings.
- **Tested at scale:** a performance check against 10,000 tasks with full history. Most queries finish in under 10 ms, and long lists render only their visible rows.
- **Accessibility audit** with axe-core on every page, the task panel, the create dialog and the command palette.

```powershell
npm run check        # typecheck, lint and tests
npm run test:rust    # Rust tests
npm run a11y         # accessibility audit (with the app running)
```

## Documentation

| Document                                               | What's in it                                              |
| ------------------------------------------------------ | --------------------------------------------------------- |
| [Architecture](docs/architecture.md)                   | Layers, database bridge, app lifecycle, testing strategy  |
| [Database](docs/database.md)                           | Schema, invariants, event types                           |
| [Roadmap](docs/roadmap.md)                             | What each phase delivered and what's next                 |
| [Manual test checklist](docs/manual-test-checklist.md) | Desktop behavior: tray, autostart, notifications, updates |
| [Release notes](RELEASE_NOTES.md)                      | What's new in each version, and known limitations         |
| [AGENTS.md](AGENTS.md)                                 | Conventions and rules for contributors and coding agents  |

## Roadmap

Recurring tasks and more languages are next; sync between devices arrived in 1.2. See the [roadmap](docs/roadmap.md) for details.

<div align="center">
<br />
<sub>The screenshots show sample data.</sub>
</div>

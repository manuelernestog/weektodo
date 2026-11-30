# WeekToDo v3

**A minimalist, local-first weekly planner and task manager designed for calm, focused work.**

WeekToDo v3 helps you organize your week and personal projects without clutter, mandatory accounts, or cloud lock-in. All tasks, lists, schedules, and recurring series live locally in **SQLite** on your device — fast offline, privacy-respecting, and adaptable to desktop and mobile from one unified codebase.

---

## Key Features

### Weekly Planning & Time Blocking
- **Planner List View**: Plan each day cleanly at a glance, check off root tasks and subtasks, reorder or drag items between days, and roll overdue tasks forward to **Today** in one click.
- **Time Blocks View**: Schedule focused blocks directly on an hourly grid (`00:00–24:00` or custom hours), drag tasks onto time slots, resize duration directly from top/bottom edges, and link focus blocks to an entire **List** or **Board** with a live progress counter.
- **Responsive Layout Modes**:
  - **Desktop**: Switch seamlessly between **Planner**, **Split** (Planner + Board side-by-side vertically with a resizable divider), and **Board**.
  - **Mobile**: One-handed layout with a floating pill switcher at the bottom, single-day time-block selector strip, and touch-friendly task drawers.

### Boards & Flexible Lists
- Group lists into optional **Boards** (Spaces) — keep a clean default **Principal** board or create dedicated boards for Work, Study, or Personal projects.
- Add, rename, clear (with undo), reorder via drag-and-drop, and delete lists from each column's menu.
- Customize how many board columns stay visible (`Match days` or `2–10` columns with smooth horizontal scrolling).
- **Single Source of Truth**: Moving tasks between a board list and a calendar day always *moves* the item rather than duplicating it.

### Adaptive Visual Styles & Personalization
- **Classic & Modern Visual Styles**:
  - **Classic**: Paper-inspired minimalist ruled layout on a clean canvas.
  - **Modern**: Elevated cards and structured surfaces.
- **Compact Tasks Mode**: Show tasks on a single crisp line with ellipsis and reveal full details on hover without shifting surrounding items.
- **Full Theme & Calendar Controls**: Light & Dark mode, accent color presets, configurable week start (Monday/Sunday), hide weekends or toggle individual weekdays, `12h`/`24h` time format, and English/Spanish UI.

### Deep Task Details & Productivity Tools
- **Subtasks & Notes**: Built-in 1-level subtask checklists, color tags, and rich notes inside a streamlined detail sheet.
- **Recurring Tasks (RRULE)**: Daily, weekly, monthly, or custom schedules with per-occurrence completion/skipping and flexible *This day / This & future / Entire series* editing.
- **Reminders & Startup Summary**: Native desktop notifications for scheduled reminders and optional daily task summary on launch.
- **Instant Search (`⌘K` / `/`)**: Search across tasks, subtasks, notes, lists, and recurring series with status filters.
- **Full Local Backup**: Export and restore complete JSON backups (including tasks, lists, boards, recurrences, and UI preferences).

### Optional Private AI Assistant & MCP Server
- **Built-in AI Drawer (`⌘J`)**: Plan your week, break down goals into lists/subtasks, reschedule tasks, or ask questions about your workload using natural language and optional voice dictation.
- **Bring Your Own Model (BYOK)**: Works with local runtimes (**LM Studio**, **Ollama**) as well as **OpenAI / Compatible**, **Google Gemini**, and **Anthropic Claude**.
- **Built-in Local MCP Server (Desktop)**: Expose WeekToDo planner tools locally (default port `3847`) so external AI agents and desktop clients can query and organize your planner cleanly.

### End-to-End Encrypted Multi-Device Sync
- Keep devices in sync **using storage you control** — no WeekToDo account required:
  - **Local Folder** (sync via iCloud Drive, Dropbox, Syncthing, Nextcloud folder, etc.)
  - **WebDAV** (Nextcloud, self-hosted servers)
  - **Google Drive**
- Delta oplog + periodic compacted snapshots protected by optional passphrase encryption.

---

## Tech Stack

- **Frontend**: [Svelte 5](https://svelte.dev/) (Runes) + [SvelteKit](https://kit.svelte.dev/) (static SPA)
- **Styling & UI**: [Tailwind CSS v4](https://tailwindcss.com/) + [bits-ui](https://bits-ui.com/) (`shadcn-svelte` style primitives) + Lucide icons
- **Desktop & Mobile Shell**: [Tauri v2](https://v2.tauri.app/) (Rust)
- **Persistence**: Local **SQLite** via `@tauri-apps/plugin-sql` (with localStorage fallback repository for browser preview)

---

## Getting Started (Development)

### Prerequisites

- **Node.js 22+** and **`pnpm`**
- **Rust & Cargo** (`rustup`) for building and running the native Tauri v2 runtime

### Commands

```bash
# Install dependencies
pnpm install

# Run SvelteKit sync & TypeScript / Svelte diagnostics
pnpm check

# Run frontend-only dev server (with localStorage fallback)
pnpm dev

# Build static production frontend bundle
pnpm build

# Run the native Tauri v2 desktop app in development
pnpm tauri dev
```

For architecture decisions, database schema details, and domain invariants, see [ARCHITECTURE.md](./ARCHITECTURE.md). For AI contributor guidelines and repo conventions, see [AGENTS.md](./AGENTS.md).

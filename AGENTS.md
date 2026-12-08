# AGENTS.md — Contributor & AI Agent Guidelines for WeekToDo v3

Mandatory instructions for any AI agent or contributor working in this repository.

---

## 1. Strict Git Rules (Highest Priority)

- **NEVER run `git commit` or `git push`.**
- **NEVER** create tags, run `git reset --hard`, `git rebase`, `git amend`, or alter Git history.
- The user always reviews changes in the working tree and decides when to commit or push.
- Only **read-only** Git commands are allowed (`git status`, `git diff`, `git log`).

---

## 2. Vision, Scope & Source of Truth

- **WeekToDo v3** is a minimalist, *local-first*, 100% personal, open-source weekly planner and task manager for Desktop & Mobile built from a single codebase.
- **Source of Truth**: Check [ARCHITECTURE.md](./ARCHITECTURE.md) before designing or refactoring core data models or flows, and check [MEMORY.md](./MEMORY.md) to quickly locate modules and established UI/engineering patterns.
- **Out of Scope in v3.0 (do not implement)**:
  - Multi-user collaboration, shared workspaces, or mandatory user accounts.
  - Bidirectional sync with external calendars (Google Calendar, Outlook, CalDAV).
  - Web / PWA as a primary deployment target (native Tauri v2 Desktop & Mobile are primary; `local-repository.ts` exists only as a browser dev fallback).

---

## 3. Tech Stack & Code Conventions

- **Package Manager**: Always use **`pnpm`** (never `npm` or `yarn`).
- **Frontend**: **Svelte 5** + **SvelteKit** in static SPA mode (`export const ssr = false`).
  - Use **Svelte 5 Runes** exclusively (`$state`, `$derived`, `$effect`, `$props`, `$bindable`) and snippets (`{@render ...}`).
  - **Forbidden**: Svelte 4 legacy syntax (`export let`, `$:`, `createEventDispatcher`, `<slot>`).
  - Respect Svelte a11y rules: never nest `<button>` inside `<button>`; include `tabindex="-1"` on interactive `role="menu"` containers.
- **UI & Styling**: **Tailwind CSS v4** + `shadcn-svelte`-style components (`bits-ui`) in `src/lib/components/ui/`.
  - Keep the UI clean, spacious, responsive (Desktop + Mobile), and free of visual clutter.
  - **Focus styling**: Text inputs, textareas, and selects use subtle border emphasis (`focus:border-foreground/45` / `focus-within:border-foreground/30`) with `outline-none` rather than heavy `focus:ring-*` halos.
  - **Code comments**: Avoid obvious or redundant comments; add comments only for genuinely non-obvious behavior or workarounds, and always write them in **English**.
- **Runtime & Persistence**: **Tauri v2** (Rust) + **SQLite** (`@tauri-apps/plugin-sql`, migrations in `src-tauri/migrations/`).
- **Modularity & File Size**:
  - Keep `.svelte` components roughly **< 400–500 lines** and `.ts` / `.rs` modules **< 500–700 lines** as a soft ceiling. When a file grows past ~600 lines or a feature adds a distinct tab, modal, or workflow, extract cohesive sub-components or pure helper modules (parsers, mappers, executors) while keeping `*.svelte.ts` stores focused on reactive state and coordination.
  - Reuse existing primitives in `src/lib/components/ui/` (e.g. `ConfirmDialog`) and shared domain/AI helpers before duplicating markup or logic.
  - Split strictly along clear responsibility boundaries; avoid over-fragmenting into trivial micro-files.

### Folder Structure

```text
src/lib/
├── ai/           # BYOK AI client, context queries, tool execution, MCP bridge
├── commands/     # Single mutation bus (Tool-First architecture)
├── components/
│   ├── ai/       # AI Assistant drawer & voice input
│   ├── lists/    # Board panel (ListsPanel)
│   ├── navigation/ # TopNavbar, MobileNavPill & shared Planner/Space menus
│   ├── search/   # Search command dialog (⌘K / /)
│   ├── settings/ # SettingsSheet modal + per-tab components in sections/
│   ├── tasks/    # TaskItem, TaskDetailSheet (+ inspector/subtask/linked panels), PaperLinesFiller, RecurringDeleteDialog
│   ├── ui/       # Base bits-ui primitives (button, checkbox, input, select, switch, toast)
│   └── week/     # WeekPanel, WeekListView, WeekBlocksView, TimeBlockCard, DayHeaderTitle, WeekDatePicker
├── db/           # SQLite & localStorage fallback repositories
├── domain/       # Types, validation, dates, colors, recurrence (RRULE), notifications, backup, window-drag
├── i18n/         # Localization store (EN & ES) and typed translation dictionary
├── stores/       # Svelte 5 reactive stores (*.svelte.ts)
└── sync/         # E2E encrypted delta/snapshot sync engine & adapters (Local, WebDAV, Google Drive)
src-tauri/
├── migrations/   # Versioned SQLite migrations
├── capabilities/ # Tauri v2 permissions
└── src/          # Rust backend (tray, autostart, local MCP server, sync HTTP/FS commands)
```

---

## 4. Architecture & Domain Invariants (Do Not Break)

1. **Tool-First Command Bus (`src/lib/commands/`):**
   - Every create, update, move, delete, restore, or query must go through `src/lib/commands/` (invoked via stores or MCP/AI handlers).
   - **Never** execute raw SQL or repository mutations directly inside `.svelte` components.
2. **Exclusive Root Containers (`tasks`):**
   - Every root task (`parent_id IS NULL`) lives in **at most one container at a time**: `list_id` **XOR** `scheduled_date` (never both).
   - **Drag & Drop always moves** tasks cleanly between lists, days, and hourly time slots.
3. **Subtasks (`parent_id`):**
   - Self-referencing on `tasks` with **max depth = 1** (`parent.parent_id IS NULL`).
   - Subtasks inherit their parent's container and must keep `list_id`, `scheduled_date`, `start_minute`, `linked_list_id`, and `linked_space_id` as `NULL`.
   - Subtask expansion/editing happens inside `TaskDetailSheet` modal (clicking subtask badge or add-subtask opens the sheet focused on subtasks), keeping day/list columns clean.
4. **Time Blocks & Linked Blocks:**
   - SQLite stores `start_minute` (`0..1439`) + `duration_minutes > 0`; UI edits them as time ranges/durations and supports top/bottom edge resizing.
   - `linked_list_id` and `linked_space_id` are mutually exclusive and valid only on scheduled root tasks (`scheduled_date IS NOT NULL`).
5. **Boards (`spaces`):**
   - Optional grouping (`space_id = NULL` → *Principal*). Managed directly from the segmented Board tab dropdown on Desktop and the floating pill Board menu on Mobile (switch, create, rename/delete on hover).
6. **Visual Modes & Responsive Design:**
   - Support both visual styles (**Classic** `'paper'` and **Modern** `'cards'`) plus **Compact tasks** (`compactTasks`, default `true`) and configurable board columns (`match_days` or `custom` `2–10`).
   - Desktop supports **Planner (`week`) | Split (`split`) | Board (`lists`)** and **List | Blocks**. Mobile uses a floating bottom pill with dropdowns for **Planner (`List | Blocks`)** and **Board (`Spaces`)**, vertical stacked lists, and a single-day selector for Blocks.
7. **Sync-Ready Persistence (Day 1 Rule):**
   - Use **UUIDv7** IDs, `updated_at` in **UTC epoch ms**, and **soft deletes** via `deleted_at`. Never physically `DELETE` user records outside explicit compaction or full data wipe.
   - Every mutation must work cleanly with `sync_oplog` and Undo where applicable (e.g., task deletion, list clearing, list/board deletion).

---

## 5. Living Documentation & Memory Rule

**Keep repo guidance accurate as the project evolves:**
- Whenever a task introduces or changes architectural patterns, domain rules, store/command contracts, UI conventions, new modules, or non-obvious platform workarounds, **update [`AGENTS.md`](./AGENTS.md)** (for rules/structure/invariants) and/or **[`MEMORY.md`](./MEMORY.md)** (for the concise codebase map & established implementation patterns) in the same task.
- Keep `MEMORY.md` concise, factual, and scannable — record *where things live* and *how tricky parts work* (no changelogs or verbose prose).
- Update [`README.md`](./README.md) only when major user-facing capabilities or setup commands change.

---

## 6. Verification & Workflow Checklist

Before considering any task complete:

1. Run unit tests, TypeScript & Svelte diagnostics, and verify production build passes with 0 errors and 0 warnings:
   ```bash
   pnpm test && pnpm check && pnpm build
   ```
2. If you modified anything under `src-tauri/` (`*.rs`, `Cargo.toml`, `tauri.conf.json`, `capabilities/`, `migrations/`), also run:
   ```bash
   cargo check --manifest-path src-tauri/Cargo.toml
   ```
3. Keep changes scoped to the request, update `AGENTS.md` / `MEMORY.md` if warranted under Section 5, and report exact modified files and verification results.
4. **Remember**: leave changes in the working tree **without running `git commit` or `git push`**.

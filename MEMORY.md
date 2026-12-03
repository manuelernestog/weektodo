# MEMORY.md — Codebase Map & Implementation Notes

Quick reference for AI agents and developers on where features live and how non-obvious UI/runtime behaviors are built. Keep entries brief and accurate; update alongside code changes when relevant.

---

## 1. Where Things Live

| Area | Key Files | Notes |
| :--- | :--- | :--- |
| **App Shell & Navigation** | `src/routes/+page.svelte`, `src/lib/components/navigation/*`, `src/lib/domain/window-drag.ts` | `+page.svelte` handles lifecycle, shortcuts, and split resize; `TopNavbar.svelte` hosts the `⋯` menu (zoom, archive, print, shortcuts, settings) and shares `PlannerMenuContent` & `SpaceMenuContent` with `MobileNavPill.svelte`; `ArchiveDialog` restores/deletes archived lists & spaces; `window-drag.ts` handles Mac overlay header dragging. |
| **Command Bus (Mutations)** | `src/lib/commands/index.ts` | Single entry point wrapping `db` repositories (`sqlite-repository.ts` in Tauri, `local-repository.ts` in browser). |
| **Database & Schema** | `src-tauri/migrations/001_initial.sql`, `src/lib/db/*` | SQLite tables: `spaces`, `lists`, `recurrence_rules`, `tasks`, `sync_oplog`, `meta`. Soft delete via `deleted_at`. |
| **Planner State** | `src/lib/stores/planner.svelte.ts` | Loads spaces, lists, week tasks, linked tasks, overdue count, recurrence rules; handles undo toasts (`deleteTask`, `clearList`, `deleteList`, `deleteSpace`, `deleteRecurringOccurrence`). |
| **UI Preferences State** | `src/lib/stores/ui.svelte.ts` | Persisted preferences (`uiStyle`, `compactTasks`, `compactBlocks`, `layoutMode`, `weekViewMode`, `mobileTab`, `boardColumnsMode/Count`, `activeSpaceId`, `zoomLevel`, theme/accent/weekdays/hours) + backup import/export helpers. |
| **Planner View** | `src/lib/components/week/WeekPanel.svelte`, `WeekListView.svelte`, `WeekBlocksView.svelte`, `TimeBlockCard.svelte`, `DayHeaderTitle.svelte`, `WeekDatePicker.svelte`, `PrintPreviewDialog.svelte` | `WeekPanel` switches between `WeekListView` and `WeekBlocksView` (Desktop + Mobile day selector, drag/drop scheduling, top/bottom block resize via `TimeBlockCard`, unified today header pill via `DayHeaderTitle`); `PrintPreviewDialog` renders scaled A4/Letter previews. |
| **Boards View** | `src/lib/components/lists/ListsPanel.svelte` | Horizontal grid on Desktop (`boardColumnsMode`), vertical stack on Mobile, list drag-reorder, header `EllipsisVertical` `bits-ui` DropdownMenu (inline rename, clear list, delete list). |
| **Tasks & Details** | `src/lib/components/tasks/TaskItem.svelte`, `TaskDetailSheet.svelte`, `TaskInspectorPanels.svelte`, `TaskSubtasksSection.svelte`, `TaskLinkedSection.svelte`, `PaperLinesFiller.svelte`, `RecurringDeleteDialog.svelte` | Root task + compact hover card + untimed pill + solid clone drag ghost (`setDragImage`); `TaskDetailSheet` delegates contextual panels (`TaskInspectorPanels`), 1-level subtasks (`TaskSubtasksSection`, hidden on linked tasks unless subtasks already exist), and embedded linked list/board view (`TaskLinkedSection`); `PaperLinesFiller` renders Classic ruled lines. |
| **Search & Settings** | `src/lib/components/search/SearchCommandDialog.svelte`, `src/lib/components/settings/SettingsSheet.svelte`, `src/lib/components/settings/sections/*` | `⌘K`/`/` search dialog; `SettingsSheet` coordinates 9 self-contained section components (`GeneralSection`, `AppearanceSection`, `BehaviorSection`, `ShortcutsSection`, `SyncSection`, `AiSection`, `DataSection`, `PlusSection`, `AboutSection`). |
| **AI & Local MCP** | `src/lib/ai/*`, `src/lib/stores/ai.svelte.ts`, `src/lib/components/ai/AiAssistantDrawer.svelte`, `src-tauri/src/mcp_server.rs` | BYOK providers (`lmstudio`, `ollama`, `openai`, `gemini`, `anthropic`), context queries, action proposals, voice dictation, and Tauri local MCP HTTP server (default port `3847`). |
| **Encrypted Sync** | `src/lib/sync/*`, `src/lib/stores/sync.svelte.ts`, `src-tauri/src/sync_fs.rs`, `src-tauri/src/sync_http.rs` | Delta files + compacted snapshots (`COMPACT_EVERY_DELTAS = 25`), optional passphrase crypto, adapters for Local Folder, WebDAV, and Google Drive. |
| **i18n** | `src/lib/i18n/store.svelte.ts`, `src/lib/i18n/index.ts`, `src/lib/i18n/locales/*.json` | Per-locale JSON dictionaries (`es.json`, `en.json`) with typed `TranslationKey` and English fallback. Visual style `paper` maps to **Clásico / Classic**; `cards` maps to **Moderno / Modern**. |
| **Shared Styles & Utils** | `src/app.css`, `src/lib/utils.ts` | `--paper-line`, `.hover-scrollbar`, `.fade-bottom-overlay`, `scrollFade` Svelte action, `focusOnMount`, `cn`. |

---

## 2. Established UI & Platform Patterns

- **WebKit / Tauri Paper Lines**: Do NOT use `repeating-linear-gradient` for ruled lines in Classic (`paper`) mode — Mac WebKit drops 1px gradient lines during window resizing. Always render real DOM rows (`border-b border-(--paper-line)` with `h-8 sm:h-7` inside `flex-1 basis-0 min-h-0 overflow-hidden` on desktop `sm:block`).
- **Compact Hover Overlay Without Layout Shift**: In `TaskItem.svelte`, compact mode locks row height (`h-7` Classic / `h-6` Modern) and expands details inside an absolutely positioned hover card strictly bounded to **`inset-x-0 top-0 z-30`** (never negative `-inset-x-*`) paired with `overflow-x-hidden` on column scroll containers so no horizontal scrollbar appears.
- **Drag & Drop Ghost (`setDragImage`)**: In `TaskItem.svelte`, root tasks and untimed pills build a clean solid offscreen clone card on `dragstart` for `e.dataTransfer.setDragImage` so dragging compact/transparent items looks sharp across lists, days, and hourly blocks.
- **Task & List Drag Reordering**: Root tasks (`TaskItem.svelte` → `plannerStore.moveTaskRelativeTo`) split hover hit-zones into top/bottom edges (showing a `bg-primary` insertion line) vs middle zone (subtask nesting highlight); board lists (`ListsPanel.svelte`) split into left/right (or top/bottom on mobile) gap insertion lines instead of full-card borders.
- **Scroll-Safe Menus**: Use `bits-ui` `DropdownMenu` with `DropdownMenu.Portal` and `collisionPadding` (e.g., list actions in `ListsPanel.svelte`) when menus live inside `overflow-x-auto` or `overflow-y-auto` containers, and guard `onCloseAutoFocus` if transitioning into an inline rename `<input>`.
- **Outside-Click Menus (`TopNavbar.svelte`, `MobileNavPill.svelte`)**: Custom top/bottom popovers dismiss via `onpointerdown` on `<svelte:window>` rather than `onclick` so synchronous DOM replacement (like opening inline forms) doesn't trigger false outside-click dismissal.
- **Focus Styling**: Use clean border shifts (`focus:border-foreground/45`, `focus-within:border-foreground/30`) with `outline-none` on text inputs, textareas, and selects instead of heavy outer `ring` shadows.
- **Today Header Pill**: Day headers use the shared `DayHeaderTitle.svelte` component highlighting today's date with a compact pill (`bg-primary text-primary-foreground`) without leading dots so day titles align evenly.
- **Checkbox Colors**: `Checkbox` supports `variant="circle"` and `color` — colored circles fill solidly when unchecked and show a crisp white check at reduced opacity when checked.
- **WKWebView Post-Drag Resize Handles**: In `TimeBlockCard.svelte` / `WeekBlocksView.svelte`, resize handles handle both `PointerEvent` and `MouseEvent` (`mousedown`/`mousemove`/`mouseup`, with `-webkit-user-drag: none` and `touch-none`), because macOS WKWebView can skip the first `pointerdown` after an HTML5 drag-and-drop session.

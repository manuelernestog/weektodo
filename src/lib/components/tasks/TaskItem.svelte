<script lang="ts">
  import { onDestroy } from "svelte";
  import EllipsisVertical from "lucide-svelte/icons/ellipsis-vertical";
  import Pencil from "lucide-svelte/icons/pencil";
  import Trash2 from "lucide-svelte/icons/trash-2";
  import EventMarker from "./EventMarker.svelte";
  import TaskCheckbox from "./TaskCheckbox.svelte";
  import TaskMetaBadges from "./TaskMetaBadges.svelte";
  import { createTaskTouchDrag } from "./task-touch-drag";
  import LinkifiedText from "$lib/components/ui/LinkifiedText.svelte";
  import { formatDurationLabel, formatMinutes, formatTimeRange } from "$lib/domain/dates";
  import { hasLinks } from "$lib/domain/links";
  import type { Task } from "$lib/domain/types";
  import { t } from "$lib/i18n";
  import { plannerStore } from "$lib/stores/planner.svelte";
  import { uiStore } from "$lib/stores/ui.svelte";
  import { cn, focusOnMount } from "$lib/utils";

  interface Props {
    task: Task;
    subtasks?: Task[];
    compact?: boolean;
    comfortable?: boolean;
    onOpenDetail?: (taskId: string, focusSubtasks?: boolean) => void;
  }

  let { task, subtasks = [], compact = false, comfortable = false, onOpenDetail }: Props = $props();

  function openTask(focusSubtasks = false) {
    if (justTouchDragged) return;
    if (onOpenDetail) {
      onOpenDetail(task.id, focusSubtasks);
      return;
    }
    uiStore.openTaskDetail(task.id, focusSubtasks);
  }

  type DropMode = "before" | "inside" | "after";

  let isEditing = $state(false);
  let editTitle = $state("");
  let dropPosition = $state<DropMode | null>(null);
  let subtaskPreviewOpen = $state(false);
  let isTouchDragging = $state(false);
  let justTouchDragged = false;
  let mobileMenuOpen = $state(false);

  const touchDrag = createTaskTouchDrag({
    getTaskId: () => task.id,
    getTaskTitle: () => task.title,
    isRoot: () => isRoot,
    isEditing: () => isEditing,
    setIsTouchDragging: (val) => (isTouchDragging = val),
    getIsTouchDragging: () => isTouchDragging,
    setJustTouchDragged: (val) => (justTouchDragged = val),
  });

  $effect(() => {
    if (!mobileMenuOpen || typeof window === "undefined") return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest("[data-task-mobile-menu]")) {
        mobileMenuOpen = false;
      }
    };
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") mobileMenuOpen = false;
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeydown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeydown);
    };
  });

  onDestroy(() => {
    isTouchDragging = false;
    touchDrag.clear();
  });

  const effectiveDropPosition = $derived(
    dropPosition ??
      (uiStore.touchDropTarget?.type === "task" && uiStore.touchDropTarget.taskId === task.id
        ? uiStore.touchDropTarget.position
        : null),
  );

  const isRoot = $derived(task.parentId === null);
  const isHovered = $derived(uiStore.hoveredTaskId === task.id && !uiStore.draggingTaskId);
  const isPaper = $derived(uiStore.uiStyle === "paper");
  const isCompactView = $derived(!comfortable && isRoot && (compact || uiStore.compactTasks));
  const isFloatingCompact = $derived(isCompactView && !isEditing);
  const shortTimeLabel = $derived(task.startMinute !== null ? formatMinutes(task.startMinute, uiStore.timeFormat) : null);
  const timeBadge = $derived(
    task.startMinute !== null ? formatTimeRange(task.startMinute, task.durationMinutes, uiStore.timeFormat) : null,
  );
  const durationBadge = $derived(
    task.startMinute === null && task.durationMinutes ? formatDurationLabel(task.durationMinutes) : null,
  );
  const linkedInfo = $derived.by(() => {
    if (task.linkedListId) {
      const name = plannerStore.getListTitleById(task.linkedListId);
      const prog = plannerStore.getListProgress(task.linkedListId);
      const count = uiStore.hideCompleted ? `${prog.total - prog.completed}` : `${prog.completed}/${prog.total}`;
      return name ? { count, tooltip: `${name} · ${count}`, type: "list" as const } : null;
    }
    if (task.linkedSpaceId) {
      const name = plannerStore.getSpaceTitleById(task.linkedSpaceId);
      const prog = plannerStore.getSpaceProgress(task.linkedSpaceId);
      const count = uiStore.hideCompleted ? `${prog.total - prog.completed}` : `${prog.completed}/${prog.total}`;
      return name ? { count, tooltip: `${name} · ${count}`, type: "space" as const } : null;
    }
    return null;
  });
  const hasMeta = $derived(
    Boolean(
      timeBadge ||
        durationBadge ||
        linkedInfo ||
        task.notes ||
        task.recurrenceId ||
        task.reminderAt !== null ||
        (isRoot && subtasks.length > 0),
    ),
  );

  function canAcceptAsSubtask(draggedId: string | null): boolean {
    if (!uiStore.dragToSubtask) return false;
    if (!isRoot || !draggedId || draggedId === task.id) return false;
    if (task.kind === "event") return false;
    if (plannerStore.getTaskByIdFromCache(draggedId)?.kind === "event") return false;
    if (task.linkedListId || task.linkedSpaceId) return false;
    if (plannerStore.hasSubtasks(draggedId)) return false;
    if (subtasks.some((s) => s.id === draggedId)) return false;
    return true;
  }

  function canReorderHere(draggedId: string | null): boolean {
    return Boolean(isRoot && draggedId && draggedId !== task.id && (task.listId !== null || task.scheduledDate !== null));
  }

  function resolveDropMode(event: DragEvent, draggedId: string | null): DropMode | null {
    if (!isRoot || !draggedId || draggedId === task.id) return null;
    const allowNest = canAcceptAsSubtask(draggedId);
    const allowReorder = canReorderHere(draggedId);
    if (!allowNest && !allowReorder) return null;
    if (!allowReorder) return "inside";

    const el = event.currentTarget;
    if (!(el instanceof HTMLElement)) return allowNest ? "inside" : "after";
    const rect = el.getBoundingClientRect();
    const ratioY = (event.clientY - rect.top) / Math.max(1, rect.height);

    if (allowNest) {
      if (ratioY < 0.34) return "before";
      if (ratioY > 0.66) return "after";
      return "inside";
    }
    return ratioY < 0.5 ? "before" : "after";
  }

  function handleDragStart(event: DragEvent) {
    if (isEditing) {
      event.preventDefault();
      return;
    }
    event.stopPropagation();
    uiStore.setDraggingTask(task.id, { x: event.clientX, y: event.clientY });
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", task.id);
      const el = event.currentTarget;
      if (typeof document !== "undefined" && el instanceof HTMLElement) {
        const rect = el.getBoundingClientRect();
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll("[data-task-actions]").forEach((n) => n.remove());
        clone.querySelectorAll("[data-task-short-time]").forEach((n) => n.remove());
        clone.querySelectorAll("[data-task-meta]").forEach((n) => {
          n.classList.remove("hidden");
          n.classList.add("flex");
        });
        clone.querySelectorAll("[data-task-title]").forEach((n) => {
          n.classList.remove("truncate");
          (n as HTMLElement).style.whiteSpace = "normal";
          (n as HTMLElement).style.overflow = "visible";
        });
        clone.style.cssText = `position:fixed;left:-9999px;top:0;width:${Math.max(150, Math.round(rect.width))}px;margin:0;background:var(--card);color:var(--card-foreground);border:1px solid var(--border);border-radius:6px;padding:6px 8px;box-shadow:0 6px 18px rgba(0,0,0,0.14);pointer-events:none;z-index:9999;`;
        document.body.appendChild(clone);
        event.dataTransfer.setDragImage(clone, 18, 16);
        requestAnimationFrame(() => clone.remove());
      }
    }
  }

  function handleDragEnd() {
    uiStore.setDraggingTask(null);
    dropPosition = null;
  }

  function handleDragOver(event: DragEvent) {
    const mode = resolveDropMode(event, uiStore.draggingTaskId);
    if (!mode) {
      dropPosition = null;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    dropPosition = mode;
  }

  function handleDragLeave(event: DragEvent) {
    if (event.currentTarget instanceof HTMLElement && event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    dropPosition = null;
  }

  async function handleDrop(event: DragEvent) {
    const draggedId = event.dataTransfer?.getData("text/plain") || uiStore.draggingTaskId;
    const mode = resolveDropMode(event, draggedId) ?? dropPosition;
    dropPosition = null;
    if (!mode || !draggedId) return;
    event.preventDefault();
    event.stopPropagation();
    uiStore.setDraggingTask(null);
    if (mode === "inside") {
      await plannerStore.moveTaskToSubtask(draggedId, task.id);
    } else {
      await plannerStore.moveTaskRelativeTo(draggedId, task.id, mode);
    }
  }

  function handleLinkedBadgeClick(event: MouseEvent) {
    event.stopPropagation();
    if (task.linkedSpaceId && typeof window !== "undefined" && window.innerWidth >= 640 && uiStore.layoutMode === "split") {
      void plannerStore.setActiveSpace(task.linkedSpaceId);
      return;
    }
    uiStore.openTaskDetail(task.id);
  }

  function startEditing() {
    editTitle = task.title;
    isEditing = true;
  }

  async function saveEdit() {
    const trimmed = editTitle.replace(/[\r\n]+/g, " ").trim();
    isEditing = false;
    if (!trimmed || trimmed === task.title) return;
    await plannerStore.updateTaskTitle(task.id, trimmed);
  }

  function handleEditKeydown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      void saveEdit();
    } else if (event.key === "Escape") {
      isEditing = false;
    }
  }

  function requestDelete() {
    if (task.recurrenceId) {
      uiStore.requestRecurringDelete(task.id);
    } else {
      void plannerStore.deleteTask(task.id);
    }
  }
</script>

{#if !isRoot}
  <div
    draggable={!isEditing}
    ondragstart={handleDragStart}
    ondragend={handleDragEnd}
    role="listitem"
    class={cn(
      "group/sub flex items-center gap-1.5 rounded px-1 py-0.5 text-xs transition-colors hover:bg-muted/45",
      task.completed && "text-muted-foreground",
    )}
  >
    <TaskCheckbox
      color={task.color}
      checked={task.completed}
      onCheckedChange={(val) => {
        void plannerStore.toggleTask(task.id, Boolean(val));
      }}
      class="size-[12px] shrink-0"
    />

    {#if isEditing}
      <textarea
        rows={1}
        bind:value={editTitle}
        onblur={() => void saveEdit()}
        onkeydown={handleEditKeydown}
        use:focusOnMount
        class="min-w-0 h-[1.375em] flex-1 resize-none overflow-hidden whitespace-nowrap border-0 bg-transparent p-0 text-inherit leading-snug outline-none"
      ></textarea>
    {:else}
      <button
        type="button"
        onclick={() => openTask()}
        class={cn(
          "min-w-0 flex-1 truncate text-left leading-snug cursor-pointer",
          task.completed && "line-through opacity-75",
        )}
      >
        {task.title}
      </button>
      <div class="hidden shrink-0 items-center gap-0.5 group-hover/sub:flex group-focus-within/sub:flex">
        <button
          type="button"
          title={t("rename")}
          aria-label={t("rename")}
          onclick={startEditing}
          class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
        >
          <Pencil class="size-2.5" />
        </button>
        <button
          type="button"
          title={t("delete")}
          aria-label={t("delete")}
          onclick={() => void plannerStore.deleteTask(task.id)}
          class="rounded p-0.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
        >
          <Trash2 class="size-2.5" />
        </button>
      </div>
    {/if}
  </div>
{:else}
  <div
    data-task-item-id={task.id}
    data-task-can-nest={canAcceptAsSubtask(uiStore.draggingTaskId) ? "1" : "0"}
    data-hovered={isHovered ? "true" : undefined}
    class={cn(
      "group/task relative",
      isCompactView && (compact && !isPaper ? "h-7 sm:h-6" : "h-9 sm:h-7"),
      isPaper && !compact && "border-b border-(--paper-line)",
      effectiveDropPosition === "inside" && "rounded-md bg-primary/10 ring-1 ring-inset ring-primary/50",
    )}
  >
    {#if effectiveDropPosition === "before"}
      <div aria-hidden="true" class="pointer-events-none absolute -top-[1px] inset-x-0.5 z-40 flex items-center opacity-90">
        <span class="-ml-0.5 size-1.5 shrink-0 rounded-full bg-primary"></span>
        <span class="h-[2px] flex-1 rounded-full bg-primary"></span>
      </div>
    {:else if effectiveDropPosition === "after"}
      <div
        aria-hidden="true"
        class="pointer-events-none absolute -bottom-[1px] inset-x-0.5 z-40 flex items-center opacity-90"
      >
        <span class="-ml-0.5 size-1.5 shrink-0 rounded-full bg-primary"></span>
        <span class="h-[2px] flex-1 rounded-full bg-primary"></span>
      </div>
    {/if}
    <div
      draggable={!isEditing && !uiStore.isMobile}
      oncontextmenu={(e) => {
        if (isTouchDragging || touchDrag.isPending()) e.preventDefault();
      }}
      onpointerdown={touchDrag.onPointerDown}
      onpointerenter={(e) => {
        if (e.pointerType === "mouse" && !uiStore.draggingTaskId) {
          uiStore.setHoveredTask(task.id, "enter");
        }
      }}
      onpointermove={(e) => {
        touchDrag.onPointerMove(e);
        if (
          e.pointerType === "mouse" &&
          !uiStore.draggingTaskId &&
          (uiStore.hoveredTaskId !== task.id || uiStore.awaitingPostDragMove)
        ) {
          uiStore.setHoveredTask(task.id, "move", { x: e.clientX, y: e.clientY });
        }
      }}
      onpointerleave={(e) => {
        if (e.pointerType === "mouse" && uiStore.hoveredTaskId === task.id) {
          uiStore.setHoveredTask(null);
        }
      }}
      onpointerup={() => void touchDrag.finish()}
      onpointercancel={() => void touchDrag.finish()}
      ondragstart={handleDragStart}
      ondragend={handleDragEnd}
      ondragenter={handleDragOver}
      ondragover={handleDragOver}
      ondragleave={handleDragLeave}
      ondrop={(e) => void handleDrop(e)}
      role="listitem"
      class={cn(
        "relative flex items-start gap-2 rounded-md border border-transparent px-1.5 transition-[background-color,border-color,box-shadow]",
        !isEditing && "select-none sm:select-auto",
        isCompactView
          ? cn(
              compact && !isPaper
                ? "min-h-7 py-1 text-[13px] sm:min-h-6 sm:py-0.5 sm:text-xs"
                : "min-h-9 py-2 text-sm sm:min-h-7 sm:py-1 sm:text-[12.5px]",
              isFloatingCompact &&
                cn(
                  "group-data-[hovered=true]/task:absolute group-data-[hovered=true]/task:inset-x-0 group-data-[hovered=true]/task:top-0 group-data-[hovered=true]/task:z-30 group-data-[hovered=true]/task:border-border group-data-[hovered=true]/task:bg-card group-data-[hovered=true]/task:shadow-sm group-has-[:focus-visible]/task:absolute group-has-[:focus-visible]/task:inset-x-0 group-has-[:focus-visible]/task:top-0 group-has-[:focus-visible]/task:z-30 group-has-[:focus-visible]/task:border-border group-has-[:focus-visible]/task:bg-card group-has-[:focus-visible]/task:shadow-sm",
                  subtaskPreviewOpen && "absolute inset-x-0 top-0 z-30 border-border bg-card shadow-sm",
                  compact && !isPaper
                    ? cn("group-data-[hovered=true]/task:pb-1 group-has-[:focus-visible]/task:pb-1", subtaskPreviewOpen && "pb-1")
                    : cn("group-data-[hovered=true]/task:pb-1.5 group-has-[:focus-visible]/task:pb-1.5", subtaskPreviewOpen && "pb-1.5"),
                ),
            )
          : comfortable
            ? "py-2 text-sm group-data-[hovered=true]/task:border-border group-data-[hovered=true]/task:bg-card group-data-[hovered=true]/task:shadow-xs"
            : "py-2 text-sm sm:py-1 sm:text-[13px] group-data-[hovered=true]/task:border-border group-data-[hovered=true]/task:bg-card group-data-[hovered=true]/task:shadow-xs",
        task.completed && "text-muted-foreground",
        isTouchDragging && "touch-none opacity-40",
      )}
    >
      <div class="flex h-[1.375em] shrink-0 items-center">
        {#if task.kind === "event"}
          <EventMarker color={task.color} class={cn("size-[13px] sm:size-[12px]", comfortable && "size-3.5 sm:size-3.5")} />
        {:else}
          <TaskCheckbox
            color={task.color}
            checked={task.completed}
            onCheckedChange={(val) => {
              void plannerStore.toggleTask(task.id, Boolean(val));
            }}
            class={cn(
              "size-[13px] shrink-0 sm:size-[12px]",
              compact && "size-[12px]",
              comfortable && "size-3.5 sm:size-3.5",
            )}
          />
        {/if}
      </div>

      <div class="min-w-0 flex-1">
        {#if isEditing}
          <textarea
            rows={1}
            bind:value={editTitle}
            onblur={() => void saveEdit()}
            onkeydown={handleEditKeydown}
            use:focusOnMount
            class="block h-[1.375em] w-full resize-none overflow-hidden whitespace-nowrap border-0 bg-transparent p-0 text-inherit leading-snug outline-none"
          ></textarea>
        {:else}
          <div class="flex items-start justify-between gap-1.5">
            {#if hasLinks(task.title)}
              <div
                role="presentation"
                data-task-title
                onclick={() => openTask()}
                class={cn(
                  "min-w-0 flex-1 text-left leading-snug cursor-pointer",
                  isFloatingCompact
                    ? "truncate group-data-[hovered=true]/task:whitespace-normal group-data-[hovered=true]/task:overflow-visible group-data-[hovered=true]/task:break-words group-has-[:focus-visible]/task:whitespace-normal group-has-[:focus-visible]/task:overflow-visible group-has-[:focus-visible]/task:break-words"
                    : "break-words",
                  task.completed && "line-through opacity-75",
                )}
              >
                <LinkifiedText text={task.title} />
              </div>
            {:else}
              <button
                type="button"
                data-task-title
                onclick={() => openTask()}
                class={cn(
                  "min-w-0 flex-1 text-left leading-snug cursor-pointer",
                  isFloatingCompact
                    ? "truncate group-data-[hovered=true]/task:whitespace-normal group-data-[hovered=true]/task:overflow-visible group-data-[hovered=true]/task:break-words group-has-[:focus-visible]/task:whitespace-normal group-has-[:focus-visible]/task:overflow-visible group-has-[:focus-visible]/task:break-words"
                    : "break-words",
                  task.completed && "line-through opacity-75",
                )}
              >
                {task.title}
              </button>
            {/if}
            {#if isFloatingCompact && shortTimeLabel}
              <span
                data-task-short-time
                class="shrink-0 self-center font-mono text-[11px] leading-none text-muted-foreground tabular-nums group-data-[hovered=true]/task:hidden group-has-[:focus-visible]/task:hidden"
              >
                {shortTimeLabel}
              </span>
            {/if}
            <div
              data-task-actions
              class="hidden shrink-0 items-center gap-0.5 pt-[2px] sm:group-data-[hovered=true]/task:flex sm:group-has-[:focus-visible]/task:flex"
            >
              <button
                type="button"
                title={t("rename")}
                aria-label={t("rename")}
                onclick={startEditing}
                class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <Pencil class="size-3" />
              </button>
              <button
                type="button"
                title={t("delete")}
                aria-label={t("delete")}
                onclick={requestDelete}
                class="rounded p-0.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
              >
                <Trash2 class="size-3" />
              </button>
            </div>
            {#if comfortable}
              <div data-task-mobile-menu class="relative shrink-0 sm:hidden">
                <button
                  type="button"
                  aria-label={t("moreOptions")}
                  aria-expanded={mobileMenuOpen}
                  onclick={(e) => {
                    e.stopPropagation();
                    mobileMenuOpen = !mobileMenuOpen;
                  }}
                  class={cn(
                    "inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer",
                    mobileMenuOpen && "bg-accent text-foreground",
                  )}
                >
                  <EllipsisVertical class="size-3.5" />
                </button>
                {#if mobileMenuOpen}
                  <!-- svelte-ignore a11y_click_events_have_key_events -->
                  <div
                    role="menu"
                    tabindex="-1"
                    onclick={(e) => e.stopPropagation()}
                    class="absolute right-0 top-full z-40 mt-1 w-40 rounded-xl border bg-popover p-1 text-popover-foreground shadow-md"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onclick={() => {
                        mobileMenuOpen = false;
                        startEditing();
                      }}
                      class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-accent cursor-pointer"
                    >
                      <Pencil class="size-3.5 text-muted-foreground" />
                      <span>{t("rename")}</span>
                    </button>
                    <div class="my-1 border-t border-border/60"></div>
                    <button
                      type="button"
                      role="menuitem"
                      onclick={() => {
                        mobileMenuOpen = false;
                        requestDelete();
                      }}
                      class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-destructive transition-colors hover:bg-destructive/15 cursor-pointer"
                    >
                      <Trash2 class="size-3.5" />
                      <span>{t("delete")}</span>
                    </button>
                  </div>
                {/if}
              </div>
            {/if}
          </div>
        {/if}

        {#if !isEditing && hasMeta}
          <TaskMetaBadges
            {task}
            {subtasks}
            {timeBadge}
            {durationBadge}
            {linkedInfo}
            {isFloatingCompact}
            bind:subtaskPreviewOpen
            onLinkedBadgeClick={handleLinkedBadgeClick}
            onOpenSubtasks={() => openTask(true)}
          />
        {/if}
      </div>
    </div>
  </div>
{/if}

<script lang="ts">
  import { getContext } from "svelte";
  import Bell from "lucide-svelte/icons/bell";
  import FileText from "lucide-svelte/icons/file-text";
  import Kanban from "lucide-svelte/icons/kanban";
  import List from "lucide-svelte/icons/list";
  import Pencil from "lucide-svelte/icons/pencil";
  import Repeat from "lucide-svelte/icons/repeat";
  import Trash2 from "lucide-svelte/icons/trash-2";
  import SubtaskPreviewBadge from "$lib/components/tasks/SubtaskPreviewBadge.svelte";
  import TaskCheckbox from "$lib/components/tasks/TaskCheckbox.svelte";
  import { formatMinutes, formatTimeRange } from "$lib/domain/dates";
  import type { BlockLayout } from "$lib/domain/block-layout";
  import type { Task } from "$lib/domain/types";
  import { t } from "$lib/i18n";
  import { plannerStore } from "$lib/stores/planner.svelte";
  import { uiStore } from "$lib/stores/ui.svelte";
  import { cn, focusOnMount } from "$lib/utils";

  interface Props {
    block: Task;
    dayIsToday: boolean;
    hourHeightPx: number;
    effectiveStartHour: number;
    nowMinutes: number;
    isPaper: boolean;
    isResizing: boolean;
    previewStart: number | null;
    previewDuration: number | null;
    hoveringHandle: boolean;
    layout?: BlockLayout;
    onHandleEnter: (blockId: string) => void;
    onHandleLeave: (blockId: string) => void;
    onStartResize: (event: PointerEvent | MouseEvent, block: Task, edge: "top" | "bottom", hourHeightPx: number) => void;
    onTouchDragStart?: (event: PointerEvent, block: Task, hourHeightPx: number) => void;
    onDragStart: (event: DragEvent, taskId: string) => void;
    onClick: (block: Task) => void;
    onOpenLinked: (event: MouseEvent, block: Task) => void;
  }

  let {
    block,
    dayIsToday,
    hourHeightPx,
    effectiveStartHour,
    nowMinutes,
    isPaper,
    isResizing,
    previewStart,
    previewDuration,
    hoveringHandle,
    layout,
    onHandleEnter,
    onHandleLeave,
    onStartResize,
    onTouchDragStart,
    onDragStart,
    onClick,
    onOpenLinked,
  }: Props = $props();

  const linkedProg = $derived.by(() => {
    if (block.linkedListId) {
      const name = plannerStore.getListTitleById(block.linkedListId);
      const prog = plannerStore.getListProgress(block.linkedListId);
      const count = uiStore.hideCompleted ? `${prog.total - prog.completed}` : `${prog.completed}/${prog.total}`;
      return { ...prog, count, tooltip: name ? `${name} · ${count}` : t("openLinked") };
    }
    if (block.linkedSpaceId) {
      const name = plannerStore.getSpaceTitleById(block.linkedSpaceId);
      const prog = plannerStore.getSpaceProgress(block.linkedSpaceId);
      const count = uiStore.hideCompleted ? `${prog.total - prog.completed}` : `${prog.completed}/${prog.total}`;
      return { ...prog, count, tooltip: name ? `${name} · ${count}` : t("openLinked") };
    }
    return null;
  });

  const subtasks = $derived(plannerStore.getSubtasksFromCache(block.id));
  const hasBlockIcons = $derived(
    Boolean(block.recurrenceId || block.reminderAt !== null || block.notes || subtasks.length > 0 || linkedProg),
  );

  let isEditing = $state(false);
  let editTitle = $state("");

  function startEditing(event: MouseEvent) {
    event.stopPropagation();
    isEditing = true;
    editTitle = block.title;
  }

  async function saveEdit() {
    if (!isEditing) return;
    isEditing = false;
    const trimmed = editTitle.trim();
    if (!trimmed || trimmed === block.title) return;
    await plannerStore.updateTaskTitle(block.id, trimmed);
  }

  function handleEditKeydown(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      (event.currentTarget as HTMLInputElement).blur();
    } else if (event.key === "Escape") {
      isEditing = false;
      editTitle = block.title;
    }
  }

  const isPrintMode = getContext<boolean>("printPreview") ?? false;
  const displayStart = $derived(isResizing && previewStart !== null ? previewStart : (block.startMinute ?? 0));
  const displayDur = $derived(isResizing && previewDuration !== null ? previewDuration : block.durationMinutes);
  const effectiveDur = $derived(displayDur && displayDur > 0 ? displayDur : 60);
  const isCurrentBlock = $derived(
    !isPrintMode &&
      dayIsToday &&
      !block.completed &&
      nowMinutes >= displayStart &&
      nowMinutes < displayStart + effectiveDur,
  );

  const cardHeightPx = $derived(Math.max(hourHeightPx < 36 ? 22 : 24, (effectiveDur / 60) * hourHeightPx));
  const isDenseCard = $derived(cardHeightPx < 42);
  const isUltraDenseCard = $derived(cardHeightPx <= 24);
  const maxTitleLines = $derived.by(() => {
    const reservedPx = 12 + 14 + (hasBlockIcons ? 18 : 0);
    const availablePx = Math.max(15, cardHeightPx - reservedPx);
    return Math.max(1, Math.floor(availablePx / 15));
  });

  const isOverlapping = $derived(layout?.isOverlapping ?? false);
  const isDragActive = $derived(Boolean(uiStore.draggingTaskId));
  let isSelfDragHidden = $state(false);

  $effect(() => {
    if (uiStore.draggingTaskId === block.id) {
      const raf = requestAnimationFrame(() => {
        isSelfDragHidden = true;
      });
      return () => cancelAnimationFrame(raf);
    }
    isSelfDragHidden = false;
  });

  const passThroughPointer = $derived(
    (isDragActive && uiStore.draggingTaskId !== block.id) || isSelfDragHidden,
  );

  const cardStyle = $derived.by(() => {
    const offsetMin = Math.max(0, displayStart - effectiveStartHour * 60);
    const top = (offsetMin / 60) * hourHeightPx;
    const borderColor = isCurrentBlock ? null : block.color;
    const colorRule = borderColor ? `--block-color: ${borderColor};` : "";
    let positionRule = "";
    if (layout && layout.isOverlapping) {
      const gutterPx = isPaper ? 0 : 4;
      const z = isResizing ? 50 : layout.zIndex;
      positionRule = `left: calc(${gutterPx}px + (100% - ${gutterPx * 2}px) * ${layout.leftPct / 100}); width: calc((100% - ${gutterPx * 2}px) * ${layout.widthPct / 100} - ${layout.gapRightPx}px); z-index: ${z};`;
    } else if (isResizing) {
      positionRule = "z-index: 50;";
    }
    return `top: ${top}px; height: ${cardHeightPx}px; ${positionRule} ${colorRule}`;
  });
</script>

{#snippet blockIcons()}
  {#if block.recurrenceId}
    <span title={t("repeat")} class="inline-flex items-center">
      <Repeat class="size-2.5" />
    </span>
  {/if}
  {#if block.reminderAt !== null}
    <span title={t("reminder")} class="inline-flex items-center">
      <Bell class="size-2.5" />
    </span>
  {/if}
  {#if block.notes}
    <span title={t("hasNotes")} class="inline-flex items-center">
      <FileText class="size-2.5" />
    </span>
  {/if}
  {#if subtasks.length > 0}
    <SubtaskPreviewBadge
      {subtasks}
      iconClass="size-2.5"
      triggerClass={cn(
        "gap-0.5 py-0.5 leading-tight",
        isCurrentBlock
          ? "hover:bg-primary-foreground/20 hover:text-primary-foreground"
          : "hover:bg-foreground/7 hover:text-foreground",
      )}
      onOpenSubtasks={() => uiStore.openTaskDetail(block.id, true)}
    />
  {/if}
  {@render linkedBadge()}
{/snippet}

{#snippet linkedBadge()}
  {#if linkedProg}
    <button
      type="button"
      title={linkedProg.tooltip}
      onclick={(e) => onOpenLinked(e, block)}
      class={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] leading-tight cursor-pointer",
        isCurrentBlock
          ? "text-primary-foreground hover:bg-primary-foreground/20"
          : "text-foreground/85 hover:bg-foreground/7 hover:text-foreground",
      )}
    >
      {#if block.linkedListId}
        <List class="size-2.5" />
      {:else}
        <Kanban class="size-2.5" />
      {/if}
      <span class="font-mono tabular-nums">{linkedProg.count}</span>
    </button>
  {/if}
{/snippet}

{#snippet resizeHandle(edge: "top" | "bottom")}
  <div
    role="presentation"
    draggable="false"
    style="-webkit-user-drag: none;"
    ondragstart={(e) => {
      e.preventDefault();
      e.stopPropagation();
    }}
    onmousedown={(e) => onStartResize(e, block, edge, hourHeightPx)}
    onpointerenter={() => onHandleEnter(block.id)}
    onpointermove={() => {
      if (!hoveringHandle) onHandleEnter(block.id);
    }}
    onpointerleave={() => onHandleLeave(block.id)}
    onpointerdown={(e) => {
      e.stopPropagation();
      onStartResize(e, block, edge, hourHeightPx);
    }}
    onclick={(e) => e.stopPropagation()}
    class={cn(
      "absolute inset-x-0 z-10 flex cursor-ns-resize touch-none items-center justify-center transition-opacity",
      edge === "bottom"
        ? "opacity-75 sm:opacity-0 sm:group-hover/block:opacity-100"
        : "opacity-0 sm:group-hover/block:opacity-100",
      cardHeightPx < 32
        ? edge === "bottom"
          ? "h-2.5 sm:h-1.5"
          : "h-1.5"
        : edge === "bottom"
          ? "h-3 sm:h-2"
          : "h-2",
      edge === "top" ? "top-0" : "bottom-0",
    )}
  >
    <span
      class={cn(
        "h-0.5 w-6 rounded-full",
        isCurrentBlock ? "bg-primary-foreground/60" : "bg-muted-foreground/50",
      )}
    ></span>
  </div>
{/snippet}

{#snippet blockActions()}
  {#if !isResizing}
    <div
      data-block-actions
      class="-my-px hidden shrink-0 items-center gap-0.5 sm:group-hover/block:flex sm:group-focus-within/block:flex"
    >
      <button
        type="button"
        title={t("rename")}
        aria-label={t("rename")}
        onclick={startEditing}
        class={cn(
          "rounded p-0.5 cursor-pointer",
          isCurrentBlock
            ? "text-primary-foreground/80 hover:bg-primary-foreground/20 hover:text-primary-foreground"
            : "text-muted-foreground hover:bg-foreground/7 hover:text-foreground",
        )}
      >
        <Pencil class="size-3" />
      </button>
      <button
        type="button"
        title={t("delete")}
        aria-label={t("delete")}
        onclick={(e) => {
          e.stopPropagation();
          if (block.recurrenceId) {
            uiStore.requestRecurringDelete(block.id);
          } else {
            void plannerStore.deleteTask(block.id);
          }
        }}
        class={cn(
          "rounded p-0.5 cursor-pointer",
          isCurrentBlock
            ? "text-primary-foreground/80 hover:bg-primary-foreground/20 hover:text-primary-foreground"
            : "text-muted-foreground hover:bg-destructive/15 hover:text-destructive",
        )}
      >
        <Trash2 class="size-3" />
      </button>
    </div>
  {/if}
{/snippet}

{#if block.startMinute !== null}
  <div
    data-print-task
    data-colored={Boolean(block.color && !isCurrentBlock) || undefined}
    data-completed={block.completed || undefined}
    data-overlapping={isOverlapping || undefined}
    role="button"
    tabindex="0"
    draggable={!isResizing && !hoveringHandle && !isEditing}
    onpointerdown={(e) => {
      if (e.pointerType !== "mouse" && !isEditing) {
        onTouchDragStart?.(e, block, hourHeightPx);
      }
    }}
    ondragstart={(e) => onDragStart(e, block.id)}
    ondragend={() => uiStore.setDraggingTask(null)}
    onclick={(e) => {
      e.stopPropagation();
      onClick(block);
    }}
    onkeydown={(e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onClick(block);
      }
    }}
    style={cardStyle}
    class={cn(
      "group/block absolute z-20 flex flex-col overflow-hidden border px-2 text-left backdrop-blur-xs transition-colors cursor-pointer select-none hover:z-40! focus-within:z-40!",
      passThroughPointer && "pointer-events-none",
      isSelfDragHidden && "opacity-45",
      isDenseCard ? "justify-center py-0.5" : "py-1.5",
      !isOverlapping && (isPaper ? "inset-x-0" : "inset-x-1"),
      isPaper ? "rounded-sm" : "rounded-md",
      isOverlapping && !isResizing && "outline-[1.5px] outline-background outline-offset-0",
      isCurrentBlock
        ? isOverlapping
          ? "border-primary bg-primary text-primary-foreground shadow-xs hover:bg-primary"
          : "border-primary bg-primary/92 text-primary-foreground shadow-xs hover:bg-primary"
        : block.color
          ? block.completed
            ? "text-muted-foreground"
            : ""
          : block.completed
            ? isOverlapping
              ? "border-border/65 bg-muted/92 text-muted-foreground hover:bg-muted"
              : "border-border/65 bg-muted/65 text-muted-foreground hover:bg-muted/85"
            : isOverlapping
              ? "border-border/85 bg-secondary/95 hover:border-foreground/30 hover:bg-secondary"
              : "border-border/85 bg-secondary/78 hover:border-foreground/30 hover:bg-secondary/92",
      isResizing && "ring-1 ring-primary touch-none",
    )}
  >
    {@render resizeHandle("top")}

    <div
      class={cn(
        "flex min-w-0 gap-1.5",
        isDenseCard ? "items-center" : "items-start",
        block.completed && "opacity-65",
      )}
    >
      {#if block.kind !== "event"}
        <div role="presentation" onclick={(e) => e.stopPropagation()} class={cn("shrink-0", !isDenseCard && "mt-0.5")}>
          <TaskCheckbox
            color={block.color}
            checked={block.completed}
            onCheckedChange={(val) => void plannerStore.toggleTask(block.id, Boolean(val))}
            class={cn(
              "size-3",
              isCurrentBlock &&
                !block.color &&
                "border-primary-foreground/75 data-[state=checked]:border-primary-foreground/75 data-[state=checked]:bg-transparent data-[state=checked]:text-primary-foreground",
            )}
          />
        </div>
      {/if}
      <div class="min-w-0 flex-1">
        {#if isEditing}
          <input
            type="text"
            bind:value={editTitle}
            onblur={() => void saveEdit()}
            onkeydown={handleEditKeydown}
            onclick={(e) => e.stopPropagation()}
            use:focusOnMount
            class="w-full rounded border border-input bg-background px-1.5 py-0.5 text-xs text-foreground outline-none focus:border-foreground/45"
          />
        {:else if isDenseCard}
          <div class="flex min-h-4 items-center gap-1.5">
            <span
              class={cn(
                "min-w-0 flex-1 truncate font-medium leading-tight",
                isUltraDenseCard ? "text-[11px]" : "text-xs",
                block.completed && "line-through",
              )}
            >
              {block.title}
            </span>
            <div
              class={cn(
                "flex shrink-0 items-center gap-1.5 font-mono text-[10px] leading-none tabular-nums",
                !isResizing && "sm:group-hover/block:hidden sm:group-focus-within/block:hidden",
                isCurrentBlock ? "text-primary-foreground/80" : "text-muted-foreground",
              )}
            >
              <span>{formatMinutes(displayStart, uiStore.timeFormat)}</span>
              {@render blockIcons()}
            </div>
            {@render blockActions()}
          </div>
        {:else}
          <div class="flex min-h-4 items-start justify-between gap-1.5">
            <div
              style={maxTitleLines > 1
                ? `display: -webkit-box; -webkit-line-clamp: ${maxTitleLines}; -webkit-box-orient: vertical; overflow: hidden;`
                : undefined}
              class={cn(
                "min-w-0 flex-1 text-xs font-medium leading-tight",
                maxTitleLines === 1 ? "truncate" : "break-words",
              )}
            >
              <span class={cn(block.completed && "line-through")}>
                {block.title}
              </span>
            </div>
            {@render blockActions()}
          </div>
          <div
            class={cn(
              "mt-1 font-mono text-[10px] leading-none tabular-nums",
              isCurrentBlock ? "text-primary-foreground/80" : "text-muted-foreground",
            )}
          >
            <span>{formatTimeRange(displayStart, displayDur, uiStore.timeFormat)}</span>
          </div>
          {#if hasBlockIcons}
            <div
              class={cn(
                "mt-1.5 flex flex-wrap items-center gap-2 text-[10px] leading-none",
                isCurrentBlock ? "text-primary-foreground/80" : "text-muted-foreground",
              )}
            >
              {@render blockIcons()}
            </div>
          {/if}
        {/if}
      </div>
    </div>

    {@render resizeHandle("bottom")}
  </div>
{/if}

<style>
  [data-colored] {
    border-color: color-mix(in srgb, var(--block-color) 28%, var(--border));
    border-left-color: var(--block-color);
    border-left-width: 3px;
    background-color: color-mix(in srgb, var(--block-color) 13%, color-mix(in srgb, var(--background) 85%, transparent));
  }

  [data-colored]:hover {
    border-color: color-mix(in srgb, var(--block-color) 42%, var(--border));
    border-left-color: var(--block-color);
    background-color: color-mix(in srgb, var(--block-color) 20%, color-mix(in srgb, var(--background) 92%, transparent));
  }

  [data-colored][data-overlapping] {
    background-color: color-mix(in srgb, var(--block-color) 15%, var(--background));
  }

  [data-colored][data-overlapping]:hover {
    background-color: color-mix(in srgb, var(--block-color) 22%, var(--background));
  }

  [data-colored][data-completed] {
    border-color: color-mix(in srgb, var(--block-color) 18%, var(--border));
    border-left-color: color-mix(in srgb, var(--block-color) 45%, var(--border));
    background-color: color-mix(in srgb, var(--block-color) 6%, color-mix(in srgb, var(--muted) 70%, transparent));
  }

  [data-colored][data-completed]:hover {
    background-color: color-mix(in srgb, var(--block-color) 10%, color-mix(in srgb, var(--muted) 88%, transparent));
  }

  [data-colored][data-completed][data-overlapping] {
    background-color: color-mix(in srgb, var(--block-color) 7%, var(--muted));
  }

  :global(.dark) [data-colored] {
    border-color: color-mix(in srgb, var(--block-color) 35%, var(--border));
    border-left-color: var(--block-color);
    background-color: color-mix(in srgb, var(--block-color) 18%, color-mix(in srgb, var(--background) 85%, transparent));
  }

  :global(.dark) [data-colored]:hover {
    border-color: color-mix(in srgb, var(--block-color) 50%, var(--border));
    border-left-color: var(--block-color);
    background-color: color-mix(in srgb, var(--block-color) 26%, color-mix(in srgb, var(--background) 92%, transparent));
  }

  :global(.dark) [data-colored][data-overlapping] {
    background-color: color-mix(in srgb, var(--block-color) 20%, var(--background));
  }

  :global(.dark) [data-colored][data-overlapping]:hover {
    background-color: color-mix(in srgb, var(--block-color) 28%, var(--background));
  }

  :global(.dark) [data-colored][data-completed] {
    border-color: color-mix(in srgb, var(--block-color) 20%, var(--border));
    border-left-color: color-mix(in srgb, var(--block-color) 45%, var(--border));
    background-color: color-mix(in srgb, var(--block-color) 8%, color-mix(in srgb, var(--muted) 75%, transparent));
  }

  :global(.dark) [data-colored][data-completed]:hover {
    background-color: color-mix(in srgb, var(--block-color) 12%, color-mix(in srgb, var(--muted) 90%, transparent));
  }

  :global(.dark) [data-colored][data-completed][data-overlapping] {
    background-color: color-mix(in srgb, var(--block-color) 9%, var(--muted));
  }
</style>

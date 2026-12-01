<script lang="ts">
  import Bell from "lucide-svelte/icons/bell";
  import Kanban from "lucide-svelte/icons/kanban";
  import List from "lucide-svelte/icons/list";
  import Repeat from "lucide-svelte/icons/repeat";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import { formatTimeRange } from "$lib/domain/dates";
  import type { Task } from "$lib/domain/types";
  import { t } from "$lib/i18n";
  import { plannerStore } from "$lib/stores/planner.svelte";
  import { uiStore } from "$lib/stores/ui.svelte";
  import { cn } from "$lib/utils";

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
    onHandleEnter: (blockId: string) => void;
    onHandleLeave: (blockId: string) => void;
    onStartResize: (event: PointerEvent | MouseEvent, block: Task, edge: "top" | "bottom", hourHeightPx: number) => void;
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
    onHandleEnter,
    onHandleLeave,
    onStartResize,
    onDragStart,
    onClick,
    onOpenLinked,
  }: Props = $props();

  const linkedProg = $derived.by(() => {
    if (block.linkedListId) return plannerStore.getListProgress(block.linkedListId);
    if (block.linkedSpaceId) return plannerStore.getSpaceProgress(block.linkedSpaceId);
    return null;
  });

  const displayStart = $derived(isResizing && previewStart !== null ? previewStart : (block.startMinute ?? 0));
  const displayDur = $derived(isResizing && previewDuration !== null ? previewDuration : block.durationMinutes);
  const effectiveDur = $derived(displayDur && displayDur > 0 ? displayDur : 60);
  const isCurrentBlock = $derived(
    dayIsToday && !block.completed && nowMinutes >= displayStart && nowMinutes < displayStart + effectiveDur,
  );

  const cardHeightPx = $derived(Math.max(hourHeightPx < 36 ? 22 : 24, (effectiveDur / 60) * hourHeightPx));
  const isDenseCard = $derived(cardHeightPx < 42);

  const cardStyle = $derived.by(() => {
    const offsetMin = Math.max(0, displayStart - effectiveStartHour * 60);
    const top = (offsetMin / 60) * hourHeightPx;
    const borderColor = isCurrentBlock && !isPaper ? null : block.color;
    const colorRule = borderColor ? `border-left-color: ${borderColor}; border-left-width: 3px;` : "";
    return `top: ${top}px; height: ${cardHeightPx}px; ${colorRule}`;
  });
</script>

{#snippet blockMeta()}
  <span>{formatTimeRange(displayStart, displayDur, uiStore.timeFormat)}</span>
  {#if block.recurrenceId}
    <Repeat class="size-2.5" />
  {/if}
  {#if block.reminderAt !== null}
    <Bell class="size-2.5" />
  {/if}
{/snippet}

{#snippet linkedBadge()}
  {#if linkedProg}
    <button
      type="button"
      title={t("openLinked")}
      onclick={(e) => onOpenLinked(e, block)}
      class={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.2 text-[10px] cursor-pointer",
        isCurrentBlock && !isPaper
          ? "bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25"
          : "bg-secondary text-foreground/85 hover:bg-accent",
      )}
    >
      {#if block.linkedListId}
        <List class="size-2.5" />
      {:else}
        <Kanban class="size-2.5" />
      {/if}
      {linkedProg.completed}/{linkedProg.total}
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
    onpointerdown={(e) => onStartResize(e, block, edge, hourHeightPx)}
    onclick={(e) => e.stopPropagation()}
    class={cn(
      "absolute inset-x-0 z-10 flex cursor-ns-resize touch-none items-center justify-center opacity-0 transition-opacity group-hover/block:opacity-100",
      cardHeightPx < 32 ? "h-1.5" : "h-2",
      edge === "top" ? "top-0" : "bottom-0",
    )}
  >
    <span
      class={cn(
        "h-0.5 w-6 rounded-full",
        isCurrentBlock && !isPaper ? "bg-primary-foreground/60" : "bg-muted-foreground/50",
      )}
    ></span>
  </div>
{/snippet}

{#if block.startMinute !== null}
  <div
    role="button"
    tabindex="0"
    draggable={!isResizing && !hoveringHandle}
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
      "group/block absolute z-20 flex flex-col overflow-hidden border px-2 text-left backdrop-blur-xs transition-colors cursor-pointer select-none",
      isDenseCard ? "justify-center py-0.5" : "py-1.5",
      isPaper ? "inset-x-0 rounded-sm" : "inset-x-1 rounded-md",
      isCurrentBlock
        ? isPaper
          ? "border-foreground/75 bg-background/90 text-foreground shadow-xs"
          : "border-primary bg-primary/92 text-primary-foreground shadow-xs hover:bg-primary"
        : block.completed
          ? "border-border/65 bg-muted/65 text-muted-foreground hover:bg-muted/85"
          : "border-border/85 bg-secondary/78 hover:border-foreground/30 hover:bg-secondary/92",
      isResizing && "ring-1 ring-primary",
    )}
  >
    {#if isPaper && isCurrentBlock}
      <span class="absolute left-0 top-1 bottom-1 w-1 rounded-full bg-primary" aria-hidden="true"></span>
    {/if}

    <!-- Tirador superior para redimensionar -->
    {@render resizeHandle("top")}

    <div
      class={cn(
        "flex min-w-0 gap-1.5",
        isDenseCard ? "items-center" : "items-start",
        isPaper && isCurrentBlock && "pl-1.5",
        block.completed && "opacity-65",
      )}
    >
      <div role="presentation" onclick={(e) => e.stopPropagation()} class={cn("shrink-0", !isDenseCard && "mt-0.5")}>
        <Checkbox
          variant="circle"
          color={block.color}
          checked={block.completed}
          onCheckedChange={(val) => void plannerStore.toggleTask(block.id, Boolean(val))}
          class={cn(
            "size-3",
            isCurrentBlock &&
              !isPaper &&
              !block.color &&
              "border-primary-foreground/75 data-[state=checked]:border-primary-foreground data-[state=checked]:bg-primary-foreground data-[state=checked]:text-primary",
          )}
        />
      </div>
      <div class="min-w-0 flex-1">
        {#if isDenseCard}
          <div class="flex items-center gap-1.5">
            <span class={cn("min-w-0 flex-1 truncate text-xs font-medium leading-tight", block.completed && "line-through")}>
              {block.title}
            </span>
            <div
              class={cn(
                "flex shrink-0 items-center gap-1 font-mono text-[10px] leading-none tabular-nums",
                isCurrentBlock && !isPaper ? "text-primary-foreground/80" : "text-muted-foreground",
              )}
            >
              {@render blockMeta()}
            </div>
            {@render linkedBadge()}
          </div>
        {:else}
          <div class="flex items-center justify-between gap-1">
            <span class={cn("truncate text-xs font-medium leading-tight", block.completed && "line-through")}>
              {block.title}
            </span>
            {@render linkedBadge()}
          </div>
          <div
            class={cn(
              "mt-0.5 flex items-center gap-1.5 font-mono text-[10px] leading-none tabular-nums",
              isCurrentBlock && !isPaper ? "text-primary-foreground/80" : "text-muted-foreground",
            )}
          >
            {@render blockMeta()}
          </div>
        {/if}
      </div>
    </div>

    <!-- Tirador inferior para redimensionar -->
    {@render resizeHandle("bottom")}
  </div>
{/if}

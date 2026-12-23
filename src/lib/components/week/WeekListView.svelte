<script lang="ts">
  import { getContext, tick } from "svelte";
  import { flip } from "svelte/animate";
  import { DropdownMenu } from "bits-ui";
  import ArrowUpDown from "lucide-svelte/icons/arrow-up-down";
  import Calendar1 from "lucide-svelte/icons/calendar-1";
  import CheckCheck from "lucide-svelte/icons/check-check";
  import EllipsisVertical from "lucide-svelte/icons/ellipsis-vertical";
  import Eraser from "lucide-svelte/icons/eraser";
  import Forward from "lucide-svelte/icons/forward";
  import ListX from "lucide-svelte/icons/list-x";
  import Plus from "lucide-svelte/icons/plus";
  import AddKindToggle from "$lib/components/tasks/AddKindToggle.svelte";
  import PaperLinesFiller from "$lib/components/tasks/PaperLinesFiller.svelte";
  import TaskItem from "$lib/components/tasks/TaskItem.svelte";
  import { addDays } from "$lib/domain/dates";
  import { createHorizontalSwipeHandler } from "$lib/domain/touch-swipe";
  import { t } from "$lib/i18n";
  import { plannerStore } from "$lib/stores/planner.svelte";
  import { uiStore } from "$lib/stores/ui.svelte";
  import { cn, scrollFade } from "$lib/utils";
  import DayHeaderTitle from "./DayHeaderTitle.svelte";
  import MobileDayStrip from "./MobileDayStrip.svelte";

  const DESKTOP_GRID_COLS: Record<number, string> = {
    1: "md:grid-cols-1",
    2: "md:grid-cols-2",
    3: "md:grid-cols-3",
    4: "md:grid-cols-4",
    5: "md:grid-cols-5",
    6: "md:grid-cols-6",
    7: "md:grid-cols-7",
  };

  let draftByDay = $state<Record<string, string>>({});
  let dayInputRefs = $state<Record<string, HTMLInputElement | null>>({});
  let dragOverDay = $state<string | null>(null);
  let openMenuDayKey = $state<string | null>(null);
  let showCompletedByDay = $state<Record<string, boolean>>({});
  let addingDayByKey = $state<Record<string, boolean>>({});
  let dayTransitionDirection = $state<-1 | 0 | 1>(0);

  const isPrintMode = getContext<boolean>("printPreview") ?? false;
  const dayCount = $derived(Math.max(1, plannerStore.weekDays.length));
  const isPaper = $derived(uiStore.uiStyle === "paper");
  const todayKey = $derived(uiStore.todayKey);
  const isMobileDayMode = $derived(uiStore.isMobile && !isPrintMode && uiStore.mobileListScope === "day");

  const selectedMobileDay = $derived.by(() => {
    const days = plannerStore.weekDays;
    if (days.length === 0) return null;
    if (uiStore.mobileBlocksDateKey) {
      const match = days.find((d) => d.dateKey === uiStore.mobileBlocksDateKey);
      if (match) return match;
    }
    return days.find((d) => d.isToday) ?? days[0];
  });

  const dayTransitionClass = $derived(
    dayTransitionDirection > 0 ? "week-enter-next" : dayTransitionDirection < 0 ? "week-enter-prev" : "",
  );

  function hasVisibleTasksForDay(dateKey: string): boolean {
    const rootTasks = plannerStore.getRootTasksForDay(dateKey);
    const showCompletedHere = !uiStore.hideCompleted || Boolean(showCompletedByDay[dateKey]);
    if (showCompletedHere) return rootTasks.length > 0;
    return rootTasks.some((t) => t.kind === "event" || !t.completed);
  }

  function selectMobileDay(dateKey: string) {
    const days = plannerStore.weekDays;
    const currentIdx = selectedMobileDay ? days.findIndex((d) => d.dateKey === selectedMobileDay.dateKey) : -1;
    const targetIdx = days.findIndex((d) => d.dateKey === dateKey);
    if (currentIdx !== -1 && targetIdx !== -1 && targetIdx !== currentIdx) {
      dayTransitionDirection = targetIdx > currentIdx ? 1 : -1;
    } else {
      dayTransitionDirection = 0;
    }
    uiStore.setMobileBlocksDateKey(dateKey);
  }

  async function stepMobileDay(delta: -1 | 1) {
    const days = plannerStore.weekDays;
    if (days.length === 0 || !selectedMobileDay) return;
    const idx = days.findIndex((d) => d.dateKey === selectedMobileDay.dateKey);
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < days.length) {
      dayTransitionDirection = delta;
      uiStore.setMobileBlocksDateKey(days[nextIdx].dateKey);
      return;
    }
    dayTransitionDirection = 0;
    if (nextIdx < 0) {
      await plannerStore.prevWeek();
      const prevDays = plannerStore.weekDays;
      if (prevDays.length > 0) {
        uiStore.setMobileBlocksDateKey(prevDays[prevDays.length - 1].dateKey);
      }
      return;
    }
    await plannerStore.nextWeek();
    const nextDays = plannerStore.weekDays;
    if (nextDays.length > 0) {
      uiStore.setMobileBlocksDateKey(nextDays[0].dateKey);
    }
  }

  const mobileSwipe = createHorizontalSwipeHandler({
    isBlocked: () =>
      !uiStore.isMobile ||
      isPrintMode ||
      Boolean(uiStore.touchDropTarget) ||
      Boolean(uiStore.draggingTaskId) ||
      Boolean(openMenuDayKey),
    onSwipe: (direction) => {
      if (isMobileDayMode) {
        void stepMobileDay(direction);
        return;
      }
      if (direction === 1) {
        void plannerStore.nextWeek();
      } else {
        void plannerStore.prevWeek();
      }
    },
  });

  async function handleTaskDrop(event: DragEvent, scheduledDate: string) {
    event.preventDefault();
    const taskId = event.dataTransfer?.getData("text/plain") || uiStore.draggingTaskId;
    uiStore.setDraggingTask(null);
    if (!taskId) return;
    await plannerStore.moveTaskToDay(taskId, scheduledDate);
  }

  async function commitTaskDraft(dateKey: string) {
    const title = (draftByDay[dateKey] ?? "").trim();
    if (!title) {
      draftByDay[dateKey] = "";
      addingDayByKey[dateKey] = false;
      return;
    }
    draftByDay[dateKey] = "";
    try {
      await plannerStore.createTaskInDay(dateKey, title, uiStore.addKind);
    } finally {
      addingDayByKey[dateKey] = false;
    }
  }

  async function startAddingInDay(dateKey: string) {
    addingDayByKey[dateKey] = true;
    await tick();
    dayInputRefs[dateKey]?.focus();
  }

  async function handleAddTask(event: SubmitEvent, dateKey: string) {
    event.preventDefault();
    await commitTaskDraft(dateKey);
  }

  function handleDraftKeydown(event: KeyboardEvent, dateKey: string) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    draftByDay[dateKey] = "";
    addingDayByKey[dateKey] = false;
    if (event.currentTarget instanceof HTMLInputElement) {
      event.currentTarget.blur();
    }
  }
</script>

{#snippet dayColumn(day: (typeof plannerStore.weekDays)[number], singleDayMobile: boolean)}
    {@const rootTasks = plannerStore.getRootTasksForDay(day.dateKey)}
    {@const showCompletedHere = !uiStore.hideCompleted || Boolean(showCompletedByDay[day.dateKey])}
    {@const visibleTasks = showCompletedHere
      ? rootTasks
      : rootTasks.filter((t) => t.kind === "event" || !t.completed)}
    {@const completableTasks = rootTasks.filter((t) => t.kind !== "event")}
    {@const completedCount = completableTasks.filter((t) => t.completed).length}
    {@const pendingCount = completableTasks.length - completedCount}
    {@const isAddingHere = Boolean(addingDayByKey[day.dateKey]) || (draftByDay[day.dateKey] ?? "").length > 0}
    {@const isCollapsedEmptyMobile =
      uiStore.isMobile &&
      !isPrintMode &&
      !singleDayMobile &&
      rootTasks.length === 0 &&
      !isAddingHere &&
      !uiStore.tourForceAddVisible}
    {@const draggedTaskInThisDay = Boolean(uiStore.draggingTaskId && rootTasks.some((t) => t.id === uiStore.draggingTaskId))}
    <article
      aria-label={`${day.weekdayLabel} ${day.dayNumber}`}
      data-drop-day-key={day.dateKey}
      ondragenter={(e) => {
        if (!uiStore.draggingTaskId) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        dragOverDay = draggedTaskInThisDay ? null : day.dateKey;
      }}
      ondragover={(e) => {
        if (!uiStore.draggingTaskId) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        dragOverDay = draggedTaskInThisDay ? null : day.dateKey;
      }}
      ondragleave={(e) => {
        if (e.currentTarget instanceof HTMLElement && e.currentTarget.contains(e.relatedTarget as Node | null)) {
          return;
        }
        if (dragOverDay === day.dateKey) dragOverDay = null;
      }}
      ondrop={(e) => {
        dragOverDay = null;
        void handleTaskDrop(e, day.dateKey);
      }}
      class={cn(
        "group/col flex min-w-0 flex-col transition-colors md:h-full md:min-h-[120px]",
        singleDayMobile && "flex-1 min-h-0",
        isPaper
          ? (dragOverDay === day.dateKey ||
              (uiStore.touchDropTarget?.type === "day" && uiStore.touchDropTarget.dateKey === day.dateKey)) &&
              "rounded-md bg-primary/5 ring-1 ring-inset ring-primary/30"
          : cn(
              "justify-between rounded-xl border border-border/80 bg-card p-3.5 shadow-xs sm:p-3",
              (dragOverDay === day.dateKey ||
                (uiStore.touchDropTarget?.type === "day" && uiStore.touchDropTarget.dateKey === day.dateKey)) &&
                "border-primary/60 bg-primary/5 ring-1 ring-inset ring-primary/30",
            ),
      )}
    >
      <div class="flex min-h-0 flex-1 flex-col">
        <header
          class={cn(
            "flex min-w-0 shrink-0 items-center justify-between gap-1.5 border-b pb-2",
            isPaper
              ? cn("px-1.5", !isPrintMode && day.isToday ? "border-foreground" : "border-(--paper-line)")
              : isCollapsedEmptyMobile
                ? "border-b-0 pb-0"
                : "mb-2 border-border/50",
          )}
        >
          <DayHeaderTitle {day} useHeading={true} />
          {#if isCollapsedEmptyMobile}
            <button
              type="button"
              data-print-hide
              aria-label={t("addTaskPlaceholder")}
              title={t("addTaskPlaceholder")}
              onclick={() => void startAddingInDay(day.dateKey)}
              class="inline-flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-md text-muted-foreground transition-all duration-150 hover:bg-accent hover:text-foreground active:scale-90 active:bg-accent cursor-pointer print:hidden"
            >
              <Plus class="size-4" />
            </button>
          {:else}
          <div class="flex shrink-0 items-center gap-1 sm:gap-0">
            {#if !uiStore.hideCompleted}
              <span
                data-print-task-count
                class={cn(
                  "shrink-0 font-mono text-[11px] tabular-nums",
                  !isPrintMode && day.isToday ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {completedCount}/{completableTasks.length}
              </span>
            {:else if completedCount > 0}
              {@const isPeeking = Boolean(showCompletedByDay[day.dateKey])}
              <button
                type="button"
                data-print-hide
                title={t(isPeeking ? "hideCompleted" : "showCompleted")}
                onclick={() => (showCompletedByDay[day.dateKey] = !isPeeking)}
                class={cn(
                  "inline-flex items-center rounded px-1 py-0.5 font-mono text-[11px] tabular-nums transition-opacity hover:bg-accent hover:text-foreground cursor-pointer print:hidden",
                  isPeeking
                    ? "bg-accent text-foreground opacity-100"
                    : openMenuDayKey === day.dateKey
                      ? "text-muted-foreground opacity-100"
                      : "text-muted-foreground sm:opacity-0 sm:group-hover/col:opacity-100 sm:group-focus-within/col:opacity-100",
                )}
              >
                {completedCount} ✓
              </button>
            {/if}
            <DropdownMenu.Root
              open={openMenuDayKey === day.dateKey}
              onOpenChange={(open) => {
                openMenuDayKey = open ? day.dateKey : openMenuDayKey === day.dateKey ? null : openMenuDayKey;
              }}
            >
              <DropdownMenu.Trigger
                data-print-hide
                title={t("dayActions")}
                aria-label={t("dayActions")}
                class={cn(
                  "inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-[width,margin,opacity,background-color,color] duration-150 hover:bg-accent hover:text-foreground cursor-pointer print:hidden",
                  isPaper ? "h-6 w-6" : "h-6 w-6 sm:h-5",
                  openMenuDayKey === day.dateKey
                    ? cn("bg-accent text-foreground opacity-100 sm:ml-1", isPaper ? "sm:w-6" : "sm:w-5")
                    : cn(
                        "sm:ml-0 sm:w-0 sm:overflow-hidden sm:opacity-0 sm:pointer-events-none",
                        isPaper
                          ? "sm:group-hover/col:ml-1 sm:group-hover/col:w-6 sm:group-hover/col:opacity-100 sm:group-hover/col:pointer-events-auto sm:group-focus-within/col:ml-1 sm:group-focus-within/col:w-6 sm:group-focus-within/col:opacity-100 sm:group-focus-within/col:pointer-events-auto"
                          : "sm:group-hover/col:ml-1 sm:group-hover/col:w-5 sm:group-hover/col:opacity-100 sm:group-hover/col:pointer-events-auto sm:group-focus-within/col:ml-1 sm:group-focus-within/col:w-5 sm:group-focus-within/col:opacity-100 sm:group-focus-within/col:pointer-events-auto",
                      ),
                )}
              >
                <EllipsisVertical class="size-4" />
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={4}
                  collisionPadding={8}
                  preventScroll={false}
                  class="z-50 min-w-[12rem] rounded-xl border bg-popover p-1 text-popover-foreground shadow-md outline-none"
                >
                  <DropdownMenu.Item
                    disabled={rootTasks.length < 2}
                    onSelect={() => void plannerStore.sortDayTasks(day.dateKey)}
                    class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
                  >
                    <ArrowUpDown class="size-3.5 text-muted-foreground" />
                    <span>{t("sortDay")}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    disabled={pendingCount === 0}
                    onSelect={() => void plannerStore.completeAllDayTasks(day.dateKey)}
                    class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
                  >
                    <CheckCheck class="size-3.5 text-muted-foreground" />
                    <span>{t("completeAllTasks")}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator class="my-1 h-px bg-border/60" />
                  <DropdownMenu.Item
                    disabled={pendingCount === 0 || day.dateKey === todayKey}
                    onSelect={() => void plannerStore.movePendingDayTasks(day.dateKey, todayKey)}
                    class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
                  >
                    <Calendar1 class="size-3.5 text-muted-foreground" />
                    <span>{t("movePendingToToday")}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    disabled={pendingCount === 0}
                    onSelect={() => void plannerStore.movePendingDayTasks(day.dateKey, addDays(day.dateKey, 1))}
                    class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
                  >
                    <Forward class="size-3.5 text-muted-foreground" />
                    <span>{t("postponePending")}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator class="my-1 h-px bg-border/60" />
                  <DropdownMenu.Item
                    disabled={completedCount === 0}
                    onSelect={() => void plannerStore.clearCompletedDay(day.dateKey)}
                    class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
                  >
                    <ListX class="size-3.5 text-muted-foreground" />
                    <span>{t("clearCompleted")}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    disabled={rootTasks.length === 0}
                    onSelect={() => void plannerStore.clearDay(day.dateKey)}
                    class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
                  >
                    <Eraser class="size-3.5 text-muted-foreground" />
                    <span>{t("clearDay")}</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
          {/if}
        </header>

        <div class="relative flex min-h-0 flex-1 flex-col">
          <div
            use:scrollFade
            class={cn(
              "hover-scrollbar flex-1 min-h-0 overflow-y-auto overflow-x-hidden print:overflow-hidden",
              isPaper ? "flex flex-col" : "space-y-1 pb-2 pr-0.5 sm:space-y-0.5",
            )}
          >
            {#each visibleTasks as task (task.id)}
              <div animate:flip={{ duration: 200 }} data-print-task>
                <TaskItem {task} subtasks={plannerStore.getSubtasksFromCache(task.id)} />
              </div>
            {/each}

            {#if isPaper && !isCollapsedEmptyMobile}
              <form
                onsubmit={(e) => void handleAddTask(e, day.dateKey)}
                class="flex h-9 shrink-0 items-center border-b border-(--paper-line) px-1 print:hidden sm:h-7"
              >
                <div
                  data-tour="week-add-row"
                  class={cn(
                    "flex h-full w-full items-center gap-1.5 text-muted-foreground transition-opacity",
                    (draftByDay[day.dateKey] ?? "").length > 0 || uiStore.tourForceAddVisible
                      ? "opacity-100"
                      : "opacity-0 focus-within:opacity-100 sm:group-hover/col:opacity-100",
                  )}
                >
                  <span class="inline-flex shrink-0" data-tour="add-kind">
                    <AddKindToggle />
                  </span>
                  <input
                    type="text"
                    bind:this={dayInputRefs[day.dateKey]}
                    bind:value={draftByDay[day.dateKey]}
                    placeholder={t(uiStore.addKind === "event" ? "addEventPlaceholder" : "addTaskPlaceholder")}
                    onblur={() => void commitTaskDraft(day.dateKey)}
                    onkeydown={(e) => handleDraftKeydown(e, day.dateKey)}
                    class="h-full w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/75 sm:text-xs"
                  />
                </div>
              </form>

              <PaperLinesFiller
                class={cn("cursor-text", singleDayMobile && "block")}
                rowClass={singleDayMobile ? "h-9 sm:h-7" : undefined}
                onclick={() => dayInputRefs[day.dateKey]?.focus()}
              />
            {/if}
          </div>

          <div
            aria-hidden="true"
            class={cn(
              "fade-bottom-overlay pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t to-transparent",
              isPaper ? "from-background via-background/80" : "from-card via-card/80",
            )}
          ></div>
        </div>
      </div>

      {#if !isPaper && !isCollapsedEmptyMobile}
        <form data-tour="week-add-row" onsubmit={(e) => void handleAddTask(e, day.dateKey)} class="mt-2 border-t border-border/40 pt-2 print:hidden">
          <div
            class="flex items-center gap-1.5 rounded-md px-1 py-1 text-muted-foreground transition-colors focus-within:bg-muted/60 focus-within:text-foreground"
          >
            <span class="inline-flex shrink-0" data-tour="add-kind">
              <AddKindToggle />
            </span>
            <input
              type="text"
              bind:this={dayInputRefs[day.dateKey]}
              bind:value={draftByDay[day.dateKey]}
              placeholder={t(uiStore.addKind === "event" ? "addEventPlaceholder" : "addTaskPlaceholder")}
              onblur={() => void commitTaskDraft(day.dateKey)}
              onkeydown={(e) => handleDraftKeydown(e, day.dateKey)}
              class="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/70 sm:text-xs"
            />
          </div>
        </form>
      {/if}
    </article>
{/snippet}

{#if isMobileDayMode && selectedMobileDay}
  {@const mDay = selectedMobileDay}
  <div class="flex flex-1 min-h-0 flex-col">
    <MobileDayStrip
      selectedDateKey={mDay.dateKey}
      hasTasks={hasVisibleTasksForDay}
      onSelectDay={selectMobileDay}
    />
    <div
      role="region"
      aria-label={`${mDay.weekdayLabel} ${mDay.dayNumber}`}
      ontouchstart={mobileSwipe.onTouchStart}
      ontouchmove={mobileSwipe.onTouchMove}
      ontouchend={mobileSwipe.onTouchEnd}
      ontouchcancel={mobileSwipe.reset}
      class={cn(
        "hover-scrollbar flex flex-1 min-h-0 flex-col overflow-x-hidden overflow-y-auto touch-pan-y px-4 pb-18",
        isPaper ? "pt-5" : "pt-3",
      )}
    >
      {#key mDay.dateKey}
        <div class={cn("flex flex-1 min-h-0 flex-col", dayTransitionClass)}>
          {@render dayColumn(mDay, true)}
        </div>
      {/key}
    </div>
  </div>
{:else}
  <div
    role="region"
    aria-label={plannerStore.weekRangeLabel}
    ontouchstart={mobileSwipe.onTouchStart}
    ontouchmove={mobileSwipe.onTouchMove}
    ontouchend={mobileSwipe.onTouchEnd}
    ontouchcancel={mobileSwipe.reset}
    style="--print-cols: {dayCount};"
    class={cn(
      "grid flex-1 min-h-0 grid-cols-1 overflow-auto pb-20 hover-scrollbar print:overflow-hidden print:pb-0 print:gap-2 print:[grid-template-columns:repeat(var(--print-cols),minmax(0,1fr))] sm:pb-0 md:grid-rows-[minmax(0,1fr)]",
      uiStore.isMobile && !isPrintMode && "touch-pan-y overflow-x-hidden",
      isPaper ? "gap-4 sm:gap-5" : "gap-3",
      DESKTOP_GRID_COLS[dayCount] ?? "md:grid-cols-7",
    )}
  >
    {#each plannerStore.weekDays as day (day.dateKey)}
      {@render dayColumn(day, false)}
    {/each}
  </div>
{/if}

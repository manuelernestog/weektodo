<script lang="ts">
  import ArrowUpRight from "lucide-svelte/icons/arrow-up-right";
  import Kanban from "lucide-svelte/icons/kanban";
  import List from "lucide-svelte/icons/list";
  import CirclePlus from "lucide-svelte/icons/circle-plus";
  import TaskItem from "$lib/components/tasks/TaskItem.svelte";
  import { Button } from "$lib/components/ui/button";
  import type { Task } from "$lib/domain/types";
  import { t } from "$lib/i18n";
  import { plannerStore } from "$lib/stores/planner.svelte";
  import { uiStore } from "$lib/stores/ui.svelte";
  import { cn } from "$lib/utils";

  interface Props {
    task: Task;
  }

  let { task }: Props = $props();
  let showCompletedByList = $state<Record<string, boolean>>({});

  const linkedList = $derived(
    task.linkedListId ? (plannerStore.allLists.find((l) => l.id === task.linkedListId) ?? null) : null,
  );

  const linkedSpace = $derived(
    task.linkedSpaceId ? (plannerStore.spaces.find((s) => s.id === task.linkedSpaceId) ?? null) : null,
  );

  const spaceLists = $derived(linkedSpace ? plannerStore.getListsInSpace(linkedSpace.id) : []);

  const targetSpaceId = $derived(linkedSpace ? linkedSpace.id : (linkedList?.spaceId ?? null));

  const progress = $derived.by(() => {
    if (linkedList) return plannerStore.getListProgress(linkedList.id);
    if (linkedSpace) return plannerStore.getSpaceProgress(linkedSpace.id);
    return { completed: 0, total: 0 };
  });

  const isPaper = $derived(uiStore.uiStyle === "paper");

  let draftByList = $state<Record<string, string>>({});
  let dragOverListId = $state<string | null>(null);

  function isListDropTarget(listId: string): boolean {
    return (
      dragOverListId === listId ||
      (uiStore.touchDropTarget?.type === "list" && uiStore.touchDropTarget.listId === listId)
    );
  }

  function handleListDragEnter(event: DragEvent, listId: string, draggedTaskInThisList: boolean) {
    if (!uiStore.draggingTaskId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    if (!draggedTaskInThisList) dragOverListId = listId;
  }

  function handleListDragOver(event: DragEvent, listId: string, draggedTaskInThisList: boolean) {
    if (!uiStore.draggingTaskId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    dragOverListId = draggedTaskInThisList ? null : listId;
  }

  function handleListDragLeave(event: DragEvent, listId: string) {
    if (
      event.currentTarget instanceof HTMLElement &&
      event.currentTarget.contains(event.relatedTarget as Node | null)
    ) {
      return;
    }
    if (dragOverListId === listId) dragOverListId = null;
  }

  async function handleDropOnList(event: DragEvent, targetListId: string) {
    event.preventDefault();
    dragOverListId = null;
    const taskId = event.dataTransfer?.getData("text/plain") || uiStore.draggingTaskId;
    uiStore.setDraggingTask(null);
    if (!taskId) return;
    await plannerStore.moveTaskToList(taskId, targetListId);
  }

  async function commitTaskDraft(listId: string) {
    const title = (draftByList[listId] ?? "").trim();
    if (!title) {
      draftByList[listId] = "";
      return;
    }
    draftByList[listId] = "";
    await plannerStore.createTaskInList(listId, title);
    await plannerStore.refreshLinkedTasks();
  }

  async function handleAddTask(event: SubmitEvent, listId: string) {
    event.preventDefault();
    await commitTaskDraft(listId);
  }

  function handleDraftKeydown(event: KeyboardEvent, listId: string) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    draftByList[listId] = "";
    if (event.currentTarget instanceof HTMLInputElement) {
      event.currentTarget.blur();
    }
  }

  function openLinkedItemDetail(taskId: string, focusSubtasks = false) {
    uiStore.openLinkedTaskDetail(taskId, focusSubtasks);
  }

  function openTargetInBoard() {
    const spaceId = targetSpaceId;
    uiStore.closeTaskDetail();
    void plannerStore.setActiveSpace(spaceId);
    if (typeof window !== "undefined" && window.innerWidth >= 640) {
      if (uiStore.layoutMode === "week") {
        uiStore.setLayoutMode("split");
      }
    } else {
      uiStore.setMobileTab("lists");
    }
  }
</script>

{#if linkedList || linkedSpace}
  <div class="space-y-3 overflow-x-hidden border-t pt-3">
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-1.5">
        {#if linkedList}
          <List class="size-3.5 shrink-0 text-muted-foreground" />
        {:else}
          <Kanban class="size-3.5 shrink-0 text-muted-foreground" />
        {/if}
        <span class="truncate text-xs font-semibold text-foreground">
          {linkedList?.title ?? linkedSpace?.title}
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        {#if !uiStore.hideCompleted}
          <span class="font-mono text-[11px] text-muted-foreground tabular-nums">
            {progress.completed}/{progress.total}
          </span>
        {:else if linkedList && progress.completed > 0}
          {@const isPeeking = Boolean(showCompletedByList[linkedList.id])}
          <button
            type="button"
            title={t(isPeeking ? "hideCompleted" : "showCompleted")}
            onclick={() => (showCompletedByList[linkedList.id] = !isPeeking)}
            class={cn(
              "inline-flex items-center rounded px-1 py-0.5 font-mono text-[11px] tabular-nums hover:bg-accent hover:text-foreground cursor-pointer",
              isPeeking ? "bg-accent text-foreground" : "text-muted-foreground",
            )}
          >
            {progress.completed} ✓
          </button>
        {/if}
        <Button
          variant="ghost"
          size="sm"
          class="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
          onclick={openTargetInBoard}
        >
          <span>{t("openInLists")}</span>
          <ArrowUpRight class="size-3" />
        </Button>
      </div>
    </div>

    {#if linkedList}
      {@const rootTasks = plannerStore.getRootTasksForLinkedList(linkedList.id)}
      {@const draggedTaskInThisList = Boolean(
        uiStore.draggingTaskId && rootTasks.some((item) => item.id === uiStore.draggingTaskId),
      )}
      <article
        data-drop-list-id={linkedList.id}
        ondragenter={(e) => handleListDragEnter(e, linkedList.id, draggedTaskInThisList)}
        ondragover={(e) => handleListDragOver(e, linkedList.id, draggedTaskInThisList)}
        ondragleave={(e) => handleListDragLeave(e, linkedList.id)}
        ondrop={(e) => void handleDropOnList(e, linkedList.id)}
        class={cn(
          "transition-colors",
          !isPaper ? "rounded-lg border bg-muted/20 p-2.5" : "space-y-1",
          isListDropTarget(linkedList.id) && "rounded-lg bg-primary/5 ring-1 ring-inset ring-primary/30",
        )}
      >
        {#if rootTasks.length === 0}
          <p class="py-3 text-center text-xs text-muted-foreground">{t("noTasksInList")}</p>
        {:else}
          {@const visibleItems = !uiStore.hideCompleted || Boolean(showCompletedByList[linkedList.id])
            ? rootTasks
            : rootTasks.filter((item) => !item.completed)}
          <div class={cn(isPaper ? "flex flex-col border-t border-(--paper-line)" : "space-y-1")}>
            {#each visibleItems as item (item.id)}
              <TaskItem
                task={item}
                subtasks={plannerStore.getSubtasksForLinkedTask(item.id)}
                comfortable
                onOpenDetail={openLinkedItemDetail}
              />
            {/each}
          </div>
        {/if}

        <form
          onsubmit={(e) => void handleAddTask(e, linkedList.id)}
          class={cn(isPaper ? "pt-1" : "mt-2 border-t pt-1.5")}
        >
          <div
            class="flex items-center gap-2 rounded px-1.5 py-1.5 text-muted-foreground focus-within:text-foreground"
          >
            <CirclePlus class="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.75} />
            <input
              type="text"
              bind:value={draftByList[linkedList.id]}
              placeholder={t("addTaskPlaceholder")}
              onblur={() => void commitTaskDraft(linkedList.id)}
              onkeydown={(e) => handleDraftKeydown(e, linkedList.id)}
              class="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
            />
          </div>
        </form>
      </article>
    {:else if linkedSpace}
      {#if spaceLists.length === 0}
        <p class="py-3 text-center text-xs text-muted-foreground">{t("noTasksInList")}</p>
      {:else}
        <div class="space-y-2.5">
          {#each spaceLists as list (list.id)}
            {@const rootTasks = plannerStore.getRootTasksForLinkedList(list.id)}
            {@const listProg = plannerStore.getListProgress(list.id)}
            {@const draggedTaskInThisList = Boolean(
              uiStore.draggingTaskId && rootTasks.some((item) => item.id === uiStore.draggingTaskId),
            )}
            <article
              data-drop-list-id={list.id}
              ondragenter={(e) => handleListDragEnter(e, list.id, draggedTaskInThisList)}
              ondragover={(e) => handleListDragOver(e, list.id, draggedTaskInThisList)}
              ondragleave={(e) => handleListDragLeave(e, list.id)}
              ondrop={(e) => void handleDropOnList(e, list.id)}
              class={cn(
                "rounded-lg border bg-muted/20 p-2.5 transition-colors",
                isListDropTarget(list.id) && "bg-primary/5 ring-1 ring-inset ring-primary/30",
              )}
            >
              <div class="mb-1.5 flex items-center justify-between gap-2 px-1">
                <h3 class="truncate text-xs font-semibold">{list.title}</h3>
                {#if !uiStore.hideCompleted}
                  <span class="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {listProg.completed}/{listProg.total}
                  </span>
                {:else if listProg.completed > 0}
                  {@const isPeeking = Boolean(showCompletedByList[list.id])}
                  <button
                    type="button"
                    title={t(isPeeking ? "hideCompleted" : "showCompleted")}
                    onclick={() => (showCompletedByList[list.id] = !isPeeking)}
                    class={cn(
                      "inline-flex items-center rounded px-1 py-0.5 font-mono text-[11px] tabular-nums hover:bg-accent hover:text-foreground cursor-pointer",
                      isPeeking ? "bg-accent text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {listProg.completed} ✓
                  </button>
                {/if}
              </div>
              {#if rootTasks.length > 0}
                {@const visibleItems = !uiStore.hideCompleted || Boolean(showCompletedByList[list.id])
                  ? rootTasks
                  : rootTasks.filter((item) => !item.completed)}
                <div class={cn(isPaper ? "flex flex-col" : "space-y-1")}>
                  {#each visibleItems as item (item.id)}
                    <TaskItem
                      task={item}
                      subtasks={plannerStore.getSubtasksForLinkedTask(item.id)}
                      comfortable
                      onOpenDetail={openLinkedItemDetail}
                    />
                  {/each}
                </div>
              {/if}
              <form onsubmit={(e) => void handleAddTask(e, list.id)} class={cn("mt-1.5", !isPaper ? "border-t pt-1.5" : "pt-1")}>
                <div
                  class="flex items-center gap-2 rounded px-1.5 py-1.5 text-muted-foreground focus-within:text-foreground"
                >
                  <CirclePlus class="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.75} />
                  <input
                    type="text"
                    bind:value={draftByList[list.id]}
                    placeholder={t("addTaskPlaceholder")}
                    onblur={() => void commitTaskDraft(list.id)}
                    onkeydown={(e) => handleDraftKeydown(e, list.id)}
                    class="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
                  />
                </div>
              </form>
            </article>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
{/if}

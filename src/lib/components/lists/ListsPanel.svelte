<script lang="ts">
	import GripVertical from 'lucide-svelte/icons/grip-vertical';
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount, scrollFade } from '$lib/utils';

	let creatingList = $state(false);
	let newListTitle = $state('');
	let draftByList = $state<Record<string, string>>({});
	let listInputRefs = $state<Record<string, HTMLInputElement | null>>({});
	let dragOverTaskListId = $state<string | null>(null);
	let draggingListId = $state<string | null>(null);
	let dragOverReorderListId = $state<string | null>(null);

	const selectedLabel = $derived.by(() => {
		if (uiStore.activeSpaceId === null) return t('principalSpace');
		const found = plannerStore.spaces.find((s) => s.id === uiStore.activeSpaceId);
		return found?.title ?? t('principalSpace');
	});
	const boardCols = $derived(
		uiStore.boardColumnsMode === 'match_days'
			? Math.max(1, plannerStore.weekDays.length)
			: uiStore.boardColumnsCount
	);
	const isPaper = $derived(uiStore.uiStyle === 'paper');

	async function handleCreateList(event: SubmitEvent) {
		event.preventDefault();
		const title = newListTitle.trim();
		if (!title) return;
		newListTitle = '';
		creatingList = false;
		await plannerStore.createList(title, uiStore.activeSpaceId);
	}

	async function handleAddTask(event: SubmitEvent, listId: string) {
		event.preventDefault();
		const title = (draftByList[listId] ?? '').trim();
		if (!title) return;
		draftByList[listId] = '';
		await plannerStore.createTaskInList(listId, title);
	}

	function handleListDragStart(event: DragEvent, listId: string) {
		draggingListId = listId;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('application/x-weektodo-list-reorder', listId);
		}
	}

	function handleListDragEnd() {
		draggingListId = null;
		dragOverReorderListId = null;
	}

	async function handleDropOnList(event: DragEvent, targetListId: string) {
		event.preventDefault();
		dragOverTaskListId = null;
		dragOverReorderListId = null;

		const sourceListId =
			event.dataTransfer?.getData('application/x-weektodo-list-reorder') || draggingListId;
		draggingListId = null;
		if (sourceListId) {
			if (sourceListId === targetListId) return;
			const currentIds = plannerStore.lists.map((l) => l.id);
			const fromIdx = currentIds.indexOf(sourceListId);
			const toIdx = currentIds.indexOf(targetListId);
			if (fromIdx === -1 || toIdx === -1) return;
			const reordered = [...currentIds];
			const [moved] = reordered.splice(fromIdx, 1);
			reordered.splice(toIdx, 0, moved);
			await plannerStore.reorderLists(reordered);
			return;
		}

		const taskId = event.dataTransfer?.getData('text/plain') || uiStore.draggingTaskId;
		uiStore.setDraggingTask(null);
		if (!taskId) return;
		await plannerStore.moveTaskToList(taskId, targetListId);
	}
</script>

<section
	class={cn(
		'flex h-full min-h-0 flex-col bg-transparent',
		isPaper
			? uiStore.layoutMode === 'split'
				? 'px-4 pt-4 pb-24 sm:px-6 sm:pb-5 sm:pt-3'
				: 'px-4 pt-4 pb-24 sm:px-6 sm:py-5'
			: uiStore.layoutMode === 'split'
				? 'px-4 pt-4 pb-24 sm:px-4 sm:pb-4 sm:pt-1.5'
				: 'px-4 pt-4 pb-24 sm:p-4'
	)}
>
	<div class="hover-scrollbar flex flex-1 min-h-0 flex-col overflow-y-auto sm:overflow-x-auto sm:overflow-y-hidden">
		{#if plannerStore.lists.length === 0 && !creatingList}
			<div class="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-card/50 p-6 text-center">
				<p class="text-sm text-muted-foreground">
					{t('noListsInSpace')} <span class="font-medium text-foreground">{selectedLabel}</span>.
				</p>
				<Button variant="outline" size="sm" class="mt-3" onclick={() => (creatingList = true)}>
					<Plus class="size-3.5" />
					{t('createFirstList')}
				</Button>
			</div>
		{:else}
			<div
				style="grid-auto-columns: max(156px, calc((100% - ({boardCols} - 1) * {isPaper ? '1.25rem' : '0.75rem'}) / {boardCols}));"
				class={cn('flex flex-col pb-24 sm:grid sm:flex-1 sm:min-h-0 sm:grid-flow-col sm:grid-rows-[minmax(0,1fr)] sm:pb-0', isPaper ? 'gap-6 sm:gap-5' : 'gap-3')}
			>
				{#each plannerStore.lists as list (list.id)}
					{@const rootTasks = plannerStore.getRootTasksForList(list.id)}
					{@const completedCount = rootTasks.filter((t) => t.completed).length}
					{@const progressPct = rootTasks.length > 0 ? Math.round((completedCount / rootTasks.length) * 100) : 0}
					<article
						ondragenter={(e) => {
							if (draggingListId && draggingListId !== list.id) {
								e.preventDefault();
								if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
								dragOverReorderListId = list.id;
								return;
							}
							if (!uiStore.draggingTaskId) return;
							e.preventDefault();
							if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
							dragOverTaskListId = list.id;
						}}
						ondragover={(e) => {
							if (draggingListId && draggingListId !== list.id) {
								e.preventDefault();
								if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
								dragOverReorderListId = list.id;
								return;
							}
							if (!uiStore.draggingTaskId) return;
							e.preventDefault();
							if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
							dragOverTaskListId = list.id;
						}}
						ondragleave={(e) => {
							if (
								e.currentTarget instanceof HTMLElement &&
								e.currentTarget.contains(e.relatedTarget as Node | null)
							) {
								return;
							}
							if (dragOverTaskListId === list.id) dragOverTaskListId = null;
							if (dragOverReorderListId === list.id) dragOverReorderListId = null;
						}}
						ondrop={(e) => void handleDropOnList(e, list.id)}
						class={cn(
							'group/list flex min-w-0 flex-col transition-colors sm:h-full sm:min-h-[120px]',
							isPaper
								? cn(
										draggingListId === list.id && 'opacity-50',
										dragOverTaskListId === list.id && 'rounded-md bg-primary/5 ring-1 ring-inset ring-primary/30',
										dragOverReorderListId === list.id && 'rounded-md ring-2 ring-primary/40'
									)
								: cn(
										'justify-between rounded-xl border border-border/80 bg-card p-3.5 shadow-xs sm:p-3',
										draggingListId === list.id && 'opacity-50',
										dragOverTaskListId === list.id && 'border-primary/60 bg-primary/5 ring-1 ring-inset ring-primary/30',
										dragOverReorderListId === list.id && 'border-primary ring-2 ring-primary/30'
									)
						)}
					>
						<div class="flex min-h-0 flex-1 flex-col">
							<header
								class={cn(
									'flex shrink-0 items-center justify-between gap-1.5 border-b pb-2',
									isPaper ? 'border-(--paper-line)' : 'mb-2 border-border/50'
								)}
							>
								<div
									role="button"
									tabindex="0"
									draggable="true"
									title={t('dragListToReorder')}
									ondragstart={(e) => handleListDragStart(e, list.id)}
									ondragend={handleListDragEnd}
									class="flex min-w-0 flex-1 cursor-grab items-center gap-1 active:cursor-grabbing"
								>
									<GripVertical class="size-3.5 shrink-0 text-muted-foreground/50 opacity-0 transition-opacity group-hover/list:opacity-100" />
									<h3 class="truncate text-xs font-semibold text-foreground">{list.title}</h3>
								</div>
								<div class="flex shrink-0 items-center gap-1">
									<span class="font-mono text-[11px] text-muted-foreground tabular-nums">
										{completedCount}/{rootTasks.length}
									</span>
									<button
										type="button"
										title={t('deleteList')}
										aria-label={t('deleteList')}
										onclick={() => void plannerStore.deleteList(list.id)}
										class="hidden rounded p-0.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive group-hover/list:inline-flex cursor-pointer"
									>
										<Trash2 class="size-3" />
									</button>
								</div>
							</header>

							{#if rootTasks.length > 0 && !isPaper}
								<div class="mb-2 h-[2px] shrink-0 w-full overflow-hidden rounded-full bg-secondary">
									<div
										class="h-full bg-primary/75 transition-all"
										style="width: {progressPct}%"
									></div>
								</div>
							{/if}

							<div class="relative flex min-h-0 flex-1 flex-col">
								<div
									use:scrollFade
									class={cn(
										'hover-scrollbar flex-1 min-h-0 overflow-y-auto overflow-x-hidden',
										isPaper ? 'flex flex-col' : 'space-y-0.5 pb-2 pr-0.5'
									)}
								>
									{#each rootTasks as task (task.id)}
										<TaskItem
											{task}
											subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.listTasks)}
										/>
									{/each}

									{#if isPaper}
										<form
											onsubmit={(e) => void handleAddTask(e, list.id)}
											class="flex h-8 shrink-0 items-center border-b border-(--paper-line) px-1 sm:h-7"
										>
											<div
												class={cn(
													'flex w-full items-center gap-1.5 text-muted-foreground transition-opacity',
													(draftByList[list.id] ?? '').length > 0
														? 'opacity-100'
														: 'opacity-100 sm:opacity-0 sm:group-hover/list:opacity-100 sm:focus-within:opacity-100'
												)}
											>
												<Plus class="size-3.5 shrink-0" />
												<input
													type="text"
													bind:this={listInputRefs[list.id]}
													bind:value={draftByList[list.id]}
													placeholder={t('addTaskPlaceholder')}
													class="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/75"
												/>
											</div>
										</form>

										<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
										<div
											onclick={() => listInputRefs[list.id]?.focus()}
											class="hidden flex-1 basis-0 min-h-0 cursor-text overflow-hidden sm:block"
										>
											{#each Array.from({ length: 40 }, (_, i) => i) as idx (idx)}
												<div class="h-7 border-b border-(--paper-line)"></div>
											{/each}
										</div>
									{/if}
								</div>

								<div
									aria-hidden="true"
									class={cn(
										'fade-bottom-overlay pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t to-transparent',
										isPaper ? 'from-background via-background/80' : 'from-card via-card/80'
									)}
								></div>
							</div>
						</div>

						{#if !isPaper}
							<form onsubmit={(e) => void handleAddTask(e, list.id)} class="mt-2 border-t border-border/40 pt-2">
								<div class="flex items-center gap-1.5 rounded-md px-1 py-1 text-muted-foreground transition-colors focus-within:bg-muted/60 focus-within:text-foreground">
									<Plus class="size-3.5 shrink-0" />
									<input
										type="text"
										bind:value={draftByList[list.id]}
										placeholder={t('addTaskPlaceholder')}
										class="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
									/>
								</div>
							</form>
						{/if}
					</article>
				{/each}

				{#if creatingList}
					<div
						class={cn(
							'flex min-w-0 flex-col sm:h-full sm:min-h-[120px]',
							!isPaper && 'justify-between rounded-xl border border-dashed border-border bg-card/80 p-3'
						)}
					>
						<form onsubmit={handleCreateList} class="flex flex-col gap-2">
							<input
								type="text"
								bind:value={newListTitle}
								placeholder={t('newListPlaceholder')}
								use:focusOnMount
								onkeydown={(e) => {
									if (e.key === 'Escape') {
										creatingList = false;
										newListTitle = '';
									}
								}}
								class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
							/>
							<div class="flex items-center gap-1.5">
								<Button type="submit" variant="secondary" size="sm" class="h-7 flex-1 text-xs">
									{t('create')}
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="icon"
									class="size-7"
									aria-label={t('cancel')}
									onclick={() => {
										creatingList = false;
										newListTitle = '';
									}}
								>
									<X class="size-3.5" />
								</Button>
							</div>
						</form>
					</div>
				{:else if isPaper}
					<button
						type="button"
						onclick={() => (creatingList = true)}
						class="group/newlist flex min-w-0 flex-col text-left cursor-pointer sm:h-full sm:min-h-[120px]"
					>
						<span class="flex w-full shrink-0 items-center gap-1.5 border-b border-dashed border-(--paper-line) pb-2 text-xs font-semibold text-muted-foreground transition-colors group-hover/newlist:text-foreground">
							<Plus class="size-3.5 shrink-0" />
							<span>{t('newList')}</span>
						</span>
						<span class="hidden w-full flex-1 basis-0 min-h-0 overflow-hidden opacity-45 transition-opacity group-hover/newlist:opacity-100 sm:block">
							{#each Array.from({ length: 40 }, (_, i) => i) as idx (idx)}
								<span class="block h-7 border-b border-dashed border-(--paper-line)"></span>
							{/each}
						</span>
					</button>
				{:else}
					<button
						type="button"
						onclick={() => (creatingList = true)}
						class="flex min-h-12 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/80 bg-card/50 p-4 text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-card hover:text-foreground cursor-pointer sm:h-full sm:min-h-[120px]"
					>
						<Plus class="size-4" />
						<span class="text-xs font-medium">{t('newList')}</span>
					</button>
				{/if}
			</div>
		{/if}
	</div>
</section>

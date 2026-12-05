<script lang="ts">
	import { flip } from 'svelte/animate';
	import { DropdownMenu } from 'bits-ui';
	import Archive from 'lucide-svelte/icons/archive';
	import Check from 'lucide-svelte/icons/check';
	import CheckCheck from 'lucide-svelte/icons/check-check';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Copy from 'lucide-svelte/icons/copy';
	import EllipsisVertical from 'lucide-svelte/icons/ellipsis-vertical';
	import Eraser from 'lucide-svelte/icons/eraser';
	import FolderInput from 'lucide-svelte/icons/folder-input';
	import ListX from 'lucide-svelte/icons/list-x';
	import Pencil from 'lucide-svelte/icons/pencil';
	import CirclePlus from 'lucide-svelte/icons/circle-plus';
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import PaperLinesFiller from '$lib/components/tasks/PaperLinesFiller.svelte';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import type { TaskList } from '$lib/domain/types';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount, scrollFade } from '$lib/utils';

	let creatingList = $state(false);
	let newListTitle = $state('');
	let editingListId = $state<string | null>(null);
	let editingListTitle = $state('');
	let openMenuListId = $state<string | null>(null);
	let showCompletedByList = $state<Record<string, boolean>>({});
	let draftByList = $state<Record<string, string>>({});
	let listInputRefs = $state<Record<string, HTMLInputElement | null>>({});
	let dragOverTaskListId = $state<string | null>(null);
	let draggingListId = $state<string | null>(null);
	let listDropTarget = $state<{ listId: string; side: 'before' | 'after' } | null>(null);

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

	function startEditList(list: TaskList) {
		editingListId = list.id;
		editingListTitle = list.title;
	}

	function cancelEditList() {
		editingListId = null;
		editingListTitle = '';
	}

	async function handleSaveListEdit(event: SubmitEvent, listId: string) {
		event.preventDefault();
		const title = editingListTitle.trim();
		const current = plannerStore.lists.find((l) => l.id === listId);
		cancelEditList();
		if (!title || title === current?.title) return;
		await plannerStore.updateListTitle(listId, title);
	}

	async function commitTaskDraft(listId: string) {
		const title = (draftByList[listId] ?? '').trim();
		if (!title) {
			draftByList[listId] = '';
			return;
		}
		draftByList[listId] = '';
		await plannerStore.createTaskInList(listId, title);
	}

	async function handleAddTask(event: SubmitEvent, listId: string) {
		event.preventDefault();
		await commitTaskDraft(listId);
	}

	function handleDraftKeydown(event: KeyboardEvent, listId: string) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		draftByList[listId] = '';
		if (event.currentTarget instanceof HTMLInputElement) {
			event.currentTarget.blur();
		}
	}

	function handleListDragStart(event: DragEvent, listId: string) {
		draggingListId = listId;
		listDropTarget = null;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('application/x-weektodo-list-reorder', listId);
		}
	}

	function handleListDragEnd() {
		draggingListId = null;
		listDropTarget = null;
	}

	function computeListDropTarget(
		event: DragEvent,
		targetListId: string
	): { listId: string; side: 'before' | 'after' } | null {
		if (!draggingListId || draggingListId === targetListId) return null;
		const el = event.currentTarget;
		if (!(el instanceof HTMLElement)) return null;
		const rect = el.getBoundingClientRect();
		const isHorizontal = typeof window !== 'undefined' && window.innerWidth >= 640;
		const side: 'before' | 'after' = isHorizontal
			? event.clientX < rect.left + rect.width / 2
				? 'before'
				: 'after'
			: event.clientY < rect.top + rect.height / 2
				? 'before'
				: 'after';

		const currentIds = plannerStore.lists.map((l) => l.id);
		const fromIdx = currentIds.indexOf(draggingListId);
		const toIdx = currentIds.indexOf(targetListId);
		if (fromIdx === -1 || toIdx === -1) return null;
		const rawInsertIdx = side === 'before' ? toIdx : toIdx + 1;
		if (rawInsertIdx === fromIdx || rawInsertIdx === fromIdx + 1) return null;
		return { listId: targetListId, side };
	}

	async function applyListReorder(sourceListId: string, target: { listId: string; side: 'before' | 'after' }) {
		const currentIds = plannerStore.lists.map((l) => l.id);
		const fromIdx = currentIds.indexOf(sourceListId);
		const toIdx = currentIds.indexOf(target.listId);
		if (fromIdx === -1 || toIdx === -1) return;
		const rawInsertIdx = target.side === 'before' ? toIdx : toIdx + 1;
		if (rawInsertIdx === fromIdx || rawInsertIdx === fromIdx + 1) return;
		const reordered = [...currentIds];
		const [moved] = reordered.splice(fromIdx, 1);
		const adjustedIdx = rawInsertIdx > fromIdx ? rawInsertIdx - 1 : rawInsertIdx;
		reordered.splice(adjustedIdx, 0, moved);
		await plannerStore.reorderLists(reordered);
	}

	async function handleDropOnList(event: DragEvent, targetListId: string) {
		event.preventDefault();
		dragOverTaskListId = null;
		const computed = computeListDropTarget(event, targetListId) ?? listDropTarget;
		listDropTarget = null;

		const sourceListId =
			event.dataTransfer?.getData('application/x-weektodo-list-reorder') || draggingListId;
		draggingListId = null;
		if (sourceListId) {
			if (!computed) return;
			await applyListReorder(sourceListId, computed);
			return;
		}

		const taskId = event.dataTransfer?.getData('text/plain') || uiStore.draggingTaskId;
		uiStore.setDraggingTask(null);
		if (!taskId) return;
		await plannerStore.moveTaskToList(taskId, targetListId);
	}

	async function handleDropOnBoardGrid(event: DragEvent) {
		if (!draggingListId) return;
		event.preventDefault();
		const target = listDropTarget;
		const sourceListId =
			event.dataTransfer?.getData('application/x-weektodo-list-reorder') || draggingListId;
		draggingListId = null;
		listDropTarget = null;
		if (sourceListId && target) {
			await applyListReorder(sourceListId, target);
		}
	}
</script>

<section
	class={cn(
		'flex h-full min-h-0 flex-col bg-transparent',
		isPaper
			? uiStore.layoutMode === 'split'
				? 'px-4 pt-6 pb-4 sm:px-6 sm:pb-8 sm:pt-6'
				: 'px-4 pt-6 pb-4 sm:px-6 sm:py-8'
			: uiStore.layoutMode === 'split'
				? 'px-4 pt-4 pb-2 sm:px-4 sm:pb-4 sm:pt-1.5'
				: 'px-4 pt-4 pb-4 sm:p-4'
	)}
>
	<div class="hover-scrollbar flex flex-1 min-h-0 flex-col overflow-y-auto print:overflow-hidden sm:overflow-x-auto sm:overflow-y-hidden">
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
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				ondragover={(e) => {
					if (!draggingListId) return;
					e.preventDefault();
					if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
				}}
				ondrop={(e) => void handleDropOnBoardGrid(e)}
				style="grid-auto-columns: max(156px, calc((100% - ({boardCols} - 1) * {isPaper ? '1.25rem' : '0.75rem'}) / {boardCols}));"
				class={cn('flex flex-col pb-14 print:grid print:flex-1 print:min-h-0 print:grid-flow-col print:gap-2 print:pb-0 sm:grid sm:flex-1 sm:min-h-0 sm:grid-flow-col sm:grid-rows-[minmax(0,1fr)] sm:pb-0', isPaper ? 'gap-6 sm:gap-5' : 'gap-3')}
			>
				{#each plannerStore.lists as list (list.id)}
					{@const rootTasks = plannerStore.getRootTasksForList(list.id)}
					{@const showCompletedHere = !uiStore.hideCompleted || Boolean(showCompletedByList[list.id])}
					{@const visibleTasks = showCompletedHere
						? rootTasks
						: rootTasks.filter((t) => !t.completed)}
					{@const completedCount = rootTasks.filter((t) => t.completed).length}
					{@const draggedTaskInThisList = Boolean(
						uiStore.draggingTaskId && rootTasks.some((t) => t.id === uiStore.draggingTaskId)
					)}
					<article
						data-drop-list-id={list.id}
						ondragenter={(e) => {
							if (draggingListId) {
								if (draggingListId !== list.id) {
									e.preventDefault();
									if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
									listDropTarget = computeListDropTarget(e, list.id);
								} else {
									listDropTarget = null;
								}
								return;
							}
							if (!uiStore.draggingTaskId) return;
							e.preventDefault();
							if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
							if (!draggedTaskInThisList) dragOverTaskListId = list.id;
						}}
						ondragover={(e) => {
							if (draggingListId) {
								if (draggingListId !== list.id) {
									e.preventDefault();
									if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
									listDropTarget = computeListDropTarget(e, list.id);
								} else {
									e.preventDefault();
									listDropTarget = null;
								}
								return;
							}
							if (!uiStore.draggingTaskId) return;
							e.preventDefault();
							if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
							dragOverTaskListId = draggedTaskInThisList ? null : list.id;
						}}
						ondragleave={(e) => {
							if (
								e.currentTarget instanceof HTMLElement &&
								e.currentTarget.contains(e.relatedTarget as Node | null)
							) {
								return;
							}
							if (dragOverTaskListId === list.id) dragOverTaskListId = null;
							if (listDropTarget?.listId === list.id) listDropTarget = null;
						}}
						ondrop={(e) => void handleDropOnList(e, list.id)}
						class={cn(
							'group/list relative flex min-w-0 flex-col transition-colors sm:h-full sm:min-h-[120px]',
							isPaper
								? cn(
										draggingListId === list.id && 'opacity-45',
										(dragOverTaskListId === list.id ||
											(uiStore.touchDropTarget?.type === 'list' &&
												uiStore.touchDropTarget.listId === list.id)) &&
											'rounded-md bg-primary/5 ring-1 ring-inset ring-primary/30'
									)
								: cn(
										'justify-between rounded-xl border border-border/80 bg-card p-3.5 shadow-xs sm:p-3',
										draggingListId === list.id && 'opacity-45',
										(dragOverTaskListId === list.id ||
											(uiStore.touchDropTarget?.type === 'list' &&
												uiStore.touchDropTarget.listId === list.id)) &&
											'border-primary/60 bg-primary/5 ring-1 ring-inset ring-primary/30'
									)
						)}
					>
						{#if listDropTarget?.listId === list.id}
							<div
								aria-hidden="true"
								class={cn(
									'pointer-events-none hidden sm:flex flex-col items-center absolute inset-y-1 z-30 w-0.5 rounded-full bg-primary opacity-60',
									listDropTarget.side === 'before'
										? isPaper
											? '-left-[11px]'
											: '-left-[7px]'
										: isPaper
											? '-right-[11px]'
											: '-right-[7px]'
								)}
							>
								<span class="-mt-1 size-2 shrink-0 rounded-full bg-primary"></span>
							</div>
							<div
								aria-hidden="true"
								class={cn(
									'pointer-events-none sm:hidden flex items-center absolute inset-x-1 z-30 h-0.5 rounded-full bg-primary opacity-45',
									listDropTarget.side === 'before'
										? isPaper
											? '-top-3'
											: '-top-1.5'
										: isPaper
											? '-bottom-3'
											: '-bottom-1.5'
								)}
							>
								<span class="-ml-1 size-2 shrink-0 rounded-full bg-primary"></span>
							</div>
						{/if}
						<div class="flex min-h-0 flex-1 flex-col">
							<header
								class={cn(
									'flex min-w-0 shrink-0 items-center justify-between gap-1.5 border-b pb-2',
									isPaper ? 'border-(--paper-line) px-1.5' : 'mb-2 border-border/50'
								)}
							>
								{#if editingListId === list.id}
									<form
										onsubmit={(e) => void handleSaveListEdit(e, list.id)}
										class="flex w-full items-center gap-1"
									>
										<input
											type="text"
											bind:value={editingListTitle}
											placeholder={t('newListPlaceholder')}
											use:focusOnMount
											onkeydown={(e) => {
												if (e.key === 'Escape') {
													e.stopPropagation();
													cancelEditList();
												}
											}}
											class="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs font-medium outline-none focus:border-foreground/45"
										/>
										<button
											type="submit"
											aria-label={t('renameList')}
											class="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-accent cursor-pointer"
										>
											<Check class="size-3.5" />
										</button>
										<button
											type="button"
											aria-label={t('cancel')}
											onclick={cancelEditList}
											class="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
										>
											<X class="size-3.5" />
										</button>
									</form>
								{:else}
									<div
										role="button"
										tabindex="0"
										draggable="true"
										title={t('dragListToReorder')}
										ondragstart={(e) => handleListDragStart(e, list.id)}
										ondragend={handleListDragEnd}
										class="flex min-w-0 flex-1 cursor-grab items-center active:cursor-grabbing"
									>
										<h3
											class={cn(
												'truncate font-semibold text-foreground',
												isPaper ? 'text-base' : 'text-sm'
											)}
										>
											{list.title}
										</h3>
									</div>
									<div class="flex shrink-0 items-center gap-1 sm:gap-0">
										{#if !uiStore.hideCompleted}
											<span data-print-task-count class="font-mono text-[11px] text-muted-foreground tabular-nums">
												{completedCount}/{rootTasks.length}
											</span>
										{:else if completedCount > 0}
											{@const isPeeking = Boolean(showCompletedByList[list.id])}
											<button
												type="button"
												data-print-hide
												title={t(isPeeking ? 'hideCompleted' : 'showCompleted')}
												onclick={() => (showCompletedByList[list.id] = !isPeeking)}
												class={cn(
													'inline-flex items-center rounded px-1 py-0.5 font-mono text-[11px] tabular-nums transition-opacity hover:bg-accent hover:text-foreground cursor-pointer print:hidden',
													isPeeking
														? 'bg-accent text-foreground opacity-100'
														: openMenuListId === list.id
															? 'text-muted-foreground opacity-100'
															: 'text-muted-foreground sm:opacity-0 sm:group-hover/list:opacity-100 sm:group-focus-within/list:opacity-100'
												)}
											>
												{completedCount} ✓
											</button>
										{/if}
										<DropdownMenu.Root
											open={openMenuListId === list.id}
											onOpenChange={(open) => {
												openMenuListId = open ? list.id : openMenuListId === list.id ? null : openMenuListId;
											}}
										>
											<DropdownMenu.Trigger
												data-print-hide
												title={t('listActions')}
												aria-label={t('listActions')}
												class={cn(
													'inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-[width,margin,opacity,background-color,color] duration-150 hover:bg-accent hover:text-foreground cursor-pointer',
													isPaper ? 'h-6 w-6' : 'h-6 w-6 sm:h-5',
													openMenuListId === list.id
														? cn('bg-accent text-foreground opacity-100 sm:ml-1', isPaper ? 'sm:w-6' : 'sm:w-5')
														: cn(
																'sm:ml-0 sm:w-0 sm:overflow-hidden sm:opacity-0 sm:pointer-events-none',
																isPaper
																	? 'sm:group-hover/list:ml-1 sm:group-hover/list:w-6 sm:group-hover/list:opacity-100 sm:group-hover/list:pointer-events-auto sm:group-focus-within/list:ml-1 sm:group-focus-within/list:w-6 sm:group-focus-within/list:opacity-100 sm:group-focus-within/list:pointer-events-auto'
																	: 'sm:group-hover/list:ml-1 sm:group-hover/list:w-5 sm:group-hover/list:opacity-100 sm:group-hover/list:pointer-events-auto sm:group-focus-within/list:ml-1 sm:group-focus-within/list:w-5 sm:group-focus-within/list:opacity-100 sm:group-focus-within/list:pointer-events-auto'
															)
												)}
											>
												<EllipsisVertical class="size-4" />
											</DropdownMenu.Trigger>
											<DropdownMenu.Portal>
												<DropdownMenu.Content
													align="end"
													sideOffset={4}
													collisionPadding={8}
													onCloseAutoFocus={(e) => {
														if (editingListId !== null) e.preventDefault();
													}}
													class="z-50 min-w-[11rem] rounded-xl border bg-popover p-1 text-popover-foreground shadow-md outline-none"
												>
													<DropdownMenu.Item
														onSelect={() => startEditList(list)}
														class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
													>
														<Pencil class="size-3.5 text-muted-foreground" />
														<span>{t('renameList')}</span>
													</DropdownMenu.Item>
													<DropdownMenu.Item
														onSelect={() => void plannerStore.duplicateList(list.id)}
														class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
													>
														<Copy class="size-3.5 text-muted-foreground" />
														<span>{t('duplicateList')}</span>
													</DropdownMenu.Item>
													<DropdownMenu.Sub>
														<DropdownMenu.SubTrigger
															disabled={plannerStore.spaces.length === 0 && list.spaceId === null}
															class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[state=open]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
														>
															<span class="flex items-center gap-2">
																<FolderInput class="size-3.5 text-muted-foreground" />
																<span>{t('moveListToBoard')}</span>
															</span>
															<ChevronRight class="size-3.5 text-muted-foreground" />
														</DropdownMenu.SubTrigger>
														<DropdownMenu.SubContent
															sideOffset={4}
															collisionPadding={8}
															class="z-50 min-w-[10rem] rounded-xl border bg-popover p-1 text-popover-foreground shadow-md outline-none"
														>
															<DropdownMenu.Item
																disabled={list.spaceId === null}
																onSelect={() => void plannerStore.moveListToSpace(list.id, null)}
																class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
															>
																<span>{t('principalSpace')}</span>
																{#if list.spaceId === null}
																	<Check class="size-3.5 text-muted-foreground" />
																{/if}
															</DropdownMenu.Item>
															{#each plannerStore.spaces as space (space.id)}
																<DropdownMenu.Item
																	disabled={list.spaceId === space.id}
																	onSelect={() => void plannerStore.moveListToSpace(list.id, space.id)}
																	class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
																>
																	<span class="truncate">{space.title}</span>
																	{#if list.spaceId === space.id}
																		<Check class="size-3.5 shrink-0 text-muted-foreground" />
																	{/if}
																</DropdownMenu.Item>
															{/each}
														</DropdownMenu.SubContent>
													</DropdownMenu.Sub>
													<DropdownMenu.Separator class="my-1 h-px bg-border/60" />
													<DropdownMenu.Item
														disabled={completedCount >= rootTasks.length}
														onSelect={() => void plannerStore.completeAllListTasks(list.id)}
														class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
													>
														<CheckCheck class="size-3.5 text-muted-foreground" />
														<span>{t('completeAllTasks')}</span>
													</DropdownMenu.Item>
													<DropdownMenu.Item
														disabled={completedCount === 0}
														onSelect={() => void plannerStore.clearCompletedList(list.id)}
														class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
													>
														<ListX class="size-3.5 text-muted-foreground" />
														<span>{t('clearCompleted')}</span>
													</DropdownMenu.Item>
													<DropdownMenu.Item
														disabled={rootTasks.length === 0}
														onSelect={() => void plannerStore.clearList(list.id)}
														class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
													>
														<Eraser class="size-3.5 text-muted-foreground" />
														<span>{t('clearList')}</span>
													</DropdownMenu.Item>
													<DropdownMenu.Separator class="my-1 h-px bg-border/60" />
													<DropdownMenu.Item
														onSelect={() => void plannerStore.archiveList(list.id)}
														class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
													>
														<Archive class="size-3.5 text-muted-foreground" />
														<span>{t('archiveList')}</span>
													</DropdownMenu.Item>
													<DropdownMenu.Item
														onSelect={() => void plannerStore.deleteList(list.id)}
														class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-destructive outline-none data-[highlighted]:bg-destructive/15"
													>
														<Trash2 class="size-3.5" />
														<span>{t('deleteList')}</span>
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
										'hover-scrollbar flex-1 min-h-0 overflow-y-auto overflow-x-hidden print:overflow-hidden',
										isPaper ? 'flex flex-col' : 'space-y-0.5 pb-2 pr-0.5'
									)}
								>
									{#each visibleTasks as task (task.id)}
										<div animate:flip={{ duration: 200 }} data-print-task>
											<TaskItem
												{task}
												subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.listTasks)}
											/>
										</div>
									{/each}

									{#if isPaper}
										<form
											onsubmit={(e) => void handleAddTask(e, list.id)}
											class="flex h-8 shrink-0 items-center border-b border-(--paper-line) px-1 print:hidden sm:h-7"
										>
											<div
												class={cn(
													'flex w-full items-center gap-1.5 text-muted-foreground transition-opacity',
													(draftByList[list.id] ?? '').length > 0
														? 'opacity-100'
														: 'opacity-100 sm:opacity-0 sm:group-hover/list:opacity-100 sm:focus-within:opacity-100'
												)}
											>
												<CirclePlus class="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.75} />
												<input
													type="text"
													bind:this={listInputRefs[list.id]}
													bind:value={draftByList[list.id]}
													placeholder={t('addTaskPlaceholder')}
													onblur={() => void commitTaskDraft(list.id)}
													onkeydown={(e) => handleDraftKeydown(e, list.id)}
													class="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/75"
												/>
											</div>
										</form>

										<PaperLinesFiller
											class="cursor-text"
											onclick={() => listInputRefs[list.id]?.focus()}
										/>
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
							<form onsubmit={(e) => void handleAddTask(e, list.id)} class="mt-2 border-t border-border/40 pt-2 print:hidden">
								<div class="flex items-center gap-1.5 rounded-md px-1 py-1 text-muted-foreground transition-colors focus-within:bg-muted/60 focus-within:text-foreground">
									<CirclePlus class="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.75} />
									<input
										type="text"
										bind:value={draftByList[list.id]}
										placeholder={t('addTaskPlaceholder')}
										onblur={() => void commitTaskDraft(list.id)}
										onkeydown={(e) => handleDraftKeydown(e, list.id)}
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
								class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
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
						class="group/newlist flex min-w-0 flex-col text-left cursor-pointer print:hidden sm:h-full sm:min-h-[120px]"
					>
						<span class="flex w-full shrink-0 items-center gap-1.5 border-b border-dashed border-(--paper-line) px-1.5 pb-2 text-base font-semibold text-muted-foreground transition-colors group-hover/newlist:text-foreground">
							<Plus class="size-4 shrink-0" />
							<span class="truncate">{t('newList')}</span>
						</span>
						<span class="hidden w-full flex-1 basis-0 min-h-0 overflow-hidden opacity-45 transition-opacity group-hover/newlist:opacity-100 sm:block">
							{#each Array.from({ length: 40 }, (_, i) => i) as idx (idx)}
								<span class="block h-8 border-b border-dashed border-(--paper-line) sm:h-7"></span>
							{/each}
						</span>
					</button>
				{:else}
					<button
						type="button"
						onclick={() => (creatingList = true)}
						class="flex min-h-12 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/80 bg-card/50 p-4 text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-card hover:text-foreground cursor-pointer print:hidden sm:h-full sm:min-h-[120px]"
					>
						<Plus class="size-4" />
						<span class="text-xs font-medium">{t('newList')}</span>
					</button>
				{/if}
			</div>
		{/if}
	</div>
</section>

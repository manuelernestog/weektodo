<script lang="ts">
	import Plus from 'lucide-svelte/icons/plus';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import type { TaskList } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount } from '$lib/utils';
	import ListColumn from './ListColumn.svelte';

	let creatingList = $state(false);
	let newListTitle = $state('');
	let editingListId = $state<string | null>(null);
	let editingListTitle = $state('');
	let openMenuListId = $state<string | null>(null);
	let showCompletedByList = $state<Record<string, boolean>>({});
	let draftByList = $state<Record<string, string>>({});
	let dragOverTaskListId = $state<string | null>(null);
	let draggingListId = $state<string | null>(null);
	let listDropTarget = $state<{ listId: string; side: 'before' | 'after' } | null>(null);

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

	async function applyListReorder(
		sourceListId: string,
		target: { listId: string; side: 'before' | 'after' }
	) {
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
	data-tour="lists-panel"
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
					{t('noListsInSpace')}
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
				class={cn(
					'flex flex-col pb-14 print:grid print:flex-1 print:min-h-0 print:grid-flow-col print:gap-2 print:pb-0 sm:grid sm:flex-1 sm:min-h-0 sm:grid-flow-col sm:grid-rows-[minmax(0,1fr)] sm:pb-0',
					isPaper ? 'gap-6 sm:gap-5' : 'gap-3'
				)}
			>
				{#each plannerStore.lists as list (list.id)}
					<ListColumn
						{list}
						{isPaper}
						{draggingListId}
						{dragOverTaskListId}
						{listDropTarget}
						{editingListId}
						{editingListTitle}
						{openMenuListId}
						showCompletedHere={!uiStore.hideCompleted || Boolean(showCompletedByList[list.id])}
						isPeekingCompleted={Boolean(showCompletedByList[list.id])}
						draftValue={draftByList[list.id] ?? ''}
						onEditingTitleChange={(val) => (editingListTitle = val)}
						onStartEditList={startEditList}
						onCancelEditList={cancelEditList}
						onSaveListEdit={(e, id) => void handleSaveListEdit(e, id)}
						onMenuOpenChange={(open) => {
							openMenuListId = open ? list.id : openMenuListId === list.id ? null : openMenuListId;
						}}
						onToggleShowCompleted={() =>
							(showCompletedByList[list.id] = !showCompletedByList[list.id])}
						onDraftChange={(val) => (draftByList[list.id] = val)}
						onCommitDraft={() => void commitTaskDraft(list.id)}
						onAddTask={(e) => void handleAddTask(e, list.id)}
						onDraftKeydown={(e) => handleDraftKeydown(e, list.id)}
						onListDragStart={(e) => handleListDragStart(e, list.id)}
						onListDragEnd={handleListDragEnd}
						onDragEnter={(e, draggedInList) => {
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
							if (!draggedInList) dragOverTaskListId = list.id;
						}}
						onDragOver={(e, draggedInList) => {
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
							dragOverTaskListId = draggedInList ? null : list.id;
						}}
						onDragLeave={(e) => {
							if (
								e.currentTarget instanceof HTMLElement &&
								e.currentTarget.contains(e.relatedTarget as Node | null)
							) {
								return;
							}
							if (dragOverTaskListId === list.id) dragOverTaskListId = null;
							if (listDropTarget?.listId === list.id) listDropTarget = null;
						}}
						onDrop={(e) => void handleDropOnList(e, list.id)}
					/>
				{/each}

				{#if creatingList}
					<div
						class={cn(
							'flex min-w-0 flex-col sm:h-full sm:min-h-[120px]',
							!isPaper &&
								'justify-between rounded-xl border border-dashed border-border bg-card/80 p-3'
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

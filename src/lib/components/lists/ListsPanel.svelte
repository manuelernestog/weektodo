<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
	import GripVertical from 'lucide-svelte/icons/grip-vertical';
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { Select, SelectContent, SelectItem, SelectTrigger } from '$lib/components/ui/select';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import {
		DEFAULT_SPACE_VALUE,
		NEW_SPACE_OPTION,
		uiStore
	} from '$lib/stores/ui.svelte';
	import { cn, focusOnMount } from '$lib/utils';

	let creatingSpace = $state(false);
	let newSpaceTitle = $state('');
	let creatingList = $state(false);
	let newListTitle = $state('');
	let draftByList = $state<Record<string, string>>({});
	let dragOverTaskListId = $state<string | null>(null);
	let draggingListId = $state<string | null>(null);
	let dragOverReorderListId = $state<string | null>(null);

	const selectedSpaceValue = $derived(uiStore.activeSpaceId ?? DEFAULT_SPACE_VALUE);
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

	function handleSpaceChange(value: string) {
		if (value === NEW_SPACE_OPTION) {
			creatingSpace = true;
			newSpaceTitle = '';
			return;
		}
		void plannerStore.setActiveSpace(value === DEFAULT_SPACE_VALUE ? null : value);
	}

	async function handleCreateSpace(event: SubmitEvent) {
		event.preventDefault();
		const title = newSpaceTitle.trim();
		if (!title) return;
		newSpaceTitle = '';
		creatingSpace = false;
		await plannerStore.createSpace(title);
	}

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
		uiStore.layoutMode === 'split'
			? 'px-3 pb-3 pt-1 sm:px-4 sm:pb-4 sm:pt-1.5'
			: 'p-3 sm:p-4'
	)}
>
	<!-- Barra compacta solo en móvil hasta la fase de adaptación móvil -->
	<div class="mb-2 flex flex-wrap items-center justify-between gap-2 border-b pb-2 sm:hidden">
		<div class="flex items-center gap-2">
			<span class="text-xs font-medium text-muted-foreground">{t('spaceLabel')}</span>
			{#if creatingSpace}
				<form onsubmit={handleCreateSpace} class="flex items-center gap-1">
					<input
						type="text"
						bind:value={newSpaceTitle}
						placeholder={t('newSpacePlaceholder')}
						use:focusOnMount
						onkeydown={(e) => {
							if (e.key === 'Escape') {
								creatingSpace = false;
								newSpaceTitle = '';
							}
						}}
						class="h-8 w-44 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
					/>
					<Button type="submit" variant="secondary" size="icon" class="size-8" aria-label={t('saveSpace')}>
						<Check class="size-3.5" />
					</Button>
					<Button
						variant="ghost"
						size="icon"
						class="size-8"
						aria-label={t('cancel')}
						onclick={() => {
							creatingSpace = false;
							newSpaceTitle = '';
						}}
					>
						<X class="size-3.5" />
					</Button>
				</form>
			{:else}
				<Select type="single" value={selectedSpaceValue} onValueChange={handleSpaceChange}>
					<SelectTrigger class="w-44">
						<span class="truncate">{selectedLabel}</span>
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={DEFAULT_SPACE_VALUE} label={t('principalSpace')} />
						{#each plannerStore.spaces as space (space.id)}
							<SelectItem value={space.id} label={space.title} />
						{/each}
						<SelectItem value={NEW_SPACE_OPTION} label={t('newSpaceOption')} />
					</SelectContent>
				</Select>
				{#if uiStore.activeSpaceId !== null}
					<Button
						variant="ghost"
						size="icon"
						class="size-7 text-muted-foreground hover:text-destructive"
						title={t('deleteSpace')}
						aria-label={t('deleteSpace')}
						onclick={() => {
							if (uiStore.activeSpaceId) void plannerStore.deleteSpace(uiStore.activeSpaceId);
						}}
					>
						<Trash2 class="size-3.5" />
					</Button>
				{/if}
			{/if}
		</div>
	</div>

	<div class="flex flex-1 min-h-0 flex-col overflow-x-auto overflow-y-hidden">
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
				style="grid-auto-columns: max(156px, calc((100% - ({boardCols} - 1) * 0.75rem) / {boardCols}));"
				class="grid flex-1 min-h-0 grid-flow-col gap-3"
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
							'group/list flex min-h-[180px] min-w-0 flex-col justify-between rounded-xl border border-border/80 bg-card p-3 shadow-xs transition-colors',
							draggingListId === list.id && 'opacity-50',
							dragOverTaskListId === list.id && 'border-primary/60 bg-primary/5 ring-1 ring-inset ring-primary/30',
							dragOverReorderListId === list.id && 'border-primary ring-2 ring-primary/30'
						)}
					>
						<div class="flex min-h-0 flex-1 flex-col">
							<header class="mb-2 flex items-center justify-between gap-1.5 border-b border-border/50 pb-2">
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

							{#if rootTasks.length > 0}
								<div class="mb-2 h-[2px] w-full overflow-hidden rounded-full bg-secondary">
									<div
										class="h-full bg-primary/75 transition-all"
										style="width: {progressPct}%"
									></div>
								</div>
							{/if}

							<div class="flex-1 min-h-0 space-y-0.5 overflow-y-auto pr-0.5">
								{#each rootTasks as task (task.id)}
									<TaskItem
										{task}
										subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.listTasks)}
									/>
								{/each}
							</div>
						</div>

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
					</article>
				{/each}

				{#if creatingList}
					<div class="flex min-h-[180px] min-w-0 flex-col justify-between rounded-xl border border-dashed border-border bg-card/80 p-3">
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
				{:else}
					<button
						type="button"
						onclick={() => (creatingList = true)}
						class="flex min-h-[180px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/80 bg-card/50 p-4 text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-card hover:text-foreground cursor-pointer"
					>
						<Plus class="size-4" />
						<span class="text-xs font-medium">{t('newList')}</span>
					</button>
				{/if}
			</div>
		{/if}
	</div>
</section>

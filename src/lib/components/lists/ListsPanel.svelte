<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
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
	let dragOverListId = $state<string | null>(null);

	const selectedSpaceValue = $derived(uiStore.activeSpaceId ?? DEFAULT_SPACE_VALUE);
	const selectedLabel = $derived.by(() => {
		if (uiStore.activeSpaceId === null) return t('principalSpace');
		const found = plannerStore.spaces.find((s) => s.id === uiStore.activeSpaceId);
		return found?.title ?? t('principalSpace');
	});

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

	async function handleDropOnList(event: DragEvent, listId: string) {
		event.preventDefault();
		dragOverListId = null;
		const taskId = event.dataTransfer?.getData('text/plain') || uiStore.draggingTaskId;
		uiStore.setDraggingTask(null);
		if (!taskId) return;
		await plannerStore.moveTaskToList(taskId, listId);
	}
</script>

<section class="flex h-full min-h-0 flex-col bg-muted/15">
	<div class="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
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

		{#if creatingList}
			<form onsubmit={handleCreateList} class="flex items-center gap-1">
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
					class="h-8 w-44 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
				/>
				<Button type="submit" variant="secondary" size="sm" class="h-8 text-xs">
					{t('create')}
				</Button>
				<Button
					variant="ghost"
					size="icon"
					class="size-8"
					aria-label={t('cancel')}
					onclick={() => {
						creatingList = false;
						newListTitle = '';
					}}
				>
					<X class="size-3.5" />
				</Button>
			</form>
		{:else}
			<Button variant="ghost" size="sm" onclick={() => (creatingList = true)}>
				<Plus class="size-3.5" />
				{t('newList')}
			</Button>
		{/if}
	</div>

	<div class="flex flex-1 gap-3 overflow-x-auto p-3">
		{#if plannerStore.lists.length === 0 && !creatingList}
			<div class="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed p-6 text-center">
				<p class="text-sm text-muted-foreground">
					{t('noListsInSpace')} <span class="font-medium text-foreground">{selectedLabel}</span>.
				</p>
				<Button variant="outline" size="sm" class="mt-3" onclick={() => (creatingList = true)}>
					<Plus class="size-3.5" />
					{t('createFirstList')}
				</Button>
			</div>
		{:else}
			{#each plannerStore.lists as list (list.id)}
				{@const rootTasks = plannerStore.getRootTasksForList(list.id)}
				{@const completedCount = rootTasks.filter((t) => t.completed).length}
				{@const progressPct = rootTasks.length > 0 ? Math.round((completedCount / rootTasks.length) * 100) : 0}
				<article
					ondragenter={(e) => {
						if (!uiStore.draggingTaskId) return;
						e.preventDefault();
						if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
						dragOverListId = list.id;
					}}
					ondragover={(e) => {
						if (!uiStore.draggingTaskId) return;
						e.preventDefault();
						if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
						dragOverListId = list.id;
					}}
					ondragleave={(e) => {
						if (
							e.currentTarget instanceof HTMLElement &&
							e.currentTarget.contains(e.relatedTarget as Node | null)
						) {
							return;
						}
						if (dragOverListId === list.id) dragOverListId = null;
					}}
					ondrop={(e) => void handleDropOnList(e, list.id)}
					class={cn(
						'group/list flex w-72 shrink-0 flex-col rounded-lg border bg-card p-3 shadow-xs transition-colors',
						dragOverListId === list.id && 'border-primary/60 bg-primary/5'
					)}
				>
					<header class="mb-2 flex items-center justify-between gap-2">
						<h3 class="truncate text-sm font-medium">{list.title}</h3>
						<div class="flex items-center gap-1.5">
							<span class="text-[11px] text-muted-foreground">
								{completedCount}/{rootTasks.length}
							</span>
							<button
								type="button"
								title={t('deleteList')}
								aria-label={t('deleteList')}
								onclick={() => void plannerStore.deleteList(list.id)}
								class="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/15 hover:text-destructive group-hover/list:opacity-100 cursor-pointer"
							>
								<Trash2 class="size-3" />
							</button>
						</div>
					</header>

					<div class="mb-2.5 h-1 w-full overflow-hidden rounded-full bg-secondary">
						<div
							class="h-full bg-primary/80 transition-all"
							style="width: {progressPct}%"
						></div>
					</div>

					<div class="flex-1 space-y-1 overflow-y-auto">
						{#each rootTasks as task (task.id)}
							<TaskItem
								{task}
								subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.listTasks)}
							/>
						{/each}
					</div>

					<form onsubmit={(e) => void handleAddTask(e, list.id)} class="mt-2 border-t pt-2">
						<div class="flex items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground focus-within:bg-accent/50 focus-within:text-foreground">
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
		{/if}
	</div>
</section>

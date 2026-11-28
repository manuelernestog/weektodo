<script lang="ts">
	import FolderKanban from 'lucide-svelte/icons/folder-kanban';
	import Pencil from 'lucide-svelte/icons/pencil';
	import Plus from 'lucide-svelte/icons/plus';
	import X from 'lucide-svelte/icons/x';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { formatTimeRange } from '$lib/domain/dates';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	const block = $derived(
		uiStore.focusTaskId ? plannerStore.getTaskByIdFromCache(uiStore.focusTaskId) : null
	);

	const linkedList = $derived(
		block?.linkedListId
			? (plannerStore.allLists.find((l) => l.id === block.linkedListId) ?? null)
			: null
	);

	const linkedSpace = $derived(
		block?.linkedSpaceId
			? (plannerStore.spaces.find((s) => s.id === block.linkedSpaceId) ?? null)
			: null
	);

	const spaceLists = $derived(
		linkedSpace ? plannerStore.getListsInSpace(linkedSpace.id) : []
	);

	const progress = $derived.by(() => {
		if (linkedList) return plannerStore.getListProgress(linkedList.id);
		if (linkedSpace) return plannerStore.getSpaceProgress(linkedSpace.id);
		return { completed: 0, total: 0 };
	});

	const progressPct = $derived(
		progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0
	);

	let draftByList = $state<Record<string, string>>({});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.focusTaskId !== null) {
			uiStore.closeFocusDrawer();
		}
	}

	async function handleAddTask(event: SubmitEvent, listId: string) {
		event.preventDefault();
		const title = (draftByList[listId] ?? '').trim();
		if (!title) return;
		draftByList[listId] = '';
		await plannerStore.createTaskInList(listId, title);
		await plannerStore.refreshLinkedTasks();
	}

	function openBlockEditor() {
		if (!block) return;
		const id = block.id;
		uiStore.closeFocusDrawer();
		uiStore.openTaskDetail(id);
	}

	function openSpaceInLists() {
		if (!linkedSpace) return;
		const spaceId = linkedSpace.id;
		uiStore.closeFocusDrawer();
		void plannerStore.setActiveSpace(spaceId);
		if (typeof window !== 'undefined' && window.innerWidth >= 640) {
			if (uiStore.layoutMode === 'week') {
				uiStore.setLayoutMode('split');
			}
		} else {
			uiStore.setMobileTab('lists');
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if block && (linkedList || linkedSpace)}
	<div class="fixed inset-0 z-50 flex justify-end">
		<button
			type="button"
			aria-label={t('close')}
			onclick={() => uiStore.closeFocusDrawer()}
			class="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('focusMode')}
			class="fixed inset-x-0 bottom-0 z-10 flex max-h-[85dvh] flex-col rounded-t-2xl border-t bg-background shadow-2xl sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-96 sm:rounded-none sm:border-t-0 sm:border-l"
		>
			<header class="space-y-2.5 border-b px-4 py-3">
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
							<FolderKanban class="size-3.5" />
							<span>{t('focusMode')}</span>
							{#if block.startMinute !== null}
								<span>·</span>
								<span class="font-mono">
									{formatTimeRange(block.startMinute, block.durationMinutes, uiStore.timeFormat)}
								</span>
							{/if}
						</div>
						<h2 class={cn('mt-0.5 truncate text-base font-semibold', block.completed && 'line-through opacity-60')}>
							{block.title}
						</h2>
					</div>

					<div class="flex shrink-0 items-center gap-1">
						<Button
							variant="ghost"
							size="icon"
							class="size-8"
							title={t('editBlock')}
							aria-label={t('editBlock')}
							onclick={openBlockEditor}
						>
							<Pencil class="size-3.5" />
						</Button>
						<Button
							variant="ghost"
							size="icon"
							class="size-8"
							aria-label={t('close')}
							onclick={() => uiStore.closeFocusDrawer()}
						>
							<X class="size-4" />
						</Button>
					</div>
				</div>

				<div class="flex items-center justify-between gap-3">
					<label class="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
						<Checkbox
							checked={block.completed}
							onCheckedChange={(val) => void plannerStore.toggleTask(block.id, Boolean(val))}
							class="size-3.5"
						/>
						<span>{block.completed ? t('sessionCompleted') : t('markSessionDone')}</span>
					</label>

					<span class="font-mono text-xs text-muted-foreground">
						{progress.completed}/{progress.total}
					</span>
				</div>

				<div class="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
					<div
						class="h-full bg-primary transition-all"
						style="width: {progressPct}%"
					></div>
				</div>
			</header>

			<div class="flex-1 space-y-4 overflow-y-auto p-4">
				{#if linkedList}
					{@const rootTasks = plannerStore.getRootTasksForLinkedList(linkedList.id)}
					{#if rootTasks.length === 0}
						<p class="py-4 text-center text-xs text-muted-foreground">{t('noTasksInList')}</p>
					{:else}
						<div class="space-y-1">
							{#each rootTasks as task (task.id)}
								<TaskItem
									{task}
									subtasks={plannerStore.getSubtasksForLinkedTask(task.id)}
								/>
							{/each}
						</div>
					{/if}

					<form onsubmit={(e) => void handleAddTask(e, linkedList.id)} class="border-t pt-2">
						<div class="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-muted-foreground focus-within:bg-accent/50 focus-within:text-foreground">
							<Plus class="size-3.5 shrink-0" />
							<input
								type="text"
								bind:value={draftByList[linkedList.id]}
								placeholder={t('addTaskPlaceholder')}
								class="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
							/>
						</div>
					</form>
				{:else if linkedSpace}
					{#each spaceLists as list (list.id)}
						{@const rootTasks = plannerStore.getRootTasksForLinkedList(list.id)}
						{@const listProg = plannerStore.getListProgress(list.id)}
						<div class="rounded-lg border bg-card p-3">
							<div class="mb-2 flex items-center justify-between gap-2">
								<h3 class="truncate text-xs font-semibold">{list.title}</h3>
								<span class="text-[11px] text-muted-foreground">
									{listProg.completed}/{listProg.total}
								</span>
							</div>
							<div class="space-y-1">
								{#each rootTasks as task (task.id)}
									<TaskItem
										{task}
										subtasks={plannerStore.getSubtasksForLinkedTask(task.id)}
									/>
								{/each}
							</div>
							<form onsubmit={(e) => void handleAddTask(e, list.id)} class="mt-2 border-t pt-1.5">
								<div class="flex items-center gap-1 text-muted-foreground focus-within:text-foreground">
									<Plus class="size-3 shrink-0" />
									<input
										type="text"
										bind:value={draftByList[list.id]}
										placeholder={t('addTaskPlaceholder')}
										class="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
									/>
								</div>
							</form>
						</div>
					{/each}

					<Button variant="outline" size="sm" class="w-full text-xs" onclick={openSpaceInLists}>
						{t('openInLists')}
					</Button>
				{/if}
			</div>
		</div>
	</div>
{/if}

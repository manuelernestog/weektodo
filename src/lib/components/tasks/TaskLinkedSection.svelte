<script lang="ts">
	import ArrowUpRight from 'lucide-svelte/icons/arrow-up-right';
	import FolderKanban from 'lucide-svelte/icons/folder-kanban';
	import Plus from 'lucide-svelte/icons/plus';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { Button } from '$lib/components/ui/button';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';

	interface Props {
		task: Task;
	}

	let { task }: Props = $props();

	const linkedList = $derived(
		task.linkedListId
			? (plannerStore.allLists.find((l) => l.id === task.linkedListId) ?? null)
			: null
	);

	const linkedSpace = $derived(
		task.linkedSpaceId
			? (plannerStore.spaces.find((s) => s.id === task.linkedSpaceId) ?? null)
			: null
	);

	const spaceLists = $derived(
		linkedSpace ? plannerStore.getListsInSpace(linkedSpace.id) : []
	);

	const targetSpaceId = $derived(
		linkedSpace ? linkedSpace.id : (linkedList?.spaceId ?? null)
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

	async function handleAddTask(event: SubmitEvent, listId: string) {
		event.preventDefault();
		const title = (draftByList[listId] ?? '').trim();
		if (!title) return;
		draftByList[listId] = '';
		await plannerStore.createTaskInList(listId, title);
		await plannerStore.refreshLinkedTasks();
	}

	function openTargetInBoard() {
		const spaceId = targetSpaceId;
		uiStore.closeTaskDetail();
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

{#if linkedList || linkedSpace}
	<div class="space-y-3 overflow-x-hidden border-t pt-3">
		<div class="space-y-2">
			<div class="flex items-center justify-between gap-2">
				<div class="flex min-w-0 items-center gap-1.5">
					<FolderKanban class="size-3.5 shrink-0 text-muted-foreground" />
					<span class="truncate text-xs font-semibold text-foreground">
						{linkedList?.title ?? linkedSpace?.title}
					</span>
				</div>

				<div class="flex shrink-0 items-center gap-2">
					<span class="font-mono text-[11px] text-muted-foreground tabular-nums">
						{progress.completed}/{progress.total}
					</span>
					<Button
						variant="ghost"
						size="sm"
						class="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
						onclick={openTargetInBoard}
					>
						<span>{t('openInLists')}</span>
						<ArrowUpRight class="size-3" />
					</Button>
				</div>
			</div>

			<div class="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
				<div
					class="h-full bg-primary transition-all"
					style="width: {progressPct}%"
				></div>
			</div>
		</div>

		{#if linkedList}
			{@const rootTasks = plannerStore.getRootTasksForLinkedList(linkedList.id)}
			<div class="space-y-1">
				{#if rootTasks.length === 0}
					<p class="py-3 text-center text-xs text-muted-foreground">{t('noTasksInList')}</p>
				{:else}
					<div class="space-y-0.5">
						{#each rootTasks as item (item.id)}
							<TaskItem
								task={item}
								subtasks={plannerStore.getSubtasksForLinkedTask(item.id)}
							/>
						{/each}
					</div>
				{/if}

				<form onsubmit={(e) => void handleAddTask(e, linkedList.id)} class="pt-1">
					<div class="flex items-center gap-1.5 rounded-md border border-transparent px-1.5 py-1 text-muted-foreground focus-within:border-foreground/30 focus-within:bg-muted/25 focus-within:text-foreground">
						<Plus class="size-3.5 shrink-0" />
						<input
							type="text"
							bind:value={draftByList[linkedList.id]}
							placeholder={t('addTaskPlaceholder')}
							class="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
						/>
					</div>
				</form>
			</div>
		{:else if linkedSpace}
			{#if spaceLists.length === 0}
				<p class="py-3 text-center text-xs text-muted-foreground">{t('noTasksInList')}</p>
			{:else}
				<div class="space-y-2.5">
					{#each spaceLists as list (list.id)}
						{@const rootTasks = plannerStore.getRootTasksForLinkedList(list.id)}
						{@const listProg = plannerStore.getListProgress(list.id)}
						<div class="rounded-lg border bg-muted/20 p-2.5">
							<div class="mb-1.5 flex items-center justify-between gap-2 px-1">
								<h3 class="truncate text-xs font-semibold">{list.title}</h3>
								<span class="font-mono text-[11px] text-muted-foreground tabular-nums">
									{listProg.completed}/{listProg.total}
								</span>
							</div>
							{#if rootTasks.length > 0}
								<div class="space-y-0.5">
									{#each rootTasks as item (item.id)}
										<TaskItem
											task={item}
											subtasks={plannerStore.getSubtasksForLinkedTask(item.id)}
										/>
									{/each}
								</div>
							{/if}
							<form onsubmit={(e) => void handleAddTask(e, list.id)} class="mt-1.5 border-t pt-1.5">
								<div class="flex items-center gap-1.5 rounded px-1 py-0.5 text-muted-foreground focus-within:text-foreground">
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
				</div>
			{/if}
		{/if}
	</div>
{/if}

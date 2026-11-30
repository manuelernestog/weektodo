<script lang="ts">
	import Bell from 'lucide-svelte/icons/bell';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import FileText from 'lucide-svelte/icons/file-text';
	import FolderKanban from 'lucide-svelte/icons/folder-kanban';
	import Pencil from 'lucide-svelte/icons/pencil';
	import Plus from 'lucide-svelte/icons/plus';
	import Repeat from 'lucide-svelte/icons/repeat';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { formatTimeRange } from '$lib/domain/dates';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount } from '$lib/utils';
	import Self from './TaskItem.svelte';

	interface Props {
		task: Task;
		subtasks?: Task[];
		compact?: boolean;
	}

	let { task, subtasks = [], compact = false }: Props = $props();

	let isEditing = $state(false);
	let editTitle = $state('');
	let showSubtasks = $state(false);
	let addingSubtask = $state(false);
	let newSubtaskTitle = $state('');
	let isDropTarget = $state(false);

	const isRoot = $derived(task.parentId === null);
	const completedSubtasks = $derived(subtasks.filter((s) => s.completed).length);
	const timeBadge = $derived(
		task.startMinute !== null
			? formatTimeRange(task.startMinute, task.durationMinutes, uiStore.timeFormat)
			: null
	);
	const durationBadge = $derived(
		task.startMinute === null && task.durationMinutes ? `${task.durationMinutes}m` : null
	);
	const linkedInfo = $derived.by(() => {
		if (task.linkedListId) {
			const name = plannerStore.getListTitleById(task.linkedListId);
			const prog = plannerStore.getListProgress(task.linkedListId);
			return name ? { label: `${name} · ${prog.completed}/${prog.total}`, type: 'list' as const } : null;
		}
		if (task.linkedSpaceId) {
			const name = plannerStore.getSpaceTitleById(task.linkedSpaceId);
			const prog = plannerStore.getSpaceProgress(task.linkedSpaceId);
			return name ? { label: `${name} · ${prog.completed}/${prog.total}`, type: 'space' as const } : null;
		}
		return null;
	});

	function canAcceptAsSubtask(draggedId: string | null): boolean {
		if (!isRoot || !draggedId || draggedId === task.id) return false;
		if (plannerStore.hasSubtasks(draggedId)) return false;
		if (subtasks.some((s) => s.id === draggedId)) return false;
		return true;
	}

	function handleDragStart(event: DragEvent) {
		if (isEditing) {
			event.preventDefault();
			return;
		}
		event.stopPropagation();
		uiStore.setDraggingTask(task.id);
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', task.id);
		}
	}

	function handleDragEnd() {
		uiStore.setDraggingTask(null);
		isDropTarget = false;
	}

	function handleDragOver(event: DragEvent) {
		if (!canAcceptAsSubtask(uiStore.draggingTaskId)) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) {
			event.dataTransfer.dropEffect = 'move';
		}
		isDropTarget = true;
	}

	function handleDragLeave(event: DragEvent) {
		if (
			event.currentTarget instanceof HTMLElement &&
			event.currentTarget.contains(event.relatedTarget as Node | null)
		) {
			return;
		}
		isDropTarget = false;
	}

	async function handleDrop(event: DragEvent) {
		const draggedId =
			event.dataTransfer?.getData('text/plain') || uiStore.draggingTaskId;
		isDropTarget = false;
		if (!canAcceptAsSubtask(draggedId) || !draggedId) return;
		event.preventDefault();
		event.stopPropagation();
		uiStore.setDraggingTask(null);
		showSubtasks = true;
		await plannerStore.moveTaskToSubtask(draggedId, task.id);
	}

	function handleLinkedBadgeClick(event: MouseEvent) {
		event.stopPropagation();
		if (task.linkedSpaceId && typeof window !== 'undefined' && window.innerWidth >= 640 && uiStore.layoutMode === 'split') {
			void plannerStore.setActiveSpace(task.linkedSpaceId);
			return;
		}
		uiStore.openFocusDrawer(task.id);
	}

	function startEditing() {
		editTitle = task.title;
		isEditing = true;
	}

	async function saveEdit() {
		const trimmed = editTitle.trim();
		isEditing = false;
		if (!trimmed || trimmed === task.title) return;
		await plannerStore.updateTaskTitle(task.id, trimmed);
	}

	function handleEditKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void saveEdit();
		} else if (event.key === 'Escape') {
			isEditing = false;
		}
	}

	async function handleAddSubtask(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = newSubtaskTitle.trim();
		if (!trimmed) return;
		newSubtaskTitle = '';
		await plannerStore.createSubtask(task.id, trimmed);
		showSubtasks = true;
	}
</script>

<div class="group/task rounded-md transition-colors">
	<div
		draggable={!isEditing}
		ondragstart={handleDragStart}
		ondragend={handleDragEnd}
		ondragenter={handleDragOver}
		ondragover={handleDragOver}
		ondragleave={handleDragLeave}
		ondrop={(e) => void handleDrop(e)}
		role="listitem"
		class={cn(
			'relative flex items-start gap-2 rounded-md border border-transparent px-1 py-1 text-[13px] transition-colors hover:bg-muted/60',
			compact && 'py-0.5 text-xs',
			task.completed && 'text-muted-foreground',
			isDropTarget && 'border-primary/60 bg-primary/10'
		)}
	>
		<Checkbox
			variant="circle"
			color={task.color}
			checked={task.completed}
			onCheckedChange={(val) => {
				void plannerStore.toggleTask(task.id, Boolean(val));
			}}
			class={cn('mt-[3px]', compact && 'mt-[2px] size-3')}
		/>

		<div class="min-w-0 flex-1">
			{#if isEditing}
				<input
					type="text"
					bind:value={editTitle}
					onblur={() => void saveEdit()}
					onkeydown={handleEditKeydown}
					use:focusOnMount
					class="w-full rounded border border-input bg-background px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-ring"
				/>
			{:else}
				<button
					type="button"
					onclick={() => uiStore.openTaskDetail(task.id)}
					class={cn(
						'w-full text-left leading-snug break-words cursor-pointer',
						task.completed && 'line-through opacity-75'
					)}
				>
					{task.title}
				</button>
			{/if}

			{#if timeBadge || durationBadge || linkedInfo || task.notes || task.recurrenceId || task.reminderAt !== null || (isRoot && subtasks.length > 0)}
				<div class="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
					{#if timeBadge}
						<span class="rounded bg-muted px-1.5 py-0.2 font-mono text-[10px] tabular-nums">{timeBadge}</span>
					{:else if durationBadge}
						<span class="rounded bg-muted px-1.5 py-0.2 font-mono text-[10px] tabular-nums">{durationBadge}</span>
					{/if}
					{#if linkedInfo}
						<button
							type="button"
							title={t('focusMode')}
							onclick={handleLinkedBadgeClick}
							class="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.2 text-[11px] text-foreground/85 hover:bg-accent cursor-pointer"
						>
							<FolderKanban class="size-2.5" />
							<span>{linkedInfo.label}</span>
						</button>
					{/if}
					{#if task.recurrenceId}
						<span title={t('repeat')} class="inline-flex items-center">
							<Repeat class="size-3" />
						</span>
					{/if}
					{#if task.reminderAt !== null}
						<span title={t('reminder')} class="inline-flex items-center">
							<Bell class="size-3" />
						</span>
					{/if}
					{#if task.notes}
						<span title={t('hasNotes')} class="inline-flex items-center">
							<FileText class="size-3" />
						</span>
					{/if}
					{#if isRoot && subtasks.length > 0}
						<button
							type="button"
							onclick={() => (showSubtasks = !showSubtasks)}
							class="inline-flex items-center gap-0.5 rounded px-1 py-0.2 hover:bg-muted cursor-pointer"
						>
							{#if showSubtasks}
								<ChevronDown class="size-3" />
							{:else}
								<ChevronRight class="size-3" />
							{/if}
							<span class="font-mono text-[10px] tabular-nums">{completedSubtasks}/{subtasks.length}</span>
						</button>
					{/if}
				</div>
			{/if}
		</div>

		{#if !isEditing}
			<div
				class="absolute right-1 top-0.5 flex shrink-0 items-center gap-0.5 rounded-md border border-border/60 bg-card/95 px-0.5 py-0.5 opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-hover/task:opacity-100 focus-within:opacity-100"
			>
				{#if isRoot}
					<button
						type="button"
						title={t('addSubtask')}
						aria-label={t('addSubtask')}
						onclick={() => {
							showSubtasks = true;
							addingSubtask = !addingSubtask;
						}}
						class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
					>
						<Plus class="size-3" />
					</button>
				{/if}
				<button
					type="button"
					title={t('rename')}
					aria-label={t('rename')}
					onclick={startEditing}
					class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
				>
					<Pencil class="size-3" />
				</button>
				<button
					type="button"
					title={t('delete')}
					aria-label={t('delete')}
					onclick={() => {
						if (isRoot && task.recurrenceId) {
							uiStore.requestRecurringDelete(task.id);
						} else {
							void plannerStore.deleteTask(task.id);
						}
					}}
					class="rounded p-0.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
				>
					<Trash2 class="size-3" />
				</button>
			</div>
		{/if}
	</div>

	{#if isRoot && (showSubtasks || addingSubtask)}
		<div class="ml-5 mt-0.5 space-y-0.5 border-l pl-2">
			{#each subtasks as sub (sub.id)}
				<Self task={sub} compact={true} />
			{/each}

			{#if addingSubtask}
				<form onsubmit={handleAddSubtask} class="flex items-center gap-1 py-0.5">
					<input
						type="text"
						bind:value={newSubtaskTitle}
						placeholder={t('newSubtaskPlaceholder')}
						onkeydown={(e) => {
							if (e.key === 'Escape') {
								addingSubtask = false;
								newSubtaskTitle = '';
							}
						}}
						class="h-6 w-full rounded border border-input bg-background px-2 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
					/>
				</form>
			{/if}
		</div>
	{/if}
</div>

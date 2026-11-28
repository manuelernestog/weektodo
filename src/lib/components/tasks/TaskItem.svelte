<script lang="ts">
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Pencil from 'lucide-svelte/icons/pencil';
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { formatTimeRange } from '$lib/domain/dates';
	import type { Task } from '$lib/domain/types';
	import { plannerStore } from '$lib/stores/planner.svelte';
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

	const isRoot = $derived(task.parentId === null);
	const completedSubtasks = $derived(subtasks.filter((s) => s.completed).length);
	const timeBadge = $derived(
		task.startMinute !== null ? formatTimeRange(task.startMinute, task.durationMinutes) : null
	);
	const linkedLabel = $derived.by(() => {
		if (task.linkedListId) {
			return plannerStore.getListTitleById(task.linkedListId);
		}
		if (task.linkedSpaceId) {
			return plannerStore.getSpaceTitleById(task.linkedSpaceId);
		}
		return null;
	});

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
		class={cn(
			'flex items-start gap-2 rounded-md border border-transparent px-1.5 py-1 text-sm transition-colors hover:border-border hover:bg-accent/40',
			compact && 'py-0.5 text-xs',
			task.completed && 'opacity-55'
		)}
	>
		<Checkbox
			checked={task.completed}
			onCheckedChange={(val) => {
				void plannerStore.toggleTask(task.id, Boolean(val));
			}}
			class={cn('mt-0.5', compact && 'size-3.5')}
		/>

		<div class="min-w-0 flex-1">
			{#if isEditing}
				<input
					type="text"
					bind:value={editTitle}
					onblur={() => void saveEdit()}
					onkeydown={handleEditKeydown}
					use:focusOnMount
					class="w-full rounded border border-input bg-background px-1.5 py-0.5 text-sm outline-none focus:ring-1 focus:ring-ring"
				/>
			{:else}
				<button
					type="button"
					ondblclick={startEditing}
					class={cn(
						'w-full text-left leading-snug break-words cursor-text',
						task.completed && 'line-through'
					)}
				>
					{task.title}
				</button>
			{/if}

			{#if timeBadge || linkedLabel || (isRoot && subtasks.length > 0)}
				<div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
					{#if timeBadge}
						<span class="rounded bg-secondary px-1.5 py-0.2 font-mono">{timeBadge}</span>
					{/if}
					{#if linkedLabel}
						<span class="rounded bg-secondary px-1.5 py-0.2">{linkedLabel}</span>
					{/if}
					{#if isRoot && subtasks.length > 0}
						<button
							type="button"
							onclick={() => (showSubtasks = !showSubtasks)}
							class="inline-flex items-center gap-0.5 rounded px-1 py-0.2 hover:bg-secondary cursor-pointer"
						>
							{#if showSubtasks}
								<ChevronDown class="size-3" />
							{:else}
								<ChevronRight class="size-3" />
							{/if}
							<span>{completedSubtasks}/{subtasks.length}</span>
						</button>
					{/if}
				</div>
			{/if}
		</div>

		<div
			class="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/task:opacity-100 focus-within:opacity-100"
		>
			{#if isRoot}
				<button
					type="button"
					title="Añadir subtarea"
					aria-label="Añadir subtarea"
					onclick={() => {
						showSubtasks = true;
						addingSubtask = !addingSubtask;
					}}
					class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
				>
					<Plus class="size-3" />
				</button>
			{/if}
			<button
				type="button"
				title="Editar"
				aria-label="Editar tarea"
				onclick={startEditing}
				class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
			>
				<Pencil class="size-3" />
			</button>
			<button
				type="button"
				title="Eliminar"
				aria-label="Eliminar tarea"
				onclick={() => void plannerStore.deleteTask(task.id)}
				class="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
			>
				<Trash2 class="size-3" />
			</button>
		</div>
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
						placeholder="Nueva subtarea..."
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

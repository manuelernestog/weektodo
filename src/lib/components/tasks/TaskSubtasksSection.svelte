<script lang="ts">
	import { flip } from 'svelte/animate';
	import ArrowUpLeft from 'lucide-svelte/icons/arrow-up-left';
	import GripVertical from 'lucide-svelte/icons/grip-vertical';
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import TaskCheckbox from './TaskCheckbox.svelte';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount } from '$lib/utils';

	interface Props {
		parentId: string;
		subtasks: Task[];
		allowAdd?: boolean;
	}

	let { parentId, subtasks, allowAdd = true }: Props = $props();

	let newSubtaskTitle = $state('');
	let subtaskInputEl = $state<HTMLInputElement | null>(null);
	let editingSubId = $state<string | null>(null);
	let editTitle = $state('');
	let draggedSubId = $state<string | null>(null);
	let dropTargetId = $state<string | null>(null);
	let dropPosition = $state<'before' | 'after'>('after');
	let showCompletedLocal = $state(false);

	$effect(() => {
		void parentId;
		showCompletedLocal = false;
	});

	const visibleSubtasks = $derived(
		!uiStore.hideCompleted || showCompletedLocal ? subtasks : subtasks.filter((s) => !s.completed)
	);
	const completedCount = $derived(subtasks.filter((s) => s.completed).length);

	export function focusInput() {
		subtaskInputEl?.focus();
	}

	function startEditing(sub: Task) {
		editingSubId = sub.id;
		editTitle = sub.title;
	}

	async function commitEdit(sub: Task) {
		if (editingSubId !== sub.id) return;
		const trimmed = editTitle.trim();
		editingSubId = null;
		if (!trimmed || trimmed === sub.title) return;
		await plannerStore.updateTaskTitle(sub.id, trimmed);
	}

	function cancelEdit() {
		editingSubId = null;
		editTitle = '';
	}

	async function commitAddSubtask() {
		const trimmed = newSubtaskTitle.trim();
		if (!trimmed) {
			newSubtaskTitle = '';
			return;
		}
		newSubtaskTitle = '';
		await plannerStore.createSubtask(parentId, trimmed);
	}

	async function handleAddSubtask(event: SubmitEvent) {
		event.preventDefault();
		await commitAddSubtask();
	}

	function handleNewSubtaskKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		newSubtaskTitle = '';
		if (event.currentTarget instanceof HTMLInputElement) {
			event.currentTarget.blur();
		}
	}

	function handleDragStart(event: DragEvent, subId: string) {
		if (editingSubId === subId) {
			event.preventDefault();
			return;
		}
		draggedSubId = subId;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', subId);
		}
	}

	function handleDragOver(event: DragEvent, subId: string) {
		if (!draggedSubId || draggedSubId === subId) return;
		event.preventDefault();
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const isTopHalf = event.clientY < rect.top + rect.height / 2;
		dropTargetId = subId;
		dropPosition = isTopHalf ? 'before' : 'after';
	}

	function handleDrop(event: DragEvent, subId: string) {
		if (!draggedSubId || draggedSubId === subId) return;
		event.preventDefault();
		const fromId = draggedSubId;
		const pos = dropPosition;
		clearDragState();
		void plannerStore.reorderSubtask(parentId, fromId, subId, pos);
	}

	function clearDragState() {
		draggedSubId = null;
		dropTargetId = null;
	}
</script>

<div class="divide-y border-t pt-1">
	{#each visibleSubtasks as sub (sub.id)}
		<div
			animate:flip={{ duration: 200 }}
			role="listitem"
			draggable={editingSubId !== sub.id}
			ondragstart={(e) => handleDragStart(e, sub.id)}
			ondragover={(e) => handleDragOver(e, sub.id)}
			ondragleave={() => {
				if (dropTargetId === sub.id) dropTargetId = null;
			}}
			ondrop={(e) => handleDrop(e, sub.id)}
			ondragend={clearDragState}
			class={cn(
				'group/sub flex items-center gap-2 py-2 text-sm transition-colors',
				draggedSubId === sub.id && 'opacity-45',
				dropTargetId === sub.id && dropPosition === 'before' && 'border-t-2 border-t-primary',
				dropTargetId === sub.id && dropPosition === 'after' && 'border-b-2 border-b-primary'
			)}
		>
			<span
				aria-hidden="true"
				class="flex shrink-0 items-center text-muted-foreground/45 opacity-70 sm:opacity-0 transition-opacity group-hover/sub:opacity-100 cursor-grab active:cursor-grabbing"
			>
				<GripVertical class="size-3.5" />
			</span>
			<TaskCheckbox
				color={sub.color}
				checked={sub.completed}
				onCheckedChange={(val) => void plannerStore.toggleTask(sub.id, Boolean(val))}
				class="size-3.5"
			/>
			{#if editingSubId === sub.id}
				<input
					type="text"
					use:focusOnMount
					bind:value={editTitle}
					onblur={() => void commitEdit(sub)}
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							if (e.isComposing || e.keyCode === 229) return;
							void commitEdit(sub);
						} else if (e.key === 'Escape') {
							e.preventDefault();
							e.stopPropagation();
							cancelEdit();
						}
					}}
					class="min-w-0 flex-1 rounded border border-input bg-background px-1.5 py-0.5 text-sm outline-none focus:border-foreground/45"
				/>
			{:else}
				<button
					type="button"
					onclick={() => startEditing(sub)}
					class={cn(
						'min-w-0 flex-1 truncate text-left cursor-text',
						sub.completed && 'line-through opacity-55'
					)}
				>
					{sub.title}
				</button>
			{/if}
			<button
				type="button"
				title={t('convertToTask')}
				aria-label={t('convertToTask')}
				onclick={() => void plannerStore.promoteSubtask(sub.id)}
				class="text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover/sub:opacity-100 group-focus-within/sub:opacity-100 cursor-pointer"
			>
				<ArrowUpLeft class="size-3.5" />
			</button>
			<button
				type="button"
				aria-label={t('deleteSubtask')}
				onclick={() => void plannerStore.deleteTask(sub.id)}
				class="text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover/sub:opacity-100 group-focus-within/sub:opacity-100 cursor-pointer"
			>
				<Trash2 class="size-3.5" />
			</button>
		</div>
	{/each}

	{#if allowAdd}
		<form onsubmit={handleAddSubtask} class="flex items-center gap-2 py-2 pl-5">
			<Plus class="size-3.5 shrink-0 text-muted-foreground" />
			<input
				type="text"
				bind:this={subtaskInputEl}
				bind:value={newSubtaskTitle}
				placeholder={t('newSubtaskPlaceholder')}
				onblur={() => void commitAddSubtask()}
				onkeydown={handleNewSubtaskKeydown}
				class="min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground/70 outline-none"
			/>
			{#if uiStore.hideCompleted && completedCount > 0}
				<button
					type="button"
					title={t(showCompletedLocal ? 'hideCompleted' : 'showCompleted')}
					onclick={() => (showCompletedLocal = !showCompletedLocal)}
					class={cn(
						'inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums hover:bg-accent hover:text-foreground cursor-pointer',
						showCompletedLocal ? 'bg-accent text-foreground' : 'text-muted-foreground'
					)}
				>
					{completedCount} ✓
				</button>
			{/if}
		</form>
	{:else if uiStore.hideCompleted && completedCount > 0}
		<div class="flex justify-end py-1.5">
			<button
				type="button"
				title={t(showCompletedLocal ? 'hideCompleted' : 'showCompleted')}
				onclick={() => (showCompletedLocal = !showCompletedLocal)}
				class={cn(
					'inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums hover:bg-accent hover:text-foreground cursor-pointer',
					showCompletedLocal ? 'bg-accent text-foreground' : 'text-muted-foreground'
				)}
			>
				{completedCount} ✓
			</button>
		</div>
	{/if}
</div>

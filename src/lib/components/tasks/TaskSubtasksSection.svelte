<script lang="ts">
	import { flip } from 'svelte/animate';
	import ArrowUpLeft from 'lucide-svelte/icons/arrow-up-left';
	import Bell from 'lucide-svelte/icons/bell';
	import FileText from 'lucide-svelte/icons/file-text';
	import Pencil from 'lucide-svelte/icons/pencil';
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
	const isPaper = $derived(uiStore.uiStyle === 'paper');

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

<div class={cn(isPaper ? 'flex flex-col border-t border-(--paper-line)' : 'space-y-1 border-t pt-2')}>
	{#each visibleSubtasks as sub (sub.id)}
		<div
			animate:flip={{ duration: 200 }}
			role="listitem"
			draggable={editingSubId !== sub.id && !uiStore.isMobile}
			ondragstart={(e) => handleDragStart(e, sub.id)}
			ondragover={(e) => handleDragOver(e, sub.id)}
			ondragleave={() => {
				if (dropTargetId === sub.id) dropTargetId = null;
			}}
			ondrop={(e) => handleDrop(e, sub.id)}
			ondragend={clearDragState}
			class={cn(
				'group/sub relative',
				isPaper && 'border-b border-(--paper-line)',
				draggedSubId === sub.id && 'opacity-45'
			)}
		>
			{#if dropTargetId === sub.id && dropPosition === 'before'}
				<div aria-hidden="true" class="pointer-events-none absolute -top-[1px] inset-x-0.5 z-40 flex items-center opacity-90">
					<span class="-ml-0.5 size-1.5 shrink-0 rounded-full bg-primary"></span>
					<span class="h-[2px] flex-1 rounded-full bg-primary"></span>
				</div>
			{:else if dropTargetId === sub.id && dropPosition === 'after'}
				<div aria-hidden="true" class="pointer-events-none absolute -bottom-[1px] inset-x-0.5 z-40 flex items-center opacity-90">
					<span class="-ml-0.5 size-1.5 shrink-0 rounded-full bg-primary"></span>
					<span class="h-[2px] flex-1 rounded-full bg-primary"></span>
				</div>
			{/if}
			<div
				class="relative flex items-start gap-2 rounded-md border border-transparent px-1.5 py-2 text-sm transition-[background-color,border-color,box-shadow] group-hover/sub:border-border group-hover/sub:bg-card group-hover/sub:shadow-xs group-focus-within/sub:border-border group-focus-within/sub:bg-card group-focus-within/sub:shadow-xs"
			>
				<div class="flex h-[1.375em] shrink-0 items-center">
					<TaskCheckbox
						color={sub.color}
						checked={sub.completed}
						onCheckedChange={(val) => void plannerStore.toggleTask(sub.id, Boolean(val))}
						class="size-3.5 shrink-0"
					/>
				</div>
				<div class="min-w-0 flex-1">
					{#if editingSubId === sub.id}
						<textarea
							rows={1}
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
							class="block h-[1.375em] w-full resize-none overflow-hidden whitespace-nowrap border-0 bg-transparent p-0 text-inherit leading-snug outline-none"
						></textarea>
					{:else}
						<div class="flex items-start justify-between gap-1.5">
							<button
								type="button"
								onclick={() => uiStore.openLinkedTaskDetail(sub.id)}
								class={cn(
									'min-w-0 flex-1 break-words text-left leading-snug cursor-pointer',
									sub.completed && 'line-through text-muted-foreground opacity-75'
								)}
							>
								{sub.title}
							</button>
							<div
								class="flex shrink-0 items-center gap-0.5 pt-[2px] sm:hidden sm:group-hover/sub:flex sm:group-focus-within/sub:flex"
							>
								<button
									type="button"
									title={t('rename')}
									aria-label={t('rename')}
									onclick={() => startEditing(sub)}
									class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
								>
									<Pencil class="size-3" />
								</button>
								<button
									type="button"
									title={t('convertToTask')}
									aria-label={t('convertToTask')}
									onclick={() => void plannerStore.promoteSubtask(sub.id)}
									class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
								>
									<ArrowUpLeft class="size-3" />
								</button>
								<button
									type="button"
									title={t('deleteSubtask')}
									aria-label={t('deleteSubtask')}
									onclick={() => void plannerStore.deleteTask(sub.id)}
									class="rounded p-0.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
								>
									<Trash2 class="size-3" />
								</button>
							</div>
						</div>
					{/if}

					{#if editingSubId !== sub.id && (sub.reminderAt !== null || sub.notes)}
						<div class="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
							{#if sub.reminderAt !== null}
								<span title={t('reminder')} class="inline-flex items-center">
									<Bell class="size-3" />
								</span>
							{/if}
							{#if sub.notes}
								<span title={t('hasNotes')} class="inline-flex items-center">
									<FileText class="size-3" />
								</span>
							{/if}
						</div>
					{/if}
				</div>
			</div>
		</div>
	{/each}

	{#if allowAdd}
		<form onsubmit={handleAddSubtask} class="flex items-center gap-2 px-1.5 py-2">
			<Plus class="size-3.5 shrink-0 text-muted-foreground/70" />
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

<script lang="ts">
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		parentId: string;
		subtasks: Task[];
		allowAdd?: boolean;
	}

	let { parentId, subtasks, allowAdd = true }: Props = $props();

	let newSubtaskTitle = $state('');
	let subtaskInputEl = $state<HTMLInputElement | null>(null);

	export function focusInput() {
		subtaskInputEl?.focus();
	}

	async function handleAddSubtask(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = newSubtaskTitle.trim();
		if (!trimmed) return;
		newSubtaskTitle = '';
		await plannerStore.createSubtask(parentId, trimmed);
	}
</script>

<div class="divide-y border-t pt-1">
	{#each subtasks as sub (sub.id)}
		<div class="group/sub flex items-center gap-2.5 py-2 text-sm">
			<Checkbox
				checked={sub.completed}
				onCheckedChange={(val) => void plannerStore.toggleTask(sub.id, Boolean(val))}
				class="size-3.5 rounded-full"
			/>
			<span class={cn('flex-1 truncate', sub.completed && 'line-through opacity-55')}>
				{sub.title}
			</span>
			<button
				type="button"
				aria-label={t('deleteSubtask')}
				onclick={() => void plannerStore.deleteTask(sub.id)}
				class="text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover/sub:opacity-100 cursor-pointer"
			>
				<Trash2 class="size-3.5" />
			</button>
		</div>
	{/each}

	{#if allowAdd}
		<form onsubmit={handleAddSubtask} class="flex items-center gap-2 py-2">
			<Plus class="size-3.5 shrink-0 text-muted-foreground" />
			<input
				type="text"
				bind:this={subtaskInputEl}
				bind:value={newSubtaskTitle}
				placeholder={t('newSubtaskPlaceholder')}
				class="w-full bg-transparent text-sm placeholder:text-muted-foreground/70 outline-none"
			/>
		</form>
	{/if}
</div>

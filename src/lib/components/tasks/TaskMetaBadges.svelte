<script lang="ts">
	import Bell from 'lucide-svelte/icons/bell';
	import Clock from 'lucide-svelte/icons/clock';
	import FileText from 'lucide-svelte/icons/file-text';
	import Kanban from 'lucide-svelte/icons/kanban';
	import List from 'lucide-svelte/icons/list';
	import Repeat from 'lucide-svelte/icons/repeat';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { cn } from '$lib/utils';
	import SubtaskPreviewBadge from './SubtaskPreviewBadge.svelte';

	interface LinkedInfo {
		count: string;
		tooltip: string;
		type: 'list' | 'space';
	}

	interface Props {
		task: Task;
		subtasks: Task[];
		timeBadge: string | null;
		durationBadge: string | null;
		linkedInfo: LinkedInfo | null;
		isFloatingCompact: boolean;
		subtaskPreviewOpen?: boolean;
		onLinkedBadgeClick: (event: MouseEvent) => void;
		onOpenSubtasks: () => void;
	}

	let {
		task,
		subtasks,
		timeBadge,
		durationBadge,
		linkedInfo,
		isFloatingCompact,
		subtaskPreviewOpen = $bindable(false),
		onLinkedBadgeClick,
		onOpenSubtasks
	}: Props = $props();
</script>

<div
	data-task-meta
	class={cn(
		'mt-1 flex-wrap items-center gap-2 text-[11px] text-muted-foreground',
		isFloatingCompact && !subtaskPreviewOpen
			? 'hidden group-data-[hovered=true]/task:flex group-has-[:focus-visible]/task:flex'
			: 'flex'
	)}
>
	{#if timeBadge || durationBadge}
		<span class="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums">
			<Clock class="size-2.5" />
			{timeBadge ?? durationBadge}
		</span>
	{/if}
	{#if linkedInfo}
		<button
			type="button"
			title={linkedInfo.tooltip}
			onclick={onLinkedBadgeClick}
			class="inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.2 hover:bg-muted hover:text-foreground cursor-pointer"
		>
			{#if linkedInfo.type === 'list'}
				<List class="size-3 shrink-0" />
			{:else}
				<Kanban class="size-3 shrink-0" />
			{/if}
			<span class="font-mono text-[10px] tabular-nums">{linkedInfo.count}</span>
		</button>
	{/if}
	{#if task.recurrenceId || task.reminderAt !== null || task.notes}
		<span class="inline-flex shrink-0 items-center gap-2">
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
		</span>
	{/if}
	{#if subtasks.length > 0}
		<SubtaskPreviewBadge
			{subtasks}
			bind:open={subtaskPreviewOpen}
			onOpenSubtasks={onOpenSubtasks}
		/>
	{/if}
</div>

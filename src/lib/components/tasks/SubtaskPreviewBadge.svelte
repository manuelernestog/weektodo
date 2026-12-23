<script lang="ts">
	import { onDestroy } from 'svelte';
	import { flip } from 'svelte/animate';
	import { Popover } from 'bits-ui';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import TaskCheckbox from './TaskCheckbox.svelte';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		subtasks: Task[];
		open?: boolean;
		onOpenSubtasks: () => void;
		iconClass?: string;
		triggerClass?: string;
	}

	let {
		subtasks,
		open = $bindable(false),
		onOpenSubtasks,
		iconClass = 'size-3',
		triggerClass
	}: Props = $props();

	let openTimer: ReturnType<typeof setTimeout> | null = null;
	let closeTimer: ReturnType<typeof setTimeout> | null = null;

	const completedCount = $derived(subtasks.filter((s) => s.completed).length);
	const visibleSubtasks = $derived(uiStore.hideCompleted ? subtasks.filter((s) => !s.completed) : subtasks);
	const countLabel = $derived(
		uiStore.hideCompleted ? `${visibleSubtasks.length}` : `${completedCount}/${subtasks.length}`
	);

	function clearTimers() {
		if (openTimer) {
			clearTimeout(openTimer);
			openTimer = null;
		}
		if (closeTimer) {
			clearTimeout(closeTimer);
			closeTimer = null;
		}
	}

	onDestroy(clearTimers);

	function scheduleOpen() {
		if (uiStore.draggingTaskId || visibleSubtasks.length === 0) return;
		if (closeTimer) {
			clearTimeout(closeTimer);
			closeTimer = null;
		}
		if (open || openTimer) return;
		openTimer = setTimeout(() => {
			openTimer = null;
			if (!uiStore.draggingTaskId) {
				open = true;
			}
		}, 200);
	}

	function scheduleClose() {
		if (openTimer) {
			clearTimeout(openTimer);
			openTimer = null;
		}
		if (!open || closeTimer) return;
		closeTimer = setTimeout(() => {
			closeTimer = null;
			open = false;
		}, 240);
	}

	$effect(() => {
		if (uiStore.draggingTaskId && open) {
			clearTimers();
			open = false;
		}
	});
</script>

<Popover.Root
	{open}
	onOpenChange={(nextOpen) => {
		clearTimers();
		open = nextOpen;
	}}
>
	<Popover.Trigger
		type="button"
		title={t('subtasks')}
		onmouseenter={scheduleOpen}
		onmouseleave={scheduleClose}
		onclick={(e) => {
			e.stopPropagation();
			clearTimers();
			open = false;
			onOpenSubtasks();
		}}
		class={cn(
			'inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.2 font-mono text-[10px] tabular-nums cursor-pointer',
			triggerClass ?? 'hover:bg-muted hover:text-foreground'
		)}
	>
		<ListChecks class={iconClass} />
		<span>{countLabel}</span>
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			side="bottom"
			align="start"
			sideOffset={2}
			collisionPadding={8}
			onmouseenter={scheduleOpen}
			onmouseleave={scheduleClose}
			onclick={(e) => e.stopPropagation()}
			onOpenAutoFocus={(e) => e.preventDefault()}
			class="relative z-50 w-60 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-2 text-popover-foreground shadow-lg outline-none before:absolute before:-top-2 before:inset-x-0 before:h-2 before:content-['']"
		>
			<div
				class="mb-1.5 flex items-center justify-between px-1 text-[11px] font-medium text-muted-foreground"
			>
				<span>{t('subtasks')}</span>
				<span class="font-mono tabular-nums">{countLabel}</span>
			</div>
			<div class="max-h-48 space-y-1 overflow-y-auto hover-scrollbar pr-0.5">
				{#each visibleSubtasks as sub (sub.id)}
					<div
						animate:flip={{ duration: 200 }}
						class="flex items-start gap-2 rounded-md px-1.5 py-1 text-xs transition-colors hover:bg-accent/60"
					>
						<TaskCheckbox
							color={sub.color}
							checked={sub.completed}
							onCheckedChange={(val) => void plannerStore.toggleTask(sub.id, Boolean(val))}
							class="mt-0.5 size-3.5 shrink-0"
						/>
						<button
							type="button"
							onclick={() => void plannerStore.toggleTask(sub.id, !sub.completed)}
							class={cn(
								'min-w-0 flex-1 cursor-pointer text-left leading-snug [overflow-wrap:anywhere]',
								sub.completed && 'line-through opacity-55'
							)}
						>
							{sub.title}
						</button>
					</div>
				{/each}
			</div>
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>

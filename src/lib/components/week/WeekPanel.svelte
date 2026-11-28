<script lang="ts">
	import Plus from 'lucide-svelte/icons/plus';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { formatHourLabel, formatTimeRange } from '$lib/domain/dates';
	import type { WeekViewMode } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		mode: WeekViewMode;
	}

	let { mode }: Props = $props();

	let draftByDay = $state<Record<string, string>>({});
	let dragOverDay = $state<string | null>(null);
	let dragOverUntimedDay = $state<string | null>(null);
	let dragOverSlot = $state<string | null>(null);

	const START_HOUR = 6;
	const END_HOUR = 22;
	const HOUR_HEIGHT_PX = 48;
	const dayCount = $derived(Math.max(1, plannerStore.weekDays.length));
	const hours = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i);

	function extractDraggedTaskId(event: DragEvent): string | null {
		return event.dataTransfer?.getData('text/plain') || uiStore.draggingTaskId;
	}

	async function handleAddTask(event: SubmitEvent, dateKey: string) {
		event.preventDefault();
		const title = (draftByDay[dateKey] ?? '').trim();
		if (!title) return;
		draftByDay[dateKey] = '';
		await plannerStore.createTaskInDay(dateKey, title);
	}

	async function handleDropOnDay(event: DragEvent, dateKey: string) {
		event.preventDefault();
		dragOverDay = null;
		const taskId = extractDraggedTaskId(event);
		uiStore.setDraggingTask(null);
		if (!taskId) return;
		await plannerStore.moveTaskToDay(taskId, dateKey);
	}

	async function handleDropOnUntimed(event: DragEvent, dateKey: string) {
		event.preventDefault();
		dragOverUntimedDay = null;
		const taskId = extractDraggedTaskId(event);
		uiStore.setDraggingTask(null);
		if (!taskId) return;
		await plannerStore.moveTaskToDay(taskId, dateKey, null);
	}

	async function handleDropOnHourSlot(event: DragEvent, dateKey: string, hour: number) {
		event.preventDefault();
		dragOverSlot = null;
		const taskId = extractDraggedTaskId(event);
		uiStore.setDraggingTask(null);
		if (!taskId) return;
		await plannerStore.moveTaskToDay(taskId, dateKey, hour * 60);
	}

	function handleBlockDragStart(event: DragEvent, taskId: string) {
		uiStore.setDraggingTask(taskId);
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', taskId);
		}
	}

	function blockStyle(startMinute: number, durationMinutes: number | null, color: string | null): string {
		const dur = durationMinutes && durationMinutes > 0 ? durationMinutes : 60;
		const offsetMin = Math.max(0, startMinute - START_HOUR * 60);
		const top = (offsetMin / 60) * HOUR_HEIGHT_PX;
		const height = Math.max(24, (dur / 60) * HOUR_HEIGHT_PX);
		const colorRule = color ? `border-left-color: ${color}; border-left-width: 3px;` : '';
		return `top: ${top}px; height: ${height}px; ${colorRule}`;
	}
</script>

<section class="flex h-full min-h-0 flex-col bg-background">
	{#if mode === 'list'}
		<div
			class={cn(
				'grid flex-1 min-h-0 grid-cols-1 divide-y overflow-auto md:divide-x md:divide-y-0',
				dayCount === 5 ? 'md:grid-cols-5' : 'md:grid-cols-7'
			)}
		>
			{#each plannerStore.weekDays as day (day.dateKey)}
				{@const rootTasks = plannerStore.getRootTasksForDay(day.dateKey)}
				<div
					role="region"
					aria-label={`${day.weekdayLabel} ${day.dayNumber}`}
					ondragenter={(e) => {
						if (!uiStore.draggingTaskId) return;
						e.preventDefault();
						if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
						dragOverDay = day.dateKey;
					}}
					ondragover={(e) => {
						if (!uiStore.draggingTaskId) return;
						e.preventDefault();
						if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
						dragOverDay = day.dateKey;
					}}
					ondragleave={(e) => {
						if (
							e.currentTarget instanceof HTMLElement &&
							e.currentTarget.contains(e.relatedTarget as Node | null)
						) {
							return;
						}
						if (dragOverDay === day.dateKey) dragOverDay = null;
					}}
					ondrop={(e) => void handleDropOnDay(e, day.dateKey)}
					class={cn(
						'flex min-h-[170px] flex-col p-2.5 transition-colors',
						dragOverDay === day.dateKey && 'bg-primary/5 ring-1 ring-inset ring-primary/30'
					)}
				>
					<header class="mb-2 flex items-center justify-between px-1">
						<div class="flex items-baseline gap-1.5">
							<span
								class={cn(
									'text-xs font-semibold',
									day.isToday ? 'text-primary' : 'text-foreground'
								)}
							>
								{day.weekdayLabel}
							</span>
							<span class="text-xs text-muted-foreground">
								{day.dayNumber} {day.monthShort}
							</span>
						</div>
						{#if day.isToday}
							<span class="size-1.5 rounded-full bg-primary" title={t('today')}></span>
						{/if}
					</header>

					<div class="flex-1 space-y-1">
						{#each rootTasks as task (task.id)}
							<TaskItem
								{task}
								subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.weekTasks)}
							/>
						{/each}
					</div>

					<form onsubmit={(e) => void handleAddTask(e, day.dateKey)} class="mt-2 pt-1">
						<div class="flex items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground focus-within:bg-accent/50 focus-within:text-foreground">
							<Plus class="size-3.5 shrink-0" />
							<input
								type="text"
								bind:value={draftByDay[day.dateKey]}
								placeholder={t('addTaskPlaceholder')}
								class="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
							/>
						</div>
					</form>
				</div>
			{/each}
		</div>
	{:else}
		<div class="flex flex-1 min-h-0 flex-col overflow-auto">
			<div
				style="grid-template-columns: 56px repeat({dayCount}, minmax(0, 1fr));"
				class="grid min-w-[680px] border-b bg-muted/30"
			>
				<div class="px-2 py-1.5 text-[11px] text-muted-foreground">{t('untimed')}</div>
				{#each plannerStore.weekDays as day (day.dateKey)}
					{@const untimed = plannerStore
						.getRootTasksForDay(day.dateKey)
						.filter((t) => t.startMinute === null)}
					<div
						role="region"
						aria-label={`${t('untimed')} ${day.weekdayLabel} ${day.dayNumber}`}
						ondragenter={(e) => {
							if (!uiStore.draggingTaskId) return;
							e.preventDefault();
							if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
							dragOverUntimedDay = day.dateKey;
						}}
						ondragover={(e) => {
							if (!uiStore.draggingTaskId) return;
							e.preventDefault();
							if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
							dragOverUntimedDay = day.dateKey;
						}}
						ondragleave={(e) => {
							if (
								e.currentTarget instanceof HTMLElement &&
								e.currentTarget.contains(e.relatedTarget as Node | null)
							) {
								return;
							}
							if (dragOverUntimedDay === day.dateKey) dragOverUntimedDay = null;
						}}
						ondrop={(e) => void handleDropOnUntimed(e, day.dateKey)}
						class={cn(
							'border-l px-2 py-1.5 transition-colors',
							dragOverUntimedDay === day.dateKey && 'bg-primary/10'
						)}
					>
						<div
							class={cn(
								'mb-1 text-xs font-medium',
								day.isToday ? 'font-semibold text-primary' : 'text-muted-foreground'
							)}
						>
							{day.weekdayLabel} {day.dayNumber}
						</div>
						<div class="space-y-1">
							{#each untimed as task (task.id)}
								<TaskItem
									{task}
									subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.weekTasks)}
									compact={true}
								/>
							{/each}
						</div>
					</div>
				{/each}
			</div>

			<div
				style="grid-template-columns: 56px repeat({dayCount}, minmax(0, 1fr));"
				class="grid min-w-[680px] flex-1"
			>
				<div class="divide-y border-r bg-muted/10">
					{#each hours as hour (hour)}
						<div class="h-12 px-2 py-1 text-right font-mono text-[11px] text-muted-foreground">
							{formatHourLabel(hour, uiStore.timeFormat)}
						</div>
					{/each}
				</div>
				{#each plannerStore.weekDays as day (day.dateKey)}
					{@const timed = plannerStore
						.getRootTasksForDay(day.dateKey)
						.filter((t) => t.startMinute !== null)}
					<div class="relative divide-y border-r last:border-r-0">
						{#each hours as hour (hour)}
							{@const slotKey = `${day.dateKey}-${hour}`}
							<div
								role="region"
								aria-label={`${day.dateKey} ${hour}:00`}
								ondragenter={(e) => {
									if (!uiStore.draggingTaskId) return;
									e.preventDefault();
									if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
									dragOverSlot = slotKey;
								}}
								ondragover={(e) => {
									if (!uiStore.draggingTaskId) return;
									e.preventDefault();
									if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
									dragOverSlot = slotKey;
								}}
								ondragleave={() => {
									if (dragOverSlot === slotKey) dragOverSlot = null;
								}}
								ondrop={(e) => void handleDropOnHourSlot(e, day.dateKey, hour)}
								class={cn(
									'h-12 transition-colors',
									dragOverSlot === slotKey && 'bg-primary/15'
								)}
							></div>
						{/each}
						{#each timed as block (block.id)}
							{#if block.startMinute !== null}
								<button
									type="button"
									draggable="true"
									ondragstart={(e) => handleBlockDragStart(e, block.id)}
									ondragend={() => uiStore.setDraggingTask(null)}
									onclick={() => uiStore.openTaskDetail(block.id)}
									style={blockStyle(block.startMinute, block.durationMinutes, block.color)}
									class="absolute inset-x-1 overflow-hidden rounded-md border bg-card p-1.5 text-left shadow-xs transition-colors hover:bg-accent/50 cursor-pointer"
								>
									<div
										class={cn(
											'truncate text-xs font-medium',
											block.completed && 'line-through opacity-55'
										)}
									>
										{block.title}
									</div>
									<div class="mt-0.5 font-mono text-[10px] text-muted-foreground">
										{formatTimeRange(block.startMinute, block.durationMinutes, uiStore.timeFormat)}
									</div>
								</button>
							{/if}
						{/each}
					</div>
				{/each}
			</div>
		</div>
	{/if}
</section>

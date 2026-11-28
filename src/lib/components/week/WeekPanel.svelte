<script lang="ts">
	import Plus from 'lucide-svelte/icons/plus';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { formatTimeRange } from '$lib/domain/dates';
	import type { WeekViewMode } from '$lib/domain/types';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		mode: WeekViewMode;
	}

	let { mode }: Props = $props();

	let draftByDay = $state<Record<string, string>>({});

	const START_HOUR = 6;
	const END_HOUR = 22;
	const HOUR_HEIGHT_PX = 48;
	const hours = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i);

	async function handleAddTask(event: SubmitEvent, dateKey: string) {
		event.preventDefault();
		const title = (draftByDay[dateKey] ?? '').trim();
		if (!title) return;
		draftByDay[dateKey] = '';
		await plannerStore.createTaskInDay(dateKey, title);
	}

	function blockStyle(startMinute: number, durationMinutes: number | null): string {
		const dur = durationMinutes && durationMinutes > 0 ? durationMinutes : 60;
		const offsetMin = Math.max(0, startMinute - START_HOUR * 60);
		const top = (offsetMin / 60) * HOUR_HEIGHT_PX;
		const height = Math.max(24, (dur / 60) * HOUR_HEIGHT_PX);
		return `top: ${top}px; height: ${height}px;`;
	}
</script>

<section class="flex h-full min-h-0 flex-col bg-background">
	{#if mode === 'list'}
		<div
			class="grid flex-1 min-h-0 grid-cols-1 divide-y overflow-auto md:grid-cols-7 md:divide-x md:divide-y-0"
		>
			{#each plannerStore.weekDays as day (day.dateKey)}
				{@const rootTasks = plannerStore.getRootTasksForDay(day.dateKey)}
				<div class="flex min-h-[170px] flex-col p-2.5">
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
							<span class="size-1.5 rounded-full bg-primary" title="Hoy"></span>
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
								placeholder="Añadir tarea..."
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
				class="grid min-w-[780px] grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b bg-muted/30"
			>
				<div class="px-2 py-1.5 text-[11px] text-muted-foreground">Sin hora</div>
				{#each plannerStore.weekDays as day (day.dateKey)}
					{@const untimed = plannerStore
						.getRootTasksForDay(day.dateKey)
						.filter((t) => t.startMinute === null)}
					<div class="border-l px-2 py-1.5">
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

			<div class="grid min-w-[780px] flex-1 grid-cols-[56px_repeat(7,minmax(0,1fr))]">
				<div class="divide-y border-r bg-muted/10">
					{#each hours as hour (hour)}
						<div class="h-12 px-2 py-1 text-right font-mono text-[11px] text-muted-foreground">
							{String(hour).padStart(2, '0')}:00
						</div>
					{/each}
				</div>
				{#each plannerStore.weekDays as day (day.dateKey)}
					{@const timed = plannerStore
						.getRootTasksForDay(day.dateKey)
						.filter((t) => t.startMinute !== null)}
					<div class="relative divide-y border-r last:border-r-0">
						{#each hours as hour (hour)}
							<div class="h-12"></div>
						{/each}
						{#each timed as block (block.id)}
							{#if block.startMinute !== null}
								<div
									style={blockStyle(block.startMinute, block.durationMinutes)}
									class="absolute inset-x-1 overflow-hidden rounded-md border bg-card p-1.5 shadow-xs"
								>
									<div class="truncate text-xs font-medium {block.completed ? 'line-through opacity-55' : ''}">
										{block.title}
									</div>
									<div class="mt-0.5 font-mono text-[10px] text-muted-foreground">
										{formatTimeRange(block.startMinute, block.durationMinutes)}
									</div>
								</div>
							{/if}
						{/each}
					</div>
				{/each}
			</div>
		</div>
	{/if}
</section>

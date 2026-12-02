<script lang="ts">
	import Plus from 'lucide-svelte/icons/plus';
	import PaperLinesFiller from '$lib/components/tasks/PaperLinesFiller.svelte';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, scrollFade } from '$lib/utils';
	import DayHeaderTitle from './DayHeaderTitle.svelte';

	const DESKTOP_GRID_COLS: Record<number, string> = {
		1: 'md:grid-cols-1',
		2: 'md:grid-cols-2',
		3: 'md:grid-cols-3',
		4: 'md:grid-cols-4',
		5: 'md:grid-cols-5',
		6: 'md:grid-cols-6',
		7: 'md:grid-cols-7'
	};

	let draftByDay = $state<Record<string, string>>({});
	let dayInputRefs = $state<Record<string, HTMLInputElement | null>>({});
	let dragOverDay = $state<string | null>(null);

	const dayCount = $derived(Math.max(1, plannerStore.weekDays.length));
	const isPaper = $derived(uiStore.uiStyle === 'paper');

	async function handleTaskDrop(event: DragEvent, scheduledDate: string) {
		event.preventDefault();
		const taskId = event.dataTransfer?.getData('text/plain') || uiStore.draggingTaskId;
		uiStore.setDraggingTask(null);
		if (!taskId) return;
		await plannerStore.moveTaskToDay(taskId, scheduledDate, null);
	}

	async function handleAddTask(event: SubmitEvent, dateKey: string) {
		event.preventDefault();
		const title = (draftByDay[dateKey] ?? '').trim();
		if (!title) return;
		draftByDay[dateKey] = '';
		await plannerStore.createTaskInDay(dateKey, title);
	}
</script>

<div
	style="--print-cols: {dayCount};"
	class={cn(
		'grid flex-1 min-h-0 grid-cols-1 overflow-auto pb-24 hover-scrollbar print:overflow-hidden print:pb-0 print:gap-2 print:[grid-template-columns:repeat(var(--print-cols),minmax(0,1fr))] sm:pb-0 md:grid-rows-[minmax(0,1fr)]',
		isPaper ? 'gap-6 sm:gap-5' : 'gap-3',
		DESKTOP_GRID_COLS[dayCount] ?? 'md:grid-cols-7'
	)}
>
	{#each plannerStore.weekDays as day (day.dateKey)}
		{@const rootTasks = plannerStore.getRootTasksForDay(day.dateKey)}
		{@const completedCount = rootTasks.filter((t) => t.completed).length}
		{@const draggedTaskInThisDay = Boolean(
			uiStore.draggingTaskId && rootTasks.some((t) => t.id === uiStore.draggingTaskId)
		)}
		<article
			aria-label={`${day.weekdayLabel} ${day.dayNumber}`}
			ondragenter={(e) => {
				if (!uiStore.draggingTaskId) return;
				e.preventDefault();
				if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
				dragOverDay = draggedTaskInThisDay ? null : day.dateKey;
			}}
			ondragover={(e) => {
				if (!uiStore.draggingTaskId) return;
				e.preventDefault();
				if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
				dragOverDay = draggedTaskInThisDay ? null : day.dateKey;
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
			ondrop={(e) => {
				dragOverDay = null;
				void handleTaskDrop(e, day.dateKey);
			}}
			class={cn(
				'group/col flex min-w-0 flex-col transition-colors md:h-full md:min-h-[120px]',
				isPaper
					? dragOverDay === day.dateKey && 'rounded-md bg-primary/5 ring-1 ring-inset ring-primary/30'
					: cn(
							'justify-between rounded-xl border border-border/80 bg-card p-3.5 shadow-xs sm:p-3',
							dragOverDay === day.dateKey &&
								'border-primary/60 bg-primary/5 ring-1 ring-inset ring-primary/30'
						)
			)}
		>
			<div class="flex min-h-0 flex-1 flex-col">
				<header
					class={cn(
						'flex shrink-0 items-center justify-between gap-1.5 border-b pb-2',
						isPaper
							? cn('px-1.5', day.isToday ? 'border-foreground' : 'border-(--paper-line)')
							: 'mb-2 border-border/50'
					)}
				>
					<DayHeaderTitle {day} useHeading={true} />
					<span
						class={cn(
							'shrink-0 font-mono text-[11px] tabular-nums',
							day.isToday ? 'font-medium text-foreground' : 'text-muted-foreground'
						)}
					>
						{completedCount}/{rootTasks.length}
					</span>
				</header>

				<div class="relative flex min-h-0 flex-1 flex-col">
					<div
						use:scrollFade
						class={cn(
							'hover-scrollbar flex-1 min-h-0 overflow-y-auto overflow-x-hidden print:overflow-hidden',
							isPaper ? 'flex flex-col' : 'space-y-0.5 pb-2 pr-0.5'
						)}
					>
						{#each rootTasks as task (task.id)}
							<TaskItem
								{task}
								subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.weekTasks)}
							/>
						{/each}

						{#if isPaper}
							<form
								onsubmit={(e) => void handleAddTask(e, day.dateKey)}
								class="flex h-8 shrink-0 items-center border-b border-(--paper-line) px-1 print:hidden sm:h-7"
							>
								<div
									class={cn(
										'flex w-full items-center gap-1.5 text-muted-foreground transition-opacity',
										(draftByDay[day.dateKey] ?? '').length > 0
											? 'opacity-100'
											: 'opacity-100 sm:opacity-0 sm:group-hover/col:opacity-100 sm:focus-within:opacity-100'
									)}
								>
									<Plus class="size-3.5 shrink-0" />
									<input
										type="text"
										bind:this={dayInputRefs[day.dateKey]}
										bind:value={draftByDay[day.dateKey]}
										placeholder={t('addTaskPlaceholder')}
										class="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/75"
									/>
								</div>
							</form>

							<PaperLinesFiller
								class="cursor-text"
								onclick={() => dayInputRefs[day.dateKey]?.focus()}
							/>
						{/if}
					</div>

					<div
						aria-hidden="true"
						class={cn(
							'fade-bottom-overlay pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t to-transparent',
							isPaper ? 'from-background via-background/80' : 'from-card via-card/80'
						)}
					></div>
				</div>
			</div>

			{#if !isPaper}
				<form onsubmit={(e) => void handleAddTask(e, day.dateKey)} class="mt-2 border-t border-border/40 pt-2 print:hidden">
					<div class="flex items-center gap-1.5 rounded-md px-1 py-1 text-muted-foreground transition-colors focus-within:bg-muted/60 focus-within:text-foreground">
						<Plus class="size-3.5 shrink-0" />
						<input
							type="text"
							bind:value={draftByDay[day.dateKey]}
							placeholder={t('addTaskPlaceholder')}
							class="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
						/>
					</div>
				</form>
			{/if}
		</article>
	{/each}
</div>

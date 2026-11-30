<script lang="ts">
	import Bell from 'lucide-svelte/icons/bell';
	import FolderKanban from 'lucide-svelte/icons/folder-kanban';
	import Plus from 'lucide-svelte/icons/plus';
	import Repeat from 'lucide-svelte/icons/repeat';
	import { onMount } from 'svelte';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { formatHourLabel, formatTimeRange } from '$lib/domain/dates';
	import type { Task, WeekViewMode } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount, scrollFade } from '$lib/utils';

	interface Props {
		mode: WeekViewMode;
	}

	let { mode }: Props = $props();

	let draftByDay = $state<Record<string, string>>({});
	let dayInputRefs = $state<Record<string, HTMLInputElement | null>>({});
	let dragOverDay = $state<string | null>(null);
	let dragOverUntimedDay = $state<string | null>(null);
	let dragOverSlot = $state<string | null>(null);

	// Creación rápida de bloque horario por clic en celda
	let creatingSlot = $state<{ dateKey: string; hour: number } | null>(null);
	let newBlockTitle = $state('');

	// Redimensionamiento bidireccional ('top' | 'bottom') de bloque horario
	let resizingBlockId = $state<string | null>(null);
	let resizeEdge = $state<'top' | 'bottom' | null>(null);
	let resizeStartY = $state(0);
	let resizeInitialStart = $state(0);
	let resizeInitialDuration = $state(60);
	let resizePreviewStart = $state<number | null>(null);
	let resizePreviewDuration = $state<number | null>(null);
	let hoveringHandleBlockId = $state<string | null>(null);
	let justResized = $state(false);

	// Indicador de hora actual
	let nowMinutes = $state(new Date().getHours() * 60 + new Date().getMinutes());

	onMount(() => {
		const timer = setInterval(() => {
			const now = new Date();
			nowMinutes = now.getHours() * 60 + now.getMinutes();
		}, 60_000);
		return () => clearInterval(timer);
	});

	const HOUR_HEIGHT_PX = 48;
	const tzOffsetHours = -Math.round(new Date().getTimezoneOffset() / 60);
	const gmtLabel = `GMT${tzOffsetHours >= 0 ? `+${tzOffsetHours}` : tzOffsetHours}`;
	const DESKTOP_GRID_COLS: Record<number, string> = {
		1: 'md:grid-cols-1',
		2: 'md:grid-cols-2',
		3: 'md:grid-cols-3',
		4: 'md:grid-cols-4',
		5: 'md:grid-cols-5',
		6: 'md:grid-cols-6',
		7: 'md:grid-cols-7'
	};
	const dayCount = $derived(Math.max(1, plannerStore.weekDays.length));
	const isPaper = $derived(uiStore.uiStyle === 'paper');
	const maxUntimedRows = $derived.by(() => {
		let max = 1;
		for (const d of plannerStore.weekDays) {
			const count = plannerStore
				.getRootTasksForDay(d.dateKey)
				.filter((t) => t.startMinute === null).length;
			if (count > max) max = count;
		}
		return max;
	});
	const effectiveStartHour = $derived.by(() => {
		let minHour = uiStore.blockStartHour;
		for (const t of plannerStore.weekTasks) {
			if (t.parentId === null && t.startMinute !== null) {
				minHour = Math.min(minHour, Math.floor(t.startMinute / 60));
			}
		}
		return Math.max(0, minHour);
	});
	const effectiveEndHour = $derived.by(() => {
		let maxHour = uiStore.blockEndHour;
		for (const t of plannerStore.weekTasks) {
			if (t.parentId === null && t.startMinute !== null) {
				const dur = t.durationMinutes && t.durationMinutes > 0 ? t.durationMinutes : 60;
				const endHour = Math.floor(Math.max(t.startMinute, t.startMinute + dur - 1) / 60);
				maxHour = Math.max(maxHour, endHour);
			}
		}
		return Math.min(23, Math.max(effectiveStartHour, maxHour));
	});
	const hours = $derived(
		Array.from({ length: effectiveEndHour - effectiveStartHour + 1 }, (_, i) => effectiveStartHour + i)
	);
	const showNowLine = $derived(
		nowMinutes >= effectiveStartHour * 60 && nowMinutes <= (effectiveEndHour + 1) * 60
	);
	const nowLineTopPx = $derived(((nowMinutes - effectiveStartHour * 60) / 60) * HOUR_HEIGHT_PX);

	function extractTaskId(event: DragEvent): string | null {
		return event.dataTransfer?.getData('text/plain') || uiStore.draggingTaskId;
	}

	async function handleTaskDrop(
		event: DragEvent,
		scheduledDate: string,
		startMinute?: number | null
	) {
		event.preventDefault();
		const taskId = extractTaskId(event);
		uiStore.setDraggingTask(null);
		if (!taskId) return;
		await plannerStore.moveTaskToDay(taskId, scheduledDate, startMinute);
	}

	async function handleAddTask(event: SubmitEvent, dateKey: string) {
		event.preventDefault();
		const title = (draftByDay[dateKey] ?? '').trim();
		if (!title) return;
		draftByDay[dateKey] = '';
		await plannerStore.createTaskInDay(dateKey, title);
	}

	function openSlotInput(dateKey: string, hour: number) {
		creatingSlot = { dateKey, hour };
		newBlockTitle = '';
	}

	async function submitSlotInput(event: SubmitEvent) {
		event.preventDefault();
		if (!creatingSlot) return;
		const title = newBlockTitle.trim();
		const target = creatingSlot;
		creatingSlot = null;
		newBlockTitle = '';
		if (!title) return;
		await plannerStore.createTimedBlock(target.dateKey, target.hour * 60, title, 60);
	}

	function handleBlockDragStart(event: DragEvent, taskId: string) {
		if (resizingBlockId === taskId || hoveringHandleBlockId === taskId) {
			event.preventDefault();
			return;
		}
		uiStore.setDraggingTask(taskId);
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', taskId);
		}
	}

	function startResize(event: PointerEvent, block: Task, edge: 'top' | 'bottom') {
		if (block.startMinute === null) return;
		event.preventDefault();
		event.stopPropagation();
		resizingBlockId = block.id;
		resizeEdge = edge;
		resizeStartY = event.clientY;
		resizeInitialStart = block.startMinute;
		resizeInitialDuration =
			block.durationMinutes && block.durationMinutes > 0 ? block.durationMinutes : 60;
		resizePreviewStart = resizeInitialStart;
		resizePreviewDuration = resizeInitialDuration;
	}

	function handleResizeMove(event: PointerEvent) {
		if (!resizingBlockId || !resizeEdge) return;
		const deltaPx = event.clientY - resizeStartY;
		const rawDeltaMin = (deltaPx / HOUR_HEIGHT_PX) * 60;
		const snappedDelta = Math.round(rawDeltaMin / 15) * 15;

		if (resizeEdge === 'bottom') {
			const maxDuration = Math.max(15, 1440 - resizeInitialStart);
			resizePreviewStart = resizeInitialStart;
			resizePreviewDuration = Math.max(
				15,
				Math.min(maxDuration, resizeInitialDuration + snappedDelta)
			);
		} else {
			const endMinute = resizeInitialStart + resizeInitialDuration;
			const minStart = Math.min(resizeInitialStart, effectiveStartHour * 60);
			const nextStart = Math.max(minStart, Math.min(endMinute - 15, resizeInitialStart + snappedDelta));
			resizePreviewStart = nextStart;
			resizePreviewDuration = endMinute - nextStart;
		}
	}

	async function finishResize() {
		if (!resizingBlockId) return;
		const id = resizingBlockId;
		const nextStart = resizePreviewStart ?? resizeInitialStart;
		const nextDuration = resizePreviewDuration ?? resizeInitialDuration;
		const changed =
			nextStart !== resizeInitialStart || nextDuration !== resizeInitialDuration;

		resizingBlockId = null;
		resizeEdge = null;
		resizePreviewStart = null;
		resizePreviewDuration = null;

		if (changed) {
			justResized = true;
			setTimeout(() => {
				justResized = false;
			}, 150);
			await plannerStore.updateTask(id, {
				startMinute: nextStart,
				durationMinutes: nextDuration
			});
		}
	}

	function handleOpenLinked(event: MouseEvent, block: Task) {
		event.stopPropagation();
		if (block.linkedListId) {
			uiStore.openFocusDrawer(block.id);
			return;
		}
		if (block.linkedSpaceId) {
			if (
				typeof window !== 'undefined' &&
				window.innerWidth >= 640 &&
				uiStore.layoutMode === 'split'
			) {
				void plannerStore.setActiveSpace(block.linkedSpaceId);
			} else {
				uiStore.openFocusDrawer(block.id);
			}
		}
	}

	function handleBlockClick(block: Task) {
		if (resizingBlockId === block.id || justResized) return;
		uiStore.openTaskDetail(block.id);
	}

	function getLinkedProgress(block: Task): { completed: number; total: number } | null {
		if (block.linkedListId) return plannerStore.getListProgress(block.linkedListId);
		if (block.linkedSpaceId) return plannerStore.getSpaceProgress(block.linkedSpaceId);
		return null;
	}

	function blockStyle(
		blockId: string,
		startMinute: number,
		durationMinutes: number | null,
		color: string | null
	): string {
		const isResizing = resizingBlockId === blockId;
		const activeStart =
			isResizing && resizePreviewStart !== null ? resizePreviewStart : startMinute;
		const activeDur =
			isResizing && resizePreviewDuration !== null
				? resizePreviewDuration
				: durationMinutes && durationMinutes > 0
					? durationMinutes
					: 60;
		const offsetMin = Math.max(0, activeStart - effectiveStartHour * 60);
		const top = (offsetMin / 60) * HOUR_HEIGHT_PX;
		const height = Math.max(24, (activeDur / 60) * HOUR_HEIGHT_PX);
		const colorRule = color ? `border-left-color: ${color}; border-left-width: 3px;` : '';
		return `top: ${top}px; height: ${height}px; ${colorRule}`;
	}
</script>

<svelte:window onpointermove={handleResizeMove} onpointerup={() => void finishResize()} />

<section
	class={cn(
		'flex h-full min-h-0 flex-col bg-transparent',
		isPaper
			? uiStore.layoutMode === 'split'
				? 'px-4 pt-4 pb-1.5 sm:px-6 sm:pt-5 sm:pb-2'
				: 'px-4 py-4 sm:px-6 sm:py-5'
			: uiStore.layoutMode === 'split'
				? 'px-3 pt-3 pb-1 sm:px-4 sm:pt-4 sm:pb-1.5'
				: 'p-3 sm:p-4'
	)}
>
	{#if mode === 'list'}
		<div
			class={cn(
				'grid flex-1 min-h-0 grid-cols-1 overflow-auto hover-scrollbar md:grid-rows-[minmax(0,1fr)]',
				isPaper ? 'gap-5' : 'gap-3',
				DESKTOP_GRID_COLS[dayCount] ?? 'md:grid-cols-7'
			)}
		>
			{#each plannerStore.weekDays as day (day.dateKey)}
				{@const rootTasks = plannerStore.getRootTasksForDay(day.dateKey)}
				{@const completedCount = rootTasks.filter((t) => t.completed).length}
				<article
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
					ondrop={(e) => {
						dragOverDay = null;
						void handleTaskDrop(e, day.dateKey);
					}}
					class={cn(
						'group/col flex min-h-[120px] min-w-0 flex-col transition-colors md:h-full',
						isPaper
							? dragOverDay === day.dateKey && 'rounded-md bg-primary/5 ring-1 ring-inset ring-primary/30'
							: cn(
									'justify-between rounded-xl border border-border/80 bg-card p-3 shadow-xs',
									dragOverDay === day.dateKey && 'border-primary/60 bg-primary/5 ring-1 ring-inset ring-primary/30'
								)
					)}
				>
					<div class="flex min-h-0 flex-1 flex-col">
						<header
							class={cn(
								'flex shrink-0 items-center justify-between gap-1.5 border-b pb-2',
								isPaper
									? day.isToday
										? 'border-foreground'
										: 'border-(--paper-line)'
									: 'mb-2 border-border/50'
							)}
						>
							<div class="flex min-w-0 items-center gap-1.5">
								{#if day.isToday}
									<span class="size-1.5 shrink-0 rounded-full bg-primary" title={t('today')}></span>
								{/if}
								<h2
									class={cn(
										'truncate text-xs font-semibold',
										day.isToday ? 'text-foreground' : 'text-foreground/90'
									)}
								>
									{day.weekdayLabel}
								</h2>
								<span
									class={cn(
										'shrink-0 text-xs',
										day.isToday ? 'font-medium text-foreground/85' : 'text-muted-foreground'
									)}
								>
									{day.dayNumber} {day.monthShort}
								</span>
							</div>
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
									'hover-scrollbar flex-1 min-h-0 overflow-y-auto overflow-x-hidden',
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
										class="flex h-7 shrink-0 items-center border-b border-(--paper-line) px-1"
									>
										<div
											class={cn(
												'flex w-full items-center gap-1.5 text-muted-foreground transition-opacity',
												(draftByDay[day.dateKey] ?? '').length > 0
													? 'opacity-100'
													: 'opacity-0 group-hover/col:opacity-100 focus-within:opacity-100'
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

									<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
									<div
										onclick={() => dayInputRefs[day.dateKey]?.focus()}
										class="flex-1 basis-0 min-h-0 cursor-text overflow-hidden"
									>
										{#each Array.from({ length: 40 }, (_, i) => i) as idx (idx)}
											<div class="h-7 border-b border-(--paper-line)"></div>
										{/each}
									</div>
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
						<form onsubmit={(e) => void handleAddTask(e, day.dateKey)} class="mt-2 border-t border-border/40 pt-2">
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
	{:else}
		<div
			class={cn(
				'hover-scrollbar flex flex-1 min-h-0 flex-col overflow-auto',
				!isPaper && 'rounded-xl border border-border/80 bg-card shadow-xs'
			)}
		>
			<div
				style="grid-template-columns: {isPaper ? '48px' : '56px'} minmax(0, 1fr);"
				class={cn('grid min-w-[680px]', !isPaper && 'border-b border-border/70')}
			>
				<div
					class={cn(
						'flex font-mono text-[10px] text-muted-foreground tabular-nums',
						isPaper
							? 'items-end justify-end pb-2 pr-2'
							: 'items-center justify-center border-r border-border/50 px-1.5 py-2'
					)}
				>
					{gmtLabel}
				</div>
				<div
					style="grid-template-columns: repeat({dayCount}, minmax(0, 1fr));"
					class={cn('grid', isPaper && 'gap-3')}
				>
					{#each plannerStore.weekDays as day (day.dateKey)}
						{@const dayRootTasks = plannerStore.getRootTasksForDay(day.dateKey)}
						{@const completedCount = dayRootTasks.filter((t) => t.completed).length}
						<div
							class={cn(
								'flex items-center justify-between gap-1',
								isPaper
									? cn('border-b pb-2', day.isToday ? 'border-foreground' : 'border-(--paper-line)')
									: cn(
											'border-l border-border/40 px-2.5 py-2 first:border-l-0',
											day.isToday && 'bg-muted/35'
										)
							)}
						>
							<div class="flex min-w-0 items-center gap-1.5">
								{#if isPaper && day.isToday}
									<span class="size-1.5 shrink-0 rounded-full bg-primary" title={t('today')}></span>
								{/if}
								<span class="truncate text-xs font-semibold text-foreground">
									{day.weekdayLabel}
								</span>
								{#if day.isToday && !isPaper}
									<span class="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-medium leading-none text-primary-foreground">
										{day.dayNumber} {day.monthShort}
									</span>
								{:else}
									<span
										class={cn(
											'shrink-0 text-xs',
											day.isToday ? 'font-medium text-foreground' : 'text-muted-foreground'
										)}
									>
										{day.dayNumber} {day.monthShort}
									</span>
								{/if}
							</div>
							<span
								class={cn(
									'shrink-0 font-mono text-[11px] tabular-nums',
									day.isToday ? 'font-medium text-foreground' : 'text-muted-foreground'
								)}
							>
								{completedCount}/{dayRootTasks.length}
							</span>
						</div>
					{/each}
				</div>
			</div>

			<div
				style="grid-template-columns: {isPaper ? '48px' : '56px'} minmax(0, 1fr);"
				class={cn(
					'grid min-w-[680px] border-b',
					isPaper ? 'border-(--paper-line)' : 'border-border/70 bg-muted/20'
				)}
			>
				<div
					class={cn(
						'flex items-center text-[11px] text-muted-foreground',
						isPaper
							? 'justify-end py-1.5 pr-2'
							: 'justify-center border-r border-border/50 px-1.5 py-1.5'
					)}
				>
					{isPaper ? t('allDayShort') : t('untimed')}
				</div>
				<div
					style="grid-template-columns: repeat({dayCount}, minmax(0, 1fr));"
					class={cn('grid', isPaper && 'gap-3')}
				>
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
							ondrop={(e) => {
								dragOverUntimedDay = null;
								void handleTaskDrop(e, day.dateKey, null);
							}}
							class={cn(
								'min-h-7 transition-colors',
								!isPaper && 'min-h-8 border-l border-border/40 px-1.5 py-1 first:border-l-0',
								!isPaper && day.isToday && 'bg-muted/25',
								dragOverUntimedDay === day.dateKey && 'rounded bg-primary/10'
							)}
						>
							{#if isPaper}
								<div class="flex flex-col">
									{#each Array.from({ length: maxUntimedRows }, (_, i) => i) as rowIdx (rowIdx)}
										{@const rowTask = untimed[rowIdx]}
										<div
											class={cn(
												'flex h-7 items-center',
												rowIdx < maxUntimedRows - 1 && 'border-b border-(--paper-line)'
											)}
										>
											{#if rowTask}
												<div class="w-full min-w-0">
													<TaskItem
														task={rowTask}
														subtasks={plannerStore.getSubtasksFor(rowTask.id, plannerStore.weekTasks)}
														compact={true}
													/>
												</div>
											{/if}
										</div>
									{/each}
								</div>
							{:else}
								<div class="space-y-0.5">
									{#each untimed as task (task.id)}
										<TaskItem
											{task}
											subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.weekTasks)}
											compact={true}
										/>
									{/each}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</div>

			<div
				style="grid-template-columns: {isPaper ? '48px' : '56px'} minmax(0, 1fr);"
				class="grid min-w-[680px] flex-1"
			>
				<div class={cn(isPaper ? 'pr-2' : 'divide-y divide-border/40 border-r border-border/50')}>
					{#each hours as hour (hour)}
						<div class="h-12 px-1 py-1 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
							{formatHourLabel(hour, uiStore.timeFormat)}
						</div>
					{/each}
				</div>
				<div
					style="grid-template-columns: repeat({dayCount}, minmax(0, 1fr));"
					class={cn('relative grid', isPaper && 'gap-3')}
				>
					{#if isPaper}
						<div class="pointer-events-none absolute inset-0 flex flex-col" aria-hidden="true">
							{#each hours as hour (hour)}
								<div class="h-12 border-b border-(--paper-line)"></div>
							{/each}
						</div>
					{/if}

					{#each plannerStore.weekDays as day (day.dateKey)}
						{@const timed = plannerStore
							.getRootTasksForDay(day.dateKey)
							.filter((t) => t.startMinute !== null)}
						<div
							class={cn(
								'relative',
								!isPaper && 'divide-y divide-border/40 border-r border-border/40 last:border-r-0',
								!isPaper && day.isToday && 'bg-muted/20'
							)}
						>
							{#each hours as hour (hour)}
								{@const slotKey = `${day.dateKey}-${hour}`}
								{@const isCreatingHere =
									creatingSlot?.dateKey === day.dateKey && creatingSlot?.hour === hour}
								<div
									role="button"
									tabindex="-1"
									aria-label={`${day.dateKey} ${hour}:00`}
									onclick={() => openSlotInput(day.dateKey, hour)}
									onkeydown={(e) => {
										if (!isCreatingHere && (e.key === 'Enter' || e.key === ' ')) {
											e.preventDefault();
											openSlotInput(day.dateKey, hour);
										}
									}}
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
									ondrop={(e) => {
										dragOverSlot = null;
										void handleTaskDrop(e, day.dateKey, hour * 60);
									}}
									class={cn(
										'h-12 transition-colors hover:bg-muted/35',
										dragOverSlot === slotKey && 'bg-primary/15'
									)}
								>
									{#if isCreatingHere}
										<form onsubmit={(e) => void submitSlotInput(e)} class="p-1">
											<input
												type="text"
												bind:value={newBlockTitle}
												placeholder={t('newBlockPlaceholder')}
												use:focusOnMount
												onblur={() => {
													creatingSlot = null;
													newBlockTitle = '';
												}}
												onkeydown={(e) => {
													if (e.key === 'Escape') {
														creatingSlot = null;
														newBlockTitle = '';
													}
												}}
												class="h-8 w-full rounded border border-input bg-background px-2 text-xs shadow-xs outline-none focus:ring-1 focus:ring-ring"
											/>
										</form>
									{/if}
								</div>
							{/each}

							{#if day.isToday && showNowLine}
								<div
									style="top: {nowLineTopPx}px;"
									class="pointer-events-none absolute inset-x-0 z-10 flex items-center"
								>
									<span class="-ml-1 size-2 rounded-full bg-primary"></span>
									<span class="h-[1.5px] flex-1 bg-primary/80"></span>
								</div>
							{/if}

							{#each timed as block (block.id)}
								{#if block.startMinute !== null}
									{@const linkedProg = getLinkedProgress(block)}
									{@const isResizingThis = resizingBlockId === block.id}
									{@const displayStart =
										isResizingThis && resizePreviewStart !== null
											? resizePreviewStart
											: block.startMinute}
									{@const displayDur =
										isResizingThis && resizePreviewDuration !== null
											? resizePreviewDuration
											: block.durationMinutes}
									{@const effectiveDur = displayDur && displayDur > 0 ? displayDur : 60}
									{@const isCurrentBlock =
										day.isToday &&
										!block.completed &&
										nowMinutes >= displayStart &&
										nowMinutes < displayStart + effectiveDur}
									{@const progPct =
										linkedProg && linkedProg.total > 0
											? Math.round((linkedProg.completed / linkedProg.total) * 100)
											: 0}
									<div
										role="button"
										tabindex="0"
										draggable={!isResizingThis && hoveringHandleBlockId !== block.id}
										ondragstart={(e) => handleBlockDragStart(e, block.id)}
										ondragend={() => uiStore.setDraggingTask(null)}
										onclick={(e) => {
											e.stopPropagation();
											handleBlockClick(block);
										}}
										onkeydown={(e) => {
											if (e.key === 'Enter' || e.key === ' ') {
												e.preventDefault();
												handleBlockClick(block);
											}
										}}
										style={blockStyle(
											block.id,
											block.startMinute,
											block.durationMinutes,
											isCurrentBlock && !isPaper ? null : block.color
										)}
										class={cn(
											'group/block absolute z-20 flex flex-col overflow-hidden border px-2 py-1.5 text-left backdrop-blur-xs transition-colors cursor-pointer select-none',
											isPaper ? 'inset-x-0 rounded-sm' : 'inset-x-1 rounded-md',
											isCurrentBlock
												? isPaper
													? 'border-foreground/75 bg-background/90 text-foreground shadow-xs'
													: 'border-primary bg-primary/92 text-primary-foreground shadow-xs hover:bg-primary'
												: block.completed
													? 'border-border/65 bg-muted/65 text-muted-foreground hover:bg-muted/85'
													: 'border-border/85 bg-secondary/78 hover:border-foreground/30 hover:bg-secondary/92',
											isResizingThis && 'ring-1 ring-primary'
										)}
									>
										{#if isPaper && isCurrentBlock}
											<span
												class="absolute left-0 top-1 bottom-1 w-1 rounded-full bg-primary"
												aria-hidden="true"
											></span>
										{/if}

										<!-- Tirador superior para redimensionar -->
										<div
											role="presentation"
											draggable="false"
											ondragstart={(e) => {
												e.preventDefault();
												e.stopPropagation();
											}}
											onpointerenter={() => (hoveringHandleBlockId = block.id)}
											onpointerleave={() => {
												if (hoveringHandleBlockId === block.id) hoveringHandleBlockId = null;
											}}
											onpointerdown={(e) => startResize(e, block, 'top')}
											onclick={(e) => e.stopPropagation()}
											class="absolute inset-x-0 top-0 z-10 flex h-2 cursor-ns-resize items-center justify-center opacity-0 transition-opacity group-hover/block:opacity-100"
										>
											<span
												class={cn(
													'h-0.5 w-6 rounded-full',
													isCurrentBlock && !isPaper
														? 'bg-primary-foreground/60'
														: 'bg-muted-foreground/50'
												)}
											></span>
										</div>

										<div class={cn('flex min-w-0 items-start gap-1.5', isPaper && isCurrentBlock && 'pl-1.5', block.completed && 'opacity-65')}>
											<div
												role="presentation"
												onclick={(e) => e.stopPropagation()}
												class="mt-0.5 shrink-0"
											>
												<Checkbox
													variant="circle"
													color={block.color}
													checked={block.completed}
													onCheckedChange={(val) =>
														void plannerStore.toggleTask(block.id, Boolean(val))}
													class={cn(
														'size-3',
														isCurrentBlock &&
															!isPaper &&
															!block.color &&
															'border-primary-foreground/75 data-[state=checked]:border-primary-foreground data-[state=checked]:bg-primary-foreground data-[state=checked]:text-primary'
													)}
												/>
											</div>
											<div class="min-w-0 flex-1">
												<div class="flex items-center justify-between gap-1">
													<span
														class={cn(
															'truncate text-xs font-medium leading-tight',
															block.completed && 'line-through'
														)}
													>
														{block.title}
													</span>
													{#if linkedProg}
														<button
															type="button"
															title={t('openLinked')}
															onclick={(e) => handleOpenLinked(e, block)}
															class={cn(
																'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.2 text-[10px] cursor-pointer',
																isCurrentBlock && !isPaper
																	? 'bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25'
																	: 'bg-secondary text-foreground/85 hover:bg-accent'
															)}
														>
															<FolderKanban class="size-2.5" />
															{linkedProg.completed}/{linkedProg.total}
														</button>
													{/if}
												</div>
												<div
													class={cn(
														'mt-0.5 flex items-center gap-1.5 font-mono text-[10px] leading-none tabular-nums',
														isCurrentBlock && !isPaper
															? 'text-primary-foreground/80'
															: 'text-muted-foreground'
													)}
												>
													<span>{formatTimeRange(displayStart, displayDur, uiStore.timeFormat)}</span>
													{#if block.recurrenceId}
														<Repeat class="size-2.5" />
													{/if}
													{#if block.reminderAt !== null}
														<Bell class="size-2.5" />
													{/if}
												</div>
											</div>
										</div>

										{#if linkedProg && (displayDur ?? 60) >= 45}
											<div
												class={cn(
													'mt-auto mb-1 h-1 w-full overflow-hidden rounded-full',
													isCurrentBlock && !isPaper ? 'bg-primary-foreground/20' : 'bg-secondary'
												)}
											>
												<div
													class={cn(
														'h-full transition-all',
														isCurrentBlock && !isPaper ? 'bg-primary-foreground/85' : 'bg-primary/75'
													)}
													style="width: {progPct}%"
												></div>
											</div>
										{/if}

										<!-- Tirador inferior para redimensionar -->
										<div
											role="presentation"
											draggable="false"
											ondragstart={(e) => {
												e.preventDefault();
												e.stopPropagation();
											}}
											onpointerenter={() => (hoveringHandleBlockId = block.id)}
											onpointerleave={() => {
												if (hoveringHandleBlockId === block.id) hoveringHandleBlockId = null;
											}}
											onpointerdown={(e) => startResize(e, block, 'bottom')}
											onclick={(e) => e.stopPropagation()}
											class="absolute inset-x-0 bottom-0 z-10 flex h-2 cursor-ns-resize items-center justify-center opacity-0 transition-opacity group-hover/block:opacity-100"
										>
											<span
												class={cn(
													'h-0.5 w-6 rounded-full',
													isCurrentBlock && !isPaper
														? 'bg-primary-foreground/60'
														: 'bg-muted-foreground/50'
												)}
											></span>
										</div>
									</div>
								{/if}
							{/each}
						</div>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</section>

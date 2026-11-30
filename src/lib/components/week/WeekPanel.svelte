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
	import { cn, focusOnMount } from '$lib/utils';

	interface Props {
		mode: WeekViewMode;
	}

	let { mode }: Props = $props();

	let draftByDay = $state<Record<string, string>>({});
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
		uiStore.layoutMode === 'split'
			? 'px-3 pt-3 pb-1 sm:px-4 sm:pt-4 sm:pb-1.5'
			: 'p-3 sm:p-4'
	)}
>
	{#if mode === 'list'}
		<div
			class={cn(
				'grid flex-1 min-h-0 grid-cols-1 gap-3 overflow-auto',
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
						'flex min-h-[180px] min-w-0 flex-col justify-between rounded-xl border border-border/80 bg-card p-3 shadow-xs transition-colors',
						dragOverDay === day.dateKey && 'border-primary/60 bg-primary/5 ring-1 ring-inset ring-primary/30'
					)}
				>
					<div class="flex min-h-0 flex-1 flex-col">
						<header class="mb-2 flex items-center justify-between gap-1.5 border-b border-border/50 pb-2">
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

						<div class="flex-1 min-h-0 space-y-0.5 overflow-y-auto pr-0.5">
							{#each rootTasks as task (task.id)}
								<TaskItem
									{task}
									subtasks={plannerStore.getSubtasksFor(task.id, plannerStore.weekTasks)}
								/>
							{/each}
						</div>
					</div>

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
				</article>
			{/each}
		</div>
	{:else}
		<div class="flex flex-1 min-h-0 flex-col overflow-auto rounded-xl border border-border/80 bg-card shadow-xs">
			<div
				style="grid-template-columns: 56px repeat({dayCount}, minmax(0, 1fr));"
				class="grid min-w-[680px] border-b border-border/70"
			>
				<div class="flex items-center justify-center border-r border-border/50 px-1.5 py-2 font-mono text-[10px] text-muted-foreground tabular-nums">
					{gmtLabel}
				</div>
				{#each plannerStore.weekDays as day (day.dateKey)}
					{@const dayRootTasks = plannerStore.getRootTasksForDay(day.dateKey)}
					{@const completedCount = dayRootTasks.filter((t) => t.completed).length}
					<div
						class={cn(
							'flex items-center justify-between gap-1 border-l border-border/40 px-2.5 py-2 first:border-l-0',
							day.isToday && 'bg-muted/35'
						)}
					>
						<div class="flex min-w-0 items-center gap-1.5">
							<span class="truncate text-xs font-semibold text-foreground">
								{day.weekdayLabel}
							</span>
							{#if day.isToday}
								<span class="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-medium leading-none text-primary-foreground">
									{day.dayNumber} {day.monthShort}
								</span>
							{:else}
								<span class="shrink-0 text-xs text-muted-foreground">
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

			<div
				style="grid-template-columns: 56px repeat({dayCount}, minmax(0, 1fr));"
				class="grid min-w-[680px] border-b border-border/70 bg-muted/20"
			>
				<div class="flex items-center justify-center border-r border-border/50 px-1.5 py-1.5 text-[11px] text-muted-foreground">
					{t('untimed')}
				</div>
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
							'min-h-8 border-l border-border/40 px-1.5 py-1 transition-colors',
							day.isToday && 'bg-muted/25',
							dragOverUntimedDay === day.dateKey && 'bg-primary/10'
						)}
					>
						<div class="space-y-0.5">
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
				<div class="divide-y divide-border/40 border-r border-border/50">
					{#each hours as hour (hour)}
						<div class="h-12 px-2 py-1 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
							{formatHourLabel(hour, uiStore.timeFormat)}
						</div>
					{/each}
				</div>
				{#each plannerStore.weekDays as day (day.dateKey)}
					{@const timed = plannerStore
						.getRootTasksForDay(day.dateKey)
						.filter((t) => t.startMinute !== null)}
					<div
						class={cn(
							'relative divide-y divide-border/40 border-r border-border/40 last:border-r-0',
							day.isToday && 'bg-muted/20'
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
									'h-12 transition-colors hover:bg-muted/40',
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
									style={blockStyle(block.id, block.startMinute, block.durationMinutes, isCurrentBlock ? null : block.color)}
									class={cn(
										'group/block absolute inset-x-1 z-20 flex flex-col overflow-hidden rounded-md border px-2 py-1.5 text-left transition-colors cursor-pointer select-none',
										isCurrentBlock
											? 'border-primary bg-primary text-primary-foreground shadow-xs hover:bg-primary/95'
											: 'border-border/80 bg-muted/45 hover:border-foreground/30 hover:bg-muted/70',
										block.completed && 'opacity-55',
										isResizingThis && 'ring-1 ring-primary'
									)}
								>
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
												isCurrentBlock ? 'bg-primary-foreground/60' : 'bg-muted-foreground/50'
											)}
										></span>
									</div>

									<div class="flex min-w-0 items-start gap-1.5">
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
															isCurrentBlock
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
													isCurrentBlock ? 'text-primary-foreground/80' : 'text-muted-foreground'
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
												isCurrentBlock ? 'bg-primary-foreground/20' : 'bg-secondary'
											)}
										>
											<div
												class={cn(
													'h-full transition-all',
													isCurrentBlock ? 'bg-primary-foreground/85' : 'bg-primary/75'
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
												isCurrentBlock ? 'bg-primary-foreground/60' : 'bg-muted-foreground/50'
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
	{/if}
</section>

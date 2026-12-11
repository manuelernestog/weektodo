<script lang="ts">
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { computeBlockLayouts } from '$lib/domain/block-layout';
	import { formatHourLabel, type WeekDayInfo } from '$lib/domain/dates';
	import { createHorizontalSwipeHandler } from '$lib/domain/touch-swipe';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import DayHeaderTitle from './DayHeaderTitle.svelte';
	import MobileDayStrip from './MobileDayStrip.svelte';
	import TimeBlockCard from './TimeBlockCard.svelte';
	import TimeSlotCell from './TimeSlotCell.svelte';
	import { resolveSlotStartMinute, type DayBlockData } from './week-blocks-helpers';

	interface Props {
		selectedMobileDay: WeekDayInfo;
		dayBlockDataByDate: Map<string, DayBlockData>;
		hours: number[];
		mobileHourHeight: number;
		effectiveStartHour: number;
		nowMinutes: number;
		showNowLine: boolean;
		nowLineMobileTopPx: number;
		isPaper: boolean;
		isPrintMode: boolean;
		showCompletedByDay: Record<string, boolean>;
		creatingSlot: { dateKey: string; startMinute: number } | null;
		activeSlotTarget: { dateKey: string; startMinute: number } | null;
		newBlockTitle: string;
		resizingBlockId: string | null;
		resizePreviewStart: number | null;
		resizePreviewDuration: number | null;
		touchDragBlockId: string | null;
		touchDragPreviewStart: number | null;
		hoveringHandleBlockId: string | null;
		onToggleShowCompleted: (dateKey: string) => void;
		onCancelPendingTouchDrag: () => void;
		onOpenSlotInput: (dateKey: string, startMinute: number) => void;
		onCommitSlotInput: () => void;
		onSubmitSlotInput: (event: SubmitEvent) => void;
		onSlotKeydown: (event: KeyboardEvent) => void;
		onNewBlockTitleChange: (value: string) => void;
		onHandleEnter: (id: string) => void;
		onHandleLeave: (id: string) => void;
		onStartResize: (
			event: PointerEvent | MouseEvent,
			block: Task,
			edge: 'top' | 'bottom',
			hourHeightPx?: number
		) => void;
		onTouchDragStart: (event: PointerEvent, block: Task, hourHeightPx: number) => void;
		onDragStart: (event: DragEvent, taskId: string) => void;
		onBlockClick: (block: Task) => void;
		onOpenLinked: (event: MouseEvent, block: Task) => void;
	}

	let {
		selectedMobileDay,
		dayBlockDataByDate,
		hours,
		mobileHourHeight,
		effectiveStartHour,
		nowMinutes,
		showNowLine,
		nowLineMobileTopPx,
		isPaper,
		isPrintMode,
		showCompletedByDay,
		creatingSlot,
		activeSlotTarget,
		newBlockTitle,
		resizingBlockId,
		resizePreviewStart,
		resizePreviewDuration,
		touchDragBlockId,
		touchDragPreviewStart,
		hoveringHandleBlockId,
		onToggleShowCompleted,
		onCancelPendingTouchDrag,
		onOpenSlotInput,
		onCommitSlotInput,
		onSubmitSlotInput,
		onSlotKeydown,
		onNewBlockTitleChange,
		onHandleEnter,
		onHandleLeave,
		onStartResize,
		onTouchDragStart,
		onDragStart,
		onBlockClick,
		onOpenLinked
	}: Props = $props();

	let dayTransitionDirection = $state<-1 | 0 | 1>(0);
	const dayTransitionClass = $derived(
		dayTransitionDirection > 0
			? 'week-enter-next'
			: dayTransitionDirection < 0
				? 'week-enter-prev'
				: ''
	);

	const mobileSwipe = createHorizontalSwipeHandler({
		isBlocked: () =>
			Boolean(resizingBlockId || touchDragBlockId || creatingSlot || uiStore.touchDropTarget),
		onSwipe: (direction) => {
			void stepMobileDay(direction);
		}
	});

	function selectMobileDay(dateKey: string) {
		const days = plannerStore.weekDays;
		const currentIdx = days.findIndex((d) => d.dateKey === selectedMobileDay.dateKey);
		const targetIdx = days.findIndex((d) => d.dateKey === dateKey);
		if (currentIdx !== -1 && targetIdx !== -1 && targetIdx !== currentIdx) {
			dayTransitionDirection = targetIdx > currentIdx ? 1 : -1;
		} else {
			dayTransitionDirection = 0;
		}
		uiStore.setMobileBlocksDateKey(dateKey);
	}

	async function stepMobileDay(delta: -1 | 1) {
		const days = plannerStore.weekDays;
		if (days.length === 0) return;
		const idx = days.findIndex((d) => d.dateKey === selectedMobileDay.dateKey);
		const nextIdx = idx + delta;
		if (nextIdx >= 0 && nextIdx < days.length) {
			dayTransitionDirection = delta;
			uiStore.setMobileBlocksDateKey(days[nextIdx].dateKey);
			return;
		}
		dayTransitionDirection = 0;
		if (nextIdx < 0) {
			await plannerStore.prevWeek();
			const prevDays = plannerStore.weekDays;
			if (prevDays.length > 0) {
				uiStore.setMobileBlocksDateKey(prevDays[prevDays.length - 1].dateKey);
			}
			return;
		}
		await plannerStore.nextWeek();
		const nextDays = plannerStore.weekDays;
		if (nextDays.length > 0) {
			uiStore.setMobileBlocksDateKey(nextDays[0].dateKey);
		}
	}

	const mData = $derived(dayBlockDataByDate.get(selectedMobileDay.dateKey));
	const mCompletableCount = $derived(mData?.completableCount ?? 0);
	const mCompleted = $derived(mData?.completedCount ?? 0);
	const mUntimed = $derived(mData?.untimed ?? []);
	const mTimed = $derived(mData?.timed ?? []);
	const mLayouts = $derived(mData?.layouts ?? computeBlockLayouts([]));
</script>

<div class="flex flex-1 min-h-0 flex-col">
	<MobileDayStrip
		selectedDateKey={selectedMobileDay.dateKey}
		hasTasks={(dateKey) => {
			const dayData = dayBlockDataByDate.get(dateKey);
			return (dayData?.untimed.length ?? 0) + (dayData?.timed.length ?? 0) > 0;
		}}
		onSelectDay={selectMobileDay}
	/>

	<div
		role="region"
		aria-label={`${selectedMobileDay.weekdayLabel} ${selectedMobileDay.dayNumber}`}
		ontouchstart={mobileSwipe.onTouchStart}
		ontouchmove={mobileSwipe.onTouchMove}
		ontouchend={mobileSwipe.onTouchEnd}
		ontouchcancel={mobileSwipe.reset}
		onscroll={onCancelPendingTouchDrag}
		class={cn(
			'hover-scrollbar isolate flex-1 min-h-0 overflow-x-hidden overflow-y-auto touch-pan-y px-4 pb-14',
			isPaper ? 'pt-5' : 'pt-3'
		)}
	>
		{#key selectedMobileDay.dateKey}
			<div
				class={cn(
					'flex flex-col',
					dayTransitionClass,
					!isPaper && 'rounded-xl border border-border/80 bg-card p-3 shadow-xs'
				)}
			>
				<div
					class={cn(
						'flex items-center justify-between border-b pb-2',
						isPaper && 'px-1.5',
						!isPrintMode && selectedMobileDay.isToday
							? 'border-foreground'
							: 'border-(--paper-line)'
					)}
				>
					<DayHeaderTitle day={selectedMobileDay} useHeading={true} />
					{#if !uiStore.hideCompleted}
						<span data-print-task-count class="font-mono text-xs text-muted-foreground tabular-nums">
							{mCompleted}/{mCompletableCount}
						</span>
					{:else if mCompleted > 0}
						{@const isPeeking = Boolean(showCompletedByDay[selectedMobileDay.dateKey])}
						<button
							type="button"
							data-print-hide
							title={t(isPeeking ? 'hideCompleted' : 'showCompleted')}
							onclick={() => onToggleShowCompleted(selectedMobileDay.dateKey)}
							class={cn(
								'inline-flex items-center rounded px-1 py-0.5 font-mono text-xs tabular-nums hover:bg-accent hover:text-foreground cursor-pointer print:hidden',
								isPeeking ? 'bg-accent text-foreground' : 'text-muted-foreground'
							)}
						>
							{mCompleted} ✓
						</button>
					{/if}
				</div>

				{#if mUntimed.length > 0 || touchDragBlockId || uiStore.touchDropTarget}
					{@const isUntimedDropActive =
						uiStore.touchDropTarget?.type === 'day' &&
						uiStore.touchDropTarget.untimed &&
						uiStore.touchDropTarget.dateKey === selectedMobileDay.dateKey}
					<div
						data-print-task
						data-drop-untimed-day={selectedMobileDay.dateKey}
						class={cn(
							'flex items-start border-b border-(--paper-line) transition-colors',
							!isPaper && 'py-2',
							isUntimedDropActive && 'rounded-md bg-primary/10 ring-1 ring-inset ring-primary/35'
						)}
					>
						<span
							class={cn(
								'w-12 shrink-0 pr-2 text-right text-[11px] text-muted-foreground',
								isPaper ? 'pt-2.5' : 'pt-1'
							)}
						>
							{t('untimed')}
						</span>
						<div class={cn('min-w-0 flex-1', isPaper ? 'divide-y divide-(--paper-line)' : 'space-y-1')}>
							{#if mUntimed.length > 0}
								{#each mUntimed as task (task.id)}
									<TaskItem
										{task}
										subtasks={plannerStore.getSubtasksFromCache(task.id)}
										compact={true}
									/>
								{/each}
							{:else}
								<div class={cn('min-h-6 rounded border border-dashed border-border/60', isPaper && 'my-1')}></div>
							{/if}
						</div>
					</div>
				{/if}

				<div class="relative mt-1 flex">
					<div class="w-12 shrink-0 pr-2 select-none">
						{#each hours as hour (hour)}
							<div
								style="height: {mobileHourHeight}px;"
								class="whitespace-nowrap pt-0.5 text-right font-mono text-[11px] text-muted-foreground tabular-nums"
							>
								{formatHourLabel(hour, uiStore.timeFormat)}
							</div>
						{/each}
					</div>

					<div class="relative flex-1">
						{#each hours as hour (hour)}
							<TimeSlotCell
								dateKey={selectedMobileDay.dateKey}
								{hour}
								hourHeightPx={mobileHourHeight}
								{creatingSlot}
								{activeSlotTarget}
								{newBlockTitle}
								variant="mobile"
								borderClass="border-b border-(--paper-line)"
								onOpenInput={(e, h) =>
									onOpenSlotInput(
										selectedMobileDay.dateKey,
										resolveSlotStartMinute(e, h, uiStore.compactBlocks)
									)}
								onOpenInputKeyboard={(h) => onOpenSlotInput(selectedMobileDay.dateKey, h * 60)}
								onCommitInput={onCommitSlotInput}
								onSubmitInput={onSubmitSlotInput}
								onInputKeydown={onSlotKeydown}
								onTitleChange={onNewBlockTitleChange}
							/>
						{/each}

						{#if selectedMobileDay.isToday && showNowLine}
							<div
								data-print-hide
								style="top: {nowLineMobileTopPx}px;"
								class="pointer-events-none absolute inset-x-0 z-10 flex items-center"
							>
								<span class="-ml-1 size-2 rounded-full bg-primary"></span>
								<span class="h-[1.5px] flex-1 bg-primary/80"></span>
							</div>
						{/if}

						{#each mTimed as block (block.id)}
							<TimeBlockCard
								{block}
								dayIsToday={selectedMobileDay.isToday}
								hourHeightPx={mobileHourHeight}
								{effectiveStartHour}
								{nowMinutes}
								{isPaper}
								isResizing={resizingBlockId === block.id || touchDragBlockId === block.id}
								previewStart={resizingBlockId === block.id
									? resizePreviewStart
									: touchDragBlockId === block.id
										? touchDragPreviewStart
										: null}
								previewDuration={resizingBlockId === block.id
									? resizePreviewDuration
									: touchDragBlockId === block.id
										? block.durationMinutes
										: null}
								hoveringHandle={hoveringHandleBlockId === block.id}
								layout={mLayouts.get(block.id)}
								{onHandleEnter}
								{onHandleLeave}
								{onStartResize}
								{onTouchDragStart}
								{onDragStart}
								onClick={onBlockClick}
								{onOpenLinked}
							/>
						{/each}
					</div>
				</div>
			</div>
		{/key}
	</div>
</div>

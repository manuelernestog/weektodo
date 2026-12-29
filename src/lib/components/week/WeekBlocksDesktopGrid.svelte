<script lang="ts">
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { computeBlockLayouts } from '$lib/domain/block-layout';
	import { formatHourLabel } from '$lib/domain/dates';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import DayHeaderTitle from './DayHeaderTitle.svelte';
	import TimeBlockCard from './TimeBlockCard.svelte';
	import TimeSlotCell from './TimeSlotCell.svelte';
	import { resolveSlotStartMinute, type DayBlockData } from './week-blocks-helpers';

	interface Props {
		dayCount: number;
		timeGutterWidth: string;
		gmtLabel: string;
		dayBlockDataByDate: Map<string, DayBlockData>;
		maxUntimedRows: number;
		hours: number[];
		desktopHourHeight: number;
		effectiveStartHour: number;
		nowMinutes: number;
		showNowLine: boolean;
		nowLineTopPx: number;
		isPaper: boolean;
		isPrintMode: boolean;
		showCompletedByDay: Record<string, boolean>;
		dragOverUntimedDay: string | null;
		dragOverSlot: { dateKey: string; startMinute: number } | null;
		creatingSlot: { dateKey: string; startMinute: number } | null;
		activeSlotTarget: { dateKey: string; startMinute: number } | null;
		newBlockTitle: string;
		resizingBlockId: string | null;
		resizePreviewStart: number | null;
		resizePreviewDuration: number | null;
		hoveringHandleBlockId: string | null;
		onToggleShowCompleted: (dateKey: string) => void;
		onDragOverUntimedDayChange: (dateKey: string | null) => void;
		onDragOverSlotChange: (slot: { dateKey: string; startMinute: number } | null) => void;
		onTaskDrop: (event: DragEvent, scheduledDate: string, startMinute?: number | null) => void;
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
		onDragStart: (event: DragEvent, taskId: string) => void;
		onBlockClick: (block: Task) => void;
		onOpenLinked: (event: MouseEvent, block: Task) => void;
	}

	let {
		dayCount,
		timeGutterWidth,
		gmtLabel,
		dayBlockDataByDate,
		maxUntimedRows,
		hours,
		desktopHourHeight,
		effectiveStartHour,
		nowMinutes,
		showNowLine,
		nowLineTopPx,
		isPaper,
		isPrintMode,
		showCompletedByDay,
		dragOverUntimedDay,
		dragOverSlot,
		creatingSlot,
		activeSlotTarget,
		newBlockTitle,
		resizingBlockId,
		resizePreviewStart,
		resizePreviewDuration,
		hoveringHandleBlockId,
		onToggleShowCompleted,
		onDragOverUntimedDayChange,
		onDragOverSlotChange,
		onTaskDrop,
		onOpenSlotInput,
		onCommitSlotInput,
		onSubmitSlotInput,
		onSlotKeydown,
		onNewBlockTitleChange,
		onHandleEnter,
		onHandleLeave,
		onStartResize,
		onDragStart,
		onBlockClick,
		onOpenLinked
	}: Props = $props();
</script>

<div
	class={cn(
		'hover-scrollbar isolate flex flex-1 min-h-0 flex-col overflow-auto print:overflow-hidden',
		!isPaper && 'rounded-xl border border-border/80 bg-card shadow-xs'
	)}
>
	<div
		class={cn(
			'min-w-[680px] shrink-0',
			!isPrintMode && 'sticky top-0 z-[60] print:static',
			isPaper ? 'bg-background' : 'bg-card'
		)}
	>
		<div
			style="grid-template-columns: {timeGutterWidth} minmax(0, 1fr);"
			class={cn('grid min-w-[680px]', !isPaper && 'border-b border-border/70')}
		>
			<div
				class={cn(
					'flex items-center whitespace-nowrap font-mono text-[10px] text-muted-foreground',
					isPaper
						? 'justify-end pb-2 pr-2'
						: 'justify-center border-r border-border/50 px-1.5 py-2'
				)}
			>
				{gmtLabel}
			</div>
			<div
				style="grid-template-columns: repeat({dayCount}, minmax(0, 1fr));"
				class={cn('grid', isPaper && 'gap-3')}
			>
				{#each plannerStore.weekDays as day (day.dateKey)}
					{@const dayData = dayBlockDataByDate.get(day.dateKey)}
					{@const dayCompletableCount = dayData?.completableCount ?? 0}
					{@const completedCount = dayData?.completedCount ?? 0}
					<div
						class={cn(
							'group/day flex items-center justify-between gap-1',
							isPaper
								? cn('border-b px-1.5 pb-2', !isPrintMode && day.isToday ? 'border-foreground' : 'border-(--paper-line)')
								: cn(
										'border-l border-border/40 px-2.5 py-2 first:border-l-0',
										!isPrintMode && day.isToday && 'bg-muted/35'
									)
						)}
					>
						<DayHeaderTitle {day} />
						{#if !uiStore.hideCompleted}
							<span
								data-print-task-count
								class={cn(
									'shrink-0 font-mono text-[11px] tabular-nums',
									!isPrintMode && day.isToday ? 'font-medium text-foreground' : 'text-muted-foreground'
								)}
							>
								{completedCount}/{dayCompletableCount}
							</span>
						{:else if completedCount > 0}
							{@const isPeeking = Boolean(showCompletedByDay[day.dateKey])}
							<button
								type="button"
								data-print-hide
								title={t(isPeeking ? 'hideCompleted' : 'showCompleted')}
								onclick={() => onToggleShowCompleted(day.dateKey)}
								class={cn(
									'inline-flex shrink-0 items-center rounded px-1 py-0.5 font-mono text-[11px] tabular-nums transition-opacity hover:bg-accent hover:text-foreground cursor-pointer print:hidden',
									isPeeking
										? 'bg-accent text-foreground opacity-100'
										: 'text-muted-foreground sm:opacity-0 sm:group-hover/day:opacity-100'
								)}
							>
								{completedCount} ✓
							</button>
						{/if}
					</div>
				{/each}
			</div>
		</div>

		<div
			style="grid-template-columns: {timeGutterWidth} minmax(0, 1fr);"
			class={cn(
				'grid min-w-[680px] border-b',
				isPaper ? 'border-(--paper-line)' : 'border-border/70 bg-muted/20',
				// Only cap long lists: a scroll container would clip the TaskItem hover card on short ones.
				!isPrintMode &&
					maxUntimedRows > 4 &&
					'max-h-36 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden print:max-h-none'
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
				{t('untimed')}
			</div>
			<div
				style="grid-template-columns: repeat({dayCount}, minmax(0, 1fr));"
				class={cn('grid', isPaper && 'gap-3')}
			>
				{#each plannerStore.weekDays as day (day.dateKey)}
					{@const untimed = dayBlockDataByDate.get(day.dateKey)?.untimed ?? []}
					<div
						role="region"
						aria-label={`${t('untimed')} ${day.weekdayLabel} ${day.dayNumber}`}
						data-drop-untimed-day={day.dateKey}
						ondragenter={(e) => {
							if (!uiStore.draggingTaskId) return;
							e.preventDefault();
							if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
							onDragOverUntimedDayChange(day.dateKey);
						}}
						ondragover={(e) => {
							if (!uiStore.draggingTaskId) return;
							e.preventDefault();
							if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
							onDragOverUntimedDayChange(day.dateKey);
						}}
						ondragleave={(e) => {
							if (
								e.currentTarget instanceof HTMLElement &&
								e.currentTarget.contains(e.relatedTarget as Node | null)
							) {
								return;
							}
							if (dragOverUntimedDay === day.dateKey) onDragOverUntimedDayChange(null);
						}}
						ondrop={(e) => {
							onDragOverUntimedDayChange(null);
							onTaskDrop(e, day.dateKey, null);
						}}
						class={cn(
							'min-h-7 transition-colors',
							!isPaper && 'min-h-8 border-l border-border/40 px-1.5 py-1 first:border-l-0',
							!isPaper && !isPrintMode && day.isToday && 'bg-muted/25',
							(dragOverUntimedDay === day.dateKey ||
								(uiStore.touchDropTarget?.type === 'day' &&
									uiStore.touchDropTarget.untimed &&
									uiStore.touchDropTarget.dateKey === day.dateKey)) &&
								'rounded bg-primary/10'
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
											<div data-print-task class="w-full min-w-0">
												<TaskItem
													task={rowTask}
													subtasks={plannerStore.getSubtasksFromCache(rowTask.id)}
													compact={true}
												/>
											</div>
										{/if}
									</div>
								{/each}
							</div>
						{:else}
							<div data-print-task class="space-y-0.5">
								{#each untimed as task (task.id)}
									<TaskItem
										{task}
										subtasks={plannerStore.getSubtasksFromCache(task.id)}
										compact={true}
									/>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</div>
	</div>

	<div
		style="grid-template-columns: {timeGutterWidth} minmax(0, 1fr);"
		class="grid min-w-[680px] flex-1"
	>
		<div class={cn(isPaper ? 'pr-2' : 'divide-y divide-border/40 border-r border-border/50')}>
			{#each hours as hour (hour)}
				<div
					style="height: {desktopHourHeight}px;"
					class="whitespace-nowrap px-1 py-1 text-right font-mono text-[11px] text-muted-foreground tabular-nums"
				>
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
						<div style="height: {desktopHourHeight}px;" class="border-b border-(--paper-line)"></div>
					{/each}
				</div>
			{/if}

			{#if showNowLine && plannerStore.weekDays.some((day) => day.isToday)}
				<div
					data-print-hide
					style="top: {nowLineTopPx}px;"
					class="pointer-events-none absolute inset-x-0 z-[45] h-px -translate-y-1/2 bg-destructive/30"
				></div>
			{/if}

			{#each plannerStore.weekDays as day (day.dateKey)}
				{@const dayData = dayBlockDataByDate.get(day.dateKey)}
				{@const timed = dayData?.timed ?? []}
				{@const timedLayouts = dayData?.layouts ?? computeBlockLayouts([])}
				<div
					class={cn(
						'relative',
						!isPaper && 'divide-y divide-border/40 border-r border-border/40 last:border-r-0',
						!isPaper && !isPrintMode && day.isToday && 'bg-muted/20'
					)}
				>
					{#each hours as hour (hour)}
						<TimeSlotCell
							dateKey={day.dateKey}
							{hour}
							hourHeightPx={desktopHourHeight}
							{creatingSlot}
							{activeSlotTarget}
							{newBlockTitle}
							variant="desktop"
							enableDesktopDrop={true}
							onOpenInput={(e, h) =>
								onOpenSlotInput(day.dateKey, resolveSlotStartMinute(e, h, uiStore.compactBlocks))}
							onOpenInputKeyboard={(h) => onOpenSlotInput(day.dateKey, h * 60)}
							onCommitInput={onCommitSlotInput}
							onSubmitInput={onSubmitSlotInput}
							onInputKeydown={onSlotKeydown}
							onTitleChange={onNewBlockTitleChange}
							onDragEnter={(e) => {
								if (!uiStore.draggingTaskId) return;
								e.preventDefault();
								if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
								const startMin = resolveSlotStartMinute(e, hour, uiStore.compactBlocks);
								if (dragOverSlot?.dateKey !== day.dateKey || dragOverSlot?.startMinute !== startMin) {
									onDragOverSlotChange({ dateKey: day.dateKey, startMinute: startMin });
								}
							}}
							onDragOver={(e) => {
								if (!uiStore.draggingTaskId) return;
								e.preventDefault();
								if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
								const startMin = resolveSlotStartMinute(e, hour, uiStore.compactBlocks);
								if (dragOverSlot?.dateKey !== day.dateKey || dragOverSlot?.startMinute !== startMin) {
									onDragOverSlotChange({ dateKey: day.dateKey, startMinute: startMin });
								}
							}}
							onDragLeave={() => {
								if (
									activeSlotTarget?.dateKey === day.dateKey &&
									Math.floor(activeSlotTarget.startMinute / 60) === hour
								) {
									onDragOverSlotChange(null);
								}
							}}
							onDrop={(e) => {
								const startMin = resolveSlotStartMinute(e, hour, uiStore.compactBlocks);
								onDragOverSlotChange(null);
								onTaskDrop(e, day.dateKey, startMin);
							}}
						/>
					{/each}

					{#if day.isToday && showNowLine}
						<div
							data-print-hide
							style="top: {nowLineTopPx}px;"
							class="pointer-events-none absolute inset-x-0 z-[45] flex -translate-y-1/2 items-center border-0!"
						>
							<span class="-ml-[5px] size-2.5 rounded-full bg-destructive"></span>
							<span class="h-0.5 flex-1 bg-destructive/50"></span>
						</div>
					{/if}

					{#each timed as block (block.id)}
						<TimeBlockCard
							{block}
							dayIsToday={day.isToday}
							hourHeightPx={desktopHourHeight}
							{effectiveStartHour}
							{nowMinutes}
							{isPaper}
							isResizing={resizingBlockId === block.id}
							previewStart={resizePreviewStart}
							previewDuration={resizePreviewDuration}
							hoveringHandle={hoveringHandleBlockId === block.id}
							layout={timedLayouts.get(block.id)}
							{onHandleEnter}
							{onHandleLeave}
							{onStartResize}
							{onDragStart}
							onClick={onBlockClick}
							{onOpenLinked}
						/>
					{/each}
				</div>
			{/each}
		</div>
	</div>
</div>

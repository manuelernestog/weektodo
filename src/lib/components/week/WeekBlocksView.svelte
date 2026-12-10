<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import AddKindToggle from '$lib/components/tasks/AddKindToggle.svelte';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import { computeBlockLayouts, type BlockLayout } from '$lib/domain/block-layout';
	import { formatHourLabel } from '$lib/domain/dates';
	import { createHorizontalSwipeHandler } from '$lib/domain/touch-swipe';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount } from '$lib/utils';
	import DayHeaderTitle from './DayHeaderTitle.svelte';
	import TimeBlockCard from './TimeBlockCard.svelte';

	const HOUR_HEIGHT_PX = 48;
	const MOBILE_HOUR_HEIGHT_PX = 44;
	const COMPACT_HOUR_HEIGHT_PX = 28;
	const tzOffsetHours = -Math.round(new Date().getTimezoneOffset() / 60);
	const gmtLabel = `GMT${tzOffsetHours >= 0 ? `+${tzOffsetHours}` : tzOffsetHours}`;

	let dragOverUntimedDay = $state<string | null>(null);
	let dragOverSlot = $state<{ dateKey: string; startMinute: number } | null>(null);
	let creatingSlot = $state<{ dateKey: string; startMinute: number } | null>(null);
	let newBlockTitle = $state('');
	let showCompletedByDay = $state<Record<string, boolean>>({});
	let dayTransitionDirection = $state<-1 | 0 | 1>(0);

	let resizingBlockId = $state<string | null>(null);
	let resizeEdge = $state<'top' | 'bottom' | null>(null);
	let resizeStartY = $state(0);
	let resizeInitialStart = $state(0);
	let resizeInitialDuration = $state(60);
	let resizePreviewStart = $state<number | null>(null);
	let resizePreviewDuration = $state<number | null>(null);
	let resizeHourHeight = $state(HOUR_HEIGHT_PX);
	let hoveringHandleBlockId = $state<string | null>(null);
	let justResized = $state(false);
	let justResizedTimer: ReturnType<typeof setTimeout> | null = null;
	let resizeStartedByPointer = false;

	let nowMinutes = $state(new Date().getHours() * 60 + new Date().getMinutes());

	onMount(() => {
		const timer = setInterval(() => {
			const now = new Date();
			nowMinutes = now.getHours() * 60 + now.getMinutes();
		}, 60_000);
		return () => {
			clearInterval(timer);
			cancelPendingTouchDrag();
			removeTouchScrollLock();
			if (justResizedTimer) {
				clearTimeout(justResizedTimer);
				justResizedTimer = null;
			}
		};
	});

	const isPrintMode = getContext<boolean>('printPreview') ?? false;
	const dayCount = $derived(Math.max(1, plannerStore.weekDays.length));
	const isPaper = $derived(uiStore.uiStyle === 'paper');
	const timeGutterWidth = $derived(isPaper ? '56px' : '60px');
	const desktopHourHeight = $derived(
		uiStore.compactBlocks ? COMPACT_HOUR_HEIGHT_PX : HOUR_HEIGHT_PX
	);
	const mobileHourHeight = $derived(
		uiStore.compactBlocks ? COMPACT_HOUR_HEIGHT_PX : MOBILE_HOUR_HEIGHT_PX
	);
	const selectedMobileDay = $derived.by(() => {
		const days = plannerStore.weekDays;
		if (days.length === 0) return null;
		if (uiStore.mobileBlocksDateKey) {
			const match = days.find((d) => d.dateKey === uiStore.mobileBlocksDateKey);
			if (match) return match;
		}
		return days.find((d) => d.isToday) ?? days[0];
	});
	const dayTransitionClass = $derived(
		dayTransitionDirection > 0
			? 'week-enter-next'
			: dayTransitionDirection < 0
				? 'week-enter-prev'
				: ''
	);
	function isTaskVisible(task: Task, dateKey: string): boolean {
		return (
			!uiStore.hideCompleted ||
			Boolean(showCompletedByDay[dateKey]) ||
			task.kind === 'event' ||
			!task.completed
		);
	}

	type DayBlockData = {
		rootTasks: Task[];
		completableCount: number;
		completedCount: number;
		untimed: Task[];
		timed: Task[];
		layouts: Map<string, BlockLayout>;
	};

	const dayBlockDataByDate = $derived.by(() => {
		const map = new Map<string, DayBlockData>();
		for (const d of plannerStore.weekDays) {
			const rootTasks = plannerStore.getRootTasksForDay(d.dateKey);
			let completableCount = 0;
			let completedCount = 0;
			const untimed: Task[] = [];
			const timed: Task[] = [];
			for (const t of rootTasks) {
				if (t.kind !== 'event') {
					completableCount++;
					if (t.completed) completedCount++;
				}
				if (isTaskVisible(t, d.dateKey)) {
					if (t.startMinute === null) {
						untimed.push(t);
					} else {
						timed.push(t);
					}
				}
			}
			map.set(d.dateKey, {
				rootTasks,
				completableCount,
				completedCount,
				untimed,
				timed,
				layouts: computeBlockLayouts(timed)
			});
		}
		return map;
	});

	const maxUntimedRows = $derived.by(() => {
		let max = 1;
		for (const data of dayBlockDataByDate.values()) {
			if (data.untimed.length > max) max = data.untimed.length;
		}
		return max;
	});
	const effectiveStartHour = $derived.by(() => {
		let minHour = uiStore.blockStartHour;
		for (const t of plannerStore.weekTasks) {
			if (
				t.parentId === null &&
				t.startMinute !== null &&
				t.scheduledDate &&
				isTaskVisible(t, t.scheduledDate)
			) {
				minHour = Math.min(minHour, Math.floor(t.startMinute / 60));
			}
		}
		return Math.max(0, minHour);
	});
	const effectiveEndHour = $derived.by(() => {
		let maxHour = uiStore.blockEndHour;
		for (const t of plannerStore.weekTasks) {
			if (
				t.parentId === null &&
				t.startMinute !== null &&
				t.scheduledDate &&
				isTaskVisible(t, t.scheduledDate)
			) {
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
	const nowLineTopPx = $derived(((nowMinutes - effectiveStartHour * 60) / 60) * desktopHourHeight);
	const nowLineMobileTopPx = $derived(
		((nowMinutes - effectiveStartHour * 60) / 60) * mobileHourHeight
	);

	async function handleTaskDrop(
		event: DragEvent,
		scheduledDate: string,
		startMinute?: number | null
	) {
		event.preventDefault();
		const taskId = event.dataTransfer?.getData('text/plain') || uiStore.draggingTaskId;
		uiStore.setDraggingTask(null);
		hoveringHandleBlockId = null;
		if (!taskId) return;
		await plannerStore.moveTaskToDay(taskId, scheduledDate, startMinute);
	}

	function resolveSlotStartMinute(event: MouseEvent | DragEvent, hour: number): number {
		if (uiStore.compactBlocks) return hour * 60;
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const offsetY = event.clientY - rect.top;
		return offsetY >= rect.height / 2 ? hour * 60 + 30 : hour * 60;
	}

	function openSlotInput(dateKey: string, startMinute: number) {
		if (creatingSlot?.dateKey === dateKey && creatingSlot?.startMinute === startMinute) return;
		creatingSlot = { dateKey, startMinute };
		newBlockTitle = '';
	}

	async function commitSlotInput() {
		if (!creatingSlot) return;
		const title = newBlockTitle.trim();
		const target = creatingSlot;
		creatingSlot = null;
		newBlockTitle = '';
		if (!title) return;
		await plannerStore.createTimedBlock(target.dateKey, target.startMinute, title, 60, uiStore.addKind);
	}

	async function submitSlotInput(event: SubmitEvent) {
		event.preventDefault();
		await commitSlotInput();
	}

	function handleSlotKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		creatingSlot = null;
		newBlockTitle = '';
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

	function startResize(
		event: PointerEvent | MouseEvent,
		block: Task,
		edge: 'top' | 'bottom',
		hourHeightPx = HOUR_HEIGHT_PX
	) {
		if (event.button !== 0 || block.startMinute === null) return;
		event.preventDefault();
		event.stopPropagation();
		if (resizingBlockId === block.id && resizeEdge === edge) return;
		const isPointer = typeof PointerEvent !== 'undefined' && event instanceof PointerEvent;
		resizeStartedByPointer = isPointer;
		if (isPointer) {
			try {
				(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
			} catch {
				// Ignore if synthetic/unsupported pointer capture
			}
		}
		hoveringHandleBlockId = block.id;
		resizingBlockId = block.id;
		resizeEdge = edge;
		resizeHourHeight = hourHeightPx;
		resizeStartY = event.clientY;
		resizeInitialStart = block.startMinute;
		resizeInitialDuration =
			block.durationMinutes && block.durationMinutes > 0 ? block.durationMinutes : 60;
		resizePreviewStart = resizeInitialStart;
		resizePreviewDuration = resizeInitialDuration;
	}

	function handleResizeMove(event: PointerEvent | MouseEvent) {
		if (!resizingBlockId || !resizeEdge) return;
		const deltaPx = event.clientY - resizeStartY;
		const rawDeltaMin = (deltaPx / resizeHourHeight) * 60;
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
			const nextStart = Math.max(
				minStart,
				Math.min(endMinute - 15, resizeInitialStart + snappedDelta)
			);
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
		resizeStartedByPointer = false;
		resizePreviewStart = null;
		resizePreviewDuration = null;

		if (changed) {
			justResized = true;
			if (justResizedTimer) clearTimeout(justResizedTimer);
			justResizedTimer = setTimeout(() => {
				justResizedTimer = null;
				justResized = false;
			}, 150);
			await plannerStore.updateTask(id, {
				startMinute: nextStart,
				durationMinutes: nextDuration
			});
		}
	}

	let touchDragBlockId = $state<string | null>(null);
	let touchDragPreviewStart = $state<number | null>(null);
	let touchDragTimer: ReturnType<typeof setTimeout> | null = null;
	let touchDragPending = false;
	let touchDragStartX = 0;
	let touchDragStartY = 0;
	let touchDragInitialStart = 0;
	let touchDragDuration = 60;
	let touchDragHourHeight = HOUR_HEIGHT_PX;
	let touchDragDateKey = '';

	function preventTouchScroll(event: TouchEvent) {
		if (touchDragBlockId) {
			event.preventDefault();
		}
	}

	function removeTouchScrollLock() {
		if (typeof window !== 'undefined') {
			window.removeEventListener('touchmove', preventTouchScroll);
		}
	}

	function cancelPendingTouchDrag() {
		if (touchDragTimer) {
			clearTimeout(touchDragTimer);
			touchDragTimer = null;
		}
		touchDragPending = false;
	}

	function startTouchDrag(event: PointerEvent, block: Task, hourHeightPx: number) {
		if (event.pointerType === 'mouse' || block.startMinute === null || resizingBlockId) return;
		cancelPendingTouchDrag();
		touchDragPending = true;
		touchDragStartX = event.clientX;
		touchDragStartY = event.clientY;
		touchDragInitialStart = block.startMinute;
		touchDragDuration = block.durationMinutes && block.durationMinutes > 0 ? block.durationMinutes : 60;
		touchDragHourHeight = hourHeightPx;
		touchDragDateKey = block.scheduledDate ?? selectedMobileDay?.dateKey ?? '';
		const targetEl = event.currentTarget as HTMLElement | null;
		const pointerId = event.pointerId;
		const blockId = block.id;

		touchDragTimer = setTimeout(() => {
			touchDragTimer = null;
			if (!touchDragPending || resizingBlockId) return;
			touchDragPending = false;
			touchDragBlockId = blockId;
			touchDragPreviewStart = touchDragInitialStart;
			if (typeof window !== 'undefined') {
				window.addEventListener('touchmove', preventTouchScroll, { passive: false });
			}
			try {
				targetEl?.setPointerCapture?.(pointerId);
			} catch {
				// Ignore if unsupported
			}
			if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
				try {
					navigator.vibrate(10);
				} catch {
					// Ignore
				}
			}
		}, 260);
	}

	function handlePointerMove(event: PointerEvent | MouseEvent) {
		if (resizingBlockId) {
			handleResizeMove(event);
			return;
		}
		if (touchDragPending) {
			if (Math.hypot(event.clientX - touchDragStartX, event.clientY - touchDragStartY) > 8) {
				cancelPendingTouchDrag();
			}
			return;
		}
		if (!touchDragBlockId) return;
		if ('preventDefault' in event) event.preventDefault();

		if (typeof document !== 'undefined') {
			const untimedHit = document
				.elementsFromPoint(event.clientX, event.clientY)
				.find((el) => el instanceof HTMLElement && el.dataset.dropUntimedDay) as
				| HTMLElement
				| undefined;
			if (untimedHit?.dataset.dropUntimedDay) {
				uiStore.setTouchDropTarget({
					type: 'day',
					dateKey: untimedHit.dataset.dropUntimedDay,
					untimed: true
				});
				touchDragPreviewStart = touchDragInitialStart;
				return;
			}
			if (uiStore.touchDropTarget?.type === 'day' && uiStore.touchDropTarget.untimed) {
				uiStore.setTouchDropTarget(null);
			}
		}

		const deltaPx = event.clientY - touchDragStartY;
		const rawDeltaMin = (deltaPx / touchDragHourHeight) * 60;
		const snappedDelta = Math.round(rawDeltaMin / 15) * 15;
		const minStart = effectiveStartHour * 60;
		const maxStart = Math.max(minStart, 1440 - 15);
		touchDragPreviewStart = Math.max(
			minStart,
			Math.min(maxStart, touchDragInitialStart + snappedDelta)
		);
	}

	async function finishTouchDrag() {
		cancelPendingTouchDrag();
		removeTouchScrollLock();
		if (!touchDragBlockId) return;
		const id = touchDragBlockId;
		const nextStart = touchDragPreviewStart ?? touchDragInitialStart;
		const dateKey = touchDragDateKey;
		const changed = nextStart !== touchDragInitialStart;
		const dropTarget = uiStore.touchDropTarget;

		touchDragBlockId = null;
		touchDragPreviewStart = null;
		uiStore.setTouchDropTarget(null);

		if (dropTarget?.type === 'day' && dropTarget.untimed) {
			justResized = true;
			if (justResizedTimer) clearTimeout(justResizedTimer);
			justResizedTimer = setTimeout(() => {
				justResizedTimer = null;
				justResized = false;
			}, 180);
			await plannerStore.moveTaskToDay(id, dropTarget.dateKey, null);
			return;
		}

		if (changed && dateKey) {
			justResized = true;
			if (justResizedTimer) clearTimeout(justResizedTimer);
			justResizedTimer = setTimeout(() => {
				justResizedTimer = null;
				justResized = false;
			}, 180);
			await plannerStore.moveTaskToDay(id, dateKey, nextStart, touchDragDuration);
		}
	}

	function handleOpenLinked(event: MouseEvent, block: Task) {
		event.stopPropagation();
		if (block.linkedListId) {
			uiStore.openTaskDetail(block.id);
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
				uiStore.openTaskDetail(block.id);
			}
		}
	}

	function handleBlockClick(block: Task) {
		if (resizingBlockId === block.id || touchDragBlockId === block.id || justResized) return;
		uiStore.openTaskDetail(block.id);
	}

	const mobileSwipe = createHorizontalSwipeHandler({
		isBlocked: () =>
			Boolean(resizingBlockId || touchDragBlockId || creatingSlot || uiStore.touchDropTarget),
		onSwipe: (direction) => {
			void stepMobileDay(direction);
		}
	});

	function selectMobileDay(dateKey: string) {
		const days = plannerStore.weekDays;
		const currentIdx = selectedMobileDay
			? days.findIndex((d) => d.dateKey === selectedMobileDay.dateKey)
			: -1;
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
		if (days.length === 0 || !selectedMobileDay) return;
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
</script>

<svelte:window
	onpointermove={(e) => {
		if (resizingBlockId || touchDragPending || touchDragBlockId) {
			handlePointerMove(e);
		}
	}}
	onmousemove={(e) => {
		if (resizingBlockId && !resizeStartedByPointer) {
			handlePointerMove(e);
		}
	}}
	onpointerup={() => {
		if (resizingBlockId || touchDragPending || touchDragBlockId) {
			void finishResize();
			void finishTouchDrag();
		}
	}}
	onmouseup={() => {
		if (resizingBlockId && !resizeStartedByPointer) {
			void finishResize();
		}
	}}
	onpointercancel={(e) => {
		if (e.pointerType !== 'mouse' && (resizingBlockId || touchDragPending || touchDragBlockId)) {
			void finishResize();
			void finishTouchDrag();
		}
	}}
	onblur={() => {
		if (resizingBlockId || touchDragPending || touchDragBlockId) {
			void finishResize();
			void finishTouchDrag();
		}
	}}
/>

{#if uiStore.isMobile && !isPrintMode}
	{#if selectedMobileDay}
		{@const mDay = selectedMobileDay}
		{@const mData = dayBlockDataByDate.get(mDay.dateKey)}
		{@const mCompletableCount = mData?.completableCount ?? 0}
		{@const mCompleted = mData?.completedCount ?? 0}
		{@const mUntimed = mData?.untimed ?? []}
		{@const mTimed = mData?.timed ?? []}
		{@const mLayouts = mData?.layouts ?? computeBlockLayouts([])}
		<div class="flex flex-1 min-h-0 flex-col">
		<div
			style="grid-template-columns: repeat({dayCount}, minmax(0, 1fr));"
			class="grid gap-1 border-b border-border/60 bg-background px-3 py-1.5 text-center"
		>
			{#each plannerStore.weekDays as day (day.dateKey)}
				{@const isSelected = day.dateKey === mDay.dateKey}
				{@const dayData = dayBlockDataByDate.get(day.dateKey)}
				{@const hasTasks = (dayData?.untimed.length ?? 0) + (dayData?.timed.length ?? 0) > 0}
				<button
					type="button"
					onclick={() => selectMobileDay(day.dateKey)}
					class={cn(
						'group flex touch-manipulation flex-col items-center justify-center gap-0.5 rounded-lg py-0.5 transition-colors cursor-pointer',
						isSelected || day.isToday ? 'text-foreground' : 'text-muted-foreground'
					)}
				>
					<span class={cn('text-[10px] uppercase leading-tight', (isSelected || day.isToday) && 'font-semibold')}>
						{day.weekdayLabel.slice(0, 1)}
					</span>
					<span
						class={cn(
							'relative flex size-7 items-center justify-center rounded-full font-mono text-xs leading-none tabular-nums transition-all duration-150 group-active:scale-95',
							isSelected
								? 'bg-primary font-semibold text-primary-foreground'
								: day.isToday
									? 'font-semibold text-primary group-hover:bg-muted/60 group-active:bg-accent'
									: 'group-hover:bg-muted/60 group-active:bg-accent'
						)}
					>
						{day.dayNumber}
						{#if !isSelected && hasTasks}
							<span class="absolute bottom-0.5 size-1 rounded-full bg-primary"></span>
						{/if}
					</span>
				</button>
			{/each}
		</div>

		<div
			role="region"
			aria-label={`${mDay.weekdayLabel} ${mDay.dayNumber}`}
			ontouchstart={mobileSwipe.onTouchStart}
			ontouchmove={mobileSwipe.onTouchMove}
			ontouchend={mobileSwipe.onTouchEnd}
			ontouchcancel={mobileSwipe.reset}
			onscroll={() => cancelPendingTouchDrag()}
			class={cn('hover-scrollbar flex-1 min-h-0 overflow-x-hidden overflow-y-auto touch-pan-y px-4 pb-14', isPaper ? 'pt-5' : 'pt-3')}
		>
			{#key mDay.dateKey}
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
						!isPrintMode && mDay.isToday ? 'border-foreground' : 'border-(--paper-line)'
					)}
				>
					<DayHeaderTitle day={mDay} useHeading={true} />
					{#if !uiStore.hideCompleted}
						<span data-print-task-count class="font-mono text-xs text-muted-foreground tabular-nums">
							{mCompleted}/{mCompletableCount}
						</span>
					{:else if mCompleted > 0}
						{@const isPeeking = Boolean(showCompletedByDay[mDay.dateKey])}
						<button
							type="button"
							data-print-hide
							title={t(isPeeking ? 'hideCompleted' : 'showCompleted')}
							onclick={() => (showCompletedByDay[mDay.dateKey] = !isPeeking)}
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
						uiStore.touchDropTarget.dateKey === mDay.dateKey}
					<div
						data-print-task
						data-drop-untimed-day={mDay.dateKey}
						class={cn(
							'flex items-start gap-2 border-b border-(--paper-line) py-2 transition-colors',
							isUntimedDropActive && 'rounded-md bg-primary/10 ring-1 ring-inset ring-primary/35'
						)}
					>
						<span class="w-12 shrink-0 pt-1 text-right text-[11px] text-muted-foreground">
							{isPaper ? t('allDayShort') : t('untimed')}
						</span>
						<div class="min-w-0 flex-1 space-y-1">
							{#if mUntimed.length > 0}
								{#each mUntimed as task (task.id)}
									<TaskItem
										{task}
										subtasks={plannerStore.getSubtasksFromCache(task.id)}
										compact={true}
									/>
								{/each}
							{:else}
								<div class="min-h-6 rounded border border-dashed border-border/60"></div>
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
							{@const isCreatingHere =
								creatingSlot?.dateKey === mDay.dateKey &&
								Math.floor(creatingSlot.startMinute / 60) === hour}
							{@const creatingIsBottomHalf = isCreatingHere && creatingSlot!.startMinute % 60 === 30}
							{@const activeSlotTarget =
								dragOverSlot ??
								(uiStore.touchDropTarget?.type === 'slot' ? uiStore.touchDropTarget : null)}
							{@const isDragOverHere =
								activeSlotTarget?.dateKey === mDay.dateKey &&
								Math.floor(activeSlotTarget.startMinute / 60) === hour}
							{@const dragOverIsBottomHalf =
								isDragOverHere && activeSlotTarget!.startMinute % 60 === 30}
							<div
								role="button"
								tabindex="-1"
								aria-label={`${mDay.dateKey} ${hour}:00`}
								data-drop-slot-date={mDay.dateKey}
								data-drop-slot-hour={hour}
								style="height: {mobileHourHeight}px;"
								onclick={(e) => openSlotInput(mDay.dateKey, resolveSlotStartMinute(e, hour))}
								onkeydown={(e) => {
									if (!isCreatingHere && (e.key === 'Enter' || e.key === ' ')) {
										e.preventDefault();
										openSlotInput(mDay.dateKey, hour * 60);
									}
								}}
								class={cn(
									'relative border-b border-(--paper-line) transition-colors',
									!isCreatingHere && 'hover:bg-muted/35',
									isDragOverHere && uiStore.compactBlocks && 'bg-primary/15'
								)}
							>
								{#if isDragOverHere && !uiStore.compactBlocks}
									<div
										aria-hidden="true"
										class={cn(
											'pointer-events-none absolute inset-x-0 h-1/2 bg-primary/15 transition-[top]',
											dragOverIsBottomHalf ? 'top-1/2' : 'top-0'
										)}
									></div>
								{/if}
								{#if isCreatingHere}
									<form
										onsubmit={(e) => void submitSlotInput(e)}
										class={cn(
											uiStore.compactBlocks
												? 'px-1 py-0.5'
												: cn(
														'absolute inset-x-0 z-30 px-1 py-0.5',
														creatingIsBottomHalf ? 'top-1/2' : 'top-0'
													)
										)}
									>
										<div
											class={cn(
												'flex items-center gap-1.5 rounded bg-background px-1.5 text-muted-foreground',
												uiStore.compactBlocks ? 'h-6' : 'h-5'
											)}
										>
											<AddKindToggle />
											<input
												type="text"
												bind:value={newBlockTitle}
												placeholder={t(uiStore.addKind === 'event' ? 'addEventPlaceholder' : 'addTaskPlaceholder')}
												use:focusOnMount
												onblur={() => void commitSlotInput()}
												onkeydown={handleSlotKeydown}
												class="h-full w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/75"
											/>
										</div>
									</form>
								{/if}
							</div>
						{/each}

						{#if mDay.isToday && showNowLine}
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
								dayIsToday={mDay.isToday}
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
								onHandleEnter={(id) => (hoveringHandleBlockId = id)}
								onHandleLeave={(id) => {
									if (hoveringHandleBlockId === id) hoveringHandleBlockId = null;
								}}
								onStartResize={startResize}
								onTouchDragStart={startTouchDrag}
								onDragStart={handleBlockDragStart}
								onClick={handleBlockClick}
								onOpenLinked={handleOpenLinked}
							/>
						{/each}
					</div>
				</div>
			</div>
			{/key}
		</div>
	</div>
	{/if}
{:else}
<div
	class={cn(
		'hover-scrollbar flex flex-1 min-h-0 flex-col overflow-auto print:overflow-hidden',
		!isPaper && 'rounded-xl border border-border/80 bg-card shadow-xs'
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
							onclick={() => (showCompletedByDay[day.dateKey] = !isPeeking)}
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
				{@const untimed = dayBlockDataByDate.get(day.dateKey)?.untimed ?? []}
				<div
					role="region"
					aria-label={`${t('untimed')} ${day.weekdayLabel} ${day.dayNumber}`}
					data-drop-untimed-day={day.dateKey}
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
						{@const isCreatingHere =
							creatingSlot?.dateKey === day.dateKey &&
							Math.floor(creatingSlot.startMinute / 60) === hour}
						{@const creatingIsBottomHalf = isCreatingHere && creatingSlot!.startMinute % 60 === 30}
						{@const activeSlotTarget =
							dragOverSlot ??
							(uiStore.touchDropTarget?.type === 'slot' ? uiStore.touchDropTarget : null)}
						{@const isDragOverHere =
							activeSlotTarget?.dateKey === day.dateKey &&
							Math.floor(activeSlotTarget.startMinute / 60) === hour}
						{@const dragOverIsBottomHalf =
							isDragOverHere && activeSlotTarget!.startMinute % 60 === 30}
						<div
							role="button"
							tabindex="-1"
							aria-label={`${day.dateKey} ${hour}:00`}
							data-drop-slot-date={day.dateKey}
							data-drop-slot-hour={hour}
							style="height: {desktopHourHeight}px;"
							onclick={(e) => openSlotInput(day.dateKey, resolveSlotStartMinute(e, hour))}
							onkeydown={(e) => {
								if (!isCreatingHere && (e.key === 'Enter' || e.key === ' ')) {
									e.preventDefault();
									openSlotInput(day.dateKey, hour * 60);
								}
							}}
							ondragenter={(e) => {
								if (!uiStore.draggingTaskId) return;
								e.preventDefault();
								if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
								const startMin = resolveSlotStartMinute(e, hour);
								if (dragOverSlot?.dateKey !== day.dateKey || dragOverSlot?.startMinute !== startMin) {
									dragOverSlot = { dateKey: day.dateKey, startMinute: startMin };
								}
							}}
							ondragover={(e) => {
								if (!uiStore.draggingTaskId) return;
								e.preventDefault();
								if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
								const startMin = resolveSlotStartMinute(e, hour);
								if (dragOverSlot?.dateKey !== day.dateKey || dragOverSlot?.startMinute !== startMin) {
									dragOverSlot = { dateKey: day.dateKey, startMinute: startMin };
								}
							}}
							ondragleave={() => {
								if (isDragOverHere) dragOverSlot = null;
							}}
							ondrop={(e) => {
								const startMin = resolveSlotStartMinute(e, hour);
								dragOverSlot = null;
								void handleTaskDrop(e, day.dateKey, startMin);
							}}
							class={cn(
								'relative transition-colors',
								!isCreatingHere && 'hover:bg-muted/35',
								isDragOverHere && uiStore.compactBlocks && 'bg-primary/15'
							)}
						>
							{#if isDragOverHere && !uiStore.compactBlocks}
								<div
									aria-hidden="true"
									class={cn(
										'pointer-events-none absolute inset-x-0 h-1/2 bg-primary/15 transition-[top]',
										dragOverIsBottomHalf ? 'top-1/2' : 'top-0'
									)}
								></div>
							{/if}
							{#if isCreatingHere}
								<form
									onsubmit={(e) => void submitSlotInput(e)}
									class={cn(
										uiStore.compactBlocks
											? 'px-1 py-0.5'
											: cn(
													'absolute inset-x-0 z-30 px-1 py-0.5',
													creatingIsBottomHalf ? 'top-1/2' : 'top-0'
												)
									)}
								>
									<div
										class={cn(
											'flex items-center gap-1.5 rounded bg-background px-1.5 text-muted-foreground',
											uiStore.compactBlocks ? 'h-6' : 'h-5'
										)}
									>
										<AddKindToggle />
										<input
											type="text"
											bind:value={newBlockTitle}
											placeholder={t(uiStore.addKind === 'event' ? 'addEventPlaceholder' : 'addTaskPlaceholder')}
											use:focusOnMount
											onblur={() => void commitSlotInput()}
											onkeydown={handleSlotKeydown}
											class="h-full w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/75"
										/>
									</div>
								</form>
							{/if}
						</div>
					{/each}

					{#if day.isToday && showNowLine}
						<div
							data-print-hide
							style="top: {nowLineTopPx}px;"
							class="pointer-events-none absolute inset-x-0 z-10 flex items-center"
						>
							<span class="-ml-1 size-2 rounded-full bg-primary"></span>
							<span class="h-[1.5px] flex-1 bg-primary/80"></span>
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
							onHandleEnter={(id) => (hoveringHandleBlockId = id)}
							onHandleLeave={(id) => {
								if (hoveringHandleBlockId === id) hoveringHandleBlockId = null;
							}}
							onStartResize={startResize}
							onDragStart={handleBlockDragStart}
							onClick={handleBlockClick}
							onOpenLinked={handleOpenLinked}
						/>
					{/each}
				</div>
			{/each}
		</div>
	</div>
</div>
{/if}

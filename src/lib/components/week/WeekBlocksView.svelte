<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import type { Task } from '$lib/domain/types';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import WeekBlocksDesktopGrid from './WeekBlocksDesktopGrid.svelte';
	import WeekBlocksMobileDay from './WeekBlocksMobileDay.svelte';
	import {
		buildDayBlockDataByDate,
		computeEffectiveEndHour,
		computeEffectiveStartHour
	} from './week-blocks-helpers';

	const HOUR_HEIGHT_PX = 48;
	const MOBILE_HOUR_HEIGHT_PX = 48;
	const COMPACT_HOUR_HEIGHT_PX = 28;
	const MOBILE_COMPACT_HOUR_HEIGHT_PX = 36;
	const tzOffsetHours = -Math.round(new Date().getTimezoneOffset() / 60);
	const gmtLabel = `GMT${tzOffsetHours >= 0 ? `+${tzOffsetHours}` : tzOffsetHours}`;

	let dragOverUntimedDay = $state<string | null>(null);
	let dragOverSlot = $state<{ dateKey: string; startMinute: number } | null>(null);
	let creatingSlot = $state<{ dateKey: string; startMinute: number } | null>(null);
	let newBlockTitle = $state('');
	let showCompletedByDay = $state<Record<string, boolean>>({});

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
		uiStore.compactBlocks ? MOBILE_COMPACT_HOUR_HEIGHT_PX : MOBILE_HOUR_HEIGHT_PX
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

	const dayBlockDataByDate = $derived(
		buildDayBlockDataByDate(
			plannerStore.weekDays,
			(dateKey) => plannerStore.getRootTasksForDay(dateKey),
			uiStore.hideCompleted,
			showCompletedByDay
		)
	);

	const maxUntimedRows = $derived.by(() => {
		let max = 1;
		for (const data of dayBlockDataByDate.values()) {
			if (data.untimed.length > max) max = data.untimed.length;
		}
		return max;
	});
	const effectiveStartHour = $derived(
		computeEffectiveStartHour(
			plannerStore.weekTasks,
			uiStore.blockStartHour,
			uiStore.hideCompleted,
			showCompletedByDay
		)
	);
	const effectiveEndHour = $derived(
		computeEffectiveEndHour(
			plannerStore.weekTasks,
			uiStore.blockEndHour,
			effectiveStartHour,
			uiStore.hideCompleted,
			showCompletedByDay
		)
	);
	const hours = $derived(
		Array.from(
			{ length: effectiveEndHour - effectiveStartHour + 1 },
			(_, i) => effectiveStartHour + i
		)
	);
	const showNowLine = $derived(
		nowMinutes >= effectiveStartHour * 60 && nowMinutes <= (effectiveEndHour + 1) * 60
	);
	const nowLineTopPx = $derived(((nowMinutes - effectiveStartHour * 60) / 60) * desktopHourHeight);
	const nowLineMobileTopPx = $derived(
		((nowMinutes - effectiveStartHour * 60) / 60) * mobileHourHeight
	);
	const activeSlotTarget = $derived(
		dragOverSlot ?? (uiStore.touchDropTarget?.type === 'slot' ? uiStore.touchDropTarget : null)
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
		await plannerStore.createTimedBlock(
			target.dateKey,
			target.startMinute,
			title,
			60,
			uiStore.addKind
		);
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
		if (!resizingBlockId || !resizeEdge || resizeCommitting) return;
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

	let resizeCommitting = false;

	async function finishResize() {
		if (!resizingBlockId || resizeCommitting) return;
		const id = resizingBlockId;
		const nextStart = resizePreviewStart ?? resizeInitialStart;
		const nextDuration = resizePreviewDuration ?? resizeInitialDuration;
		const changed = nextStart !== resizeInitialStart || nextDuration !== resizeInitialDuration;

		if (changed) {
			resizeCommitting = true;
			justResized = true;
			if (justResizedTimer) clearTimeout(justResizedTimer);
			justResizedTimer = setTimeout(() => {
				justResizedTimer = null;
				justResized = false;
			}, 150);
			try {
				await plannerStore.updateTask(id, {
					startMinute: nextStart,
					durationMinutes: nextDuration
				});
			} finally {
				resizeCommitting = false;
				resizingBlockId = null;
				resizeEdge = null;
				resizeStartedByPointer = false;
				resizePreviewStart = null;
				resizePreviewDuration = null;
			}
			return;
		}

		resizingBlockId = null;
		resizeEdge = null;
		resizeStartedByPointer = false;
		resizePreviewStart = null;
		resizePreviewDuration = null;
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
	let touchDragCommitting = false;

	function preventTouchScroll(event: TouchEvent) {
		if (touchDragBlockId) event.preventDefault();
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
		touchDragDuration =
			block.durationMinutes && block.durationMinutes > 0 ? block.durationMinutes : 60;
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
		if (!touchDragBlockId || touchDragCommitting) return;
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
		if (!touchDragBlockId || touchDragCommitting) return;
		const id = touchDragBlockId;
		const nextStart = touchDragPreviewStart ?? touchDragInitialStart;
		const dateKey = touchDragDateKey;
		const changed = nextStart !== touchDragInitialStart;
		const dropTarget = uiStore.touchDropTarget;

		uiStore.setTouchDropTarget(null);

		if (dropTarget?.type === 'day' && dropTarget.untimed) {
			touchDragCommitting = true;
			justResized = true;
			if (justResizedTimer) clearTimeout(justResizedTimer);
			justResizedTimer = setTimeout(() => {
				justResizedTimer = null;
				justResized = false;
			}, 180);
			try {
				await plannerStore.moveTaskToDay(id, dropTarget.dateKey, null);
			} finally {
				touchDragCommitting = false;
				touchDragBlockId = null;
				touchDragPreviewStart = null;
			}
			return;
		}

		if (changed && dateKey) {
			touchDragCommitting = true;
			justResized = true;
			if (justResizedTimer) clearTimeout(justResizedTimer);
			justResizedTimer = setTimeout(() => {
				justResizedTimer = null;
				justResized = false;
			}, 180);
			try {
				await plannerStore.moveTaskToDay(id, dateKey, nextStart, touchDragDuration);
			} finally {
				touchDragCommitting = false;
				touchDragBlockId = null;
				touchDragPreviewStart = null;
			}
			return;
		}

		touchDragBlockId = null;
		touchDragPreviewStart = null;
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
</script>

<svelte:window
	onpointermove={(e) => {
		if (resizingBlockId || touchDragPending || touchDragBlockId) handlePointerMove(e);
	}}
	onmousemove={(e) => {
		if (resizingBlockId && !resizeStartedByPointer) handlePointerMove(e);
	}}
	onpointerup={() => {
		if (resizingBlockId || touchDragPending || touchDragBlockId) {
			void finishResize();
			void finishTouchDrag();
		}
	}}
	onmouseup={() => {
		if (resizingBlockId && !resizeStartedByPointer) void finishResize();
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
		<WeekBlocksMobileDay
			{selectedMobileDay}
			{dayBlockDataByDate}
			{hours}
			{mobileHourHeight}
			{effectiveStartHour}
			{nowMinutes}
			{showNowLine}
			{nowLineMobileTopPx}
			{isPaper}
			{isPrintMode}
			{showCompletedByDay}
			{creatingSlot}
			{activeSlotTarget}
			{newBlockTitle}
			{resizingBlockId}
			{resizePreviewStart}
			{resizePreviewDuration}
			{touchDragBlockId}
			{touchDragPreviewStart}
			{hoveringHandleBlockId}
			onToggleShowCompleted={(dateKey) =>
				(showCompletedByDay[dateKey] = !showCompletedByDay[dateKey])}
			onCancelPendingTouchDrag={cancelPendingTouchDrag}
			onOpenSlotInput={openSlotInput}
			onCommitSlotInput={() => void commitSlotInput()}
			onSubmitSlotInput={(e) => void submitSlotInput(e)}
			onSlotKeydown={handleSlotKeydown}
			onNewBlockTitleChange={(val) => (newBlockTitle = val)}
			onHandleEnter={(id) => (hoveringHandleBlockId = id)}
			onHandleLeave={(id) => {
				if (hoveringHandleBlockId === id) hoveringHandleBlockId = null;
			}}
			onStartResize={startResize}
			onTouchDragStart={startTouchDrag}
			onDragStart={handleBlockDragStart}
			onBlockClick={handleBlockClick}
			onOpenLinked={handleOpenLinked}
		/>
	{/if}
{:else}
	<WeekBlocksDesktopGrid
		{dayCount}
		{timeGutterWidth}
		{gmtLabel}
		{dayBlockDataByDate}
		{maxUntimedRows}
		{hours}
		{desktopHourHeight}
		{effectiveStartHour}
		{nowMinutes}
		{showNowLine}
		{nowLineTopPx}
		{isPaper}
		{isPrintMode}
		{showCompletedByDay}
		{dragOverUntimedDay}
		{dragOverSlot}
		{creatingSlot}
		{activeSlotTarget}
		{newBlockTitle}
		{resizingBlockId}
		{resizePreviewStart}
		{resizePreviewDuration}
		{hoveringHandleBlockId}
		onToggleShowCompleted={(dateKey) =>
			(showCompletedByDay[dateKey] = !showCompletedByDay[dateKey])}
		onDragOverUntimedDayChange={(dateKey) => (dragOverUntimedDay = dateKey)}
		onDragOverSlotChange={(slot) => (dragOverSlot = slot)}
		onTaskDrop={(e, scheduledDate, startMinute) =>
			void handleTaskDrop(e, scheduledDate, startMinute)}
		onOpenSlotInput={openSlotInput}
		onCommitSlotInput={() => void commitSlotInput()}
		onSubmitSlotInput={(e) => void submitSlotInput(e)}
		onSlotKeydown={handleSlotKeydown}
		onNewBlockTitleChange={(val) => (newBlockTitle = val)}
		onHandleEnter={(id) => (hoveringHandleBlockId = id)}
		onHandleLeave={(id) => {
			if (hoveringHandleBlockId === id) hoveringHandleBlockId = null;
		}}
		onStartResize={startResize}
		onDragStart={handleBlockDragStart}
		onBlockClick={handleBlockClick}
		onOpenLinked={handleOpenLinked}
	/>
{/if}

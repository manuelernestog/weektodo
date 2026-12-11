import { plannerStore } from '$lib/stores/planner.svelte';
import { uiStore } from '$lib/stores/ui.svelte';

export interface TaskTouchDragCallbacks {
	getTaskId: () => string;
	getTaskTitle: () => string;
	isRoot: () => boolean;
	isEditing: () => boolean;
	setIsTouchDragging: (val: boolean) => void;
	getIsTouchDragging: () => boolean;
	setJustTouchDragged: (val: boolean) => void;
}

export function createTaskTouchDrag(cb: TaskTouchDragCallbacks) {
	let justTouchDraggedTimer: ReturnType<typeof setTimeout> | null = null;
	let touchDragTimer: ReturnType<typeof setTimeout> | null = null;
	let touchDragPending = false;
	let touchDragStartX = 0;
	let touchDragStartY = 0;
	let touchGhostOffsetX = 0;
	let touchGhostEl: HTMLElement | null = null;

	function preventTouchScroll(e: TouchEvent) {
		if (cb.getIsTouchDragging()) e.preventDefault();
	}

	function clear() {
		if (touchDragTimer) {
			clearTimeout(touchDragTimer);
			touchDragTimer = null;
		}
		if (justTouchDraggedTimer) {
			clearTimeout(justTouchDraggedTimer);
			justTouchDraggedTimer = null;
		}
		cb.setJustTouchDragged(false);
		touchDragPending = false;
		if (typeof window !== 'undefined') {
			window.removeEventListener('touchmove', preventTouchScroll);
		}
		if (touchGhostEl) {
			touchGhostEl.remove();
			touchGhostEl = null;
		}
	}

	function createTouchGhost(sourceEl: HTMLElement, clientX: number, clientY: number) {
		const rect = sourceEl.getBoundingClientRect();
		touchGhostOffsetX = Math.max(16, Math.min(rect.width - 16, clientX - rect.left));
		const ghost = document.createElement('div');
		ghost.textContent = cb.getTaskTitle();
		ghost.style.position = 'fixed';
		ghost.style.left = `${clientX - touchGhostOffsetX}px`;
		ghost.style.top = `${clientY - 16}px`;
		ghost.style.width = `${rect.width}px`;
		ghost.style.zIndex = '9999';
		ghost.style.pointerEvents = 'none';
		ghost.className =
			'truncate rounded-md border border-primary/50 bg-card px-2.5 py-1.5 text-xs font-medium text-foreground shadow-lg opacity-95';
		document.body.appendChild(ghost);
		touchGhostEl = ghost;
	}

	function onPointerDown(event: PointerEvent) {
		if (event.pointerType === 'mouse' || !cb.isRoot() || cb.isEditing()) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest("button[role='checkbox'], input, textarea, [data-task-mobile-menu]")) {
			return;
		}

		clear();
		touchDragPending = true;
		touchDragStartX = event.clientX;
		touchDragStartY = event.clientY;
		const sourceEl = event.currentTarget as HTMLElement | null;
		const pointerId = event.pointerId;
		const taskId = cb.getTaskId();

		touchDragTimer = setTimeout(() => {
			touchDragTimer = null;
			if (!touchDragPending || !sourceEl) return;
			touchDragPending = false;
			cb.setIsTouchDragging(true);
			uiStore.setDraggingTask(taskId, { x: event.clientX, y: event.clientY });
			uiStore.setTouchDropTarget(null);
			if (typeof window !== 'undefined') {
				window.addEventListener('touchmove', preventTouchScroll, { passive: false });
			}
			createTouchGhost(sourceEl, touchDragStartX, touchDragStartY);
			try {
				sourceEl.setPointerCapture?.(pointerId);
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

	function onPointerMove(event: PointerEvent) {
		if (touchDragPending) {
			if (Math.hypot(event.clientX - touchDragStartX, event.clientY - touchDragStartY) > 8) {
				clear();
			}
			return;
		}
		if (!cb.getIsTouchDragging()) return;
		event.preventDefault();
		if (touchGhostEl) {
			touchGhostEl.style.left = `${event.clientX - touchGhostOffsetX}px`;
			touchGhostEl.style.top = `${event.clientY - 16}px`;
		}

		const taskId = cb.getTaskId();
		const elements = document.elementsFromPoint(event.clientX, event.clientY);
		const taskHit = elements.find(
			(el) => el instanceof HTMLElement && el.dataset.taskItemId && el.dataset.taskItemId !== taskId
		) as HTMLElement | undefined;

		if (taskHit) {
			const targetId = taskHit.dataset.taskItemId!;
			const rect = taskHit.getBoundingClientRect();
			const ratioY = (event.clientY - rect.top) / Math.max(1, rect.height);
			const allowNest = taskHit.dataset.taskCanNest === '1';
			const pos: 'before' | 'inside' | 'after' = allowNest
				? ratioY < 0.34
					? 'before'
					: ratioY > 0.66
						? 'after'
						: 'inside'
				: ratioY < 0.5
					? 'before'
					: 'after';
			uiStore.setTouchDropTarget({ type: 'task', taskId: targetId, position: pos });
			return;
		}

		const listHit = elements.find((el) => el instanceof HTMLElement && el.dataset.dropListId) as
			| HTMLElement
			| undefined;
		if (listHit?.dataset.dropListId) {
			uiStore.setTouchDropTarget({ type: 'list', listId: listHit.dataset.dropListId });
			return;
		}

		const untimedHit = elements.find(
			(el) => el instanceof HTMLElement && el.dataset.dropUntimedDay
		) as HTMLElement | undefined;
		if (untimedHit?.dataset.dropUntimedDay) {
			uiStore.setTouchDropTarget({
				type: 'day',
				dateKey: untimedHit.dataset.dropUntimedDay,
				untimed: true
			});
			return;
		}

		const slotHit = elements.find(
			(el) =>
				el instanceof HTMLElement && el.dataset.dropSlotDate && el.dataset.dropSlotHour !== undefined
		) as HTMLElement | undefined;
		if (slotHit?.dataset.dropSlotDate && slotHit.dataset.dropSlotHour !== undefined) {
			const hour = Number(slotHit.dataset.dropSlotHour);
			if (Number.isFinite(hour)) {
				const rect = slotHit.getBoundingClientRect();
				const useHalfHour =
					!uiStore.compactBlocks && rect.height > 0 && event.clientY - rect.top >= rect.height / 2;
				uiStore.setTouchDropTarget({
					type: 'slot',
					dateKey: slotHit.dataset.dropSlotDate,
					startMinute: hour * 60 + (useHalfHour ? 30 : 0)
				});
				return;
			}
		}

		const dayHit = elements.find((el) => el instanceof HTMLElement && el.dataset.dropDayKey) as
			| HTMLElement
			| undefined;
		if (dayHit?.dataset.dropDayKey) {
			uiStore.setTouchDropTarget({ type: 'day', dateKey: dayHit.dataset.dropDayKey });
			return;
		}

		uiStore.setTouchDropTarget(null);
	}

	async function finish() {
		const wasDragging = cb.getIsTouchDragging();
		const dropTarget = uiStore.touchDropTarget;
		const taskId = cb.getTaskId();
		clear();
		cb.setIsTouchDragging(false);
		if (!wasDragging) return;

		uiStore.setDraggingTask(null);
		uiStore.setTouchDropTarget(null);
		cb.setJustTouchDragged(true);
		if (justTouchDraggedTimer) clearTimeout(justTouchDraggedTimer);
		justTouchDraggedTimer = setTimeout(() => {
			justTouchDraggedTimer = null;
			cb.setJustTouchDragged(false);
		}, 180);
		if (!dropTarget) return;

		if (dropTarget.type === 'task' && dropTarget.taskId !== taskId) {
			if (dropTarget.position === 'inside') {
				await plannerStore.moveTaskToSubtask(taskId, dropTarget.taskId);
			} else {
				await plannerStore.moveTaskRelativeTo(taskId, dropTarget.taskId, dropTarget.position);
			}
		} else if (dropTarget.type === 'list') {
			await plannerStore.moveTaskToList(taskId, dropTarget.listId);
		} else if (dropTarget.type === 'day') {
			await plannerStore.moveTaskToDay(
				taskId,
				dropTarget.dateKey,
				dropTarget.untimed ? null : undefined
			);
		} else if (dropTarget.type === 'slot') {
			await plannerStore.moveTaskToDay(taskId, dropTarget.dateKey, dropTarget.startMinute);
		}
	}

	function isPending(): boolean {
		return touchDragPending;
	}

	return { clear, onPointerDown, onPointerMove, finish, isPending };
}

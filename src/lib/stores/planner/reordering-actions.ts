import { commands } from '$lib/commands';
import { isVirtualTaskId, parseVirtualTaskId } from '$lib/domain/recurrence';
import type { Task } from '$lib/domain/types';
import { t } from '$lib/i18n';
import { toastStore } from '../toast.svelte';
import { uiStore } from '../ui.svelte';
import { parseVirtualSubtaskId } from './helpers';
import type { PlannerActionContext } from './types';

export function createReorderingActions(ctx: PlannerActionContext) {
	const repositionTaskOnToggle = async (realId: string, completed: boolean): Promise<void> => {
		const toggled = await ctx.resolveTask(realId);
		if (!toggled) return;

		const siblings =
			toggled.parentId !== null
				? ctx.getSubtasksFromCache(toggled.parentId)
				: toggled.listId
					? ctx.getRootTasksForLinkedList(toggled.listId)
					: toggled.scheduledDate
						? ctx.getRootTasksForDay(toggled.scheduledDate)
						: [];
		const others = siblings.filter((t) => t.id !== realId);
		if (others.length === 0) return;

		if (completed) {
			const maxSort = others.reduce((max, t) => Math.max(max, t.sortOrder), 0);
			if (toggled.sortOrder <= maxSort) {
				await commands.updateTask(realId, { sortOrder: maxSort + 1000 });
			}
			return;
		}

		const pendingOthers = others.filter((t) => !t.completed);
		const completedOthers = others.filter((t) => t.completed);
		if (completedOthers.length === 0) return;

		const prev = pendingOthers[pendingOthers.length - 1] ?? null;
		const next = completedOthers[0] ?? null;
		if (!next) return;

		if (!prev) {
			const nextSortOrder = isVirtualTaskId(next.id) ? 1000 : next.sortOrder - 1000;
			if (toggled.sortOrder >= next.sortOrder) {
				await commands.updateTask(realId, { sortOrder: nextSortOrder });
			}
			return;
		}

		if (toggled.sortOrder > prev.sortOrder && toggled.sortOrder < next.sortOrder) return;

		if (next.sortOrder - prev.sortOrder > 0.0001 && !isVirtualTaskId(next.id)) {
			await commands.updateTask(realId, {
				sortOrder: (prev.sortOrder + next.sortOrder) / 2
			});
			return;
		}

		const reordered = [...pendingOthers, toggled, ...completedOthers].filter(
			(t) => !isVirtualTaskId(t.id)
		);
		await Promise.all(
			reordered.map((t, idx) => commands.updateTask(t.id, { sortOrder: (idx + 1) * 1000 }))
		);
	};

	const moveTaskToSubtask = async (taskId: string, parentId: string): Promise<Task> => {
		return ctx.runAction(async () => {
			const cached = await ctx.resolveTask(taskId);
			const virtualParsed = parseVirtualTaskId(taskId);
			const ruleId = virtualParsed?.ruleId ?? cached?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ?? cached?.occurrenceDate ?? cached?.scheduledDate ?? null;

			const materializedTask = await ctx.ensureMaterialized(taskId);
			const materializedParent = await ctx.ensureMaterialized(parentId);
			const realId = materializedTask ? materializedTask.id : taskId;
			const realParentId = materializedParent ? materializedParent.id : parentId;
			const moved = await commands.moveTask(realId, { type: 'subtask', parentId: realParentId });
			if (ruleId && occurrenceDate) {
				await commands.materializeRecurrenceOccurrence(ruleId, occurrenceDate, { isSkipped: true });
			}
			await ctx.refreshAllTaskViews();
			return moved;
		});
	};

	const moveTaskRelativeTo = async (
		draggedTaskId: string,
		anchorTaskId: string,
		position: 'before' | 'after'
	): Promise<void> => {
		if (draggedTaskId === anchorTaskId) return;
		await ctx.runAction(async () => {
			const anchor = ctx.getTaskByIdFromCache(anchorTaskId);
			if (!anchor || anchor.parentId !== null) return;

			const siblings = anchor.listId
				? ctx.getRootTasksForLinkedList(anchor.listId)
				: anchor.scheduledDate
					? ctx.getRootTasksForDay(anchor.scheduledDate)
					: [];
			if (siblings.length === 0) return;

			const others = siblings.filter((t) => t.id !== draggedTaskId);
			const anchorIdx = others.findIndex((t) => t.id === anchor.id);
			if (anchorIdx === -1) return;

			const insertIdx = position === 'before' ? anchorIdx : anchorIdx + 1;
			const prev = insertIdx > 0 ? others[insertIdx - 1] : null;
			const next = insertIdx < others.length ? others[insertIdx] : null;

			let nextSortOrder: number;
			let needsNormalize = false;
			if (!prev && !next) {
				nextSortOrder = 1000;
			} else if (!prev && next) {
				nextSortOrder = isVirtualTaskId(next.id) ? 1000 : next.sortOrder - 1000;
			} else if (prev && !next) {
				nextSortOrder = prev.sortOrder + 1000;
			} else if (prev && next) {
				if (next.sortOrder - prev.sortOrder > 0.0001) {
					nextSortOrder = (prev.sortOrder + next.sortOrder) / 2;
				} else {
					nextSortOrder = (insertIdx + 1) * 1000;
					needsNormalize = true;
				}
			} else {
				nextSortOrder = 1000;
			}

			const cachedDragged = await ctx.resolveTask(draggedTaskId);
			const virtualParsed = parseVirtualTaskId(draggedTaskId);
			const ruleId = virtualParsed?.ruleId ?? cachedDragged?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ??
				cachedDragged?.occurrenceDate ??
				cachedDragged?.scheduledDate ??
				null;

			const materialized = await ctx.ensureMaterialized(draggedTaskId);
			const realId = materialized ? materialized.id : draggedTaskId;
			const dragged = materialized ?? cachedDragged;

			const sameContainer =
				dragged !== null &&
				dragged.parentId === null &&
				((anchor.listId !== null && dragged.listId === anchor.listId) ||
					(anchor.scheduledDate !== null && dragged.scheduledDate === anchor.scheduledDate));

			const shouldClearTime =
				uiStore.weekViewMode === 'blocks' &&
				anchor.scheduledDate !== null &&
				anchor.startMinute === null;

			if (sameContainer && !isVirtualTaskId(draggedTaskId)) {
				await commands.updateTask(realId, {
					sortOrder: nextSortOrder,
					...(shouldClearTime && dragged.startMinute !== null
						? { startMinute: null, durationMinutes: null }
						: {})
				});
			} else if (anchor.listId) {
				await commands.moveTask(realId, {
					type: 'list',
					listId: anchor.listId,
					sortOrder: nextSortOrder
				});
				if (ruleId && occurrenceDate) {
					await commands.materializeRecurrenceOccurrence(ruleId, occurrenceDate, {
						isSkipped: true
					});
				}
			} else if (anchor.scheduledDate) {
				await commands.moveTask(realId, {
					type: 'day',
					scheduledDate: anchor.scheduledDate,
					sortOrder: nextSortOrder,
					...(shouldClearTime ? { startMinute: null, durationMinutes: null } : {})
				});
			} else {
				return;
			}

			if (needsNormalize) {
				const orderedRealIds = [
					...others.slice(0, insertIdx).filter((t) => !isVirtualTaskId(t.id)).map((t) => t.id),
					realId,
					...others.slice(insertIdx).filter((t) => !isVirtualTaskId(t.id)).map((t) => t.id)
				];
				await Promise.all(
					orderedRealIds.map((id, idx) =>
						commands.updateTask(id, { sortOrder: (idx + 1) * 1000 })
					)
				);
			}

			await ctx.refreshAllTaskViews();
		});
	};

	const promoteSubtask = async (subtaskId: string): Promise<void> => {
		await ctx.runAction(async () => {
			const virtualSub = parseVirtualSubtaskId(subtaskId);
			let realSub: Task | null = null;
			if (virtualSub) {
				realSub = await ctx.resolveVirtualSubtask(virtualSub);
			} else {
				realSub = await ctx.resolveTask(subtaskId);
			}
			if (!realSub || !realSub.parentId) return;

			const parentId = realSub.parentId;
			const parent = await ctx.resolveTask(parentId);
			if (!parent) return;

			if (parent.listId) {
				await commands.moveTask(realSub.id, { type: 'list', listId: parent.listId });
			} else if (parent.scheduledDate) {
				await commands.moveTask(realSub.id, {
					type: 'day',
					scheduledDate: parent.scheduledDate,
					startMinute: null,
					durationMinutes: null
				});
			} else {
				return;
			}

			await ctx.refreshAllTaskViews();
			await moveTaskRelativeTo(realSub.id, parent.id, 'after');

			const promotedId = realSub.id;
			toastStore.show(t('convertedToTask'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await moveTaskToSubtask(promotedId, parentId);
				}
			});
		});
	};

	const reorderSubtask = async (
		parentId: string,
		draggedSubId: string,
		targetSubId: string,
		position: 'before' | 'after'
	): Promise<void> => {
		if (draggedSubId === targetSubId) return;
		await ctx.runAction(async () => {
			const materializedParent = await ctx.ensureMaterialized(parentId);
			const realParentId = materializedParent ? materializedParent.id : parentId;
			if (materializedParent && realParentId !== parentId) {
				await ctx.refreshWeek();
			}

			const virtualDragged = parseVirtualSubtaskId(draggedSubId);
			const virtualTarget = parseVirtualSubtaskId(targetSubId);
			const realDragged = virtualDragged
				? await ctx.resolveVirtualSubtask(virtualDragged)
				: ctx.getTaskByIdFromCache(draggedSubId);
			const realTarget = virtualTarget
				? await ctx.resolveVirtualSubtask(virtualTarget)
				: ctx.getTaskByIdFromCache(targetSubId);
			if (!realDragged || !realTarget) return;

			const siblings = ctx.getSubtasksFromCache(realParentId);
			const others = siblings.filter((s) => s.id !== realDragged.id);
			const targetIdx = others.findIndex((s) => s.id === realTarget.id);
			if (targetIdx === -1) return;

			const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
			const reordered = [
				...others.slice(0, insertIdx),
				realDragged,
				...others.slice(insertIdx)
			];
			await Promise.all(
				reordered.map((sub, idx) => commands.updateTask(sub.id, { sortOrder: (idx + 1) * 1000 }))
			);
			await ctx.refreshAllTaskViews();
		});
	};

	return {
		repositionTaskOnToggle,
		moveTaskToSubtask,
		moveTaskRelativeTo,
		promoteSubtask,
		reorderSubtask
	};
}

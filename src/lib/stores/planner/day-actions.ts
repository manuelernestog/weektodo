import { commands } from '$lib/commands';
import { isVirtualTaskId, parseVirtualTaskId } from '$lib/domain/recurrence';
import { t } from '$lib/i18n';
import { toastStore } from '../toast.svelte';
import { uiStore } from '../ui.svelte';
import { parseVirtualSubtaskId } from './helpers';
import type { PlannerActionContext } from './types';

export function createDayActions(ctx: PlannerActionContext) {
	return {
		async movePendingDayTasks(fromDateKey: string, toDateKey: string): Promise<void> {
			if (fromDateKey === toDateKey) return;
			await ctx.runAction(async () => {
				const pendingTasks = ctx
					.getRootTasksForDay(fromDateKey)
					.filter((task) => task.kind !== 'event' && !task.completed);
				if (pendingTasks.length === 0) return;

				const movedSnapshots: Array<{
					id: string;
					startMinute: number | null;
					durationMinutes: number | null;
				}> = [];

				for (const task of pendingTasks) {
					const materialized = await ctx.ensureMaterialized(task.id);
					const realId = materialized ? materialized.id : task.id;
					await commands.moveTask(realId, {
						type: 'day',
						scheduledDate: toDateKey,
						startMinute: task.startMinute,
						durationMinutes: task.durationMinutes
					});
					movedSnapshots.push({
						id: realId,
						startMinute: task.startMinute,
						durationMinutes: task.durationMinutes
					});
				}

				await ctx.refreshAllTaskViews();
				toastStore.show(t('pendingTasksMoved'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						for (const item of movedSnapshots) {
							await commands.moveTask(item.id, {
								type: 'day',
								scheduledDate: fromDateKey,
								startMinute: item.startMinute,
								durationMinutes: item.durationMinutes
							});
						}
						await ctx.refreshAllTaskViews();
					}
				});
			});
		},

		async completeAllDayTasks(dateKey: string): Promise<void> {
			await ctx.runAction(async () => {
				const pendingTasks = ctx
					.getRootTasksForDay(dateKey)
					.filter((task) => task.kind !== 'event' && !task.completed);
				if (pendingTasks.length === 0) return;

				const completedIds: string[] = [];
				for (const task of pendingTasks) {
					const materialized = await ctx.ensureMaterialized(task.id, { completed: true });
					if (materialized) {
						completedIds.push(materialized.id);
					} else {
						await commands.toggleTask(task.id, true);
						completedIds.push(task.id);
					}
				}

				await ctx.refreshAllTaskViews();
				toastStore.show(t('allTasksCompleted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await Promise.all(completedIds.map((taskId) => commands.toggleTask(taskId, false)));
						await ctx.refreshAllTaskViews();
					}
				});
			});
		},

		async sortDayTasks(dateKey: string): Promise<void> {
			await ctx.runAction(async () => {
				const rootTasks = ctx.getRootTasksForDay(dateKey);
				if (rootTasks.length < 2) return;

				const sorted = [...rootTasks].sort((a, b) => {
					if (a.completed !== b.completed) return a.completed ? 1 : -1;
					const aHasTime = a.startMinute !== null;
					const bHasTime = b.startMinute !== null;
					if (aHasTime !== bHasTime) return aHasTime ? 1 : -1;
					if (a.startMinute !== null && b.startMinute !== null && a.startMinute !== b.startMinute) {
						return a.startMinute - b.startMinute;
					}
					return a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
				});

				const alreadySorted = sorted.every((task, idx) => task.id === rootTasks[idx].id);
				if (alreadySorted) return;

				const prevSnapshots: Array<{ id: string; sortOrder: number }> = [];
				const updates: Array<Promise<unknown>> = [];

				for (let idx = 0; idx < sorted.length; idx++) {
					const task = sorted[idx];
					const nextOrder = (idx + 1) * 1000;
					const materialized = await ctx.ensureMaterialized(task.id);
					const realId = materialized ? materialized.id : task.id;
					const prevSortOrder = materialized ? materialized.sortOrder : task.sortOrder;
					prevSnapshots.push({ id: realId, sortOrder: prevSortOrder });
					if (prevSortOrder !== nextOrder) {
						updates.push(commands.updateTask(realId, { sortOrder: nextOrder }));
					}
				}

				if (updates.length === 0) return;
				await Promise.all(updates);
				await ctx.refreshWeek();
				toastStore.show(t('daySorted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await Promise.all(
							prevSnapshots.map((item) => commands.updateTask(item.id, { sortOrder: item.sortOrder }))
						);
						await ctx.refreshWeek();
					}
				});
			});
		},

		async clearDay(dateKey: string): Promise<void> {
			await ctx.runAction(async () => {
				const rootTasks = ctx.getRootTasksForDay(dateKey);
				if (rootTasks.length === 0) return;

				const realIds: string[] = [];
				const skippedVirtual: Array<{ ruleId: string; occurrenceDate: string }> = [];

				for (const task of rootTasks) {
					if (isVirtualTaskId(task.id)) {
						const parsed = parseVirtualTaskId(task.id);
						if (parsed) skippedVirtual.push(parsed);
					} else {
						realIds.push(task.id);
					}
				}

				if (uiStore.selectedTaskId) {
					const selectedId = uiStore.selectedTaskId;
					const isSelectedRoot = rootTasks.some((task) => task.id === selectedId);
					const selected = ctx.getTaskByIdFromCache(selectedId);
					const isSelectedChild =
						selected?.parentId !== null &&
						selected?.parentId !== undefined &&
						realIds.includes(selected.parentId);
					const virtualSub = parseVirtualSubtaskId(selectedId);
					const isSelectedVirtualChild =
						virtualSub !== null &&
						virtualSub.occurrenceDate === dateKey &&
						rootTasks.some((task) => task.recurrenceId === virtualSub.ruleId);
					if (isSelectedRoot || isSelectedChild || isSelectedVirtualChild) {
						uiStore.closeTaskDetail();
					}
				}

				await Promise.all([
					...realIds.map((taskId) => commands.deleteTask(taskId)),
					...skippedVirtual.map((v) =>
						commands.materializeRecurrenceOccurrence(v.ruleId, v.occurrenceDate, {
							isSkipped: true
						})
					)
				]);
				await ctx.refreshAllTaskViews();

				if (realIds.length > 0) {
					toastStore.show(t('dayCleared'), {
						undoLabel: t('undo'),
						onUndo: async () => {
							await Promise.all(realIds.map((taskId) => commands.restoreTask(taskId)));
							await ctx.refreshAllTaskViews();
						}
					});
				} else {
					toastStore.show(t('dayCleared'));
				}
			});
		},

		async clearCompletedDay(dateKey: string): Promise<void> {
			await ctx.runAction(async () => {
				const completedTasks = ctx
					.getRootTasksForDay(dateKey)
					.filter(
						(task) => task.kind !== 'event' && task.completed && !isVirtualTaskId(task.id)
					);
				if (completedTasks.length === 0) return;

				const completedIds = completedTasks.map((task) => task.id);
				const completedSet = new Set(completedIds);
				const affectedIds = new Set(
					ctx
						.getWeekTasks()
						.filter(
							(task) =>
								completedSet.has(task.id) ||
								(task.parentId !== null && completedSet.has(task.parentId))
						)
						.map((task) => task.id)
				);
				if (uiStore.selectedTaskId && affectedIds.has(uiStore.selectedTaskId)) {
					uiStore.closeTaskDetail();
				}

				await Promise.all(completedIds.map((taskId) => commands.deleteTask(taskId)));
				await ctx.refreshAllTaskViews();
				toastStore.show(t('completedCleared'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await Promise.all(completedIds.map((taskId) => commands.restoreTask(taskId)));
						await ctx.refreshAllTaskViews();
					}
				});
			});
		}
	};
}

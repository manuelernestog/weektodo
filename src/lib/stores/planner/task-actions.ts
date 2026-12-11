import { commands } from '$lib/commands';
import { isVirtualTaskId, parseVirtualTaskId } from '$lib/domain/recurrence';
import type { Task, TaskKind } from '$lib/domain/types';
import { uiStore } from '../ui.svelte';
import { parseVirtualSubtaskId } from './helpers';
import type { PlannerActionContext } from './types';

export interface TaskActionDeps {
	repositionTaskOnToggle(realId: string, completed: boolean): Promise<void>;
	refreshOverdueCount(): Promise<void>;
}

export function createTaskActions(ctx: PlannerActionContext, deps: TaskActionDeps) {
	return {
		async createTaskInDay(
			scheduledDate: string,
			title: string,
			kind: TaskKind = 'task'
		): Promise<Task> {
			return ctx.runAction(async () => {
				const created = await commands.createTask({ title, scheduledDate, kind });
				await Promise.all([ctx.refreshWeek(), deps.refreshOverdueCount()]);
				return created;
			});
		},

		async createTimedBlock(
			scheduledDate: string,
			startMinute: number,
			title: string,
			durationMinutes = 60,
			kind: TaskKind = 'task'
		): Promise<Task> {
			return ctx.runAction(async () => {
				const created = await commands.createTask({
					title,
					scheduledDate,
					startMinute,
					durationMinutes,
					kind
				});
				await Promise.all([ctx.refreshWeek(), deps.refreshOverdueCount()]);
				return created;
			});
		},

		async createTaskInList(listId: string, title: string): Promise<Task> {
			return ctx.runAction(async () => {
				const created = await commands.createTask({ title, listId });
				await ctx.refreshLists(uiStore.activeSpaceId);
				return created;
			});
		},

		async createSubtask(parentId: string, title: string): Promise<Task> {
			return ctx.runAction(async () => {
				const materialized = await ctx.ensureMaterialized(parentId);
				const realParentId = materialized ? materialized.id : parentId;
				const created = await commands.createTask({ title, parentId: realParentId });
				await ctx.refreshAllTaskViews();
				return created;
			});
		},

		async duplicateTask(id: string): Promise<Task | null> {
			const task = ctx.getTaskByIdFromCache(id);
			if (!task) return null;

			return ctx.runAction(async () => {
				if (task.parentId !== null) {
					const materializedParent = await ctx.ensureMaterialized(task.parentId);
					const realParentId = materializedParent ? materializedParent.id : task.parentId;
					const created = await commands.createTask({
						title: task.title,
						notes: task.notes,
						parentId: realParentId,
						color: task.color
					});
					await ctx.refreshAllTaskViews();
					return created;
				}

				const created = await commands.createTask({
					kind: task.kind,
					title: task.title,
					notes: task.notes,
					listId: task.listId,
					scheduledDate: task.scheduledDate,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes,
					color: task.color,
					reminderAt: task.reminderAt,
					linkedListId: task.linkedListId,
					linkedSpaceId: task.linkedSpaceId
				});

				if (task.kind !== 'event') {
					for (const sub of ctx.getSubtasksFromCache(task.id)) {
						await commands.createTask({
							title: sub.title,
							notes: sub.notes,
							parentId: created.id,
							color: sub.color
						});
					}
				}

				await ctx.refreshAllTaskViews();
				return created;
			});
		},

		async toggleTask(id: string, completed: boolean): Promise<void> {
			await ctx.runAction(async () => {
				const virtualSub = parseVirtualSubtaskId(id);
				if (virtualSub) {
					const targetSub = await ctx.resolveVirtualSubtask(virtualSub);
					if (targetSub) {
						await commands.toggleTask(targetSub.id, completed);
						if (uiStore.moveCompletedToBottom) {
							await deps.repositionTaskOnToggle(targetSub.id, completed);
						}
					}
					await ctx.refreshAllTaskViews();
					return;
				}

				const materialized = await ctx.ensureMaterialized(id, { completed });
				if (!materialized) {
					await commands.toggleTask(id, completed);
				}
				const realId = materialized ? materialized.id : id;
				if (uiStore.moveCompletedToBottom) {
					await deps.repositionTaskOnToggle(realId, completed);
				}
				await ctx.refreshAllTaskViews();
			});
		},

		async moveTaskToDay(
			taskId: string,
			scheduledDate: string,
			startMinute?: number | null,
			durationMinutes?: number | null
		): Promise<Task> {
			return ctx.runAction(async () => {
				const materialized = await ctx.ensureMaterialized(taskId);
				const realId = materialized ? materialized.id : taskId;
				const moved = await commands.moveTask(realId, {
					type: 'day',
					scheduledDate,
					startMinute,
					durationMinutes
				});
				if (uiStore.selectedTaskId === realId) {
					ctx.setOffscreenTask(moved, ctx.getSubtasksFromCache(realId));
				}
				await ctx.refreshAllTaskViews();
				return moved;
			});
		},

		async moveTaskToList(taskId: string, listId: string): Promise<Task> {
			return ctx.runAction(async () => {
				const cached = await ctx.resolveTask(taskId);
				const virtualParsed = parseVirtualTaskId(taskId);
				const ruleId = virtualParsed?.ruleId ?? cached?.recurrenceId ?? null;
				const occurrenceDate =
					virtualParsed?.occurrenceDate ?? cached?.occurrenceDate ?? cached?.scheduledDate ?? null;

				const materialized = await ctx.ensureMaterialized(taskId);
				const realId = materialized ? materialized.id : taskId;
				const moved = await commands.moveTask(realId, { type: 'list', listId });
				if (ruleId && occurrenceDate) {
					await commands.materializeRecurrenceOccurrence(ruleId, occurrenceDate, {
						isSkipped: true
					});
				}
				if (uiStore.selectedTaskId === realId) {
					ctx.setOffscreenTask(moved, ctx.getSubtasksFromCache(realId));
				}
				await ctx.refreshAllTaskViews();
				return moved;
			});
		}
	};
}

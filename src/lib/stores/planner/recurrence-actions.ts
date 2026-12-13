import { commands } from '$lib/commands';
import type { UpdateTaskInput } from '$lib/db';
import { addDays, todayDateKey } from '$lib/domain/dates';
import { isVirtualTaskId, makeVirtualTaskId, parseVirtualTaskId } from '$lib/domain/recurrence';
import type { RecurrenceRule, Task } from '$lib/domain/types';
import { t } from '$lib/i18n';
import { toastStore } from '../toast.svelte';
import { uiStore } from '../ui.svelte';
import { parseVirtualSubtaskId } from './helpers';
import type { PlannerActionContext } from './types';

export function createRecurrenceActions(ctx: PlannerActionContext) {
	const updateTask = async (
		id: string,
		patch: UpdateTaskInput,
		scope: 'single' | 'future' | 'all' = 'single'
	): Promise<Task> => {
		return ctx.runAction(async () => {
			const virtualSub = parseVirtualSubtaskId(id);
			if (virtualSub) {
				const targetSub = await ctx.resolveVirtualSubtask(virtualSub);
				if (!targetSub) throw new Error('Subtarea virtual inválida.');
				const updatedSub = await commands.updateTask(targetSub.id, patch);
				await ctx.refreshAllTaskViews();
				return updatedSub;
			}

			const cached = await ctx.resolveTask(id);
			const virtualParsed = parseVirtualTaskId(id);
			const ruleId = virtualParsed?.ruleId ?? cached?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ?? cached?.occurrenceDate ?? cached?.scheduledDate ?? null;
			const rule = ruleId
				? (ctx.getRecurrenceRules().find((r) => r.id === ruleId) ??
					(await commands.listRecurrenceRules()).find((r) => r.id === ruleId) ??
					null)
				: null;

			const buildVirtualFallback = (targetId: string, sourceRule: RecurrenceRule): Task => ({
				id: targetId,
				kind: sourceRule.kind === 'event' ? 'event' : 'task',
				parentId: null,
				title: sourceRule.title,
				notes: sourceRule.notes,
				completed: false,
				completedAt: null,
				scheduledDate: occurrenceDate,
				startMinute: sourceRule.startMinute,
				durationMinutes: sourceRule.durationMinutes,
				color: sourceRule.color,
				reminderAt: null,
				listId: null,
				linkedListId: sourceRule.linkedListId,
				linkedSpaceId: sourceRule.linkedSpaceId,
				recurrenceId: sourceRule.id,
				occurrenceDate,
				isSkipped: false,
				sortOrder: 900_000,
				updatedAt: sourceRule.updatedAt,
				deletedAt: null
			});

			if (
				(scope === 'future' || scope === 'all') &&
				ruleId &&
				occurrenceDate &&
				rule &&
				(!cached || cached.parentId === null)
			) {
				const base = cached ?? {
					title: rule.title,
					notes: rule.notes,
					color: rule.color,
					startMinute: rule.startMinute,
					durationMinutes: rule.durationMinutes,
					linkedListId: rule.linkedListId,
					linkedSpaceId: rule.linkedSpaceId
				};
				const nextTitle = patch.title !== undefined ? patch.title : base.title;
				const nextNotes = patch.notes !== undefined ? patch.notes : base.notes;
				const nextColor = patch.color !== undefined ? patch.color : base.color;
				const nextStartMinute =
					patch.startMinute !== undefined ? patch.startMinute : base.startMinute;
				const nextDuration =
					patch.durationMinutes !== undefined
						? patch.durationMinutes
						: nextStartMinute !== null
							? (base.durationMinutes ?? 60)
							: base.durationMinutes;
				const nextLinkedListId =
					patch.linkedListId !== undefined ? patch.linkedListId : base.linkedListId;
				const nextLinkedSpaceId =
					patch.linkedSpaceId !== undefined ? patch.linkedSpaceId : base.linkedSpaceId;
				const nextReminderOffsetMinutes =
					patch.reminderAt !== undefined
						? patch.reminderAt === null
							? null
							: nextStartMinute !== null
								? Math.max(
										0,
										nextStartMinute -
											(new Date(patch.reminderAt).getHours() * 60 +
												new Date(patch.reminderAt).getMinutes())
									)
								: rule.reminderOffsetMinutes
						: rule.reminderOffsetMinutes;

				const effectiveRulePatch: UpdateTaskInput =
					patch.startMinute !== undefined &&
					patch.startMinute !== null &&
					patch.durationMinutes === undefined &&
					base.durationMinutes === null
						? { ...patch, durationMinutes: 60 }
						: patch;

				if (scope === 'all') {
					const updatedRule = await commands.updateRecurrenceRule(rule.id, {
						title: nextTitle,
						notes: nextNotes,
						color: nextColor,
						startMinute: nextStartMinute,
						durationMinutes: nextDuration,
						reminderOffsetMinutes: nextReminderOffsetMinutes,
						linkedListId: nextLinkedListId,
						linkedSpaceId: nextLinkedSpaceId
					});
					await commands.updateTasksForRule(rule.id, effectiveRulePatch);
					await ctx.refreshAllTaskViews();
					return (await ctx.resolveTask(id)) ?? cached ?? buildVirtualFallback(id, updatedRule);
				}

				const today = todayDateKey();
				const cutoffDate = occurrenceDate > today ? occurrenceDate : today;

				if (rule.startDate >= cutoffDate) {
					const updatedRule = await commands.updateRecurrenceRule(rule.id, {
						title: nextTitle,
						notes: nextNotes,
						color: nextColor,
						startMinute: nextStartMinute,
						durationMinutes: nextDuration,
						reminderOffsetMinutes: nextReminderOffsetMinutes,
						linkedListId: nextLinkedListId,
						linkedSpaceId: nextLinkedSpaceId
					});
					await commands.updateTasksForRule(rule.id, effectiveRulePatch);
					await ctx.refreshAllTaskViews();
					return (await ctx.resolveTask(id)) ?? cached ?? buildVirtualFallback(id, updatedRule);
				}

				// Split series from cutoffDate while preserving past days (< today)
				await commands.updateRecurrenceRule(rule.id, {
					endDate: addDays(cutoffDate, -1)
				});
				await commands.deleteTasksForRuleFromDate(rule.id, cutoffDate);
				const newRule = await commands.createRecurrenceRule({
					kind: rule.kind,
					title: nextTitle,
					notes: nextNotes,
					rrule: rule.rrule,
					startDate: cutoffDate,
					endDate: rule.endDate,
					startMinute: nextStartMinute,
					durationMinutes: nextDuration,
					color: nextColor,
					reminderOffsetMinutes: nextReminderOffsetMinutes,
					linkedListId: nextLinkedListId,
					linkedSpaceId: nextLinkedSpaceId,
					subtaskTemplates: rule.subtaskTemplates
				});
				const nextVirtualId = makeVirtualTaskId(newRule.id, occurrenceDate);
				if (occurrenceDate >= cutoffDate) {
					if (uiStore.selectedTaskId === id) {
						ctx.setOffscreenTask(buildVirtualFallback(nextVirtualId, newRule));
						ctx.setPendingSelectedIdSwap({ from: id, to: nextVirtualId });
					}
				}
				await ctx.refreshAllTaskViews();
				return (
					(occurrenceDate >= cutoffDate ? ctx.getTaskByIdFromCache(nextVirtualId) : null) ??
					cached ??
					(await ctx.resolveTask(id)) ??
					buildVirtualFallback(nextVirtualId, newRule)
				);
			}

			let updated: Task;
			if (isVirtualTaskId(id)) {
				const needsDefaultDuration =
					patch.startMinute !== undefined &&
					patch.startMinute !== null &&
					patch.durationMinutes === undefined &&
					(rule?.durationMinutes ?? null) === null;
				const materialized = await ctx.ensureMaterialized(id, {
					title: patch.title,
					notes: patch.notes,
					color: patch.color,
					startMinute: patch.startMinute,
					durationMinutes: needsDefaultDuration ? 60 : patch.durationMinutes,
					reminderAt: patch.reminderAt,
					linkedListId: patch.linkedListId,
					linkedSpaceId: patch.linkedSpaceId,
					isSkipped: patch.isSkipped
				});
				if (!materialized) throw new Error('Ocurrencia virtual inválida.');
				updated = materialized;
			} else {
				const needsDefaultDuration =
					patch.startMinute !== undefined &&
					patch.startMinute !== null &&
					patch.durationMinutes === undefined &&
					(cached?.durationMinutes ?? null) === null;
				const effectivePatch = needsDefaultDuration ? { ...patch, durationMinutes: 60 } : patch;
				updated = await commands.updateTask(id, effectivePatch);
			}
			await ctx.refreshAllTaskViews();
			return updated;
		});
	};

	const deleteRecurringOccurrence = async (
		taskId: string,
		scope: 'single' | 'future' | 'all'
	): Promise<void> => {
		await ctx.runAction(async () => {
			const existing = await ctx.resolveTask(taskId);
			const virtualParsed = parseVirtualTaskId(taskId);
			const ruleId = virtualParsed?.ruleId ?? existing?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ?? existing?.occurrenceDate ?? existing?.scheduledDate ?? null;

			if (uiStore.selectedTaskId === taskId) {
				uiStore.closeTaskDetail();
			}
			if (uiStore.pendingRecurringDeleteTaskId === taskId) {
				uiStore.clearRecurringDelete();
			}

			if (scope === 'single' || !ruleId || !occurrenceDate) {
				let realId = taskId;
				if (isVirtualTaskId(taskId)) {
					const materialized = await ctx.ensureMaterialized(taskId, { isSkipped: true });
					if (!materialized) return;
					realId = materialized.id;
				} else {
					await commands.updateTask(taskId, { isSkipped: true });
				}
				await ctx.refreshAllTaskViews();
				toastStore.show(t('occurrenceDeleted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.restoreTask(realId);
						await ctx.refreshAllTaskViews();
					}
				});
				return;
			}

			const rule =
				ctx.getRecurrenceRules().find((r) => r.id === ruleId) ??
				(await commands.listRecurrenceRules()).find((r) => r.id === ruleId) ??
				null;
			if (!rule) {
				if (!isVirtualTaskId(taskId)) {
					await commands.deleteTask(taskId);
				}
				await ctx.refreshAllTaskViews();
				return;
			}

			if (scope === 'all') {
				const previousEndDate = rule.endDate;
				const deletedIds = await commands.deleteTasksForRuleFromDate(rule.id, '0000-01-01');
				await commands.deleteRecurrenceRule(rule.id);
				await ctx.refreshAllTaskViews();
				toastStore.show(t('seriesDeleted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.restoreRecurrenceRule(rule.id, previousEndDate, deletedIds);
						await ctx.refreshAllTaskViews();
					}
				});
				return;
			}

			const cutoffDate = occurrenceDate;
			const previousEndDate = rule.endDate;
			const deletedIds = await commands.deleteTasksForRuleFromDate(rule.id, cutoffDate);
			if (rule.startDate >= cutoffDate) {
				await commands.deleteRecurrenceRule(rule.id);
			} else {
				await commands.updateRecurrenceRule(rule.id, {
					endDate: addDays(cutoffDate, -1)
				});
			}
			await ctx.refreshAllTaskViews();
			toastStore.show(t('seriesDeleted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.restoreRecurrenceRule(rule.id, previousEndDate, deletedIds);
					await ctx.refreshAllTaskViews();
				}
			});
		});
	};

	const deleteTask = async (id: string): Promise<void> => {
		await ctx.runAction(async () => {
			const virtualSub = parseVirtualSubtaskId(id);
			if (virtualSub) {
				const targetSub = await ctx.resolveVirtualSubtask(virtualSub);
				if (targetSub) {
					await commands.deleteTask(targetSub.id);
					await ctx.refreshAllTaskViews();
					toastStore.show(t('taskDeleted'), {
						undoLabel: t('undo'),
						onUndo: async () => {
							await commands.restoreTask(targetSub.id);
							await ctx.refreshAllTaskViews();
						}
					});
				}
				return;
			}

			const existing = await ctx.resolveTask(id);
			if (
				isVirtualTaskId(id) ||
				(existing && existing.parentId === null && existing.recurrenceId)
			) {
				await deleteRecurringOccurrence(id, 'single');
				return;
			}

			if (uiStore.selectedTaskId === id) {
				if (uiStore.canGoBackTaskDetail) {
					uiStore.goBackTaskDetail();
				} else {
					uiStore.closeTaskDetail();
				}
			}
			await commands.deleteTask(id);
			await ctx.refreshAllTaskViews();
			toastStore.show(t('taskDeleted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.restoreTask(id);
					await ctx.refreshAllTaskViews();
				}
			});
		});
	};

	const setTaskRecurrence = async (
		taskId: string,
		rrule: string | null,
		endDate: string | null = null
	): Promise<void> => {
		await ctx.runAction(async () => {
			if (isVirtualTaskId(taskId)) {
				const parsed = parseVirtualTaskId(taskId);
				if (!parsed) return;
				if (rrule === null) {
					if (uiStore.selectedTaskId === taskId) uiStore.closeTaskDetail();
					await commands.deleteRecurrenceRule(parsed.ruleId);
				} else {
					await commands.updateRecurrenceRule(parsed.ruleId, { rrule, endDate });
				}
				await ctx.refreshAllTaskViews();
				return;
			}

			const task = await ctx.resolveTask(taskId);
			if (!task || task.parentId !== null) return;

			if (rrule === null) {
				if (task.recurrenceId) {
					await commands.deleteRecurrenceRule(task.recurrenceId);
				}
				await ctx.refreshAllTaskViews();
				return;
			}

			if (task.recurrenceId) {
				await commands.updateRecurrenceRule(task.recurrenceId, {
					rrule,
					endDate,
					title: task.title,
					notes: task.notes,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes,
					color: task.color,
					linkedListId: task.linkedListId,
					linkedSpaceId: task.linkedSpaceId
				});
			} else {
				const startDate = task.scheduledDate ?? todayDateKey();
				let subs = ctx.getSubtasksFromCache(task.id).map((s) => s.title);
				if (subs.length === 0 && task.scheduledDate) {
					const dayTasks = await commands.listWeekTasks(task.scheduledDate, task.scheduledDate);
					subs = ctx.getSubtasksFor(task.id, dayTasks).map((s) => s.title);
				} else if (subs.length === 0 && task.listId) {
					const listTasks = await commands.listTasksForLists([task.listId]);
					subs = ctx.getSubtasksFor(task.id, listTasks).map((s) => s.title);
				}
				let reminderOffsetMinutes: number | null = null;
				if (task.startMinute !== null && task.reminderAt !== null) {
					const d = new Date(task.reminderAt);
					const remMin = d.getHours() * 60 + d.getMinutes();
					reminderOffsetMinutes = Math.max(0, task.startMinute - remMin);
				}
				const createdRule = await commands.createRecurrenceRule({
					kind: task.kind,
					title: task.title,
					notes: task.notes,
					rrule,
					startDate,
					endDate,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes,
					color: task.color,
					reminderOffsetMinutes,
					linkedListId: task.linkedListId,
					linkedSpaceId: task.linkedSpaceId,
					subtaskTemplates: subs
				});
				await commands.updateTask(task.id, {
					recurrenceId: createdRule.id,
					occurrenceDate: startDate
				});
			}
			await ctx.refreshAllTaskViews();
		});
	};

	const deleteRecurrenceSeries = async (ruleId: string): Promise<void> => {
		await ctx.runAction(async () => {
			if (uiStore.selectedTaskId && parseVirtualTaskId(uiStore.selectedTaskId)?.ruleId === ruleId) {
				uiStore.closeTaskDetail();
			}
			await commands.deleteRecurrenceRule(ruleId);
			await ctx.refreshAllTaskViews();
		});
	};

	return {
		updateTask,
		deleteTask,
		deleteRecurringOccurrence,
		setTaskRecurrence,
		deleteRecurrenceSeries
	};
}

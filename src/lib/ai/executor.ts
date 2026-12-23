import {
	findListIdByRef,
	findSpaceIdByRef,
	queryOverdueTasks,
	resolveReminderInput
} from '$lib/ai/context';
import type { AiProposedAction } from '$lib/ai/types';
import { commands } from '$lib/commands';
import { todayDateKey } from '$lib/domain/dates';
import { ensureNotificationPermission } from '$lib/domain/notifications';
import { parseVirtualTaskId } from '$lib/domain/recurrence';
import { t } from '$lib/i18n';
import { plannerStore } from '$lib/stores/planner.svelte';
import { uiStore } from '$lib/stores/ui.svelte';

export function resolveLinkedBlockIds(
	input: {
		linkedListId?: string | null;
		linkedListTitle?: string | null;
		linkedSpaceId?: string | null;
		linkedSpaceTitle?: string | null;
	},
	resolveListId: (rawListId?: string | null, rawListTitle?: string | null) => string | null,
	resolveSpaceId: (rawSpaceId?: string | null, rawSpaceTitle?: string | null) => string | null
): { linkedListId?: string | null; linkedSpaceId?: string | null } {
	if (input.linkedListId || input.linkedListTitle) {
		const id = resolveListId(input.linkedListId, input.linkedListTitle);
		if (!id) {
			throw new Error(
				t('aiErrorLinkedListNotFound').replace(
					'{name}',
					input.linkedListTitle ?? input.linkedListId ?? ''
				)
			);
		}
		return { linkedListId: id, linkedSpaceId: null };
	}
	if (input.linkedSpaceId || input.linkedSpaceTitle) {
		const id = resolveSpaceId(input.linkedSpaceId, input.linkedSpaceTitle);
		if (!id) {
			throw new Error(
				t('aiErrorLinkedSpaceNotFound').replace(
					'{name}',
					input.linkedSpaceTitle ?? input.linkedSpaceId ?? ''
				)
			);
		}
		return { linkedListId: null, linkedSpaceId: id };
	}
	const patch: { linkedListId?: string | null; linkedSpaceId?: string | null } = {};
	if (input.linkedListId === null || input.linkedListTitle === null) patch.linkedListId = null;
	if (input.linkedSpaceId === null || input.linkedSpaceTitle === null) patch.linkedSpaceId = null;
	return patch;
}

export async function executeAiProposedActions(
	actions: AiProposedAction[],
	selectedIndices: number[]
): Promise<{ executed: number; undoCallbacks: (() => Promise<void>)[] }> {
	const undoCallbacks: (() => Promise<void>)[] = [];
	const createdListsByTitle = new Map<string, string>();
	const createdSpacesByTitle = new Map<string, string>();
	let lastCreatedListId: string | null = null;
	let executed = 0;

	const resolveTargetListId = (rawListId?: string | null, rawListTitle?: string | null): string | null =>
		findListIdByRef(
			plannerStore.allLists,
			rawListId,
			rawListTitle,
			createdListsByTitle,
			lastCreatedListId
		);

	const resolveTargetSpaceId = (
		rawSpaceId?: string | null,
		rawSpaceTitle?: string | null
	): string | null =>
		findSpaceIdByRef(plannerStore.spaces, rawSpaceId, rawSpaceTitle, createdSpacesByTitle);

	const resolveTaskBeforeMutation = async (taskId: string) => {
		const cached = plannerStore.getTaskByIdFromCache(taskId);
		if (cached) return cached;
		if (taskId.startsWith('virtual:') || taskId.startsWith('virtualsub:')) return null;
		return commands.getTaskById(taskId);
	};

	try {
		for (const idx of selectedIndices) {
			const action = actions[idx];
			if (!action) continue;

			if (action.type === 'create_space') {
				const createdSpace = await plannerStore.createSpace(action.title);
				createdSpacesByTitle.set(createdSpace.title.trim().toLowerCase(), createdSpace.id);
				executed++;
				undoCallbacks.push(async () => {
					const affected = plannerStore.allLists
						.filter((l) => l.spaceId === createdSpace.id)
						.map((l) => l.id);
					await commands.deleteSpace(createdSpace.id);
					void affected;
				});
				continue;
			}

			if (action.type === 'create_list') {
				let targetSpaceId: string | null = uiStore.activeSpaceId;
				if (action.spaceId === null) {
					targetSpaceId = null;
				} else if (action.spaceId || action.spaceTitle) {
					const resolvedSpace = resolveTargetSpaceId(action.spaceId, action.spaceTitle);
					if (!resolvedSpace) {
						throw new Error(
							t('aiErrorTargetSpaceNotFound').replace(
								'{name}',
								action.spaceTitle ?? action.spaceId ?? ''
							)
						);
					}
					targetSpaceId = resolvedSpace;
				}
				const createdList = await plannerStore.createList(action.title, targetSpaceId);
				createdListsByTitle.set(createdList.title.trim().toLowerCase(), createdList.id);
				lastCreatedListId = createdList.id;
				executed++;
				undoCallbacks.push(async () => {
					await commands.deleteList(createdList.id);
				});
				continue;
			}

			if (action.type === 'update_list') {
				const targetListId = resolveTargetListId(action.listId, null) ?? action.listId;
				const prevList = plannerStore.allLists.find((l) => l.id === targetListId);
				if (!prevList) {
					throw new Error(t('aiErrorListNotFound').replace('{name}', action.listId));
				}
				const patch: { title?: string; spaceId?: string | null } = {};
				if (action.title) patch.title = action.title;
				if (action.spaceId === null || action.spaceTitle === null) {
					patch.spaceId = null;
				} else if (action.spaceId || action.spaceTitle) {
					const resolvedSpace = resolveTargetSpaceId(action.spaceId, action.spaceTitle);
					if (!resolvedSpace) {
						throw new Error(
							t('aiErrorTargetSpaceNotFound').replace(
								'{name}',
								action.spaceTitle ?? action.spaceId ?? ''
							)
						);
					}
					patch.spaceId = resolvedSpace;
				}
				await plannerStore.updateList(prevList.id, patch);
				executed++;
				undoCallbacks.push(async () => {
					await commands.updateList(prevList.id, {
						title: prevList.title,
						spaceId: prevList.spaceId
					});
				});
				continue;
			}

			if (action.type === 'delete_list') {
				const targetListId = resolveTargetListId(action.listId, null) ?? action.listId;
				await plannerStore.deleteList(targetListId);
				executed++;
				undoCallbacks.push(async () => {
					await commands.restoreList(targetListId);
				});
				continue;
			}

			if (action.type === 'create_task') {
				const kind = action.kind === 'event' ? ('event' as const) : ('task' as const);
				const hasListTarget = kind !== 'event' && Boolean(action.listId || action.listTitle);
				const resolvedListId = hasListTarget
					? resolveTargetListId(action.listId, action.listTitle)
					: null;
				if (hasListTarget && !resolvedListId) {
					throw new Error(
						t('aiErrorTargetListNotFound').replace(
							'{name}',
							action.listTitle ?? action.listId ?? ''
						)
					);
				}
				const linkedPatch = !resolvedListId
					? resolveLinkedBlockIds(action, resolveTargetListId, resolveTargetSpaceId)
					: {};
				const targetDate = !resolvedListId ? (action.scheduledDate ?? todayDateKey()) : null;
				const reminder = resolveReminderInput({
					reminderMinute: action.reminderMinute,
					reminderOffsetMinutes: action.reminderOffsetMinutes,
					scheduledDate: targetDate,
					startMinute: action.startMinute ?? null
				});
				if (reminder.reminderAt) {
					void ensureNotificationPermission();
				}

				if (action.rrule && !resolvedListId && targetDate) {
					const durationMinutes =
						action.durationMinutes ??
						(action.startMinute !== null && action.startMinute !== undefined ? 60 : null);
					const createdRule = await commands.createRecurrenceRule({
						kind,
						title: action.title,
						notes: action.notes ?? null,
						rrule: action.rrule,
						startDate: targetDate,
						endDate: action.recurrenceEndDate ?? null,
						startMinute: action.startMinute ?? null,
						durationMinutes,
						color: action.color ?? null,
						reminderOffsetMinutes: reminder.reminderOffsetMinutes ?? null,
						linkedListId: linkedPatch.linkedListId ?? null,
						linkedSpaceId: linkedPatch.linkedSpaceId ?? null,
						subtaskTemplates: kind === 'event' ? [] : (action.subtasks ?? [])
					});
					await plannerStore.refreshAllTaskViews();
					executed++;
					undoCallbacks.push(async () => {
						await commands.deleteRecurrenceRule(createdRule.id);
					});
					continue;
				}

				let createdId: string;
				if (resolvedListId) {
					const created = await plannerStore.createTaskInList(resolvedListId, action.title);
					createdId = created.id;
					if (action.notes || action.color || action.durationMinutes) {
						await plannerStore.updateTask(createdId, {
							notes: action.notes ?? null,
							color: action.color ?? null,
							durationMinutes: action.durationMinutes ?? null
						});
					}
				} else {
					const dateKey = targetDate ?? todayDateKey();
					if (action.startMinute !== null && action.startMinute !== undefined) {
						const created = await plannerStore.createTimedBlock(
							dateKey,
							action.startMinute,
							action.title,
							action.durationMinutes ?? 60,
							kind
						);
						createdId = created.id;
					} else {
						const created = await plannerStore.createTaskInDay(dateKey, action.title, kind);
						createdId = created.id;
						if (action.durationMinutes) {
							await plannerStore.updateTask(createdId, {
								durationMinutes: action.durationMinutes
							});
						}
					}
					if (
						action.notes ||
						action.color ||
						reminder.reminderAt !== undefined ||
						linkedPatch.linkedListId ||
						linkedPatch.linkedSpaceId
					) {
						await plannerStore.updateTask(createdId, {
							...(action.notes ? { notes: action.notes } : {}),
							...(action.color ? { color: action.color } : {}),
							...(reminder.reminderAt !== undefined ? { reminderAt: reminder.reminderAt } : {}),
							...(linkedPatch.linkedListId !== undefined
								? { linkedListId: linkedPatch.linkedListId }
								: {}),
							...(linkedPatch.linkedSpaceId !== undefined
								? { linkedSpaceId: linkedPatch.linkedSpaceId }
								: {})
						});
					}
				}
				if (kind !== 'event' && action.subtasks && action.subtasks.length > 0) {
					for (const subTitle of action.subtasks) {
						await plannerStore.createSubtask(createdId, subTitle);
					}
				}
				executed++;
				undoCallbacks.push(async () => {
					await commands.deleteTask(createdId);
				});
				continue;
			}

			if (action.type === 'update_task') {
				const prev = await resolveTaskBeforeMutation(action.taskId);
				const virtualParsed = parseVirtualTaskId(action.taskId);
				const virtualRule = virtualParsed
					? plannerStore.recurrenceRules.find((r) => r.id === virtualParsed.ruleId) ?? null
					: null;
				const effectiveDate = prev?.scheduledDate ?? virtualParsed?.occurrenceDate ?? null;
				const effectiveStartMinute =
					action.startMinute !== undefined
						? action.startMinute
						: (prev?.startMinute ?? virtualRule?.startMinute ?? null);
				const reminder = resolveReminderInput({
					reminderMinute: action.reminderMinute,
					reminderOffsetMinutes: action.reminderOffsetMinutes,
					scheduledDate: effectiveDate,
					startMinute: effectiveStartMinute
				});
				if (reminder.reminderAt) {
					void ensureNotificationPermission();
				}
				const linkedPatch = resolveLinkedBlockIds(
					action,
					resolveTargetListId,
					resolveTargetSpaceId
				);
				const updated = await plannerStore.updateTask(
					action.taskId,
					{
						title: action.title,
						notes: action.notes,
						startMinute: action.startMinute,
						durationMinutes: action.durationMinutes,
						color: action.color,
						...(reminder.reminderAt !== undefined ? { reminderAt: reminder.reminderAt } : {}),
						...linkedPatch
					},
					action.scope ?? 'single'
				);
				if (action.rrule !== undefined) {
					await plannerStore.setTaskRecurrence(
						updated.id,
						action.rrule,
						action.recurrenceEndDate ?? null
					);
				}
				executed++;
				if (prev) {
					undoCallbacks.push(async () => {
						await commands.updateTask(updated.id, {
							title: prev.title,
							notes: prev.notes,
							startMinute: prev.startMinute,
							durationMinutes: prev.durationMinutes,
							color: prev.color,
							reminderAt: prev.reminderAt,
							linkedListId: prev.linkedListId,
							linkedSpaceId: prev.linkedSpaceId
						});
					});
				}
				continue;
			}

			if (action.type === 'complete_task') {
				const prev = await resolveTaskBeforeMutation(action.taskId);
				await plannerStore.toggleTask(action.taskId, action.completed);
				executed++;
				if (prev) {
					undoCallbacks.push(async () => {
						await commands.toggleTask(prev.id, prev.completed);
					});
				}
				continue;
			}

			if (action.type === 'move_task') {
				const prev = await resolveTaskBeforeMutation(action.taskId);
				const hasListTarget = Boolean(action.listId || action.listTitle);
				if (hasListTarget) {
					const resolvedListId = resolveTargetListId(action.listId, action.listTitle);
					if (!resolvedListId) {
						throw new Error(
							t('aiErrorTargetListNotFound').replace(
								'{name}',
								action.listTitle ?? action.listId ?? ''
							)
						);
					}
					await plannerStore.moveTaskToList(action.taskId, resolvedListId);
				} else if (action.scheduledDate) {
					await plannerStore.moveTaskToDay(
						action.taskId,
						action.scheduledDate,
						action.startMinute,
						action.durationMinutes
					);
				}
				executed++;
				if (prev) {
					undoCallbacks.push(async () => {
						if (prev.scheduledDate) {
							await commands.moveTask(prev.id, {
								type: 'day',
								scheduledDate: prev.scheduledDate,
								startMinute: prev.startMinute,
								durationMinutes: prev.durationMinutes
							});
						} else if (prev.listId) {
							await commands.moveTask(prev.id, {
								type: 'list',
								listId: prev.listId
							});
						}
					});
				}
				continue;
			}

			if (action.type === 'delete_task') {
				const targetId = action.taskId;
				if (action.scope === 'future' || action.scope === 'all') {
					await plannerStore.deleteRecurringOccurrence(targetId, action.scope);
				} else {
					await plannerStore.deleteTask(targetId);
					if (!targetId.startsWith('virtual:') && !targetId.startsWith('virtualsub:')) {
						undoCallbacks.push(async () => {
							await commands.restoreTask(targetId);
						});
					}
				}
				executed++;
				continue;
			}

			if (action.type === 'create_subtask') {
				const created = await plannerStore.createSubtask(action.parentTaskId, action.title);
				executed++;
				undoCallbacks.push(async () => {
					await commands.deleteTask(created.id);
				});
				continue;
			}

			if (action.type === 'rollover_overdue') {
				const overdueBefore = await queryOverdueTasks(todayDateKey());
				await plannerStore.rolloverOverdue();
				executed++;
				if (overdueBefore.tasks.length > 0) {
					undoCallbacks.push(async () => {
						for (const prevTask of overdueBefore.tasks) {
							await commands.moveTask(prevTask.id, {
								type: 'day',
								scheduledDate: prevTask.scheduledDate,
								startMinute: prevTask.startMinute,
								durationMinutes: prevTask.durationMinutes
							});
						}
					});
				}
			}
		}

		return { executed, undoCallbacks };
	} catch (err) {
		if (undoCallbacks.length > 0) {
			for (let i = undoCallbacks.length - 1; i >= 0; i--) {
				try {
					await undoCallbacks[i]();
				} catch {
					// Ignore rollback error so original failure is surfaced
				}
			}
			await Promise.all([plannerStore.refreshSpaces(), plannerStore.refreshAllTaskViews()]).catch(
				() => {}
			);
		}
		throw err;
	}
}

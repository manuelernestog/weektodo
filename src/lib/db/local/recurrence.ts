import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import { computeReminderEpochMs } from '$lib/domain/notifications';
import type { RecurrenceRule, Task, TaskKind } from '$lib/domain/types';
import { normalizeTitle, validateTaskInvariants } from '$lib/domain/validation';
import type {
	CreateRecurrenceRuleInput,
	MaterializeRecurrenceOverrides,
	UpdateRecurrenceRuleInput,
	UpdateTaskInput
} from '../index';
import type { LocalContext } from './context';

export interface LocalRecurrenceTaskDeps {
	updateTask(id: string, patch: UpdateTaskInput): Promise<Task>;
	restoreTask(taskId: string): Promise<void>;
}

export function createLocalRecurrenceOps(ctx: LocalContext, taskDeps: LocalRecurrenceTaskDeps) {
	return {
		async listActiveRecurrenceRules(): Promise<RecurrenceRule[]> {
			return ctx.getState().recurrenceRules.filter((r) => r.deletedAt === null);
		},

		async createRecurrenceRule(input: CreateRecurrenceRuleInput): Promise<RecurrenceRule> {
			const state = ctx.getState();
			const startMinute = input.startMinute ?? null;
			const durationMinutes =
				startMinute !== null ? (input.durationMinutes ?? 60) : (input.durationMinutes ?? null);
			const linkedListId = input.linkedListId ?? null;
			const linkedSpaceId = input.linkedSpaceId ?? null;
			if (linkedListId && linkedSpaceId) {
				throw new Error('linkedListId y linkedSpaceId son mutuamente excluyentes.');
			}
			const now = nowUtcMs();
			const kind: TaskKind = input.kind === 'event' ? 'event' : 'task';
			const created: RecurrenceRule = {
				id: uuidv7(),
				kind,
				title: normalizeTitle(input.title, 'título de la regla recurrente'),
				notes: input.notes ?? null,
				rrule: input.rrule,
				startDate: input.startDate,
				endDate: input.endDate ?? null,
				startMinute,
				durationMinutes,
				color: input.color ?? null,
				reminderOffsetMinutes: input.reminderOffsetMinutes ?? null,
				linkedListId,
				linkedSpaceId,
				subtaskTemplates:
					kind === 'event' ? [] : (input.subtaskTemplates ?? []).map((s) => s.trim()).filter(Boolean),
				updatedAt: now,
				deletedAt: null
			};
			state.recurrenceRules.push(created);
			ctx.recordOp('recurrence_rule', created.id, 'upsert', created, now);
			ctx.persist();
			return created;
		},

		async updateRecurrenceRule(
			id: string,
			patch: UpdateRecurrenceRuleInput
		): Promise<RecurrenceRule> {
			const state = ctx.getState();
			const idx = state.recurrenceRules.findIndex((r) => r.id === id && r.deletedAt === null);
			if (idx === -1) throw new Error('Regla recurrente no encontrada.');
			const current = state.recurrenceRules[idx];
			const now = nowUtcMs();
			const startMinute = patch.startMinute !== undefined ? patch.startMinute : current.startMinute;
			const durationMinutes =
				patch.durationMinutes !== undefined
					? patch.durationMinutes
					: startMinute !== null
						? (current.durationMinutes ?? 60)
						: current.durationMinutes;
			const linkedListId =
				patch.linkedListId !== undefined ? patch.linkedListId : current.linkedListId;
			const linkedSpaceId =
				patch.linkedSpaceId !== undefined ? patch.linkedSpaceId : current.linkedSpaceId;
			if (linkedListId && linkedSpaceId) {
				throw new Error('linkedListId y linkedSpaceId son mutuamente excluyentes.');
			}
			const updated: RecurrenceRule = {
				...current,
				title:
					patch.title !== undefined
						? normalizeTitle(patch.title, 'título de la regla recurrente')
						: current.title,
				notes: patch.notes !== undefined ? patch.notes : current.notes,
				rrule: patch.rrule !== undefined ? patch.rrule : current.rrule,
				startDate: patch.startDate !== undefined ? patch.startDate : current.startDate,
				endDate: patch.endDate !== undefined ? patch.endDate : current.endDate,
				startMinute,
				durationMinutes,
				color: patch.color !== undefined ? patch.color : current.color,
				reminderOffsetMinutes:
					patch.reminderOffsetMinutes !== undefined
						? patch.reminderOffsetMinutes
						: current.reminderOffsetMinutes,
				linkedListId,
				linkedSpaceId,
				subtaskTemplates:
					current.kind === 'event'
						? []
						: patch.subtaskTemplates !== undefined
							? patch.subtaskTemplates.map((s) => s.trim()).filter(Boolean)
							: current.subtaskTemplates,
				updatedAt: now
			};
			state.recurrenceRules[idx] = updated;
			ctx.recordOp('recurrence_rule', id, 'upsert', updated, now);
			ctx.persist();
			return updated;
		},

		async deleteRecurrenceRule(id: string): Promise<void> {
			const state = ctx.getState();
			const now = nowUtcMs();
			for (const t of state.tasks) {
				if (t.deletedAt === null && t.recurrenceId === id) {
					t.recurrenceId = null;
					t.occurrenceDate = null;
					t.updatedAt = now;
					ctx.recordOp('task', t.id, 'upsert', { ...t }, now);
				}
			}
			const target = state.recurrenceRules.find((r) => r.id === id && r.deletedAt === null);
			if (target) {
				target.deletedAt = now;
				target.updatedAt = now;
			}
			ctx.recordOp('recurrence_rule', id, 'delete', { id, deletedAt: now }, now);
			ctx.persist();
		},

		async deleteTasksForRuleFromDate(ruleId: string, fromDate: string): Promise<string[]> {
			const state = ctx.getState();
			const now = nowUtcMs();
			const rootIds: string[] = [];
			for (const t of state.tasks) {
				if (
					t.deletedAt === null &&
					t.parentId === null &&
					t.recurrenceId === ruleId &&
					((t.occurrenceDate !== null && t.occurrenceDate >= fromDate) ||
						(t.scheduledDate !== null && t.scheduledDate >= fromDate))
				) {
					rootIds.push(t.id);
					t.deletedAt = now;
					t.updatedAt = now;
					ctx.recordOp('task', t.id, 'delete', { id: t.id, deletedAt: now }, now);
				}
			}
			if (rootIds.length > 0) {
				const idSet = new Set(rootIds);
				for (const sub of state.tasks) {
					if (sub.deletedAt === null && sub.parentId && idSet.has(sub.parentId)) {
						sub.deletedAt = now;
						sub.updatedAt = now;
						ctx.recordOp('task', sub.id, 'delete', { id: sub.id, deletedAt: now }, now);
					}
				}
				ctx.persist();
			}
			return rootIds;
		},

		async updateTasksForRule(ruleId: string, patch: UpdateTaskInput): Promise<void> {
			const targetIds = ctx
				.getState()
				.tasks.filter(
					(t) =>
						t.deletedAt === null &&
						t.parentId === null &&
						!t.isSkipped &&
						t.recurrenceId === ruleId
				)
				.map((t) => t.id);
			for (const id of targetIds) {
				await taskDeps.updateTask(id, patch);
			}
		},

		async restoreRecurrenceRule(
			ruleId: string,
			previousEndDate: string | null,
			taskIdsToRestore: string[]
		): Promise<void> {
			const state = ctx.getState();
			const now = nowUtcMs();
			const rule = state.recurrenceRules.find((r) => r.id === ruleId);
			if (!rule) return;
			rule.deletedAt = null;
			rule.endDate = previousEndDate;
			rule.updatedAt = now;
			for (const taskId of taskIdsToRestore) {
				await taskDeps.restoreTask(taskId);
			}
			ctx.recordOp('recurrence_rule', ruleId, 'upsert', { ...rule }, now);
			ctx.persist();
		},

		async materializeRecurrenceOccurrence(
			ruleId: string,
			occurrenceDate: string,
			overrides: MaterializeRecurrenceOverrides = {}
		): Promise<Task> {
			const state = ctx.getState();
			const existingIdx = state.tasks.findIndex(
				(t) =>
					t.deletedAt === null &&
					t.parentId === null &&
					t.recurrenceId === ruleId &&
					t.occurrenceDate === occurrenceDate
			);
			const now = nowUtcMs();

			if (existingIdx !== -1) {
				const existing = state.tasks[existingIdx];
				const isEvent = existing.kind === 'event';
				const completed = isEvent
					? false
					: overrides.completed !== undefined
						? overrides.completed
						: existing.completed;
				const next: Task = {
					...existing,
					title: overrides.title !== undefined ? normalizeTitle(overrides.title) : existing.title,
					notes: overrides.notes !== undefined ? overrides.notes : existing.notes,
					completed,
					completedAt: isEvent
						? null
						: overrides.completed !== undefined
							? completed
								? now
								: null
							: existing.completedAt,
					startMinute:
						overrides.startMinute !== undefined ? overrides.startMinute : existing.startMinute,
					durationMinutes:
						overrides.durationMinutes !== undefined
							? overrides.durationMinutes
							: existing.durationMinutes,
					color: overrides.color !== undefined ? overrides.color : existing.color,
					reminderAt:
						overrides.reminderAt !== undefined ? overrides.reminderAt : existing.reminderAt,
					linkedListId:
						overrides.linkedListId !== undefined ? overrides.linkedListId : existing.linkedListId,
					linkedSpaceId:
						overrides.linkedSpaceId !== undefined
							? overrides.linkedSpaceId
							: existing.linkedSpaceId,
					isSkipped: overrides.isSkipped !== undefined ? overrides.isSkipped : existing.isSkipped,
					updatedAt: now
				};
				validateTaskInvariants(next, null);
				state.tasks[existingIdx] = next;
				ctx.recordOp('task', next.id, 'upsert', next, now);
				ctx.persist();
				return next;
			}

			const rule = state.recurrenceRules.find((r) => r.id === ruleId && r.deletedAt === null);
			if (!rule) throw new Error('Regla recurrente no encontrada.');

			const startMinute =
				overrides.startMinute !== undefined ? overrides.startMinute : rule.startMinute;
			const durationMinutes =
				overrides.durationMinutes !== undefined
					? overrides.durationMinutes
					: startMinute !== null
						? (rule.durationMinutes ?? 60)
						: rule.durationMinutes;
			const reminderAt =
				overrides.reminderAt !== undefined
					? overrides.reminderAt
					: startMinute !== null && rule.reminderOffsetMinutes !== null
						? computeReminderEpochMs(occurrenceDate, startMinute - rule.reminderOffsetMinutes)
						: null;
			const instanceKind: TaskKind = rule.kind === 'event' ? 'event' : 'task';
			const completed = instanceKind === 'event' ? false : (overrides.completed ?? false);
			const instance: Task = {
				id: uuidv7(),
				kind: instanceKind,
				parentId: null,
				title: overrides.title !== undefined ? normalizeTitle(overrides.title) : rule.title,
				notes: overrides.notes !== undefined ? overrides.notes : rule.notes,
				completed,
				completedAt: completed ? now : null,
				scheduledDate: occurrenceDate,
				startMinute,
				durationMinutes,
				color: overrides.color !== undefined ? overrides.color : rule.color,
				reminderAt,
				listId: null,
				linkedListId:
					overrides.linkedListId !== undefined ? overrides.linkedListId : rule.linkedListId,
				linkedSpaceId:
					overrides.linkedSpaceId !== undefined ? overrides.linkedSpaceId : rule.linkedSpaceId,
				recurrenceId: ruleId,
				occurrenceDate,
				isSkipped: overrides.isSkipped ?? false,
				sortOrder: ctx.nextOrder(
					state.tasks.filter(
						(t) =>
							t.deletedAt === null &&
							t.parentId === null &&
							t.scheduledDate === occurrenceDate
					)
				),
				updatedAt: now,
				deletedAt: null
			};
			validateTaskInvariants(instance, null);
			state.tasks.push(instance);
			ctx.recordOp('task', instance.id, 'upsert', instance, now);

			if (!instance.isSkipped && instance.kind !== 'event' && rule.subtaskTemplates.length > 0) {
				rule.subtaskTemplates.forEach((rawSub, idx) => {
					const subTitle = normalizeTitle(rawSub);
					const subTask: Task = {
						id: uuidv7(),
						kind: 'task',
						parentId: instance.id,
						title: subTitle,
						notes: null,
						completed: false,
						completedAt: null,
						scheduledDate: null,
						startMinute: null,
						durationMinutes: null,
						color: null,
						reminderAt: null,
						listId: null,
						linkedListId: null,
						linkedSpaceId: null,
						recurrenceId: null,
						occurrenceDate: null,
						isSkipped: false,
						sortOrder: (idx + 1) * 1000,
						updatedAt: now,
						deletedAt: null
					};
					state.tasks.push(subTask);
					ctx.recordOp('task', subTask.id, 'upsert', subTask, now);
				});
			}

			ctx.persist();
			return instance;
		}
	};
}

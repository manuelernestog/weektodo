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
import {
	mapRecurrenceRule,
	mapTask,
	type RecurrenceRuleRow,
	type TaskRow
} from '../sqlite-mappers';
import type { SqliteContext } from './context';

export interface RecurrenceTaskDeps {
	updateTask(id: string, patch: UpdateTaskInput): Promise<Task>;
	restoreTask(taskId: string): Promise<void>;
}

export function createSqliteRecurrenceOps(ctx: SqliteContext, taskDeps: RecurrenceTaskDeps) {
	return {
		async listActiveRecurrenceRules(): Promise<RecurrenceRule[]> {
			const db = ctx.requireDb();
			const rows = await db.select<RecurrenceRuleRow[]>(
				'SELECT * FROM recurrence_rules WHERE deleted_at IS NULL ORDER BY start_date ASC, id ASC'
			);
			return rows.map(mapRecurrenceRule);
		},

		async createRecurrenceRule(input: CreateRecurrenceRuleInput): Promise<RecurrenceRule> {
			const db = ctx.requireDb();
			const id = uuidv7();
			const title = normalizeTitle(input.title, 'título de la regla recurrente');
			const startMinute = input.startMinute ?? null;
			const durationMinutes =
				startMinute !== null ? (input.durationMinutes ?? 60) : (input.durationMinutes ?? null);
			const linkedListId = input.linkedListId ?? null;
			const linkedSpaceId = input.linkedSpaceId ?? null;
			if (linkedListId && linkedSpaceId) {
				throw new Error('linkedListId y linkedSpaceId son mutuamente excluyentes.');
			}
			const kind: TaskKind = input.kind === 'event' ? 'event' : 'task';
			const subtaskTemplates =
				kind === 'event' ? [] : (input.subtaskTemplates ?? []).map((s) => s.trim()).filter(Boolean);
			const now = nowUtcMs();

			await db.execute(
				`INSERT INTO recurrence_rules (
					id, title, notes, rrule, start_date, end_date,
					start_minute, duration_minutes, color, reminder_offset_minutes,
					linked_list_id, linked_space_id, subtask_templates_json, updated_at, deleted_at, kind
				) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NULL, $15)`,
				[
					id,
					title,
					input.notes ?? null,
					input.rrule,
					input.startDate,
					input.endDate ?? null,
					startMinute,
					durationMinutes,
					input.color ?? null,
					input.reminderOffsetMinutes ?? null,
					linkedListId,
					linkedSpaceId,
					JSON.stringify(subtaskTemplates),
					now,
					kind
				]
			);

			const created: RecurrenceRule = {
				id,
				kind,
				title,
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
				subtaskTemplates,
				updatedAt: now,
				deletedAt: null
			};
			await ctx.appendOplog('recurrence_rule', id, 'upsert', created, now);
			return created;
		},

		async updateRecurrenceRule(
			id: string,
			patch: UpdateRecurrenceRuleInput
		): Promise<RecurrenceRule> {
			const db = ctx.requireDb();
			const rows = await db.select<RecurrenceRuleRow[]>(
				'SELECT * FROM recurrence_rules WHERE id = $1 AND deleted_at IS NULL',
				[id]
			);
			if (rows.length === 0) throw new Error('Regla recurrente no encontrada.');
			const current = mapRecurrenceRule(rows[0]);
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

			await db.execute(
				`UPDATE recurrence_rules
				 SET title = $1, notes = $2, rrule = $3, start_date = $4, end_date = $5,
				     start_minute = $6, duration_minutes = $7, color = $8, reminder_offset_minutes = $9,
				     linked_list_id = $10, linked_space_id = $11, subtask_templates_json = $12, updated_at = $13
				 WHERE id = $14`,
				[
					updated.title,
					updated.notes,
					updated.rrule,
					updated.startDate,
					updated.endDate,
					updated.startMinute,
					updated.durationMinutes,
					updated.color,
					updated.reminderOffsetMinutes,
					updated.linkedListId,
					updated.linkedSpaceId,
					JSON.stringify(updated.subtaskTemplates),
					now,
					id
				]
			);
			await ctx.appendOplog('recurrence_rule', id, 'upsert', updated, now);
			return updated;
		},

		async deleteRecurrenceRule(id: string): Promise<void> {
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const now = nowUtcMs();
				const detachedRows = await db.select<TaskRow[]>(
					'SELECT * FROM tasks WHERE recurrence_id = $1 AND deleted_at IS NULL',
					[id]
				);
				await db.execute(
					'UPDATE tasks SET recurrence_id = NULL, occurrence_date = NULL, updated_at = $1 WHERE recurrence_id = $2 AND deleted_at IS NULL',
					[now, id]
				);
				await db.execute(
					'UPDATE recurrence_rules SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND deleted_at IS NULL',
					[now, id]
				);
				for (const row of detachedRows) {
					const updatedTask: Task = {
						...mapTask(row),
						recurrenceId: null,
						occurrenceDate: null,
						updatedAt: now
					};
					await ctx.appendOplog('task', updatedTask.id, 'upsert', updatedTask, now);
				}
				await ctx.appendOplog('recurrence_rule', id, 'delete', { id, deletedAt: now }, now);
			});
		},

		async deleteTasksForRuleFromDate(ruleId: string, fromDate: string): Promise<string[]> {
			return ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const rows = await db.select<TaskRow[]>(
					`SELECT * FROM tasks
					 WHERE deleted_at IS NULL
					   AND parent_id IS NULL
					   AND recurrence_id = $1
					   AND (occurrence_date >= $2 OR (scheduled_date IS NOT NULL AND scheduled_date >= $2))`,
					[ruleId, fromDate]
				);
				if (rows.length === 0) return [];
				const now = nowUtcMs();
				const ids = rows.map((r) => r.id);
				for (const id of ids) {
					const subRows = await db.select<{ id: string }[]>(
						'SELECT id FROM tasks WHERE parent_id = $1 AND deleted_at IS NULL',
						[id]
					);
					await db.execute(
						'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE parent_id = $2 AND deleted_at IS NULL',
						[now, id]
					);
					await db.execute(
						'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND deleted_at IS NULL',
						[now, id]
					);
					for (const sub of subRows) {
						await ctx.appendOplog('task', sub.id, 'delete', { id: sub.id, deletedAt: now }, now);
					}
					await ctx.appendOplog('task', id, 'delete', { id, deletedAt: now }, now);
				}
				return ids;
			});
		},

		async updateTasksForRule(ruleId: string, patch: UpdateTaskInput): Promise<void> {
			const db = ctx.requireDb();
			const rows = await db.select<{ id: string }[]>(
				`SELECT id FROM tasks
				 WHERE deleted_at IS NULL
				   AND parent_id IS NULL
				   AND is_skipped = 0
				   AND recurrence_id = $1`,
				[ruleId]
			);
			for (const row of rows) {
				await taskDeps.updateTask(row.id, patch);
			}
		},

		async restoreRecurrenceRule(
			ruleId: string,
			previousEndDate: string | null,
			taskIdsToRestore: string[]
		): Promise<void> {
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const now = nowUtcMs();
				await db.execute(
					'UPDATE recurrence_rules SET deleted_at = NULL, end_date = $1, updated_at = $2 WHERE id = $3',
					[previousEndDate, now, ruleId]
				);
				for (const taskId of taskIdsToRestore) {
					await taskDeps.restoreTask(taskId);
				}
				const ruleRows = await db.select<RecurrenceRuleRow[]>(
					'SELECT * FROM recurrence_rules WHERE id = $1',
					[ruleId]
				);
				if (ruleRows.length > 0) {
					await ctx.appendOplog(
						'recurrence_rule',
						ruleId,
						'upsert',
						mapRecurrenceRule(ruleRows[0]),
						now
					);
				}
			});
		},

		async materializeRecurrenceOccurrence(
			ruleId: string,
			occurrenceDate: string,
			overrides: MaterializeRecurrenceOverrides = {}
		): Promise<Task> {
			return ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const existingRows = await db.select<TaskRow[]>(
					`SELECT * FROM tasks
					 WHERE recurrence_id = $1 AND occurrence_date = $2 AND deleted_at IS NULL AND parent_id IS NULL
					 LIMIT 1`,
					[ruleId, occurrenceDate]
				);

				if (existingRows.length > 0) {
					const existing = mapTask(existingRows[0]);
					const now = nowUtcMs();
					const isEvent = existing.kind === 'event';
					const completed = isEvent
						? false
						: overrides.completed !== undefined
							? overrides.completed
							: existing.completed;
					const next: Task = {
						...existing,
						title:
							overrides.title !== undefined ? normalizeTitle(overrides.title) : existing.title,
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
							overrides.linkedListId !== undefined
								? overrides.linkedListId
								: existing.linkedListId,
						linkedSpaceId:
							overrides.linkedSpaceId !== undefined
								? overrides.linkedSpaceId
								: existing.linkedSpaceId,
						isSkipped: overrides.isSkipped !== undefined ? overrides.isSkipped : existing.isSkipped,
						updatedAt: now
					};
					validateTaskInvariants(next, null);
					await db.execute(
						`UPDATE tasks
						 SET title = $1, notes = $2, completed = $3, completed_at = $4,
						     start_minute = $5, duration_minutes = $6, color = $7, reminder_at = $8,
						     linked_list_id = $9, linked_space_id = $10, is_skipped = $11, updated_at = $12
						 WHERE id = $13`,
						[
							next.title,
							next.notes,
							next.completed ? 1 : 0,
							next.completedAt,
							next.startMinute,
							next.durationMinutes,
							next.color,
							next.reminderAt,
							next.linkedListId,
							next.linkedSpaceId,
							next.isSkipped ? 1 : 0,
							now,
							next.id
						]
					);
					await ctx.appendOplog('task', next.id, 'upsert', next, now);
					return next;
				}

				const ruleRows = await db.select<RecurrenceRuleRow[]>(
					'SELECT * FROM recurrence_rules WHERE id = $1 AND deleted_at IS NULL',
					[ruleId]
				);
				if (ruleRows.length === 0) throw new Error('Regla recurrente no encontrada.');
				const rule = mapRecurrenceRule(ruleRows[0]);

				const now = nowUtcMs();
				const instanceId = uuidv7();
				const instanceKind: TaskKind = rule.kind === 'event' ? 'event' : 'task';
				const completed = instanceKind === 'event' ? false : (overrides.completed ?? false);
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
				const sortOrder = await ctx.nextSortOrder(
					'tasks',
					'deleted_at IS NULL AND parent_id IS NULL AND scheduled_date = $1',
					[occurrenceDate]
				);

				const instance: Task = {
					id: instanceId,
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
					sortOrder,
					updatedAt: now,
					deletedAt: null
				};
				validateTaskInvariants(instance, null);

				await db.execute(
					`INSERT INTO tasks (
						id, parent_id, title, notes, completed, completed_at,
						scheduled_date, start_minute, duration_minutes, color, reminder_at,
						list_id, linked_list_id, linked_space_id, recurrence_id, occurrence_date,
						is_skipped, sort_order, updated_at, deleted_at, kind
					) VALUES (
						$1, NULL, $2, $3, $4, $5,
						$6, $7, $8, $9, $10,
						NULL, $11, $12, $13, $14,
						$15, $16, $17, NULL, $18
					)`,
					[
						instance.id,
						instance.title,
						instance.notes,
						instance.completed ? 1 : 0,
						instance.completedAt,
						instance.scheduledDate,
						instance.startMinute,
						instance.durationMinutes,
						instance.color,
						instance.reminderAt,
						instance.linkedListId,
						instance.linkedSpaceId,
						instance.recurrenceId,
						instance.occurrenceDate,
						instance.isSkipped ? 1 : 0,
						instance.sortOrder,
						now,
						instance.kind
					]
				);
				await ctx.appendOplog('task', instance.id, 'upsert', instance, now);

				if (!instance.isSkipped && instance.kind !== 'event' && rule.subtaskTemplates.length > 0) {
					for (let i = 0; i < rule.subtaskTemplates.length; i++) {
						const subId = uuidv7();
						const subTitle = normalizeTitle(rule.subtaskTemplates[i]);
						const subTask: Task = {
							id: subId,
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
							sortOrder: (i + 1) * 1000,
							updatedAt: now,
							deletedAt: null
						};
						await db.execute(
							`INSERT INTO tasks (
								id, parent_id, title, notes, completed, completed_at,
								scheduled_date, start_minute, duration_minutes, color, reminder_at,
								list_id, linked_list_id, linked_space_id, recurrence_id, occurrence_date,
								is_skipped, sort_order, updated_at, deleted_at
							) VALUES (
								$1, $2, $3, NULL, 0, NULL,
								NULL, NULL, NULL, NULL, NULL,
								NULL, NULL, NULL, NULL, NULL,
								0, $4, $5, NULL
							)`,
							[subId, instance.id, subTitle, subTask.sortOrder, now]
						);
						await ctx.appendOplog('task', subId, 'upsert', subTask, now);
					}
				}

				return instance;
			});
		}
	};
}

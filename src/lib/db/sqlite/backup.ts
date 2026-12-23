import type { BackupPayload, ImportBackupResult } from '$lib/domain/backup';
import { nowUtcMs } from '$lib/domain/id';
import type { RecurrenceRule, Space, Task, TaskKind, TaskList } from '$lib/domain/types';
import { validateTaskInvariants } from '$lib/domain/validation';
import type { SearchResults, SearchTaskMatch } from '../index';
import {
	mapList,
	mapRecurrenceRule,
	mapSpace,
	mapTask,
	type ListRow,
	type RecurrenceRuleRow,
	type SpaceRow,
	type TaskRow
} from '../sqlite-mappers';
import type { SqliteContext } from './context';

export interface BackupMetaDeps {
	getMeta(key: string): Promise<string | null>;
	setMeta(key: string, value: string): Promise<void>;
}

export function createSqliteBackupOps(ctx: SqliteContext, metaDeps: BackupMetaDeps) {
	return {
		async exportSqliteBackup(destPath: string, preferencesJson: string | null): Promise<void> {
			const db = ctx.requireDb();
			if (preferencesJson !== null) {
				await metaDeps.setMeta('app_preferences_json', preferencesJson);
			} else {
				await db.execute('DELETE FROM app_meta WHERE key = $1', ['app_preferences_json']);
			}
			await db.execute('VACUUM INTO $1', [destPath]);
		},

		async exportBackupData(): Promise<BackupPayload> {
			const db = ctx.requireDb();
			const [spaceRows, listRows, taskRows, ruleRows, aiBehaviorJson, aiMemoryMarkdown] =
				await Promise.all([
					db.select<SpaceRow[]>('SELECT * FROM spaces WHERE deleted_at IS NULL ORDER BY sort_order ASC'),
					db.select<ListRow[]>('SELECT * FROM lists WHERE deleted_at IS NULL ORDER BY sort_order ASC'),
					db.select<TaskRow[]>('SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY sort_order ASC'),
					db.select<RecurrenceRuleRow[]>(
						'SELECT * FROM recurrence_rules WHERE deleted_at IS NULL ORDER BY start_date ASC'
					),
					metaDeps.getMeta('ai_behavior_json'),
					metaDeps.getMeta('ai_memory_md')
				]);
			return {
				version: 3,
				exportedAt: nowUtcMs(),
				spaces: spaceRows.map(mapSpace),
				lists: listRows.map(mapList),
				tasks: taskRows.map(mapTask),
				recurrenceRules: ruleRows.map(mapRecurrenceRule),
				...(aiBehaviorJson !== null ? { aiBehaviorJson } : {}),
				...(aiMemoryMarkdown !== null ? { aiMemoryMarkdown } : {})
			};
		},

		async importBackupData(payload: BackupPayload): Promise<ImportBackupResult> {
			return ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const now = nowUtcMs();

				const activeTasks = payload.tasks.filter((t) => t.deletedAt === null);
				const orderedTasks = [
					...activeTasks.filter((t) => t.parentId === null),
					...activeTasks.filter((t) => t.parentId !== null)
				];
				const taskMap = new Map(activeTasks.map((t) => [t.id, t]));
				const validatedTasks = orderedTasks.map((task) => {
					const parent = task.parentId ? (taskMap.get(task.parentId) ?? null) : null;
					const normalizedKind: TaskKind = task.kind === 'event' ? 'event' : 'task';
					const nextTask: Task = { ...task, kind: normalizedKind, updatedAt: now };
					validateTaskInvariants(nextTask, parent);
					return nextTask;
				});

				for (const space of payload.spaces) {
					if (space.deletedAt !== null) continue;
					const nextSpace: Space = { ...space, updatedAt: now };
					await db.execute(
						`INSERT INTO spaces (id, title, color, icon, sort_order, is_archived, updated_at, deleted_at)
						 VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)
						 ON CONFLICT(id) DO UPDATE SET
						   title = excluded.title, color = excluded.color, icon = excluded.icon,
						   sort_order = excluded.sort_order, is_archived = excluded.is_archived,
						   updated_at = excluded.updated_at, deleted_at = NULL`,
						[
							nextSpace.id,
							nextSpace.title,
							nextSpace.color,
							nextSpace.icon,
							nextSpace.sortOrder,
							nextSpace.isArchived ? 1 : 0,
							now
						]
					);
					await ctx.appendOplog('space', nextSpace.id, 'upsert', nextSpace, now);
				}

				for (const list of payload.lists) {
					if (list.deletedAt !== null) continue;
					const nextList: TaskList = { ...list, updatedAt: now };
					await db.execute(
						`INSERT INTO lists (id, space_id, title, description, color, icon, due_date, sort_order, is_archived, updated_at, deleted_at)
						 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL)
						 ON CONFLICT(id) DO UPDATE SET
						   space_id = excluded.space_id, title = excluded.title, description = excluded.description,
						   color = excluded.color, icon = excluded.icon, due_date = excluded.due_date,
						   sort_order = excluded.sort_order, is_archived = excluded.is_archived,
						   updated_at = excluded.updated_at, deleted_at = NULL`,
						[
							nextList.id,
							nextList.spaceId,
							nextList.title,
							nextList.description,
							nextList.color,
							nextList.icon,
							nextList.dueDate,
							nextList.sortOrder,
							nextList.isArchived ? 1 : 0,
							now
						]
					);
					await ctx.appendOplog('list', nextList.id, 'upsert', nextList, now);
				}

				for (const rule of payload.recurrenceRules) {
					if (rule.deletedAt !== null) continue;
					const nextRule: RecurrenceRule = { ...rule, updatedAt: now };
					await db.execute(
						`INSERT INTO recurrence_rules (id, title, notes, rrule, start_date, end_date, start_minute, duration_minutes, color, reminder_offset_minutes, linked_list_id, linked_space_id, subtask_templates_json, updated_at, deleted_at, kind)
						 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NULL, $15)
						 ON CONFLICT(id) DO UPDATE SET
						   kind = excluded.kind,
						   title = excluded.title, notes = excluded.notes, rrule = excluded.rrule,
						   start_date = excluded.start_date, end_date = excluded.end_date,
						   start_minute = excluded.start_minute, duration_minutes = excluded.duration_minutes,
						   color = excluded.color, reminder_offset_minutes = excluded.reminder_offset_minutes,
						   linked_list_id = excluded.linked_list_id, linked_space_id = excluded.linked_space_id,
						   subtask_templates_json = excluded.subtask_templates_json,
						   updated_at = excluded.updated_at, deleted_at = NULL`,
						[
							nextRule.id,
							nextRule.title,
							nextRule.notes,
							nextRule.rrule,
							nextRule.startDate,
							nextRule.endDate,
							nextRule.startMinute,
							nextRule.durationMinutes,
							nextRule.color,
							nextRule.reminderOffsetMinutes,
							nextRule.linkedListId,
							nextRule.linkedSpaceId,
							JSON.stringify(nextRule.subtaskTemplates),
							now,
							nextRule.kind === 'event' ? 'event' : 'task'
						]
					);
					await ctx.appendOplog('recurrence_rule', nextRule.id, 'upsert', nextRule, now);
				}

				for (const nextTask of validatedTasks) {
					const normalizedKind = nextTask.kind;
					await db.execute(
						`INSERT INTO tasks (
							id, parent_id, title, notes, completed, completed_at,
							scheduled_date, start_minute, duration_minutes, color, reminder_at,
							list_id, linked_list_id, linked_space_id, recurrence_id, occurrence_date,
							is_skipped, sort_order, updated_at, deleted_at, kind
						) VALUES (
							$1, $2, $3, $4, $5, $6,
							$7, $8, $9, $10, $11,
							$12, $13, $14, $15, $16,
							$17, $18, $19, NULL, $20
						)
						ON CONFLICT(id) DO UPDATE SET
							parent_id = excluded.parent_id, title = excluded.title, notes = excluded.notes,
							completed = excluded.completed, completed_at = excluded.completed_at,
							scheduled_date = excluded.scheduled_date, start_minute = excluded.start_minute,
							duration_minutes = excluded.duration_minutes, color = excluded.color,
							reminder_at = excluded.reminder_at, list_id = excluded.list_id,
							linked_list_id = excluded.linked_list_id, linked_space_id = excluded.linked_space_id,
							recurrence_id = excluded.recurrence_id, occurrence_date = excluded.occurrence_date,
							is_skipped = excluded.is_skipped, sort_order = excluded.sort_order,
							updated_at = excluded.updated_at, deleted_at = NULL,
							kind = excluded.kind`,
						[
							nextTask.id,
							nextTask.parentId,
							nextTask.title,
							nextTask.notes,
							nextTask.completed ? 1 : 0,
							nextTask.completedAt,
							nextTask.scheduledDate,
							nextTask.startMinute,
							nextTask.durationMinutes,
							nextTask.color,
							nextTask.reminderAt,
							nextTask.listId,
							nextTask.linkedListId,
							nextTask.linkedSpaceId,
							nextTask.recurrenceId,
							nextTask.occurrenceDate,
							nextTask.isSkipped ? 1 : 0,
							nextTask.sortOrder,
							now,
							normalizedKind
						]
					);
					await ctx.appendOplog('task', nextTask.id, 'upsert', nextTask, now);
				}

				if (typeof payload.aiBehaviorJson === 'string') {
					await metaDeps.setMeta('ai_behavior_json', payload.aiBehaviorJson);
				}
				if (typeof payload.aiMemoryMarkdown === 'string') {
					await metaDeps.setMeta('ai_memory_md', payload.aiMemoryMarkdown);
				}

				return {
					spaces: payload.spaces.filter((s) => s.deletedAt === null).length,
					lists: payload.lists.filter((l) => l.deletedAt === null).length,
					tasks: orderedTasks.length
				};
			});
		},

		async search(query: string, limit = 40): Promise<SearchResults> {
			const trimmed = query.trim();
			if (!trimmed) {
				return { tasks: [], recurrenceRules: [], lists: [] };
			}

			const db = ctx.requireDb();
			const pattern = `%${trimmed.toLowerCase()}%`;

			const [taskRows, ruleRows, listRows] = await Promise.all([
				db.select<TaskRow[]>(
					`SELECT * FROM tasks
					 WHERE deleted_at IS NULL
					   AND is_skipped = 0
					   AND (LOWER(title) LIKE $1 OR LOWER(COALESCE(notes, '')) LIKE $1)
					 ORDER BY completed ASC, COALESCE(scheduled_date, '9999-12-31') ASC, updated_at DESC
					 LIMIT $2`,
					[pattern, limit]
				),
				db.select<RecurrenceRuleRow[]>(
					`SELECT * FROM recurrence_rules
					 WHERE deleted_at IS NULL
					   AND (LOWER(title) LIKE $1 OR LOWER(COALESCE(notes, '')) LIKE $1)
					 ORDER BY start_date ASC
					 LIMIT 15`,
					[pattern]
				),
				db.select<ListRow[]>(
					`SELECT * FROM lists
					 WHERE deleted_at IS NULL
					   AND is_archived = 0
					   AND (LOWER(title) LIKE $1 OR LOWER(COALESCE(description, '')) LIKE $1)
					 ORDER BY sort_order ASC
					 LIMIT 15`,
					[pattern]
				)
			]);

			const matchedTasks = taskRows.map(mapTask);
			const parentIds = Array.from(
				new Set(matchedTasks.map((t) => t.parentId).filter((id): id is string => id !== null))
			);
			const parentMap = new Map<string, Task>();
			if (parentIds.length > 0) {
				const placeholders = parentIds.map((_, idx) => `$${idx + 1}`).join(', ');
				const parentRows = await db.select<TaskRow[]>(
					`SELECT * FROM tasks WHERE deleted_at IS NULL AND id IN (${placeholders})`,
					parentIds
				);
				for (const row of parentRows) {
					const mapped = mapTask(row);
					parentMap.set(mapped.id, mapped);
				}
			}

			const tasks: SearchTaskMatch[] = [];
			for (const task of matchedTasks) {
				if (task.parentId !== null) {
					const parentTask = parentMap.get(task.parentId) ?? null;
					if (!parentTask) continue;
					tasks.push({ task, parentTask });
				} else {
					tasks.push({ task, parentTask: null });
				}
			}

			return {
				tasks,
				recurrenceRules: ruleRows.map(mapRecurrenceRule),
				lists: listRows.map(mapList)
			};
		},

		async clearAllData(): Promise<void> {
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const now = nowUtcMs();

				const [taskRows, ruleRows, listRows, spaceRows] = await Promise.all([
					db.select<{ id: string }[]>('SELECT id FROM tasks WHERE deleted_at IS NULL'),
					db.select<{ id: string }[]>('SELECT id FROM recurrence_rules WHERE deleted_at IS NULL'),
					db.select<{ id: string }[]>('SELECT id FROM lists WHERE deleted_at IS NULL'),
					db.select<{ id: string }[]>('SELECT id FROM spaces WHERE deleted_at IS NULL')
				]);

				await db.execute(
					'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL',
					[now]
				);
				await db.execute(
					'UPDATE recurrence_rules SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL',
					[now]
				);
				await db.execute(
					'UPDATE lists SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL',
					[now]
				);
				await db.execute(
					'UPDATE spaces SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL',
					[now]
				);

				for (const r of taskRows) {
					await ctx.appendOplog('task', r.id, 'delete', { id: r.id, deletedAt: now }, now);
				}
				for (const r of ruleRows) {
					await ctx.appendOplog(
						'recurrence_rule',
						r.id,
						'delete',
						{ id: r.id, deletedAt: now },
						now
					);
				}
				for (const r of listRows) {
					await ctx.appendOplog('list', r.id, 'delete', { id: r.id, deletedAt: now }, now);
				}
				for (const r of spaceRows) {
					await ctx.appendOplog('space', r.id, 'delete', { id: r.id, deletedAt: now }, now);
				}
			});
		}
	};
}

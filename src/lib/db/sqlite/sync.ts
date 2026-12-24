import { nowUtcMs } from '$lib/domain/id';
import type { RecurrenceRule, Space, SyncOp, Task, TaskKind, TaskList } from '$lib/domain/types';
import { validateTaskInvariants } from '$lib/domain/validation';
import type { SyncSnapshotPayload } from '../index';
import {
	mapList,
	mapRecurrenceRule,
	mapSpace,
	mapSyncOp,
	mapTask,
	type ListRow,
	type RecurrenceRuleRow,
	type SpaceRow,
	type SyncOpRow,
	type TaskRow
} from '../sqlite-mappers';
import type { SqliteContext } from './context';

export function createSqliteSyncOps(ctx: SqliteContext) {
	const rowExists = async (
		table: 'spaces' | 'lists' | 'recurrence_rules' | 'tasks',
		id: string
	): Promise<boolean> => {
		const db = ctx.requireDb();
		const rows = await db.select<{ id: string }[]>(`SELECT id FROM ${table} WHERE id = $1 LIMIT 1`, [
			id
		]);
		return rows.length > 0;
	};

	const upsertRemoteSpace = async (space: Space): Promise<boolean> => {
		const db = ctx.requireDb();
		const existing = await db.select<{ updated_at: number }[]>(
			'SELECT updated_at FROM spaces WHERE id = $1',
			[space.id]
		);
		if (existing.length > 0 && existing[0].updated_at > space.updatedAt) {
			return false;
		}
		await db.execute(
			`INSERT INTO spaces (id, title, color, icon, sort_order, is_archived, updated_at, deleted_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			 ON CONFLICT(id) DO UPDATE SET
			   title = excluded.title, color = excluded.color, icon = excluded.icon,
			   sort_order = excluded.sort_order, is_archived = excluded.is_archived,
			   updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
			[
				space.id,
				space.title,
				space.color,
				space.icon,
				space.sortOrder,
				space.isArchived ? 1 : 0,
				space.updatedAt,
				space.deletedAt
			]
		);
		return true;
	};

	const upsertRemoteList = async (list: TaskList): Promise<boolean> => {
		const db = ctx.requireDb();
		const existing = await db.select<{ updated_at: number }[]>(
			'SELECT updated_at FROM lists WHERE id = $1',
			[list.id]
		);
		if (existing.length > 0 && existing[0].updated_at > list.updatedAt) {
			return false;
		}
		const spaceId = list.spaceId && (await rowExists('spaces', list.spaceId)) ? list.spaceId : null;
		await db.execute(
			`INSERT INTO lists (id, space_id, title, description, color, icon, due_date, sort_order, is_archived, updated_at, deleted_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
			 ON CONFLICT(id) DO UPDATE SET
			   space_id = excluded.space_id, title = excluded.title, description = excluded.description,
			   color = excluded.color, icon = excluded.icon, due_date = excluded.due_date,
			   sort_order = excluded.sort_order, is_archived = excluded.is_archived,
			   updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
			[
				list.id,
				spaceId,
				list.title,
				list.description,
				list.color,
				list.icon,
				list.dueDate,
				list.sortOrder,
				list.isArchived ? 1 : 0,
				list.updatedAt,
				list.deletedAt
			]
		);
		return true;
	};

	const upsertRemoteRecurrenceRule = async (rule: RecurrenceRule): Promise<boolean> => {
		const db = ctx.requireDb();
		const existing = await db.select<{ updated_at: number }[]>(
			'SELECT updated_at FROM recurrence_rules WHERE id = $1',
			[rule.id]
		);
		if (existing.length > 0 && existing[0].updated_at > rule.updatedAt) {
			return false;
		}
		const linkedListId =
			rule.linkedListId && (await rowExists('lists', rule.linkedListId))
				? rule.linkedListId
				: null;
		const linkedSpaceId =
			!linkedListId && rule.linkedSpaceId && (await rowExists('spaces', rule.linkedSpaceId))
				? rule.linkedSpaceId
				: null;

		await db.execute(
			`INSERT INTO recurrence_rules (id, title, notes, rrule, start_date, end_date, start_minute, duration_minutes, color, reminder_offset_minutes, linked_list_id, linked_space_id, subtask_templates_json, updated_at, deleted_at, kind)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
			 ON CONFLICT(id) DO UPDATE SET
			   kind = excluded.kind,
			   title = excluded.title, notes = excluded.notes, rrule = excluded.rrule,
			   start_date = excluded.start_date, end_date = excluded.end_date,
			   start_minute = excluded.start_minute, duration_minutes = excluded.duration_minutes,
			   color = excluded.color, reminder_offset_minutes = excluded.reminder_offset_minutes,
			   linked_list_id = excluded.linked_list_id, linked_space_id = excluded.linked_space_id,
			   subtask_templates_json = excluded.subtask_templates_json,
			   updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
			[
				rule.id,
				rule.title,
				rule.notes,
				rule.rrule,
				rule.startDate,
				rule.endDate,
				rule.startMinute,
				rule.durationMinutes,
				rule.color,
				rule.reminderOffsetMinutes,
				linkedListId,
				linkedSpaceId,
				JSON.stringify(rule.subtaskTemplates ?? []),
				rule.updatedAt,
				rule.deletedAt,
				rule.kind === 'event' ? 'event' : 'task'
			]
		);
		return true;
	};

	const upsertRemoteTask = async (task: Task): Promise<boolean> => {
		const db = ctx.requireDb();
		const existing = await db.select<{ updated_at: number }[]>(
			'SELECT updated_at FROM tasks WHERE id = $1',
			[task.id]
		);
		if (existing.length > 0 && existing[0].updated_at > task.updatedAt) {
			return false;
		}
		let parentTask: Task | null = null;
		if (task.parentId) {
			const parentRows = await db.select<TaskRow[]>('SELECT * FROM tasks WHERE id = $1', [
				task.parentId
			]);
			if (parentRows.length === 0) {
				return false;
			}
			parentTask = mapTask(parentRows[0]);
		}
		if (task.listId && !(await rowExists('lists', task.listId))) {
			return false;
		}
		const linkedListId =
			task.linkedListId && (await rowExists('lists', task.linkedListId))
				? task.linkedListId
				: null;
		const linkedSpaceId =
			!linkedListId && task.linkedSpaceId && (await rowExists('spaces', task.linkedSpaceId))
				? task.linkedSpaceId
				: null;
		const recurrenceId =
			task.recurrenceId && (await rowExists('recurrence_rules', task.recurrenceId))
				? task.recurrenceId
				: null;

		const normalizedKind: TaskKind = task.kind === 'event' ? 'event' : 'task';
		const sanitized: Task = {
			...task,
			kind: normalizedKind,
			completed: normalizedKind === 'event' ? false : task.completed,
			completedAt: normalizedKind === 'event' ? null : task.completedAt,
			linkedListId,
			linkedSpaceId,
			recurrenceId
		};
		if (sanitized.parentId !== null && sanitized.parentId === sanitized.id) {
			return false;
		}
		// Skip strict parent-depth/event validation for tombstones: moveTask allows nesting a task
		// that only has soft-deleted historical children, which still appear in full snapshots.
		if (sanitized.deletedAt === null) {
			validateTaskInvariants(sanitized, parentTask);
		}

		if (
			sanitized.recurrenceId !== null &&
			sanitized.occurrenceDate !== null &&
			sanitized.deletedAt === null
		) {
			const conflicts = await db.select<{ id: string; updated_at: number }[]>(
				`SELECT id, updated_at FROM tasks
				 WHERE recurrence_id = $1 AND occurrence_date = $2 AND deleted_at IS NULL AND id != $3
				 LIMIT 1`,
				[sanitized.recurrenceId, sanitized.occurrenceDate, sanitized.id]
			);
			if (conflicts.length > 0) {
				const conflict = conflicts[0];
				if (conflict.updated_at > sanitized.updatedAt) {
					return false;
				}
				await db.execute('UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE id = $2', [
					sanitized.updatedAt,
					conflict.id
				]);
			}
		}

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
				$17, $18, $19, $20, $21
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
				updated_at = excluded.updated_at, deleted_at = excluded.deleted_at,
				kind = excluded.kind`,
			[
				sanitized.id,
				sanitized.parentId,
				sanitized.title,
				sanitized.notes,
				sanitized.completed ? 1 : 0,
				sanitized.completedAt,
				sanitized.scheduledDate,
				sanitized.startMinute,
				sanitized.durationMinutes,
				sanitized.color,
				sanitized.reminderAt,
				sanitized.listId,
				sanitized.linkedListId,
				sanitized.linkedSpaceId,
				sanitized.recurrenceId,
				sanitized.occurrenceDate,
				sanitized.isSkipped ? 1 : 0,
				sanitized.sortOrder,
				sanitized.updatedAt,
				sanitized.deletedAt,
				sanitized.kind === 'event' ? 'event' : 'task'
			]
		);
		return true;
	};

	const softDeleteRemoteRow = async (
		table: 'spaces' | 'lists' | 'recurrence_rules' | 'tasks',
		id: string,
		deletedAt: number
	): Promise<boolean> => {
		const db = ctx.requireDb();
		const res = await db.execute(
			`UPDATE ${table} SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND updated_at <= $1`,
			[deletedAt, id]
		);
		return (res.rowsAffected ?? 0) > 0;
	};

	return {
		async getMeta(key: string): Promise<string | null> {
			const db = ctx.requireDb();
			const rows = await db.select<{ value: string }[]>(
				'SELECT value FROM app_meta WHERE key = $1',
				[key]
			);
			return rows[0]?.value ?? null;
		},

		async setMeta(key: string, value: string): Promise<void> {
			const db = ctx.requireDb();
			const now = nowUtcMs();
			await db.execute(
				`INSERT INTO app_meta (key, value, updated_at)
				 VALUES ($1, $2, $3)
				 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
				[key, value, now]
			);
		},

		async listPendingSyncOps(limit = 500): Promise<SyncOp[]> {
			const db = ctx.requireDb();
			const rows = await db.select<SyncOpRow[]>(
				`SELECT * FROM sync_oplog
				 WHERE synced_at IS NULL
				 ORDER BY hlc_timestamp ASC, op_id ASC
				 LIMIT $1`,
				[limit]
			);
			return rows.map(mapSyncOp);
		},

		async countPendingSyncOps(): Promise<number> {
			const db = ctx.requireDb();
			const rows = await db.select<{ cnt: number }[]>(
				'SELECT COUNT(*) AS cnt FROM sync_oplog WHERE synced_at IS NULL'
			);
			return rows[0]?.cnt ?? 0;
		},

		async markSyncOpsSynced(opIds: string[], syncedAt: number): Promise<void> {
			if (opIds.length === 0) return;
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const chunkSize = 200;
				for (let i = 0; i < opIds.length; i += chunkSize) {
					const chunk = opIds.slice(i, i + chunkSize);
					const placeholders = chunk.map((_, idx) => `$${idx + 2}`).join(', ');
					await db.execute(
						`UPDATE sync_oplog SET synced_at = $1 WHERE op_id IN (${placeholders})`,
						[syncedAt, ...chunk]
					);
				}
			});
		},

		async applyRemoteSyncOps(ops: SyncOp[]): Promise<number> {
			if (ops.length === 0) return 0;

			return ctx.withWriteLock(async () => {
				const entityRank = (op: SyncOp, payload: Record<string, unknown>): number => {
					if (op.entity === 'space') return 0;
					if (op.entity === 'list') return 1;
					if (op.entity === 'recurrence_rule') return 2;
					return payload.parentId ? 4 : 3;
				};

				const parsedOps: { op: SyncOp; payload: Record<string, unknown> }[] = [];
				for (const op of ops) {
					try {
						const parsed = JSON.parse(op.payloadJson) as unknown;
						if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
							parsedOps.push({ op, payload: parsed as Record<string, unknown> });
						} else {
							console.warn('Operación de sincronización ignorada (payload inválido):', op.opId);
						}
					} catch {
						console.warn('Operación de sincronización ignorada (JSON corrupto):', op.opId);
					}
				}
				parsedOps.sort((a, b) => {
					const rankDiff = entityRank(a.op, a.payload) - entityRank(b.op, b.payload);
					if (rankDiff !== 0) return rankDiff;
					return a.op.hlcTimestamp.localeCompare(b.op.hlcTimestamp);
				});

				let applied = 0;
				for (const { op, payload } of parsedOps) {
					if (op.action === 'delete') {
						const deletedAt =
							typeof payload.deletedAt === 'number' ? payload.deletedAt : nowUtcMs();
						const table =
							op.entity === 'space'
								? 'spaces'
								: op.entity === 'list'
									? 'lists'
									: op.entity === 'recurrence_rule'
										? 'recurrence_rules'
										: 'tasks';
						if (await softDeleteRemoteRow(table, op.entityId, deletedAt)) {
							applied++;
						}
						continue;
					}

					if (op.entity === 'space') {
						if (await upsertRemoteSpace(payload as unknown as Space)) applied++;
					} else if (op.entity === 'list') {
						if (await upsertRemoteList(payload as unknown as TaskList)) applied++;
					} else if (op.entity === 'recurrence_rule') {
						if (await upsertRemoteRecurrenceRule(payload as unknown as RecurrenceRule)) applied++;
					} else if (op.entity === 'task') {
						if (await upsertRemoteTask(payload as unknown as Task)) applied++;
					}
				}

				return applied;
			});
		},

		async exportSyncSnapshot(): Promise<SyncSnapshotPayload> {
			const db = ctx.requireDb();
			const [spaceRows, listRows, ruleRows, taskRows] = await Promise.all([
				db.select<SpaceRow[]>('SELECT * FROM spaces ORDER BY sort_order ASC'),
				db.select<ListRow[]>('SELECT * FROM lists ORDER BY sort_order ASC'),
				db.select<RecurrenceRuleRow[]>('SELECT * FROM recurrence_rules ORDER BY start_date ASC'),
				db.select<TaskRow[]>('SELECT * FROM tasks ORDER BY sort_order ASC')
			]);
			return {
				version: 1,
				deviceId: ctx.getDeviceId(),
				exportedAt: nowUtcMs(),
				spaces: spaceRows.map(mapSpace),
				lists: listRows.map(mapList),
				recurrenceRules: ruleRows.map(mapRecurrenceRule),
				tasks: taskRows.map(mapTask)
			};
		},

		async applySyncSnapshot(snapshot: SyncSnapshotPayload): Promise<number> {
			return ctx.withWriteLock(async () => {
				let applied = 0;
				for (const space of snapshot.spaces ?? []) {
					if (await upsertRemoteSpace(space)) applied++;
				}
				for (const list of snapshot.lists ?? []) {
					if (await upsertRemoteList(list)) applied++;
				}
				for (const rule of snapshot.recurrenceRules ?? []) {
					if (await upsertRemoteRecurrenceRule(rule)) applied++;
				}
				const tasks = snapshot.tasks ?? [];
				for (const task of tasks.filter((t) => t.parentId === null)) {
					if (await upsertRemoteTask(task)) applied++;
				}
				for (const task of tasks.filter((t) => t.parentId !== null)) {
					if (await upsertRemoteTask(task)) applied++;
				}
				return applied;
			});
		}
	};
}

import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import type { Task, TaskKind } from '$lib/domain/types';
import { normalizeTitle, validateTaskInvariants } from '$lib/domain/validation';
import type { CreateTaskInput, MoveTaskTarget, UpdateTaskInput } from '../index';
import { mapTask, type TaskRow } from '../sqlite-mappers';
import type { SqliteContext } from './context';

export function createSqliteTasksOps(ctx: SqliteContext) {
	const getTaskById = async (id: string): Promise<Task | null> => {
		const db = ctx.requireDb();
		const rows = await db.select<TaskRow[]>(
			'SELECT * FROM tasks WHERE id = $1 AND deleted_at IS NULL',
			[id]
		);
		return rows.length > 0 ? mapTask(rows[0]) : null;
	};

	const updateTask = async (id: string, patch: UpdateTaskInput): Promise<Task> => {
		const db = ctx.requireDb();
		const current = await getTaskById(id);
		if (!current) throw new Error('Tarea no encontrada.');

		const next: Task = {
			...current,
			title: patch.title !== undefined ? normalizeTitle(patch.title, 'título de la tarea') : current.title,
			notes: patch.notes !== undefined ? patch.notes : current.notes,
			color: patch.color !== undefined ? patch.color : current.color,
			startMinute: patch.startMinute !== undefined ? patch.startMinute : current.startMinute,
			durationMinutes:
				patch.durationMinutes !== undefined ? patch.durationMinutes : current.durationMinutes,
			reminderAt: patch.reminderAt !== undefined ? patch.reminderAt : current.reminderAt,
			linkedListId: patch.linkedListId !== undefined ? patch.linkedListId : current.linkedListId,
			linkedSpaceId: patch.linkedSpaceId !== undefined ? patch.linkedSpaceId : current.linkedSpaceId,
			recurrenceId: patch.recurrenceId !== undefined ? patch.recurrenceId : current.recurrenceId,
			occurrenceDate:
				patch.occurrenceDate !== undefined ? patch.occurrenceDate : current.occurrenceDate,
			isSkipped: patch.isSkipped !== undefined ? patch.isSkipped : current.isSkipped,
			sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : current.sortOrder,
			updatedAt: nowUtcMs()
		};

		const parentTask = next.parentId ? await getTaskById(next.parentId) : null;
		validateTaskInvariants(next, parentTask);

		await db.execute(
			`UPDATE tasks
			 SET title = $1, notes = $2, color = $3, start_minute = $4, duration_minutes = $5,
			     reminder_at = $6, linked_list_id = $7, linked_space_id = $8,
			     recurrence_id = $9, occurrence_date = $10, is_skipped = $11,
			     sort_order = $12, updated_at = $13
			 WHERE id = $14`,
			[
				next.title,
				next.notes,
				next.color,
				next.startMinute,
				next.durationMinutes,
				next.reminderAt,
				next.linkedListId,
				next.linkedSpaceId,
				next.recurrenceId,
				next.occurrenceDate,
				next.isSkipped ? 1 : 0,
				next.sortOrder,
				next.updatedAt,
				id
			]
		);
		await ctx.appendOplog('task', id, 'upsert', next, next.updatedAt);
		return next;
	};

	const restoreTask = async (taskId: string): Promise<void> => {
		await ctx.withWriteLock(async () => {
			const db = ctx.requireDb();
			const rows = await db.select<TaskRow[]>('SELECT * FROM tasks WHERE id = $1', [taskId]);
			if (rows.length === 0) return;
			const prevDeletedAt = rows[0].deleted_at;
			const now = nowUtcMs();

			await db.execute(
				'UPDATE tasks SET deleted_at = NULL, is_skipped = 0, updated_at = $1 WHERE id = $2',
				[now, taskId]
			);
			if (prevDeletedAt !== null) {
				await db.execute(
					'UPDATE tasks SET deleted_at = NULL, updated_at = $1 WHERE parent_id = $2 AND deleted_at = $3',
					[now, taskId, prevDeletedAt]
				);
				const restoredSubtasks = await db.select<TaskRow[]>(
					'SELECT * FROM tasks WHERE parent_id = $1 AND deleted_at IS NULL AND updated_at = $2',
					[taskId, now]
				);
				for (const sub of restoredSubtasks) {
					await ctx.appendOplog('task', sub.id, 'upsert', mapTask(sub), now);
				}
			}
			const updatedRows = await db.select<TaskRow[]>('SELECT * FROM tasks WHERE id = $1', [taskId]);
			if (updatedRows.length > 0) {
				await ctx.appendOplog('task', taskId, 'upsert', mapTask(updatedRows[0]), now);
			}
		});
	};

	return {
		getTaskById,
		updateTask,
		restoreTask,

		async listTasksForWeek(startDate: string, endDate: string): Promise<Task[]> {
			const db = ctx.requireDb();
			const roots = await db.select<TaskRow[]>(
				`SELECT * FROM tasks
				 WHERE deleted_at IS NULL
				   AND parent_id IS NULL
				   AND scheduled_date >= $1
				   AND scheduled_date <= $2
				 ORDER BY scheduled_date ASC, sort_order ASC, id ASC`,
				[startDate, endDate]
			);
			if (roots.length === 0) return [];

			const subtasks = await db.select<TaskRow[]>(
				`SELECT s.* FROM tasks s
				 INNER JOIN tasks p ON s.parent_id = p.id
				 WHERE s.deleted_at IS NULL
				   AND p.deleted_at IS NULL
				   AND p.parent_id IS NULL
				   AND p.scheduled_date >= $1
				   AND p.scheduled_date <= $2
				 ORDER BY s.sort_order ASC, s.id ASC`,
				[startDate, endDate]
			);

			return [...roots.map(mapTask), ...subtasks.map(mapTask)];
		},

		async listTasksForLists(listIds: string[]): Promise<Task[]> {
			if (listIds.length === 0) return [];
			const db = ctx.requireDb();
			const placeholders = listIds.map((_, idx) => `$${idx + 1}`).join(', ');

			const roots = await db.select<TaskRow[]>(
				`SELECT * FROM tasks
				 WHERE deleted_at IS NULL
				   AND parent_id IS NULL
				   AND list_id IN (${placeholders})
				 ORDER BY sort_order ASC, id ASC`,
				listIds
			);
			if (roots.length === 0) return [];

			const subtasks = await db.select<TaskRow[]>(
				`SELECT s.* FROM tasks s
				 INNER JOIN tasks p ON s.parent_id = p.id
				 WHERE s.deleted_at IS NULL
				   AND p.deleted_at IS NULL
				   AND p.parent_id IS NULL
				   AND p.list_id IN (${placeholders})
				 ORDER BY s.sort_order ASC, s.id ASC`,
				listIds
			);

			return [...roots.map(mapTask), ...subtasks.map(mapTask)];
		},

		async listScheduledDatesInRange(startDate: string, endDate: string): Promise<string[]> {
			const db = ctx.requireDb();
			const rows = await db.select<{ scheduled_date: string }[]>(
				`SELECT DISTINCT scheduled_date FROM tasks
				 WHERE deleted_at IS NULL
				   AND parent_id IS NULL
				   AND is_skipped = 0
				   AND scheduled_date IS NOT NULL
				   AND scheduled_date >= $1
				   AND scheduled_date <= $2`,
				[startDate, endDate]
			);
			return rows.map((r) => r.scheduled_date);
		},

		async createTask(input: CreateTaskInput): Promise<Task> {
			const db = ctx.requireDb();
			const id = uuidv7();
			const title = normalizeTitle(input.title, 'título de la tarea');
			const parentId = input.parentId ?? null;
			const listId = input.listId ?? null;
			const scheduledDate = input.scheduledDate ?? null;
			const startMinute = input.startMinute ?? null;
			const durationMinutes = input.durationMinutes ?? null;
			const linkedListId = input.linkedListId ?? null;
			const linkedSpaceId = input.linkedSpaceId ?? null;
			const kind: TaskKind = input.kind === 'event' ? 'event' : 'task';

			const parentTask = parentId ? await getTaskById(parentId) : null;
			if (parentId && !parentTask) {
				throw new Error('La tarea padre no existe.');
			}

			validateTaskInvariants(
				{
					kind,
					parentId,
					listId,
					scheduledDate,
					startMinute,
					durationMinutes,
					linkedListId,
					linkedSpaceId
				},
				parentTask
			);

			const now = nowUtcMs();
			let sortOrder = 1000;
			if (parentId) {
				sortOrder = await ctx.nextSortOrder('tasks', 'deleted_at IS NULL AND parent_id = $1', [
					parentId
				]);
			} else if (listId) {
				sortOrder = await ctx.nextSortOrder(
					'tasks',
					'deleted_at IS NULL AND parent_id IS NULL AND list_id = $1',
					[listId]
				);
			} else if (scheduledDate) {
				sortOrder = await ctx.nextSortOrder(
					'tasks',
					'deleted_at IS NULL AND parent_id IS NULL AND scheduled_date = $1',
					[scheduledDate]
				);
			}

			await db.execute(
				`INSERT INTO tasks (
					id, parent_id, title, notes, completed, completed_at,
					scheduled_date, start_minute, duration_minutes, color, reminder_at,
					list_id, linked_list_id, linked_space_id, recurrence_id, occurrence_date,
					is_skipped, sort_order, updated_at, deleted_at, kind
				) VALUES (
					$1, $2, $3, $4, 0, NULL,
					$5, $6, $7, $8, $9,
					$10, $11, $12, NULL, NULL,
					0, $13, $14, NULL, $15
				)`,
				[
					id,
					parentId,
					title,
					input.notes ?? null,
					scheduledDate,
					startMinute,
					durationMinutes,
					input.color ?? null,
					input.reminderAt ?? null,
					listId,
					linkedListId,
					linkedSpaceId,
					sortOrder,
					now,
					kind
				]
			);

			const created: Task = {
				id,
				kind,
				parentId,
				title,
				notes: input.notes ?? null,
				completed: false,
				completedAt: null,
				scheduledDate,
				startMinute,
				durationMinutes,
				color: input.color ?? null,
				reminderAt: input.reminderAt ?? null,
				listId,
				linkedListId,
				linkedSpaceId,
				recurrenceId: null,
				occurrenceDate: null,
				isSkipped: false,
				sortOrder,
				updatedAt: now,
				deletedAt: null
			};
			await ctx.appendOplog('task', id, 'upsert', created, now);
			return created;
		},

		async toggleTaskCompleted(taskId: string, completed: boolean): Promise<Task> {
			const db = ctx.requireDb();
			const current = await getTaskById(taskId);
			if (!current) throw new Error('Tarea no encontrada.');
			if (current.kind === 'event') throw new Error('Un evento no se puede completar.');

			const now = nowUtcMs();
			const completedAt = completed ? now : null;
			await db.execute(
				'UPDATE tasks SET completed = $1, completed_at = $2, updated_at = $3 WHERE id = $4',
				[completed ? 1 : 0, completedAt, now, taskId]
			);

			const updated: Task = {
				...current,
				completed,
				completedAt,
				updatedAt: now
			};
			await ctx.appendOplog('task', taskId, 'upsert', updated, now);
			return updated;
		},

		async moveTask(taskId: string, target: MoveTaskTarget): Promise<Task> {
			const db = ctx.requireDb();
			const current = await getTaskById(taskId);
			if (!current) throw new Error('Tarea no encontrada.');

			const now = nowUtcMs();
			let next: Task;
			let parentTask: Task | null = null;

			if (target.type === 'subtask') {
				if (target.parentId === taskId) {
					throw new Error('Una tarea no puede ser subtarea de sí misma.');
				}
				const childRows = await db.select<{ id: string }[]>(
					'SELECT id FROM tasks WHERE parent_id = $1 AND deleted_at IS NULL LIMIT 1',
					[taskId]
				);
				if (childRows.length > 0) {
					throw new Error('No se puede anidar una tarea que ya tiene subtareas (profundidad máx. 1).');
				}
				parentTask = await getTaskById(target.parentId);
				if (!parentTask) throw new Error('La tarea padre destino no existe.');

				const sortOrder =
					target.sortOrder ??
					(await ctx.nextSortOrder('tasks', 'deleted_at IS NULL AND parent_id = $1', [
						target.parentId
					]));

				next = {
					...current,
					parentId: target.parentId,
					listId: null,
					scheduledDate: null,
					startMinute: null,
					linkedListId: null,
					linkedSpaceId: null,
					recurrenceId: null,
					occurrenceDate: null,
					sortOrder,
					updatedAt: now
				};
			} else if (target.type === 'list') {
				const sortOrder =
					target.sortOrder ??
					(await ctx.nextSortOrder(
						'tasks',
						'deleted_at IS NULL AND parent_id IS NULL AND list_id = $1',
						[target.listId]
					));
				next = {
					...current,
					parentId: null,
					listId: target.listId,
					scheduledDate: null,
					startMinute: null,
					linkedListId: null,
					linkedSpaceId: null,
					recurrenceId: null,
					occurrenceDate: null,
					sortOrder,
					updatedAt: now
				};
			} else {
				const startMinute = target.startMinute !== undefined ? target.startMinute : current.startMinute;
				const durationMinutes =
					target.durationMinutes !== undefined
						? target.durationMinutes
						: startMinute !== null
							? (current.durationMinutes ?? 60)
							: current.durationMinutes;
				const sortOrder =
					target.sortOrder ??
					(await ctx.nextSortOrder(
						'tasks',
						'deleted_at IS NULL AND parent_id IS NULL AND scheduled_date = $1',
						[target.scheduledDate]
					));

				next = {
					...current,
					parentId: null,
					listId: null,
					scheduledDate: target.scheduledDate,
					startMinute,
					durationMinutes,
					sortOrder,
					updatedAt: now
				};
			}

			validateTaskInvariants(next, parentTask);

			await db.execute(
				`UPDATE tasks
				 SET parent_id = $1, list_id = $2, scheduled_date = $3, start_minute = $4,
				     duration_minutes = $5, linked_list_id = $6, linked_space_id = $7,
				     recurrence_id = $8, occurrence_date = $9, sort_order = $10, updated_at = $11
				 WHERE id = $12`,
				[
					next.parentId,
					next.listId,
					next.scheduledDate,
					next.startMinute,
					next.durationMinutes,
					next.linkedListId,
					next.linkedSpaceId,
					next.recurrenceId,
					next.occurrenceDate,
					next.sortOrder,
					now,
					taskId
				]
			);

			await ctx.appendOplog('task', taskId, 'upsert', next, now);
			return next;
		},

		async deleteTask(taskId: string): Promise<void> {
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const now = nowUtcMs();
				const subtaskRows = await db.select<{ id: string }[]>(
					'SELECT id FROM tasks WHERE parent_id = $1 AND deleted_at IS NULL',
					[taskId]
				);
				await db.execute(
					'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE parent_id = $2 AND deleted_at IS NULL',
					[now, taskId]
				);
				await db.execute(
					'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND deleted_at IS NULL',
					[now, taskId]
				);
				for (const sub of subtaskRows) {
					await ctx.appendOplog('task', sub.id, 'delete', { id: sub.id, deletedAt: now }, now);
				}
				await ctx.appendOplog('task', taskId, 'delete', { id: taskId, deletedAt: now }, now);
			});
		},

		async countOverdueTasks(todayDate: string): Promise<number> {
			const db = ctx.requireDb();
			const rows = await db.select<{ cnt: number }[]>(
				`SELECT COUNT(*) AS cnt FROM tasks
				 WHERE deleted_at IS NULL
				   AND parent_id IS NULL
				   AND kind = 'task'
				   AND completed = 0
				   AND is_skipped = 0
				   AND scheduled_date IS NOT NULL
				   AND scheduled_date < $1`,
				[todayDate]
			);
			return rows[0]?.cnt ?? 0;
		},

		async listOverdueTasks(todayDate: string): Promise<Task[]> {
			const db = ctx.requireDb();
			const roots = await db.select<TaskRow[]>(
				`SELECT * FROM tasks
				 WHERE deleted_at IS NULL
				   AND parent_id IS NULL
				   AND kind = 'task'
				   AND completed = 0
				   AND is_skipped = 0
				   AND scheduled_date IS NOT NULL
				   AND scheduled_date < $1
				 ORDER BY scheduled_date ASC, sort_order ASC, id ASC`,
				[todayDate]
			);
			if (roots.length === 0) return [];

			const rootIds = roots.map((r) => r.id);
			const subtasks: Task[] = [];
			const chunkSize = 200;
			for (let i = 0; i < rootIds.length; i += chunkSize) {
				const chunk = rootIds.slice(i, i + chunkSize);
				const placeholders = chunk.map((_, idx) => `$${idx + 1}`).join(', ');
				const rows = await db.select<TaskRow[]>(
					`SELECT * FROM tasks
					 WHERE deleted_at IS NULL
					   AND parent_id IN (${placeholders})
					 ORDER BY sort_order ASC, id ASC`,
					chunk
				);
				for (const row of rows) {
					subtasks.push(mapTask(row));
				}
			}

			return [...roots.map(mapTask), ...subtasks];
		},

		async rolloverOverdueTasks(todayDate: string): Promise<number> {
			return ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const rows = await db.select<TaskRow[]>(
					`SELECT * FROM tasks
					 WHERE deleted_at IS NULL
					   AND parent_id IS NULL
					   AND kind = 'task'
					   AND completed = 0
					   AND is_skipped = 0
					   AND scheduled_date IS NOT NULL
					   AND scheduled_date < $1`,
					[todayDate]
				);
				if (rows.length === 0) return 0;

				const now = nowUtcMs();
				await db.execute(
					`UPDATE tasks
					 SET scheduled_date = $1, start_minute = NULL, updated_at = $2
					 WHERE deleted_at IS NULL
					   AND parent_id IS NULL
					   AND kind = 'task'
					   AND completed = 0
					   AND is_skipped = 0
					   AND scheduled_date IS NOT NULL
					   AND scheduled_date < $1`,
					[todayDate, now]
				);

				for (const row of rows) {
					const updated: Task = {
						...mapTask(row),
						scheduledDate: todayDate,
						startMinute: null,
						updatedAt: now
					};
					await ctx.appendOplog('task', updated.id, 'upsert', updated, now);
				}
				return rows.length;
			});
		}
	};
}

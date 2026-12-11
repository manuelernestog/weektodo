import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import type { Space, Task, TaskList } from '$lib/domain/types';
import { normalizeTitle } from '$lib/domain/validation';
import type {
	CreateListInput,
	CreateSpaceInput,
	UpdateListInput,
	UpdateSpaceInput
} from '../index';
import { mapList, mapSpace, mapTask, type ListRow, type SpaceRow, type TaskRow } from '../sqlite-mappers';
import type { SqliteContext } from './context';

export function createSqliteSpacesListsOps(ctx: SqliteContext) {
	return {
		async listSpaces(): Promise<Space[]> {
			const db = ctx.requireDb();
			const rows = await db.select<SpaceRow[]>(
				`SELECT * FROM spaces WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY sort_order ASC, id ASC`
			);
			return rows.map(mapSpace);
		},

		async listArchivedSpaces(): Promise<Space[]> {
			const db = ctx.requireDb();
			const rows = await db.select<SpaceRow[]>(
				`SELECT * FROM spaces WHERE deleted_at IS NULL AND is_archived = 1 ORDER BY updated_at DESC, id ASC`
			);
			return rows.map(mapSpace);
		},

		async createSpace(input: CreateSpaceInput): Promise<Space> {
			const db = ctx.requireDb();
			const id = uuidv7();
			const title = normalizeTitle(input.title, 'nombre del espacio');
			const now = nowUtcMs();
			const sortOrder = await ctx.nextSortOrder('spaces', 'deleted_at IS NULL', []);

			await db.execute(
				`INSERT INTO spaces (id, title, color, icon, sort_order, is_archived, updated_at, deleted_at)
				 VALUES ($1, $2, $3, $4, $5, 0, $6, NULL)`,
				[id, title, input.color ?? null, input.icon ?? null, sortOrder, now]
			);

			const created: Space = {
				id,
				title,
				color: input.color ?? null,
				icon: input.icon ?? null,
				sortOrder,
				isArchived: false,
				updatedAt: now,
				deletedAt: null
			};
			await ctx.appendOplog('space', id, 'upsert', created, now);
			return created;
		},

		async updateSpace(id: string, patch: UpdateSpaceInput): Promise<Space> {
			const db = ctx.requireDb();
			const rows = await db.select<SpaceRow[]>(
				'SELECT * FROM spaces WHERE id = $1 AND deleted_at IS NULL',
				[id]
			);
			if (rows.length === 0) throw new Error('Espacio no encontrado.');
			const current = mapSpace(rows[0]);
			const now = nowUtcMs();

			const updated: Space = {
				...current,
				title:
					patch.title !== undefined
						? normalizeTitle(patch.title, 'nombre del espacio')
						: current.title,
				color: patch.color !== undefined ? patch.color : current.color,
				icon: patch.icon !== undefined ? patch.icon : current.icon,
				sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : current.sortOrder,
				isArchived: patch.isArchived !== undefined ? patch.isArchived : current.isArchived,
				updatedAt: now
			};

			await db.execute(
				`UPDATE spaces SET title = $1, color = $2, icon = $3, sort_order = $4, is_archived = $5, updated_at = $6
				 WHERE id = $7`,
				[
					updated.title,
					updated.color,
					updated.icon,
					updated.sortOrder,
					updated.isArchived ? 1 : 0,
					now,
					id
				]
			);
			await ctx.appendOplog('space', id, 'upsert', updated, now);
			return updated;
		},

		async deleteSpace(id: string): Promise<void> {
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const now = nowUtcMs();
				const listRows = await db.select<{ id: string }[]>(
					'SELECT id FROM lists WHERE space_id = $1 AND deleted_at IS NULL',
					[id]
				);
				const listIds = listRows.map((r) => r.id);
				const taskRows =
					listIds.length > 0
						? await db.select<{ id: string }[]>(
								`SELECT id FROM tasks
								 WHERE deleted_at IS NULL AND (
								   list_id IN (SELECT id FROM lists WHERE space_id = $1 AND deleted_at IS NULL)
								   OR parent_id IN (
								     SELECT id FROM tasks
								     WHERE deleted_at IS NULL AND list_id IN (SELECT id FROM lists WHERE space_id = $1 AND deleted_at IS NULL)
								   )
								 )`,
								[id]
							)
						: [];

				const unlinkedRows = await db.select<TaskRow[]>(
					`SELECT * FROM tasks
					 WHERE deleted_at IS NULL AND (
					   linked_space_id = $1
					   OR linked_list_id IN (SELECT id FROM lists WHERE space_id = $1 AND deleted_at IS NULL)
					 )`,
					[id]
				);

				if (listIds.length > 0) {
					await db.execute(
						`UPDATE tasks SET deleted_at = $1, updated_at = $1
						 WHERE deleted_at IS NULL AND parent_id IN (
						   SELECT id FROM tasks
						   WHERE deleted_at IS NULL AND list_id IN (SELECT id FROM lists WHERE space_id = $2 AND deleted_at IS NULL)
						 )`,
						[now, id]
					);
					await db.execute(
						`UPDATE tasks SET deleted_at = $1, updated_at = $1
						 WHERE deleted_at IS NULL AND list_id IN (SELECT id FROM lists WHERE space_id = $2 AND deleted_at IS NULL)`,
						[now, id]
					);
					await db.execute(
						`UPDATE tasks SET linked_list_id = NULL, updated_at = $1
						 WHERE deleted_at IS NULL AND linked_list_id IN (SELECT id FROM lists WHERE space_id = $2 AND deleted_at IS NULL)`,
						[now, id]
					);
					await db.execute(
						'UPDATE lists SET deleted_at = $1, updated_at = $1 WHERE space_id = $2 AND deleted_at IS NULL',
						[now, id]
					);
				}
				await db.execute(
					'UPDATE tasks SET linked_space_id = NULL, updated_at = $1 WHERE linked_space_id = $2 AND deleted_at IS NULL',
					[now, id]
				);
				await db.execute(
					'UPDATE spaces SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND deleted_at IS NULL',
					[now, id]
				);

				const deletedTaskIdSet = new Set(taskRows.map((r) => r.id));
				const listIdSet = new Set(listIds);
				for (const unlinkedRow of unlinkedRows) {
					if (deletedTaskIdSet.has(unlinkedRow.id)) continue;
					const mapped = mapTask(unlinkedRow);
					const updatedTask: Task = {
						...mapped,
						linkedSpaceId: mapped.linkedSpaceId === id ? null : mapped.linkedSpaceId,
						linkedListId:
							mapped.linkedListId && listIdSet.has(mapped.linkedListId)
								? null
								: mapped.linkedListId,
						updatedAt: now
					};
					await ctx.appendOplog('task', updatedTask.id, 'upsert', updatedTask, now);
				}
				for (const taskRow of taskRows) {
					await ctx.appendOplog(
						'task',
						taskRow.id,
						'delete',
						{ id: taskRow.id, deletedAt: now },
						now
					);
				}
				for (const listId of listIds) {
					await ctx.appendOplog('list', listId, 'delete', { id: listId, deletedAt: now }, now);
				}
				await ctx.appendOplog('space', id, 'delete', { id, deletedAt: now }, now);
			});
		},

		async restoreSpace(id: string): Promise<void> {
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const spaceRows = await db.select<SpaceRow[]>('SELECT * FROM spaces WHERE id = $1', [id]);
				if (spaceRows.length === 0) return;
				const prevDeletedAt = spaceRows[0].deleted_at;
				const now = nowUtcMs();

				await db.execute('UPDATE spaces SET deleted_at = NULL, updated_at = $1 WHERE id = $2', [
					now,
					id
				]);

				if (prevDeletedAt !== null) {
					await db.execute(
						'UPDATE lists SET deleted_at = NULL, updated_at = $1 WHERE space_id = $2 AND deleted_at = $3',
						[now, id, prevDeletedAt]
					);
					await db.execute(
						`UPDATE tasks SET deleted_at = NULL, updated_at = $1
						 WHERE deleted_at = $2 AND list_id IN (SELECT id FROM lists WHERE space_id = $3 AND deleted_at IS NULL)`,
						[now, prevDeletedAt, id]
					);
					await db.execute(
						`UPDATE tasks SET deleted_at = NULL, updated_at = $1
						 WHERE deleted_at = $2 AND parent_id IN (
						   SELECT id FROM tasks WHERE list_id IN (SELECT id FROM lists WHERE space_id = $3 AND deleted_at IS NULL)
						 )`,
						[now, prevDeletedAt, id]
					);

					const restoredLists = await db.select<ListRow[]>(
						'SELECT * FROM lists WHERE space_id = $1 AND deleted_at IS NULL AND updated_at = $2',
						[id, now]
					);
					for (const listRow of restoredLists) {
						await ctx.appendOplog('list', listRow.id, 'upsert', mapList(listRow), now);
					}

					const restoredTasks = await db.select<TaskRow[]>(
						`SELECT * FROM tasks
						 WHERE deleted_at IS NULL AND updated_at = $1 AND (
						   list_id IN (SELECT id FROM lists WHERE space_id = $2 AND deleted_at IS NULL)
						   OR parent_id IN (
						     SELECT id FROM tasks WHERE list_id IN (SELECT id FROM lists WHERE space_id = $2 AND deleted_at IS NULL)
						   )
						 )`,
						[now, id]
					);
					for (const taskRow of restoredTasks) {
						await ctx.appendOplog('task', taskRow.id, 'upsert', mapTask(taskRow), now);
					}
				}

				const rows = await db.select<SpaceRow[]>('SELECT * FROM spaces WHERE id = $1', [id]);
				if (rows.length > 0) {
					await ctx.appendOplog('space', id, 'upsert', mapSpace(rows[0]), now);
				}
			});
		},

		async listTaskLists(spaceId: string | null = null): Promise<TaskList[]> {
			const db = ctx.requireDb();
			const rows =
				spaceId === null
					? await db.select<ListRow[]>(
							`SELECT * FROM lists WHERE deleted_at IS NULL AND is_archived = 0 AND space_id IS NULL ORDER BY sort_order ASC, id ASC`
						)
					: await db.select<ListRow[]>(
							`SELECT * FROM lists WHERE deleted_at IS NULL AND is_archived = 0 AND space_id = $1 ORDER BY sort_order ASC, id ASC`,
							[spaceId]
						);
			return rows.map(mapList);
		},

		async listAllTaskLists(): Promise<TaskList[]> {
			const db = ctx.requireDb();
			const rows = await db.select<ListRow[]>(
				`SELECT * FROM lists WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY sort_order ASC, id ASC`
			);
			return rows.map(mapList);
		},

		async listArchivedTaskLists(): Promise<TaskList[]> {
			const db = ctx.requireDb();
			const rows = await db.select<ListRow[]>(
				`SELECT * FROM lists WHERE deleted_at IS NULL AND is_archived = 1 ORDER BY updated_at DESC, id ASC`
			);
			return rows.map(mapList);
		},

		async createTaskList(input: CreateListInput): Promise<TaskList> {
			const db = ctx.requireDb();
			const id = uuidv7();
			const title = normalizeTitle(input.title, 'nombre de la lista');
			const spaceId = input.spaceId ?? null;
			const now = nowUtcMs();
			const sortOrder =
				spaceId === null
					? await ctx.nextSortOrder('lists', 'deleted_at IS NULL AND space_id IS NULL', [])
					: await ctx.nextSortOrder('lists', 'deleted_at IS NULL AND space_id = $1', [spaceId]);

			await db.execute(
				`INSERT INTO lists (id, space_id, title, description, color, icon, due_date, sort_order, is_archived, updated_at, deleted_at)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, NULL)`,
				[
					id,
					spaceId,
					title,
					input.description ?? null,
					input.color ?? null,
					input.icon ?? null,
					input.dueDate ?? null,
					sortOrder,
					now
				]
			);

			const created: TaskList = {
				id,
				spaceId,
				title,
				description: input.description ?? null,
				color: input.color ?? null,
				icon: input.icon ?? null,
				dueDate: input.dueDate ?? null,
				sortOrder,
				isArchived: false,
				updatedAt: now,
				deletedAt: null
			};
			await ctx.appendOplog('list', id, 'upsert', created, now);
			return created;
		},

		async updateTaskList(id: string, patch: UpdateListInput): Promise<TaskList> {
			const db = ctx.requireDb();
			const rows = await db.select<ListRow[]>(
				'SELECT * FROM lists WHERE id = $1 AND deleted_at IS NULL',
				[id]
			);
			if (rows.length === 0) throw new Error('Lista no encontrada.');
			const current = mapList(rows[0]);
			const now = nowUtcMs();

			const updated: TaskList = {
				...current,
				spaceId: patch.spaceId !== undefined ? patch.spaceId : current.spaceId,
				title:
					patch.title !== undefined
						? normalizeTitle(patch.title, 'nombre de la lista')
						: current.title,
				description: patch.description !== undefined ? patch.description : current.description,
				color: patch.color !== undefined ? patch.color : current.color,
				icon: patch.icon !== undefined ? patch.icon : current.icon,
				dueDate: patch.dueDate !== undefined ? patch.dueDate : current.dueDate,
				sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : current.sortOrder,
				isArchived: patch.isArchived !== undefined ? patch.isArchived : current.isArchived,
				updatedAt: now
			};

			await db.execute(
				`UPDATE lists SET space_id = $1, title = $2, description = $3, color = $4, icon = $5, due_date = $6, sort_order = $7, is_archived = $8, updated_at = $9
				 WHERE id = $10`,
				[
					updated.spaceId,
					updated.title,
					updated.description,
					updated.color,
					updated.icon,
					updated.dueDate,
					updated.sortOrder,
					updated.isArchived ? 1 : 0,
					now,
					id
				]
			);
			await ctx.appendOplog('list', id, 'upsert', updated, now);
			return updated;
		},

		async deleteTaskList(id: string): Promise<void> {
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const now = nowUtcMs();
				const [deletedTaskRows, unlinkedTaskRows] = await Promise.all([
					db.select<{ id: string }[]>(
						`SELECT id FROM tasks
						 WHERE deleted_at IS NULL AND (
						   list_id = $1
						   OR parent_id IN (SELECT id FROM tasks WHERE list_id = $1 AND deleted_at IS NULL)
						 )`,
						[id]
					),
					db.select<TaskRow[]>(
						'SELECT * FROM tasks WHERE linked_list_id = $1 AND deleted_at IS NULL',
						[id]
					)
				]);

				await db.execute(
					`UPDATE tasks SET deleted_at = $1, updated_at = $1
					 WHERE deleted_at IS NULL AND parent_id IN (SELECT id FROM tasks WHERE list_id = $2 AND deleted_at IS NULL)`,
					[now, id]
				);
				await db.execute(
					'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE list_id = $2 AND deleted_at IS NULL',
					[now, id]
				);
				await db.execute(
					'UPDATE tasks SET linked_list_id = NULL, updated_at = $1 WHERE linked_list_id = $2 AND deleted_at IS NULL',
					[now, id]
				);
				await db.execute(
					'UPDATE lists SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND deleted_at IS NULL',
					[now, id]
				);

				const deletedSet = new Set(deletedTaskRows.map((r) => r.id));
				for (const row of deletedTaskRows) {
					await ctx.appendOplog('task', row.id, 'delete', { id: row.id, deletedAt: now }, now);
				}
				for (const row of unlinkedTaskRows) {
					if (deletedSet.has(row.id)) continue;
					const updatedTask: Task = { ...mapTask(row), linkedListId: null, updatedAt: now };
					await ctx.appendOplog('task', updatedTask.id, 'upsert', updatedTask, now);
				}
				await ctx.appendOplog('list', id, 'delete', { id, deletedAt: now }, now);
			});
		},

		async restoreTaskList(id: string): Promise<void> {
			await ctx.withWriteLock(async () => {
				const db = ctx.requireDb();
				const listRows = await db.select<ListRow[]>('SELECT * FROM lists WHERE id = $1', [id]);
				if (listRows.length === 0) return;
				const prevDeletedAt = listRows[0].deleted_at;
				const now = nowUtcMs();

				await db.execute('UPDATE lists SET deleted_at = NULL, updated_at = $1 WHERE id = $2', [
					now,
					id
				]);
				if (prevDeletedAt !== null) {
					await db.execute(
						`UPDATE tasks SET deleted_at = NULL, updated_at = $1
						 WHERE list_id = $2 AND deleted_at = $3`,
						[now, id, prevDeletedAt]
					);
					await db.execute(
						`UPDATE tasks SET deleted_at = NULL, updated_at = $1
						 WHERE deleted_at = $2 AND parent_id IN (SELECT id FROM tasks WHERE list_id = $3)`,
						[now, prevDeletedAt, id]
					);
					const restoredTasks = await db.select<TaskRow[]>(
						`SELECT * FROM tasks
						 WHERE deleted_at IS NULL AND updated_at = $1 AND (
						   list_id = $2
						   OR parent_id IN (SELECT id FROM tasks WHERE list_id = $2 AND deleted_at IS NULL)
						 )`,
						[now, id]
					);
					for (const taskRow of restoredTasks) {
						await ctx.appendOplog('task', taskRow.id, 'upsert', mapTask(taskRow), now);
					}
				}
				const updatedRows = await db.select<ListRow[]>('SELECT * FROM lists WHERE id = $1', [id]);
				if (updatedRows.length > 0) {
					await ctx.appendOplog('list', id, 'upsert', mapList(updatedRows[0]), now);
				}
			});
		}
	};
}

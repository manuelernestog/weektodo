import type Database from '@tauri-apps/plugin-sql';
import type { BackupPayload, ImportBackupResult } from '$lib/domain/backup';
import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import { computeReminderEpochMs } from '$lib/domain/notifications';
import type {
	RecurrenceRule,
	Space,
	SyncEntityType,
	SyncOp,
	SyncOpAction,
	Task,
	TaskKind,
	TaskList
} from '$lib/domain/types';
import { normalizeTitle, validateTaskInvariants } from '$lib/domain/validation';
import type {
	CreateListInput,
	CreateRecurrenceRuleInput,
	CreateSpaceInput,
	CreateTaskInput,
	DbRepository,
	MaterializeRecurrenceOverrides,
	MoveTaskTarget,
	SearchResults,
	SearchTaskMatch,
	SyncSnapshotPayload,
	UpdateListInput,
	UpdateRecurrenceRuleInput,
	UpdateSpaceInput,
	UpdateTaskInput
} from './index';

const DB_URL = 'sqlite:weektodo.db';

interface SpaceRow {
	id: string;
	title: string;
	color: string | null;
	icon: string | null;
	sort_order: number;
	is_archived: number;
	updated_at: number;
	deleted_at: number | null;
}

interface ListRow {
	id: string;
	space_id: string | null;
	title: string;
	description: string | null;
	color: string | null;
	icon: string | null;
	due_date: string | null;
	sort_order: number;
	is_archived: number;
	updated_at: number;
	deleted_at: number | null;
}

interface TaskRow {
	id: string;
	kind: string | null;
	parent_id: string | null;
	title: string;
	notes: string | null;
	completed: number;
	completed_at: number | null;
	scheduled_date: string | null;
	start_minute: number | null;
	duration_minutes: number | null;
	color: string | null;
	reminder_at: number | null;
	list_id: string | null;
	linked_list_id: string | null;
	linked_space_id: string | null;
	recurrence_id: string | null;
	occurrence_date: string | null;
	is_skipped: number;
	sort_order: number;
	updated_at: number;
	deleted_at: number | null;
}

interface RecurrenceRuleRow {
	id: string;
	kind: string | null;
	title: string;
	notes: string | null;
	rrule: string;
	start_date: string;
	end_date: string | null;
	start_minute: number | null;
	duration_minutes: number | null;
	color: string | null;
	reminder_offset_minutes: number | null;
	linked_list_id: string | null;
	linked_space_id: string | null;
	subtask_templates_json: string | null;
	updated_at: number;
	deleted_at: number | null;
}

function mapSpace(row: SpaceRow): Space {
	return {
		id: row.id,
		title: row.title,
		color: row.color,
		icon: row.icon,
		sortOrder: row.sort_order,
		isArchived: row.is_archived === 1,
		updatedAt: row.updated_at,
		deletedAt: row.deleted_at
	};
}

function mapList(row: ListRow): TaskList {
	return {
		id: row.id,
		spaceId: row.space_id,
		title: row.title,
		description: row.description,
		color: row.color,
		icon: row.icon,
		dueDate: row.due_date,
		sortOrder: row.sort_order,
		isArchived: row.is_archived === 1,
		updatedAt: row.updated_at,
		deletedAt: row.deleted_at
	};
}

function mapTask(row: TaskRow): Task {
	return {
		id: row.id,
		kind: row.kind === 'event' ? 'event' : 'task',
		parentId: row.parent_id,
		title: row.title,
		notes: row.notes,
		completed: row.completed === 1,
		completedAt: row.completed_at,
		scheduledDate: row.scheduled_date,
		startMinute: row.start_minute,
		durationMinutes: row.duration_minutes,
		color: row.color,
		reminderAt: row.reminder_at,
		listId: row.list_id,
		linkedListId: row.linked_list_id,
		linkedSpaceId: row.linked_space_id,
		recurrenceId: row.recurrence_id,
		occurrenceDate: row.occurrence_date,
		isSkipped: row.is_skipped === 1,
		sortOrder: row.sort_order,
		updatedAt: row.updated_at,
		deletedAt: row.deleted_at
	};
}

function mapRecurrenceRule(row: RecurrenceRuleRow): RecurrenceRule {
	let subtaskTemplates: string[] = [];
	if (row.subtask_templates_json) {
		try {
			const parsed = JSON.parse(row.subtask_templates_json);
			if (Array.isArray(parsed)) {
				subtaskTemplates = parsed.filter((v): v is string => typeof v === 'string');
			}
		} catch {
			subtaskTemplates = [];
		}
	}
	return {
		id: row.id,
		kind: row.kind === 'event' ? 'event' : 'task',
		title: row.title,
		notes: row.notes,
		rrule: row.rrule,
		startDate: row.start_date,
		endDate: row.end_date,
		startMinute: row.start_minute,
		durationMinutes: row.duration_minutes,
		color: row.color,
		reminderOffsetMinutes: row.reminder_offset_minutes,
		linkedListId: row.linked_list_id,
		linkedSpaceId: row.linked_space_id,
		subtaskTemplates,
		updatedAt: row.updated_at,
		deletedAt: row.deleted_at
	};
}

export class SqliteRepository implements DbRepository {
	private db: Database | null = null;
	private deviceId = 'local-device';
	private txDepth = 0;
	private txQueue: Promise<void> = Promise.resolve();

	constructor(db?: Database, deviceId?: string) {
		if (db) this.db = db;
		if (deviceId) this.deviceId = deviceId;
	}

	private requireDb(): Database {
		if (!this.db) {
			throw new Error('SqliteRepository no ha sido inicializado.');
		}
		return this.db;
	}

	private async withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
		if (this.txDepth > 0) {
			return await fn();
		}
		this.requireDb();
		const prevQueue = this.txQueue;
		let releaseQueue!: () => void;
		this.txQueue = new Promise<void>((resolve) => {
			releaseQueue = resolve;
		});
		await prevQueue;
		this.txDepth++;
		try {
			return await fn();
		} finally {
			this.txDepth--;
			releaseQueue();
		}
	}

	async init(): Promise<void> {
		if (this.db) return;
		const { default: SqlDatabase } = await import('@tauri-apps/plugin-sql');
		this.db = await SqlDatabase.load(DB_URL);
		await this.db.execute('PRAGMA foreign_keys = ON;');
		await this.db.execute('PRAGMA busy_timeout = 5000;');

		const rows = await this.db.select<{ value: string }[]>(
			'SELECT value FROM app_meta WHERE key = $1',
			['device_id']
		);
		if (rows.length > 0) {
			this.deviceId = rows[0].value;
		} else {
			this.deviceId = uuidv7();
			await this.db.execute(
				'INSERT INTO app_meta (key, value, updated_at) VALUES ($1, $2, $3)',
				['device_id', this.deviceId, nowUtcMs()]
			);
		}
	}

	private async appendOplog(
		entity: SyncEntityType,
		entityId: string,
		action: SyncOpAction,
		payload: unknown,
		ts: number
	): Promise<void> {
		const db = this.requireDb();
		await db.execute(
			`INSERT INTO sync_oplog (op_id, entity, entity_id, action, payload_json, hlc_timestamp, device_id, synced_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)`,
			[
				uuidv7(),
				entity,
				entityId,
				action,
				JSON.stringify(payload),
				`${ts}:0:${this.deviceId}`,
				this.deviceId
			]
		);
	}

	private async nextSortOrder(table: 'spaces' | 'lists' | 'tasks', whereSql: string, params: unknown[]): Promise<number> {
		const db = this.requireDb();
		const rows = await db.select<{ max_order: number | null }[]>(
			`SELECT MAX(sort_order) AS max_order FROM ${table} WHERE ${whereSql}`,
			params
		);
		const currentMax = rows[0]?.max_order;
		return typeof currentMax === 'number' ? currentMax + 1000 : 1000;
	}

	async listSpaces(): Promise<Space[]> {
		const db = this.requireDb();
		const rows = await db.select<SpaceRow[]>(
			`SELECT * FROM spaces WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY sort_order ASC, id ASC`
		);
		return rows.map(mapSpace);
	}

	async listArchivedSpaces(): Promise<Space[]> {
		const db = this.requireDb();
		const rows = await db.select<SpaceRow[]>(
			`SELECT * FROM spaces WHERE deleted_at IS NULL AND is_archived = 1 ORDER BY updated_at DESC, id ASC`
		);
		return rows.map(mapSpace);
	}

	async createSpace(input: CreateSpaceInput): Promise<Space> {
		const db = this.requireDb();
		const id = uuidv7();
		const title = normalizeTitle(input.title, 'nombre del espacio');
		const now = nowUtcMs();
		const sortOrder = await this.nextSortOrder('spaces', 'deleted_at IS NULL', []);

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
		await this.appendOplog('space', id, 'upsert', created, now);
		return created;
	}

	async updateSpace(id: string, patch: UpdateSpaceInput): Promise<Space> {
		const db = this.requireDb();
		const rows = await db.select<SpaceRow[]>(
			'SELECT * FROM spaces WHERE id = $1 AND deleted_at IS NULL',
			[id]
		);
		if (rows.length === 0) throw new Error('Espacio no encontrado.');
		const current = mapSpace(rows[0]);
		const now = nowUtcMs();

		const updated: Space = {
			...current,
			title: patch.title !== undefined ? normalizeTitle(patch.title, 'nombre del espacio') : current.title,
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
		await this.appendOplog('space', id, 'upsert', updated, now);
		return updated;
	}

	async deleteSpace(id: string): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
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
						mapped.linkedListId && listIdSet.has(mapped.linkedListId) ? null : mapped.linkedListId,
					updatedAt: now
				};
				await this.appendOplog('task', updatedTask.id, 'upsert', updatedTask, now);
			}
			for (const taskRow of taskRows) {
				await this.appendOplog('task', taskRow.id, 'delete', { id: taskRow.id, deletedAt: now }, now);
			}
			for (const listId of listIds) {
				await this.appendOplog('list', listId, 'delete', { id: listId, deletedAt: now }, now);
			}
			await this.appendOplog('space', id, 'delete', { id, deletedAt: now }, now);
		});
	}

	async restoreSpace(id: string): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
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
					await this.appendOplog('list', listRow.id, 'upsert', mapList(listRow), now);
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
					await this.appendOplog('task', taskRow.id, 'upsert', mapTask(taskRow), now);
				}
			}

			const rows = await db.select<SpaceRow[]>('SELECT * FROM spaces WHERE id = $1', [id]);
			if (rows.length > 0) {
				await this.appendOplog('space', id, 'upsert', mapSpace(rows[0]), now);
			}
		});
	}

	async listTaskLists(spaceId: string | null = null): Promise<TaskList[]> {
		const db = this.requireDb();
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
	}

	async listAllTaskLists(): Promise<TaskList[]> {
		const db = this.requireDb();
		const rows = await db.select<ListRow[]>(
			`SELECT * FROM lists WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY sort_order ASC, id ASC`
		);
		return rows.map(mapList);
	}

	async listArchivedTaskLists(): Promise<TaskList[]> {
		const db = this.requireDb();
		const rows = await db.select<ListRow[]>(
			`SELECT * FROM lists WHERE deleted_at IS NULL AND is_archived = 1 ORDER BY updated_at DESC, id ASC`
		);
		return rows.map(mapList);
	}

	async createTaskList(input: CreateListInput): Promise<TaskList> {
		const db = this.requireDb();
		const id = uuidv7();
		const title = normalizeTitle(input.title, 'nombre de la lista');
		const spaceId = input.spaceId ?? null;
		const now = nowUtcMs();
		const sortOrder =
			spaceId === null
				? await this.nextSortOrder('lists', 'deleted_at IS NULL AND space_id IS NULL', [])
				: await this.nextSortOrder('lists', 'deleted_at IS NULL AND space_id = $1', [spaceId]);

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
		await this.appendOplog('list', id, 'upsert', created, now);
		return created;
	}

	async updateTaskList(id: string, patch: UpdateListInput): Promise<TaskList> {
		const db = this.requireDb();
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
			title: patch.title !== undefined ? normalizeTitle(patch.title, 'nombre de la lista') : current.title,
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
		await this.appendOplog('list', id, 'upsert', updated, now);
		return updated;
	}

	async deleteTaskList(id: string): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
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
				await this.appendOplog('task', row.id, 'delete', { id: row.id, deletedAt: now }, now);
			}
			for (const row of unlinkedTaskRows) {
				if (deletedSet.has(row.id)) continue;
				const updatedTask: Task = { ...mapTask(row), linkedListId: null, updatedAt: now };
				await this.appendOplog('task', updatedTask.id, 'upsert', updatedTask, now);
			}
			await this.appendOplog('list', id, 'delete', { id, deletedAt: now }, now);
		});
	}

	async restoreTaskList(id: string): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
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
					await this.appendOplog('task', taskRow.id, 'upsert', mapTask(taskRow), now);
				}
			}
			const updatedRows = await db.select<ListRow[]>('SELECT * FROM lists WHERE id = $1', [id]);
			if (updatedRows.length > 0) {
				await this.appendOplog('list', id, 'upsert', mapList(updatedRows[0]), now);
			}
		});
	}

	async getTaskById(id: string): Promise<Task | null> {
		const db = this.requireDb();
		const rows = await db.select<TaskRow[]>(
			'SELECT * FROM tasks WHERE id = $1 AND deleted_at IS NULL',
			[id]
		);
		return rows.length > 0 ? mapTask(rows[0]) : null;
	}

	async listTasksForWeek(startDate: string, endDate: string): Promise<Task[]> {
		const db = this.requireDb();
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
	}

	async listTasksForLists(listIds: string[]): Promise<Task[]> {
		if (listIds.length === 0) return [];
		const db = this.requireDb();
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
	}

	async listScheduledDatesInRange(startDate: string, endDate: string): Promise<string[]> {
		const db = this.requireDb();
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
	}

	async createTask(input: CreateTaskInput): Promise<Task> {
		const db = this.requireDb();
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

		const parentTask = parentId ? await this.getTaskById(parentId) : null;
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
			sortOrder = await this.nextSortOrder('tasks', 'deleted_at IS NULL AND parent_id = $1', [parentId]);
		} else if (listId) {
			sortOrder = await this.nextSortOrder('tasks', 'deleted_at IS NULL AND parent_id IS NULL AND list_id = $1', [
				listId
			]);
		} else if (scheduledDate) {
			sortOrder = await this.nextSortOrder(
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
		await this.appendOplog('task', id, 'upsert', created, now);
		return created;
	}

	async updateTask(id: string, patch: UpdateTaskInput): Promise<Task> {
		const db = this.requireDb();
		const current = await this.getTaskById(id);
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

		const parentTask = next.parentId ? await this.getTaskById(next.parentId) : null;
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
		await this.appendOplog('task', id, 'upsert', next, next.updatedAt);
		return next;
	}

	async toggleTaskCompleted(taskId: string, completed: boolean): Promise<Task> {
		const db = this.requireDb();
		const current = await this.getTaskById(taskId);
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
		await this.appendOplog('task', taskId, 'upsert', updated, now);
		return updated;
	}

	async moveTask(taskId: string, target: MoveTaskTarget): Promise<Task> {
		const db = this.requireDb();
		const current = await this.getTaskById(taskId);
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
			parentTask = await this.getTaskById(target.parentId);
			if (!parentTask) throw new Error('La tarea padre destino no existe.');

			const sortOrder =
				target.sortOrder ??
				(await this.nextSortOrder('tasks', 'deleted_at IS NULL AND parent_id = $1', [target.parentId]));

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
				(await this.nextSortOrder(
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
				(await this.nextSortOrder(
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

		await this.appendOplog('task', taskId, 'upsert', next, now);
		return next;
	}

	async deleteTask(taskId: string): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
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
				await this.appendOplog('task', sub.id, 'delete', { id: sub.id, deletedAt: now }, now);
			}
			await this.appendOplog('task', taskId, 'delete', { id: taskId, deletedAt: now }, now);
		});
	}

	async restoreTask(taskId: string): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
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
					await this.appendOplog('task', sub.id, 'upsert', mapTask(sub), now);
				}
			}
			const updatedRows = await db.select<TaskRow[]>('SELECT * FROM tasks WHERE id = $1', [taskId]);
			if (updatedRows.length > 0) {
				await this.appendOplog('task', taskId, 'upsert', mapTask(updatedRows[0]), now);
			}
		});
	}

	async countOverdueTasks(todayDate: string): Promise<number> {
		const db = this.requireDb();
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
	}

	async listOverdueTasks(todayDate: string): Promise<Task[]> {
		const db = this.requireDb();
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
	}

	async rolloverOverdueTasks(todayDate: string): Promise<number> {
		return this.withWriteLock(async () => {
			const db = this.requireDb();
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
				await this.appendOplog('task', updated.id, 'upsert', updated, now);
			}
			return rows.length;
		});
	}

	async listActiveRecurrenceRules(): Promise<RecurrenceRule[]> {
		const db = this.requireDb();
		const rows = await db.select<RecurrenceRuleRow[]>(
			'SELECT * FROM recurrence_rules WHERE deleted_at IS NULL ORDER BY start_date ASC, id ASC'
		);
		return rows.map(mapRecurrenceRule);
	}

	async createRecurrenceRule(input: CreateRecurrenceRuleInput): Promise<RecurrenceRule> {
		const db = this.requireDb();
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
		await this.appendOplog('recurrence_rule', id, 'upsert', created, now);
		return created;
	}

	async updateRecurrenceRule(
		id: string,
		patch: UpdateRecurrenceRuleInput
	): Promise<RecurrenceRule> {
		const db = this.requireDb();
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
		await this.appendOplog('recurrence_rule', id, 'upsert', updated, now);
		return updated;
	}

	async deleteRecurrenceRule(id: string): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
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
				await this.appendOplog('task', updatedTask.id, 'upsert', updatedTask, now);
			}
			await this.appendOplog('recurrence_rule', id, 'delete', { id, deletedAt: now }, now);
		});
	}

	async deleteTasksForRuleFromDate(ruleId: string, fromDate: string): Promise<string[]> {
		return this.withWriteLock(async () => {
			const db = this.requireDb();
			const rows = await db.select<TaskRow[]>(
				`SELECT * FROM tasks
				 WHERE deleted_at IS NULL
				   AND parent_id IS NULL
				   AND recurrence_id = $1
				   AND occurrence_date >= $2`,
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
					await this.appendOplog('task', sub.id, 'delete', { id: sub.id, deletedAt: now }, now);
				}
				await this.appendOplog('task', id, 'delete', { id, deletedAt: now }, now);
			}
			return ids;
		});
	}

	async updateTasksForRule(ruleId: string, patch: UpdateTaskInput): Promise<void> {
		const db = this.requireDb();
		const rows = await db.select<{ id: string }[]>(
			`SELECT id FROM tasks
			 WHERE deleted_at IS NULL
			   AND parent_id IS NULL
			   AND is_skipped = 0
			   AND recurrence_id = $1`,
			[ruleId]
		);
		for (const row of rows) {
			await this.updateTask(row.id, patch);
		}
	}

	async restoreRecurrenceRule(
		ruleId: string,
		previousEndDate: string | null,
		taskIdsToRestore: string[]
	): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
			const now = nowUtcMs();
			await db.execute(
				'UPDATE recurrence_rules SET deleted_at = NULL, end_date = $1, updated_at = $2 WHERE id = $3',
				[previousEndDate, now, ruleId]
			);
			for (const taskId of taskIdsToRestore) {
				await this.restoreTask(taskId);
			}
			const ruleRows = await db.select<RecurrenceRuleRow[]>(
				'SELECT * FROM recurrence_rules WHERE id = $1',
				[ruleId]
			);
			if (ruleRows.length > 0) {
				await this.appendOplog('recurrence_rule', ruleId, 'upsert', mapRecurrenceRule(ruleRows[0]), now);
			}
		});
	}

	async materializeRecurrenceOccurrence(
		ruleId: string,
		occurrenceDate: string,
		overrides: MaterializeRecurrenceOverrides = {}
	): Promise<Task> {
		return this.withWriteLock(async () => {
			const db = this.requireDb();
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
						overrides.linkedSpaceId !== undefined ? overrides.linkedSpaceId : existing.linkedSpaceId,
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
				await this.appendOplog('task', next.id, 'upsert', next, now);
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
			const sortOrder = await this.nextSortOrder(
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
			await this.appendOplog('task', instance.id, 'upsert', instance, now);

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
					await this.appendOplog('task', subId, 'upsert', subTask, now);
				}
			}

			return instance;
		});
	}

	async exportSqliteBackup(destPath: string, preferencesJson: string | null): Promise<void> {
		const db = this.requireDb();
		if (preferencesJson !== null) {
			await this.setMeta('app_preferences_json', preferencesJson);
		} else {
			await db.execute('DELETE FROM app_meta WHERE key = $1', ['app_preferences_json']);
		}
		await db.execute('VACUUM INTO $1', [destPath]);
	}

	async closeDatabase(): Promise<void> {
		if (this.db) {
			await this.db.close();
			this.db = null;
		}
	}

	async exportBackupData(): Promise<BackupPayload> {
		const db = this.requireDb();
		const [spaceRows, listRows, taskRows, ruleRows, aiBehaviorJson, aiMemoryMarkdown] =
			await Promise.all([
				db.select<SpaceRow[]>('SELECT * FROM spaces WHERE deleted_at IS NULL ORDER BY sort_order ASC'),
				db.select<ListRow[]>('SELECT * FROM lists WHERE deleted_at IS NULL ORDER BY sort_order ASC'),
				db.select<TaskRow[]>('SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY sort_order ASC'),
				db.select<RecurrenceRuleRow[]>(
					'SELECT * FROM recurrence_rules WHERE deleted_at IS NULL ORDER BY start_date ASC'
				),
				this.getMeta('ai_behavior_json'),
				this.getMeta('ai_memory_md')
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
	}

	async importBackupData(payload: BackupPayload): Promise<ImportBackupResult> {
		return this.withWriteLock(async () => {
			const db = this.requireDb();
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
				await this.appendOplog('space', nextSpace.id, 'upsert', nextSpace, now);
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
				await this.appendOplog('list', nextList.id, 'upsert', nextList, now);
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
				await this.appendOplog('recurrence_rule', nextRule.id, 'upsert', nextRule, now);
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
				await this.appendOplog('task', nextTask.id, 'upsert', nextTask, now);
			}

			if (typeof payload.aiBehaviorJson === 'string') {
				await this.setMeta('ai_behavior_json', payload.aiBehaviorJson);
			}
			if (typeof payload.aiMemoryMarkdown === 'string') {
				await this.setMeta('ai_memory_md', payload.aiMemoryMarkdown);
			}

			return {
				spaces: payload.spaces.filter((s) => s.deletedAt === null).length,
				lists: payload.lists.filter((l) => l.deletedAt === null).length,
				tasks: orderedTasks.length
			};
		});
	}

	async search(query: string, limit = 40): Promise<SearchResults> {
		const trimmed = query.trim();
		if (!trimmed) {
			return { tasks: [], recurrenceRules: [], lists: [] };
		}

		const db = this.requireDb();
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
	}

	async clearAllData(): Promise<void> {
		await this.withWriteLock(async () => {
			const db = this.requireDb();
			const now = nowUtcMs();

			const [taskRows, ruleRows, listRows, spaceRows] = await Promise.all([
				db.select<{ id: string }[]>('SELECT id FROM tasks WHERE deleted_at IS NULL'),
				db.select<{ id: string }[]>('SELECT id FROM recurrence_rules WHERE deleted_at IS NULL'),
				db.select<{ id: string }[]>('SELECT id FROM lists WHERE deleted_at IS NULL'),
				db.select<{ id: string }[]>('SELECT id FROM spaces WHERE deleted_at IS NULL')
			]);

			await db.execute('UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL', [
				now
			]);
			await db.execute(
				'UPDATE recurrence_rules SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL',
				[now]
			);
			await db.execute('UPDATE lists SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL', [
				now
			]);
			await db.execute(
				'UPDATE spaces SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL',
				[now]
			);

			for (const r of taskRows) {
				await this.appendOplog('task', r.id, 'delete', { id: r.id, deletedAt: now }, now);
			}
			for (const r of ruleRows) {
				await this.appendOplog('recurrence_rule', r.id, 'delete', { id: r.id, deletedAt: now }, now);
			}
			for (const r of listRows) {
				await this.appendOplog('list', r.id, 'delete', { id: r.id, deletedAt: now }, now);
			}
			for (const r of spaceRows) {
				await this.appendOplog('space', r.id, 'delete', { id: r.id, deletedAt: now }, now);
			}
		});
	}

	async getDeviceId(): Promise<string> {
		return this.deviceId;
	}

	async getMeta(key: string): Promise<string | null> {
		const db = this.requireDb();
		const rows = await db.select<{ value: string }[]>(
			'SELECT value FROM app_meta WHERE key = $1',
			[key]
		);
		return rows[0]?.value ?? null;
	}

	async setMeta(key: string, value: string): Promise<void> {
		const db = this.requireDb();
		const now = nowUtcMs();
		await db.execute(
			`INSERT INTO app_meta (key, value, updated_at)
			 VALUES ($1, $2, $3)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
			[key, value, now]
		);
	}

	async listPendingSyncOps(limit = 500): Promise<SyncOp[]> {
		const db = this.requireDb();
		const rows = await db.select<{
			op_id: string;
			entity: SyncEntityType;
			entity_id: string;
			action: SyncOpAction;
			payload_json: string;
			hlc_timestamp: string;
			device_id: string;
			synced_at: number | null;
		}[]>(
			`SELECT * FROM sync_oplog
			 WHERE synced_at IS NULL
			 ORDER BY hlc_timestamp ASC, op_id ASC
			 LIMIT $1`,
			[limit]
		);
		return rows.map((r) => ({
			opId: r.op_id,
			entity: r.entity,
			entityId: r.entity_id,
			action: r.action,
			payloadJson: r.payload_json,
			hlcTimestamp: r.hlc_timestamp,
			deviceId: r.device_id,
			syncedAt: r.synced_at
		}));
	}

	async countPendingSyncOps(): Promise<number> {
		const db = this.requireDb();
		const rows = await db.select<{ cnt: number }[]>(
			'SELECT COUNT(*) AS cnt FROM sync_oplog WHERE synced_at IS NULL'
		);
		return rows[0]?.cnt ?? 0;
	}

	async markSyncOpsSynced(opIds: string[], syncedAt: number): Promise<void> {
		if (opIds.length === 0) return;
		await this.withWriteLock(async () => {
			const db = this.requireDb();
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
	}

	private async rowExists(table: 'spaces' | 'lists' | 'recurrence_rules' | 'tasks', id: string): Promise<boolean> {
		const db = this.requireDb();
		const rows = await db.select<{ id: string }[]>(`SELECT id FROM ${table} WHERE id = $1 LIMIT 1`, [id]);
		return rows.length > 0;
	}

	private async upsertRemoteSpace(space: Space): Promise<boolean> {
		const db = this.requireDb();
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
	}

	private async upsertRemoteList(list: TaskList): Promise<boolean> {
		const db = this.requireDb();
		const existing = await db.select<{ updated_at: number }[]>(
			'SELECT updated_at FROM lists WHERE id = $1',
			[list.id]
		);
		if (existing.length > 0 && existing[0].updated_at > list.updatedAt) {
			return false;
		}
		const spaceId =
			list.spaceId && (await this.rowExists('spaces', list.spaceId)) ? list.spaceId : null;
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
	}

	private async upsertRemoteRecurrenceRule(rule: RecurrenceRule): Promise<boolean> {
		const db = this.requireDb();
		const existing = await db.select<{ updated_at: number }[]>(
			'SELECT updated_at FROM recurrence_rules WHERE id = $1',
			[rule.id]
		);
		if (existing.length > 0 && existing[0].updated_at > rule.updatedAt) {
			return false;
		}
		const linkedListId =
			rule.linkedListId && (await this.rowExists('lists', rule.linkedListId))
				? rule.linkedListId
				: null;
		const linkedSpaceId =
			!linkedListId && rule.linkedSpaceId && (await this.rowExists('spaces', rule.linkedSpaceId))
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
	}

	private async upsertRemoteTask(task: Task): Promise<boolean> {
		const db = this.requireDb();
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
		if (task.listId && !(await this.rowExists('lists', task.listId))) {
			return false;
		}
		const linkedListId =
			task.linkedListId && (await this.rowExists('lists', task.linkedListId))
				? task.linkedListId
				: null;
		const linkedSpaceId =
			!linkedListId && task.linkedSpaceId && (await this.rowExists('spaces', task.linkedSpaceId))
				? task.linkedSpaceId
				: null;
		const recurrenceId =
			task.recurrenceId && (await this.rowExists('recurrence_rules', task.recurrenceId))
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
		validateTaskInvariants(sanitized, parentTask);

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
				await db.execute(
					'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE id = $2',
					[sanitized.updatedAt, conflict.id]
				);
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
	}

	private async softDeleteRemoteRow(
		table: 'spaces' | 'lists' | 'recurrence_rules' | 'tasks',
		id: string,
		deletedAt: number
	): Promise<boolean> {
		const db = this.requireDb();
		const res = await db.execute(
			`UPDATE ${table} SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND updated_at <= $1`,
			[deletedAt, id]
		);
		return (res.rowsAffected ?? 0) > 0;
	}

	async applyRemoteSyncOps(ops: SyncOp[]): Promise<number> {
		if (ops.length === 0) return 0;

		return this.withWriteLock(async () => {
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
					if (await this.softDeleteRemoteRow(table, op.entityId, deletedAt)) {
						applied++;
					}
					continue;
				}

				if (op.entity === 'space') {
					if (await this.upsertRemoteSpace(payload as unknown as Space)) applied++;
				} else if (op.entity === 'list') {
					if (await this.upsertRemoteList(payload as unknown as TaskList)) applied++;
				} else if (op.entity === 'recurrence_rule') {
					if (await this.upsertRemoteRecurrenceRule(payload as unknown as RecurrenceRule)) applied++;
				} else if (op.entity === 'task') {
					if (await this.upsertRemoteTask(payload as unknown as Task)) applied++;
				}
			}

			return applied;
		});
	}

	async exportSyncSnapshot(): Promise<SyncSnapshotPayload> {
		const db = this.requireDb();
		const [spaceRows, listRows, ruleRows, taskRows] = await Promise.all([
			db.select<SpaceRow[]>('SELECT * FROM spaces ORDER BY sort_order ASC'),
			db.select<ListRow[]>('SELECT * FROM lists ORDER BY sort_order ASC'),
			db.select<RecurrenceRuleRow[]>('SELECT * FROM recurrence_rules ORDER BY start_date ASC'),
			db.select<TaskRow[]>('SELECT * FROM tasks ORDER BY sort_order ASC')
		]);
		return {
			version: 1,
			deviceId: this.deviceId,
			exportedAt: nowUtcMs(),
			spaces: spaceRows.map(mapSpace),
			lists: listRows.map(mapList),
			recurrenceRules: ruleRows.map(mapRecurrenceRule),
			tasks: taskRows.map(mapTask)
		};
	}

	async applySyncSnapshot(snapshot: SyncSnapshotPayload): Promise<number> {
		return this.withWriteLock(async () => {
			let applied = 0;
			for (const space of snapshot.spaces ?? []) {
				if (await this.upsertRemoteSpace(space)) applied++;
			}
			for (const list of snapshot.lists ?? []) {
				if (await this.upsertRemoteList(list)) applied++;
			}
			for (const rule of snapshot.recurrenceRules ?? []) {
				if (await this.upsertRemoteRecurrenceRule(rule)) applied++;
			}
			const tasks = snapshot.tasks ?? [];
			for (const task of tasks.filter((t) => t.parentId === null)) {
				if (await this.upsertRemoteTask(task)) applied++;
			}
			for (const task of tasks.filter((t) => t.parentId !== null)) {
				if (await this.upsertRemoteTask(task)) applied++;
			}
			return applied;
		});
	}
}

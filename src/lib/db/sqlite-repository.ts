import type Database from '@tauri-apps/plugin-sql';
import type { BackupPayload, ImportBackupResult } from '$lib/domain/backup';
import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import type {
	RecurrenceRule,
	Space,
	SyncEntityType,
	SyncOp,
	SyncOpAction,
	Task,
	TaskList
} from '$lib/domain/types';
import type {
	CreateListInput,
	CreateRecurrenceRuleInput,
	CreateSpaceInput,
	CreateTaskInput,
	DbRepository,
	MaterializeRecurrenceOverrides,
	MoveTaskTarget,
	SearchResults,
	SyncSnapshotPayload,
	UpdateListInput,
	UpdateRecurrenceRuleInput,
	UpdateSpaceInput,
	UpdateTaskInput
} from './index';
import { createSqliteBackupOps } from './sqlite/backup';
import type { SqliteContext } from './sqlite/context';
import { createSqliteRecurrenceOps } from './sqlite/recurrence';
import { createSqliteSpacesListsOps } from './sqlite/spaces-lists';
import { createSqliteSyncOps } from './sqlite/sync';
import { createSqliteTasksOps } from './sqlite/tasks';

const DB_URL = 'sqlite:weektodo.db';

export class SqliteRepository implements DbRepository {
	private db: Database | null = null;
	private deviceId = 'local-device';
	private txDepth = 0;
	private txQueue: Promise<void> = Promise.resolve();

	private readonly spacesListsOps: ReturnType<typeof createSqliteSpacesListsOps>;
	private readonly tasksOps: ReturnType<typeof createSqliteTasksOps>;
	private readonly recurrenceOps: ReturnType<typeof createSqliteRecurrenceOps>;
	private readonly syncOps: ReturnType<typeof createSqliteSyncOps>;
	private readonly backupOps: ReturnType<typeof createSqliteBackupOps>;

	constructor(db?: Database, deviceId?: string) {
		if (db) this.db = db;
		if (deviceId) this.deviceId = deviceId;

		const ctx: SqliteContext = {
			requireDb: () => this.requireDb(),
			withWriteLock: (fn) => this.withWriteLock(fn),
			appendOplog: (entity, entityId, action, payload, ts) =>
				this.appendOplog(entity, entityId, action, payload, ts),
			nextSortOrder: (table, whereSql, params) => this.nextSortOrder(table, whereSql, params),
			getDeviceId: () => this.deviceId
		};

		this.spacesListsOps = createSqliteSpacesListsOps(ctx);
		this.tasksOps = createSqliteTasksOps(ctx);
		this.recurrenceOps = createSqliteRecurrenceOps(ctx, this.tasksOps);
		this.syncOps = createSqliteSyncOps(ctx);
		this.backupOps = createSqliteBackupOps(ctx, this.syncOps);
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

	private async nextSortOrder(
		table: 'spaces' | 'lists' | 'tasks',
		whereSql: string,
		params: unknown[]
	): Promise<number> {
		const db = this.requireDb();
		const rows = await db.select<{ max_order: number | null }[]>(
			`SELECT MAX(sort_order) AS max_order FROM ${table} WHERE ${whereSql}`,
			params
		);
		const currentMax = rows[0]?.max_order;
		return typeof currentMax === 'number' ? currentMax + 1000 : 1000;
	}

	listSpaces(): Promise<Space[]> {
		return this.spacesListsOps.listSpaces();
	}
	listArchivedSpaces(): Promise<Space[]> {
		return this.spacesListsOps.listArchivedSpaces();
	}
	createSpace(input: CreateSpaceInput): Promise<Space> {
		return this.spacesListsOps.createSpace(input);
	}
	updateSpace(id: string, patch: UpdateSpaceInput): Promise<Space> {
		return this.spacesListsOps.updateSpace(id, patch);
	}
	deleteSpace(id: string): Promise<void> {
		return this.spacesListsOps.deleteSpace(id);
	}
	restoreSpace(id: string): Promise<void> {
		return this.spacesListsOps.restoreSpace(id);
	}

	listTaskLists(spaceId: string | null = null): Promise<TaskList[]> {
		return this.spacesListsOps.listTaskLists(spaceId);
	}
	listAllTaskLists(): Promise<TaskList[]> {
		return this.spacesListsOps.listAllTaskLists();
	}
	listArchivedTaskLists(): Promise<TaskList[]> {
		return this.spacesListsOps.listArchivedTaskLists();
	}
	createTaskList(input: CreateListInput): Promise<TaskList> {
		return this.spacesListsOps.createTaskList(input);
	}
	updateTaskList(id: string, patch: UpdateListInput): Promise<TaskList> {
		return this.spacesListsOps.updateTaskList(id, patch);
	}
	deleteTaskList(id: string): Promise<void> {
		return this.spacesListsOps.deleteTaskList(id);
	}
	restoreTaskList(id: string): Promise<void> {
		return this.spacesListsOps.restoreTaskList(id);
	}

	getTaskById(id: string): Promise<Task | null> {
		return this.tasksOps.getTaskById(id);
	}
	listTasksForWeek(startDate: string, endDate: string): Promise<Task[]> {
		return this.tasksOps.listTasksForWeek(startDate, endDate);
	}
	listTasksForLists(listIds: string[]): Promise<Task[]> {
		return this.tasksOps.listTasksForLists(listIds);
	}
	listScheduledDatesInRange(startDate: string, endDate: string): Promise<string[]> {
		return this.tasksOps.listScheduledDatesInRange(startDate, endDate);
	}
	createTask(input: CreateTaskInput): Promise<Task> {
		return this.tasksOps.createTask(input);
	}
	updateTask(id: string, patch: UpdateTaskInput): Promise<Task> {
		return this.tasksOps.updateTask(id, patch);
	}
	toggleTaskCompleted(taskId: string, completed: boolean): Promise<Task> {
		return this.tasksOps.toggleTaskCompleted(taskId, completed);
	}
	moveTask(taskId: string, target: MoveTaskTarget): Promise<Task> {
		return this.tasksOps.moveTask(taskId, target);
	}
	deleteTask(taskId: string): Promise<void> {
		return this.tasksOps.deleteTask(taskId);
	}
	restoreTask(taskId: string): Promise<void> {
		return this.tasksOps.restoreTask(taskId);
	}
	countOverdueTasks(todayDate: string): Promise<number> {
		return this.tasksOps.countOverdueTasks(todayDate);
	}
	listOverdueTasks(todayDate: string): Promise<Task[]> {
		return this.tasksOps.listOverdueTasks(todayDate);
	}
	rolloverOverdueTasks(todayDate: string): Promise<number> {
		return this.tasksOps.rolloverOverdueTasks(todayDate);
	}

	listActiveRecurrenceRules(): Promise<RecurrenceRule[]> {
		return this.recurrenceOps.listActiveRecurrenceRules();
	}
	createRecurrenceRule(input: CreateRecurrenceRuleInput): Promise<RecurrenceRule> {
		return this.recurrenceOps.createRecurrenceRule(input);
	}
	updateRecurrenceRule(id: string, patch: UpdateRecurrenceRuleInput): Promise<RecurrenceRule> {
		return this.recurrenceOps.updateRecurrenceRule(id, patch);
	}
	deleteRecurrenceRule(id: string): Promise<void> {
		return this.recurrenceOps.deleteRecurrenceRule(id);
	}
	deleteTasksForRuleFromDate(ruleId: string, fromDate: string): Promise<string[]> {
		return this.recurrenceOps.deleteTasksForRuleFromDate(ruleId, fromDate);
	}
	updateTasksForRule(ruleId: string, patch: UpdateTaskInput): Promise<void> {
		return this.recurrenceOps.updateTasksForRule(ruleId, patch);
	}
	restoreRecurrenceRule(
		ruleId: string,
		previousEndDate: string | null,
		taskIdsToRestore: string[]
	): Promise<void> {
		return this.recurrenceOps.restoreRecurrenceRule(ruleId, previousEndDate, taskIdsToRestore);
	}
	materializeRecurrenceOccurrence(
		ruleId: string,
		occurrenceDate: string,
		overrides: MaterializeRecurrenceOverrides = {}
	): Promise<Task> {
		return this.recurrenceOps.materializeRecurrenceOccurrence(ruleId, occurrenceDate, overrides);
	}

	exportSqliteBackup(destPath: string, preferencesJson: string | null): Promise<void> {
		return this.backupOps.exportSqliteBackup(destPath, preferencesJson);
	}
	async closeDatabase(): Promise<void> {
		if (this.db) {
			await this.db.close();
			this.db = null;
		}
	}
	exportBackupData(): Promise<BackupPayload> {
		return this.backupOps.exportBackupData();
	}
	importBackupData(payload: BackupPayload): Promise<ImportBackupResult> {
		return this.backupOps.importBackupData(payload);
	}
	search(query: string, limit = 40): Promise<SearchResults> {
		return this.backupOps.search(query, limit);
	}
	clearAllData(): Promise<void> {
		return this.backupOps.clearAllData();
	}

	async getDeviceId(): Promise<string> {
		return this.deviceId;
	}
	getMeta(key: string): Promise<string | null> {
		return this.syncOps.getMeta(key);
	}
	setMeta(key: string, value: string): Promise<void> {
		return this.syncOps.setMeta(key, value);
	}
	listPendingSyncOps(limit = 500): Promise<SyncOp[]> {
		return this.syncOps.listPendingSyncOps(limit);
	}
	countPendingSyncOps(): Promise<number> {
		return this.syncOps.countPendingSyncOps();
	}
	markSyncOpsSynced(opIds: string[], syncedAt: number): Promise<void> {
		return this.syncOps.markSyncOpsSynced(opIds, syncedAt);
	}
	applyRemoteSyncOps(ops: SyncOp[]): Promise<number> {
		return this.syncOps.applyRemoteSyncOps(ops);
	}
	exportSyncSnapshot(): Promise<SyncSnapshotPayload> {
		return this.syncOps.exportSyncSnapshot();
	}
	applySyncSnapshot(snapshot: SyncSnapshotPayload): Promise<number> {
		return this.syncOps.applySyncSnapshot(snapshot);
	}
}

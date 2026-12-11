import type { BackupPayload, ImportBackupResult } from '$lib/domain/backup';
import { uuidv7 } from '$lib/domain/id';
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
import { createLocalBackupSyncOps } from './local/backup-sync';
import type { LocalContext, LocalState } from './local/context';
import { createLocalRecurrenceOps } from './local/recurrence';
import { createLocalSpacesListsOps } from './local/spaces-lists';
import { createLocalTasksOps } from './local/tasks';

const STORAGE_KEY = 'weektodo_v3_local_db';

function createEmptyState(): LocalState {
	return {
		deviceId: uuidv7(),
		spaces: [],
		lists: [],
		tasks: [],
		recurrenceRules: [],
		oplog: [],
		meta: {}
	};
}

export class LocalRepository implements DbRepository {
	private state: LocalState = createEmptyState();
	private readonly spacesListsOps: ReturnType<typeof createLocalSpacesListsOps>;
	private readonly tasksOps: ReturnType<typeof createLocalTasksOps>;
	private readonly recurrenceOps: ReturnType<typeof createLocalRecurrenceOps>;
	private readonly backupSyncOps: ReturnType<typeof createLocalBackupSyncOps>;

	constructor() {
		const ctx: LocalContext = {
			getState: () => this.state,
			persist: () => this.persist(),
			recordOp: (entity, entityId, action, payload, ts) =>
				this.recordOp(entity, entityId, action, payload, ts),
			nextOrder: (items) => this.nextOrder(items)
		};
		this.spacesListsOps = createLocalSpacesListsOps(ctx);
		this.tasksOps = createLocalTasksOps(ctx);
		this.recurrenceOps = createLocalRecurrenceOps(ctx, this.tasksOps);
		this.backupSyncOps = createLocalBackupSyncOps(ctx);
	}

	async init(): Promise<void> {
		if (typeof localStorage === 'undefined') {
			this.state = createEmptyState();
			return;
		}
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) {
			this.state = createEmptyState();
			this.persist();
			return;
		}
		try {
			const parsed = JSON.parse(raw) as Partial<LocalState>;
			this.state = {
				deviceId: parsed.deviceId ?? uuidv7(),
				spaces: parsed.spaces ?? [],
				lists: parsed.lists ?? [],
				tasks: parsed.tasks ?? [],
				recurrenceRules: parsed.recurrenceRules ?? [],
				oplog: parsed.oplog ?? [],
				meta: parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {}
			};
		} catch {
			this.state = createEmptyState();
			this.persist();
		}
	}

	private persist(): void {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
		}
	}

	private recordOp(
		entity: SyncEntityType,
		entityId: string,
		action: SyncOpAction,
		payload: unknown,
		ts: number
	): void {
		this.state.oplog.push({
			opId: uuidv7(),
			entity,
			entityId,
			action,
			payloadJson: JSON.stringify(payload),
			hlcTimestamp: `${ts}:0:${this.state.deviceId}`,
			deviceId: this.state.deviceId,
			syncedAt: null
		});
	}

	private nextOrder(items: { sortOrder: number }[]): number {
		if (items.length === 0) return 1000;
		return Math.max(...items.map((i) => i.sortOrder)) + 1000;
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

	async exportSqliteBackup(_destPath: string, _preferencesJson: string | null): Promise<void> {
		throw new Error('La exportación SQLite solo está disponible en la app de escritorio.');
	}
	async closeDatabase(): Promise<void> {}
	exportBackupData(): Promise<BackupPayload> {
		return this.backupSyncOps.exportBackupData();
	}
	importBackupData(payload: BackupPayload): Promise<ImportBackupResult> {
		return this.backupSyncOps.importBackupData(payload);
	}
	search(query: string, limit = 40): Promise<SearchResults> {
		return this.backupSyncOps.search(query, limit);
	}
	clearAllData(): Promise<void> {
		return this.backupSyncOps.clearAllData();
	}
	async getDeviceId(): Promise<string> {
		return this.state.deviceId;
	}
	getMeta(key: string): Promise<string | null> {
		return this.backupSyncOps.getMeta(key);
	}
	setMeta(key: string, value: string): Promise<void> {
		return this.backupSyncOps.setMeta(key, value);
	}
	listPendingSyncOps(limit = 500): Promise<SyncOp[]> {
		return this.backupSyncOps.listPendingSyncOps(limit);
	}
	countPendingSyncOps(): Promise<number> {
		return this.backupSyncOps.countPendingSyncOps();
	}
	markSyncOpsSynced(opIds: string[], syncedAt: number): Promise<void> {
		return this.backupSyncOps.markSyncOpsSynced(opIds, syncedAt);
	}
	applyRemoteSyncOps(ops: SyncOp[]): Promise<number> {
		return this.backupSyncOps.applyRemoteSyncOps(ops);
	}
	exportSyncSnapshot(): Promise<SyncSnapshotPayload> {
		return this.backupSyncOps.exportSyncSnapshot();
	}
	applySyncSnapshot(snapshot: SyncSnapshotPayload): Promise<number> {
		return this.backupSyncOps.applySyncSnapshot(snapshot);
	}
}

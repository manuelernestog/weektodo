import type { BackupPayload, ImportBackupResult } from '$lib/domain/backup';
import type { RecurrenceRule, Space, SyncOp, Task, TaskKind, TaskList } from '$lib/domain/types';

export interface CreateSpaceInput {
	title: string;
	color?: string | null;
	icon?: string | null;
}

export interface UpdateSpaceInput {
	title?: string;
	color?: string | null;
	icon?: string | null;
	sortOrder?: number;
	isArchived?: boolean;
}

export interface CreateListInput {
	spaceId?: string | null;
	title: string;
	description?: string | null;
	color?: string | null;
	icon?: string | null;
	dueDate?: string | null;
}

export interface UpdateListInput {
	spaceId?: string | null;
	title?: string;
	description?: string | null;
	color?: string | null;
	icon?: string | null;
	dueDate?: string | null;
	sortOrder?: number;
	isArchived?: boolean;
}

export interface CreateTaskInput {
	kind?: TaskKind;
	title: string;
	notes?: string | null;
	parentId?: string | null;
	listId?: string | null;
	scheduledDate?: string | null;
	startMinute?: number | null;
	durationMinutes?: number | null;
	color?: string | null;
	reminderAt?: number | null;
	linkedListId?: string | null;
	linkedSpaceId?: string | null;
}

export interface UpdateTaskInput {
	title?: string;
	notes?: string | null;
	color?: string | null;
	startMinute?: number | null;
	durationMinutes?: number | null;
	reminderAt?: number | null;
	linkedListId?: string | null;
	linkedSpaceId?: string | null;
	recurrenceId?: string | null;
	occurrenceDate?: string | null;
	isSkipped?: boolean;
	sortOrder?: number;
}

export interface CreateRecurrenceRuleInput {
	kind?: TaskKind;
	title: string;
	notes?: string | null;
	rrule: string;
	startDate: string;
	endDate?: string | null;
	startMinute?: number | null;
	durationMinutes?: number | null;
	color?: string | null;
	reminderOffsetMinutes?: number | null;
	linkedListId?: string | null;
	linkedSpaceId?: string | null;
	subtaskTemplates?: string[];
}

export interface UpdateRecurrenceRuleInput {
	title?: string;
	notes?: string | null;
	rrule?: string;
	startDate?: string;
	endDate?: string | null;
	startMinute?: number | null;
	durationMinutes?: number | null;
	color?: string | null;
	reminderOffsetMinutes?: number | null;
	linkedListId?: string | null;
	linkedSpaceId?: string | null;
	subtaskTemplates?: string[];
}

export interface MaterializeRecurrenceOverrides {
	title?: string;
	notes?: string | null;
	completed?: boolean;
	startMinute?: number | null;
	durationMinutes?: number | null;
	color?: string | null;
	reminderAt?: number | null;
	linkedListId?: string | null;
	linkedSpaceId?: string | null;
	isSkipped?: boolean;
}

export interface SearchTaskMatch {
	task: Task;
	parentTask: Task | null;
}

export interface SearchResults {
	tasks: SearchTaskMatch[];
	recurrenceRules: RecurrenceRule[];
	lists: TaskList[];
}

export type MoveTaskTarget =
	| {
			type: 'list';
			listId: string;
			sortOrder?: number;
	  }
	| {
			type: 'day';
			scheduledDate: string;
			startMinute?: number | null;
			durationMinutes?: number | null;
			sortOrder?: number;
	  }
	| {
			type: 'subtask';
			parentId: string;
			sortOrder?: number;
	  };

export interface DbRepository {
	init(): Promise<void>;
	listSpaces(): Promise<Space[]>;
	listArchivedSpaces(): Promise<Space[]>;
	createSpace(input: CreateSpaceInput): Promise<Space>;
	updateSpace(id: string, patch: UpdateSpaceInput): Promise<Space>;
	deleteSpace(id: string): Promise<void>;
	restoreSpace(id: string): Promise<void>;

	listTaskLists(spaceId?: string | null): Promise<TaskList[]>;
	listAllTaskLists(): Promise<TaskList[]>;
	listArchivedTaskLists(): Promise<TaskList[]>;
	createTaskList(input: CreateListInput): Promise<TaskList>;
	updateTaskList(id: string, patch: UpdateListInput): Promise<TaskList>;
	deleteTaskList(id: string): Promise<void>;
	restoreTaskList(id: string): Promise<void>;

	getTaskById(id: string): Promise<Task | null>;
	listTasksForWeek(startDate: string, endDate: string): Promise<Task[]>;
	listTasksForLists(listIds: string[]): Promise<Task[]>;
	listScheduledDatesInRange(startDate: string, endDate: string): Promise<string[]>;
	createTask(input: CreateTaskInput): Promise<Task>;
	updateTask(id: string, patch: UpdateTaskInput): Promise<Task>;
	toggleTaskCompleted(taskId: string, completed: boolean): Promise<Task>;
	moveTask(taskId: string, target: MoveTaskTarget): Promise<Task>;
	deleteTask(taskId: string): Promise<void>;
	restoreTask(taskId: string): Promise<void>;
	countOverdueTasks(todayDate: string): Promise<number>;
	listOverdueTasks(todayDate: string): Promise<Task[]>;
	rolloverOverdueTasks(todayDate: string): Promise<number>;
	exportBackupData(): Promise<BackupPayload>;
	importBackupData(payload: BackupPayload): Promise<ImportBackupResult>;
	exportSqliteBackup(destPath: string, preferencesJson: string | null): Promise<void>;
	closeDatabase(): Promise<void>;

	listActiveRecurrenceRules(): Promise<RecurrenceRule[]>;
	createRecurrenceRule(input: CreateRecurrenceRuleInput): Promise<RecurrenceRule>;
	updateRecurrenceRule(id: string, patch: UpdateRecurrenceRuleInput): Promise<RecurrenceRule>;
	deleteRecurrenceRule(id: string): Promise<void>;
	deleteTasksForRuleFromDate(ruleId: string, fromDate: string): Promise<string[]>;
	updateTasksForRule(ruleId: string, patch: UpdateTaskInput): Promise<void>;
	restoreRecurrenceRule(
		ruleId: string,
		previousEndDate: string | null,
		taskIdsToRestore: string[]
	): Promise<void>;
	materializeRecurrenceOccurrence(
		ruleId: string,
		occurrenceDate: string,
		overrides?: MaterializeRecurrenceOverrides
	): Promise<Task>;
	search(query: string, limit?: number): Promise<SearchResults>;
	clearAllData(): Promise<void>;

	getDeviceId(): Promise<string>;
	getMeta(key: string): Promise<string | null>;
	setMeta(key: string, value: string): Promise<void>;
	listPendingSyncOps(limit?: number): Promise<SyncOp[]>;
	countPendingSyncOps(): Promise<number>;
	markSyncOpsSynced(opIds: string[], syncedAt: number): Promise<void>;
	applyRemoteSyncOps(ops: SyncOp[]): Promise<number>;
	exportSyncSnapshot(): Promise<SyncSnapshotPayload>;
	applySyncSnapshot(snapshot: SyncSnapshotPayload): Promise<number>;
}

export interface SyncSnapshotPayload {
	version: 1;
	deviceId: string;
	exportedAt: number;
	spaces: Space[];
	lists: TaskList[];
	recurrenceRules: RecurrenceRule[];
	tasks: Task[];
}

export function isTauriRuntime(): boolean {
	return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function createRepository(): Promise<DbRepository> {
	if (isTauriRuntime()) {
		const { SqliteRepository } = await import('./sqlite-repository');
		const repo = new SqliteRepository();
		await repo.init();
		return repo;
	}

	const { LocalRepository } = await import('./local-repository');
	const repo = new LocalRepository();
	await repo.init();
	return repo;
}

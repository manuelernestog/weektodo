import {
	createRepository,
	type CreateListInput,
	type CreateRecurrenceRuleInput,
	type CreateSpaceInput,
	type CreateTaskInput,
	type DbRepository,
	type MaterializeRecurrenceOverrides,
	type MoveTaskTarget,
	type SearchResults,
	type SyncSnapshotPayload,
	type UpdateListInput,
	type UpdateRecurrenceRuleInput,
	type UpdateSpaceInput,
	type UpdateTaskInput
} from '$lib/db';
import type { BackupPayload, ImportBackupResult } from '$lib/domain/backup';
import type { RecurrenceRule, Space, SyncOp, Task, TaskList } from '$lib/domain/types';

export interface CommandContext {
	getRepo: () => Promise<DbRepository>;
	onMutation?: () => void;
	onClose?: () => void;
}

export interface AppCommands {
	init(): Promise<void>;

	listSpaces(): Promise<Space[]>;
	listArchivedSpaces(): Promise<Space[]>;
	createSpace(input: CreateSpaceInput): Promise<Space>;
	updateSpace(id: string, patch: UpdateSpaceInput): Promise<Space>;
	deleteSpace(id: string): Promise<void>;
	restoreSpace(id: string): Promise<void>;

	listLists(spaceId?: string | null): Promise<TaskList[]>;
	listAllLists(): Promise<TaskList[]>;
	listArchivedLists(): Promise<TaskList[]>;
	createList(input: CreateListInput): Promise<TaskList>;
	updateList(id: string, patch: UpdateListInput): Promise<TaskList>;
	deleteList(id: string): Promise<void>;
	restoreList(id: string): Promise<void>;

	getTaskById(id: string): Promise<Task | null>;
	listWeekTasks(startDate: string, endDate: string): Promise<Task[]>;
	listTasksForLists(listIds: string[]): Promise<Task[]>;
	listScheduledDatesInRange(startDate: string, endDate: string): Promise<string[]>;

	createTask(input: CreateTaskInput): Promise<Task>;
	updateTask(id: string, patch: UpdateTaskInput): Promise<Task>;
	toggleTask(taskId: string, completed: boolean): Promise<Task>;
	moveTask(taskId: string, target: MoveTaskTarget): Promise<Task>;
	deleteTask(taskId: string): Promise<void>;
	restoreTask(taskId: string): Promise<void>;
	countOverdueTasks(todayDate: string): Promise<number>;
	listOverdueTasks(todayDate: string): Promise<Task[]>;
	rolloverOverdueTasks(todayDate: string): Promise<number>;
	exportBackup(): Promise<BackupPayload>;
	importBackup(payload: BackupPayload): Promise<ImportBackupResult>;
	exportSqliteBackup(destPath: string, preferencesJson: string | null): Promise<void>;
	closeDatabase(): Promise<void>;

	listRecurrenceRules(): Promise<RecurrenceRule[]>;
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

export function createCommandBus(ctx: CommandContext): AppCommands {
	const mutate = async <T>(fn: () => Promise<T>): Promise<T> => {
		const result = await fn();
		ctx.onMutation?.();
		return result;
	};

	return {
		init: async () => {
			await ctx.getRepo();
		},

		listSpaces: async () => (await ctx.getRepo()).listSpaces(),
		listArchivedSpaces: async () => (await ctx.getRepo()).listArchivedSpaces(),
		createSpace: async (input) => mutate(async () => (await ctx.getRepo()).createSpace(input)),
		updateSpace: async (id, patch) => mutate(async () => (await ctx.getRepo()).updateSpace(id, patch)),
		deleteSpace: async (id) => mutate(async () => (await ctx.getRepo()).deleteSpace(id)),
		restoreSpace: async (id) => mutate(async () => (await ctx.getRepo()).restoreSpace(id)),

		listLists: async (spaceId = null) => (await ctx.getRepo()).listTaskLists(spaceId),
		listAllLists: async () => (await ctx.getRepo()).listAllTaskLists(),
		listArchivedLists: async () => (await ctx.getRepo()).listArchivedTaskLists(),
		createList: async (input) => mutate(async () => (await ctx.getRepo()).createTaskList(input)),
		updateList: async (id, patch) =>
			mutate(async () => (await ctx.getRepo()).updateTaskList(id, patch)),
		deleteList: async (id) => mutate(async () => (await ctx.getRepo()).deleteTaskList(id)),
		restoreList: async (id) => mutate(async () => (await ctx.getRepo()).restoreTaskList(id)),

		getTaskById: async (id) => (await ctx.getRepo()).getTaskById(id),
		listWeekTasks: async (startDate, endDate) =>
			(await ctx.getRepo()).listTasksForWeek(startDate, endDate),
		listTasksForLists: async (listIds) => (await ctx.getRepo()).listTasksForLists(listIds),
		listScheduledDatesInRange: async (startDate, endDate) =>
			(await ctx.getRepo()).listScheduledDatesInRange(startDate, endDate),

		createTask: async (input) => mutate(async () => (await ctx.getRepo()).createTask(input)),
		updateTask: async (id, patch) => mutate(async () => (await ctx.getRepo()).updateTask(id, patch)),
		toggleTask: async (taskId, completed) =>
			mutate(async () => (await ctx.getRepo()).toggleTaskCompleted(taskId, completed)),
		moveTask: async (taskId, target) =>
			mutate(async () => (await ctx.getRepo()).moveTask(taskId, target)),
		deleteTask: async (taskId) => mutate(async () => (await ctx.getRepo()).deleteTask(taskId)),
		restoreTask: async (taskId) => mutate(async () => (await ctx.getRepo()).restoreTask(taskId)),
		countOverdueTasks: async (todayDate) => (await ctx.getRepo()).countOverdueTasks(todayDate),
		listOverdueTasks: async (todayDate) => (await ctx.getRepo()).listOverdueTasks(todayDate),
		rolloverOverdueTasks: async (todayDate) =>
			mutate(async () => (await ctx.getRepo()).rolloverOverdueTasks(todayDate)),
		exportBackup: async () => (await ctx.getRepo()).exportBackupData(),
		importBackup: async (payload) =>
			mutate(async () => (await ctx.getRepo()).importBackupData(payload)),
		exportSqliteBackup: async (destPath, preferencesJson) =>
			(await ctx.getRepo()).exportSqliteBackup(destPath, preferencesJson),
		closeDatabase: async () => {
			const repo = await ctx.getRepo();
			await repo.closeDatabase();
			ctx.onClose?.();
		},

		listRecurrenceRules: async () => (await ctx.getRepo()).listActiveRecurrenceRules(),
		createRecurrenceRule: async (input) =>
			mutate(async () => (await ctx.getRepo()).createRecurrenceRule(input)),
		updateRecurrenceRule: async (id, patch) =>
			mutate(async () => (await ctx.getRepo()).updateRecurrenceRule(id, patch)),
		deleteRecurrenceRule: async (id) =>
			mutate(async () => (await ctx.getRepo()).deleteRecurrenceRule(id)),
		deleteTasksForRuleFromDate: async (ruleId, fromDate) =>
			mutate(async () => (await ctx.getRepo()).deleteTasksForRuleFromDate(ruleId, fromDate)),
		updateTasksForRule: async (ruleId, patch) =>
			mutate(async () => (await ctx.getRepo()).updateTasksForRule(ruleId, patch)),
		restoreRecurrenceRule: async (ruleId, previousEndDate, taskIdsToRestore) =>
			mutate(async () =>
				(await ctx.getRepo()).restoreRecurrenceRule(ruleId, previousEndDate, taskIdsToRestore)
			),
		materializeRecurrenceOccurrence: async (ruleId, occurrenceDate, overrides) =>
			mutate(async () =>
				(await ctx.getRepo()).materializeRecurrenceOccurrence(ruleId, occurrenceDate, overrides)
			),
		search: async (query, limit) => (await ctx.getRepo()).search(query, limit),
		clearAllData: async () => mutate(async () => (await ctx.getRepo()).clearAllData()),

		getDeviceId: async () => (await ctx.getRepo()).getDeviceId(),
		getMeta: async (key) => (await ctx.getRepo()).getMeta(key),
		setMeta: async (key, value) => (await ctx.getRepo()).setMeta(key, value),
		listPendingSyncOps: async (limit) => (await ctx.getRepo()).listPendingSyncOps(limit),
		countPendingSyncOps: async () => (await ctx.getRepo()).countPendingSyncOps(),
		markSyncOpsSynced: async (opIds, syncedAt) =>
			(await ctx.getRepo()).markSyncOpsSynced(opIds, syncedAt),
		applyRemoteSyncOps: async (ops) => (await ctx.getRepo()).applyRemoteSyncOps(ops),
		exportSyncSnapshot: async () => (await ctx.getRepo()).exportSyncSnapshot(),
		applySyncSnapshot: async (snapshot) => (await ctx.getRepo()).applySyncSnapshot(snapshot)
	};
}

let repoPromise: Promise<DbRepository> | null = null;
const mutationListeners = new Set<() => void>();

export function registerMutationListener(listener: () => void): () => void {
	mutationListeners.add(listener);
	return () => {
		mutationListeners.delete(listener);
	};
}

function getDefaultRepo(): Promise<DbRepository> {
	if (!repoPromise) {
		repoPromise = createRepository().catch((err) => {
			repoPromise = null;
			throw err;
		});
	}
	return repoPromise;
}

export const commands: AppCommands = createCommandBus({
	getRepo: getDefaultRepo,
	onMutation: () => {
		for (const listener of mutationListeners) {
			listener();
		}
	},
	onClose: () => {
		repoPromise = null;
	}
});

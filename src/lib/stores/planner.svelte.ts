import { commands } from '$lib/commands';
import type {
	MaterializeRecurrenceOverrides,
	SearchResults,
	SearchTaskMatch,
	UpdateListInput,
	UpdateTaskInput
} from '$lib/db';
import {
	parseBackupJson,
	type BackupPayload,
	type ImportBackupResult
} from '$lib/domain/backup';
import {
	addDays,
	formatWeekRange,
	getWeekDays,
	getWeekQueryBounds,
	getWeekStartKey,
	todayDateKey
} from '$lib/domain/dates';
import { syncScheduledMobileNotifications } from '$lib/domain/notifications';
import {
	expandRecurrenceInRange,
	isVirtualTaskId,
	parseVirtualTaskId
} from '$lib/domain/recurrence';
import type { RecurrenceRule, Space, Task, TaskKind, TaskList } from '$lib/domain/types';
import { i18n } from '$lib/i18n';
import { createDayActions } from './planner/day-actions';
import {
	buildWeekTasksWithVirtuals,
	compareTasksByOrder,
	EMPTY_LISTS,
	EMPTY_TASKS,
	indexMergedLinked,
	indexRootTasksByDay,
	indexRootTasksByList,
	indexSubtasksByParent,
	navigateSearchListResult,
	navigateSearchRuleResult,
	navigateSearchTaskResult,
	VIRTUAL_SUB_PREFIX
} from './planner/helpers';
import { createRecurrenceActions } from './planner/recurrence-actions';
import { createReorderingActions } from './planner/reordering-actions';
import { createSpacesListsActions } from './planner/spaces-lists-actions';
import { createTaskActions } from './planner/task-actions';
import type { PlannerActionContext, VirtualSubtaskRef } from './planner/types';
import { syncStore } from './sync.svelte';
import { toastStore } from './toast.svelte';
import { uiStore } from './ui.svelte';

class PlannerStore {
	anchorDate = $state<string>(todayDateKey());
	spaces = $state<Space[]>([]);
	archivedSpaces = $state<Space[]>([]);
	lists = $state<TaskList[]>([]);
	allLists = $state<TaskList[]>([]);
	archivedLists = $state<TaskList[]>([]);
	weekTasks = $state<Task[]>([]);
	listTasks = $state<Task[]>([]);
	linkedTasks = $state<Task[]>([]);
	offscreenTask = $state<Task | null>(null);
	offscreenSubtasks = $state<Task[]>([]);
	recurrenceRules = $state<RecurrenceRule[]>([]);
	overdueCount = $state<number>(0);
	initialized = $state<boolean>(false);
	loading = $state<boolean>(false);
	error = $state<string | null>(null);
	weekTransitionDirection = $state<-1 | 0 | 1>(0);
	private pendingSelectedIdSwap: { from: string; to: string } | null = null;
	private weekRefreshSeq = 0;

	private readonly spacesListsActions: ReturnType<typeof createSpacesListsActions>;
	private readonly dayActions: ReturnType<typeof createDayActions>;
	private readonly reorderingActions: ReturnType<typeof createReorderingActions>;
	private readonly recurrenceActions: ReturnType<typeof createRecurrenceActions>;
	private readonly taskActions: ReturnType<typeof createTaskActions>;

	constructor() {
		const ctx: PlannerActionContext = {
			runAction: (fn, mutates = true) => this.runAction(fn, mutates),
			refreshSpaces: () => this.refreshSpaces(),
			refreshWeek: () => this.refreshWeek(),
			refreshLists: (spaceId) => this.refreshLists(spaceId),
			refreshLinkedTasks: () => this.refreshLinkedTasks(),
			refreshAllTaskViews: () => this.refreshAllTaskViews(),
			refreshArchive: () => this.refreshArchive(),
			setActiveSpace: (spaceId) => this.setActiveSpace(spaceId),
			ensureMaterialized: (taskId, overrides) => this.ensureMaterialized(taskId, overrides),
			resolveTask: (id) => this.resolveTask(id),
			resolveVirtualSubtask: (ref) => this.resolveVirtualSubtask(ref),
			getTaskByIdFromCache: (id) => this.getTaskByIdFromCache(id),
			getSubtasksFromCache: (parentId) => this.getSubtasksFromCache(parentId),
			getSubtasksFor: (parentId, source) => this.getSubtasksFor(parentId, source),
			getRootTasksForDay: (dateKey) => this.getRootTasksForDay(dateKey),
			getRootTasksForList: (listId) => this.getRootTasksForList(listId),
			getRootTasksForLinkedList: (listId) => this.getRootTasksForLinkedList(listId),
			getRecurrenceRules: () => this.recurrenceRules,
			getAllLists: () => this.allLists,
			getLists: () => this.lists,
			getSpaces: () => this.spaces,
			getArchivedLists: () => this.archivedLists,
			getWeekTasks: () => this.weekTasks,
			setArchiveData: (spaces, lists) => {
				this.archivedSpaces = spaces;
				this.archivedLists = lists;
			},
			setOffscreenTask: (task, subtasks) => {
				this.offscreenTask = task;
				if (subtasks !== undefined) {
					this.offscreenSubtasks = subtasks;
				}
			},
			setPendingSelectedIdSwap: (swap) => {
				this.pendingSelectedIdSwap = swap;
			}
		};

		this.spacesListsActions = createSpacesListsActions(ctx);
		this.dayActions = createDayActions(ctx);
		this.reorderingActions = createReorderingActions(ctx);
		this.recurrenceActions = createRecurrenceActions(ctx);
		this.taskActions = createTaskActions(ctx, {
			repositionTaskOnToggle: (id, completed) =>
				this.reorderingActions.repositionTaskOnToggle(id, completed),
			refreshOverdueCount: () => this.refreshOverdueCount()
		});
	}

	weekDays = $derived(
		getWeekDays(this.anchorDate, uiStore.weekStartsOn, i18n.locale, uiStore.visibleDays)
	);
	weekRangeLabel = $derived(formatWeekRange(this.weekDays, i18n.locale));

	private primaryTasksById = $derived.by(() => {
		const map = new Map<string, Task>();
		for (const t of this.linkedTasks) map.set(t.id, t);
		for (const t of this.listTasks) map.set(t.id, t);
		for (const t of this.weekTasks) map.set(t.id, t);
		return map;
	});

	private rootTasksByDay = $derived(indexRootTasksByDay(this.weekTasks));
	private rootTasksByList = $derived(indexRootTasksByList(this.listTasks));
	private subtasksByParent = $derived(
		indexSubtasksByParent([this.weekTasks, this.listTasks, this.linkedTasks, this.offscreenSubtasks])
	);

	private recurrenceRuleById = $derived.by(() => {
		const map = new Map<string, RecurrenceRule>();
		for (const r of this.recurrenceRules) map.set(r.id, r);
		return map;
	});

	private listById = $derived.by(() => {
		const map = new Map<string, TaskList>();
		for (const l of this.allLists) map.set(l.id, l);
		return map;
	});

	private spaceById = $derived.by(() => {
		const map = new Map<string, Space>();
		for (const s of this.spaces) map.set(s.id, s);
		return map;
	});

	private listsBySpace = $derived.by(() => {
		const map = new Map<string, TaskList[]>();
		for (const l of this.allLists) {
			if (l.spaceId === null) continue;
			let bucket = map.get(l.spaceId);
			if (!bucket) {
				bucket = [];
				map.set(l.spaceId, bucket);
			}
			bucket.push(l);
		}
		return map;
	});

	private mergedLinkedIndexes = $derived(indexMergedLinked(this.listTasks, this.linkedTasks));

	private async runAction<T>(fn: () => Promise<T>, mutates = true): Promise<T> {
		this.error = null;
		try {
			const res = await fn();
			if (mutates) syncStore.notifyLocalMutation();
			return res;
		} catch (err) {
			this.error =
				err instanceof Error
					? err.message
					: typeof err === 'string' && err.trim()
						? err
						: 'Ocurrió un error inesperado.';
			toastStore.show(this.error, { variant: 'error' });
			throw err;
		}
	}

	async init(): Promise<void> {
		if (this.initialized || this.loading) return;
		this.loading = true;
		this.error = null;
		try {
			await commands.init();
			if (uiStore.autoRollover) {
				await commands.rolloverOverdueTasks(todayDateKey());
			}
			await Promise.all([
				this.refreshSpaces(),
				this.refreshWeek(),
				this.refreshLists(uiStore.activeSpaceId),
				this.refreshOverdueCount()
			]);
			this.initialized = true;
		} catch (err) {
			this.error =
				err instanceof Error
					? err.message
					: typeof err === 'string' && err.trim()
						? err
						: 'No se pudo inicializar la base de datos.';
			toastStore.show(this.error, { variant: 'error' });
		} finally {
			this.loading = false;
		}
	}

	async refreshSpaces(): Promise<void> {
		const [spaces, allLists] = await Promise.all([commands.listSpaces(), commands.listAllLists()]);
		this.spaces = spaces;
		this.allLists = allLists;
	}

	async refreshWeek(): Promise<void> {
		const seq = ++this.weekRefreshSeq;
		const { startDate, endDate } = getWeekQueryBounds(this.anchorDate, uiStore.weekStartsOn);
		const [realTasks, rules] = await Promise.all([
			commands.listWeekTasks(startDate, endDate),
			commands.listRecurrenceRules()
		]);
		if (seq !== this.weekRefreshSeq) return;
		this.recurrenceRules = rules;
		this.weekTasks = buildWeekTasksWithVirtuals(realTasks, rules, startDate, endDate);
		await this.refreshLinkedTasks();
	}

	async refreshLinkedTasks(): Promise<void> {
		const listIds = new Set<string>();
		const sources = this.offscreenTask ? [...this.weekTasks, this.offscreenTask] : this.weekTasks;
		for (const t of sources) {
			if (t.parentId !== null) continue;
			if (t.linkedListId) listIds.add(t.linkedListId);
			if (t.linkedSpaceId) {
				for (const l of this.allLists) {
					if (l.spaceId === t.linkedSpaceId) listIds.add(l.id);
				}
			}
		}
		if (listIds.size === 0) {
			this.linkedTasks = [];
			return;
		}
		this.linkedTasks = await commands.listTasksForLists(Array.from(listIds));
	}

	async refreshLists(spaceId: string | null = uiStore.activeSpaceId): Promise<void> {
		const lists = await commands.listLists(spaceId);
		this.lists = lists;
		if (lists.length === 0) {
			this.listTasks = [];
			return;
		}
		this.listTasks = await commands.listTasksForLists(lists.map((l) => l.id));
	}

	async refreshOverdueCount(): Promise<void> {
		this.overdueCount = await commands.countOverdueTasks(todayDateKey());
	}

	async refreshOffscreenSelectedTask(): Promise<void> {
		const selectedId = uiStore.selectedTaskId;
		if (!selectedId || isVirtualTaskId(selectedId) || this.findInPrimaryCaches(selectedId)) {
			this.offscreenTask = null;
			this.offscreenSubtasks = [];
			return;
		}
		const fetched = await commands.getTaskById(selectedId);
		if (!fetched || fetched.deletedAt !== null) {
			this.offscreenTask = null;
			this.offscreenSubtasks = [];
			return;
		}
		let containerTasks: Task[] = [];
		if (fetched.listId) {
			containerTasks = await commands.listTasksForLists([fetched.listId]);
		} else if (fetched.scheduledDate) {
			containerTasks = await commands.listWeekTasks(fetched.scheduledDate, fetched.scheduledDate);
		}
		this.offscreenTask = fetched;
		this.offscreenSubtasks = containerTasks.filter((t) => t.parentId === fetched.id);
		if (fetched.linkedListId || fetched.linkedSpaceId) {
			await this.refreshLinkedTasks();
		}
	}

	async refreshAllTaskViews(): Promise<void> {
		await Promise.all([
			this.refreshWeek(),
			this.refreshLists(uiStore.activeSpaceId),
			this.refreshOverdueCount()
		]);
		if (this.pendingSelectedIdSwap) {
			const { from, to } = this.pendingSelectedIdSwap;
			this.pendingSelectedIdSwap = null;
			if (uiStore.selectedTaskId === from) {
				uiStore.replaceSelectedTaskId(from, to);
			}
		}
		await this.refreshOffscreenSelectedTask();
		const weekStart = this.weekDays[0]?.dateKey;
		const weekEnd = this.weekDays[this.weekDays.length - 1]?.dateKey;
		void syncScheduledMobileNotifications(this.weekTasks, weekStart, weekEnd);
	}

	private async ensureMaterialized(
		taskId: string,
		overrides?: MaterializeRecurrenceOverrides
	): Promise<Task | null> {
		const parsed = parseVirtualTaskId(taskId);
		if (!parsed) return null;
		const materialized = await commands.materializeRecurrenceOccurrence(
			parsed.ruleId,
			parsed.occurrenceDate,
			overrides
		);
		if (uiStore.selectedTaskId === taskId) {
			this.offscreenTask = materialized;
			this.pendingSelectedIdSwap = { from: taskId, to: materialized.id };
		}
		return materialized;
	}

	private async resolveTask(id: string): Promise<Task | null> {
		const cached = this.getTaskByIdFromCache(id);
		if (cached) return cached;
		if (isVirtualTaskId(id) || id.startsWith(VIRTUAL_SUB_PREFIX)) return null;
		return commands.getTaskById(id);
	}

	private async resolveVirtualSubtask(virtualSub: VirtualSubtaskRef): Promise<Task | null> {
		const materializedParent = await commands.materializeRecurrenceOccurrence(
			virtualSub.ruleId,
			virtualSub.occurrenceDate
		);
		const dayTasks = await commands.listWeekTasks(
			virtualSub.occurrenceDate,
			virtualSub.occurrenceDate
		);
		return this.getSubtasksFor(materializedParent.id, dayTasks)[virtualSub.index] ?? null;
	}

	private updateWeekTransitionDirection(targetDateKey: string): void {
		const currentStart = getWeekStartKey(this.anchorDate, uiStore.weekStartsOn);
		const targetStart = getWeekStartKey(targetDateKey, uiStore.weekStartsOn);
		this.weekTransitionDirection =
			targetStart > currentStart ? 1 : targetStart < currentStart ? -1 : 0;
	}

	async prevWeek(): Promise<void> {
		this.weekTransitionDirection = -1;
		this.anchorDate = addDays(this.anchorDate, -7);
		await this.runAction(() => this.refreshWeek(), false);
	}

	async nextWeek(): Promise<void> {
		this.weekTransitionDirection = 1;
		this.anchorDate = addDays(this.anchorDate, 7);
		await this.runAction(() => this.refreshWeek(), false);
	}

	async goToToday(): Promise<void> {
		const today = todayDateKey();
		this.updateWeekTransitionDirection(today);
		this.anchorDate = today;
		uiStore.setMobileBlocksDateKey(today);
		await this.runAction(() => this.refreshWeek(), false);
	}

	async goToDate(dateKey: string): Promise<void> {
		this.updateWeekTransitionDirection(dateKey);
		this.anchorDate = dateKey;
		uiStore.setMobileBlocksDateKey(dateKey);
		await this.runAction(() => this.refreshWeek(), false);
	}

	async getScheduledDatesInRange(startDate: string, endDate: string): Promise<Set<string>> {
		const [realDates, rules] = await Promise.all([
			commands.listScheduledDatesInRange(startDate, endDate),
			this.recurrenceRules.length > 0
				? Promise.resolve(this.recurrenceRules)
				: commands.listRecurrenceRules()
		]);
		const result = new Set(realDates);
		for (const rule of rules) {
			for (const dateKey of expandRecurrenceInRange(rule, startDate, endDate)) {
				result.add(dateKey);
			}
		}
		return result;
	}

	async setActiveSpace(spaceId: string | null): Promise<void> {
		uiStore.setActiveSpace(spaceId);
		await this.runAction(() => this.refreshLists(spaceId), false);
	}

	createSpace = (title: string) => this.spacesListsActions.createSpace(title);
	updateSpace = (id: string, title: string) => this.spacesListsActions.updateSpace(id, title);
	deleteSpace = (id: string) => this.spacesListsActions.deleteSpace(id);
	createList = (title: string, spaceId: string | null = uiStore.activeSpaceId) =>
		this.spacesListsActions.createList(title, spaceId);
	updateList = (id: string, patch: UpdateListInput) => this.spacesListsActions.updateList(id, patch);
	updateListTitle = (id: string, title: string) => this.updateList(id, { title });
	reorderLists = (orderedIds: string[]) => this.spacesListsActions.reorderLists(orderedIds);
	deleteList = (id: string) => this.spacesListsActions.deleteList(id);
	refreshArchive = () => this.spacesListsActions.refreshArchive();
	archiveSpace = (id: string) => this.spacesListsActions.archiveSpace(id);
	unarchiveSpace = (id: string) => this.spacesListsActions.unarchiveSpace(id);
	deleteArchivedSpace = (id: string) => this.spacesListsActions.deleteArchivedSpace(id);
	archiveList = (id: string) => this.spacesListsActions.archiveList(id);
	unarchiveList = (id: string) => this.spacesListsActions.unarchiveList(id);
	deleteArchivedList = (id: string) => this.spacesListsActions.deleteArchivedList(id);
	clearList = (id: string) => this.spacesListsActions.clearList(id);
	clearCompletedList = (id: string) => this.spacesListsActions.clearCompletedList(id);
	moveListToSpace = (id: string, targetSpaceId: string | null) =>
		this.spacesListsActions.moveListToSpace(id, targetSpaceId);
	duplicateList = (id: string) => this.spacesListsActions.duplicateList(id);
	completeAllListTasks = (id: string) => this.spacesListsActions.completeAllListTasks(id);

	movePendingDayTasks = (fromDateKey: string, toDateKey: string) =>
		this.dayActions.movePendingDayTasks(fromDateKey, toDateKey);
	completeAllDayTasks = (dateKey: string) => this.dayActions.completeAllDayTasks(dateKey);
	sortDayTasks = (dateKey: string) => this.dayActions.sortDayTasks(dateKey);
	clearDay = (dateKey: string) => this.dayActions.clearDay(dateKey);
	clearCompletedDay = (dateKey: string) => this.dayActions.clearCompletedDay(dateKey);

	createTaskInDay = (scheduledDate: string, title: string, kind: TaskKind = 'task') =>
		this.taskActions.createTaskInDay(scheduledDate, title, kind);
	createTimedBlock = (
		scheduledDate: string,
		startMinute: number,
		title: string,
		durationMinutes = 60,
		kind: TaskKind = 'task'
	) => this.taskActions.createTimedBlock(scheduledDate, startMinute, title, durationMinutes, kind);
	linkTaskToList = (taskId: string, listId: string | null, scope: 'single' | 'future' | 'all' = 'single') =>
		this.updateTask(taskId, { linkedListId: listId, linkedSpaceId: null }, scope);
	linkTaskToSpace = (taskId: string, spaceId: string | null, scope: 'single' | 'future' | 'all' = 'single') =>
		this.updateTask(taskId, { linkedSpaceId: spaceId, linkedListId: null }, scope);
	createTaskInList = (listId: string, title: string) => this.taskActions.createTaskInList(listId, title);
	createSubtask = (parentId: string, title: string) => this.taskActions.createSubtask(parentId, title);
	duplicateTask = (id: string) => this.taskActions.duplicateTask(id);
	toggleTask = (id: string, completed: boolean) => this.taskActions.toggleTask(id, completed);
	updateTaskTitle = (id: string, title: string) => this.updateTask(id, { title });
	updateTask = (id: string, patch: UpdateTaskInput, scope: 'single' | 'future' | 'all' = 'single') =>
		this.recurrenceActions.updateTask(id, patch, scope);
	moveTaskToDay = (
		taskId: string,
		scheduledDate: string,
		startMinute?: number | null,
		durationMinutes?: number | null
	) => this.taskActions.moveTaskToDay(taskId, scheduledDate, startMinute, durationMinutes);
	moveTaskToList = (taskId: string, listId: string) => this.taskActions.moveTaskToList(taskId, listId);

	promoteSubtask = (subtaskId: string) => this.reorderingActions.promoteSubtask(subtaskId);
	moveTaskToSubtask = (taskId: string, parentId: string) =>
		this.reorderingActions.moveTaskToSubtask(taskId, parentId);
	moveTaskRelativeTo = (draggedTaskId: string, anchorTaskId: string, position: 'before' | 'after') =>
		this.reorderingActions.moveTaskRelativeTo(draggedTaskId, anchorTaskId, position);
	reorderSubtask = (
		parentId: string,
		draggedSubId: string,
		targetSubId: string,
		position: 'before' | 'after'
	) => this.reorderingActions.reorderSubtask(parentId, draggedSubId, targetSubId, position);

	deleteTask = (id: string) => this.recurrenceActions.deleteTask(id);
	deleteRecurringOccurrence = (taskId: string, scope: 'single' | 'future' | 'all') =>
		this.recurrenceActions.deleteRecurringOccurrence(taskId, scope);
	setTaskRecurrence = (taskId: string, rrule: string | null, endDate: string | null = null) =>
		this.recurrenceActions.setTaskRecurrence(taskId, rrule, endDate);
	deleteRecurrenceSeries = (ruleId: string) =>
		this.recurrenceActions.deleteRecurrenceSeries(ruleId);

	getRecurrenceRuleForTask(task: Task): RecurrenceRule | null {
		return task.recurrenceId ? (this.recurrenceRuleById.get(task.recurrenceId) ?? null) : null;
	}

	async rolloverOverdue(): Promise<number> {
		return this.runAction(async () => {
			const moved = await commands.rolloverOverdueTasks(todayDateKey());
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	exportBackup = (): Promise<BackupPayload> => this.runAction(() => commands.exportBackup(), false);

	async importBackup(rawText: string): Promise<ImportBackupResult> {
		return this.runAction(async () => {
			const payload = parseBackupJson(rawText);
			const result = await commands.importBackup(payload);
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
			return result;
		});
	}

	async clearAllData(): Promise<void> {
		return this.runAction(async () => {
			uiStore.closeTaskDetail();
			uiStore.clearRecurringDelete();
			uiStore.setActiveSpace(null);
			this.offscreenTask = null;
			this.offscreenSubtasks = [];
			await commands.clearAllData();
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
		});
	}

	private findInPrimaryCaches(id: string): Task | null {
		return this.primaryTasksById.get(id) ?? null;
	}

	getTaskByIdFromCache(id: string): Task | null {
		return (
			this.primaryTasksById.get(id) ??
			(this.offscreenTask?.id === id ? this.offscreenTask : null)
		);
	}

	getSubtasksFromCache(parentId: string): Task[] {
		return this.subtasksByParent.get(parentId) ?? EMPTY_TASKS;
	}

	hasSubtasks(taskId: string): boolean {
		return this.subtasksByParent.has(taskId);
	}

	getSubtasksFor(parentId: string, source: Task[]): Task[] {
		return source.filter((t) => t.parentId === parentId).sort(compareTasksByOrder);
	}

	getRootTasksForDay(dateKey: string): Task[] {
		return this.rootTasksByDay.get(dateKey) ?? EMPTY_TASKS;
	}

	getRootTasksForList(listId: string): Task[] {
		return this.rootTasksByList.get(listId) ?? EMPTY_TASKS;
	}

	getListTitleById(listId: string | null): string | null {
		return listId ? (this.listById.get(listId)?.title ?? null) : null;
	}

	getSpaceTitleById(spaceId: string | null): string | null {
		return spaceId ? (this.spaceById.get(spaceId)?.title ?? null) : null;
	}

	getListsInSpace(spaceId: string): TaskList[] {
		return this.listsBySpace.get(spaceId) ?? EMPTY_LISTS;
	}

	getRootTasksForLinkedList(listId: string): Task[] {
		return this.mergedLinkedIndexes.rootsByList.get(listId) ?? EMPTY_TASKS;
	}

	getSubtasksForLinkedTask(parentId: string): Task[] {
		return this.mergedLinkedIndexes.subtasksByParent.get(parentId) ?? EMPTY_TASKS;
	}

	getListProgress(listId: string): { completed: number; total: number } {
		const roots = this.getRootTasksForLinkedList(listId);
		return { completed: roots.filter((t) => t.completed).length, total: roots.length };
	}

	getSpaceProgress(spaceId: string): { completed: number; total: number } {
		let completed = 0;
		let total = 0;
		for (const l of this.getListsInSpace(spaceId)) {
			const p = this.getListProgress(l.id);
			completed += p.completed;
			total += p.total;
		}
		return { completed, total };
	}

	search = (query: string): Promise<SearchResults> => commands.search(query);

	openSearchTaskResult = (match: SearchTaskMatch) =>
		navigateSearchTaskResult(
			{
				allLists: this.allLists,
				weekTasks: this.weekTasks,
				goToDate: (d) => this.goToDate(d),
				setActiveSpace: (s) => this.setActiveSpace(s)
			},
			match
		);

	openSearchRuleResult = (rule: RecurrenceRule) =>
		navigateSearchRuleResult(
			{
				allLists: this.allLists,
				weekTasks: this.weekTasks,
				goToDate: (d) => this.goToDate(d),
				setActiveSpace: (s) => this.setActiveSpace(s)
			},
			rule
		);

	openSearchListResult = (list: TaskList) =>
		navigateSearchListResult({ setActiveSpace: (s) => this.setActiveSpace(s) }, list);
}

export const plannerStore = new PlannerStore();

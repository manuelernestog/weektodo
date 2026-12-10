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
import {
	computeReminderEpochMs,
	syncScheduledMobileNotifications
} from '$lib/domain/notifications';
import {
	expandRecurrenceInRange,
	isVirtualTaskId,
	makeVirtualTaskId,
	parseVirtualTaskId
} from '$lib/domain/recurrence';
import type { RecurrenceRule, Space, Task, TaskKind, TaskList } from '$lib/domain/types';
import { i18n, t } from '$lib/i18n';
import { syncStore } from './sync.svelte';
import { toastStore } from './toast.svelte';
import { uiStore } from './ui.svelte';

const VIRTUAL_SUB_PREFIX = 'virtualsub:';
const EMPTY_TASKS: Task[] = [];
const EMPTY_LISTS: TaskList[] = [];

function compareTasksByOrder(a: Task, b: Task): number {
	return a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
}

function makeVirtualSubtaskId(ruleId: string, occurrenceDate: string, index: number): string {
	return `${VIRTUAL_SUB_PREFIX}${ruleId}:${occurrenceDate}:${index}`;
}

function parseVirtualSubtaskId(
	id: string
): { ruleId: string; occurrenceDate: string; index: number } | null {
	if (!id.startsWith(VIRTUAL_SUB_PREFIX)) return null;
	const rest = id.slice(VIRTUAL_SUB_PREFIX.length);
	const parts = rest.split(':');
	if (parts.length !== 3) return null;
	const index = Number(parts[2]);
	if (!Number.isInteger(index) || index < 0) return null;
	return { ruleId: parts[0], occurrenceDate: parts[1], index };
}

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

	private rootTasksByDay = $derived.by(() => {
		const map = new Map<string, Task[]>();
		for (const t of this.weekTasks) {
			if (t.parentId !== null || t.scheduledDate === null) continue;
			let bucket = map.get(t.scheduledDate);
			if (!bucket) {
				bucket = [];
				map.set(t.scheduledDate, bucket);
			}
			bucket.push(t);
		}
		for (const bucket of map.values()) {
			bucket.sort(compareTasksByOrder);
		}
		return map;
	});

	private rootTasksByList = $derived.by(() => {
		const map = new Map<string, Task[]>();
		for (const t of this.listTasks) {
			if (t.parentId !== null || t.listId === null) continue;
			let bucket = map.get(t.listId);
			if (!bucket) {
				bucket = [];
				map.set(t.listId, bucket);
			}
			bucket.push(t);
		}
		for (const bucket of map.values()) {
			bucket.sort(compareTasksByOrder);
		}
		return map;
	});

	private subtasksByParent = $derived.by(() => {
		const map = new Map<string, Task[]>();
		const collectIfUnset = (source: Task[]) => {
			if (source.length === 0) return;
			const added = new Map<string, Task[]>();
			for (const t of source) {
				if (t.parentId === null || map.has(t.parentId)) continue;
				let bucket = added.get(t.parentId);
				if (!bucket) {
					bucket = [];
					added.set(t.parentId, bucket);
				}
				bucket.push(t);
			}
			for (const [parentId, bucket] of added) {
				bucket.sort(compareTasksByOrder);
				map.set(parentId, bucket);
			}
		};
		collectIfUnset(this.weekTasks);
		collectIfUnset(this.listTasks);
		collectIfUnset(this.linkedTasks);
		collectIfUnset(this.offscreenSubtasks);
		return map;
	});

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

	private mergedLinkedIndexes = $derived.by(() => {
		const rootsByList = new Map<string, Task[]>();
		const subtasksByParent = new Map<string, Task[]>();
		const pool: Iterable<Task> =
			this.linkedTasks.length === 0
				? this.listTasks
				: (() => {
						const map = new Map<string, Task>();
						for (const t of this.listTasks) map.set(t.id, t);
						for (const t of this.linkedTasks) map.set(t.id, t);
						return map.values();
					})();
		for (const t of pool) {
			if (t.parentId === null) {
				if (t.listId === null) continue;
				let bucket = rootsByList.get(t.listId);
				if (!bucket) {
					bucket = [];
					rootsByList.set(t.listId, bucket);
				}
				bucket.push(t);
			} else {
				let bucket = subtasksByParent.get(t.parentId);
				if (!bucket) {
					bucket = [];
					subtasksByParent.set(t.parentId, bucket);
				}
				bucket.push(t);
			}
		}
		for (const bucket of rootsByList.values()) bucket.sort(compareTasksByOrder);
		for (const bucket of subtasksByParent.values()) bucket.sort(compareTasksByOrder);
		return { rootsByList, subtasksByParent };
	});

	private async runAction<T>(fn: () => Promise<T>, mutates = true): Promise<T> {
		this.error = null;
		try {
			const res = await fn();
			if (mutates) {
				syncStore.notifyLocalMutation();
			}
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

		// Track materialized occurrences (including skipped) so virtual projection omits them
		const materializedKeys = new Set<string>();
		const visibleRootIds = new Set<string>();
		const visibleReal: Task[] = [];

		for (const t of realTasks) {
			if (t.parentId === null) {
				if (t.recurrenceId && t.occurrenceDate) {
					materializedKeys.add(`${t.recurrenceId}:${t.occurrenceDate}`);
				}
				if (!t.isSkipped) {
					visibleRootIds.add(t.id);
					visibleReal.push(t);
				}
			}
		}
		for (const t of realTasks) {
			if (t.parentId !== null && visibleRootIds.has(t.parentId)) {
				visibleReal.push(t);
			}
		}

		const virtualTasks: Task[] = [];
		for (const rule of rules) {
			const dates = expandRecurrenceInRange(rule, startDate, endDate);
			for (const dateKey of dates) {
				if (materializedKeys.has(`${rule.id}:${dateKey}`)) continue;
				const virtualId = makeVirtualTaskId(rule.id, dateKey);
				const reminderAt =
					rule.startMinute !== null && rule.reminderOffsetMinutes !== null
						? computeReminderEpochMs(dateKey, rule.startMinute - rule.reminderOffsetMinutes)
						: null;
				virtualTasks.push({
					id: virtualId,
					kind: rule.kind === 'event' ? 'event' : 'task',
					parentId: null,
					title: rule.title,
					notes: rule.notes,
					completed: false,
					completedAt: null,
					scheduledDate: dateKey,
					startMinute: rule.startMinute,
					durationMinutes: rule.durationMinutes,
					color: rule.color,
					reminderAt,
					listId: null,
					linkedListId: rule.linkedListId,
					linkedSpaceId: rule.linkedSpaceId,
					recurrenceId: rule.id,
					occurrenceDate: dateKey,
					isSkipped: false,
					sortOrder: 900_000,
					updatedAt: rule.updatedAt,
					deletedAt: null
				});

				rule.subtaskTemplates.forEach((subTitle, idx) => {
					virtualTasks.push({
						id: makeVirtualSubtaskId(rule.id, dateKey, idx),
						kind: 'task',
						parentId: virtualId,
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
						sortOrder: (idx + 1) * 1000,
						updatedAt: rule.updatedAt,
						deletedAt: null
					});
				});
			}
		}

		if (seq !== this.weekRefreshSeq) return;
		this.weekTasks = [...visibleReal, ...virtualTasks];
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
					if (l.spaceId === t.linkedSpaceId) {
						listIds.add(l.id);
					}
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
		if (!selectedId || isVirtualTaskId(selectedId)) {
			this.offscreenTask = null;
			this.offscreenSubtasks = [];
			return;
		}
		if (this.findInPrimaryCaches(selectedId)) {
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
		if (isVirtualTaskId(id) || id.startsWith(VIRTUAL_SUB_PREFIX)) {
			return null;
		}
		return commands.getTaskById(id);
	}

	private async resolveVirtualSubtask(
		virtualSub: { ruleId: string; occurrenceDate: string; index: number }
	): Promise<Task | null> {
		const materializedParent = await commands.materializeRecurrenceOccurrence(
			virtualSub.ruleId,
			virtualSub.occurrenceDate
		);
		const dayTasks = await commands.listWeekTasks(
			virtualSub.occurrenceDate,
			virtualSub.occurrenceDate
		);
		const subs = this.getSubtasksFor(materializedParent.id, dayTasks);
		return subs[virtualSub.index] ?? null;
	}

	private updateWeekTransitionDirection(targetDateKey: string): void {
		const currentStart = getWeekStartKey(this.anchorDate, uiStore.weekStartsOn);
		const targetStart = getWeekStartKey(targetDateKey, uiStore.weekStartsOn);
		if (targetStart > currentStart) {
			this.weekTransitionDirection = 1;
		} else if (targetStart < currentStart) {
			this.weekTransitionDirection = -1;
		} else {
			this.weekTransitionDirection = 0;
		}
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
			this.recurrenceRules.length > 0 ? Promise.resolve(this.recurrenceRules) : commands.listRecurrenceRules()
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

	async createSpace(title: string): Promise<Space> {
		return this.runAction(async () => {
			const created = await commands.createSpace({ title });
			await this.refreshSpaces();
			await this.setActiveSpace(created.id);
			return created;
		});
	}

	async updateSpace(id: string, title: string): Promise<Space> {
		return this.runAction(async () => {
			const updated = await commands.updateSpace(id, { title });
			await Promise.all([this.refreshSpaces(), this.refreshLinkedTasks()]);
			return updated;
		});
	}

	async deleteSpace(id: string): Promise<void> {
		await this.runAction(async () => {
			if (uiStore.selectedTaskId) {
				const affectedListIds = this.allLists.filter((l) => l.spaceId === id).map((l) => l.id);
				if (affectedListIds.length > 0) {
					const affectedTasks = await commands.listTasksForLists(affectedListIds);
					if (affectedTasks.some((task) => task.id === uiStore.selectedTaskId)) {
						uiStore.closeTaskDetail();
					}
				}
			}
			await commands.deleteSpace(id);
			if (uiStore.activeSpaceId === id) {
				uiStore.setActiveSpace(null);
			}
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
			toastStore.show(t('spaceDeleted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.restoreSpace(id);
					await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
				}
			});
		});
	}

	async createList(title: string, spaceId: string | null = uiStore.activeSpaceId): Promise<TaskList> {
		return this.runAction(async () => {
			const created = await commands.createList({ title, spaceId });
			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId)]);
			return created;
		});
	}

	async updateList(id: string, patch: UpdateListInput): Promise<TaskList> {
		return this.runAction(async () => {
			const updated = await commands.updateList(id, patch);
			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId)]);
			return updated;
		});
	}

	async updateListTitle(id: string, title: string): Promise<void> {
		await this.updateList(id, { title });
	}

	async reorderLists(orderedIds: string[]): Promise<void> {
		await this.runAction(async () => {
			const updates: Promise<unknown>[] = [];
			orderedIds.forEach((id, idx) => {
				const nextOrder = (idx + 1) * 1000;
				const current = this.lists.find((l) => l.id === id);
				if (current && current.sortOrder !== nextOrder) {
					updates.push(commands.updateList(id, { sortOrder: nextOrder }));
				}
			});
			if (updates.length === 0) return;
			await Promise.all(updates);
			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId)]);
		});
	}

	async deleteList(id: string): Promise<void> {
		await this.runAction(async () => {
			if (uiStore.selectedTaskId) {
				const selected = this.getTaskByIdFromCache(uiStore.selectedTaskId);
				if (selected) {
					const parent = selected.parentId ? this.getTaskByIdFromCache(selected.parentId) : null;
					if (selected.listId === id || parent?.listId === id) {
						uiStore.closeTaskDetail();
					}
				}
			}
			await commands.deleteList(id);
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
			toastStore.show(t('listDeleted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.restoreList(id);
					await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
				}
			});
		});
	}

	async refreshArchive(): Promise<void> {
		await this.runAction(async () => {
			const [spaces, lists] = await Promise.all([
				commands.listArchivedSpaces(),
				commands.listArchivedLists()
			]);
			this.archivedSpaces = spaces;
			this.archivedLists = lists;
		}, false);
	}

	async archiveSpace(id: string): Promise<void> {
		await this.runAction(async () => {
			await commands.updateSpace(id, { isArchived: true });
			if (uiStore.activeSpaceId === id) {
				uiStore.setActiveSpace(null);
			}
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews(), this.refreshArchive()]);
			toastStore.show(t('spaceArchived'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.updateSpace(id, { isArchived: false });
					await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews(), this.refreshArchive()]);
				}
			});
		});
	}

	async unarchiveSpace(id: string): Promise<void> {
		await this.runAction(async () => {
			await commands.updateSpace(id, { isArchived: false });
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews(), this.refreshArchive()]);
		});
	}

	async deleteArchivedSpace(id: string): Promise<void> {
		await this.runAction(async () => {
			await commands.deleteSpace(id);
			await this.refreshArchive();
		});
	}

	async archiveList(id: string): Promise<void> {
		await this.runAction(async () => {
			await commands.updateList(id, { isArchived: true });
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews(), this.refreshArchive()]);
			toastStore.show(t('listArchived'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.updateList(id, { isArchived: false });
					await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews(), this.refreshArchive()]);
				}
			});
		});
	}

	async unarchiveList(id: string): Promise<void> {
		await this.runAction(async () => {
			const target = this.archivedLists.find((l) => l.id === id);
			const parentSpaceActive =
				target?.spaceId && this.spaces.some((s) => s.id === target.spaceId);
			await commands.updateList(id, {
				isArchived: false,
				...(target?.spaceId && !parentSpaceActive ? { spaceId: null } : {})
			});
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews(), this.refreshArchive()]);
		});
	}

	async deleteArchivedList(id: string): Promise<void> {
		await this.runAction(async () => {
			await commands.deleteList(id);
			await this.refreshArchive();
		});
	}

	async clearList(id: string): Promise<void> {
		await this.runAction(async () => {
			const tasksInList = await commands.listTasksForLists([id]);
			const rootIds = tasksInList.filter((task) => task.parentId === null).map((task) => task.id);
			if (rootIds.length === 0) return;

			const allIds = new Set(tasksInList.map((task) => task.id));
			if (uiStore.selectedTaskId && allIds.has(uiStore.selectedTaskId)) {
				uiStore.closeTaskDetail();
			}

			await Promise.all(rootIds.map((taskId) => commands.deleteTask(taskId)));
			await this.refreshAllTaskViews();
			toastStore.show(t('listCleared'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await Promise.all(rootIds.map((taskId) => commands.restoreTask(taskId)));
					await this.refreshAllTaskViews();
				}
			});
		});
	}

	async clearCompletedList(id: string): Promise<void> {
		await this.runAction(async () => {
			const tasksInList = await commands.listTasksForLists([id]);
			const completedRootIds = tasksInList
				.filter((task) => task.parentId === null && task.completed)
				.map((task) => task.id);
			if (completedRootIds.length === 0) return;

			const completedRootSet = new Set(completedRootIds);
			const affectedIds = new Set(
				tasksInList
					.filter(
						(task) =>
							completedRootSet.has(task.id) ||
							(task.parentId !== null && completedRootSet.has(task.parentId))
					)
					.map((task) => task.id)
			);
			if (uiStore.selectedTaskId && affectedIds.has(uiStore.selectedTaskId)) {
				uiStore.closeTaskDetail();
			}

			await Promise.all(completedRootIds.map((taskId) => commands.deleteTask(taskId)));
			await this.refreshAllTaskViews();
			toastStore.show(t('completedCleared'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await Promise.all(completedRootIds.map((taskId) => commands.restoreTask(taskId)));
					await this.refreshAllTaskViews();
				}
			});
		});
	}

	async moveListToSpace(id: string, targetSpaceId: string | null): Promise<void> {
		await this.runAction(async () => {
			const source = this.allLists.find((l) => l.id === id) ?? this.lists.find((l) => l.id === id);
			if (!source || source.spaceId === targetSpaceId) return;

			const prevSpaceId = source.spaceId;
			const prevSortOrder = source.sortOrder;
			const targetLists = this.allLists.filter((l) => l.spaceId === targetSpaceId);
			const nextSortOrder =
				targetLists.reduce((max, l) => Math.max(max, l.sortOrder), 0) + 1000;

			await commands.updateList(id, { spaceId: targetSpaceId, sortOrder: nextSortOrder });
			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId)]);
			toastStore.show(t('listMovedToBoard'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.updateList(id, { spaceId: prevSpaceId, sortOrder: prevSortOrder });
					await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId)]);
				}
			});
		});
	}

	async duplicateList(id: string): Promise<void> {
		await this.runAction(async () => {
			const source = this.allLists.find((l) => l.id === id) ?? this.lists.find((l) => l.id === id);
			if (!source) return;

			const created = await commands.createList({
				title: `${source.title} (${t('listCopySuffix')})`,
				spaceId: source.spaceId,
				description: source.description,
				color: source.color,
				icon: source.icon
			});

			const tasksInList = await commands.listTasksForLists([id]);
			const roots = tasksInList
				.filter((task) => task.parentId === null)
				.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
			const subtasksByParent = new Map<string, Task[]>();
			for (const task of tasksInList) {
				if (!task.parentId) continue;
				const bucket = subtasksByParent.get(task.parentId) ?? [];
				bucket.push(task);
				subtasksByParent.set(task.parentId, bucket);
			}

			for (const root of roots) {
				const newRoot = await commands.createTask({
					title: root.title,
					notes: root.notes,
					listId: created.id,
					color: root.color
				});
				const children = (subtasksByParent.get(root.id) ?? []).sort(
					(a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)
				);
				for (const sub of children) {
					await commands.createTask({
						title: sub.title,
						notes: sub.notes,
						parentId: newRoot.id,
						color: sub.color
					});
				}
			}

			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId)]);
			toastStore.show(t('listDuplicated'));
		});
	}

	async completeAllListTasks(id: string): Promise<void> {
		await this.runAction(async () => {
			const pendingIds = this.getRootTasksForList(id)
				.filter((task) => task.kind !== 'event' && !task.completed)
				.map((task) => task.id);
			if (pendingIds.length === 0) return;

			await Promise.all(pendingIds.map((taskId) => commands.toggleTask(taskId, true)));
			await this.refreshAllTaskViews();
			toastStore.show(t('allTasksCompleted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await Promise.all(pendingIds.map((taskId) => commands.toggleTask(taskId, false)));
					await this.refreshAllTaskViews();
				}
			});
		});
	}

	async movePendingDayTasks(fromDateKey: string, toDateKey: string): Promise<void> {
		if (fromDateKey === toDateKey) return;
		await this.runAction(async () => {
			const pendingTasks = this.getRootTasksForDay(fromDateKey).filter(
				(task) => task.kind !== 'event' && !task.completed
			);
			if (pendingTasks.length === 0) return;

			const movedSnapshots: Array<{
				id: string;
				startMinute: number | null;
				durationMinutes: number | null;
			}> = [];

			for (const task of pendingTasks) {
				const materialized = await this.ensureMaterialized(task.id);
				const realId = materialized ? materialized.id : task.id;
				await commands.moveTask(realId, {
					type: 'day',
					scheduledDate: toDateKey,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes
				});
				movedSnapshots.push({
					id: realId,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes
				});
			}

			await this.refreshAllTaskViews();
			toastStore.show(t('pendingTasksMoved'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					for (const item of movedSnapshots) {
						await commands.moveTask(item.id, {
							type: 'day',
							scheduledDate: fromDateKey,
							startMinute: item.startMinute,
							durationMinutes: item.durationMinutes
						});
					}
					await this.refreshAllTaskViews();
				}
			});
		});
	}

	async completeAllDayTasks(dateKey: string): Promise<void> {
		await this.runAction(async () => {
			const pendingTasks = this.getRootTasksForDay(dateKey).filter(
				(task) => task.kind !== 'event' && !task.completed
			);
			if (pendingTasks.length === 0) return;

			const completedIds: string[] = [];
			for (const task of pendingTasks) {
				const materialized = await this.ensureMaterialized(task.id, { completed: true });
				if (materialized) {
					completedIds.push(materialized.id);
				} else {
					await commands.toggleTask(task.id, true);
					completedIds.push(task.id);
				}
			}

			await this.refreshAllTaskViews();
			toastStore.show(t('allTasksCompleted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await Promise.all(completedIds.map((taskId) => commands.toggleTask(taskId, false)));
					await this.refreshAllTaskViews();
				}
			});
		});
	}

	async sortDayTasks(dateKey: string): Promise<void> {
		await this.runAction(async () => {
			const rootTasks = this.getRootTasksForDay(dateKey);
			if (rootTasks.length < 2) return;

			const sorted = [...rootTasks].sort((a, b) => {
				if (a.completed !== b.completed) return a.completed ? 1 : -1;
				const aHasTime = a.startMinute !== null;
				const bHasTime = b.startMinute !== null;
				if (aHasTime !== bHasTime) return aHasTime ? 1 : -1;
				if (a.startMinute !== null && b.startMinute !== null && a.startMinute !== b.startMinute) {
					return a.startMinute - b.startMinute;
				}
				return a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
			});

			const alreadySorted = sorted.every((task, idx) => task.id === rootTasks[idx].id);
			if (alreadySorted) return;

			const prevSnapshots: Array<{ id: string; sortOrder: number }> = [];
			const updates: Array<Promise<unknown>> = [];

			for (let idx = 0; idx < sorted.length; idx++) {
				const task = sorted[idx];
				const nextOrder = (idx + 1) * 1000;
				const materialized = await this.ensureMaterialized(task.id);
				const realId = materialized ? materialized.id : task.id;
				const prevSortOrder = materialized ? materialized.sortOrder : task.sortOrder;
				prevSnapshots.push({ id: realId, sortOrder: prevSortOrder });
				if (prevSortOrder !== nextOrder) {
					updates.push(commands.updateTask(realId, { sortOrder: nextOrder }));
				}
			}

			if (updates.length === 0) return;
			await Promise.all(updates);
			await this.refreshWeek();
			toastStore.show(t('daySorted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await Promise.all(
						prevSnapshots.map((item) => commands.updateTask(item.id, { sortOrder: item.sortOrder }))
					);
					await this.refreshWeek();
				}
			});
		});
	}

	async clearDay(dateKey: string): Promise<void> {
		await this.runAction(async () => {
			const rootTasks = this.getRootTasksForDay(dateKey);
			if (rootTasks.length === 0) return;

			const realIds: string[] = [];
			const skippedVirtual: Array<{ ruleId: string; occurrenceDate: string }> = [];

			for (const task of rootTasks) {
				if (isVirtualTaskId(task.id)) {
					const parsed = parseVirtualTaskId(task.id);
					if (parsed) skippedVirtual.push(parsed);
				} else {
					realIds.push(task.id);
				}
			}

			if (uiStore.selectedTaskId) {
				const selectedId = uiStore.selectedTaskId;
				const isSelectedRoot = rootTasks.some((task) => task.id === selectedId);
				const selected = this.getTaskByIdFromCache(selectedId);
				const isSelectedChild =
					selected?.parentId !== null &&
					selected?.parentId !== undefined &&
					realIds.includes(selected.parentId);
				const virtualSub = parseVirtualSubtaskId(selectedId);
				const isSelectedVirtualChild =
					virtualSub !== null &&
					virtualSub.occurrenceDate === dateKey &&
					rootTasks.some((task) => task.recurrenceId === virtualSub.ruleId);
				if (isSelectedRoot || isSelectedChild || isSelectedVirtualChild) {
					uiStore.closeTaskDetail();
				}
			}

			await Promise.all([
				...realIds.map((taskId) => commands.deleteTask(taskId)),
				...skippedVirtual.map((v) =>
					commands.materializeRecurrenceOccurrence(v.ruleId, v.occurrenceDate, { isSkipped: true })
				)
			]);
			await this.refreshAllTaskViews();

			if (realIds.length > 0) {
				toastStore.show(t('dayCleared'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await Promise.all(realIds.map((taskId) => commands.restoreTask(taskId)));
						await this.refreshAllTaskViews();
					}
				});
			} else {
				toastStore.show(t('dayCleared'));
			}
		});
	}

	async clearCompletedDay(dateKey: string): Promise<void> {
		await this.runAction(async () => {
			const completedTasks = this.getRootTasksForDay(dateKey).filter(
				(task) => task.kind !== 'event' && task.completed && !isVirtualTaskId(task.id)
			);
			if (completedTasks.length === 0) return;

			const completedIds = completedTasks.map((task) => task.id);
			const completedSet = new Set(completedIds);
			const affectedIds = new Set(
				this.weekTasks
					.filter(
						(task) =>
							completedSet.has(task.id) ||
							(task.parentId !== null && completedSet.has(task.parentId))
					)
					.map((task) => task.id)
			);
			if (uiStore.selectedTaskId && affectedIds.has(uiStore.selectedTaskId)) {
				uiStore.closeTaskDetail();
			}

			await Promise.all(completedIds.map((taskId) => commands.deleteTask(taskId)));
			await this.refreshAllTaskViews();
			toastStore.show(t('completedCleared'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await Promise.all(completedIds.map((taskId) => commands.restoreTask(taskId)));
					await this.refreshAllTaskViews();
				}
			});
		});
	}

	async createTaskInDay(scheduledDate: string, title: string, kind: TaskKind = 'task'): Promise<Task> {
		return this.runAction(async () => {
			const created = await commands.createTask({ title, scheduledDate, kind });
			await Promise.all([this.refreshWeek(), this.refreshOverdueCount()]);
			return created;
		});
	}

	async createTimedBlock(
		scheduledDate: string,
		startMinute: number,
		title: string,
		durationMinutes = 60,
		kind: TaskKind = 'task'
	): Promise<Task> {
		return this.runAction(async () => {
			const created = await commands.createTask({
				title,
				scheduledDate,
				startMinute,
				durationMinutes,
				kind
			});
			await Promise.all([this.refreshWeek(), this.refreshOverdueCount()]);
			return created;
		});
	}

	async linkTaskToList(
		taskId: string,
		listId: string | null,
		scope: 'single' | 'future' | 'all' = 'single'
	): Promise<Task> {
		return this.updateTask(taskId, { linkedListId: listId, linkedSpaceId: null }, scope);
	}

	async linkTaskToSpace(
		taskId: string,
		spaceId: string | null,
		scope: 'single' | 'future' | 'all' = 'single'
	): Promise<Task> {
		return this.updateTask(taskId, { linkedSpaceId: spaceId, linkedListId: null }, scope);
	}

	async createTaskInList(listId: string, title: string): Promise<Task> {
		return this.runAction(async () => {
			const created = await commands.createTask({ title, listId });
			await this.refreshLists(uiStore.activeSpaceId);
			return created;
		});
	}

	async createSubtask(parentId: string, title: string): Promise<Task> {
		return this.runAction(async () => {
			const materialized = await this.ensureMaterialized(parentId);
			const realParentId = materialized ? materialized.id : parentId;
			const created = await commands.createTask({ title, parentId: realParentId });
			await this.refreshAllTaskViews();
			return created;
		});
	}

	async duplicateTask(id: string): Promise<Task | null> {
		const task = this.getTaskByIdFromCache(id);
		if (!task) return null;

		return this.runAction(async () => {
			if (task.parentId !== null) {
				const materializedParent = await this.ensureMaterialized(task.parentId);
				const realParentId = materializedParent ? materializedParent.id : task.parentId;
				const created = await commands.createTask({
					title: task.title,
					notes: task.notes,
					parentId: realParentId,
					color: task.color
				});
				await this.refreshAllTaskViews();
				return created;
			}

			const created = await commands.createTask({
				kind: task.kind,
				title: task.title,
				notes: task.notes,
				listId: task.listId,
				scheduledDate: task.scheduledDate,
				startMinute: task.startMinute,
				durationMinutes: task.durationMinutes,
				color: task.color,
				reminderAt: task.reminderAt,
				linkedListId: task.linkedListId,
				linkedSpaceId: task.linkedSpaceId
			});

			if (task.kind !== 'event') {
				const subtasks = this.getSubtasksFromCache(task.id);
				for (const sub of subtasks) {
					await commands.createTask({
						title: sub.title,
						notes: sub.notes,
						parentId: created.id,
						color: sub.color
					});
				}
			}

			await this.refreshAllTaskViews();
			return created;
		});
	}

	async toggleTask(id: string, completed: boolean): Promise<void> {
		await this.runAction(async () => {
			const virtualSub = parseVirtualSubtaskId(id);
			if (virtualSub) {
				const targetSub = await this.resolveVirtualSubtask(virtualSub);
				if (targetSub) {
					await commands.toggleTask(targetSub.id, completed);
					if (uiStore.moveCompletedToBottom) {
						await this.repositionTaskOnToggle(targetSub.id, completed);
					}
				}
				await this.refreshAllTaskViews();
				return;
			}

			const materialized = await this.ensureMaterialized(id, { completed });
			if (!materialized) {
				await commands.toggleTask(id, completed);
			}
			const realId = materialized ? materialized.id : id;
			if (uiStore.moveCompletedToBottom) {
				await this.repositionTaskOnToggle(realId, completed);
			}
			await this.refreshAllTaskViews();
		});
	}

	private async repositionTaskOnToggle(realId: string, completed: boolean): Promise<void> {
		const toggled = await this.resolveTask(realId);
		if (!toggled) return;

		const siblings =
			toggled.parentId !== null
				? this.getSubtasksFromCache(toggled.parentId)
				: toggled.listId
					? this.getRootTasksForLinkedList(toggled.listId)
					: toggled.scheduledDate
						? this.getRootTasksForDay(toggled.scheduledDate)
						: [];
		const others = siblings.filter((t) => t.id !== realId);
		if (others.length === 0) return;

		if (completed) {
			const maxSort = others.reduce((max, t) => Math.max(max, t.sortOrder), 0);
			if (toggled.sortOrder <= maxSort) {
				await commands.updateTask(realId, { sortOrder: maxSort + 1000 });
			}
			return;
		}

		const pendingOthers = others.filter((t) => !t.completed);
		const completedOthers = others.filter((t) => t.completed);
		if (completedOthers.length === 0) return;

		const prev = pendingOthers[pendingOthers.length - 1] ?? null;
		const next = completedOthers[0] ?? null;
		if (!next) return;

		if (!prev) {
			const nextSortOrder = isVirtualTaskId(next.id) ? 1000 : next.sortOrder - 1000;
			if (toggled.sortOrder >= next.sortOrder) {
				await commands.updateTask(realId, { sortOrder: nextSortOrder });
			}
			return;
		}

		if (toggled.sortOrder > prev.sortOrder && toggled.sortOrder < next.sortOrder) return;

		if (next.sortOrder - prev.sortOrder > 0.0001 && !isVirtualTaskId(next.id)) {
			await commands.updateTask(realId, {
				sortOrder: (prev.sortOrder + next.sortOrder) / 2
			});
			return;
		}

		const reordered = [...pendingOthers, toggled, ...completedOthers].filter(
			(t) => !isVirtualTaskId(t.id)
		);
		await Promise.all(
			reordered.map((t, idx) =>
				commands.updateTask(t.id, { sortOrder: (idx + 1) * 1000 })
			)
		);
	}

	async updateTaskTitle(id: string, title: string): Promise<void> {
		await this.updateTask(id, { title });
	}

	async updateTask(
		id: string,
		patch: UpdateTaskInput,
		scope: 'single' | 'future' | 'all' = 'single'
	): Promise<Task> {
		return this.runAction(async () => {
			const virtualSub = parseVirtualSubtaskId(id);
			if (virtualSub) {
				const targetSub = await this.resolveVirtualSubtask(virtualSub);
				if (!targetSub) throw new Error('Subtarea virtual inválida.');
				const updatedSub = await commands.updateTask(targetSub.id, patch);
				await this.refreshAllTaskViews();
				return updatedSub;
			}

			const cached = await this.resolveTask(id);
			const virtualParsed = parseVirtualTaskId(id);
			const ruleId = virtualParsed?.ruleId ?? cached?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ?? cached?.occurrenceDate ?? cached?.scheduledDate ?? null;
			const rule = ruleId
				? (this.recurrenceRules.find((r) => r.id === ruleId) ??
					(await commands.listRecurrenceRules()).find((r) => r.id === ruleId) ??
					null)
				: null;

			const buildVirtualFallback = (targetId: string, sourceRule: RecurrenceRule): Task => ({
				id: targetId,
				kind: sourceRule.kind === 'event' ? 'event' : 'task',
				parentId: null,
				title: sourceRule.title,
				notes: sourceRule.notes,
				completed: false,
				completedAt: null,
				scheduledDate: occurrenceDate,
				startMinute: sourceRule.startMinute,
				durationMinutes: sourceRule.durationMinutes,
				color: sourceRule.color,
				reminderAt: null,
				listId: null,
				linkedListId: sourceRule.linkedListId,
				linkedSpaceId: sourceRule.linkedSpaceId,
				recurrenceId: sourceRule.id,
				occurrenceDate,
				isSkipped: false,
				sortOrder: 900_000,
				updatedAt: sourceRule.updatedAt,
				deletedAt: null
			});

			if ((scope === 'future' || scope === 'all') && ruleId && occurrenceDate && rule && (!cached || cached.parentId === null)) {
				const base = cached ?? {
					title: rule.title,
					notes: rule.notes,
					color: rule.color,
					startMinute: rule.startMinute,
					durationMinutes: rule.durationMinutes,
					linkedListId: rule.linkedListId,
					linkedSpaceId: rule.linkedSpaceId
				};
				const nextTitle = patch.title !== undefined ? patch.title : base.title;
				const nextNotes = patch.notes !== undefined ? patch.notes : base.notes;
				const nextColor = patch.color !== undefined ? patch.color : base.color;
				const nextStartMinute =
					patch.startMinute !== undefined ? patch.startMinute : base.startMinute;
				const nextDuration =
					patch.durationMinutes !== undefined
						? patch.durationMinutes
						: nextStartMinute !== null
							? (base.durationMinutes ?? 60)
							: base.durationMinutes;
				const nextLinkedListId =
					patch.linkedListId !== undefined ? patch.linkedListId : base.linkedListId;
				const nextLinkedSpaceId =
					patch.linkedSpaceId !== undefined ? patch.linkedSpaceId : base.linkedSpaceId;
				const nextReminderOffsetMinutes =
					patch.reminderAt !== undefined
						? patch.reminderAt === null
							? null
							: nextStartMinute !== null
								? Math.max(
										0,
										nextStartMinute -
											(new Date(patch.reminderAt).getHours() * 60 +
												new Date(patch.reminderAt).getMinutes())
									)
								: rule.reminderOffsetMinutes
						: rule.reminderOffsetMinutes;

				const effectiveRulePatch: UpdateTaskInput =
					patch.startMinute !== undefined &&
					patch.startMinute !== null &&
					patch.durationMinutes === undefined &&
					base.durationMinutes === null
						? { ...patch, durationMinutes: 60 }
						: patch;

				if (scope === 'all') {
					const updatedRule = await commands.updateRecurrenceRule(rule.id, {
						title: nextTitle,
						notes: nextNotes,
						color: nextColor,
						startMinute: nextStartMinute,
						durationMinutes: nextDuration,
						reminderOffsetMinutes: nextReminderOffsetMinutes,
						linkedListId: nextLinkedListId,
						linkedSpaceId: nextLinkedSpaceId
					});
					await commands.updateTasksForRule(rule.id, effectiveRulePatch);
					await this.refreshAllTaskViews();
					return (await this.resolveTask(id)) ?? cached ?? buildVirtualFallback(id, updatedRule);
				}

				const today = todayDateKey();
				const cutoffDate = occurrenceDate > today ? occurrenceDate : today;

				if (rule.startDate >= cutoffDate) {
					const updatedRule = await commands.updateRecurrenceRule(rule.id, {
						title: nextTitle,
						notes: nextNotes,
						color: nextColor,
						startMinute: nextStartMinute,
						durationMinutes: nextDuration,
						reminderOffsetMinutes: nextReminderOffsetMinutes,
						linkedListId: nextLinkedListId,
						linkedSpaceId: nextLinkedSpaceId
					});
					await commands.updateTasksForRule(rule.id, effectiveRulePatch);
					await this.refreshAllTaskViews();
					return (await this.resolveTask(id)) ?? cached ?? buildVirtualFallback(id, updatedRule);
				}

				// Split series from cutoffDate while preserving past days (< today)
				await commands.updateRecurrenceRule(rule.id, {
					endDate: addDays(cutoffDate, -1)
				});
				await commands.deleteTasksForRuleFromDate(rule.id, cutoffDate);
				const newRule = await commands.createRecurrenceRule({
					kind: rule.kind,
					title: nextTitle,
					notes: nextNotes,
					rrule: rule.rrule,
					startDate: cutoffDate,
					endDate: rule.endDate,
					startMinute: nextStartMinute,
					durationMinutes: nextDuration,
					color: nextColor,
					reminderOffsetMinutes: nextReminderOffsetMinutes,
					linkedListId: nextLinkedListId,
					linkedSpaceId: nextLinkedSpaceId,
					subtaskTemplates: rule.subtaskTemplates
				});
				const nextVirtualId = makeVirtualTaskId(newRule.id, occurrenceDate);
				if (occurrenceDate >= cutoffDate) {
					if (uiStore.selectedTaskId === id) {
						this.offscreenTask = buildVirtualFallback(nextVirtualId, newRule);
						this.pendingSelectedIdSwap = { from: id, to: nextVirtualId };
					}
				}
				await this.refreshAllTaskViews();
				return (
					(occurrenceDate >= cutoffDate ? this.getTaskByIdFromCache(nextVirtualId) : null) ??
					cached ??
					(await this.resolveTask(id)) ??
					buildVirtualFallback(nextVirtualId, newRule)
				);
			}

			let updated: Task;
			if (isVirtualTaskId(id)) {
				const needsDefaultDuration =
					patch.startMinute !== undefined &&
					patch.startMinute !== null &&
					patch.durationMinutes === undefined &&
					(rule?.durationMinutes ?? null) === null;
				const materialized = await this.ensureMaterialized(id, {
					title: patch.title,
					notes: patch.notes,
					color: patch.color,
					startMinute: patch.startMinute,
					durationMinutes: needsDefaultDuration ? 60 : patch.durationMinutes,
					reminderAt: patch.reminderAt,
					linkedListId: patch.linkedListId,
					linkedSpaceId: patch.linkedSpaceId,
					isSkipped: patch.isSkipped
				});
				if (!materialized) throw new Error('Ocurrencia virtual inválida.');
				updated = materialized;
			} else {
				const needsDefaultDuration =
					patch.startMinute !== undefined &&
					patch.startMinute !== null &&
					patch.durationMinutes === undefined &&
					(cached?.durationMinutes ?? null) === null;
				const effectivePatch = needsDefaultDuration ? { ...patch, durationMinutes: 60 } : patch;
				updated = await commands.updateTask(id, effectivePatch);
			}
			await this.refreshAllTaskViews();
			return updated;
		});
	}

	async moveTaskToDay(
		taskId: string,
		scheduledDate: string,
		startMinute?: number | null,
		durationMinutes?: number | null
	): Promise<Task> {
		return this.runAction(async () => {
			const materialized = await this.ensureMaterialized(taskId);
			const realId = materialized ? materialized.id : taskId;
			const moved = await commands.moveTask(realId, {
				type: 'day',
				scheduledDate,
				startMinute,
				durationMinutes
			});
			if (uiStore.selectedTaskId === realId) {
				this.offscreenTask = moved;
				this.offscreenSubtasks = this.getSubtasksFromCache(realId);
			}
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async moveTaskToList(taskId: string, listId: string): Promise<Task> {
		return this.runAction(async () => {
			const cached = await this.resolveTask(taskId);
			const virtualParsed = parseVirtualTaskId(taskId);
			const ruleId = virtualParsed?.ruleId ?? cached?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ?? cached?.occurrenceDate ?? cached?.scheduledDate ?? null;

			const materialized = await this.ensureMaterialized(taskId);
			const realId = materialized ? materialized.id : taskId;
			const moved = await commands.moveTask(realId, { type: 'list', listId });
			if (ruleId && occurrenceDate) {
				await commands.materializeRecurrenceOccurrence(ruleId, occurrenceDate, { isSkipped: true });
			}
			if (uiStore.selectedTaskId === realId) {
				this.offscreenTask = moved;
				this.offscreenSubtasks = this.getSubtasksFromCache(realId);
			}
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async promoteSubtask(subtaskId: string): Promise<void> {
		await this.runAction(async () => {
			const virtualSub = parseVirtualSubtaskId(subtaskId);
			let realSub: Task | null = null;
			if (virtualSub) {
				realSub = await this.resolveVirtualSubtask(virtualSub);
			} else {
				realSub = await this.resolveTask(subtaskId);
			}
			if (!realSub || !realSub.parentId) return;

			const parentId = realSub.parentId;
			const parent = await this.resolveTask(parentId);
			if (!parent) return;

			if (parent.listId) {
				await commands.moveTask(realSub.id, { type: 'list', listId: parent.listId });
			} else if (parent.scheduledDate) {
				await commands.moveTask(realSub.id, {
					type: 'day',
					scheduledDate: parent.scheduledDate,
					startMinute: null,
					durationMinutes: null
				});
			} else {
				return;
			}

			await this.refreshAllTaskViews();
			await this.moveTaskRelativeTo(realSub.id, parent.id, 'after');

			const promotedId = realSub.id;
			toastStore.show(t('convertedToTask'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await this.moveTaskToSubtask(promotedId, parentId);
				}
			});
		});
	}

	async moveTaskToSubtask(taskId: string, parentId: string): Promise<Task> {
		return this.runAction(async () => {
			const cached = await this.resolveTask(taskId);
			const virtualParsed = parseVirtualTaskId(taskId);
			const ruleId = virtualParsed?.ruleId ?? cached?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ?? cached?.occurrenceDate ?? cached?.scheduledDate ?? null;

			const materializedTask = await this.ensureMaterialized(taskId);
			const materializedParent = await this.ensureMaterialized(parentId);
			const realId = materializedTask ? materializedTask.id : taskId;
			const realParentId = materializedParent ? materializedParent.id : parentId;
			const moved = await commands.moveTask(realId, { type: 'subtask', parentId: realParentId });
			if (ruleId && occurrenceDate) {
				await commands.materializeRecurrenceOccurrence(ruleId, occurrenceDate, { isSkipped: true });
			}
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async moveTaskRelativeTo(
		draggedTaskId: string,
		anchorTaskId: string,
		position: 'before' | 'after'
	): Promise<void> {
		if (draggedTaskId === anchorTaskId) return;
		await this.runAction(async () => {
			const anchor = this.getTaskByIdFromCache(anchorTaskId);
			if (!anchor || anchor.parentId !== null) return;

			const siblings = anchor.listId
				? this.getRootTasksForLinkedList(anchor.listId)
				: anchor.scheduledDate
					? this.getRootTasksForDay(anchor.scheduledDate)
					: [];
			if (siblings.length === 0) return;

			const others = siblings.filter((t) => t.id !== draggedTaskId);
			const anchorIdx = others.findIndex((t) => t.id === anchor.id);
			if (anchorIdx === -1) return;

			const insertIdx = position === 'before' ? anchorIdx : anchorIdx + 1;
			const prev = insertIdx > 0 ? others[insertIdx - 1] : null;
			const next = insertIdx < others.length ? others[insertIdx] : null;

			let nextSortOrder: number;
			let needsNormalize = false;
			if (!prev && !next) {
				nextSortOrder = 1000;
			} else if (!prev && next) {
				nextSortOrder = isVirtualTaskId(next.id) ? 1000 : next.sortOrder - 1000;
			} else if (prev && !next) {
				nextSortOrder = prev.sortOrder + 1000;
			} else if (prev && next) {
				if (next.sortOrder - prev.sortOrder > 0.0001) {
					nextSortOrder = (prev.sortOrder + next.sortOrder) / 2;
				} else {
					nextSortOrder = (insertIdx + 1) * 1000;
					needsNormalize = true;
				}
			} else {
				nextSortOrder = 1000;
			}

			const cachedDragged = await this.resolveTask(draggedTaskId);
			const virtualParsed = parseVirtualTaskId(draggedTaskId);
			const ruleId = virtualParsed?.ruleId ?? cachedDragged?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ??
				cachedDragged?.occurrenceDate ??
				cachedDragged?.scheduledDate ??
				null;

			const materialized = await this.ensureMaterialized(draggedTaskId);
			const realId = materialized ? materialized.id : draggedTaskId;
			const dragged = materialized ?? cachedDragged;

			const sameContainer =
				dragged !== null &&
				dragged.parentId === null &&
				((anchor.listId !== null && dragged.listId === anchor.listId) ||
					(anchor.scheduledDate !== null && dragged.scheduledDate === anchor.scheduledDate));

			const shouldClearTime =
				uiStore.weekViewMode === 'blocks' &&
				anchor.scheduledDate !== null &&
				anchor.startMinute === null;

			if (sameContainer && !isVirtualTaskId(draggedTaskId)) {
				await commands.updateTask(realId, {
					sortOrder: nextSortOrder,
					...(shouldClearTime && dragged.startMinute !== null
						? { startMinute: null, durationMinutes: null }
						: {})
				});
			} else if (anchor.listId) {
				await commands.moveTask(realId, {
					type: 'list',
					listId: anchor.listId,
					sortOrder: nextSortOrder
				});
				if (ruleId && occurrenceDate) {
					await commands.materializeRecurrenceOccurrence(ruleId, occurrenceDate, {
						isSkipped: true
					});
				}
			} else if (anchor.scheduledDate) {
				await commands.moveTask(realId, {
					type: 'day',
					scheduledDate: anchor.scheduledDate,
					sortOrder: nextSortOrder,
					...(shouldClearTime ? { startMinute: null, durationMinutes: null } : {})
				});
			} else {
				return;
			}

			if (needsNormalize) {
				const orderedRealIds = [
					...others.slice(0, insertIdx).filter((t) => !isVirtualTaskId(t.id)).map((t) => t.id),
					realId,
					...others.slice(insertIdx).filter((t) => !isVirtualTaskId(t.id)).map((t) => t.id)
				];
				await Promise.all(
					orderedRealIds.map((id, idx) =>
						commands.updateTask(id, { sortOrder: (idx + 1) * 1000 })
					)
				);
			}

			await this.refreshAllTaskViews();
		});
	}

	async reorderSubtask(
		parentId: string,
		draggedSubId: string,
		targetSubId: string,
		position: 'before' | 'after'
	): Promise<void> {
		if (draggedSubId === targetSubId) return;
		await this.runAction(async () => {
			const materializedParent = await this.ensureMaterialized(parentId);
			const realParentId = materializedParent ? materializedParent.id : parentId;
			if (materializedParent && realParentId !== parentId) {
				await this.refreshWeek();
			}

			const virtualDragged = parseVirtualSubtaskId(draggedSubId);
			const virtualTarget = parseVirtualSubtaskId(targetSubId);
			const realDragged = virtualDragged
				? await this.resolveVirtualSubtask(virtualDragged)
				: this.getTaskByIdFromCache(draggedSubId);
			const realTarget = virtualTarget
				? await this.resolveVirtualSubtask(virtualTarget)
				: this.getTaskByIdFromCache(targetSubId);
			if (!realDragged || !realTarget) return;

			const siblings = this.getSubtasksFromCache(realParentId);
			const others = siblings.filter((s) => s.id !== realDragged.id);
			const targetIdx = others.findIndex((s) => s.id === realTarget.id);
			if (targetIdx === -1) return;

			const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
			const reordered = [
				...others.slice(0, insertIdx),
				realDragged,
				...others.slice(insertIdx)
			];
			await Promise.all(
				reordered.map((sub, idx) =>
					commands.updateTask(sub.id, { sortOrder: (idx + 1) * 1000 })
				)
			);
			await this.refreshAllTaskViews();
		});
	}

	async deleteTask(id: string): Promise<void> {
		await this.runAction(async () => {
			const virtualSub = parseVirtualSubtaskId(id);
			if (virtualSub) {
				const targetSub = await this.resolveVirtualSubtask(virtualSub);
				if (targetSub) {
					await commands.deleteTask(targetSub.id);
					await this.refreshAllTaskViews();
					toastStore.show(t('taskDeleted'), {
						undoLabel: t('undo'),
						onUndo: async () => {
							await commands.restoreTask(targetSub.id);
							await this.refreshAllTaskViews();
						}
					});
				}
				return;
			}

			const existing = await this.resolveTask(id);
			if (isVirtualTaskId(id) || (existing && existing.parentId === null && existing.recurrenceId)) {
				await this.deleteRecurringOccurrence(id, 'single');
				return;
			}

			if (uiStore.selectedTaskId === id) {
				if (uiStore.canGoBackTaskDetail) {
					uiStore.goBackTaskDetail();
				} else {
					uiStore.closeTaskDetail();
				}
			}
			await commands.deleteTask(id);
			await this.refreshAllTaskViews();
			toastStore.show(t('taskDeleted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.restoreTask(id);
					await this.refreshAllTaskViews();
				}
			});
		});
	}

	async deleteRecurringOccurrence(
		taskId: string,
		scope: 'single' | 'future' | 'all'
	): Promise<void> {
		await this.runAction(async () => {
			const existing = await this.resolveTask(taskId);
			const virtualParsed = parseVirtualTaskId(taskId);
			const ruleId = virtualParsed?.ruleId ?? existing?.recurrenceId ?? null;
			const occurrenceDate =
				virtualParsed?.occurrenceDate ?? existing?.occurrenceDate ?? existing?.scheduledDate ?? null;

			if (uiStore.selectedTaskId === taskId) {
				uiStore.closeTaskDetail();
			}
			if (uiStore.pendingRecurringDeleteTaskId === taskId) {
				uiStore.clearRecurringDelete();
			}

			if (scope === 'single' || !ruleId || !occurrenceDate) {
				let realId = taskId;
				if (isVirtualTaskId(taskId)) {
					const materialized = await this.ensureMaterialized(taskId, { isSkipped: true });
					if (!materialized) return;
					realId = materialized.id;
				} else {
					await commands.updateTask(taskId, { isSkipped: true });
				}
				await this.refreshAllTaskViews();
				toastStore.show(t('occurrenceDeleted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.restoreTask(realId);
						await this.refreshAllTaskViews();
					}
				});
				return;
			}

			const rule = this.recurrenceRules.find((r) => r.id === ruleId);
			if (!rule) {
				await commands.deleteTask(taskId);
				await this.refreshAllTaskViews();
				return;
			}

			if (scope === 'all') {
				const previousEndDate = rule.endDate;
				const deletedIds = await commands.deleteTasksForRuleFromDate(rule.id, '0000-01-01');
				await commands.deleteRecurrenceRule(rule.id);
				await this.refreshAllTaskViews();
				toastStore.show(t('seriesDeleted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.restoreRecurrenceRule(rule.id, previousEndDate, deletedIds);
						await this.refreshAllTaskViews();
					}
				});
				return;
			}

			const today = todayDateKey();
			const cutoffDate = occurrenceDate > today ? occurrenceDate : today;
			const previousEndDate = rule.endDate;
			const deletedIds = await commands.deleteTasksForRuleFromDate(rule.id, cutoffDate);
			if (rule.startDate >= cutoffDate) {
				await commands.deleteRecurrenceRule(rule.id);
			} else {
				await commands.updateRecurrenceRule(rule.id, {
					endDate: addDays(cutoffDate, -1)
				});
			}
			await this.refreshAllTaskViews();
			toastStore.show(t('seriesDeleted'), {
				undoLabel: t('undo'),
				onUndo: async () => {
					await commands.restoreRecurrenceRule(rule.id, previousEndDate, deletedIds);
					await this.refreshAllTaskViews();
				}
			});
		});
	}

	async setTaskRecurrence(
		taskId: string,
		rrule: string | null,
		endDate: string | null = null
	): Promise<void> {
		await this.runAction(async () => {
			if (isVirtualTaskId(taskId)) {
				const parsed = parseVirtualTaskId(taskId);
				if (!parsed) return;
				if (rrule === null) {
					if (uiStore.selectedTaskId === taskId) uiStore.closeTaskDetail();
					await commands.deleteRecurrenceRule(parsed.ruleId);
				} else {
					await commands.updateRecurrenceRule(parsed.ruleId, { rrule, endDate });
				}
				await this.refreshAllTaskViews();
				return;
			}

			const task = await this.resolveTask(taskId);
			if (!task || task.parentId !== null) return;

			if (rrule === null) {
				if (task.recurrenceId) {
					await commands.deleteRecurrenceRule(task.recurrenceId);
				}
				await this.refreshAllTaskViews();
				return;
			}

			if (task.recurrenceId) {
				await commands.updateRecurrenceRule(task.recurrenceId, {
					rrule,
					endDate,
					title: task.title,
					notes: task.notes,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes,
					color: task.color,
					linkedListId: task.linkedListId,
					linkedSpaceId: task.linkedSpaceId
				});
			} else {
				const startDate = task.scheduledDate ?? todayDateKey();
				let subs = this.getSubtasksFromCache(task.id).map((s) => s.title);
				if (subs.length === 0 && task.scheduledDate) {
					const dayTasks = await commands.listWeekTasks(task.scheduledDate, task.scheduledDate);
					subs = this.getSubtasksFor(task.id, dayTasks).map((s) => s.title);
				} else if (subs.length === 0 && task.listId) {
					const listTasks = await commands.listTasksForLists([task.listId]);
					subs = this.getSubtasksFor(task.id, listTasks).map((s) => s.title);
				}
				let reminderOffsetMinutes: number | null = null;
				if (task.startMinute !== null && task.reminderAt !== null) {
					const d = new Date(task.reminderAt);
					const remMin = d.getHours() * 60 + d.getMinutes();
					reminderOffsetMinutes = Math.max(0, task.startMinute - remMin);
				}
				const createdRule = await commands.createRecurrenceRule({
					kind: task.kind,
					title: task.title,
					notes: task.notes,
					rrule,
					startDate,
					endDate,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes,
					color: task.color,
					reminderOffsetMinutes,
					linkedListId: task.linkedListId,
					linkedSpaceId: task.linkedSpaceId,
					subtaskTemplates: subs
				});
				await commands.updateTask(task.id, {
					recurrenceId: createdRule.id,
					occurrenceDate: startDate
				});
			}
			await this.refreshAllTaskViews();
		});
	}

	async deleteRecurrenceSeries(ruleId: string): Promise<void> {
		await this.runAction(async () => {
			if (uiStore.selectedTaskId && parseVirtualTaskId(uiStore.selectedTaskId)?.ruleId === ruleId) {
				uiStore.closeTaskDetail();
			}
			await commands.deleteRecurrenceRule(ruleId);
			await this.refreshAllTaskViews();
		});
	}

	getRecurrenceRuleForTask(task: Task): RecurrenceRule | null {
		if (!task.recurrenceId) return null;
		return this.recurrenceRuleById.get(task.recurrenceId) ?? null;
	}

	async rolloverOverdue(): Promise<number> {
		return this.runAction(async () => {
			const moved = await commands.rolloverOverdueTasks(todayDateKey());
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async exportBackup(): Promise<BackupPayload> {
		return this.runAction(() => commands.exportBackup(), false);
	}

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
		return source
			.filter((t) => t.parentId === parentId)
			.sort(compareTasksByOrder);
	}

	getRootTasksForDay(dateKey: string): Task[] {
		return this.rootTasksByDay.get(dateKey) ?? EMPTY_TASKS;
	}

	getRootTasksForList(listId: string): Task[] {
		return this.rootTasksByList.get(listId) ?? EMPTY_TASKS;
	}

	getListTitleById(listId: string | null): string | null {
		if (!listId) return null;
		return this.listById.get(listId)?.title ?? null;
	}

	getSpaceTitleById(spaceId: string | null): string | null {
		if (!spaceId) return null;
		return this.spaceById.get(spaceId)?.title ?? null;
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
		return {
			completed: roots.filter((t) => t.completed).length,
			total: roots.length
		};
	}

	getSpaceProgress(spaceId: string): { completed: number; total: number } {
		const lists = this.getListsInSpace(spaceId);
		let completed = 0;
		let total = 0;
		for (const l of lists) {
			const p = this.getListProgress(l.id);
			completed += p.completed;
			total += p.total;
		}
		return { completed, total };
	}

	async search(query: string): Promise<SearchResults> {
		return commands.search(query);
	}

	async openSearchTaskResult(match: SearchTaskMatch): Promise<void> {
		const rootTask = match.parentTask ?? match.task;
		if (rootTask.scheduledDate) {
			if (uiStore.layoutMode === 'lists') {
				uiStore.setLayoutMode('split');
			}
			uiStore.setMobileTab('week');
			await this.goToDate(rootTask.scheduledDate);
			uiStore.openTaskDetail(rootTask.id);
			return;
		}
		if (rootTask.listId) {
			const list = this.allLists.find((l) => l.id === rootTask.listId);
			if (uiStore.layoutMode === 'week') {
				uiStore.setLayoutMode('split');
			}
			uiStore.setMobileTab('lists');
			await this.setActiveSpace(list?.spaceId ?? null);
			uiStore.openTaskDetail(rootTask.id);
		}
	}

	async openSearchRuleResult(rule: RecurrenceRule): Promise<void> {
		const today = todayDateKey();
		const upcoming = expandRecurrenceInRange(rule, today, addDays(today, 366));
		const targetDate = upcoming[0] ?? rule.endDate ?? rule.startDate;
		if (uiStore.layoutMode === 'lists') {
			uiStore.setLayoutMode('split');
		}
		uiStore.setMobileTab('week');
		await this.goToDate(targetDate);
		const existing = this.weekTasks.find(
			(t) =>
				t.parentId === null &&
				t.recurrenceId === rule.id &&
				(t.occurrenceDate === targetDate || t.scheduledDate === targetDate)
		);
		uiStore.openTaskDetail(existing ? existing.id : makeVirtualTaskId(rule.id, targetDate));
	}

	async openSearchListResult(list: TaskList): Promise<void> {
		if (uiStore.layoutMode === 'week') {
			uiStore.setLayoutMode('split');
		}
		uiStore.setMobileTab('lists');
		await this.setActiveSpace(list.spaceId);
	}
}

export const plannerStore = new PlannerStore();

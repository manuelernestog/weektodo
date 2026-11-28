import { commands } from '$lib/commands';
import type { MaterializeRecurrenceOverrides, UpdateTaskInput } from '$lib/db';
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
	todayDateKey
} from '$lib/domain/dates';
import { computeReminderEpochMs } from '$lib/domain/notifications';
import {
	expandRecurrenceInRange,
	isVirtualTaskId,
	makeVirtualTaskId,
	parseVirtualTaskId
} from '$lib/domain/recurrence';
import type { RecurrenceRule, Space, Task, TaskList } from '$lib/domain/types';
import { i18n } from '$lib/i18n';
import { uiStore } from './ui.svelte';

const VIRTUAL_SUB_PREFIX = 'virtualsub:';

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
	lists = $state<TaskList[]>([]);
	allLists = $state<TaskList[]>([]);
	weekTasks = $state<Task[]>([]);
	listTasks = $state<Task[]>([]);
	linkedTasks = $state<Task[]>([]);
	recurrenceRules = $state<RecurrenceRule[]>([]);
	overdueCount = $state<number>(0);
	initialized = $state<boolean>(false);
	loading = $state<boolean>(false);
	error = $state<string | null>(null);

	weekDays = $derived(
		getWeekDays(this.anchorDate, uiStore.weekStartsOn, i18n.locale, uiStore.hideWeekends)
	);
	weekRangeLabel = $derived(formatWeekRange(this.weekDays, i18n.locale));

	private async runAction<T>(fn: () => Promise<T>): Promise<T> {
		this.error = null;
		try {
			return await fn();
		} catch (err) {
			this.error = err instanceof Error ? err.message : 'Ocurrió un error inesperado.';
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
			this.error = err instanceof Error ? err.message : 'No se pudo inicializar la base de datos.';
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
		const { startDate, endDate } = getWeekQueryBounds(this.anchorDate, uiStore.weekStartsOn);
		const [realTasks, rules] = await Promise.all([
			commands.listWeekTasks(startDate, endDate),
			commands.listRecurrenceRules()
		]);
		this.recurrenceRules = rules;

		// Registrar todas las ocurrencias ya materializadas (incluidas isSkipped)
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

		// Proyectar ocurrencias virtuales para fechas sin materializar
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

		this.weekTasks = [...visibleReal, ...virtualTasks];
		await this.refreshLinkedTasks();
	}

	async refreshLinkedTasks(): Promise<void> {
		const listIds = new Set<string>();
		for (const t of this.weekTasks) {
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

	private async refreshAllTaskViews(): Promise<void> {
		await Promise.all([
			this.refreshWeek(),
			this.refreshLists(uiStore.activeSpaceId),
			this.refreshOverdueCount()
		]);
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
			uiStore.openTaskDetail(materialized.id);
		}
		if (uiStore.focusTaskId === taskId) {
			uiStore.openFocusDrawer(materialized.id);
		}
		return materialized;
	}

	async prevWeek(): Promise<void> {
		this.anchorDate = addDays(this.anchorDate, -7);
		await this.runAction(() => this.refreshWeek());
	}

	async nextWeek(): Promise<void> {
		this.anchorDate = addDays(this.anchorDate, 7);
		await this.runAction(() => this.refreshWeek());
	}

	async goToToday(): Promise<void> {
		this.anchorDate = todayDateKey();
		await this.runAction(() => this.refreshWeek());
	}

	async goToDate(dateKey: string): Promise<void> {
		this.anchorDate = dateKey;
		await this.runAction(() => this.refreshWeek());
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
		await this.runAction(() => this.refreshLists(spaceId));
	}

	async createSpace(title: string): Promise<Space> {
		return this.runAction(async () => {
			const created = await commands.createSpace({ title });
			await this.refreshSpaces();
			await this.setActiveSpace(created.id);
			return created;
		});
	}

	async deleteSpace(id: string): Promise<void> {
		await this.runAction(async () => {
			await commands.deleteSpace(id);
			if (uiStore.activeSpaceId === id) {
				uiStore.setActiveSpace(null);
			}
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
		});
	}

	async createList(title: string, spaceId: string | null = uiStore.activeSpaceId): Promise<TaskList> {
		return this.runAction(async () => {
			const created = await commands.createList({ title, spaceId });
			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId)]);
			return created;
		});
	}

	async updateListTitle(id: string, title: string): Promise<void> {
		await this.runAction(async () => {
			await commands.updateList(id, { title });
			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId)]);
		});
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
			await commands.deleteList(id);
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
		});
	}

	async createTaskInDay(scheduledDate: string, title: string): Promise<Task> {
		return this.runAction(async () => {
			const created = await commands.createTask({ title, scheduledDate });
			await Promise.all([this.refreshWeek(), this.refreshOverdueCount()]);
			return created;
		});
	}

	async createTimedBlock(
		scheduledDate: string,
		startMinute: number,
		title: string,
		durationMinutes = 60
	): Promise<Task> {
		return this.runAction(async () => {
			const created = await commands.createTask({
				title,
				scheduledDate,
				startMinute,
				durationMinutes
			});
			await Promise.all([this.refreshWeek(), this.refreshOverdueCount()]);
			return created;
		});
	}

	async linkTaskToList(taskId: string, listId: string | null): Promise<Task> {
		return this.updateTask(taskId, { linkedListId: listId, linkedSpaceId: null });
	}

	async linkTaskToSpace(taskId: string, spaceId: string | null): Promise<Task> {
		return this.updateTask(taskId, { linkedSpaceId: spaceId, linkedListId: null });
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

	async toggleTask(id: string, completed: boolean): Promise<void> {
		await this.runAction(async () => {
			const virtualSub = parseVirtualSubtaskId(id);
			if (virtualSub) {
				const materializedParent = await commands.materializeRecurrenceOccurrence(
					virtualSub.ruleId,
					virtualSub.occurrenceDate
				);
				await this.refreshWeek();
				const subs = this.getSubtasksFor(materializedParent.id, this.weekTasks);
				const targetSub = subs[virtualSub.index];
				if (targetSub) {
					await commands.toggleTask(targetSub.id, completed);
				}
				await this.refreshAllTaskViews();
				return;
			}

			const materialized = await this.ensureMaterialized(id, { completed });
			if (!materialized) {
				await commands.toggleTask(id, completed);
			}
			await this.refreshAllTaskViews();
		});
	}

	async updateTaskTitle(id: string, title: string): Promise<void> {
		await this.updateTask(id, { title });
	}

	async updateTask(id: string, patch: UpdateTaskInput): Promise<Task> {
		return this.runAction(async () => {
			let updated: Task;
			if (isVirtualTaskId(id)) {
				const materialized = await this.ensureMaterialized(id, {
					title: patch.title,
					notes: patch.notes,
					color: patch.color,
					startMinute: patch.startMinute,
					durationMinutes: patch.durationMinutes,
					reminderAt: patch.reminderAt,
					linkedListId: patch.linkedListId,
					linkedSpaceId: patch.linkedSpaceId,
					isSkipped: patch.isSkipped
				});
				if (!materialized) throw new Error('Ocurrencia virtual inválida.');
				updated = materialized;
			} else {
				updated = await commands.updateTask(id, patch);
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
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async moveTaskToList(taskId: string, listId: string): Promise<Task> {
		return this.runAction(async () => {
			const materialized = await this.ensureMaterialized(taskId);
			const realId = materialized ? materialized.id : taskId;
			const moved = await commands.moveTask(realId, { type: 'list', listId });
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async moveTaskToSubtask(taskId: string, parentId: string): Promise<Task> {
		return this.runAction(async () => {
			const materializedTask = await this.ensureMaterialized(taskId);
			const materializedParent = await this.ensureMaterialized(parentId);
			const realId = materializedTask ? materializedTask.id : taskId;
			const realParentId = materializedParent ? materializedParent.id : parentId;
			const moved = await commands.moveTask(realId, { type: 'subtask', parentId: realParentId });
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async deleteTask(id: string): Promise<void> {
		await this.runAction(async () => {
			if (uiStore.selectedTaskId === id) {
				uiStore.closeTaskDetail();
			}
			if (uiStore.focusTaskId === id) {
				uiStore.closeFocusDrawer();
			}
			if (isVirtualTaskId(id)) {
				await this.ensureMaterialized(id, { isSkipped: true });
				await this.refreshAllTaskViews();
				return;
			}
			const existing = this.getTaskByIdFromCache(id);
			if (existing && existing.parentId === null && existing.recurrenceId) {
				await commands.updateTask(id, { isSkipped: true });
			} else {
				await commands.deleteTask(id);
			}
			await this.refreshAllTaskViews();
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

			const task = this.getTaskByIdFromCache(taskId);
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
				const subs = this.getSubtasksFromCache(task.id).map((s) => s.title);
				let reminderOffsetMinutes: number | null = null;
				if (task.startMinute !== null && task.reminderAt !== null) {
					const d = new Date(task.reminderAt);
					const remMin = d.getHours() * 60 + d.getMinutes();
					reminderOffsetMinutes = Math.max(0, task.startMinute - remMin);
				}
				const createdRule = await commands.createRecurrenceRule({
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
		return this.recurrenceRules.find((r) => r.id === task.recurrenceId) ?? null;
	}

	async rolloverOverdue(): Promise<number> {
		return this.runAction(async () => {
			const moved = await commands.rolloverOverdueTasks(todayDateKey());
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async exportBackup(): Promise<BackupPayload> {
		return this.runAction(() => commands.exportBackup());
	}

	async importBackup(rawText: string): Promise<ImportBackupResult> {
		return this.runAction(async () => {
			const payload = parseBackupJson(rawText);
			const result = await commands.importBackup(payload);
			await Promise.all([this.refreshSpaces(), this.refreshAllTaskViews()]);
			return result;
		});
	}

	getTaskByIdFromCache(id: string): Task | null {
		return (
			this.weekTasks.find((t) => t.id === id) ??
			this.listTasks.find((t) => t.id === id) ??
			null
		);
	}

	getSubtasksFromCache(parentId: string): Task[] {
		const fromWeek = this.weekTasks.filter((t) => t.parentId === parentId);
		if (fromWeek.length > 0) return fromWeek;
		return this.listTasks.filter((t) => t.parentId === parentId);
	}

	hasSubtasks(taskId: string): boolean {
		return (
			this.weekTasks.some((t) => t.parentId === taskId) ||
			this.listTasks.some((t) => t.parentId === taskId)
		);
	}

	getSubtasksFor(parentId: string, source: Task[]): Task[] {
		return source.filter((t) => t.parentId === parentId);
	}

	getRootTasksForDay(dateKey: string): Task[] {
		return this.weekTasks.filter((t) => t.parentId === null && t.scheduledDate === dateKey);
	}

	getRootTasksForList(listId: string): Task[] {
		return this.listTasks.filter((t) => t.parentId === null && t.listId === listId);
	}

	getListTitleById(listId: string | null): string | null {
		if (!listId) return null;
		return this.allLists.find((l) => l.id === listId)?.title ?? null;
	}

	getSpaceTitleById(spaceId: string | null): string | null {
		if (!spaceId) return null;
		return this.spaces.find((s) => s.id === spaceId)?.title ?? null;
	}

	getListsInSpace(spaceId: string): TaskList[] {
		return this.allLists.filter((l) => l.spaceId === spaceId);
	}

	private getMergedLinkedPool(): Task[] {
		if (this.linkedTasks.length === 0) return this.listTasks;
		const map = new Map<string, Task>();
		for (const t of this.listTasks) map.set(t.id, t);
		for (const t of this.linkedTasks) map.set(t.id, t);
		return Array.from(map.values());
	}

	getRootTasksForLinkedList(listId: string): Task[] {
		return this.getMergedLinkedPool().filter(
			(t) => t.parentId === null && t.listId === listId
		);
	}

	getSubtasksForLinkedTask(parentId: string): Task[] {
		return this.getMergedLinkedPool().filter((t) => t.parentId === parentId);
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
}

export const plannerStore = new PlannerStore();

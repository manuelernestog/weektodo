import { commands } from '$lib/commands';
import type { UpdateTaskInput } from '$lib/db';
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
import type { Space, Task, TaskList } from '$lib/domain/types';
import { i18n } from '$lib/i18n';
import { uiStore } from './ui.svelte';

class PlannerStore {
	anchorDate = $state<string>(todayDateKey());
	spaces = $state<Space[]>([]);
	lists = $state<TaskList[]>([]);
	allLists = $state<TaskList[]>([]);
	weekTasks = $state<Task[]>([]);
	listTasks = $state<Task[]>([]);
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
		this.weekTasks = await commands.listWeekTasks(startDate, endDate);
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
		const list = await commands.listScheduledDatesInRange(startDate, endDate);
		return new Set(list);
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

	async createTaskInList(listId: string, title: string): Promise<Task> {
		return this.runAction(async () => {
			const created = await commands.createTask({ title, listId });
			await this.refreshLists(uiStore.activeSpaceId);
			return created;
		});
	}

	async createSubtask(parentId: string, title: string): Promise<Task> {
		return this.runAction(async () => {
			const created = await commands.createTask({ title, parentId });
			await this.refreshAllTaskViews();
			return created;
		});
	}

	async toggleTask(id: string, completed: boolean): Promise<void> {
		await this.runAction(async () => {
			await commands.toggleTask(id, completed);
			await this.refreshAllTaskViews();
		});
	}

	async updateTaskTitle(id: string, title: string): Promise<void> {
		await this.updateTask(id, { title });
	}

	async updateTask(id: string, patch: UpdateTaskInput): Promise<Task> {
		return this.runAction(async () => {
			const updated = await commands.updateTask(id, patch);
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
			const moved = await commands.moveTask(taskId, {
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
			const moved = await commands.moveTask(taskId, { type: 'list', listId });
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async moveTaskToSubtask(taskId: string, parentId: string): Promise<Task> {
		return this.runAction(async () => {
			const moved = await commands.moveTask(taskId, { type: 'subtask', parentId });
			await this.refreshAllTaskViews();
			return moved;
		});
	}

	async deleteTask(id: string): Promise<void> {
		await this.runAction(async () => {
			if (uiStore.selectedTaskId === id) {
				uiStore.closeTaskDetail();
			}
			await commands.deleteTask(id);
			await this.refreshAllTaskViews();
		});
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
}

export const plannerStore = new PlannerStore();

import { commands } from '$lib/commands';
import { addDays, formatWeekRange, getWeekDays, todayDateKey } from '$lib/domain/dates';
import type { Space, Task, TaskList } from '$lib/domain/types';
import { uiStore } from './ui.svelte';

class PlannerStore {
	anchorDate = $state<string>(todayDateKey());
	spaces = $state<Space[]>([]);
	lists = $state<TaskList[]>([]);
	allLists = $state<TaskList[]>([]);
	weekTasks = $state<Task[]>([]);
	listTasks = $state<Task[]>([]);
	initialized = $state<boolean>(false);
	loading = $state<boolean>(false);
	error = $state<string | null>(null);

	weekDays = $derived(getWeekDays(this.anchorDate, 1));
	weekRangeLabel = $derived(formatWeekRange(this.weekDays));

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
			await Promise.all([this.refreshSpaces(), this.refreshWeek(), this.refreshLists(uiStore.activeSpaceId)]);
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
		const days = this.weekDays;
		if (days.length === 0) {
			this.weekTasks = [];
			return;
		}
		this.weekTasks = await commands.listWeekTasks(days[0].dateKey, days[days.length - 1].dateKey);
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
			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId), this.refreshWeek()]);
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
			await Promise.all([this.refreshSpaces(), this.refreshLists(uiStore.activeSpaceId), this.refreshWeek()]);
		});
	}

	async createTaskInDay(scheduledDate: string, title: string): Promise<Task> {
		return this.runAction(async () => {
			const created = await commands.createTask({ title, scheduledDate });
			await this.refreshWeek();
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
			await Promise.all([this.refreshWeek(), this.refreshLists(uiStore.activeSpaceId)]);
			return created;
		});
	}

	async toggleTask(id: string, completed: boolean): Promise<void> {
		await this.runAction(async () => {
			await commands.toggleTask(id, completed);
			await Promise.all([this.refreshWeek(), this.refreshLists(uiStore.activeSpaceId)]);
		});
	}

	async updateTaskTitle(id: string, title: string): Promise<void> {
		await this.runAction(async () => {
			await commands.updateTask(id, { title });
			await Promise.all([this.refreshWeek(), this.refreshLists(uiStore.activeSpaceId)]);
		});
	}

	async deleteTask(id: string): Promise<void> {
		await this.runAction(async () => {
			await commands.deleteTask(id);
			await Promise.all([this.refreshWeek(), this.refreshLists(uiStore.activeSpaceId)]);
		});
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

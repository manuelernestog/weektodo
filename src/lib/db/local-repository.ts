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
import { normalizeTitle, validateTaskInvariants } from '$lib/domain/validation';
import type {
	CreateListInput,
	CreateSpaceInput,
	CreateTaskInput,
	DbRepository,
	MoveTaskTarget,
	UpdateListInput,
	UpdateSpaceInput,
	UpdateTaskInput
} from './index';

const STORAGE_KEY = 'weektodo_v3_local_db';

interface LocalState {
	deviceId: string;
	spaces: Space[];
	lists: TaskList[];
	tasks: Task[];
	recurrenceRules: RecurrenceRule[];
	oplog: SyncOp[];
}

function createEmptyState(): LocalState {
	return {
		deviceId: uuidv7(),
		spaces: [],
		lists: [],
		tasks: [],
		recurrenceRules: [],
		oplog: []
	};
}

/**
 * Repositorio de respaldo en localStorage para previsualizar en navegador sin runtime Tauri.
 */
export class LocalRepository implements DbRepository {
	private state: LocalState = createEmptyState();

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
				oplog: parsed.oplog ?? []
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

	async listSpaces(): Promise<Space[]> {
		return this.state.spaces
			.filter((s) => s.deletedAt === null && !s.isArchived)
			.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
	}

	async createSpace(input: CreateSpaceInput): Promise<Space> {
		const now = nowUtcMs();
		const created: Space = {
			id: uuidv7(),
			title: normalizeTitle(input.title, 'nombre del espacio'),
			color: input.color ?? null,
			icon: input.icon ?? null,
			sortOrder: this.nextOrder(this.state.spaces.filter((s) => s.deletedAt === null)),
			isArchived: false,
			updatedAt: now,
			deletedAt: null
		};
		this.state.spaces.push(created);
		this.recordOp('space', created.id, 'upsert', created, now);
		this.persist();
		return created;
	}

	async updateSpace(id: string, patch: UpdateSpaceInput): Promise<Space> {
		const idx = this.state.spaces.findIndex((s) => s.id === id && s.deletedAt === null);
		if (idx === -1) throw new Error('Espacio no encontrado.');
		const current = this.state.spaces[idx];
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
		this.state.spaces[idx] = updated;
		this.recordOp('space', id, 'upsert', updated, now);
		this.persist();
		return updated;
	}

	async deleteSpace(id: string): Promise<void> {
		const now = nowUtcMs();
		for (const list of this.state.lists) {
			if (list.deletedAt === null && list.spaceId === id) {
				list.spaceId = null;
				list.updatedAt = now;
			}
		}
		for (const task of this.state.tasks) {
			if (task.deletedAt === null && task.linkedSpaceId === id) {
				task.linkedSpaceId = null;
				task.updatedAt = now;
			}
		}
		const target = this.state.spaces.find((s) => s.id === id && s.deletedAt === null);
		if (target) {
			target.deletedAt = now;
			target.updatedAt = now;
		}
		this.recordOp('space', id, 'delete', { id, deletedAt: now }, now);
		this.persist();
	}

	async listTaskLists(spaceId: string | null = null): Promise<TaskList[]> {
		return this.state.lists
			.filter((l) => l.deletedAt === null && !l.isArchived && l.spaceId === spaceId)
			.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
	}

	async listAllTaskLists(): Promise<TaskList[]> {
		return this.state.lists
			.filter((l) => l.deletedAt === null && !l.isArchived)
			.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
	}

	async createTaskList(input: CreateListInput): Promise<TaskList> {
		const now = nowUtcMs();
		const spaceId = input.spaceId ?? null;
		const created: TaskList = {
			id: uuidv7(),
			spaceId,
			title: normalizeTitle(input.title, 'nombre de la lista'),
			description: input.description ?? null,
			color: input.color ?? null,
			icon: input.icon ?? null,
			dueDate: input.dueDate ?? null,
			sortOrder: this.nextOrder(
				this.state.lists.filter((l) => l.deletedAt === null && l.spaceId === spaceId)
			),
			isArchived: false,
			updatedAt: now,
			deletedAt: null
		};
		this.state.lists.push(created);
		this.recordOp('list', created.id, 'upsert', created, now);
		this.persist();
		return created;
	}

	async updateTaskList(id: string, patch: UpdateListInput): Promise<TaskList> {
		const idx = this.state.lists.findIndex((l) => l.id === id && l.deletedAt === null);
		if (idx === -1) throw new Error('Lista no encontrada.');
		const current = this.state.lists[idx];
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
		this.state.lists[idx] = updated;
		this.recordOp('list', id, 'upsert', updated, now);
		this.persist();
		return updated;
	}

	async deleteTaskList(id: string): Promise<void> {
		const now = nowUtcMs();
		const rootIds = new Set(
			this.state.tasks
				.filter((t) => t.deletedAt === null && t.listId === id)
				.map((t) => t.id)
		);
		for (const task of this.state.tasks) {
			if (task.deletedAt !== null) continue;
			if (task.listId === id || (task.parentId && rootIds.has(task.parentId))) {
				task.deletedAt = now;
				task.updatedAt = now;
			} else if (task.linkedListId === id) {
				task.linkedListId = null;
				task.updatedAt = now;
			}
		}
		const target = this.state.lists.find((l) => l.id === id && l.deletedAt === null);
		if (target) {
			target.deletedAt = now;
			target.updatedAt = now;
		}
		this.recordOp('list', id, 'delete', { id, deletedAt: now }, now);
		this.persist();
	}

	async getTaskById(id: string): Promise<Task | null> {
		return this.state.tasks.find((t) => t.id === id && t.deletedAt === null) ?? null;
	}

	async listTasksForWeek(startDate: string, endDate: string): Promise<Task[]> {
		const roots = this.state.tasks
			.filter(
				(t) =>
					t.deletedAt === null &&
					t.parentId === null &&
					t.scheduledDate !== null &&
					t.scheduledDate >= startDate &&
					t.scheduledDate <= endDate
			)
			.sort(
				(a, b) =>
					(a.scheduledDate ?? '').localeCompare(b.scheduledDate ?? '') ||
					a.sortOrder - b.sortOrder ||
					a.id.localeCompare(b.id)
			);
		const rootIds = new Set(roots.map((r) => r.id));
		const subtasks = this.state.tasks
			.filter((t) => t.deletedAt === null && t.parentId !== null && rootIds.has(t.parentId))
			.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

		return [...roots, ...subtasks];
	}

	async listTasksForLists(listIds: string[]): Promise<Task[]> {
		if (listIds.length === 0) return [];
		const listSet = new Set(listIds);
		const roots = this.state.tasks
			.filter(
				(t) =>
					t.deletedAt === null &&
					t.parentId === null &&
					t.listId !== null &&
					listSet.has(t.listId)
			)
			.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
		const rootIds = new Set(roots.map((r) => r.id));
		const subtasks = this.state.tasks
			.filter((t) => t.deletedAt === null && t.parentId !== null && rootIds.has(t.parentId))
			.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

		return [...roots, ...subtasks];
	}

	async listScheduledDatesInRange(startDate: string, endDate: string): Promise<string[]> {
		const dates = new Set<string>();
		for (const t of this.state.tasks) {
			if (
				t.deletedAt === null &&
				t.parentId === null &&
				!t.isSkipped &&
				t.scheduledDate !== null &&
				t.scheduledDate >= startDate &&
				t.scheduledDate <= endDate
			) {
				dates.add(t.scheduledDate);
			}
		}
		return Array.from(dates);
	}

	async createTask(input: CreateTaskInput): Promise<Task> {
		const title = normalizeTitle(input.title, 'título de la tarea');
		const parentId = input.parentId ?? null;
		const listId = input.listId ?? null;
		const scheduledDate = input.scheduledDate ?? null;
		const startMinute = input.startMinute ?? null;
		const durationMinutes = input.durationMinutes ?? null;
		const linkedListId = input.linkedListId ?? null;
		const linkedSpaceId = input.linkedSpaceId ?? null;

		const parentTask = parentId ? await this.getTaskById(parentId) : null;
		if (parentId && !parentTask) {
			throw new Error('La tarea padre no existe.');
		}

		validateTaskInvariants(
			{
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

		const siblings = this.state.tasks.filter((t) => {
			if (t.deletedAt !== null) return false;
			if (parentId) return t.parentId === parentId;
			if (listId) return t.parentId === null && t.listId === listId;
			return t.parentId === null && t.scheduledDate === scheduledDate;
		});

		const now = nowUtcMs();
		const created: Task = {
			id: uuidv7(),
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
			sortOrder: this.nextOrder(siblings),
			updatedAt: now,
			deletedAt: null
		};
		this.state.tasks.push(created);
		this.recordOp('task', created.id, 'upsert', created, now);
		this.persist();
		return created;
	}

	async updateTask(id: string, patch: UpdateTaskInput): Promise<Task> {
		const idx = this.state.tasks.findIndex((t) => t.id === id && t.deletedAt === null);
		if (idx === -1) throw new Error('Tarea no encontrada.');
		const current = this.state.tasks[idx];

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
			sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : current.sortOrder,
			updatedAt: nowUtcMs()
		};

		const parentTask = next.parentId ? await this.getTaskById(next.parentId) : null;
		validateTaskInvariants(next, parentTask);

		this.state.tasks[idx] = next;
		this.recordOp('task', id, 'upsert', next, next.updatedAt);
		this.persist();
		return next;
	}

	async toggleTaskCompleted(taskId: string, completed: boolean): Promise<Task> {
		const idx = this.state.tasks.findIndex((t) => t.id === taskId && t.deletedAt === null);
		if (idx === -1) throw new Error('Tarea no encontrada.');
		const now = nowUtcMs();
		const updated: Task = {
			...this.state.tasks[idx],
			completed,
			completedAt: completed ? now : null,
			updatedAt: now
		};
		this.state.tasks[idx] = updated;
		this.recordOp('task', taskId, 'upsert', updated, now);
		this.persist();
		return updated;
	}

	async moveTask(taskId: string, target: MoveTaskTarget): Promise<Task> {
		const idx = this.state.tasks.findIndex((t) => t.id === taskId && t.deletedAt === null);
		if (idx === -1) throw new Error('Tarea no encontrada.');
		const current = this.state.tasks[idx];
		const now = nowUtcMs();

		let next: Task;
		let parentTask: Task | null = null;

		if (target.type === 'subtask') {
			if (target.parentId === taskId) {
				throw new Error('Una tarea no puede ser subtarea de sí misma.');
			}
			const hasChildren = this.state.tasks.some(
				(t) => t.deletedAt === null && t.parentId === taskId
			);
			if (hasChildren) {
				throw new Error('No se puede anidar una tarea que ya tiene subtareas (profundidad máx. 1).');
			}
			parentTask = await this.getTaskById(target.parentId);
			if (!parentTask) throw new Error('La tarea padre destino no existe.');

			next = {
				...current,
				parentId: target.parentId,
				listId: null,
				scheduledDate: null,
				startMinute: null,
				linkedListId: null,
				linkedSpaceId: null,
				sortOrder:
					target.sortOrder ??
					this.nextOrder(
						this.state.tasks.filter((t) => t.deletedAt === null && t.parentId === target.parentId)
					),
				updatedAt: now
			};
		} else if (target.type === 'list') {
			next = {
				...current,
				parentId: null,
				listId: target.listId,
				scheduledDate: null,
				startMinute: null,
				linkedListId: null,
				linkedSpaceId: null,
				sortOrder:
					target.sortOrder ??
					this.nextOrder(
						this.state.tasks.filter(
							(t) => t.deletedAt === null && t.parentId === null && t.listId === target.listId
						)
					),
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
			next = {
				...current,
				parentId: null,
				listId: null,
				scheduledDate: target.scheduledDate,
				startMinute,
				durationMinutes,
				sortOrder:
					target.sortOrder ??
					this.nextOrder(
						this.state.tasks.filter(
							(t) =>
								t.deletedAt === null &&
								t.parentId === null &&
								t.scheduledDate === target.scheduledDate
						)
					),
				updatedAt: now
			};
		}

		validateTaskInvariants(next, parentTask);
		this.state.tasks[idx] = next;
		this.recordOp('task', taskId, 'upsert', next, now);
		this.persist();
		return next;
	}

	async deleteTask(taskId: string): Promise<void> {
		const now = nowUtcMs();
		for (const task of this.state.tasks) {
			if (task.deletedAt !== null) continue;
			if (task.id === taskId || task.parentId === taskId) {
				task.deletedAt = now;
				task.updatedAt = now;
			}
		}
		this.recordOp('task', taskId, 'delete', { id: taskId, deletedAt: now }, now);
		this.persist();
	}

	async countOverdueTasks(todayDate: string): Promise<number> {
		return this.state.tasks.filter(
			(t) =>
				t.deletedAt === null &&
				t.parentId === null &&
				!t.completed &&
				!t.isSkipped &&
				t.scheduledDate !== null &&
				t.scheduledDate < todayDate
		).length;
	}

	async rolloverOverdueTasks(todayDate: string): Promise<number> {
		const now = nowUtcMs();
		let moved = 0;
		for (const task of this.state.tasks) {
			if (
				task.deletedAt === null &&
				task.parentId === null &&
				!task.completed &&
				!task.isSkipped &&
				task.scheduledDate !== null &&
				task.scheduledDate < todayDate
			) {
				task.scheduledDate = todayDate;
				task.startMinute = null;
				task.updatedAt = now;
				this.recordOp('task', task.id, 'upsert', { ...task }, now);
				moved++;
			}
		}
		if (moved > 0) {
			this.persist();
		}
		return moved;
	}

	async listActiveRecurrenceRules(): Promise<RecurrenceRule[]> {
		return this.state.recurrenceRules.filter((r) => r.deletedAt === null);
	}

	async exportBackupData(): Promise<BackupPayload> {
		return {
			version: 3,
			exportedAt: nowUtcMs(),
			spaces: this.state.spaces.filter((s) => s.deletedAt === null),
			lists: this.state.lists.filter((l) => l.deletedAt === null),
			tasks: this.state.tasks.filter((t) => t.deletedAt === null),
			recurrenceRules: this.state.recurrenceRules.filter((r) => r.deletedAt === null)
		};
	}

	async importBackupData(payload: BackupPayload): Promise<ImportBackupResult> {
		const now = nowUtcMs();

		const upsertById = <T extends { id: string }>(arr: T[], item: T) => {
			const idx = arr.findIndex((existing) => existing.id === item.id);
			if (idx >= 0) arr[idx] = item;
			else arr.push(item);
		};

		const activeSpaces = payload.spaces.filter((s) => s.deletedAt === null);
		for (const space of activeSpaces) {
			const next: Space = { ...space, updatedAt: now };
			upsertById(this.state.spaces, next);
			this.recordOp('space', next.id, 'upsert', next, now);
		}

		const activeLists = payload.lists.filter((l) => l.deletedAt === null);
		for (const list of activeLists) {
			const next: TaskList = { ...list, updatedAt: now };
			upsertById(this.state.lists, next);
			this.recordOp('list', next.id, 'upsert', next, now);
		}

		for (const rule of payload.recurrenceRules.filter((r) => r.deletedAt === null)) {
			const next: RecurrenceRule = { ...rule, updatedAt: now };
			upsertById(this.state.recurrenceRules, next);
			this.recordOp('recurrence_rule', next.id, 'upsert', next, now);
		}

		const activeTasks = payload.tasks.filter((t) => t.deletedAt === null);
		const orderedTasks = [
			...activeTasks.filter((t) => t.parentId === null),
			...activeTasks.filter((t) => t.parentId !== null)
		];
		const taskMap = new Map(activeTasks.map((t) => [t.id, t]));
		for (const task of orderedTasks) {
			const parent = task.parentId ? (taskMap.get(task.parentId) ?? null) : null;
			validateTaskInvariants(task, parent);
			const next: Task = { ...task, updatedAt: now };
			upsertById(this.state.tasks, next);
			this.recordOp('task', next.id, 'upsert', next, now);
		}

		this.persist();
		return {
			spaces: activeSpaces.length,
			lists: activeLists.length,
			tasks: orderedTasks.length
		};
	}
}

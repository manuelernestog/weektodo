import type { BackupPayload, ImportBackupResult } from '$lib/domain/backup';
import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import { computeReminderEpochMs } from '$lib/domain/notifications';
import type {
	RecurrenceRule,
	Space,
	SyncEntityType,
	SyncOp,
	SyncOpAction,
	Task,
	TaskKind,
	TaskList
} from '$lib/domain/types';
import { normalizeTitle, validateTaskInvariants } from '$lib/domain/validation';
import type {
	CreateListInput,
	CreateRecurrenceRuleInput,
	CreateSpaceInput,
	CreateTaskInput,
	DbRepository,
	MaterializeRecurrenceOverrides,
	MoveTaskTarget,
	SearchResults,
	SearchTaskMatch,
	SyncSnapshotPayload,
	UpdateListInput,
	UpdateRecurrenceRuleInput,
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
	meta?: Record<string, string>;
}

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

	async listSpaces(): Promise<Space[]> {
		return this.state.spaces
			.filter((s) => s.deletedAt === null && !s.isArchived)
			.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
	}

	async listArchivedSpaces(): Promise<Space[]> {
		return this.state.spaces
			.filter((s) => s.deletedAt === null && s.isArchived)
			.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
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
		const listIds = new Set(
			this.state.lists.filter((l) => l.deletedAt === null && l.spaceId === id).map((l) => l.id)
		);
		const rootTaskIds = new Set(
			this.state.tasks
				.filter((t) => t.deletedAt === null && t.listId !== null && listIds.has(t.listId))
				.map((t) => t.id)
		);

		for (const task of this.state.tasks) {
			if (task.deletedAt !== null) continue;
			if (
				(task.listId !== null && listIds.has(task.listId)) ||
				(task.parentId !== null && rootTaskIds.has(task.parentId))
			) {
				task.deletedAt = now;
				task.updatedAt = now;
				this.recordOp('task', task.id, 'delete', { id: task.id, deletedAt: now }, now);
			} else {
				let unlinked = false;
				if (task.linkedSpaceId === id) {
					task.linkedSpaceId = null;
					unlinked = true;
				}
				if (task.linkedListId !== null && listIds.has(task.linkedListId)) {
					task.linkedListId = null;
					unlinked = true;
				}
				if (unlinked) {
					task.updatedAt = now;
					this.recordOp('task', task.id, 'upsert', { ...task }, now);
				}
			}
		}

		for (const list of this.state.lists) {
			if (list.deletedAt === null && listIds.has(list.id)) {
				list.deletedAt = now;
				list.updatedAt = now;
				this.recordOp('list', list.id, 'delete', { id: list.id, deletedAt: now }, now);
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

	async restoreSpace(id: string): Promise<void> {
		const space = this.state.spaces.find((s) => s.id === id);
		if (!space) return;
		const prevDeletedAt = space.deletedAt;
		const now = nowUtcMs();
		space.deletedAt = null;
		space.updatedAt = now;

		if (prevDeletedAt !== null) {
			const restoredListIds = new Set<string>();
			for (const list of this.state.lists) {
				if (list.spaceId === id && list.deletedAt === prevDeletedAt) {
					list.deletedAt = null;
					list.updatedAt = now;
					restoredListIds.add(list.id);
					this.recordOp('list', list.id, 'upsert', { ...list }, now);
				}
			}
			const restoredRootIds = new Set<string>();
			for (const task of this.state.tasks) {
				if (
					task.listId !== null &&
					restoredListIds.has(task.listId) &&
					task.deletedAt === prevDeletedAt
				) {
					task.deletedAt = null;
					task.updatedAt = now;
					restoredRootIds.add(task.id);
					this.recordOp('task', task.id, 'upsert', { ...task }, now);
				}
			}
			for (const task of this.state.tasks) {
				if (
					task.parentId !== null &&
					restoredRootIds.has(task.parentId) &&
					task.deletedAt === prevDeletedAt
				) {
					task.deletedAt = null;
					task.updatedAt = now;
					this.recordOp('task', task.id, 'upsert', { ...task }, now);
				}
			}
		}

		this.recordOp('space', id, 'upsert', { ...space }, now);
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

	async listArchivedTaskLists(): Promise<TaskList[]> {
		return this.state.lists
			.filter((l) => l.deletedAt === null && l.isArchived)
			.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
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
				this.recordOp('task', task.id, 'delete', { id: task.id, deletedAt: now }, now);
			} else if (task.linkedListId === id) {
				task.linkedListId = null;
				task.updatedAt = now;
				this.recordOp('task', task.id, 'upsert', { ...task }, now);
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

	async restoreTaskList(id: string): Promise<void> {
		const list = this.state.lists.find((l) => l.id === id);
		if (!list) return;
		const prevDeletedAt = list.deletedAt;
		const now = nowUtcMs();
		list.deletedAt = null;
		list.updatedAt = now;

		if (prevDeletedAt !== null) {
			const restoredRootIds = new Set<string>();
			for (const task of this.state.tasks) {
				if (task.listId === id && task.deletedAt === prevDeletedAt) {
					task.deletedAt = null;
					task.updatedAt = now;
					restoredRootIds.add(task.id);
					this.recordOp('task', task.id, 'upsert', { ...task }, now);
				}
			}
			for (const task of this.state.tasks) {
				if (task.parentId && restoredRootIds.has(task.parentId) && task.deletedAt === prevDeletedAt) {
					task.deletedAt = null;
					task.updatedAt = now;
					this.recordOp('task', task.id, 'upsert', { ...task }, now);
				}
			}
		}
		this.recordOp('list', id, 'upsert', { ...list }, now);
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
		const kind: TaskKind = input.kind === 'event' ? 'event' : 'task';

		const parentTask = parentId ? await this.getTaskById(parentId) : null;
		if (parentId && !parentTask) {
			throw new Error('La tarea padre no existe.');
		}

		validateTaskInvariants(
			{
				kind,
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
			kind,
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
			recurrenceId: patch.recurrenceId !== undefined ? patch.recurrenceId : current.recurrenceId,
			occurrenceDate:
				patch.occurrenceDate !== undefined ? patch.occurrenceDate : current.occurrenceDate,
			isSkipped: patch.isSkipped !== undefined ? patch.isSkipped : current.isSkipped,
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
		if (this.state.tasks[idx].kind === 'event') throw new Error('Un evento no se puede completar.');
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
				recurrenceId: null,
				occurrenceDate: null,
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
				recurrenceId: null,
				occurrenceDate: null,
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
			if (task.parentId === taskId) {
				task.deletedAt = now;
				task.updatedAt = now;
				this.recordOp('task', task.id, 'delete', { id: task.id, deletedAt: now }, now);
			} else if (task.id === taskId) {
				task.deletedAt = now;
				task.updatedAt = now;
			}
		}
		this.recordOp('task', taskId, 'delete', { id: taskId, deletedAt: now }, now);
		this.persist();
	}

	async restoreTask(taskId: string): Promise<void> {
		const target = this.state.tasks.find((t) => t.id === taskId);
		if (!target) return;
		const prevDeletedAt = target.deletedAt;
		const now = nowUtcMs();
		target.deletedAt = null;
		target.isSkipped = false;
		target.updatedAt = now;

		if (prevDeletedAt !== null) {
			for (const sub of this.state.tasks) {
				if (sub.parentId === taskId && sub.deletedAt === prevDeletedAt) {
					sub.deletedAt = null;
					sub.updatedAt = now;
					this.recordOp('task', sub.id, 'upsert', { ...sub }, now);
				}
			}
		}
		this.recordOp('task', taskId, 'upsert', { ...target }, now);
		this.persist();
	}

	async countOverdueTasks(todayDate: string): Promise<number> {
		return this.state.tasks.filter(
			(t) =>
				t.deletedAt === null &&
				t.parentId === null &&
				t.kind !== 'event' &&
				!t.completed &&
				!t.isSkipped &&
				t.scheduledDate !== null &&
				t.scheduledDate < todayDate
		).length;
	}

	async listOverdueTasks(todayDate: string): Promise<Task[]> {
		const roots = this.state.tasks
			.filter(
				(t) =>
					t.deletedAt === null &&
					t.parentId === null &&
					t.kind !== 'event' &&
					!t.completed &&
					!t.isSkipped &&
					t.scheduledDate !== null &&
					t.scheduledDate < todayDate
			)
			.sort(
				(a, b) =>
					(a.scheduledDate ?? '').localeCompare(b.scheduledDate ?? '') ||
					a.sortOrder - b.sortOrder ||
					a.id.localeCompare(b.id)
			);
		if (roots.length === 0) return [];
		const rootIds = new Set(roots.map((r) => r.id));
		const subtasks = this.state.tasks
			.filter((t) => t.deletedAt === null && t.parentId !== null && rootIds.has(t.parentId))
			.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
		return [...roots, ...subtasks].map((t) => structuredClone(t));
	}

	async rolloverOverdueTasks(todayDate: string): Promise<number> {
		const now = nowUtcMs();
		let moved = 0;
		for (const task of this.state.tasks) {
			if (
				task.deletedAt === null &&
				task.parentId === null &&
				task.kind !== 'event' &&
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

	async createRecurrenceRule(input: CreateRecurrenceRuleInput): Promise<RecurrenceRule> {
		const startMinute = input.startMinute ?? null;
		const durationMinutes =
			startMinute !== null ? (input.durationMinutes ?? 60) : (input.durationMinutes ?? null);
		const linkedListId = input.linkedListId ?? null;
		const linkedSpaceId = input.linkedSpaceId ?? null;
		if (linkedListId && linkedSpaceId) {
			throw new Error('linkedListId y linkedSpaceId son mutuamente excluyentes.');
		}
		const now = nowUtcMs();
		const kind: TaskKind = input.kind === 'event' ? 'event' : 'task';
		const created: RecurrenceRule = {
			id: uuidv7(),
			kind,
			title: normalizeTitle(input.title, 'título de la regla recurrente'),
			notes: input.notes ?? null,
			rrule: input.rrule,
			startDate: input.startDate,
			endDate: input.endDate ?? null,
			startMinute,
			durationMinutes,
			color: input.color ?? null,
			reminderOffsetMinutes: input.reminderOffsetMinutes ?? null,
			linkedListId,
			linkedSpaceId,
			subtaskTemplates:
				kind === 'event' ? [] : (input.subtaskTemplates ?? []).map((s) => s.trim()).filter(Boolean),
			updatedAt: now,
			deletedAt: null
		};
		this.state.recurrenceRules.push(created);
		this.recordOp('recurrence_rule', created.id, 'upsert', created, now);
		this.persist();
		return created;
	}

	async updateRecurrenceRule(
		id: string,
		patch: UpdateRecurrenceRuleInput
	): Promise<RecurrenceRule> {
		const idx = this.state.recurrenceRules.findIndex((r) => r.id === id && r.deletedAt === null);
		if (idx === -1) throw new Error('Regla recurrente no encontrada.');
		const current = this.state.recurrenceRules[idx];
		const now = nowUtcMs();
		const startMinute = patch.startMinute !== undefined ? patch.startMinute : current.startMinute;
		const durationMinutes =
			patch.durationMinutes !== undefined
				? patch.durationMinutes
				: startMinute !== null
					? (current.durationMinutes ?? 60)
					: current.durationMinutes;
		const linkedListId =
			patch.linkedListId !== undefined ? patch.linkedListId : current.linkedListId;
		const linkedSpaceId =
			patch.linkedSpaceId !== undefined ? patch.linkedSpaceId : current.linkedSpaceId;
		if (linkedListId && linkedSpaceId) {
			throw new Error('linkedListId y linkedSpaceId son mutuamente excluyentes.');
		}
		const updated: RecurrenceRule = {
			...current,
			title:
				patch.title !== undefined
					? normalizeTitle(patch.title, 'título de la regla recurrente')
					: current.title,
			notes: patch.notes !== undefined ? patch.notes : current.notes,
			rrule: patch.rrule !== undefined ? patch.rrule : current.rrule,
			startDate: patch.startDate !== undefined ? patch.startDate : current.startDate,
			endDate: patch.endDate !== undefined ? patch.endDate : current.endDate,
			startMinute,
			durationMinutes,
			color: patch.color !== undefined ? patch.color : current.color,
			reminderOffsetMinutes:
				patch.reminderOffsetMinutes !== undefined
					? patch.reminderOffsetMinutes
					: current.reminderOffsetMinutes,
			linkedListId,
			linkedSpaceId,
			subtaskTemplates:
				current.kind === 'event'
					? []
					: patch.subtaskTemplates !== undefined
						? patch.subtaskTemplates.map((s) => s.trim()).filter(Boolean)
						: current.subtaskTemplates,
			updatedAt: now
		};
		this.state.recurrenceRules[idx] = updated;
		this.recordOp('recurrence_rule', id, 'upsert', updated, now);
		this.persist();
		return updated;
	}

	async deleteRecurrenceRule(id: string): Promise<void> {
		const now = nowUtcMs();
		for (const t of this.state.tasks) {
			if (t.deletedAt === null && t.recurrenceId === id) {
				t.recurrenceId = null;
				t.occurrenceDate = null;
				t.updatedAt = now;
				this.recordOp('task', t.id, 'upsert', { ...t }, now);
			}
		}
		const target = this.state.recurrenceRules.find((r) => r.id === id && r.deletedAt === null);
		if (target) {
			target.deletedAt = now;
			target.updatedAt = now;
		}
		this.recordOp('recurrence_rule', id, 'delete', { id, deletedAt: now }, now);
		this.persist();
	}

	async deleteTasksForRuleFromDate(ruleId: string, fromDate: string): Promise<string[]> {
		const now = nowUtcMs();
		const rootIds: string[] = [];
		for (const t of this.state.tasks) {
			if (
				t.deletedAt === null &&
				t.parentId === null &&
				t.recurrenceId === ruleId &&
				t.occurrenceDate !== null &&
				t.occurrenceDate >= fromDate
			) {
				rootIds.push(t.id);
				t.deletedAt = now;
				t.updatedAt = now;
				this.recordOp('task', t.id, 'delete', { id: t.id, deletedAt: now }, now);
			}
		}
		if (rootIds.length > 0) {
			const idSet = new Set(rootIds);
			for (const sub of this.state.tasks) {
				if (sub.deletedAt === null && sub.parentId && idSet.has(sub.parentId)) {
					sub.deletedAt = now;
					sub.updatedAt = now;
					this.recordOp('task', sub.id, 'delete', { id: sub.id, deletedAt: now }, now);
				}
			}
			this.persist();
		}
		return rootIds;
	}

	async updateTasksForRule(ruleId: string, patch: UpdateTaskInput): Promise<void> {
		const targetIds = this.state.tasks
			.filter(
				(t) =>
					t.deletedAt === null &&
					t.parentId === null &&
					!t.isSkipped &&
					t.recurrenceId === ruleId
			)
			.map((t) => t.id);
		for (const id of targetIds) {
			await this.updateTask(id, patch);
		}
	}

	async restoreRecurrenceRule(
		ruleId: string,
		previousEndDate: string | null,
		taskIdsToRestore: string[]
	): Promise<void> {
		const now = nowUtcMs();
		const rule = this.state.recurrenceRules.find((r) => r.id === ruleId);
		if (!rule) return;
		rule.deletedAt = null;
		rule.endDate = previousEndDate;
		rule.updatedAt = now;
		for (const taskId of taskIdsToRestore) {
			await this.restoreTask(taskId);
		}
		this.recordOp('recurrence_rule', ruleId, 'upsert', { ...rule }, now);
		this.persist();
	}

	async materializeRecurrenceOccurrence(
		ruleId: string,
		occurrenceDate: string,
		overrides: MaterializeRecurrenceOverrides = {}
	): Promise<Task> {
		const existingIdx = this.state.tasks.findIndex(
			(t) =>
				t.deletedAt === null &&
				t.parentId === null &&
				t.recurrenceId === ruleId &&
				t.occurrenceDate === occurrenceDate
		);
		const now = nowUtcMs();

		if (existingIdx !== -1) {
			const existing = this.state.tasks[existingIdx];
			const isEvent = existing.kind === 'event';
			const completed = isEvent
				? false
				: overrides.completed !== undefined
					? overrides.completed
					: existing.completed;
			const next: Task = {
				...existing,
				title: overrides.title !== undefined ? normalizeTitle(overrides.title) : existing.title,
				notes: overrides.notes !== undefined ? overrides.notes : existing.notes,
				completed,
				completedAt: isEvent
					? null
					: overrides.completed !== undefined
						? completed
							? now
							: null
						: existing.completedAt,
				startMinute:
					overrides.startMinute !== undefined ? overrides.startMinute : existing.startMinute,
				durationMinutes:
					overrides.durationMinutes !== undefined
						? overrides.durationMinutes
						: existing.durationMinutes,
				color: overrides.color !== undefined ? overrides.color : existing.color,
				reminderAt:
					overrides.reminderAt !== undefined ? overrides.reminderAt : existing.reminderAt,
				linkedListId:
					overrides.linkedListId !== undefined ? overrides.linkedListId : existing.linkedListId,
				linkedSpaceId:
					overrides.linkedSpaceId !== undefined ? overrides.linkedSpaceId : existing.linkedSpaceId,
				isSkipped: overrides.isSkipped !== undefined ? overrides.isSkipped : existing.isSkipped,
				updatedAt: now
			};
			validateTaskInvariants(next, null);
			this.state.tasks[existingIdx] = next;
			this.recordOp('task', next.id, 'upsert', next, now);
			this.persist();
			return next;
		}

		const rule = this.state.recurrenceRules.find((r) => r.id === ruleId && r.deletedAt === null);
		if (!rule) throw new Error('Regla recurrente no encontrada.');

		const startMinute =
			overrides.startMinute !== undefined ? overrides.startMinute : rule.startMinute;
		const durationMinutes =
			overrides.durationMinutes !== undefined
				? overrides.durationMinutes
				: startMinute !== null
					? (rule.durationMinutes ?? 60)
					: rule.durationMinutes;
		const reminderAt =
			overrides.reminderAt !== undefined
				? overrides.reminderAt
				: startMinute !== null && rule.reminderOffsetMinutes !== null
					? computeReminderEpochMs(occurrenceDate, startMinute - rule.reminderOffsetMinutes)
					: null;
		const instanceKind: TaskKind = rule.kind === 'event' ? 'event' : 'task';
		const completed = instanceKind === 'event' ? false : (overrides.completed ?? false);
		const instance: Task = {
			id: uuidv7(),
			kind: instanceKind,
			parentId: null,
			title: overrides.title !== undefined ? normalizeTitle(overrides.title) : rule.title,
			notes: overrides.notes !== undefined ? overrides.notes : rule.notes,
			completed,
			completedAt: completed ? now : null,
			scheduledDate: occurrenceDate,
			startMinute,
			durationMinutes,
			color: overrides.color !== undefined ? overrides.color : rule.color,
			reminderAt,
			listId: null,
			linkedListId:
				overrides.linkedListId !== undefined ? overrides.linkedListId : rule.linkedListId,
			linkedSpaceId:
				overrides.linkedSpaceId !== undefined ? overrides.linkedSpaceId : rule.linkedSpaceId,
			recurrenceId: ruleId,
			occurrenceDate,
			isSkipped: overrides.isSkipped ?? false,
			sortOrder: this.nextOrder(
				this.state.tasks.filter(
					(t) =>
						t.deletedAt === null &&
						t.parentId === null &&
						t.scheduledDate === occurrenceDate
				)
			),
			updatedAt: now,
			deletedAt: null
		};
		validateTaskInvariants(instance, null);
		this.state.tasks.push(instance);
		this.recordOp('task', instance.id, 'upsert', instance, now);

		if (!instance.isSkipped && instance.kind !== 'event' && rule.subtaskTemplates.length > 0) {
			rule.subtaskTemplates.forEach((rawSub, idx) => {
				const subTitle = normalizeTitle(rawSub);
				const subTask: Task = {
					id: uuidv7(),
					kind: 'task',
					parentId: instance.id,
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
					updatedAt: now,
					deletedAt: null
				};
				this.state.tasks.push(subTask);
				this.recordOp('task', subTask.id, 'upsert', subTask, now);
			});
		}

		this.persist();
		return instance;
	}

	async exportSqliteBackup(_destPath: string, _preferencesJson: string | null): Promise<void> {
		throw new Error('La exportación SQLite solo está disponible en la app de escritorio.');
	}

	async closeDatabase(): Promise<void> {
		// No-op in browser localStorage repository
	}

	async exportBackupData(): Promise<BackupPayload> {
		const aiBehaviorJson = this.state.meta?.ai_behavior_json ?? null;
		const aiMemoryMarkdown = this.state.meta?.ai_memory_md ?? null;
		return {
			version: 3,
			exportedAt: nowUtcMs(),
			spaces: this.state.spaces.filter((s) => s.deletedAt === null),
			lists: this.state.lists.filter((l) => l.deletedAt === null),
			tasks: this.state.tasks.filter((t) => t.deletedAt === null),
			recurrenceRules: this.state.recurrenceRules.filter((r) => r.deletedAt === null),
			...(aiBehaviorJson !== null ? { aiBehaviorJson } : {}),
			...(aiMemoryMarkdown !== null ? { aiMemoryMarkdown } : {})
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

		if (typeof payload.aiBehaviorJson === 'string') {
			if (!this.state.meta) this.state.meta = {};
			this.state.meta.ai_behavior_json = payload.aiBehaviorJson;
		}
		if (typeof payload.aiMemoryMarkdown === 'string') {
			if (!this.state.meta) this.state.meta = {};
			this.state.meta.ai_memory_md = payload.aiMemoryMarkdown;
		}

		this.persist();
		return {
			spaces: activeSpaces.length,
			lists: activeLists.length,
			tasks: orderedTasks.length
		};
	}

	async search(query: string, limit = 40): Promise<SearchResults> {
		const trimmed = query.trim().toLowerCase();
		if (!trimmed) {
			return { tasks: [], recurrenceRules: [], lists: [] };
		}

		const activeTasks = this.state.tasks.filter((t) => t.deletedAt === null);
		const taskById = new Map(activeTasks.map((t) => [t.id, t]));

		const matchedTasks = activeTasks
			.filter(
				(t) =>
					!t.isSkipped &&
					(t.title.toLowerCase().includes(trimmed) ||
						(t.notes !== null && t.notes.toLowerCase().includes(trimmed)))
			)
			.sort((a, b) => {
				if (a.completed !== b.completed) return a.completed ? 1 : -1;
				const dateA = a.scheduledDate ?? '9999-12-31';
				const dateB = b.scheduledDate ?? '9999-12-31';
				if (dateA !== dateB) return dateA.localeCompare(dateB);
				return b.updatedAt - a.updatedAt;
			});

		const tasks: SearchTaskMatch[] = [];
		for (const task of matchedTasks) {
			if (tasks.length >= limit) break;
			if (task.parentId !== null) {
				const parentTask = taskById.get(task.parentId) ?? null;
				if (!parentTask) continue;
				tasks.push({ task, parentTask });
			} else {
				tasks.push({ task, parentTask: null });
			}
		}

		const recurrenceRules = this.state.recurrenceRules
			.filter(
				(r) =>
					r.deletedAt === null &&
					(r.title.toLowerCase().includes(trimmed) ||
						(r.notes !== null && r.notes.toLowerCase().includes(trimmed)))
			)
			.sort((a, b) => a.startDate.localeCompare(b.startDate))
			.slice(0, 15);

		const lists = this.state.lists
			.filter(
				(l) =>
					l.deletedAt === null &&
					!l.isArchived &&
					(l.title.toLowerCase().includes(trimmed) ||
						(l.description !== null && l.description.toLowerCase().includes(trimmed)))
			)
			.sort((a, b) => a.sortOrder - b.sortOrder)
			.slice(0, 15);

		return { tasks, recurrenceRules, lists };
	}

	async clearAllData(): Promise<void> {
		const now = nowUtcMs();
		for (const t of this.state.tasks) {
			if (t.deletedAt === null) {
				t.deletedAt = now;
				t.updatedAt = now;
				this.recordOp('task', t.id, 'delete', { id: t.id, deletedAt: now }, now);
			}
		}
		for (const r of this.state.recurrenceRules) {
			if (r.deletedAt === null) {
				r.deletedAt = now;
				r.updatedAt = now;
				this.recordOp('recurrence_rule', r.id, 'delete', { id: r.id, deletedAt: now }, now);
			}
		}
		for (const l of this.state.lists) {
			if (l.deletedAt === null) {
				l.deletedAt = now;
				l.updatedAt = now;
				this.recordOp('list', l.id, 'delete', { id: l.id, deletedAt: now }, now);
			}
		}
		for (const s of this.state.spaces) {
			if (s.deletedAt === null) {
				s.deletedAt = now;
				s.updatedAt = now;
				this.recordOp('space', s.id, 'delete', { id: s.id, deletedAt: now }, now);
			}
		}
		this.persist();
	}

	async getDeviceId(): Promise<string> {
		return this.state.deviceId;
	}

	async getMeta(key: string): Promise<string | null> {
		return this.state.meta?.[key] ?? null;
	}

	async setMeta(key: string, value: string): Promise<void> {
		if (!this.state.meta) this.state.meta = {};
		this.state.meta[key] = value;
		this.persist();
	}

	async listPendingSyncOps(limit = 500): Promise<SyncOp[]> {
		return this.state.oplog
			.filter((op) => op.syncedAt === null)
			.sort((a, b) => a.hlcTimestamp.localeCompare(b.hlcTimestamp) || a.opId.localeCompare(b.opId))
			.slice(0, limit);
	}

	async countPendingSyncOps(): Promise<number> {
		return this.state.oplog.filter((op) => op.syncedAt === null).length;
	}

	async markSyncOpsSynced(opIds: string[], syncedAt: number): Promise<void> {
		if (opIds.length === 0) return;
		const idSet = new Set(opIds);
		for (const op of this.state.oplog) {
			if (idSet.has(op.opId)) {
				op.syncedAt = syncedAt;
			}
		}
		this.persist();
	}

	private upsertLww<T extends { id: string; updatedAt: number }>(arr: T[], item: T): boolean {
		const idx = arr.findIndex((existing) => existing.id === item.id);
		if (idx === -1) {
			arr.push(item);
			return true;
		}
		if (arr[idx].updatedAt > item.updatedAt) {
			return false;
		}
		arr[idx] = item;
		return true;
	}

	private deleteLww<T extends { id: string; updatedAt: number; deletedAt: number | null }>(
		arr: T[],
		id: string,
		deletedAt: number
	): boolean {
		const idx = arr.findIndex((existing) => existing.id === id);
		if (idx === -1) return false;
		if (arr[idx].updatedAt > deletedAt) return false;
		arr[idx] = { ...arr[idx], deletedAt, updatedAt: deletedAt };
		return true;
	}

	async applyRemoteSyncOps(ops: SyncOp[]): Promise<number> {
		if (ops.length === 0) return 0;

		const entityRank = (op: SyncOp, payload: Record<string, unknown>): number => {
			if (op.entity === 'space') return 0;
			if (op.entity === 'list') return 1;
			if (op.entity === 'recurrence_rule') return 2;
			return payload.parentId ? 4 : 3;
		};

		const parsedOps: { op: SyncOp; payload: Record<string, unknown> }[] = [];
		for (const op of ops) {
			try {
				const parsed = JSON.parse(op.payloadJson) as unknown;
				if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
					parsedOps.push({ op, payload: parsed as Record<string, unknown> });
				} else {
					console.warn('Operación de sincronización ignorada (payload inválido):', op.opId);
				}
			} catch {
				console.warn('Operación de sincronización ignorada (JSON corrupto):', op.opId);
			}
		}
		parsedOps.sort((a, b) => {
			const rankDiff = entityRank(a.op, a.payload) - entityRank(b.op, b.payload);
			if (rankDiff !== 0) return rankDiff;
			return a.op.hlcTimestamp.localeCompare(b.op.hlcTimestamp);
		});

		let applied = 0;
		for (const { op, payload } of parsedOps) {
			if (op.action === 'delete') {
				const deletedAt =
					typeof payload.deletedAt === 'number' ? payload.deletedAt : nowUtcMs();
				if (op.entity === 'space' && this.deleteLww(this.state.spaces, op.entityId, deletedAt)) applied++;
				else if (op.entity === 'list' && this.deleteLww(this.state.lists, op.entityId, deletedAt)) applied++;
				else if (
					op.entity === 'recurrence_rule' &&
					this.deleteLww(this.state.recurrenceRules, op.entityId, deletedAt)
				)
					applied++;
				else if (op.entity === 'task' && this.deleteLww(this.state.tasks, op.entityId, deletedAt)) applied++;
				continue;
			}

			if (op.entity === 'space' && this.upsertLww(this.state.spaces, payload as unknown as Space)) {
				applied++;
			} else if (
				op.entity === 'list' &&
				this.upsertLww(this.state.lists, payload as unknown as TaskList)
			) {
				applied++;
			} else if (
				op.entity === 'recurrence_rule' &&
				this.upsertLww(this.state.recurrenceRules, payload as unknown as RecurrenceRule)
			) {
				applied++;
			} else if (op.entity === 'task' && this.upsertLww(this.state.tasks, payload as unknown as Task)) {
				applied++;
			}
		}

		if (applied > 0) this.persist();
		return applied;
	}

	async exportSyncSnapshot(): Promise<SyncSnapshotPayload> {
		return {
			version: 1,
			deviceId: this.state.deviceId,
			exportedAt: nowUtcMs(),
			spaces: [...this.state.spaces],
			lists: [...this.state.lists],
			recurrenceRules: [...this.state.recurrenceRules],
			tasks: [...this.state.tasks]
		};
	}

	async applySyncSnapshot(snapshot: SyncSnapshotPayload): Promise<number> {
		let applied = 0;
		for (const s of snapshot.spaces ?? []) {
			if (this.upsertLww(this.state.spaces, s)) applied++;
		}
		for (const l of snapshot.lists ?? []) {
			if (this.upsertLww(this.state.lists, l)) applied++;
		}
		for (const r of snapshot.recurrenceRules ?? []) {
			if (this.upsertLww(this.state.recurrenceRules, r)) applied++;
		}
		for (const t of snapshot.tasks ?? []) {
			if (this.upsertLww(this.state.tasks, t)) applied++;
		}
		if (applied > 0) this.persist();
		return applied;
	}
}

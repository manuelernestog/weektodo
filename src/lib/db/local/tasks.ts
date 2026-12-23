import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import type { Task, TaskKind } from '$lib/domain/types';
import { normalizeTitle, validateTaskInvariants } from '$lib/domain/validation';
import type { CreateTaskInput, MoveTaskTarget, UpdateTaskInput } from '../index';
import type { LocalContext } from './context';

export function createLocalTasksOps(ctx: LocalContext) {
	const getTaskById = async (id: string): Promise<Task | null> => {
		return ctx.getState().tasks.find((t) => t.id === id && t.deletedAt === null) ?? null;
	};

	const updateTask = async (id: string, patch: UpdateTaskInput): Promise<Task> => {
		const state = ctx.getState();
		const idx = state.tasks.findIndex((t) => t.id === id && t.deletedAt === null);
		if (idx === -1) throw new Error('Tarea no encontrada.');
		const current = state.tasks[idx];

		const next: Task = {
			...current,
			title:
				patch.title !== undefined
					? normalizeTitle(patch.title, 'título de la tarea')
					: current.title,
			notes: patch.notes !== undefined ? patch.notes : current.notes,
			color: patch.color !== undefined ? patch.color : current.color,
			startMinute: patch.startMinute !== undefined ? patch.startMinute : current.startMinute,
			durationMinutes:
				patch.durationMinutes !== undefined ? patch.durationMinutes : current.durationMinutes,
			reminderAt: patch.reminderAt !== undefined ? patch.reminderAt : current.reminderAt,
			linkedListId: patch.linkedListId !== undefined ? patch.linkedListId : current.linkedListId,
			linkedSpaceId:
				patch.linkedSpaceId !== undefined ? patch.linkedSpaceId : current.linkedSpaceId,
			recurrenceId: patch.recurrenceId !== undefined ? patch.recurrenceId : current.recurrenceId,
			occurrenceDate:
				patch.occurrenceDate !== undefined ? patch.occurrenceDate : current.occurrenceDate,
			isSkipped: patch.isSkipped !== undefined ? patch.isSkipped : current.isSkipped,
			sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : current.sortOrder,
			updatedAt: nowUtcMs()
		};

		const parentTask = next.parentId ? await getTaskById(next.parentId) : null;
		validateTaskInvariants(next, parentTask);

		state.tasks[idx] = next;
		ctx.recordOp('task', id, 'upsert', next, next.updatedAt);
		ctx.persist();
		return next;
	};

	const restoreTask = async (taskId: string): Promise<void> => {
		const state = ctx.getState();
		const target = state.tasks.find((t) => t.id === taskId);
		if (!target) return;
		const prevDeletedAt = target.deletedAt;
		const now = nowUtcMs();
		target.deletedAt = null;
		target.isSkipped = false;
		target.updatedAt = now;

		if (prevDeletedAt !== null) {
			for (const sub of state.tasks) {
				if (sub.parentId === taskId && sub.deletedAt === prevDeletedAt) {
					sub.deletedAt = null;
					sub.updatedAt = now;
					ctx.recordOp('task', sub.id, 'upsert', { ...sub }, now);
				}
			}
		}
		ctx.recordOp('task', taskId, 'upsert', { ...target }, now);
		ctx.persist();
	};

	return {
		getTaskById,
		updateTask,
		restoreTask,

		async listTasksForWeek(startDate: string, endDate: string): Promise<Task[]> {
			const tasks = ctx.getState().tasks;
			const roots = tasks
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
			const subtasks = tasks
				.filter((t) => t.deletedAt === null && t.parentId !== null && rootIds.has(t.parentId))
				.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
			return [...roots, ...subtasks];
		},

		async listTasksForLists(listIds: string[]): Promise<Task[]> {
			if (listIds.length === 0) return [];
			const listSet = new Set(listIds);
			const tasks = ctx.getState().tasks;
			const roots = tasks
				.filter(
					(t) =>
						t.deletedAt === null &&
						t.parentId === null &&
						t.listId !== null &&
						listSet.has(t.listId)
				)
				.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
			const rootIds = new Set(roots.map((r) => r.id));
			const subtasks = tasks
				.filter((t) => t.deletedAt === null && t.parentId !== null && rootIds.has(t.parentId))
				.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
			return [...roots, ...subtasks];
		},

		async listScheduledDatesInRange(startDate: string, endDate: string): Promise<string[]> {
			const dates = new Set<string>();
			for (const t of ctx.getState().tasks) {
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
		},

		async createTask(input: CreateTaskInput): Promise<Task> {
			const state = ctx.getState();
			const title = normalizeTitle(input.title, 'título de la tarea');
			const parentId = input.parentId ?? null;
			const listId = input.listId ?? null;
			const scheduledDate = input.scheduledDate ?? null;
			const startMinute = input.startMinute ?? null;
			const durationMinutes = input.durationMinutes ?? null;
			const linkedListId = input.linkedListId ?? null;
			const linkedSpaceId = input.linkedSpaceId ?? null;
			const kind: TaskKind = input.kind === 'event' ? 'event' : 'task';

			const parentTask = parentId ? await getTaskById(parentId) : null;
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

			const siblings = state.tasks.filter((t) => {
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
				sortOrder: ctx.nextOrder(siblings),
				updatedAt: now,
				deletedAt: null
			};
			state.tasks.push(created);
			ctx.recordOp('task', created.id, 'upsert', created, now);
			ctx.persist();
			return created;
		},

		async toggleTaskCompleted(taskId: string, completed: boolean): Promise<Task> {
			const state = ctx.getState();
			const idx = state.tasks.findIndex((t) => t.id === taskId && t.deletedAt === null);
			if (idx === -1) throw new Error('Tarea no encontrada.');
			if (state.tasks[idx].kind === 'event') throw new Error('Un evento no se puede completar.');
			const now = nowUtcMs();
			const updated: Task = {
				...state.tasks[idx],
				completed,
				completedAt: completed ? now : null,
				updatedAt: now
			};
			state.tasks[idx] = updated;
			ctx.recordOp('task', taskId, 'upsert', updated, now);
			ctx.persist();
			return updated;
		},

		async moveTask(taskId: string, target: MoveTaskTarget): Promise<Task> {
			const state = ctx.getState();
			const idx = state.tasks.findIndex((t) => t.id === taskId && t.deletedAt === null);
			if (idx === -1) throw new Error('Tarea no encontrada.');
			const current = state.tasks[idx];
			const now = nowUtcMs();

			let next: Task;
			let parentTask: Task | null = null;

			if (target.type === 'subtask') {
				if (target.parentId === taskId) {
					throw new Error('Una tarea no puede ser subtarea de sí misma.');
				}
				const hasChildren = state.tasks.some(
					(t) => t.deletedAt === null && t.parentId === taskId
				);
				if (hasChildren) {
					throw new Error(
						'No se puede anidar una tarea que ya tiene subtareas (profundidad máx. 1).'
					);
				}
				parentTask = await getTaskById(target.parentId);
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
						ctx.nextOrder(
							state.tasks.filter((t) => t.deletedAt === null && t.parentId === target.parentId)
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
						ctx.nextOrder(
							state.tasks.filter(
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
						ctx.nextOrder(
							state.tasks.filter(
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
			state.tasks[idx] = next;
			ctx.recordOp('task', taskId, 'upsert', next, now);
			ctx.persist();
			return next;
		},

		async deleteTask(taskId: string): Promise<void> {
			const state = ctx.getState();
			const now = nowUtcMs();
			for (const task of state.tasks) {
				if (task.deletedAt !== null) continue;
				if (task.parentId === taskId) {
					task.deletedAt = now;
					task.updatedAt = now;
					ctx.recordOp('task', task.id, 'delete', { id: task.id, deletedAt: now }, now);
				} else if (task.id === taskId) {
					task.deletedAt = now;
					task.updatedAt = now;
				}
			}
			ctx.recordOp('task', taskId, 'delete', { id: taskId, deletedAt: now }, now);
			ctx.persist();
		},

		async countOverdueTasks(todayDate: string): Promise<number> {
			return ctx
				.getState()
				.tasks.filter(
					(t) =>
						t.deletedAt === null &&
						t.parentId === null &&
						t.kind !== 'event' &&
						!t.completed &&
						!t.isSkipped &&
						t.scheduledDate !== null &&
						t.scheduledDate < todayDate
				).length;
		},

		async listOverdueTasks(todayDate: string): Promise<Task[]> {
			const tasks = ctx.getState().tasks;
			const roots = tasks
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
			const subtasks = tasks
				.filter((t) => t.deletedAt === null && t.parentId !== null && rootIds.has(t.parentId))
				.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
			return [...roots, ...subtasks].map((t) => structuredClone(t));
		},

		async rolloverOverdueTasks(todayDate: string): Promise<number> {
			const state = ctx.getState();
			const now = nowUtcMs();
			let moved = 0;
			for (const task of state.tasks) {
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
					ctx.recordOp('task', task.id, 'upsert', { ...task }, now);
					moved++;
				}
			}
			if (moved > 0) ctx.persist();
			return moved;
		}
	};
}

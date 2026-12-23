import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import type { Space, TaskList } from '$lib/domain/types';
import { normalizeTitle } from '$lib/domain/validation';
import type {
	CreateListInput,
	CreateSpaceInput,
	UpdateListInput,
	UpdateSpaceInput
} from '../index';
import type { LocalContext } from './context';

export function createLocalSpacesListsOps(ctx: LocalContext) {
	return {
		async listSpaces(): Promise<Space[]> {
			return ctx
				.getState()
				.spaces.filter((s) => s.deletedAt === null && !s.isArchived)
				.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
		},

		async listArchivedSpaces(): Promise<Space[]> {
			return ctx
				.getState()
				.spaces.filter((s) => s.deletedAt === null && s.isArchived)
				.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
		},

		async createSpace(input: CreateSpaceInput): Promise<Space> {
			const state = ctx.getState();
			const now = nowUtcMs();
			const created: Space = {
				id: uuidv7(),
				title: normalizeTitle(input.title, 'nombre del espacio'),
				color: input.color ?? null,
				icon: input.icon ?? null,
				sortOrder: ctx.nextOrder(state.spaces.filter((s) => s.deletedAt === null)),
				isArchived: false,
				updatedAt: now,
				deletedAt: null
			};
			state.spaces.push(created);
			ctx.recordOp('space', created.id, 'upsert', created, now);
			ctx.persist();
			return created;
		},

		async updateSpace(id: string, patch: UpdateSpaceInput): Promise<Space> {
			const state = ctx.getState();
			const idx = state.spaces.findIndex((s) => s.id === id && s.deletedAt === null);
			if (idx === -1) throw new Error('Espacio no encontrado.');
			const current = state.spaces[idx];
			const now = nowUtcMs();
			const updated: Space = {
				...current,
				title:
					patch.title !== undefined
						? normalizeTitle(patch.title, 'nombre del espacio')
						: current.title,
				color: patch.color !== undefined ? patch.color : current.color,
				icon: patch.icon !== undefined ? patch.icon : current.icon,
				sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : current.sortOrder,
				isArchived: patch.isArchived !== undefined ? patch.isArchived : current.isArchived,
				updatedAt: now
			};
			state.spaces[idx] = updated;
			ctx.recordOp('space', id, 'upsert', updated, now);
			ctx.persist();
			return updated;
		},

		async deleteSpace(id: string): Promise<void> {
			const state = ctx.getState();
			const now = nowUtcMs();
			const listIds = new Set(
				state.lists.filter((l) => l.deletedAt === null && l.spaceId === id).map((l) => l.id)
			);
			const rootTaskIds = new Set(
				state.tasks
					.filter((t) => t.deletedAt === null && t.listId !== null && listIds.has(t.listId))
					.map((t) => t.id)
			);

			for (const task of state.tasks) {
				if (task.deletedAt !== null) continue;
				if (
					(task.listId !== null && listIds.has(task.listId)) ||
					(task.parentId !== null && rootTaskIds.has(task.parentId))
				) {
					task.deletedAt = now;
					task.updatedAt = now;
					ctx.recordOp('task', task.id, 'delete', { id: task.id, deletedAt: now }, now);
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
						ctx.recordOp('task', task.id, 'upsert', { ...task }, now);
					}
				}
			}

			for (const list of state.lists) {
				if (list.deletedAt === null && listIds.has(list.id)) {
					list.deletedAt = now;
					list.updatedAt = now;
					ctx.recordOp('list', list.id, 'delete', { id: list.id, deletedAt: now }, now);
				}
			}

			const target = state.spaces.find((s) => s.id === id && s.deletedAt === null);
			if (target) {
				target.deletedAt = now;
				target.updatedAt = now;
			}
			ctx.recordOp('space', id, 'delete', { id, deletedAt: now }, now);
			ctx.persist();
		},

		async restoreSpace(id: string): Promise<void> {
			const state = ctx.getState();
			const space = state.spaces.find((s) => s.id === id);
			if (!space) return;
			const prevDeletedAt = space.deletedAt;
			const now = nowUtcMs();
			space.deletedAt = null;
			space.updatedAt = now;

			if (prevDeletedAt !== null) {
				const restoredListIds = new Set<string>();
				for (const list of state.lists) {
					if (list.spaceId === id && list.deletedAt === prevDeletedAt) {
						list.deletedAt = null;
						list.updatedAt = now;
						restoredListIds.add(list.id);
						ctx.recordOp('list', list.id, 'upsert', { ...list }, now);
					}
				}
				const restoredRootIds = new Set<string>();
				for (const task of state.tasks) {
					if (
						task.listId !== null &&
						restoredListIds.has(task.listId) &&
						task.deletedAt === prevDeletedAt
					) {
						task.deletedAt = null;
						task.updatedAt = now;
						restoredRootIds.add(task.id);
						ctx.recordOp('task', task.id, 'upsert', { ...task }, now);
					}
				}
				for (const task of state.tasks) {
					if (
						task.parentId !== null &&
						restoredRootIds.has(task.parentId) &&
						task.deletedAt === prevDeletedAt
					) {
						task.deletedAt = null;
						task.updatedAt = now;
						ctx.recordOp('task', task.id, 'upsert', { ...task }, now);
					}
				}
			}

			ctx.recordOp('space', id, 'upsert', { ...space }, now);
			ctx.persist();
		},

		async listTaskLists(spaceId: string | null = null): Promise<TaskList[]> {
			return ctx
				.getState()
				.lists.filter((l) => l.deletedAt === null && !l.isArchived && l.spaceId === spaceId)
				.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
		},

		async listAllTaskLists(): Promise<TaskList[]> {
			return ctx
				.getState()
				.lists.filter((l) => l.deletedAt === null && !l.isArchived)
				.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
		},

		async listArchivedTaskLists(): Promise<TaskList[]> {
			return ctx
				.getState()
				.lists.filter((l) => l.deletedAt === null && l.isArchived)
				.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
		},

		async createTaskList(input: CreateListInput): Promise<TaskList> {
			const state = ctx.getState();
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
				sortOrder: ctx.nextOrder(
					state.lists.filter((l) => l.deletedAt === null && l.spaceId === spaceId)
				),
				isArchived: false,
				updatedAt: now,
				deletedAt: null
			};
			state.lists.push(created);
			ctx.recordOp('list', created.id, 'upsert', created, now);
			ctx.persist();
			return created;
		},

		async updateTaskList(id: string, patch: UpdateListInput): Promise<TaskList> {
			const state = ctx.getState();
			const idx = state.lists.findIndex((l) => l.id === id && l.deletedAt === null);
			if (idx === -1) throw new Error('Lista no encontrada.');
			const current = state.lists[idx];
			const now = nowUtcMs();
			const updated: TaskList = {
				...current,
				spaceId: patch.spaceId !== undefined ? patch.spaceId : current.spaceId,
				title:
					patch.title !== undefined
						? normalizeTitle(patch.title, 'nombre de la lista')
						: current.title,
				description: patch.description !== undefined ? patch.description : current.description,
				color: patch.color !== undefined ? patch.color : current.color,
				icon: patch.icon !== undefined ? patch.icon : current.icon,
				dueDate: patch.dueDate !== undefined ? patch.dueDate : current.dueDate,
				sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : current.sortOrder,
				isArchived: patch.isArchived !== undefined ? patch.isArchived : current.isArchived,
				updatedAt: now
			};
			state.lists[idx] = updated;
			ctx.recordOp('list', id, 'upsert', updated, now);
			ctx.persist();
			return updated;
		},

		async deleteTaskList(id: string): Promise<void> {
			const state = ctx.getState();
			const now = nowUtcMs();
			const rootIds = new Set(
				state.tasks.filter((t) => t.deletedAt === null && t.listId === id).map((t) => t.id)
			);
			for (const task of state.tasks) {
				if (task.deletedAt !== null) continue;
				if (task.listId === id || (task.parentId && rootIds.has(task.parentId))) {
					task.deletedAt = now;
					task.updatedAt = now;
					ctx.recordOp('task', task.id, 'delete', { id: task.id, deletedAt: now }, now);
				} else if (task.linkedListId === id) {
					task.linkedListId = null;
					task.updatedAt = now;
					ctx.recordOp('task', task.id, 'upsert', { ...task }, now);
				}
			}
			const target = state.lists.find((l) => l.id === id && l.deletedAt === null);
			if (target) {
				target.deletedAt = now;
				target.updatedAt = now;
			}
			ctx.recordOp('list', id, 'delete', { id, deletedAt: now }, now);
			ctx.persist();
		},

		async restoreTaskList(id: string): Promise<void> {
			const state = ctx.getState();
			const list = state.lists.find((l) => l.id === id);
			if (!list) return;
			const prevDeletedAt = list.deletedAt;
			const now = nowUtcMs();
			list.deletedAt = null;
			list.updatedAt = now;

			if (prevDeletedAt !== null) {
				const restoredRootIds = new Set<string>();
				for (const task of state.tasks) {
					if (task.listId === id && task.deletedAt === prevDeletedAt) {
						task.deletedAt = null;
						task.updatedAt = now;
						restoredRootIds.add(task.id);
						ctx.recordOp('task', task.id, 'upsert', { ...task }, now);
					}
				}
				for (const task of state.tasks) {
					if (
						task.parentId &&
						restoredRootIds.has(task.parentId) &&
						task.deletedAt === prevDeletedAt
					) {
						task.deletedAt = null;
						task.updatedAt = now;
						ctx.recordOp('task', task.id, 'upsert', { ...task }, now);
					}
				}
			}
			ctx.recordOp('list', id, 'upsert', { ...list }, now);
			ctx.persist();
		}
	};
}

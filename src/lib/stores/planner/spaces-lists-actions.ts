import { commands } from '$lib/commands';
import type { UpdateListInput } from '$lib/db';
import type { Space, Task, TaskList } from '$lib/domain/types';
import { t } from '$lib/i18n';
import { toastStore } from '../toast.svelte';
import { uiStore } from '../ui.svelte';
import type { PlannerActionContext } from './types';

export function createSpacesListsActions(ctx: PlannerActionContext) {
	return {
		async createSpace(title: string): Promise<Space> {
			return ctx.runAction(async () => {
				const created = await commands.createSpace({ title });
				await ctx.refreshSpaces();
				await ctx.setActiveSpace(created.id);
				return created;
			});
		},

		async updateSpace(id: string, title: string): Promise<Space> {
			return ctx.runAction(async () => {
				const updated = await commands.updateSpace(id, { title });
				await Promise.all([ctx.refreshSpaces(), ctx.refreshLinkedTasks()]);
				return updated;
			});
		},

		async deleteSpace(id: string): Promise<void> {
			await ctx.runAction(async () => {
				if (uiStore.selectedTaskId) {
					const affectedListIds = ctx
						.getAllLists()
						.filter((l) => l.spaceId === id)
						.map((l) => l.id);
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
				await Promise.all([ctx.refreshSpaces(), ctx.refreshAllTaskViews()]);
				toastStore.show(t('spaceDeleted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.restoreSpace(id);
						await Promise.all([ctx.refreshSpaces(), ctx.refreshAllTaskViews()]);
					}
				});
			});
		},

		async createList(
			title: string,
			spaceId: string | null = uiStore.activeSpaceId
		): Promise<TaskList> {
			return ctx.runAction(async () => {
				const created = await commands.createList({ title, spaceId });
				await Promise.all([ctx.refreshSpaces(), ctx.refreshLists(uiStore.activeSpaceId)]);
				return created;
			});
		},

		async updateList(id: string, patch: UpdateListInput): Promise<TaskList> {
			return ctx.runAction(async () => {
				const updated = await commands.updateList(id, patch);
				await Promise.all([ctx.refreshSpaces(), ctx.refreshLists(uiStore.activeSpaceId)]);
				return updated;
			});
		},

		async reorderLists(orderedIds: string[]): Promise<void> {
			await ctx.runAction(async () => {
				const lists = ctx.getLists();
				const updates: Promise<unknown>[] = [];
				orderedIds.forEach((id, idx) => {
					const nextOrder = (idx + 1) * 1000;
					const current = lists.find((l) => l.id === id);
					if (current && current.sortOrder !== nextOrder) {
						updates.push(commands.updateList(id, { sortOrder: nextOrder }));
					}
				});
				if (updates.length === 0) return;
				await Promise.all(updates);
				await Promise.all([ctx.refreshSpaces(), ctx.refreshLists(uiStore.activeSpaceId)]);
			});
		},

		async deleteList(id: string): Promise<void> {
			await ctx.runAction(async () => {
				if (uiStore.selectedTaskId) {
					const selected = ctx.getTaskByIdFromCache(uiStore.selectedTaskId);
					if (selected) {
						const parent = selected.parentId
							? ctx.getTaskByIdFromCache(selected.parentId)
							: null;
						if (selected.listId === id || parent?.listId === id) {
							uiStore.closeTaskDetail();
						}
					}
				}
				await commands.deleteList(id);
				await Promise.all([ctx.refreshSpaces(), ctx.refreshAllTaskViews()]);
				toastStore.show(t('listDeleted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.restoreList(id);
						await Promise.all([ctx.refreshSpaces(), ctx.refreshAllTaskViews()]);
					}
				});
			});
		},

		async refreshArchive(): Promise<void> {
			await ctx.runAction(async () => {
				const [spaces, lists] = await Promise.all([
					commands.listArchivedSpaces(),
					commands.listArchivedLists()
				]);
				ctx.setArchiveData(spaces, lists);
			}, false);
		},

		async archiveSpace(id: string): Promise<void> {
			await ctx.runAction(async () => {
				await commands.updateSpace(id, { isArchived: true });
				if (uiStore.activeSpaceId === id) {
					uiStore.setActiveSpace(null);
				}
				await Promise.all([
					ctx.refreshSpaces(),
					ctx.refreshAllTaskViews(),
					ctx.refreshArchive()
				]);
				toastStore.show(t('spaceArchived'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.updateSpace(id, { isArchived: false });
						await Promise.all([
							ctx.refreshSpaces(),
							ctx.refreshAllTaskViews(),
							ctx.refreshArchive()
						]);
					}
				});
			});
		},

		async unarchiveSpace(id: string): Promise<void> {
			await ctx.runAction(async () => {
				await commands.updateSpace(id, { isArchived: false });
				await Promise.all([
					ctx.refreshSpaces(),
					ctx.refreshAllTaskViews(),
					ctx.refreshArchive()
				]);
			});
		},

		async deleteArchivedSpace(id: string): Promise<void> {
			await ctx.runAction(async () => {
				await commands.deleteSpace(id);
				await ctx.refreshArchive();
			});
		},

		async archiveList(id: string): Promise<void> {
			await ctx.runAction(async () => {
				await commands.updateList(id, { isArchived: true });
				await Promise.all([
					ctx.refreshSpaces(),
					ctx.refreshAllTaskViews(),
					ctx.refreshArchive()
				]);
				toastStore.show(t('listArchived'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.updateList(id, { isArchived: false });
						await Promise.all([
							ctx.refreshSpaces(),
							ctx.refreshAllTaskViews(),
							ctx.refreshArchive()
						]);
					}
				});
			});
		},

		async unarchiveList(id: string): Promise<void> {
			await ctx.runAction(async () => {
				const target = ctx.getArchivedLists().find((l) => l.id === id);
				const parentSpaceActive =
					target?.spaceId && ctx.getSpaces().some((s) => s.id === target.spaceId);
				await commands.updateList(id, {
					isArchived: false,
					...(target?.spaceId && !parentSpaceActive ? { spaceId: null } : {})
				});
				await Promise.all([
					ctx.refreshSpaces(),
					ctx.refreshAllTaskViews(),
					ctx.refreshArchive()
				]);
			});
		},

		async deleteArchivedList(id: string): Promise<void> {
			await ctx.runAction(async () => {
				await commands.deleteList(id);
				await ctx.refreshArchive();
			});
		},

		async clearList(id: string): Promise<void> {
			await ctx.runAction(async () => {
				const tasksInList = await commands.listTasksForLists([id]);
				const rootIds = tasksInList
					.filter((task) => task.parentId === null)
					.map((task) => task.id);
				if (rootIds.length === 0) return;

				const allIds = new Set(tasksInList.map((task) => task.id));
				if (uiStore.selectedTaskId && allIds.has(uiStore.selectedTaskId)) {
					uiStore.closeTaskDetail();
				}

				await Promise.all(rootIds.map((taskId) => commands.deleteTask(taskId)));
				await ctx.refreshAllTaskViews();
				toastStore.show(t('listCleared'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await Promise.all(rootIds.map((taskId) => commands.restoreTask(taskId)));
						await ctx.refreshAllTaskViews();
					}
				});
			});
		},

		async clearCompletedList(id: string): Promise<void> {
			await ctx.runAction(async () => {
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
				await ctx.refreshAllTaskViews();
				toastStore.show(t('completedCleared'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await Promise.all(completedRootIds.map((taskId) => commands.restoreTask(taskId)));
						await ctx.refreshAllTaskViews();
					}
				});
			});
		},

		async moveListToSpace(id: string, targetSpaceId: string | null): Promise<void> {
			await ctx.runAction(async () => {
				const allLists = ctx.getAllLists();
				const lists = ctx.getLists();
				const source = allLists.find((l) => l.id === id) ?? lists.find((l) => l.id === id);
				if (!source || source.spaceId === targetSpaceId) return;

				const prevSpaceId = source.spaceId;
				const prevSortOrder = source.sortOrder;
				const targetLists = allLists.filter((l) => l.spaceId === targetSpaceId);
				const nextSortOrder =
					targetLists.reduce((max, l) => Math.max(max, l.sortOrder), 0) + 1000;

				await commands.updateList(id, { spaceId: targetSpaceId, sortOrder: nextSortOrder });
				await Promise.all([ctx.refreshSpaces(), ctx.refreshLists(uiStore.activeSpaceId)]);
				toastStore.show(t('listMovedToBoard'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await commands.updateList(id, { spaceId: prevSpaceId, sortOrder: prevSortOrder });
						await Promise.all([ctx.refreshSpaces(), ctx.refreshLists(uiStore.activeSpaceId)]);
					}
				});
			});
		},

		async duplicateList(id: string): Promise<void> {
			await ctx.runAction(async () => {
				const source =
					ctx.getAllLists().find((l) => l.id === id) ??
					ctx.getLists().find((l) => l.id === id);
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

				await Promise.all([ctx.refreshSpaces(), ctx.refreshLists(uiStore.activeSpaceId)]);
				toastStore.show(t('listDuplicated'));
			});
		},

		async completeAllListTasks(id: string): Promise<void> {
			await ctx.runAction(async () => {
				const pendingIds = ctx
					.getRootTasksForList(id)
					.filter((task) => task.kind !== 'event' && !task.completed)
					.map((task) => task.id);
				if (pendingIds.length === 0) return;

				await Promise.all(pendingIds.map((taskId) => commands.toggleTask(taskId, true)));
				await ctx.refreshAllTaskViews();
				toastStore.show(t('allTasksCompleted'), {
					undoLabel: t('undo'),
					onUndo: async () => {
						await Promise.all(pendingIds.map((taskId) => commands.toggleTask(taskId, false)));
						await ctx.refreshAllTaskViews();
					}
				});
			});
		}
	};
}

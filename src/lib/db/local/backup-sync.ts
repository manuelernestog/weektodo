import type { BackupPayload, ImportBackupResult } from '$lib/domain/backup';
import { nowUtcMs } from '$lib/domain/id';
import type { RecurrenceRule, Space, SyncOp, Task, TaskList } from '$lib/domain/types';
import { validateTaskInvariants } from '$lib/domain/validation';
import type { SearchResults, SearchTaskMatch, SyncSnapshotPayload } from '../index';
import type { LocalContext } from './context';

function upsertLww<T extends { id: string; updatedAt: number }>(arr: T[], item: T): boolean {
	const idx = arr.findIndex((existing) => existing.id === item.id);
	if (idx === -1) {
		arr.push(item);
		return true;
	}
	if (arr[idx].updatedAt > item.updatedAt) return false;
	arr[idx] = item;
	return true;
}

function deleteLww<T extends { id: string; updatedAt: number; deletedAt: number | null }>(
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

export function createLocalBackupSyncOps(ctx: LocalContext) {
	return {
		async exportBackupData(): Promise<BackupPayload> {
			const state = ctx.getState();
			const aiBehaviorJson = state.meta?.ai_behavior_json ?? null;
			const aiMemoryMarkdown = state.meta?.ai_memory_md ?? null;
			return {
				version: 3,
				exportedAt: nowUtcMs(),
				spaces: state.spaces.filter((s) => s.deletedAt === null),
				lists: state.lists.filter((l) => l.deletedAt === null),
				tasks: state.tasks.filter((t) => t.deletedAt === null),
				recurrenceRules: state.recurrenceRules.filter((r) => r.deletedAt === null),
				...(aiBehaviorJson !== null ? { aiBehaviorJson } : {}),
				...(aiMemoryMarkdown !== null ? { aiMemoryMarkdown } : {})
			};
		},

		async importBackupData(payload: BackupPayload): Promise<ImportBackupResult> {
			const state = ctx.getState();
			const now = nowUtcMs();

			const upsertById = <T extends { id: string }>(arr: T[], item: T) => {
				const idx = arr.findIndex((existing) => existing.id === item.id);
				if (idx >= 0) arr[idx] = item;
				else arr.push(item);
			};

			const activeSpaces = payload.spaces.filter((s) => s.deletedAt === null);
			for (const space of activeSpaces) {
				const next: Space = { ...space, updatedAt: now };
				upsertById(state.spaces, next);
				ctx.recordOp('space', next.id, 'upsert', next, now);
			}

			const activeLists = payload.lists.filter((l) => l.deletedAt === null);
			for (const list of activeLists) {
				const next: TaskList = { ...list, updatedAt: now };
				upsertById(state.lists, next);
				ctx.recordOp('list', next.id, 'upsert', next, now);
			}

			for (const rule of payload.recurrenceRules.filter((r) => r.deletedAt === null)) {
				const next: RecurrenceRule = { ...rule, updatedAt: now };
				upsertById(state.recurrenceRules, next);
				ctx.recordOp('recurrence_rule', next.id, 'upsert', next, now);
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
				upsertById(state.tasks, next);
				ctx.recordOp('task', next.id, 'upsert', next, now);
			}

			if (typeof payload.aiBehaviorJson === 'string') {
				if (!state.meta) state.meta = {};
				state.meta.ai_behavior_json = payload.aiBehaviorJson;
			}
			if (typeof payload.aiMemoryMarkdown === 'string') {
				if (!state.meta) state.meta = {};
				state.meta.ai_memory_md = payload.aiMemoryMarkdown;
			}

			ctx.persist();
			return {
				spaces: activeSpaces.length,
				lists: activeLists.length,
				tasks: orderedTasks.length
			};
		},

		async search(query: string, limit = 40): Promise<SearchResults> {
			const trimmed = query.trim().toLowerCase();
			if (!trimmed) return { tasks: [], recurrenceRules: [], lists: [] };

			const state = ctx.getState();
			const activeTasks = state.tasks.filter((t) => t.deletedAt === null);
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

			const recurrenceRules = state.recurrenceRules
				.filter(
					(r) =>
						r.deletedAt === null &&
						(r.title.toLowerCase().includes(trimmed) ||
							(r.notes !== null && r.notes.toLowerCase().includes(trimmed)))
				)
				.sort((a, b) => a.startDate.localeCompare(b.startDate))
				.slice(0, 15);

			const lists = state.lists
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
		},

		async clearAllData(): Promise<void> {
			const state = ctx.getState();
			const now = nowUtcMs();
			for (const t of state.tasks) {
				if (t.deletedAt === null) {
					t.deletedAt = now;
					t.updatedAt = now;
					ctx.recordOp('task', t.id, 'delete', { id: t.id, deletedAt: now }, now);
				}
			}
			for (const r of state.recurrenceRules) {
				if (r.deletedAt === null) {
					r.deletedAt = now;
					r.updatedAt = now;
					ctx.recordOp('recurrence_rule', r.id, 'delete', { id: r.id, deletedAt: now }, now);
				}
			}
			for (const l of state.lists) {
				if (l.deletedAt === null) {
					l.deletedAt = now;
					l.updatedAt = now;
					ctx.recordOp('list', l.id, 'delete', { id: l.id, deletedAt: now }, now);
				}
			}
			for (const s of state.spaces) {
				if (s.deletedAt === null) {
					s.deletedAt = now;
					s.updatedAt = now;
					ctx.recordOp('space', s.id, 'delete', { id: s.id, deletedAt: now }, now);
				}
			}
			ctx.persist();
		},

		async getMeta(key: string): Promise<string | null> {
			return ctx.getState().meta?.[key] ?? null;
		},

		async setMeta(key: string, value: string): Promise<void> {
			const state = ctx.getState();
			if (!state.meta) state.meta = {};
			state.meta[key] = value;
			ctx.persist();
		},

		async listPendingSyncOps(limit = 500): Promise<SyncOp[]> {
			return ctx
				.getState()
				.oplog.filter((op) => op.syncedAt === null)
				.sort((a, b) => a.hlcTimestamp.localeCompare(b.hlcTimestamp) || a.opId.localeCompare(b.opId))
				.slice(0, limit);
		},

		async countPendingSyncOps(): Promise<number> {
			return ctx.getState().oplog.filter((op) => op.syncedAt === null).length;
		},

		async markSyncOpsSynced(opIds: string[], syncedAt: number): Promise<void> {
			if (opIds.length === 0) return;
			const idSet = new Set(opIds);
			for (const op of ctx.getState().oplog) {
				if (idSet.has(op.opId)) op.syncedAt = syncedAt;
			}
			ctx.persist();
		},

		async applyRemoteSyncOps(ops: SyncOp[]): Promise<number> {
			if (ops.length === 0) return 0;
			const state = ctx.getState();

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
					if (op.entity === 'space' && deleteLww(state.spaces, op.entityId, deletedAt)) applied++;
					else if (op.entity === 'list' && deleteLww(state.lists, op.entityId, deletedAt)) applied++;
					else if (
						op.entity === 'recurrence_rule' &&
						deleteLww(state.recurrenceRules, op.entityId, deletedAt)
					)
						applied++;
					else if (op.entity === 'task' && deleteLww(state.tasks, op.entityId, deletedAt)) applied++;
					continue;
				}

				if (op.entity === 'space' && upsertLww(state.spaces, payload as unknown as Space)) {
					applied++;
				} else if (op.entity === 'list' && upsertLww(state.lists, payload as unknown as TaskList)) {
					applied++;
				} else if (
					op.entity === 'recurrence_rule' &&
					upsertLww(state.recurrenceRules, payload as unknown as RecurrenceRule)
				) {
					applied++;
				} else if (op.entity === 'task' && upsertLww(state.tasks, payload as unknown as Task)) {
					applied++;
				}
			}

			if (applied > 0) ctx.persist();
			return applied;
		},

		async exportSyncSnapshot(): Promise<SyncSnapshotPayload> {
			const state = ctx.getState();
			return {
				version: 1,
				deviceId: state.deviceId,
				exportedAt: nowUtcMs(),
				spaces: [...state.spaces],
				lists: [...state.lists],
				recurrenceRules: [...state.recurrenceRules],
				tasks: [...state.tasks]
			};
		},

		async applySyncSnapshot(snapshot: SyncSnapshotPayload): Promise<number> {
			const state = ctx.getState();
			let applied = 0;
			for (const s of snapshot.spaces ?? []) {
				if (upsertLww(state.spaces, s)) applied++;
			}
			for (const l of snapshot.lists ?? []) {
				if (upsertLww(state.lists, l)) applied++;
			}
			for (const r of snapshot.recurrenceRules ?? []) {
				if (upsertLww(state.recurrenceRules, r)) applied++;
			}
			for (const t of snapshot.tasks ?? []) {
				if (upsertLww(state.tasks, t)) applied++;
			}
			if (applied > 0) ctx.persist();
			return applied;
		}
	};
}

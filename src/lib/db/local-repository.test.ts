import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalRepository } from './local-repository';
import { createCommandBus } from '$lib/commands';
import type { BackupPayload } from '$lib/domain/backup';

function createMemoryStorage(): Storage {
	const store = new Map<string, string>();
	return {
		get length() {
			return store.size;
		},
		clear() {
			store.clear();
		},
		getItem(key: string) {
			return store.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(store.keys())[index] ?? null;
		},
		removeItem(key: string) {
			store.delete(key);
		},
		setItem(key: string, value: string) {
			store.set(key, String(value));
		}
	};
}

describe('LocalRepository', () => {
	const originalLocalStorage = globalThis.localStorage;

	beforeEach(() => {
		Object.defineProperty(globalThis, 'localStorage', {
			value: createMemoryStorage(),
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		if (originalLocalStorage === undefined) {
			delete (globalThis as { localStorage?: Storage }).localStorage;
		} else {
			Object.defineProperty(globalThis, 'localStorage', {
				value: originalLocalStorage,
				configurable: true,
				writable: true
			});
		}
	});

	it('preserves state.meta across init() reloads', async () => {
		const repo1 = new LocalRepository();
		await repo1.init();
		await repo1.setMeta('ai_memory_md', '# Memory\n- Prefer morning focus');
		await repo1.setMeta('sync_last_synced_at', '1700000000000');

		const repo2 = new LocalRepository();
		await repo2.init();

		expect(await repo2.getMeta('ai_memory_md')).toBe('# Memory\n- Prefer morning focus');
		expect(await repo2.getMeta('sync_last_synced_at')).toBe('1700000000000');
	});

	it('enforces event kind invariants in updateRecurrenceRule and materializeRecurrenceOccurrence', async () => {
		const repo = new LocalRepository();
		await repo.init();

		const rule = await repo.createRecurrenceRule({
			kind: 'event',
			title: 'Daily Standup',
			rrule: 'FREQ=DAILY',
			startDate: '2026-12-01',
			startMinute: 540,
			durationMinutes: 15,
			subtaskTemplates: ['Should be ignored']
		});
		expect(rule.kind).toBe('event');
		expect(rule.subtaskTemplates).toEqual([]);

		const updatedRule = await repo.updateRecurrenceRule(rule.id, {
			title: 'Updated Standup',
			subtaskTemplates: ['Subtask A', 'Subtask B']
		});
		expect(updatedRule.subtaskTemplates).toEqual([]);

		// Mutating occurrence (create) with completed: true must stay uncompleted and have 0 subtasks
		const createdOcc = await repo.materializeRecurrenceOccurrence(rule.id, '2026-12-08', {
			completed: true
		});
		expect(createdOcc.kind).toBe('event');
		expect(createdOcc.completed).toBe(false);
		expect(createdOcc.completedAt).toBeNull();
		const weekTasks = await repo.listTasksForWeek('2026-12-08', '2026-12-08');
		const subtasksAfterCreate = weekTasks.filter((t) => t.parentId === createdOcc.id);
		expect(subtasksAfterCreate).toEqual([]);

		// Updating existing materialized event occurrence with completed: true also stays uncompleted
		const updatedOcc = await repo.materializeRecurrenceOccurrence(rule.id, '2026-12-08', {
			completed: true,
			title: 'Standup Moved'
		});
		expect(updatedOcc.completed).toBe(false);
		expect(updatedOcc.completedAt).toBeNull();
		expect(updatedOcc.title).toBe('Standup Moved');
	});

	it('preserves kind: event tasks and AI metadata across exportBackupData and importBackupData', async () => {
		const source = new LocalRepository();
		await source.init();
		await source.setMeta('ai_memory_md', '- Work 9am-5pm');
		const eventTask = await source.createTask({
			kind: 'event',
			title: 'Dentist',
			scheduledDate: '2026-12-09',
			startMinute: 600,
			durationMinutes: 45
		});
		const normalTask = await source.createTask({
			kind: 'task',
			title: 'Buy milk',
			scheduledDate: '2026-12-09'
		});

		const backup: BackupPayload = await source.exportBackupData();
		expect(backup.aiMemoryMarkdown).toBe('- Work 9am-5pm');

		// Wipe localStorage and re-import into fresh repository
		globalThis.localStorage.clear();
		const target = new LocalRepository();
		await target.init();
		const result = await target.importBackupData(backup);

		expect(result.tasks).toBe(2);
		const importedEvent = await target.getTaskById(eventTask.id);
		const importedTask = await target.getTaskById(normalTask.id);
		expect(importedEvent?.kind).toBe('event');
		expect(importedTask?.kind).toBe('task');
		expect(await target.getMeta('ai_memory_md')).toBe('- Work 9am-5pm');
	});

	it('records sync_oplog entries for cascaded subtasks on deleteTask and restoreTask', async () => {
		const repo = new LocalRepository();
		await repo.init();
		const parent = await repo.createTask({ title: 'Parent', scheduledDate: '2026-12-08' });
		const sub = await repo.createTask({ title: 'Child', parentId: parent.id });
		const beforeOps = await repo.listPendingSyncOps();
		await repo.markSyncOpsSynced(
			beforeOps.map((o) => o.opId),
			Date.now()
		);

		await repo.deleteTask(parent.id);
		const deleteOps = await repo.listPendingSyncOps();
		expect(deleteOps.map((o) => [o.entityId, o.action])).toEqual(
			expect.arrayContaining([
				[sub.id, 'delete'],
				[parent.id, 'delete']
			])
		);
		await repo.markSyncOpsSynced(
			deleteOps.map((o) => o.opId),
			Date.now()
		);

		await repo.restoreTask(parent.id);
		const restoreOps = await repo.listPendingSyncOps();
		expect(restoreOps.map((o) => [o.entityId, o.action])).toEqual(
			expect.arrayContaining([
				[sub.id, 'upsert'],
				[parent.id, 'upsert']
			])
		);
	});

	it('records sync_oplog entries for deleted tasks/subtasks and unlinked scheduled tasks on deleteTaskList', async () => {
		const repo = new LocalRepository();
		await repo.init();
		const list = await repo.createTaskList({ title: 'Inbox' });
		const listTask = await repo.createTask({ title: 'List item', listId: list.id });
		const listSub = await repo.createTask({ title: 'List sub', parentId: listTask.id });
		const scheduledLinked = await repo.createTask({
			title: 'Focus block',
			scheduledDate: '2026-12-08',
			linkedListId: list.id
		});
		const initialOps = await repo.listPendingSyncOps();
		await repo.markSyncOpsSynced(
			initialOps.map((o) => o.opId),
			Date.now()
		);

		await repo.deleteTaskList(list.id);
		const ops = await repo.listPendingSyncOps();
		expect(ops).toContainEqual(
			expect.objectContaining({ entity: 'task', entityId: listTask.id, action: 'delete' })
		);
		expect(ops).toContainEqual(
			expect.objectContaining({ entity: 'task', entityId: listSub.id, action: 'delete' })
		);
		expect(ops).toContainEqual(
			expect.objectContaining({ entity: 'task', entityId: scheduledLinked.id, action: 'upsert' })
		);
		expect(ops).toContainEqual(
			expect.objectContaining({ entity: 'list', entityId: list.id, action: 'delete' })
		);
	});

	it('skips corrupt JSON ops in applyRemoteSyncOps and applies valid ops', async () => {
		const repo = new LocalRepository();
		await repo.init();

		const applied = await repo.applyRemoteSyncOps([
			{
				opId: 'bad-op',
				entity: 'space',
				entityId: 'space-bad',
				action: 'upsert',
				payloadJson: '{not valid json',
				hlcTimestamp: '1000:0:dev2',
				deviceId: 'dev2',
				syncedAt: null
			},
			{
				opId: 'good-op',
				entity: 'space',
				entityId: 'space-good',
				action: 'upsert',
				payloadJson: JSON.stringify({
					id: 'space-good',
					title: 'Personal',
					color: null,
					icon: null,
					sortOrder: 1000,
					isArchived: false,
					updatedAt: 2000,
					deletedAt: null
				}),
				hlcTimestamp: '2000:0:dev2',
				deviceId: 'dev2',
				syncedAt: null
			}
		]);

		expect(applied).toBe(1);
		const spaces = await repo.listSpaces();
		expect(spaces.map((s) => s.id)).toEqual(['space-good']);
	});

	it('createCommandBus notifies onMutation only for local mutating commands', async () => {
		const repo = new LocalRepository();
		await repo.init();
		let mutations = 0;
		const bus = createCommandBus({
			getRepo: async () => repo,
			onMutation: () => {
				mutations++;
			}
		});

		await bus.listSpaces();
		await bus.applyRemoteSyncOps([]);
		expect(mutations).toBe(0);

		const created = await bus.createTask({ title: 'Test', scheduledDate: '2026-12-08' });
		expect(mutations).toBe(1);

		await bus.deleteTask(created.id);
		await bus.restoreTask(created.id);
		expect(mutations).toBe(3);
	});

	it('listOverdueTasks returns only pending overdue tasks and their non-deleted subtasks', async () => {
		const repo = new LocalRepository();
		await repo.init();

		const overdueEarly = await repo.createTask({
			title: 'Early overdue',
			scheduledDate: '2026-12-01'
		});
		const overdueSub = await repo.createTask({
			title: 'Subtask',
			parentId: overdueEarly.id
		});
		const deletedSub = await repo.createTask({
			title: 'Deleted sub',
			parentId: overdueEarly.id
		});
		await repo.deleteTask(deletedSub.id);

		const completedOverdue = await repo.createTask({
			title: 'Done yesterday',
			scheduledDate: '2026-12-07'
		});
		await repo.toggleTaskCompleted(completedOverdue.id, true);

		await repo.createTask({
			title: 'Past event',
			kind: 'event',
			scheduledDate: '2026-12-06'
		});
		await repo.createTask({
			title: 'Today task',
			scheduledDate: '2026-12-08'
		});

		const result = await repo.listOverdueTasks('2026-12-08');
		expect(result.map((t) => t.id)).toEqual([overdueEarly.id, overdueSub.id]);
	});

	it('deleteTasksForRuleFromDate deletes occurrences matching occurrenceDate or scheduledDate from cutoff', async () => {
		const repo = new LocalRepository();
		await repo.init();

		const rule = await repo.createRecurrenceRule({
			title: 'Standup',
			rrule: 'FREQ=DAILY',
			startDate: '2026-12-01'
		});

		const past = await repo.materializeRecurrenceOccurrence(rule.id, '2026-12-02');
		const onCutoff = await repo.materializeRecurrenceOccurrence(rule.id, '2026-12-05');
		const linkedWithoutOccDate = await repo.createTask({
			title: 'Linked future',
			scheduledDate: '2026-12-06'
		});
		await repo.updateTask(linkedWithoutOccDate.id, {
			recurrenceId: rule.id,
			occurrenceDate: null
		});

		const deletedIds = await repo.deleteTasksForRuleFromDate(rule.id, '2026-12-05');
		expect(deletedIds).toEqual(expect.arrayContaining([onCutoff.id, linkedWithoutOccDate.id]));
		expect(deletedIds).not.toContain(past.id);

		expect((await repo.getTaskById(past.id))?.deletedAt).toBeNull();
		expect((await repo.getTaskById(onCutoff.id))?.deletedAt).not.toBeNull();
		expect((await repo.getTaskById(linkedWithoutOccDate.id))?.deletedAt).not.toBeNull();
	});
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalRepository } from './local-repository';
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
});

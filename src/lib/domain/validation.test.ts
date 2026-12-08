import { describe, expect, it } from 'vitest';
import { normalizeTitle, validateTaskInvariants, type TaskInvariantShape } from './validation';
import type { Task } from './types';

function makeRootShape(overrides: Partial<TaskInvariantShape> = {}): TaskInvariantShape {
	return {
		kind: 'task',
		parentId: null,
		listId: null,
		scheduledDate: '2026-12-08',
		startMinute: null,
		durationMinutes: null,
		linkedListId: null,
		linkedSpaceId: null,
		...overrides
	};
}

function makeTask(overrides: Partial<Task> = {}): Task {
	return {
		id: 'task-1',
		kind: 'task',
		parentId: null,
		title: 'Sample',
		notes: null,
		completed: false,
		completedAt: null,
		scheduledDate: '2026-12-08',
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
		sortOrder: 1000,
		updatedAt: 1000,
		deletedAt: null,
		...overrides
	};
}

describe('normalizeTitle', () => {
	it('trims valid titles', () => {
		expect(normalizeTitle('  Comprar pan  ')).toBe('Comprar pan');
	});

	it('throws on empty or whitespace-only titles', () => {
		expect(() => normalizeTitle('')).toThrow();
		expect(() => normalizeTitle('   \t\n  ')).toThrow();
	});
});

describe('validateTaskInvariants', () => {
	it('enforces exclusive XOR container on root tasks', () => {
		expect(() =>
			validateTaskInvariants(makeRootShape({ listId: 'list-1', scheduledDate: null }))
		).not.toThrow();
		expect(() =>
			validateTaskInvariants(makeRootShape({ listId: null, scheduledDate: '2026-12-08' }))
		).not.toThrow();

		expect(() =>
			validateTaskInvariants(makeRootShape({ listId: 'list-1', scheduledDate: '2026-12-08' }))
		).toThrow();
		expect(() =>
			validateTaskInvariants(makeRootShape({ listId: null, scheduledDate: null }))
		).toThrow();
	});

	it('validates event kind invariants', () => {
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ kind: 'event', scheduledDate: '2026-12-08', listId: null, parentId: null })
			)
		).not.toThrow();

		expect(() =>
			validateTaskInvariants(
				makeRootShape({ kind: 'event', scheduledDate: null, listId: 'list-1' })
			)
		).toThrow();

		expect(() =>
			validateTaskInvariants(
				makeRootShape({ kind: 'event', scheduledDate: '2026-12-08', listId: 'list-1' })
			)
		).toThrow();

		expect(() =>
			validateTaskInvariants(
				makeRootShape({ kind: 'event', parentId: 'task-1', scheduledDate: null, listId: null })
			)
		).toThrow();
	});

	it('enforces subtask depth and null container/time/link fields', () => {
		const rootParent = makeTask({ id: 'root-1', parentId: null, kind: 'task' });
		const validSubtask = makeRootShape({
			parentId: 'root-1',
			listId: null,
			scheduledDate: null,
			startMinute: null,
			durationMinutes: null,
			linkedListId: null,
			linkedSpaceId: null
		});

		expect(() => validateTaskInvariants(validSubtask, rootParent)).not.toThrow();

		const nestedParent = makeTask({ id: 'sub-1', parentId: 'root-1' });
		expect(() => validateTaskInvariants(validSubtask, nestedParent)).toThrow();

		const eventParent = makeTask({ id: 'evt-1', kind: 'event', parentId: null });
		expect(() => validateTaskInvariants(validSubtask, eventParent)).toThrow();

		expect(() =>
			validateTaskInvariants({ ...validSubtask, listId: 'list-1' }, rootParent)
		).toThrow();
		expect(() =>
			validateTaskInvariants({ ...validSubtask, scheduledDate: '2026-12-08' }, rootParent)
		).toThrow();
		expect(() =>
			validateTaskInvariants({ ...validSubtask, startMinute: 540, durationMinutes: 30 }, rootParent)
		).toThrow();
		expect(() =>
			validateTaskInvariants({ ...validSubtask, linkedListId: 'list-1' }, rootParent)
		).toThrow();
		expect(() =>
			validateTaskInvariants({ ...validSubtask, linkedSpaceId: 'space-1' }, rootParent)
		).toThrow();
	});

	it('validates time blocks (startMinute and durationMinutes)', () => {
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: '2026-12-08', startMinute: 0, durationMinutes: 30 })
			)
		).not.toThrow();
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: '2026-12-08', startMinute: 1439, durationMinutes: 15 })
			)
		).not.toThrow();

		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: '2026-12-08', startMinute: -1, durationMinutes: 30 })
			)
		).toThrow();
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: '2026-12-08', startMinute: 1440, durationMinutes: 30 })
			)
		).toThrow();
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: '2026-12-08', startMinute: 90.5, durationMinutes: 30 })
			)
		).toThrow();
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: null, listId: 'list-1', startMinute: 600, durationMinutes: 30 })
			)
		).toThrow();
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: '2026-12-08', startMinute: 600, durationMinutes: null })
			)
		).toThrow();
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: '2026-12-08', startMinute: 600, durationMinutes: 0 })
			)
		).toThrow();
	});

	it('enforces linkedListId / linkedSpaceId exclusivity and scheduledDate requirement', () => {
		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: '2026-12-08', linkedListId: 'list-1' })
			)
		).not.toThrow();

		expect(() =>
			validateTaskInvariants(
				makeRootShape({
					scheduledDate: '2026-12-08',
					linkedListId: 'list-1',
					linkedSpaceId: 'space-1'
				})
			)
		).toThrow();

		expect(() =>
			validateTaskInvariants(
				makeRootShape({ scheduledDate: null, listId: 'list-1', linkedListId: 'list-2' })
			)
		).toThrow();
	});
});

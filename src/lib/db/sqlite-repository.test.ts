import type Database from '@tauri-apps/plugin-sql';
import { describe, expect, it } from 'vitest';
import type { BackupPayload } from '$lib/domain/backup';
import type { Task } from '$lib/domain/types';
import { SqliteRepository } from './sqlite-repository';

interface RecordedQuery {
	sql: string;
	params: unknown[];
}

interface MockDbOptions {
	onSelect?: (sql: string, params: unknown[]) => unknown[];
}

function createMockDb(options: MockDbOptions = {}) {
	const executed: RecordedQuery[] = [];
	const mock = {
		async execute(sql: string, params: unknown[] = []) {
			executed.push({ sql, params });
			return { rowsAffected: 1, lastInsertId: 0 };
		},
		async select<T>(sql: string, params: unknown[] = []): Promise<T> {
			return (options.onSelect ? options.onSelect(sql, params) : []) as T;
		}
	};
	return {
		db: mock as unknown as Database,
		executed
	};
}

function makeTask(overrides: Partial<Task> = {}): Task {
	return {
		id: 'task-1',
		kind: 'task',
		parentId: null,
		title: 'Task',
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

describe('SqliteRepository', () => {
	it('preserves task kind in importBackupData without manual BEGIN/COMMIT SQL statements', async () => {
		const { db, executed } = createMockDb();
		const repo = new SqliteRepository(db, 'device-test');

		const payload: BackupPayload = {
			version: 3,
			exportedAt: 1000,
			spaces: [],
			lists: [],
			recurrenceRules: [],
			tasks: [
				makeTask({ id: 'evt-1', kind: 'event', title: 'Flight', scheduledDate: '2026-12-10' }),
				makeTask({ id: 'tsk-1', kind: 'task', title: 'Pack bags', scheduledDate: '2026-12-10' })
			]
		};

		const res = await repo.importBackupData(payload);
		expect(res.tasks).toBe(2);

		expect(executed.some((q) => /^(BEGIN|COMMIT|ROLLBACK)\b/i.test(q.sql))).toBe(false);

		const taskInserts = executed.filter((q) => q.sql.includes('INSERT INTO tasks'));
		expect(taskInserts).toHaveLength(2);
		expect(taskInserts[0].sql).toContain(', kind');
		expect(taskInserts[0].sql).toContain('kind = excluded.kind');
		expect(taskInserts[0].params.at(-1)).toBe('event');
		expect(taskInserts[1].params.at(-1)).toBe('task');
	});

	it('rejects invalid backup payloads before running any SQL writes', async () => {
		const { db, executed } = createMockDb();
		const repo = new SqliteRepository(db, 'device-test');

		const payload: BackupPayload = {
			version: 3,
			exportedAt: 1000,
			spaces: [
				{
					id: 'space-1',
					title: 'Work',
					color: null,
					icon: null,
					sortOrder: 1000,
					isArchived: false,
					updatedAt: 1000,
					deletedAt: null
				}
			],
			lists: [],
			recurrenceRules: [],
			tasks: [
				// Invalid task: both listId and scheduledDate set -> validateTaskInvariants throws
				makeTask({ id: 'bad-task', listId: 'list-1', scheduledDate: '2026-12-10' })
			]
		};

		await expect(repo.importBackupData(payload)).rejects.toThrow();
		expect(executed).toHaveLength(0);
	});

	it('strips subtaskTemplates on event recurrence rules and forces completed=false when materializing', async () => {
		const eventRuleRow = {
			id: 'rule-evt',
			kind: 'event',
			title: 'Weekly Sync',
			notes: null,
			rrule: 'FREQ=WEEKLY',
			start_date: '2026-12-01',
			end_date: null,
			start_minute: 600,
			duration_minutes: 30,
			color: null,
			reminder_offset_minutes: null,
			linked_list_id: null,
			linked_space_id: null,
			subtask_templates_json: '[]',
			updated_at: 1000,
			deleted_at: null
		};

		const { db, executed } = createMockDb({
			onSelect: (sql) => {
				if (sql.includes('FROM recurrence_rules')) return [eventRuleRow];
				return [];
			}
		});
		const repo = new SqliteRepository(db, 'device-test');

		const updatedRule = await repo.updateRecurrenceRule('rule-evt', {
			subtaskTemplates: ['Should be stripped']
		});
		expect(updatedRule.subtaskTemplates).toEqual([]);

		// Materialize new occurrence with completed: true -> must stay false and insert 0 subtasks
		const occ = await repo.materializeRecurrenceOccurrence('rule-evt', '2026-12-08', {
			completed: true
		});
		expect(occ.kind).toBe('event');
		expect(occ.completed).toBe(false);
		expect(occ.completedAt).toBeNull();
		const taskInserts = executed.filter((q) => q.sql.includes('INSERT INTO tasks'));
		expect(taskInserts).toHaveLength(1);
	});

	it('rejects remote subtasks whose parent is an event or already a subtask', async () => {
		const eventParentRow = {
			id: 'evt-parent',
			kind: 'event',
			parent_id: null,
			title: 'Meeting',
			notes: null,
			completed: 0,
			completed_at: null,
			scheduled_date: '2026-12-08',
			start_minute: 600,
			duration_minutes: 60,
			color: null,
			reminder_at: null,
			list_id: null,
			linked_list_id: null,
			linked_space_id: null,
			recurrence_id: null,
			occurrence_date: null,
			is_skipped: 0,
			sort_order: 1000,
			updated_at: 1000,
			deleted_at: null
		};
		const nestedParentRow = {
			...eventParentRow,
			id: 'sub-parent',
			kind: 'task',
			parent_id: 'root-1',
			scheduled_date: null,
			start_minute: null,
			duration_minutes: null
		};

		const { db } = createMockDb({
			onSelect: (sql, params) => {
				if (sql.includes('SELECT * FROM tasks WHERE id = $1')) {
					if (params[0] === 'evt-parent') return [eventParentRow];
					if (params[0] === 'sub-parent') return [nestedParentRow];
				}
				return [];
			}
		});
		const repo = new SqliteRepository(db, 'device-test');

		const makeRemoteSubtask = (id: string, parentId: string): Task =>
			makeTask({
				id,
				parentId,
				scheduledDate: null,
				listId: null
			});

		await expect(
			repo.applySyncSnapshot({
				version: 1,
				deviceId: 'remote-dev',
				exportedAt: 2000,
				spaces: [],
				lists: [],
				recurrenceRules: [],
				tasks: [makeRemoteSubtask('sub-1', 'evt-parent')]
			})
		).rejects.toThrow();

		await expect(
			repo.applySyncSnapshot({
				version: 1,
				deviceId: 'remote-dev',
				exportedAt: 2000,
				spaces: [],
				lists: [],
				recurrenceRules: [],
				tasks: [makeRemoteSubtask('sub-2', 'sub-parent')]
			})
		).rejects.toThrow();
	});
});

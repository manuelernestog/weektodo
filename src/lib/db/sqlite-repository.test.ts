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

	it('allows soft-deleted remote subtasks whose parent was later nested without aborting sync', async () => {
		const nestedParentRow = {
			id: 'sub-parent',
			kind: 'task',
			parent_id: 'root-1',
			title: 'Now nested',
			notes: null,
			completed: 0,
			completed_at: null,
			scheduled_date: null,
			start_minute: null,
			duration_minutes: null,
			color: null,
			reminder_at: null,
			list_id: null,
			linked_list_id: null,
			linked_space_id: null,
			recurrence_id: null,
			occurrence_date: null,
			is_skipped: 0,
			sort_order: 1000,
			updated_at: 2000,
			deleted_at: null
		};

		const { db, executed } = createMockDb({
			onSelect: (sql, params) => {
				if (sql.includes('SELECT * FROM tasks WHERE id = $1') && params[0] === 'sub-parent') {
					return [nestedParentRow];
				}
				return [];
			}
		});
		const repo = new SqliteRepository(db, 'device-test');

		const applied = await repo.applySyncSnapshot({
			version: 1,
			deviceId: 'remote-dev',
			exportedAt: 3000,
			spaces: [],
			lists: [],
			recurrenceRules: [],
			tasks: [
				makeTask({
					id: 'deleted-old-sub',
					parentId: 'sub-parent',
					scheduledDate: null,
					listId: null,
					updatedAt: 1500,
					deletedAt: 1500
				})
			]
		});

		expect(applied).toBe(1);
		expect(executed.some((q) => q.sql.includes('INSERT INTO tasks'))).toBe(true);
	});

	it('resolves (recurrence_id, occurrence_date) UNIQUE collision via LWW in applySyncSnapshot', async () => {
		const remoteTask = makeTask({
			id: 'remote-occ-id',
			recurrenceId: 'rule-1',
			occurrenceDate: '2026-12-08',
			scheduledDate: '2026-12-08',
			updatedAt: 5000
		});

		// Case 1: remote is newer (5000 > 3000) -> soft-deletes local-occ-id before inserting remote-occ-id
		const { db: dbRemoteWins, executed: execRemoteWins } = createMockDb({
			onSelect: (sql) => {
				if (sql.includes('FROM recurrence_rules WHERE id = $1')) return [{ id: 'rule-1' }];
				if (sql.includes('WHERE recurrence_id = $1 AND occurrence_date = $2')) {
					return [{ id: 'local-occ-id', updated_at: 3000 }];
				}
				return [];
			}
		});
		const repoRemoteWins = new SqliteRepository(dbRemoteWins, 'device-test');
		const applied1 = await repoRemoteWins.applySyncSnapshot({
			version: 1,
			deviceId: 'remote-dev',
			exportedAt: 5000,
			spaces: [],
			lists: [],
			recurrenceRules: [],
			tasks: [remoteTask]
		});
		expect(applied1).toBe(1);
		expect(
			execRemoteWins.some(
				(q) =>
					q.sql.includes('UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE id = $2') &&
					q.params[1] === 'local-occ-id'
			)
		).toBe(true);
		expect(execRemoteWins.some((q) => q.sql.includes('INSERT INTO tasks'))).toBe(true);

		// Case 2: local is newer (9000 > 5000) -> skips remote task
		const { db: dbLocalWins, executed: execLocalWins } = createMockDb({
			onSelect: (sql) => {
				if (sql.includes('FROM recurrence_rules WHERE id = $1')) return [{ id: 'rule-1' }];
				if (sql.includes('WHERE recurrence_id = $1 AND occurrence_date = $2')) {
					return [{ id: 'local-occ-id', updated_at: 9000 }];
				}
				return [];
			}
		});
		const repoLocalWins = new SqliteRepository(dbLocalWins, 'device-test');
		const applied2 = await repoLocalWins.applySyncSnapshot({
			version: 1,
			deviceId: 'remote-dev',
			exportedAt: 5000,
			spaces: [],
			lists: [],
			recurrenceRules: [],
			tasks: [remoteTask]
		});
		expect(applied2).toBe(0);
		expect(execLocalWins.some((q) => q.sql.includes('INSERT INTO tasks'))).toBe(false);
	});

	it('skips corrupt JSON ops in applyRemoteSyncOps without aborting the batch', async () => {
		const { db, executed } = createMockDb();
		const repo = new SqliteRepository(db, 'device-test');

		const applied = await repo.applyRemoteSyncOps([
			{
				opId: 'corrupt-op',
				entity: 'space',
				entityId: 'space-corrupt',
				action: 'upsert',
				payloadJson: '{invalid-json',
				hlcTimestamp: '1000:0:dev2',
				deviceId: 'dev2',
				syncedAt: null
			},
			{
				opId: 'valid-op',
				entity: 'space',
				entityId: 'space-valid',
				action: 'upsert',
				payloadJson: JSON.stringify({
					id: 'space-valid',
					title: 'Work',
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
		expect(executed.some((q) => q.sql.includes('INSERT INTO spaces'))).toBe(true);
	});

	it('batches markSyncOpsSynced updates into chunks of 200 opIds', async () => {
		const { db, executed } = createMockDb();
		const repo = new SqliteRepository(db, 'device-test');

		const opIds = Array.from({ length: 405 }, (_, i) => `op-${i}`);
		await repo.markSyncOpsSynced(opIds, 999_999);

		const updates = executed.filter((q) => q.sql.startsWith('UPDATE sync_oplog SET synced_at = $1'));
		expect(updates).toHaveLength(3);
		expect(updates[0].params).toHaveLength(201);
		expect(updates[1].params).toHaveLength(201);
		expect(updates[2].params).toHaveLength(6);
		expect(updates[0].params[0]).toBe(999_999);
	});

	it('listOverdueTasks queries overdue roots with SQL and fetches subtasks in chunks', async () => {
		const selects: RecordedQuery[] = [];
		const overdueRow = {
			id: 'overdue-1',
			kind: 'task',
			parent_id: null,
			title: 'Overdue root',
			notes: null,
			completed: 0,
			completed_at: null,
			scheduled_date: '2026-12-05',
			start_minute: null,
			duration_minutes: null,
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
		const subRow = {
			...overdueRow,
			id: 'overdue-sub-1',
			parent_id: 'overdue-1',
			title: 'Overdue sub',
			scheduled_date: null
		};

		const { db } = createMockDb({
			onSelect: (sql, params) => {
				selects.push({ sql, params });
				if (sql.includes('scheduled_date < $1')) return [overdueRow];
				if (sql.includes('parent_id IN ($1)')) return [subRow];
				return [];
			}
		});
		const repo = new SqliteRepository(db, 'device-test');

		const tasks = await repo.listOverdueTasks('2026-12-08');
		expect(tasks.map((t) => t.id)).toEqual(['overdue-1', 'overdue-sub-1']);
		expect(selects).toHaveLength(2);
		expect(selects[0].params).toEqual(['2026-12-08']);
		expect(selects[1].params).toEqual(['overdue-1']);
	});
});

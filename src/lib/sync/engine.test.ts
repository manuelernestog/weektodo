import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCommandBus } from '$lib/commands';
import { LocalRepository } from '$lib/db/local-repository';
import { encodeSyncPayload } from './crypto';
import { runSyncCycle } from './engine';
import type { SyncAdapter } from './types';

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

class MemorySyncAdapter implements SyncAdapter {
	readonly id = 'memory';
	readonly files = new Map<string, Uint8Array>();

	async list(prefix: string): Promise<string[]> {
		const norm = prefix.replace(/\/+$/, '');
		return Array.from(this.files.keys())
			.filter((path) => path === norm || path.startsWith(`${norm}/`))
			.sort();
	}

	async read(path: string): Promise<Uint8Array | null> {
		return this.files.get(path) ?? null;
	}

	async write(path: string, data: Uint8Array): Promise<void> {
		this.files.set(path, data);
	}

	async delete(path: string): Promise<void> {
		this.files.delete(path);
	}
}

async function createIsolatedDevice() {
	globalThis.localStorage.clear();
	const repo = new LocalRepository();
	await repo.init();
	const cmd = createCommandBus({ getRepo: async () => repo });
	return { repo, cmd };
}

describe('sync engine (runSyncCycle)', () => {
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

	it('performs a two-device encrypted sync roundtrip including cascaded subtask deletions', async () => {
		const adapter = new MemorySyncAdapter();
		const passphrase = 'shared-e2ee-passphrase';
		const devA = await createIsolatedDevice();
		const devB = await createIsolatedDevice();

		const listA = await devA.cmd.createList({ title: 'Projects' });
		const taskA = await devA.cmd.createTask({ title: 'Ship v3', listId: listA.id });
		const subA = await devA.cmd.createTask({ title: 'Run tests', parentId: taskA.id });

		const pushA = await runSyncCycle(adapter, { passphrase, commands: devA.cmd });
		expect(pushA.pushedOps).toBe(3);

		const pullB = await runSyncCycle(adapter, { passphrase, commands: devB.cmd });
		expect(pullB.appliedSnapshot).toBe(true);
		const listsB = await devB.cmd.listAllLists();
		expect(listsB.map((l) => l.title)).toEqual(['Projects']);
		const tasksB = await devB.cmd.listTasksForLists([listA.id]);
		expect(tasksB.map((t) => t.id)).toEqual(expect.arrayContaining([taskA.id, subA.id]));

		// Delete parent task on device A -> subtask deletion must also sync to device B
		await devA.cmd.deleteTask(taskA.id);
		const pushDeleteA = await runSyncCycle(adapter, { passphrase, commands: devA.cmd });
		expect(pushDeleteA.pushedOps).toBe(2);

		const pullDeleteB = await runSyncCycle(adapter, { passphrase, commands: devB.cmd });
		expect(pullDeleteB.pulledOps).toBe(2);
		const tasksBAfterDelete = await devB.cmd.listTasksForLists([listA.id]);
		expect(tasksBAfterDelete).toEqual([]);
	});

	it('pushes more than 500 pending ops across multiple delta batches in a single cycle', async () => {
		const adapter = new MemorySyncAdapter();
		const devA = await createIsolatedDevice();

		for (let i = 0; i < 520; i++) {
			await devA.cmd.createTask({
				title: `Task ${i}`,
				scheduledDate: '2026-12-08'
			});
		}
		expect(await devA.cmd.countPendingSyncOps()).toBe(520);

		const res = await runSyncCycle(adapter, { commands: devA.cmd });
		expect(res.pushedOps).toBe(520);
		expect(await devA.cmd.countPendingSyncOps()).toBe(0);

		const deltaFiles = await adapter.list('deltas');
		expect(deltaFiles.length).toBe(2);
	});

	it('skips delta files older than lastSnapshotTs even when sync_applied_files is empty', async () => {
		const adapter = new MemorySyncAdapter();
		const devA = await createIsolatedDevice();
		const devB = await createIsolatedDevice();

		// Push initial snapshot from A
		await devA.cmd.createTask({ title: 'From snapshot', scheduledDate: '2026-12-08' });
		await runSyncCycle(adapter, { commands: devA.cmd });

		// Inject a stale remote delta from another device with timestamp < snapshot exportedAt
		const staleDeltaBytes = await encodeSyncPayload(
			{
				version: 1,
				deviceId: 'old-device',
				createdAt: 1_000_000_000_000,
				ops: [
					{
						opId: 'stale-op-1',
						entity: 'space',
						entityId: 'stale-space',
						action: 'upsert',
						payloadJson: JSON.stringify({
							id: 'stale-space',
							title: 'Should Be Skipped',
							color: null,
							icon: null,
							sortOrder: 1000,
							isArchived: false,
							updatedAt: 1_000_000_000_000,
							deletedAt: null
						}),
						hlcTimestamp: '1000000000000:0:old-device',
						deviceId: 'old-device',
						syncedAt: null
					}
				]
			},
			null
		);
		await adapter.write('deltas/old-device/1000000000000-abcdef.wtd', staleDeltaBytes);

		const resB = await runSyncCycle(adapter, { commands: devB.cmd });
		expect(resB.appliedSnapshot).toBe(true);
		const spacesB = await devB.cmd.listSpaces();
		expect(spacesB.some((s) => s.id === 'stale-space')).toBe(false);
	});

	it('fails when receiving a plaintext remote delta while passphrase is configured', async () => {
		const adapter = new MemorySyncAdapter();
		const devA = await createIsolatedDevice();
		const devB = await createIsolatedDevice();

		await devA.cmd.createTask({ title: 'Plaintext leak', scheduledDate: '2026-12-08' });
		await runSyncCycle(adapter, { passphrase: null, commands: devA.cmd });

		await expect(
			runSyncCycle(adapter, { passphrase: 'strict-e2ee-passphrase', commands: devB.cmd })
		).rejects.toThrow(/E2EE|cifrado/i);
	});
});

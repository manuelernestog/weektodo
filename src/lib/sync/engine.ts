import { commands, type AppCommands } from '$lib/commands';
import type { SyncSnapshotPayload } from '$lib/db';
import { nowUtcMs, uuidv7 } from '$lib/domain/id';
import type { SyncOp } from '$lib/domain/types';
import { decodeSyncPayload, encodeSyncPayload } from './crypto';
import type { SyncAdapter } from './types';

export interface SyncDeltaFile {
	version: 1;
	deviceId: string;
	createdAt: number;
	ops: SyncOp[];
}

export interface SyncRunResult {
	pulledOps: number;
	pushedOps: number;
	appliedSnapshot: boolean;
	syncedAt: number;
}

const META_APPLIED_FILES = 'sync_applied_files';
const META_LAST_SNAPSHOT_TS = 'sync_last_snapshot_ts';
const META_DELTAS_SINCE_SNAPSHOT = 'sync_deltas_since_snapshot';
const META_LAST_SYNCED_AT = 'sync_last_synced_at';
const SNAPSHOT_PATH = 'snapshots/latest.wtd';
const COMPACT_EVERY_DELTAS = 25;
const PUSH_BATCH_SIZE = 500;
const MAX_PUSH_BATCHES = 50;

function extractDeltaTimestamp(path: string): number | null {
	const match = /^deltas\/[^/]+\/(\d{13})-.*\.wtd$/.exec(path);
	if (!match) return null;
	const ts = Number(match[1]);
	return Number.isFinite(ts) ? ts : null;
}

function parseStringArray(raw: string | null): string[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
	} catch {
		return [];
	}
}

function parseIntMeta(raw: string | null, fallback = 0): number {
	if (!raw) return fallback;
	const n = Number(raw);
	return Number.isFinite(n) ? n : fallback;
}

export async function runSyncCycle(
	adapter: SyncAdapter,
	options: { passphrase?: string | null; commands?: AppCommands } = {}
): Promise<SyncRunResult> {
	const passphrase = options.passphrase ?? null;
	const cmd = options.commands ?? commands;
	const deviceId = await cmd.getDeviceId();

	const [rawApplied, rawLastSnapTs, rawDeltasSince] = await Promise.all([
		cmd.getMeta(META_APPLIED_FILES),
		cmd.getMeta(META_LAST_SNAPSHOT_TS),
		cmd.getMeta(META_DELTAS_SINCE_SNAPSHOT)
	]);

	const appliedSet = new Set(parseStringArray(rawApplied));
	let lastSnapshotTs = parseIntMeta(rawLastSnapTs, 0);
	let deltasSinceSnapshot = parseIntMeta(rawDeltasSince, 0);

	let appliedSnapshot = false;
	let pulledOps = 0;

	const remoteSnapshotBytes = await adapter.read(SNAPSHOT_PATH);
	const hadRemoteSnapshot = remoteSnapshotBytes !== null;
	if (remoteSnapshotBytes) {
		const snapshot = await decodeSyncPayload<SyncSnapshotPayload>(remoteSnapshotBytes, passphrase);
		if (snapshot && snapshot.version === 1 && snapshot.exportedAt > lastSnapshotTs) {
			if (snapshot.deviceId !== deviceId) {
				pulledOps += await cmd.applySyncSnapshot(snapshot);
				appliedSnapshot = true;
			}
			lastSnapshotTs = snapshot.exportedAt;
		}
	}

	const remoteFiles = await adapter.list('deltas');
	const remoteFileSet = new Set(remoteFiles);
	const pendingDeltaFiles = remoteFiles
		.filter((path) => path.endsWith('.wtd') && !path.startsWith(`deltas/${deviceId}/`))
		.filter((path) => !appliedSet.has(path))
		.filter((path) => {
			if (lastSnapshotTs <= 0) return true;
			const ts = extractDeltaTimestamp(path);
			return ts === null || ts >= lastSnapshotTs;
		})
		.sort();

	for (const path of pendingDeltaFiles) {
		const bytes = await adapter.read(path);
		if (!bytes) continue;
		const delta = await decodeSyncPayload<SyncDeltaFile>(bytes, passphrase);
		if (delta && delta.version === 1 && Array.isArray(delta.ops) && delta.ops.length > 0) {
			pulledOps += await cmd.applyRemoteSyncOps(delta.ops);
		}
		appliedSet.add(path);
	}

	let pushedOps = 0;
	for (let batchIdx = 0; batchIdx < MAX_PUSH_BATCHES; batchIdx++) {
		const localPendingOps = await cmd.listPendingSyncOps(PUSH_BATCH_SIZE);
		if (localPendingOps.length === 0) break;

		const now = nowUtcMs();
		const delta: SyncDeltaFile = {
			version: 1,
			deviceId,
			createdAt: now,
			ops: localPendingOps
		};
		const encoded = await encodeSyncPayload(delta, passphrase);
		const deltaPath = `deltas/${deviceId}/${String(now).padStart(13, '0')}-${uuidv7().slice(-6)}.wtd`;
		await adapter.write(deltaPath, encoded);
		await cmd.markSyncOpsSynced(
			localPendingOps.map((op) => op.opId),
			now
		);
		pushedOps += localPendingOps.length;
		deltasSinceSnapshot += 1;

		if (localPendingOps.length < PUSH_BATCH_SIZE) break;
	}

	if (!hadRemoteSnapshot || deltasSinceSnapshot >= COMPACT_EVERY_DELTAS) {
		const snapshot = await cmd.exportSyncSnapshot();
		const encodedSnapshot = await encodeSyncPayload(snapshot, passphrase);
		await adapter.write(SNAPSHOT_PATH, encodedSnapshot);
		lastSnapshotTs = snapshot.exportedAt;
		deltasSinceSnapshot = 0;

		const ownPrefix = `deltas/${deviceId}/`;
		for (const path of remoteFiles) {
			if (!path.startsWith(ownPrefix)) continue;
			const ts = extractDeltaTimestamp(path);
			if (ts !== null && ts < snapshot.exportedAt) {
				try {
					await adapter.delete(path);
					remoteFileSet.delete(path);
				} catch {
					// Ignore pruning errors on adapters with strict retention
				}
			}
		}
	}

	const syncedAt = nowUtcMs();
	const retainedApplied = Array.from(appliedSet).filter((path) => {
		if (!remoteFileSet.has(path)) return false;
		if (lastSnapshotTs > 0) {
			const ts = extractDeltaTimestamp(path);
			if (ts !== null && ts < lastSnapshotTs) return false;
		}
		return true;
	});
	await Promise.all([
		cmd.setMeta(META_APPLIED_FILES, JSON.stringify(retainedApplied)),
		cmd.setMeta(META_LAST_SNAPSHOT_TS, String(lastSnapshotTs)),
		cmd.setMeta(META_DELTAS_SINCE_SNAPSHOT, String(deltasSinceSnapshot)),
		cmd.setMeta(META_LAST_SYNCED_AT, String(syncedAt))
	]);

	return {
		pulledOps,
		pushedOps,
		appliedSnapshot,
		syncedAt
	};
}

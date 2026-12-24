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

export type SyncProgressPhase =
	| 'starting'
	| 'reading_snapshot'
	| 'applying_snapshot'
	| 'listing_deltas'
	| 'applying_delta'
	| 'pushing_ops'
	| 'uploading_snapshot'
	| 'pruning_deltas'
	| 'refreshing_ui';

export interface SyncProgress {
	phase: SyncProgressPhase;
	count?: number;
	current?: number;
	total?: number;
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
	options: {
		passphrase?: string | null;
		commands?: AppCommands;
		onProgress?: (progress: SyncProgress) => void;
	} = {}
): Promise<SyncRunResult> {
	const passphrase = options.passphrase ?? null;
	const cmd = options.commands ?? commands;
	const report = options.onProgress;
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

	report?.({ phase: 'reading_snapshot' });
	const remoteSnapshotBytes = await adapter.read(SNAPSHOT_PATH);
	const hadRemoteSnapshot = remoteSnapshotBytes !== null;
	if (remoteSnapshotBytes) {
		const snapshot = await decodeSyncPayload<SyncSnapshotPayload>(remoteSnapshotBytes, passphrase);
		if (snapshot && snapshot.version === 1 && snapshot.exportedAt > lastSnapshotTs) {
			if (snapshot.deviceId !== deviceId) {
				report?.({ phase: 'applying_snapshot', count: snapshot.tasks?.length ?? 0 });
				pulledOps += await cmd.applySyncSnapshot(snapshot);
				appliedSnapshot = true;
			}
			lastSnapshotTs = snapshot.exportedAt;
		}
	}

	report?.({ phase: 'listing_deltas' });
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

	for (let i = 0; i < pendingDeltaFiles.length; i++) {
		const path = pendingDeltaFiles[i];
		report?.({ phase: 'applying_delta', current: i + 1, total: pendingDeltaFiles.length });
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

		report?.({ phase: 'pushing_ops', count: localPendingOps.length });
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
		report?.({ phase: 'uploading_snapshot' });
		const snapshot = await cmd.exportSyncSnapshot();
		const encodedSnapshot = await encodeSyncPayload(snapshot, passphrase);
		await adapter.write(SNAPSHOT_PATH, encodedSnapshot);
		lastSnapshotTs = snapshot.exportedAt;
		deltasSinceSnapshot = 0;

		// Persist compaction progress before pruning so an interrupted cleanup won't force another snapshot upload.
		await Promise.all([
			cmd.setMeta(META_LAST_SNAPSHOT_TS, String(lastSnapshotTs)),
			cmd.setMeta(META_DELTAS_SINCE_SNAPSHOT, '0')
		]);

		const ownPrefix = `deltas/${deviceId}/`;
		const toPrune = remoteFiles.filter((path) => {
			if (!path.startsWith(ownPrefix)) return false;
			const ts = extractDeltaTimestamp(path);
			return ts !== null && ts < snapshot.exportedAt;
		});

		const PRUNE_BATCH_SIZE = 5;
		for (let i = 0; i < toPrune.length; i += PRUNE_BATCH_SIZE) {
			const batch = toPrune.slice(i, i + PRUNE_BATCH_SIZE);
			report?.({
				phase: 'pruning_deltas',
				current: Math.min(i + batch.length, toPrune.length),
				total: toPrune.length
			});
			await Promise.all(
				batch.map(async (path) => {
					try {
						await adapter.delete(path);
						remoteFileSet.delete(path);
					} catch {
						// Ignore pruning errors on adapters with strict retention
					}
				})
			);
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

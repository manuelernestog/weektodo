import { commands } from '$lib/commands';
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
	options: { passphrase?: string | null } = {}
): Promise<SyncRunResult> {
	const passphrase = options.passphrase ?? null;
	const deviceId = await commands.getDeviceId();

	const [rawApplied, rawLastSnapTs, rawDeltasSince] = await Promise.all([
		commands.getMeta(META_APPLIED_FILES),
		commands.getMeta(META_LAST_SNAPSHOT_TS),
		commands.getMeta(META_DELTAS_SINCE_SNAPSHOT)
	]);

	const appliedSet = new Set(parseStringArray(rawApplied));
	let lastSnapshotTs = parseIntMeta(rawLastSnapTs, 0);
	let deltasSinceSnapshot = parseIntMeta(rawDeltasSince, 0);

	let appliedSnapshot = false;
	let pulledOps = 0;

	// 1. Verificar snapshot remoto más reciente (ideal para dispositivos nuevos)
	const remoteSnapshotBytes = await adapter.read(SNAPSHOT_PATH);
	const hadRemoteSnapshot = remoteSnapshotBytes !== null;
	if (remoteSnapshotBytes) {
		const snapshot = await decodeSyncPayload<SyncSnapshotPayload>(remoteSnapshotBytes, passphrase);
		if (snapshot && snapshot.version === 1 && snapshot.exportedAt > lastSnapshotTs) {
			if (snapshot.deviceId !== deviceId) {
				pulledOps += await commands.applySyncSnapshot(snapshot);
				appliedSnapshot = true;
			}
			lastSnapshotTs = snapshot.exportedAt;
		}
	}

	// 2. Descargar y aplicar deltas nuevos de otros dispositivos
	const remoteFiles = await adapter.list('deltas');
	const pendingDeltaFiles = remoteFiles
		.filter((path) => path.endsWith('.wtd') && !path.startsWith(`deltas/${deviceId}/`))
		.filter((path) => !appliedSet.has(path))
		.sort();

	for (const path of pendingDeltaFiles) {
		const bytes = await adapter.read(path);
		if (!bytes) continue;
		const delta = await decodeSyncPayload<SyncDeltaFile>(bytes, passphrase);
		if (delta && delta.version === 1 && Array.isArray(delta.ops) && delta.ops.length > 0) {
			pulledOps += await commands.applyRemoteSyncOps(delta.ops);
		}
		appliedSet.add(path);
	}

	// 3. Publicar operaciones locales pendientes como un delta compacto
	const localPendingOps = await commands.listPendingSyncOps(500);
	let pushedOps = 0;
	if (localPendingOps.length > 0) {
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
		await commands.markSyncOpsSynced(
			localPendingOps.map((op) => op.opId),
			now
		);
		pushedOps = localPendingOps.length;
		deltasSinceSnapshot += 1;
	}

	// 4. Crear / compactar snapshot si no existía o tras varios deltas
	if (!hadRemoteSnapshot || deltasSinceSnapshot >= COMPACT_EVERY_DELTAS) {
		const snapshot = await commands.exportSyncSnapshot();
		const encodedSnapshot = await encodeSyncPayload(snapshot, passphrase);
		await adapter.write(SNAPSHOT_PATH, encodedSnapshot);
		lastSnapshotTs = snapshot.exportedAt;
		deltasSinceSnapshot = 0;
	}

	const syncedAt = nowUtcMs();
	const trimmedApplied = Array.from(appliedSet).slice(-1000);
	await Promise.all([
		commands.setMeta(META_APPLIED_FILES, JSON.stringify(trimmedApplied)),
		commands.setMeta(META_LAST_SNAPSHOT_TS, String(lastSnapshotTs)),
		commands.setMeta(META_DELTAS_SINCE_SNAPSHOT, String(deltasSinceSnapshot)),
		commands.setMeta(META_LAST_SYNCED_AT, String(syncedAt))
	]);

	return {
		pulledOps,
		pushedOps,
		appliedSnapshot,
		syncedAt
	};
}

export interface SyncAdapter {
	readonly id: string;
	list(prefix: string): Promise<string[]>;
	read(path: string): Promise<Uint8Array | null>;
	write(path: string, data: Uint8Array): Promise<void>;
	delete(path: string): Promise<void>;
}

export interface SyncStatus {
	enabled: boolean;
	adapterId: string | null;
	lastSyncedAt: number | null;
	pendingOps: number;
	isSyncing: boolean;
	lastError: string | null;
}

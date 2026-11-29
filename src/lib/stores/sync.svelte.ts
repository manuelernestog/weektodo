import { commands } from '$lib/commands';
import { LocalFolderSyncAdapter } from '$lib/sync/local-folder-adapter';
import { runSyncCycle } from '$lib/sync/engine';
import type { SyncAdapter } from '$lib/sync/types';

export type SyncProviderId = 'local_folder';

interface StoredSyncConfig {
	enabled: boolean;
	provider: SyncProviderId | null;
	folderPath: string;
}

const CONFIG_KEY = 'weektodo_sync_config';
const PASSPHRASE_KEY = 'weektodo_sync_passphrase';
const META_LAST_SYNCED_AT = 'sync_last_synced_at';

function readStoredConfig(): StoredSyncConfig {
	if (typeof localStorage === 'undefined') {
		return { enabled: false, provider: null, folderPath: '' };
	}
	const raw = localStorage.getItem(CONFIG_KEY);
	if (!raw) {
		return { enabled: false, provider: null, folderPath: '' };
	}
	try {
		const parsed = JSON.parse(raw) as Partial<StoredSyncConfig>;
		return {
			enabled: Boolean(parsed.enabled),
			provider: parsed.provider === 'local_folder' ? 'local_folder' : null,
			folderPath: typeof parsed.folderPath === 'string' ? parsed.folderPath : ''
		};
	} catch {
		return { enabled: false, provider: null, folderPath: '' };
	}
}

function readStoredPassphrase(): string {
	if (typeof localStorage === 'undefined') return '';
	return localStorage.getItem(PASSPHRASE_KEY) ?? '';
}

class SyncStore {
	private initialConfig = readStoredConfig();

	enabled = $state<boolean>(this.initialConfig.enabled);
	provider = $state<SyncProviderId | null>(this.initialConfig.provider);
	folderPath = $state<string>(this.initialConfig.folderPath);
	passphrase = $state<string>(readStoredPassphrase());

	isSyncing = $state<boolean>(false);
	lastSyncedAt = $state<number | null>(null);
	pendingOps = $state<number>(0);
	lastError = $state<string | null>(null);

	private debounceTimer: ReturnType<typeof setTimeout> | null = null;
	private onRemoteApplied: (() => Promise<void>) | null = null;

	private persistConfig() {
		if (typeof localStorage === 'undefined') return;
		const payload: StoredSyncConfig = {
			enabled: this.enabled,
			provider: this.provider,
			folderPath: this.folderPath
		};
		localStorage.setItem(CONFIG_KEY, JSON.stringify(payload));
		if (this.passphrase.trim()) {
			localStorage.setItem(PASSPHRASE_KEY, this.passphrase);
		} else {
			localStorage.removeItem(PASSPHRASE_KEY);
		}
	}

	private createAdapter(): SyncAdapter | null {
		if (this.provider === 'local_folder' && this.folderPath.trim()) {
			return new LocalFolderSyncAdapter(this.folderPath.trim());
		}
		return null;
	}

	async init(onRemoteApplied: () => Promise<void>): Promise<void> {
		this.onRemoteApplied = onRemoteApplied;
		const rawLast = await commands.getMeta(META_LAST_SYNCED_AT);
		if (rawLast) {
			const ts = Number(rawLast);
			if (Number.isFinite(ts) && ts > 0) this.lastSyncedAt = ts;
		}
		await this.refreshPendingOps();
		if (this.enabled) {
			await this.syncNow();
		}
	}

	async refreshPendingOps(): Promise<void> {
		try {
			this.pendingOps = await commands.countPendingSyncOps();
		} catch {
			// Ignorar si el repositorio aún no está inicializado
		}
	}

	notifyLocalMutation() {
		void this.refreshPendingOps();
		if (!this.enabled) return;
		if (this.debounceTimer) clearTimeout(this.debounceTimer);
		this.debounceTimer = setTimeout(() => {
			this.debounceTimer = null;
			void this.syncNow();
		}, 5000);
	}

	async configureLocalFolder(folderPath: string, passphrase: string): Promise<boolean> {
		const trimmed = folderPath.trim();
		if (!trimmed) {
			this.lastError = 'Selecciona o escribe una ruta de carpeta válida.';
			return false;
		}
		this.provider = 'local_folder';
		this.folderPath = trimmed;
		this.passphrase = passphrase;
		this.enabled = true;
		this.lastError = null;
		this.persistConfig();
		return this.syncNow();
	}

	disableSync() {
		this.enabled = false;
		this.lastError = null;
		if (this.debounceTimer) {
			clearTimeout(this.debounceTimer);
			this.debounceTimer = null;
		}
		this.persistConfig();
	}

	async syncNow(): Promise<boolean> {
		if (this.isSyncing) return false;
		const adapter = this.createAdapter();
		if (!adapter) return false;

		this.isSyncing = true;
		this.lastError = null;
		try {
			const res = await runSyncCycle(adapter, {
				passphrase: this.passphrase.trim() || null
			});
			this.lastSyncedAt = res.syncedAt;
			await this.refreshPendingOps();
			if ((res.pulledOps > 0 || res.appliedSnapshot) && this.onRemoteApplied) {
				await this.onRemoteApplied();
			}
			return true;
		} catch (err) {
			this.lastError = err instanceof Error ? err.message : String(err);
			return false;
		} finally {
			this.isSyncing = false;
		}
	}
}

export const syncStore = new SyncStore();

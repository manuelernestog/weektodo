import { commands, registerMutationListener } from '$lib/commands';
import { runSyncCycle, type SyncProgress } from '$lib/sync/engine';
import {
	authorizeGoogleDrive,
	DEFAULT_GOOGLE_CLIENT_ID,
	DEFAULT_GOOGLE_CLIENT_SECRET,
	GoogleDriveSyncAdapter
} from '$lib/sync/google-drive-adapter';
import { LocalFolderSyncAdapter } from '$lib/sync/local-folder-adapter';
import type { SyncAdapter } from '$lib/sync/types';
import { testWebDavConnection, WebDavSyncAdapter } from '$lib/sync/webdav-adapter';

export type SyncProviderId = 'local_folder' | 'webdav' | 'google_drive';

interface StoredSyncConfig {
	enabled: boolean;
	provider: SyncProviderId | null;
	folderPath: string;
	webdavUrl: string;
	webdavUsername: string;
	webdavPassword: string;
	gdriveClientId: string;
	gdriveClientSecret: string;
	gdriveAccessToken: string;
	gdriveRefreshToken: string;
	gdriveExpiresAt: number;
}

const CONFIG_KEY = 'weektodo_sync_config';
const PASSPHRASE_KEY = 'weektodo_sync_passphrase';
const META_LAST_SYNCED_AT = 'sync_last_synced_at';

function defaultConfig(): StoredSyncConfig {
	return {
		enabled: false,
		provider: null,
		folderPath: '',
		webdavUrl: '',
		webdavUsername: '',
		webdavPassword: '',
		gdriveClientId: DEFAULT_GOOGLE_CLIENT_ID,
		gdriveClientSecret: DEFAULT_GOOGLE_CLIENT_SECRET,
		gdriveAccessToken: '',
		gdriveRefreshToken: '',
		gdriveExpiresAt: 0
	};
}

function readStoredConfig(): StoredSyncConfig {
	const base = defaultConfig();
	if (typeof localStorage === 'undefined') return base;
	const raw = localStorage.getItem(CONFIG_KEY);
	if (!raw) return base;
	try {
		const parsed = JSON.parse(raw) as Partial<StoredSyncConfig>;
		const provider: SyncProviderId | null =
			parsed.provider === 'local_folder' ||
			parsed.provider === 'webdav' ||
			parsed.provider === 'google_drive'
				? parsed.provider
				: null;
		return {
			enabled: Boolean(parsed.enabled),
			provider,
			folderPath: typeof parsed.folderPath === 'string' ? parsed.folderPath : '',
			webdavUrl: typeof parsed.webdavUrl === 'string' ? parsed.webdavUrl : '',
			webdavUsername: typeof parsed.webdavUsername === 'string' ? parsed.webdavUsername : '',
			webdavPassword: typeof parsed.webdavPassword === 'string' ? parsed.webdavPassword : '',
			gdriveClientId:
				typeof parsed.gdriveClientId === 'string' && parsed.gdriveClientId
					? parsed.gdriveClientId
					: DEFAULT_GOOGLE_CLIENT_ID,
			gdriveClientSecret:
				typeof parsed.gdriveClientSecret === 'string' && parsed.gdriveClientSecret
					? parsed.gdriveClientSecret
					: DEFAULT_GOOGLE_CLIENT_SECRET,
			gdriveAccessToken:
				typeof parsed.gdriveAccessToken === 'string' ? parsed.gdriveAccessToken : '',
			gdriveRefreshToken:
				typeof parsed.gdriveRefreshToken === 'string' ? parsed.gdriveRefreshToken : '',
			gdriveExpiresAt: typeof parsed.gdriveExpiresAt === 'number' ? parsed.gdriveExpiresAt : 0
		};
	} catch {
		return base;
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

	webdavUrl = $state<string>(this.initialConfig.webdavUrl);
	webdavUsername = $state<string>(this.initialConfig.webdavUsername);
	webdavPassword = $state<string>(this.initialConfig.webdavPassword);

	gdriveClientId = $state<string>(this.initialConfig.gdriveClientId);
	gdriveClientSecret = $state<string>(this.initialConfig.gdriveClientSecret);
	gdriveAccessToken = $state<string>(this.initialConfig.gdriveAccessToken);
	gdriveRefreshToken = $state<string>(this.initialConfig.gdriveRefreshToken);
	gdriveExpiresAt = $state<number>(this.initialConfig.gdriveExpiresAt);

	passphrase = $state<string>(readStoredPassphrase());

	isSyncing = $state<boolean>(false);
	syncProgress = $state<SyncProgress | null>(null);
	lastSyncedAt = $state<number | null>(null);
	pendingOps = $state<number>(0);
	lastError = $state<string | null>(null);

	private debounceTimer: ReturnType<typeof setTimeout> | null = null;
	private onRemoteApplied: (() => Promise<void>) | null = null;
	private mutationListenerRegistered = false;
	private pendingResync = false;

	get isGoogleConnected(): boolean {
		return Boolean(this.gdriveRefreshToken || this.gdriveAccessToken);
	}

	private persistConfig() {
		if (typeof localStorage === 'undefined') return;
		const payload: StoredSyncConfig = {
			enabled: this.enabled,
			provider: this.provider,
			folderPath: this.folderPath,
			webdavUrl: this.webdavUrl,
			webdavUsername: this.webdavUsername,
			webdavPassword: this.webdavPassword,
			gdriveClientId: this.gdriveClientId,
			gdriveClientSecret: this.gdriveClientSecret,
			gdriveAccessToken: this.gdriveAccessToken,
			gdriveRefreshToken: this.gdriveRefreshToken,
			gdriveExpiresAt: this.gdriveExpiresAt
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
		if (this.provider === 'webdav' && this.webdavUrl.trim()) {
			return new WebDavSyncAdapter({
				baseUrl: this.webdavUrl.trim(),
				username: this.webdavUsername.trim(),
				password: this.webdavPassword
			});
		}
		if (this.provider === 'google_drive' && this.isGoogleConnected && this.gdriveClientId.trim()) {
			return new GoogleDriveSyncAdapter(
				{
					clientId: this.gdriveClientId.trim(),
					clientSecret: this.gdriveClientSecret.trim(),
					accessToken: this.gdriveAccessToken,
					refreshToken: this.gdriveRefreshToken,
					expiresAt: this.gdriveExpiresAt
				},
				(next) => {
					this.gdriveAccessToken = next.accessToken;
					this.gdriveRefreshToken = next.refreshToken;
					this.gdriveExpiresAt = next.expiresAt;
					this.persistConfig();
				}
			);
		}
		return null;
	}

	async init(onRemoteApplied: () => Promise<void>): Promise<void> {
		this.onRemoteApplied = onRemoteApplied;
		if (!this.mutationListenerRegistered) {
			this.mutationListenerRegistered = true;
			registerMutationListener(() => this.notifyLocalMutation());
		}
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
		} catch (err) {
			console.warn('Error al consultar operaciones pendientes de sincronización:', err);
		}
	}

	notifyLocalMutation() {
		void this.refreshPendingOps();
		if (!this.enabled) return;
		if (this.isSyncing) {
			this.pendingResync = true;
			return;
		}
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

	async testWebDav(baseUrl: string, username: string, password: string): Promise<void> {
		await testWebDavConnection({
			baseUrl: baseUrl.trim(),
			username: username.trim(),
			password
		});
	}

	async configureWebDav(
		baseUrl: string,
		username: string,
		password: string,
		passphrase: string
	): Promise<boolean> {
		const trimmedUrl = baseUrl.trim();
		if (!trimmedUrl) {
			this.lastError = 'Ingresa una URL de WebDAV válida.';
			return false;
		}
		this.provider = 'webdav';
		this.webdavUrl = trimmedUrl;
		this.webdavUsername = username.trim();
		this.webdavPassword = password;
		this.passphrase = passphrase;
		this.enabled = true;
		this.lastError = null;
		this.persistConfig();
		return this.syncNow();
	}

	async connectGoogleDrive(
		clientId: string,
		clientSecret: string,
		passphrase: string
	): Promise<boolean> {
		this.isSyncing = true;
		this.lastError = null;
		try {
			const tokens = await authorizeGoogleDrive(clientId, clientSecret);
			this.provider = 'google_drive';
			this.gdriveClientId = tokens.clientId;
			this.gdriveClientSecret = tokens.clientSecret;
			this.gdriveAccessToken = tokens.accessToken;
			this.gdriveRefreshToken = tokens.refreshToken;
			this.gdriveExpiresAt = tokens.expiresAt;
			this.passphrase = passphrase;
			this.enabled = true;
			this.persistConfig();
			this.isSyncing = false;
			return this.syncNow();
		} catch (err) {
			this.lastError = err instanceof Error ? err.message : String(err);
			this.isSyncing = false;
			return false;
		}
	}

	async configureGoogleDrivePassphrase(passphrase: string): Promise<boolean> {
		if (!this.isGoogleConnected) return false;
		this.provider = 'google_drive';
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
		this.syncProgress = { phase: 'starting' };
		this.lastError = null;
		try {
			const res = await runSyncCycle(adapter, {
				passphrase: this.passphrase.trim() || null,
				onProgress: (progress) => {
					this.syncProgress = progress;
				}
			});
			this.lastSyncedAt = res.syncedAt;
			await this.refreshPendingOps();
			if ((res.pulledOps > 0 || res.appliedSnapshot) && this.onRemoteApplied) {
				this.syncProgress = { phase: 'refreshing_ui' };
				await this.onRemoteApplied();
			}
			return true;
		} catch (err) {
			this.lastError = err instanceof Error ? err.message : String(err);
			return false;
		} finally {
			this.isSyncing = false;
			this.syncProgress = null;
			if (this.pendingResync && this.enabled) {
				this.pendingResync = false;
				this.notifyLocalMutation();
			}
		}
	}
}

export const syncStore = new SyncStore();

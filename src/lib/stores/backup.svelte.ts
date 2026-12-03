import { commands } from '$lib/commands';
import { isTauriRuntime } from '$lib/db';
import { todayDateKey } from '$lib/domain/dates';
import { i18n } from '$lib/i18n';
import { uiStore } from './ui.svelte';

export type BackupFrequency = 'off' | 'daily' | 'weekly' | 'monthly';

export interface BackupFileInfo {
	filename: string;
	path: string;
	sizeBytes: number;
	modifiedAt: number;
}

interface StoredBackupConfig {
	frequency: BackupFrequency;
	folderPath: string;
	keepCount: number;
	lastBackupAt: number | null;
	includeConfigOnExport: boolean;
}

const BACKUP_CONFIG_KEY = 'weektodo_backup_config';

const FREQUENCY_MS: Record<Exclude<BackupFrequency, 'off'>, number> = {
	daily: 24 * 60 * 60 * 1000,
	weekly: 7 * 24 * 60 * 60 * 1000,
	monthly: 30 * 24 * 60 * 60 * 1000
};

function defaultConfig(): StoredBackupConfig {
	return {
		frequency: 'daily',
		folderPath: '',
		keepCount: 7,
		lastBackupAt: null,
		includeConfigOnExport: true
	};
}

function readStoredConfig(): StoredBackupConfig {
	const base = defaultConfig();
	if (typeof localStorage === 'undefined') return base;
	const raw = localStorage.getItem(BACKUP_CONFIG_KEY);
	if (!raw) return base;
	try {
		const parsed = JSON.parse(raw) as Partial<StoredBackupConfig>;
		const frequency: BackupFrequency =
			parsed.frequency === 'off' ||
			parsed.frequency === 'daily' ||
			parsed.frequency === 'weekly' ||
			parsed.frequency === 'monthly'
				? parsed.frequency
				: base.frequency;
		const keepCount =
			typeof parsed.keepCount === 'number' && parsed.keepCount >= 1 && parsed.keepCount <= 100
				? Math.round(parsed.keepCount)
				: base.keepCount;
		return {
			frequency,
			folderPath: typeof parsed.folderPath === 'string' ? parsed.folderPath : '',
			keepCount,
			lastBackupAt: typeof parsed.lastBackupAt === 'number' ? parsed.lastBackupAt : null,
			includeConfigOnExport:
				typeof parsed.includeConfigOnExport === 'boolean'
					? parsed.includeConfigOnExport
					: base.includeConfigOnExport
		};
	} catch {
		return base;
	}
}

function joinPath(dir: string, filename: string): string {
	const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
	const trimmed = dir.replace(/[\\/]+$/, '');
	return `${trimmed}${sep}${filename}`;
}

function formatBackupTimestampFilename(): string {
	const now = new Date();
	const yyyy = now.getFullYear();
	const mm = String(now.getMonth() + 1).padStart(2, '0');
	const dd = String(now.getDate()).padStart(2, '0');
	const hh = String(now.getHours()).padStart(2, '0');
	const min = String(now.getMinutes()).padStart(2, '0');
	const ss = String(now.getSeconds()).padStart(2, '0');
	return `weektodo-backup-${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}.db`;
}

class BackupStore {
	private initial = readStoredConfig();

	frequency = $state<BackupFrequency>(this.initial.frequency);
	folderPath = $state<string>(this.initial.folderPath);
	keepCount = $state<number>(this.initial.keepCount);
	lastBackupAt = $state<number | null>(this.initial.lastBackupAt);
	includeConfigOnExport = $state<boolean>(this.initial.includeConfigOnExport);
	recentBackups = $state<BackupFileInfo[]>([]);
	isBusy = $state(false);
	private initialized = false;

	private persist() {
		if (typeof localStorage === 'undefined') return;
		const payload: StoredBackupConfig = {
			frequency: this.frequency,
			folderPath: this.folderPath,
			keepCount: this.keepCount,
			lastBackupAt: this.lastBackupAt,
			includeConfigOnExport: this.includeConfigOnExport
		};
		localStorage.setItem(BACKUP_CONFIG_KEY, JSON.stringify(payload));
	}

	async init(): Promise<void> {
		if (!isTauriRuntime() || this.initialized) return;
		this.initialized = true;
		try {
			const { invoke } = await import('@tauri-apps/api/core');
			if (!this.folderPath.trim()) {
				this.folderPath = await invoke<string>('backup_default_dir');
				this.persist();
			}
			await this.refreshRecentBackups();
			await this.maybeRunAutoBackup();
		} catch {
			// Ignore startup backup errors so app boot never fails
		}
	}

	setFrequency(freq: BackupFrequency) {
		this.frequency = freq;
		this.persist();
	}

	setKeepCount(count: number) {
		this.keepCount = Math.max(1, Math.min(100, Math.round(count)));
		this.persist();
	}

	setIncludeConfigOnExport(value: boolean) {
		this.includeConfigOnExport = value;
		this.persist();
	}

	async refreshRecentBackups(): Promise<void> {
		if (!isTauriRuntime() || !this.folderPath.trim()) {
			this.recentBackups = [];
			return;
		}
		try {
			const { invoke } = await import('@tauri-apps/api/core');
			this.recentBackups = await invoke<BackupFileInfo[]>('backup_list', {
				dir: this.folderPath
			});
		} catch {
			this.recentBackups = [];
		}
	}

	async pickBackupFolder(): Promise<boolean> {
		if (!isTauriRuntime()) return false;
		const { open } = await import('@tauri-apps/plugin-dialog');
		const selected = await open({
			directory: true,
			multiple: false,
			defaultPath: this.folderPath || undefined
		});
		if (typeof selected !== 'string' || !selected.trim()) return false;
		this.folderPath = selected;
		this.persist();
		await this.refreshRecentBackups();
		return true;
	}

	async resetDefaultFolder(): Promise<void> {
		if (!isTauriRuntime()) return;
		const { invoke } = await import('@tauri-apps/api/core');
		this.folderPath = await invoke<string>('backup_default_dir');
		this.persist();
		await this.refreshRecentBackups();
	}

	async openBackupFolder(): Promise<void> {
		if (!isTauriRuntime() || !this.folderPath.trim()) return;
		const { invoke } = await import('@tauri-apps/api/core');
		await invoke('backup_open_folder', { dir: this.folderPath });
	}

	private buildPreferencesJson(includeConfig: boolean): string | null {
		if (!includeConfig) return null;
		return JSON.stringify(uiStore.exportPreferences(i18n.locale));
	}

	async runBackupNow(includeConfig = true): Promise<string> {
		if (!isTauriRuntime()) {
			throw new Error('Las copias automáticas solo están disponibles en escritorio.');
		}
		this.isBusy = true;
		try {
			const { invoke } = await import('@tauri-apps/api/core');
			if (!this.folderPath.trim()) {
				this.folderPath = await invoke<string>('backup_default_dir');
			}
			await invoke('backup_ensure_dir', { dir: this.folderPath });
			const destPath = joinPath(this.folderPath, formatBackupTimestampFilename());
			await invoke('backup_remove_file_if_exists', { path: destPath });
			await commands.exportSqliteBackup(destPath, this.buildPreferencesJson(includeConfig));
			await invoke('backup_prune', { dir: this.folderPath, keepCount: this.keepCount });
			this.lastBackupAt = Date.now();
			this.persist();
			await this.refreshRecentBackups();
			return destPath;
		} finally {
			this.isBusy = false;
		}
	}

	async maybeRunAutoBackup(): Promise<boolean> {
		if (!isTauriRuntime() || this.frequency === 'off') return false;
		const intervalMs = FREQUENCY_MS[this.frequency];
		const now = Date.now();
		if (this.lastBackupAt && now - this.lastBackupAt < intervalMs) {
			return false;
		}
		await this.runBackupNow(true);
		return true;
	}

	async exportManualDb(includeConfig = this.includeConfigOnExport): Promise<boolean> {
		if (!isTauriRuntime()) return false;
		const { save } = await import('@tauri-apps/plugin-dialog');
		const selected = await save({
			defaultPath: `weektodo-backup-${todayDateKey()}.db`,
			filters: [{ name: 'WeekToDo Database', extensions: ['db'] }]
		});
		if (!selected) return false;

		this.isBusy = true;
		try {
			const { invoke } = await import('@tauri-apps/api/core');
			await invoke('backup_remove_file_if_exists', { path: selected });
			await commands.exportSqliteBackup(selected, this.buildPreferencesJson(includeConfig));
			return true;
		} finally {
			this.isBusy = false;
		}
	}

	async restoreFromDbPath(sourcePath: string): Promise<void> {
		if (!isTauriRuntime()) {
			throw new Error('La restauración de archivos .db solo está disponible en escritorio.');
		}
		this.isBusy = true;
		try {
			const { invoke } = await import('@tauri-apps/api/core');
			await commands.closeDatabase();
			await invoke('backup_restore_db', { sourcePath });

			// Re-open DB cleanly to apply any pending migrations and read embedded preferences
			const prefsRaw = await commands.getMeta('app_preferences_json');
			if (prefsRaw) {
				try {
					uiStore.importPreferences(prefsRaw, (nextLocale) => i18n.setLocale(nextLocale));
				} catch {
					// Ignore invalid embedded preferences and still restore database
				}
			}
			window.location.reload();
		} finally {
			this.isBusy = false;
		}
	}

	async pickAndReadImportFile(): Promise<
		| { kind: 'cancelled' }
		| { kind: 'db'; path: string }
		| { kind: 'legacy'; text: string }
	> {
		const { open } = await import('@tauri-apps/plugin-dialog');
		const selected = await open({
			multiple: false,
			filters: [{ name: 'WeekToDo Backup', extensions: ['db', 'wtdb'] }]
		});
		if (typeof selected !== 'string' || !selected.trim()) {
			return { kind: 'cancelled' };
		}
		if (selected.toLowerCase().endsWith('.db')) {
			return { kind: 'db', path: selected };
		}
		const { invoke } = await import('@tauri-apps/api/core');
		const text = await invoke<string>('backup_read_text_file', { path: selected });
		return { kind: 'legacy', text };
	}
}

export const backupStore = new BackupStore();

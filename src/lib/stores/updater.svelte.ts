import { isTauriRuntime } from '$lib/db';
import { t } from '$lib/i18n';
import { toastStore } from '$lib/stores/toast.svelte';
import { uiStore } from '$lib/stores/ui.svelte';

export type UpdaterStatus =
	| 'idle'
	| 'checking'
	| 'available'
	| 'up-to-date'
	| 'downloading'
	| 'ready'
	| 'error';

type PendingUpdate = Awaited<ReturnType<typeof import('@tauri-apps/plugin-updater').check>>;

function isMobileUserAgent(): boolean {
	if (typeof navigator === 'undefined') return false;
	return /android|iphone|ipad|ipod/i.test(navigator.userAgent);
}

class UpdaterStore {
	status = $state<UpdaterStatus>('idle');
	availableVersion = $state<string | null>(null);
	releaseNotes = $state<string | null>(null);
	progressPercent = $state<number | null>(null);
	errorMessage = $state<string | null>(null);

	private pendingUpdate: PendingUpdate = null;

	get isSupported(): boolean {
		return isTauriRuntime() && !isMobileUserAgent();
	}

	async checkForUpdates(options?: { silent?: boolean }): Promise<boolean> {
		if (!this.isSupported) return false;
		if (this.status === 'checking' || this.status === 'downloading' || this.status === 'ready') {
			return false;
		}

		const silent = options?.silent ?? false;
		this.status = 'checking';
		this.errorMessage = null;

		try {
			const { check } = await import('@tauri-apps/plugin-updater');
			const update = await check();

			if (update) {
				this.pendingUpdate = update;
				this.availableVersion = update.version;
				this.releaseNotes = update.body?.trim() || null;
				this.status = 'available';
				if (silent) {
					toastStore.show(t('updateAvailableToast').replace('{version}', update.version), {
						actionLabel: t('toastUpdateAction'),
						durationMs: 10_000,
						onAction: async () => {
							uiStore.openSettings('about');
							await this.downloadAndInstall();
						}
					});
				}
				return true;
			}

			this.pendingUpdate = null;
			this.availableVersion = null;
			this.releaseNotes = null;
			this.status = silent ? 'idle' : 'up-to-date';
			return false;
		} catch (error) {
			if (silent) {
				this.status = 'idle';
				return false;
			}
			this.status = 'error';
			this.errorMessage = error instanceof Error ? error.message : t('aboutUpdateError');
			return false;
		}
	}

	async downloadAndInstall(): Promise<void> {
		if (!this.pendingUpdate || this.status === 'downloading' || this.status === 'ready') return;

		this.status = 'downloading';
		this.progressPercent = 0;
		this.errorMessage = null;

		let contentLength = 0;
		let downloaded = 0;

		try {
			await this.pendingUpdate.downloadAndInstall((event) => {
				if (event.event === 'Started') {
					contentLength = event.data.contentLength ?? 0;
					downloaded = 0;
					this.progressPercent = contentLength > 0 ? 0 : null;
				} else if (event.event === 'Progress') {
					downloaded += event.data.chunkLength;
					if (contentLength > 0) {
						this.progressPercent = Math.min(100, Math.round((downloaded / contentLength) * 100));
					}
				} else if (event.event === 'Finished') {
					this.progressPercent = 100;
				}
			});

			this.status = 'ready';
			const { relaunch } = await import('@tauri-apps/plugin-process');
			await relaunch();
		} catch (error) {
			this.status = 'error';
			this.progressPercent = null;
			this.errorMessage = error instanceof Error ? error.message : t('aboutUpdateError');
		}
	}
}

export const updaterStore = new UpdaterStore();

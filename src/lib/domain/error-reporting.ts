import { isTauriRuntime } from '$lib/db';

export const ERROR_REPORTING_STORAGE_KEY = 'weektodo_error_reporting_enabled';

export function isErrorReportingEnabled(): boolean {
	if (typeof localStorage === 'undefined') return true;
	return localStorage.getItem(ERROR_REPORTING_STORAGE_KEY) !== 'false';
}

export async function syncBackendErrorReporting(enabled: boolean): Promise<void> {
	if (!isTauriRuntime()) return;
	try {
		const { invoke } = await import('@tauri-apps/api/core');
		await invoke('set_error_reporting_enabled', { enabled });
	} catch {
		// Ignore when running outside Tauri or before IPC is ready.
	}
}

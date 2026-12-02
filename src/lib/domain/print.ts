import { isTauriRuntime } from '$lib/db';

/**
 * Prepares native landscape orientation on macOS Tauri before opening the print dialog.
 */
export async function printCurrentView(): Promise<void> {
	if (isTauriRuntime()) {
		try {
			const { invoke } = await import('@tauri-apps/api/core');
			await invoke('prepare_print_landscape');
		} catch {
			// Best-effort native orientation hint; fall through to standard print dialog.
		}
	}
	window.print();
}

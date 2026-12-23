import { isTauriRuntime } from '$lib/db';

export type PrintOrientation = 'landscape' | 'portrait';
export type PrintPaperSize = 'a4' | 'letter';

/**
 * Prepares native page orientation on macOS Tauri before opening the print dialog.
 */
export async function printPreparedView(orientation: PrintOrientation): Promise<void> {
	if (isTauriRuntime()) {
		try {
			const { invoke } = await import('@tauri-apps/api/core');
			await invoke('prepare_print_page', { landscape: orientation === 'landscape' });
		} catch {
			// Best-effort native orientation hint; fall through to standard print dialog.
		}
	}
	window.print();
}

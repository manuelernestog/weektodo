import { isTauriRuntime } from '$lib/db';

export async function isAutostartEnabled(): Promise<boolean> {
	if (!isTauriRuntime()) return false;
	try {
		const { isEnabled } = await import('@tauri-apps/plugin-autostart');
		return await isEnabled();
	} catch {
		return false;
	}
}

export async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
	if (!isTauriRuntime()) return false;
	try {
		const { enable, disable, isEnabled } = await import('@tauri-apps/plugin-autostart');
		if (enabled) {
			await enable();
		} else {
			await disable();
		}
		return await isEnabled();
	} catch {
		return false;
	}
}

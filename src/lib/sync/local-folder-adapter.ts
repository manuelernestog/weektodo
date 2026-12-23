import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '$lib/db';
import type { SyncAdapter } from './types';

export class LocalFolderSyncAdapter implements SyncAdapter {
	readonly id = 'local_folder';

	constructor(private readonly rootPath: string) {}

	async list(prefix: string): Promise<string[]> {
		return invoke<string[]>('sync_fs_list', {
			root: this.rootPath,
			prefix
		});
	}

	async read(path: string): Promise<Uint8Array | null> {
		const bytes = await invoke<number[] | null>('sync_fs_read', {
			root: this.rootPath,
			path
		});
		if (!bytes) return null;
		return new Uint8Array(bytes);
	}

	async write(path: string, data: Uint8Array): Promise<void> {
		await invoke('sync_fs_write', {
			root: this.rootPath,
			path,
			data: Array.from(data)
		});
	}

	async delete(path: string): Promise<void> {
		await invoke('sync_fs_delete', {
			root: this.rootPath,
			path
		});
	}
}

export async function pickSyncFolder(): Promise<string | null> {
	if (!isTauriRuntime()) return null;
	const { open } = await import('@tauri-apps/plugin-dialog');
	const selected = await open({
		directory: true,
		multiple: false
	});
	return typeof selected === 'string' && selected.trim() ? selected : null;
}

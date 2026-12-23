import { invoke } from '@tauri-apps/api/core';
import type { SyncAdapter } from './types';

export interface WebDavConfig {
	baseUrl: string;
	username: string;
	password: string;
}

export async function testWebDavConnection(config: WebDavConfig): Promise<void> {
	await invoke('sync_webdav_test', {
		baseUrl: config.baseUrl,
		username: config.username,
		password: config.password
	});
}

export class WebDavSyncAdapter implements SyncAdapter {
	readonly id = 'webdav';

	constructor(private readonly config: WebDavConfig) {}

	async list(prefix: string): Promise<string[]> {
		return invoke<string[]>('sync_webdav_list', {
			baseUrl: this.config.baseUrl,
			username: this.config.username,
			password: this.config.password,
			prefix
		});
	}

	async read(path: string): Promise<Uint8Array | null> {
		const bytes = await invoke<number[] | null>('sync_webdav_read', {
			baseUrl: this.config.baseUrl,
			username: this.config.username,
			password: this.config.password,
			path
		});
		if (!bytes) return null;
		return new Uint8Array(bytes);
	}

	async write(path: string, data: Uint8Array): Promise<void> {
		await invoke('sync_webdav_write', {
			baseUrl: this.config.baseUrl,
			username: this.config.username,
			password: this.config.password,
			path,
			data: Array.from(data)
		});
	}

	async delete(path: string): Promise<void> {
		await invoke('sync_webdav_delete', {
			baseUrl: this.config.baseUrl,
			username: this.config.username,
			password: this.config.password,
			path
		});
	}
}

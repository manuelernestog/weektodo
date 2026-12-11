import type Database from '@tauri-apps/plugin-sql';
import type { SyncEntityType, SyncOpAction } from '$lib/domain/types';

export interface SqliteContext {
	requireDb(): Database;
	withWriteLock<T>(fn: () => Promise<T>): Promise<T>;
	appendOplog(
		entity: SyncEntityType,
		entityId: string,
		action: SyncOpAction,
		payload: unknown,
		ts: number
	): Promise<void>;
	nextSortOrder(
		table: 'spaces' | 'lists' | 'tasks',
		whereSql: string,
		params: unknown[]
	): Promise<number>;
	getDeviceId(): string;
}

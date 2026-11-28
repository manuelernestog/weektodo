import { isTauriRuntime } from '$lib/db';
import { parseDateKey } from './dates';
import type { Task } from './types';

export function computeReminderEpochMs(dateKey: string, minuteOfDay: number): number {
	const base = parseDateKey(dateKey);
	const clamped = Math.max(0, Math.min(1439, Math.floor(minuteOfDay)));
	base.setHours(Math.floor(clamped / 60), clamped % 60, 0, 0);
	return base.getTime();
}

export async function ensureNotificationPermission(): Promise<boolean> {
	if (isTauriRuntime()) {
		try {
			const api = await import('@tauri-apps/plugin-notification');
			let granted = await api.isPermissionGranted();
			if (!granted) {
				const perm = await api.requestPermission();
				granted = perm === 'granted';
			}
			return granted;
		} catch {
			return false;
		}
	}

	if (typeof window !== 'undefined' && 'Notification' in window) {
		if (Notification.permission === 'granted') return true;
		if (Notification.permission !== 'denied') {
			const perm = await Notification.requestPermission();
			return perm === 'granted';
		}
	}
	return false;
}

export async function sendTaskReminder(title: string, body?: string): Promise<boolean> {
	const granted = await ensureNotificationPermission();
	if (!granted) return false;

	if (isTauriRuntime()) {
		try {
			const api = await import('@tauri-apps/plugin-notification');
			api.sendNotification({ title, body, sound: 'default' });
			return true;
		} catch {
			return false;
		}
	}

	if (typeof window !== 'undefined' && 'Notification' in window) {
		new Notification(title, body ? { body } : undefined);
		return true;
	}
	return false;
}

/**
 * Dispara notificaciones locales para recordatorios vencidos dentro de la última hora.
 */
export async function checkDueReminders(
	tasks: Task[],
	notifiedKeys: Set<string>,
	nowMs = Date.now()
): Promise<void> {
	const windowStart = nowMs - 3_600_000;
	for (const task of tasks) {
		if (task.deletedAt !== null || task.completed || task.isSkipped) continue;
		if (task.reminderAt === null) continue;
		if (task.reminderAt > nowMs || task.reminderAt < windowStart) continue;

		const dedupeKey = `${task.id}:${task.reminderAt}`;
		if (notifiedKeys.has(dedupeKey)) continue;
		notifiedKeys.add(dedupeKey);

		await sendTaskReminder(task.title, task.scheduledDate ?? undefined);
	}
}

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

const scheduledMobileSignatures = new Map<number, string>();
let mobileSyncChain: Promise<void> = Promise.resolve();

export function isMobileTauriRuntime(): boolean {
	if (!isTauriRuntime()) return false;
	if (typeof navigator === 'undefined') return false;
	return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function hashTaskNotificationId(taskId: string): number {
	let hash = 2166136261;
	for (let i = 0; i < taskId.length; i += 1) {
		hash ^= taskId.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return (hash & 0x7fffffff) || 1;
}

export async function syncScheduledMobileNotifications(
	tasks: Task[],
	weekStart?: string,
	weekEnd?: string,
	nowMs = Date.now()
): Promise<void> {
	if (!isMobileTauriRuntime()) return;

	mobileSyncChain = mobileSyncChain
		.then(async () => {
			const granted = await ensureNotificationPermission();
			if (!granted) return;

			const api = await import('@tauri-apps/plugin-notification');
			const desired = new Map<number, { task: Task; signature: string }>();
			const inactiveIds = new Set<number>();

			for (const task of tasks) {
				const id = hashTaskNotificationId(task.id);
				const isActiveFuture =
					task.deletedAt === null &&
					!task.completed &&
					!task.isSkipped &&
					task.reminderAt !== null &&
					task.reminderAt > nowMs;

				if (isActiveFuture && task.reminderAt !== null) {
					const signature = `${task.reminderAt}|${task.title}|${task.scheduledDate ?? ''}`;
					desired.set(id, { task, signature });
				} else {
					inactiveIds.add(id);
				}
			}

			const pendingList = await api.pending();
			const pendingIds = new Set(pendingList.map((item) => item.id));
			const toCancel: number[] = [];

			for (const item of pendingList) {
				if (desired.has(item.id)) continue;
				const inCurrentWeek =
					weekStart !== undefined &&
					weekEnd !== undefined &&
					typeof item.body === 'string' &&
					item.body >= weekStart &&
					item.body <= weekEnd;
				if (inactiveIds.has(item.id) || inCurrentWeek) {
					toCancel.push(item.id);
					scheduledMobileSignatures.delete(item.id);
				}
			}

			for (const [id, { signature }] of desired) {
				if (pendingIds.has(id) && scheduledMobileSignatures.get(id) !== signature) {
					toCancel.push(id);
				}
			}

			if (toCancel.length > 0) {
				await api.cancel(toCancel);
			}

			const cancelledSet = new Set(toCancel);
			for (const [id, { task, signature }] of desired) {
				const alreadyScheduled =
					pendingIds.has(id) &&
					!cancelledSet.has(id) &&
					scheduledMobileSignatures.get(id) === signature;
				if (alreadyScheduled || task.reminderAt === null) {
					continue;
				}
				api.sendNotification({
					id,
					title: task.title,
					body: task.scheduledDate ?? undefined,
					sound: 'default',
					autoCancel: true,
					schedule: api.Schedule.at(new Date(task.reminderAt), false, true)
				});
				scheduledMobileSignatures.set(id, signature);
			}
		})
		.catch(() => {
			// Notification scheduling must never block planner state updates.
		});

	await mobileSyncChain;
}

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

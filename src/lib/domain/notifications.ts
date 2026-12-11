import type { ScheduleInterval } from '@tauri-apps/plugin-notification';
import { isTauriRuntime } from '$lib/db';
import { t } from '$lib/i18n';
import { parseDateKey, toDateKey } from './dates';
import type { Task } from './types';

export interface DailyReminderConfig {
	enabled: boolean;
	time: string;
	visibleDays: number[];
}

export interface DailyReminderScheduleSpec {
	id: number;
	interval: ScheduleInterval;
	title: string;
	body: string;
	signature: string;
}

const DAILY_REMINDER_BASE_ID = 2_000_000_000;
const DAILY_LEGACY_EVENING_BASE_ID = 2_000_000_100;
const DAILY_LAST_SENT_KEY = 'weektodo_daily_reminder_last_date';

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

function parseTimeString(value: string): { hour: number; minute: number } | null {
	const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
	if (!match) return null;
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
	return { hour, minute };
}

export function buildDailyReminderScheduleSpecs(
	config: DailyReminderConfig,
	translate: (key: 'dailyReminderBody') => string = t
): DailyReminderScheduleSpec[] {
	if (!config.enabled) return [];
	const parsed = parseTimeString(config.time);
	if (!parsed) return [];

	const normalizedDays = Array.from(
		new Set(config.visibleDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
	).sort((a, b) => a - b);
	if (normalizedDays.length === 0) return [];

	const title = 'WeekToDo';
	const body = translate('dailyReminderBody');

	if (normalizedDays.length === 7) {
		return [
			{
				id: DAILY_REMINDER_BASE_ID,
				interval: { hour: parsed.hour, minute: parsed.minute },
				title,
				body,
				signature: `all|${parsed.hour}:${parsed.minute}|${body}`
			}
		];
	}

	return normalizedDays.map((jsDay) => {
		const weekday = jsDay + 1;
		return {
			id: DAILY_REMINDER_BASE_ID + weekday,
			interval: { weekday, hour: parsed.hour, minute: parsed.minute },
			title,
			body,
			signature: `${weekday}|${parsed.hour}:${parsed.minute}|${body}`
		};
	});
}

function isDailyReminderId(id: number): boolean {
	return (
		(id >= DAILY_REMINDER_BASE_ID && id <= DAILY_REMINDER_BASE_ID + 10) ||
		(id >= DAILY_LEGACY_EVENING_BASE_ID && id <= DAILY_LEGACY_EVENING_BASE_ID + 10)
	);
}

export async function syncDailyMobileReminders(config: DailyReminderConfig): Promise<void> {
	if (!isMobileTauriRuntime()) return;

	mobileSyncChain = mobileSyncChain
		.then(async () => {
			const specs = buildDailyReminderScheduleSpecs(config);
			const desired = new Map(specs.map((item) => [item.id, item]));
			const api = await import('@tauri-apps/plugin-notification');
			const pendingList = await api.pending();

			if (desired.size === 0) {
				const toCancel = pendingList
					.filter((item) => isDailyReminderId(item.id))
					.map((item) => item.id);
				if (toCancel.length > 0) {
					await api.cancel(toCancel);
				}
				for (const id of toCancel) {
					scheduledMobileSignatures.delete(id);
				}
				return;
			}

			const granted = await ensureNotificationPermission();
			if (!granted) return;

			const pendingIds = new Set(pendingList.map((item) => item.id));
			const toCancel: number[] = [];

			for (const item of pendingList) {
				if (!isDailyReminderId(item.id)) continue;
				const next = desired.get(item.id);
				if (!next || scheduledMobileSignatures.get(item.id) !== next.signature) {
					toCancel.push(item.id);
					scheduledMobileSignatures.delete(item.id);
				}
			}

			if (toCancel.length > 0) {
				await api.cancel(toCancel);
			}

			const cancelledSet = new Set(toCancel);
			for (const [id, item] of desired) {
				const alreadyScheduled =
					pendingIds.has(id) &&
					!cancelledSet.has(id) &&
					scheduledMobileSignatures.get(id) === item.signature;
				if (alreadyScheduled) continue;

				api.sendNotification({
					id,
					title: item.title,
					body: item.body,
					sound: 'default',
					autoCancel: true,
					schedule: api.Schedule.interval(item.interval, true)
				});
				scheduledMobileSignatures.set(id, item.signature);
			}
		})
		.catch(() => {
			// Daily reminder scheduling must never block UI updates.
		});

	await mobileSyncChain;
}

function readSentDate(key: string): string | null {
	try {
		return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
	} catch {
		return null;
	}
}

function writeSentDate(key: string, dateKey: string): void {
	try {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(key, dateKey);
		}
	} catch {
		// Ignore storage write errors
	}
}

export async function checkDueDailyReminders(
	config: DailyReminderConfig,
	notifiedKeys: Set<string>,
	nowMs = Date.now()
): Promise<void> {
	if (!config.enabled) return;
	const parsed = parseTimeString(config.time);
	if (!parsed) return;

	const now = new Date(nowMs);
	if (!config.visibleDays.includes(now.getDay())) return;

	const todayKey = toDateKey(now);
	const targetMs = computeReminderEpochMs(todayKey, parsed.hour * 60 + parsed.minute);
	const windowStart = nowMs - 3_600_000;
	const dedupeKey = `daily:reminder:${todayKey}`;

	if (
		targetMs <= nowMs &&
		targetMs >= windowStart &&
		!notifiedKeys.has(dedupeKey) &&
		readSentDate(DAILY_LAST_SENT_KEY) !== todayKey
	) {
		notifiedKeys.add(dedupeKey);
		writeSentDate(DAILY_LAST_SENT_KEY, todayKey);
		await sendTaskReminder('WeekToDo', t('dailyReminderBody'));
	}
}

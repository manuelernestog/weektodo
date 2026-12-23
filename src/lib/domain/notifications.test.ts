import { describe, expect, it } from 'vitest';
import { t } from '$lib/i18n';
import { buildDailyReminderScheduleSpecs } from './notifications';

describe('daily reminder notification', () => {
	const translateEn = (key: Parameters<typeof t>[0]) => t(key, 'en');

	it('returns empty list when disabled or time is invalid', () => {
		expect(
			buildDailyReminderScheduleSpecs(
				{ enabled: false, time: '09:00', visibleDays: [0, 1, 2, 3, 4, 5, 6] },
				translateEn
			)
		).toEqual([]);

		expect(
			buildDailyReminderScheduleSpecs(
				{ enabled: true, time: '99:99', visibleDays: [0, 1, 2, 3, 4, 5, 6] },
				translateEn
			)
		).toEqual([]);
	});

	it('schedules a single daily interval when all 7 days are visible', () => {
		const specs = buildDailyReminderScheduleSpecs(
			{ enabled: true, time: '14:30', visibleDays: [0, 1, 2, 3, 4, 5, 6] },
			translateEn
		);

		expect(specs).toHaveLength(1);
		expect(specs[0].title).toBe('WeekToDo');
		expect(specs[0].body).toBe('Time to check your planner.');
		expect(specs[0].interval).toEqual({ hour: 14, minute: 30 });
	});

	it('schedules weekday-specific intervals matching visibleDays (1=Sun..7=Sat)', () => {
		const specs = buildDailyReminderScheduleSpecs(
			{ enabled: true, time: '09:00', visibleDays: [1, 3, 5] },
			translateEn
		);

		expect(specs).toHaveLength(3);
		expect(specs.map((s) => s.interval)).toEqual([
			{ weekday: 2, hour: 9, minute: 0 },
			{ weekday: 4, hour: 9, minute: 0 },
			{ weekday: 6, hour: 9, minute: 0 }
		]);
	});
});

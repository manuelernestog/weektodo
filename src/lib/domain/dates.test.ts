import { describe, expect, it } from 'vitest';
import { getMonthCalendarGrid, getWeekDays, getWeekdayHeaders, getWeekQueryBounds } from './dates';

describe('Saturday week start', () => {
	it('uses Saturday through Friday for the planner and task query', () => {
		const anchor = '2026-01-01';

		expect(getWeekDays(anchor, 6, 'en').map((day) => day.dayOfWeek)).toEqual([
			6, 0, 1, 2, 3, 4, 5
		]);
		expect(getWeekQueryBounds(anchor, 6)).toEqual({
			startDate: '2025-12-27',
			endDate: '2026-01-02'
		});
	});

	it('aligns the date picker grid with its Saturday-first headers', () => {
		expect(getWeekdayHeaders(6, 'en')).toEqual(['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
		expect(getMonthCalendarGrid(2026, 0, 6)[0]?.dateKey).toBe('2025-12-27');
	});
});

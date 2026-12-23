import { describe, expect, it } from 'vitest';
import {
	buildRRule,
	expandRecurrenceInRange,
	isVirtualTaskId,
	makeVirtualTaskId,
	parseRRule,
	parseVirtualTaskId
} from './recurrence';
import type { RecurrenceRule } from './types';

function makeRule(overrides: Partial<RecurrenceRule> = {}): RecurrenceRule {
	return {
		id: 'rule-1',
		kind: 'task',
		title: 'Habit',
		notes: null,
		rrule: 'FREQ=DAILY',
		startDate: '2026-01-01',
		endDate: null,
		startMinute: null,
		durationMinutes: null,
		color: null,
		reminderOffsetMinutes: null,
		linkedListId: null,
		linkedSpaceId: null,
		subtaskTemplates: [],
		updatedAt: 1000,
		deletedAt: null,
		...overrides
	};
}

describe('virtual task id helpers', () => {
	it('roundtrips valid virtual task ids', () => {
		const id = makeVirtualTaskId('01930000-0000-7000-8000-000000000001', '2026-12-08');
		expect(isVirtualTaskId(id)).toBe(true);
		expect(parseVirtualTaskId(id)).toEqual({
			ruleId: '01930000-0000-7000-8000-000000000001',
			occurrenceDate: '2026-12-08'
		});
	});

	it('rejects non-virtual and malformed virtual ids', () => {
		expect(isVirtualTaskId('task-123')).toBe(false);
		expect(parseVirtualTaskId('task-123')).toBeNull();
		expect(parseVirtualTaskId('virtual:only-rule')).toBeNull();
		expect(parseVirtualTaskId('virtual::2026-12-08')).toBeNull();
		expect(parseVirtualTaskId('virtual:rule-1:not-a-date')).toBeNull();
	});
});

describe('parseRRule and buildRRule', () => {
	it('parses and builds DAILY, WEEKLY, MONTHLY, and YEARLY rules', () => {
		expect(parseRRule('FREQ=DAILY;INTERVAL=3')).toEqual({
			freq: 'DAILY',
			interval: 3,
			byDay: []
		});
		expect(buildRRule({ freq: 'DAILY', interval: 3, byDay: [] })).toBe('FREQ=DAILY;INTERVAL=3');

		const parsedWeekly = parseRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,MO,WE,MO');
		expect(parsedWeekly).toEqual({
			freq: 'WEEKLY',
			interval: 2,
			byDay: [5, 1, 3, 1]
		});
		expect(buildRRule(parsedWeekly)).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR');

		expect(buildRRule(parseRRule('FREQ=MONTHLY'))).toBe('FREQ=MONTHLY');
		expect(buildRRule(parseRRule('FREQ=YEARLY;INTERVAL=2'))).toBe('FREQ=YEARLY;INTERVAL=2');
	});
});

describe('expandRecurrenceInRange', () => {
	it('expands DAILY with INTERVAL=2', () => {
		const rule = makeRule({ rrule: 'FREQ=DAILY;INTERVAL=2', startDate: '2026-12-01' });
		expect(expandRecurrenceInRange(rule, '2026-12-01', '2026-12-07')).toEqual([
			'2026-12-01',
			'2026-12-03',
			'2026-12-05',
			'2026-12-07'
		]);
	});

	it('expands WEEKLY with BYDAY=MO,WE,FR and INTERVAL=2', () => {
		// 2026-11-30 is Monday
		const rule = makeRule({
			rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR',
			startDate: '2026-11-30'
		});
		expect(expandRecurrenceInRange(rule, '2026-11-30', '2026-12-20')).toEqual([
			'2026-11-30',
			'2026-12-02',
			'2026-12-04',
			'2026-12-14',
			'2026-12-16',
			'2026-12-18'
		]);
	});

	it('clamps MONTHLY day to end of shorter months', () => {
		const rule = makeRule({ rrule: 'FREQ=MONTHLY', startDate: '2026-01-31' });
		expect(expandRecurrenceInRange(rule, '2026-01-01', '2026-04-30')).toEqual([
			'2026-01-31',
			'2026-02-28',
			'2026-03-31',
			'2026-04-30'
		]);
	});

	it('clamps YEARLY leap-day occurrences in non-leap years', () => {
		const rule = makeRule({ rrule: 'FREQ=YEARLY', startDate: '2024-02-29' });
		expect(expandRecurrenceInRange(rule, '2024-01-01', '2025-12-31')).toEqual([
			'2024-02-29',
			'2025-02-28'
		]);
	});

	it('respects endDate and returns empty for deleted rules', () => {
		const bounded = makeRule({
			rrule: 'FREQ=DAILY',
			startDate: '2026-12-01',
			endDate: '2026-12-03'
		});
		expect(expandRecurrenceInRange(bounded, '2026-12-01', '2026-12-10')).toEqual([
			'2026-12-01',
			'2026-12-02',
			'2026-12-03'
		]);

		const deleted = makeRule({ deletedAt: 12345 });
		expect(expandRecurrenceInRange(deleted, '2026-12-01', '2026-12-10')).toEqual([]);
	});
});

import { addDays, getWeekStartKey, parseDateKey, toDateKey } from './dates';
import type { RecurrenceRule } from './types';
import type { Locale } from '$lib/i18n';

export type RecurrenceFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type RecurrencePreset = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export interface ParsedRRule {
	freq: RecurrenceFreq;
	interval: number;
	byDay: number[]; // 0=Dom..6=Sáb
}

const CODE_TO_DAY: Record<string, number> = {
	SU: 0,
	MO: 1,
	TU: 2,
	WE: 3,
	TH: 4,
	FR: 5,
	SA: 6
};

const DAY_TO_CODE = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

export const VIRTUAL_PREFIX = 'virtual:';

export function makeVirtualTaskId(ruleId: string, occurrenceDate: string): string {
	return `${VIRTUAL_PREFIX}${ruleId}:${occurrenceDate}`;
}

export function isVirtualTaskId(id: string): boolean {
	return id.startsWith(VIRTUAL_PREFIX);
}

export function parseVirtualTaskId(
	id: string
): { ruleId: string; occurrenceDate: string } | null {
	if (!isVirtualTaskId(id)) return null;
	const rest = id.slice(VIRTUAL_PREFIX.length);
	const sep = rest.lastIndexOf(':');
	if (sep <= 0) return null;
	const ruleId = rest.slice(0, sep);
	const occurrenceDate = rest.slice(sep + 1);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(occurrenceDate)) return null;
	return { ruleId, occurrenceDate };
}

export function parseRRule(rrule: string): ParsedRRule {
	const parts = rrule.split(';');
	let freq: RecurrenceFreq = 'DAILY';
	let interval = 1;
	let byDay: number[] = [];

	for (const part of parts) {
		const [k, v] = part.split('=');
		if (!k || !v) continue;
		const key = k.trim().toUpperCase();
		const val = v.trim().toUpperCase();
		if (key === 'FREQ') {
			if (val === 'DAILY' || val === 'WEEKLY' || val === 'MONTHLY' || val === 'YEARLY') {
				freq = val;
			}
		} else if (key === 'INTERVAL') {
			const n = Number(val);
			if (Number.isInteger(n) && n > 0) interval = n;
		} else if (key === 'BYDAY') {
			byDay = val
				.split(',')
				.map((code) => CODE_TO_DAY[code.trim()])
				.filter((d): d is number => d !== undefined);
		}
	}

	return { freq, interval, byDay };
}

export function buildRRule(parsed: ParsedRRule): string {
	const tokens: string[] = [`FREQ=${parsed.freq}`];
	if (parsed.interval > 1) {
		tokens.push(`INTERVAL=${parsed.interval}`);
	}
	if (parsed.freq === 'WEEKLY' && parsed.byDay.length > 0) {
		const uniqueSorted = Array.from(new Set(parsed.byDay)).sort((a, b) => a - b);
		tokens.push(`BYDAY=${uniqueSorted.map((d) => DAY_TO_CODE[d]).join(',')}`);
	}
	return tokens.join(';');
}

function diffDays(fromKey: string, toKey: string): number {
	const a = parseDateKey(fromKey);
	const b = parseDateKey(toKey);
	return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function matchesRuleOnDate(rule: RecurrenceRule, parsed: ParsedRRule, dateKey: string): boolean {
	if (dateKey < rule.startDate) return false;
	if (rule.endDate && dateKey > rule.endDate) return false;

	const start = parseDateKey(rule.startDate);
	const target = parseDateKey(dateKey);

	if (parsed.freq === 'DAILY') {
		const days = diffDays(rule.startDate, dateKey);
		return days >= 0 && days % parsed.interval === 0;
	}

	if (parsed.freq === 'WEEKLY') {
		if (parsed.interval > 1) {
			const startWeekKey = getWeekStartKey(rule.startDate, 1);
			const targetWeekKey = getWeekStartKey(dateKey, 1);
			const weekIndex = Math.round(diffDays(startWeekKey, targetWeekKey) / 7);
			if (weekIndex < 0 || weekIndex % parsed.interval !== 0) {
				return false;
			}
		}
		const allowedDays = parsed.byDay.length > 0 ? parsed.byDay : [start.getDay()];
		return allowedDays.includes(target.getDay());
	}

	if (parsed.freq === 'MONTHLY') {
		const monthsDiff =
			(target.getFullYear() - start.getFullYear()) * 12 +
			(target.getMonth() - start.getMonth());
		if (monthsDiff < 0 || monthsDiff % parsed.interval !== 0) return false;
		const lastDayOfTargetMonth = new Date(
			target.getFullYear(),
			target.getMonth() + 1,
			0,
			12
		).getDate();
		const targetDay = Math.min(start.getDate(), lastDayOfTargetMonth);
		return target.getDate() === targetDay;
	}

	// YEARLY
	const yearsDiff = target.getFullYear() - start.getFullYear();
	if (yearsDiff < 0 || yearsDiff % parsed.interval !== 0) return false;
	if (target.getMonth() !== start.getMonth()) return false;
	const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0, 12).getDate();
	return target.getDate() === Math.min(start.getDate(), lastDay);
}

export function expandRecurrenceInRange(
	rule: RecurrenceRule,
	rangeStart: string,
	rangeEnd: string
): string[] {
	if (rule.deletedAt !== null) return [];
	if (rangeEnd < rule.startDate) return [];
	if (rule.endDate && rangeStart > rule.endDate) return [];

	const effectiveStart = rangeStart > rule.startDate ? rangeStart : rule.startDate;
	const effectiveEnd = rule.endDate && rule.endDate < rangeEnd ? rule.endDate : rangeEnd;
	if (effectiveStart > effectiveEnd) return [];

	const parsed = parseRRule(rule.rrule);
	const out: string[] = [];

	let cursor = effectiveStart;
	while (cursor <= effectiveEnd) {
		if (matchesRuleOnDate(rule, parsed, cursor)) {
			out.push(cursor);
		}
		cursor = addDays(cursor, 1);
	}

	// Normalizar formato por si hiciera falta
	void toDateKey;
	return out;
}

const WEEKDAY_TINY: Record<Locale, string[]> = {
	es: ['D', 'L', 'M', 'X', 'J', 'V', 'S'],
	en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
};

export function formatRecurrenceSummary(rrule: string, locale: Locale = 'es'): string {
	const parsed = parseRRule(rrule);
	const n = parsed.interval;
	if (parsed.freq === 'DAILY') {
		if (n > 1) {
			return locale === 'es' ? `Cada ${n} días` : `Every ${n} days`;
		}
		return locale === 'es' ? 'Cada día' : 'Daily';
	}
	if (parsed.freq === 'WEEKLY') {
		const sorted = [...parsed.byDay].sort((a, b) => a - b);
		const isWeekdays =
			sorted.length === 5 &&
			sorted[0] === 1 &&
			sorted[1] === 2 &&
			sorted[2] === 3 &&
			sorted[3] === 4 &&
			sorted[4] === 5;

		if (isWeekdays) {
			if (n > 1) {
				return locale === 'es' ? `Cada ${n} semanas (Lun–Vie)` : `Every ${n} weeks (Weekdays)`;
			}
			return locale === 'es' ? 'Lun–Vie' : 'Weekdays';
		}
		if (sorted.length > 0) {
			const labels = sorted.map((d) => WEEKDAY_TINY[locale][d]).join(', ');
			if (n > 1) {
				return locale === 'es' ? `Cada ${n} semanas (${labels})` : `Every ${n} weeks (${labels})`;
			}
			return locale === 'es' ? `Semanal (${labels})` : `Weekly (${labels})`;
		}
		if (n > 1) {
			return locale === 'es' ? `Cada ${n} semanas` : `Every ${n} weeks`;
		}
		return locale === 'es' ? 'Cada semana' : 'Weekly';
	}
	if (parsed.freq === 'MONTHLY') {
		if (n > 1) {
			return locale === 'es' ? `Cada ${n} meses` : `Every ${n} months`;
		}
		return locale === 'es' ? 'Cada mes' : 'Monthly';
	}
	if (n > 1) {
		return locale === 'es' ? `Cada ${n} años` : `Every ${n} years`;
	}
	return locale === 'es' ? 'Cada año' : 'Yearly';
}

import { addDays, getWeekStartKey, parseDateKey, toDateKey } from './dates';
import type { RecurrenceRule } from './types';
import type { Locale } from '$lib/i18n';

export type RecurrenceFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type RecurrencePreset = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export interface ParsedRRule {
	freq: RecurrenceFreq;
	interval: number;
	byDay: number[]; // 0=Sun..6=Sat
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

	return out;
}

export const WEEKDAY_TINY: Record<Locale, string[]> = {
	es: ['D', 'L', 'M', 'X', 'J', 'V', 'S'],
	en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
	de: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
	fr: ['D', 'L', 'M', 'M', 'J', 'V', 'S'],
	it: ['D', 'L', 'M', 'M', 'G', 'V', 'S'],
	pt: ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'],
	ja: ['日', '月', '火', '水', '木', '金', '土'],
	ko: ['일', '월', '화', '수', '목', '금', '토'],
	ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
	hi: ['र', 'सो', 'मं', 'बु', 'गु', 'शु', 'श'],
	tr: ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'],
	uk: ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
	zh: ['日', '一', '二', '三', '四', '五', '六']
};

interface RecurrenceCopy {
	daily: string;
	everyNDays: (n: number) => string;
	weekdays: string;
	everyNWeeksWeekdays: (n: number) => string;
	weekly: string;
	weeklyDays: (labels: string) => string;
	everyNWeeks: (n: number) => string;
	everyNWeeksDays: (n: number, labels: string) => string;
	monthly: string;
	everyNMonths: (n: number) => string;
	yearly: string;
	everyNYears: (n: number) => string;
}

const RECURRENCE_COPY: Record<Locale, RecurrenceCopy> = {
	es: {
		daily: 'Cada día',
		everyNDays: (n) => `Cada ${n} días`,
		weekdays: 'Lun–Vie',
		everyNWeeksWeekdays: (n) => `Cada ${n} semanas (Lun–Vie)`,
		weekly: 'Cada semana',
		weeklyDays: (labels) => `Semanal (${labels})`,
		everyNWeeks: (n) => `Cada ${n} semanas`,
		everyNWeeksDays: (n, labels) => `Cada ${n} semanas (${labels})`,
		monthly: 'Cada mes',
		everyNMonths: (n) => `Cada ${n} meses`,
		yearly: 'Cada año',
		everyNYears: (n) => `Cada ${n} años`
	},
	en: {
		daily: 'Daily',
		everyNDays: (n) => `Every ${n} days`,
		weekdays: 'Weekdays',
		everyNWeeksWeekdays: (n) => `Every ${n} weeks (Weekdays)`,
		weekly: 'Weekly',
		weeklyDays: (labels) => `Weekly (${labels})`,
		everyNWeeks: (n) => `Every ${n} weeks`,
		everyNWeeksDays: (n, labels) => `Every ${n} weeks (${labels})`,
		monthly: 'Monthly',
		everyNMonths: (n) => `Every ${n} months`,
		yearly: 'Yearly',
		everyNYears: (n) => `Every ${n} years`
	},
	de: {
		daily: 'Täglich',
		everyNDays: (n) => `Alle ${n} Tage`,
		weekdays: 'Werktags',
		everyNWeeksWeekdays: (n) => `Alle ${n} Wochen (Werktags)`,
		weekly: 'Wöchentlich',
		weeklyDays: (labels) => `Wöchentlich (${labels})`,
		everyNWeeks: (n) => `Alle ${n} Wochen`,
		everyNWeeksDays: (n, labels) => `Alle ${n} Wochen (${labels})`,
		monthly: 'Monatlich',
		everyNMonths: (n) => `Alle ${n} Monate`,
		yearly: 'Jährlich',
		everyNYears: (n) => `Alle ${n} Jahre`
	},
	fr: {
		daily: 'Tous les jours',
		everyNDays: (n) => `Tous les ${n} jours`,
		weekdays: 'Lun–Ven',
		everyNWeeksWeekdays: (n) => `Toutes les ${n} semaines (Lun–Ven)`,
		weekly: 'Toutes les semaines',
		weeklyDays: (labels) => `Hebdo (${labels})`,
		everyNWeeks: (n) => `Toutes les ${n} semaines`,
		everyNWeeksDays: (n, labels) => `Toutes les ${n} semaines (${labels})`,
		monthly: 'Tous les mois',
		everyNMonths: (n) => `Tous les ${n} mois`,
		yearly: 'Tous les ans',
		everyNYears: (n) => `Tous les ${n} ans`
	},
	it: {
		daily: 'Ogni giorno',
		everyNDays: (n) => `Ogni ${n} giorni`,
		weekdays: 'Lun–Ven',
		everyNWeeksWeekdays: (n) => `Ogni ${n} settimane (Lun–Ven)`,
		weekly: 'Ogni settimana',
		weeklyDays: (labels) => `Settimanale (${labels})`,
		everyNWeeks: (n) => `Ogni ${n} settimane`,
		everyNWeeksDays: (n, labels) => `Ogni ${n} settimane (${labels})`,
		monthly: 'Ogni mese',
		everyNMonths: (n) => `Ogni ${n} mesi`,
		yearly: 'Ogni anno',
		everyNYears: (n) => `Ogni ${n} anni`
	},
	pt: {
		daily: 'Diariamente',
		everyNDays: (n) => `A cada ${n} dias`,
		weekdays: 'Seg–Sex',
		everyNWeeksWeekdays: (n) => `A cada ${n} semanas (Seg–Sex)`,
		weekly: 'Semanalmente',
		weeklyDays: (labels) => `Semanal (${labels})`,
		everyNWeeks: (n) => `A cada ${n} semanas`,
		everyNWeeksDays: (n, labels) => `A cada ${n} semanas (${labels})`,
		monthly: 'Mensalmente',
		everyNMonths: (n) => `A cada ${n} meses`,
		yearly: 'Anualmente',
		everyNYears: (n) => `A cada ${n} anos`
	},
	ja: {
		daily: '毎日',
		everyNDays: (n) => `${n}日ごと`,
		weekdays: '平日',
		everyNWeeksWeekdays: (n) => `${n}週間ごと (平日)`,
		weekly: '毎週',
		weeklyDays: (labels) => `毎週 (${labels})`,
		everyNWeeks: (n) => `${n}週間ごと`,
		everyNWeeksDays: (n, labels) => `${n}週間ごと (${labels})`,
		monthly: '毎月',
		everyNMonths: (n) => `${n}か月ごと`,
		yearly: '毎年',
		everyNYears: (n) => `${n}年ごと`
	},
	ko: {
		daily: '매일',
		everyNDays: (n) => `${n}일마다`,
		weekdays: '평일',
		everyNWeeksWeekdays: (n) => `${n}주마다 (평일)`,
		weekly: '매주',
		weeklyDays: (labels) => `매주 (${labels})`,
		everyNWeeks: (n) => `${n}주마다`,
		everyNWeeksDays: (n, labels) => `${n}주마다 (${labels})`,
		monthly: '매월',
		everyNMonths: (n) => `${n}개월마다`,
		yearly: '매년',
		everyNYears: (n) => `${n}년마다`
	},
	ru: {
		daily: 'Ежедневно',
		everyNDays: (n) => `Каждые ${n} дн.`,
		weekdays: 'По будням',
		everyNWeeksWeekdays: (n) => `Каждые ${n} нед. (будни)`,
		weekly: 'Еженедельно',
		weeklyDays: (labels) => `Еженед. (${labels})`,
		everyNWeeks: (n) => `Каждые ${n} нед.`,
		everyNWeeksDays: (n, labels) => `Каждые ${n} нед. (${labels})`,
		monthly: 'Ежемесячно',
		everyNMonths: (n) => `Каждые ${n} мес.`,
		yearly: 'Ежегодно',
		everyNYears: (n) => `Каждые ${n} г.`
	},
	hi: {
		daily: 'दैनिक',
		everyNDays: (n) => `हर ${n} दिन`,
		weekdays: 'कार्यदिवस',
		everyNWeeksWeekdays: (n) => `हर ${n} सप्ताह (कार्यदिवस)`,
		weekly: 'साप्ताहिक',
		weeklyDays: (labels) => `साप्ताहिक (${labels})`,
		everyNWeeks: (n) => `हर ${n} सप्ताह`,
		everyNWeeksDays: (n, labels) => `हर ${n} सप्ताह (${labels})`,
		monthly: 'मासिक',
		everyNMonths: (n) => `हर ${n} महीने`,
		yearly: 'वार्षिक',
		everyNYears: (n) => `हर ${n} वर्ष`
	},
	tr: {
		daily: 'Günlük',
		everyNDays: (n) => `Her ${n} günde bir`,
		weekdays: 'Hafta içi',
		everyNWeeksWeekdays: (n) => `Her ${n} haftada bir (Hafta içi)`,
		weekly: 'Haftalık',
		weeklyDays: (labels) => `Haftalık (${labels})`,
		everyNWeeks: (n) => `Her ${n} haftada bir`,
		everyNWeeksDays: (n, labels) => `Her ${n} haftada bir (${labels})`,
		monthly: 'Aylık',
		everyNMonths: (n) => `Her ${n} ayda bir`,
		yearly: 'Yıllık',
		everyNYears: (n) => `Her ${n} yılda bir`
	},
	uk: {
		daily: 'Щодня',
		everyNDays: (n) => `Кожні ${n} дн.`,
		weekdays: 'У будні',
		everyNWeeksWeekdays: (n) => `Кожні ${n} тижн. (будні)`,
		weekly: 'Щотижня',
		weeklyDays: (labels) => `Щотижня (${labels})`,
		everyNWeeks: (n) => `Кожні ${n} тижн.`,
		everyNWeeksDays: (n, labels) => `Кожні ${n} тижн. (${labels})`,
		monthly: 'Щомісяця',
		everyNMonths: (n) => `Кожні ${n} міс.`,
		yearly: 'Щороку',
		everyNYears: (n) => `Кожні ${n} р.`
	},
	zh: {
		daily: '每天',
		everyNDays: (n) => `每 ${n} 天`,
		weekdays: '工作日',
		everyNWeeksWeekdays: (n) => `每 ${n} 周 (工作日)`,
		weekly: '每周',
		weeklyDays: (labels) => `每周 (${labels})`,
		everyNWeeks: (n) => `每 ${n} 周`,
		everyNWeeksDays: (n, labels) => `每 ${n} 周 (${labels})`,
		monthly: '每月',
		everyNMonths: (n) => `每 ${n} 个月`,
		yearly: '每年',
		everyNYears: (n) => `每 ${n} 年`
	}
};

export function formatRecurrenceSummary(rrule: string, locale: Locale = 'es'): string {
	const parsed = parseRRule(rrule);
	const n = parsed.interval;
	const copy = RECURRENCE_COPY[locale] ?? RECURRENCE_COPY.en;
	if (parsed.freq === 'DAILY') {
		return n > 1 ? copy.everyNDays(n) : copy.daily;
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
			return n > 1 ? copy.everyNWeeksWeekdays(n) : copy.weekdays;
		}
		if (sorted.length > 0) {
			const tiny = WEEKDAY_TINY[locale] ?? WEEKDAY_TINY.en;
			const labels = sorted.map((d) => tiny[d]).join(', ');
			return n > 1 ? copy.everyNWeeksDays(n, labels) : copy.weeklyDays(labels);
		}
		return n > 1 ? copy.everyNWeeks(n) : copy.weekly;
	}
	if (parsed.freq === 'MONTHLY') {
		return n > 1 ? copy.everyNMonths(n) : copy.monthly;
	}
	return n > 1 ? copy.everyNYears(n) : copy.yearly;
}

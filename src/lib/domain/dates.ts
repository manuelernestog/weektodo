import type { Locale } from '$lib/i18n';

export type TimeFormat = '24h' | '12h';

export interface WeekDayInfo {
	dateKey: string;
	dayOfWeek: number;
	weekdayLabel: string;
	dayNumber: number;
	monthShort: string;
	isToday: boolean;
}

const WEEKDAY_SHORT: Record<Locale, string[]> = {
	es: ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
	en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
};

const MONTH_SHORT: Record<Locale, string[]> = {
	es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
	en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
};

export function toDateKey(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, '0');
	const d = String(date.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): Date {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
	if (!match) {
		throw new Error(`Fecha inválida: "${dateKey}". Se esperaba YYYY-MM-DD.`);
	}
	const year = Number(match[1]);
	const month = Number(match[2]) - 1;
	const day = Number(match[3]);
	return new Date(year, month, day, 12, 0, 0, 0);
}

export function todayDateKey(): string {
	return toDateKey(new Date());
}

export function formatFriendlyDateLabel(dateKey: string, locale: Locale = 'es'): string {
	const d = parseDateKey(dateKey);
	const todayKey = todayDateKey();
	const today = parseDateKey(todayKey);
	const day = d.getDate();
	const month = MONTH_SHORT[locale][d.getMonth()];
	const sameYear = d.getFullYear() === today.getFullYear();

	if (dateKey === todayKey) {
		return locale === 'es' ? `Hoy, ${day} ${month}` : `Today, ${month} ${day}`;
	}

	const weekday = WEEKDAY_SHORT[locale][d.getDay()];
	const yearSuffix = sameYear ? '' : locale === 'es' ? ` ${d.getFullYear()}` : `, ${d.getFullYear()}`;
	return locale === 'es'
		? `${weekday} ${day} ${month}${yearSuffix}`
		: `${weekday}, ${month} ${day}${yearSuffix}`;
}

export function addDays(dateKey: string, deltaDays: number): string {
	const d = parseDateKey(dateKey);
	d.setDate(d.getDate() + deltaDays);
	return toDateKey(d);
}

export function getWeekStartKey(anchorDateKey: string, weekStartsOn: 0 | 1 = 1): string {
	const d = parseDateKey(anchorDateKey);
	const day = d.getDay();
	const diff = (day - weekStartsOn + 7) % 7;
	d.setDate(d.getDate() - diff);
	return toDateKey(d);
}

function buildWeekDayInfo(dateKey: string, todayKey: string, locale: Locale): WeekDayInfo {
	const d = parseDateKey(dateKey);
	const dow = d.getDay();
	return {
		dateKey,
		dayOfWeek: dow,
		weekdayLabel: WEEKDAY_SHORT[locale][dow],
		dayNumber: d.getDate(),
		monthShort: MONTH_SHORT[locale][d.getMonth()],
		isToday: dateKey === todayKey
	};
}

export function getWeekDays(
	anchorDateKey: string,
	weekStartsOn: 0 | 1 = 1,
	locale: Locale = 'es',
	visibleDays?: number[]
): WeekDayInfo[] {
	const startKey = getWeekStartKey(anchorDateKey, weekStartsOn);
	const todayKey = todayDateKey();
	const days: WeekDayInfo[] = [];

	for (let i = 0; i < 7; i++) {
		const dateKey = addDays(startKey, i);
		const info = buildWeekDayInfo(dateKey, todayKey, locale);
		if (visibleDays && visibleDays.length > 0 && !visibleDays.includes(info.dayOfWeek)) {
			continue;
		}
		days.push(info);
	}

	return days;
}

export function getDaysInRange(
	startDate: string,
	endDate: string,
	locale: Locale = 'es'
): WeekDayInfo[] {
	if (startDate > endDate) return [];
	const todayKey = todayDateKey();
	const days: WeekDayInfo[] = [];
	let cursor = startDate;
	while (cursor <= endDate) {
		days.push(buildWeekDayInfo(cursor, todayKey, locale));
		cursor = addDays(cursor, 1);
	}
	return days;
}

export function getWeekQueryBounds(anchorDateKey: string, weekStartsOn: 0 | 1 = 1): {
	startDate: string;
	endDate: string;
} {
	const startDate = getWeekStartKey(anchorDateKey, weekStartsOn);
	return { startDate, endDate: addDays(startDate, 6) };
}

export function formatWeekRange(days: WeekDayInfo[], locale: Locale = 'es'): string {
	if (days.length === 0) return '';
	const first = parseDateKey(days[0].dateKey);
	const last = parseDateKey(days[days.length - 1].dateKey);
	const months = MONTH_SHORT[locale];
	const sameMonth = first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear();
	const sameYear = first.getFullYear() === last.getFullYear();

	if (sameMonth) {
		return `${first.getDate()}–${last.getDate()} ${months[last.getMonth()]}, ${last.getFullYear()}`;
	}
	if (sameYear) {
		return `${first.getDate()} ${months[first.getMonth()]} – ${last.getDate()} ${months[last.getMonth()]}, ${last.getFullYear()}`;
	}
	return `${first.getDate()} ${months[first.getMonth()]} ${first.getFullYear()} – ${last.getDate()} ${months[last.getMonth()]} ${last.getFullYear()}`;
}

const MONTH_FULL: Record<Locale, string[]> = {
	es: [
		'Enero',
		'Febrero',
		'Marzo',
		'Abril',
		'Mayo',
		'Junio',
		'Julio',
		'Agosto',
		'Septiembre',
		'Octubre',
		'Noviembre',
		'Diciembre'
	],
	en: [
		'January',
		'February',
		'March',
		'April',
		'May',
		'June',
		'July',
		'August',
		'September',
		'October',
		'November',
		'December'
	]
};

export interface CalendarCell {
	dateKey: string;
	dayNumber: number;
	inCurrentMonth: boolean;
	isToday: boolean;
}

export function getWeekdayHeaders(weekStartsOn: 0 | 1 = 1, locale: Locale = 'es'): string[] {
	const labels = WEEKDAY_SHORT[locale];
	if (weekStartsOn === 0) return [...labels];
	return [...labels.slice(1), labels[0]];
}

export function formatMonthYear(year: number, monthIndex: number, locale: Locale = 'es'): string {
	return `${MONTH_FULL[locale][monthIndex]} ${year}`;
}

export function getMonthCalendarGrid(
	year: number,
	monthIndex: number,
	weekStartsOn: 0 | 1 = 1
): CalendarCell[] {
	const firstOfMonth = new Date(year, monthIndex, 1, 12, 0, 0, 0);
	const startKey = getWeekStartKey(toDateKey(firstOfMonth), weekStartsOn);
	const todayKey = todayDateKey();
	const cells: CalendarCell[] = [];

	for (let i = 0; i < 42; i++) {
		const dateKey = addDays(startKey, i);
		const d = parseDateKey(dateKey);
		cells.push({
			dateKey,
			dayNumber: d.getDate(),
			inCurrentMonth: d.getMonth() === monthIndex && d.getFullYear() === year,
			isToday: dateKey === todayKey
		});
	}
	return cells;
}

export function formatMinutes(minutes: number, timeFormat: TimeFormat = '24h'): string {
	const norm = ((minutes % 1440) + 1440) % 1440;
	const hours24 = Math.floor(norm / 60);
	const mm = String(norm % 60).padStart(2, '0');
	if (timeFormat === '24h') {
		return `${String(hours24).padStart(2, '0')}:${mm}`;
	}
	const suffix = hours24 >= 12 ? 'PM' : 'AM';
	const h12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
	return `${h12}:${mm} ${suffix}`;
}

export function formatMinutes24Input(minutes: number): string {
	return formatMinutes(minutes, '24h');
}

export function formatHourLabel(hour24: number, timeFormat: TimeFormat = '24h'): string {
	if (timeFormat === '24h') {
		return `${String(hour24).padStart(2, '0')}:00`;
	}
	const suffix = hour24 >= 12 ? 'PM' : 'AM';
	const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
	return `${h12} ${suffix}`;
}

export function formatDurationLabel(minutes: number): string {
	if (minutes < 60) return `${minutes}m`;
	const hours = Number((minutes / 60).toFixed(1));
	return `${hours}h`;
}

export function formatTimeRange(
	startMinute: number,
	durationMinutes?: number | null,
	timeFormat: TimeFormat = '24h'
): string {
	const start = formatMinutes(startMinute, timeFormat);
	if (!durationMinutes || durationMinutes <= 0) return start;
	const end = formatMinutes(startMinute + durationMinutes, timeFormat);
	return `${start} – ${end}`;
}

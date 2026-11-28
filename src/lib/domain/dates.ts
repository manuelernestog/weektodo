export interface WeekDayInfo {
	dateKey: string;
	weekdayLabel: string;
	dayNumber: number;
	monthShort: string;
	isToday: boolean;
}

const WEEKDAY_SHORT_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTH_SHORT_ES = [
	'ene',
	'feb',
	'mar',
	'abr',
	'may',
	'jun',
	'jul',
	'ago',
	'sep',
	'oct',
	'nov',
	'dic'
];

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

export function getWeekDays(anchorDateKey: string, weekStartsOn: 0 | 1 = 1): WeekDayInfo[] {
	const startKey = getWeekStartKey(anchorDateKey, weekStartsOn);
	const todayKey = todayDateKey();
	const days: WeekDayInfo[] = [];

	for (let i = 0; i < 7; i++) {
		const dateKey = addDays(startKey, i);
		const d = parseDateKey(dateKey);
		days.push({
			dateKey,
			weekdayLabel: WEEKDAY_SHORT_ES[d.getDay()],
			dayNumber: d.getDate(),
			monthShort: MONTH_SHORT_ES[d.getMonth()],
			isToday: dateKey === todayKey
		});
	}

	return days;
}

export function formatWeekRange(days: WeekDayInfo[]): string {
	if (days.length === 0) return '';
	const first = parseDateKey(days[0].dateKey);
	const last = parseDateKey(days[days.length - 1].dateKey);
	const sameMonth = first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear();
	const sameYear = first.getFullYear() === last.getFullYear();

	if (sameMonth) {
		return `${first.getDate()}–${last.getDate()} ${MONTH_SHORT_ES[last.getMonth()]}, ${last.getFullYear()}`;
	}
	if (sameYear) {
		return `${first.getDate()} ${MONTH_SHORT_ES[first.getMonth()]} – ${last.getDate()} ${MONTH_SHORT_ES[last.getMonth()]}, ${last.getFullYear()}`;
	}
	return `${first.getDate()} ${MONTH_SHORT_ES[first.getMonth()]} ${first.getFullYear()} – ${last.getDate()} ${MONTH_SHORT_ES[last.getMonth()]} ${last.getFullYear()}`;
}

export function formatMinutes(minutes: number): string {
	const norm = ((minutes % 1440) + 1440) % 1440;
	const hh = String(Math.floor(norm / 60)).padStart(2, '0');
	const mm = String(norm % 60).padStart(2, '0');
	return `${hh}:${mm}`;
}

export function formatTimeRange(startMinute: number, durationMinutes?: number | null): string {
	const start = formatMinutes(startMinute);
	if (!durationMinutes || durationMinutes <= 0) return start;
	const end = formatMinutes(startMinute + durationMinutes);
	return `${start}–${end}`;
}

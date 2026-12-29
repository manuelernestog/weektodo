import type { Locale } from '$lib/i18n';

export type WeekStartDay = 0 | 1 | 6;

export function getOrderedWeekdays(weekStartsOn: WeekStartDay): number[] {
	return Array.from({ length: 7 }, (_, offset) => (weekStartsOn + offset) % 7);
}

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
	en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
	de: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
	fr: ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'],
	it: ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'],
	pt: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
	ja: ['日', '月', '火', '水', '木', '金', '土'],
	ko: ['일', '월', '화', '수', '목', '금', '토'],
	ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
	hi: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'],
	tr: ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'],
	uk: ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
	zh: ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
};

const MONTH_SHORT: Record<Locale, string[]> = {
	es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
	en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
	de: ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
	fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
	it: ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'],
	pt: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
	ja: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
	ko: ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'],
	ru: ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'],
	hi: ['जन', 'फ़र', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुल', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'],
	tr: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'],
	uk: ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'],
	zh: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
};

const TODAY_WORD: Record<Locale, string> = {
	es: 'Hoy',
	en: 'Today',
	de: 'Heute',
	fr: "Aujourd'hui",
	it: 'Oggi',
	pt: 'Hoje',
	ja: '今日',
	ko: '오늘',
	ru: 'Сегодня',
	hi: 'आज',
	tr: 'Bugün',
	uk: 'Сьогодні',
	zh: '今天'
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
	const months = MONTH_SHORT[locale] ?? MONTH_SHORT.en;
	const month = months[d.getMonth()];
	const sameYear = d.getFullYear() === today.getFullYear();

	if (dateKey === todayKey) {
		return locale === 'en'
			? `Today, ${month} ${day}`
			: `${TODAY_WORD[locale] ?? TODAY_WORD.en}, ${day} ${month}`;
	}

	const weekday = (WEEKDAY_SHORT[locale] ?? WEEKDAY_SHORT.en)[d.getDay()];
	const yearSuffix = sameYear ? '' : locale === 'en' ? `, ${d.getFullYear()}` : ` ${d.getFullYear()}`;
	return locale === 'en'
		? `${weekday}, ${month} ${day}${yearSuffix}`
		: `${weekday} ${day} ${month}${yearSuffix}`;
}

export function addDays(dateKey: string, deltaDays: number): string {
	const d = parseDateKey(dateKey);
	d.setDate(d.getDate() + deltaDays);
	return toDateKey(d);
}

export function getWeekStartKey(anchorDateKey: string, weekStartsOn: WeekStartDay = 1): string {
	const d = parseDateKey(anchorDateKey);
	const day = d.getDay();
	const diff = (day - weekStartsOn + 7) % 7;
	d.setDate(d.getDate() - diff);
	return toDateKey(d);
}

function buildWeekDayInfo(dateKey: string, todayKey: string, locale: Locale): WeekDayInfo {
	const d = parseDateKey(dateKey);
	const dow = d.getDay();
	const weekdays = WEEKDAY_SHORT[locale] ?? WEEKDAY_SHORT.en;
	const months = MONTH_SHORT[locale] ?? MONTH_SHORT.en;
	return {
		dateKey,
		dayOfWeek: dow,
		weekdayLabel: weekdays[dow],
		dayNumber: d.getDate(),
		monthShort: months[d.getMonth()],
		isToday: dateKey === todayKey
	};
}

export function getWeekDays(
	anchorDateKey: string,
	weekStartsOn: WeekStartDay = 1,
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

export function getWeekQueryBounds(anchorDateKey: string, weekStartsOn: WeekStartDay = 1): {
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
	const months = MONTH_SHORT[locale] ?? MONTH_SHORT.en;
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
	],
	de: [
		'Januar',
		'Februar',
		'März',
		'April',
		'Mai',
		'Juni',
		'Juli',
		'August',
		'September',
		'Oktober',
		'November',
		'Dezember'
	],
	fr: [
		'Janvier',
		'Février',
		'Mars',
		'Avril',
		'Mai',
		'Juin',
		'Juillet',
		'Août',
		'Septembre',
		'Octobre',
		'Novembre',
		'Décembre'
	],
	it: [
		'Gennaio',
		'Febbraio',
		'Marzo',
		'Aprile',
		'Maggio',
		'Giugno',
		'Luglio',
		'Agosto',
		'Settembre',
		'Ottobre',
		'Novembre',
		'Dicembre'
	],
	pt: [
		'Janeiro',
		'Fevereiro',
		'Março',
		'Abril',
		'Maio',
		'Junho',
		'Julho',
		'Agosto',
		'Setembro',
		'Outubro',
		'Novembro',
		'Dezembro'
	],
	ja: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
	ko: ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'],
	ru: [
		'Январь',
		'Февраль',
		'Март',
		'Апрель',
		'Май',
		'Июнь',
		'Июль',
		'Август',
		'Сентябрь',
		'Октябрь',
		'Ноябрь',
		'Декабрь'
	],
	hi: [
		'जनवरी',
		'फ़रवरी',
		'मार्च',
		'अप्रैल',
		'मई',
		'जून',
		'जुलाई',
		'अगस्त',
		'सितंबर',
		'अक्टूबर',
		'नवंबर',
		'दिसंबर'
	],
	tr: [
		'Ocak',
		'Şubat',
		'Mart',
		'Nisan',
		'Mayıs',
		'Haziran',
		'Temmuz',
		'Ağustos',
		'Eylül',
		'Ekim',
		'Kasım',
		'Aralık'
	],
	uk: [
		'Січень',
		'Лютий',
		'Березень',
		'Квітень',
		'Травень',
		'Червень',
		'Липень',
		'Серпень',
		'Вересень',
		'Жовтень',
		'Листопад',
		'Грудень'
	],
	zh: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
};

export interface CalendarCell {
	dateKey: string;
	dayNumber: number;
	inCurrentMonth: boolean;
	isToday: boolean;
}

export function getWeekdayHeaders(weekStartsOn: WeekStartDay = 1, locale: Locale = 'es'): string[] {
	const labels = WEEKDAY_SHORT[locale] ?? WEEKDAY_SHORT.en;
	return getOrderedWeekdays(weekStartsOn).map((day) => labels[day]);
}

export function formatMonthYear(year: number, monthIndex: number, locale: Locale = 'es'): string {
	const months = MONTH_FULL[locale] ?? MONTH_FULL.en;
	return `${months[monthIndex]} ${year}`;
}

export function getMonthCalendarGrid(
	year: number,
	monthIndex: number,
	weekStartsOn: WeekStartDay = 1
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

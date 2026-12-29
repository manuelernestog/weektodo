import { isTauriRuntime } from '$lib/db';
import { isAccentColorId, type AccentColorId } from '$lib/domain/colors';
import type { TimeFormat, WeekStartDay } from '$lib/domain/dates';
import type { LayoutMode, WeekViewMode } from '$lib/domain/types';
import { isSupportedLocale, type Locale } from '$lib/i18n';

export type MobileTab = 'week' | 'lists';
export type BoardColumnsMode = 'match_days' | 'custom';
export type UiStyle = 'paper' | 'cards';
export type SettingsSectionId =
	| 'general'
	| 'appearance'
	| 'behavior'
	| 'shortcuts'
	| 'sync'
	| 'ai'
	| 'data'
	| 'plus'
	| 'about';

export interface AppPreferencesPayload {
	version: 1;
	kind: 'weektodo-preferences';
	exportedAt: number;
	locale: Locale;
	darkMode: boolean;
	accentColor?: AccentColorId;
	uiStyle?: UiStyle;
	compactTasks?: boolean;
	compactBlocks?: boolean;
	weekStartsOn: WeekStartDay;
	visibleDays: number[];
	weekViewMode: WeekViewMode;
	boardColumnsMode?: BoardColumnsMode;
	boardColumnsCount?: number;
	blockStartHour: number;
	blockEndHour: number;
	timeFormat: TimeFormat;
	autoRollover: boolean;
	moveCompletedToBottom?: boolean;
	hideCompleted?: boolean;
	dragToSubtask?: boolean;
	startupSummaryNotification?: boolean;
	dailyReminderEnabled?: boolean;
	dailyReminderTime?: string;
	errorReportingEnabled?: boolean;
	autoCheckUpdates?: boolean;
	splitRatio: number;
	zoomLevel?: number;
}

export const ZOOM_MIN = 70;
export const ZOOM_MAX = 150;
export const ZOOM_STEP = 5;

export const NEW_SPACE_OPTION = '__new_space__';
export const DEFAULT_SPACE_VALUE = '__principal__';

export const UI_STORAGE_KEYS = {
	autoRollover: 'weektodo_auto_rollover',
	moveCompletedToBottom: 'weektodo_move_completed_to_bottom',
	hideCompleted: 'weektodo_hide_completed',
	dragToSubtask: 'weektodo_drag_to_subtask',
	darkMode: 'weektodo_dark_mode',
	accentColor: 'weektodo_accent_color',
	uiStyle: 'weektodo_ui_style',
	compactTasks: 'weektodo_compact_tasks',
	compactBlocks: 'weektodo_compact_blocks',
	weekStartsOn: 'weektodo_week_starts_on',
	hideWeekends: 'weektodo_hide_weekends',
	visibleDays: 'weektodo_visible_days',
	weekViewMode: 'weektodo_week_view_mode',
	mobileListScope: 'weektodo_mobile_list_scope',
	layoutMode: 'weektodo_layout_mode',
	boardColumnsMode: 'weektodo_board_columns_mode',
	boardColumnsCount: 'weektodo_board_columns_count',
	blockStartHour: 'weektodo_block_start_hour',
	blockEndHour: 'weektodo_block_end_hour',
	timeFormat: 'weektodo_time_format',
	splitRatio: 'weektodo_split_ratio',
	zoomLevel: 'weektodo_zoom_level',
	startupSummaryNotification: 'weektodo_startup_summary_notif',
	dailyReminderEnabled: 'weektodo_daily_reminder_enabled',
	dailyReminderTime: 'weektodo_daily_reminder_time',
	errorReportingEnabled: 'weektodo_error_reporting_enabled',
	autoCheckUpdates: 'weektodo_auto_check_updates',
	taskDetailExpanded: 'weektodo_task_detail_expanded',
	onboardingCompleted: 'weektodo_onboarding_completed'
} as const;

export function readStorage(key: string): string | null {
	if (typeof localStorage === 'undefined') return null;
	return localStorage.getItem(key);
}

export function writeStorage(key: string, value: string): void {
	if (typeof localStorage !== 'undefined') {
		localStorage.setItem(key, value);
	}
}

export function loadBoolean(key: string, fallback: boolean): boolean {
	const val = readStorage(key);
	if (val === 'true') return true;
	if (val === 'false') return false;
	return fallback;
}

export function loadWeekStartsOn(): WeekStartDay {
	const stored = readStorage(UI_STORAGE_KEYS.weekStartsOn);
	if (stored === '6') return 6;
	return stored === '0' ? 0 : 1;
}

export function loadTimeFormat(): TimeFormat {
	return readStorage(UI_STORAGE_KEYS.timeFormat) === '12h' ? '12h' : '24h';
}

export function loadAccentColor(): AccentColorId {
	const val = readStorage(UI_STORAGE_KEYS.accentColor);
	return isAccentColorId(val) ? val : 'neutral';
}

export function applyAccentColorAttribute(color: AccentColorId): void {
	if (typeof document === 'undefined') return;
	if (color === 'neutral') {
		document.documentElement.removeAttribute('data-accent');
	} else {
		document.documentElement.setAttribute('data-accent', color);
	}
}

export function loadWeekViewMode(): WeekViewMode {
	return readStorage(UI_STORAGE_KEYS.weekViewMode) === 'blocks' ? 'blocks' : 'list';
}

export function loadMobileListScope(): 'week' | 'day' {
	return readStorage(UI_STORAGE_KEYS.mobileListScope) === 'week' ? 'week' : 'day';
}

export function loadLayoutMode(): LayoutMode {
	const val = readStorage(UI_STORAGE_KEYS.layoutMode);
	if (val === 'week' || val === 'lists') return val;
	return 'split';
}

export function loadUiStyle(): UiStyle {
	return readStorage(UI_STORAGE_KEYS.uiStyle) === 'cards' ? 'cards' : 'paper';
}

export function loadBoardColumnsMode(): BoardColumnsMode {
	return readStorage(UI_STORAGE_KEYS.boardColumnsMode) === 'custom' ? 'custom' : 'match_days';
}

export function loadBoardColumnsCount(): number {
	const raw = readStorage(UI_STORAGE_KEYS.boardColumnsCount);
	if (raw === null) return 7;
	const num = Number(raw);
	if (!Number.isInteger(num) || num < 2 || num > 10) return 7;
	return num;
}

export function loadVisibleDays(): number[] {
	const raw = readStorage(UI_STORAGE_KEYS.visibleDays);
	if (raw) {
		try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) {
				const valid = Array.from(
					new Set(parsed.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))
				);
				if (valid.length > 0) return valid;
			}
		} catch {
			// Ignore corrupt visibleDays JSON and fall back to defaults
		}
	}
	if (readStorage(UI_STORAGE_KEYS.hideWeekends) === 'true') {
		return [1, 2, 3, 4, 5];
	}
	return [0, 1, 2, 3, 4, 5, 6];
}

export function isValidTimeString(value: unknown): value is string {
	if (typeof value !== 'string') return false;
	const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
	if (!match) return false;
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

export function loadDailyReminderTime(): string {
	const raw = readStorage(UI_STORAGE_KEYS.dailyReminderTime);
	return isValidTimeString(raw) ? raw.trim() : '09:00';
}

export function loadHour(key: string, fallback: number, min: number, max: number): number {
	const raw = readStorage(key);
	if (raw === null) return fallback;
	const num = Number(raw);
	if (!Number.isInteger(num) || num < min || num > max) return fallback;
	return num;
}

export function loadSplitRatio(): number {
	const raw = readStorage(UI_STORAGE_KEYS.splitRatio);
	if (!raw) return 0.55;
	const num = Number(raw);
	if (Number.isNaN(num)) return 0.55;
	return Math.min(0.75, Math.max(0.25, num));
}

export function clampZoomLevel(level: number): number {
	const rounded = Math.round(level / ZOOM_STEP) * ZOOM_STEP;
	return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, rounded));
}

export function syncAndroidSystemBars(isDark: boolean): void {
	if (typeof window === 'undefined') return;
	const bridge = (window as Window & { WeekToDoAndroid?: { setTheme?: (dark: boolean) => void } })
		.WeekToDoAndroid;
	bridge?.setTheme?.(isDark);
}

export function loadZoomLevel(): number {
	const raw = readStorage(UI_STORAGE_KEYS.zoomLevel);
	if (!raw) return 100;
	const num = Number(raw);
	if (!Number.isFinite(num)) return 100;
	return clampZoomLevel(num);
}

export function applyZoomLevel(level: number): void {
	if (typeof document === 'undefined') return;
	if (isTauriRuntime()) {
		void import('@tauri-apps/api/webview')
			.then(({ getCurrentWebview }) => getCurrentWebview().setZoom(level / 100))
			.catch(() => {
				document.documentElement.style.zoom = level === 100 ? '' : `${level}%`;
			});
		void import('@tauri-apps/api/core')
			.then(({ invoke }) => invoke('set_traffic_light_zoom', { zoomLevel: level }))
			.catch(() => {});
		return;
	}
	document.documentElement.style.zoom = level === 100 ? '' : `${level}%`;
}

export interface PreferencesImportTarget {
	setDarkMode(enabled: boolean): void;
	setAccentColor(color: AccentColorId): void;
	setUiStyle(style: UiStyle): void;
	setCompactTasks(enabled: boolean): void;
	setCompactBlocks(enabled: boolean): void;
	setWeekStartsOn(day: WeekStartDay): void;
	setVisibleDays(days: number[]): void;
	setWeekViewMode(mode: WeekViewMode): void;
	setBoardColumnsMode(mode: BoardColumnsMode): void;
	setBoardColumnsCount(count: number): void;
	setBlockStartHour(hour: number): void;
	setBlockEndHour(hour: number): void;
	setTimeFormat(format: TimeFormat): void;
	setAutoRollover(enabled: boolean): void;
	setMoveCompletedToBottom(enabled: boolean): void;
	setHideCompleted(enabled: boolean): void;
	setDragToSubtask(enabled: boolean): void;
	setDailyReminderEnabled(enabled: boolean): void;
	setDailyReminderTime(time: string): void;
	setErrorReportingEnabled(enabled: boolean): void;
	setAutoCheckUpdates(enabled: boolean): void;
	setSplitRatio(ratio: number): void;
	setZoomLevel(level: number): void;
}

export function applyImportedPreferences(
	rawText: string,
	target: PreferencesImportTarget,
	setLocale: (locale: Locale) => void
): void {
	const parsed = JSON.parse(rawText) as Partial<AppPreferencesPayload>;
	if (
		!parsed ||
		typeof parsed !== 'object' ||
		parsed.kind !== 'weektodo-preferences' ||
		parsed.version !== 1
	) {
		throw new Error('Archivo de configuración inválido.');
	}
	if (isSupportedLocale(parsed.locale)) {
		setLocale(parsed.locale);
	}
	if (typeof parsed.darkMode === 'boolean') target.setDarkMode(parsed.darkMode);
	if (isAccentColorId(parsed.accentColor)) target.setAccentColor(parsed.accentColor);
	if (parsed.uiStyle === 'paper' || parsed.uiStyle === 'cards') target.setUiStyle(parsed.uiStyle);
	if (typeof parsed.compactTasks === 'boolean') target.setCompactTasks(parsed.compactTasks);
	if (typeof parsed.compactBlocks === 'boolean') target.setCompactBlocks(parsed.compactBlocks);
	if (parsed.weekStartsOn === 0 || parsed.weekStartsOn === 1 || parsed.weekStartsOn === 6) {
		target.setWeekStartsOn(parsed.weekStartsOn);
	}
	if (Array.isArray(parsed.visibleDays)) {
		const valid = Array.from(
			new Set(parsed.visibleDays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))
		);
		if (valid.length > 0) target.setVisibleDays(valid);
	}
	if (parsed.weekViewMode === 'list' || parsed.weekViewMode === 'blocks') {
		target.setWeekViewMode(parsed.weekViewMode);
	}
	if (parsed.boardColumnsMode === 'match_days' || parsed.boardColumnsMode === 'custom') {
		target.setBoardColumnsMode(parsed.boardColumnsMode);
	}
	if (typeof parsed.boardColumnsCount === 'number' && Number.isFinite(parsed.boardColumnsCount)) {
		target.setBoardColumnsCount(parsed.boardColumnsCount);
	}
	if (typeof parsed.blockStartHour === 'number') target.setBlockStartHour(parsed.blockStartHour);
	if (typeof parsed.blockEndHour === 'number') target.setBlockEndHour(parsed.blockEndHour);
	if (parsed.timeFormat === '24h' || parsed.timeFormat === '12h') {
		target.setTimeFormat(parsed.timeFormat);
	}
	if (typeof parsed.autoRollover === 'boolean') target.setAutoRollover(parsed.autoRollover);
	if (typeof parsed.moveCompletedToBottom === 'boolean') {
		target.setMoveCompletedToBottom(parsed.moveCompletedToBottom);
	}
	if (typeof parsed.hideCompleted === 'boolean') target.setHideCompleted(parsed.hideCompleted);
	if (typeof parsed.dragToSubtask === 'boolean') target.setDragToSubtask(parsed.dragToSubtask);
	if (typeof parsed.dailyReminderEnabled === 'boolean') {
		target.setDailyReminderEnabled(parsed.dailyReminderEnabled);
	}
	if (isValidTimeString(parsed.dailyReminderTime)) {
		target.setDailyReminderTime(parsed.dailyReminderTime);
	}
	if (typeof parsed.errorReportingEnabled === 'boolean') {
		target.setErrorReportingEnabled(parsed.errorReportingEnabled);
	}
	if (typeof parsed.autoCheckUpdates === 'boolean') {
		target.setAutoCheckUpdates(parsed.autoCheckUpdates);
	}
	if (typeof parsed.splitRatio === 'number' && Number.isFinite(parsed.splitRatio)) {
		target.setSplitRatio(parsed.splitRatio);
	}
	if (typeof parsed.zoomLevel === 'number' && Number.isFinite(parsed.zoomLevel)) {
		target.setZoomLevel(parsed.zoomLevel);
	}
}

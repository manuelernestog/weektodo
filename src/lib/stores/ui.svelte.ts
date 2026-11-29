import type { TimeFormat } from '$lib/domain/dates';
import type { LayoutMode, WeekViewMode } from '$lib/domain/types';

export type MobileTab = 'week' | 'lists';

export const NEW_SPACE_OPTION = '__new_space__';
export const DEFAULT_SPACE_VALUE = '__principal__';

const KEYS = {
	autoRollover: 'weektodo_auto_rollover',
	darkMode: 'weektodo_dark_mode',
	weekStartsOn: 'weektodo_week_starts_on',
	hideWeekends: 'weektodo_hide_weekends',
	timeFormat: 'weektodo_time_format',
	splitRatio: 'weektodo_split_ratio',
	startupSummaryNotification: 'weektodo_startup_summary_notif'
} as const;

function readStorage(key: string): string | null {
	if (typeof localStorage === 'undefined') return null;
	return localStorage.getItem(key);
}

function writeStorage(key: string, value: string): void {
	if (typeof localStorage !== 'undefined') {
		localStorage.setItem(key, value);
	}
}

function loadBoolean(key: string, fallback: boolean): boolean {
	const val = readStorage(key);
	if (val === 'true') return true;
	if (val === 'false') return false;
	return fallback;
}

function loadWeekStartsOn(): 0 | 1 {
	return readStorage(KEYS.weekStartsOn) === '0' ? 0 : 1;
}

function loadTimeFormat(): TimeFormat {
	return readStorage(KEYS.timeFormat) === '12h' ? '12h' : '24h';
}

function loadSplitRatio(): number {
	const raw = readStorage(KEYS.splitRatio);
	if (!raw) return 0.55;
	const num = Number(raw);
	if (Number.isNaN(num)) return 0.55;
	return Math.min(0.75, Math.max(0.25, num));
}

class UiStore {
	weekViewMode = $state<WeekViewMode>('list');
	layoutMode = $state<LayoutMode>('split');
	mobileTab = $state<MobileTab>('week');
	activeSpaceId = $state<string | null>(null);
	darkMode = $state<boolean>(loadBoolean(KEYS.darkMode, false));
	selectedTaskId = $state<string | null>(null);
	focusTaskId = $state<string | null>(null);
	pendingRecurringDeleteTaskId = $state<string | null>(null);
	draggingTaskId = $state<string | null>(null);
	autoRollover = $state<boolean>(loadBoolean(KEYS.autoRollover, false));
	startupSummaryNotification = $state<boolean>(
		loadBoolean(KEYS.startupSummaryNotification, true)
	);
	weekStartsOn = $state<0 | 1>(loadWeekStartsOn());
	hideWeekends = $state<boolean>(loadBoolean(KEYS.hideWeekends, false));
	timeFormat = $state<TimeFormat>(loadTimeFormat());
	splitRatio = $state<number>(loadSplitRatio());
	settingsOpen = $state<boolean>(false);
	searchOpen = $state<boolean>(false);

	constructor() {
		if (typeof document !== 'undefined' && this.darkMode) {
			document.documentElement.classList.add('dark');
		}
	}

	setWeekViewMode(mode: WeekViewMode) {
		this.weekViewMode = mode;
	}

	setLayoutMode(mode: LayoutMode) {
		this.layoutMode = mode;
	}

	setMobileTab(tab: MobileTab) {
		this.mobileTab = tab;
	}

	setActiveSpace(spaceId: string | null) {
		this.activeSpaceId = spaceId;
	}

	openTaskDetail(taskId: string) {
		this.selectedTaskId = taskId;
	}

	closeTaskDetail() {
		this.selectedTaskId = null;
	}

	openFocusDrawer(taskId: string) {
		this.focusTaskId = taskId;
	}

	closeFocusDrawer() {
		this.focusTaskId = null;
	}

	requestRecurringDelete(taskId: string) {
		this.pendingRecurringDeleteTaskId = taskId;
	}

	clearRecurringDelete() {
		this.pendingRecurringDeleteTaskId = null;
	}

	setDraggingTask(taskId: string | null) {
		this.draggingTaskId = taskId;
	}

	openSettings() {
		this.settingsOpen = true;
	}

	closeSettings() {
		this.settingsOpen = false;
	}

	openSearch() {
		this.searchOpen = true;
	}

	closeSearch() {
		this.searchOpen = false;
	}

	toggleSearch() {
		this.searchOpen = !this.searchOpen;
	}

	setDarkMode(enabled: boolean) {
		this.darkMode = enabled;
		writeStorage(KEYS.darkMode, String(enabled));
		if (typeof document !== 'undefined') {
			document.documentElement.classList.toggle('dark', enabled);
		}
	}

	toggleDarkMode() {
		this.setDarkMode(!this.darkMode);
	}

	setAutoRollover(enabled: boolean) {
		this.autoRollover = enabled;
		writeStorage(KEYS.autoRollover, String(enabled));
	}

	toggleAutoRollover() {
		this.setAutoRollover(!this.autoRollover);
	}

	setStartupSummaryNotification(enabled: boolean) {
		this.startupSummaryNotification = enabled;
		writeStorage(KEYS.startupSummaryNotification, String(enabled));
	}

	setWeekStartsOn(day: 0 | 1) {
		this.weekStartsOn = day;
		writeStorage(KEYS.weekStartsOn, String(day));
	}

	setHideWeekends(hidden: boolean) {
		this.hideWeekends = hidden;
		writeStorage(KEYS.hideWeekends, String(hidden));
	}

	setTimeFormat(format: TimeFormat) {
		this.timeFormat = format;
		writeStorage(KEYS.timeFormat, format);
	}

	setSplitRatio(ratio: number) {
		const clamped = Math.min(0.75, Math.max(0.25, ratio));
		this.splitRatio = clamped;
		writeStorage(KEYS.splitRatio, String(clamped));
	}
}

export const uiStore = new UiStore();

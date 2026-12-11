import { isTauriRuntime } from '$lib/db';
import { isAccentColorId, type AccentColorId } from '$lib/domain/colors';
import { todayDateKey, type TimeFormat } from '$lib/domain/dates';
import type { LayoutMode, TaskKind, WeekViewMode } from '$lib/domain/types';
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
	weekStartsOn: 0 | 1;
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

const KEYS = {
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

function loadAccentColor(): AccentColorId {
	const val = readStorage(KEYS.accentColor);
	return isAccentColorId(val) ? val : 'neutral';
}

function applyAccentColorAttribute(color: AccentColorId): void {
	if (typeof document === 'undefined') return;
	if (color === 'neutral') {
		document.documentElement.removeAttribute('data-accent');
	} else {
		document.documentElement.setAttribute('data-accent', color);
	}
}

function loadWeekViewMode(): WeekViewMode {
	return readStorage(KEYS.weekViewMode) === 'blocks' ? 'blocks' : 'list';
}

function loadMobileListScope(): 'week' | 'day' {
	return readStorage(KEYS.mobileListScope) === 'day' ? 'day' : 'week';
}

function loadUiStyle(): UiStyle {
	return readStorage(KEYS.uiStyle) === 'cards' ? 'cards' : 'paper';
}

function loadBoardColumnsMode(): BoardColumnsMode {
	return readStorage(KEYS.boardColumnsMode) === 'custom' ? 'custom' : 'match_days';
}

function loadBoardColumnsCount(): number {
	const raw = readStorage(KEYS.boardColumnsCount);
	if (raw === null) return 7;
	const num = Number(raw);
	if (!Number.isInteger(num) || num < 2 || num > 10) return 7;
	return num;
}

function loadVisibleDays(): number[] {
	const raw = readStorage(KEYS.visibleDays);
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
		}
	}
	if (readStorage(KEYS.hideWeekends) === 'true') {
		return [1, 2, 3, 4, 5];
	}
	return [0, 1, 2, 3, 4, 5, 6];
}

function isValidTimeString(value: unknown): value is string {
	if (typeof value !== 'string') return false;
	const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
	if (!match) return false;
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

function loadDailyReminderTime(): string {
	const raw = readStorage(KEYS.dailyReminderTime);
	return isValidTimeString(raw) ? raw.trim() : '09:00';
}

function loadHour(key: string, fallback: number, min: number, max: number): number {
	const raw = readStorage(key);
	if (raw === null) return fallback;
	const num = Number(raw);
	if (!Number.isInteger(num) || num < min || num > max) return fallback;
	return num;
}

function loadSplitRatio(): number {
	const raw = readStorage(KEYS.splitRatio);
	if (!raw) return 0.55;
	const num = Number(raw);
	if (Number.isNaN(num)) return 0.55;
	return Math.min(0.75, Math.max(0.25, num));
}

function clampZoomLevel(level: number): number {
	const rounded = Math.round(level / ZOOM_STEP) * ZOOM_STEP;
	return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, rounded));
}

function syncAndroidSystemBars(isDark: boolean): void {
	if (typeof window === 'undefined') return;
	const bridge = (window as Window & { WeekToDoAndroid?: { setTheme?: (dark: boolean) => void } })
		.WeekToDoAndroid;
	bridge?.setTheme?.(isDark);
}

function loadZoomLevel(): number {
	const raw = readStorage(KEYS.zoomLevel);
	if (!raw) return 100;
	const num = Number(raw);
	if (!Number.isFinite(num)) return 100;
	return clampZoomLevel(num);
}

function applyZoomLevel(level: number): void {
	if (typeof document === 'undefined') return;
	if (isTauriRuntime()) {
		void import('@tauri-apps/api/webview')
			.then(({ getCurrentWebview }) => getCurrentWebview().setZoom(level / 100))
			.catch(() => {
				document.documentElement.style.zoom = level === 100 ? '' : `${level}%`;
			});
		return;
	}
	document.documentElement.style.zoom = level === 100 ? '' : `${level}%`;
}

class UiStore {
	weekViewMode = $state<WeekViewMode>(loadWeekViewMode());
	mobileListScope = $state<'week' | 'day'>(loadMobileListScope());
	layoutMode = $state<LayoutMode>('split');
	mobileTab = $state<MobileTab>('week');
	mobileBlocksDateKey = $state<string | null>(null);
	activeSpaceId = $state<string | null>(null);
	darkMode = $state<boolean>(loadBoolean(KEYS.darkMode, false));
	accentColor = $state<AccentColorId>(loadAccentColor());
	uiStyle = $state<UiStyle>(loadUiStyle());
	compactTasks = $state<boolean>(loadBoolean(KEYS.compactTasks, true));
	compactBlocks = $state<boolean>(loadBoolean(KEYS.compactBlocks, true));
	selectedTaskId = $state<string | null>(null);
	taskDetailFocusSubtasks = $state<boolean>(false);
	taskDetailExpanded = $state<boolean>(loadBoolean(KEYS.taskDetailExpanded, false));
	taskDetailHistory = $state<string[]>([]);
	pendingRecurringDeleteTaskId = $state<string | null>(null);
	pendingDeleteSpaceId = $state<string | null>(null);
	draggingTaskId = $state<string | null>(null);
	addKind = $state<TaskKind>('task');
	hoveredTaskId = $state<string | null>(null);
	awaitingPostDragMove = false;
	private dragStartPointerPos: { x: number; y: number } | null = null;
	touchDropTarget = $state<{
		type: 'task';
		taskId: string;
		position: 'before' | 'inside' | 'after';
	} | {
		type: 'list';
		listId: string;
	} | {
		type: 'day';
		dateKey: string;
		untimed?: boolean;
	} | {
		type: 'slot';
		dateKey: string;
		startMinute: number;
	} | null>(null);
	autoRollover = $state<boolean>(loadBoolean(KEYS.autoRollover, false));
	moveCompletedToBottom = $state<boolean>(loadBoolean(KEYS.moveCompletedToBottom, true));
	hideCompleted = $state<boolean>(loadBoolean(KEYS.hideCompleted, false));
	dragToSubtask = $state<boolean>(loadBoolean(KEYS.dragToSubtask, true));
	dailyReminderEnabled = $state<boolean>(loadBoolean(KEYS.dailyReminderEnabled, false));
	dailyReminderTime = $state<string>(loadDailyReminderTime());
	errorReportingEnabled = $state<boolean>(loadBoolean(KEYS.errorReportingEnabled, true));
	autoCheckUpdates = $state<boolean>(loadBoolean(KEYS.autoCheckUpdates, true));
	weekStartsOn = $state<0 | 1>(loadWeekStartsOn());
	visibleDays = $state<number[]>(loadVisibleDays());
	boardColumnsMode = $state<BoardColumnsMode>(loadBoardColumnsMode());
	boardColumnsCount = $state<number>(loadBoardColumnsCount());
	blockStartHour = $state<number>(loadHour(KEYS.blockStartHour, 6, 0, 22));
	blockEndHour = $state<number>(
		Math.max(loadHour(KEYS.blockStartHour, 6, 0, 22) + 1, loadHour(KEYS.blockEndHour, 22, 1, 23))
	);
	timeFormat = $state<TimeFormat>(loadTimeFormat());
	splitRatio = $state<number>(loadSplitRatio());
	zoomLevel = $state<number>(loadZoomLevel());
	settingsOpen = $state<boolean>(false);
	settingsSection = $state<SettingsSectionId>('general');
	searchOpen = $state<boolean>(false);
	aiOpen = $state<boolean>(false);
	printPreviewOpen = $state<boolean>(false);
	archiveOpen = $state<boolean>(false);
	onboardingCompleted = $state<boolean>(loadBoolean(KEYS.onboardingCompleted, false));
	onboardingExplicitlyReset = readStorage(KEYS.onboardingCompleted) === 'false';
	onboardingOpen = $state<boolean>(false);
	tourOpen = $state<boolean>(false);
	tourStep = $state<number>(0);
	tourForceAddVisible = $state<boolean>(false);
	tourOpenDropdown = $state<'planner' | 'board' | null>(null);
	todayKey = $state<string>(todayDateKey());
	isMobile = $state<boolean>(
		typeof window !== 'undefined' && typeof window.matchMedia === 'function'
			? window.matchMedia('(max-width: 639px)').matches
			: false
	);

	get showPlanner(): boolean {
		return this.layoutMode !== 'lists';
	}

	get showBoard(): boolean {
		return this.layoutMode !== 'week';
	}

	constructor() {
		if (typeof document !== 'undefined') {
			if (this.darkMode) {
				document.documentElement.classList.add('dark');
			}
			syncAndroidSystemBars(this.darkMode);
			applyAccentColorAttribute(this.accentColor);
			if (this.zoomLevel !== 100) {
				applyZoomLevel(this.zoomLevel);
			}
		}
		if (typeof window !== 'undefined') {
			if (typeof window.matchMedia === 'function') {
				const mq = window.matchMedia('(max-width: 639px)');
				this.isMobile = mq.matches;
				mq.addEventListener('change', (e) => {
					this.isMobile = e.matches;
				});
			}
			setInterval(() => {
				const next = todayDateKey();
				if (next !== this.todayKey) {
					this.todayKey = next;
				}
			}, 60_000);
		}
	}

	setWeekViewMode(mode: WeekViewMode) {
		this.weekViewMode = mode;
		writeStorage(KEYS.weekViewMode, mode);
	}

	setMobileListScope(scope: 'week' | 'day') {
		this.mobileListScope = scope;
		writeStorage(KEYS.mobileListScope, scope);
	}

	toggleTaskDetailExpanded() {
		this.taskDetailExpanded = !this.taskDetailExpanded;
		writeStorage(KEYS.taskDetailExpanded, String(this.taskDetailExpanded));
	}

	setLayoutMode(mode: LayoutMode) {
		this.layoutMode = mode;
	}

	openOnboarding() {
		this.onboardingOpen = true;
	}

	closeOnboarding() {
		this.onboardingOpen = false;
	}

	completeOnboarding() {
		this.onboardingCompleted = true;
		this.onboardingOpen = false;
		writeStorage(KEYS.onboardingCompleted, 'true');
	}

	startTour(step = 0) {
		this.settingsOpen = false;
		this.searchOpen = false;
		this.aiOpen = false;
		this.archiveOpen = false;
		this.printPreviewOpen = false;
		this.onboardingOpen = false;
		this.tourStep = Math.max(0, step);
		this.tourOpen = true;
	}

	setTourStep(step: number) {
		this.tourStep = Math.max(0, step);
	}

	closeTour() {
		this.tourOpen = false;
		this.tourForceAddVisible = false;
		this.tourOpenDropdown = null;
	}

	togglePlanner() {
		if (this.layoutMode === 'split') {
			this.layoutMode = 'lists';
		} else if (this.layoutMode === 'lists') {
			this.layoutMode = 'split';
		}
	}

	toggleBoard() {
		if (this.layoutMode === 'split') {
			this.layoutMode = 'week';
		} else if (this.layoutMode === 'week') {
			this.layoutMode = 'split';
		}
	}

	setMobileTab(tab: MobileTab) {
		this.mobileTab = tab;
	}

	setMobileBlocksDateKey(dateKey: string | null) {
		this.mobileBlocksDateKey = dateKey;
	}

	setActiveSpace(spaceId: string | null) {
		this.activeSpaceId = spaceId;
	}

	get canGoBackTaskDetail(): boolean {
		return this.taskDetailHistory.length > 0;
	}

	openTaskDetail(taskId: string, focusSubtasks = false) {
		this.taskDetailHistory = [];
		this.selectedTaskId = taskId;
		this.taskDetailFocusSubtasks = focusSubtasks;
	}

	openLinkedTaskDetail(taskId: string, focusSubtasks = false) {
		if (this.selectedTaskId && this.selectedTaskId !== taskId) {
			this.taskDetailHistory = [...this.taskDetailHistory, this.selectedTaskId];
		}
		this.selectedTaskId = taskId;
		this.taskDetailFocusSubtasks = focusSubtasks;
	}

	goBackTaskDetail() {
		if (this.taskDetailHistory.length === 0) return;
		const previousId = this.taskDetailHistory[this.taskDetailHistory.length - 1];
		this.taskDetailHistory = this.taskDetailHistory.slice(0, -1);
		this.selectedTaskId = previousId;
		this.taskDetailFocusSubtasks = false;
	}

	replaceSelectedTaskId(previousId: string, nextId: string) {
		if (this.selectedTaskId === previousId) {
			this.selectedTaskId = nextId;
		}
		if (this.taskDetailHistory.includes(previousId)) {
			this.taskDetailHistory = this.taskDetailHistory.map((id) =>
				id === previousId ? nextId : id
			);
		}
	}

	closeTaskDetail() {
		this.selectedTaskId = null;
		this.taskDetailFocusSubtasks = false;
		this.taskDetailHistory = [];
	}

	requestRecurringDelete(taskId: string) {
		this.pendingRecurringDeleteTaskId = taskId;
	}

	clearRecurringDelete() {
		this.pendingRecurringDeleteTaskId = null;
	}

	requestDeleteSpace(spaceId: string) {
		this.pendingDeleteSpaceId = spaceId;
	}

	clearDeleteSpace() {
		this.pendingDeleteSpaceId = null;
	}

	private blurActiveTaskElement() {
		if (typeof document === 'undefined') return;
		const active = document.activeElement;
		if (
			active instanceof HTMLElement &&
			active.tagName !== 'INPUT' &&
			active.tagName !== 'TEXTAREA' &&
			active.tagName !== 'SELECT'
		) {
			active.blur();
		}
	}

	setHoveredTask(
		taskId: string | null,
		source: 'enter' | 'move' = 'enter',
		pointerPos?: { x: number; y: number }
	) {
		if (taskId === null) {
			this.hoveredTaskId = null;
			return;
		}
		if (this.draggingTaskId !== null) return;
		if (this.awaitingPostDragMove) {
			if (source === 'enter') return;
			if (
				pointerPos &&
				this.dragStartPointerPos &&
				Math.hypot(
					pointerPos.x - this.dragStartPointerPos.x,
					pointerPos.y - this.dragStartPointerPos.y
				) < 2
			) {
				return;
			}
			this.awaitingPostDragMove = false;
			this.dragStartPointerPos = null;
		}
		this.hoveredTaskId = taskId;
	}

	toggleAddKind() {
		this.addKind = this.addKind === 'task' ? 'event' : 'task';
	}

	setDraggingTask(taskId: string | null, pointerPos?: { x: number; y: number }) {
		const wasDragging = this.draggingTaskId !== null;
		this.draggingTaskId = taskId;
		this.hoveredTaskId = null;

		if (taskId !== null) {
			this.awaitingPostDragMove = true;
			this.dragStartPointerPos = pointerPos ?? null;
			this.blurActiveTaskElement();
			return;
		}

		if (wasDragging) {
			this.awaitingPostDragMove = true;
			this.blurActiveTaskElement();
		}
	}

	setTouchDropTarget(
		target:
			| { type: 'task'; taskId: string; position: 'before' | 'inside' | 'after' }
			| { type: 'list'; listId: string }
			| { type: 'day'; dateKey: string; untimed?: boolean }
			| { type: 'slot'; dateKey: string; startMinute: number }
			| null
	) {
		this.touchDropTarget = target;
	}

	openSettings(section?: SettingsSectionId) {
		if (section) {
			this.settingsSection = section;
		}
		this.settingsOpen = true;
	}

	closeSettings() {
		this.settingsOpen = false;
	}

	setSettingsSection(section: SettingsSectionId) {
		this.settingsSection = section;
	}

	toggleSettings(section?: SettingsSectionId) {
		if (section) {
			if (this.settingsOpen && this.settingsSection === section) {
				this.settingsOpen = false;
			} else {
				this.settingsSection = section;
				this.settingsOpen = true;
			}
			return;
		}
		this.settingsOpen = !this.settingsOpen;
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

	openAi() {
		this.aiOpen = true;
	}

	closeAi() {
		this.aiOpen = false;
	}

	openPrintPreview() {
		this.printPreviewOpen = true;
	}

	closePrintPreview() {
		this.printPreviewOpen = false;
	}

	openArchive() {
		this.archiveOpen = true;
	}

	closeArchive() {
		this.archiveOpen = false;
	}

	toggleAi() {
		this.aiOpen = !this.aiOpen;
	}

	setDarkMode(enabled: boolean) {
		this.darkMode = enabled;
		writeStorage(KEYS.darkMode, String(enabled));
		if (typeof document !== 'undefined') {
			document.documentElement.classList.toggle('dark', enabled);
		}
		syncAndroidSystemBars(enabled);
	}

	toggleDarkMode() {
		this.setDarkMode(!this.darkMode);
	}

	setAccentColor(color: AccentColorId) {
		this.accentColor = color;
		writeStorage(KEYS.accentColor, color);
		applyAccentColorAttribute(color);
	}

	setUiStyle(style: UiStyle) {
		this.uiStyle = style;
		writeStorage(KEYS.uiStyle, style);
	}

	setCompactTasks(enabled: boolean) {
		this.compactTasks = enabled;
		writeStorage(KEYS.compactTasks, String(enabled));
	}

	setCompactBlocks(enabled: boolean) {
		this.compactBlocks = enabled;
		writeStorage(KEYS.compactBlocks, String(enabled));
	}

	setAutoRollover(enabled: boolean) {
		this.autoRollover = enabled;
		writeStorage(KEYS.autoRollover, String(enabled));
	}

	setMoveCompletedToBottom(enabled: boolean) {
		this.moveCompletedToBottom = enabled;
		writeStorage(KEYS.moveCompletedToBottom, String(enabled));
	}

	setHideCompleted(enabled: boolean) {
		this.hideCompleted = enabled;
		writeStorage(KEYS.hideCompleted, String(enabled));
	}

	toggleHideCompleted() {
		this.setHideCompleted(!this.hideCompleted);
	}

	setDragToSubtask(enabled: boolean) {
		this.dragToSubtask = enabled;
		writeStorage(KEYS.dragToSubtask, String(enabled));
	}

	toggleAutoRollover() {
		this.setAutoRollover(!this.autoRollover);
	}

	syncDailyReminders() {
		void import('$lib/domain/notifications').then(({ syncDailyMobileReminders }) =>
			syncDailyMobileReminders({
				enabled: this.dailyReminderEnabled,
				time: this.dailyReminderTime,
				visibleDays: this.visibleDays
			})
		);
	}

	setDailyReminderEnabled(enabled: boolean) {
		this.dailyReminderEnabled = enabled;
		writeStorage(KEYS.dailyReminderEnabled, String(enabled));
		this.syncDailyReminders();
	}

	setDailyReminderTime(time: string) {
		if (!isValidTimeString(time)) return;
		this.dailyReminderTime = time.trim();
		writeStorage(KEYS.dailyReminderTime, this.dailyReminderTime);
		this.syncDailyReminders();
	}

	setErrorReportingEnabled(enabled: boolean) {
		this.errorReportingEnabled = enabled;
		writeStorage(KEYS.errorReportingEnabled, String(enabled));
		void import('@sentry/sveltekit').then((Sentry) => {
			const client = Sentry.getClient();
			if (client) {
				client.getOptions().enabled = !import.meta.env.DEV && enabled;
			}
		});
		void import('$lib/domain/error-reporting').then(({ syncBackendErrorReporting }) =>
			syncBackendErrorReporting(enabled)
		);
	}

	setAutoCheckUpdates(enabled: boolean) {
		this.autoCheckUpdates = enabled;
		writeStorage(KEYS.autoCheckUpdates, String(enabled));
	}

	setWeekStartsOn(day: 0 | 1) {
		this.weekStartsOn = day;
		writeStorage(KEYS.weekStartsOn, String(day));
	}

	toggleVisibleDay(day: number) {
		if (day < 0 || day > 6) return;
		const exists = this.visibleDays.includes(day);
		if (exists && this.visibleDays.length <= 1) return;
		this.visibleDays = exists
			? this.visibleDays.filter((d) => d !== day)
			: [...this.visibleDays, day];
		writeStorage(KEYS.visibleDays, JSON.stringify(this.visibleDays));
		this.syncDailyReminders();
	}

	setBlockStartHour(hour: number) {
		const clamped = Math.max(0, Math.min(22, Math.trunc(hour)));
		this.blockStartHour = clamped;
		writeStorage(KEYS.blockStartHour, String(clamped));
		if (this.blockEndHour <= clamped) {
			this.blockEndHour = Math.min(23, clamped + 1);
			writeStorage(KEYS.blockEndHour, String(this.blockEndHour));
		}
	}

	setBlockEndHour(hour: number) {
		const clamped = Math.max(1, Math.min(23, Math.trunc(hour)));
		this.blockEndHour = clamped;
		writeStorage(KEYS.blockEndHour, String(clamped));
		if (this.blockStartHour >= clamped) {
			this.blockStartHour = Math.max(0, clamped - 1);
			writeStorage(KEYS.blockStartHour, String(this.blockStartHour));
		}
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

	setBoardColumnsMode(mode: BoardColumnsMode) {
		this.boardColumnsMode = mode;
		writeStorage(KEYS.boardColumnsMode, mode);
	}

	setBoardColumnsCount(count: number) {
		const clamped = Math.max(2, Math.min(10, Math.trunc(count)));
		this.boardColumnsCount = clamped;
		writeStorage(KEYS.boardColumnsCount, String(clamped));
	}

	setZoomLevel(level: number) {
		const next = clampZoomLevel(level);
		this.zoomLevel = next;
		writeStorage(KEYS.zoomLevel, String(next));
		applyZoomLevel(next);
	}

	zoomIn() {
		this.setZoomLevel(this.zoomLevel + ZOOM_STEP);
	}

	zoomOut() {
		this.setZoomLevel(this.zoomLevel - ZOOM_STEP);
	}

	resetZoom() {
		this.setZoomLevel(100);
	}

	exportPreferences(locale: Locale): AppPreferencesPayload {
		return {
			version: 1,
			kind: 'weektodo-preferences',
			exportedAt: Date.now(),
			locale,
			darkMode: this.darkMode,
			accentColor: this.accentColor,
			uiStyle: this.uiStyle,
			compactTasks: this.compactTasks,
			compactBlocks: this.compactBlocks,
			weekStartsOn: this.weekStartsOn,
			visibleDays: [...this.visibleDays],
			weekViewMode: this.weekViewMode,
			boardColumnsMode: this.boardColumnsMode,
			boardColumnsCount: this.boardColumnsCount,
			blockStartHour: this.blockStartHour,
			blockEndHour: this.blockEndHour,
			timeFormat: this.timeFormat,
			autoRollover: this.autoRollover,
			moveCompletedToBottom: this.moveCompletedToBottom,
			hideCompleted: this.hideCompleted,
			dragToSubtask: this.dragToSubtask,
			dailyReminderEnabled: this.dailyReminderEnabled,
			dailyReminderTime: this.dailyReminderTime,
			errorReportingEnabled: this.errorReportingEnabled,
			autoCheckUpdates: this.autoCheckUpdates,
			splitRatio: this.splitRatio,
			zoomLevel: this.zoomLevel
		};
	}

	importPreferences(rawText: string, setLocale: (locale: Locale) => void): void {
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
		if (typeof parsed.darkMode === 'boolean') this.setDarkMode(parsed.darkMode);
		if (isAccentColorId(parsed.accentColor)) this.setAccentColor(parsed.accentColor);
		if (parsed.uiStyle === 'paper' || parsed.uiStyle === 'cards') this.setUiStyle(parsed.uiStyle);
		if (typeof parsed.compactTasks === 'boolean') this.setCompactTasks(parsed.compactTasks);
		if (typeof parsed.compactBlocks === 'boolean') this.setCompactBlocks(parsed.compactBlocks);
		if (parsed.weekStartsOn === 0 || parsed.weekStartsOn === 1) {
			this.setWeekStartsOn(parsed.weekStartsOn);
		}
		if (Array.isArray(parsed.visibleDays)) {
			const valid = Array.from(
				new Set(
					parsed.visibleDays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6)
				)
			);
			if (valid.length > 0) {
				this.visibleDays = valid;
				writeStorage(KEYS.visibleDays, JSON.stringify(valid));
			}
		}
		if (parsed.weekViewMode === 'list' || parsed.weekViewMode === 'blocks') {
			this.setWeekViewMode(parsed.weekViewMode);
		}
		if (parsed.boardColumnsMode === 'match_days' || parsed.boardColumnsMode === 'custom') {
			this.setBoardColumnsMode(parsed.boardColumnsMode);
		}
		if (typeof parsed.boardColumnsCount === 'number' && Number.isFinite(parsed.boardColumnsCount)) {
			this.setBoardColumnsCount(parsed.boardColumnsCount);
		}
		if (typeof parsed.blockStartHour === 'number') this.setBlockStartHour(parsed.blockStartHour);
		if (typeof parsed.blockEndHour === 'number') this.setBlockEndHour(parsed.blockEndHour);
		if (parsed.timeFormat === '24h' || parsed.timeFormat === '12h') {
			this.setTimeFormat(parsed.timeFormat);
		}
		if (typeof parsed.autoRollover === 'boolean') this.setAutoRollover(parsed.autoRollover);
		if (typeof parsed.moveCompletedToBottom === 'boolean') {
			this.setMoveCompletedToBottom(parsed.moveCompletedToBottom);
		}
		if (typeof parsed.hideCompleted === 'boolean') {
			this.setHideCompleted(parsed.hideCompleted);
		}
		if (typeof parsed.dragToSubtask === 'boolean') {
			this.setDragToSubtask(parsed.dragToSubtask);
		}
		if (typeof parsed.dailyReminderEnabled === 'boolean') {
			this.setDailyReminderEnabled(parsed.dailyReminderEnabled);
		}
		if (isValidTimeString(parsed.dailyReminderTime)) {
			this.setDailyReminderTime(parsed.dailyReminderTime);
		}
		if (typeof parsed.errorReportingEnabled === 'boolean') {
			this.setErrorReportingEnabled(parsed.errorReportingEnabled);
		}
		if (typeof parsed.autoCheckUpdates === 'boolean') {
			this.setAutoCheckUpdates(parsed.autoCheckUpdates);
		}
		if (typeof parsed.splitRatio === 'number' && Number.isFinite(parsed.splitRatio)) {
			this.setSplitRatio(parsed.splitRatio);
		}
		if (typeof parsed.zoomLevel === 'number' && Number.isFinite(parsed.zoomLevel)) {
			this.setZoomLevel(parsed.zoomLevel);
		}
	}

	resetPreferences(): void {
		this.setDarkMode(false);
		this.setAccentColor('neutral');
		this.setUiStyle('paper');
		this.setCompactTasks(true);
		this.setCompactBlocks(true);
		this.setWeekStartsOn(1);
		this.visibleDays = [0, 1, 2, 3, 4, 5, 6];
		writeStorage(KEYS.visibleDays, JSON.stringify(this.visibleDays));
		writeStorage(KEYS.hideWeekends, 'false');
		this.setWeekViewMode('list');
		this.setBoardColumnsMode('match_days');
		this.setBoardColumnsCount(7);
		this.setBlockStartHour(6);
		this.setBlockEndHour(22);
		this.setTimeFormat('24h');
		this.setAutoRollover(false);
		this.setMoveCompletedToBottom(true);
		this.setHideCompleted(false);
		this.setDragToSubtask(true);
		this.setDailyReminderEnabled(false);
		this.setDailyReminderTime('09:00');
		this.setAutoCheckUpdates(true);
		this.setSplitRatio(0.55);
		this.setZoomLevel(100);
	}
}

export const uiStore = new UiStore();

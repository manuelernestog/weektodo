import { isTauriRuntime } from '$lib/db';
import type { AccentColorId } from '$lib/domain/colors';
import { todayDateKey, type TimeFormat, type WeekStartDay } from '$lib/domain/dates';
import type { LayoutMode, TaskKind, WeekViewMode } from '$lib/domain/types';
import type { Locale } from '$lib/i18n';
import {
	applyAccentColorAttribute,
	applyImportedPreferences,
	applyZoomLevel,
	clampZoomLevel,
	isValidTimeString,
	loadAccentColor,
	loadBoardColumnsCount,
	loadBoardColumnsMode,
	loadBoolean,
	loadDailyReminderTime,
	loadHour,
	loadLayoutMode,
	loadMobileListScope,
	loadSplitRatio,
	loadTimeFormat,
	loadUiStyle,
	loadVisibleDays,
	loadWeekStartsOn,
	loadWeekViewMode,
	loadZoomLevel,
	readStorage,
	syncAndroidSystemBars,
	UI_STORAGE_KEYS as KEYS,
	writeStorage,
	ZOOM_MAX,
	ZOOM_MIN,
	ZOOM_STEP,
	type AppPreferencesPayload,
	type BoardColumnsMode,
	type MobileTab,
	type SettingsSectionId,
	type UiStyle
} from './ui/preferences';

export {
	DEFAULT_SPACE_VALUE,
	NEW_SPACE_OPTION,
	ZOOM_MAX,
	ZOOM_MIN,
	ZOOM_STEP,
	type AppPreferencesPayload,
	type BoardColumnsMode,
	type MobileTab,
	type SettingsSectionId,
	type UiStyle
} from './ui/preferences';

class UiStore {
	weekViewMode = $state<WeekViewMode>(loadWeekViewMode());
	mobileListScope = $state<'week' | 'day'>(loadMobileListScope());
	layoutMode = $state<LayoutMode>(loadLayoutMode());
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
	errorReportingEnabled = $state<boolean>(loadBoolean(KEYS.errorReportingEnabled, false));
	autoCheckUpdates = $state<boolean>(loadBoolean(KEYS.autoCheckUpdates, true));
	weekStartsOn = $state<WeekStartDay>(loadWeekStartsOn());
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
		writeStorage(KEYS.layoutMode, mode);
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
			this.setLayoutMode('lists');
		} else if (this.layoutMode === 'lists') {
			this.setLayoutMode('split');
		}
	}

	toggleBoard() {
		if (this.layoutMode === 'split') {
			this.setLayoutMode('week');
		} else if (this.layoutMode === 'week') {
			this.setLayoutMode('split');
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

	setWeekStartsOn(day: WeekStartDay) {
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

	setVisibleDays(days: number[]): void {
		this.visibleDays = days;
		writeStorage(KEYS.visibleDays, JSON.stringify(days));
	}

	importPreferences(rawText: string, setLocale: (locale: Locale) => void): void {
		applyImportedPreferences(rawText, this, setLocale);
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

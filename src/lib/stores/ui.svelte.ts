import type { LayoutMode, WeekViewMode } from '$lib/domain/types';

export type MobileTab = 'week' | 'lists';

export const NEW_SPACE_OPTION = '__new_space__';
export const DEFAULT_SPACE_VALUE = '__principal__';
const AUTO_ROLLOVER_KEY = 'weektodo_auto_rollover';

function loadAutoRollover(): boolean {
	if (typeof localStorage === 'undefined') return false;
	return localStorage.getItem(AUTO_ROLLOVER_KEY) === 'true';
}

class UiStore {
	weekViewMode = $state<WeekViewMode>('list');
	layoutMode = $state<LayoutMode>('split');
	mobileTab = $state<MobileTab>('week');
	activeSpaceId = $state<string | null>(null);
	darkMode = $state<boolean>(false);
	selectedTaskId = $state<string | null>(null);
	draggingTaskId = $state<string | null>(null);
	autoRollover = $state<boolean>(loadAutoRollover());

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

	setDraggingTask(taskId: string | null) {
		this.draggingTaskId = taskId;
	}

	toggleAutoRollover() {
		this.autoRollover = !this.autoRollover;
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(AUTO_ROLLOVER_KEY, String(this.autoRollover));
		}
	}

	toggleDarkMode() {
		this.darkMode = !this.darkMode;
		if (typeof document !== 'undefined') {
			document.documentElement.classList.toggle('dark', this.darkMode);
		}
	}
}

export const uiStore = new UiStore();

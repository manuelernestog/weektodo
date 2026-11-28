import type { LayoutMode, WeekViewMode } from '$lib/domain/types';

export type MobileTab = 'week' | 'lists';

export const NEW_SPACE_OPTION = '__new_space__';
export const DEFAULT_SPACE_VALUE = '__principal__';

class UiStore {
	weekViewMode = $state<WeekViewMode>('list');
	layoutMode = $state<LayoutMode>('split');
	mobileTab = $state<MobileTab>('week');
	activeSpaceId = $state<string | null>(null);
	darkMode = $state<boolean>(false);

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

	toggleDarkMode() {
		this.darkMode = !this.darkMode;
		if (typeof document !== 'undefined') {
			document.documentElement.classList.toggle('dark', this.darkMode);
		}
	}
}

export const uiStore = new UiStore();

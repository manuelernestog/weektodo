import type { LayoutMode, Space, WeekViewMode } from '$lib/domain/types';

export const NEW_SPACE_OPTION = '__new_space__';
export const DEFAULT_SPACE_VALUE = '__principal__';

class UiStore {
	weekViewMode = $state<WeekViewMode>('list');
	layoutMode = $state<LayoutMode>('split');
	activeSpaceId = $state<string | null>(null);
	darkMode = $state<boolean>(false);
	spaces = $state<Space[]>([]);

	setWeekViewMode(mode: WeekViewMode) {
		this.weekViewMode = mode;
	}

	setLayoutMode(mode: LayoutMode) {
		this.layoutMode = mode;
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

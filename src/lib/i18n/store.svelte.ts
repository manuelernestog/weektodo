export type Locale = 'es' | 'en';

export const DEFAULT_LOCALE: Locale = 'es';
const LOCALE_STORAGE_KEY = 'weektodo_locale';

const DICTIONARY = {
	es: {
		appName: 'WeekToDo',
		today: 'Hoy',
		prevWeek: 'Semana anterior',
		nextWeek: 'Semana siguiente',
		viewList: 'Lista',
		viewBlocks: 'Bloques',
		layoutWeek: 'Semana',
		layoutSplit: 'Dividida',
		layoutLists: 'Listas',
		toggleTheme: 'Cambiar tema',
		settings: 'Ajustes',
		close: 'Cerrar',
		cancel: 'Cancelar',
		create: 'Crear',
		done: 'Listo',
		delete: 'Eliminar',
		edit: 'Editar',
		rename: 'Renombrar',
		toToday: 'a Hoy',
		rolloverTitle: 'Mover tareas pendientes de días anteriores a Hoy',
		untimed: 'Sin hora',
		addTaskPlaceholder: 'Añadir tarea...',
		spaceLabel: 'Espacio',
		principalSpace: 'Principal',
		newSpaceOption: '+ Nuevo espacio',
		newSpacePlaceholder: 'Nombre del espacio...',
		saveSpace: 'Guardar espacio',
		deleteSpace: 'Eliminar espacio',
		newList: 'Nueva lista',
		newListPlaceholder: 'Nombre de la lista...',
		deleteList: 'Eliminar lista',
		noListsInSpace: 'No hay listas en',
		createFirstList: 'Crear primera lista',
		taskLabel: 'Tarea',
		subtaskLabel: 'Subtarea',
		closeTaskEditor: 'Cerrar editor de tarea',
		notes: 'Notas',
		notesPlaceholder: 'Añadir detalles o enlaces...',
		hasNotes: 'Tiene notas',
		color: 'Color',
		noColor: 'Sin color',
		scheduleAndDuration: 'Horario y duración',
		estimatedDuration: 'Duración estimada',
		removeTime: 'Quitar hora',
		none: 'Ninguna',
		moveToDayOrList: 'Mover a día o lista',
		subtasks: 'Subtareas',
		addSubtask: 'Añadir subtarea',
		newSubtaskPlaceholder: 'Nueva subtarea...',
		deleteSubtask: 'Eliminar subtarea',
		settingsTitle: 'Ajustes',
		language: 'Idioma',
		theme: 'Tema',
		themeLight: 'Claro',
		themeDark: 'Oscuro',
		weekStartsOn: 'Primer día de la semana',
		monday: 'Lunes',
		sunday: 'Domingo',
		hideWeekends: 'Ocultar fines de semana',
		timeFormat: 'Formato de hora',
		autoRollover: 'Mover pendientes a Hoy al iniciar',
		autoRolloverDesc: 'Traslada automáticamente las tareas sin completar de días pasados.',
		portability: 'Portabilidad y respaldo',
		portabilityDesc: 'Exporta tus espacios, listas y tareas o importa desde WeekToDo v2/v3.',
		exportJson: 'Exportar JSON',
		importJson: 'Importar JSON (v3 / v2)',
		exportSuccess: 'Respaldo exportado correctamente.',
		importSuccess: 'Importación completada',
		importInvalid: 'El archivo no tiene un formato válido de WeekToDo v2 o v3.',
		shortcutsHint: 'Atajos: 1/2/3 layout · V vista · T hoy · Alt+←/→ semana',
		sectionGeneral: 'General',
		sectionAppearance: 'Apariencia',
		sectionBehavior: 'Comportamiento',
		sectionData: 'Datos',
		jumpToDate: 'Ir a fecha',
		selectDate: 'Seleccionar fecha',
		prevMonth: 'Mes anterior',
		nextMonth: 'Mes siguiente',
		noDate: 'Sin fecha',
		setSchedule: 'Horario',
		shortcutsTitle: 'Atajos de teclado'
	},
	en: {
		appName: 'WeekToDo',
		today: 'Today',
		prevWeek: 'Previous week',
		nextWeek: 'Next week',
		viewList: 'List',
		viewBlocks: 'Blocks',
		layoutWeek: 'Week',
		layoutSplit: 'Split',
		layoutLists: 'Lists',
		toggleTheme: 'Toggle theme',
		settings: 'Settings',
		close: 'Close',
		cancel: 'Cancel',
		create: 'Create',
		done: 'Done',
		delete: 'Delete',
		edit: 'Edit',
		rename: 'Rename',
		toToday: 'to Today',
		rolloverTitle: 'Move overdue pending tasks to Today',
		untimed: 'No time',
		addTaskPlaceholder: 'Add task...',
		spaceLabel: 'Space',
		principalSpace: 'Main',
		newSpaceOption: '+ New space',
		newSpacePlaceholder: 'Space name...',
		saveSpace: 'Save space',
		deleteSpace: 'Delete space',
		newList: 'New list',
		newListPlaceholder: 'List name...',
		deleteList: 'Delete list',
		noListsInSpace: 'No lists in',
		createFirstList: 'Create first list',
		taskLabel: 'Task',
		subtaskLabel: 'Subtask',
		closeTaskEditor: 'Close task editor',
		notes: 'Notes',
		notesPlaceholder: 'Add details or links...',
		hasNotes: 'Has notes',
		color: 'Color',
		noColor: 'No color',
		scheduleAndDuration: 'Schedule & duration',
		estimatedDuration: 'Estimated duration',
		removeTime: 'Clear time',
		none: 'None',
		moveToDayOrList: 'Move to day or list',
		subtasks: 'Subtasks',
		addSubtask: 'Add subtask',
		newSubtaskPlaceholder: 'New subtask...',
		deleteSubtask: 'Delete subtask',
		settingsTitle: 'Settings',
		language: 'Language',
		theme: 'Theme',
		themeLight: 'Light',
		themeDark: 'Dark',
		weekStartsOn: 'Week starts on',
		monday: 'Monday',
		sunday: 'Sunday',
		hideWeekends: 'Hide weekends',
		timeFormat: 'Time format',
		autoRollover: 'Auto-rollover pending tasks on startup',
		autoRolloverDesc: 'Automatically moves incomplete tasks from past days to Today.',
		portability: 'Portability & backup',
		portabilityDesc: 'Export your spaces, lists, and tasks or import from WeekToDo v2/v3.',
		exportJson: 'Export JSON',
		importJson: 'Import JSON (v3 / v2)',
		exportSuccess: 'Backup exported successfully.',
		importSuccess: 'Import completed',
		importInvalid: 'The file is not a valid WeekToDo v2 or v3 backup.',
		shortcutsHint: 'Shortcuts: 1/2/3 layout · V view · T today · Alt+←/→ week',
		sectionGeneral: 'General',
		sectionAppearance: 'Appearance',
		sectionBehavior: 'Behavior',
		sectionData: 'Data',
		jumpToDate: 'Jump to date',
		selectDate: 'Select date',
		prevMonth: 'Previous month',
		nextMonth: 'Next month',
		noDate: 'No date',
		setSchedule: 'Schedule',
		shortcutsTitle: 'Keyboard shortcuts'
	}
} as const;

export type TranslationKey = keyof typeof DICTIONARY.es;

function loadLocale(): Locale {
	if (typeof localStorage === 'undefined') return DEFAULT_LOCALE;
	const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
	return saved === 'en' || saved === 'es' ? saved : DEFAULT_LOCALE;
}

class I18nStore {
	locale = $state<Locale>(loadLocale());

	setLocale(next: Locale) {
		this.locale = next;
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(LOCALE_STORAGE_KEY, next);
		}
		if (typeof document !== 'undefined') {
			document.documentElement.lang = next;
		}
	}

	t(key: TranslationKey): string {
		return DICTIONARY[this.locale][key];
	}
}

export const i18n = new I18nStore();

export function t(key: TranslationKey): string {
	return i18n.t(key);
}

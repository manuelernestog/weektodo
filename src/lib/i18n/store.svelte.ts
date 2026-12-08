import en from './locales/en.json';
import es from './locales/es.json';

export type Locale = 'es' | 'en';
export type TranslationKey = keyof typeof en;

export const DEFAULT_LOCALE: Locale = 'es';
const LOCALE_STORAGE_KEY = 'weektodo_locale';

const DICTIONARIES: Record<Locale, Partial<Record<TranslationKey, string>>> = {
	es,
	en
};

function isSupportedLocale(value: string | null): value is Locale {
	return value !== null && Object.hasOwn(DICTIONARIES, value);
}

function loadLocale(): Locale {
	if (typeof localStorage === 'undefined') return DEFAULT_LOCALE;
	const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
	return isSupportedLocale(saved) ? saved : DEFAULT_LOCALE;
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

	t(key: TranslationKey, locale?: Locale): string {
		const target = locale ?? this.locale;
		return DICTIONARIES[target]?.[key] ?? en[key];
	}
}

export const i18n = new I18nStore();

export function t(key: TranslationKey, locale?: Locale): string {
	return i18n.t(key, locale);
}

import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import hi from './locales/hi.json';
import it from './locales/it.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import pt from './locales/pt.json';
import ru from './locales/ru.json';
import tr from './locales/tr.json';
import uk from './locales/uk.json';
import zh from './locales/zh.json';

export type Locale =
	| 'es'
	| 'en'
	| 'de'
	| 'fr'
	| 'it'
	| 'pt'
	| 'ja'
	| 'ko'
	| 'ru'
	| 'hi'
	| 'tr'
	| 'uk'
	| 'zh';
export type TranslationKey = keyof typeof en;

export const DEFAULT_LOCALE: Locale = 'es';
const LOCALE_STORAGE_KEY = 'weektodo_locale';

export const LANGUAGE_OPTIONS: { id: Locale; label: string }[] = [
	{ id: 'es', label: 'Español' },
	{ id: 'en', label: 'English' },
	{ id: 'de', label: 'Deutsch' },
	{ id: 'fr', label: 'Français' },
	{ id: 'it', label: 'Italiano' },
	{ id: 'pt', label: 'Português' },
	{ id: 'ja', label: '日本語' },
	{ id: 'ko', label: '한국어' },
	{ id: 'ru', label: 'Русский' },
	{ id: 'hi', label: 'हिन्दी' },
	{ id: 'tr', label: 'Türkçe' },
	{ id: 'uk', label: 'Українська' },
	{ id: 'zh', label: '简体中文' }
];

const DICTIONARIES: Record<Locale, Partial<Record<TranslationKey, string>>> = {
	es,
	en,
	de,
	fr,
	it,
	pt,
	ja,
	ko,
	ru,
	hi,
	tr,
	uk,
	zh
};

export function isSupportedLocale(value: string | null | undefined): value is Locale {
	return typeof value === 'string' && Object.hasOwn(DICTIONARIES, value);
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

import { describe, expect, it } from 'vitest';
import { isSupportedLocale, LANGUAGE_OPTIONS, t, type Locale, type TranslationKey } from './index';
import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import hi from './locales/hi.json';
import itLocale from './locales/it.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import pt from './locales/pt.json';
import ru from './locales/ru.json';
import tr from './locales/tr.json';
import uk from './locales/uk.json';
import zh from './locales/zh.json';

const ALL_LOCALES: Record<Locale, Record<string, string>> = {
	es,
	en,
	de,
	fr,
	it: itLocale,
	pt,
	ja,
	ko,
	ru,
	hi,
	tr,
	uk,
	zh
};

function extractPlaceholders(value: string): string[] {
	return [...value.matchAll(/\{[a-zA-Z0-9_]+\}/g)].map((m) => m[0]).sort();
}

describe('i18n locales', () => {
	const enKeys = Object.keys(en).sort();

	it('registers all 13 languages in LANGUAGE_OPTIONS', () => {
		expect(LANGUAGE_OPTIONS).toHaveLength(13);
		for (const opt of LANGUAGE_OPTIONS) {
			expect(isSupportedLocale(opt.id)).toBe(true);
			expect(opt.label.trim().length).toBeGreaterThan(0);
		}
	});

	it.each(Object.entries(ALL_LOCALES))('%s has all keys, non-empty values, and matching placeholders', (locale, dict) => {
		const keys = Object.keys(dict).sort();
		expect(keys).toEqual(enKeys);

		for (const key of enKeys) {
			const translated = dict[key];
			expect(typeof translated).toBe('string');
			expect(translated.trim().length).toBeGreaterThan(0);
			expect(extractPlaceholders(translated)).toEqual(extractPlaceholders(en[key as TranslationKey]));
			expect(t(key as TranslationKey, locale as Locale)).toBe(translated);
		}
	});
});

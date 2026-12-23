import { t, type Locale } from '$lib/i18n';
import type { AiMemoryAppliedChange, AiMemorySection, AiMemoryUpdate } from './types';

function classifyHeadingSection(headingText: string, locale: Locale): AiMemorySection | null {
	const norm = headingText.trim().toLowerCase();
	const localizedFacts = t('aiMemorySectionFacts', locale).trim().toLowerCase();
	const localizedPrefs = t('aiMemorySectionPreferences', locale).trim().toLowerCase();
	const localizedRules = t('aiMemorySectionRules', locale).trim().toLowerCase();

	if (
		norm === localizedFacts ||
		norm.includes(localizedFacts) ||
		norm.includes('hecho') ||
		norm.includes('context') ||
		norm.includes('fact')
	) {
		return 'facts';
	}
	if (norm === localizedPrefs || norm.includes(localizedPrefs) || norm.includes('preferen')) {
		return 'preferences';
	}
	if (
		norm === localizedRules ||
		norm.includes(localizedRules) ||
		norm.includes('regla') ||
		norm.includes('rule') ||
		norm.includes('horario') ||
		norm.includes('hour') ||
		norm.includes('rutina') ||
		norm.includes('routine')
	) {
		return 'rules';
	}
	return null;
}

function defaultHeadingForSection(section: AiMemorySection, locale: Locale): string {
	if (section === 'facts') return `## ${t('aiMemorySectionFacts', locale)}`;
	if (section === 'preferences') return `## ${t('aiMemorySectionPreferences', locale)}`;
	return `## ${t('aiMemorySectionRules', locale)}`;
}

function normalizeBulletText(line: string): string {
	return line
		.replace(/^\s*[-*•]\s*/, '')
		.trim()
		.toLowerCase();
}

export function getMemoryTemplate(locale: Locale): string {
	return [
		defaultHeadingForSection('facts', locale),
		'- ',
		'',
		defaultHeadingForSection('preferences', locale),
		'- ',
		'',
		defaultHeadingForSection('rules', locale),
		'- '
	].join('\n');
}

export function applyMemoryUpdatesToMarkdown(
	currentMarkdown: string,
	updates: AiMemoryUpdate[],
	locale: Locale
): { nextMarkdown: string; applied: AiMemoryAppliedChange[] } {
	if (updates.length === 0) {
		return { nextMarkdown: currentMarkdown, applied: [] };
	}

	const lines = currentMarkdown.trim() ? currentMarkdown.split(/\r?\n/) : [];
	const applied: AiMemoryAppliedChange[] = [];

	const findSectionBounds = (section: AiMemorySection): { headerIdx: number; endIdx: number } | null => {
		let headerIdx = -1;
		for (let i = 0; i < lines.length; i++) {
			const m = /^#{1,3}\s+(.+)$/.exec(lines[i]);
			if (!m) continue;
			if (classifyHeadingSection(m[1], locale) === section) {
				headerIdx = i;
				break;
			}
		}
		if (headerIdx === -1) return null;
		let endIdx = lines.length;
		for (let i = headerIdx + 1; i < lines.length; i++) {
			if (/^#{1,3}\s+/.test(lines[i])) {
				endIdx = i;
				break;
			}
		}
		return { headerIdx, endIdx };
	};

	const ensureSectionBounds = (section: AiMemorySection): { headerIdx: number; endIdx: number } => {
		const existing = findSectionBounds(section);
		if (existing) return existing;
		if (lines.length > 0 && lines[lines.length - 1].trim() !== '') {
			lines.push('');
		}
		const headerIdx = lines.length;
		lines.push(defaultHeadingForSection(section, locale));
		return { headerIdx, endIdx: lines.length };
	};

	const insertBulletInSection = (section: AiMemorySection, text: string): boolean => {
		const cleanText = text.replace(/^\s*[-*•]\s*/, '').trim();
		if (!cleanText) return false;
		const normTarget = cleanText.toLowerCase();
		let { headerIdx, endIdx } = ensureSectionBounds(section);

		// Remove empty placeholder "- " lines inside the section and check duplicates
		for (let i = headerIdx + 1; i < endIdx; i++) {
			const trimmed = lines[i].trim();
			if (trimmed === '-' || trimmed === '*' || trimmed === '•') {
				lines.splice(i, 1);
				i--;
				endIdx--;
				continue;
			}
			if (normalizeBulletText(lines[i]) === normTarget) {
				return false;
			}
		}

		const updatedBounds = findSectionBounds(section)!;
		let insertAt = updatedBounds.endIdx;
		while (insertAt > updatedBounds.headerIdx + 1 && lines[insertAt - 1].trim() === '') {
			insertAt--;
		}
		lines.splice(insertAt, 0, `- ${cleanText}`);
		return true;
	};

	for (const upd of updates) {
		if (upd.op === 'add') {
			const clean = upd.text.replace(/^\s*[-*•]\s*/, '').trim();
			if (insertBulletInSection(upd.section, clean)) {
				applied.push({ op: 'add', section: upd.section, text: clean });
			}
			continue;
		}

		if (upd.op === 'replace') {
			const needle = upd.match.trim().toLowerCase();
			const cleanNew = upd.text.replace(/^\s*[-*•]\s*/, '').trim();
			if (!cleanNew) continue;
			let matchedIdx = -1;
			if (needle) {
				for (let i = 0; i < lines.length; i++) {
					if (/^#{1,3}\s+/.test(lines[i])) continue;
					if (normalizeBulletText(lines[i]).includes(needle)) {
						matchedIdx = i;
						break;
					}
				}
			}
			if (matchedIdx !== -1) {
				const newLine = `- ${cleanNew}`;
				if (lines[matchedIdx].trim() !== newLine) {
					lines[matchedIdx] = newLine;
					applied.push({ op: 'replace', section: upd.section, text: cleanNew });
				}
			} else {
				const targetSection = upd.section ?? 'preferences';
				if (insertBulletInSection(targetSection, cleanNew)) {
					applied.push({ op: 'add', section: targetSection, text: cleanNew });
				}
			}
			continue;
		}

		if (upd.op === 'remove') {
			const needle = upd.match.trim().toLowerCase();
			if (!needle) continue;
			let removedText: string | null = null;
			for (let i = lines.length - 1; i >= 0; i--) {
				if (/^#{1,3}\s+/.test(lines[i])) continue;
				const norm = normalizeBulletText(lines[i]);
				if (norm && norm.includes(needle)) {
					removedText = lines[i].replace(/^\s*[-*•]\s*/, '').trim();
					lines.splice(i, 1);
				}
			}
			if (removedText) {
				applied.push({ op: 'remove', text: removedText });
			}
		}
	}

	const nextMarkdown = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
	return { nextMarkdown, applied };
}

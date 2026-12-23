import { buildRRule, parseRRule } from '$lib/domain/recurrence';
import type {
	AiContextQuery,
	AiMemorySection,
	AiMemoryUpdate,
	AiProposedAction
} from './types';

function sanitizeRRule(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const cleaned = raw.trim().replace(/^RRULE:/i, '').trim();
	if (!/\bFREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(cleaned)) return null;
	return buildRRule(parseRRule(cleaned));
}

function sanitizeScope(raw: unknown): 'single' | 'future' | 'all' | undefined {
	if (raw === 'single' || raw === 'future' || raw === 'all') return raw;
	return undefined;
}

function sanitizeOptionalString(raw: unknown): string | null | undefined {
	if (raw === null) return null;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		return trimmed ? trimmed : null;
	}
	return undefined;
}

function parseMinuteInput(raw: unknown): number | null | undefined {
	if (raw === undefined) return undefined;
	if (raw === null) return null;
	if (typeof raw === 'number' && Number.isFinite(raw)) {
		const rounded = Math.round(raw);
		return rounded >= 0 && rounded <= 1439 ? rounded : undefined;
	}
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
		if (timeMatch) {
			const hh = Number(timeMatch[1]);
			const mm = Number(timeMatch[2]);
			if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
				return hh * 60 + mm;
			}
			return undefined;
		}
		if (/^\d+$/.test(trimmed)) {
			const num = Number(trimmed);
			return num >= 0 && num <= 1439 ? num : undefined;
		}
	}
	return undefined;
}

function sanitizeAction(raw: unknown): AiProposedAction | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	const type = obj.type;

	if (type === 'create_task' && typeof obj.title === 'string' && obj.title.trim()) {
		const kind = obj.kind === 'event' ? ('event' as const) : ('task' as const);
		const parsedStartMinute = parseMinuteInput(obj.startMinute);
		const startMinute = typeof parsedStartMinute === 'number' ? parsedStartMinute : null;
		const durationMinutes =
			typeof obj.durationMinutes === 'number' && obj.durationMinutes > 0
				? Math.round(obj.durationMinutes)
				: startMinute !== null
					? 60
					: null;
		const rrule = sanitizeRRule(obj.rrule);
		const recurrenceEndDate =
			typeof obj.recurrenceEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.recurrenceEndDate)
				? obj.recurrenceEndDate
				: null;
		const listId =
			kind !== 'event' && typeof obj.listId === 'string' && obj.listId.trim()
				? obj.listId.trim()
				: null;
		const listTitle =
			kind !== 'event' && typeof obj.listTitle === 'string' && obj.listTitle.trim()
				? obj.listTitle.trim()
				: null;
		const hasListContainer = Boolean(listId || listTitle);
		const linkedListId =
			!hasListContainer && typeof obj.linkedListId === 'string' && obj.linkedListId.trim()
				? obj.linkedListId.trim()
				: null;
		const linkedListTitle =
			!hasListContainer && typeof obj.linkedListTitle === 'string' && obj.linkedListTitle.trim()
				? obj.linkedListTitle.trim()
				: null;
		const hasLinkedList = Boolean(linkedListId || linkedListTitle);
		const linkedSpaceId =
			!hasListContainer &&
			!hasLinkedList &&
			typeof obj.linkedSpaceId === 'string' &&
			obj.linkedSpaceId.trim()
				? obj.linkedSpaceId.trim()
				: null;
		const linkedSpaceTitle =
			!hasListContainer &&
			!hasLinkedList &&
			typeof obj.linkedSpaceTitle === 'string' &&
			obj.linkedSpaceTitle.trim()
				? obj.linkedSpaceTitle.trim()
				: null;
		const parsedReminderMinute = parseMinuteInput(obj.reminderMinute);
		const reminderMinute =
			typeof parsedReminderMinute === 'number' ? parsedReminderMinute : undefined;
		const reminderOffsetMinutes =
			reminderMinute === undefined &&
			typeof obj.reminderOffsetMinutes === 'number' &&
			obj.reminderOffsetMinutes >= 0
				? Math.round(obj.reminderOffsetMinutes)
				: undefined;
		return {
			type: 'create_task',
			...(kind === 'event' ? { kind } : {}),
			title: obj.title.trim(),
			scheduledDate:
				typeof obj.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.scheduledDate)
					? obj.scheduledDate
					: null,
			startMinute,
			durationMinutes,
			...(reminderMinute !== undefined ? { reminderMinute } : {}),
			...(reminderOffsetMinutes !== undefined ? { reminderOffsetMinutes } : {}),
			listId,
			listTitle,
			linkedListId,
			linkedListTitle,
			linkedSpaceId,
			linkedSpaceTitle,
			notes: typeof obj.notes === 'string' && obj.notes.trim() ? obj.notes.trim() : null,
			color: typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim() : null,
			subtasks:
				kind !== 'event' && Array.isArray(obj.subtasks)
					? obj.subtasks.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
					: undefined,
			rrule,
			recurrenceEndDate
		};
	}

	if (type === 'update_task' && typeof obj.taskId === 'string' && obj.taskId.trim()) {
		const out: AiProposedAction = { type: 'update_task', taskId: obj.taskId.trim() };
		if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title.trim();
		if (obj.notes === null || typeof obj.notes === 'string') out.notes = obj.notes;
		const parsedStart = parseMinuteInput(obj.startMinute);
		if (parsedStart !== undefined) {
			out.startMinute = parsedStart;
		}
		if (
			obj.durationMinutes === null ||
			(typeof obj.durationMinutes === 'number' && obj.durationMinutes > 0)
		) {
			out.durationMinutes =
				typeof obj.durationMinutes === 'number'
					? Math.round(obj.durationMinutes)
					: obj.durationMinutes;
		}
		const parsedReminder = parseMinuteInput(obj.reminderMinute);
		if (parsedReminder !== undefined) {
			out.reminderMinute = parsedReminder;
		}
		if (
			obj.reminderOffsetMinutes === null ||
			(typeof obj.reminderOffsetMinutes === 'number' && obj.reminderOffsetMinutes >= 0)
		) {
			out.reminderOffsetMinutes =
				typeof obj.reminderOffsetMinutes === 'number'
					? Math.round(obj.reminderOffsetMinutes)
					: obj.reminderOffsetMinutes;
		}
		if (obj.color === null || typeof obj.color === 'string') out.color = obj.color;
		const linkedListId = sanitizeOptionalString(obj.linkedListId);
		const linkedListTitle = sanitizeOptionalString(obj.linkedListTitle);
		const linkedSpaceId = sanitizeOptionalString(obj.linkedSpaceId);
		const linkedSpaceTitle = sanitizeOptionalString(obj.linkedSpaceTitle);
		if (linkedListId !== undefined) out.linkedListId = linkedListId;
		if (linkedListTitle !== undefined) out.linkedListTitle = linkedListTitle;
		if (linkedSpaceId !== undefined) out.linkedSpaceId = linkedSpaceId;
		if (linkedSpaceTitle !== undefined) out.linkedSpaceTitle = linkedSpaceTitle;
		if (obj.rrule === null) {
			out.rrule = null;
		} else if (typeof obj.rrule === 'string') {
			const parsedRRule = sanitizeRRule(obj.rrule);
			if (parsedRRule) out.rrule = parsedRRule;
		}
		if (
			obj.recurrenceEndDate === null ||
			(typeof obj.recurrenceEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.recurrenceEndDate))
		) {
			out.recurrenceEndDate = obj.recurrenceEndDate;
		}
		const scope = sanitizeScope(obj.scope);
		if (scope) out.scope = scope;
		return out;
	}

	if (
		type === 'complete_task' &&
		typeof obj.taskId === 'string' &&
		obj.taskId.trim() &&
		typeof obj.completed === 'boolean'
	) {
		return { type: 'complete_task', taskId: obj.taskId.trim(), completed: obj.completed };
	}

	if (type === 'move_task' && typeof obj.taskId === 'string' && obj.taskId.trim()) {
		const scheduledDate =
			typeof obj.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.scheduledDate)
				? obj.scheduledDate
				: null;
		const listId = typeof obj.listId === 'string' && obj.listId.trim() ? obj.listId.trim() : null;
		const listTitle =
			typeof obj.listTitle === 'string' && obj.listTitle.trim() ? obj.listTitle.trim() : null;
		if (!scheduledDate && !listId && !listTitle) return null;
		const parsedStartMinute = parseMinuteInput(obj.startMinute);
		return {
			type: 'move_task',
			taskId: obj.taskId.trim(),
			scheduledDate,
			startMinute: parsedStartMinute,
			durationMinutes:
				obj.durationMinutes === null ||
				(typeof obj.durationMinutes === 'number' && obj.durationMinutes > 0)
					? typeof obj.durationMinutes === 'number'
						? Math.round(obj.durationMinutes)
						: obj.durationMinutes
					: undefined,
			listId,
			listTitle
		};
	}

	if (type === 'delete_task' && typeof obj.taskId === 'string' && obj.taskId.trim()) {
		const scope = sanitizeScope(obj.scope);
		return scope
			? { type: 'delete_task', taskId: obj.taskId.trim(), scope }
			: { type: 'delete_task', taskId: obj.taskId.trim() };
	}

	if (type === 'create_space' && typeof obj.title === 'string' && obj.title.trim()) {
		return {
			type: 'create_space',
			title: obj.title.trim()
		};
	}

	if (type === 'create_list' && typeof obj.title === 'string' && obj.title.trim()) {
		const spaceId = sanitizeOptionalString(obj.spaceId);
		const spaceTitle = sanitizeOptionalString(obj.spaceTitle);
		return {
			type: 'create_list',
			title: obj.title.trim(),
			...(spaceId !== undefined ? { spaceId } : {}),
			...(spaceTitle !== undefined ? { spaceTitle } : {})
		};
	}

	if (type === 'update_list' && typeof obj.listId === 'string' && obj.listId.trim()) {
		const out: AiProposedAction = { type: 'update_list', listId: obj.listId.trim() };
		if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title.trim();
		const spaceId = sanitizeOptionalString(obj.spaceId);
		const spaceTitle = sanitizeOptionalString(obj.spaceTitle);
		if (spaceId !== undefined) out.spaceId = spaceId;
		if (spaceTitle !== undefined) out.spaceTitle = spaceTitle;
		if (
			out.title === undefined &&
			out.spaceId === undefined &&
			out.spaceTitle === undefined
		) {
			return null;
		}
		return out;
	}

	if (type === 'delete_list' && typeof obj.listId === 'string' && obj.listId.trim()) {
		return { type: 'delete_list', listId: obj.listId.trim() };
	}

	if (
		type === 'create_subtask' &&
		typeof obj.parentTaskId === 'string' &&
		obj.parentTaskId.trim() &&
		typeof obj.title === 'string' &&
		obj.title.trim()
	) {
		return {
			type: 'create_subtask',
			parentTaskId: obj.parentTaskId.trim(),
			title: obj.title.trim()
		};
	}

	if (type === 'rollover_overdue') {
		return { type: 'rollover_overdue' };
	}

	return null;
}

function extractFirstBalanced(text: string, openChar: '{' | '[', closeChar: '}' | ']'): string | null {
	const start = text.indexOf(openChar);
	if (start === -1) return null;
	let depth = 0;
	let inString = false;
	let escaped = false;
	for (let i = start; i < text.length; i++) {
		const ch = text[i];
		if (inString) {
			if (escaped) {
				escaped = false;
			} else if (ch === '\\') {
				escaped = true;
			} else if (ch === '"') {
				inString = false;
			}
			continue;
		}
		if (ch === '"') {
			inString = true;
		} else if (ch === openChar) {
			depth++;
		} else if (ch === closeChar) {
			depth--;
			if (depth === 0) {
				return text.slice(start, i + 1);
			}
		}
	}
	return null;
}

function extractFirstBalancedJsonObject(text: string): string | null {
	return extractFirstBalanced(text, '{', '}');
}

function repairCommonJsonGlitches(candidate: string): string {
	return candidate
		.replace(/\}\s*\]\s*\}\s*\]\s*,\s*"(memoryUpdates|actions)"/g, '}],"$1"')
		.replace(/\}\s*\]\s*\}\s*,\s*"(memoryUpdates|actions)"/g, '}],"$1"')
		.replace(/,\s*([}\]])/g, '$1');
}

function extractJsonCandidates(rawText: string): string[] {
	const cleaned = rawText.trim();
	const rawList: string[] = [];

	const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
	const fenced = fenceMatch?.[1]?.trim();
	if (fenced) {
		rawList.push(fenced);
	}
	rawList.push(cleaned);

	const firstBrace = cleaned.indexOf('{');
	const lastBrace = cleaned.lastIndexOf('}');
	const braced =
		firstBrace !== -1 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : null;
	if (braced) {
		rawList.push(braced);
	}

	if (fenced) {
		const repairedFenced = repairCommonJsonGlitches(fenced);
		if (repairedFenced !== fenced) rawList.push(repairedFenced);
	}
	if (braced) {
		const repairedBraced = repairCommonJsonGlitches(braced);
		if (repairedBraced !== braced) rawList.push(repairedBraced);
	}

	const balanced = extractFirstBalancedJsonObject(cleaned);
	if (balanced) {
		rawList.push(balanced);
	}

	const seen = new Set<string>();
	const deduped: string[] = [];
	for (const item of rawList) {
		if (item && !seen.has(item)) {
			seen.add(item);
			deduped.push(item);
		}
	}
	return deduped;
}

function extractJsonStringField(rawText: string, fieldName: string): string | null {
	const keyRegex = new RegExp(`"${fieldName}"\\s*:\\s*"`);
	const match = keyRegex.exec(rawText);
	if (!match) return null;
	const quoteStart = match.index + match[0].length - 1;
	let escaped = false;
	for (let i = quoteStart + 1; i < rawText.length; i++) {
		const ch = rawText[i];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (ch === '\\') {
			escaped = true;
			continue;
		}
		if (ch === '"') {
			const literal = rawText.slice(quoteStart, i + 1);
			try {
				const decoded = JSON.parse(literal);
				return typeof decoded === 'string' ? decoded : null;
			} catch {
				return rawText
					.slice(quoteStart + 1, i)
					.replace(/\\n/g, '\n')
					.replace(/\\"/g, '"')
					.replace(/\\\\/g, '\\');
			}
		}
	}
	return null;
}

function extractJsonArrayField(rawText: string, fieldName: string): unknown[] {
	const keyRegex = new RegExp(`"${fieldName}"\\s*:\\s*\\[`);
	const match = keyRegex.exec(rawText);
	if (!match) return [];
	const sliceFromArray = rawText.slice(match.index + match[0].length - 1);
	const balanced = extractFirstBalanced(sliceFromArray, '[', ']');
	if (!balanced) return [];
	for (const candidate of [balanced, repairCommonJsonGlitches(balanced)]) {
		try {
			const parsed = JSON.parse(candidate);
			if (Array.isArray(parsed)) return parsed;
		} catch {
		}
	}
	return [];
}

export function sanitizeContextQuery(raw: unknown): AiContextQuery | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	if (obj.type === 'schedule_range') {
		const startDate =
			typeof obj.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.startDate)
				? obj.startDate
				: null;
		if (!startDate) return null;
		const endDate =
			typeof obj.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.endDate)
				? obj.endDate
				: startDate;
		return { type: 'schedule_range', startDate, endDate };
	}
	if (obj.type === 'list_tasks') {
		return {
			type: 'list_tasks',
			listId: typeof obj.listId === 'string' && obj.listId.trim() ? obj.listId.trim() : null,
			listTitle:
				typeof obj.listTitle === 'string' && obj.listTitle.trim() ? obj.listTitle.trim() : null,
			spaceId: typeof obj.spaceId === 'string' && obj.spaceId.trim() ? obj.spaceId.trim() : null,
			spaceTitle:
				typeof obj.spaceTitle === 'string' && obj.spaceTitle.trim() ? obj.spaceTitle.trim() : null,
			includeCompleted: Boolean(obj.includeCompleted)
		};
	}
	if (obj.type === 'search_tasks' && typeof obj.query === 'string' && obj.query.trim()) {
		return { type: 'search_tasks', query: obj.query.trim() };
	}
	if (obj.type === 'overdue_tasks') {
		return { type: 'overdue_tasks' };
	}
	if (obj.type === 'schedule_availability') {
		const startDate =
			typeof obj.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.startDate)
				? obj.startDate
				: null;
		if (!startDate) return null;
		const endDate =
			typeof obj.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.endDate)
				? obj.endDate
				: startDate;
		const minSlotMinutes =
			typeof obj.minSlotMinutes === 'number' && obj.minSlotMinutes > 0
				? Math.round(obj.minSlotMinutes)
				: undefined;
		const respectCurrentTime =
			typeof obj.respectCurrentTime === 'boolean' ? obj.respectCurrentTime : undefined;
		return {
			type: 'schedule_availability',
			startDate,
			endDate,
			...(minSlotMinutes !== undefined ? { minSlotMinutes } : {}),
			...(respectCurrentTime !== undefined ? { respectCurrentTime } : {})
		};
	}
	return null;
}

function sanitizeMemorySection(raw: unknown): AiMemorySection | undefined {
	if (raw === 'facts' || raw === 'preferences' || raw === 'rules') return raw;
	return undefined;
}

function sanitizeMemoryUpdate(raw: unknown): AiMemoryUpdate | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	if (obj.op === 'add' && typeof obj.text === 'string' && obj.text.trim()) {
		const section = sanitizeMemorySection(obj.section) ?? 'preferences';
		return { op: 'add', section, text: obj.text.trim() };
	}
	if (
		obj.op === 'replace' &&
		typeof obj.match === 'string' &&
		obj.match.trim() &&
		typeof obj.text === 'string' &&
		obj.text.trim()
	) {
		const section = sanitizeMemorySection(obj.section);
		return {
			op: 'replace',
			match: obj.match.trim(),
			text: obj.text.trim(),
			...(section ? { section } : {})
		};
	}
	if (obj.op === 'remove' && typeof obj.match === 'string' && obj.match.trim()) {
		return { op: 'remove', match: obj.match.trim() };
	}
	return null;
}

export function parseAssistantQuery(rawText: string): AiContextQuery | null {
	for (const candidate of extractJsonCandidates(rawText)) {
		try {
			const parsed = JSON.parse(candidate) as { query?: unknown; actions?: unknown };
			if (parsed && typeof parsed === 'object' && 'query' in parsed) {
				const hasActions = Array.isArray(parsed.actions) && parsed.actions.length > 0;
				if (hasActions) return null;
				const sanitized = sanitizeContextQuery(parsed.query);
				if (sanitized) return sanitized;
			}
		} catch {
		}
	}
	return null;
}

export function parseAssistantJson(rawText: string): {
	reply: string;
	actions: AiProposedAction[];
	memoryUpdates: AiMemoryUpdate[];
} {
	const cleaned = rawText
		.trim()
		.replace(/^<span[^>]*>\s*\{[\s\S]*?(?:'reply'|"reply")[\s\S]*?\}\s*<\/span>\s*/i, '');
	const candidates = extractJsonCandidates(cleaned);
	for (const candidate of candidates) {
		try {
			const parsed = JSON.parse(candidate) as {
				reply?: unknown;
				actions?: unknown;
				memoryUpdates?: unknown;
			};
			if (
				parsed &&
				typeof parsed === 'object' &&
				('reply' in parsed || 'actions' in parsed || 'memoryUpdates' in parsed)
			) {
				const reply = typeof parsed.reply === 'string' ? parsed.reply : '';
				const rawActions = Array.isArray(parsed.actions) ? parsed.actions : [];
				const actions = rawActions
					.map(sanitizeAction)
					.filter((a): a is AiProposedAction => a !== null);
				const rawMemory = Array.isArray(parsed.memoryUpdates) ? parsed.memoryUpdates : [];
				const memoryUpdates = rawMemory
					.map(sanitizeMemoryUpdate)
					.filter((m): m is AiMemoryUpdate => m !== null);
				return {
					reply: reply || (actions.length > 0 ? '...' : cleaned),
					actions,
					memoryUpdates
				};
			}
		} catch {
		}
	}

	const unfenced = cleaned
		.replace(/^```(?:json)?\s*/i, '')
		.replace(/```\s*$/, '')
		.trim();
	const recoveryTargets = [unfenced, cleaned, ...candidates];
	for (const target of recoveryTargets) {
		if (!/^\s*\{[\s\S]*"reply"\s*:\s*"/.test(target)) continue;
		const recoveredReply = extractJsonStringField(target, 'reply');
		if (recoveredReply !== null) {
			const actions = extractJsonArrayField(target, 'actions')
				.map(sanitizeAction)
				.filter((a): a is AiProposedAction => a !== null);
			const memoryUpdates = extractJsonArrayField(target, 'memoryUpdates')
				.map(sanitizeMemoryUpdate)
				.filter((m): m is AiMemoryUpdate => m !== null);
			return {
				reply: recoveredReply || (actions.length > 0 ? '...' : cleaned),
				actions,
				memoryUpdates
			};
		}
	}

	return { reply: cleaned, actions: [], memoryUpdates: [] };
}

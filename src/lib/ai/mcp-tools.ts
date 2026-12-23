import { executeMcpReadTool } from '$lib/ai/mcp-read-tools';
import {
	executeMcpTaskTool,
	resolveTargetListId,
	resolveTargetSpaceId
} from '$lib/ai/mcp-task-tools';
import { applyMemoryUpdatesToMarkdown } from '$lib/ai/schedule-analysis';
import type { AiMemorySection, AiMemoryUpdate } from '$lib/ai/types';
import { i18n, t } from '$lib/i18n';
import { aiStore } from '$lib/stores/ai.svelte';
import { plannerStore } from '$lib/stores/planner.svelte';
import { uiStore } from '$lib/stores/ui.svelte';

export async function executeMcpTool(
	name: string,
	args: Record<string, unknown>
): Promise<unknown> {
	const readOutcome = await executeMcpReadTool(name, args);
	if (readOutcome.handled) {
		return readOutcome.result;
	}

	const taskOutcome = await executeMcpTaskTool(name, args);
	if (taskOutcome.handled) {
		return taskOutcome.result;
	}

	if (name === 'create_space') {
		const title = typeof args.title === 'string' ? args.title.trim() : '';
		if (!title) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'title'));
		return plannerStore.createSpace(title);
	}

	if (name === 'create_list') {
		const title = typeof args.title === 'string' ? args.title.trim() : '';
		if (!title) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'title'));
		let spaceId: string | null = uiStore.activeSpaceId;
		if (args.spaceId === null) {
			spaceId = null;
		} else if (typeof args.spaceId === 'string' && args.spaceId.trim()) {
			spaceId = await resolveTargetSpaceId(args.spaceId.trim(), null);
			if (!spaceId) {
				throw new Error(t('aiErrorSpaceNotFound').replace('{name}', String(args.spaceId)));
			}
		} else if (typeof args.spaceTitle === 'string' && args.spaceTitle.trim()) {
			spaceId = await resolveTargetSpaceId(null, args.spaceTitle.trim());
			if (!spaceId) {
				throw new Error(t('aiErrorSpaceNotFound').replace('{name}', String(args.spaceTitle)));
			}
		}
		return plannerStore.createList(title, spaceId);
	}

	if (name === 'update_list') {
		const rawListId = typeof args.listId === 'string' ? args.listId.trim() : null;
		const rawListTitle = typeof args.listTitle === 'string' ? args.listTitle.trim() : null;
		const resolvedListId = await resolveTargetListId(rawListId, rawListTitle);
		if (!resolvedListId) {
			throw new Error(t('aiErrorListNotFound').replace('{name}', rawListTitle ?? rawListId ?? ''));
		}
		const patch: { title?: string; spaceId?: string | null } = {};
		if (typeof args.title === 'string' && args.title.trim()) {
			patch.title = args.title.trim();
		}
		if (args.spaceId === null || args.spaceTitle === null) {
			patch.spaceId = null;
		} else if (typeof args.spaceId === 'string' && args.spaceId.trim()) {
			const resolvedSpace = await resolveTargetSpaceId(args.spaceId.trim(), null);
			if (!resolvedSpace) {
				throw new Error(t('aiErrorSpaceNotFound').replace('{name}', String(args.spaceId)));
			}
			patch.spaceId = resolvedSpace;
		} else if (typeof args.spaceTitle === 'string' && args.spaceTitle.trim()) {
			const resolvedSpace = await resolveTargetSpaceId(null, args.spaceTitle.trim());
			if (!resolvedSpace) {
				throw new Error(t('aiErrorSpaceNotFound').replace('{name}', String(args.spaceTitle)));
			}
			patch.spaceId = resolvedSpace;
		}
		if (patch.title === undefined && patch.spaceId === undefined) {
			throw new Error(t('mcpErrorUpdateListFields'));
		}
		return plannerStore.updateList(resolvedListId, patch);
	}

	if (name === 'delete_list') {
		const rawListId = typeof args.listId === 'string' ? args.listId.trim() : null;
		const rawListTitle = typeof args.listTitle === 'string' ? args.listTitle.trim() : null;
		const resolvedListId = await resolveTargetListId(rawListId, rawListTitle);
		if (!resolvedListId) {
			throw new Error(t('aiErrorListNotFound').replace('{name}', rawListTitle ?? rawListId ?? ''));
		}
		await plannerStore.deleteList(resolvedListId);
		return { deleted: true, listId: resolvedListId };
	}

	if (name === 'update_ai_memory') {
		await aiStore.init();
		if (typeof args.memoryMarkdown === 'string') {
			await aiStore.setMemoryMarkdown(args.memoryMarkdown);
			return {
				ok: true,
				memoryMarkdown: aiStore.memoryMarkdown,
				applied: [{ op: 'replace_all', text: 'Updated full memory markdown' }]
			};
		}
		const rawUpdates = Array.isArray(args.updates) ? args.updates : [];
		const sanitized: AiMemoryUpdate[] = [];
		for (const entry of rawUpdates) {
			if (!entry || typeof entry !== 'object') continue;
			const obj = entry as Record<string, unknown>;
			const sec: AiMemorySection | undefined =
				obj.section === 'facts' || obj.section === 'preferences' || obj.section === 'rules'
					? obj.section
					: undefined;
			if (obj.op === 'add' && typeof obj.text === 'string' && obj.text.trim()) {
				sanitized.push({ op: 'add', section: sec ?? 'preferences', text: obj.text.trim() });
			} else if (
				obj.op === 'replace' &&
				typeof obj.match === 'string' &&
				obj.match.trim() &&
				typeof obj.text === 'string' &&
				obj.text.trim()
			) {
				sanitized.push({
					op: 'replace',
					match: obj.match.trim(),
					text: obj.text.trim(),
					...(sec ? { section: sec } : {})
				});
			} else if (obj.op === 'remove' && typeof obj.match === 'string' && obj.match.trim()) {
				sanitized.push({ op: 'remove', match: obj.match.trim() });
			}
		}
		if (sanitized.length === 0) {
			throw new Error(t('mcpErrorMemoryUpdateRequired'));
		}
		const { nextMarkdown, applied } = applyMemoryUpdatesToMarkdown(
			aiStore.memoryMarkdown,
			sanitized,
			i18n.locale
		);
		await aiStore.setMemoryMarkdown(nextMarkdown);
		return {
			ok: true,
			memoryMarkdown: aiStore.memoryMarkdown,
			applied
		};
	}

	throw new Error(t('mcpErrorUnknownTool').replace('{name}', name));
}

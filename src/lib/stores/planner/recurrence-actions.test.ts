import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecurrenceRule, Task } from '$lib/domain/types';

const mockCommands = vi.hoisted(() => ({
	listRecurrenceRules: vi.fn<() => Promise<RecurrenceRule[]>>(),
	deleteTasksForRuleFromDate: vi.fn<(ruleId: string, fromDate: string) => Promise<string[]>>(),
	deleteRecurrenceRule: vi.fn<(id: string) => Promise<void>>(),
	updateRecurrenceRule: vi.fn<(id: string, patch: { endDate?: string | null }) => Promise<RecurrenceRule>>(),
	restoreRecurrenceRule: vi.fn<(ruleId: string, previousEndDate: string | null, ids: string[]) => Promise<void>>(),
	deleteTask: vi.fn<(id: string) => Promise<void>>(),
	updateTask: vi.fn(),
	restoreTask: vi.fn()
}));

const mockToastShow = vi.hoisted(() => vi.fn());

vi.mock('$lib/commands', () => ({
	commands: mockCommands
}));

vi.mock('$lib/domain/dates', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/domain/dates')>();
	return {
		...actual,
		todayDateKey: () => '2026-12-13'
	};
});

vi.mock('../toast.svelte', () => ({
	toastStore: {
		show: mockToastShow
	}
}));

vi.mock('../ui.svelte', () => ({
	uiStore: {
		selectedTaskId: null,
		pendingRecurringDeleteTaskId: null,
		closeTaskDetail: vi.fn(),
		clearRecurringDelete: vi.fn()
	}
}));

vi.mock('$lib/i18n', () => ({
	t: (key: string) => key
}));

import { createRecurrenceActions } from './recurrence-actions';
import type { PlannerActionContext } from './types';

function makeRule(overrides: Partial<RecurrenceRule> = {}): RecurrenceRule {
	return {
		id: 'rule-1',
		kind: 'task',
		title: 'Daily habit',
		notes: '',
		rrule: 'FREQ=DAILY',
		startDate: '2026-12-01',
		endDate: null,
		startMinute: null,
		durationMinutes: null,
		color: null,
		reminderOffsetMinutes: null,
		linkedListId: null,
		linkedSpaceId: null,
		subtaskTemplates: [],
		updatedAt: 1000,
		deletedAt: null,
		...overrides
	};
}

function makeCtx(rules: RecurrenceRule[], resolvedTask: Task | null = null): PlannerActionContext {
	return {
		runAction: async (fn) => fn(),
		refreshSpaces: vi.fn(async () => {}),
		refreshWeek: vi.fn(async () => {}),
		refreshLists: vi.fn(async () => {}),
		refreshLinkedTasks: vi.fn(async () => {}),
		refreshAllTaskViews: vi.fn(async () => {}),
		refreshArchive: vi.fn(async () => {}),
		setActiveSpace: vi.fn(async () => {}),
		ensureMaterialized: vi.fn(async () => null),
		resolveTask: vi.fn(async () => resolvedTask),
		resolveVirtualSubtask: vi.fn(async () => null),
		getTaskByIdFromCache: vi.fn(() => null),
		getSubtasksFromCache: vi.fn(() => []),
		getSubtasksFor: vi.fn(() => []),
		getRootTasksForDay: vi.fn(() => []),
		getRootTasksForList: vi.fn(() => []),
		getRootTasksForLinkedList: vi.fn(() => []),
		getRecurrenceRules: () => rules,
		getAllLists: () => [],
		getLists: () => [],
		getSpaces: () => [],
		getArchivedLists: () => [],
		getWeekTasks: () => [],
		setArchiveData: vi.fn(),
		setOffscreenTask: vi.fn(),
		setPendingSelectedIdSwap: vi.fn()
	};
}

describe('createRecurrenceActions > deleteRecurringOccurrence (future)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockCommands.deleteTasksForRuleFromDate.mockResolvedValue([]);
		mockCommands.listRecurrenceRules.mockResolvedValue([]);
	});

	it('cuts off the series at the selected past occurrenceDate instead of today', async () => {
		const rule = makeRule({ startDate: '2026-12-01', endDate: null });
		const ctx = makeCtx([rule]);
		const actions = createRecurrenceActions(ctx);

		await actions.deleteRecurringOccurrence('virtual:rule-1:2026-12-09', 'future');

		expect(mockCommands.deleteTasksForRuleFromDate).toHaveBeenCalledWith('rule-1', '2026-12-09');
		expect(mockCommands.updateRecurrenceRule).toHaveBeenCalledWith('rule-1', {
			endDate: '2026-12-08'
		});
		expect(mockCommands.deleteRecurrenceRule).not.toHaveBeenCalled();
		expect(ctx.refreshAllTaskViews).toHaveBeenCalledTimes(1);
		expect(mockToastShow).toHaveBeenCalledWith('seriesDeleted', expect.any(Object));
	});

	it('deletes the rule when past occurrenceDate is on or before rule.startDate', async () => {
		const rule = makeRule({ startDate: '2026-12-09', endDate: null });
		const ctx = makeCtx([rule]);
		const actions = createRecurrenceActions(ctx);

		await actions.deleteRecurringOccurrence('virtual:rule-1:2026-12-09', 'future');

		expect(mockCommands.deleteTasksForRuleFromDate).toHaveBeenCalledWith('rule-1', '2026-12-09');
		expect(mockCommands.deleteRecurrenceRule).toHaveBeenCalledWith('rule-1');
		expect(mockCommands.updateRecurrenceRule).not.toHaveBeenCalled();
	});
});

import type { TaskKind } from '$lib/domain/types';

export type AiProviderId = 'lmstudio' | 'ollama' | 'openai' | 'gemini' | 'anthropic';

export interface AiConfig {
	provider: AiProviderId;
	baseUrl: string;
	apiKey: string;
	model: string;
}

export interface AiBehaviorConfig {
	planStartHour: number;
	planEndHour: number;
	activeDays: number[];
	defaultDurationMinutes: number;
	bufferMinutes: number;
	maxDailyHours: number;
	allowRescheduleExisting: boolean;
	memoryEnabled: boolean;
}

export type AiMemorySection = 'facts' | 'preferences' | 'rules';

export type AiMemoryUpdate =
	| {
			op: 'add';
			section: AiMemorySection;
			text: string;
	  }
	| {
			op: 'replace';
			match: string;
			text: string;
			section?: AiMemorySection;
	  }
	| {
			op: 'remove';
			match: string;
	  };

export interface AiMemoryAppliedChange {
	op: 'add' | 'replace' | 'remove';
	text: string;
	section?: AiMemorySection;
}

export interface AiMemoryChangeRecord {
	previousMarkdown: string;
	applied: AiMemoryAppliedChange[];
	undone: boolean;
}

export interface AiActionDiff {
	kind: 'new' | 'moved' | 'updated' | 'completed' | 'deleted' | 'other';
	before?: string | null;
	after?: string | null;
	targetDate?: string | null;
}

export interface AiProposalSummary {
	createdCount: number;
	movedCount: number;
	updatedCount: number;
	deletedCount: number;
	conflictCount: number;
	totalScheduledMinutes: number;
}

export interface AiDayTaskItem {
	id: string;
	kind: TaskKind;
	title: string;
	completed: boolean;
	hasSpecificTime: boolean;
	time: string | null;
	startMinute: number | null;
	durationMinutes: number | null;
	reminderMinute: number | null;
	reminderTime: string | null;
	notes: string | null;
	linkedListId: string | null;
	linkedListTitle: string | null;
	linkedSpaceId: string | null;
	linkedSpaceTitle: string | null;
	isRecurring: boolean;
	subtasks: { id: string; title: string; completed: boolean }[];
}

export interface AiDaySummary {
	date: string;
	label: string;
	isToday: boolean;
	taskCount: number;
	tasks: AiDayTaskItem[];
}

export type AiProposedAction =
	| {
			type: 'create_task';
			kind?: TaskKind;
			title: string;
			scheduledDate?: string | null;
			startMinute?: number | null;
			durationMinutes?: number | null;
			reminderMinute?: number | null;
			reminderOffsetMinutes?: number | null;
			listId?: string | null;
			listTitle?: string | null;
			linkedListId?: string | null;
			linkedListTitle?: string | null;
			linkedSpaceId?: string | null;
			linkedSpaceTitle?: string | null;
			notes?: string | null;
			color?: string | null;
			subtasks?: string[];
			rrule?: string | null;
			recurrenceEndDate?: string | null;
	  }
	| {
			type: 'update_task';
			taskId: string;
			title?: string;
			notes?: string | null;
			startMinute?: number | null;
			durationMinutes?: number | null;
			reminderMinute?: number | null;
			reminderOffsetMinutes?: number | null;
			color?: string | null;
			linkedListId?: string | null;
			linkedListTitle?: string | null;
			linkedSpaceId?: string | null;
			linkedSpaceTitle?: string | null;
			rrule?: string | null;
			recurrenceEndDate?: string | null;
			scope?: 'single' | 'future' | 'all';
	  }
	| {
			type: 'complete_task';
			taskId: string;
			completed: boolean;
	  }
	| {
			type: 'move_task';
			taskId: string;
			scheduledDate?: string | null;
			startMinute?: number | null;
			durationMinutes?: number | null;
			listId?: string | null;
			listTitle?: string | null;
	  }
	| {
			type: 'delete_task';
			taskId: string;
			scope?: 'single' | 'future' | 'all';
	  }
	| {
			type: 'create_space';
			title: string;
	  }
	| {
			type: 'create_list';
			title: string;
			spaceId?: string | null;
			spaceTitle?: string | null;
	  }
	| {
			type: 'update_list';
			listId: string;
			title?: string;
			spaceId?: string | null;
			spaceTitle?: string | null;
	  }
	| {
			type: 'delete_list';
			listId: string;
	  }
	| {
			type: 'create_subtask';
			parentTaskId: string;
			title: string;
	  }
	| {
			type: 'rollover_overdue';
	  };

export type AiContextQuery =
	| {
			type: 'schedule_range';
			startDate: string;
			endDate: string;
	  }
	| {
			type: 'list_tasks';
			listId?: string | null;
			listTitle?: string | null;
			spaceId?: string | null;
			spaceTitle?: string | null;
			includeCompleted?: boolean;
	  }
	| {
			type: 'search_tasks';
			query: string;
	  }
	| {
			type: 'overdue_tasks';
	  }
	| {
			type: 'schedule_availability';
			startDate: string;
			endDate: string;
			minSlotMinutes?: number;
			respectCurrentTime?: boolean;
	  };

export interface AiChatMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	actions?: AiProposedAction[];
	selectedIndices?: number[];
	resolvedTitles?: Record<string, string>;
	actionDiffs?: Record<number, AiActionDiff>;
	actionWarnings?: Record<number, string[]>;
	proposalSummary?: AiProposalSummary | null;
	memoryChange?: AiMemoryChangeRecord | null;
	applied?: boolean;
	cancelled?: boolean;
	applying?: boolean;
	applySummary?: string | null;
}

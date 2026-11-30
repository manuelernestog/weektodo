export type AiProviderId = 'lmstudio' | 'ollama' | 'openai' | 'gemini' | 'anthropic';

export interface AiConfig {
	provider: AiProviderId;
	baseUrl: string;
	apiKey: string;
	model: string;
}

export type AiProposedAction =
	| {
			type: 'create_task';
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
	  };

export interface AiChatMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	actions?: AiProposedAction[];
	selectedIndices?: number[];
	resolvedTitles?: Record<string, string>;
	applied?: boolean;
	cancelled?: boolean;
	applying?: boolean;
	applySummary?: string | null;
}

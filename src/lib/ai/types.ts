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
			listId?: string | null;
			listTitle?: string | null;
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
			color?: string | null;
			rrule?: string | null;
			recurrenceEndDate?: string | null;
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
	  }
	| {
			type: 'create_list';
			title: string;
			spaceId?: string | null;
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

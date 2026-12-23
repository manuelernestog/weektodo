import { describe, expect, it } from 'vitest';
import {
	applyMemoryUpdatesToMarkdown,
	getMemoryTemplate,
	simulateProposedActions
} from './schedule-analysis';
import type { AiBehaviorConfig } from './types';

const DEFAULT_BEHAVIOR: AiBehaviorConfig = {
	planStartHour: 9,
	planEndHour: 18,
	activeDays: [1, 2, 3, 4, 5],
	defaultDurationMinutes: 60,
	bufferMinutes: 0,
	maxDailyHours: 8,
	memoryEnabled: true
};

describe('schedule-analysis', () => {
	it('adds a bullet to the final rules section of getMemoryTemplate without crashing', () => {
		const template = getMemoryTemplate('es');
		const result = applyMemoryUpdatesToMarkdown(
			template,
			[{ op: 'add', section: 'rules', text: 'Almuerzo de 13:00 a 14:00' }],
			'es'
		);

		expect(result.applied).toHaveLength(1);
		expect(result.nextMarkdown).toContain('## Reglas y horarios\n- Almuerzo de 13:00 a 14:00');
		expect(result.nextMarkdown).not.toContain('## Reglas y horarios\n- \n');
	});

	it('detects overlaps between two move_task actions for tasks outside existingTasksById', () => {
		const sim = simulateProposedActions({
			actions: [
				{
					type: 'move_task',
					taskId: 'offscreen-task-1',
					scheduledDate: '2026-12-08',
					startMinute: 600,
					durationMinutes: 60
				},
				{
					type: 'move_task',
					taskId: 'offscreen-task-2',
					scheduledDate: '2026-12-08',
					startMinute: 630,
					durationMinutes: 60
				}
			],
			existingTasksById: new Map(),
			existingDays: [],
			behavior: DEFAULT_BEHAVIOR,
			todayKey: '2026-12-08',
			nowMinute: 480,
			locale: 'es',
			timeFormat: '24h'
		});

		expect(sim.summary.conflictCount).toBe(2);
		expect(sim.overlaps).toHaveLength(2);
		expect(sim.overlaps.map((o) => o.collidingId)).toEqual(
			expect.arrayContaining(['offscreen-task-1', 'offscreen-task-2'])
		);
	});
});

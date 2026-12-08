import { describe, expect, it } from 'vitest';
import { parseAssistantJson, shouldOmitTemperature } from './client';

describe('AI client helpers', () => {
	it('recovers malformed JSON wrapped in markdown code fences', () => {
		const raw = [
			'```json',
			'{',
			'  "reply": "Aquí tienes tu agenda",',
			'  "actions": [',
			'    { "type": "create_task", "title": "Revisar correo", "scheduledDate": "2026-12-08" }',
			'  ],',
			'  "trailingBroken": ',
			'```'
		].join('\n');

		const parsed = parseAssistantJson(raw);
		expect(parsed.reply).toBe('Aquí tienes tu agenda');
		expect(parsed.actions).toHaveLength(1);
		expect(parsed.actions[0]).toMatchObject({
			type: 'create_task',
			title: 'Revisar correo',
			scheduledDate: '2026-12-08'
		});
	});

	it('omits custom temperature for OpenAI reasoning models only', () => {
		expect(shouldOmitTemperature('o1-mini')).toBe(true);
		expect(shouldOmitTemperature('o3')).toBe(true);
		expect(shouldOmitTemperature('o4-mini')).toBe(true);
		expect(shouldOmitTemperature('gpt-5')).toBe(true);
		expect(shouldOmitTemperature('gpt-5-mini')).toBe(true);

		expect(shouldOmitTemperature('gpt-4o')).toBe(false);
		expect(shouldOmitTemperature('gemini-2.5-flash')).toBe(false);
		expect(shouldOmitTemperature('claude-3-7-sonnet-latest')).toBe(false);
	});
});

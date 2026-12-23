export interface ColorPreset {
	id: string;
	label: string;
	hex: string;
}

export const TASK_COLORS: ColorPreset[] = [
	{ id: 'blue', label: 'Azul', hex: '#3b82f6' },
	{ id: 'indigo', label: 'Índigo', hex: '#6366f1' },
	{ id: 'violet', label: 'Violeta', hex: '#8b5cf6' },
	{ id: 'pink', label: 'Rosa', hex: '#ec4899' },
	{ id: 'red', label: 'Rojo', hex: '#ef4444' },
	{ id: 'amber', label: 'Ámbar', hex: '#f59e0b' },
	{ id: 'emerald', label: 'Verde', hex: '#10b981' },
	{ id: 'cyan', label: 'Cian', hex: '#06b6d4' },
	{ id: 'slate', label: 'Pizarra', hex: '#64748b' },
	{ id: 'zinc', label: 'Grafito', hex: '#18181b' }
];

export type AccentColorId = 'neutral' | 'blue' | 'emerald' | 'violet' | 'amber' | 'rose';

export interface AccentPreset {
	id: AccentColorId;
	labelKey:
		| 'accentNeutral'
		| 'accentBlue'
		| 'accentEmerald'
		| 'accentViolet'
		| 'accentAmber'
		| 'accentRose';
	swatchLight: string;
	swatchDark: string;
}

export const ACCENT_COLORS: AccentPreset[] = [
	{
		id: 'neutral',
		labelKey: 'accentNeutral',
		swatchLight: 'oklch(0.24 0.015 250)',
		swatchDark: 'oklch(0.94 0.005 240)'
	},
	{
		id: 'blue',
		labelKey: 'accentBlue',
		swatchLight: 'oklch(0.53 0.21 258)',
		swatchDark: 'oklch(0.55 0.2 258)'
	},
	{
		id: 'emerald',
		labelKey: 'accentEmerald',
		swatchLight: 'oklch(0.51 0.15 160)',
		swatchDark: 'oklch(0.54 0.15 160)'
	},
	{
		id: 'violet',
		labelKey: 'accentViolet',
		swatchLight: 'oklch(0.52 0.22 290)',
		swatchDark: 'oklch(0.55 0.21 290)'
	},
	{
		id: 'amber',
		labelKey: 'accentAmber',
		swatchLight: 'oklch(0.75 0.16 70)',
		swatchDark: 'oklch(0.76 0.16 72)'
	},
	{
		id: 'rose',
		labelKey: 'accentRose',
		swatchLight: 'oklch(0.54 0.21 15)',
		swatchDark: 'oklch(0.56 0.21 15)'
	}
];

export function isAccentColorId(value: unknown): value is AccentColorId {
	return (
		value === 'neutral' ||
		value === 'blue' ||
		value === 'emerald' ||
		value === 'violet' ||
		value === 'amber' ||
		value === 'rose'
	);
}

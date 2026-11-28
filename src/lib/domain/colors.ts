export interface ColorPreset {
	id: string;
	label: string;
	hex: string;
}

export const TASK_COLORS: ColorPreset[] = [
	{ id: 'slate', label: 'Pizarra', hex: '#64748b' },
	{ id: 'blue', label: 'Azul', hex: '#3b82f6' },
	{ id: 'emerald', label: 'Verde', hex: '#10b981' },
	{ id: 'amber', label: 'Ámbar', hex: '#f59e0b' },
	{ id: 'rose', label: 'Rosa', hex: '#f43f5e' },
	{ id: 'violet', label: 'Violeta', hex: '#8b5cf6' }
];

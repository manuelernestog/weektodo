import type { Task } from '$lib/domain/types';

export interface TaskInvariantShape {
	kind?: 'task' | 'event';
	parentId: string | null;
	listId: string | null;
	scheduledDate: string | null;
	startMinute: number | null;
	durationMinutes: number | null;
	linkedListId: string | null;
	linkedSpaceId: string | null;
}

export function normalizeTitle(title: string, label = 'título'): string {
	const trimmed = title.trim();
	if (!trimmed) {
		throw new Error(`El ${label} no puede estar vacío.`);
	}
	return trimmed;
}

export function validateTaskInvariants(
	shape: TaskInvariantShape,
	parentTask?: Task | null
): void {
	const {
		kind = 'task',
		parentId,
		listId,
		scheduledDate,
		startMinute,
		durationMinutes,
		linkedListId,
		linkedSpaceId
	} = shape;

	if (durationMinutes !== null && (!Number.isInteger(durationMinutes) || durationMinutes <= 0)) {
		throw new Error('La duración debe ser un entero mayor que 0 minutos.');
	}

	if (kind === 'event') {
		if (parentId !== null) {
			throw new Error('Un evento no puede ser una subtarea.');
		}
		if (scheduledDate === null || listId !== null) {
			throw new Error('Un evento debe estar programado en un día y no puede pertenecer a una lista.');
		}
	}

	if (parentId !== null) {
		if (parentTask?.kind === 'event') {
			throw new Error('Un evento no puede tener subtareas.');
		}
		if (parentTask && parentTask.parentId !== null) {
			throw new Error('Las subtareas tienen profundidad máxima de 1 nivel.');
		}
		if (
			listId !== null ||
			scheduledDate !== null ||
			startMinute !== null ||
			linkedListId !== null ||
			linkedSpaceId !== null
		) {
			throw new Error(
				'Una subtarea hereda el contenedor del padre y no puede tener listId, scheduledDate, startMinute ni enlaces.'
			);
		}
		return;
	}

	const hasList = listId !== null;
	const hasDate = scheduledDate !== null;
	if (hasList === hasDate) {
		throw new Error('Toda tarea raíz debe pertenecer exactamente a una lista O a una fecha (XOR).');
	}

	if (linkedListId !== null && linkedSpaceId !== null) {
		throw new Error('linkedListId y linkedSpaceId son mutuamente excluyentes.');
	}

	if ((linkedListId !== null || linkedSpaceId !== null) && !hasDate) {
		throw new Error('Los bloques vinculados solo aplican a tareas raíz programadas en un día.');
	}

	if (startMinute !== null) {
		if (!hasDate) {
			throw new Error('startMinute solo puede asignarse cuando la tarea tiene fecha programada.');
		}
		if (!Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1439) {
			throw new Error('startMinute debe estar entre 0 y 1439.');
		}
		if (durationMinutes === null || durationMinutes <= 0) {
			throw new Error('Una tarea con hora de inicio requiere durationMinutes > 0.');
		}
	}
}

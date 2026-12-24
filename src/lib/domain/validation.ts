import type { Task } from '$lib/domain/types';
import { t } from '$lib/i18n';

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

export function normalizeTitle(title: string, label?: string): string {
	const trimmed = title.trim();
	if (!trimmed) {
		throw new Error(t('valTitleEmpty').replace('{label}', label ?? t('valDefaultTitleLabel')));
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
		throw new Error(t('valDurationPositive'));
	}

	if (kind === 'event') {
		if (parentId !== null) {
			throw new Error(t('valEventCannotBeSubtask'));
		}
		if (scheduledDate === null || listId !== null) {
			throw new Error(t('valEventRequiresDate'));
		}
	}

	if (parentId !== null) {
		if (parentTask?.kind === 'event') {
			throw new Error(t('valEventNoSubtasks'));
		}
		if (parentTask && parentTask.parentId !== null) {
			throw new Error(t('valSubtaskMaxDepth'));
		}
		if (
			listId !== null ||
			scheduledDate !== null ||
			startMinute !== null ||
			linkedListId !== null ||
			linkedSpaceId !== null
		) {
			throw new Error(t('valSubtaskNoContainer'));
		}
		return;
	}

	const hasList = listId !== null;
	const hasDate = scheduledDate !== null;
	if (hasList === hasDate) {
		throw new Error(t('valRootTaskXor'));
	}

	if (linkedListId !== null && linkedSpaceId !== null) {
		throw new Error(t('valLinkedMutuallyExclusive'));
	}

	if ((linkedListId !== null || linkedSpaceId !== null) && !hasDate) {
		throw new Error(t('valLinkedRequiresDate'));
	}

	if (startMinute !== null) {
		if (!hasDate) {
			throw new Error(t('valStartMinuteRequiresDate'));
		}
		if (!Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1439) {
			throw new Error(t('valStartMinuteRange'));
		}
		if (durationMinutes === null || durationMinutes <= 0) {
			throw new Error(t('valStartMinuteRequiresDuration'));
		}
	}
}

import type { Task } from './types';

export interface BlockLayout {
	leftPct: number;
	widthPct: number;
	zIndex: number;
	isOverlapping: boolean;
	gapRightPx: number;
}

interface TimedItem {
	id: string;
	start: number;
	end: number;
}

interface PlacedItem {
	item: TimedItem;
	col: number;
	cascadeDepth: number;
	orderIndex: number;
}

const CASCADE_THRESHOLD_MIN = 30;
const MAX_CASCADE_DEPTH = 3;
const CASCADE_STEP_PCT = 5.5;
const BASE_Z_INDEX = 20;

/**
 * Computes Google Calendar-style organic overlap positioning for timed blocks in a single day.
 * - Blocks starting >= 30 min after an active block cascade slightly on top (preserving width).
 * - Blocks starting within 30 min of an active block split into side-by-side columns.
 */
export function computeBlockLayouts(blocks: Task[]): Map<string, BlockLayout> {
	const result = new Map<string, BlockLayout>();
	const items: TimedItem[] = [];

	for (const block of blocks) {
		if (block.startMinute === null) continue;
		const start = block.startMinute;
		const dur = block.durationMinutes && block.durationMinutes > 0 ? block.durationMinutes : 60;
		items.push({ id: block.id, start, end: start + dur });
	}

	if (items.length === 0) return result;

	// Earlier start first; for identical start times, longer duration first so shorter blocks layer on top.
	items.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || a.id.localeCompare(b.id));

	// Partition into connected overlap clusters.
	const clusters: TimedItem[][] = [];
	let currentCluster: TimedItem[] = [];
	let clusterEnd = -1;

	for (const item of items) {
		if (currentCluster.length === 0 || item.start < clusterEnd) {
			currentCluster.push(item);
			clusterEnd = Math.max(clusterEnd, item.end);
		} else {
			clusters.push(currentCluster);
			currentCluster = [item];
			clusterEnd = item.end;
		}
	}
	if (currentCluster.length > 0) {
		clusters.push(currentCluster);
	}

	for (const cluster of clusters) {
		if (cluster.length === 1) {
			result.set(cluster[0].id, {
				leftPct: 0,
				widthPct: 100,
				zIndex: BASE_Z_INDEX,
				isOverlapping: false,
				gapRightPx: 0
			});
			continue;
		}

		const columns: PlacedItem[][] = [];
		const placedItems: PlacedItem[] = [];

		for (let orderIndex = 0; orderIndex < cluster.length; orderIndex++) {
			const item = cluster[orderIndex];
			let assignedCol = -1;
			let cascadeDepth = 0;

			for (let c = 0; c < columns.length; c++) {
				const overlappingInCol = columns[c].filter((p) => p.item.end > item.start);
				const canCascade = overlappingInCol.every(
					(p) => item.start - p.item.start >= CASCADE_THRESHOLD_MIN
				);
				if (canCascade) {
					assignedCol = c;
					cascadeDepth =
						overlappingInCol.length === 0
							? 0
							: Math.min(MAX_CASCADE_DEPTH, Math.max(...overlappingInCol.map((p) => p.cascadeDepth)) + 1);
					break;
				}
			}

			if (assignedCol === -1) {
				assignedCol = columns.length;
				columns.push([]);
				cascadeDepth = 0;
			}

			const placed: PlacedItem = { item, col: assignedCol, cascadeDepth, orderIndex };
			columns[assignedCol].push(placed);
			placedItems.push(placed);
		}

		for (const placed of placedItems) {
			const overlappingPeers = placedItems.filter(
				(peer) =>
					peer.item.id !== placed.item.id &&
					peer.item.start < placed.item.end &&
					placed.item.start < peer.item.end
			);

			const localCols =
				overlappingPeers.length === 0
					? 1
					: Math.max(placed.col, ...overlappingPeers.map((p) => p.col)) + 1;

			const colWidthPct = 100 / localCols;
			const baseLeftPct = placed.col * colWidthPct;

			// Expand rightward into adjacent columns if no overlapping peer occupies them.
			let expandToCol = localCols;
			for (const peer of overlappingPeers) {
				if (peer.col > placed.col && peer.col < expandToCol) {
					expandToCol = peer.col;
				}
			}

			const rawWidthPct = (expandToCol - placed.col) * colWidthPct;
			const maxIndent = Math.max(0, rawWidthPct - 20);
			const indentPct = Math.min(placed.cascadeDepth * CASCADE_STEP_PCT, maxIndent);

			const leftPct = baseLeftPct + indentPct;
			let widthPct = rawWidthPct - indentPct;
			let gapRightPx = expandToCol < localCols ? 2 : 0;

			// Organic 2-column boost: when col 1 starts slightly after col 0, col 0 extends behind col 1
			// so its body fills the space naturally without leaving an awkward empty gap.
			if (localCols === 2 && placed.col === 0 && placed.cascadeDepth === 0) {
				const col1Peers = overlappingPeers.filter((p) => p.col === 1);
				if (col1Peers.length > 0 && col1Peers.every((p) => p.item.start > placed.item.start)) {
					widthPct = 82;
					gapRightPx = 0;
				}
			}

			result.set(placed.item.id, {
				leftPct,
				widthPct,
				zIndex: BASE_Z_INDEX + placed.orderIndex,
				isOverlapping: overlappingPeers.length > 0,
				gapRightPx
			});
		}
	}

	return result;
}

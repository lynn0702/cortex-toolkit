import { computed, nextTick, onBeforeUnmount, ref, type Ref } from 'vue';
import { ensureView, getView, type Character, type TraitSet } from './model.ts';

interface TraitRectEntry {
	index: number;
	rect: DOMRect;
}

export interface UseTraitDragOptions {
	traitSet: Ref<TraitSet>;
	character: Ref<Character>;
	submode: Ref<string | null | undefined>;
	printBlank: Ref<boolean | undefined>;
	updateCharacter: (character: Character) => void;
}

const DRAG_THRESHOLD_PX = 4;
const BESIDE_HORIZONTAL_DELTA_PX = 18;
const BESIDE_RIGHT_ZONE_RATIO = 0.52;

export function isMultiColumnTraitSet(ts: TraitSet | null | undefined): boolean {
	const view = getView(ts);
	if (!view) return false;
	if (Number(view.traitColumns) > 1) return true;
	const body = view.style?.body;
	return body === 'two-columns-compact' || body === 'two-columns-detailed';
}

export function reorderTraitArray<T>(
	items: T[],
	sourceIndex: number,
	targetIndex: number,
	placement: 'before' | 'after',
): number | null {
	if (sourceIndex < 0 || sourceIndex >= items.length) return null;
	if (targetIndex < 0 || targetIndex >= items.length) return null;
	if (sourceIndex === targetIndex) return null;
	const adjustedTarget = targetIndex > sourceIndex ? targetIndex - 1 : targetIndex;
	const insertAt = placement === 'after' ? adjustedTarget + 1 : adjustedTarget;
	if (insertAt === sourceIndex) return null;
	const [moved] = items.splice(sourceIndex, 1);
	items.splice(insertAt, 0, moved);
	return insertAt;
}

export function useTraitDrag(options: UseTraitDragOptions) {
	const { traitSet, character, submode, printBlank, updateCharacter } = options;

	const listEl = ref<HTMLElement | null>(null);
	const liveAnnouncement = ref('');

	const dragIndex = ref<number | null>(null);
	const dragOffset = ref({ x: 0, y: 0 });
	const dropMode = ref<'reorder' | 'beside' | null>(null);
	const dropTargetIndex = ref<number | null>(null);
	const dropPlacement = ref<'before' | 'after' | null>(null);

	let activePointerId: number | null = null;
	let activeHandle: HTMLElement | null = null;
	let pendingIndex: number | null = null;
	let startX = 0;
	let startY = 0;
	let hasExceededThreshold = false;
	let siblingRects: TraitRectEntry[] = [];
	let announceTimer: ReturnType<typeof setTimeout> | null = null;

	const canPromoteToTwoColumns = computed(() => {
		const traits = traitSet.value?.traits;
		return Array.isArray(traits) && traits.length >= 2 && !isMultiColumnTraitSet(traitSet.value);
	});

	function announce(message: string) {
		liveAnnouncement.value = '';
		if (announceTimer) clearTimeout(announceTimer);
		announceTimer = setTimeout(() => {
			liveAnnouncement.value = message;
		}, 40);
	}

	function snapshotSiblingRects(): TraitRectEntry[] {
		const container = listEl.value;
		if (!container) return [];
		const nodes = Array.from(container.querySelectorAll<HTMLElement>(':scope > .trait[data-trait-index]'));
		const entries: TraitRectEntry[] = [];
		for (const el of nodes) {
			const idx = Number(el.dataset.traitIndex);
			if (!Number.isInteger(idx)) continue;
			entries.push({ index: idx, rect: el.getBoundingClientRect() });
		}
		return entries;
	}

	function updateDropTarget(clientX: number, clientY: number, dx: number) {
		const srcIdx = pendingIndex;
		if (srcIdx === null) return;
		const others = siblingRects.filter((entry) => entry.index !== srcIdx);
		if (!others.length) {
			dropMode.value = null;
			dropTargetIndex.value = null;
			dropPlacement.value = null;
			return;
		}

		// Check side-by-side 2-column promotion when currently single-column
		if (canPromoteToTwoColumns.value && dx >= BESIDE_HORIZONTAL_DELTA_PX) {
			const besideHit = others.find(
				({ rect }) =>
					clientY >= rect.top - 6 &&
					clientY <= rect.bottom + 6 &&
					clientX >= rect.left + rect.width * BESIDE_RIGHT_ZONE_RATIO,
			);
			if (besideHit) {
				dropMode.value = 'beside';
				dropTargetIndex.value = besideHit.index;
				dropPlacement.value = null;
				return;
			}
		}

		// Multi-column grid reorder vs single-column vertical reorder
		if (isMultiColumnTraitSet(traitSet.value)) {
			let best: TraitRectEntry | null = null;
			let bestDist = Infinity;
			for (const entry of others) {
				const cx = entry.rect.left + entry.rect.width / 2;
				const cy = entry.rect.top + entry.rect.height / 2;
				const dist = (clientX - cx) ** 2 + (clientY - cy) ** 2;
				if (dist < bestDist) {
					bestDist = dist;
					best = entry;
				}
			}
			if (best) {
				const placement: 'before' | 'after' = clientX < best.rect.left + best.rect.width / 2 ? 'before' : 'after';
				const adjustedTarget = best.index > srcIdx ? best.index - 1 : best.index;
				const insertAt = placement === 'after' ? adjustedTarget + 1 : adjustedTarget;
				if (insertAt === srcIdx) {
					dropMode.value = null;
					dropTargetIndex.value = null;
					dropPlacement.value = null;
					return;
				}
				dropMode.value = 'reorder';
				dropTargetIndex.value = best.index;
				dropPlacement.value = placement;
			}
			return;
		}

		// Single-column vertical midpoint comparison
		let targetEntry: TraitRectEntry | null = null;
		let placement: 'before' | 'after' = 'after';
		for (const entry of others) {
			const midY = entry.rect.top + entry.rect.height / 2;
			if (clientY < midY) {
				targetEntry = entry;
				placement = 'before';
				break;
			}
		}
		if (!targetEntry) {
			targetEntry = others[others.length - 1];
			placement = 'after';
		}

		const adjustedTarget = targetEntry.index > srcIdx ? targetEntry.index - 1 : targetEntry.index;
		const insertAt = placement === 'after' ? adjustedTarget + 1 : adjustedTarget;
		if (insertAt === srcIdx) {
			dropMode.value = null;
			dropTargetIndex.value = null;
			dropPlacement.value = null;
			return;
		}

		dropMode.value = 'reorder';
		dropTargetIndex.value = targetEntry.index;
		dropPlacement.value = placement;
	}

	function cleanupDrag() {
		if (activeHandle && activePointerId !== null) {
			try {
				if (activeHandle.hasPointerCapture(activePointerId)) {
					activeHandle.releasePointerCapture(activePointerId);
				}
			} catch {
				// Pointer already released
			}
		}
		activePointerId = null;
		activeHandle = null;
		pendingIndex = null;
		hasExceededThreshold = false;
		siblingRects = [];
		dragIndex.value = null;
		dragOffset.value = { x: 0, y: 0 };
		dropMode.value = null;
		dropTargetIndex.value = null;
		dropPlacement.value = null;
		document.documentElement.classList.remove('is-dragging-trait');
		window.removeEventListener('keydown', onEscapeKeyDown);
	}

	function onEscapeKeyDown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		cleanupDrag();
		announce('Trait reorder cancelled');
	}

	function onDragHandlePointerDown(originalIndex: number | null | undefined, event: PointerEvent) {
		if (submode.value !== 'edit' || printBlank.value) return;
		if (typeof originalIndex !== 'number') return;
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		if (activePointerId !== null) return;

		const handle = event.currentTarget as HTMLElement | null;
		if (!handle) return;

		event.stopPropagation();
		activePointerId = event.pointerId;
		activeHandle = handle;
		pendingIndex = originalIndex;
		startX = event.clientX;
		startY = event.clientY;
		hasExceededThreshold = false;
		siblingRects = snapshotSiblingRects();

		try {
			handle.setPointerCapture(event.pointerId);
		} catch {
			// Fallback if capture unavailable
		}
		window.addEventListener('keydown', onEscapeKeyDown);
	}

	function onDragHandlePointerMove(event: PointerEvent) {
		if (activePointerId === null || event.pointerId !== activePointerId) return;
		if (pendingIndex === null) return;

		const dx = event.clientX - startX;
		const dy = event.clientY - startY;

		if (!hasExceededThreshold) {
			if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
			hasExceededThreshold = true;
			dragIndex.value = pendingIndex;
			document.documentElement.classList.add('is-dragging-trait');
		}

		event.preventDefault();
		dragOffset.value = { x: dx, y: dy };
		updateDropTarget(event.clientX, event.clientY, dx);
	}

	function commitDrop() {
		const srcIdx = dragIndex.value;
		const mode = dropMode.value;
		const targetIdx = dropTargetIndex.value;
		const placement = dropPlacement.value;
		const traits = traitSet.value?.traits;

		if (srcIdx === null || !Array.isArray(traits) || !mode || targetIdx === null) return;

		const movedName = traits[srcIdx]?.name || 'Trait';
		const targetName = traits[targetIdx]?.name || 'Trait';

		if (mode === 'beside') {
			const view = ensureView(traitSet.value);
			view.traitColumns = 2;
			reorderTraitArray(traits, srcIdx, targetIdx, 'after');
			updateCharacter(character.value);
			announce(`Placed ${movedName} beside ${targetName} in 2 columns`);
			return;
		}

		if (mode === 'reorder' && placement) {
			const newIdx = reorderTraitArray(traits, srcIdx, targetIdx, placement);
			if (newIdx !== null) {
				updateCharacter(character.value);
				announce(`Moved ${movedName} to position ${newIdx + 1}`);
			}
		}
	}

	function onDragHandlePointerUp(event: PointerEvent) {
		if (activePointerId === null || event.pointerId !== activePointerId) return;
		if (hasExceededThreshold) {
			commitDrop();
		}
		cleanupDrag();
	}

	function onDragHandlePointerCancel(event: PointerEvent) {
		if (activePointerId === null || event.pointerId !== activePointerId) return;
		cleanupDrag();
	}

	function onDragHandleLostCapture(event: PointerEvent) {
		if (activePointerId === null || event.pointerId !== activePointerId) return;
		cleanupDrag();
	}

	function refocusHandleAt(index: number) {
		nextTick(() => {
			const btn = listEl.value?.querySelector<HTMLElement>(
				`:scope > .trait[data-trait-index="${index}"] .trait-drag-handle`,
			);
			btn?.focus({ preventScroll: true });
		});
	}

	function onDragHandleKeyDown(originalIndex: number | null | undefined, event: KeyboardEvent) {
		if (submode.value !== 'edit' || printBlank.value) return;
		if (typeof originalIndex !== 'number') return;
		const traits = traitSet.value?.traits;
		if (!Array.isArray(traits) || traits.length < 2) return;

		const traitName = traits[originalIndex]?.name || 'Trait';

		if (event.key === 'ArrowUp' && originalIndex > 0) {
			event.preventDefault();
			const newIdx = reorderTraitArray(traits, originalIndex, originalIndex - 1, 'before');
			if (newIdx !== null) {
				updateCharacter(character.value);
				refocusHandleAt(newIdx);
				announce(`Moved ${traitName} to position ${newIdx + 1}`);
			}
			return;
		}

		if (event.key === 'ArrowDown' && originalIndex < traits.length - 1) {
			event.preventDefault();
			const newIdx = reorderTraitArray(traits, originalIndex, originalIndex + 1, 'after');
			if (newIdx !== null) {
				updateCharacter(character.value);
				refocusHandleAt(newIdx);
				announce(`Moved ${traitName} to position ${newIdx + 1}`);
			}
			return;
		}

		if (event.key === 'ArrowRight' && canPromoteToTwoColumns.value) {
			event.preventDefault();
			const view = ensureView(traitSet.value);
			view.traitColumns = 2;
			updateCharacter(character.value);
			refocusHandleAt(originalIndex);
			announce('Switched set to 2 columns');
			return;
		}

		if (event.key === 'ArrowLeft' && isMultiColumnTraitSet(traitSet.value)) {
			event.preventDefault();
			const view = ensureView(traitSet.value);
			delete view.traitColumns;
			if (view.style?.body === 'two-columns-compact' || view.style?.body === 'two-columns-detailed') {
				view.style.body = 'default';
			}
			updateCharacter(character.value);
			refocusHandleAt(originalIndex);
			announce('Switched set to 1 column');
		}
	}

	function dragStyle(originalIndex: number | null | undefined): Record<string, string> | undefined {
		if (dragIndex.value === null || originalIndex !== dragIndex.value) return undefined;
		return {
			'--drag-x': `${dragOffset.value.x}px`,
			'--drag-y': `${dragOffset.value.y}px`,
		};
	}

	function isDraggingTrait(originalIndex: number | null | undefined): boolean {
		return dragIndex.value !== null && originalIndex === dragIndex.value;
	}

	function isDropBefore(originalIndex: number | null | undefined): boolean {
		return dropMode.value === 'reorder' && dropPlacement.value === 'before' && dropTargetIndex.value === originalIndex;
	}

	function isDropAfter(originalIndex: number | null | undefined): boolean {
		return dropMode.value === 'reorder' && dropPlacement.value === 'after' && dropTargetIndex.value === originalIndex;
	}

	function isDropBeside(originalIndex: number | null | undefined): boolean {
		return dropMode.value === 'beside' && dropTargetIndex.value === originalIndex;
	}

	onBeforeUnmount(() => {
		if (announceTimer) clearTimeout(announceTimer);
		cleanupDrag();
	});

	return {
		listEl,
		liveAnnouncement,
		dragIndex,
		dropMode,
		canPromoteToTwoColumns,
		dragStyle,
		isDraggingTrait,
		isDropBefore,
		isDropAfter,
		isDropBeside,
		onDragHandlePointerDown,
		onDragHandlePointerMove,
		onDragHandlePointerUp,
		onDragHandlePointerCancel,
		onDragHandleLostCapture,
		onDragHandleKeyDown,
	};
}

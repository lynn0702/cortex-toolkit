import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type PointerEvent as ReactPointerEvent,
} from 'react';
import { ensureView, getView, type Character, type TraitSet } from '@engine/model.ts';

interface TraitRectEntry {
	index: number;
	rect: DOMRect;
}

export interface UseTraitDragOptions {
	traitSet: TraitSet | undefined;
	traitSetIndex?: number;
	character: Character;
	submode: string | null | undefined;
	printBlank: boolean | undefined;
	onUpdateCharacter: (character: Character) => void;
}

const DRAG_THRESHOLD_PX = 4;
const BESIDE_HORIZONTAL_DELTA_PX = 18;
const BESIDE_RIGHT_ZONE_RATIO = 0.52;

export function isMultiColumnTraitSet(ts: TraitSet | null | undefined): boolean {
	const view = getView(ts);
	if (!view) return false;
	const body = view.style?.body;
	if (body === 'pill-grid') return Number(view.traitColumns) !== 1;
	if (Number(view.traitColumns) > 1) return true;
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
	const optionsRef = useRef(options);
	optionsRef.current = options;

	const listElRef = useRef<HTMLElement | null>(null);
	const [liveAnnouncement, setLiveAnnouncement] = useState('');

	const [dragIndex, setDragIndexState] = useState<number | null>(null);
	const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
	const [dropMode, setDropModeState] = useState<'reorder' | 'beside' | null>(null);
	const [dropTargetIndex, setDropTargetIndexState] = useState<number | null>(null);
	const [dropPlacement, setDropPlacementState] = useState<'before' | 'after' | null>(null);
	const [pendingRefocus, setPendingRefocus] = useState<{ index: number; tick: number } | null>(null);

	const dragIndexRef = useRef<number | null>(null);
	const dropModeRef = useRef<'reorder' | 'beside' | null>(null);
	const dropTargetIndexRef = useRef<number | null>(null);
	const dropPlacementRef = useRef<'before' | 'after' | null>(null);

	const activePointerIdRef = useRef<number | null>(null);
	const activeHandleRef = useRef<HTMLElement | null>(null);
	const pendingIndexRef = useRef<number | null>(null);
	const startXRef = useRef(0);
	const startYRef = useRef(0);
	const hasExceededThresholdRef = useRef(false);
	const siblingRectsRef = useRef<TraitRectEntry[]>([]);
	const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const setDragIndexSync = useCallback((next: number | null) => {
		dragIndexRef.current = next;
		setDragIndexState(next);
	}, []);

	const setDropTargetSync = useCallback(
		(mode: 'reorder' | 'beside' | null, targetIdx: number | null, placement: 'before' | 'after' | null) => {
			dropModeRef.current = mode;
			dropTargetIndexRef.current = targetIdx;
			dropPlacementRef.current = placement;
			setDropModeState(mode);
			setDropTargetIndexState(targetIdx);
			setDropPlacementState(placement);
		},
		[],
	);

	const canPromoteToTwoColumns =
		Array.isArray(options.traitSet?.traits) &&
		options.traitSet.traits.length >= 2 &&
		!isMultiColumnTraitSet(options.traitSet);

	const announce = useCallback((message: string) => {
		setLiveAnnouncement('');
		if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
		announceTimerRef.current = setTimeout(() => {
			setLiveAnnouncement(message);
		}, 40);
	}, []);

	const snapshotSiblingRects = useCallback((): TraitRectEntry[] => {
		const container = listElRef.current;
		if (!container) return [];
		const nodes = Array.from(container.querySelectorAll<HTMLElement>(':scope > .trait[data-trait-index]'));
		const entries: TraitRectEntry[] = [];
		for (const el of nodes) {
			const idx = Number(el.dataset.traitIndex);
			if (!Number.isInteger(idx)) continue;
			entries.push({ index: idx, rect: el.getBoundingClientRect() });
		}
		return entries;
	}, []);

	const resolveTargetTraitSetIndex = useCallback((char: Character, ts: TraitSet | undefined): number => {
		const optIdx = optionsRef.current.traitSetIndex;
		if (typeof optIdx === 'number' && char.traitSets?.[optIdx]) return optIdx;
		if (!ts || !Array.isArray(char.traitSets)) return -1;
		const byRef = char.traitSets.indexOf(ts);
		if (byRef !== -1) return byRef;
		if (ts.id) return char.traitSets.findIndex((item) => item?.id === ts.id);
		return -1;
	}, []);

	const updateDropTarget = useCallback(
		(clientX: number, clientY: number, dx: number) => {
			const srcIdx = pendingIndexRef.current;
			if (srcIdx === null) return;
			const others = siblingRectsRef.current.filter((entry) => entry.index !== srcIdx);
			if (!others.length) {
				setDropTargetSync(null, null, null);
				return;
			}

			const curSet = optionsRef.current.traitSet;
			const canPromote = Array.isArray(curSet?.traits) && curSet.traits.length >= 2 && !isMultiColumnTraitSet(curSet);

			// Check side-by-side 2-column promotion when currently single-column
			if (canPromote && dx >= BESIDE_HORIZONTAL_DELTA_PX) {
				const besideHit = others.find(
					({ rect }) =>
						clientY >= rect.top - 6 &&
						clientY <= rect.bottom + 6 &&
						clientX >= rect.left + rect.width * BESIDE_RIGHT_ZONE_RATIO,
				);
				if (besideHit) {
					setDropTargetSync('beside', besideHit.index, null);
					return;
				}
			}

			// Multi-column grid reorder vs single-column vertical reorder
			if (isMultiColumnTraitSet(curSet)) {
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
						setDropTargetSync(null, null, null);
						return;
					}
					setDropTargetSync('reorder', best.index, placement);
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
				setDropTargetSync(null, null, null);
				return;
			}

			setDropTargetSync('reorder', targetEntry.index, placement);
		},
		[setDropTargetSync],
	);

	const onEscapeKeyDownRef = useRef<(event: KeyboardEvent) => void>(() => {});

	const cleanupDrag = useCallback(() => {
		const handle = activeHandleRef.current;
		const pointerId = activePointerIdRef.current;
		if (handle && pointerId !== null) {
			try {
				if (handle.hasPointerCapture(pointerId)) {
					handle.releasePointerCapture(pointerId);
				}
			} catch {
				// Pointer already released
			}
		}
		activePointerIdRef.current = null;
		activeHandleRef.current = null;
		pendingIndexRef.current = null;
		hasExceededThresholdRef.current = false;
		siblingRectsRef.current = [];
		setDragIndexSync(null);
		setDragOffset({ x: 0, y: 0 });
		setDropTargetSync(null, null, null);
		if (typeof document !== 'undefined') {
			document.documentElement.classList.remove('is-dragging-trait');
		}
		if (typeof window !== 'undefined') {
			window.removeEventListener('keydown', onEscapeKeyDownRef.current);
		}
	}, [setDragIndexSync, setDropTargetSync]);

	onEscapeKeyDownRef.current = (event: KeyboardEvent) => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		cleanupDrag();
		announce('Trait reorder cancelled');
	};

	const onDragHandlePointerDown = useCallback(
		(originalIndex: number | null | undefined, event: PointerEvent | ReactPointerEvent<HTMLElement>) => {
			const opts = optionsRef.current;
			if (opts.submode !== 'edit' || opts.printBlank) return;
			if (typeof originalIndex !== 'number') return;
			if (event.pointerType === 'mouse' && event.button !== 0) return;
			if (activePointerIdRef.current !== null) return;

			const handle = event.currentTarget as HTMLElement | null;
			if (!handle) return;

			event.stopPropagation();
			activePointerIdRef.current = event.pointerId;
			activeHandleRef.current = handle;
			pendingIndexRef.current = originalIndex;
			startXRef.current = event.clientX;
			startYRef.current = event.clientY;
			hasExceededThresholdRef.current = false;
			siblingRectsRef.current = snapshotSiblingRects();

			try {
				handle.setPointerCapture(event.pointerId);
			} catch {
				// Fallback if capture unavailable
			}
			window.addEventListener('keydown', onEscapeKeyDownRef.current);
		},
		[snapshotSiblingRects],
	);

	const onDragHandlePointerMove = useCallback(
		(event: PointerEvent | ReactPointerEvent<HTMLElement>) => {
			if (activePointerIdRef.current === null || event.pointerId !== activePointerIdRef.current) return;
			if (pendingIndexRef.current === null) return;

			const dx = event.clientX - startXRef.current;
			const dy = event.clientY - startYRef.current;

			if (!hasExceededThresholdRef.current) {
				if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
				hasExceededThresholdRef.current = true;
				setDragIndexSync(pendingIndexRef.current);
				document.documentElement.classList.add('is-dragging-trait');
			}

			event.preventDefault();
			setDragOffset({ x: dx, y: dy });
			updateDropTarget(event.clientX, event.clientY, dx);
		},
		[setDragIndexSync, updateDropTarget],
	);

	const commitDrop = useCallback(() => {
		const srcIdx = dragIndexRef.current;
		const mode = dropModeRef.current;
		const targetIdx = dropTargetIndexRef.current;
		const placement = dropPlacementRef.current;
		const opts = optionsRef.current;
		const setIdx = resolveTargetTraitSetIndex(opts.character, opts.traitSet);
		if (setIdx === -1) return;

		const nextChar = structuredClone(opts.character);
		const nextSet = nextChar.traitSets?.[setIdx];
		const traits = nextSet?.traits;

		if (srcIdx === null || !Array.isArray(traits) || !mode || targetIdx === null) return;

		const movedName = traits[srcIdx]?.name || 'Trait';
		const targetName = traits[targetIdx]?.name || 'Trait';

		if (mode === 'beside') {
			const view = ensureView(nextSet);
			view.traitColumns = 2;
			reorderTraitArray(traits, srcIdx, targetIdx, 'after');
			optionsRef.current = { ...opts, character: nextChar, traitSet: nextSet };
			opts.onUpdateCharacter(nextChar);
			announce(`Placed ${movedName} beside ${targetName} in 2 columns`);
			return;
		}

		if (mode === 'reorder' && placement) {
			const newIdx = reorderTraitArray(traits, srcIdx, targetIdx, placement);
			if (newIdx !== null) {
				optionsRef.current = { ...opts, character: nextChar, traitSet: nextSet };
				opts.onUpdateCharacter(nextChar);
				announce(`Moved ${movedName} to position ${newIdx + 1}`);
			}
		}
	}, [announce, resolveTargetTraitSetIndex]);

	const onDragHandlePointerUp = useCallback(
		(event: PointerEvent | ReactPointerEvent<HTMLElement>) => {
			if (activePointerIdRef.current === null || event.pointerId !== activePointerIdRef.current) return;
			if (hasExceededThresholdRef.current) {
				commitDrop();
			}
			cleanupDrag();
		},
		[cleanupDrag, commitDrop],
	);

	const onDragHandlePointerCancel = useCallback(
		(event: PointerEvent | ReactPointerEvent<HTMLElement>) => {
			if (activePointerIdRef.current === null || event.pointerId !== activePointerIdRef.current) return;
			cleanupDrag();
		},
		[cleanupDrag],
	);

	const onDragHandleLostCapture = useCallback(
		(event: PointerEvent | ReactPointerEvent<HTMLElement>) => {
			if (activePointerIdRef.current === null || event.pointerId !== activePointerIdRef.current) return;
			cleanupDrag();
		},
		[cleanupDrag],
	);

	const refocusHandleAt = useCallback((index: number) => {
		setPendingRefocus((prev) => ({ index, tick: (prev?.tick ?? 0) + 1 }));
	}, []);

	useEffect(() => {
		if (!pendingRefocus) return;
		const btn = listElRef.current?.querySelector<HTMLElement>(
			`:scope > .trait[data-trait-index="${pendingRefocus.index}"] .trait-drag-handle`,
		);
		btn?.focus({ preventScroll: true });
	}, [pendingRefocus]);

	const onDragHandleKeyDown = useCallback(
		(originalIndex: number | null | undefined, event: KeyboardEvent | ReactKeyboardEvent<HTMLElement>) => {
			const opts = optionsRef.current;
			if (opts.submode !== 'edit' || opts.printBlank) return;
			if (typeof originalIndex !== 'number') return;
			const setIdx = resolveTargetTraitSetIndex(opts.character, opts.traitSet);
			if (setIdx === -1) return;
			const curTraits = opts.character.traitSets?.[setIdx]?.traits;
			if (!Array.isArray(curTraits) || curTraits.length < 2) return;

			const traitName = curTraits[originalIndex]?.name || 'Trait';

			if (event.key === 'ArrowUp' && originalIndex > 0) {
				event.preventDefault();
				const nextChar = structuredClone(opts.character);
				const nextSet = nextChar.traitSets[setIdx];
				const traits = nextSet.traits;
				const newIdx = reorderTraitArray(traits, originalIndex, originalIndex - 1, 'before');
				if (newIdx !== null) {
					optionsRef.current = { ...opts, character: nextChar, traitSet: nextSet };
					opts.onUpdateCharacter(nextChar);
					refocusHandleAt(newIdx);
					announce(`Moved ${traitName} to position ${newIdx + 1}`);
				}
				return;
			}

			if (event.key === 'ArrowDown' && originalIndex < curTraits.length - 1) {
				event.preventDefault();
				const nextChar = structuredClone(opts.character);
				const nextSet = nextChar.traitSets[setIdx];
				const traits = nextSet.traits;
				const newIdx = reorderTraitArray(traits, originalIndex, originalIndex + 1, 'after');
				if (newIdx !== null) {
					optionsRef.current = { ...opts, character: nextChar, traitSet: nextSet };
					opts.onUpdateCharacter(nextChar);
					refocusHandleAt(newIdx);
					announce(`Moved ${traitName} to position ${newIdx + 1}`);
				}
				return;
			}

			if (event.key === 'ArrowRight' && !isMultiColumnTraitSet(opts.traitSet)) {
				event.preventDefault();
				const nextChar = structuredClone(opts.character);
				const nextSet = nextChar.traitSets[setIdx];
				const view = ensureView(nextSet);
				view.traitColumns = 2;
				optionsRef.current = { ...opts, character: nextChar, traitSet: nextSet };
				opts.onUpdateCharacter(nextChar);
				refocusHandleAt(originalIndex);
				announce('Switched set to 2 columns');
				return;
			}

			if (event.key === 'ArrowLeft' && isMultiColumnTraitSet(opts.traitSet)) {
				event.preventDefault();
				const nextChar = structuredClone(opts.character);
				const nextSet = nextChar.traitSets[setIdx];
				const view = ensureView(nextSet);
				if (view.style?.body === 'pill-grid') {
					view.traitColumns = 1;
				} else {
					delete view.traitColumns;
					if (view.style?.body === 'two-columns-compact' || view.style?.body === 'two-columns-detailed') {
						view.style.body = 'default';
					}
				}
				optionsRef.current = { ...opts, character: nextChar, traitSet: nextSet };
				opts.onUpdateCharacter(nextChar);
				refocusHandleAt(originalIndex);
				announce('Switched set to 1 column');
			}
		},
		[announce, refocusHandleAt, resolveTargetTraitSetIndex],
	);

	const dragStyle = useCallback(
		(originalIndex: number | null | undefined): Record<string, string> | undefined => {
			if (dragIndex === null || originalIndex !== dragIndex) return undefined;
			return {
				'--drag-x': `${dragOffset.x}px`,
				'--drag-y': `${dragOffset.y}px`,
			};
		},
		[dragIndex, dragOffset.x, dragOffset.y],
	);

	const isDraggingTrait = useCallback(
		(originalIndex: number | null | undefined): boolean => {
			return dragIndex !== null && originalIndex === dragIndex;
		},
		[dragIndex],
	);

	const isDropBefore = useCallback(
		(originalIndex: number | null | undefined): boolean => {
			return dropMode === 'reorder' && dropPlacement === 'before' && dropTargetIndex === originalIndex;
		},
		[dropMode, dropPlacement, dropTargetIndex],
	);

	const isDropAfter = useCallback(
		(originalIndex: number | null | undefined): boolean => {
			return dropMode === 'reorder' && dropPlacement === 'after' && dropTargetIndex === originalIndex;
		},
		[dropMode, dropPlacement, dropTargetIndex],
	);

	const isDropBeside = useCallback(
		(originalIndex: number | null | undefined): boolean => {
			return dropMode === 'beside' && dropTargetIndex === originalIndex;
		},
		[dropMode, dropTargetIndex],
	);

	useEffect(() => {
		return () => {
			if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
			cleanupDrag();
		};
	}, [cleanupDrag]);

	return {
		listElRef,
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

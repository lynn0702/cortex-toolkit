import {
	useEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
	type TouchEvent as ReactTouchEvent,
} from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import { getView } from '@engine/model.ts';
import { formatPct, parsePct, partsGrid } from '@engine/sheet-grid.ts';
import { useTraitSetEditor } from '@/hooks/useTraitSetEditor.tsx';
import { cn } from '@/lib/utils';

const STANDARD_PART_CHIPS: ReadonlyArray<{ key: string; label: string }> = [
	{ key: 'name', label: 'Name' },
	{ key: 'rating', label: 'Rating' },
	{ key: 'description', label: 'Description' },
	{ key: 'block', label: 'SFX' },
	{ key: 'badge', label: 'Badge' },
	{ key: 'track', label: 'Track' },
	{ key: 'subtraits', label: 'Subtraits' },
];

const PART_TITLES: Record<string, string> = {
	name: 'Name',
	rating: 'Rating',
	description: 'Description',
	badge: 'Badge',
	block: 'Block',
	subtraits: 'Subtraits',
	trackLabel: 'Track Label',
	track: 'Track',
};

const NON_ROW = ['pips'] as const;
const ROW_H = 30;
const TOP_ZONE = 34;
const SIDE_ZONE = 48;

const snapPct = (n: number) => Math.round(n * 2) / 2;

export function TraitSetEditorRowMini() {
	const {
		traitSet,
		effectivePartCells,
		setPartCell,
		removePartCell,
		hasCustomParts,
		partPreview,
		setPartPreview,
		headerMode,
		setHeaderMode,
		headerAlign,
		setHeaderAlign,
		imageWidth,
		setImageWidth,
		imageHeight,
		setImageHeight,
		imageLayout,
		branchShares,
		setBranchShare,
		activePartKeys,
		togglePartCell,
		getPartMarker,
		setPartMarker,
		addChildPartSlot,
	} = useTraitSetEditor();

	const [selectedPartKey, setSelectedPartKey] = useState<string | null>(null);
	useEffect(() => {
		if (selectedPartKey && !activePartKeys.has(selectedPartKey)) {
			setSelectedPartKey(null);
		}
	}, [activePartKeys, selectedPartKey]);

	const [showChildForm, setShowChildForm] = useState(false);
	const [childNoun, setChildNoun] = useState('');
	const [childKind, setChildKind] = useState<'both' | 'label' | 'rating'>('both');
	const [childRatingType, setChildRatingType] = useState<'Pip' | 'Die' | 'Counter'>('Pip');

	const [imageDrag, setImageDrag] = useState<{ width: number; height: number } | null>(null);
	const imageDragRef = useRef<{ width: number; height: number } | null>(null);

	const [branchDrag, setBranchDrag] = useState<{
		leftKey: 'left' | 'center';
		rightKey: 'center' | 'right';
		left: number;
		center: number;
		right: number;
	} | null>(null);
	const branchDragRef = useRef<{
		leftKey: 'left' | 'center';
		rightKey: 'center' | 'right';
		left: number;
		center: number;
		right: number;
	} | null>(null);

	const [headerDrag, setHeaderDrag] = useState<{
		dx: number;
		dy: number;
		zone: 'top' | 'bottom' | 'side' | null;
		third: 'left' | 'center' | 'right';
	} | null>(null);
	const headerDragRef = useRef<{
		dx: number;
		dy: number;
		zone: 'top' | 'bottom' | 'side' | null;
		third: 'left' | 'center' | 'right';
	} | null>(null);

	const partPreviewRef = useRef(partPreview);
	partPreviewRef.current = partPreview;

	const rootElRef = useRef<HTMLDivElement | null>(null);
	const imageHostElRef = useRef<HTMLDivElement | null>(null);
	const sectionElRef = useRef<HTMLDivElement | null>(null);
	const dragCleanupRef = useRef<(() => void) | null>(null);

	useEffect(() => {
		return () => {
			dragCleanupRef.current?.();
			dragCleanupRef.current = null;
			setPartPreview(null);
		};
	}, [setPartPreview]);

	function isPartChipActive(key: string): boolean {
		if (key === 'track') return activePartKeys.has('track') || activePartKeys.has('trackLabel');
		return activePartKeys.has(key);
	}

	const activeChildPartKeys = useMemo(
		() => Array.from(activePartKeys).filter((k) => k.startsWith('child:')),
		[activePartKeys],
	);

	function submitChildPart() {
		const n = childNoun.trim();
		if (!n) return;
		addChildPartSlot(n, childKind, childRatingType);
		setChildNoun('');
		setShowChildForm(false);
	}

	const selectedMarker = selectedPartKey ? getPartMarker(selectedPartKey) : null;

	function partOwnerNoun(key: string): string {
		const setNoun = traitSet?.noun || traitSet?.name || 'Trait';
		const trackNoun = characterCurioFunctions.getTrackLabel(traitSet);
		if (key === 'trackLabel' || key === 'track') return trackNoun;
		if (key.startsWith('child:')) {
			const segs = key.slice(6).split(':');
			return segs[0] || 'Subtrait';
		}
		if (key === 'subtraits') {
			let sNoun = 'Subtrait';
			for (const t of traitSet?.traits || []) {
				for (const sub of characterCurioFunctions.ratedSubtraits(t, traitSet)) {
					const cand = (sub?.noun || sub?.name || '').trim();
					if (cand && cand.toLowerCase() !== trackNoun.toLowerCase()) {
						sNoun = cand;
						break;
					}
				}
				if (sNoun !== 'Subtrait') break;
			}
			return sNoun;
		}
		return setNoun;
	}

	function partBoxLabel(key: string): string {
		const owner = partOwnerNoun(key);
		if (key === 'trackLabel') return `${owner} · Label`;
		if (key === 'track') return `${owner} · Rating`;
		if (key.startsWith('child:')) {
			const segs = key.slice(6).split(':');
			const cKind = segs[1] === 'rating' ? 'Rating' : 'Label';
			return `${owner} · ${cKind}`;
		}
		if (key === 'subtraits') {
			return `${owner} · Subtraits`;
		}
		return `${owner} · ${PART_TITLES[key] || key}`;
	}

	const bodyOf = getView(traitSet)?.style?.body;
	const isBranchBody = bodyOf === 'subtrait-columns';
	const isNonRowBody = typeof bodyOf === 'string' && (NON_ROW as readonly string[]).includes(bodyOf);
	const isImageBody = bodyOf === 'image';

	const imageWidthPct = parsePct(imageWidth) ?? 100;
	const imageHeightPx = useMemo(() => {
		const m = String(imageHeight ?? '').match(/^(\d+(?:\.\d+)?)(?:px)?$/);
		return m ? Number(m[1]) : 140;
	}, [imageHeight]);

	const boxes = useMemo(() => {
		const eff = effectivePartCells.map((c) => {
			if (partPreview && partPreview.key === c.key) {
				const p = partPreview;
				return { key: c.key, left: p.left, width: p.width, top: p.top, height: p.height, implicit: false };
			}
			return { key: c.key, left: c.left, width: c.width, top: c.top, height: c.height, implicit: Boolean(c.implicit) };
		});
		const map: Record<string, { left: string; top: number; width: string; height: number }> = {};
		for (const b of eff) {
			map[b.key] = { left: formatPct(b.left), top: b.top, width: formatPct(b.width), height: b.height };
		}
		const grid = partsGrid(map);
		let rows = 1;
		for (const b of eff) {
			rows = Math.max(rows, b.top + b.height);
		}
		return { boxes: eff, grid, rows };
	}, [effectivePartCells, partPreview]);

	const showGenericBoxes = !isBranchBody && boxes.boxes.length > 0;

	const gridTemplate = useMemo(() => {
		const cols = boxes.grid?.columns?.length ? boxes.grid.columns : [100];
		return cols.map((c: number) => `${Math.round(c * 1000) / 1000}%`).join(' ');
	}, [boxes.grid]);

	function cellPlaceStyle(key: string): CSSProperties | undefined {
		const cell = boxes.grid?.cells?.[key];
		if (!cell) return undefined;
		return {
			gridColumn: `${cell.col} / span ${cell.span}`,
			gridRow: `${cell.row} / span ${cell.rowSpan}`,
			minWidth: 0,
		};
	}

	function startImageDrag(event: ReactMouseEvent | ReactTouchEvent, mode: 'w' | 'h') {
		event.preventDefault();
		event.stopPropagation();
		const host = imageHostElRef.current;
		if (!host) return;
		const hostW = host.getBoundingClientRect().width || 1;
		const startX = 'clientX' in event ? event.clientX : event.touches[0].clientX;
		const startY = 'clientY' in event ? event.clientY : event.touches[0].clientY;
		const baseW = imageWidthPct;
		const baseH = imageHeightPx;
		let moved = false;

		const onMove = (e: MouseEvent | TouchEvent) => {
			const cx = 'clientX' in e ? e.clientX : e.touches?.[0]?.clientX;
			const cy = 'clientY' in e ? e.clientY : e.touches?.[0]?.clientY;
			if (cx === undefined || cy === undefined) return;
			moved = true;
			const w = mode === 'w' ? Math.round((baseW + ((cx - startX) / hostW) * 100) / 5) * 5 : baseW;
			const h = mode === 'h' ? Math.round((baseH + (cy - startY)) / 10) * 10 : baseH;
			const next = { width: Math.max(10, Math.min(100, w)), height: Math.max(40, Math.min(480, h)) };
			imageDragRef.current = next;
			setImageDrag(next);
		};

		const cleanup = () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
			window.removeEventListener('touchmove', onMove);
			window.removeEventListener('touchend', onUp);
			dragCleanupRef.current = null;
		};

		const onUp = () => {
			cleanup();
			const d = imageDragRef.current;
			imageDragRef.current = null;
			setImageDrag(null);
			if (!moved || !d) return;
			if (mode === 'w') setImageWidth(formatPct(d.width));
			else setImageHeight(`${d.height}px`);
		};

		dragCleanupRef.current?.();
		dragCleanupRef.current = cleanup;
		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);
		window.addEventListener('touchmove', onMove, { passive: false });
		window.addEventListener('touchend', onUp);
	}

	const branchView = branchShares();
	const branch = useMemo(() => {
		const total = branchView.left + branchView.center + branchView.right || 1;
		return {
			left: (branchView.left / total) * 100,
			center: (branchView.center / total) * 100,
			right: (branchView.right / total) * 100,
			implicit: branchView.implicit,
			sum: total,
		};
	}, [branchView.left, branchView.center, branchView.right, branchView.implicit]);

	function branchShown(key: 'left' | 'center' | 'right') {
		if (branchDrag) return branchDrag[key];
		return branch[key];
	}

	function startBranchDivider(
		event: ReactMouseEvent | ReactTouchEvent,
		leftKey: 'left' | 'center',
		rightKey: 'center' | 'right',
	) {
		event.preventDefault();
		event.stopPropagation();
		const track = (event.target as HTMLElement).closest('.branch-mini') as HTMLElement | null;
		const trackW = track ? track.getBoundingClientRect().width : 1;
		const b = branch;
		const startX = 'clientX' in event ? event.clientX : event.touches[0].clientX;
		const baseL = leftKey === 'left' ? b.left : b.center;
		const baseR = rightKey === 'center' ? b.center : b.right;
		const sum = b.sum;
		let moved = false;

		const toFr = (pct: number) => Math.round((pct / 100) * sum * 10) / 10;
		const onMove = (e: MouseEvent | TouchEvent) => {
			const cx = 'clientX' in e ? e.clientX : e.touches?.[0]?.clientX;
			if (cx === undefined) return;
			if (Math.abs(cx - startX) < 3 && !moved) return;
			moved = true;
			const dxPct = ((cx - startX) / trackW) * 100;
			const pair = baseL + baseR;
			let nl = Math.max(2, Math.min(pair - 2, baseL + dxPct));
			nl = Math.round(nl * 10) / 10;
			const nr = Math.round((pair - nl) * 10) / 10;
			const next = {
				leftKey,
				rightKey,
				left: leftKey === 'left' ? nl : b.left,
				center: leftKey === 'left' ? nr : rightKey === 'center' ? nr : nl,
				right: rightKey === 'right' ? nr : b.right,
			};
			branchDragRef.current = next;
			setBranchDrag(next);
		};

		const cleanup = () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
			window.removeEventListener('touchmove', onMove);
			window.removeEventListener('touchend', onUp);
			dragCleanupRef.current = null;
		};

		const onUp = () => {
			cleanup();
			const d = branchDragRef.current;
			branchDragRef.current = null;
			setBranchDrag(null);
			if (!moved || !d) return;
			setBranchShare(leftKey, toFr(leftKey === 'left' ? d.left : d.center));
			setBranchShare(rightKey, toFr(rightKey === 'center' ? d.center : d.right));
		};

		dragCleanupRef.current?.();
		dragCleanupRef.current = cleanup;
		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);
		window.addEventListener('touchmove', onMove, { passive: false });
		window.addEventListener('touchend', onUp);
	}

	const isTop = headerMode === 'top';
	const isBottom = headerMode === 'bottom';
	const isSidebar = headerMode === 'sidebar';
	const isNone = headerMode === 'none';
	const align = headerAlign;
	const setName = traitSet?.name || '';

	function cycleAlign() {
		setHeaderAlign(align === 'left' ? 'center' : align === 'center' ? 'right' : 'left');
	}

	function startBoxDrag(event: ReactMouseEvent | ReactTouchEvent, key: string, mode: 'move' | 'w' | 'h') {
		event.preventDefault();
		event.stopPropagation();
		const host = rootElRef.current;
		if (!host) return;
		const rect = host.getBoundingClientRect();
		const startX = 'clientX' in event ? event.clientX : event.touches[0].clientX;
		const startY = 'clientY' in event ? event.clientY : event.touches[0].clientY;
		const cell = effectivePartCells.find((c) => c.key === key);
		if (!cell) return;
		const base = { left: cell.left, width: cell.width, top: cell.top, height: cell.height };
		let moved = false;

		const onMove = (e: MouseEvent | TouchEvent) => {
			const cx = 'clientX' in e ? e.clientX : e.touches?.[0]?.clientX;
			const cy = 'clientY' in e ? e.clientY : e.touches?.[0]?.clientY;
			if (cx === undefined || cy === undefined) return;
			if (Math.hypot(cx - startX, cy - startY) < 3 && !moved) return;
			moved = true;
			const dxPct = ((cx - startX) / rect.width) * 100;
			const dyRows = (cy - startY) / ROW_H;
			let nextPreview: { key: string; left: number; width: number; top: number; height: number };
			if (mode === 'move') {
				nextPreview = {
					key,
					left: snapPct(Math.max(0, Math.min(100 - base.width, base.left + dxPct))),
					width: base.width,
					top: Math.max(0, Math.round(base.top + dyRows)),
					height: base.height,
				};
			} else if (mode === 'w') {
				nextPreview = {
					key,
					left: base.left,
					width: snapPct(Math.max(5, Math.min(100 - base.left, base.width + dxPct))),
					top: base.top,
					height: base.height,
				};
			} else {
				nextPreview = {
					key,
					left: base.left,
					width: base.width,
					top: base.top,
					height: Math.max(1, Math.round(base.height + dyRows)),
				};
			}
			partPreviewRef.current = nextPreview;
			setPartPreview(nextPreview);
		};

		const cleanup = () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
			window.removeEventListener('touchmove', onMove);
			window.removeEventListener('touchend', onUp);
			dragCleanupRef.current = null;
		};

		const onUp = () => {
			cleanup();
			const p = partPreviewRef.current;
			if (moved && p) {
				if (p.left !== cell.left) setPartCell(key, 'left', p.left);
				if (p.width !== cell.width) setPartCell(key, 'width', p.width);
				if (p.top !== cell.top) setPartCell(key, 'top', p.top);
				if (p.height !== cell.height) setPartCell(key, 'height', p.height);
			}
			partPreviewRef.current = null;
			setPartPreview(null);
		};

		dragCleanupRef.current?.();
		dragCleanupRef.current = cleanup;
		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);
		window.addEventListener('touchmove', onMove, { passive: false });
		window.addEventListener('touchend', onUp);
	}

	function zoneOf(cx: number, cy: number) {
		const sec = sectionElRef.current;
		if (!sec) return { zone: null as 'top' | 'bottom' | 'side' | null, third: align };
		const r = sec.getBoundingClientRect();
		const x = cx - r.left;
		const y = cy - r.top;
		const edgeBand = Math.min(TOP_ZONE, Math.max(18, r.height * 0.35));
		const third = (x < r.width / 3 ? 'left' : x > (r.width * 2) / 3 ? 'right' : 'center') as
			'left' | 'center' | 'right';
		if (y < edgeBand) {
			return { zone: 'top' as const, third };
		}
		if (y > r.height - edgeBand) {
			return { zone: 'bottom' as const, third };
		}
		if (x < SIDE_ZONE) {
			return { zone: 'side' as const, third: align };
		}
		return { zone: null as 'top' | 'bottom' | 'side' | null, third: align };
	}

	function startHeaderDrag(event: ReactMouseEvent | ReactTouchEvent) {
		event.preventDefault();
		event.stopPropagation();
		if (!sectionElRef.current) return;
		const startX = 'clientX' in event ? event.clientX : event.touches[0].clientX;
		const startY = 'clientY' in event ? event.clientY : event.touches[0].clientY;
		let moved = false;

		const onMove = (e: MouseEvent | TouchEvent) => {
			const cx = 'clientX' in e ? e.clientX : e.touches?.[0]?.clientX;
			const cy = 'clientY' in e ? e.clientY : e.touches?.[0]?.clientY;
			if (cx === undefined || cy === undefined) return;
			if (Math.hypot(cx - startX, cy - startY) < 3 && !moved) return;
			moved = true;
			const z = zoneOf(cx, cy);
			const next = { dx: cx - startX, dy: cy - startY, zone: z.zone, third: z.third };
			headerDragRef.current = next;
			setHeaderDrag(next);
		};

		const cleanup = () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
			window.removeEventListener('touchmove', onMove);
			window.removeEventListener('touchend', onUp);
			dragCleanupRef.current = null;
		};

		const onUp = () => {
			cleanup();
			const drag = headerDragRef.current;
			headerDragRef.current = null;
			setHeaderDrag(null);
			if (!moved) {
				cycleAlign();
				return;
			}
			if (!drag || !drag.zone) return;
			if (drag.zone === 'top' || drag.zone === 'bottom') {
				setHeaderMode(drag.zone);
				setHeaderAlign(drag.third);
			} else if (drag.zone === 'side') {
				setHeaderMode('sidebar');
			}
		};

		dragCleanupRef.current?.();
		dragCleanupRef.current = cleanup;
		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);
		window.addEventListener('touchmove', onMove, { passive: false });
		window.addEventListener('touchend', onUp);
	}

	const posLabel = isTop ? 'Top bar' : isBottom ? 'Bottom bar' : 'Sidebar';
	const headerTitle = `Header · ${posLabel} · ${align} — drag to top, bottom, or side; click to cycle alignment`;

	function onHeaderKeydown(event: ReactKeyboardEvent<HTMLDivElement>) {
		if (event.target !== event.currentTarget) return;
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			cycleAlign();
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			setHeaderMode('top');
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			setHeaderMode('bottom');
		} else if (event.key === 'ArrowLeft') {
			event.preventDefault();
			if (headerMode === 'sidebar') return;
			if (headerAlign === 'left') {
				setHeaderMode('sidebar');
			} else {
				setHeaderAlign('left');
			}
		} else if (event.key === 'ArrowRight') {
			event.preventDefault();
			if (headerMode === 'sidebar') {
				setHeaderMode('top');
				setHeaderAlign('left');
			} else {
				setHeaderAlign('right');
			}
		}
	}

	function onBoxKeydown(event: ReactKeyboardEvent<HTMLDivElement>, key: string) {
		if (event.target !== event.currentTarget) return;
		const cells = effectivePartCells as Array<{
			key: string;
			left: number;
			width: number;
			top: number;
			height: number;
		}>;
		const cell = cells.find((c) => c.key === key);
		if (!cell) return;

		if (event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
			event.preventDefault();
			const delta = event.key === 'ArrowLeft' ? -5 : 5;
			const nextWidth = snapPct(Math.max(5, Math.min(100 - cell.left, cell.width + delta)));
			if (nextWidth !== cell.width) {
				setPartCell(key, 'width', nextWidth);
			}
			return;
		}

		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			event.preventDefault();
			const sameRow = cells.filter((c) => c.top === cell.top).sort((a, b) => a.left - b.left);
			const idx = sameRow.findIndex((c) => c.key === key);
			const neighbor = event.key === 'ArrowLeft' ? sameRow[idx - 1] : sameRow[idx + 1];
			if (!neighbor) return;
			const first = event.key === 'ArrowLeft' ? neighbor : cell;
			const second = event.key === 'ArrowLeft' ? cell : neighbor;
			const gap = Math.max(0, second.left - (first.left + first.width));
			const nextSecondLeft = first.left;
			const nextFirstLeft = Math.min(100 - first.width, first.left + second.width + gap);
			setPartCell(second.key, 'left', nextSecondLeft);
			setPartCell(first.key, 'left', nextFirstLeft);
			return;
		}

		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			if (event.key === 'ArrowUp') {
				if (cell.top > 0) {
					setPartCell(key, 'top', cell.top - 1);
				}
				return;
			}
			const sameRowCount = cells.filter((c) => c.top === cell.top).length;
			const maxTop = cells.reduce((m, c) => Math.max(m, c.top), 0);
			if (sameRowCount > 1 || cell.top < maxTop) {
				setPartCell(key, 'top', cell.top + 1);
			}
		}
	}

	function onImageKeydown(event: ReactKeyboardEvent<HTMLDivElement>) {
		if (event.target !== event.currentTarget) return;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			event.preventDefault();
			const delta = event.key === 'ArrowLeft' ? -5 : 5;
			const w = Math.max(10, Math.min(100, Math.round((imageWidthPct + delta) / 5) * 5));
			setImageWidth(formatPct(w));
		} else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			const delta = event.key === 'ArrowUp' ? -10 : 10;
			const h = Math.max(40, Math.min(480, Math.round((imageHeightPx + delta) / 10) * 10));
			setImageHeight(`${h}px`);
		}
	}

	function onBranchDividerKeydown(
		event: ReactKeyboardEvent<HTMLDivElement>,
		leftKey: 'left' | 'center',
		rightKey: 'center' | 'right',
	) {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		event.preventDefault();
		const deltaPct = event.key === 'ArrowLeft' ? -5 : 5;
		const b = branch;
		const baseL = leftKey === 'left' ? b.left : b.center;
		const baseR = rightKey === 'center' ? b.center : b.right;
		const pair = baseL + baseR;
		const nl = Math.round(Math.max(2, Math.min(pair - 2, baseL + deltaPct)) * 10) / 10;
		const nr = Math.round((pair - nl) * 10) / 10;
		const toFr = (pct: number) => Math.round((pct / 100) * b.sum * 10) / 10;
		setBranchShare(leftKey, toFr(nl));
		setBranchShare(rightKey, toFr(nr));
	}

	const headerDragStyle: CSSProperties | undefined = headerDrag
		? { transform: `translate(${headerDrag.dx}px,${headerDrag.dy}px)` }
		: undefined;

	const currentImgW = imageDrag ? imageDrag.width : imageWidthPct;
	const currentImgH = imageDrag ? imageDrag.height : imageHeightPx;

	const rowMiniStyle: CSSProperties = {
		gridTemplateColumns: gridTemplate,
		minHeight: `${boxes.rows * ROW_H + 8}px`,
		...(isImageBody && imageLayout === 'overlay' ? { width: `${Math.max(20, currentImgW - 6)}%` } : {}),
	};

	const renderHeaderRemoveBtn = () => (
		<button
			type="button"
			className="row-mini-remove row-mini-header-remove"
			aria-label="Remove header"
			title="Remove header"
			onMouseDown={(e) => e.stopPropagation()}
			onTouchStart={(e) => e.stopPropagation()}
			onClick={(e) => {
				e.stopPropagation();
				setHeaderMode('none');
			}}
		>
			&times;
		</button>
	);

	return (
		<div className="row-mini-editor">
			{!isNonRowBody && !isBranchBody && (
				<div className="row-mini-parts-bar">
					{STANDARD_PART_CHIPS.map((chip) => {
						const active = isPartChipActive(chip.key);
						return (
							<button
								key={chip.key}
								type="button"
								className={cn('row-mini-part-chip', active && 'active')}
								aria-pressed={active}
								onClick={(e) => {
									e.stopPropagation();
									togglePartCell(chip.key);
								}}
							>
								{chip.label}
							</button>
						);
					})}
					{activeChildPartKeys.map((ckey) => (
						<button
							key={ckey}
							type="button"
							className="row-mini-part-chip active"
							aria-pressed={true}
							title={`Remove ${partBoxLabel(ckey)}`}
							onClick={(e) => {
								e.stopPropagation();
								removePartCell(ckey);
							}}
						>
							{partBoxLabel(ckey)}
						</button>
					))}
					<button
						type="button"
						className={cn('row-mini-part-chip row-mini-child-add', showChildForm && 'active')}
						aria-expanded={showChildForm}
						onClick={(e) => {
							e.stopPropagation();
							setShowChildForm((prev) => !prev);
						}}
					>
						+ Child Part
					</button>
				</div>
			)}

			{showChildForm && !isNonRowBody && !isBranchBody && (
				<div className="row-mini-child-form">
					<input
						type="text"
						value={childNoun}
						onChange={(e) => setChildNoun(e.target.value)}
						placeholder="Noun"
						aria-label="Child part noun"
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								submitChildPart();
							}
						}}
					/>
					<select
						value={childKind}
						onChange={(e) => setChildKind(e.target.value as 'both' | 'label' | 'rating')}
						aria-label="Child part fields"
					>
						<option value="both">Both</option>
						<option value="label">Label</option>
						<option value="rating">Rating</option>
					</select>
					{childKind !== 'label' && (
						<select
							value={childRatingType}
							onChange={(e) => setChildRatingType(e.target.value as 'Pip' | 'Die' | 'Counter')}
							aria-label="Child part rating"
						>
							<option value="Pip">Pip</option>
							<option value="Die">Die</option>
							<option value="Counter">Counter</option>
						</select>
					)}
					<button
						type="button"
						className="editor-group-btn"
						onClick={(e) => {
							e.stopPropagation();
							submitChildPart();
						}}
					>
						Add
					</button>
				</div>
			)}

			<div
				ref={sectionElRef}
				className="row-mini-section"
				role="application"
				aria-label="Section layout miniature: drag parts or remove them; drag the header between top, bottom, and side slots"
			>
				{isTop ? (
					<div className="row-mini-headerbar">
						<div
							className={cn('row-mini-headerbox', `align-${align}`, headerDrag && 'is-dragging')}
							style={headerDragStyle}
							tabIndex={0}
							role="group"
							aria-label="Header position — use Arrow keys to move"
							onKeyDown={onHeaderKeydown}
							onMouseDown={startHeaderDrag}
							onTouchStart={startHeaderDrag}
							title={headerTitle}
						>
							<span className="row-mini-headername">{setName}</span>
							{renderHeaderRemoveBtn()}
						</div>
					</div>
				) : isNone ? (
					<div className="row-mini-header-off">
						<button
							type="button"
							className="row-mini-restore-header"
							aria-label="Restore header"
							title="Restore header"
							onClick={(e) => {
								e.stopPropagation();
								setHeaderMode('top');
							}}
						>
							+ Header
						</button>
					</div>
				) : null}

				<div className={cn('row-mini-main', isSidebar && 'row-mini-main-sideways')}>
					{isSidebar && (
						<div className="row-mini-side">
							<div
								className={cn('row-mini-headerbox row-mini-vertical', headerDrag && 'is-dragging')}
								style={headerDragStyle}
								tabIndex={0}
								role="group"
								aria-label="Header position — use Arrow keys to move"
								onKeyDown={onHeaderKeydown}
								onMouseDown={startHeaderDrag}
								onTouchStart={startHeaderDrag}
								title={headerTitle}
							>
								<span className="row-mini-headername">{setName}</span>
								{renderHeaderRemoveBtn()}
							</div>
						</div>
					)}

					<div
						className={cn(
							'row-mini-bodycol',
							isImageBody && ['row-mini-bodycol-image', `image-mini-layout-${imageLayout}`],
						)}
					>
						{isBranchBody ? (
							<div
								className="branch-mini"
								role="application"
								aria-label="Branch columns: drag dividers to share the row"
							>
								<div
									className="branch-box"
									style={{ width: `${branchShown('left')}%` }}
									title={`Left subtraits${branchView.implicit ? ' (preset)' : ''}`}
								>
									<span className="branch-name">Left</span>
									<span className="branch-dims">{branchView.implicit ? '' : `${branchView.left}fr`}</span>
								</div>
								<div
									className="branch-divider"
									tabIndex={0}
									role="separator"
									aria-orientation="vertical"
									aria-label="Subtrait column split"
									aria-valuenow={Math.round(branch.left)}
									aria-valuemin={20}
									aria-valuemax={80}
									onKeyDown={(e) => onBranchDividerKeydown(e, 'left', 'center')}
									onMouseDown={(e) => startBranchDivider(e, 'left', 'center')}
									onTouchStart={(e) => startBranchDivider(e, 'left', 'center')}
								/>
								<div className="branch-box" style={{ width: `${branchShown('center')}%` }} title="Center column">
									<span className="branch-name">Trait</span>
								</div>
								<div
									className="branch-divider"
									tabIndex={0}
									role="separator"
									aria-orientation="vertical"
									aria-label="Subtrait column split"
									aria-valuenow={Math.round(branch.left + branch.center)}
									aria-valuemin={20}
									aria-valuemax={80}
									onKeyDown={(e) => onBranchDividerKeydown(e, 'center', 'right')}
									onMouseDown={(e) => startBranchDivider(e, 'center', 'right')}
									onTouchStart={(e) => startBranchDivider(e, 'center', 'right')}
								/>
								<div className="branch-box" style={{ width: `${branchShown('right')}%` }} title="Right subtraits">
									<span className="branch-name">Right</span>
									<span className="branch-dims">{branchView.implicit ? '' : `${branchView.right}fr`}</span>
								</div>
							</div>
						) : (
							<>
								{isImageBody && (
									<div ref={imageHostElRef} className="row-mini-imagehost">
										<div
											className="row-mini-box row-mini-imagebox"
											tabIndex={0}
											role="group"
											aria-label="Image size — Left/Right for width, Up/Down for height"
											style={{ width: `${currentImgW}%`, height: `${currentImgH}px` }}
											title={`Image ${currentImgW}% × ${currentImgH}px`}
											onKeyDown={onImageKeydown}
										>
											<span className="row-mini-name">Image</span>
											<span className="row-mini-dims">
												{currentImgW}% × {currentImgH}px
											</span>
											<span
												className="row-mini-edge row-mini-edge-e"
												onMouseDown={(e) => startImageDrag(e, 'w')}
												onTouchStart={(e) => startImageDrag(e, 'w')}
											/>
											<span
												className="row-mini-edge row-mini-edge-s"
												onMouseDown={(e) => startImageDrag(e, 'h')}
												onTouchStart={(e) => startImageDrag(e, 'h')}
											/>
										</div>
									</div>
								)}

								{showGenericBoxes && (
									<div
										ref={rootElRef}
										className={cn('row-mini', isImageBody && imageLayout === 'overlay' && 'row-mini-over-image')}
										style={rowMiniStyle}
									>
										{boxes.boxes.map((b) => {
											const marker = getPartMarker(b.key);
											const label = partBoxLabel(b.key);
											return (
												<div
													key={b.key}
													className={cn(
														'row-mini-box',
														b.implicit && 'row-mini-implicit',
														selectedPartKey === b.key && 'row-mini-selected',
													)}
													data-grid-part={b.key}
													data-part-owner={partOwnerNoun(b.key)}
													style={cellPlaceStyle(b.key)}
													tabIndex={0}
													aria-label={`${label} — Arrow keys to reorder, Shift+Left/Right to resize`}
													onKeyDown={(e) => onBoxKeydown(e, b.key)}
													onFocus={() => setSelectedPartKey(b.key)}
													onClick={(e) => {
														e.stopPropagation();
														setSelectedPartKey(b.key);
													}}
													onMouseDown={(e) => {
														setSelectedPartKey(b.key);
														startBoxDrag(e, b.key, 'move');
													}}
													onTouchStart={(e) => {
														setSelectedPartKey(b.key);
														startBoxDrag(e, b.key, 'move');
													}}
													title={`${label} ${b.left}% · top ${b.top} · ${b.width}% × ${b.height}`}
												>
													{marker && <span className="row-mini-marker">{marker}</span>}
													<span className="row-mini-name">{label}</span>
													<span className="row-mini-dims">{b.width}%</span>
													<button
														type="button"
														className="row-mini-remove"
														aria-label={`Remove ${label}`}
														title={`Remove ${label}`}
														onMouseDown={(e) => e.stopPropagation()}
														onTouchStart={(e) => e.stopPropagation()}
														onClick={(e) => {
															e.stopPropagation();
															removePartCell(b.key);
														}}
													>
														&times;
													</button>
													<span
														className="row-mini-edge row-mini-edge-e"
														onMouseDown={(e) => startBoxDrag(e, b.key, 'w')}
														onTouchStart={(e) => startBoxDrag(e, b.key, 'w')}
													/>
													<span
														className="row-mini-edge row-mini-edge-s"
														onMouseDown={(e) => startBoxDrag(e, b.key, 'h')}
														onTouchStart={(e) => startBoxDrag(e, b.key, 'h')}
													/>
												</div>
											);
										})}
									</div>
								)}

								{!isImageBody && !showGenericBoxes && (
									<div className="row-mini-norows">
										{isNonRowBody
											? 'No trait rows to arrange.'
											: hasCustomParts
												? 'All trait elements removed — Reset to restore.'
												: 'Column arrangement for this row style is not adjustable here.'}
									</div>
								)}
							</>
						)}
					</div>
				</div>

				{isBottom && (
					<div className="row-mini-headerbar row-mini-headerbar-bottom">
						<div
							className={cn('row-mini-headerbox', `align-${align}`, headerDrag && 'is-dragging')}
							style={headerDragStyle}
							tabIndex={0}
							role="group"
							aria-label="Header position — use Arrow keys to move"
							onKeyDown={onHeaderKeydown}
							onMouseDown={startHeaderDrag}
							onTouchStart={startHeaderDrag}
							title={headerTitle}
						>
							<span className="row-mini-headername">{setName}</span>
							{renderHeaderRemoveBtn()}
						</div>
					</div>
				)}

				{headerDrag && (
					<div className="row-mini-slots" aria-hidden="true">
						<div className={cn('row-mini-slot-top', headerDrag.zone === 'top' && 'active')}>
							<div
								className={cn('row-mini-third', headerDrag.zone === 'top' && headerDrag.third === 'left' && 'active')}
							/>
							<div
								className={cn('row-mini-third', headerDrag.zone === 'top' && headerDrag.third === 'center' && 'active')}
							/>
							<div
								className={cn('row-mini-third', headerDrag.zone === 'top' && headerDrag.third === 'right' && 'active')}
							/>
						</div>
						<div className={cn('row-mini-slot-bottom', headerDrag.zone === 'bottom' && 'active')}>
							<div
								className={cn(
									'row-mini-third',
									headerDrag.zone === 'bottom' && headerDrag.third === 'left' && 'active',
								)}
							/>
							<div
								className={cn(
									'row-mini-third',
									headerDrag.zone === 'bottom' && headerDrag.third === 'center' && 'active',
								)}
							/>
							<div
								className={cn(
									'row-mini-third',
									headerDrag.zone === 'bottom' && headerDrag.third === 'right' && 'active',
								)}
							/>
						</div>
						<div className={cn('row-mini-slot-side', headerDrag.zone === 'side' && 'active')} />
					</div>
				)}
			</div>

			{selectedMarker && selectedPartKey && (
				<div className="row-mini-behavior-bar">
					<span className="row-mini-behavior-label">{partBoxLabel(selectedPartKey)}</span>
					<div className="editor-button-group">
						<button
							type="button"
							className={cn('editor-group-btn', selectedMarker === 'L' && 'active')}
							aria-pressed={selectedMarker === 'L'}
							onClick={(e) => {
								e.stopPropagation();
								setPartMarker(selectedPartKey, 'L');
							}}
						>
							Label
						</button>
						<button
							type="button"
							className={cn('editor-group-btn', selectedMarker === 'T' && 'active')}
							aria-pressed={selectedMarker === 'T'}
							onClick={(e) => {
								e.stopPropagation();
								setPartMarker(selectedPartKey, 'T');
							}}
						>
							Text
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

export default TraitSetEditorRowMini;

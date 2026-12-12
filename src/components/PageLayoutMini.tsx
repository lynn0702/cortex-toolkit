import { LayoutGrid } from 'lucide-react';
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent as ReactPointerEvent,
} from 'react';
import { ensureView, getView, type Character, type TraitSet } from '@engine/model.ts';
import { formatPct, getSheetSections, parsePct } from '@engine/sheet-grid.ts';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import type { EditingPath } from '@/hooks/useHistory.ts';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface PageLayoutMiniProps {
	character: Character;
	onUpdateCharacter: (character: Character) => void;
	onSelectElement?: (selector: EditingPath) => void;
}

const ROW_H = 20;

interface Block {
	kind: 'box' | 'band';
	index: number;
	name: string;
	left: number;
	width: number;
	top: number;
	height: number;
	base: number;
	set: TraitSet;
}

interface DragState {
	index: number;
	setObj: TraitSet;
	mode: 'move' | 'wl' | 'w' | 'h';
	base: { left: number; width: number; top: number; height: number };
	page: number;
	left: number;
	width: number;
	top: number;
	height: number;
	overPage: number;
	overRow: number;
	cx: number;
	cy: number;
}

const snapPct = (n: number) => Math.round(n / 5) * 5;

function layoutFor(setsInput: TraitSet[], page: number): { blocks: Block[]; rows: number } {
	const sets = setsInput ?? [];
	const sections = getSheetSections(sets, page);
	const out: Block[] = [];
	let cursor = 0;
	const labelOf = (i: number) => {
		const s = sets[i];
		return s?.name || `#${i + 1}`;
	};
	for (const section of sections) {
		if (section.type !== 'grid') {
			for (const item of section.ordered || []) {
				const sObj = sets[item.index];
				out.push({
					kind: 'band',
					index: item.index,
					name: labelOf(item.index),
					left: 0,
					width: 100,
					top: cursor,
					height: 1,
					base: -1,
					set: sObj,
				});
				cursor += 1;
			}
			continue;
		}
		let minTop = Infinity;
		let maxBottom = -Infinity;
		const members: { index: number; left: number; width: number; top: number; height: number }[] = [];
		for (const item of section.ordered || []) {
			const set = sets[item.index];
			const p = getView(set)?.place;
			const left = p ? Number(String(p.left).replace('%', '')) : 0;
			const width = p ? Number(String(p.width).replace('%', '')) : 100;
			const top = p && Number.isInteger(p.top) && (p.top as number) >= 0 ? (p.top as number) : 0;
			const height = p && Number.isInteger(p.height) && (p.height as number) >= 1 ? (p.height as number) : 1;
			if (!Number.isFinite(left) || !Number.isFinite(width)) continue;
			members.push({ index: item.index, left, width, top, height });
			minTop = Math.min(minTop, top);
			maxBottom = Math.max(maxBottom, top + height);
		}
		if (!members.length) continue;
		if (!Number.isFinite(minTop)) minTop = 0;
		for (const m of members) {
			out.push({
				kind: 'box',
				index: m.index,
				name: labelOf(m.index),
				left: m.left,
				width: m.width,
				top: cursor + (m.top - minTop),
				height: m.height,
				base: minTop,
				set: sets[m.index],
			});
		}
		cursor += Math.max(1, maxBottom - minTop);
	}
	return { blocks: out, rows: Math.max(2, cursor + 1) };
}

function getOtherPlacedBlocks(
	sets: TraitSet[],
	page: number,
	excludeIndex: number,
): { index: number; left: number; width: number; top: number; height: number }[] {
	const list: { index: number; left: number; width: number; top: number; height: number }[] = [];
	sets.forEach((s, idx: number) => {
		if (idx === excludeIndex) return;
		if ((Number(getView(s)?.page) || 1) !== page) return;
		const p = getView(s)?.place;
		if (!p) return;
		const left = parsePct(p.left) ?? 0;
		const width = parsePct(p.width) ?? 100;
		const top = Number.isInteger(p.top) ? p.top : 0;
		const height = Number.isInteger(p.height) ? p.height : 1;
		list.push({ index: idx, left, width, top, height });
	});
	return list;
}

function checkOverlap(
	a: { left: number; width: number; top: number; height: number },
	b: { left: number; width: number; top: number; height: number },
): boolean {
	const h = a.left < b.left + b.width - 1e-6 && b.left < a.left + a.width - 1e-6;
	const v = a.top < b.top + b.height && b.top < a.top + a.height;
	return h && v;
}

function mapDrop(sets: TraitSet[], page: number, row: number): { to: number; top: number } {
	const layout = layoutFor(sets, page);
	const over = layout.blocks.find((b) => row >= b.top && row < b.top + b.height);
	let to: number;
	if (over) {
		to = sets.indexOf(over.set);
	} else {
		const samePage = sets.filter((s) => (Number(getView(s)?.page) || 1) === page);
		const lastSame = samePage.at(-1);
		to = lastSame ? sets.indexOf(lastSame) + 1 : sets.length;
	}
	let top: number;
	if (over && over.kind === 'box') {
		top = over.base;
	} else {
		let maxTop = -1;
		for (const s of sets) {
			if ((Number(getView(s)?.page) || 1) !== page) continue;
			const t = getView(s)?.place?.top;
			if (Number.isInteger(t) && (t as number) >= 0) maxTop = Math.max(maxTop, t as number);
		}
		top = maxTop + 1;
	}
	return { to, top };
}

function applyPlaceOnChar(
	nextChar: Character,
	index: number,
	rect: { left: number; width: number; top: number; height: number },
): boolean {
	const set = nextChar?.traitSets?.[index];
	if (!set || typeof set !== 'object') return false;
	const view = ensureView(set);
	const page = Number(view.page) || 1;
	const cl = Math.max(0, Math.min(100, Number(rect.left) || 0));
	let cw = Math.max(1, Math.min(100 - cl, Number(rect.width) || 100));
	const top = Number.isInteger(rect.top) ? Math.max(0, rect.top) : 0;
	const height = Number.isInteger(rect.height) ? Math.max(1, rect.height) : 1;

	const others = getOtherPlacedBlocks(nextChar.traitSets || [], page, index);
	for (const o of others) {
		if (top < o.top + o.height && o.top < top + height) {
			if (cl < o.left + o.width - 1e-6 && o.left < cl + cw - 1e-6) {
				if (cl < o.left) {
					cw = Math.max(1, o.left - cl);
				}
			}
		}
	}

	if (!view.place || typeof view.place !== 'object') {
		view.place = { left: '0%', top: 0, width: '100%', height: 1 };
	}
	const place = view.place as unknown as Record<string, unknown>;
	place.left = formatPct(Math.round(cl * 10) / 10);
	place.width = formatPct(Math.round(cw * 10) / 10);
	place.top = top;
	place.height = height;
	return true;
}

export function PageLayoutMini({ character, onUpdateCharacter, onSelectElement }: PageLayoutMiniProps) {
	const [selected, setSelected] = useState<number | null>(null);
	const [drag, setDrag] = useState<DragState | null>(null);

	const dragRef = useRef<DragState | null>(null);
	const rootElsRef = useRef<Record<number, HTMLDivElement | null>>({});
	const characterRef = useRef(character);
	characterRef.current = character;
	const onUpdateRef = useRef(onUpdateCharacter);
	onUpdateRef.current = onUpdateCharacter;
	const onSelectRef = useRef(onSelectElement);
	onSelectRef.current = onSelectElement;

	const lastPressRef = useRef<{ index: number; at: number } | null>(null);
	const armCleanupRef = useRef<(() => void) | null>(null);
	const dragCleanupRef = useRef<(() => void) | null>(null);

	const setDragBoth = useCallback((next: DragState | null) => {
		dragRef.current = next;
		setDrag(next);
	}, []);

	const pageCount = useMemo(() => {
		const n = Number(getView(character)?.pageCount) || 1;
		return Math.max(1, Math.min(3, n));
	}, [character]);

	const pages = useMemo(() => {
		const sets = character?.traitSets ?? [];
		const out: { page: number; blocks: Block[]; rows: number }[] = [];
		for (let p = 1; p <= pageCount; p++) {
			out.push({ page: p, ...layoutFor(sets, p) });
		}
		return out;
	}, [character?.traitSets, pageCount]);

	const pagesRef = useRef(pages);
	pagesRef.current = pages;

	const clearArm = useCallback(() => {
		if (armCleanupRef.current) {
			armCleanupRef.current();
			armCleanupRef.current = null;
		}
	}, []);

	useEffect(() => {
		return () => {
			dragRef.current = null;
			if (dragCleanupRef.current) {
				dragCleanupRef.current();
				dragCleanupRef.current = null;
			}
			clearArm();
			lastPressRef.current = null;
		};
	}, [clearArm]);

	const setNameOf = useCallback(
		(index: number) => {
			const sets = character?.traitSets || [];
			return sets[index]?.name || `#${index + 1}`;
		},
		[character?.traitSets],
	);

	const writePlace = useCallback(
		(index: number, rect: { left: number; width: number; top: number; height: number }) => {
			const nextChar = structuredClone(characterRef.current);
			if (applyPlaceOnChar(nextChar, index, rect)) {
				onUpdateRef.current(nextChar);
			}
		},
		[],
	);

	const clearPlace = useCallback((index: number) => {
		const nextChar = structuredClone(characterRef.current);
		const set = nextChar?.traitSets?.[index];
		const view = set ? getView(set) : undefined;
		if (view && typeof view === 'object') {
			delete (view as Record<string, unknown>).place;
		}
		onUpdateRef.current(nextChar);
	}, []);

	const setPage = useCallback((index: number, page: number) => {
		const nextChar = structuredClone(characterRef.current);
		const set = nextChar?.traitSets?.[index];
		if (!set || typeof set !== 'object') return;
		ensureView(set).page = Math.max(1, Math.min(3, page));
		onUpdateRef.current(nextChar);
	}, []);

	const pageOfSet = useCallback(
		(index: number) => {
			if (drag && drag.index === index) return drag.page;
			const set = character?.traitSets?.[index];
			return Number(getView(set)?.page) || 1;
		},
		[character?.traitSets, drag],
	);

	const hasPlaceSet = useCallback(
		(index: number) => {
			if (drag && drag.index === index) return true;
			const p = getView(character?.traitSets?.[index])?.place;
			return Boolean(p && typeof p === 'object' && !Array.isArray(p));
		},
		[character?.traitSets, drag],
	);

	const numOf = useCallback(
		(index: number, field: 'left' | 'width' | 'top' | 'height') => {
			if (drag && drag.index === index && typeof drag[field] === 'number') {
				return drag[field];
			}
			const p = getView(character?.traitSets?.[index])?.place;
			if (field === 'left') {
				const v = parsePct(p?.left);
				return v === null ? 0 : Math.round(v * 1000) / 1000;
			}
			if (field === 'width') {
				const v = parsePct(p?.width);
				return v === null ? 100 : Math.round(v * 1000) / 1000;
			}
			if (field === 'top') {
				return p && Number.isInteger(p.top) && (p.top as number) >= 0 ? (p.top as number) : 0;
			}
			const h = p?.height;
			return Number.isInteger(h) && (h as number) >= 1 ? (h as number) : 1;
		},
		[character?.traitSets, drag],
	);

	const setNum = useCallback(
		(index: number, field: 'left' | 'width' | 'top' | 'height', val: number) => {
			const cur = {
				left: numOf(index, 'left'),
				width: numOf(index, 'width'),
				top: numOf(index, 'top'),
				height: numOf(index, 'height'),
			};
			cur[field] = val;
			writePlace(index, cur);
		},
		[numOf, writePlace],
	);

	const openSetEditor = useCallback((index: number) => {
		setSelected(index);
		onSelectRef.current?.(['traitSet', index]);
	}, []);

	const pressBox = useCallback(
		(index: number, event: ReactPointerEvent<HTMLElement>) => {
			const cx = event.clientX;
			const cy = event.clientY;
			const now = Date.now();
			const quick = lastPressRef.current && lastPressRef.current.index === index && now - lastPressRef.current.at < 500;
			lastPressRef.current = { index, at: now };
			if (!quick) return;
			lastPressRef.current = null;
			clearArm();
			let settled = false;
			const done = () => {
				if (settled) return;
				settled = true;
				window.removeEventListener('pointermove', onMove);
				window.removeEventListener('pointerup', onUp);
				armCleanupRef.current = null;
			};
			const onMove = (e: globalThis.PointerEvent) => {
				const x = e.clientX;
				const y = e.clientY;
				if (x === undefined || y === undefined) return;
				if (Math.hypot(x - cx, y - cy) > 4) done();
			};
			const onUp = () => {
				if (settled) return;
				done();
				openSetEditor(index);
			};
			armCleanupRef.current = done;
			window.addEventListener('pointermove', onMove);
			window.addEventListener('pointerup', onUp);
		},
		[clearArm, openSetEditor],
	);

	const onBlockPointerDown = useCallback(
		(event: ReactPointerEvent<HTMLElement>, b: Block, pg: number, mode: 'move' | 'wl' | 'w' | 'h') => {
			event.preventDefault();
			event.stopPropagation();
			setSelected(b.index);
			pressBox(b.index, event);
			const startX = event.clientX;
			const startY = event.clientY;
			const sets = characterRef.current?.traitSets || [];
			const origin = rootElsRef.current[pg];
			const originRect = origin ? origin.getBoundingClientRect() : null;
			const minis = pagesRef.current
				.map((p) => {
					const el = rootElsRef.current[p.page];
					return el ? { page: p.page, rect: el.getBoundingClientRect(), rows: p.rows ?? 2 } : null;
				})
				.filter((m): m is { page: number; rect: DOMRect; rows: number } => m !== null);
			const base = { left: b.left, width: b.width, top: b.top, height: b.height };
			const setObj = b.set;
			const curPageOfBlock = Number(getView(sets[b.index])?.page) || 1;
			let moved = false;
			let cancelled = false;

			const overAt = (cx: number, cy: number) => {
				const hit = minis.find(
					(m) => cx >= m.rect.left && cx <= m.rect.right && cy >= m.rect.top && cy <= m.rect.bottom,
				);
				if (!hit) return null;
				const row = Math.max(0, Math.min(hit.rows, Math.round((cy - hit.rect.top - 4) / ROW_H)));
				return { page: hit.page, row };
			};

			const cleanup = () => {
				window.removeEventListener('pointermove', onMove);
				window.removeEventListener('pointerup', onUp);
				window.removeEventListener('keydown', onKeydown);
				dragCleanupRef.current = null;
			};

			const onKeydown = (e: globalThis.KeyboardEvent) => {
				if (e.key === 'Escape') {
					e.preventDefault();
					e.stopPropagation();
					cancelled = true;
					setDragBoth(null);
					cleanup();
				}
			};

			const onMove = (e: globalThis.PointerEvent) => {
				if (cancelled) return;
				const cx = e.clientX;
				const cy = e.clientY;
				if (cx === undefined || cy === undefined) return;
				if (Math.hypot(cx - startX, cy - startY) < 3 && !moved) return;
				moved = true;
				const w = originRect && originRect.width > 0 ? originRect.width : 1;
				const dxPct = ((cx - startX) / w) * 100;
				const liveSets = characterRef.current?.traitSets || [];
				if (mode !== 'move') {
					if (mode === 'wl') {
						const baseRight = base.left + base.width;
						let targetLeft = snapPct(Math.max(0, Math.min(baseRight - 5, base.left + dxPct)));
						const others = getOtherPlacedBlocks(liveSets, curPageOfBlock, b.index);
						for (const o of others) {
							if (base.top < o.top + o.height && o.top < base.top + base.height) {
								if (o.left + o.width <= base.left + 1e-6) {
									targetLeft = Math.max(targetLeft, o.left + o.width);
								}
							}
						}
						targetLeft = Math.min(baseRight - 5, targetLeft);
						const targetW = Math.max(5, baseRight - targetLeft);
						setDragBoth({
							index: b.index,
							setObj,
							mode,
							base,
							page: curPageOfBlock,
							left: targetLeft,
							width: targetW,
							top: base.top,
							height: base.height,
							overPage: pg,
							overRow: base.top,
							cx,
							cy,
						});
					} else if (mode === 'w') {
						let targetW = snapPct(Math.max(5, Math.min(100 - base.left, base.width + dxPct)));
						const others = getOtherPlacedBlocks(liveSets, curPageOfBlock, b.index);
						for (const o of others) {
							if (base.top < o.top + o.height && o.top < base.top + base.height) {
								if (o.left >= base.left + 1e-6) {
									targetW = Math.min(targetW, o.left - base.left);
								}
							}
						}
						targetW = Math.max(5, targetW);
						setDragBoth({
							index: b.index,
							setObj,
							mode,
							base,
							page: curPageOfBlock,
							left: base.left,
							width: targetW,
							top: base.top,
							height: base.height,
							overPage: pg,
							overRow: base.top,
							cx,
							cy,
						});
					} else {
						const dyRows = (cy - startY) / ROW_H;
						let targetH = Math.max(1, Math.round(base.height + dyRows));
						const others = getOtherPlacedBlocks(liveSets, curPageOfBlock, b.index);
						for (const o of others) {
							if (base.left < o.left + o.width - 1e-6 && o.left < base.left + base.width - 1e-6) {
								if (o.top >= base.top + 1) {
									targetH = Math.min(targetH, o.top - base.top);
								}
							}
						}
						targetH = Math.max(1, targetH);
						setDragBoth({
							index: b.index,
							setObj,
							mode,
							base,
							page: curPageOfBlock,
							left: base.left,
							width: base.width,
							top: base.top,
							height: targetH,
							overPage: pg,
							overRow: base.top,
							cx,
							cy,
						});
					}
					return;
				}

				let left = snapPct(Math.max(0, Math.min(100 - base.width, base.left + dxPct)));
				const over = overAt(cx, cy);
				const overPage = over ? over.page : pg;
				const overRow = over ? over.row : base.top;
				const mapped = mapDrop(
					sets.filter((s) => s !== setObj),
					overPage,
					overRow,
				);

				const targetTop = mapped.top;
				const others = getOtherPlacedBlocks(liveSets, overPage, b.index);
				for (const o of others) {
					if (targetTop < o.top + o.height && o.top < targetTop + base.height) {
						if (base.left + base.width <= o.left + 1e-6) {
							left = Math.min(left, o.left - base.width);
						} else if (o.left + o.width <= base.left + 1e-6) {
							left = Math.max(left, o.left + o.width);
						} else if (left < o.left + o.width - 1e-6 && o.left < left + base.width - 1e-6) {
							if (left + base.width / 2 < o.left + o.width / 2) {
								left = Math.max(0, o.left - base.width);
							} else {
								left = Math.min(100 - base.width, o.left + o.width);
							}
						}
					}
				}
				left = snapPct(Math.max(0, Math.min(100 - base.width, left)));

				setDragBoth({
					index: b.index,
					setObj,
					mode,
					base,
					page: overPage,
					left,
					width: base.width,
					top: targetTop,
					height: base.height,
					overPage,
					overRow,
					cx,
					cy,
				});
			};

			const onUp = (e?: globalThis.PointerEvent) => {
				cleanup();
				if (cancelled) return;
				const d = dragRef.current;
				setDragBoth(null);
				if (!moved || !d) return;

				const cx = e ? e.clientX : d.cx;
				const cy = e ? e.clientY : d.cy;
				const hit = overAt(cx, cy);
				if (!hit) {
					return;
				}

				if (d.mode !== 'move') {
					writePlace(b.index, { left: d.left, width: d.width, top: d.top, height: d.height });
					return;
				}
				const nextChar = structuredClone(characterRef.current);
				const live: TraitSet[] = nextChar?.traitSets || [];
				let from = -1;
				const sid = d.setObj?.id;
				if (sid !== undefined) {
					from = live.findIndex((s) => s?.id === sid);
				}
				if (from === -1 && d.index >= 0 && d.index < live.length) {
					from = d.index;
				}
				if (from === -1) return;
				const mapped = mapDrop(
					live.filter((_, i) => i !== from),
					d.overPage,
					d.overRow,
				);
				const [moved2] = live.splice(from, 1);
				const to = Math.max(0, Math.min(mapped.to, live.length));
				live.splice(to, 0, moved2);
				ensureView(moved2).page = Math.max(1, Math.min(3, d.overPage));
				applyPlaceOnChar(nextChar, to, { left: d.left, width: d.width, top: mapped.top, height: d.base.height });
				onUpdateRef.current(nextChar);
				setSelected(to);
			};

			if (dragCleanupRef.current) {
				dragCleanupRef.current();
			}
			dragCleanupRef.current = cleanup;
			window.addEventListener('pointermove', onMove);
			window.addEventListener('pointerup', onUp);
			window.addEventListener('keydown', onKeydown);
		},
		[pressBox, setDragBoth, writePlace],
	);

	const onBoxKeydown = useCallback(
		(e: KeyboardEvent<HTMLDivElement>, b: Block) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				openSetEditor(b.index);
				return;
			}
			if (!e.key.startsWith('Arrow')) return;
			e.preventDefault();
			setSelected(b.index);

			const curLeft = numOf(b.index, 'left');
			const curWidth = numOf(b.index, 'width');
			const curTop = numOf(b.index, 'top');
			const curHeight = numOf(b.index, 'height');
			const page = pageOfSet(b.index);
			const others = getOtherPlacedBlocks(characterRef.current?.traitSets || [], page, b.index);

			let newLeft = curLeft;
			let newWidth = curWidth;
			let newTop = curTop;
			let newHeight = curHeight;

			if (e.key === 'ArrowLeft') {
				if (e.shiftKey && e.altKey) {
					const curRight = curLeft + curWidth;
					newLeft = Math.max(0, curLeft - 5);
					const obs = others.filter(
						(o) => curTop < o.top + o.height && o.top < curTop + curHeight && o.left + o.width <= curLeft + 1e-6,
					);
					for (const o of obs) {
						newLeft = Math.max(newLeft, o.left + o.width);
					}
					newWidth = curRight - newLeft;
				} else if (e.shiftKey) {
					newWidth = Math.max(5, curWidth - 5);
				} else {
					newLeft = Math.max(0, curLeft - 5);
					const obs = others.filter(
						(o) => curTop < o.top + o.height && o.top < curTop + curHeight && o.left + o.width <= curLeft + 1e-6,
					);
					for (const o of obs) {
						newLeft = Math.max(newLeft, o.left + o.width);
					}
				}
			} else if (e.key === 'ArrowRight') {
				if (e.shiftKey && e.altKey) {
					const curRight = curLeft + curWidth;
					newLeft = Math.min(curRight - 5, curLeft + 5);
					newWidth = curRight - newLeft;
				} else if (e.shiftKey) {
					newWidth = Math.min(100 - curLeft, curWidth + 5);
					const obs = others.filter(
						(o) => curTop < o.top + o.height && o.top < curTop + curHeight && o.left >= curLeft + 1e-6,
					);
					for (const o of obs) {
						newWidth = Math.min(newWidth, o.left - curLeft);
					}
				} else {
					newLeft = Math.min(100 - curWidth, curLeft + 5);
					const obs = others.filter(
						(o) => curTop < o.top + o.height && o.top < curTop + curHeight && o.left >= curLeft + curWidth - 1e-6,
					);
					for (const o of obs) {
						newLeft = Math.min(newLeft, o.left - curWidth);
					}
				}
			} else if (e.key === 'ArrowUp') {
				if (e.shiftKey) {
					newHeight = Math.max(1, curHeight - 1);
				} else {
					newTop = Math.max(0, curTop - 1);
					const overlaps = others.some((o) =>
						checkOverlap({ left: curLeft, width: curWidth, top: newTop, height: curHeight }, o),
					);
					if (overlaps) newTop = curTop;
				}
			} else if (e.key === 'ArrowDown') {
				if (e.shiftKey) {
					newHeight = curHeight + 1;
					const overlaps = others.some((o) =>
						checkOverlap({ left: curLeft, width: curWidth, top: curTop, height: newHeight }, o),
					);
					if (overlaps) newHeight = curHeight;
				} else {
					newTop = curTop + 1;
					const overlaps = others.some((o) =>
						checkOverlap({ left: curLeft, width: curWidth, top: newTop, height: curHeight }, o),
					);
					if (overlaps) newTop = curTop;
				}
			}

			writePlace(b.index, { left: newLeft, width: newWidth, top: newTop, height: newHeight });
		},
		[numOf, openSetEditor, pageOfSet, writePlace],
	);

	const selectedExists = selected !== null && Boolean(character?.traitSets?.[selected]);

	return (
		<div className="page-layout-mini-wrap">
			{pages.map((pg) => (
				<div key={`page-mini-${pg.page}`} className="mb-md">
					<div className="editor-sub-label">Page {pg.page}</div>
					<div
						ref={(el) => {
							rootElsRef.current[pg.page] = el;
						}}
						className="place-mini"
						style={{ height: `${pg.rows * ROW_H + 8}px` } as CSSProperties}
						role="application"
						aria-label={`Page ${pg.page} layout: drag a set to move it between pages, its left, right, and bottom edges to resize`}
					>
						{Array.from({ length: pg.rows }, (_, rIdx) => {
							const r = rIdx + 1;
							return (
								<div
									key={`row-${r}`}
									className="place-mini-rowline"
									style={{ top: `${(r - 1) * ROW_H + 4}px` } as CSSProperties}
								/>
							);
						})}
						{drag && drag.mode === 'move' && drag.overPage === pg.page && (
							<div className="place-mini-insert" style={{ top: `${drag.overRow * ROW_H + 3}px` } as CSSProperties} />
						)}
						{pg.blocks.map((b) => {
							const isSel = selected === b.index;
							const isDragging = Boolean(drag && drag.index === b.index);
							const ariaLabel = isSel
								? `${b.name} — arrows to move, shift+arrows to resize, enter to edit set`
								: `${b.name}${b.kind === 'band' ? ' (stacked)' : ''} — click to select, double-click or Enter to edit set`;
							const title = isSel
								? 'Drag to move within and between pages · left, right, and bottom edges resize · double-click or Enter to edit set'
								: `${b.name}${b.kind === 'band' ? ' (stacked)' : ''} — click to select, double-click or Enter to edit set`;

							return (
								<div
									key={`${b.kind}-${b.index}`}
									className={cn(
										isSel ? 'place-mini-block' : ['place-mini-ghost', 'place-mini-pick'],
										b.kind === 'band' && 'place-mini-band',
										b.kind === 'band' && isSel && 'place-mini-stacked',
										isDragging && ['place-mini-dragging', 'dragging'],
										isSel && 'selected',
										FOCUS_RING,
									)}
									data-index={b.index}
									data-page={pg.page}
									style={
										{
											left: `${b.left}%`,
											top: `${b.top * ROW_H + 4}px`,
											width: `${b.width}%`,
											height: `${b.height * ROW_H - 3}px`,
										} as CSSProperties
									}
									tabIndex={0}
									role="button"
									aria-label={ariaLabel}
									title={title}
									onPointerDown={(e) => onBlockPointerDown(e, b, pg.page, 'move')}
									onKeyDown={(e) => onBoxKeydown(e, b)}
								>
									<span className={isSel ? 'place-mini-name' : 'place-mini-ghostname'}>{b.name}</span>
									{isSel && (
										<>
											<span
												className="place-mini-edge place-mini-edge-w"
												title="Resize width from left"
												onPointerDown={(e) => {
													e.stopPropagation();
													onBlockPointerDown(e, b, pg.page, 'wl');
												}}
											/>
											<span
												className="place-mini-edge place-mini-edge-e"
												title="Resize width"
												onPointerDown={(e) => {
													e.stopPropagation();
													onBlockPointerDown(e, b, pg.page, 'w');
												}}
											/>
											<span
												className="place-mini-edge place-mini-edge-s"
												title="Resize height"
												onPointerDown={(e) => {
													e.stopPropagation();
													onBlockPointerDown(e, b, pg.page, 'h');
												}}
											/>
										</>
									)}
								</div>
							);
						})}
					</div>
				</div>
			))}
			{drag && (
				<div
					className="place-mini-ghost-drag"
					style={{ left: `${drag.cx + 14}px`, top: `${drag.cy + 16}px` } as CSSProperties}
				>
					{setNameOf(drag.index)}
				</div>
			)}
			<Separator decorative className="my-2 opacity-75" />
			{selectedExists && selected !== null ? (
				<div className="editor-field">
					<div className="editor-label">{setNameOf(selected)}</div>
					<div className="editor-button-group mb-sm flex-wrap">
						{Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
							<button
								key={`sel-page-${p}`}
								type="button"
								className={cn('editor-group-btn', pageOfSet(selected) === p && 'active', FOCUS_RING)}
								onClick={(e) => {
									e.stopPropagation();
									setPage(selected, p);
								}}
							>
								Page {p}
							</button>
						))}
						<button
							type="button"
							className={cn('editor-group-btn', !hasPlaceSet(selected) && 'active', FOCUS_RING)}
							title="Full width, stacked in document order"
							onClick={(e) => {
								e.stopPropagation();
								clearPlace(selected);
							}}
						>
							Full Width
						</button>
						<button
							type="button"
							className={cn('editor-group-btn btn-open-set-editor', FOCUS_RING)}
							title="Open set editor"
							onClick={(e) => {
								e.stopPropagation();
								openSetEditor(selected);
							}}
						>
							<LayoutGrid className="size-[1em]" aria-hidden="true" /> Edit Set
						</button>
					</div>
					<div className="editor-row-inline mb-sm">
						<div className="flex-1">
							<label htmlFor="page-mini-left" className="editor-sub-label">
								Left %
							</label>
							<input
								type="number"
								id="page-mini-left"
								name="pageMiniLeft"
								className={FOCUS_RING}
								min={0}
								max={100}
								step={0.5}
								value={numOf(selected, 'left')}
								onChange={(e) => setNum(selected, 'left', Number(e.target.value))}
							/>
						</div>
						<div className="flex-1">
							<label htmlFor="page-mini-width" className="editor-sub-label">
								Width %
							</label>
							<input
								type="number"
								id="page-mini-width"
								name="pageMiniWidth"
								className={FOCUS_RING}
								min={1}
								max={100}
								step={0.5}
								value={numOf(selected, 'width')}
								onChange={(e) => setNum(selected, 'width', Number(e.target.value))}
							/>
						</div>
					</div>
					<div className="editor-row-inline">
						<div className="flex-1">
							<label htmlFor="page-mini-top" className="editor-sub-label">
								Top
							</label>
							<input
								type="number"
								id="page-mini-top"
								name="pageMiniTop"
								className={FOCUS_RING}
								min={0}
								step={1}
								value={numOf(selected, 'top')}
								onChange={(e) => setNum(selected, 'top', Math.max(0, Math.round(Number(e.target.value) || 0)))}
							/>
						</div>
						<div className="flex-1">
							<label htmlFor="page-mini-height" className="editor-sub-label">
								Height
							</label>
							<input
								type="number"
								id="page-mini-height"
								name="pageMiniHeight"
								className={FOCUS_RING}
								min={1}
								step={1}
								value={numOf(selected, 'height')}
								onChange={(e) => setNum(selected, 'height', Math.max(1, Math.round(Number(e.target.value) || 1)))}
							/>
						</div>
					</div>
					<div className="editor-field-hint mt-xs">
						{hasPlaceSet(selected) ? (
							<span>
								Page {pageOfSet(selected)} · Left {numOf(selected, 'left')}% · Width {numOf(selected, 'width')}% · Top{' '}
								{numOf(selected, 'top')} · Height {numOf(selected, 'height')}
							</span>
						) : (
							<span>Full width · stacked in document order</span>
						)}
					</div>
				</div>
			) : (
				<div className="editor-field-hint">Select a set on the miniature to edit its placement.</div>
			)}
		</div>
	);
}

export default PageLayoutMini;

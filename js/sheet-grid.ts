// sheet-grid — nested-grid geometry with explicit coordinates.
//
// Layout is a grid at every level (page, set, trait) with placement local
// to the parent (2026-10-19, supersedes the band model). A set carries
// view.place {left, top, width, height}: left/width are percent of the
// parent width ("%"), top/height are relative row units, height is a floor
// (rows stay content-sized, nothing clips). place is sparse: omitted for a
// full-width set stacked in document order. Inside a set, view.parts places
// trait parts (name, rating, description, block, subtraits, trackLabel,
// track) as cells in the trait's grid, percent of the set.
import type { Character, TraitSet } from './model.ts';
import { ensureView, getView, isHiddenIn, resolveVisibility } from './model.ts';

// ---------- place primitives ----------

// Known trait-part names. Anything else in view.parts is an error.
export const KNOWN_PARTS = [
	'name',
	'rating',
	'description',
	'badge',
	'block',
	'subtraits',
	'trackLabel',
	'track',
] as const;
export type PartName = (typeof KNOWN_PARTS)[number] | string;

export function isKnownPart(part: string): boolean {
	return (KNOWN_PARTS as readonly string[]).includes(part) || part.startsWith('child:') || part.startsWith('child_');
}

// Parse a percent-of-parent value: "%" strings ("25%", decimals allowed)
// or a bare number (import-time form, normalized to "%" on the way in).
export function parsePct(value: unknown): number | null {
	if (typeof value === 'number') {
		return Number.isFinite(value) ? value : null;
	}
	if (typeof value === 'string') {
		const m = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*%$/);
		if (!m) return null;
		const n = Number(m[1]);
		return Number.isFinite(n) ? n : null;
	}
	return null;
}

// Emit the canonical stored form: a "%" string, up to 3 decimals.
export function formatPct(n: number): string {
	const r = Math.round(n * 1000) / 1000;
	return String(r) + '%';
}

export interface ParsedPlace {
	left: number;
	top: number;
	width: number;
	height: number;
}

// The parsed view.place, or null when absent (sparse full-width stacking)
// or malformed (validation reports it; the renderer stacks it).
export function placeOf(traitSet: TraitSet): ParsedPlace | null {
	const raw = getView(traitSet)?.place as unknown as Record<string, unknown> | undefined;
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const left = parsePct(raw.left);
	const width = parsePct(raw.width);
	const top = raw.top;
	const height = raw.height;
	if (left === null || width === null) return null;
	if (!Number.isInteger(top) || (top as number) < 0) return null;
	if (!Number.isInteger(height) || (height as number) < 1) return null;
	if (width <= 0 || left < 0 || left + width > 100 + 1e-6) return null;
	return { left, top: top as number, width, height: height as number };
}

// Normalize import-time forms in place: bare-number left/width become "%"
// strings. Returns true when the bag was rewritten. Stored files always
// carry the unit; a bare number at rest is a validation error, not valid.
export function normalizePlace(traitSet: unknown): boolean {
	const bag = getView(traitSet) as Record<string, unknown> | undefined;
	const raw = bag?.place as Record<string, unknown> | undefined;
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
	let changed = false;
	for (const k of ['left', 'width']) {
		if (typeof raw[k] === 'number' && Number.isFinite(raw[k] as number)) {
			raw[k] = formatPct(raw[k] as number);
			changed = true;
		}
	}
	return changed;
}

function round3(n: number): number {
	return Math.round(n * 1000) / 1000;
}

// Column intervals (%) from the union of left / left+width edges across a
// set of rects, anchored at 0 and 100 so leading/trailing gaps survive as
// their own intervals and every cell renders its exact rectangle.
export function columnsFromEdges(rects: { left: number; width: number }[]): number[] {
	const edges = new Set<number>([0, 100]);
	rects.forEach((r) => {
		edges.add(round3(r.left));
		edges.add(round3(r.left + r.width));
	});
	const sorted = [...edges].sort((a, b) => a - b);
	if (sorted.length < 2) return [100];
	const cols: number[] = [];
	for (let i = 0; i + 1 < sorted.length; i++) {
		const w = round3(sorted[i + 1] - sorted[i]);
		if (w > 0) cols.push(w);
	}
	return cols.length ? cols : [100];
}

// Grid lines (1-based) for a rect within page-union columns.
export function linesForRect(columns: number[], left: number, width: number): { col: number; span: number } {
	let acc = 0;
	let col = 1;
	let span = columns.length;
	for (let i = 0; i < columns.length; i++) {
		if (Math.abs(acc - left) < 1e-6) col = i + 1;
		acc = round3(acc + columns[i]);
		if (Math.abs(acc - (left + width)) < 1e-6) {
			span = i + 1 - col + 1;
			break;
		}
	}
	return { col, span: Math.max(1, span) };
}

export interface SheetSectionItem {
	traitSet: TraitSet;
	index: number;
}

export interface SheetGridCell {
	s: number;
	col: number;
	span: number;
	rowSpan: number;
	style?: string;
}

export interface SheetSection {
	type: 'grid' | 'full-width';
	columns: number[];
	ordered: SheetSectionItem[];
	cells: Record<number, SheetGridCell>;
}

// Page layout: placed sets group by top across document distance (the old
// band join); groups order by first-seen document position, interleaved
// with one full-width group per unplaced set (sparse stacking in document
// order). Adjacent placed groups merge into one grid whose rows come from
// the distinct top / top+height edges (auto-sized), so a tall cell runs
// the full height; unplaced sets stay full-width blocks between grids.
// Columns come from the page-union edges, so every cell renders its exact
// rectangle and vertical edges align across rows. Height is a floor via
// grid-row span plus min-height; rows stay content-sized.
export function getSheetSections(traitSets: TraitSet[], pageIndex: number, submode?: string | null): SheetSection[] {
	const pageSets: SheetSectionItem[] = [];
	(traitSets || []).forEach((traitSet, s) => {
		if (submode ? isHiddenIn(traitSet, submode) : resolveVisibility(traitSet) === 'hidden') return;
		const page = getView(traitSet)?.page || 1;
		if (page === pageIndex) {
			pageSets.push({ traitSet, index: s });
		}
	});

	const placed = pageSets.map((item) => ({ item, place: placeOf(item.traitSet) })).filter((e) => e.place !== null) as {
		item: SheetSectionItem;
		place: ParsedPlace;
	}[];
	const columns = columnsFromEdges(placed.map((e) => e.place));

	// Sequence slots in document order: each top's group (first-seen) and
	// each unplaced set take one slot; adjacent placed slots merge.
	const order: ({ kind: 'top'; top: number } | { kind: 'single'; index: number })[] = [];
	const seenTops = new Set<number>();
	pageSets.forEach((item) => {
		const place = placeOf(item.traitSet);
		if (!place) {
			order.push({ kind: 'single', index: item.index });
			return;
		}
		if (!seenTops.has(place.top)) {
			seenTops.add(place.top);
			order.push({ kind: 'top', top: place.top });
		}
	});

	const byIndex = new Map<number, { item: SheetSectionItem; place: ParsedPlace }>();
	placed.forEach((e) => byIndex.set(e.item.index, e));
	const bySetIndex = new Map<number, SheetSectionItem>();
	pageSets.forEach((item) => bySetIndex.set(item.index, item));

	const cellFor = (entry: { item: SheetSectionItem; place: ParsedPlace }, lines: number[]): SheetGridCell => {
		const { col, span } = linesForRect(columns, entry.place.left, entry.place.width);
		const start = lineFor(lines, entry.place.top);
		const end = lineFor(lines, entry.place.top + entry.place.height);
		let st = `grid-column: ${col} / span ${span}; grid-row: ${start} / ${end}; min-width: 0;`;
		const vAlign = getView(entry.item.traitSet)?.verticalAlign;
		if (entry.place.height > 1 && vAlign !== 'center' && vAlign !== 'bottom') {
			st += ` min-height: calc(( ${entry.place.height} - 1 ) * var(--place-row-unit, 3rem));`;
		}
		return { s: entry.item.index, col, span, rowSpan: entry.place.height, style: st };
	};

	const sections: SheetSection[] = [];
	let pending: { item: SheetSectionItem; place: ParsedPlace }[] = [];
	const flushGrid = () => {
		if (!pending.length) return;
		// Rows from the distinct top / top+height edges, auto-sized.
		const edgeSet = new Set<number>();
		pending.forEach((e) => {
			edgeSet.add(round3(e.place.top));
			edgeSet.add(round3(e.place.top + e.place.height));
		});
		const lines = [...edgeSet].sort((a, b) => a - b);
		const ordered: SheetSectionItem[] = [];
		const cells: Record<number, SheetGridCell> = {};
		pending.forEach((e) => {
			ordered.push(e.item);
			cells[e.item.index] = cellFor(e, lines);
		});
		sections.push({ type: 'grid', columns, ordered, cells });
		pending = [];
	};

	order.forEach((slot) => {
		if (slot.kind === 'single') {
			flushGrid();
			const item = bySetIndex.get(slot.index)!;
			sections.push({ type: 'full-width', columns: [100], ordered: [item], cells: {} });
			return;
		}
		pageSets.forEach((item) => {
			const e = byIndex.get(item.index);
			if (e && e.place.top === slot.top) pending.push(e);
		});
	});
	flushGrid();

	return sections;
}

function lineFor(lines: number[], edge: number): number {
	for (let i = 0; i < lines.length; i++) {
		if (Math.abs(lines[i] - edge) < 1e-6) return i + 1;
	}
	return lines.length + 1;
}

// grid-template-columns value for a section from its column intervals.
export function getSheetGridStyle(section: SheetSection): string {
	const cols = section.columns && section.columns.length ? section.columns : [100];
	return 'grid-template-columns: ' + cols.map((c) => `${round3(c)}%`).join(' ') + ';';
}

export function getSheetGridCells(section: SheetSection): SheetGridCell[] {
	return (section.ordered || []).map((entry) => section.cells[entry.index]).filter(Boolean);
}

// Overlapping (page, top) rectangles: strict 2D overlap (shared edges are
// fine, gaps are legal). Returns pairs of trait-set indices.
export function findPlaceOverlaps(entries: { index: number; place: ParsedPlace }[]): [number, number][] {
	const out: [number, number][] = [];
	for (let i = 0; i < entries.length; i++) {
		for (let j = i + 1; j < entries.length; j++) {
			const a = entries[i].place;
			const b = entries[j].place;
			const h = a.left < b.left + b.width - 1e-6 && b.left < a.left + a.width - 1e-6;
			const v = a.top < b.top + b.height && b.top < a.top + a.height;
			if (h && v) out.push([entries[i].index, entries[j].index]);
		}
	}
	return out;
}

// ---------- on-canvas layout scaffolding ----------

export type CanvasWidthPresetId = '33' | '50' | '67' | '100' | 'custom';

export const CANVAS_WIDTH_PRESETS: ReadonlyArray<{ id: '33' | '50' | '67' | '100'; label: string; pct: number }> = [
	{ id: '33', label: '⅓', pct: 33.333 },
	{ id: '50', label: '½', pct: 50 },
	{ id: '67', label: '⅔', pct: 66.667 },
	{ id: '100', label: 'Full', pct: 100 },
];

export function getTraitSetWidthPresetId(traitSet: TraitSet | null | undefined): CanvasWidthPresetId {
	if (!traitSet) return '100';
	const p = placeOf(traitSet);
	if (!p || p.width >= 99) return '100';
	if (Math.abs(p.width - 33.333) <= 2) return '33';
	if (Math.abs(p.width - 50) <= 2) return '50';
	if (Math.abs(p.width - 66.667) <= 2) return '67';
	return 'custom';
}

function collectPlacedOnPage(
	character: Character,
	page: number,
	excludeIndex: number,
): { index: number; place: ParsedPlace }[] {
	const out: { index: number; place: ParsedPlace }[] = [];
	(character.traitSets || []).forEach((ts, idx) => {
		if (idx === excludeIndex || !ts) return;
		const p = Number(getView(ts)?.page) || 1;
		if (p !== page) return;
		const pl = placeOf(ts);
		if (pl) out.push({ index: idx, place: pl });
	});
	return out;
}

function overlapsPlaced(cand: ParsedPlace, others: { index: number; place: ParsedPlace }[]): boolean {
	for (const o of others) {
		const b = o.place;
		const h = cand.left < b.left + b.width - 1e-6 && b.left < cand.left + cand.width - 1e-6;
		const v = cand.top < b.top + b.height && b.top < cand.top + cand.height;
		if (h && v) return true;
	}
	return false;
}

/**
 * Sets a trait set's width preset on the sheet canvas grid (`⅓`, `½`, `⅔`, or `Full`).
 * Setting `pct >= 100` removes `view.place` for sparse full-width stacking.
 */
export function setTraitSetWidthPreset(character: Character, setIndex: number, pct: number): Character {
	const nextChar = structuredClone(character);
	const ts = nextChar.traitSets?.[setIndex];
	if (!ts || typeof ts !== 'object') return nextChar;
	const view = ensureView(ts);

	if (pct >= 100) {
		delete view.place;
		return nextChar;
	}

	const page = Number(view.page) || 1;
	const curPlace = placeOf(ts);
	const others = collectPlacedOnPage(nextChar, page, setIndex);
	const clampedWidth = Math.max(10, Math.min(100, round3(pct)));
	const maxLeft = round3(100 - clampedWidth);

	if (curPlace) {
		const candidateStarts = [
			Math.max(0, Math.min(maxLeft, curPlace.left)),
			0,
			...others
				.filter((o) => o.place.top < curPlace.top + curPlace.height && curPlace.top < o.place.top + o.place.height)
				.map((o) => round3(o.place.left + o.place.width)),
			maxLeft,
		];
		for (const leftCand of candidateStarts) {
			if (leftCand < 0 || leftCand > maxLeft + 1e-6) continue;
			const cand: ParsedPlace = {
				left: round3(leftCand),
				top: curPlace.top,
				width: clampedWidth,
				height: curPlace.height,
			};
			if (!overlapsPlaced(cand, others)) {
				view.place = {
					left: formatPct(cand.left),
					top: cand.top,
					width: formatPct(cand.width),
					height: cand.height,
				};
				return nextChar;
			}
		}
		const maxBottom = others.reduce((m, o) => Math.max(m, o.place.top + o.place.height), 0);
		view.place = {
			left: '0%',
			top: maxBottom,
			width: formatPct(clampedWidth),
			height: curPlace.height,
		};
		return nextChar;
	}

	// Unplaced set: pair beside an adjacent placed sibling if space permits, otherwise next clean row.
	const prevSet = setIndex > 0 ? nextChar.traitSets?.[setIndex - 1] : undefined;
	if (prevSet && (Number(getView(prevSet)?.page) || 1) === page) {
		const prevPlace = placeOf(prevSet);
		if (prevPlace) {
			const candidateLeft = round3(prevPlace.left + prevPlace.width);
			if (candidateLeft + clampedWidth <= 100 + 1e-6) {
				const cand: ParsedPlace = {
					left: candidateLeft,
					top: prevPlace.top,
					width: clampedWidth,
					height: prevPlace.height,
				};
				if (!overlapsPlaced(cand, others)) {
					view.place = {
						left: formatPct(cand.left),
						top: cand.top,
						width: formatPct(cand.width),
						height: cand.height,
					};
					return nextChar;
				}
			}
		}
	}

	const nextSet = setIndex + 1 < (nextChar.traitSets?.length || 0) ? nextChar.traitSets?.[setIndex + 1] : undefined;
	if (nextSet && (Number(getView(nextSet)?.page) || 1) === page) {
		const nextPlace = placeOf(nextSet);
		if (nextPlace && nextPlace.left >= clampedWidth - 1e-6) {
			const cand: ParsedPlace = {
				left: 0,
				top: nextPlace.top,
				width: clampedWidth,
				height: nextPlace.height,
			};
			if (!overlapsPlaced(cand, others)) {
				view.place = {
					left: formatPct(cand.left),
					top: cand.top,
					width: formatPct(cand.width),
					height: cand.height,
				};
				return nextChar;
			}
		}
	}

	const nextFreeTop = others.reduce((m, o) => Math.max(m, o.place.top + o.place.height), 0);
	view.place = {
		left: '0%',
		top: nextFreeTop,
		width: formatPct(clampedWidth),
		height: 1,
	};
	return nextChar;
}

function computeNudgeResult(
	character: Character,
	setIndex: number,
	dir: -1 | 1,
): { nextLeft: number; swapIndex?: number; swapLeft?: number } | null {
	const ts = character.traitSets?.[setIndex];
	if (!ts) return null;
	const curPlace = placeOf(ts);
	if (!curPlace || curPlace.width >= 99) return null;
	const page = Number(getView(ts)?.page) || 1;
	const others = collectPlacedOnPage(character, page, setIndex);
	const sameRow = others
		.filter((o) => o.place.top < curPlace.top + curPlace.height && curPlace.top < o.place.top + o.place.height)
		.sort((a, b) => a.place.left - b.place.left);

	// 1. Swap horizontally with immediate same-row neighbor in `dir`
	const leftNeighbors = sameRow.filter((o) => o.place.left + o.place.width <= curPlace.left + 1e-6);
	const rightNeighbors = sameRow.filter((o) => o.place.left >= curPlace.left + curPlace.width - 1e-6);
	const immediate = dir === -1 ? leftNeighbors.at(-1) : rightNeighbors[0];
	if (immediate) {
		const sib = immediate.place;
		const othersWithoutSib = others.filter((o) => o.index !== immediate.index);
		if (dir === -1) {
			const gap = Math.max(0, round3(curPlace.left - (sib.left + sib.width)));
			const nextLeft = sib.left;
			const swapLeft = round3(nextLeft + curPlace.width + gap);
			if (
				nextLeft >= 0 &&
				swapLeft + sib.width <= 100 + 1e-6 &&
				!overlapsPlaced({ ...curPlace, left: nextLeft }, othersWithoutSib) &&
				!overlapsPlaced({ ...sib, left: swapLeft }, othersWithoutSib)
			) {
				return { nextLeft, swapIndex: immediate.index, swapLeft };
			}
		} else {
			const gap = Math.max(0, round3(sib.left - (curPlace.left + curPlace.width)));
			const swapLeft = curPlace.left;
			const nextLeft = round3(swapLeft + sib.width + gap);
			if (
				swapLeft >= 0 &&
				nextLeft + curPlace.width <= 100 + 1e-6 &&
				!overlapsPlaced({ ...curPlace, left: nextLeft }, othersWithoutSib) &&
				!overlapsPlaced({ ...sib, left: swapLeft }, othersWithoutSib)
			) {
				return { nextLeft, swapIndex: immediate.index, swapLeft };
			}
		}
	}

	// 2. Otherwise move into nearest legal open horizontal slot along the row
	const maxLeft = round3(100 - curPlace.width);
	const stops = Array.from(
		new Set([0, 16.667, 25, 33.333, 50, 66.667, maxLeft].map(round3).filter((x) => x >= 0 && x <= maxLeft + 1e-6)),
	).sort((a, b) => a - b);

	const ordered =
		dir === -1 ? stops.filter((x) => x < curPlace.left - 0.5).reverse() : stops.filter((x) => x > curPlace.left + 0.5);

	for (const candLeft of ordered) {
		if (!overlapsPlaced({ ...curPlace, left: candLeft }, others)) {
			return { nextLeft: candLeft };
		}
	}
	return null;
}

export function canNudgeTraitSetColumn(
	character: Character | null | undefined,
	setIndex: number,
	dir: -1 | 1,
): boolean {
	if (!character) return false;
	return computeNudgeResult(character, setIndex, dir) !== null;
}

/**
 * Nudges a placed trait set horizontally along its grid row (or swaps with an adjacent sibling).
 */
export function nudgeTraitSetColumn(character: Character, setIndex: number, dir: -1 | 1): Character {
	const res = computeNudgeResult(character, setIndex, dir);
	if (!res) return structuredClone(character);
	const nextChar = structuredClone(character);
	const ts = nextChar.traitSets?.[setIndex];
	const curPlace = ts ? placeOf(ts) : null;
	if (!ts || !curPlace) return nextChar;

	ensureView(ts).place = {
		left: formatPct(res.nextLeft),
		top: curPlace.top,
		width: formatPct(curPlace.width),
		height: curPlace.height,
	};

	if (res.swapIndex !== undefined && res.swapLeft !== undefined) {
		const sibTs = nextChar.traitSets?.[res.swapIndex];
		const sibPlace = sibTs ? placeOf(sibTs) : null;
		if (sibTs && sibPlace) {
			ensureView(sibTs).place = {
				left: formatPct(res.swapLeft),
				top: sibPlace.top,
				width: formatPct(sibPlace.width),
				height: sibPlace.height,
			};
		}
	}
	return nextChar;
}

// ---------- trait parts ----------

export interface PartsSpec {
	rating: 'inline' | 'above' | 'below' | 'none';
	ratingDice: number;
	trackDice: number; // 0 when no track cells
	description: boolean; // effective: feature on, not a statement set, rating not above (above carries desc in its asset box)
	badge?: boolean;
	block: boolean;
	subtraits: boolean;
}

// Compose a set's trait-part layout per the additive rules: base trait is
// the name cell; rating inline adds a column, below/above add a row, none
// adds nothing; track inline appends label + track columns in
// row 0, otherwise stacked full-width rows below; description and block are
// full-width cells in rows below, in that order. Widths are calibrated to
// the current rendering (5-die track ≈ 30%: rating 6% per die, track
// label 13%, track 5.4% per die, name takes the remainder).
export function buildParts(
	spec: PartsSpec,
): Record<string, { left: string; top: number; width: string; height: number }> {
	const ratingW = Math.round(6 * Math.max(1, Math.round(spec.ratingDice)) * 10) / 10;
	const trackDice = spec.trackDice ?? 0;
	const hasTrack = trackDice > 0;
	const trackW = hasTrack ? Math.round(5.4 * Math.max(1, Math.round(trackDice)) * 10) / 10 : 0;
	const labelW = hasTrack ? 13 : 0;
	const parts: Record<string, { left: string; top: number; width: string; height: number }> = {};
	let row = 0;

	if (spec.rating === 'inline') {
		const nameW = Math.round((100 - ratingW - labelW - trackW) * 10) / 10;
		let cursor = 0;
		parts.name = { left: formatPct(cursor), top: 0, width: formatPct(nameW), height: 1 };
		cursor = Math.round((cursor + nameW) * 10) / 10;
		parts.rating = { left: formatPct(cursor), top: 0, width: formatPct(ratingW), height: 1 };
		cursor = Math.round((cursor + ratingW) * 10) / 10;
		if (hasTrack) {
			parts.trackLabel = { left: formatPct(cursor), top: 0, width: formatPct(labelW), height: 1 };
			cursor = Math.round((cursor + labelW) * 10) / 10;
			// Last cell absorbs rounding drift so the row sums to 100.
			parts.track = {
				left: formatPct(cursor),
				top: 0,
				width: formatPct(Math.round((100 - cursor) * 10) / 10),
				height: 1,
			};
		}
		row = 1;
	} else if (spec.rating === 'above') {
		parts.rating = { left: '0%', top: 0, width: '100%', height: 1 };
		parts.name = { left: '0%', top: 1, width: '100%', height: 1 };
		row = 2;
	} else if (spec.rating === 'below') {
		parts.name = { left: '0%', top: 0, width: '100%', height: 1 };
		parts.rating = { left: '0%', top: 1, width: '100%', height: 1 };
		row = 2;
	} else {
		parts.name = { left: '0%', top: 0, width: '100%', height: 1 };
		row = 1;
	}

	if (hasTrack && spec.rating !== 'inline') {
		parts.trackLabel = { left: '0%', top: row, width: '100%', height: 1 };
		parts.track = { left: '0%', top: row + 1, width: '100%', height: 1 };
		row += 2;
	}
	if (spec.description) {
		parts.description = { left: '0%', top: row, width: '100%', height: 1 };
		row += 1;
	}
	if (spec.badge) {
		parts.badge = { left: '0%', top: row, width: '100%', height: 1 };
		row += 1;
	}
	if (spec.block) {
		parts.block = { left: '0%', top: row, width: '100%', height: 1 };
		row += 1;
	}
	if (spec.subtraits) {
		parts.subtraits = { left: '0%', top: row, width: '100%', height: 1 };
		row += 1;
	}
	return parts;
}

export interface PartGridCell {
	col: number;
	span: number;
	row: number;
	rowSpan: number;
}

// Trait-grid lines for a parts map: columns from the union of part edges,
// rows from top/height (1-based line = top + 1).
export function partsGrid(parts: Record<string, { left: string; top: number; width: string; height: number }>): {
	columns: number[];
	cells: Record<string, PartGridCell>;
} {
	const rects: { name: string; left: number; width: number; top: number; height: number }[] = [];
	for (const name of Object.keys(parts || {})) {
		const cell = parts[name];
		if (!cell || typeof cell !== 'object') continue;
		const left = parsePct(cell.left);
		const width = parsePct(cell.width);
		if (left === null || width === null) continue;
		rects.push({ name, left, width, top: cell.top, height: cell.height });
	}
	const columns = columnsFromEdges(rects);
	const cells: Record<string, PartGridCell> = {};
	rects.forEach((r) => {
		const { col, span } = linesForRect(columns, r.left, r.width);
		cells[r.name] = { col, span, row: r.top + 1, rowSpan: Math.max(1, r.height) };
	});
	return { columns, cells };
}

export function partCellStyle(
	grid: { columns: number[]; cells: Record<string, PartGridCell> } | null | undefined,
	part: string,
): string {
	const cell = grid?.cells?.[part];
	if (!cell) return '';
	return `grid-column: ${cell.col} / span ${cell.span}; grid-row: ${cell.row} / span ${cell.rowSpan}; min-width: 0;`;
}

// Grid tracks from the part edges. With floorName, the name cell's track
// is minmax(min-content, 1fr): it renders its stored percent exactly
// when content fits (fr takes the remainder the fixed tracks leave,
// which is the data share), and grows to the longest word instead of
// wrapping mid-word or sliding under dice when it does not.
// Single-track rows are unaffected. (Note: max(data%, min-content) does
// NOT parse in Chrome — the whole declaration drops — so the floor is a
// minmax, never a max.)
export function partsGridStyle(
	grid: { columns: number[]; cells: Record<string, PartGridCell> } | null | undefined,
	floorName = false,
): string {
	const cols = grid?.columns?.length ? grid.columns : [100];
	const nameCol = floorName ? grid?.cells?.name?.col : undefined;
	return (
		'grid-template-columns: ' +
		cols
			.map((c, i) => {
				if (nameCol === i + 1 && cols.length > 1) return 'minmax(min-content, 1fr)';
				return `${Math.round(c * 1000) / 1000}%`;
			})
			.join(' ') +
		';'
	);
}

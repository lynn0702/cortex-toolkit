import { useCallback, useRef } from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	ensureView,
	getRating,
	getView,
	resolvePpDelta,
	type Character,
	type Rating,
	type Trait,
	type TraitSet,
} from '@engine/model.ts';

export interface UseTraitSetPipsDeps {
	character: Character;
	traitSet: TraitSet;
	traitSets: TraitSet[];
	submode: string | null | undefined;
	printBlank: boolean | undefined;
	resolveTraitRating: (node: unknown, extra?: Array<unknown>) => Rating | undefined;
	getParts: (traitSetArg: TraitSet) => Record<string, unknown> | null | undefined;
	partsGridFor: (traitSetArg: TraitSet) => { cells?: Record<string, unknown> } | null;
	getPipChild: (node: unknown) => Trait | undefined;
	selectElement: (selector: Array<string | number | null | undefined>) => void;
	onUpdateCharacter: (character: Character) => void;
}

function blankPipTrait(): Trait {
	return { name: '', description: '', traits: [], tags: [], custom: {} };
}

function ensurePipTraitOnSet(ts: TraitSet, itemIndex: number): Trait {
	if (!ts.traits) ts.traits = [];
	while (ts.traits.length <= itemIndex) {
		ts.traits.push(blankPipTrait());
	}
	return ts.traits[itemIndex];
}

export function useTraitSetPips(deps: UseTraitSetPipsDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	const getPipConfig = useCallback((traitSetArg: TraitSet) => {
		const ctk = getView(traitSetArg);
		const p = ctk?.pips && typeof ctk.pips === 'object' ? ctk.pips : undefined;
		const perRow = p?.perRow ?? 5;
		const connected = p?.connected !== false;
		return {
			perRow: Math.max(1, perRow),
			connected,
			labels: p?.labels === true,
		};
	}, []);

	const getPipTrack = useCallback((traitSetArg: TraitSet): { count: number; filled: number } => {
		const rating = getRating(traitSetArg);
		let count = 5;
		let filled = 0;
		if (rating && rating.type === 'Pip') {
			if (Array.isArray(rating.range) && typeof rating.range[0] === 'number' && rating.range[0] > 0) {
				count = Math.floor(rating.range[0]);
			} else if (Array.isArray(rating.value) && rating.value.length > 0) {
				count = rating.value.length;
			}
			if (Array.isArray(rating.value)) {
				filled = rating.value.filter((v) => v === true).length;
			}
		}
		return { count, filled };
	}, []);

	const getPipRowCount = useCallback(
		(traitSetArg: TraitSet) => {
			const cfg = getPipConfig(traitSetArg);
			return Math.ceil(getPipTrack(traitSetArg).count / cfg.perRow);
		},
		[getPipConfig, getPipTrack],
	);

	const getPipRowCols = useCallback(
		(traitSetArg: TraitSet, rowIdx: number) => {
			const cfg = getPipConfig(traitSetArg);
			const remaining = getPipTrack(traitSetArg).count - (rowIdx - 1) * cfg.perRow;
			return Math.min(cfg.perRow, Math.max(0, remaining));
		},
		[getPipConfig, getPipTrack],
	);

	const getPipIndex = useCallback(
		(traitSetArg: TraitSet, rowIdx: number, colIdx: number) => {
			const cfg = getPipConfig(traitSetArg);
			return (rowIdx - 1) * cfg.perRow + (colIdx - 1);
		},
		[getPipConfig],
	);

	const commitCharacter = useCallback((nextChar: Character, changedSetIndex?: number) => {
		const d = depsRef.current;
		const curSetIdx = d.character?.traitSets ? d.character.traitSets.indexOf(d.traitSet) : -1;
		const nextTraitSet =
			curSetIdx !== -1 && nextChar.traitSets?.[curSetIdx]
				? nextChar.traitSets[curSetIdx]
				: changedSetIndex !== undefined && changedSetIndex === curSetIdx && nextChar.traitSets?.[changedSetIndex]
					? nextChar.traitSets[changedSetIndex]
					: d.traitSet;
		depsRef.current = {
			...d,
			character: nextChar,
			traitSets: nextChar.traitSets ?? d.traitSets,
			traitSet: nextTraitSet,
		};
		d.onUpdateCharacter(nextChar);
	}, []);

	const setPipTrack = useCallback(
		(traitSetIndex: number, count: number, filled: number) => {
			const d = depsRef.current;
			if (!d.character?.traitSets?.[traitSetIndex]) return;
			const nextChar = structuredClone(d.character);
			const ts = nextChar.traitSets[traitSetIndex];
			if (!ts) return;
			const bubbles: boolean[] = [];
			for (let i = 0; i < count; i++) bubbles.push(i < filled);
			ts.rating = { type: 'Pip', value: bubbles };
			commitCharacter(nextChar, traitSetIndex);
		},
		[commitCharacter],
	);

	const isPipFilled = useCallback(
		(traitSetArg: TraitSet, pipIdx: number) => {
			if (depsRef.current.printBlank) return false;
			return pipIdx < getPipTrack(traitSetArg).filled;
		},
		[getPipTrack],
	);

	const handlePipClick = useCallback(
		(traitSetIndex: number, pipIdx: number) => {
			const d = depsRef.current;
			if (d.submode === 'print') return;
			const ts = d.traitSets[traitSetIndex];
			if (!ts) return;
			const track = getPipTrack(ts);
			const curFilled = track.filled;
			const next = curFilled === pipIdx + 1 ? pipIdx : pipIdx + 1;
			setPipTrack(traitSetIndex, track.count, next);
		},
		[getPipTrack, setPipTrack],
	);

	const isPipLabels = useCallback(
		(traitSetArg: TraitSet) => {
			return getPipConfig(traitSetArg).labels === true;
		},
		[getPipConfig],
	);

	const pipRowFilled = useCallback((t: unknown, index: number, filledCount: number): boolean => {
		const d = depsRef.current;
		if (t && typeof t === 'object') {
			const rating = d.resolveTraitRating(t);
			if (rating && rating.type === 'Pip' && Array.isArray(rating.value) && rating.value.length) {
				return rating.value[0] === true;
			}
		}
		return !d.printBlank && index < filledCount;
	}, []);

	const pipRows = useCallback(
		(traitSetArg: TraitSet) => {
			const track = getPipTrack(traitSetArg);
			const traits = Array.isArray(traitSetArg?.traits) ? traitSetArg.traits : [];
			const n = Math.max(track.count, traits.length);
			const rows: { index: number; trait: Trait | null; filled: boolean; name: string }[] = [];
			for (let i = 0; i < n; i++) {
				const t = traits[i];
				const named = t && typeof t === 'object' && typeof t.name === 'string' && t.name.length ? t : null;
				rows.push({
					index: i,
					trait: named,
					filled: pipRowFilled(t, i, track.filled),
					name: named ? named.name || '' : '',
				});
			}
			return rows;
		},
		[getPipTrack, pipRowFilled],
	);

	const resolvePipBubbleCount = useCallback(
		(trait: Trait | undefined, r: { value: Array<number | boolean>; range?: number[] }): number => {
			if (Array.isArray(r.range) && r.range[0]) return r.range[0];
			const setR = getRating(depsRef.current.traitSet);
			const inheritedSetCount =
				setR?.type === 'Pip' ? (Array.isArray(setR.range) && setR.range[0] ? setR.range[0] : setR.value.length) : 0;
			if (getRating(trait)?.type === 'Pip') {
				return r.value.length || inheritedSetCount || 5;
			}
			return inheritedSetCount || r.value.length || 1;
		},
		[],
	);

	const getTraitPipBubbles = useCallback(
		(trait: Trait | undefined): boolean[] => {
			const r = depsRef.current.resolveTraitRating(trait);
			if (r && r.type === 'Pip' && Array.isArray(r.value)) {
				const count = resolvePipBubbleCount(trait, r);
				const bubbles: boolean[] = [];
				for (let i = 0; i < count; i++) bubbles.push(Boolean(r.value[i] === true));
				return bubbles;
			}
			return [];
		},
		[resolvePipBubbleCount],
	);

	const toggleTraitPipBubble = useCallback(
		(trait: Trait | undefined, pipIndex: number) => {
			const d = depsRef.current;
			if (d.submode === 'print' || !trait || !d.character) return;
			const setIdx = d.character.traitSets.indexOf(d.traitSet);
			if (setIdx === -1) return;
			let traitIdx = d.traitSet?.traits?.indexOf(trait) ?? -1;
			if (traitIdx === -1 && trait._lid) {
				traitIdx = d.traitSet?.traits?.findIndex((t) => t?._lid === trait._lid) ?? -1;
			}
			if (traitIdx === -1) return;
			const curTrait = d.traitSet?.traits?.[traitIdx] ?? trait;

			const r = d.resolveTraitRating(curTrait);
			if (!r || r.type !== 'Pip') return;
			const count = resolvePipBubbleCount(curTrait, r);
			const bubbles: boolean[] = [];
			for (let i = 0; i < count; i++) bubbles.push(Boolean(r.value[i] === true));
			bubbles[pipIndex] = !bubbles[pipIndex];
			const hasExplicitType = getRating(curTrait)?.type === 'Pip';

			const nextChar = structuredClone(d.character);
			const nextTrait = nextChar.traitSets[setIdx]?.traits?.[traitIdx];
			if (!nextTrait) return;
			nextTrait.rating = {
				...(hasExplicitType ? { type: 'Pip' as const } : {}),
				value: bubbles,
				...(Array.isArray(r.range) && r.range.length ? { range: [...r.range] } : {}),
			} as Trait['rating'];
			commitCharacter(nextChar, setIdx);
		},
		[commitCharacter, resolvePipBubbleCount],
	);

	const getDynamicChildParts = useCallback((traitSetArg: TraitSet): string[] => {
		const parts = depsRef.current.getParts(traitSetArg) || {};
		return Object.keys(parts).filter((k) => k.startsWith('child:') || k.startsWith('child_'));
	}, []);

	const parseChildPartKey = useCallback((partKey: string): { noun: string; kind: 'label' | 'rating' } => {
		if (partKey.startsWith('child:')) {
			const segs = partKey.slice(6).split(':');
			return { noun: segs[0] || 'Child', kind: segs[1] === 'rating' ? 'rating' : 'label' };
		}
		if (partKey.startsWith('child_')) {
			const rest = partKey.slice(6);
			if (rest.endsWith('_rating')) {
				return { noun: rest.slice(0, -7), kind: 'rating' };
			}
			if (rest.endsWith('_text') || rest.endsWith('_label')) {
				return { noun: rest.slice(0, -5), kind: 'label' };
			}
			return { noun: rest, kind: 'label' };
		}
		return { noun: partKey, kind: 'label' };
	}, []);

	const pipChildNouns = useCallback((traitSetArg?: TraitSet): Set<string> => {
		const d = depsRef.current;
		const nouns = new Set<string>(['pip']);
		const vLabel = getView(traitSetArg)?.labels?.pip;
		if (typeof vLabel === 'string' && vLabel.trim()) nouns.add(vLabel.trim().toLowerCase());
		const checkList = Array.isArray(traitSetArg?.traits) ? traitSetArg.traits : [];
		for (const t of checkList) {
			const child = d.getPipChild(t);
			if (!child) continue;
			if (typeof child.noun === 'string' && child.noun.trim()) nouns.add(child.noun.trim().toLowerCase());
			if (typeof child.name === 'string' && child.name.trim()) nouns.add(child.name.trim().toLowerCase());
		}
		return nouns;
	}, []);

	const isPipChildPart = useCallback(
		(partKey: string, traitSetArg?: TraitSet): boolean => {
			const n = parseChildPartKey(partKey).noun.toLowerCase();
			return pipChildNouns(traitSetArg || depsRef.current.traitSet).has(n);
		},
		[parseChildPartKey, pipChildNouns],
	);

	const hasChildPartCell = useCallback(
		(traitSetArg: TraitSet, noun: string, kind?: 'label' | 'rating'): boolean => {
			const grid = depsRef.current.partsGridFor(traitSetArg);
			if (!grid?.cells) return false;
			const n = noun.toLowerCase();
			const pipNouns = n === 'pip' ? pipChildNouns(traitSetArg) : null;
			return Object.keys(grid.cells).some((k) => {
				const parsed = parseChildPartKey(k);
				const cellNoun = parsed.noun.toLowerCase();
				if (cellNoun !== n && !(pipNouns && pipNouns.has(cellNoun))) return false;
				if (kind && parsed.kind !== kind) return false;
				return true;
			});
		},
		[parseChildPartKey, pipChildNouns],
	);

	const getChildTraitByNoun = useCallback((trait: Trait | undefined, noun: string): Trait | undefined => {
		if (!trait || !Array.isArray(trait.traits)) return undefined;
		const n = noun.trim().toLowerCase();
		const matches = trait.traits.filter((t: Trait) => {
			if (!t || typeof t !== 'object') return false;
			const tNoun = typeof t.noun === 'string' ? t.noun.trim().toLowerCase() : '';
			const tName = typeof t.name === 'string' ? t.name.trim().toLowerCase() : '';
			return tNoun === n || tName === n;
		});
		if (matches.length) {
			return matches.find((e: Trait) => resolvePpDelta(e) <= 0 && !getView(e)?.altRoll) || matches[0];
		}
		const blocks = characterCurioFunctions.blockChildren(trait, depsRef.current.traitSet);
		return blocks.find((e) => resolvePpDelta(e) <= 0 && !getView(e)?.altRoll);
	}, []);

	const ensurePipTrait = useCallback((traitSetIndex: number, itemIndex: number) => {
		const ts = depsRef.current.traitSets[traitSetIndex];
		if (!ts) return null;
		return ts.traits?.[itemIndex] ?? blankPipTrait();
	}, []);

	const togglePipRow = useCallback(
		(traitSetIndex: number, itemIndex: number) => {
			const d = depsRef.current;
			if (d.submode === 'print') return;
			const origTs = d.traitSets[traitSetIndex];
			if (!origTs) return;
			if (!isPipLabels(origTs)) {
				handlePipClick(traitSetIndex, itemIndex);
				return;
			}
			const nextChar = structuredClone(d.character);
			const nextTs = nextChar.traitSets[traitSetIndex];
			if (!nextTs) return;
			const trait = ensurePipTraitOnSet(nextTs, itemIndex);
			const next = !pipRowFilled(trait, itemIndex, 0);
			trait.rating = { type: 'Pip', value: [next] };
			commitCharacter(nextChar, traitSetIndex);
		},
		[commitCharacter, handlePipClick, isPipLabels, pipRowFilled],
	);

	const openPipRow = useCallback(
		(traitSetIndex: number, itemIndex: number) => {
			const d = depsRef.current;
			if (d.submode === 'print') return;
			const nextChar = structuredClone(d.character);
			const nextTs = nextChar.traitSets[traitSetIndex];
			if (!nextTs) return;
			ensurePipTraitOnSet(nextTs, itemIndex);
			commitCharacter(nextChar, traitSetIndex);
			d.selectElement(['trait', traitSetIndex, itemIndex]);
		},
		[commitCharacter],
	);

	const setPipRowName = useCallback(
		(traitSetIndex: number, itemIndex: number, name: string) => {
			const d = depsRef.current;
			if (d.submode === 'print') return;
			const clean = typeof name === 'string' ? name.trim() : '';
			const existing = d.traitSets[traitSetIndex]?.traits?.[itemIndex];
			if (existing && existing.name === clean) return;
			const nextChar = structuredClone(d.character);
			const nextTs = nextChar.traitSets[traitSetIndex];
			if (!nextTs) return;
			const trait = ensurePipTraitOnSet(nextTs, itemIndex);
			trait.name = clean;
			commitCharacter(nextChar, traitSetIndex);
		},
		[commitCharacter],
	);

	const addPipRow = useCallback(
		(traitSetIndex: number) => {
			const d = depsRef.current;
			if (!d.character?.traitSets?.[traitSetIndex]) return;
			const nextChar = structuredClone(d.character);
			const ts = nextChar.traitSets[traitSetIndex];
			if (!ts) return;
			if (!ts.traits) ts.traits = [];
			ts.traits.push(blankPipTrait());
			const track = getPipTrack(ts);
			if (track.count < ts.traits.length) {
				const bubbles: boolean[] = [];
				for (let i = 0; i < ts.traits.length; i++) bubbles.push(i < track.filled);
				ts.rating = { type: 'Pip', value: bubbles };
				const view = ensureView(ts);
				view.reservedSlots = ts.traits.length;
			}
			commitCharacter(nextChar, traitSetIndex);
		},
		[commitCharacter, getPipTrack],
	);

	return {
		getPipConfig,
		getPipRowCount,
		getPipRowCols,
		getPipIndex,
		getPipTrack,
		setPipTrack,
		isPipFilled,
		handlePipClick,
		isPipLabels,
		pipRowFilled,
		pipRows,
		getTraitPipBubbles,
		toggleTraitPipBubble,
		getDynamicChildParts,
		parseChildPartKey,
		pipChildNouns,
		isPipChildPart,
		hasChildPartCell,
		getChildTraitByNoun,
		ensurePipTrait,
		togglePipRow,
		openPipRow,
		setPipRowName,
		addPipRow,
	};
}

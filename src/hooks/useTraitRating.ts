import { useCallback, useMemo, useRef, useState } from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	applyTypeScopedRange,
	ensureView,
	getView,
	hasOutRange,
	isOutDie,
	isRated,
	keepsExtraDice,
	rangeTop,
	ratingDice,
	resolveHitches,
	resolvePpDelta,
	resolveRange,
	resolveRating,
	setRatingDice,
	setRatingDie,
	type Character,
	type Trait,
	type TraitSet,
} from '@engine/model.ts';

export const RATING_TYPES = ['Die', 'Dice', 'Counter', 'Pip'] as const;
export type TraitRatingKind = (typeof RATING_TYPES)[number];

export interface UseTraitRatingDeps {
	character: Character;
	traitSet: TraitSet | undefined;
	trait: Trait | undefined;
	ancestorFallbacks: Array<Trait | TraitSet | undefined>;
	isSubtraitMode: boolean;
	isSetSubtraitMode: boolean;
	syncCompanionSubtraits: (prevName?: string, draftCharacter?: Character) => void;
	onUpdateCharacter: (character: Character) => void;
}

function findTraitPathInSet(traits: Trait[] | undefined, target: Trait): number[] | null {
	if (!Array.isArray(traits)) return null;
	for (let i = 0; i < traits.length; i++) {
		const item = traits[i];
		if (!item || typeof item !== 'object') continue;
		if (item === target) return [i];
		const childPath = findTraitPathInSet(item.traits, target);
		if (childPath) return [i, ...childPath];
	}
	return null;
}

function findTraitPathByLid(traits: Trait[] | undefined, lid: string): number[] | null {
	if (!Array.isArray(traits)) return null;
	for (let i = 0; i < traits.length; i++) {
		const item = traits[i];
		if (!item || typeof item !== 'object') continue;
		if (item._lid === lid) return [i];
		const childPath = findTraitPathByLid(item.traits, lid);
		if (childPath) return [i, ...childPath];
	}
	return null;
}

function locateNodeInCharacter(
	character: Character,
	traitSet: TraitSet | undefined,
	trait: Trait | undefined,
): { setIdx: number; traitPath: number[] } | null {
	if (!trait || !Array.isArray(character.traitSets)) return null;
	const preferredSetIdx = traitSet ? character.traitSets.indexOf(traitSet) : -1;
	if (preferredSetIdx !== -1) {
		const path = findTraitPathInSet(character.traitSets[preferredSetIdx].traits, trait);
		if (path) return { setIdx: preferredSetIdx, traitPath: path };
	}
	for (let sIdx = 0; sIdx < character.traitSets.length; sIdx++) {
		const path = findTraitPathInSet(character.traitSets[sIdx]?.traits, trait);
		if (path) return { setIdx: sIdx, traitPath: path };
	}
	if (trait._lid) {
		if (preferredSetIdx !== -1) {
			const path = findTraitPathByLid(character.traitSets[preferredSetIdx].traits, trait._lid);
			if (path) return { setIdx: preferredSetIdx, traitPath: path };
		}
		for (let sIdx = 0; sIdx < character.traitSets.length; sIdx++) {
			const path = findTraitPathByLid(character.traitSets[sIdx]?.traits, trait._lid);
			if (path) return { setIdx: sIdx, traitPath: path };
		}
	}
	return null;
}

function resolvePathInCharacter(
	nextChar: Character,
	loc: { setIdx: number; traitPath: number[] },
): { nextSet: TraitSet; nextTrait: Trait; nextAncestors: Array<Trait | TraitSet> } | null {
	const nextSet = nextChar.traitSets?.[loc.setIdx];
	if (!nextSet) return null;
	let curTraits: Trait[] | undefined = nextSet.traits;
	let curTrait: Trait | undefined;
	const parents: Trait[] = [];
	for (const idx of loc.traitPath) {
		if (!Array.isArray(curTraits) || !curTraits[idx]) return null;
		if (curTrait) parents.unshift(curTrait);
		curTrait = curTraits[idx];
		curTraits = curTrait.traits;
	}
	if (!curTrait) return null;
	return { nextSet, nextTrait: curTrait, nextAncestors: [...parents, nextSet] };
}

export function useTraitRating(deps: UseTraitRatingDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	const { character, traitSet, trait, ancestorFallbacks, isSubtraitMode, isSetSubtraitMode } = deps;

	const withClonedTarget = useCallback(
		(
			fn: (ctx: {
				nextChar: Character;
				nextSet: TraitSet;
				nextTrait: Trait;
				nextAncestors: Array<Trait | TraitSet>;
			}) => boolean | void,
		) => {
			const d = depsRef.current;
			if (!d.trait || !d.character) return;
			const loc = locateNodeInCharacter(d.character, d.traitSet, d.trait);
			if (!loc) return;
			const nextChar = structuredClone(d.character);
			const resolved = resolvePathInCharacter(nextChar, loc);
			if (!resolved) return;
			const result = fn({ nextChar, ...resolved });
			if (result !== false) {
				depsRef.current = {
					...d,
					character: nextChar,
					traitSet: resolved.nextSet,
					trait: resolved.nextTrait,
					ancestorFallbacks: resolved.nextAncestors,
				};
				d.onUpdateCharacter(nextChar);
			}
		},
		[],
	);

	const isLabeledPipsSet = useMemo(() => {
		if (isSubtraitMode) return false;
		const v = getView(traitSet);
		return v?.style?.body === 'pips' && v?.pips?.labels === true;
	}, [isSubtraitMode, traitSet]);

	const pipRowChecked = useMemo(() => {
		const rating = resolveRating(trait, ancestorFallbacks);
		if (rating && rating.type === 'Pip' && Array.isArray(rating.value) && rating.value.length) {
			return rating.value[0] === true;
		}
		return false;
	}, [trait, ancestorFallbacks]);

	const setPipRowChecked = useCallback(
		(val: boolean) => {
			withClonedTarget(({ nextTrait }) => {
				nextTrait.rating = { type: 'Pip', value: [Boolean(val)] };
			});
		},
		[withClonedTarget],
	);

	const dice = useMemo(
		() => (trait ? characterCurioFunctions.getTraitDice(trait, ancestorFallbacks) : []),
		[trait, ancestorFallbacks],
	);

	const firstDieOf = useCallback((node: unknown) => {
		return ratingDice(resolveRating(node, depsRef.current.ancestorFallbacks))[0] || 0;
	}, []);

	const isDieActiveOf = useCallback(
		(node: unknown, size: number) => {
			return firstDieOf(node) === size;
		},
		[firstDieOf],
	);

	const availableValues = useMemo(
		() => (traitSet ? characterCurioFunctions.getTraitSetRatings(traitSet) : []),
		[traitSet],
	);

	// Effective ladder: own range -> set rating range -> set ratingLadder -> base.
	const dieRange = useMemo(() => resolveRange(trait, ancestorFallbacks), [trait, ancestorFallbacks]);

	// True when the trait states no Die/Dice range of its own and inherits.
	const isRangeInherited = useMemo(() => {
		const resolved = resolveRating(trait, ancestorFallbacks);
		const ownRange = trait?.rating?.range;
		return (
			!resolved ||
			(resolved.type !== 'Die' && resolved.type !== 'Dice') ||
			!Array.isArray(ownRange) ||
			ownRange.length === 0
		);
	}, [trait, ancestorFallbacks]);

	// Rated is the gate: a trait is rated iff it carries a rating.
	const isRatedTrait = useMemo(() => isRated(trait, ancestorFallbacks), [trait, ancestorFallbacks]);

	const [confirmRatingChange, setConfirmRatingChange] = useState<TraitRatingKind | null>(null);

	const addRating = useCallback(() => {
		withClonedTarget(({ nextSet, nextTrait }) => {
			const scale = nextSet ? characterCurioFunctions.getTraitSetRatings(nextSet) : [];
			const size = Array.isArray(scale) && scale.length ? scale[0] : 8;
			setRatingDie(nextTrait, size, Array.isArray(scale) && scale.length ? [...scale] : undefined);
		});
	}, [withClonedTarget]);

	const clearRating = useCallback(() => {
		setConfirmRatingChange(null);
		withClonedTarget(({ nextTrait }) => {
			delete nextTrait.rating;
			delete nextTrait.pool;
			if (nextTrait.isOut) nextTrait.isOut = false;
		});
	}, [withClonedTarget]);

	const ratingType = useMemo(() => resolveRating(trait, ancestorFallbacks)?.type ?? null, [trait, ancestorFallbacks]);

	const isSteppedTrackSet = useMemo(() => getView(traitSet)?.style?.body === 'die-track', [traitSet]);

	const isOut = useMemo(() => isOutDie(trait, ancestorFallbacks), [trait, ancestorFallbacks]);

	const outLabel = useMemo(() => {
		const labels = getView(traitSet)?.labels;
		if (labels && typeof labels.out === 'string') return labels.out;
		const endWord = getView(traitSet)?.endWord;
		if (typeof endWord === 'string') return endWord;
		return 'OUT';
	}, [traitSet]);

	// Out is a range option for Die/Dice ratings, defaulted off.
	const ratingHasOut = useMemo(() => {
		const r = resolveRating(trait, ancestorFallbacks);
		if (!r || (r.type !== 'Die' && r.type !== 'Dice')) return false;
		return hasOutRange(trait, ancestorFallbacks);
	}, [trait, ancestorFallbacks]);

	const setRatingHasOut = useCallback(
		(value: boolean) => {
			withClonedTarget(({ nextChar, nextSet, nextTrait, nextAncestors }) => {
				const d = depsRef.current;
				const resolved = resolveRating(nextTrait, nextAncestors);
				if (!resolved || (resolved.type !== 'Die' && resolved.type !== 'Dice')) return false;
				if (!nextTrait.rating || typeof nextTrait.rating !== 'object') {
					nextTrait.rating = {
						type: resolved.type,
						value: Array.isArray(resolved.value) ? [...resolved.value] : [],
					};
				}
				const r = nextTrait.rating as unknown as Record<string, unknown>;
				if (value) {
					if (!hasOutRange(undefined, nextAncestors)) {
						r.out = true;
					}
				} else {
					delete r.out;
					if (!d.isSubtraitMode && nextSet && getView(nextSet)?.outIndicator === true) {
						ensureView(nextSet).outIndicator = false;
					}
					if (isOutDie(nextTrait, nextAncestors) || nextTrait.isOut) {
						nextTrait.isOut = false;
						const range = resolveRange(nextTrait, nextAncestors);
						const fallbackDie = range[0] || 8;
						setRatingDie(nextTrait, fallbackDie);
					}
				}
				if (d.isSetSubtraitMode) {
					d.syncCompanionSubtraits(nextTrait.noun || nextTrait.name, nextChar);
				}
				return true;
			});
		},
		[withClonedTarget],
	);

	const shouldShowTrackOut = isSteppedTrackSet || ratingHasOut;

	const setRatingType = useCallback(
		(type: TraitRatingKind) => {
			setConfirmRatingChange(null);
			withClonedTarget(({ nextChar, nextSet, nextTrait, nextAncestors }) => {
				const d = depsRef.current;
				const cur = resolveRating(nextTrait, nextAncestors);
				if (cur?.type === type) return false;
				if (Array.isArray(nextTrait.traits)) {
					nextTrait.traits.forEach((ct) => {
						if (ct && typeof ct === 'object' && ct.rating) {
							ct.rating.value = [];
						}
					});
				}
				const scale = nextSet ? characterCurioFunctions.getTraitSetRatings(nextSet) : [];
				const size = Array.isArray(scale) && scale.length ? scale[0] : 8;
				const ownPrevRange = cur && Array.isArray(cur.range) && cur.range.length ? [...cur.range] : undefined;
				const curIsOut = isOutDie(nextTrait, nextAncestors);
				if ((cur?.type === 'Die' || cur?.type === 'Dice') && (type === 'Die' || type === 'Dice')) {
					const prevDice = cur && !curIsOut ? ratingDice(cur) : [];
					const list = prevDice.length ? prevDice : [size];
					if (type === 'Die') {
						nextTrait.isOut = false;
						delete nextTrait.pool;
						setRatingDie(nextTrait, list[0], ownPrevRange);
					} else {
						nextTrait.isOut = false;
						nextTrait.rating = {
							type: 'Dice',
							value: list,
							...(ownPrevRange ? { range: ownPrevRange } : {}),
							...(cur && (cur as { out?: unknown }).out === true ? { out: true } : {}),
						} as Trait['rating'];
						nextTrait.pool = true;
					}
				} else if (type === 'Die') {
					delete nextTrait.rating;
					delete nextTrait.pool;
					nextTrait.isOut = false;
					setRatingDie(nextTrait, size);
				} else if (type === 'Dice') {
					nextTrait.isOut = false;
					nextTrait.rating = { type: 'Dice', value: [size] };
					nextTrait.pool = true;
				} else if (type === 'Counter') {
					delete nextTrait.pool;
					nextTrait.isOut = false;
					nextTrait.rating = { type: 'Counter', value: [0], range: [0, 20] };
				} else {
					delete nextTrait.pool;
					nextTrait.isOut = false;
					nextTrait.rating = { type: 'Pip', value: [false] };
				}
				if (d.isSetSubtraitMode) {
					d.syncCompanionSubtraits(nextTrait.noun || nextTrait.name, nextChar);
				}
				return true;
			});
		},
		[withClonedTarget],
	);

	const requestRatingType = useCallback(
		(type: TraitRatingKind) => {
			const d = depsRef.current;
			const t = d.trait;
			if (!t) return;
			const cur = resolveRating(t, d.ancestorFallbacks);
			if (cur?.type === type) return;
			const hasChildValues =
				Array.isArray(t.traits) &&
				t.traits.some(
					(ct) =>
						resolveRating(ct, [t, ...d.ancestorFallbacks]) !== undefined ||
						(Array.isArray(ct?.traits) && ct.traits.length > 0),
				);
			if (hasChildValues) {
				setConfirmRatingChange(type);
			} else {
				setRatingType(type);
			}
		},
		[setRatingType],
	);

	// Counter inputs: a number field with its [min, max] range.
	const counterBoundsFor = useCallback(
		(t: Trait | undefined, fallbacks: Array<Trait | TraitSet | undefined>): [number, number] => {
			const r = resolveRating(t, fallbacks);
			if (r && r.type === 'Counter') {
				const nums = (r.range || []).filter((n): n is number => typeof n === 'number');
				if (nums.length >= 2) {
					const lo = nums[0];
					const hi = nums[1];
					return lo <= hi ? [lo, hi] : [hi, lo];
				}
			}
			return [0, 20];
		},
		[],
	);

	const counterBounds = useCallback((): [number, number] => {
		return counterBoundsFor(depsRef.current.trait, depsRef.current.ancestorFallbacks);
	}, [counterBoundsFor]);

	const counterNumber = useMemo(() => {
		const r = resolveRating(trait, ancestorFallbacks);
		if (r && r.type === 'Counter' && typeof r.value[0] === 'number') return r.value[0];
		return 0;
	}, [trait, ancestorFallbacks]);

	const setCounterNumber = useCallback(
		(val: number | string) => {
			withClonedTarget(({ nextTrait, nextAncestors }) => {
				const [lo, hi] = counterBoundsFor(nextTrait, nextAncestors);
				let n = Math.floor(Number(val));
				if (!Number.isFinite(n)) n = lo;
				n = Math.max(lo, Math.min(hi, n));
				nextTrait.rating = { type: 'Counter', value: [n], range: [lo, hi] };
			});
		},
		[counterBoundsFor, withClonedTarget],
	);

	const setCounterBound = useCallback(
		(which: 0 | 1, val: number | string) => {
			withClonedTarget(({ nextChar, nextSet, nextTrait, nextAncestors }) => {
				const d = depsRef.current;
				let [lo, hi] = counterBoundsFor(nextTrait, nextAncestors);
				const n = Math.floor(Number(val));
				if (!Number.isFinite(n)) return false;
				if (which === 0) {
					lo = n;
					if (lo > hi) hi = lo;
				} else {
					hi = n;
					if (hi < lo) lo = hi;
				}
				const resolved = resolveRating(nextTrait, nextAncestors);
				const cur = typeof resolved?.value[0] === 'number' ? (resolved.value[0] as number) : lo;
				nextTrait.rating = { type: 'Counter', value: [Math.max(lo, Math.min(hi, cur))], range: [lo, hi] };
				if (d.isSetSubtraitMode) {
					d.syncCompanionSubtraits(nextTrait.noun || nextTrait.name, nextChar);
				} else if (nextSet) {
					applyTypeScopedRange(nextSet, nextTrait);
				}
				return true;
			});
		},
		[counterBoundsFor, withClonedTarget],
	);

	const commitCounterBound = useCallback(
		(which: 0 | 1, event: Event | { target: EventTarget | null }) => {
			const el = event && (event.target as HTMLInputElement | null);
			setCounterBound(which, el ? el.value : NaN);
			if (el && document.activeElement === el) el.blur();
		},
		[setCounterBound],
	);

	// Pip inputs: a bubble row; a track is a list of bubbles.
	const pipBubbleCount = useMemo(() => {
		const r = resolveRating(trait, ancestorFallbacks);
		if (!r || r.type !== 'Pip') return 0;
		if (Array.isArray(r.range) && r.range[0]) return r.range[0];
		const setR = traitSet?.rating;
		const inheritedSetCount =
			setR?.type === 'Pip'
				? Array.isArray(setR.range) && setR.range[0]
					? Number(setR.range[0])
					: Array.isArray(setR.value)
						? setR.value.length
						: 0
				: 0;
		if (trait?.rating?.type === 'Pip') {
			return r.value.length || inheritedSetCount || 1;
		}
		return inheritedSetCount || r.value.length || 1;
	}, [trait, traitSet, ancestorFallbacks]);

	const pipBubbleAt = useCallback((index: number): boolean => {
		const r = resolveRating(depsRef.current.trait, depsRef.current.ancestorFallbacks);
		return Boolean(r && r.type === 'Pip' && r.value[index] === true);
	}, []);

	const togglePipBubble = useCallback(
		(index: number) => {
			withClonedTarget(({ nextTrait, nextSet, nextAncestors }) => {
				const r = resolveRating(nextTrait, nextAncestors);
				const setR = nextSet?.rating;
				const inheritedSetCount =
					setR?.type === 'Pip'
						? Array.isArray(setR.range) && setR.range[0]
							? Number(setR.range[0])
							: Array.isArray(setR.value)
								? setR.value.length
								: 0
						: 0;
				const curCount =
					r && r.type === 'Pip'
						? Array.isArray(r.range) && r.range[0]
							? r.range[0]
							: nextTrait.rating?.type === 'Pip'
								? r.value.length || inheritedSetCount || 1
								: inheritedSetCount || r.value.length || 1
						: 0;
				const n = Math.max(curCount, index + 1);
				const list: boolean[] = [];
				for (let i = 0; i < n; i++) {
					list.push(Boolean(r && r.type === 'Pip' && r.value[i] === true));
				}
				list[index] = !list[index];
				nextTrait.rating = { type: 'Pip', value: list };
			});
		},
		[withClonedTarget],
	);

	const setPipBubbleCount = useCallback(
		(count: number) => {
			withClonedTarget(({ nextTrait, nextAncestors }) => {
				const n = Math.max(1, Math.min(100, Math.floor(Number(count)) || 1));
				const cur = resolveRating(nextTrait, nextAncestors);
				const list: boolean[] = [];
				for (let i = 0; i < n; i++) {
					list.push(Boolean(cur && cur.type === 'Pip' && cur.value[i] === true));
				}
				nextTrait.rating = { type: 'Pip', value: list };
			});
		},
		[withClonedTarget],
	);

	const commitPipBubbleCount = useCallback(
		(event: Event | { target: EventTarget | null }) => {
			const el = event && (event.target as HTMLInputElement | null);
			setPipBubbleCount(el ? Number(el.value) : NaN);
			if (el && document.activeElement === el) el.blur();
		},
		[setPipBubbleCount],
	);

	const setTraitRange = useCallback(
		(scale: number[]) => {
			withClonedTarget(({ nextChar, nextSet, nextTrait, nextAncestors }) => {
				const d = depsRef.current;
				const rating = resolveRating(nextTrait, nextAncestors);
				if (!rating) return false;
				nextTrait.rating = {
					type: rating.type,
					value: [...rating.value],
					range: [...scale],
					...((rating as { out?: unknown }).out === true ? { out: true } : {}),
				} as Trait['rating'];
				if (d.isSetSubtraitMode) {
					d.syncCompanionSubtraits(nextTrait.noun || nextTrait.name, nextChar);
				} else if (nextSet) {
					applyTypeScopedRange(nextSet, nextTrait);
				}
				return true;
			});
		},
		[withClonedTarget],
	);

	const isRangeIncluded = useCallback(
		(size: number) => {
			return dieRange.includes(size);
		},
		[dieRange],
	);

	const toggleRangeOption = useCallback(
		(size: number) => {
			const d = depsRef.current;
			const curRange = d.trait ? resolveRange(d.trait, d.ancestorFallbacks) : dieRange;
			const base = [...curRange];
			const idx = base.indexOf(size);
			if (idx !== -1) base.splice(idx, 1);
			else base.push(size);
			base.sort((a, b) => a - b);
			setTraitRange(base);
		},
		[dieRange, setTraitRange],
	);

	const traitPool = useMemo(() => {
		if (trait && typeof trait.pool === 'boolean') return trait.pool;
		return Boolean(!isSubtraitMode && traitSet && traitSet.pool === true);
	}, [trait, traitSet, isSubtraitMode]);

	const setTraitPool = useCallback(
		(val: boolean) => {
			withClonedTarget(({ nextSet, nextTrait, nextAncestors }) => {
				const next = Boolean(val);
				nextTrait.pool = next;
				if (next) {
					const cur = resolveRating(nextTrait, nextAncestors);
					if (!cur || cur.type !== 'Dice') {
						const scale = nextSet ? characterCurioFunctions.getTraitSetRatings(nextSet) : [];
						const defaultSize = Array.isArray(scale) && scale.length ? scale[0] : 8;
						const curIsOut = isOutDie(nextTrait, nextAncestors);
						const prevDice = cur && !curIsOut ? ratingDice(cur) : [];
						const ownPrevRange =
							cur && (cur.type === 'Die' || cur.type === 'Dice') && Array.isArray(cur.range) && cur.range.length
								? [...cur.range]
								: undefined;
						nextTrait.isOut = false;
						nextTrait.rating = {
							type: 'Dice',
							value: prevDice.length ? prevDice : [defaultSize],
							...(ownPrevRange ? { range: ownPrevRange } : {}),
							...(cur && (cur as { out?: unknown }).out === true ? { out: true } : {}),
						} as Trait['rating'];
					}
				}
			});
		},
		[withClonedTarget],
	);

	const traitSpendable = trait && typeof trait.spendable === 'boolean' ? trait.spendable : false;

	const setTraitSpendable = useCallback(
		(val: boolean) => {
			withClonedTarget(({ nextTrait }) => {
				nextTrait.spendable = Boolean(val);
			});
		},
		[withClonedTarget],
	);

	const inheritedHitches = useMemo(() => resolveHitches(undefined, [trait, traitSet]), [trait, traitSet]);

	const traitHitches = trait && typeof trait.hitches === 'number' ? trait.hitches : inheritedHitches;

	const setTraitHitches = useCallback(
		(val: number | string | null | undefined) => {
			withClonedTarget(({ nextTrait }) => {
				const n = Number(val);
				nextTrait.hitches = Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
			});
		},
		[withClonedTarget],
	);

	const hitchesDiffers = Boolean(
		trait && typeof trait.hitches === 'number' && trait.hitches !== resolveHitches(undefined, [traitSet]),
	);

	const traitKeepsExtra = keepsExtraDice(trait);

	const setTraitKeepsExtra = useCallback(
		(val: number) => {
			withClonedTarget(({ nextTrait }) => {
				const n = Math.max(0, Math.min(4, Math.floor(Number(val) || 0)));
				if (n > 0) nextTrait.keepsExtra = n;
				else delete nextTrait.keepsExtra;
			});
		},
		[withClonedTarget],
	);

	const traitPpDelta = resolvePpDelta(trait);

	const setTraitPpDelta = useCallback(
		(val: number) => {
			withClonedTarget(({ nextTrait }) => {
				const n = Math.max(-5, Math.min(5, Math.trunc(Number(val) || 0)));
				if (n !== 0) nextTrait.ppDelta = n;
				else delete nextTrait.ppDelta;
			});
		},
		[withClonedTarget],
	);

	const getDieCount = useCallback(
		(size: number) => {
			return dice.filter((d: number) => d === size).length;
		},
		[dice],
	);

	const addDieToTrait = useCallback(
		(size: number) => {
			withClonedTarget(({ nextSet, nextTrait, nextAncestors }) => {
				const curDice = characterCurioFunctions.getTraitDice(nextTrait, nextAncestors);
				const current = [...curDice, size].sort((a, b) => b - a);
				characterCurioFunctions.setTraitDice(nextTrait, current);
				if (nextTrait.rating && typeof nextTrait.rating === 'object') {
					nextTrait.rating.type = 'Dice';
				}
				if (getView(nextSet)?.style?.body === 'dice-count') {
					ensureView(nextTrait).poolCount = current.length;
				}
			});
		},
		[withClonedTarget],
	);

	const removeDieFromTrait = useCallback(
		(size: number) => {
			withClonedTarget(({ nextSet, nextTrait, nextAncestors }) => {
				const current = [...characterCurioFunctions.getTraitDice(nextTrait, nextAncestors)];
				const idx = current.indexOf(size);
				if (idx === -1) return false;
				current.splice(idx, 1);
				characterCurioFunctions.setTraitDice(nextTrait, current);
				if (current.length > 0 && nextTrait.rating && typeof nextTrait.rating === 'object') {
					nextTrait.rating.type = 'Dice';
				}
				const viewBag = getView(nextTrait);
				if (viewBag && Array.isArray(viewBag.spentDice)) {
					viewBag.spentDice = viewBag.spentDice
						.filter((i: number) => i !== idx)
						.map((i: number) => (i > idx ? i - 1 : i));
					if (!viewBag.spentDice.length) delete viewBag.spentDice;
				}
				if (getView(nextSet)?.style?.body === 'dice-count') {
					ensureView(nextTrait).poolCount = current.length;
				}
				return true;
			});
		},
		[withClonedTarget],
	);

	const removeDieAtIndex = useCallback(
		(index: number) => {
			withClonedTarget(({ nextSet, nextTrait, nextAncestors }) => {
				const current = [...characterCurioFunctions.getTraitDice(nextTrait, nextAncestors)];
				if (index < 0 || index >= current.length) return false;
				current.splice(index, 1);
				characterCurioFunctions.setTraitDice(nextTrait, current);
				if (current.length > 0 && nextTrait.rating && typeof nextTrait.rating === 'object') {
					nextTrait.rating.type = 'Dice';
				}
				const viewBag = getView(nextTrait);
				if (viewBag && Array.isArray(viewBag.spentDice)) {
					viewBag.spentDice = viewBag.spentDice
						.filter((i: number) => i !== index)
						.map((i: number) => (i > index ? i - 1 : i));
					if (!viewBag.spentDice.length) delete viewBag.spentDice;
				}
				if (getView(nextSet)?.style?.body === 'dice-count') {
					ensureView(nextTrait).poolCount = current.length;
				}
				return true;
			});
		},
		[withClonedTarget],
	);

	const stepDownDieAtIndex = useCallback(
		(index: number) => {
			withClonedTarget(({ nextTrait, nextAncestors }) => {
				const current = [...characterCurioFunctions.getTraitDice(nextTrait, nextAncestors)];
				if (index < 0 || index >= current.length) return false;
				const currentSize = current[index];
				const sizes = [...resolveRange(nextTrait, nextAncestors)].reverse();
				const sIdx = sizes.indexOf(currentSize);
				if (sIdx !== -1 && sIdx < sizes.length - 1) {
					current[index] = sizes[sIdx + 1];
				} else {
					current.splice(index, 1);
				}
				current.sort((a, b) => b - a);
				characterCurioFunctions.setTraitDice(nextTrait, current);
				return true;
			});
		},
		[withClonedTarget],
	);

	const toggleTraitValue = useCallback(
		(val: number) => {
			withClonedTarget(({ nextTrait, nextAncestors }) => {
				const cur = ratingDice(resolveRating(nextTrait, nextAncestors))[0] || 0;
				const curIsOut = isOutDie(nextTrait, nextAncestors);
				if (val === cur && !curIsOut) {
					nextTrait.isOut = false;
					characterCurioFunctions.setTraitDice(nextTrait, []);
				} else {
					nextTrait.isOut = false;
					characterCurioFunctions.setTraitDice(nextTrait, [val]);
				}
			});
		},
		[withClonedTarget],
	);

	const toggleOutValue = useCallback(() => {
		withClonedTarget(({ nextTrait, nextAncestors }) => {
			if (isOutDie(nextTrait, nextAncestors)) {
				nextTrait.isOut = false;
				characterCurioFunctions.setTraitDice(nextTrait, []);
			} else {
				nextTrait.isOut = true;
				setRatingDie(nextTrait, rangeTop(nextTrait, nextAncestors) + 2);
				const r = nextTrait.rating as Record<string, unknown> | null | undefined;
				if (r && typeof r === 'object' && (r.type === 'Die' || r.type === 'Dice')) r.out = true;
			}
		});
	}, [withClonedTarget]);

	const getDieStepPrev = useCallback(
		(currentSize: number, range: number[] = dieRange): number | null => {
			if (!range.length) return null;
			const idx = range.indexOf(currentSize);
			if (idx !== -1) return idx > 0 ? range[idx - 1] : null;
			const smaller = range.filter((s) => s < currentSize);
			return smaller.at(-1) ?? null;
		},
		[dieRange],
	);

	const getDieStepNext = useCallback(
		(currentSize: number, range: number[] = dieRange): number | null => {
			if (!range.length) return null;
			const idx = range.indexOf(currentSize);
			if (idx !== -1) return idx < range.length - 1 ? range[idx + 1] : null;
			const larger = range.filter((s) => s > currentSize);
			return larger.length ? larger[0] : null;
		},
		[dieRange],
	);

	const singleDieStepPrev = useMemo<number | null>(() => {
		if (isOut) return rangeTop(trait, ancestorFallbacks);
		return getDieStepPrev(firstDieOf(trait));
	}, [isOut, trait, ancestorFallbacks, getDieStepPrev, firstDieOf]);

	const singleDieStepNext = useMemo<number | 'out' | null>(() => {
		if (isOut) return null;
		const next = getDieStepNext(firstDieOf(trait));
		if (next !== null) return next;
		if (shouldShowTrackOut && firstDieOf(trait) > 0) {
			return 'out';
		}
		return null;
	}, [isOut, getDieStepNext, firstDieOf, trait, shouldShowTrackOut]);

	const stepSingleDieDown = useCallback(() => {
		withClonedTarget(({ nextTrait, nextAncestors }) => {
			const range = resolveRange(nextTrait, nextAncestors);
			const prev = isOutDie(nextTrait, nextAncestors)
				? rangeTop(nextTrait, nextAncestors)
				: getDieStepPrev(firstDieOf(nextTrait), range);
			if (prev === null) return false;
			nextTrait.isOut = false;
			setRatingDie(nextTrait, prev);
			return true;
		});
	}, [firstDieOf, getDieStepPrev, withClonedTarget]);

	const stepSingleDieUp = useCallback(() => {
		withClonedTarget(({ nextTrait, nextAncestors }) => {
			if (isOutDie(nextTrait, nextAncestors)) return false;
			const range = resolveRange(nextTrait, nextAncestors);
			const cur = firstDieOf(nextTrait);
			const next = getDieStepNext(cur, range);
			if (next !== null) {
				nextTrait.isOut = false;
				setRatingDie(nextTrait, next);
				return true;
			}
			if (shouldShowTrackOut && cur > 0) {
				nextTrait.isOut = true;
				setRatingDie(nextTrait, rangeTop(nextTrait, nextAncestors) + 2);
				return true;
			}
			return false;
		});
	}, [firstDieOf, getDieStepNext, shouldShowTrackOut, withClonedTarget]);

	const stepDownDieAtIndexAlongRange = useCallback(
		(index: number) => {
			withClonedTarget(({ nextSet, nextTrait, nextAncestors }) => {
				const current = [...characterCurioFunctions.getTraitDice(nextTrait, nextAncestors)];
				if (index < 0 || index >= current.length) return false;
				const range = resolveRange(nextTrait, nextAncestors);
				const prev = getDieStepPrev(current[index], range);
				if (prev === null) return false;
				current[index] = prev;
				setRatingDice(nextTrait, current);
				if (getView(nextSet)?.style?.body === 'dice-count') {
					ensureView(nextTrait).poolCount = current.length;
				}
				return true;
			});
		},
		[getDieStepPrev, withClonedTarget],
	);

	const stepUpDieAtIndexAlongRange = useCallback(
		(index: number) => {
			withClonedTarget(({ nextSet, nextTrait, nextAncestors }) => {
				const current = [...characterCurioFunctions.getTraitDice(nextTrait, nextAncestors)];
				if (index < 0 || index >= current.length) return false;
				const range = resolveRange(nextTrait, nextAncestors);
				const next = getDieStepNext(current[index], range);
				if (next === null) return false;
				current[index] = next;
				setRatingDice(nextTrait, current);
				if (getView(nextSet)?.style?.body === 'dice-count') {
					ensureView(nextTrait).poolCount = current.length;
				}
				return true;
			});
		},
		[getDieStepNext, withClonedTarget],
	);

	const stepCounterDown = useCallback(() => {
		withClonedTarget(({ nextTrait, nextAncestors }) => {
			const [lo, hi] = counterBoundsFor(nextTrait, nextAncestors);
			const r = resolveRating(nextTrait, nextAncestors);
			const cur = r && r.type === 'Counter' && typeof r.value[0] === 'number' ? r.value[0] : 0;
			if (cur <= lo) return false;
			nextTrait.rating = { type: 'Counter', value: [cur - 1], range: [lo, hi] };
			return true;
		});
	}, [counterBoundsFor, withClonedTarget]);

	const stepCounterUp = useCallback(() => {
		withClonedTarget(({ nextTrait, nextAncestors }) => {
			const [lo, hi] = counterBoundsFor(nextTrait, nextAncestors);
			const r = resolveRating(nextTrait, nextAncestors);
			const cur = r && r.type === 'Counter' && typeof r.value[0] === 'number' ? r.value[0] : 0;
			if (cur >= hi) return false;
			nextTrait.rating = { type: 'Counter', value: [cur + 1], range: [lo, hi] };
			return true;
		});
	}, [counterBoundsFor, withClonedTarget]);

	const isCustomTraitRange = useMemo(() => {
		if (isRangeInherited) return false;
		const r = trait?.rating?.range;
		if (!Array.isArray(r)) return false;
		if (ratingType === 'Counter') {
			return !(r.length === 2 && r[0] === 0 && r[1] === 20);
		}
		const std = [4, 6, 8, 10, 12];
		return !(r.length === std.length && r.every((v: number, i: number) => v === std[i]));
	}, [isRangeInherited, ratingType, trait]);

	return {
		RATING_TYPES,
		isLabeledPipsSet,
		pipRowChecked,
		setPipRowChecked,
		dice,
		firstDieOf,
		isDieActiveOf,
		availableValues,
		dieRange,
		isRangeInherited,
		isRatedTrait,
		confirmRatingChange,
		setConfirmRatingChange,
		addRating,
		clearRating,
		ratingType,
		isSteppedTrackSet,
		isOut,
		outLabel,
		ratingHasOut,
		setRatingHasOut,
		shouldShowTrackOut,
		requestRatingType,
		setRatingType,
		counterBounds,
		counterNumber,
		setCounterNumber,
		setCounterBound,
		commitCounterBound,
		commitPipBubbleCount,
		pipBubbleCount,
		pipBubbleAt,
		togglePipBubble,
		setPipBubbleCount,
		setTraitRange,
		isRangeIncluded,
		toggleRangeOption,
		traitPool,
		setTraitPool,
		traitSpendable,
		setTraitSpendable,
		inheritedHitches,
		traitHitches,
		setTraitHitches,
		hitchesDiffers,
		traitKeepsExtra,
		setTraitKeepsExtra,
		traitPpDelta,
		setTraitPpDelta,
		getDieCount,
		addDieToTrait,
		removeDieFromTrait,
		removeDieAtIndex,
		stepDownDieAtIndex,
		toggleTraitValue,
		toggleOutValue,
		getDieStepPrev,
		getDieStepNext,
		singleDieStepPrev,
		singleDieStepNext,
		stepSingleDieDown,
		stepSingleDieUp,
		stepDownDieAtIndexAlongRange,
		stepUpDieAtIndexAlongRange,
		stepCounterDown,
		stepCounterUp,
		isCustomTraitRange,
	};
}

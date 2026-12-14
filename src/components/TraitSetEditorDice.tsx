import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
	getRating,
	getView,
	hasOutRange,
	isOutDie,
	preserveInheritedTraitTypes,
	rangeTop,
	ratingDice,
	resolveRange,
	resolveRating,
	setRatingDie,
	type Character,
	type TraitSet,
} from '@engine/model.ts';
import { useTraitSetEditor } from '@/hooks/useTraitSetEditor.tsx';
import { NumberStepper } from '@/components/ui/number-stepper';
import { cn } from '@/lib/utils';

const RATING_TYPES = ['Die', 'Dice', 'Counter', 'Pip'] as const;
const LADDER_DICE = [4, 6, 8, 10, 12] as const;
const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

type RatingType = (typeof RATING_TYPES)[number];

export function TraitSetEditorDice() {
	const {
		character,
		needsDiceUI,
		styleBody,
		isRatingIncluded,
		toggleRatingOption,
		getDieDisplayValue,
		traitSet,
		setRating,
		setSetRating,
		ratingLadder,
		updateCharacter,
		setSubtraits,
		openSetSubtrait,
		removeSetSubtrait,
		createSubtrait,
		isPool,
		setIsPool,
		setSpendable,
		setSetSpendable,
		setEditableOnSheet,
		setSetEditableOnSheet,
		setHitches,
		setSetHitches,
		traitSetID,
		includeOut,
		setIncludeOut,
		endWord,
		setEndWord,
		ratingDisplay,
		setRatingDisplay,
	} = useTraitSetEditor();

	const [confirmRatingChange, setConfirmRatingChange] = useState<RatingType | null>(null);

	useEffect(() => {
		setConfirmRatingChange(null);
	}, [traitSetID]);

	const withClonedSet = useCallback(
		(fn: (nextChar: Character, nextSet: TraitSet) => boolean | void) => {
			const ts = character?.traitSets?.[traitSetID];
			if (!character || !ts) return;
			const nextChar = structuredClone(character);
			const nextSet = nextChar.traitSets?.[traitSetID];
			if (!nextSet) return;
			const res = fn(nextChar, nextSet);
			if (res !== false) {
				updateCharacter(nextChar);
			}
		},
		[character, traitSetID, updateCharacter],
	);

	const ratingType = getRating(traitSet)?.type ?? null;

	const effectiveRatingType = useMemo<RatingType | null>(() => {
		if (ratingType) return ratingType;
		const traits = Array.isArray(traitSet?.traits) ? traitSet.traits : [];
		const childTypes = traits.map((t) => resolveRating(t, traitSet ? [traitSet] : [])?.type).filter(Boolean);
		if (childTypes.length > 0 && childTypes.every((t) => t === childTypes[0])) {
			return childTypes[0] as RatingType;
		}
		return null;
	}, [ratingType, traitSet]);

	const isDiceFamily = effectiveRatingType !== 'Counter' && effectiveRatingType !== 'Pip';
	const showRatingSection = needsDiceUI && styleBody !== 'list' && styleBody !== 'pips';

	const setDieRange = useMemo(() => resolveRange(traitSet), [traitSet]);
	const shouldShowSetOut = Boolean(
		getView(traitSet)?.style?.body === 'die-track' || hasOutRange(traitSet, traitSet ? [traitSet] : []),
	);
	const isSetOut = Boolean(isOutDie(traitSet, traitSet ? [traitSet] : []));

	const setOutLabel = useMemo(() => {
		const labels = getView(traitSet)?.labels;
		if (labels && typeof labels.out === 'string' && labels.out.length) return labels.out;
		return 'OUT';
	}, [traitSet]);

	function setRatingType(type: RatingType) {
		setConfirmRatingChange(null);
		withClonedSet((_nextChar, ts) => {
			const cur = getRating(ts);
			if (cur?.type === type) return false;
			const scale = ratingLadder;
			const size = Array.isArray(scale) && scale.length ? scale[0] : 8;
			if (Array.isArray(ts.traits)) {
				ts.traits.forEach((ct) => {
					if (ct && typeof ct === 'object') {
						if (getView(ct)?.part === 'block') return;
						if (ct.rating && typeof ct.rating === 'object') {
							ct.rating = {
								value: type === 'Counter' ? [0] : type === 'Pip' ? [false] : [size],
							};
						}
						if (type !== 'Dice' && 'pool' in ct) delete ct.pool;
						if ('isOut' in ct) delete ct.isOut;
					}
				});
			}
			const ownPrevRange = cur && Array.isArray(cur.range) && cur.range.length ? [...cur.range] : undefined;
			if ((cur?.type === 'Die' || cur?.type === 'Dice') && (type === 'Die' || type === 'Dice')) {
				const dice = cur ? ratingDice(cur) : [];
				const list = dice.length ? dice : [size];
				if (type === 'Die') {
					setRatingDie(ts, list[0], ownPrevRange);
					delete ts.pool;
				} else {
					ts.rating = {
						type: 'Dice',
						value: list,
						...(ownPrevRange ? { range: ownPrevRange } : {}),
						...(cur && (cur as unknown as Record<string, unknown>).out === true ? { out: true } : {}),
					};
					ts.pool = true;
				}
			} else if (type === 'Die') {
				setRatingDie(ts, size);
				delete ts.pool;
			} else if (type === 'Dice') {
				ts.rating = { type: 'Dice', value: [size] };
				ts.pool = true;
			} else if (type === 'Counter') {
				ts.rating = { type: 'Counter', value: [0], range: [0, 20] };
				delete ts.pool;
			} else {
				ts.rating = { type: 'Pip', value: [false] };
				delete ts.pool;
			}
		});
	}

	function requestRatingType(type: RatingType) {
		if (!traitSet) return;
		const cur = getRating(traitSet);
		if ((cur?.type ?? effectiveRatingType) === type) return;
		const hasChildValues =
			Array.isArray(traitSet.traits) &&
			traitSet.traits.some(
				(ct) =>
					getView(ct)?.part !== 'block' &&
					(resolveRating(ct, [traitSet]) !== undefined || (Array.isArray(ct?.traits) && ct.traits.length > 0)),
			);
		if (hasChildValues) {
			setConfirmRatingChange(type);
		} else {
			setRatingType(type);
		}
	}

	function clearSetRating() {
		withClonedSet((_nextChar, ts) => {
			preserveInheritedTraitTypes(ts);
			delete ts.rating;
			delete ts.pool;
		});
	}

	function toggleSetRating(size: number | null) {
		if (size === null) {
			clearSetRating();
			return;
		}
		setSetRating(!isSetOut && setRating === size ? null : size);
	}

	function toggleSetOutValue() {
		withClonedSet((_nextChar, ts) => {
			if (isSetOut) {
				preserveInheritedTraitTypes(ts);
				delete ts.rating;
			} else {
				setRatingDie(ts, rangeTop(ts, [ts]) + 2);
				if (ts.rating && typeof ts.rating === 'object') {
					(ts.rating as unknown as Record<string, unknown>).out = true;
				}
			}
		});
	}

	const setDiceList = useMemo(() => {
		const r = getRating(traitSet);
		return r && r.type === 'Dice' ? ratingDice(r) : [];
	}, [traitSet]);

	function writeSetDice(next: number[]) {
		withClonedSet((_nextChar, ts) => {
			const prev = ts.rating && typeof ts.rating === 'object' && !Array.isArray(ts.rating) ? ts.rating : {};
			ts.rating = {
				...prev,
				type: 'Dice',
				value: next,
			};
		});
	}

	function getSetDieCount(size: number) {
		return setDiceList.filter((d) => d === size).length;
	}

	function addDieToSet(size: number) {
		writeSetDice([...setDiceList, size].sort((a, b) => b - a));
	}

	function removeDieFromSet(size: number) {
		const current = [...setDiceList];
		const idx = current.indexOf(size);
		if (idx !== -1) {
			current.splice(idx, 1);
			writeSetDice(current);
		}
	}

	function removeSetDieAtIndex(index: number) {
		const current = [...setDiceList];
		if (index >= 0 && index < current.length) {
			current.splice(index, 1);
			writeSetDice(current);
		}
	}

	function stepDownSetDieAtIndex(index: number) {
		const current = [...setDiceList];
		if (index >= 0 && index < current.length) {
			const sizes = [...setDieRange].reverse();
			const sIdx = sizes.indexOf(current[index]);
			if (sIdx !== -1 && sIdx < sizes.length - 1) {
				current[index] = sizes[sIdx + 1];
			} else {
				current.splice(index, 1);
			}
			current.sort((a, b) => b - a);
			writeSetDice(current);
		}
	}

	function firstInheritedChildRatingOn(ts: TraitSet | null, expectedType: 'Counter' | 'Pip') {
		const traits = Array.isArray(ts?.traits) ? ts.traits : [];
		for (const ct of traits) {
			const r = resolveRating(ct, ts ? [ts] : []);
			if (r?.type === expectedType) return r;
		}
		return null;
	}

	function counterBoundsOn(ts: TraitSet | null): [number, number] {
		const r = getRating(ts) ?? firstInheritedChildRatingOn(ts, 'Counter');
		if (r && r.type === 'Counter') {
			const nums = (r.range || []).filter((n): n is number => typeof n === 'number');
			if (nums.length >= 2) {
				const lo = nums[0];
				const hi = nums[1];
				return lo <= hi ? [lo, hi] : [hi, lo];
			}
		}
		return [0, 20];
	}

	const [counterMin, counterMax] = counterBoundsOn(traitSet);
	const setCounterNumber = (() => {
		const r = getRating(traitSet) ?? firstInheritedChildRatingOn(traitSet, 'Counter');
		if (r && r.type === 'Counter' && typeof r.value[0] === 'number') return r.value[0];
		return 0;
	})();

	function commitCounterNumber(val: number | string) {
		withClonedSet((_nextChar, ts) => {
			const [lo, hi] = counterBoundsOn(ts);
			let n = Math.floor(Number(val));
			if (!Number.isFinite(n)) n = lo;
			n = Math.max(lo, Math.min(hi, n));
			ts.rating = { type: 'Counter', value: [n], range: [lo, hi] };
		});
	}

	const [minDraft, setMinDraft] = useState(String(counterMin));
	const [maxDraft, setMaxDraft] = useState(String(counterMax));
	useEffect(() => {
		setMinDraft(String(counterMin));
		setMaxDraft(String(counterMax));
	}, [counterMin, counterMax]);

	function commitCounterBound(which: 0 | 1, rawValue: string, blurEl?: HTMLInputElement | null) {
		const n = Math.floor(Number(rawValue));
		if (Number.isFinite(n)) {
			withClonedSet((_nextChar, ts) => {
				let [lo, hi] = counterBoundsOn(ts);
				if (which === 0) {
					lo = n;
					if (lo > hi) hi = lo;
				} else {
					hi = n;
					if (hi < lo) lo = hi;
				}
				const curSource = getRating(ts) ?? firstInheritedChildRatingOn(ts, 'Counter');
				const cur = typeof curSource?.value[0] === 'number' ? curSource.value[0] : lo;
				ts.rating = { type: 'Counter', value: [Math.max(lo, Math.min(hi, cur))], range: [lo, hi] };
			});
		}
		if (blurEl && typeof document !== 'undefined' && document.activeElement === blurEl) {
			blurEl.blur();
		}
	}

	const setPipBubbleCount = useMemo(() => {
		const r = getRating(traitSet) ?? firstInheritedChildRatingOn(traitSet, 'Pip');
		if (!r || r.type !== 'Pip') return 0;
		if (Array.isArray(r.range) && r.range[0]) return r.range[0];
		return r.value.length;
	}, [traitSet]);

	const [pipCountDraft, setPipCountDraft] = useState(String(setPipBubbleCount));
	useEffect(() => {
		setPipCountDraft(String(setPipBubbleCount));
	}, [setPipBubbleCount]);

	function pipBubbleAt(index: number): boolean {
		const r = getRating(traitSet) ?? firstInheritedChildRatingOn(traitSet, 'Pip');
		return Boolean(r && r.type === 'Pip' && r.value[index] === true);
	}

	function togglePipBubble(index: number) {
		withClonedSet((_nextChar, ts) => {
			const n = Math.max(setPipBubbleCount, index + 1);
			const cur = getRating(ts) ?? firstInheritedChildRatingOn(ts, 'Pip');
			const list: boolean[] = [];
			for (let i = 0; i < n; i++) {
				list.push(Boolean(cur && cur.type === 'Pip' && cur.value[i] === true));
			}
			list[index] = !list[index];
			ts.rating = { type: 'Pip', value: list };
		});
	}

	function updatePipBubbleCount(count: number) {
		withClonedSet((_nextChar, ts) => {
			const clamped = Math.max(1, Math.min(100, Math.floor(Number(count)) || 1));
			const cur = getRating(ts) ?? firstInheritedChildRatingOn(ts, 'Pip');
			const list: boolean[] = [];
			for (let i = 0; i < clamped; i++) {
				list.push(Boolean(cur && cur.type === 'Pip' && cur.value[i] === true));
			}
			ts.rating = { type: 'Pip', value: list };
			if (Array.isArray(ts.traits)) {
				ts.traits.forEach((ct) => {
					if (!ct || typeof ct !== 'object' || !ct.rating || typeof ct.rating !== 'object') return;
					const resolvedChild = resolveRating(ct, [ts]);
					if (resolvedChild?.type === 'Pip' && ct.rating.type === 'Pip') {
						const childList: boolean[] = [];
						for (let i = 0; i < clamped; i++) {
							childList.push(Boolean(Array.isArray(ct.rating.value) && ct.rating.value[i] === true));
						}
						ct.rating = { type: 'Pip', value: childList };
					}
				});
			}
		});
	}

	function commitPipBubbleCount(rawValue: string, blurEl?: HTMLInputElement | null) {
		updatePipBubbleCount(Number(rawValue));
		if (blurEl && typeof document !== 'undefined' && document.activeElement === blurEl) {
			blurEl.blur();
		}
	}

	if (!needsDiceUI) {
		return null;
	}

	return (
		<>
			{showRatingSection && (
				<div className="editor-field">
					<div className="editor-label">Rating</div>

					{confirmRatingChange && (
						<div className="editor-warning-prompt editor-warning-banner mb-sm">
							<span>Changing rating type will clear existing ratings. Proceed?</span>
							<div className="mt-xs">
								<button
									type="button"
									className={cn('btn-step btn-warning-confirm px-2', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										setRatingType(confirmRatingChange);
									}}
								>
									Proceed
								</button>
								<button
									type="button"
									className={cn('btn-step px-2 ms-2', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										setConfirmRatingChange(null);
									}}
								>
									Cancel
								</button>
							</div>
						</div>
					)}

					<div className="editor-button-group mb-sm" role="group" aria-label="Rating type">
						{RATING_TYPES.map((rt) => {
							const active = (ratingType ?? effectiveRatingType ?? 'Die') === rt;
							return (
								<button
									key={`set-rating-type-${rt}`}
									type="button"
									className={cn('editor-group-btn transition-colors', active && 'active', FOCUS_RING)}
									aria-pressed={active}
									onClick={(e) => {
										e.stopPropagation();
										requestRatingType(rt);
									}}
								>
									{rt}
								</button>
							);
						})}
					</div>

					{isDiceFamily ? (
						<div className="rating-connected-group">
							{effectiveRatingType !== 'Dice' && (
								<div className="rating-connected-sub">
									<div className="editor-sub-label">Rating Display</div>
									<div className="editor-button-group" role="group" aria-label="Rating Display">
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												ratingDisplay === 'rating' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={ratingDisplay === 'rating'}
											onClick={(e) => {
												e.stopPropagation();
												setRatingDisplay('rating');
											}}
										>
											Single Die
										</button>
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												ratingDisplay === 'track' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={ratingDisplay === 'track'}
											onClick={(e) => {
												e.stopPropagation();
												setRatingDisplay('track');
											}}
										>
											Full Track
										</button>
									</div>
								</div>
							)}

							<div className="rating-connected-sub">
								<div className="editor-sub-label">Range</div>
								<div className="rating-scale-container">
									<div className="rating-scale-chips" role="group" aria-label="Range">
										{LADDER_DICE.map((size) => {
											const included = isRatingIncluded(size);
											return (
												<button
													key={size}
													type="button"
													className={cn('rating-scale-chip transition-colors', included && 'active', FOCUS_RING)}
													aria-pressed={included}
													aria-label={`${included ? 'Exclude d' : 'Include d'}${size}`}
													onClick={(e) => {
														e.stopPropagation();
														toggleRatingOption(size);
													}}
													title={`${included ? 'Exclude d' : 'Include d'}${size}`}
												>
													<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size, included) }} />
												</button>
											);
										})}
										<button
											type="button"
											className={cn(
												'rating-scale-chip rating-scale-chip-out transition-colors',
												includeOut && 'active',
												FOCUS_RING,
											)}
											aria-pressed={includeOut}
											onClick={(e) => {
												e.stopPropagation();
												setIncludeOut(!includeOut);
											}}
											title={`${includeOut ? 'Disable' : 'Enable'} Out marker`}
										>
											<span className="chip-label chip-out-label">OUT</span>
										</button>
									</div>
								</div>
								{includeOut && (
									<div className="editor-row-between mt-sm">
										<label htmlFor={`trait-set-${traitSetID}-end-word`} className="m-0 editor-sub-label">
											End Word
										</label>
										<input
											type="text"
											id={`trait-set-${traitSetID}-end-word`}
											name="endWord"
											value={endWord}
											onChange={(e) => setEndWord(e.target.value)}
											placeholder="OUT"
											className="editor-input-short"
										/>
									</div>
								)}
							</div>

							{effectiveRatingType === 'Die' || effectiveRatingType === null ? (
								<div className="rating-connected-sub">
									<div className="editor-sub-label">Default</div>
									<div className="rating-scale-container">
										<div className={cn('rating-scale-chips set-rating-die-chips', shouldShowSetOut && 'has-out-chip')}>
											<button
												type="button"
												className={cn(
													'rating-scale-chip set-rating-die-none transition-colors',
													(ratingType === null || (ratingType === 'Die' && setRating === null && !isSetOut)) &&
														'active',
													FOCUS_RING,
												)}
												aria-pressed={ratingType === null || (ratingType === 'Die' && setRating === null && !isSetOut)}
												onClick={(e) => {
													e.stopPropagation();
													toggleSetRating(null);
												}}
												title="No rating"
											>
												<span className="chip-label">None</span>
											</button>
											{setDieRange.map((size) => {
												const active = ratingType === 'Die' && setRating === size && !isSetOut;
												return (
													<button
														key={size}
														type="button"
														className={cn('rating-scale-chip transition-colors', active && 'active', FOCUS_RING)}
														aria-pressed={active}
														aria-label={`${setRating === size && !isSetOut ? 'Clear default d' : 'Set default d'}${size}`}
														onClick={(e) => {
															e.stopPropagation();
															toggleSetRating(size);
														}}
														title={`${
															setRating === size && !isSetOut ? 'Clear the rating (was d' : 'Set the rating to d'
														}${size}${setRating === size && !isSetOut ? ')' : ''}`}
													>
														<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size, active) }} />
													</button>
												);
											})}
											{shouldShowSetOut && (
												<button
													type="button"
													className={cn(
														'rating-scale-chip rating-scale-chip-out transition-colors',
														isSetOut && 'active',
														FOCUS_RING,
													)}
													aria-pressed={isSetOut}
													onClick={(e) => {
														e.stopPropagation();
														toggleSetOutValue();
													}}
													title="Out"
												>
													<span className="chip-label chip-out-label">{setOutLabel}</span>
												</button>
											)}
										</div>
									</div>
								</div>
							) : effectiveRatingType === 'Dice' ? (
								<div className="editor-multidie-container">
									<div className="editor-die-steppers">
										{setDieRange.map((size) => {
											const count = getSetDieCount(size);
											return (
												<div key={`set-stepper-${size}`} className={cn('die-stepper-item', count > 0 && 'active')}>
													<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size, count > 0) }} />
													<div className="stepper-controls">
														<button
															type="button"
															className={cn('btn-step', FOCUS_RING)}
															onClick={(e) => {
																e.stopPropagation();
																removeDieFromSet(size);
															}}
															disabled={count === 0}
															aria-label={`Remove d${size}`}
															title={`Remove d${size}`}
														>
															-
														</button>
														<span className="stepper-count">{count}</span>
														<button
															type="button"
															className={cn('btn-step', FOCUS_RING)}
															onClick={(e) => {
																e.stopPropagation();
																addDieToSet(size);
															}}
															aria-label={`Add d${size}`}
															title={`Add d${size}`}
														>
															+
														</button>
													</div>
												</div>
											);
										})}
									</div>

									{setDiceList.length > 0 && (
										<div className="multidie-active-list">
											<span className="sub-label">Pool ({setDiceList.length})</span>
											<div className="multidie-chips">
												{setDiceList.map((dieSize, dIdx) => (
													<div key={dIdx} className="multidie-chip">
														<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(dieSize, true) }} />
														<button
															type="button"
															className={cn('btn-step-down', FOCUS_RING)}
															onClick={(e) => {
																e.stopPropagation();
																stepDownSetDieAtIndex(dIdx);
															}}
															title="Step down die size"
															aria-label={`Step down d${dieSize}`}
														>
															-2
														</button>
														<button
															type="button"
															className={cn('btn-remove-die', FOCUS_RING)}
															onClick={(e) => {
																e.stopPropagation();
																removeSetDieAtIndex(dIdx);
															}}
															title="Remove die"
															aria-label={`Remove d${dieSize}`}
														>
															×
														</button>
													</div>
												))}
											</div>
										</div>
									)}
								</div>
							) : null}
						</div>
					) : effectiveRatingType === 'Counter' ? (
						<div>
							<div className="editor-row-inline flex-wrap">
								<div className="flex-1 min-w-5rem">
									<label htmlFor={`trait-set-${traitSetID}-counter-number`} className="editor-sub-label">
										Count
									</label>
									<NumberStepper
										id={`trait-set-${traitSetID}-counter-number`}
										name="setCounterNumber"
										size="sm"
										ariaLabel="Count"
										decreaseLabel="Decrease counter"
										increaseLabel="Increase counter"
										min={counterMin}
										max={counterMax}
										value={setCounterNumber}
										onChange={(next) => commitCounterNumber(String(next))}
									/>
								</div>
								<div className="flex-1 min-w-4rem">
									<label htmlFor={`trait-set-${traitSetID}-counter-min`} className="editor-sub-label">
										Min
									</label>
									<input
										type="number"
										id={`trait-set-${traitSetID}-counter-min`}
										name="setCounterMin"
										value={minDraft}
										onChange={(e) => setMinDraft(e.target.value)}
										onBlur={(e) => commitCounterBound(0, e.target.value, e.target)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') commitCounterBound(0, e.currentTarget.value, e.currentTarget);
										}}
										inputMode="numeric"
										className="w-full"
									/>
								</div>
								<div className="flex-1 min-w-4rem">
									<label htmlFor={`trait-set-${traitSetID}-counter-max`} className="editor-sub-label">
										Max
									</label>
									<input
										type="number"
										id={`trait-set-${traitSetID}-counter-max`}
										name="setCounterMax"
										value={maxDraft}
										onChange={(e) => setMaxDraft(e.target.value)}
										onBlur={(e) => commitCounterBound(1, e.target.value, e.target)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') commitCounterBound(1, e.currentTarget.value, e.currentTarget);
										}}
										inputMode="numeric"
										className="w-full"
									/>
								</div>
							</div>
						</div>
					) : effectiveRatingType === 'Pip' ? (
						<div>
							<div className="pip-editor-row">
								<div className="pip-editor-bubbles" role="group" aria-label="Pips">
									{Array.from({ length: setPipBubbleCount }, (_, idx) => {
										const bubbleIndex = idx + 1;
										const filled = pipBubbleAt(idx);
										return (
											<div
												key={`set-pip-${bubbleIndex}`}
												className={cn('pip-bubble-wrap rounded-full', FOCUS_RING)}
												tabIndex={0}
												role="checkbox"
												aria-checked={filled ? 'true' : 'false'}
												aria-label={`Pip ${bubbleIndex}`}
												onKeyDown={(e) => {
													if (e.key === 'Enter' || e.key === ' ') {
														e.preventDefault();
														togglePipBubble(idx);
													}
												}}
												onClick={(e) => {
													e.stopPropagation();
													togglePipBubble(idx);
												}}
												title={filled ? 'Unfill bubble' : 'Fill bubble'}
											>
												<div className={cn('pip-bubble', filled && 'filled')} />
											</div>
										);
									})}
									{setPipBubbleCount === 0 && <span className="pip-editor-count">No bubbles</span>}
								</div>
								<div className="num-stepper pip-count-stepper">
									<button
										type="button"
										className={cn('btn-step', FOCUS_RING)}
										onClick={(e) => {
											e.stopPropagation();
											updatePipBubbleCount(setPipBubbleCount - 1);
										}}
										disabled={setPipBubbleCount <= 1}
										title="Fewer bubbles"
										aria-label="Fewer bubbles"
									>
										-
									</button>
									<input
										type="number"
										id={`trait-set-${traitSetID}-pip-count`}
										name="setPipBubbleCount"
										min="1"
										max="100"
										value={pipCountDraft}
										onChange={(e) => setPipCountDraft(e.target.value)}
										onBlur={(e) => commitPipBubbleCount(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') commitPipBubbleCount(e.currentTarget.value, e.currentTarget);
										}}
										inputMode="numeric"
										aria-label="Bubble count"
										className={cn('editor-input-short', FOCUS_RING)}
									/>
									<button
										type="button"
										className={cn('btn-step', FOCUS_RING)}
										onClick={(e) => {
											e.stopPropagation();
											updatePipBubbleCount(setPipBubbleCount + 1);
										}}
										title="More bubbles"
										aria-label="More bubbles"
									>
										+
									</button>
								</div>
							</div>
						</div>
					) : null}
				</div>
			)}

			<div className="editor-field">
				<div className="editor-row-between">
					<div className="editor-label m-0">Subtraits</div>
					<button
						type="button"
						className={cn('editor-button transition-colors', FOCUS_RING)}
						onClick={(e) => {
							e.stopPropagation();
							createSubtrait();
						}}
					>
						<span>
							<Plus className="size-[1em]" aria-hidden="true" /> Create subtrait
						</span>
					</button>
				</div>
				{setSubtraits.length > 0 && (
					<div className="editor-subtrait-list mt-sm">
						{setSubtraits.map((item, itemIdx) => (
							<div key={`set-sub-${item.idx}-${itemIdx}`} className="editor-subtrait-row">
								<button
									type="button"
									className={cn('editor-subtrait-drill transition-colors', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										openSetSubtrait(item);
									}}
									title={`Edit ${item.label}`}
								>
									<span className="editor-subtrait-name">{item.label}</span>
									<span className="editor-subtrait-meta">
										<span className="editor-subtrait-badge">{item.summary}</span>
										<ChevronRight className="size-[1em] editor-subtrait-chevron" aria-hidden="true" />
									</span>
								</button>
								<button
									type="button"
									className={cn('editor-subtrait-delete transition-colors', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										removeSetSubtrait(item);
									}}
									title={`Delete ${item.label}`}
									aria-label={`Delete ${item.label}`}
								>
									<Trash2 className="size-[1em]" aria-hidden="true" />
								</button>
							</div>
						))}
					</div>
				)}
			</div>

			<div className="editor-field">
				<div className="editor-label">Options</div>
				<div className="editor-row-inline flex-wrap">
					<div className="editor-checkbox-row">
						<input
							type="checkbox"
							id={`trait-set-${traitSetID}-pool`}
							checked={isPool}
							onChange={(e) => setIsPool(e.target.checked)}
						/>
						<label
							htmlFor={`trait-set-${traitSetID}-pool`}
							title="Clicking a trait adds its whole array of available dice to the roller"
						>
							Pool
						</label>
					</div>

					<div className="editor-checkbox-row">
						<input
							type="checkbox"
							id={`trait-set-${traitSetID}-spendable`}
							checked={setSpendable}
							onChange={(e) => setSetSpendable(e.target.checked)}
						/>
						<label htmlFor={`trait-set-${traitSetID}-spendable`}>Spendable</label>
					</div>

					<div className="editor-checkbox-row">
						<input
							type="checkbox"
							id={`trait-set-${traitSetID}-editable-sheet`}
							checked={setEditableOnSheet}
							onChange={(e) => setSetEditableOnSheet(e.target.checked)}
						/>
						<label htmlFor={`trait-set-${traitSetID}-editable-sheet`}>Editable on sheet</label>
					</div>
				</div>

				{isDiceFamily && styleBody !== 'list' && styleBody !== 'pips' && (
					<div className="editor-row-between mt-md">
						<label htmlFor={`trait-set-${traitSetID}-hitches`} className="m-0">
							Hitches on
						</label>
						<div className="num-stepper">
							<button
								type="button"
								className={cn('btn-step', FOCUS_RING)}
								onClick={(e) => {
									e.stopPropagation();
									setSetHitches(Math.max(0, (setHitches ?? 1) - 1));
								}}
								disabled={(setHitches ?? 1) <= 0}
								title="Lower hitch threshold"
								aria-label="Lower hitch threshold"
							>
								-
							</button>
							<input
								type="number"
								id={`trait-set-${traitSetID}-hitches`}
								name="setHitches"
								min="0"
								max="2"
								value={setHitches ?? ''}
								onChange={(e) => {
									const v = e.target.value;
									setSetHitches(v === '' ? null : Number(v));
								}}
								placeholder="1"
								inputMode="numeric"
								aria-label="Hitches on"
							/>
							<button
								type="button"
								className={cn('btn-step', FOCUS_RING)}
								onClick={(e) => {
									e.stopPropagation();
									setSetHitches(Math.min(2, (setHitches ?? 1) + 1));
								}}
								disabled={(setHitches ?? 1) >= 2}
								title="Raise hitch threshold"
								aria-label="Raise hitch threshold"
							>
								+
							</button>
						</div>
					</div>
				)}
			</div>
		</>
	);
}

export default TraitSetEditorDice;

import { useMemo, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Check, Minus, Plus, Settings, Trash2, X } from 'lucide-react';
import {
	DIE_LADDER,
	getView,
	ensureView,
	hasOutRange,
	isOutDie,
	rangeTop,
	ratingDice,
	resolveRange,
	resolveRating,
	setRatingDie,
	type DiceConfig,
	type Trait,
	type TraitSet,
} from '@engine/model.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { cn } from '@/lib/utils';

type ModeOption = 'Die' | 'Dice' | 'Pip' | 'Counter' | 'None';

const MODE_OPTIONS: ReadonlyArray<{ id: ModeOption; label: string }> = [
	{ id: 'Die', label: 'Die' },
	{ id: 'Dice', label: 'Dice' },
	{ id: 'Pip', label: 'Pip' },
	{ id: 'Counter', label: 'Counter' },
	{ id: 'None', label: 'None' },
];

export interface InlineRatingBarProps {
	node: Trait | TraitSet;
	parentSet?: TraitSet | null;
	diceConfig?: DiceConfig | null;
	subjectLabel?: string;
	showMore?: boolean;
	showDelete?: boolean;
	onChange?: (nextNode: Trait | TraitSet) => void;
	onClose?: () => void;
	onOpenMore?: () => void;
	onDelete?: () => void;
	className?: string;
}

export function InlineRatingBar({
	node,
	parentSet = null,
	diceConfig = null,
	subjectLabel = 'Trait',
	showMore = false,
	showDelete = false,
	onChange,
	onClose,
	onOpenMore,
	onDelete,
	className,
}: InlineRatingBarProps) {
	const fallbacks = useMemo(() => (parentSet ? [parentSet] : []), [parentSet]);
	const resolved = resolveRating(node, fallbacks);

	const activeMode: ModeOption = (() => {
		const t = resolved?.type;
		if (t === 'Die' || t === 'Dice' || t === 'Pip' || t === 'Counter') return t;
		return 'None';
	})();

	const dieScale: number[] = (() => {
		const r = resolveRange(node, fallbacks);
		return Array.isArray(r) && r.length > 0 ? r : [...DIE_LADDER];
	})();

	const activeSingleDie = activeMode === 'Die' ? ratingDice(resolved)[0] || 0 : 0;

	const canPickOut =
		Boolean(parentSet && getView(parentSet)?.style?.body === 'die-track') || hasOutRange(node, fallbacks);

	const isNodeOut = isOutDie(node, fallbacks);

	const outLabel = (() => {
		const labels = parentSet ? getView(parentSet)?.labels : undefined;
		if (labels && typeof labels.out === 'string' && labels.out.length > 0) return labels.out;
		return 'OUT';
	})();

	const isNodePool = typeof node?.pool === 'boolean' ? node.pool : Boolean(parentSet?.pool === true);
	const isNodeSpendable =
		typeof node?.spendable === 'boolean' ? node.spendable : Boolean(parentSet?.spendable === true);

	const activeDicePool = activeMode === 'Dice' ? ratingDice(resolved) : [];

	const pipValues: boolean[] = (() => {
		if (activeMode !== 'Pip') return [];
		const r = resolved;
		const vals = Array.isArray(r?.value) ? r.value : [];
		const setR = parentSet?.rating;
		const inheritedSetCount =
			setR?.type === 'Pip'
				? Array.isArray(setR.range) && setR.range[0]
					? Number(setR.range[0])
					: Array.isArray(setR.value)
						? setR.value.length
						: 0
				: 0;
		const count =
			Array.isArray(r?.range) && r.range[0]
				? Number(r.range[0])
				: node?.rating?.type === 'Pip'
					? vals.length || inheritedSetCount || 1
					: inheritedSetCount || vals.length || 1;
		const clampedCount = Math.max(1, Math.min(12, Math.floor(count)));
		const out: boolean[] = [];
		for (let i = 0; i < clampedCount; i++) {
			out.push(Boolean(vals[i] === true));
		}
		return out;
	})();

	const counterBounds: [number, number] = (() => {
		const r = resolved;
		if (r?.type === 'Counter' && Array.isArray(r.range) && r.range.length >= 2) {
			const a = Number(r.range[0]);
			const b = Number(r.range[1]);
			if (Number.isFinite(a) && Number.isFinite(b)) {
				return a <= b ? [a, b] : [b, a];
			}
		}
		return [0, 20];
	})();

	const counterVal = (() => {
		const r = resolved;
		if (r?.type === 'Counter' && typeof r.value?.[0] === 'number' && Number.isFinite(r.value[0])) {
			return r.value[0] as number;
		}
		return 0;
	})();

	const [isCounterEditing, setIsCounterEditing] = useState(false);
	const [counterDraft, setCounterDraft] = useState(() => String(counterVal));

	function ownRangeIfPresent(): number[] | undefined {
		const own = node?.rating?.range;
		if (
			(resolved?.type === 'Die' || resolved?.type === 'Dice') &&
			Array.isArray(own) &&
			own.length > 0 &&
			own.every((x: unknown) => typeof x === 'number')
		) {
			return [...own];
		}
		return undefined;
	}

	function syncDiceCountIfNeeded(draft: Trait | TraitSet, count: number) {
		if (parentSet && getView(parentSet)?.style?.body === 'dice-count') {
			ensureView(draft).poolCount = count;
		}
	}

	function commitNode(mutator: (draft: Trait | TraitSet) => void) {
		const draft = structuredClone(node);
		mutator(draft);
		onChange?.(draft);
	}

	function selectMode(mode: ModeOption) {
		if (!node || activeMode === mode) return;
		if (mode === 'None') {
			commitNode((draft) => {
				delete draft.rating;
				delete draft.pool;
				if ('isOut' in draft) delete draft.isOut;
			});
			return;
		}
		const cur = resolved;
		const ownRange = ownRangeIfPresent();
		const hadOwnOut = Boolean(node?.rating?.out === true);
		const defaultDie = dieScale.includes(8) ? 8 : dieScale[0] || 6;

		commitNode((draft) => {
			if (mode === 'Die') {
				const prevDice = cur && !isNodeOut ? ratingDice(cur) : [];
				const size = prevDice[0] || defaultDie;
				delete draft.rating;
				delete draft.pool;
				if ('isOut' in draft) draft.isOut = false;
				setRatingDie(draft, size, ownRange);
				if (hadOwnOut && draft.rating && typeof draft.rating === 'object') {
					(draft.rating as unknown as Record<string, unknown>).out = true;
				}
			} else if (mode === 'Dice') {
				const prevDice = cur && !isNodeOut ? ratingDice(cur) : [];
				const nextDice =
					prevDice.length >= 2
						? [...prevDice]
						: prevDice.length === 1
							? [prevDice[0], prevDice[0]]
							: [defaultDie, defaultDie];
				draft.rating = {
					type: 'Dice',
					value: nextDice.sort((a, b) => b - a),
					...(ownRange ? { range: ownRange } : {}),
					...(hadOwnOut ? { out: true } : {}),
				};
				draft.pool = true;
				if ('isOut' in draft) draft.isOut = false;
				syncDiceCountIfNeeded(draft, nextDice.length);
			} else if (mode === 'Pip') {
				delete draft.pool;
				if ('isOut' in draft) draft.isOut = false;
				draft.rating = {
					type: 'Pip',
					value: [false, false, false],
				};
			} else if (mode === 'Counter') {
				delete draft.pool;
				if ('isOut' in draft) draft.isOut = false;
				draft.rating = {
					type: 'Counter',
					value: [0],
					range: [0, 20],
				};
			}
		});
	}

	function pickSingleDie(size: number) {
		if (!node) return;
		const ownRange = ownRangeIfPresent();
		commitNode((draft) => {
			if ('isOut' in draft) draft.isOut = false;
			setRatingDie(draft, size, ownRange);
		});
	}

	function pickOut() {
		if (!node) return;
		const ownRange = ownRangeIfPresent();
		const outSize = rangeTop(node, fallbacks) + 2;
		commitNode((draft) => {
			(draft as { isOut?: boolean }).isOut = true;
			setRatingDie(draft, outSize, ownRange);
		});
	}

	function toggleNodePool() {
		if (!node) return;
		const next = !isNodePool;
		if (next && activeMode !== 'Dice') {
			selectMode('Dice');
			return;
		}
		commitNode((draft) => {
			draft.pool = next;
		});
	}

	function toggleNodeSpendable() {
		if (!node) return;
		const next = !isNodeSpendable;
		commitNode((draft) => {
			draft.spendable = next;
		});
	}

	function addPoolDie(size: number) {
		if (!node) return;
		const ownRange = ownRangeIfPresent();
		const next = [...activeDicePool, size].sort((a, b) => b - a);
		commitNode((draft) => {
			draft.rating = {
				type: 'Dice',
				value: next,
				...(ownRange ? { range: ownRange } : {}),
			};
			syncDiceCountIfNeeded(draft, next.length);
		});
	}

	function removePoolDieAt(index: number) {
		if (!node) return;
		const ownRange = ownRangeIfPresent();
		const next = [...activeDicePool];
		if (index < 0 || index >= next.length) return;
		next.splice(index, 1);
		commitNode((draft) => {
			draft.rating = {
				type: 'Dice',
				value: next,
				...(ownRange ? { range: ownRange } : {}),
			};
			syncDiceCountIfNeeded(draft, next.length);
		});
	}

	function togglePipAt(index: number) {
		if (!node) return;
		const next = [...pipValues];
		if (index < 0 || index >= next.length) return;
		next[index] = !next[index];
		commitNode((draft) => {
			draft.rating = {
				type: 'Pip',
				value: next,
			};
		});
	}

	function adjustPipCount(delta: number) {
		if (!node) return;
		const cur = pipValues;
		const nextLen = Math.max(1, Math.min(12, cur.length + delta));
		if (nextLen === cur.length) return;
		const next: boolean[] = [];
		for (let i = 0; i < nextLen; i++) {
			next.push(Boolean(cur[i]));
		}
		commitNode((draft) => {
			draft.rating = {
				type: 'Pip',
				value: next,
			};
		});
	}

	function setCounter(val: number) {
		if (!node) return;
		const [lo, hi] = counterBounds;
		const clamped = Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(val) ? val : lo)));
		setCounterDraft(String(clamped));
		commitNode((draft) => {
			draft.rating = {
				type: 'Counter',
				value: [clamped],
				range: [lo, hi],
			};
		});
	}

	function handleCounterFocus() {
		setIsCounterEditing(true);
		setCounterDraft(String(counterVal));
	}

	function handleCounterChange(event: ChangeEvent<HTMLInputElement>) {
		const str = event.target.value;
		setCounterDraft(str);
		if (str.trim() === '') return;
		const raw = Number(str);
		if (Number.isFinite(raw)) {
			const [lo, hi] = counterBounds;
			const clamped = Math.max(lo, Math.min(hi, Math.floor(raw)));
			commitNode((draft) => {
				draft.rating = {
					type: 'Counter',
					value: [clamped],
					range: [lo, hi],
				};
			});
		}
	}

	function handleCounterBlur() {
		setIsCounterEditing(false);
		const raw = Number(counterDraft);
		if (counterDraft.trim() !== '' && Number.isFinite(raw)) {
			setCounter(raw);
		} else {
			setCounterDraft(String(counterVal));
		}
	}

	function handleCounterKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.key !== 'Enter') return;
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		event.currentTarget.blur();
	}

	function handleClose() {
		if (activeMode === 'Dice' && activeDicePool.length === 0) {
			commitNode((draft) => {
				delete draft.rating;
			});
		}
		onClose?.();
	}

	function getDieDisplayValue(size: number, filled: boolean): string {
		return characterCurioFunctions.renderDieconSVG(size, filled, '', diceConfig ?? undefined);
	}

	return (
		<div
			className={cn(
				'inline-rating-bar font-ui max-w-full min-w-0 rounded-lg border border-border bg-popover text-popover-foreground shadow-lg',
				activeMode === 'Die' && 'is-inline-die-row',
				className,
			)}
			role="region"
			aria-label={`${subjectLabel} rating`}
			onClick={(e) => e.stopPropagation()}
		>
			<div className="inline-rating-header">
				<div className="inline-rating-modes border-border bg-card" role="group" aria-label="Rating type">
					{MODE_OPTIONS.map((opt) => (
						<button
							key={opt.id}
							type="button"
							className={cn('inline-rating-mode-btn transition-colors', activeMode === opt.id && 'active')}
							aria-pressed={activeMode === opt.id}
							onClick={(e) => {
								e.stopPropagation();
								selectMode(opt.id);
							}}
						>
							{opt.label}
						</button>
					))}
				</div>

				{activeMode === 'Die' && (
					<div className="inline-rating-dice-row" role="group" aria-label={`${subjectLabel} die size`}>
						{dieScale.map((size) => {
							const active = activeSingleDie === size && !isNodeOut;
							return (
								<button
									key={`ir-die-${size}`}
									type="button"
									className={cn('inline-rating-die-btn border-border bg-card transition-colors', active && 'active')}
									aria-pressed={active}
									aria-label={`Set d${size}`}
									onClick={(e) => {
										e.stopPropagation();
										pickSingleDie(size);
									}}
								>
									<span
										className="diecon-wrapper"
										dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size, active) }}
									/>
								</button>
							);
						})}
						{canPickOut && (
							<button
								type="button"
								className={cn(
									'inline-rating-die-btn inline-rating-out-btn border-border bg-card transition-colors',
									isNodeOut && 'active',
								)}
								aria-pressed={isNodeOut}
								aria-label={`Set ${outLabel}`}
								onClick={(e) => {
									e.stopPropagation();
									pickOut();
								}}
							>
								<span className="inline-out-label">{outLabel}</span>
							</button>
						)}
					</div>
				)}

				<div className="inline-rating-actions">
					{showMore && (
						<button
							type="button"
							className="btn-inline-rating-icon rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent"
							title="Trait settings"
							aria-label="More options"
							onClick={(e) => {
								e.stopPropagation();
								onOpenMore?.();
							}}
						>
							<Settings className="size-3.5" aria-hidden="true" />
						</button>
					)}
					{showDelete && (
						<button
							type="button"
							className="btn-inline-rating-icon is-danger rounded-md border-border bg-card text-destructive transition-colors hover:bg-destructive/10"
							title="Delete"
							aria-label="Delete trait"
							onClick={(e) => {
								e.stopPropagation();
								onDelete?.();
							}}
						>
							<Trash2 className="size-3.5" aria-hidden="true" />
						</button>
					)}
					<button
						type="button"
						className="btn-inline-rating-icon rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent"
						title="Done"
						aria-label="Close rating picker"
						onClick={(e) => {
							e.stopPropagation();
							handleClose();
						}}
					>
						<Check className="size-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			{activeMode === 'Dice' ? (
				<div className="inline-rating-body inline-rating-body-dice">
					<div className="inline-dice-pool" role="group" aria-label="Active dice">
						{activeDicePool.map((dieSize, dIdx) => (
							<button
								key={`ir-pool-${dIdx}-${dieSize}`}
								type="button"
								className="inline-pool-die-chip"
								aria-label={`Remove d${dieSize}`}
								title={`Remove d${dieSize}`}
								onClick={(e) => {
									e.stopPropagation();
									removePoolDieAt(dIdx);
								}}
							>
								<span
									className="diecon-wrapper"
									dangerouslySetInnerHTML={{ __html: getDieDisplayValue(dieSize, true) }}
								/>
								<span className="inline-pool-remove-badge" aria-hidden="true">
									<X className="size-2.5" />
								</span>
							</button>
						))}
						{activeDicePool.length === 0 && <span className="inline-dice-empty">Tap + below to add dice</span>}
					</div>
					<div className="inline-dice-palette" role="group" aria-label="Add die">
						<span className="inline-dice-add-label">
							<Plus className="size-3.5" aria-hidden="true" />
						</span>
						{dieScale.map((size) => (
							<button
								key={`ir-add-${size}`}
								type="button"
								className="inline-rating-die-btn border-border bg-card transition-colors"
								aria-label={`Add d${size}`}
								title={`Add d${size}`}
								onClick={(e) => {
									e.stopPropagation();
									addPoolDie(size);
								}}
							>
								<span
									className="diecon-wrapper"
									dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size, false) }}
								/>
							</button>
						))}
					</div>
					<div className="inline-dice-options" role="group" aria-label="Dice options">
						<button
							type="button"
							className={cn('inline-dice-option-chip transition-colors', isNodePool && 'active')}
							aria-pressed={isNodePool}
							onClick={(e) => {
								e.stopPropagation();
								toggleNodePool();
							}}
						>
							Pool
						</button>
						<button
							type="button"
							className={cn('inline-dice-option-chip transition-colors', isNodeSpendable && 'active')}
							aria-pressed={isNodeSpendable}
							onClick={(e) => {
								e.stopPropagation();
								toggleNodeSpendable();
							}}
						>
							Spendable
						</button>
					</div>
				</div>
			) : activeMode === 'Pip' ? (
				<div className="inline-rating-body inline-rating-body-pip">
					<div className="inline-pip-bubbles" role="group" aria-label="Pips">
						{pipValues.map((filled, pIdx) => (
							<button
								key={`ir-pip-${pIdx}`}
								type="button"
								className="inline-pip-btn"
								role="checkbox"
								aria-checked={filled ? 'true' : 'false'}
								aria-label={`Pip ${pIdx + 1}`}
								onClick={(e) => {
									e.stopPropagation();
									togglePipAt(pIdx);
								}}
							>
								<span className={cn('pip-bubble', filled && 'filled')} />
							</button>
						))}
					</div>
					<div className="inline-count-stepper" role="group" aria-label="Pip count">
						<button
							type="button"
							className="btn-inline-step"
							disabled={pipValues.length <= 1}
							aria-label="Fewer pips"
							onClick={(e) => {
								e.stopPropagation();
								adjustPipCount(-1);
							}}
						>
							<Minus className="size-3.5" aria-hidden="true" />
						</button>
						<span className="inline-step-count tabular-nums">{pipValues.length}</span>
						<button
							type="button"
							className="btn-inline-step"
							disabled={pipValues.length >= 12}
							aria-label="More pips"
							onClick={(e) => {
								e.stopPropagation();
								adjustPipCount(1);
							}}
						>
							<Plus className="size-3.5" aria-hidden="true" />
						</button>
					</div>
				</div>
			) : activeMode === 'Counter' ? (
				<div className="inline-rating-body inline-rating-body-counter">
					<div className="inline-count-stepper">
						<button
							type="button"
							className="btn-inline-step"
							disabled={counterVal <= counterBounds[0]}
							aria-label="Decrease counter"
							onClick={(e) => {
								e.stopPropagation();
								setCounter(counterVal - 1);
							}}
						>
							<Minus className="size-3.5" aria-hidden="true" />
						</button>
						<input
							type="number"
							className="inline-counter-input tabular-nums"
							inputMode="numeric"
							min={counterBounds[0]}
							max={counterBounds[1]}
							value={isCounterEditing ? counterDraft : String(counterVal)}
							aria-label={`${subjectLabel} counter`}
							onFocus={handleCounterFocus}
							onChange={handleCounterChange}
							onBlur={handleCounterBlur}
							onKeyDown={handleCounterKeyDown}
						/>
						<button
							type="button"
							className="btn-inline-step"
							disabled={counterVal >= counterBounds[1]}
							aria-label="Increase counter"
							onClick={(e) => {
								e.stopPropagation();
								setCounter(counterVal + 1);
							}}
						>
							<Plus className="size-3.5" aria-hidden="true" />
						</button>
					</div>
				</div>
			) : null}
		</div>
	);
}

export default InlineRatingBar;

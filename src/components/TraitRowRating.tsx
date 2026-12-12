import { Dices, Plus, Settings, Undo2, X } from 'lucide-react';
import { getView, resolveCurrencyLabel, type Trait, type TraitSet } from '@engine/model.ts';
import { isPlayMutableSet, useTraitSet, type RenderedTraitItem } from '@/hooks/useTraitSet.tsx';
import { cn } from '@/lib/utils';

export interface TraitRowRatingProps {
	item: RenderedTraitItem;
	inPartsGrid?: boolean;
	placementAbove?: boolean;
}

function hasExplicitScale(ts: TraitSet | null | undefined): boolean {
	const v = getView(ts);
	if (Array.isArray(v?.ratingLadder) && v.ratingLadder.length > 1) return true;
	const r = ts?.rating;
	if (r && Array.isArray(r.range) && r.range.length > 1) return true;
	return false;
}

function hasExplicitLadder(ts: TraitSet | null | undefined): boolean {
	const v = getView(ts);
	if (Array.isArray(v?.ratingLadder) && v.ratingLadder.length > 0) return true;
	const r = ts?.rating;
	if (r && Array.isArray(r.range) && r.range.length > 0) return true;
	return false;
}

export function TraitRowRating({ item, inPartsGrid = false, placementAbove = false }: TraitRowRatingProps) {
	const {
		traitSet,
		s,
		submode,
		printBlank,
		character,
		getTraitSetRatings,
		renderDieValueForPrint,
		getRatingPlacement,
		getRatingDisplay,
		handleSingleDieClick,
		handleDieClick,
		handleSteppedDieClick,
		handleOutClick,
		shouldShowOut,
		isTraitOut,
		getTraitDice,
		resolveTraitRating,
		isDieSpent,
		toggleDieSpentInPlay,
		isSpendable,
		firstDie,
		isDieActive,
		isTraitRated,
		getSetRatingDie,
		getTraitSetLabel,
		getTraitPipBubbles,
		toggleTraitPipBubble,
		getAltRoll,
		handleAltRollClick,
		stageTrackDie,
		stepTraitCounter,
		isCanvasTraitActive,
		toggleCanvasTrait,
		isPoolAddOpen,
		togglePoolAdd,
		canMutatePoolOnCanvas,
		getPoolAddRange,
		addDieToPoolTrait,
		removeDieFromPoolTrait,
		fillPlaceholder,
	} = useTraitSet();

	const currencyLabel = resolveCurrencyLabel(character);

	function formatAltRollPpTag(ppDelta: number | undefined | null): string {
		if (!ppDelta) return '';
		const cur = currencyLabel;
		if (ppDelta === 1) return `+${cur}`;
		if (ppDelta === -1) return `-${cur}`;
		return (ppDelta > 0 ? '+' : '') + ppDelta + cur;
	}

	function formatAltRollAriaLabel(tr: Trait | null | undefined, ts: TraitSet | null | undefined): string {
		const alt = tr && ts ? getAltRoll(tr, ts) : null;
		const die = alt?.die || 4;
		const tag = formatAltRollPpTag(alt?.ppDelta);
		return tag ? `Take d${die} ${tag}` : `Take d${die}`;
	}

	function formatAltRollTitle(tr: Trait | null | undefined, ts: TraitSet | null | undefined): string {
		const alt = tr && ts ? getAltRoll(tr, ts) : null;
		const die = alt?.die || 4;
		const ppDelta = alt?.ppDelta;
		if (!ppDelta) return `Take d${die}`;
		return `Take d${die} (${ppDelta > 0 ? '+' : ''}${ppDelta} ${currencyLabel})`;
	}

	const showPrintBlankScale =
		submode === 'print' &&
		hasExplicitScale(traitSet) &&
		(Boolean(printBlank) || item.isPlaceholder || (!resolveTraitRating(item.trait) && !getSetRatingDie(traitSet)));

	const bodyStyle = getView(traitSet)?.style?.body;
	const resolvedRating = resolveTraitRating(item.trait);
	const interactive = submode !== 'print' && !printBlank;
	const canFillPlaceholder = !printBlank && (submode === 'edit' || (submode === 'play' && isPlayMutableSet(traitSet)));
	const dieInteractive = interactive && (!item.isPlaceholder || canFillPlaceholder);
	const traitOnlyInteractive = interactive && !item.isPlaceholder;
	const setRatings = getTraitSetRatings(traitSet);

	function canMutateItem(it: RenderedTraitItem): boolean {
		return !printBlank && !it.isPlaceholder;
	}

	function activateSingleDie(it: RenderedTraitItem, dieSize: number | null) {
		if (it.isPlaceholder) {
			if (canFillPlaceholder) fillPlaceholder(s, { initialDie: dieSize, openZone: 'rating' });
			return;
		}
		if (!canMutateItem(it) || it.originalIndex === null) return;
		handleSingleDieClick(it.trait, dieSize, traitSet, s, it.originalIndex);
	}

	function activateSteppedDie(it: RenderedTraitItem, size: number) {
		if (it.isPlaceholder) {
			if (canFillPlaceholder) fillPlaceholder(s, { initialDie: size, openZone: 'rating' });
			return;
		}
		if (!canMutateItem(it) || it.originalIndex === null) return;
		handleSteppedDieClick(s, it.originalIndex, size);
	}

	function activateOut(it: RenderedTraitItem) {
		if (!canMutateItem(it) || it.originalIndex === null) return;
		handleOutClick(s, it.originalIndex);
	}

	function activatePoolDie(it: RenderedTraitItem, dieSize: number, dIdx: number) {
		if (it.isPlaceholder) {
			if (canFillPlaceholder) fillPlaceholder(s, { initialDie: dieSize, openZone: 'rating' });
			return;
		}
		if (!canMutateItem(it) || it.originalIndex === null) return;
		handleDieClick(it.trait, dieSize, dIdx, traitSet, s, it.originalIndex);
	}

	function activatePipBubble(trait: Trait, pIdx: number) {
		if (printBlank || item.isPlaceholder) return;
		toggleTraitPipBubble(trait, pIdx);
	}

	if (!placementAbove && bodyStyle === 'die-track') {
		return (
			<div className="trait-value stress-value">
				{setRatings.map((size) => {
					const active = canMutateItem(item) && isDieActive(item.trait, size);
					return (
						<span
							key={size}
							className={cn(active && 'active')}
							role={dieInteractive ? 'button' : undefined}
							tabIndex={dieInteractive ? 0 : undefined}
							aria-label={
								dieInteractive
									? item.isPlaceholder
										? `Add ${(traitSet.noun || 'trait').toLowerCase()} at d${size}`
										: `Stage d${size} from ${item.trait.name || 'trait'}`
									: undefined
							}
							aria-pressed={
								dieInteractive && !item.isPlaceholder ? (isDieActive(item.trait, size) ? 'true' : 'false') : undefined
							}
							onClick={(e) => {
								e.stopPropagation();
								activateSteppedDie(item, size);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									activateSteppedDie(item, size);
								}
							}}
							dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
						/>
					);
				})}
				{shouldShowOut(traitSet) && (
					<span
						className={cn('out-badge', canMutateItem(item) && isTraitOut(item.trait, traitSet) && 'active')}
						role={traitOnlyInteractive ? 'button' : undefined}
						tabIndex={traitOnlyInteractive ? 0 : undefined}
						aria-label={traitOnlyInteractive ? `Out for ${item.trait.name || 'trait'}` : undefined}
						aria-pressed={traitOnlyInteractive ? (isTraitOut(item.trait, traitSet) ? 'true' : 'false') : undefined}
						onClick={(e) => {
							e.stopPropagation();
							activateOut(item);
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								activateOut(item);
							}
						}}
						title="Out"
					>
						{getTraitSetLabel(traitSet, 'out')}
					</span>
				)}
				{submode === 'play' && canMutateItem(item) && firstDie(item.trait) > 0 && (
					<button
						type="button"
						className="btn-stage-stress"
						onClick={(e) => {
							e.stopPropagation();
							stageTrackDie(item.trait, firstDie(item.trait), item.trait.name || traitSet.noun || 'Trait', traitSet);
						}}
						title="Stage die into pool"
						aria-label="Stage die into pool"
					>
						+<Dices className="size-[1em]" aria-hidden="true" />
					</button>
				)}
			</div>
		);
	}

	if (!placementAbove && bodyStyle === 'list') {
		return <div className="trait-value" />;
	}

	if (!placementAbove && !inPartsGrid && !printBlank && getRatingPlacement(traitSet) === 'none') {
		return <div className="trait-value" />;
	}

	if (!placementAbove && resolvedRating?.type === 'Pip') {
		return (
			<div className="trait-value pip-value">
				{getTraitPipBubbles(item.trait).map((filled, pIdx) => (
					<span
						key={pIdx}
						className={cn('pip-bubble', !printBlank && filled && 'filled')}
						role={traitOnlyInteractive ? 'checkbox' : undefined}
						tabIndex={traitOnlyInteractive ? 0 : undefined}
						aria-checked={traitOnlyInteractive ? (filled ? 'true' : 'false') : undefined}
						aria-label={traitOnlyInteractive ? `Pip ${pIdx + 1} of ${item.trait.name || 'trait'}` : undefined}
						onClick={(e) => {
							e.stopPropagation();
							activatePipBubble(item.trait, pIdx);
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								activatePipBubble(item.trait, pIdx);
							}
						}}
					/>
				))}
				{submode === 'edit' && canMutateItem(item) && (
					<button
						type="button"
						className="btn-canvas-edit-rating"
						aria-expanded={isCanvasTraitActive(s, item.originalIndex, 'rating')}
						aria-label={`Edit ${item.trait.name || 'trait'} rating`}
						title="Edit rating"
						onClick={(e) => {
							e.stopPropagation();
							toggleCanvasTrait(s, item.originalIndex, 'rating');
						}}
					>
						<Settings className="size-[1em]" aria-hidden="true" />
					</button>
				)}
			</div>
		);
	}

	if (!placementAbove && resolvedRating?.type === 'Counter') {
		return (
			<div className="trait-value counter-value">
				{(submode === 'play' || submode === 'edit') && canMutateItem(item) ? (
					<>
						<button
							type="button"
							className="btn-canvas-counter-step"
							aria-label={`Decrease ${item.trait.name || 'trait'} counter`}
							onClick={(e) => {
								e.stopPropagation();
								stepTraitCounter(item.trait, traitSet, -1);
							}}
						>
							-
						</button>
						{submode === 'edit' ? (
							<button
								type="button"
								className="counter-display counter-display-btn"
								aria-expanded={isCanvasTraitActive(s, item.originalIndex, 'rating')}
								aria-label={`Edit ${item.trait.name || 'trait'} rating`}
								onClick={(e) => {
									e.stopPropagation();
									toggleCanvasTrait(s, item.originalIndex, 'rating');
								}}
							>
								{resolvedRating.value?.[0] ?? 0}
							</button>
						) : (
							<span className="counter-display">{resolvedRating.value?.[0] ?? 0}</span>
						)}
						<button
							type="button"
							className="btn-canvas-counter-step"
							aria-label={`Increase ${item.trait.name || 'trait'} counter`}
							onClick={(e) => {
								e.stopPropagation();
								stepTraitCounter(item.trait, traitSet, 1);
							}}
						>
							+
						</button>
					</>
				) : (
					<span className="counter-display">{!printBlank ? (resolvedRating.value?.[0] ?? 0) : ''}</span>
				)}
			</div>
		);
	}

	if (
		!placementAbove &&
		canMutateItem(item) &&
		!resolvedRating &&
		!getSetRatingDie(traitSet) &&
		getRatingDisplay(traitSet) === 'rating' &&
		!showPrintBlankScale
	) {
		return (
			<div className="trait-value unrated-value">
				{submode === 'edit' && (
					<button
						type="button"
						className="btn-canvas-add-rating"
						aria-expanded={isCanvasTraitActive(s, item.originalIndex, 'rating')}
						aria-label={`Add rating to ${item.trait.name || 'trait'}`}
						onClick={(e) => {
							e.stopPropagation();
							toggleCanvasTrait(s, item.originalIndex, 'rating');
						}}
					>
						<Plus className="size-[1em]" aria-hidden="true" /> Rating
					</button>
				)}
			</div>
		);
	}

	if (!placementAbove && resolvedRating?.type === 'Dice') {
		const diceList = printBlank || item.isPlaceholder ? setRatings : getTraitDice(item.trait);
		const poolOpen = isPoolAddOpen(item.originalIndex);
		return (
			<div className="trait-value multidie-value">
				{diceList.map((dieSize, dIdx) => {
					const spent = canMutateItem(item) && isDieSpent(item.trait, dIdx);
					return (
						<div key={dIdx} className={cn('multidie-badge-wrap', spent && 'spent')}>
							<span
								className={cn(canMutateItem(item) && 'active')}
								role={dieInteractive ? 'button' : undefined}
								tabIndex={dieInteractive ? 0 : undefined}
								aria-label={
									dieInteractive
										? item.isPlaceholder
											? `Add ${(traitSet.noun || 'trait').toLowerCase()} at d${dieSize}`
											: `Stage d${dieSize} from ${item.trait.name || 'trait'}`
										: undefined
								}
								aria-pressed={
									dieInteractive && !item.isPlaceholder ? (!isDieSpent(item.trait, dIdx) ? 'true' : 'false') : undefined
								}
								onClick={(e) => {
									e.stopPropagation();
									activatePoolDie(item, dieSize, dIdx);
								}}
								onKeyDown={(e) => {
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										activatePoolDie(item, dieSize, dIdx);
									}
								}}
								title={submode === 'play' && canMutateItem(item) ? `Click to add d${dieSize} to roller pool` : ''}
								dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(dieSize, canMutateItem(item)) }}
							/>
							{submode === 'play' && canMutateItem(item) && isSpendable(item.trait, traitSet) ? (
								<div className="die-play-controls">
									<button
										type="button"
										className="btn-play-spend"
										onClick={(e) => {
											e.stopPropagation();
											toggleDieSpentInPlay(s, item.originalIndex, dIdx);
										}}
										title={isDieSpent(item.trait, dIdx) ? 'Restore die' : 'Spend die'}
										aria-label={
											isDieSpent(item.trait, dIdx)
												? `Restore d${dieSize} on ${item.trait.name || 'trait'}`
												: `Spend d${dieSize} on ${item.trait.name || 'trait'}`
										}
									>
										{isDieSpent(item.trait, dIdx) ? (
											<Undo2 className="size-[1em]" aria-hidden="true" />
										) : (
											<X className="size-[1em]" aria-hidden="true" />
										)}
									</button>
								</div>
							) : (
								canMutateItem(item) &&
								canMutatePoolOnCanvas(item.trait, traitSet) &&
								getTraitDice(item.trait).length > 1 && (
									<div className="die-play-controls">
										<button
											type="button"
											className="btn-play-spend"
											onClick={(e) => {
												e.stopPropagation();
												removeDieFromPoolTrait(s, item.originalIndex, dIdx);
											}}
											title="Remove die"
											aria-label={`Remove d${dieSize} from ${item.trait.name || 'pool'}`}
										>
											<X className="size-[1em]" aria-hidden="true" />
										</button>
									</div>
								)
							)}
						</div>
					);
				})}
				{canMutateItem(item) && canMutatePoolOnCanvas(item.trait, traitSet) && (
					<button
						type="button"
						className={cn('btn-pool-add-die', poolOpen && 'active')}
						aria-expanded={poolOpen}
						aria-label={`Add die to ${item.trait.name || 'pool'}`}
						title="Add die"
						onClick={(e) => {
							e.stopPropagation();
							togglePoolAdd(item.originalIndex);
						}}
					>
						{poolOpen ? (
							<X className="size-[1em]" aria-hidden="true" />
						) : (
							<Plus className="size-[1em]" aria-hidden="true" />
						)}
					</button>
				)}
				{canMutateItem(item) && canMutatePoolOnCanvas(item.trait, traitSet) && poolOpen && (
					<div
						className="pool-add-picker"
						role="group"
						aria-label={`Add die size to ${item.trait.name || 'pool'}`}
						onClick={(e) => e.stopPropagation()}
					>
						{getPoolAddRange(item.trait, traitSet).map((addSize) => (
							<button
								key={`pool-add-${addSize}`}
								type="button"
								className="btn-pool-die-option"
								aria-label={`Add d${addSize} to ${item.trait.name || 'pool'}`}
								title={`Add d${addSize}`}
								onClick={(e) => {
									e.stopPropagation();
									addDieToPoolTrait(s, item.originalIndex, addSize);
								}}
							>
								<span dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(addSize, false) }} />
							</button>
						))}
					</div>
				)}
			</div>
		);
	}

	if (
		(placementAbove || item.isPlaceholder) &&
		submode === 'print' &&
		!resolvedRating &&
		!getSetRatingDie(traitSet) &&
		!hasExplicitLadder(traitSet)
	) {
		return <div className="trait-value unrated-value" />;
	}

	const altRoll = getAltRoll(item.trait, traitSet);
	const setDie = getSetRatingDie(traitSet);
	const traitOut = isTraitOut(item.trait, traitSet);
	const ratingDisplay = getRatingDisplay(traitSet);
	const primaryDie = firstDie(item.trait) || setDie || setRatings[0] || 4;

	return (
		<div
			className={cn(
				'trait-value single-die-value',
				!placementAbove && canMutateItem(item) && ratingDisplay === 'rating' && traitOut && 'is-out-active',
				!placementAbove && submode === 'play' && canMutateItem(item) && Boolean(altRoll) && 'has-hinder-pill',
			)}
			onClick={(e) => {
				e.stopPropagation();
				if (!placementAbove && submode === 'play' && canMutateItem(item)) {
					activateSingleDie(item, firstDie(item.trait));
				}
			}}
		>
			{!showPrintBlankScale && (placementAbove || !printBlank) && ratingDisplay === 'rating' ? (
				!placementAbove && !item.isPlaceholder && traitOut ? (
					<span
						className="out-badge active"
						role={traitOnlyInteractive ? 'button' : undefined}
						tabIndex={traitOnlyInteractive ? 0 : undefined}
						aria-label={traitOnlyInteractive ? `Out for ${item.trait.name || 'trait'}` : undefined}
						aria-pressed={traitOnlyInteractive ? 'true' : undefined}
						onClick={(e) => {
							e.stopPropagation();
							activateSingleDie(item, null);
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								activateSingleDie(item, null);
							}
						}}
						title="Out"
					>
						{getTraitSetLabel(traitSet, 'out')}
					</span>
				) : (
					<span
						className={cn(canMutateItem(item) && Boolean(firstDie(item.trait)) && 'active')}
						role={dieInteractive ? 'button' : undefined}
						tabIndex={dieInteractive ? 0 : undefined}
						aria-label={
							dieInteractive
								? item.isPlaceholder
									? `Add ${(traitSet.noun || 'trait').toLowerCase()} at d${primaryDie}`
									: `Stage d${primaryDie} from ${item.trait.name || 'trait'}`
								: undefined
						}
						aria-pressed={
							dieInteractive && !item.isPlaceholder
								? canMutateItem(item) && Boolean(firstDie(item.trait))
									? 'true'
									: 'false'
								: undefined
						}
						onClick={(e) => {
							e.stopPropagation();
							activateSingleDie(item, primaryDie);
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								activateSingleDie(item, primaryDie);
							}
						}}
						dangerouslySetInnerHTML={{
							__html: renderDieValueForPrint(primaryDie, canMutateItem(item) && Boolean(firstDie(item.trait))),
						}}
					/>
				)
			) : (
				setRatings.map((size) => {
					const active = canMutateItem(item) && isDieActive(item.trait, size);
					return (
						<span
							key={size}
							className={cn(active && 'active')}
							role={dieInteractive ? 'button' : undefined}
							tabIndex={dieInteractive ? 0 : undefined}
							aria-label={
								dieInteractive
									? item.isPlaceholder
										? `Add ${(traitSet.noun || 'trait').toLowerCase()} at d${size}`
										: `Stage d${size} from ${item.trait.name || 'trait'}`
									: undefined
							}
							aria-pressed={
								dieInteractive && !item.isPlaceholder ? (isDieActive(item.trait, size) ? 'true' : 'false') : undefined
							}
							onClick={(e) => {
								e.stopPropagation();
								activateSingleDie(item, size);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									activateSingleDie(item, size);
								}
							}}
							dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
						/>
					);
				})
			)}
			{!placementAbove && submode === 'play' && canMutateItem(item) && !traitOut && altRoll && (
				<button
					type="button"
					className="btn-hinder-pill"
					onClick={(e) => {
						e.stopPropagation();
						handleAltRollClick(item.trait, traitSet);
					}}
					title={formatAltRollTitle(item.trait, traitSet)}
					aria-label={formatAltRollAriaLabel(item.trait, traitSet)}
				>
					<span aria-hidden="true">d{altRoll.die || 4}</span>
					{Boolean(altRoll.ppDelta) && (
						<span className="hinder-pp-tag" aria-hidden="true">
							{formatAltRollPpTag(altRoll.ppDelta)}
						</span>
					)}
				</button>
			)}
			{!placementAbove &&
				(printBlank || ratingDisplay !== 'rating') &&
				setDie &&
				!item.isPlaceholder &&
				!isTraitRated(item.trait) && (
					<span
						className="set-rating-die"
						dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(setDie, true) }}
						title={`Rating d${setDie}`}
						aria-hidden="true"
					/>
				)}
			{!placementAbove && (printBlank || ratingDisplay !== 'rating') && shouldShowOut(traitSet) && (
				<span
					className={cn('out-badge', canMutateItem(item) && traitOut && 'active')}
					role={traitOnlyInteractive ? 'button' : undefined}
					tabIndex={traitOnlyInteractive ? 0 : undefined}
					aria-label={traitOnlyInteractive ? `Out for ${item.trait.name || 'trait'}` : undefined}
					aria-pressed={traitOnlyInteractive ? (traitOut ? 'true' : 'false') : undefined}
					onClick={(e) => {
						e.stopPropagation();
						activateOut(item);
					}}
					onKeyDown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							activateOut(item);
						}
					}}
					title="Out"
				>
					{getTraitSetLabel(traitSet, 'out')}
				</span>
			)}
		</div>
	);
}

export default TraitRowRating;

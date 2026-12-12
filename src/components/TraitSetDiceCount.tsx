import { Plus, Undo2, X } from 'lucide-react';
import { getView } from '@engine/model.ts';
import { isPlayMutableSet, useTraitSet } from '@/hooks/useTraitSet.tsx';
import { cn } from '@/lib/utils';

export function TraitSetDiceCount() {
	const {
		traitSet,
		s,
		submode,
		printBlank,
		isSelected,
		openTraitAt,
		addTrait,
		getRenderedTraits,
		getTraitClasses,
		getTraitDice,
		getTraitSetRatings,
		getTraitSetLabel,
		renderDieValueForPrint,
		handleSingleDieClick,
		getDiceCount,
		getDiceCountPool,
		getPrintTallyPips,
		isDieSpent,
		toggleDieSpentInPlay,
		handleDieClick,
		isSpendable,
		firstDie,
		isDieActive,
		fillPlaceholder,
	} = useTraitSet();

	if (getView(traitSet)?.style?.body !== 'dice-count') {
		return null;
	}
	const interactive = submode !== 'print' && !printBlank;
	const canFillPlaceholder = !printBlank && (submode === 'edit' || (submode === 'play' && isPlayMutableSet(traitSet)));
	const setRatings = getTraitSetRatings(traitSet);

	return (
		<div className="trait-dice-count">
			{getRenderedTraits(traitSet, s).map((item, t) => {
				const traitDie = firstDie(item.trait);
				const ratedDice = item.isPlaceholder ? [] : getTraitDice(item.trait);
				const isUnrated = !item.isPlaceholder && ratedDice.length === 0;
				const isFilled = !item.isPlaceholder && !isUnrated;
				const rowInteractive = interactive && (!item.isPlaceholder || canFillPlaceholder);
				const dieInteractive = interactive && (isFilled || canFillPlaceholder);
				const displayDice = !isFilled ? [setRatings[0] || 6] : getDiceCountPool(item.trait, traitSet);
				return (
					<div
						key={item.trait._lid || `t${t}`}
						className={cn(getTraitClasses(item.trait))}
						data-trait-name={item.trait.name || undefined}
						data-trait-rating={traitDie ? `d${traitDie}` : undefined}
					>
						<div
							className={cn(
								'trait-inner',
								'dice-count-row',
								!item.isPlaceholder && isSelected(['trait', s, item.originalIndex]) && 'selected',
								item.isPlaceholder && 'trait-placeholder-slot',
							)}
						>
							{rowInteractive ? (
								<button
									type="button"
									className="trait-title-btn"
									aria-label={
										!item.isPlaceholder && item.trait.name
											? `${item.trait.name}${submode === 'play' ? ' options' : ' edit'}`
											: `${traitSet.noun || 'Name'} edit`
									}
									onClick={(e) => {
										e.stopPropagation();
										openTraitAt(s, item);
									}}
								>
									{!printBlank && !item.isPlaceholder && item.trait.name ? (
										<span className="trait-name">{item.trait.name}</span>
									) : printBlank || item.isPlaceholder || !item.trait.name ? (
										<span className="trait-name trait-name-blank">
											{submode === 'edit' && !printBlank && !item.trait.name ? (
												<span className="trait-name-hint">{traitSet.noun || 'Name'}...</span>
											) : (
												<span className="trait-blank-line" />
											)}
										</span>
									) : (
										<span className="trait-name">{item.trait.name || ''}</span>
									)}
								</button>
							) : (
								<span className="trait-title-btn">
									{!printBlank && !item.isPlaceholder && item.trait.name ? (
										<span className="trait-name">{item.trait.name}</span>
									) : (
										<span className="trait-name trait-name-blank">
											<span className="trait-blank-line" />
										</span>
									)}
								</span>
							)}

							{submode !== 'print' ? (
								<div className="trait-value multidie-value">
									{displayDice.map((dieSize, dIdx) => {
										const spent = isFilled && isDieSpent(item.trait, dIdx);
										const activateDie = () => {
											if (item.isPlaceholder) {
												if (canFillPlaceholder) fillPlaceholder(s, { initialDie: dieSize, openZone: 'rating' });
												return;
											}
											if (!isFilled) {
												if (canFillPlaceholder) openTraitAt(s, item);
												return;
											}
											handleDieClick(item.trait, dieSize, dIdx, traitSet, s, item.originalIndex);
										};
										return (
											<div key={dIdx} className={cn('multidie-badge-wrap', spent && 'spent')}>
												<span
													className={cn(isFilled && 'active')}
													role={dieInteractive ? 'button' : undefined}
													tabIndex={dieInteractive ? 0 : undefined}
													aria-label={
														dieInteractive
															? item.isPlaceholder
																? `Add ${(traitSet.noun || 'trait').toLowerCase()} at d${dieSize}`
																: !isFilled
																	? `Rate ${item.trait.name || 'trait'} at d${dieSize}`
																	: `Stage d${dieSize} from ${item.trait.name || 'trait'}`
															: undefined
													}
													aria-pressed={
														dieInteractive && isFilled ? (!isDieSpent(item.trait, dIdx) ? 'true' : 'false') : undefined
													}
													onClick={
														dieInteractive
															? (e) => {
																	e.stopPropagation();
																	activateDie();
																}
															: undefined
													}
													onKeyDown={
														dieInteractive
															? (e) => {
																	if (e.key === 'Enter' || e.key === ' ') {
																		e.preventDefault();
																		activateDie();
																	}
																}
															: undefined
													}
													title={submode === 'play' && isFilled ? `Click to add d${dieSize} to roller pool` : ''}
													dangerouslySetInnerHTML={{
														__html: renderDieValueForPrint(dieSize, isFilled),
													}}
												/>
												{submode === 'play' && isFilled && isSpendable(item.trait, traitSet) && (
													<div className="die-play-controls">
														<button
															type="button"
															className="btn-play-spend"
															onClick={(e) => {
																e.stopPropagation();
																toggleDieSpentInPlay(s, item.originalIndex, dIdx);
															}}
															title={spent ? 'Restore die' : 'Spend die'}
															aria-label={
																spent
																	? `Restore d${dieSize} on ${item.trait.name || 'trait'}`
																	: `Spend d${dieSize} on ${item.trait.name || 'trait'}`
															}
														>
															{spent ? (
																<Undo2 className="size-[1em]" aria-hidden="true" />
															) : (
																<X className="size-[1em]" aria-hidden="true" />
															)}
														</button>
													</div>
												)}
											</div>
										);
									})}
								</div>
							) : (
								<>
									<span className="dice-count-rating-label">{getTraitSetLabel(traitSet, 'rating')}</span>
									<div
										className="trait-value single-die-value"
										onClick={(e) => {
											e.stopPropagation();
											if (!printBlank && !item.isPlaceholder) {
												handleSingleDieClick(item.trait, traitDie, traitSet, s, item.originalIndex);
											}
										}}
									>
										{getTraitSetRatings(traitSet).map((size) => {
											const active = !printBlank && !item.isPlaceholder && isDieActive(item.trait, size);
											return (
												<span
													key={size}
													className={cn(active && 'active')}
													dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
												/>
											);
										})}
									</div>
									<span className="dice-count-count-label">{getTraitSetLabel(traitSet, 'dice')}</span>
									<div className="dice-count-track">
										{getPrintTallyPips(item.trait).map((n) => (
											<span
												key={n}
												className={cn(
													'dice-count-pip',
													!printBlank && !item.isPlaceholder && getDiceCount(item.trait) >= n && 'filled',
												)}
											>
												{n}
											</span>
										))}
									</div>
								</>
							)}
						</div>
					</div>
				);
			})}
			{(submode === 'edit' || (submode === 'play' && isPlayMutableSet(traitSet))) && (
				<div className="preview-button-container">
					<div className="preview-button-container-inner">
						<button
							type="button"
							className="preview-button"
							onClick={(e) => {
								e.stopPropagation();
								addTrait(s);
							}}
						>
							<span>
								<Plus className="size-[1em]" aria-hidden="true" />{' '}
								{traitSet.noun && traitSet.noun.length ? traitSet.noun : 'Trait'}
							</span>
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

export default TraitSetDiceCount;

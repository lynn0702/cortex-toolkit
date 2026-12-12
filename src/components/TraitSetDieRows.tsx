import { Plus } from 'lucide-react';
import { getView } from '@engine/model.ts';
import { isPlayMutableSet, useTraitSet } from '@/hooks/useTraitSet.tsx';
import { cn } from '@/lib/utils';

export function TraitSetDieRows() {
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
		getTraitSetRatings,
		getParts,
		renderDieValueForPrint,
		handleSingleDieClick,
		getTraitCounter,
		hasTraitCounter,
		firstDie,
		isDieActive,
		fillPlaceholder,
	} = useTraitSet();

	const view = getView(traitSet);
	if (view?.style?.body !== 'die-rows') {
		return null;
	}

	const parts = getParts(traitSet);
	const ratingVertical =
		Boolean(parts?.rating && Number(parts.rating.height) > 1) || view?.labelPosition === 'vertical';
	const labelVertical = view?.labelPosition === 'vertical';
	const anyHasCounter = Boolean(traitSet.traits?.some((t) => hasTraitCounter(t)));
	const interactive = submode !== 'print' && !printBlank;
	const canFillPlaceholder = !printBlank && (submode === 'edit' || (submode === 'play' && isPlayMutableSet(traitSet)));

	return (
		<div
			className={cn(
				'trait-die-rows',
				view?.ladder === true && 'ladder',
				ratingVertical && 'rating-vertical',
				labelVertical && 'label-vertical',
			)}
		>
			{getRenderedTraits(traitSet, s).map((item, t) => {
				const traitDie = firstDie(item.trait);
				const rowInteractive = interactive && (!item.isPlaceholder || canFillPlaceholder);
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
								'die-row',
								'ladder-rung',
								!item.isPlaceholder && isSelected(['trait', s, item.originalIndex]) && 'selected',
								item.isPlaceholder && 'trait-placeholder-slot',
							)}
						>
							{rowInteractive ? (
								<button
									type="button"
									className="trait-title-btn die-row-btn ladder-rung-btn"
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
										<span className="die-row-name ladder-name">{item.trait.name}</span>
									) : printBlank || item.isPlaceholder || !item.trait.name ? (
										<span className="die-row-name ladder-name die-row-blank ladder-blank">
											{submode === 'edit' && !printBlank && !item.trait.name ? (
												<span className="trait-name-hint">{traitSet.noun || 'Name'}...</span>
											) : (
												<span className="trait-blank-line" />
											)}
										</span>
									) : (
										<span className="die-row-name ladder-name">{item.trait.name || ''}</span>
									)}
								</button>
							) : (
								<span className="trait-title-btn die-row-btn ladder-rung-btn">
									{!printBlank && !item.isPlaceholder && item.trait.name ? (
										<span className="die-row-name ladder-name">{item.trait.name}</span>
									) : (
										<span className="die-row-name ladder-name die-row-blank ladder-blank">
											<span className="trait-blank-line" />
										</span>
									)}
								</span>
							)}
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
									const activateDie = () => {
										if (item.isPlaceholder) {
											if (canFillPlaceholder) fillPlaceholder(s, { initialDie: size, openZone: 'rating' });
											return;
										}
										if (!printBlank) {
											handleSingleDieClick(item.trait, size, traitSet, s, item.originalIndex);
										}
									};
									return (
										<span
											key={size}
											className={cn(active && 'active')}
											role={rowInteractive ? 'button' : undefined}
											tabIndex={rowInteractive ? 0 : undefined}
											aria-label={
												rowInteractive
													? item.isPlaceholder
														? `Add ${(traitSet.noun || 'trait').toLowerCase()} at d${size}`
														: `Stage d${size} from ${item.trait.name || 'trait'}`
													: undefined
											}
											aria-pressed={
												rowInteractive && !item.isPlaceholder
													? isDieActive(item.trait, size)
														? 'true'
														: 'false'
													: undefined
											}
											onClick={(e) => {
												e.stopPropagation();
												activateDie();
											}}
											onKeyDown={(e) => {
												if (e.key === 'Enter' || e.key === ' ') {
													e.preventDefault();
													activateDie();
												}
											}}
											dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
										/>
									);
								})}
							</div>
							{(hasTraitCounter(item.trait) || anyHasCounter) && (
								<span className="die-row-counter">
									{!printBlank && !item.isPlaceholder ? getTraitCounter(item.trait) : ''}
								</span>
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

export default TraitSetDieRows;

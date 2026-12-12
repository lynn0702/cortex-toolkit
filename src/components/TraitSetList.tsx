import { Check, Columns2, GripVertical, Plus, Settings } from 'lucide-react';
import type { CSSProperties } from 'react';
import { getView, resolveRange, type Trait } from '@engine/model.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { useTraitSet, type RenderedTraitItem } from '@/hooks/useTraitSet.tsx';
import { useTraitDrag } from '@/hooks/useTraitDrag.ts';
import { TraitSetPips } from './TraitSetPips.tsx';
import { InlineRatingBar } from './InlineRatingBar.tsx';
import { InlineStyleBar } from './InlineStyleBar.tsx';
import { TraitRowTitle } from './TraitRowTitle.tsx';
import { TraitRowRating } from './TraitRowRating.tsx';
import { TraitRowPart } from './TraitRowPart.tsx';
import { cn } from '@/lib/utils';

export function parseCssTextToStyle(
	cssText: string | undefined | null,
	extra?: Record<string, string | number>,
): CSSProperties | undefined {
	const result: Record<string, string | number> = {};
	if (typeof cssText === 'string' && cssText.trim().length > 0) {
		for (const decl of cssText.split(';')) {
			const colonIdx = decl.indexOf(':');
			if (colonIdx <= 0) continue;
			const rawProp = decl.slice(0, colonIdx).trim();
			const val = decl.slice(colonIdx + 1).trim();
			if (!rawProp || !val) continue;
			const key = rawProp.startsWith('--')
				? rawProp
				: rawProp.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
			result[key] = val;
		}
	}
	if (extra) {
		for (const [k, v] of Object.entries(extra)) {
			result[k] = v;
		}
	}
	return Object.keys(result).length > 0 ? (result as CSSProperties) : undefined;
}

export interface TraitSetListProps {
	hideSetActions?: boolean;
}

const TRAIT_QUICK_PARTS: ReadonlyArray<{
	key: 'description' | 'subtraits' | 'block' | 'track' | 'badge';
	label: string;
}> = [
	{ key: 'description', label: 'Description' },
	{ key: 'subtraits', label: 'Subtrait' },
	{ key: 'block', label: 'SFX' },
	{ key: 'track', label: 'Track' },
	{ key: 'badge', label: 'Badge' },
];

export function TraitSetList({ hideSetActions = false }: TraitSetListProps) {
	const {
		traitSet,
		s,
		submode,
		printBlank,
		character,
		isSelected,
		selectElement,
		updateCharacter,
		removeTrait,
		addTrait,
		getRenderedTraits,
		getTraitClasses,
		renderDieValueForPrint,
		getRatingPlacement,
		isTraitOut,
		isChildPipFilled,
		isDieActive,
		firstDie,
		resolveTraitRating,
		getPipChild,
		hasTrackPart,
		hasChildPartCell,
		partsGridFor,
		partCellStyle,
		partsGridStyle,
		isPartsInline,
		getTraitPipBubbles,
		toggleTraitPipBubble,
		getDynamicChildParts,
		parseChildPartKey,
		isPipChildPart,
		getChildTraitByNoun,
		isPlayMutableSet,
		isTraitPartMenuOpen,
		toggleTraitPartMenu,
		hasTraitPartActive,
		toggleTraitPart,
		isCanvasTraitActive,
		closeCanvasTrait,
		resolvedBorder,
		traitArrayMode,
		showPortraitHub,
	} = useTraitSet();

	function childTraitFor(trait: Trait | null | undefined, partKey: string) {
		return getChildTraitByNoun(trait ?? undefined, parseChildPartKey(partKey).noun);
	}

	function childRatingFor(trait: Trait | null | undefined, partKey: string) {
		return resolveTraitRating(childTraitFor(trait, partKey), [trait]);
	}

	function commitEditedTrait(item: RenderedTraitItem, nextTrait: Trait) {
		if (!character || item.isPlaceholder) return;
		const tIdx = item.originalIndex ?? traitSet?.traits?.indexOf(item.trait) ?? -1;
		if (tIdx === -1) return;
		const nextChar = structuredClone(character);
		const targetSet = nextChar.traitSets?.[s];
		if (!targetSet || !Array.isArray(targetSet.traits)) return;
		targetSet.traits[tIdx] = nextTrait;
		updateCharacter(nextChar);
	}

	const {
		listElRef,
		liveAnnouncement,
		dragStyle,
		isDraggingTrait,
		isDropBefore,
		isDropAfter,
		isDropBeside,
		onDragHandlePointerDown,
		onDragHandlePointerMove,
		onDragHandlePointerUp,
		onDragHandlePointerCancel,
		onDragHandleLostCapture,
		onDragHandleKeyDown,
	} = useTraitDrag({
		traitSet,
		traitSetIndex: s,
		character,
		submode,
		printBlank,
		onUpdateCharacter: updateCharacter,
	});

	const view = getView(traitSet);
	const isPipsBody = view?.style?.body === 'pips';
	const partsGridObj = partsGridFor(traitSet);
	const ratingPlacement = getRatingPlacement(traitSet);
	const partsInline = isPartsInline(traitSet);
	const dynamicChildParts = getDynamicChildParts(traitSet);
	const trackScaleLen = characterCurioFunctions.getTrackScale(traitSet).length;
	const interactive = submode !== 'print' && !printBlank;

	return (
		<>
			<div
				ref={(el) => {
					listElRef.current = el;
				}}
				className={cn(
					'trait-list',
					view?.style?.body === 'list' && 'trait-list-unrated',
					Number(view?.traitColumns) > 1 && `trait-list-cols-${view?.traitColumns}`,
				)}
			>
				<div className="sr-only" aria-live="polite" role="status">
					{liveAnnouncement}
				</div>
				{isPipsBody ? (
					<TraitSetPips />
				) : (
					getRenderedTraits(traitSet, s).map((item, t) => {
						const dragCss = dragStyle(item.originalIndex) as CSSProperties | undefined;
						const traitDie = firstDie(item.trait);
						const hasPip = Boolean(getPipChild(item.trait));
						return (
							<div
								key={item.trait._lid || `t${t}`}
								className={cn(
									getTraitClasses(item.trait),
									isDraggingTrait(item.originalIndex) && 'trait-dragging',
									isDropBefore(item.originalIndex) && 'trait-drop-before',
									isDropAfter(item.originalIndex) && 'trait-drop-after',
									isDropBeside(item.originalIndex) && 'trait-drop-beside',
								)}
								style={dragCss}
								data-trait-index={item.originalIndex ?? undefined}
								data-trait-name={item.trait.name || undefined}
								data-trait-rating={traitDie ? `d${traitDie}` : undefined}
								data-trait-out={isTraitOut(item.trait, traitSet) ? 'true' : undefined}
								data-trait-questioned={isChildPipFilled(item.trait) ? 'true' : undefined}
							>
								{isDropBeside(item.originalIndex) && (
									<div className="trait-drop-beside-zone" aria-hidden="true">
										<Columns2 className="size-[1em]" aria-hidden="true" /> 2 cols
									</div>
								)}

								{partsGridObj ? (
									<div
										className={cn(
											'trait-inner',
											'trait-parts',
											partsInline && 'trait-parts-inline',
											!item.isPlaceholder && isSelected(['trait', s, item.originalIndex]) && 'selected',
											item.isPlaceholder && 'trait-placeholder-slot',
										)}
										style={parseCssTextToStyle(partsGridStyle(partsGridObj, !hasPip))}
									>
										{partsGridObj.cells.name && (
											<div
												className={cn('trait-part trait-part-name', ratingPlacement === 'above' && 'trait-asset-card')}
												style={parseCssTextToStyle(partCellStyle(partsGridObj, 'name'))}
											>
												<div
													className={cn(
														ratingPlacement !== 'above' && 'trait-title',
														hasPip &&
															ratingPlacement !== 'above' &&
															!hasChildPartCell(traitSet, 'pip', 'label') &&
															'trait-title-pip',
														ratingPlacement === 'below' && 'trait-title-stacked',
														ratingPlacement === 'above' && 'trait-asset-box',
													)}
												>
													<TraitRowTitle item={item} inPartsGrid />
												</div>
											</div>
										)}

										{partsGridObj.cells.rating && (
											<div
												className={cn(
													'trait-part trait-part-rating',
													ratingPlacement === 'above' && 'trait-asset-card',
													ratingPlacement === 'below' && 'trait-title trait-title-stacked',
												)}
												style={parseCssTextToStyle(partCellStyle(partsGridObj, 'rating'))}
											>
												<TraitRowRating item={item} inPartsGrid />
											</div>
										)}

										{partsGridObj.cells.trackLabel && (
											<div
												className="trait-part trait-part-track-label"
												style={parseCssTextToStyle(partCellStyle(partsGridObj, 'trackLabel'))}
											>
												<TraitRowPart item={item} part="track-label" inPartsGrid />
											</div>
										)}

										{partsGridObj.cells.track && (
											<div
												className="trait-part trait-part-track"
												style={parseCssTextToStyle(partCellStyle(partsGridObj, 'track'), {
													'--track-faces': trackScaleLen,
												})}
											>
												<TraitRowPart item={item} part="track" inPartsGrid />
											</div>
										)}

										{partsGridObj.cells.description && (
											<div
												className="trait-part trait-part-description"
												style={parseCssTextToStyle(partCellStyle(partsGridObj, 'description'))}
											>
												<TraitRowPart item={item} part="description" inPartsGrid />
											</div>
										)}

										{partsGridObj.cells.badge && getView(item.trait)?.badge && (
											<div
												className="trait-part trait-part-badge"
												style={parseCssTextToStyle(partCellStyle(partsGridObj, 'badge'))}
											>
												<TraitRowPart item={item} part="badge" inPartsGrid />
											</div>
										)}

										{partsGridObj.cells.block &&
											characterCurioFunctions.blockChildren(item.trait, traitSet).length > 0 && (
												<div
													className="trait-part trait-part-block"
													style={parseCssTextToStyle(partCellStyle(partsGridObj, 'block'))}
												>
													<TraitRowPart item={item} part="block" inPartsGrid />
												</div>
											)}

										{partsGridObj.cells.subtraits && (
											<div
												className="trait-part trait-part-subtraits"
												style={parseCssTextToStyle(partCellStyle(partsGridObj, 'subtraits'))}
											>
												<TraitRowPart item={item} part="subtraits" inPartsGrid />
											</div>
										)}

										{dynamicChildParts.map((partKey) => {
											if (!partsGridObj.cells[partKey]) return null;
											const parsed = parseChildPartKey(partKey);
											const childTr = childTraitFor(item.trait, partKey);
											const childRat = childRatingFor(item.trait, partKey);
											return (
												<div
													key={partKey}
													className={`trait-part trait-part-${partKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
													style={parseCssTextToStyle(partCellStyle(partsGridObj, partKey))}
												>
													{parsed.kind === 'label' ? (
														isPipChildPart(partKey) ? (
															<TraitRowTitle item={item} mode="pip-box" inPartsGrid />
														) : view?.parts?.[partKey]?.marker === 'L' ? (
															<span className="child-part-label">{childTr?.name || parsed.noun}</span>
														) : (
															<span className="child-part-text">{childTr?.description || childTr?.name || ''}</span>
														)
													) : parsed.kind === 'rating' ? (
														isPipChildPart(partKey) ? (
															<TraitRowTitle item={item} mode="pip-checkbox" inPartsGrid />
														) : (
															<div className="trait-value child-part-value">
																{childRat?.type === 'Pip' &&
																	getTraitPipBubbles(childTr).map((filled, pIdx) => {
																		const childInteractive = interactive && !item.isPlaceholder;
																		return (
																			<span
																				key={pIdx}
																				className={cn('pip-bubble', !printBlank && filled && 'filled')}
																				role={childInteractive ? 'checkbox' : undefined}
																				tabIndex={childInteractive ? 0 : undefined}
																				aria-checked={childInteractive ? (filled ? 'true' : 'false') : undefined}
																				onClick={(e) => {
																					if (!childInteractive) return;
																					e.stopPropagation();
																					toggleTraitPipBubble(childTr, pIdx);
																				}}
																			/>
																		);
																	})}
																{childRat?.type === 'Die' &&
																	childTr &&
																	resolveRange(childTr, [item.trait, traitSet]).map((size) => {
																		const active = !printBlank && isDieActive(childTr, size);
																		return (
																			<span
																				key={size}
																				className={cn(active && 'active')}
																				dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
																			/>
																		);
																	})}
																{childRat?.type === 'Dice' &&
																	(childRat.value || []).map((dieSize, dIdx) => (
																		<div key={dIdx} className="multidie-badge-wrap">
																			<span
																				className="active"
																				dangerouslySetInnerHTML={{
																					__html: renderDieValueForPrint(Number(dieSize) || 6, !printBlank),
																				}}
																			/>
																		</div>
																	))}
																{childRat?.type === 'Counter' && (
																	<span className="counter-display">{childRat.value?.[0] ?? 0}</span>
																)}
															</div>
														)
													) : null}
												</div>
											);
										})}
									</div>
								) : (
									<div
										className={cn(
											'trait-inner',
											!item.isPlaceholder && isSelected(['trait', s, item.originalIndex]) && 'selected',
											item.isPlaceholder && 'trait-placeholder-slot',
										)}
									>
										{ratingPlacement === 'above' ? (
											<div className="trait-asset-card">
												<TraitRowRating item={item} placementAbove />
												<TraitRowTitle item={item} mode="asset" />
											</div>
										) : (
											<>
												<div
													className={cn(
														'trait-title',
														hasPip && 'trait-title-pip',
														ratingPlacement === 'below' && 'trait-title-stacked',
													)}
												>
													{view?.style?.body === 'list' && <span className="list-bullet">•</span>}
													<TraitRowTitle item={item} />
													<TraitRowRating item={item} />
												</div>
												<TraitRowPart item={item} part="description" />
											</>
										)}

										<TraitRowPart item={item} part="subtraits" />

										{hasTrackPart(traitSet) && (
											<div className="attached-stress-block">
												<div className="attached-stress-divider" />
												<div className="attached-stress-header">
													<TraitRowPart item={item} part="track-label" />
												</div>
												<TraitRowPart item={item} part="track" />
											</div>
										)}

										{getView(item.trait)?.badge && (
											<span className="trait-part trait-part-badge trait-part-badge-fallback">
												<TraitRowPart item={item} part="badge" />
											</span>
										)}

										<TraitRowPart item={item} part="block" />
									</div>
								)}

								{submode === 'edit' &&
									!printBlank &&
									!item.isPlaceholder &&
									isCanvasTraitActive(s, item.originalIndex, 'name') && (
										<InlineStyleBar
											character={character}
											role="trait-name"
											subjectLabel={item.trait.name || traitSet.noun || 'Trait'}
											showMore
											showDelete
											onChange={(nextChar) => updateCharacter(nextChar)}
											onClose={() => closeCanvasTrait()}
											onOpenFonts={() => {
												closeCanvasTrait();
												selectElement(['fonts']);
											}}
											onOpenMore={() => {
												closeCanvasTrait();
												selectElement(['trait', s, item.originalIndex]);
											}}
											onDelete={() => {
												closeCanvasTrait();
												if (item.originalIndex !== null) removeTrait(s, item.originalIndex);
											}}
										/>
									)}

								{submode === 'edit' &&
									!printBlank &&
									!item.isPlaceholder &&
									isCanvasTraitActive(s, item.originalIndex, 'rating') && (
										<InlineRatingBar
											node={item.trait}
											parentSet={traitSet}
											diceConfig={getView(character)?.diceConfig}
											subjectLabel={item.trait.name || traitSet.noun || 'Trait'}
											showMore
											showDelete
											onChange={(nextNode) => commitEditedTrait(item, nextNode as Trait)}
											onClose={() => closeCanvasTrait()}
											onOpenMore={() => {
												closeCanvasTrait();
												selectElement(['trait', s, item.originalIndex]);
											}}
											onDelete={() => {
												closeCanvasTrait();
												if (item.originalIndex !== null) removeTrait(s, item.originalIndex);
											}}
										/>
									)}

								{submode === 'edit' && !printBlank && !item.isPlaceholder && (
									<div className="trait-active-part-bar" onClick={(e) => e.stopPropagation()}>
										<div className="trait-active-part-controls">
											{(traitSet.traits?.length ?? 0) >= 2 && (
												<button
													type="button"
													className="trait-drag-handle"
													aria-label={`Reorder ${item.trait.name || `${traitSet.noun || 'Trait'} ${(item.originalIndex ?? 0) + 1}`}`}
													title="Drag to reorder or place beside"
													onPointerDown={(e) => onDragHandlePointerDown(item.originalIndex, e)}
													onPointerMove={onDragHandlePointerMove}
													onPointerUp={onDragHandlePointerUp}
													onPointerCancel={onDragHandlePointerCancel}
													onLostPointerCapture={onDragHandleLostCapture}
													onKeyDown={(e) => onDragHandleKeyDown(item.originalIndex, e)}
												>
													<GripVertical className="size-[1em]" aria-hidden="true" />
												</button>
											)}
											<button
												type="button"
												className={cn('btn-trait-part-toggle', isTraitPartMenuOpen(s, item.originalIndex) && 'active')}
												aria-expanded={isTraitPartMenuOpen(s, item.originalIndex)}
												aria-label={`Part options for ${item.trait.name || `${traitSet.noun || 'Trait'} ${(item.originalIndex ?? 0) + 1}`}`}
												onClick={(e) => {
													e.stopPropagation();
													toggleTraitPartMenu(s, item.originalIndex, e.currentTarget);
												}}
											>
												<Plus className="size-[1em]" aria-hidden="true" /> Trait Part
											</button>
										</div>
										{isTraitPartMenuOpen(s, item.originalIndex) && (
											<div className="organic-part-chips trait-inline-part-chips" role="group" aria-label="Trait parts">
												{TRAIT_QUICK_PARTS.map((part) => {
													const active = hasTraitPartActive(item.trait, part.key, item.originalIndex);
													return (
														<button
															key={part.key}
															type="button"
															className={cn('organic-part-chip', active && 'active')}
															aria-pressed={active}
															onClick={(e) => {
																e.stopPropagation();
																toggleTraitPart(item.trait, part.key, item.originalIndex);
															}}
														>
															{active ? (
																<Check className="size-[1em]" aria-hidden="true" />
															) : (
																<Plus className="size-[1em]" aria-hidden="true" />
															)}{' '}
															{part.label}
														</button>
													);
												})}
												<button
													type="button"
													className="organic-part-chip organic-part-chip-more"
													onClick={(e) => {
														e.stopPropagation();
														closeCanvasTrait();
														selectElement(['trait', s, item.originalIndex]);
													}}
												>
													<Settings className="size-[1em]" aria-hidden="true" /> More
												</button>
											</div>
										)}
									</div>
								)}
							</div>
						);
					})
				)}
			</div>

			{!hideSetActions &&
				(resolvedBorder.shape !== 'line' || showPortraitHub || Boolean(traitSet?.traits?.length)) &&
				(submode === 'edit' || (submode === 'play' && isPlayMutableSet(traitSet))) && (
					<div className={cn('preview-button-container', traitArrayMode !== 'none' && 'ring-add-button')}>
						<div className="preview-button-container-inner set-organic-actions">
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
		</>
	);
}

export default TraitSetList;

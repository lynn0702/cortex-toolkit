import { Plus } from 'lucide-react';
import { useMemo, type CSSProperties } from 'react';
import { getView } from '@engine/model.ts';
import { isPlayMutableSet, useTraitSet, type BranchSubEntry, type RenderedTraitItem } from '@/hooks/useTraitSet.tsx';
import { resolveBranchShares } from '@/hooks/useTraitSetParts.ts';
import { cn } from '@/lib/utils';

export function TraitSetSubtraitColumns() {
	const {
		traitSet,
		s,
		submode,
		printBlank,
		isSelected,
		selectElement,
		openTraitAt,
		addTrait,
		getRenderedTraits,
		getTraitClasses,
		getTraitSetRatings,
		getSubtraitRatings,
		renderDieValueForPrint,
		handleSingleDieClick,
		getTraitSetLabel,
		getSetRatingDie,
		firstDie,
		isDieActive,
		isTraitRated,
		getBranchGroups,
		branchSubs,
		hasBranchSplit,
		hasBranchFlank,
		getFlankColumns,
		handleBranchFlatClick,
		isFixedSystemTrait,
		fillPlaceholder,
	} = useTraitSet();

	const view = getView(traitSet);
	const renderedTraits = getRenderedTraits(traitSet, s);
	const isTopHeader = view?.header === 'top';
	const isFlank = hasBranchFlank(traitSet, renderedTraits);
	const isSplit = hasBranchSplit(traitSet, renderedTraits);
	const flankCols = getFlankColumns(traitSet, renderedTraits);
	const subtraitRatings = getSubtraitRatings(traitSet);

	function isFilledSubEntry(entry: BranchSubEntry | null | undefined): boolean {
		const t = entry?.kind === 'sub' ? entry.sub : entry?.item?.trait;
		if (!t) return false;
		return Boolean((t.name && String(t.name).trim()) || isTraitRated(t));
	}

	const flankCenterEntries = printBlank ? [] : (flankCols.center || []).filter(isFilledSubEntry);
	const flankBlankSlotCount =
		submode !== 'print' && !printBlank
			? 0
			: Math.max(0, Math.max(flankCols.left.length, flankCols.right.length) - flankCenterEntries.length);

	const branchGridStyle = useMemo<CSSProperties | undefined>(() => {
		const shares = resolveBranchShares(view?.branch);
		if (!shares) return undefined;
		return {
			'--branch-split-left': `minmax(0, ${shares.left}fr)`,
			'--branch-split-center': `minmax(0, ${shares.center}fr)`,
			'--branch-split-right': `minmax(0, ${shares.right}fr)`,
		} as CSSProperties;
	}, [view?.branch]);

	if (view?.style?.body !== 'subtrait-columns') {
		return null;
	}

	function showTraitName(item: RenderedTraitItem | null | undefined): boolean {
		if (!item || item.isPlaceholder || !item.trait?.name) return false;
		return !printBlank || isFixedSystemTrait(traitSet, item.trait);
	}

	function visibleSideEntries(entries: BranchSubEntry[] | null | undefined): BranchSubEntry[] {
		if (printBlank) return [];
		const list = entries || [];
		if (submode === 'print') {
			return list.filter(isFilledSubEntry);
		}
		return list;
	}

	function showBlankSlotForSide(entries: BranchSubEntry[] | null | undefined): boolean {
		if (visibleSideEntries(entries).length > 0) return false;
		return submode === 'print' || Boolean(printBlank);
	}

	function connectedSubCount(entries: BranchSubEntry[] | null | undefined): number {
		if (printBlank) return 0;
		return (entries || []).filter(isFilledSubEntry).length;
	}

	function connClass(entries: BranchSubEntry[] | null | undefined): string {
		const n = connectedSubCount(entries);
		if (n <= 0) return 'branch-conn-none';
		return n === 1 ? 'branch-conn-single' : 'branch-conn-multi';
	}

	function sideCountClass(entries: BranchSubEntry[] | null | undefined): string {
		const n = connectedSubCount(entries);
		if (n <= 0) return 'branch-side-none';
		return n === 1 ? 'branch-side-single' : 'branch-side-multi';
	}

	const setRatingDie = getSetRatingDie(traitSet);
	const setRatings = getTraitSetRatings(traitSet);
	const interactive = submode !== 'print' && !printBlank;
	const canFillPlaceholder = !printBlank && (submode === 'edit' || (submode === 'play' && isPlayMutableSet(traitSet)));

	function renderFlankTraitGroup(traitItem: RenderedTraitItem, key: string) {
		const tr = traitItem.trait;
		const traitDie = firstDie(tr);
		const showMainDice = isTraitRated(tr) || !setRatingDie;
		const rowInteractive = interactive && (!traitItem.isPlaceholder || canFillPlaceholder);
		return (
			<div
				key={key}
				className={cn(getTraitClasses(tr))}
				data-trait-name={tr.name || undefined}
				data-trait-rating={traitDie ? `d${traitDie}` : undefined}
			>
				<div
					className={cn(
						'trait-inner',
						!traitItem.isPlaceholder && isSelected(['trait', s, traitItem.originalIndex]) && 'selected',
						traitItem.isPlaceholder && 'trait-placeholder-slot',
					)}
				>
					<div
						className="branch-main"
						onClick={() => {
							if (submode === 'play' && !printBlank && !traitItem.isPlaceholder && !isTraitRated(tr) && setRatingDie) {
								handleSingleDieClick(tr, setRatingDie, traitSet, s, traitItem.originalIndex);
							}
						}}
					>
						{rowInteractive ? (
							<button
								type="button"
								className="trait-title-btn branch-name-btn"
								aria-label={
									!traitItem.isPlaceholder && tr.name
										? `${tr.name}${submode === 'play' ? ' options' : ' edit'}`
										: `${traitSet.noun || 'Name'} edit`
								}
								onClick={(e) => {
									e.stopPropagation();
									openTraitAt(s, traitItem);
								}}
							>
								{showTraitName(traitItem) ? (
									<span className="trait-name">{tr.name}</span>
								) : (
									<span className="trait-name trait-name-blank">
										{submode === 'edit' && !printBlank && !tr.name ? (
											<span className="trait-name-hint">{traitSet.noun || 'Name'}...</span>
										) : (
											<span className="trait-blank-line" />
										)}
									</span>
								)}
							</button>
						) : (
							<span className="trait-title-btn branch-name-btn">
								{showTraitName(traitItem) ? (
									<span className="trait-name">{tr.name}</span>
								) : (
									<span className="trait-name trait-name-blank">
										<span className="trait-blank-line" />
									</span>
								)}
							</span>
						)}
						{showMainDice && <span className="branch-leader" aria-hidden="true" />}
						{showMainDice && (
							<div
								className="trait-value single-die-value"
								onClick={(e) => {
									e.stopPropagation();
									if (!printBlank && !traitItem.isPlaceholder) {
										handleSingleDieClick(tr, traitDie || setRatingDie, traitSet, s, traitItem.originalIndex);
									}
								}}
							>
								{setRatings.map((size) => {
									const active = !printBlank && !traitItem.isPlaceholder && isDieActive(tr, size);
									const activateDie = () => {
										if (traitItem.isPlaceholder) {
											if (canFillPlaceholder) fillPlaceholder(s, { initialDie: size, openZone: 'rating' });
											return;
										}
										if (!printBlank) {
											handleSingleDieClick(tr, size, traitSet, s, traitItem.originalIndex);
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
													? traitItem.isPlaceholder
														? `Add ${(traitSet.noun || 'trait').toLowerCase()} at d${size}`
														: `Stage d${size} from ${tr.name || (traitSet.noun || 'trait').toLowerCase()}`
													: undefined
											}
											aria-pressed={
												rowInteractive && !traitItem.isPlaceholder
													? isDieActive(tr, size)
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
						)}
					</div>
				</div>
			</div>
		);
	}

	function renderBranchSlotEntries(
		entries: BranchSubEntry[],
		parentTraitItem: RenderedTraitItem | null,
		keyPrefix: string,
		withConnector: boolean,
	) {
		return entries.map((entry, ei) => {
			if (entry.kind === 'sub') {
				const sub = entry.sub;
				const parentIdx = parentTraitItem?.originalIndex ?? entry.traitIndex ?? null;
				const parentPlaceholder = Boolean(parentTraitItem?.isPlaceholder ?? entry.traitItem?.isPlaceholder);
				const subInteractive = interactive && !parentPlaceholder;
				const activate = () => {
					if (!printBlank && !parentPlaceholder && parentIdx !== null) {
						handleSingleDieClick(sub, firstDie(sub), traitSet, s, parentIdx);
					}
				};
				return (
					<div
						key={entry._lid || `${keyPrefix}-${ei}`}
						className="branch-slot"
						role={subInteractive ? 'button' : undefined}
						tabIndex={subInteractive ? 0 : undefined}
						aria-label={subInteractive ? `Stage d${firstDie(sub)} from ${sub.name || 'subtrait'}` : undefined}
						onClick={(e) => {
							e.stopPropagation();
							activate();
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								activate();
							}
						}}
					>
						{withConnector && isFilledSubEntry(entry) && <span className="branch-slot-conn" aria-hidden="true" />}
						{!printBlank && sub.name ? (
							<span className="subtrait-name">{sub.name}</span>
						) : (
							<span className="subtrait-name">
								<span className="trait-blank-line subtrait-blank-line" />
							</span>
						)}
						{subtraitRatings.length > 0 && (
							<div className="subtrait-value">
								{subtraitRatings.map((size) => {
									const active = !printBlank && isDieActive(sub, size);
									return (
										<span
											key={size}
											className={cn(active && 'active')}
											dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
										/>
									);
								})}
							</div>
						)}
					</div>
				);
			}
			const flatItem = entry.item;
			const activateFlat = () => {
				if (!printBlank) {
					handleBranchFlatClick(s, flatItem.originalIndex, flatItem.trait);
				}
			};
			return (
				<div
					key={entry._lid || `${keyPrefix}-${ei}`}
					className="branch-slot"
					role={interactive ? 'button' : undefined}
					tabIndex={interactive ? 0 : undefined}
					aria-label={
						interactive ? `Stage d${firstDie(flatItem.trait)} from ${flatItem.trait.name || 'trait'}` : undefined
					}
					onClick={(e) => {
						e.stopPropagation();
						activateFlat();
					}}
					onKeyDown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							activateFlat();
						}
					}}
				>
					{withConnector && isFilledSubEntry(entry) && <span className="branch-slot-conn" aria-hidden="true" />}
					{!printBlank && flatItem.trait.name ? (
						<span className="subtrait-name">{flatItem.trait.name}</span>
					) : (
						<span className="subtrait-name">
							<span className="trait-blank-line subtrait-blank-line" />
						</span>
					)}
					{setRatings.length > 0 && (
						<div className="subtrait-value">
							{setRatings.map((size) => {
								const active = !printBlank && isDieActive(flatItem.trait, size);
								return (
									<span
										key={size}
										className={cn(active && 'active')}
										dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
									/>
								);
							})}
						</div>
					)}
				</div>
			);
		});
	}

	return (
		<div className="trait-subtrait-columns">
			{isFlank ? (
				<>
					<div
						className={cn('branch-head branch-flank-head', isTopHeader && 'branch-top-head')}
						role={interactive && isTopHeader ? 'button' : undefined}
						tabIndex={interactive && isTopHeader ? 0 : undefined}
						onClick={(e) => {
							e.stopPropagation();
							if (isTopHeader) selectElement(['traitSet', s]);
						}}
						onKeyDown={(e) => {
							if (isTopHeader && (e.key === 'Enter' || e.key === ' ')) {
								e.preventDefault();
								selectElement(['traitSet', s]);
							}
						}}
						title={isTopHeader ? `${traitSet.name} — click to edit section` : ''}
					>
						<span className="branch-head-col">{getTraitSetLabel(traitSet, 'left')}</span>
						<span className="branch-head-col branch-head-center">
							{getTraitSetLabel(traitSet, 'center') || getTraitSetLabel(traitSet, 'right')}
							{subtraitRatings.length === 1 && (
								<span
									className="set-rating-die"
									dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(subtraitRatings[0], true) }}
								/>
							)}
						</span>
						<span className="branch-head-col">{getTraitSetLabel(traitSet, 'left')}</span>
					</div>
					<div className="branch-flank-grid">
						<div className="branch-flank-col branch-flank-col-left">
							{flankCols.left.map((group, gi) =>
								group.traitItem ? renderFlankTraitGroup(group.traitItem, `flankl-${gi}`) : null,
							)}
						</div>
						<div className="branch-flank-center">
							{flankCenterEntries.map((entry, ei) => {
								if (entry.kind === 'sub' && entry.traitIndex !== null && entry.traitIndex !== undefined) {
									const subInteractive = interactive && !entry.traitItem?.isPlaceholder;
									const activate = () => {
										if (
											!printBlank &&
											!entry.traitItem?.isPlaceholder &&
											entry.traitIndex !== undefined &&
											entry.traitIndex !== null
										) {
											handleSingleDieClick(entry.sub, firstDie(entry.sub), traitSet, s, entry.traitIndex);
										}
									};
									return (
										<div
											key={entry._lid || `flankc-${ei}`}
											className="branch-slot"
											role={subInteractive ? 'button' : undefined}
											tabIndex={subInteractive ? 0 : undefined}
											aria-label={
												subInteractive
													? `Stage d${firstDie(entry.sub)} from ${entry.sub.name || 'subtrait'}`
													: undefined
											}
											onClick={(e) => {
												e.stopPropagation();
												activate();
											}}
											onKeyDown={(e) => {
												if (e.key === 'Enter' || e.key === ' ') {
													e.preventDefault();
													activate();
												}
											}}
										>
											{!printBlank && entry.sub.name ? (
												<span className="subtrait-name">{entry.sub.name}</span>
											) : (
												<span className="subtrait-name">
													<span className="trait-blank-line subtrait-blank-line" />
												</span>
											)}
											{subtraitRatings.length > 1 && (
												<div className="subtrait-value">
													{subtraitRatings.map((size) => {
														const active = !printBlank && isDieActive(entry.sub, size);
														return (
															<span
																key={size}
																className={cn(active && 'active')}
																dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
															/>
														);
													})}
												</div>
											)}
										</div>
									);
								}
								if (entry.kind === 'flat') {
									const activateFlat = () => {
										if (!printBlank) {
											handleBranchFlatClick(s, entry.item.originalIndex, entry.item.trait);
										}
									};
									return (
										<div
											key={entry._lid || `flankc-${ei}`}
											className="branch-slot"
											role={interactive ? 'button' : undefined}
											tabIndex={interactive ? 0 : undefined}
											aria-label={
												interactive
													? `Stage d${firstDie(entry.item.trait)} from ${entry.item.trait.name || 'trait'}`
													: undefined
											}
											onClick={(e) => {
												e.stopPropagation();
												activateFlat();
											}}
											onKeyDown={(e) => {
												if (e.key === 'Enter' || e.key === ' ') {
													e.preventDefault();
													activateFlat();
												}
											}}
										>
											{!printBlank && entry.item.trait.name ? (
												<span className="subtrait-name">{entry.item.trait.name}</span>
											) : (
												<span className="subtrait-name">
													<span className="trait-blank-line subtrait-blank-line" />
												</span>
											)}
											{setRatings.length > 0 && (
												<div className="subtrait-value">
													{setRatings.map((size) => {
														const active = !printBlank && isDieActive(entry.item.trait, size);
														return (
															<span
																key={size}
																className={cn(active && 'active')}
																dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
															/>
														);
													})}
												</div>
											)}
										</div>
									);
								}
								return null;
							})}
							{Array.from({ length: flankBlankSlotCount }, (_, idx) => idx + 1).map((bi) => (
								<div key={`flankb-${bi}`} className="branch-slot branch-slot-blank">
									<span className="subtrait-name">
										<span className="trait-blank-line subtrait-blank-line" />
									</span>
									{subtraitRatings.length > 1 && (
										<div className="subtrait-value">
											{subtraitRatings.map((size) => (
												<span key={size} dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, false) }} />
											))}
										</div>
									)}
								</div>
							))}
							{!flankCenterEntries.length && !printBlank && submode === 'edit' && (
								<div className="branch-slot-empty">
									Select a {(traitSet.noun || 'trait').toLowerCase()} to add subtraits
								</div>
							)}
						</div>
						<div className="branch-flank-col branch-flank-col-right">
							{flankCols.right.map((group, gi) =>
								group.traitItem ? renderFlankTraitGroup(group.traitItem, `flankr-${gi}`) : null,
							)}
						</div>
					</div>
				</>
			) : (
				<>
					<div
						className={cn('branch-head', isSplit && 'branch-split-head', isTopHeader && 'branch-top-head')}
						style={isSplit ? branchGridStyle : undefined}
						role={interactive && (isSplit || isTopHeader) ? 'button' : undefined}
						tabIndex={interactive && (isSplit || isTopHeader) ? 0 : undefined}
						onClick={(e) => {
							e.stopPropagation();
							if (isSplit || isTopHeader) selectElement(['traitSet', s]);
						}}
						onKeyDown={(e) => {
							if ((isSplit || isTopHeader) && (e.key === 'Enter' || e.key === ' ')) {
								e.preventDefault();
								selectElement(['traitSet', s]);
							}
						}}
						title={isSplit || isTopHeader ? `${traitSet.name} — click to edit section` : ''}
					>
						{isSplit ? (
							<>
								<span className="branch-head-col">{getTraitSetLabel(traitSet, 'left')}</span>
								<span className="branch-head-gutter" aria-hidden="true" />
								<span className="branch-head-col branch-head-center">
									{getTraitSetLabel(traitSet, 'center')}
									{setRatingDie && (
										<span
											className="set-rating-die"
											dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(setRatingDie, true) }}
										/>
									)}
								</span>
								<span className="branch-head-gutter" aria-hidden="true" />
								<span className="branch-head-col">{getTraitSetLabel(traitSet, 'right')}</span>
							</>
						) : (
							<>
								<span className="branch-head-col">{getTraitSetLabel(traitSet, 'left')}</span>
								<span className="branch-head-gutter" aria-hidden="true" />
								<span className="branch-head-col">{getTraitSetLabel(traitSet, 'right')}</span>
							</>
						)}
					</div>
					{getBranchGroups(traitSet, renderedTraits).map((group, gi) => {
						if (group.traitItem) {
							const traitItem = group.traitItem;
							const tr = traitItem.trait;
							const traitDie = firstDie(tr);
							const leftSubs = branchSubs(group.subs, 'left');
							const rightOrAllSubs = group.split ? branchSubs(group.subs, 'right') : group.subs;
							const visibleLeft = visibleSideEntries(leftSubs);
							const visibleRight = visibleSideEntries(rightOrAllSubs);
							const showMainDice = isTraitRated(tr) || !setRatingDie;
							return (
								<div
									key={gi}
									className={cn(getTraitClasses(tr))}
									data-trait-name={tr.name || undefined}
									data-trait-rating={traitDie ? `d${traitDie}` : undefined}
								>
									<div
										className={cn(
											'trait-inner',
											!traitItem.isPlaceholder && isSelected(['trait', s, traitItem.originalIndex]) && 'selected',
											traitItem.isPlaceholder && 'trait-placeholder-slot',
										)}
									>
										<div
											className={cn(
												'branch-row',
												group.split && 'branch-split-row',
												!group.split && connectedSubCount(group.subs) === 1 && 'branch-row-single',
											)}
											style={group.split ? branchGridStyle : undefined}
										>
											{group.split && (
												<>
													<div className={cn('branch-side branch-left', sideCountClass(leftSubs))}>
														{renderBranchSlotEntries(visibleLeft, traitItem, 'subl', true)}
														{showBlankSlotForSide(leftSubs) && (
															<div className="branch-slot branch-slot-blank">
																<span className="subtrait-name">
																	<span className="trait-blank-line subtrait-blank-line" />
																</span>
																{subtraitRatings.length > 0 && (
																	<div className="subtrait-value">
																		{subtraitRatings.map((size) => (
																			<span
																				key={size}
																				dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, false) }}
																			/>
																		))}
																	</div>
																)}
															</div>
														)}
														{!visibleLeft.length &&
															!showBlankSlotForSide(leftSubs) &&
															!printBlank &&
															!traitItem.isPlaceholder &&
															submode === 'edit' && <div className="branch-slot-empty">Select to add subtraits</div>}
													</div>
													<div className={cn('branch-link branch-link-left', connClass(leftSubs))} aria-hidden="true" />
												</>
											)}

											<div
												className="branch-main"
												onClick={() => {
													if (
														submode === 'play' &&
														!printBlank &&
														!traitItem.isPlaceholder &&
														!isTraitRated(tr) &&
														setRatingDie
													) {
														handleSingleDieClick(tr, setRatingDie, traitSet, s, traitItem.originalIndex);
													}
												}}
											>
												{interactive && (!traitItem.isPlaceholder || canFillPlaceholder) ? (
													<button
														type="button"
														className="trait-title-btn branch-name-btn"
														aria-label={
															!traitItem.isPlaceholder && tr.name
																? `${tr.name}${submode === 'play' ? ' options' : ' edit'}`
																: `${traitSet.noun || 'Name'} edit`
														}
														onClick={(e) => {
															e.stopPropagation();
															openTraitAt(s, traitItem);
														}}
													>
														{showTraitName(traitItem) ? (
															<span className="trait-name">{tr.name}</span>
														) : (
															<span className="trait-name trait-name-blank">
																{submode === 'edit' && !printBlank && !tr.name ? (
																	<span className="trait-name-hint">{traitSet.noun || 'Name'}...</span>
																) : (
																	<span className="trait-blank-line" />
																)}
															</span>
														)}
													</button>
												) : (
													<span className="trait-title-btn branch-name-btn">
														{showTraitName(traitItem) ? (
															<span className="trait-name">{tr.name}</span>
														) : (
															<span className="trait-name trait-name-blank">
																<span className="trait-blank-line" />
															</span>
														)}
													</span>
												)}
												{!group.split && showMainDice && <span className="branch-leader" aria-hidden="true" />}
												{showMainDice && (
													<div
														className="trait-value single-die-value"
														onClick={(e) => {
															e.stopPropagation();
															if (!printBlank && !traitItem.isPlaceholder) {
																handleSingleDieClick(
																	tr,
																	traitDie || setRatingDie,
																	traitSet,
																	s,
																	traitItem.originalIndex,
																);
															}
														}}
													>
														{setRatings.map((size) => {
															const active = !printBlank && !traitItem.isPlaceholder && isDieActive(tr, size);
															const rowInteractive = interactive && (!traitItem.isPlaceholder || canFillPlaceholder);
															const activateDie = () => {
																if (traitItem.isPlaceholder) {
																	if (canFillPlaceholder) fillPlaceholder(s, { initialDie: size, openZone: 'rating' });
																	return;
																}
																if (!printBlank) {
																	handleSingleDieClick(tr, size, traitSet, s, traitItem.originalIndex);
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
																			? traitItem.isPlaceholder
																				? `Add ${(traitSet.noun || 'trait').toLowerCase()} at d${size}`
																				: `Stage d${size} from ${tr.name || (traitSet.noun || 'trait').toLowerCase()}`
																			: undefined
																	}
																	aria-pressed={
																		rowInteractive && !traitItem.isPlaceholder
																			? isDieActive(tr, size)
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
												)}
											</div>

											<div
												className={cn('branch-link branch-link-right', connClass(rightOrAllSubs))}
												aria-hidden="true"
											/>
											<div className={cn('branch-side', group.split && 'branch-right', sideCountClass(rightOrAllSubs))}>
												{renderBranchSlotEntries(visibleRight, traitItem, 'sub', true)}
												{showBlankSlotForSide(rightOrAllSubs) && (
													<div className="branch-slot branch-slot-blank">
														<span className="subtrait-name">
															<span className="trait-blank-line subtrait-blank-line" />
														</span>
														{subtraitRatings.length > 0 && (
															<div className="subtrait-value">
																{subtraitRatings.map((size) => (
																	<span
																		key={size}
																		dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, false) }}
																	/>
																))}
															</div>
														)}
													</div>
												)}
												{!visibleRight.length &&
													!showBlankSlotForSide(rightOrAllSubs) &&
													!printBlank &&
													!traitItem.isPlaceholder &&
													submode === 'edit' && <div className="branch-slot-empty">Select to add subtraits</div>}
											</div>
										</div>
									</div>
								</div>
							);
						}

						const leftOrphans = visibleSideEntries(branchSubs(group.subs, 'left'));
						const rightOrphans = visibleSideEntries(group.split ? branchSubs(group.subs, 'right') : group.subs);

						return (
							<div key={gi} className="branch-orphans">
								<div
									className={cn('branch-row', group.split && 'branch-split-row')}
									style={group.split ? branchGridStyle : undefined}
								>
									{group.split && (
										<>
											<div className="branch-side branch-left branch-side-none">
												{leftOrphans.map((entry, ei) =>
													entry.kind === 'flat' ? (
														<div
															key={entry._lid || `orphl-${ei}`}
															className="branch-slot"
															onClick={(e) => {
																e.stopPropagation();
																if (!printBlank) {
																	handleBranchFlatClick(s, entry.item.originalIndex, entry.item.trait);
																}
															}}
														>
															{!printBlank && entry.item.trait.name ? (
																<span className="subtrait-name">{entry.item.trait.name}</span>
															) : (
																<span className="subtrait-name">
																	<span className="trait-blank-line subtrait-blank-line" />
																</span>
															)}
															{setRatings.length > 0 && (
																<div className="subtrait-value">
																	{setRatings.map((size) => {
																		const active = !printBlank && isDieActive(entry.item.trait, size);
																		return (
																			<span
																				key={size}
																				className={cn(active && 'active')}
																				dangerouslySetInnerHTML={{
																					__html: renderDieValueForPrint(size, active),
																				}}
																			/>
																		);
																	})}
																</div>
															)}
														</div>
													) : null,
												)}
											</div>
											<div className="branch-link branch-link-left branch-conn-none" aria-hidden="true" />
										</>
									)}
									<div className="branch-main" />
									<div className="branch-link branch-link-right branch-conn-none" aria-hidden="true" />
									<div className={cn('branch-side branch-side-none', group.split && 'branch-right')}>
										{rightOrphans.map((entry, ei) =>
											entry.kind === 'flat' ? (
												<div
													key={entry._lid || `orph-${ei}`}
													className="branch-slot"
													onClick={(e) => {
														e.stopPropagation();
														if (!printBlank) {
															handleBranchFlatClick(s, entry.item.originalIndex, entry.item.trait);
														}
													}}
												>
													{!printBlank && entry.item.trait.name ? (
														<span className="subtrait-name">{entry.item.trait.name}</span>
													) : (
														<span className="subtrait-name">
															<span className="trait-blank-line subtrait-blank-line" />
														</span>
													)}
													{setRatings.length > 0 && (
														<div className="subtrait-value">
															{setRatings.map((size) => {
																const active = !printBlank && isDieActive(entry.item.trait, size);
																return (
																	<span
																		key={size}
																		className={cn(active && 'active')}
																		dangerouslySetInnerHTML={{
																			__html: renderDieValueForPrint(size, active),
																		}}
																	/>
																);
															})}
														</div>
													)}
												</div>
											) : null,
										)}
									</div>
								</div>
							</div>
						);
					})}
				</>
			)}
			{submode === 'edit' && (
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

export default TraitSetSubtraitColumns;

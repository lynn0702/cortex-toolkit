import { Columns2, Lightbulb, Minus, Pencil, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DiceItem } from '@engine/dice-pool.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	getCuriosityGame,
	getCuriosityThumbnailUrl,
	getNameSet,
	getRating,
	hasPlotPoints,
	isNameSet,
	keepsExtraDice,
	ratingDice,
	resolveAltRoll,
	resolveCurrencyLabel,
	resolveHitches,
	resolvePlotPoints,
	resolveRating,
	resolveVisibility,
	type Character,
	type Rating,
} from '@engine/model.ts';
import { cn } from '@/lib/utils';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface CompactTableViewProps {
	openCharacters: Character[];
	activeCharacterId: string | null;
	onFocusCharacter: (id: string) => void;
	onOpenFullSheet: (id: string, submode?: 'play' | 'edit' | 'print') => void;
	onCloseCharacter: (id: string) => void;
	onUpdateCharacter: (updated: Character) => void;
	onAddDieToRoller: (dieData: Partial<DiceItem> | Partial<DiceItem>[]) => void;
}

function formatDiceCompact(dice: number[]): string {
	if (!dice.length) return '';
	if (dice.length === 1) return `d${dice[0]}`;
	const allEqual = dice.every((d) => d === dice[0]);
	if (allEqual) return `${dice.length}d${dice[0]}`;
	return dice.map((d) => `d${d}`).join('+');
}

function formatNonDieRating(rating: Rating | undefined): string | null {
	if (!rating || !Array.isArray(rating.value)) return null;
	if (rating.type === 'Counter') {
		const num = rating.value[0];
		return typeof num === 'number' && Number.isFinite(num) ? String(num) : null;
	}
	if (rating.type === 'Pip') {
		const filled = rating.value.filter((v) => v === true).length;
		const total =
			Array.isArray(rating.range) && typeof rating.range[0] === 'number' && rating.range[0] > 0
				? rating.range[0]
				: rating.value.length;
		return total > 0 ? `${filled}/${total}` : null;
	}
	return null;
}

export function CompactTableView({
	openCharacters,
	activeCharacterId,
	onFocusCharacter,
	onOpenFullSheet,
	onCloseCharacter,
	onUpdateCharacter,
	onAddDieToRoller,
}: CompactTableViewProps) {
	const [selectedTag, setSelectedTag] = useState<string>('all');

	const allTags = useMemo(() => {
		const byLower = new Map<string, string>();
		for (const c of openCharacters) {
			if (!Array.isArray(c.tags)) continue;
			for (const raw of c.tags) {
				const trimmed = String(raw || '').trim();
				if (!trimmed) continue;
				const key = trimmed.toLowerCase();
				if (!byLower.has(key)) byLower.set(key, trimmed);
			}
		}
		return [...byLower.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
	}, [openCharacters]);

	const activeTagFilter = useMemo(() => {
		if (selectedTag === 'all') return 'all';
		const match = allTags.find((t) => t.toLowerCase() === selectedTag.toLowerCase());
		return match ?? 'all';
	}, [selectedTag, allTags]);

	const filteredCharacters = useMemo(() => {
		if (activeTagFilter === 'all') return openCharacters;
		const needle = activeTagFilter.toLowerCase();
		return openCharacters.filter((c) => {
			if (!Array.isArray(c.tags)) return false;
			for (const t of c.tags) {
				const trimmed = String(t || '').trim();
				if (trimmed.toLowerCase() === needle) return true;
			}
			return false;
		});
	}, [openCharacters, activeTagFilter]);

	function stepPlotPoints(char: Character, delta: number) {
		const current = resolvePlotPoints(char);
		const nextVal = Math.max(0, current + delta);
		if (nextVal === current) return;
		const nextChar = structuredClone(char);
		nextChar.plotPoints = nextVal;
		nextChar.dateModified = new Date().toISOString();
		onUpdateCharacter(nextChar);
	}

	function stageDice(
		charId: string,
		source: string,
		dice: number[],
		hitches: number,
		keepsExtra: number,
		ppDelta?: number,
	) {
		onFocusCharacter(charId);
		if (dice.length === 1) {
			onAddDieToRoller({
				size: dice[0],
				source,
				hitches,
				keepsExtra,
				...(ppDelta ? { ppDelta } : {}),
			});
			return;
		}
		onAddDieToRoller(
			dice.map((size, idx) => ({
				size,
				source,
				hitches,
				keepsExtra: idx === 0 ? keepsExtra : 0,
				...(idx === 0 && ppDelta ? { ppDelta } : {}),
			})),
		);
	}

	return (
		<section className="compact-table-view font-ui" aria-label="Compact table view">
			{allTags.length > 0 && (
				<div className="compact-table-filters" role="group" aria-label="Filter open curiosities by tag">
					<button
						type="button"
						className={cn('compact-filter-pill', FOCUS_RING)}
						aria-pressed={activeTagFilter === 'all'}
						onClick={() => setSelectedTag('all')}
					>
						All ({openCharacters.length})
					</button>
					{allTags.map((tag) => {
						const pressed = activeTagFilter.toLowerCase() === tag.toLowerCase();
						return (
							<button
								key={tag}
								type="button"
								className={cn('compact-filter-pill', FOCUS_RING)}
								aria-pressed={pressed}
								onClick={() => setSelectedTag(pressed ? 'all' : tag)}
							>
								{tag}
							</button>
						);
					})}
				</div>
			)}

			<div className="compact-table-grid">
				{filteredCharacters.map((char) => {
					const title = char.name || 'Unnamed';
					const game = getCuriosityGame(char);
					const thumb = getCuriosityThumbnailUrl(char);
					const safeThumb = thumb ? characterCurioFunctions.safeImageUrl(thumb) : '';
					const tags = Array.isArray(char.tags) ? char.tags.filter((t) => String(t || '').trim()) : [];
					const isActive = char.id === activeCharacterId;
					const showPP = hasPlotPoints(char);
					const ppValue = resolvePlotPoints(char);
					const currencyLabel = resolveCurrencyLabel(char);
					const nameSet = getNameSet(char);
					const nameDice = nameSet ? ratingDice(getRating(nameSet)) : [];

					const sets = Array.isArray(char.traitSets)
						? char.traitSets.filter((ts) => ts && !isNameSet(ts) && resolveVisibility(ts) !== 'hidden')
						: [];

					return (
						<article
							key={char.id}
							className={cn('compact-table-card', isActive && 'is-active')}
							aria-label={title}
							onClick={() => onFocusCharacter(char.id)}
						>
							<header className="compact-card-header">
								<div className="compact-card-identity">
									{safeThumb ? (
										<img
											className="compact-card-avatar"
											src={safeThumb}
											alt=""
											width={36}
											height={36}
											loading="lazy"
											decoding="async"
										/>
									) : (
										<span className="compact-card-icon" aria-hidden="true">
											<Lightbulb className="size-4" />
										</span>
									)}
									<div className="compact-card-titles">
										<div className="compact-card-title-row">
											<h2 className="compact-card-name">
												<button
													type="button"
													className={cn('compact-card-name-btn', FOCUS_RING)}
													onClick={(e) => {
														e.stopPropagation();
														onOpenFullSheet(char.id, 'play');
													}}
												>
													{title}
												</button>
											</h2>
											{nameDice.length > 0 && (
												<button
													type="button"
													className={cn('compact-die-pill is-compact-die tabular-nums', FOCUS_RING)}
													aria-label={`Stage ${title} ${formatDiceCompact(nameDice)}`}
													onClick={(e) => {
														e.stopPropagation();
														stageDice(char.id, title, nameDice, resolveHitches(nameSet, []), keepsExtraDice(nameSet));
													}}
												>
													<span className="compact-die-badge">{formatDiceCompact(nameDice)}</span>
												</button>
											)}
										</div>
										{game && game !== title && <div className="compact-card-game">{game}</div>}
									</div>
								</div>

								<div className="compact-card-actions">
									<button
										type="button"
										className={cn('compact-icon-btn', FOCUS_RING)}
										aria-label={`Open full sheet for ${title}`}
										title="Open full sheet"
										onClick={(e) => {
											e.stopPropagation();
											onOpenFullSheet(char.id, 'play');
										}}
									>
										<Columns2 className="size-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										className={cn('compact-icon-btn', FOCUS_RING)}
										aria-label={`Edit ${title}`}
										title={`Edit ${title}`}
										onClick={(e) => {
											e.stopPropagation();
											onOpenFullSheet(char.id, 'edit');
										}}
									>
										<Pencil className="size-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										className={cn('compact-icon-btn', FOCUS_RING)}
										aria-label={`Close ${title} from session`}
										title="Close from session"
										onClick={(e) => {
											e.stopPropagation();
											onCloseCharacter(char.id);
										}}
									>
										<X className="size-3.5" aria-hidden="true" />
									</button>
								</div>
							</header>

							{(tags.length > 0 || showPP) && (
								<div className="compact-card-meta">
									{tags.length > 0 && (
										<div className="compact-card-tags">
											{tags.map((tag, idx) => (
												<span key={`${char.id}-tag-${idx}`} className="compact-tag-chip">
													{tag}
												</span>
											))}
										</div>
									)}

									{showPP && (
										<div className="compact-pp-stepper" onClick={(e) => e.stopPropagation()}>
											<span className="compact-pp-label">{currencyLabel}</span>
											<button
												type="button"
												className={cn('compact-pp-btn', FOCUS_RING)}
												aria-label={`Decrease ${currencyLabel} for ${title}`}
												disabled={ppValue <= 0}
												onClick={() => stepPlotPoints(char, -1)}
											>
												<Minus className="size-3" aria-hidden="true" />
											</button>
											<span className="compact-pp-value tabular-nums">{ppValue}</span>
											<button
												type="button"
												className={cn('compact-pp-btn', FOCUS_RING)}
												aria-label={`Increase ${currencyLabel} for ${title}`}
												onClick={() => stepPlotPoints(char, 1)}
											>
												<Plus className="size-3" aria-hidden="true" />
											</button>
										</div>
									)}
								</div>
							)}

							<div className="compact-card-sets">
								{sets.map((ts, si) => {
									const setDice = ratingDice(getRating(ts));
									const visibleTraits = Array.isArray(ts.traits)
										? ts.traits.filter((tr) => tr && tr.name && !tr.spent && resolveVisibility(tr) !== 'hidden')
										: [];
									const setTitle = String(ts.name || '').trim() || `Set ${si + 1}`;
									if (setDice.length === 0 && visibleTraits.length === 0) return null;

									return (
										<div key={ts.id || `set-${si}`} className="compact-set-row">
											<div className="compact-set-heading">
												<span className="compact-set-name">{setTitle}</span>
												{setDice.length > 0 && (
													<button
														type="button"
														className={cn('compact-die-pill is-compact-die tabular-nums', FOCUS_RING)}
														aria-label={`Stage ${setTitle} ${formatDiceCompact(setDice)}`}
														onClick={(e) => {
															e.stopPropagation();
															stageDice(char.id, setTitle, setDice, resolveHitches(ts, []), keepsExtraDice(ts));
														}}
													>
														<span className="compact-die-badge">{formatDiceCompact(setDice)}</span>
													</button>
												)}
											</div>

											{visibleTraits.length > 0 && (
												<div className="compact-trait-pills">
													{visibleTraits.map((tr, ti) => {
														const resolved = resolveRating(tr, [ts]);
														const trDice = ratingDice(resolved);
														const trHitches = resolveHitches(tr, [ts]);
														const trKeeps = keepsExtraDice(tr) || keepsExtraDice(ts);
														const altRoll = resolveAltRoll(tr, ts);
														const trTitle = String(tr.name || '').trim();
														const badgeValue = trDice.length === 0 ? formatNonDieRating(resolved) : null;

														if (trDice.length > 0) {
															const diceLabel = formatDiceCompact(trDice);
															return (
																<span key={tr.id || `tr-${ti}`} className="compact-trait-pill-group">
																	<button
																		type="button"
																		className={cn('compact-die-pill', FOCUS_RING)}
																		aria-label={`Stage ${trTitle} ${diceLabel}`}
																		onClick={(e) => {
																			e.stopPropagation();
																			stageDice(char.id, trTitle, trDice, trHitches, trKeeps);
																		}}
																	>
																		<span className="compact-trait-label">{trTitle}</span>
																		<span className="compact-die-badge tabular-nums">{diceLabel}</span>
																	</button>
																	{altRoll && (
																		<button
																			type="button"
																			className={cn('compact-alt-pill tabular-nums', FOCUS_RING)}
																			aria-label={`${altRoll.label || 'Alt roll'} ${trTitle} d${altRoll.die}`}
																			title={
																				altRoll.label
																					? `${altRoll.label} (d${altRoll.die}, ${
																							altRoll.ppDelta > 0 ? `+${altRoll.ppDelta}` : altRoll.ppDelta
																						} ${currencyLabel})`
																					: `Alt roll d${altRoll.die}`
																			}
																			onClick={(e) => {
																				e.stopPropagation();
																				stageDice(
																					char.id,
																					altRoll.label ? `${trTitle} (${altRoll.label})` : trTitle,
																					[altRoll.die],
																					trHitches,
																					trKeeps,
																					altRoll.ppDelta,
																				);
																			}}
																		>
																			d{altRoll.die}
																		</button>
																	)}
																</span>
															);
														}

														if (badgeValue !== null) {
															return (
																<span key={tr.id || `tr-${ti}`} className="compact-counter-badge tabular-nums">
																	<span>{trTitle}</span>
																	<strong>{badgeValue}</strong>
																</span>
															);
														}

														return (
															<span key={tr.id || `tr-${ti}`} className="compact-text-badge">
																{trTitle}
															</span>
														);
													})}
												</div>
											)}
										</div>
									);
								})}
							</div>
						</article>
					);
				})}
			</div>
		</section>
	);
}

export default CompactTableView;

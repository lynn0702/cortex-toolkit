import { Lightbulb, X } from 'lucide-react';
import { useId, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	DIE_LADDER,
	getCuriosityThumbnailUrl,
	getIdentityText,
	getNameSet,
	getRating,
	isNameSet,
	keepsExtraDice,
	ratingDice,
	resolveHitches,
	resolveRating,
} from '@engine/model.ts';
import { useCuriosityGraph } from '@/hooks/useCuriosityGraph.tsx';
import { isPlayMutableSet, useTraitSet } from '@/hooks/useTraitSet.tsx';

interface CuriosityTraitPill {
	key: string;
	name: string;
	dice: number[];
	hitches: number;
	keepsExtra: number;
}

export function TraitSetCuriosity() {
	const {
		traitSet,
		s,
		character,
		submode,
		printBlank,
		selectElement,
		updateCharacter,
		renderText,
		renderDieValueForPrint,
		stageRawDie,
	} = useTraitSet();

	const graph = useCuriosityGraph(character, updateCharacter);

	const spawnInputId = useId();
	const [draftName, setDraftName] = useState('');
	const [draftDie, setDraftDie] = useState<number | null>(8);

	const targetCuriosity = useMemo(() => {
		const refId = traitSet?.ref;
		if (typeof refId !== 'string' || !refId.trim()) return null;
		return graph.resolveCuriosity(refId.trim());
	}, [traitSet?.ref, graph]);

	const canConfigureLink =
		submode === 'edit' || (submode === 'play' && Boolean(traitSet && isPlayMutableSet(traitSet)));

	const targetThumbUrl = useMemo(() => {
		if (!targetCuriosity) return '';
		return characterCurioFunctions.safeImageUrl(getCuriosityThumbnailUrl(targetCuriosity));
	}, [targetCuriosity]);

	const targetSubtitle = useMemo(() => {
		const t = targetCuriosity;
		if (!t) return '';
		return getIdentityText(t, 'description') || (typeof t.description === 'string' ? t.description.trim() : '');
	}, [targetCuriosity]);

	const targetNameDice = useMemo<number[]>(() => {
		const t = targetCuriosity;
		if (!t) return [];
		const ns = getNameSet(t);
		return ns ? ratingDice(getRating(ns)) : [];
	}, [targetCuriosity]);

	const targetTraitPills = useMemo<CuriosityTraitPill[]>(() => {
		const t = targetCuriosity;
		if (!t || !Array.isArray(t.traitSets)) return [];
		const pills: CuriosityTraitPill[] = [];
		for (let si = 0; si < t.traitSets.length; si++) {
			const ts = t.traitSets[si];
			if (!ts || isNameSet(ts)) continue;
			const setDice = ratingDice(getRating(ts));
			if (setDice.length > 0 && ts.name) {
				pills.push({
					key: `set-${si}`,
					name: ts.name,
					dice: setDice,
					hitches: resolveHitches(ts, []),
					keepsExtra: keepsExtraDice(ts),
				});
			}
			const traits = Array.isArray(ts.traits) ? ts.traits : [];
			for (let ti = 0; ti < traits.length; ti++) {
				const tr = traits[ti];
				if (!tr || !tr.name || tr.spent) continue;
				const trDice = ratingDice(resolveRating(tr, [ts]));
				if (trDice.length === 0) continue;
				pills.push({
					key: `tr-${si}-${ti}`,
					name: tr.name,
					dice: trDice,
					hitches: resolveHitches(tr, [ts]),
					keepsExtra: keepsExtraDice(tr) || keepsExtraDice(ts),
				});
				if (pills.length >= 6) return pills;
			}
			if (pills.length >= 6) return pills;
		}
		return pills;
	}, [targetCuriosity]);

	function cycleDraftDie() {
		const order: Array<number | null> = [null, ...DIE_LADDER];
		const idx = order.indexOf(draftDie);
		setDraftDie(order[(idx + 1) % order.length]);
	}

	function applyRefToSet(refId: string, displayName?: string) {
		if (!traitSet || !character) return;
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		if (!nextSet) return;
		nextSet.ref = refId;
		if (displayName && (!nextSet.name || /^Curiosity(\s+\d+)?$/i.test(String(nextSet.name).trim()))) {
			nextSet.name = displayName;
		}
		updateCharacter(nextChar);
	}

	function createAndLinkCuriosity() {
		if (!traitSet || !character) return;
		const fallbackTitle =
			traitSet.name && !/^Curiosity(\s+\d+)?$/i.test(String(traitSet.name).trim())
				? String(traitSet.name).trim()
				: 'New Curiosity';
		const chosenName = draftName.trim() || fallbackTitle;
		graph.spawnCuriosity({
			name: chosenName,
			die: draftDie,
			onCreated: (newId, created) => {
				applyRefToSet(newId, created.name || chosenName);
			},
		});
		setDraftName('');
	}

	function onDraftKeydown(event: ReactKeyboardEvent<HTMLInputElement>) {
		if (event.key === 'Enter') {
			event.preventDefault();
			if (event.nativeEvent.isComposing || event.keyCode === 229) return;
			createAndLinkCuriosity();
		}
	}

	function unlinkCuriosity() {
		if (!traitSet || !character) return;
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		if (!nextSet) return;
		nextSet.ref = null;
		updateCharacter(nextChar);
	}

	function stageTargetNameDie(size: number) {
		if (submode !== 'play' || !targetCuriosity) return;
		stageRawDie({
			size,
			qty: 1,
			source: targetCuriosity.name || traitSet?.name || 'Curiosity',
			hitches: 1,
		});
	}

	function stageTargetTraitPill(pill: CuriosityTraitPill) {
		if (submode !== 'play') return;
		if (pill.dice.length > 1) {
			stageRawDie(
				pill.dice.map((size) => ({
					size,
					qty: 1,
					source: pill.name,
					hitches: pill.hitches,
					keepsExtra: pill.keepsExtra,
				})),
			);
		} else if (pill.dice.length === 1) {
			stageRawDie({
				size: pill.dice[0],
				qty: 1,
				source: pill.name,
				hitches: pill.hitches,
				keepsExtra: pill.keepsExtra,
			});
		}
	}

	function onCardClick() {
		if (submode === 'edit') {
			selectElement(['traitSet', s]);
		}
	}

	return (
		<div
			className="trait-curiosity-body"
			onClick={(e) => {
				e.stopPropagation();
				onCardClick();
			}}
		>
			{targetCuriosity ? (
				<div className="curiosity-card">
					<div className="curiosity-card-head">
						<div className="curiosity-card-identity">
							{targetThumbUrl && !printBlank ? (
								<img
									src={targetThumbUrl}
									alt=""
									className="curiosity-card-avatar"
									width={36}
									height={36}
									loading="lazy"
									decoding="async"
								/>
							) : (
								<span className="curiosity-card-emblem" aria-hidden="true">
									<Lightbulb className="size-[1em]" aria-hidden="true" />
								</span>
							)}
							<div className="curiosity-card-titles">
								<span className="curiosity-card-name">{targetCuriosity.name || 'Unnamed'}</span>
								{!printBlank && targetSubtitle && (
									<span
										className="curiosity-card-subtitle"
										dangerouslySetInnerHTML={{ __html: renderText(targetSubtitle) }}
									/>
								)}
							</div>
						</div>

						<div className="curiosity-card-actions">
							{targetNameDice.map((dieSize, dIdx) => (
								<span
									key={`cur-nd-${dIdx}`}
									className="curiosity-card-die diecon-wrapper"
									role={submode === 'play' ? 'button' : undefined}
									tabIndex={submode === 'play' ? 0 : undefined}
									aria-label={
										submode === 'play' ? `Stage d${dieSize} from ${targetCuriosity.name || 'Curiosity'}` : undefined
									}
									onClick={(e) => {
										e.stopPropagation();
										stageTargetNameDie(dieSize);
									}}
									onKeyDown={(e) => {
										if (e.key === 'Enter' || e.key === ' ') {
											e.preventDefault();
											stageTargetNameDie(dieSize);
										}
									}}
									dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(dieSize, !printBlank) }}
								/>
							))}

							{submode !== 'print' && (
								<button
									type="button"
									className="btn-curiosity-explore"
									aria-label={`Explore ${targetCuriosity.name || 'Curiosity'}`}
									onClick={(e) => {
										e.stopPropagation();
										graph.exploreCuriosity(targetCuriosity.id);
									}}
								>
									<Lightbulb className="size-[1em]" aria-hidden="true" />
									<span>Explore</span>
								</button>
							)}

							{canConfigureLink && (
								<button
									type="button"
									className="btn-curiosity-unlink"
									title="Unlink curiosity"
									aria-label={`Unlink ${targetCuriosity.name || 'Curiosity'}`}
									onClick={(e) => {
										e.stopPropagation();
										unlinkCuriosity();
									}}
								>
									<X className="size-[1em]" aria-hidden="true" />
								</button>
							)}
						</div>
					</div>

					{!printBlank && targetTraitPills.length > 0 && (
						<div className="curiosity-card-traits">
							{targetTraitPills.map((pill) => (
								<button
									key={pill.key}
									type="button"
									className="curiosity-trait-pill"
									disabled={submode !== 'play'}
									aria-label={`Stage ${pill.name}`}
									onClick={(e) => {
										e.stopPropagation();
										stageTargetTraitPill(pill);
									}}
								>
									<span className="curiosity-pill-label">{pill.name}</span>
									{pill.dice.map((dSize, pdIdx) => (
										<span
											key={`${pill.key}-d-${pdIdx}`}
											className="curiosity-pill-die"
											dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(dSize, true) }}
										/>
									))}
								</button>
							))}
						</div>
					)}
				</div>
			) : (
				submode !== 'print' && (
					<div className="curiosity-empty-setup" onClick={(e) => e.stopPropagation()}>
						<div className="curiosity-create-row">
							<label htmlFor={spawnInputId} className="sr-only">
								Curiosity name
							</label>
							<input
								id={spawnInputId}
								value={draftName}
								onChange={(e) => setDraftName(e.target.value)}
								type="text"
								className="curiosity-set-input"
								placeholder="Curiosity name"
								onKeyDown={onDraftKeydown}
							/>
							<button
								type="button"
								className="curiosity-die-cycle-btn"
								aria-label={draftDie ? `Initial die d${draftDie}` : 'No initial die'}
								title="Cycle initial die"
								onClick={(e) => {
									e.stopPropagation();
									cycleDraftDie();
								}}
							>
								{draftDie ? (
									<span dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(draftDie, true) }} />
								) : (
									<span className="curiosity-no-die-label">No die</span>
								)}
							</button>
							<button
								type="button"
								className="btn-curiosity-explore"
								onClick={(e) => {
									e.stopPropagation();
									createAndLinkCuriosity();
								}}
							>
								<Lightbulb className="size-[1em]" aria-hidden="true" />
								<span>Create</span>
							</button>
						</div>

						{graph.linkableCuriosities.length > 0 && (
							<div className="curiosity-link-existing">
								<span className="curiosity-link-hint">Link:</span>
								{graph.linkableCuriosities.map((existing) => (
									<button
										key={`link-cur-${existing.id}`}
										type="button"
										className="curiosity-existing-chip"
										onClick={(e) => {
											e.stopPropagation();
											applyRefToSet(existing.id, existing.name);
										}}
									>
										<Lightbulb className="size-[1em]" aria-hidden="true" />
										<span>{existing.name || 'Unnamed'}</span>
									</button>
								))}
							</div>
						)}
					</div>
				)
			)}
		</div>
	);
}

export default TraitSetCuriosity;

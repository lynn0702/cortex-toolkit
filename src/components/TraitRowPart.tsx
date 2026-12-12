import { Dices } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getView, resolveSubtraitNoun, type Trait, type TraitSet } from '@engine/model.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { useTraitSet, type RenderedTraitItem } from '@/hooks/useTraitSet.tsx';
import { InlineStyleBar } from './InlineStyleBar.tsx';
import { cn } from '@/lib/utils';

export interface TraitRowPartProps {
	item: RenderedTraitItem;
	part: 'track-label' | 'track' | 'description' | 'badge' | 'block' | 'subtraits';
	inPartsGrid?: boolean;
}

const BLANK_SUBTRAIT_PLACEHOLDER: Trait[] = [{ name: '' }];

function hasTraitSetDescription(ts: TraitSet | null | undefined): boolean {
	const list = Array.isArray(ts?.traits) ? ts.traits : [];
	return list.some((t) => typeof t?.description === 'string' && t.description.trim().length > 0);
}

function hasSubtraitsFeatureFlag(ts: TraitSet | null | undefined): boolean {
	const features = getView(ts)?.features as { subtraits?: unknown } | undefined;
	return Boolean(features?.subtraits);
}

export function TraitRowPart({ item, part, inPartsGrid = false }: TraitRowPartProps) {
	const {
		traitSet,
		s,
		submode,
		printBlank,
		character,
		selectElement,
		updateCharacter,
		getSubtraitRatings,
		renderDieValueForPrint,
		renderText,
		renderNotesText,
		handleSingleDieClick,
		firstDie,
		isDieActive,
		getTraitTrackLabel,
		getTrackScale,
		getTrackValue,
		visibleSubtraits,
		shouldShowTrackOut,
		isTrackOut,
		handleTrackClick,
		handleTrackOutClick,
		getTraitSetLabel,
		isPartsInline,
		stageTrackDie,
		isCanvasTraitActive,
		openCanvasTrait,
		closeCanvasTrait,
		isInlineTrackLabelOpen,
		openInlineTrackLabel,
		setTraitTrackLabel,
		finalizeTraitTrackLabel,
		isTraitDescInlineOpen,
		getPipChild,
	} = useTraitSet();

	const trackLabelHostRef = useRef<HTMLInputElement | null>(null);
	const pendingTrackFocusRef = useRef(false);
	const [trackLabelDraft, setTrackLabelDraft] = useState('');

	const trackOpen = isInlineTrackLabelOpen(item.originalIndex);
	const interactive = submode !== 'print' && !printBlank;
	const partInteractive = interactive && !item.isPlaceholder;
	const hasSubtraitsFeature = hasSubtraitsFeatureFlag(traitSet);

	useEffect(() => {
		if (trackOpen && pendingTrackFocusRef.current) {
			pendingTrackFocusRef.current = false;
			const input = trackLabelHostRef.current;
			if (input) {
				input.focus();
				if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) {
					input.select();
				}
			}
		}
	}, [trackOpen]);

	function startInlineTrackLabel(tIdx: number | null | undefined) {
		setTrackLabelDraft(getTraitTrackLabel(traitSet, item.trait));
		pendingTrackFocusRef.current = true;
		openInlineTrackLabel(tIdx);
	}

	function withClonedItemTrait(mutator: (nextTrait: Trait, nextSet: TraitSet) => void) {
		if (!character || item.isPlaceholder) return;
		const tIdx = item.originalIndex ?? traitSet?.traits?.indexOf(item.trait) ?? -1;
		if (tIdx === -1) return;
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		const nextTrait = nextSet?.traits?.[tIdx];
		if (!nextSet || !nextTrait) return;
		mutator(nextTrait, nextSet);
		updateCharacter(nextChar);
	}

	function insertDescMarkdown(token: 'bold' | 'italic' | 'link') {
		withClonedItemTrait((nextTrait) => {
			const cur = nextTrait.description || '';
			const snippet = token === 'bold' ? '**bold**' : token === 'italic' ? '*italic*' : '[[Curiosity]]';
			nextTrait.description = cur ? `${cur} ${snippet}` : snippet;
		});
	}

	function onTraitDescInlineInput(event: ChangeEvent<HTMLInputElement>) {
		const val = event.target.value;
		withClonedItemTrait((nextTrait) => {
			nextTrait.description = val;
		});
	}

	function onSubtraitNameInlineInput(subtrait: Trait, uIdx: number, event: ChangeEvent<HTMLInputElement>) {
		const val = event.target.value;
		withClonedItemTrait((nextTrait) => {
			if (!Array.isArray(nextTrait.traits)) return;
			let target = subtrait._lid ? nextTrait.traits.find((st) => st?._lid === subtrait._lid) : undefined;
			if (!target) {
				const origIdx = item.trait.traits?.indexOf(subtrait) ?? -1;
				target = origIdx !== -1 ? nextTrait.traits[origIdx] : nextTrait.traits[uIdx];
			}
			if (target) target.name = val;
		});
	}

	function onSfxFieldInlineInput(
		sfx: Trait,
		sfIdx: number,
		field: 'name' | 'description',
		event: ChangeEvent<HTMLInputElement>,
	) {
		const val = event.target.value;
		withClonedItemTrait((nextTrait) => {
			if (!Array.isArray(nextTrait.traits)) return;
			let target = sfx._lid ? nextTrait.traits.find((c) => c?._lid === sfx._lid) : undefined;
			if (!target) {
				const origIdx = item.trait.traits?.indexOf(sfx) ?? -1;
				target = origIdx !== -1 ? nextTrait.traits[origIdx] : nextTrait.traits[sfIdx];
			}
			if (target) target[field] = val;
		});
	}

	function onInlineEnter(event: ReactKeyboardEvent<HTMLInputElement>) {
		if (event.key !== 'Enter') return;
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		event.currentTarget.blur();
	}

	function activateTrack(it: RenderedTraitItem, size: number) {
		if (printBlank || it.originalIndex === null) return;
		handleTrackClick(s, it.originalIndex, size);
	}

	function activateTrackOut(it: RenderedTraitItem) {
		if (printBlank || it.originalIndex === null) return;
		handleTrackOutClick(s, it.originalIndex);
	}

	function subtraitsForDisplay(set: TraitSet | null | undefined, trait: Trait | null | undefined): Trait[] {
		if (!set || !trait) return [];
		const visible = visibleSubtraits(set, trait);
		if (visible.length) return visible;
		return printBlank && hasSubtraitsFeatureFlag(set) ? BLANK_SUBTRAIT_PLACEHOLDER : [];
	}

	function activateSubtrait(subtrait: Trait, size: number | null, parentOriginalIndex: number | null) {
		if (printBlank || parentOriginalIndex === null) return;
		handleSingleDieClick(subtrait, size, traitSet, s, parentOriginalIndex);
	}

	if (part === 'track-label') {
		return (
			<>
				{inPartsGrid && !isPartsInline(traitSet) && <div className="attached-stress-divider" />}
				{(submode === 'play' || submode === 'edit') && !printBlank && !item.isPlaceholder ? (
					trackOpen ? (
						<input
							ref={trackLabelHostRef}
							type="text"
							className="track-label-inline-input"
							value={trackLabelDraft}
							placeholder={getTraitSetLabel(traitSet, 'track')}
							aria-label={`Track label for ${item.trait.name || 'trait'}`}
							onClick={(e) => e.stopPropagation()}
							onChange={(e) => {
								const next = e.target.value;
								setTrackLabelDraft(next);
								setTraitTrackLabel(s, item.originalIndex, next);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Escape') {
									e.preventDefault();
									finalizeTraitTrackLabel(s, item.originalIndex);
									return;
								}
								onInlineEnter(e);
							}}
							onBlur={() => finalizeTraitTrackLabel(s, item.originalIndex)}
						/>
					) : (
						<button
							type="button"
							className="attached-stress-label attached-stress-label-btn"
							aria-label={`Edit track label for ${item.trait.name || 'trait'}`}
							title="Edit track label"
							onClick={(e) => {
								e.stopPropagation();
								startInlineTrackLabel(item.originalIndex);
							}}
						>
							{getTraitTrackLabel(traitSet, item.trait)}
						</button>
					)
				) : (
					<span className="attached-stress-label">{getTraitTrackLabel(traitSet, item.trait)}</span>
				)}
			</>
		);
	}

	if (part === 'track') {
		const trackVal = getTrackValue(item.trait, traitSet);
		const trackLabel = getTraitTrackLabel(traitSet, item.trait);
		const trackOut = isTrackOut(item.trait, traitSet);
		return (
			<div className="attached-stress-track">
				{getTrackScale(traitSet).map((size) => {
					const active = !printBlank && trackVal === size;
					return (
						<span
							key={size}
							className={cn('attached-stress-die', active && 'active')}
							role={partInteractive ? 'button' : undefined}
							tabIndex={partInteractive ? 0 : undefined}
							aria-label={
								partInteractive
									? inPartsGrid
										? `Stage d${size}${trackLabel ? ` ${trackLabel}` : ''} from ${item.trait.name || 'trait'}`
										: `Stage d${size} from ${trackLabel || 'track'}`
									: undefined
							}
							aria-pressed={partInteractive ? (trackVal === size ? 'true' : 'false') : undefined}
							onClick={(e) => {
								e.stopPropagation();
								activateTrack(item, size);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									activateTrack(item, size);
								}
							}}
							dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
						/>
					);
				})}
				{shouldShowTrackOut(traitSet) && (
					<span
						className={cn('out-badge', !printBlank && trackOut && 'active')}
						role={partInteractive ? 'button' : undefined}
						tabIndex={partInteractive ? 0 : undefined}
						aria-label={
							partInteractive
								? inPartsGrid
									? `Out for ${item.trait.name || 'trait'}`
									: `Out for ${trackLabel || 'track'}`
								: undefined
						}
						aria-pressed={partInteractive ? (trackOut ? 'true' : 'false') : undefined}
						onClick={(e) => {
							e.stopPropagation();
							activateTrackOut(item);
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								activateTrackOut(item);
							}
						}}
						title="Out"
					>
						{getTraitSetLabel(traitSet, 'out')}
					</span>
				)}
				{submode === 'play' && !printBlank && !item.isPlaceholder && trackVal > 0 && (
					<button
						type="button"
						className="btn-stage-stress"
						onClick={(e) => {
							e.stopPropagation();
							stageTrackDie(item.trait, trackVal, trackLabel, traitSet);
						}}
						title="Stage track die into pool"
						aria-label="Stage track die into pool"
					>
						+<Dices className="size-[1em]" aria-hidden="true" />
					</button>
				)}
			</div>
		);
	}

	if (
		part === 'description' &&
		(inPartsGrid ||
			(!getPipChild(item.trait) &&
				(Boolean(item.trait.description) ||
					hasTraitSetDescription(traitSet) ||
					(submode === 'edit' && isTraitDescInlineOpen(item.trait, item.originalIndex)))))
	) {
		const isDescZoneActive = isCanvasTraitActive(s, item.originalIndex, 'description');
		const isInlineDesc =
			submode === 'edit' &&
			!printBlank &&
			!item.isPlaceholder &&
			(isTraitDescInlineOpen(item.trait, item.originalIndex) ||
				isDescZoneActive ||
				(inPartsGrid
					? isCanvasTraitActive(s, item.originalIndex)
					: isCanvasTraitActive(s, item.originalIndex) && Boolean(item.trait.description)));
		const ContentTag = inPartsGrid ? 'span' : 'div';
		return (
			<div
				className="trait-description"
				onClick={(e) => {
					if (submode !== 'edit' || printBlank || item.isPlaceholder) return;
					if ((e.target as HTMLElement | null)?.closest('a')) return;
					e.stopPropagation();
					openCanvasTrait(s, item.originalIndex, 'description');
				}}
			>
				{inPartsGrid && getView(traitSet)?.pipSeparator && item.trait.description && (
					<span className="trait-pip-separator">{getView(traitSet)?.pipSeparator}</span>
				)}
				{isInlineDesc ? (
					<input
						type="text"
						className="trait-desc-inline-input"
						value={item.trait.description || ''}
						placeholder="Description..."
						aria-label="Trait description"
						onClick={(e) => e.stopPropagation()}
						onFocus={() => openCanvasTrait(s, item.originalIndex, 'description')}
						onChange={onTraitDescInlineInput}
						onKeyDown={(e) => {
							if (e.key === 'Escape') {
								e.stopPropagation();
								closeCanvasTrait();
								return;
							}
							if (e.key === 'Enter') {
								if (e.nativeEvent.isComposing || e.keyCode === 229) return;
								onInlineEnter(e);
							}
						}}
					/>
				) : !printBlank && !item.isPlaceholder && item.trait.description ? (
					<ContentTag
						dangerouslySetInnerHTML={{
							__html: getView(traitSet)?.notesMarkdown
								? renderNotesText(item.trait.description)
								: renderText(item.trait.description),
						}}
					/>
				) : submode === 'edit' ? (
					<ContentTag className="desc-hint">Description...</ContentTag>
				) : printBlank || item.isPlaceholder ? (
					<div className="desc-blank-area">
						<div className="desc-blank-line" />
					</div>
				) : (
					<div className="desc-blank-line" />
				)}
				{submode === 'edit' && !printBlank && !item.isPlaceholder && isDescZoneActive && (
					<InlineStyleBar
						character={character}
						role="description"
						subjectLabel={`${item.trait.name || 'Trait'} description`}
						showMore={false}
						onChange={(nextChar) => updateCharacter(nextChar)}
						onClose={() => closeCanvasTrait()}
						onOpenFonts={() => {
							closeCanvasTrait();
							selectElement(['fonts']);
						}}
						onInsertMarkdown={insertDescMarkdown}
					/>
				)}
			</div>
		);
	}

	const badge = getView(item.trait)?.badge;
	if (part === 'badge' && badge) {
		return (
			<span className={cn('badge', `badge--${badge.shape || 'vertical-bar'}`, `badge--${badge.color || 'black'}`)}>
				{badge.icon && <i className={cn('fa', badge.icon)} aria-hidden="true" />}
				<span className="badge-label">{badge.text}</span>
			</span>
		);
	}

	const blocks = characterCurioFunctions.blockChildren(item.trait, traitSet);
	if (part === 'block' && blocks.length > 0) {
		const prefixText = getView(item.trait)?.prefix?.text;
		return (
			<ul className="trait-sfx">
				{blocks.map((sfx, sfIdx) => (
					<li key={(sfx && sfx._lid) || `sfx${sfIdx}`}>
						{prefixText && <span className="block-prefix">{prefixText} </span>}
						{submode === 'edit' && !printBlank && !item.isPlaceholder && isCanvasTraitActive(s, item.originalIndex) ? (
							<>
								<input
									type="text"
									className="sfx-name-inline-input"
									value={sfx.name || ''}
									placeholder="SFX"
									aria-label="SFX name"
									onClick={(e) => e.stopPropagation()}
									onChange={(e) => onSfxFieldInlineInput(sfx, sfIdx, 'name', e)}
									onKeyDown={onInlineEnter}
								/>
								<input
									type="text"
									className="sfx-desc-inline-input"
									value={sfx.description || ''}
									placeholder="Effect..."
									aria-label="SFX detail"
									onClick={(e) => e.stopPropagation()}
									onChange={(e) => onSfxFieldInlineInput(sfx, sfIdx, 'description', e)}
									onKeyDown={onInlineEnter}
								/>
							</>
						) : (
							<>
								{sfx.name && <span className="trait-sfx-name">{sfx.name}</span>}
								{sfx.name && sfx.description && <span>: </span>}
								{sfx.description ? (
									<span
										className="trait-sfx-description"
										dangerouslySetInnerHTML={{ __html: renderText(sfx.description) }}
									/>
								) : submode === 'print' ? (
									<span className="sfx-blank-line" />
								) : submode === 'edit' ? (
									<span className="sfx-placeholder-hint">Detail...</span>
								) : null}
							</>
						)}
					</li>
				))}
			</ul>
		);
	}

	if (
		part === 'subtraits' &&
		(visibleSubtraits(traitSet, item.trait).length > 0 || (printBlank && hasSubtraitsFeature))
	) {
		const subs = subtraitsForDisplay(traitSet, item.trait);
		return (
			<ul className="subtraits">
				{subs.map((subtrait, u) => (
					<li
						key={subtrait._lid || `u${u}`}
						className="subtrait"
						onClick={(e) => {
							e.stopPropagation();
							activateSubtrait(subtrait, firstDie(subtrait), item.originalIndex);
						}}
					>
						{submode === 'edit' && !printBlank && !item.isPlaceholder && isCanvasTraitActive(s, item.originalIndex) ? (
							<input
								type="text"
								className="subtrait-name-inline-input"
								value={subtrait.name || ''}
								placeholder={`${resolveSubtraitNoun(subtrait, traitSet) || 'Subtrait'} name`}
								aria-label={`${resolveSubtraitNoun(subtrait, traitSet) || 'Subtrait'} name`}
								onClick={(e) => e.stopPropagation()}
								onChange={(e) => onSubtraitNameInlineInput(subtrait, u, e)}
								onKeyDown={onInlineEnter}
							/>
						) : subtrait.name ? (
							<span className="subtrait-name">{subtrait.name}</span>
						) : (
							<span className="subtrait-name">
								<span className="trait-blank-line subtrait-blank-line" />
							</span>
						)}
						<div className="subtrait-value">
							{getSubtraitRatings(traitSet).map((size) => {
								const active = !printBlank && isDieActive(subtrait, size);
								return (
									<span
										key={size}
										className={cn(active && 'active')}
										role={partInteractive ? 'button' : undefined}
										tabIndex={partInteractive ? 0 : undefined}
										aria-label={partInteractive ? `Stage d${size} from ${subtrait.name || 'subtrait'}` : undefined}
										aria-pressed={partInteractive ? (isDieActive(subtrait, size) ? 'true' : 'false') : undefined}
										onClick={(e) => {
											if (!partInteractive) return;
											e.stopPropagation();
											activateSubtrait(subtrait, size, item.originalIndex);
										}}
										onKeyDown={(e) => {
											if (!partInteractive) return;
											if (e.key === 'Enter' || e.key === ' ') {
												e.preventDefault();
												activateSubtrait(subtrait, size, item.originalIndex);
											}
										}}
										dangerouslySetInnerHTML={{ __html: renderDieValueForPrint(size, active) }}
									/>
								);
							})}
						</div>
					</li>
				))}
			</ul>
		);
	}

	return null;
}

export default TraitRowPart;

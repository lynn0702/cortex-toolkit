import { Lightbulb, Settings } from 'lucide-react';
import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getView, resolveSubtraitNoun, type Trait } from '@engine/model.ts';
import { useCuriosityGraph } from '@/hooks/useCuriosityGraph.tsx';
import { isPlayMutableSet, useTraitSet, type RenderedTraitItem } from '@/hooks/useTraitSet.tsx';
import { cn } from '@/lib/utils';

export interface TraitRowTitleProps {
	item: RenderedTraitItem;
	inPartsGrid?: boolean;
	mode?: 'auto' | 'asset' | 'pip-box' | 'pip-checkbox';
}

function displayTraitName(name: string | null | undefined): string {
	return typeof name === 'string' ? name.replace(/~\d+$/, '') : '';
}

export function TraitRowTitle({ item, inPartsGrid = false, mode = 'auto' }: TraitRowTitleProps) {
	const {
		traitSet,
		s,
		submode,
		printBlank,
		character,
		selectElement,
		openTraitAt,
		updateCharacter,
		getRatingPlacement,
		renderText,
		isFixedSystemTrait,
		getPipChild,
		isChildPipFilled,
		togglePip,
		canEditChildOnSheet,
		setPipChildName,
		hasChildPartCell,
		isCanvasTraitActive,
		closeCanvasTrait,
	} = useTraitSet();

	const graph = useCuriosityGraph(character, updateCharacter);

	function resolveTraitRefTitle(tr: Trait | null | undefined): string {
		return graph.resolveCuriosity(tr?.ref)?.name || tr?.name || 'Curiosity';
	}

	function onTraitNameInlineInput(event: ChangeEvent<HTMLInputElement>) {
		if (!character || item.isPlaceholder) return;
		const tIdx = item.originalIndex ?? traitSet?.traits?.indexOf(item.trait) ?? -1;
		if (tIdx === -1) return;
		const nextChar = structuredClone(character);
		const nextTrait = nextChar.traitSets?.[s]?.traits?.[tIdx];
		if (!nextTrait) return;
		nextTrait.name = event.target.value;
		updateCharacter(nextChar);
	}

	function onTraitNameInlineEnter(event: ReactKeyboardEvent<HTMLInputElement>) {
		if (event.key !== 'Enter') return;
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		event.currentTarget.blur();
		closeCanvasTrait();
	}

	function pipPlaceholder(trait: Trait): string {
		const child = getPipChild(trait);
		const noun = child ? resolveSubtraitNoun(child, traitSet) : 'Detail';
		return `${noun || 'Detail'}...`;
	}

	function assetDescription(trait: Trait): string {
		const text = getPipChild(trait)?.name || trait.description || '';
		if (!text) return '';
		const title = displayTraitName(trait.name).trim().toLowerCase();
		if (title && text.trim().toLowerCase() === title) return '';
		return text;
	}

	function titleAriaLabel(it: RenderedTraitItem, assetFallback = false): string {
		if (!it.isPlaceholder && it.trait.name) {
			return displayTraitName(it.trait.name) + (submode === 'play' ? ' options' : ' edit');
		}
		return assetFallback ? 'Edit asset' : (traitSet?.noun || 'Name') + ' edit';
	}

	const pipChild = getPipChild(item.trait);
	const interactive = submode !== 'print' && !printBlank;
	const canFillPlaceholder = !printBlank && (submode === 'edit' || (submode === 'play' && isPlayMutableSet(traitSet)));
	const titleInteractive = interactive && (!item.isPlaceholder || canFillPlaceholder);
	const pipInteractive = interactive && !item.isPlaceholder;

	if (mode === 'pip-checkbox' && pipChild) {
		const filled = isChildPipFilled(item.trait);
		return (
			<span
				className={cn('pip', !printBlank && filled && 'questioned')}
				role={pipInteractive ? 'checkbox' : undefined}
				tabIndex={pipInteractive ? 0 : undefined}
				aria-checked={pipInteractive ? (filled ? 'true' : 'false') : undefined}
				aria-label={
					pipInteractive
						? `Toggle ${resolveSubtraitNoun(pipChild, traitSet).toLowerCase()} for ${item.trait.name || 'trait'}`
						: undefined
				}
				onKeyDown={(e) => {
					if (!pipInteractive) return;
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						togglePip(s, item.originalIndex, item.trait);
					}
				}}
				onClick={(e) => {
					if (!pipInteractive) return;
					e.stopPropagation();
					togglePip(s, item.originalIndex, item.trait);
				}}
				title={
					pipInteractive && submode === 'play' ? (filled ? 'Questioned (click to reset)' : 'Click to question') : ''
				}
			/>
		);
	}

	if (mode === 'pip-box') {
		const sep = getView(traitSet)?.pipSeparator;
		const childName = pipChild?.name ?? '';
		return (
			<>
				{sep && <span className="trait-pip-separator">{sep}</span>}
				<span
					className="trait-pip-box"
					onClick={(e) => {
						e.stopPropagation();
						openTraitAt(s, item);
					}}
				>
					{!printBlank && !item.isPlaceholder && canEditChildOnSheet(item.trait, traitSet) ? (
						<input
							type="text"
							className="trait-pip-input"
							value={childName || item.trait?.description || ''}
							onChange={(e) => setPipChildName(item.trait, e.target.value)}
							onClick={(e) => {
								e.stopPropagation();
								openTraitAt(s, item);
							}}
							placeholder={pipPlaceholder(item.trait)}
						/>
					) : !printBlank && !item.isPlaceholder && childName ? (
						<span className="trait-pip-text" dangerouslySetInnerHTML={{ __html: renderText(childName) }} />
					) : printBlank || item.isPlaceholder ? (
						<span className="trait-pip-blank" />
					) : submode === 'edit' ? (
						<span className="trait-pip-hint">{pipPlaceholder(item.trait)}</span>
					) : (
						<span className="trait-pip-blank" />
					)}
				</span>
			</>
		);
	}

	if (mode === 'asset' || (mode === 'auto' && getRatingPlacement(traitSet) === 'above')) {
		const desc = assetDescription(item.trait);
		const assetBody = (
			<>
				{!printBlank && !item.isPlaceholder && item.trait.name && (
					<div className="trait-asset-name">{displayTraitName(item.trait.name)}</div>
				)}
				{!printBlank && !item.isPlaceholder && desc ? (
					<div className="trait-asset-desc" dangerouslySetInnerHTML={{ __html: renderText(desc) }} />
				) : !printBlank && item.isPlaceholder && canFillPlaceholder ? (
					<div className="trait-asset-hint">{traitSet.noun || 'Asset'}...</div>
				) : printBlank || item.isPlaceholder ? (
					<div className="trait-asset-empty" />
				) : submode === 'edit' ? (
					<div className="trait-asset-hint">Click to edit asset...</div>
				) : (
					<div className="trait-asset-empty" />
				)}
			</>
		);
		if (!titleInteractive) {
			return <div className="trait-title-btn trait-asset-box">{assetBody}</div>;
		}
		return (
			<button
				type="button"
				className="trait-title-btn trait-asset-box"
				aria-label={titleAriaLabel(item, true)}
				onClick={(e) => {
					e.stopPropagation();
					openTraitAt(s, item);
				}}
			>
				{assetBody}
			</button>
		);
	}

	const renderTitleNameSpan = () => {
		if ((!printBlank || isFixedSystemTrait(traitSet, item.trait)) && !item.isPlaceholder && item.trait.name) {
			return <span className="trait-name">{displayTraitName(item.trait.name)}</span>;
		}
		if (printBlank || item.isPlaceholder || !item.trait.name) {
			if (!pipChild && item.trait.name && getView(item.trait)?.prompt && !item.isPlaceholder) {
				return (
					<span className="trait-name trait-name-blank">
						{displayTraitName(item.trait.name)} <span className="trait-blank-line" />
					</span>
				);
			}
			if (isFixedSystemTrait(traitSet, item.trait) && !item.isPlaceholder) {
				return <span className="trait-name trait-name-blank">{displayTraitName(item.trait.name)}</span>;
			}
			if ((submode === 'edit' || isPlayMutableSet(traitSet)) && !printBlank) {
				return (
					<span className="trait-name trait-name-blank">
						<span className="trait-name-hint">{traitSet.noun || 'Name'}...</span>
					</span>
				);
			}
			return (
				<span className="trait-name trait-name-blank">
					<span className="trait-blank-line" />
				</span>
			);
		}
		return <span className="trait-name">{displayTraitName(item.trait.name)}</span>;
	};

	if (pipChild) {
		const filled = isChildPipFilled(item.trait);
		const sep = getView(traitSet)?.pipSeparator;
		const childName = pipChild.name ?? '';
		return (
			<>
				{titleInteractive ? (
					<button
						type="button"
						className="trait-title-btn"
						aria-label={titleAriaLabel(item)}
						onClick={(e) => {
							e.stopPropagation();
							openTraitAt(s, item);
						}}
					>
						{renderTitleNameSpan()}
					</button>
				) : (
					<span className="trait-title-btn">{renderTitleNameSpan()}</span>
				)}
				{(!inPartsGrid || !hasChildPartCell(traitSet, 'pip', 'rating')) && (
					<span
						className={cn('pip', !printBlank && filled && 'questioned')}
						role={pipInteractive ? 'checkbox' : undefined}
						tabIndex={pipInteractive ? 0 : undefined}
						aria-checked={pipInteractive ? (filled ? 'true' : 'false') : undefined}
						aria-label={
							pipInteractive
								? `Toggle ${resolveSubtraitNoun(pipChild, traitSet).toLowerCase()} for ${item.trait.name || 'trait'}`
								: undefined
						}
						onKeyDown={(e) => {
							if (!pipInteractive) return;
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								togglePip(s, item.originalIndex, item.trait);
							}
						}}
						onClick={(e) => {
							if (!pipInteractive) return;
							e.stopPropagation();
							togglePip(s, item.originalIndex, item.trait);
						}}
						title={
							pipInteractive && submode === 'play' ? (filled ? 'Questioned (click to reset)' : 'Click to question') : ''
						}
					/>
				)}
				{sep && (!inPartsGrid || !hasChildPartCell(traitSet, 'pip', 'label')) && (
					<span className="trait-pip-separator">{sep}</span>
				)}
				{(!inPartsGrid || !hasChildPartCell(traitSet, 'pip', 'label')) && (
					<span
						className="trait-pip-box"
						onClick={(e) => {
							e.stopPropagation();
							openTraitAt(s, item);
						}}
					>
						{!printBlank && !item.isPlaceholder && canEditChildOnSheet(item.trait, traitSet) ? (
							<input
								type="text"
								className="trait-pip-input"
								value={childName || item.trait?.description || ''}
								onChange={(e) => setPipChildName(item.trait, e.target.value)}
								onClick={(e) => {
									e.stopPropagation();
									openTraitAt(s, item);
								}}
								placeholder={pipPlaceholder(item.trait)}
							/>
						) : !printBlank && !item.isPlaceholder && childName ? (
							<span className="trait-pip-text" dangerouslySetInnerHTML={{ __html: renderText(childName) }} />
						) : printBlank || item.isPlaceholder ? (
							<span className="trait-pip-blank" />
						) : submode === 'edit' ? (
							<span className="trait-pip-hint">{pipPlaceholder(item.trait)}</span>
						) : (
							<span className="trait-pip-blank" />
						)}
					</span>
				)}
			</>
		);
	}

	const isInlineActive =
		(submode === 'edit' || isPlayMutableSet(traitSet)) &&
		!printBlank &&
		!item.isPlaceholder &&
		isCanvasTraitActive(s, item.originalIndex, 'name');

	return (
		<>
			{isInlineActive ? (
				<div className="trait-name-inline-wrap" onClick={(e) => e.stopPropagation()}>
					<input
						type="text"
						className="trait-name-inline-input"
						value={item.trait.name ?? ''}
						placeholder={`${traitSet.noun || 'Trait'} name`}
						aria-label={`${traitSet.noun || 'Trait'} name`}
						onClick={(e) => e.stopPropagation()}
						onChange={onTraitNameInlineInput}
						onKeyDown={(e) => {
							if (e.key === 'Escape') {
								e.stopPropagation();
								e.preventDefault();
								closeCanvasTrait();
								return;
							}
							onTraitNameInlineEnter(e);
						}}
						onBlur={() => {
							if (submode === 'play') closeCanvasTrait();
						}}
					/>
					{submode === 'play' && (
						<button
							type="button"
							className="btn-inline-rating-icon"
							title="Trait options"
							aria-label="Trait options"
							onMouseDown={(e) => e.preventDefault()}
							onClick={(e) => {
								e.stopPropagation();
								closeCanvasTrait();
								selectElement(['trait', s, item.originalIndex]);
							}}
						>
							<Settings className="size-[1em]" aria-hidden="true" />
						</button>
					)}
				</div>
			) : titleInteractive ? (
				<button
					type="button"
					className="trait-title-btn"
					aria-label={titleAriaLabel(item)}
					onClick={(e) => {
						e.stopPropagation();
						openTraitAt(s, item);
					}}
				>
					{renderTitleNameSpan()}
				</button>
			) : (
				<span className="trait-title-btn">{renderTitleNameSpan()}</span>
			)}
			{!printBlank && !item.isPlaceholder && item.trait.ref && submode !== 'print' && (
				<button
					type="button"
					className="trait-explore-btn"
					title={`Explore ${resolveTraitRefTitle(item.trait)}`}
					aria-label={`Explore ${resolveTraitRefTitle(item.trait)}`}
					onClick={(e) => {
						e.stopPropagation();
						if (item.trait.ref) graph.exploreCuriosity(item.trait.ref);
					}}
				>
					<Lightbulb className="size-[1em]" aria-hidden="true" />
				</button>
			)}
		</>
	);
}

export default TraitRowTitle;

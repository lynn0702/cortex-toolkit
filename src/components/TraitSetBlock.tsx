import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type ChangeEvent,
	type ComponentType,
	type CSSProperties,
	type DragEvent as ReactDragEvent,
	type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
	ensureView,
	getView,
	isNameSet,
	isRingBadgeTrait,
	resolveSetPillar,
	type Character,
	type FrameConfig,
	type TraitSet,
} from '@engine/model.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { ArrowLeft, ArrowRight, Image, Plus, Settings, Trash2, X } from 'lucide-react';
import {
	CANVAS_WIDTH_PRESETS,
	canNudgeTraitSetColumn,
	getTraitSetWidthPresetId,
	nudgeTraitSetColumn,
	setTraitSetWidthPreset,
} from '@engine/sheet-grid.ts';
import type { EditingPath } from '@/hooks/useHistory.ts';
import { usePillarContext } from '@/hooks/useSheetContexts.ts';
import { TraitSetProvider, useTraitSetState, type StagedDiePayload, type TraitSetProps } from '@/hooks/useTraitSet.tsx';
import { TraitSetImage } from './TraitSetImage.tsx';
import { TraitSetPips } from './TraitSetPips.tsx';
import { TraitSetSubtraitColumns } from './TraitSetSubtraitColumns.tsx';
import { TraitSetDieRows } from './TraitSetDieRows.tsx';
import { TraitSetDiceCount } from './TraitSetDiceCount.tsx';
import { TraitSetList } from './TraitSetList.tsx';
import { TraitSetFrame } from './TraitSetFrame.tsx';
import { InlineStyleBar } from './InlineStyleBar.tsx';
import { TraitSetName } from './TraitSetName.tsx';
import { TraitSetCuriosity } from './TraitSetCuriosity.tsx';
import { PortraitRing } from './PortraitRing.tsx';
import { cn } from '@/lib/utils';

export interface TraitSetBlockProps {
	character: Character;
	traitSetID?: number;
	submode?: string | null;
	editing?: EditingPath | null;
	viewY?: number | null;
	printBlank?: boolean;
	isPillarPlay?: boolean;
	style?: CSSProperties;
	className?: string;
	onSelectElement?: (selector: EditingPath) => void;
	onUpdateCharacter?: (character: Character) => void;
	onRemoveTrait?: (traitSetID: number, traitID: number) => void;
	onRemoveTraitSet?: (traitSetID: number) => void;
	onAddTrait?: (traitSetID: number) => void;
	onAddDieToRoller?: (die: StagedDiePayload | StagedDiePayload[]) => void;
}

const BODY_COMPONENTS: Record<string, ComponentType> = {
	name: TraitSetName,
	curiosity: TraitSetCuriosity,
	image: TraitSetImage,
	pips: TraitSetPips,
	'subtrait-columns': TraitSetSubtraitColumns,
	'die-rows': TraitSetDieRows,
	'dice-count': TraitSetDiceCount,
};

const NOOP = () => {};

export function TraitSetBlock({
	character,
	traitSetID,
	submode,
	editing,
	viewY,
	printBlank,
	isPillarPlay = false,
	style,
	className,
	onSelectElement = NOOP,
	onUpdateCharacter = NOOP,
	onRemoveTrait = NOOP,
	onRemoveTraitSet = NOOP,
	onAddTrait = NOOP,
	onAddDieToRoller = NOOP,
}: TraitSetBlockProps) {
	const traitSetProps: TraitSetProps = {
		character,
		traitSetID,
		submode,
		editing,
		viewY,
		printBlank,
		onSelectElement: (sel) => onSelectElement(sel as EditingPath),
		onUpdateCharacter,
		onRemoveTrait,
		onRemoveTraitSet,
		onAddTrait,
		onAddDieToRoller,
	};

	const ts = useTraitSetState(traitSetProps);

	const {
		traitSet,
		s,
		submode: curSubmode,
		viewY: curViewY,
		character: curChar,
		getTraitSetClasses,
		isSelected,
		renderText,
		selectElement,
		updateCharacter,
		addTrait,
		removeTrait,
		removeTraitSet,
		getRating,
		getTraitSetRatings,
		renderDieValue,
		getCounterLabel,
		hasTraitCounter,
		isHiddenIn,
		resolvedBorder,
		resolvedFrame,
		traitArrayMode,
		portraitFrameShape,
		showPortraitHub,
		frameStrokeClass,
		frameStrokeStyle,
		ratingDice,
		traitSetFrameStyle,
		effectiveImageUrl,
		effectiveAlignment,
		effectivePortraitStyle,
		isCanvasSetActive,
		openCanvasSet,
		closeCanvasSet,
		isPlayMutableSet,
		observeContainer,
	} = ts;

	const pillarCtx = usePillarContext();
	const rootElRef = useRef<HTMLElement | null>(null);
	const ringFileInputRef = useRef<HTMLInputElement | null>(null);
	const [isRingDragOver, setIsRingDragOver] = useState(false);

	const characterRef = useRef(curChar);
	characterRef.current = curChar;

	const pendingHeaderInputFocusRef = useRef(false);
	const setInlineActive = isCanvasSetActive(s);

	useEffect(() => {
		if (setInlineActive && pendingHeaderInputFocusRef.current) {
			pendingHeaderInputFocusRef.current = false;
			rootElRef.current?.querySelector<HTMLInputElement>('input.trait-set-name-inline-input')?.focus();
		}
	}, [setInlineActive]);

	const setRootRef = useCallback(
		(el: HTMLElement | null) => {
			rootElRef.current = el;
			observeContainer(el);
		},
		[observeContainer],
	);

	if (!traitSet || isHiddenIn(traitSet, curSubmode)) {
		return null;
	}

	const isName = isNameSet(traitSet);
	const rawSetPillar = (() => {
		const raw = getView(traitSet)?.pillar;
		return typeof raw === 'string' ? raw.trim() : '';
	})();

	function onSetPillarChange(event: ChangeEvent<HTMLSelectElement>) {
		if (!traitSet || !pillarCtx) return;
		pillarCtx.setSetPillar(traitSet, event.target.value);
	}

	const isHeaderInteractive =
		curSubmode === 'edit' || (curSubmode === 'play' && Boolean(traitSet && isPlayMutableSet(traitSet)));

	const headerTop = getView(traitSet)?.header === 'top';
	const headerMode = (() => {
		const h = getView(traitSet)?.header;
		return h === 'top' || h === 'bottom' || h === 'none' ? h : 'sidebar';
	})();
	const hasHeader = !isName && (Boolean(traitSet?.name) || setInlineActive) && getView(traitSet)?.header !== 'none';

	function onHeaderActivate() {
		if (curSubmode === 'edit') {
			if (headerMode === 'top') {
				pendingHeaderInputFocusRef.current = true;
				openCanvasSet(s);
				return;
			}
			selectElement(['traitSet', s]);
			return;
		}
		if (curSubmode === 'play' && traitSet && isPlayMutableSet(traitSet)) {
			pendingHeaderInputFocusRef.current = true;
			openCanvasSet(s);
		}
	}

	function onHeaderDiePlayActivate(dieSize: number) {
		if (curSubmode !== 'play') return;
		onAddDieToRoller({
			size: dieSize,
			qty: 1,
			source: traitSet?.name,
		});
	}

	function onSetNameInlineInput(event: ChangeEvent<HTMLInputElement>) {
		if (!curChar) return;
		const nextChar = structuredClone(curChar);
		const nextSet = nextChar.traitSets?.[s];
		if (!nextSet) return;
		nextSet.name = event.target.value;
		updateCharacter(nextChar);
	}

	function onSetNameInlineEnter(event: ReactKeyboardEvent<HTMLInputElement>) {
		if (event.key !== 'Enter') return;
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		if (curChar && traitSet && !String(traitSet.name || '').trim()) {
			const nextChar = structuredClone(curChar);
			if (nextChar.traitSets?.[s]) {
				nextChar.traitSets[s].name = 'New Set';
				updateCharacter(nextChar);
			}
		}
		closeCanvasSet();
	}

	function onSetNameInlineBlur() {
		if (curChar && traitSet && !String(traitSet.name || '').trim()) {
			const nextChar = structuredClone(curChar);
			if (nextChar.traitSets?.[s]) {
				nextChar.traitSets[s].name = 'New Set';
				updateCharacter(nextChar);
			}
		}
		if (curSubmode !== 'edit') {
			closeCanvasSet();
		}
	}

	const canRemoveSetInPlay = (() => {
		if (isName) return false;
		const v = getView(traitSet);
		return Boolean(v?.playMutable || v?.visibility === 'play-only');
	})();

	const hasTraitArray = traitArrayMode !== 'none';

	const bodyStyle = getView(traitSet)?.style?.body;
	const BodyComponent: ComponentType = (() => {
		if (isName) return TraitSetName;
		if (bodyStyle === 'curiosity' || (!bodyStyle && traitSet?.ref)) return TraitSetCuriosity;
		return (bodyStyle && BODY_COMPONENTS[bodyStyle]) || TraitSetList;
	})();

	const shouldRenderBodyComponent = (() => {
		if (isName) return true;
		const view = getView(traitSet);
		if (bodyStyle === 'image' || bodyStyle === 'pips' || bodyStyle === 'curiosity' || Boolean(traitSet?.ref)) {
			return true;
		}
		if (
			resolvedBorder.shape === 'line' &&
			!showPortraitHub &&
			!view?.imageConfig?.url &&
			(!traitSet?.traits || !traitSet.traits.length)
		) {
			return false;
		}
		if (hasTraitArray) {
			const all = traitSet?.traits || [];
			const hasExplicitRingTraits = all.some((t) => Boolean(getView(t)?.ring));
			if (!hasExplicitRingTraits) return false;
			return all.some((t) => !getView(t)?.ring && !isRingBadgeTrait(t) && getView(t)?.part !== 'block');
		}
		if (
			showPortraitHub &&
			(!traitSet?.traits || traitSet.traits.filter((t) => getView(t)?.part !== 'block').length === 0) &&
			curSubmode !== 'edit'
		) {
			return false;
		}
		return true;
	})();

	const showRingActions = (() => {
		if (!hasTraitArray || curSubmode !== 'edit') return false;
		if (!shouldRenderBodyComponent) return true;
		const v = getView(traitSet);
		if (v?.ringNoun) return true;
		return Boolean(traitSet?.traits?.some((t) => Boolean(getView(t)?.ring)));
	})();

	const setSfxEntries = (() => {
		const subs = traitSet?.traits;
		if (!Array.isArray(subs)) return [];
		return subs.filter((c) => Boolean(c && typeof c === 'object' && getView(c)?.part === 'block'));
	})();

	const setNotesLines = (() => {
		if (curSubmode !== 'print' || isName) return [];
		const raw = getView(traitSet)?.notes;
		if (typeof raw !== 'string') return [];
		return raw
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean);
	})();

	const isSetTrulyEmpty = (() => {
		if (!traitSet || isName) return false;
		if (Array.isArray(traitSet.traits) && traitSet.traits.length > 0) return false;
		const r = getRating(traitSet);
		if (
			r &&
			(ratingDice(r).length > 0 ||
				(r.type === 'Pip' && Array.isArray(r.value) && r.value.length > 0) ||
				r.type === 'Counter')
		) {
			return false;
		}
		if (effectiveImageUrl) return false;
		if (traitSet.ref) return false;
		if (setSfxEntries.length > 0) return false;
		if (typeof traitSet.description === 'string' && traitSet.description.trim().length > 0) return false;
		return true;
	})();

	function applyRingImageFile(file: File) {
		if (!file || !characterRef.current) return;
		characterCurioFunctions.processImageFile(file, 1280, 0.85).then(
			(dataURL: string) => {
				const cur = characterRef.current;
				if (!cur) return;
				const nextChar = structuredClone(cur);
				const nextSet = nextChar.traitSets?.[s];
				if (!nextSet) return;
				const v = ensureView(nextSet);
				const f: Partial<FrameConfig> = typeof v.frame === 'object' && v.frame !== null ? (v.frame as FrameConfig) : {};
				v.frame = {
					...f,
					shape: f.shape || 'circle',
					image: {
						...(f.image || {}),
						url: dataURL,
					},
				};
				updateCharacter(nextChar);
				selectElement(['traitSet', s]);
			},
			() => {},
		);
	}

	function onRingDropzoneClick() {
		selectElement(['traitSet', s]);
		ringFileInputRef.current?.click();
	}

	function onRingFileChange(event: ChangeEvent<HTMLInputElement>) {
		const input = event.target;
		const file = input.files?.[0];
		if (file) applyRingImageFile(file);
		input.value = '';
	}

	function onRingDrop(event: ReactDragEvent<HTMLButtonElement>) {
		event.preventDefault();
		setIsRingDragOver(false);
		const file = event.dataTransfer?.files?.[0];
		if (file && file.type.startsWith('image/')) {
			applyRingImageFile(file);
		}
	}

	const setRating = getRating(traitSet);
	const setDiceList = ratingDice(setRating);
	const setDieVal = setDiceList[0] || getTraitSetRatings(traitSet)[0] || 8;
	const hasCounterHeader =
		headerTop && Boolean(traitSet.traits?.some((t) => hasTraitCounter(t))) && getCounterLabel(traitSet).length > 0;

	const renderHeaderActions = () => (
		<div className="trait-set-header-actions" onClick={(e) => e.stopPropagation()}>
			{curSubmode === 'edit' && pillarCtx?.sheetUsesPillars && (
				<select
					className="set-header-pillar-chip"
					aria-label={`Pillar for ${traitSet.name || 'trait set'}`}
					value={rawSetPillar}
					onClick={(e) => e.stopPropagation()}
					onKeyDown={(e) => e.stopPropagation()}
					onChange={(e) => {
						e.stopPropagation();
						onSetPillarChange(e);
					}}
				>
					{pillarCtx.pillarOptions.map((opt) => (
						<option key={`set-pil-${opt.key}`} value={opt.key}>
							{opt.key ? opt.label : `Auto (${resolveSetPillar(traitSet)})`}
						</option>
					))}
				</select>
			)}
			{isSetTrulyEmpty && (curSubmode === 'edit' || setInlineActive) && (
				<button
					type="button"
					className="sheet-header-settings-btn set-header-action-btn is-danger"
					title="Delete set"
					aria-label="Delete set"
					onMouseDown={(e) => e.preventDefault()}
					onClick={(e) => {
						e.stopPropagation();
						closeCanvasSet();
						removeTraitSet(s);
					}}
				>
					<Trash2 className="size-[1em]" aria-hidden="true" />
				</button>
			)}
			{curSubmode === 'edit' && (
				<button
					type="button"
					className="sheet-header-settings-btn set-header-action-btn set-header-settings-btn"
					title="Set options"
					aria-label={`Configure ${traitSet.name || 'trait set'}`}
					onMouseDown={(e) => e.preventDefault()}
					onClick={(e) => {
						e.stopPropagation();
						closeCanvasSet();
						selectElement(['traitSet', s]);
					}}
				>
					<Settings className="size-[1em]" aria-hidden="true" />
				</button>
			)}
		</div>
	);

	const renderHeaderInner = (isBottom = false) => {
		const interactive = isBottom ? curSubmode === 'edit' : isHeaderInteractive;
		const activate = () => {
			if (isBottom) {
				if (curSubmode === 'edit') selectElement(['traitSet', s]);
			} else if (isHeaderInteractive) {
				onHeaderActivate();
			}
		};
		return (
			<div
				className={cn('trait-set-header-inner', isSelected(['traitSet', s]) && 'selected')}
				role={interactive ? 'button' : undefined}
				tabIndex={interactive ? 0 : undefined}
				aria-label={
					curSubmode === 'edit'
						? `Edit ${traitSet.name || 'trait set'}`
						: interactive
							? `Rename ${traitSet.name || 'set'}`
							: undefined
				}
				onKeyDown={(e) => {
					if (interactive && (e.key === 'Enter' || e.key === ' ')) {
						e.preventDefault();
						activate();
					}
				}}
				onClick={(e) => {
					e.stopPropagation();
					if (interactive) activate();
				}}
			>
				<div className="trait-set-header-name">{traitSet.name}</div>
				{traitSet.rating && setRating?.type === 'Die' && setDiceList.length > 0 ? (
					<span
						className="trait-set-header-rating diecon-wrapper"
						dangerouslySetInnerHTML={{ __html: renderDieValue(setDieVal, true) }}
						role={curSubmode === 'play' ? 'button' : undefined}
						tabIndex={curSubmode === 'play' ? 0 : undefined}
						aria-label={curSubmode === 'play' ? `Stage d${setDieVal} ${traitSet.name}` : undefined}
						onClick={(e) => {
							if (curSubmode === 'play') {
								e.stopPropagation();
								onHeaderDiePlayActivate(setDieVal);
							}
						}}
						onKeyDown={(e) => {
							if (curSubmode === 'play' && (e.key === 'Enter' || e.key === ' ')) {
								e.preventDefault();
								e.stopPropagation();
								onHeaderDiePlayActivate(setDieVal);
							}
						}}
					/>
				) : traitSet.rating && setRating?.type === 'Dice' && setDiceList.length > 0 && traitArrayMode === 'none' ? (
					<span className="trait-set-header-dice">
						{setDiceList.map((dieSize, dIdx) => (
							<span
								key={`${isBottom ? 'btm-' : ''}hdr-d-${dIdx}`}
								className="trait-set-header-rating diecon-wrapper"
								dangerouslySetInnerHTML={{ __html: renderDieValue(dieSize, true) }}
								role={curSubmode === 'play' ? 'button' : undefined}
								tabIndex={curSubmode === 'play' ? 0 : undefined}
								aria-label={curSubmode === 'play' ? `Stage d${dieSize} ${traitSet.name}` : undefined}
								onClick={(e) => {
									if (curSubmode === 'play') {
										e.stopPropagation();
										onHeaderDiePlayActivate(dieSize);
									}
								}}
								onKeyDown={(e) => {
									if (curSubmode === 'play' && (e.key === 'Enter' || e.key === ' ')) {
										e.preventDefault();
										e.stopPropagation();
										onHeaderDiePlayActivate(dieSize);
									}
								}}
							/>
						))}
					</span>
				) : null}
				{hasCounterHeader && <div className="trait-set-header-counter">{getCounterLabel(traitSet)}</div>}
			</div>
		);
	};

	const mergedSectionStyle: CSSProperties | undefined =
		traitSetFrameStyle || style ? { ...traitSetFrameStyle, ...style } : undefined;
	const showCanvasScaffold = curSubmode === 'edit' && !isName && !isPillarPlay;
	const activeWidthPreset = showCanvasScaffold ? getTraitSetWidthPresetId(traitSet) : '100';
	const canNudgeLeft = showCanvasScaffold && activeWidthPreset !== '100' && canNudgeTraitSetColumn(curChar, s, -1);
	const canNudgeRight = showCanvasScaffold && activeWidthPreset !== '100' && canNudgeTraitSetColumn(curChar, s, 1);
	const isSetSelected = isSelected(['traitSet', s]);

	return (
		<TraitSetProvider value={ts}>
			<section
				ref={setRootRef}
				className={cn(getTraitSetClasses(traitSet), isSetSelected && 'is-set-selected', className)}
				style={mergedSectionStyle}
				data-set-index={s}
				data-set-name={traitSet.name || undefined}
				aria-label={traitSet.name || 'Trait Set'}
			>
				{!isName && resolvedBorder.shape === 'block' && resolvedBorder.explicit && (
					<TraitSetFrame mode="border" traitSet={traitSet} headerMode={headerMode} hasHeader={hasHeader} />
				)}

				{curSubmode === 'play' && canRemoveSetInPlay && (
					<button
						type="button"
						className="trait-set-play-remove-btn"
						title="Remove set"
						aria-label="Remove set"
						onClick={(e) => {
							e.stopPropagation();
							removeTraitSet(s);
						}}
					>
						<X className="size-[1em]" aria-hidden="true" />
					</button>
				)}

				{hasHeader && headerMode !== 'bottom' && (
					<div className="trait-set-header">
						{setInlineActive && headerMode === 'top' ? (
							<div className="trait-set-header-inline-edit" onClick={(e) => e.stopPropagation()}>
								<input
									type="text"
									className="trait-set-name-inline-input"
									value={traitSet.name ?? ''}
									placeholder="Set name"
									aria-label="Set name"
									onChange={onSetNameInlineInput}
									onKeyDown={(e) => {
										if (e.key === 'Escape') {
											e.stopPropagation();
											e.preventDefault();
											closeCanvasSet();
											return;
										}
										onSetNameInlineEnter(e);
									}}
									onBlur={onSetNameInlineBlur}
								/>
								{curSubmode === 'edit' && (
									<InlineStyleBar
										character={curChar}
										traitSet={traitSet}
										role="set-header"
										subjectLabel={traitSet.name || 'Set'}
										showDelete={isSetTrulyEmpty}
										onChange={(nextChar) => updateCharacter(nextChar)}
										onClose={() => closeCanvasSet()}
										onOpenFonts={() => {
											closeCanvasSet();
											selectElement(['fonts']);
										}}
										onOpenColors={() => {
											closeCanvasSet();
											selectElement(['theme']);
										}}
										onOpenMore={() => {
											closeCanvasSet();
											selectElement(['traitSet', s]);
										}}
										onDelete={() => {
											closeCanvasSet();
											removeTraitSet(s);
										}}
									/>
								)}
							</div>
						) : (
							renderHeaderInner(false)
						)}
						{headerMode === 'top' && (curSubmode === 'edit' || setInlineActive) && renderHeaderActions()}
					</div>
				)}

				<div
					className={cn(
						'trait-set-body',
						(resolvedBorder.explicit || hasTraitArray || portraitFrameShape !== 'none') && 'trait-set-body-framed',
					)}
				>
					{!isName && resolvedBorder.shape === 'line' && <TraitSetFrame mode="border" traitSet={traitSet} />}

					{!isName && !(hasHeader && headerMode === 'top') && (curSubmode === 'edit' || setInlineActive) && (
						<div className="trait-set-top-controls" onClick={(e) => e.stopPropagation()}>
							{setInlineActive && (
								<input
									type="text"
									className="trait-set-name-inline-input"
									value={traitSet.name ?? ''}
									placeholder="Set name"
									aria-label="Set name"
									onChange={onSetNameInlineInput}
									onKeyDown={(e) => {
										if (e.key === 'Escape') {
											e.stopPropagation();
											e.preventDefault();
											closeCanvasSet();
											return;
										}
										onSetNameInlineEnter(e);
									}}
									onBlur={onSetNameInlineBlur}
								/>
							)}
							{renderHeaderActions()}
						</div>
					)}

					{!hasHeader &&
						traitSet.rating &&
						setRating?.type === 'Dice' &&
						setDiceList.length > 0 &&
						traitArrayMode === 'none' && (
							<div className="trait-set-body-dice">
								{setDiceList.map((dieSize, dIdx) => (
									<span
										key={`body-d-${dIdx}`}
										className="trait-set-header-rating diecon-wrapper"
										dangerouslySetInnerHTML={{ __html: renderDieValue(dieSize, true) }}
										role={curSubmode === 'play' ? 'button' : undefined}
										tabIndex={curSubmode === 'play' ? 0 : undefined}
										aria-label={curSubmode === 'play' ? `Stage d${dieSize} ${traitSet.name || 'Trait Set'}` : undefined}
										onClick={(e) => {
											e.stopPropagation();
											if (curSubmode === 'play') {
												onAddDieToRoller({
													size: dieSize,
													qty: 1,
													source: traitSet.name || traitSet.noun || 'Pool',
												});
											}
										}}
										onKeyDown={(e) => {
											if (curSubmode === 'play' && (e.key === 'Enter' || e.key === ' ')) {
												e.preventDefault();
												onAddDieToRoller({
													size: dieSize,
													qty: 1,
													source: traitSet.name || traitSet.noun || 'Pool',
												});
											}
										}}
									/>
								))}
							</div>
						)}

					{showPortraitHub &&
						(() => {
							const isPortraitlessArc = traitArrayMode === 'arc' && portraitFrameShape === 'none' && !effectiveImageUrl;
							let ribbonArcAngle =
								resolvedFrame?.ring?.arcAngle ??
								(resolvedFrame?.traitsSpan
									? (resolvedFrame.traitsSpan[0] + resolvedFrame.traitsSpan[1]) / 2 - 180
									: 180);
							while (ribbonArcAngle > 180) ribbonArcAngle -= 360;
							while (ribbonArcAngle < -180) ribbonArcAngle += 360;
							const isPortraitlessBottomArch = Math.abs(ribbonArcAngle) < 90;

							return (
								<div
									className={cn(
										'portrait',
										`portrait-shape-${portraitFrameShape}`,
										isPortraitlessArc && 'portrait-arc-ribbon',
									)}
								>
									{isPortraitlessArc ? (
										<div
											className={cn('portrait-arc-ribbon-track', isSelected(['traitSet', s]) && 'selected')}
											onClick={(e) => {
												e.stopPropagation();
												if (curSubmode === 'edit') selectElement(['traitSet', s]);
											}}
										>
											<svg
												className={cn('trait-set-frame-svg frame-arc-ribbon-svg', frameStrokeClass)}
												style={frameStrokeStyle}
												viewBox="0 0 300 44"
												preserveAspectRatio="none"
												aria-hidden="true"
											>
												<path d={isPortraitlessBottomArch ? 'M 12,6 Q 150,40 288,6' : 'M 12,38 Q 150,4 288,38'} />
											</svg>
										</div>
									) : (
										<div
											className={cn('portrait-inner', isSelected(['traitSet', s]) && 'selected')}
											onClick={(e) => {
												e.stopPropagation();
												if (curSubmode === 'edit') selectElement(['traitSet', s]);
											}}
										>
											<div
												className={cn('portrait-circle', `portrait-alignment-${effectiveAlignment}`)}
												style={effectivePortraitStyle}
											>
												{!effectiveImageUrl && curSubmode === 'edit' && (
													<>
														<button
															type="button"
															className={cn('ring-portrait-dropzone', isRingDragOver && 'is-dragover')}
															aria-label="Upload or drop portrait image"
															onClick={(e) => {
																e.stopPropagation();
																onRingDropzoneClick();
															}}
															onDragEnter={(e) => {
																e.preventDefault();
																setIsRingDragOver(true);
															}}
															onDragOver={(e) => {
																e.preventDefault();
																setIsRingDragOver(true);
															}}
															onDragLeave={(e) => {
																e.preventDefault();
																setIsRingDragOver(false);
															}}
															onDrop={onRingDrop}
														>
															<Image className="size-[1em]" aria-hidden="true" />
															<span>Drop or upload</span>
														</button>
														<input
															ref={ringFileInputRef}
															type="file"
															id={`ring-portrait-file-${s}`}
															name={`ringPortraitFile_${s}`}
															className="sr-only"
															accept="image/*"
															aria-label="Upload ring portrait image"
															onChange={onRingFileChange}
														/>
													</>
												)}
											</div>
											{portraitFrameShape !== 'none' && <TraitSetFrame mode="portrait" traitSet={traitSet} />}
										</div>
									)}
									{hasTraitArray && (
										<PortraitRing
											character={curChar}
											editing={editing}
											submode={curSubmode}
											viewY={curViewY}
											ringTraitID={s}
											portraitlessArc={isPortraitlessArc}
											onSelectElement={(sel) => selectElement(sel)}
											onUpdateCharacter={updateCharacter}
											onAddDieToRoller={onAddDieToRoller}
											onRemoveTrait={removeTrait}
										/>
									)}
								</div>
							);
						})()}

					{setNotesLines.length > 0 && (
						<ul className="trait-set-notes">
							{setNotesLines.map((line, nIdx) => (
								<li key={`note-${nIdx}`} dangerouslySetInnerHTML={{ __html: renderText(line) }} />
							))}
						</ul>
					)}

					{shouldRenderBodyComponent && <BodyComponent />}

					{showRingActions && (
						<div className="ring-actions">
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
											{(getView(traitSet)?.ringNoun as string) || traitSet?.noun || 'Trait'}
										</span>
									</button>
								</div>
							</div>
						</div>
					)}

					{!isName && setSfxEntries.length > 0 && (
						<ul className="sfx">
							{setSfxEntries.map((sfx, sfId) => (
								<li
									key={(sfx && sfx._lid) || `sfx${sfId}`}
									className={curSubmode === 'edit' ? 'sfx-editable-row' : undefined}
									onClick={
										curSubmode === 'edit'
											? (e) => {
													e.stopPropagation();
													selectElement(['traitSet', s]);
												}
											: undefined
									}
									title={curSubmode === 'edit' ? 'Edit set SFX' : undefined}
								>
									<span className="sfx-name">{sfx.name}</span>:{' '}
									<span className="sfx-description" dangerouslySetInnerHTML={{ __html: renderText(sfx.description) }} />
								</li>
							))}
						</ul>
					)}
				</div>

				{hasHeader && headerMode === 'bottom' && <div className="trait-set-header">{renderHeaderInner(true)}</div>}

				{showCanvasScaffold && curChar && (
					<div
						className="canvas-layout-scaffold font-ui"
						role="group"
						aria-label={`Column width for ${traitSet.name || 'set'}`}
						onClick={(e) => e.stopPropagation()}
					>
						{CANVAS_WIDTH_PRESETS.map((preset) => {
							const active = activeWidthPreset === preset.id;
							return (
								<button
									key={preset.id}
									type="button"
									className={cn('canvas-scaffold-btn', active && 'active')}
									aria-pressed={active}
									title={`Set width ${preset.label}`}
									onMouseDown={(e) => e.preventDefault()}
									onClick={(e) => {
										e.stopPropagation();
										updateCharacter(setTraitSetWidthPreset(curChar, s, preset.pct));
									}}
								>
									{preset.label}
								</button>
							);
						})}
						{activeWidthPreset !== '100' && (
							<>
								<button
									type="button"
									className="canvas-scaffold-btn canvas-scaffold-nudge"
									disabled={!canNudgeLeft}
									title="Move set left"
									aria-label="Move set left"
									onMouseDown={(e) => e.preventDefault()}
									onClick={(e) => {
										e.stopPropagation();
										updateCharacter(nudgeTraitSetColumn(curChar, s, -1));
									}}
								>
									<ArrowLeft className="size-3.5" aria-hidden="true" />
								</button>
								<button
									type="button"
									className="canvas-scaffold-btn canvas-scaffold-nudge"
									disabled={!canNudgeRight}
									title="Move set right"
									aria-label="Move set right"
									onMouseDown={(e) => e.preventDefault()}
									onClick={(e) => {
										e.stopPropagation();
										updateCharacter(nudgeTraitSetColumn(curChar, s, 1));
									}}
								>
									<ArrowRight className="size-3.5" aria-hidden="true" />
								</button>
							</>
						)}
					</div>
				)}
			</section>
		</TraitSetProvider>
	);
}

export default TraitSetBlock;

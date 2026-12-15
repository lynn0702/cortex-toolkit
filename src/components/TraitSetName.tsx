import {
	useEffect,
	useMemo,
	useRef,
	useState,
	type ChangeEvent,
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
	ensureCuriosityPortrait,
	ensureView,
	getCuriosityPortrait,
	getIdentityText,
	getRating,
	getView,
	hasPlotPoints,
	isNameSet,
	ratingDice,
	resolveSetPillar,
	resolveVisibility,
	setIdentityText,
	setRatingDie,
	type Character,
	type IdentityFieldKey,
	type TraitSet,
} from '@engine/model.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { normalizeZoom } from '@engine/frame-geometry.ts';
import { Check, Image, Plus, Settings, Trash2, X } from 'lucide-react';
import { useCanvasInline, usePillarContext } from '@/hooks/useSheetContexts.ts';
import { notifyLocalInlineOpen, subscribeLocalInlineOpen, useTraitSet } from '@/hooks/useTraitSet.tsx';
import { InlineRatingBar } from './InlineRatingBar.tsx';
import { InlineStyleBar } from './InlineStyleBar.tsx';
import { TraitSetList } from './TraitSetList.tsx';
import { cn } from '@/lib/utils';

type NameQuickPartKey =
	'rating' | 'pp' | 'notes' | 'description' | 'portrait' | 'pronouns' | 'nickname' | 'game' | 'player';

const NAME_QUICK_PARTS: ReadonlyArray<{ key: NameQuickPartKey; label: string }> = [
	{ key: 'rating', label: 'Rating' },
	{ key: 'pp', label: 'PP' },
	{ key: 'notes', label: 'Notes' },
	{ key: 'description', label: 'Description' },
	{ key: 'portrait', label: 'Portrait' },
	{ key: 'pronouns', label: 'Pronouns' },
	{ key: 'nickname', label: 'Nickname' },
	{ key: 'game', label: 'Game' },
	{ key: 'player', label: 'Player' },
];

export function TraitSetName() {
	const {
		traitSet,
		s,
		character,
		submode,
		printBlank,
		editing,
		isSelected,
		selectElement,
		updateCharacter,
		addTrait,
		getRenderedTraits,
		isCanvasPartDrawerOpen,
		toggleCanvasPartDrawer,
		requestCanvasFocus,
		renderText,
		renderNotesText,
		renderDieValue,
		renderDieValueForPrint,
		stageSetDie,
	} = useTraitSet();

	const pillarCtx = usePillarContext();
	const canvasInlineCtx = useCanvasInline();

	const characterRef = useRef(character);
	characterRef.current = character;

	const nameActionsRef = useRef<HTMLDivElement | null>(null);
	const nameRatingBarAnchorRef = useRef<HTMLDivElement | null>(null);
	const playNameInputRef = useRef<HTMLInputElement | null>(null);
	const portraitInputRef = useRef<HTMLInputElement | null>(null);

	const nameInlineIdRef = useRef<symbol>(Symbol('name-inline'));
	const [isEditingNameInPlay, setIsEditingNameInPlay] = useState(false);
	const [showNameRatingBar, setShowNameRatingBar] = useState(false);
	const [showNameStyleBar, setShowNameStyleBar] = useState(false);

	useEffect(() => {
		return subscribeLocalInlineOpen((sourceId) => {
			if (sourceId !== nameInlineIdRef.current) {
				setShowNameRatingBar(false);
				setShowNameStyleBar(false);
				setIsEditingNameInPlay(false);
			}
		});
	}, []);

	useEffect(() => {
		if (!showNameRatingBar && !showNameStyleBar && !isEditingNameInPlay) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			if (document.querySelector('.font-picker-control.is-open, .quick-style-popover[data-open="true"]')) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			setShowNameRatingBar(false);
			setShowNameStyleBar(false);
			setIsEditingNameInPlay(false);
		};
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target instanceof Element ? event.target : null;
			if (
				showNameRatingBar &&
				(!target ||
					(!target.closest('.inline-rating-bar') &&
						!target.closest('.btn-canvas-add-rating') &&
						!target.closest('.btn-canvas-edit-rating') &&
						!target.closest('.name-set-die-btn') &&
						!target.closest('.name-set-counter-btn')))
			) {
				setShowNameRatingBar(false);
			}
			if (
				showNameStyleBar &&
				(!target ||
					(!target.closest('.inline-style-bar') &&
						!target.closest('.quick-style-popover') &&
						!target.closest('.btn-canvas-style-trigger')))
			) {
				setShowNameStyleBar(false);
			}
		};
		window.addEventListener('keydown', onKeyDown, { capture: true });
		window.addEventListener('pointerdown', onPointerDown, { capture: true });
		return () => {
			window.removeEventListener('keydown', onKeyDown, { capture: true });
			window.removeEventListener('pointerdown', onPointerDown, { capture: true });
		};
	}, [showNameRatingBar, showNameStyleBar, isEditingNameInPlay]);

	const pendingPlayFocusRef = useRef(false);
	const pendingRatingBarFocusRef = useRef(false);
	const pendingDrawerFocusRef = useRef(false);

	useEffect(() => {
		if (isEditingNameInPlay && pendingPlayFocusRef.current) {
			pendingPlayFocusRef.current = false;
			playNameInputRef.current?.focus();
			playNameInputRef.current?.select();
		}
	}, [isEditingNameInPlay]);

	useEffect(() => {
		if (showNameRatingBar && pendingRatingBarFocusRef.current) {
			pendingRatingBarFocusRef.current = false;
			requestCanvasFocus(nameRatingBarAnchorRef.current);
		}
	}, [showNameRatingBar, requestCanvasFocus]);

	const drawerOpen = isCanvasPartDrawerOpen(s);
	useEffect(() => {
		if (drawerOpen && pendingDrawerFocusRef.current) {
			pendingDrawerFocusRef.current = false;
			requestCanvasFocus(nameActionsRef.current);
		}
	}, [drawerOpen, requestCanvasFocus]);

	useEffect(() => {
		if (submode !== 'edit') {
			setShowNameRatingBar(false);
			setShowNameStyleBar(false);
		}
		if (submode !== 'play') {
			setIsEditingNameInPlay(false);
		}
	}, [submode]);

	useEffect(() => {
		setIsEditingNameInPlay(false);
		setShowNameStyleBar(false);
	}, [character?.id]);

	useEffect(() => {
		if (
			canvasInlineCtx.activeTrait ||
			canvasInlineCtx.activeSet !== null ||
			canvasInlineCtx.activePartSet !== null ||
			canvasInlineCtx.activePartTrait !== null
		) {
			setShowNameStyleBar(false);
			setShowNameRatingBar(false);
		}
	}, [
		canvasInlineCtx.activeTrait,
		canvasInlineCtx.activeSet,
		canvasInlineCtx.activePartSet,
		canvasInlineCtx.activePartTrait,
	]);

	useEffect(() => {
		if (Array.isArray(editing) && editing.length > 0) {
			setShowNameRatingBar(false);
			setShowNameStyleBar(false);
		}
	}, [editing]);

	function openPlayNameEdit() {
		if (submode !== 'play' || printBlank) return;
		notifyLocalInlineOpen(nameInlineIdRef.current);
		canvasInlineCtx.setActiveTrait(null);
		canvasInlineCtx.setActiveSet(null);
		canvasInlineCtx.setActivePartSet(null);
		canvasInlineCtx.setActivePartTrait(null);
		pendingPlayFocusRef.current = true;
		setIsEditingNameInPlay(true);
	}

	function closePlayNameEdit() {
		setIsEditingNameInPlay(false);
	}

	const hasCustomNameTraits = Boolean(traitSet && getRenderedTraits(traitSet, s).length > 0);
	const rawNameSetPillar = (() => {
		const raw = getView(traitSet)?.pillar;
		return typeof raw === 'string' ? raw.trim() : '';
	})();

	function onNamePillarChange(event: ChangeEvent<HTMLSelectElement>) {
		if (!traitSet || !pillarCtx) return;
		pillarCtx.setSetPillar(traitSet, event.target.value);
	}

	function nameTrait(key: string) {
		return characterCurioFunctions.getNameTrait(character, key);
	}

	function nameLabel(key: string, fallback: string) {
		const custom = nameTrait(key)?.label;
		if (typeof custom === 'string' && custom.trim().length) return custom.trim().toUpperCase();
		return fallback;
	}

	function nameWord(key: string, fallback: string) {
		const custom = nameTrait(key)?.label;
		if (typeof custom === 'string' && custom.trim().length) return custom.trim();
		return fallback;
	}

	function nameShown(key: string) {
		const t = nameTrait(key);
		if (!t) return true;
		const vis = resolveVisibility(t);
		if (vis === 'hidden') return false;
		if (vis === 'play-only') return submode !== 'print';
		if (vis === 'editor-only') return submode === 'edit';
		return true;
	}

	function hasExplicitNameTraitShown(key: string) {
		const t = nameTrait(key);
		if (!t) return false;
		return resolveVisibility(t) !== 'hidden';
	}

	function hideIdentityPart(key: string) {
		if (!character) return;
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		if (key === 'nickname') {
			delete ensureView(nextChar).hasNickname;
		}
		const hasTemplate = Boolean(nextChar.sheet?.template);
		const hasVal =
			key === 'portrait'
				? Boolean(getCuriosityPortrait(nextChar, nextSet)?.url)
				: Boolean(getIdentityText(nextChar, key as IdentityFieldKey, nextSet));
		const existing = characterCurioFunctions.getNameTrait(nextChar, key);
		if (!hasTemplate && !hasVal && !existing?.label) {
			const ns = (nextChar.traitSets || []).find((st) => isNameSet(st));
			if (ns && Array.isArray(ns.traits)) {
				ns.traits = ns.traits.filter((tr) => !(tr && tr.name === key));
			}
			updateCharacter(nextChar);
			return;
		}
		const t = characterCurioFunctions.ensureNameTrait(nextChar, key);
		if (!t) return;
		ensureView(t).visibility = 'hidden';
		updateCharacter(nextChar);
	}

	function isNameIdentityPartActive(key: NameQuickPartKey): boolean {
		const ch = character;
		if (!ch) return false;
		if (key === 'rating') return Boolean(getRating(traitSet));
		if (key === 'pp') return hasPlotPoints(ch);
		const t = characterCurioFunctions.getNameTrait(ch, key);
		const shown = !t || resolveVisibility(t) !== 'hidden';
		if (key === 'nickname') {
			return shown && Boolean(getIdentityText(ch, 'nickname', traitSet) || getView(ch)?.hasNickname || Boolean(t));
		}
		if (key === 'portrait') {
			const p = getCuriosityPortrait(ch, traitSet);
			if (p?.url && shown) return true;
			return Boolean(t) && resolveVisibility(t) !== 'hidden' && !isNameIdentityPartActive('description');
		}
		if (key === 'player') {
			return (
				shown &&
				(Boolean(getIdentityText(ch, 'player', traitSet)) || (Boolean(t) && !isNameIdentityPartActive('description')))
			);
		}
		return shown && (Boolean(getIdentityText(ch, key as IdentityFieldKey, traitSet)) || Boolean(t));
	}

	function toggleNameIdentityPart(key: NameQuickPartKey) {
		if (!character) return;
		if (key === 'rating') {
			const nextChar = structuredClone(character);
			let ns: TraitSet | undefined = nextChar.traitSets?.[s] || (nextChar.traitSets || []).find((st) => isNameSet(st));
			if (!ns) {
				ns = { id: 'name', name: 'Name', traits: [] };
				if (!Array.isArray(nextChar.traitSets)) nextChar.traitSets = [];
				nextChar.traitSets.unshift(ns);
			}
			if (getRating(ns)) {
				delete ns.rating;
				setShowNameRatingBar(false);
			} else {
				setRatingDie(ns, 8);
			}
			updateCharacter(nextChar);
			return;
		}
		if (key === 'pp') {
			const nextChar = structuredClone(character);
			if (hasPlotPoints(nextChar)) {
				if (nextChar.sheet?.template) nextChar.plotPoints = null;
				else delete nextChar.plotPoints;
			} else {
				nextChar.plotPoints = 1;
			}
			updateCharacter(nextChar);
			return;
		}
		if (isNameIdentityPartActive(key)) {
			hideIdentityPart(key);
			return;
		}
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		const t = characterCurioFunctions.ensureNameTrait(nextChar, key);
		if (!t) return;
		delete (ensureView(t) as Record<string, unknown>).visibility;
		if (key === 'nickname') {
			ensureView(nextChar).hasNickname = true;
		}
		if (
			key === 'portrait' &&
			isNameIdentityPartActive('description') &&
			!getCuriosityPortrait(nextChar, nextSet)?.url
		) {
			selectElement(['name']);
		}
		updateCharacter(nextChar);
	}

	function onToggleNameParts() {
		const opening = !isCanvasPartDrawerOpen(s);
		if (opening) pendingDrawerFocusRef.current = true;
		toggleCanvasPartDrawer(s);
	}

	const name = character?.name ?? '';
	const description = getIdentityText(character, 'description', traitSet);
	const player = getIdentityText(character, 'player', traitSet);
	const pronouns = getIdentityText(character, 'pronouns', traitSet);
	const nickname = getIdentityText(character, 'nickname', traitSet) || (getView(character)?.nickname as string) || '';
	const hasNickname = Boolean(nickname || getView(character)?.hasNickname || hasExplicitNameTraitShown('nickname'));
	const notes = getIdentityText(character, 'notes', traitSet);
	const game = getIdentityText(character, 'game', traitSet);
	const portrait = getCuriosityPortrait(character, traitSet) ?? null;
	const effectivePortraitUrl = portrait?.url || '';

	function updateNameValue(val: string) {
		if (!character) return;
		const nextChar = structuredClone(character);
		nextChar.name = val;
		updateCharacter(nextChar);
	}

	function updateIdentityField(key: IdentityFieldKey, val: string) {
		if (!character) return;
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		setIdentityText(nextChar, key, val, nextSet);
		if (key === 'nickname') {
			delete ensureView(nextChar).nickname;
		}
		updateCharacter(nextChar);
	}

	function onInlineEnter(event: ReactKeyboardEvent<HTMLInputElement>) {
		if (event.key !== 'Enter') return;
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		event.currentTarget.blur();
	}

	const nameHeadingLabel = nameLabel('name', 'NAME');
	const hasCustomNameLabel = (() => {
		const l = nameTrait('name')?.label?.trim();
		return Boolean(l && l.toUpperCase() !== 'NAME');
	})();
	const nicknameLabel = nameLabel('nickname', 'NICKNAME');
	const pronounsLabel = nameLabel('pronouns', 'PRONOUNS');
	const descriptionLabel = nameLabel('description', 'DESCRIPTION');
	const notesLabel = nameLabel('notes', 'NOTES');
	const gameLabel = nameLabel('game', 'GAME');
	const playerLabel = nameWord('player', 'PLAYER:');

	const hasDescBox = nameShown('description') && (Boolean(description) || hasExplicitNameTraitShown('description'));
	const showPronouns = nameShown('pronouns') && (Boolean(pronouns) || hasExplicitNameTraitShown('pronouns'));
	const hasNameSetPortrait = nameShown('portrait') && Boolean(effectivePortraitUrl);
	const showPortraitDropSlot =
		submode === 'edit' && !effectivePortraitUrl && !hasDescBox && hasExplicitNameTraitShown('portrait');
	const hasPortraitColumn = hasNameSetPortrait || showPortraitDropSlot;
	const isCompactHeader = !hasDescBox && !hasPortraitColumn;

	const showGameFieldInEdit =
		submode === 'edit' && nameShown('game') && (Boolean(game) || hasExplicitNameTraitShown('game'));
	const showPlayerFieldInEdit =
		submode === 'edit' &&
		nameShown('player') &&
		(Boolean(player) || (!hasDescBox && hasExplicitNameTraitShown('player')));
	const showNotesFieldInEdit =
		submode === 'edit' && nameShown('notes') && (Boolean(notes) || hasExplicitNameTraitShown('notes'));

	const nameSetRating = getRating(traitSet);
	const nameSetDice = ratingDice(nameSetRating);
	const hasRatedNameSet = Boolean(nameSetRating);

	function toggleNameRatingBar() {
		const opening = !showNameRatingBar;
		if (opening) {
			notifyLocalInlineOpen(nameInlineIdRef.current);
			canvasInlineCtx.setActiveTrait(null);
			canvasInlineCtx.setActiveSet(null);
			canvasInlineCtx.setActivePartSet(null);
			canvasInlineCtx.setActivePartTrait(null);
			pendingRatingBarFocusRef.current = true;
			setShowNameStyleBar(false);
		}
		setShowNameRatingBar(opening);
	}

	function openNameStyleBar() {
		if (submode !== 'edit') return;
		notifyLocalInlineOpen(nameInlineIdRef.current);
		canvasInlineCtx.setActiveTrait(null);
		canvasInlineCtx.setActiveSet(null);
		canvasInlineCtx.setActivePartSet(null);
		canvasInlineCtx.setActivePartTrait(null);
		setShowNameRatingBar(false);
		setShowNameStyleBar(true);
	}

	const nameSetPips: boolean[] = (() => {
		if (nameSetRating?.type !== 'Pip') return [];
		const vals = nameSetRating.value;
		return Array.isArray(vals) && vals.length ? vals.map((v) => Boolean(v)) : [false];
	})();

	const nameSetCounter: number = (() => {
		if (nameSetRating?.type !== 'Counter') return 0;
		const v = nameSetRating.value?.[0];
		return typeof v === 'number' && Number.isFinite(v) ? v : 0;
	})();

	function toggleNamePip(index: number) {
		if (!traitSet || !character || submode === 'print') return;
		const next = [...nameSetPips];
		if (index < 0 || index >= next.length) return;
		next[index] = !next[index];
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		if (!nextSet) return;
		nextSet.rating = { type: 'Pip', value: next };
		updateCharacter(nextChar);
	}

	function stepNameCounter(delta: number) {
		if (!traitSet || !character || submode === 'print') return;
		const r = nameSetRating;
		if (r?.type !== 'Counter') return;
		const bounds =
			Array.isArray(r.range) && r.range.length >= 2 ? [Number(r.range[0]) || 0, Number(r.range[1]) || 20] : [0, 20];
		const lo = Math.min(bounds[0], bounds[1]);
		const hi = Math.max(bounds[0], bounds[1]);
		const next = Math.max(lo, Math.min(hi, nameSetCounter + delta));
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		if (!nextSet) return;
		nextSet.rating = { type: 'Counter', value: [next], range: [lo, hi] };
		updateCharacter(nextChar);
	}

	const portraitAlignment =
		getView(portrait)?.alignment || (portrait as { alignment?: string } | null | undefined)?.alignment || 'top-center';

	const portraitAlignmentClass =
		typeof portraitAlignment === 'string' && /^(top|center|bottom)(-(left|center|right))?$/.test(portraitAlignment)
			? `portrait-alignment-${portraitAlignment}`
			: undefined;

	const portraitGraphicStyle = useMemo<CSSProperties>(() => {
		const url = characterCurioFunctions.safeImageUrl(effectivePortraitUrl);
		if (!url) return {};
		const zoom = normalizeZoom(getView(portrait)?.zoom) ?? 1;
		const bgSize = zoom !== 1 ? `${Math.round(zoom * 100)}%` : 'cover';
		const style: Record<string, string> = {
			backgroundImage: `url("${url}")`,
			backgroundSize: bgSize,
			backgroundRepeat: 'no-repeat',
		};
		if (
			typeof portraitAlignment === 'string' &&
			portraitAlignment.includes('%') &&
			/^[0-9.%\s-]+$/.test(portraitAlignment)
		) {
			style.backgroundPosition = portraitAlignment.trim();
		}
		return style as CSSProperties;
	}, [effectivePortraitUrl, portrait, portraitAlignment]);

	const portraitCaption = (() => {
		const lbl = nameTrait('caption')?.label;
		return typeof lbl === 'string' ? lbl : '';
	})();
	const isCaptionShown = Boolean(portraitCaption) && nameShown('caption');

	function triggerPortraitUpload() {
		portraitInputRef.current?.click();
	}

	function onPortraitFileChange(event: ChangeEvent<HTMLInputElement>) {
		const input = event.target;
		const file = input.files?.[0];
		if (!file || !characterRef.current) return;
		characterCurioFunctions.processImageFile(file, 1280, 0.85).then(
			(dataURL: string) => {
				const cur = characterRef.current;
				if (!cur) return;
				const nextChar = structuredClone(cur);
				const nextSet = nextChar.traitSets?.[s];
				const p = ensureCuriosityPortrait(nextChar, nextSet);
				if (p) p.url = dataURL;
				const pt = characterCurioFunctions.ensureNameTrait(nextChar, 'portrait');
				if (pt) delete ensureView(pt).visibility;
				updateCharacter(nextChar);
			},
			() => {},
		);
		input.value = '';
	}

	function clearPortrait() {
		if (!character) return;
		const nextChar = structuredClone(character);
		const nextSet = nextChar.traitSets?.[s];
		const p = ensureCuriosityPortrait(nextChar, nextSet);
		if (p) p.url = '';
		updateCharacter(nextChar);
	}

	const nameBorderShape: 'none' | 'block' | 'line' = (() => {
		const raw = getView(traitSet)?.border;
		const shape =
			typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? (raw as { shape?: string }).shape : undefined;
		return shape === 'none' || shape === 'line' ? shape : 'block';
	})();

	const showCellHeader =
		!isCompactHeader ||
		submode !== 'edit' ||
		hasCustomNameLabel ||
		Boolean(player && !printBlank && nameShown('player')) ||
		Boolean(submode === 'edit' && pillarCtx?.sheetUsesPillars);

	return (
		<div className="page-header">
			<div
				className={cn(
					'page-header-inner sheet-header-card',
					hasPortraitColumn && 'has-portrait',
					!hasDescBox && 'no-desc-box',
					isCompactHeader && 'is-compact-header',
					nameBorderShape === 'none' && 'is-border-none',
					nameBorderShape === 'line' && 'is-border-line',
					(isSelected(['name']) || isSelected(['traitSet', s])) && 'selected',
				)}
			>
				<div
					className="sheet-header-meta-box trait-set-box"
					onClick={(e) => {
						e.stopPropagation();
						selectElement(['name']);
					}}
				>
					<div className="sheet-meta-name-cell">
						{showCellHeader && (
							<div className="sheet-cell-header">
								{nameShown('name') && <span className="sheet-cell-label">{nameHeadingLabel}</span>}
								{submode !== 'edit' && player && !printBlank && nameShown('player') && (
									<span className="sheet-cell-sublabel">
										{playerLabel} {player}
									</span>
								)}
								{submode === 'edit' && pillarCtx?.sheetUsesPillars && (
									<select
										className="set-header-pillar-chip"
										aria-label={`Pillar for ${traitSet?.name || 'Name'}`}
										value={rawNameSetPillar}
										onClick={(e) => e.stopPropagation()}
										onKeyDown={(e) => e.stopPropagation()}
										onChange={(e) => {
											e.stopPropagation();
											onNamePillarChange(e);
										}}
									>
										{pillarCtx.pillarOptions.map((opt) => (
											<option key={`name-pil-${opt.key}`} value={opt.key}>
												{opt.key ? opt.label : `Auto (${resolveSetPillar(traitSet)})`}
											</option>
										))}
									</select>
								)}
								{submode === 'edit' && (
									<button
										type="button"
										className="sheet-header-settings-btn sheet-header-settings-pill"
										title="Sheet & theme settings"
										aria-label="Sheet and theme settings"
										onClick={(e) => {
											e.stopPropagation();
											selectElement(['name']);
										}}
									>
										<Settings className="size-[1em]" aria-hidden="true" />
										<span>Sheet</span>
									</button>
								)}
							</div>
						)}

						{showGameFieldInEdit ? (
							<div className="sheet-inline-part-row" onClick={(e) => e.stopPropagation()}>
								<span className="sheet-cell-label">{gameLabel}</span>
								<input
									type="text"
									className="sheet-part-inline-input"
									value={game}
									onChange={(e) => updateIdentityField('game', e.target.value)}
									placeholder="Game or campaign"
									aria-label="Game title"
									onKeyDown={onInlineEnter}
								/>
								<button
									type="button"
									className="btn-hide-identity-part"
									title="Hide game"
									aria-label="Hide game"
									onClick={(e) => {
										e.stopPropagation();
										hideIdentityPart('game');
									}}
								>
									<X className="size-[1em]" aria-hidden="true" />
								</button>
							</div>
						) : (
							game &&
							!printBlank &&
							nameShown('game') && (
								<div className="character-game-title" dangerouslySetInnerHTML={{ __html: renderText(game) }} />
							)
						)}

						{(nameShown('name') || hasRatedNameSet || submode === 'edit') && (
							<div className="sheet-name-rating-row">
								{submode === 'edit' ? (
									<>
										{nameShown('name') && (
											<input
												type="text"
												className="sheet-name-inline-input"
												value={name}
												onChange={(e) => updateNameValue(e.target.value)}
												placeholder="Name"
												aria-label="Character name"
												onClick={(e) => e.stopPropagation()}
												onFocus={openNameStyleBar}
												onKeyDown={(e) => {
													if (e.key === 'Escape') {
														e.stopPropagation();
														setShowNameStyleBar(false);
														return;
													}
													onInlineEnter(e);
												}}
											/>
										)}
										{hasRatedNameSet && (nameSetRating?.type === 'Die' || nameSetRating?.type === 'Dice') ? (
											<button
												type="button"
												className={cn('sheet-name-rating-trigger', showNameRatingBar && 'active')}
												aria-expanded={showNameRatingBar}
												aria-label="Edit sheet rating"
												title="Edit rating"
												onClick={(e) => {
													e.stopPropagation();
													toggleNameRatingBar();
												}}
											>
												{nameSetDice.map((dieSize, dIdx) => (
													<span
														key={`edit-nd-${dIdx}`}
														className="sheet-name-rating-badge diecon-wrapper"
														dangerouslySetInnerHTML={{ __html: renderDieValue(dieSize, true) }}
													/>
												))}
											</button>
										) : nameSetRating?.type === 'Pip' ? (
											<div className="trait-value pip-value sheet-name-pip-group" onClick={(e) => e.stopPropagation()}>
												{nameSetPips.map((filled, pIdx) => (
													<button
														key={`edit-np-${pIdx}`}
														type="button"
														className="inline-pip-btn"
														role="checkbox"
														aria-checked={filled ? 'true' : 'false'}
														aria-label={`Sheet pip ${pIdx + 1}`}
														onClick={(e) => {
															e.stopPropagation();
															toggleNamePip(pIdx);
														}}
													>
														<span className={cn('pip-bubble', filled && 'filled')} />
													</button>
												))}
												<button
													type="button"
													className={cn(
														'btn-canvas-edit-rating sheet-name-rating-trigger',
														showNameRatingBar && 'active',
													)}
													aria-expanded={showNameRatingBar}
													aria-label="Edit sheet rating"
													title="Edit rating"
													onClick={(e) => {
														e.stopPropagation();
														toggleNameRatingBar();
													}}
												>
													<Settings className="size-[1em]" aria-hidden="true" />
												</button>
											</div>
										) : nameSetRating?.type === 'Counter' ? (
											<div className="trait-value counter-value" onClick={(e) => e.stopPropagation()}>
												<button
													type="button"
													className="btn-canvas-counter-step"
													aria-label="Decrease sheet counter"
													onClick={(e) => {
														e.stopPropagation();
														stepNameCounter(-1);
													}}
												>
													-
												</button>
												<span className="counter-display">{nameSetCounter}</span>
												<button
													type="button"
													className="btn-canvas-counter-step"
													aria-label="Increase sheet counter"
													onClick={(e) => {
														e.stopPropagation();
														stepNameCounter(1);
													}}
												>
													+
												</button>
												<button
													type="button"
													className={cn(
														'btn-canvas-edit-rating sheet-name-rating-trigger',
														showNameRatingBar && 'active',
													)}
													aria-expanded={showNameRatingBar}
													aria-label="Edit sheet rating"
													title="Edit rating"
													onClick={(e) => {
														e.stopPropagation();
														toggleNameRatingBar();
													}}
												>
													<Settings className="size-[1em]" aria-hidden="true" />
												</button>
											</div>
										) : null}
										{isCompactHeader && !hasCustomNameLabel && !pillarCtx?.sheetUsesPillars && (
											<button
												type="button"
												className="sheet-header-settings-btn sheet-header-settings-pill"
												title="Sheet & theme settings"
												aria-label="Sheet and theme settings"
												onClick={(e) => {
													e.stopPropagation();
													selectElement(['name']);
												}}
											>
												<Settings className="size-[1em]" aria-hidden="true" />
												<span>Sheet</span>
											</button>
										)}
									</>
								) : (
									<>
										{submode === 'play' && !printBlank && nameShown('name') ? (
											isEditingNameInPlay ? (
												<input
													ref={playNameInputRef}
													type="text"
													className="sheet-name-inline-input"
													value={name}
													onChange={(e) => updateNameValue(e.target.value)}
													placeholder="Name"
													aria-label="Character name"
													onClick={(e) => e.stopPropagation()}
													onKeyDown={(e) => {
														if (e.key === 'Escape') {
															e.stopPropagation();
															e.preventDefault();
															closePlayNameEdit();
															return;
														}
														onInlineEnter(e);
													}}
													onBlur={closePlayNameEdit}
												/>
											) : (
												<button
													type="button"
													className="sheet-name-play-btn"
													aria-label={name ? `Rename ${name}` : 'Edit character name'}
													onClick={(e) => {
														e.stopPropagation();
														openPlayNameEdit();
													}}
												>
													{name ? (
														<span
															className="sheet-cell-content name-content"
															dangerouslySetInnerHTML={{ __html: renderText(name) }}
														/>
													) : (
														<span className="sheet-name-play-placeholder">Name...</span>
													)}
												</button>
											)
										) : !printBlank && name ? (
											<div
												className="sheet-cell-content name-content"
												dangerouslySetInnerHTML={{ __html: renderText(name) }}
											/>
										) : (
											<div className="sheet-blank-line" />
										)}

										{(nameSetRating?.type === 'Die' || nameSetRating?.type === 'Dice') && nameSetDice.length > 0 ? (
											<div className="sheet-name-play-dice">
												{nameSetDice.map((dieSize, dIdx) => (
													<span
														key={`play-nd-${dIdx}`}
														className="sheet-name-rating-badge diecon-wrapper"
														role={submode === 'play' ? 'button' : undefined}
														tabIndex={submode === 'play' ? 0 : undefined}
														aria-label={submode === 'play' ? `Stage d${dieSize} ${name || 'Sheet'}` : undefined}
														onClick={(e) => {
															e.stopPropagation();
															if (submode === 'play') stageSetDie(dieSize, name || 'Sheet');
														}}
														onKeyDown={(e) => {
															if (submode === 'play' && (e.key === 'Enter' || e.key === ' ')) {
																e.stopPropagation();
																e.preventDefault();
																stageSetDie(dieSize, name || 'Sheet');
															}
														}}
														dangerouslySetInnerHTML={{
															__html:
																submode === 'print'
																	? renderDieValueForPrint(dieSize, !printBlank)
																	: renderDieValue(dieSize, true),
														}}
													/>
												))}
											</div>
										) : nameSetRating?.type === 'Pip' ? (
											<div className="trait-value pip-value sheet-name-pip-group" onClick={(e) => e.stopPropagation()}>
												{nameSetPips.map((filled, pIdx) => (
													<span
														key={`play-np-${pIdx}`}
														className={cn('pip-bubble', !printBlank && filled && 'filled')}
														role={submode === 'play' ? 'checkbox' : undefined}
														tabIndex={submode === 'play' ? 0 : undefined}
														aria-checked={submode === 'play' ? (filled ? 'true' : 'false') : undefined}
														aria-label={submode === 'play' ? `Sheet pip ${pIdx + 1}` : undefined}
														onClick={(e) => {
															e.stopPropagation();
															if (submode === 'play') toggleNamePip(pIdx);
														}}
														onKeyDown={(e) => {
															if (submode === 'play' && (e.key === 'Enter' || e.key === ' ')) {
																e.stopPropagation();
																e.preventDefault();
																toggleNamePip(pIdx);
															}
														}}
													/>
												))}
											</div>
										) : nameSetRating?.type === 'Counter' ? (
											<div className="trait-value counter-value" onClick={(e) => e.stopPropagation()}>
												{submode === 'play' ? (
													<>
														<button
															type="button"
															className="btn-canvas-counter-step"
															aria-label="Decrease sheet counter"
															onClick={(e) => {
																e.stopPropagation();
																stepNameCounter(-1);
															}}
														>
															-
														</button>
														<span className="counter-display">{nameSetCounter}</span>
														<button
															type="button"
															className="btn-canvas-counter-step"
															aria-label="Increase sheet counter"
															onClick={(e) => {
																e.stopPropagation();
																stepNameCounter(1);
															}}
														>
															+
														</button>
													</>
												) : (
													<span className="counter-display">{!printBlank ? nameSetCounter : ''}</span>
												)}
											</div>
										) : null}
									</>
								)}
							</div>
						)}

						{submode === 'edit' && showNameStyleBar && character && (
							<InlineStyleBar
								character={character}
								role="sheet-name"
								subjectLabel={character.name || 'Name'}
								onChange={(nextChar) => updateCharacter(nextChar)}
								onClose={() => setShowNameStyleBar(false)}
								onOpenFonts={() => {
									setShowNameStyleBar(false);
									selectElement(['fonts']);
								}}
								onOpenColors={() => {
									setShowNameStyleBar(false);
									selectElement(['theme']);
								}}
								onOpenMore={() => {
									setShowNameStyleBar(false);
									selectElement(['name']);
								}}
							/>
						)}

						{submode === 'edit' && showNameRatingBar && traitSet && (
							<div ref={nameRatingBarAnchorRef}>
								<InlineRatingBar
									node={traitSet}
									diceConfig={getView(character)?.diceConfig}
									subjectLabel={name || 'Sheet'}
									onChange={(nextSet) => {
										if (!character) return;
										const nextChar = structuredClone(character);
										if (nextChar.traitSets?.[s]) {
											nextChar.traitSets[s] = nextSet as TraitSet;
											updateCharacter(nextChar);
										}
									}}
									onClose={() => setShowNameRatingBar(false)}
								/>
							</div>
						)}

						{showPlayerFieldInEdit && (
							<div className="sheet-inline-part-row" onClick={(e) => e.stopPropagation()}>
								<span className="sheet-cell-label">{playerLabel}</span>
								<input
									type="text"
									className="sheet-part-inline-input"
									value={player}
									onChange={(e) => updateIdentityField('player', e.target.value)}
									placeholder="Player"
									aria-label="Player name"
									onKeyDown={onInlineEnter}
								/>
								<button
									type="button"
									className="btn-hide-identity-part"
									title="Hide player"
									aria-label="Hide player"
									onClick={(e) => {
										e.stopPropagation();
										hideIdentityPart('player');
									}}
								>
									<X className="size-[1em]" aria-hidden="true" />
								</button>
							</div>
						)}
					</div>

					{((hasNickname && nameShown('nickname')) || showPronouns) && <div className="sheet-meta-divider" />}

					{hasNickname && nameShown('nickname') && (
						<div className="sheet-meta-nickname-cell" onClick={(e) => e.stopPropagation()}>
							<span className="sheet-cell-label">{nicknameLabel}</span>
							{submode === 'edit' ? (
								<>
									<input
										type="text"
										className="sheet-part-inline-input"
										value={nickname}
										onChange={(e) => updateIdentityField('nickname', e.target.value)}
										placeholder="Nickname"
										aria-label="Nickname"
										onKeyDown={onInlineEnter}
									/>
									<button
										type="button"
										className="btn-hide-identity-part"
										title="Hide nickname"
										aria-label="Hide nickname"
										onClick={(e) => {
											e.stopPropagation();
											hideIdentityPart('nickname');
										}}
									>
										<X className="size-[1em]" aria-hidden="true" />
									</button>
								</>
							) : !printBlank && nickname ? (
								<span className="sheet-nickname-val" dangerouslySetInnerHTML={{ __html: renderText(nickname) }} />
							) : (
								<span className="sheet-blank-line" />
							)}
						</div>
					)}

					{hasNickname && nameShown('nickname') && showPronouns && <div className="sheet-meta-divider" />}

					{showPronouns && (
						<div className="sheet-meta-pronoun-cell" onClick={(e) => e.stopPropagation()}>
							<span className="sheet-cell-label">{pronounsLabel}</span>
							{submode === 'edit' ? (
								<>
									<input
										type="text"
										className="sheet-part-inline-input"
										value={pronouns}
										onChange={(e) => updateIdentityField('pronouns', e.target.value)}
										placeholder="Pronouns"
										aria-label="Pronouns"
										onKeyDown={onInlineEnter}
									/>
									<button
										type="button"
										className="btn-hide-identity-part"
										title="Hide pronouns"
										aria-label="Hide pronouns"
										onClick={(e) => {
											e.stopPropagation();
											hideIdentityPart('pronouns');
										}}
									>
										<X className="size-[1em]" aria-hidden="true" />
									</button>
								</>
							) : !printBlank && pronouns ? (
								<span className="sheet-pronoun-val" dangerouslySetInnerHTML={{ __html: renderText(pronouns) }} />
							) : (
								<span className="sheet-blank-line" />
							)}
						</div>
					)}

					{!hasDescBox && (showNotesFieldInEdit || (Boolean(notes) && nameShown('notes'))) && (
						<div className="sheet-meta-notes-inline" onClick={(e) => e.stopPropagation()}>
							<div className="sheet-meta-divider" />
							{submode === 'edit' && (
								<div className="sheet-cell-header">
									<span className="sheet-cell-label">{notesLabel}</span>
									<button
										type="button"
										className="btn-hide-identity-part"
										title="Hide notes"
										aria-label="Hide notes"
										onClick={(e) => {
											e.stopPropagation();
											hideIdentityPart('notes');
										}}
									>
										<X className="size-[1em]" aria-hidden="true" />
									</button>
								</div>
							)}
							{submode === 'edit' ? (
								<textarea
									className="sheet-desc-textarea"
									value={notes}
									onChange={(e) => updateIdentityField('notes', e.target.value)}
									placeholder="Notes..."
									aria-label="Notes"
								/>
							) : notes && nameShown('notes') ? (
								<div className="character-notes-summary">
									<div className="character-notes-body" dangerouslySetInnerHTML={{ __html: renderNotesText(notes) }} />
								</div>
							) : null}
						</div>
					)}
				</div>

				{hasDescBox && (
					<div
						className="sheet-header-desc-box trait-set-box"
						onClick={(e) => {
							e.stopPropagation();
							selectElement(['name']);
						}}
					>
						<div className="sheet-cell-header">
							<label htmlFor={`sheet-header-desc-${character?.id || 'char'}`} className="sheet-cell-label">
								{descriptionLabel}
							</label>
							{submode === 'edit' && (
								<div className="sheet-desc-header-actions">
									<button
										type="button"
										className="sheet-add-portrait-link"
										onClick={(e) => {
											e.stopPropagation();
											selectElement(['name']);
										}}
										title="Edit Character Portrait"
									>
										<Settings className="size-[1em]" aria-hidden="true" />{' '}
										{hasNameSetPortrait ? 'Portrait' : 'Add Portrait'}
									</button>
									<button
										type="button"
										className="btn-hide-identity-part"
										title="Hide description"
										aria-label="Hide description"
										onClick={(e) => {
											e.stopPropagation();
											hideIdentityPart('description');
										}}
									>
										<X className="size-[1em]" aria-hidden="true" />
									</button>
								</div>
							)}
						</div>
						{submode === 'edit' ? (
							<textarea
								id={`sheet-header-desc-${character?.id || 'char'}`}
								name="sheetHeaderDesc"
								className="sheet-desc-textarea"
								value={description}
								onChange={(e) => updateIdentityField('description', e.target.value)}
								placeholder="Description..."
								aria-label="Character description"
								onClick={(e) => e.stopPropagation()}
							/>
						) : !printBlank && description ? (
							<div className="desc-content" dangerouslySetInnerHTML={{ __html: renderText(description) }} />
						) : (
							<div className="desc-blank-area">
								<div className="desc-blank-line" />
								<div className="desc-blank-line" />
							</div>
						)}
						{showNotesFieldInEdit ? (
							<div className="character-notes-summary" onClick={(e) => e.stopPropagation()}>
								<div className="sheet-cell-header">
									<span className="sheet-cell-label">{notesLabel}</span>
									<button
										type="button"
										className="btn-hide-identity-part"
										title="Hide notes"
										aria-label="Hide notes"
										onClick={(e) => {
											e.stopPropagation();
											hideIdentityPart('notes');
										}}
									>
										<X className="size-[1em]" aria-hidden="true" />
									</button>
								</div>
								<textarea
									className="sheet-desc-textarea"
									value={notes}
									onChange={(e) => updateIdentityField('notes', e.target.value)}
									placeholder="Notes..."
									aria-label="Notes"
								/>
							</div>
						) : (
							notes &&
							notes.length > 0 &&
							nameShown('notes') && (
								<div className="character-notes-summary">
									<div className="character-notes-body" dangerouslySetInnerHTML={{ __html: renderNotesText(notes) }} />
								</div>
							)
						)}
					</div>
				)}

				{hasPortraitColumn && (
					<div className="sheet-header-portrait-wrap">
						<input
							ref={portraitInputRef}
							type="file"
							className="sr-only"
							accept="image/*"
							aria-label="Upload character portrait"
							onChange={onPortraitFileChange}
						/>
						{hasNameSetPortrait ? (
							<div
								className="sheet-header-portrait-box has-image"
								role={submode === 'edit' ? 'button' : undefined}
								tabIndex={submode === 'edit' ? 0 : undefined}
								aria-label={submode === 'edit' ? 'Edit character portrait' : undefined}
								onClick={(e) => {
									e.stopPropagation();
									selectElement(['name']);
								}}
								onKeyDown={(e) => {
									if (submode === 'edit' && (e.key === 'Enter' || e.key === ' ')) {
										e.stopPropagation();
										e.preventDefault();
										selectElement(['name']);
									}
								}}
								title={
									submode === 'edit'
										? 'Click to edit character portrait'
										: portrait?.alt || name || 'Character portrait'
								}
							>
								<div className={cn('portrait-small-image', portraitAlignmentClass)} style={portraitGraphicStyle} />
								{submode === 'edit' && (
									<button
										type="button"
										className="btn-remove-header-portrait"
										onClick={(e) => {
											e.stopPropagation();
											clearPortrait();
										}}
										title="Remove portrait"
										aria-label="Remove portrait"
									>
										<Trash2 className="size-[1em]" aria-hidden="true" />
									</button>
								)}
							</div>
						) : (
							showPortraitDropSlot && (
								<div className="sheet-header-portrait-box is-empty-slot">
									<button
										type="button"
										className="btn-upload-portrait-slot"
										onClick={(e) => {
											e.stopPropagation();
											triggerPortraitUpload();
										}}
										aria-label="Upload portrait image"
									>
										<Image className="size-[1.4rem] opacity-75" aria-hidden="true" />
										<span>Portrait</span>
									</button>
									<button
										type="button"
										className="btn-remove-header-portrait"
										onClick={(e) => {
											e.stopPropagation();
											hideIdentityPart('portrait');
										}}
										title="Hide portrait"
										aria-label="Hide portrait"
									>
										<X className="size-[1em]" aria-hidden="true" />
									</button>
								</div>
							)
						)}
						{isCaptionShown && <div className="sheet-portrait-caption">{portraitCaption}</div>}
					</div>
				)}

				{hasCustomNameTraits && (
					<div className="sheet-header-custom-traits" onClick={(e) => e.stopPropagation()}>
						<TraitSetList hideSetActions />
					</div>
				)}

				{submode === 'edit' && (
					<div
						ref={nameActionsRef}
						className="sheet-name-organic-actions preview-button-container"
						onClick={(e) => e.stopPropagation()}
					>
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
									<Plus className="size-[1em]" aria-hidden="true" /> Trait
								</span>
							</button>
							<button
								type="button"
								className={cn('preview-button preview-button-secondary', drawerOpen && 'active')}
								aria-expanded={drawerOpen}
								onClick={(e) => {
									e.stopPropagation();
									onToggleNameParts();
								}}
							>
								<span>
									<Plus className="size-[1em]" aria-hidden="true" /> Set Part
								</span>
							</button>
						</div>
						{drawerOpen && (
							<div className="set-inline-part-drawer name-inline-part-drawer" onClick={(e) => e.stopPropagation()}>
								<div className="inline-add-header">
									<span className="inline-add-title">
										<Settings className="size-[1em]" aria-hidden="true" /> Set Parts
									</span>
									<button
										type="button"
										className="btn-inline-close"
										title="Close"
										aria-label="Close name parts"
										onClick={(e) => {
											e.stopPropagation();
											toggleCanvasPartDrawer(s);
										}}
									>
										<X className="size-[1em]" aria-hidden="true" />
									</button>
								</div>
								<div className="organic-part-chips" role="group" aria-label="Name parts">
									{NAME_QUICK_PARTS.map((part) => {
										const active = isNameIdentityPartActive(part.key);
										return (
											<button
												key={`name-part-${part.key}`}
												type="button"
												className={cn('organic-part-chip', active && 'active')}
												aria-pressed={active}
												onClick={(e) => {
													e.stopPropagation();
													toggleNameIdentityPart(part.key);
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
								</div>
							</div>
						)}
					</div>
				)}
			</div>
		</div>
	);
}

export default TraitSetName;

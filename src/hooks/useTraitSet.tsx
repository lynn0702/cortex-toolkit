import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type ReactNode,
} from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	resolveBorder,
	resolveFrame,
	computeFrameAnchors,
	buildFrameSvgPath,
	normalizeZoom,
	type PortraitFrameShape,
	type TraitArrayMode,
} from '@engine/frame-geometry.ts';
import { resolveFrameColorPresentation } from '@engine/color-palette.ts';
import {
	getView,
	ensureView,
	getRating,
	resolveRating,
	ratingDice,
	setRatingDie,
	resolveHitches,
	rollSeparate,
	keepsExtraDice,
	availableDice,
	getSpentIndices,
	isRated,
	resolveVisibility,
	isHiddenIn,
	hasOutRange,
	rangeTop,
	isOutDie,
	isNameSet,
	isNameIdentitySlotTrait,
	resolveAltRoll,
	resolvePpDelta,
	resolveSubtraitNoun,
	type AltRollOption,
	type Character,
	type Trait,
	type TraitSet,
} from '@engine/model.ts';
import { KNOWN_PARTS, isKnownPart, buildParts, partsGrid, partCellStyle, partsGridStyle } from '@engine/sheet-grid.ts';
import {
	branchSubs,
	getBranchGroups,
	getBranchRole,
	getBranchSide,
	getFlankColumns,
	getImageSetContainerStyle,
	getImageSetGraphicStyle,
	getSetRatingDie,
	hasBranchFlank,
	hasBranchSplit,
	type BranchGroup,
	type BranchSubEntry,
	type RenderedTraitItem,
} from '@engine/trait-set-layout.ts';
import { useCanvasInline } from './useSheetContexts.ts';
import { mergeActiveFallbackSpawn } from './useCuriosityGraph.tsx';
import { useTraitSetPips } from './useTraitSetPips.ts';

export type { BranchGroup, BranchSubEntry, RenderedTraitItem };

export interface StagedDiePayload {
	size: number;
	qty: number;
	source?: string;
	hitches?: number;
	keepsExtra?: number;
	ppDelta?: number;
	ppCommitted?: boolean;
}

export interface TraitSetProps {
	character: Character;
	traitSetID?: number;
	submode?: string | null;
	editing?: unknown[] | null;
	viewY?: number | null;
	printBlank?: boolean;
	onSelectElement: (selector: Array<string | number>) => void;
	onUpdateCharacter: (character: Character) => void;
	onAddTrait: (traitSetID: number) => void;
	onRemoveTrait: (traitSetID: number, traitID: number) => void;
	onRemoveTraitSet: (traitSetID: number) => void;
	onAddDieToRoller: (payload: StagedDiePayload | StagedDiePayload[]) => void;
}

export function isPlayMutableSet(traitSetArg: TraitSet): boolean {
	return characterCurioFunctions.isPlayMutableSet(traitSetArg);
}

const NON_INLINE_BODY_STYLES = new Set([
	'name',
	'curiosity',
	'image',
	'pips',
	'subtrait-columns',
	'die-rows',
	'dice-count',
]);

function locateSetIndex(char: Character, targetSet: TraitSet | undefined, fallbackIdx: number): number {
	if (!Array.isArray(char.traitSets)) return -1;
	if (targetSet) {
		const byRef = char.traitSets.indexOf(targetSet);
		if (byRef !== -1) return byRef;
		if (targetSet.id) {
			const byId = char.traitSets.findIndex((ts) => ts?.id === targetSet.id);
			if (byId !== -1) return byId;
		}
	}
	return char.traitSets[fallbackIdx] ? fallbackIdx : -1;
}

function locateTraitIndex(ts: TraitSet | undefined, trait: Trait | undefined, fallbackIdx?: number | null): number {
	if (!ts || !Array.isArray(ts.traits)) return -1;
	if (typeof fallbackIdx === 'number' && ts.traits[fallbackIdx]) return fallbackIdx;
	if (!trait) return -1;
	const byRef = ts.traits.indexOf(trait);
	if (byRef !== -1) return byRef;
	if (trait._lid) return ts.traits.findIndex((t) => t?._lid === trait._lid);
	return -1;
}

type LocalInlineListener = (sourceId: symbol) => void;
const localInlineListeners = new Set<LocalInlineListener>();

export function notifyLocalInlineOpen(sourceId: symbol): void {
	for (const listener of localInlineListeners) {
		listener(sourceId);
	}
}

export function subscribeLocalInlineOpen(listener: LocalInlineListener): () => void {
	localInlineListeners.add(listener);
	return () => {
		localInlineListeners.delete(listener);
	};
}

export function useTraitSetState(props: TraitSetProps) {
	const propsRef = useRef(props);
	propsRef.current = props;

	const s = props.traitSetID ?? 0;
	const traitSet = props.character?.traitSets?.[s];
	const traitSets = useMemo(() => props.character?.traitSets ?? [], [props.character?.traitSets]);
	const character = props.character;
	const submode = props.submode;
	const editing = props.editing;
	const printBlank = props.printBlank;
	const viewY = props.viewY;

	const canvasInline = useCanvasInline();
	const canvasInlineRef = useRef(canvasInline);
	canvasInlineRef.current = canvasInline;

	const instanceIdRef = useRef<symbol>(Symbol('trait-set-inline'));
	const [activeTrackLabelIndex, setActiveTrackLabelIndex] = useState<number | null>(null);
	const [activePoolAddIndex, setActivePoolAddIndex] = useState<number | null>(null);
	const [openInlineDescTraits, setOpenInlineDescTraits] = useState<Record<string, boolean>>({});
	const [frameToggledOff] = useState(false);
	const [containerWidth, setContainerWidth] = useState<number>(600);

	const clearCanvasInlineBars = useCallback(() => {
		const inline = canvasInlineRef.current;
		inline.setActiveTrait(null);
		inline.setActiveSet(null);
		inline.setActivePartSet(null);
		inline.setActivePartTrait(null);
	}, []);

	useEffect(() => {
		return subscribeLocalInlineOpen((sourceId) => {
			if (sourceId !== instanceIdRef.current) {
				setActiveTrackLabelIndex(null);
				setActivePoolAddIndex(null);
			}
		});
	}, []);

	useEffect(() => {
		if (
			canvasInline.activeTrait !== null ||
			canvasInline.activeSet !== null ||
			canvasInline.activePartSet !== null ||
			canvasInline.activePartTrait !== null ||
			(submode !== 'play' && submode !== 'edit')
		) {
			setActiveTrackLabelIndex(null);
			setActivePoolAddIndex(null);
		}
	}, [
		canvasInline.activeTrait,
		canvasInline.activeSet,
		canvasInline.activePartSet,
		canvasInline.activePartTrait,
		submode,
		character?.id,
	]);

	useEffect(() => {
		if (activeTrackLabelIndex === null && activePoolAddIndex === null) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopImmediatePropagation();
			setActiveTrackLabelIndex(null);
			setActivePoolAddIndex(null);
		};
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target instanceof Element ? event.target : null;
			if (
				activePoolAddIndex !== null &&
				(!target || (!target.closest('.pool-add-picker') && !target.closest('.btn-pool-add-die')))
			) {
				setActivePoolAddIndex(null);
			}
			if (
				activeTrackLabelIndex !== null &&
				(!target || (!target.closest('.track-label-inline-input') && !target.closest('.track-label-chip')))
			) {
				setActiveTrackLabelIndex(null);
			}
		};
		window.addEventListener('keydown', onKeyDown, { capture: true });
		window.addEventListener('pointerdown', onPointerDown, { capture: true });
		return () => {
			window.removeEventListener('keydown', onKeyDown, { capture: true });
			window.removeEventListener('pointerdown', onPointerDown, { capture: true });
		};
	}, [activeTrackLabelIndex, activePoolAddIndex]);

	const resizeObserverRef = useRef<ResizeObserver | null>(null);

	const observeContainer = useCallback((el: HTMLElement | null) => {
		if (resizeObserverRef.current) {
			resizeObserverRef.current.disconnect();
			resizeObserverRef.current = null;
		}
		if (el && typeof ResizeObserver !== 'undefined') {
			const ro = new ResizeObserver((entries) => {
				for (const entry of entries) {
					const cr = entry.contentRect;
					if (cr && cr.width > 0) {
						setContainerWidth(cr.width);
					}
				}
			});
			ro.observe(el);
			resizeObserverRef.current = ro;
		}
	}, []);

	useEffect(() => {
		return () => {
			if (resizeObserverRef.current) {
				resizeObserverRef.current.disconnect();
				resizeObserverRef.current = null;
			}
		};
	}, []);

	const canInlineEditOnCanvas = useCallback((): boolean => {
		const p = propsRef.current;
		const ts = p.character?.traitSets?.[p.traitSetID ?? 0];
		return p.submode === 'edit' || (p.submode === 'play' && Boolean(ts && isPlayMutableSet(ts)));
	}, []);

	const isCanvasTraitActive = useCallback(
		(sArg: number, tIdx: number | null | undefined, zone?: 'name' | 'rating' | 'description'): boolean => {
			if (!canInlineEditOnCanvas() || typeof tIdx !== 'number') return false;
			const cur = canvasInlineRef.current.activeTrait;
			if (!cur || cur[0] !== sArg || cur[1] !== tIdx) return false;
			if (!zone) return true;
			return (canvasInlineRef.current.activeTraitZone ?? 'name') === zone;
		},
		[canInlineEditOnCanvas],
	);

	const toggleCanvasTrait = useCallback(
		(sArg: number, tIdx: number | null | undefined, zone: 'name' | 'rating' | 'description' = 'rating') => {
			if (!canInlineEditOnCanvas() || typeof tIdx !== 'number') return;
			if (isCanvasTraitActive(sArg, tIdx, zone)) {
				canvasInlineRef.current.setActiveTrait(null);
			} else {
				notifyLocalInlineOpen(instanceIdRef.current);
				setActiveTrackLabelIndex(null);
				setActivePoolAddIndex(null);
				canvasInlineRef.current.setActivePartTrait(null);
				canvasInlineRef.current.setActiveTrait([sArg, tIdx], { zone, focusName: zone === 'name' });
			}
		},
		[canInlineEditOnCanvas, isCanvasTraitActive],
	);

	const openCanvasTrait = useCallback(
		(sArg: number, tIdx: number | null | undefined, zone: 'name' | 'rating' | 'description' = 'name') => {
			if (!canInlineEditOnCanvas() || typeof tIdx !== 'number') return;
			if (!isCanvasTraitActive(sArg, tIdx, zone)) {
				notifyLocalInlineOpen(instanceIdRef.current);
				setActiveTrackLabelIndex(null);
				setActivePoolAddIndex(null);
				canvasInlineRef.current.setActiveTrait([sArg, tIdx], { zone, focusName: zone === 'name' });
			}
		},
		[canInlineEditOnCanvas, isCanvasTraitActive],
	);

	const closeCanvasTrait = useCallback(() => {
		canvasInlineRef.current.setActivePartTrait(null);
		canvasInlineRef.current.setActiveTrait(null);
	}, []);

	const isTraitPartMenuOpen = useCallback((sArg: number, tIdx: number | null | undefined): boolean => {
		if (propsRef.current.submode !== 'edit' || typeof tIdx !== 'number') return false;
		const cur = canvasInlineRef.current.activePartTrait;
		return Boolean(cur && cur[0] === sArg && cur[1] === tIdx);
	}, []);

	const toggleTraitPartMenu = useCallback(
		(sArg: number, tIdx: number | null | undefined, triggerEl?: HTMLElement | null) => {
			if (propsRef.current.submode !== 'edit' || typeof tIdx !== 'number') return;
			const opening = !isTraitPartMenuOpen(sArg, tIdx);
			if (opening) {
				notifyLocalInlineOpen(instanceIdRef.current);
				setActiveTrackLabelIndex(null);
				setActivePoolAddIndex(null);
			}
			const targetEl = (triggerEl?.closest?.('.trait') as HTMLElement | null) || triggerEl || null;
			canvasInlineRef.current.setActivePartTrait(opening ? [sArg, tIdx] : null, targetEl);
		},
		[isTraitPartMenuOpen],
	);

	const requestCanvasFocus = useCallback((targetEl?: HTMLElement | null) => {
		canvasInlineRef.current.requestCanvasFocus(targetEl);
	}, []);

	const isCanvasSetActive = useCallback(
		(sArg: number): boolean => {
			if (!canInlineEditOnCanvas()) return false;
			return canvasInlineRef.current.activeSet === sArg;
		},
		[canInlineEditOnCanvas],
	);

	const openCanvasSet = useCallback(
		(sArg: number) => {
			if (!canInlineEditOnCanvas()) return;
			notifyLocalInlineOpen(instanceIdRef.current);
			setActiveTrackLabelIndex(null);
			setActivePoolAddIndex(null);
			canvasInlineRef.current.setActiveSet(sArg);
		},
		[canInlineEditOnCanvas],
	);

	const closeCanvasSet = useCallback(() => {
		canvasInlineRef.current.setActiveSet(null);
	}, []);

	const isInlineTrackLabelOpen = useCallback(
		(tIdx: number | null | undefined): boolean => {
			return (
				(propsRef.current.submode === 'play' || propsRef.current.submode === 'edit') &&
				typeof tIdx === 'number' &&
				activeTrackLabelIndex === tIdx
			);
		},
		[activeTrackLabelIndex],
	);

	const openInlineTrackLabel = useCallback(
		(tIdx: number | null | undefined) => {
			if ((propsRef.current.submode !== 'play' && propsRef.current.submode !== 'edit') || typeof tIdx !== 'number')
				return;
			notifyLocalInlineOpen(instanceIdRef.current);
			clearCanvasInlineBars();
			setActivePoolAddIndex(null);
			setActiveTrackLabelIndex(tIdx);
		},
		[clearCanvasInlineBars],
	);

	const closeInlineTrackLabel = useCallback(() => {
		setActiveTrackLabelIndex(null);
	}, []);

	const isPoolAddOpen = useCallback(
		(tIdx: number | null | undefined): boolean => {
			return (
				(propsRef.current.submode === 'edit' || propsRef.current.submode === 'play') &&
				typeof tIdx === 'number' &&
				activePoolAddIndex === tIdx
			);
		},
		[activePoolAddIndex],
	);

	const togglePoolAdd = useCallback(
		(tIdx: number | null | undefined) => {
			if ((propsRef.current.submode !== 'edit' && propsRef.current.submode !== 'play') || typeof tIdx !== 'number')
				return;
			const next = activePoolAddIndex === tIdx ? null : tIdx;
			setActivePoolAddIndex(next);
			if (next !== null) {
				notifyLocalInlineOpen(instanceIdRef.current);
				clearCanvasInlineBars();
				setActiveTrackLabelIndex(null);
			}
		},
		[activePoolAddIndex, clearCanvasInlineBars],
	);

	const closePoolAdd = useCallback(() => {
		setActivePoolAddIndex(null);
	}, []);

	const isCanvasPartDrawerOpen = useCallback((sArg: number): boolean => {
		if (propsRef.current.submode !== 'edit') return false;
		return canvasInlineRef.current.activePartSet === sArg;
	}, []);

	const toggleCanvasPartDrawer = useCallback(
		(sArg: number) => {
			if (propsRef.current.submode !== 'edit') return;
			const opening = !isCanvasPartDrawerOpen(sArg);
			if (opening) {
				notifyLocalInlineOpen(instanceIdRef.current);
				setActiveTrackLabelIndex(null);
				setActivePoolAddIndex(null);
			}
			canvasInlineRef.current.setActivePartSet(opening ? sArg : null);
		},
		[isCanvasPartDrawerOpen],
	);

	const resolveTraitRating = useCallback((node: unknown, extra?: Array<unknown>) => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
		return resolveRating(node, extra ? [...extra, ts] : [ts]);
	}, []);

	const selectElement = useCallback((selector: Array<string | number | null | undefined>) => {
		propsRef.current.onSelectElement(selector.filter((x): x is string | number => x !== null && x !== undefined));
	}, []);

	const updateCharacter = useCallback((nextCharacter: Character) => {
		const merged = mergeActiveFallbackSpawn(nextCharacter);
		propsRef.current = { ...propsRef.current, character: merged };
		propsRef.current.onUpdateCharacter(merged);
	}, []);

	const addTrait = useCallback((traitSetID: number) => {
		propsRef.current.onAddTrait(traitSetID);
	}, []);

	const removeTrait = useCallback((traitSetID: number, traitID: number) => {
		propsRef.current.onRemoveTrait(traitSetID, traitID);
	}, []);

	const removeTraitSet = useCallback((traitSetID: number) => {
		propsRef.current.onRemoveTraitSet(traitSetID);
	}, []);

	// Orthogonal Border, Portrait Frame & Radial Array
	const resolvedBorder = useMemo(() => resolveBorder(traitSet), [traitSet]);
	const resolvedFrame = useMemo(() => resolveFrame(traitSet), [traitSet]);
	const isFrameForcedOff = false;
	const isFrameActive = Boolean(resolvedFrame) && !frameToggledOff;
	const isPositionalFrameActive = false;

	const traitArrayMode: TraitArrayMode = isFrameActive ? (resolvedFrame?.array ?? 'none') : 'none';
	const portraitFrameShape: PortraitFrameShape =
		!isFrameActive || !resolvedFrame ? 'none' : resolvedFrame.portraitShape;

	const setOwnImageUrl = useMemo(() => {
		const view = getView(traitSet);
		if (view?.style?.body === 'image') return '';
		return resolvedFrame?.image?.url || view?.imageConfig?.url || '';
	}, [traitSet, resolvedFrame]);

	const showPortraitHub =
		!isNameSet(traitSet) &&
		getView(traitSet)?.style?.body !== 'image' &&
		(traitArrayMode !== 'none' || Boolean(setOwnImageUrl) || portraitFrameShape !== 'none');

	const frameSvgPath = useMemo(() => {
		if (!resolvedFrame) return '';
		return buildFrameSvgPath(resolvedFrame);
	}, [resolvedFrame]);

	const frameColorPresentation = useMemo(
		() => resolveFrameColorPresentation(resolvedFrame?.color ?? resolvedBorder?.color),
		[resolvedFrame?.color, resolvedBorder?.color],
	);

	const frameColorClass = useMemo(() => {
		if (frameColorPresentation.unknownToken) {
			console.warn(
				`[frame] Unrecognized color token "${frameColorPresentation.unknownToken}", falling back to "primary"`,
			);
		}
		return frameColorPresentation.className;
	}, [frameColorPresentation]);
	const frameStrokeClass = frameColorClass;

	const traitSetFrameStyle = useMemo<CSSProperties | undefined>(() => {
		const style: Record<string, string> = {};
		const c = frameColorPresentation.customColor;
		if (c) style['--frame-color'] = c;
		const sz = resolvedFrame?.size;
		if (typeof sz === 'number' && sz > 0) {
			style['--portrait-size'] = `${Math.round((sz / 16) * 1000) / 1000}rem`;
		}
		return Object.keys(style).length > 0 ? (style as CSSProperties) : undefined;
	}, [frameColorPresentation.customColor, resolvedFrame?.size]);

	const frameStrokeStyle = useMemo<CSSProperties | undefined>(() => {
		if (!resolvedFrame) return undefined;
		const style: Record<string, string> = {};
		if (frameColorPresentation.customColor) {
			style['--frame-color'] = frameColorPresentation.customColor;
		}
		if (resolvedFrame.stroke) {
			style['--frame-stroke-width'] = resolvedFrame.stroke;
		}
		if (resolvedFrame.dash) {
			style['--frame-stroke-dash'] = resolvedFrame.dash;
		}
		return Object.keys(style).length > 0 ? (style as CSSProperties) : undefined;
	}, [frameColorPresentation.customColor, resolvedFrame]);

	const isTraitShown = useCallback((trait: Trait) => {
		return !isHiddenIn(trait, propsRef.current.submode);
	}, []);

	const getTraitSetSlotCount = useCallback((traitSetArg: TraitSet) => {
		const custom = getView(traitSetArg);
		const bodyStyle = custom?.style?.body;

		const traitsAll = traitSetArg.traits || [];
		const frameCfg = resolveFrame(traitSetArg);
		const hasExplicitRingTraits = traitsAll.some((t: Trait) => Boolean(getView(t)?.ring));
		const isPureRingWithoutImage =
			(frameCfg?.shape === 'ring' || bodyStyle === 'portrait-ring') && !frameCfg?.image?.url && !hasExplicitRingTraits;
		const isName = isNameSet(traitSetArg);
		const listTraitsCount = traitsAll.filter((t: Trait) => {
			if (getView(t)?.part === 'block') return false;
			if (getView(t)?.ring) return false;
			if (isPureRingWithoutImage) return false;
			if (isName && isNameIdentitySlotTrait(t)) return false;
			return true;
		}).length;

		const configured = custom?.reservedSlots;
		if (configured !== undefined && configured !== null && String(configured) !== '') {
			return Math.max(Number(configured) || 0, listTraitsCount);
		}

		return listTraitsCount;
	}, []);

	const createBlankSlotTrait = useCallback((traitSetArg: TraitSet): Trait => {
		const traits: Trait[] = Array.isArray(traitSetArg?.traits)
			? traitSetArg.traits
			: traitSetArg?.traits && typeof traitSetArg.traits === 'object'
				? Object.values(traitSetArg.traits as Record<string, Trait>)
				: [];
		const hasSubtraits = traits.some((t) => characterCurioFunctions.ratedSubtraits(t, traitSetArg).length > 0);
		return {
			name: '',
			description: '',
			traits: hasSubtraits ? [{ name: '' }] : [],
			tags: [],
			custom: {},
		};
	}, []);

	const getRenderedTraits = useCallback(
		(traitSetArg: TraitSet, _sArg?: number) => {
			const existingAll = traitSetArg?.traits || [];
			const frameCfg = resolveFrame(traitSetArg);
			const hasExplicitRingTraits = existingAll.some((t: Trait) => Boolean(getView(t)?.ring));
			const isPureRingWithoutImage =
				(frameCfg?.shape === 'ring' || getView(traitSetArg)?.style?.body === 'portrait-ring') &&
				!frameCfg?.image?.url &&
				!hasExplicitRingTraits;
			const isName = isNameSet(traitSetArg);

			const visible = existingAll
				.map((t: Trait, idx: number) => ({ trait: t, originalIndex: idx, isPlaceholder: false }))
				.filter(({ trait }: { trait: Trait }) => {
					if (getView(trait)?.part === 'block') return false;
					if (getView(trait)?.ring) return false;
					if (isPureRingWithoutImage) return false;
					if (isName && isNameIdentitySlotTrait(trait)) return false;
					return isTraitShown(trait);
				});

			if (propsRef.current.printBlank) {
				const targetCount = getTraitSetSlotCount(traitSetArg);
				const list: RenderedTraitItem[] = [];
				for (let i = 0; i < targetCount; i++) {
					if (i < visible.length) {
						list.push(visible[i]);
					} else {
						list.push({ trait: createBlankSlotTrait(traitSetArg), originalIndex: null, isPlaceholder: true });
					}
				}
				return list;
			}

			const targetCount = Math.max(getTraitSetSlotCount(traitSetArg), visible.length);
			const list: RenderedTraitItem[] = [...visible];
			for (let i = visible.length; i < targetCount; i++) {
				list.push({ trait: createBlankSlotTrait(traitSetArg), originalIndex: null, isPlaceholder: true });
			}
			return list;
		},
		[createBlankSlotTrait, getTraitSetSlotCount, isTraitShown],
	);

	const frameAnchors = useMemo(() => {
		if (!isPositionalFrameActive || !resolvedFrame || !traitSet) return [];
		const rendered = getRenderedTraits(traitSet, s);
		return computeFrameAnchors(rendered.length, resolvedFrame);
	}, [isPositionalFrameActive, resolvedFrame, traitSet, getRenderedTraits, s]);

	const getTraitAnchorStyle = useCallback((_t: number): Record<string, string> | undefined => undefined, []);
	const getTraitNameAnchorStyle = useCallback((_t: number): Record<string, string> | undefined => undefined, []);
	const getTraitAnchorDock = useCallback((_t: number): string | undefined => undefined, []);
	const getTraitAnchorHemisphere = useCallback((_t: number): 'top' | 'bottom' | 'center' | undefined => undefined, []);

	const effectiveImageUrl = setOwnImageUrl;

	const effectiveAlignment = useMemo(() => {
		const fAlign = resolvedFrame?.image?.alignment;
		const sAlign = getView(traitSet)?.imageConfig?.alignment;
		return fAlign || sAlign || 'center';
	}, [resolvedFrame, traitSet]);

	const effectiveZoom = useMemo(() => {
		const fZoom = normalizeZoom(resolvedFrame?.image?.zoom);
		if (typeof fZoom === 'number') return fZoom;
		const sZoom = normalizeZoom(getView(traitSet)?.imageConfig?.zoom);
		if (typeof sZoom === 'number') return sZoom;
		return 1;
	}, [resolvedFrame, traitSet]);

	const effectivePortraitStyle = useMemo<CSSProperties | undefined>(() => {
		if (!effectiveImageUrl) return undefined;
		const zoom = effectiveZoom;
		const bgSize = zoom !== 1 ? `${Math.round(zoom * 100)}%` : 'cover';
		return {
			backgroundImage: `url(${characterCurioFunctions.safeImageUrl(effectiveImageUrl)})`,
			backgroundSize: bgSize,
		};
	}, [effectiveImageUrl, effectiveZoom]);

	const getTraitSetLabel = useCallback((traitSetArg: TraitSet, key: string) => {
		const labels = getView(traitSetArg)?.labels;
		if (labels && typeof labels[key] === 'string') {
			return labels[key];
		}
		const style = getView(traitSetArg)?.style?.body;
		return characterCurioFunctions.labelDefaultForStyle(style, key);
	}, []);

	const isSelected = useCallback((selector: unknown[]) => {
		return characterCurioFunctions.arraysMatch(propsRef.current.editing, selector);
	}, []);

	const renderText = useCallback((text: unknown) => {
		return characterCurioFunctions.renderText(text);
	}, []);

	const renderNotesText = useCallback((text: unknown) => {
		if (!text) return '';
		return characterCurioFunctions.renderMarkdown(text);
	}, []);

	// Trait-part layout (view.parts), or null for flex rows.
	// Unknown part names never reach the grid: validation rejects them.
	const getParts = useCallback((traitSetArg: TraitSet) => {
		const raw = getView(traitSetArg)?.parts;
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
		if (Object.keys(raw).length === 0) return {};
		const known = Object.keys(raw).filter((k) => isKnownPart(k));
		if (!known.length) return null;
		const parts: Record<
			string,
			{
				left: string;
				top: number;
				width: string;
				height: number;
				marker?: string;
				ratingType?: string;
				range?: number[];
			}
		> = { ...raw };

		let pipChildNoun = '';
		if (Array.isArray(traitSetArg?.traits)) {
			for (const t of traitSetArg.traits) {
				if (!Array.isArray(t?.traits)) continue;
				const match = t.traits.find((sub) => resolveRating(sub, [t, traitSetArg])?.type === 'Pip');
				if (match) {
					pipChildNoun = String(match.noun || match.name || 'Pip').trim() || 'Pip';
					break;
				}
			}
		}

		const hasExistingChildPart = Object.keys(parts).some((k) => k.startsWith('child:') || k.startsWith('child_'));

		if (
			pipChildNoun &&
			parts.name &&
			parts.rating &&
			Number(parts.name.top || 0) === 0 &&
			Number(parts.rating.top || 0) === 0 &&
			!hasExistingChildPart
		) {
			let nextTop = 1;
			for (const k of Object.keys(parts)) {
				if (k === 'name' || k === 'rating') continue;
				const top = Number(parts[k]?.top);
				if (Number.isInteger(top) && top >= 1) {
					parts[k] = { ...parts[k], top: top + 1 };
					nextTop = Math.max(nextTop, top + 2);
				}
			}
			parts.name = { ...parts.name, left: '0%', top: 0, width: '40%', height: 1 };
			parts[`child:${pipChildNoun}:rating`] = { left: '40%', top: 0, width: '10%', height: 1 };
			parts.rating = { ...parts.rating, left: '50%', top: 0, width: '50%', height: 1 };
			parts[`child:${pipChildNoun}:label`] = { left: '0%', top: nextTop, width: '100%', height: 1 };
		}
		return parts;
	}, []);

	const getRatingPlacement = useCallback(
		(traitSetArg: TraitSet) => {
			const parts = getParts(traitSetArg);
			if (parts && parts.rating) {
				const rTop = Number(parts.rating.top) || 0;
				const nTop = parts.name ? Number(parts.name.top) || 0 : 0;
				if (rTop === 0 && nTop === 0) return 'inline';
				if (rTop === 0) return 'above';
				return 'below';
			}
			if (parts) return 'none';
			return 'inline';
		},
		[getParts],
	);

	const getRatingDisplay = useCallback((traitSetArg: TraitSet | null | undefined): 'track' | 'rating' => {
		const raw =
			(traitSetArg as { ratingDisplay?: unknown } | null | undefined)?.ratingDisplay ||
			getView(traitSetArg)?.ratingDisplay;
		return raw === 'track' ? 'track' : 'rating';
	}, []);

	const partsGridFor = useCallback(
		(traitSetArg: TraitSet) => {
			const parts = getParts(traitSetArg);
			if (!parts) return null;
			return partsGrid(parts);
		},
		[getParts],
	);

	const isPartsInline = useCallback(
		(traitSetArg: TraitSet) => {
			const grid = partsGridFor(traitSetArg);
			const name = grid?.cells?.name;
			const rating = grid?.cells?.rating;
			return Boolean(grid && name && rating && name.row === 1 && rating.row === 1);
		},
		[partsGridFor],
	);

	const getPipChild = useCallback(
		(node: unknown): Trait | undefined => {
			if (!node || typeof node !== 'object') return undefined;
			const subs = (node as { traits?: Trait[] }).traits;
			if (!Array.isArray(subs)) return undefined;
			return subs.find((ch) => {
				if (!ch || typeof ch !== 'object') return false;
				const r = resolveTraitRating(ch, [node]);
				return Boolean(r && r.type === 'Pip');
			});
		},
		[resolveTraitRating],
	);

	const isChildPipFilled = useCallback(
		(node: unknown): boolean => {
			const child = getPipChild(node);
			const r = child ? resolveTraitRating(child, [node]) : undefined;
			return Boolean(r?.type === 'Pip' && r.value?.[0] === true);
		},
		[getPipChild, resolveTraitRating],
	);

	const getTraitSetClasses = useCallback(
		(traitSetArg: TraitSet) => {
			const classes: Record<string, boolean> = { 'trait-set': true };

			const bodyStyle = getView(traitSetArg)?.style?.body || (isNameSet(traitSetArg) ? 'name' : 'default');
			classes['trait-set-style-' + bodyStyle] = true;

			if (bodyStyle === 'subtrait-columns' && getView(traitSetArg)?.branchArrows === false) {
				classes['hide-branch-arrows'] = true;
			}

			const ratingPos = getRatingPlacement(traitSetArg);
			if (ratingPos && ratingPos !== 'inline') {
				classes['rating-pos-' + ratingPos] = true;
			}

			const hasPip = Array.isArray(traitSetArg?.traits) && traitSetArg.traits.some((t) => getPipChild(t) !== undefined);
			if (hasPip) {
				classes['trait-set-pip-mode'] = true;
			}

			const hasCounter = (Array.isArray(traitSetArg?.traits) ? traitSetArg.traits : []).some(
				(t) => resolveRating(t, [traitSetArg])?.type === 'Counter',
			);
			if (hasCounter) {
				classes['trait-set-has-counter'] = true;
			}

			const traits: Trait[] = Array.isArray(traitSetArg?.traits)
				? traitSetArg.traits
				: traitSetArg?.traits
					? Object.values(traitSetArg.traits as Record<string, Trait>)
					: [];
			if (traits.some((t) => typeof t?.description === 'string' && t.description.trim().length > 0)) {
				classes['trait-set-has-feature-description'] = true;
			}

			const ctk = getView(traitSetArg);
			if (ctk?.header === 'top') {
				classes['trait-set-header-top'] = true;
			} else if (ctk?.header === 'bottom') {
				classes['trait-set-header-bottom'] = true;
			} else if (ctk?.header === 'none') {
				classes['trait-set-header-none'] = true;
			}
			const borderCfg = resolveBorder(traitSetArg);
			if (
				borderCfg.shape === 'none' ||
				borderCfg.shape === 'line' ||
				(borderCfg.shape === 'block' && borderCfg.explicit)
			) {
				classes['trait-set-borderless'] = true;
			}
			if ((ctk?.pips as unknown) === false) {
				classes['trait-set-no-pips'] = true;
			}

			const frameCfg = resolveFrame(traitSetArg);
			const pos = frameCfg?.position || (ctk?.portraitPosition as string);
			if (pos) {
				classes['portrait-pos-' + pos] = true;
			}

			const align = ctk?.headerAlign;
			classes['trait-set-header-align-' + (align === 'center' || align === 'right' ? align : 'left')] = true;

			if (ctk?.verticalAlign === 'center') {
				classes['trait-set-valign-center'] = true;
			} else if (ctk?.verticalAlign === 'bottom') {
				classes['trait-set-valign-bottom'] = true;
			}

			const vis = resolveVisibility(traitSetArg);
			if (vis === 'play-only') classes['trait-set-play-only'] = true;
			if (vis === 'editor-only') classes['trait-set-editor-only'] = true;

			const hasArray = Boolean(frameCfg && frameCfg.array !== 'none');
			const hasPortrait =
				!isNameSet(traitSetArg) &&
				ctk?.style?.body !== 'image' &&
				(hasArray ||
					Boolean(frameCfg?.image?.url || ctk?.imageConfig?.url) ||
					Boolean(frameCfg && frameCfg.portraitShape !== 'none'));
			if (hasPortrait) {
				classes['trait-set-has-portrait'] = true;
			}

			if (borderCfg.explicit && (borderCfg.shape === 'block' || borderCfg.shape === 'line')) {
				classes['trait-set-framed'] = true;
				classes['trait-set-frame-' + borderCfg.shape] = true;
			} else if (hasArray) {
				classes['trait-set-framed'] = true;
				classes['trait-set-frame-' + frameCfg!.array] = true;
			} else if (hasPortrait && frameCfg?.portraitShape && frameCfg.portraitShape !== 'none') {
				classes['trait-set-framed'] = true;
			}

			if (borderCfg.explicit || frameCfg) {
				const cRes = resolveFrameColorPresentation(frameCfg?.color ?? borderCfg.color);
				classes[cRes.className] = true;
			}

			return classes;
		},
		[getPipChild, getRatingPlacement],
	);

	const togglePip = useCallback(
		(sArg: number, t: number | null | undefined, traitArg?: Trait) => {
			const p = propsRef.current;
			if (p.submode === 'print') return;
			const nextChar = structuredClone(p.character);
			const nextSet = nextChar.traitSets?.[sArg];
			if (!nextSet) return;
			const origSet = p.character?.traitSets?.[sArg];
			const tIdx = locateTraitIndex(origSet, traitArg, t);
			const targetTrait = tIdx !== -1 ? nextSet.traits?.[tIdx] : undefined;
			if (!targetTrait) return;

			let child = targetTrait.traits?.find((ch) => {
				if (!ch || typeof ch !== 'object') return false;
				const r = resolveRating(ch, [targetTrait, nextSet]);
				return Boolean(r && r.type === 'Pip');
			});
			if (!child) {
				if (!Array.isArray(targetTrait.traits)) targetTrait.traits = [];
				child = {
					name: '',
					description: '',
					tags: [],
					rating: { type: 'Pip', value: [false] },
					traits: [],
					view: {},
				};
				targetTrait.traits.push(child);
			}
			if (!child.rating || child.rating.type !== 'Pip') {
				child.rating = { type: 'Pip', value: [false] };
			}
			if (!Array.isArray(child.rating.value) || child.rating.value.length === 0) {
				child.rating.value = [false];
			}
			child.rating.value[0] = !child.rating.value[0];
			updateCharacter(nextChar);
		},
		[updateCharacter],
	);

	const canEditChildOnSheet = useCallback((trait: unknown, traitSetArg: unknown): boolean => {
		if (propsRef.current.submode === 'print') return false;
		return Boolean(
			getView(trait)?.editableOnSheet || getView(traitSetArg)?.editableOnSheet || getView(traitSetArg)?.playMutable,
		);
	}, []);

	const setPipChildName = useCallback(
		(trait: Trait, val: string) => {
			const p = propsRef.current;
			const nextChar = structuredClone(p.character);
			const setIdx = locateSetIndex(p.character, p.character?.traitSets?.[p.traitSetID ?? 0], p.traitSetID ?? 0);
			if (setIdx === -1) return;
			const origSet = p.character.traitSets[setIdx];
			const tIdx = locateTraitIndex(origSet, trait);
			const nextSet = nextChar.traitSets[setIdx];
			const targetTrait = tIdx !== -1 ? nextSet?.traits?.[tIdx] : undefined;
			if (!targetTrait) return;

			let child = targetTrait.traits?.find((ch) => {
				if (!ch || typeof ch !== 'object') return false;
				const r = resolveRating(ch, [targetTrait, nextSet]);
				return Boolean(r && r.type === 'Pip');
			});
			if (child) {
				child.name = val;
			} else {
				if (!Array.isArray(targetTrait.traits)) targetTrait.traits = [];
				child = {
					name: val,
					description: '',
					tags: [],
					rating: { type: 'Pip', value: [false] },
					traits: [],
					view: {},
				};
				targetTrait.traits.push(child);
			}
			updateCharacter(nextChar);
		},
		[updateCharacter],
	);

	const getCounterLabel = useCallback((traitSetArg: TraitSet): string => {
		const fromLabels = (getView(traitSetArg)?.labels as Record<string, unknown> | undefined)?.counter;
		return typeof fromLabels === 'string' ? fromLabels : '';
	}, []);

	const getTraitCounter = useCallback(
		(trait: Trait): number | '' => {
			const direct = resolveTraitRating(trait);
			if (direct?.type === 'Counter') {
				const val = direct.value?.[0];
				return typeof val === 'number' ? val : 0;
			}
			if (Array.isArray(trait?.traits)) {
				for (const c of trait.traits) {
					const cr = resolveTraitRating(c, [trait]);
					if (cr?.type === 'Counter') {
						const val = cr.value?.[0];
						return typeof val === 'number' ? val : 0;
					}
				}
			}
			return '';
		},
		[resolveTraitRating],
	);

	const hasTraitCounter = useCallback((trait: Trait): boolean => getTraitCounter(trait) !== '', [getTraitCounter]);

	const renderDieValue = useCallback((value: number, isActive = true) => {
		return characterCurioFunctions.renderDieconSVG(
			value,
			isActive,
			'',
			getView(propsRef.current.character)?.diceConfig,
		);
	}, []);

	const getTraitClasses = useCallback((trait: Trait) => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
		const classes: Record<string, boolean> = { trait: true };
		if (trait?.description?.length) classes['trait-has-description'] = true;
		if (characterCurioFunctions.blockChildren(trait, ts).length) classes['trait-has-sfx'] = true;
		if (characterCurioFunctions.ratedSubtraits(trait, ts).length) classes['trait-has-subtraits'] = true;
		const vis = resolveVisibility(trait);
		if (vis === 'play-only') classes['trait-play-only'] = true;
		if (vis === 'editor-only') classes['trait-editor-only'] = true;
		return classes;
	}, []);

	const canEditTraitInlineOnCanvas = useCallback(
		(set: TraitSet | null | undefined, trait: Trait | null | undefined): boolean => {
			if (!set || !trait) return false;
			const bodyStyle = getView(set)?.style?.body;
			if (bodyStyle && NON_INLINE_BODY_STYLES.has(bodyStyle)) return false;
			if (getRatingPlacement(set) === 'above') return false;
			if (getPipChild(trait)) return false;
			return true;
		},
		[getPipChild, getRatingPlacement],
	);

	const fillPlaceholder = useCallback(
		(sArg: number, opts?: { initialDie?: number | null; openZone?: 'name' | 'rating' }) => {
			const p = propsRef.current;
			if (!p.character?.traitSets?.[sArg]) return;
			const nextChar = structuredClone(p.character);
			const set = nextChar.traitSets[sArg];
			if (!set) return;
			if (!Array.isArray(set.traits)) set.traits = [];
			const nextSlot = createBlankSlotTrait(set);
			const setR = getRating(set);
			const body = getView(set)?.style?.body;
			const hasRatingPlacement = getRatingPlacement(set) !== 'none';
			const scale = characterCurioFunctions.getTraitSetRatings(set);
			const defaultDie = scale.includes(8) ? 8 : scale[0] || 8;
			const requestedDie =
				typeof opts?.initialDie === 'number' && opts.initialDie > 0 && scale.includes(opts.initialDie)
					? opts.initialDie
					: null;

			if ((set as { rating?: unknown }).rating === null || body === 'list' || !hasRatingPlacement) {
				delete nextSlot.rating;
			} else if (setR?.type === 'Pip') {
				nextSlot.rating = { type: 'Pip', value: [false] };
			} else if (setR?.type === 'Counter') {
				nextSlot.rating = { type: 'Counter', value: [typeof setR.value?.[0] === 'number' ? setR.value[0] : 0] };
			} else if (setR?.type === 'Dice' || body === 'dice-count') {
				const setDice = ratingDice(setR);
				const chosen = requestedDie ? [requestedDie] : setDice.length ? [...setDice] : [defaultDie, defaultDie];
				nextSlot.rating = { type: 'Dice', value: chosen };
				if (set.pool === true) nextSlot.pool = true;
				if (body === 'dice-count') ensureView(nextSlot).poolCount = chosen.length;
			} else if (requestedDie !== null) {
				nextSlot.rating = { type: 'Die', value: [requestedDie] };
			} else if (!setR || ratingDice(setR).length === 0) {
				nextSlot.rating = { type: 'Die', value: [defaultDie] };
			}

			set.traits.push(nextSlot);
			const newIdx = set.traits.length - 1;
			updateCharacter(nextChar);
			const zone = opts?.openZone ?? 'name';
			if (p.submode === 'play' && isPlayMutableSet(set)) {
				canvasInlineRef.current.setActiveTrait([Number(sArg), newIdx], { zone, focusName: zone === 'name' });
			} else if (p.submode === 'edit' && (zone === 'rating' || canEditTraitInlineOnCanvas(set, nextSlot))) {
				if (zone === 'rating' && body && NON_INLINE_BODY_STYLES.has(body)) {
					selectElement(['trait', sArg, newIdx]);
				} else {
					canvasInlineRef.current.setActiveTrait([Number(sArg), newIdx], { zone, focusName: zone === 'name' });
				}
			} else {
				selectElement(['trait', sArg, newIdx]);
			}
		},
		[canEditTraitInlineOnCanvas, createBlankSlotTrait, getRatingPlacement, selectElement, updateCharacter],
	);

	const openTraitAt = useCallback(
		(sArg: number, item: RenderedTraitItem | null | undefined) => {
			const p = propsRef.current;
			const ts = p.character?.traitSets?.[p.traitSetID ?? 0];
			if (!item) return;
			if (item.isPlaceholder) {
				if (p.submode === 'play' && (!ts || !isPlayMutableSet(ts))) {
					return;
				}
				fillPlaceholder(sArg);
				return;
			}
			if (p.submode === 'play' && ts && isPlayMutableSet(ts)) {
				if (typeof item.originalIndex === 'number') {
					canvasInlineRef.current.setActiveTrait([Number(sArg), item.originalIndex], { focusName: true });
				}
				return;
			}
			if (
				p.submode === 'edit' &&
				!p.printBlank &&
				typeof item.originalIndex === 'number' &&
				canEditTraitInlineOnCanvas(ts, item.trait)
			) {
				canvasInlineRef.current.setActiveTrait([Number(sArg), item.originalIndex], { focusName: true });
				return;
			}
			selectElement(['trait', sArg, item.originalIndex]);
		},
		[canEditTraitInlineOnCanvas, fillPlaceholder, selectElement],
	);

	const isFixedSystemTrait = useCallback((traitSetArg: TraitSet, trait: Trait) => {
		if (!trait || !trait.name) return false;
		if (getView(trait)?.prompt) return false;
		const name = trait.name.trim();
		if (characterCurioFunctions.isFixedTraitNamesSet(traitSetArg)) {
			return true;
		}
		const templateId = getView(propsRef.current.character)?.template;
		if (templateId) {
			type TemplateLike = {
				id?: unknown;
				title?: unknown;
				template?: unknown;
				name?: unknown;
				isTemplate?: unknown;
				sets?: Record<string, { traits?: Record<string, unknown> }>;
			};
			const win = window as unknown as {
				characterCurioStorage?: { loadData?: () => { templates?: TemplateLike[]; characters?: TemplateLike[] } | null };
				characterCurioLibraryTemplates?: TemplateLike[];
			};
			let tpl: TemplateLike | null = null;
			try {
				if (typeof win?.characterCurioStorage?.loadData === 'function') {
					const data = win.characterCurioStorage.loadData();
					if (data) {
						const localTemplates = data.templates || [];
						const localChars = data.characters || [];
						tpl =
							localTemplates.find(
								(t) =>
									t.id === templateId || t.title === templateId || t.template === templateId || t.name === templateId,
							) ||
							localChars.find(
								(c) => (c.isTemplate || c.id === templateId) && (c.id === templateId || c.name === templateId),
							) ||
							null;
					}
				}
			} catch {
				// ignore storage probe errors
			}
			if (!tpl && typeof win?.characterCurioLibraryTemplates !== 'undefined') {
				const tpls = win.characterCurioLibraryTemplates;
				if (Array.isArray(tpls)) {
					tpl = tpls.find((t) => t.id === templateId || t.title === templateId || t.template === templateId) || null;
				}
			}
			if (tpl?.sets) {
				for (const sKey of Object.keys(tpl.sets)) {
					const setDef = tpl.sets[sKey];
					if (setDef?.traits && Object.hasOwn(setDef.traits, name)) return true;
				}
			}
		}
		return false;
	}, []);

	const renderDieValueForPrint = useCallback((size: number | null | undefined, isActive = false) => {
		const isFilled = propsRef.current.printBlank ? false : Boolean(isActive);
		return characterCurioFunctions.renderDieconSVG(
			size || 0,
			isFilled,
			'',
			getView(propsRef.current.character)?.diceConfig,
		);
	}, []);

	const getTraitSetRatings = useCallback((traitSetArg: TraitSet) => {
		return characterCurioFunctions.getTraitSetRatings(traitSetArg);
	}, []);

	const getSubtraitRatings = useCallback((traitSetArg: TraitSet) => {
		return characterCurioFunctions.getSubtraitRatings(traitSetArg);
	}, []);

	const getTraitDice = useCallback((trait: Trait) => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
		return characterCurioFunctions.getTraitDice(trait, [ts]);
	}, []);

	const getSubtraitAt = useCallback((trait: Trait, index: number) => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
		return characterCurioFunctions.ratedSubtraits(trait, ts)[index] || null;
	}, []);

	const getSubtraitSlotRatings = useCallback((traitSetArg: TraitSet, slot: number) => {
		return characterCurioFunctions.getSubtraitSlotRatings(traitSetArg, slot);
	}, []);

	const nodePool = useCallback((node: unknown): boolean | undefined => {
		const n = (node && typeof node === 'object' ? node : undefined) as { pool?: unknown } | undefined;
		if (n && typeof n.pool === 'boolean') return n.pool;
		return undefined;
	}, []);

	const isPoolSet = useCallback((traitSetArg: TraitSet) => nodePool(traitSetArg) === true, [nodePool]);

	const isDieSpent = useCallback((trait: Trait, index: number) => {
		const spent = getView(trait)?.spentDice;
		return Array.isArray(spent) && spent.includes(index);
	}, []);

	const toggleDieSpentInPlay = useCallback(
		(sArg: number, t: number | null | undefined, index: number) => {
			if (typeof t !== 'number') return;
			const p = propsRef.current;
			if (!p.character?.traitSets?.[sArg]?.traits?.[t]) return;
			const nextChar = structuredClone(p.character);
			const targetTrait = nextChar.traitSets[sArg].traits[t];
			const view = ensureView(targetTrait);
			if (!Array.isArray(view.spentDice)) {
				view.spentDice = [];
			}
			const spentList = view.spentDice;
			const idx = spentList.indexOf(index);
			if (idx !== -1) {
				spentList.splice(idx, 1);
			} else {
				spentList.push(index);
			}
			updateCharacter(nextChar);
		},
		[updateCharacter],
	);

	const stagesWholePool = useCallback(
		(trait: Trait, traitSetArg: TraitSet) => {
			return (nodePool(trait) ?? nodePool(traitSetArg)) === true;
		},
		[nodePool],
	);

	const stageTraitDice = useCallback((trait: Trait, traitSetArg: TraitSet) => {
		const dice = availableDice(trait, [traitSetArg]);
		if (!dice.length) return [];
		const hitches = resolveHitches(trait, [traitSetArg]);
		const keep = keepsExtraDice(trait);
		return dice.map((size: number) => ({
			size,
			qty: 1,
			source: trait.name,
			hitches,
			keepsExtra: keep,
		}));
	}, []);

	const handleDieClick = useCallback(
		(
			trait: Trait,
			dieSize: number,
			dIdx: number,
			traitSetArg: TraitSet,
			sArg: number,
			t: number | null | undefined,
		) => {
			const p = propsRef.current;
			if (p.submode === 'play') {
				if (isDieSpent(trait, dIdx)) {
					toggleDieSpentInPlay(sArg, t, dIdx);
					return;
				}
				if (stagesWholePool(trait, traitSetArg)) {
					const staged = stageTraitDice(trait, traitSetArg);
					if (!staged.length) return;
					p.onAddDieToRoller(staged);
					return;
				}
				p.onAddDieToRoller({
					size: dieSize,
					qty: 1,
					source: trait.name,
					hitches: resolveHitches(trait, [traitSetArg]),
				});
			} else if (p.submode === 'edit') {
				toggleCanvasTrait(Number(sArg), typeof t === 'number' ? t : null);
			} else {
				selectElement(['trait', sArg, t]);
			}
		},
		[isDieSpent, selectElement, stageTraitDice, stagesWholePool, toggleCanvasTrait, toggleDieSpentInPlay],
	);

	const stageSetDie = useCallback((dieSize: number, sourceName?: string) => {
		const p = propsRef.current;
		const ts = p.character?.traitSets?.[p.traitSetID ?? 0];
		if (p.submode !== 'play' || !dieSize) return;
		p.onAddDieToRoller({
			size: dieSize,
			qty: 1,
			source: sourceName || ts?.name || 'Sheet',
			hitches: resolveHitches(ts),
			ppDelta: 0,
		});
	}, []);

	const stepTraitCounter = useCallback(
		(trait: Trait, traitSetArg: TraitSet, delta: number) => {
			const p = propsRef.current;
			if (p.submode === 'print' || !trait) return;
			const resolved = resolveRating(trait, [traitSetArg]);
			if (resolved?.type !== 'Counter') return;
			const bounds =
				Array.isArray(resolved.range) && resolved.range.length >= 2
					? [Number(resolved.range[0]) || 0, Number(resolved.range[1]) || 20]
					: [0, 20];
			const lo = Math.min(bounds[0], bounds[1]);
			const hi = Math.max(bounds[0], bounds[1]);
			const cur = typeof resolved.value?.[0] === 'number' ? (resolved.value[0] as number) : lo;
			const next = Math.max(lo, Math.min(hi, cur + delta));

			const setIdx = locateSetIndex(p.character, traitSetArg, p.traitSetID ?? 0);
			if (setIdx === -1) return;
			const tIdx = locateTraitIndex(p.character.traitSets[setIdx], trait);
			if (tIdx === -1) return;

			const nextChar = structuredClone(p.character);
			const targetTrait = nextChar.traitSets[setIdx].traits[tIdx];
			targetTrait.rating = {
				type: 'Counter',
				value: [next],
				range: [lo, hi],
			};
			updateCharacter(nextChar);
		},
		[updateCharacter],
	);

	const seedSetParts = useCallback(
		(ts: TraitSet): Record<string, Record<string, unknown>> => {
			const view = ensureView(ts);
			if (
				view.parts &&
				typeof view.parts === 'object' &&
				!Array.isArray(view.parts) &&
				Object.keys(view.parts).length
			) {
				return view.parts as unknown as Record<string, Record<string, unknown>>;
			}
			const scale = characterCurioFunctions.getTraitSetRatings(ts);
			const trackOn = characterCurioFunctions.hasTrackPart(ts);
			const tScale = characterCurioFunctions.getTrackScale(ts);
			const traits = Array.isArray(ts?.traits) ? ts.traits : [];
			const hasDesc = traits.some((t) => typeof t?.description === 'string' && t.description.trim().length > 0);
			const hasSfx = traits.some((t) => characterCurioFunctions.blockChildren(t, ts).length > 0);
			const hasSub = traits.some((t) => characterCurioFunctions.ratedSubtraits(t, ts).length > 0);
			view.parts = buildParts({
				rating: getRatingPlacement(ts) as 'inline' | 'above' | 'below' | 'none',
				ratingDice: getRatingDisplay(ts) === 'rating' ? 1 : scale.length || 5,
				trackDice: trackOn ? tScale.length || 5 : 0,
				description: hasDesc,
				block: hasSfx,
				subtraits: hasSub,
			}) as unknown as typeof view.parts;
			return view.parts as unknown as Record<string, Record<string, unknown>>;
		},
		[getRatingDisplay, getRatingPlacement],
	);

	const isSetPartActive = useCallback(
		(partKey: 'description' | 'block' | 'track' | 'badge', tsArg?: TraitSet): boolean => {
			const p = propsRef.current;
			const ts = tsArg ?? p.character?.traitSets?.[p.traitSetID ?? 0];
			if (!ts) return false;
			if (partKey === 'track') return characterCurioFunctions.hasTrackPart(ts);
			const raw = getView(ts)?.parts as Record<string, unknown> | undefined;
			if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
				return Boolean(raw[partKey]);
			}
			const traits = Array.isArray(ts.traits) ? ts.traits : [];
			if (partKey === 'description') {
				return traits.some((t) => typeof t?.description === 'string' && t.description.trim().length > 0);
			}
			if (partKey === 'block') {
				return traits.some((t) => characterCurioFunctions.blockChildren(t, ts).length > 0);
			}
			return false;
		},
		[],
	);

	const toggleSetPart = useCallback(
		(partKey: 'description' | 'block' | 'track' | 'badge', tsArg?: TraitSet) => {
			const p = propsRef.current;
			const setIdx = locateSetIndex(p.character, tsArg, p.traitSetID ?? 0);
			if (setIdx === -1) return;
			const nextChar = structuredClone(p.character);
			const ts = nextChar.traitSets[setIdx];
			if (!ts) return;
			const cells = seedSetParts(ts);
			if (partKey === 'track') {
				if (characterCurioFunctions.hasTrackPart(ts)) {
					delete cells.trackLabel;
					delete cells.track;
				} else {
					const maxTop = Object.values(cells).reduce((m: number, c) => Math.max(m, Number(c?.top) || 0), -1);
					const tScale = characterCurioFunctions.getTrackScale(ts);
					cells.trackLabel = { left: '0%', top: maxTop + 1, width: '35%', height: 1, marker: 'L' };
					cells.track = {
						left: '35%',
						top: maxTop + 1,
						width: '65%',
						height: 1,
						ratingType: 'Die',
						range: tScale.length ? tScale : [4, 6, 8, 10, 12],
					};
				}
				updateCharacter(nextChar);
				return;
			}
			if (cells[partKey]) {
				if (Object.keys(cells).length > 1) {
					delete cells[partKey];
					updateCharacter(nextChar);
				}
				return;
			}
			const maxTop = Object.values(cells).reduce((m: number, c) => Math.max(m, Number(c?.top) || 0), -1);
			cells[partKey] = {
				left: '0%',
				top: maxTop + 1,
				width: '100%',
				height: 1,
				marker: partKey === 'badge' ? 'L' : 'T',
			};
			updateCharacter(nextChar);
		},
		[seedSetParts, updateCharacter],
	);

	const traitPartKeyId = useCallback((trait: Trait, tIdx: number | null | undefined): string => {
		const lid = trait?._lid;
		return lid ? String(lid) : `${propsRef.current.traitSetID ?? 0}:${tIdx ?? 'p'}`;
	}, []);

	const isTraitDescInlineOpen = useCallback(
		(trait: Trait, tIdx: number | null | undefined): boolean => {
			return Boolean(openInlineDescTraits[traitPartKeyId(trait, tIdx)]);
		},
		[openInlineDescTraits, traitPartKeyId],
	);

	const ensureExplicitPartCell = useCallback(
		(ts: TraitSet, partKey: 'description' | 'block' | 'subtraits' | 'badge') => {
			const view = getView(ts);
			if (!view?.parts || typeof view.parts !== 'object' || Array.isArray(view.parts)) return;
			const cells = view.parts as unknown as Record<string, Record<string, unknown>>;
			if (cells[partKey]) return;
			const maxTop = Object.values(cells).reduce((m: number, c) => Math.max(m, Number(c?.top) || 0), -1);
			cells[partKey] = {
				left: '0%',
				top: maxTop + 1,
				width: '100%',
				height: 1,
				marker: partKey === 'badge' ? 'L' : partKey === 'subtraits' ? 'S' : 'T',
			};
		},
		[],
	);

	const hasTrackPart = useCallback((traitSetArg: TraitSet) => {
		return characterCurioFunctions.hasTrackPart(traitSetArg);
	}, []);

	const visibleSubtraits = useCallback(
		(traitSetArg: TraitSet, trait: Trait) => {
			return characterCurioFunctions.ratedSubtraits(trait, traitSetArg).filter((st) => isTraitShown(st));
		},
		[isTraitShown],
	);

	const hasTraitPartActive = useCallback(
		(
			trait: Trait,
			partKey: 'description' | 'subtraits' | 'block' | 'track' | 'badge',
			tIdx: number | null | undefined,
		): boolean => {
			const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
			if (!trait || !ts) return false;
			if (partKey === 'description') {
				return (
					isTraitDescInlineOpen(trait, tIdx) ||
					(typeof trait.description === 'string' && trait.description.trim().length > 0)
				);
			}
			if (partKey === 'subtraits') return visibleSubtraits(ts, trait).length > 0;
			if (partKey === 'block') return characterCurioFunctions.blockChildren(trait, ts).length > 0;
			if (partKey === 'track') return hasTrackPart(ts);
			if (partKey === 'badge') return Boolean(getView(trait)?.badge);
			return false;
		},
		[hasTrackPart, isTraitDescInlineOpen, visibleSubtraits],
	);

	const toggleTraitPart = useCallback(
		(
			trait: Trait,
			partKey: 'description' | 'subtraits' | 'block' | 'track' | 'badge',
			tIdx: number | null | undefined,
		) => {
			const p = propsRef.current;
			const setIdx = p.traitSetID ?? 0;
			const origSet = p.character?.traitSets?.[setIdx];
			if (!trait || !origSet) return;
			if (partKey === 'track') {
				toggleSetPart('track', origSet);
				return;
			}
			const traitIndex = locateTraitIndex(origSet, trait, tIdx);
			if (traitIndex === -1) return;
			const nextChar = structuredClone(p.character);
			const nextSet = nextChar.traitSets[setIdx];
			const nextTrait = nextSet.traits[traitIndex];
			if (!nextTrait) return;

			if (partKey === 'description') {
				const k = traitPartKeyId(trait, tIdx);
				if (hasTraitPartActive(trait, 'description', tIdx)) {
					setOpenInlineDescTraits((prev) => {
						const next = { ...prev };
						delete next[k];
						return next;
					});
					nextTrait.description = '';
				} else {
					setOpenInlineDescTraits((prev) => ({ ...prev, [k]: true }));
					ensureExplicitPartCell(nextSet, 'description');
				}
				updateCharacter(nextChar);
				return;
			}
			if (partKey === 'subtraits') {
				if (!Array.isArray(nextTrait.traits)) nextTrait.traits = [];
				const subScale = characterCurioFunctions.getSubtraitRatings(nextSet);
				const subDie = subScale.includes(6) ? 6 : subScale[0] || 6;
				nextTrait.traits.push({
					name: characterCurioFunctions.nextUniqueName(
						nextTrait.traits.map((ct) => ct?.name ?? ''),
						'New Subtrait',
					),
					description: '',
					tags: [],
					traits: [],
					rating: { type: 'Die', value: [subDie] },
				});
				ensureExplicitPartCell(nextSet, 'subtraits');
				openCanvasTrait(setIdx, tIdx);
				updateCharacter(nextChar);
				return;
			}
			if (partKey === 'block') {
				if (!Array.isArray(nextTrait.traits)) nextTrait.traits = [];
				nextTrait.traits.push({
					name: 'SFX',
					description: '',
					noun: 'SFX',
					tags: [],
					traits: [],
					view: { part: 'block' },
				});
				ensureExplicitPartCell(nextSet, 'block');
				openCanvasTrait(setIdx, tIdx);
				updateCharacter(nextChar);
				return;
			}
			if (partKey === 'badge') {
				const tv = ensureView(nextTrait);
				if (tv.badge) {
					delete tv.badge;
				} else {
					tv.badge = { text: 'Badge', shape: 'vertical-bar', color: 'primary' };
					ensureExplicitPartCell(nextSet, 'badge');
				}
				updateCharacter(nextChar);
			}
		},
		[ensureExplicitPartCell, hasTraitPartActive, openCanvasTrait, toggleSetPart, traitPartKeyId, updateCharacter],
	);

	const isTraitOut = useCallback((trait: Trait, traitSetArg?: TraitSet) => {
		return isOutDie(trait, traitSetArg ? [traitSetArg] : undefined);
	}, []);

	const firstDie = useCallback(
		(trait: Trait) => {
			return ratingDice(resolveTraitRating(trait))[0] || 0;
		},
		[resolveTraitRating],
	);

	const isDieActive = useCallback((trait: Trait, size: number) => firstDie(trait) === size, [firstDie]);

	const isTraitRated = useCallback((trait: Trait) => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
		return isRated(trait, [ts]);
	}, []);

	const handleSingleDieClick = useCallback(
		(
			trait: Trait,
			value: number | null | undefined,
			traitSetArg: TraitSet,
			sArg: number,
			t: number | null | undefined,
		) => {
			const p = propsRef.current;
			if (p.submode === 'play') {
				if (getRatingDisplay(traitSetArg) === 'rating' && isTraitOut(trait, traitSetArg)) {
					selectElement(['trait', sArg, t]);
					return;
				}
				const first = ratingDice(resolveRating(trait, [traitSetArg]))[0];
				const targetVal = value || first;
				if (value !== undefined && value !== null && (!first || first !== value)) {
					const setIdx = locateSetIndex(p.character, traitSetArg, sArg);
					const tIdx = locateTraitIndex(p.character.traitSets?.[setIdx], trait, t);
					if (setIdx !== -1 && tIdx !== -1) {
						const nextChar = structuredClone(p.character);
						const nextTrait = nextChar.traitSets[setIdx].traits[tIdx];
						setRatingDie(nextTrait, value);
						nextTrait.isOut = false;
						updateCharacter(nextChar);
					}
				}
				if (targetVal) {
					if (stagesWholePool(trait, traitSetArg)) {
						const staged = stageTraitDice(trait, traitSetArg);
						if (!staged.length) return;
						p.onAddDieToRoller(staged);
						return;
					}
					p.onAddDieToRoller({
						size: targetVal,
						qty: 1,
						source: trait.name,
						hitches: resolveHitches(trait, [traitSetArg]),
						ppDelta: 0,
					});
				}
			} else if (p.submode === 'edit') {
				if (
					typeof value === 'number' &&
					value > 0 &&
					getRatingDisplay(traitSetArg) !== 'rating' &&
					(isTraitOut(trait, traitSetArg) || firstDie(trait) !== value)
				) {
					const setIdx = locateSetIndex(p.character, traitSetArg, sArg);
					const tIdx = locateTraitIndex(p.character.traitSets?.[setIdx], trait, t);
					if (setIdx !== -1 && tIdx !== -1) {
						const prevRange = Array.isArray(getRating(trait)?.range)
							? [...(getRating(trait)!.range as number[])]
							: undefined;
						const nextChar = structuredClone(p.character);
						const nextTrait = nextChar.traitSets[setIdx].traits[tIdx];
						nextTrait.isOut = false;
						setRatingDie(nextTrait, value, prevRange);
						updateCharacter(nextChar);
					}
				} else {
					toggleCanvasTrait(Number(sArg), typeof t === 'number' ? t : null);
				}
			} else {
				selectElement(['trait', sArg, t]);
			}
		},
		[
			firstDie,
			getRatingDisplay,
			isTraitOut,
			selectElement,
			stageTraitDice,
			stagesWholePool,
			toggleCanvasTrait,
			updateCharacter,
		],
	);

	const getAltRoll = useCallback(
		(trait: Trait, traitSetArg: TraitSet): AltRollOption | null => {
			if (!trait || !isTraitRated(trait)) return null;
			return resolveAltRoll(trait, traitSetArg);
		},
		[isTraitRated],
	);

	const handleAltRollClick = useCallback(
		(trait: Trait, traitSetArg: TraitSet) => {
			const p = propsRef.current;
			if (p.submode !== 'play') return;
			const alt = getAltRoll(trait, traitSetArg);
			if (!alt) return;
			const source = alt.label
				? trait.name
					? `${trait.name} (${alt.label})`
					: alt.label
				: trait.name || 'Alternate Roll';
			p.onAddDieToRoller({
				size: alt.die || 4,
				qty: 1,
				source,
				hitches: resolveHitches(trait, [traitSetArg]),
				ppDelta: alt.ppDelta,
				ppCommitted: false,
			});
		},
		[getAltRoll],
	);

	const stageTrackDie = useCallback((trait: Trait, size: number, label: string, traitSetArg: TraitSet) => {
		const p = propsRef.current;
		if (p.submode === 'play' && size > 0) {
			p.onAddDieToRoller({
				size,
				qty: 1,
				source: label || trait.name || traitSetArg?.noun || 'Trait',
				hitches: resolveHitches(trait, [traitSetArg]),
				ppDelta: 0,
			});
		}
	}, []);

	const handleSteppedDieClick = useCallback(
		(sArg: number, t: number | null | undefined, value: number) => {
			const p = propsRef.current;
			if (p.submode === 'play') {
				if (typeof t !== 'number') return;
				const origSet = p.character?.traitSets?.[sArg];
				const origTrait = origSet?.traits?.[t];
				if (!origTrait) return;
				const cur = ratingDice(resolveRating(origTrait, [origSet]))[0];
				const nextChar = structuredClone(p.character);
				const nextTrait = nextChar.traitSets[sArg].traits[t];
				if (cur === value && !nextTrait.isOut) {
					setRatingDie(nextTrait, null);
				} else {
					setRatingDie(nextTrait, value);
					nextTrait.isOut = false;
				}
				updateCharacter(nextChar);
			} else {
				selectElement(['trait', sArg, t]);
			}
		},
		[selectElement, updateCharacter],
	);

	const handleOutClick = useCallback(
		(sArg: number, t: number | null | undefined) => {
			const p = propsRef.current;
			if (p.submode === 'play') {
				if (typeof t !== 'number') return;
				if (!p.character?.traitSets?.[sArg]?.traits?.[t]) return;
				const nextChar = structuredClone(p.character);
				const nextSet = nextChar.traitSets[sArg];
				const nextTrait = nextSet.traits[t];
				nextTrait.isOut = !nextTrait.isOut;
				if (nextTrait.isOut) {
					setRatingDie(nextTrait, rangeTop(nextTrait, [nextSet]) + 2);
					const r = nextTrait.rating as Record<string, unknown> | null | undefined;
					if (r && typeof r === 'object' && (r.type === 'Die' || r.type === 'Dice')) r.out = true;
				} else {
					setRatingDie(nextTrait, null);
				}
				updateCharacter(nextChar);
			} else {
				selectElement(['trait', sArg, t]);
			}
		},
		[selectElement, updateCharacter],
	);

	const shouldShowOut = useCallback((traitSetArg: TraitSet) => {
		const view = getView(traitSetArg);
		if (view && typeof view.outIndicator === 'boolean') return view.outIndicator;
		return false;
	}, []);

	const getTrackLabel = useCallback((traitSetArg: TraitSet) => {
		return characterCurioFunctions.getTrackLabel(traitSetArg);
	}, []);

	const getTrackCompanion = useCallback((traitSetArg: TraitSet, trait: Trait) => {
		return characterCurioFunctions.getTrackCompanion(traitSetArg, trait);
	}, []);

	const getTraitTrackLabel = useCallback(
		(traitSetArg: TraitSet, trait: Trait): string => {
			const explicitSetLabel = getView(traitSetArg)?.labels?.track;
			const companion = getTrackCompanion(traitSetArg, trait);
			if (companion && typeof companion.name === 'string' && companion.name.trim().length > 0) {
				if (explicitSetLabel === '' && companion.name.trim() === 'Track' && getView(companion)?.part !== 'track') {
					return '';
				}
				return companion.name.trim();
			}
			return getTrackLabel(traitSetArg);
		},
		[getTrackCompanion, getTrackLabel],
	);

	const getTrackScale = useCallback((traitSetArg: TraitSet) => {
		return characterCurioFunctions.getTrackScale(traitSetArg);
	}, []);

	const getTrackValue = useCallback(
		(trait: Trait, traitSetArg?: TraitSet) => {
			const companion = traitSetArg ? getTrackCompanion(traitSetArg, trait) : undefined;
			if (companion) return getTraitDice(companion)[0] || 0;
			return 0;
		},
		[getTrackCompanion, getTraitDice],
	);

	const isTrackCompanion = useCallback(
		(traitSetArg: TraitSet, sub: unknown, trait?: Trait) => {
			if (trait) return characterCurioFunctions.isTrackCompanion(traitSetArg, sub, trait);
			if (!hasTrackPart(traitSetArg) || !sub || typeof sub !== 'object') return false;
			const subRec = sub as Record<string, unknown>;
			const subName = String(subRec.noun || subRec.name || '')
				.trim()
				.toLowerCase();
			const explicitLabel = getView(traitSetArg)?.labels?.track;
			if (explicitLabel && subName === String(explicitLabel).trim().toLowerCase()) {
				return true;
			}
			if (getView(sub)?.part === 'block' || resolvePpDelta(sub) !== 0) return false;
			const r = subRec.rating as { range?: unknown } | null | undefined;
			return Boolean(r && Array.isArray(r.range));
		},
		[hasTrackPart],
	);

	const shouldShowTrackOut = useCallback((traitSetArg: TraitSet) => {
		return Boolean(getView(traitSetArg)?.outIndicator === true);
	}, []);

	const isTrackOut = useCallback(
		(trait: Trait, traitSetArg?: TraitSet) => {
			const companion = traitSetArg ? getTrackCompanion(traitSetArg, trait) : undefined;
			if (!companion) return false;
			return isOutDie(companion, traitSetArg ? [traitSetArg] : undefined);
		},
		[getTrackCompanion],
	);

	const setTraitTrackLabel = useCallback(
		(sArg: number, t: number | null | undefined, rawName: string) => {
			const p = propsRef.current;
			if ((p.submode !== 'play' && p.submode !== 'edit') || typeof t !== 'number') return;
			if (!p.character?.traitSets?.[sArg]?.traits?.[t]) return;
			const nextChar = structuredClone(p.character);
			const set = nextChar.traitSets[sArg];
			const trait = set.traits[t];
			if (!Array.isArray(trait.traits)) trait.traits = [];
			let companion = getTrackCompanion(set, trait);
			if (!companion) {
				companion = {
					name: rawName,
					rating: { type: 'Die', value: [], range: getTrackScale(set).slice() },
					view: { part: 'track' },
				};
				trait.traits.push(companion);
			} else {
				companion.name = rawName;
				ensureView(companion).part = 'track';
			}
			updateCharacter(nextChar);
		},
		[getTrackCompanion, getTrackScale, updateCharacter],
	);

	const finalizeTraitTrackLabel = useCallback(
		(sArg: number, t: number | null | undefined) => {
			const p = propsRef.current;
			const origSet = p.character?.traitSets?.[sArg];
			const origTrait = typeof t === 'number' ? origSet?.traits?.[t] : undefined;
			if (origTrait && Array.isArray(origTrait.traits)) {
				const origCompanion = getTrackCompanion(origSet, origTrait);
				if (origCompanion && !String(origCompanion.name || '').trim()) {
					const nextChar = structuredClone(p.character);
					const set = nextChar.traitSets[sArg];
					const trait = set.traits[t!];
					const companion = getTrackCompanion(set, trait);
					if (companion) {
						const hasVal =
							(characterCurioFunctions.getTraitDice(companion, [set])[0] || 0) > 0 || Boolean(companion.isOut);
						if (!hasVal) {
							const idx = trait.traits!.indexOf(companion);
							if (idx !== -1) trait.traits!.splice(idx, 1);
						} else {
							companion.name = getTrackLabel(set) || 'Track';
						}
						updateCharacter(nextChar);
					}
				}
			}
			closeInlineTrackLabel();
		},
		[closeInlineTrackLabel, getTrackCompanion, getTrackLabel, updateCharacter],
	);

	const handleTrackClick = useCallback(
		(sArg: number, t: number | null | undefined, size: number) => {
			const p = propsRef.current;
			if (p.submode === 'print' || typeof t !== 'number') return;
			if (!p.character?.traitSets?.[sArg]?.traits?.[t]) return;
			const nextChar = structuredClone(p.character);
			const set = nextChar.traitSets[sArg];
			const trait = set.traits[t];
			if (!Array.isArray(trait.traits)) trait.traits = [];
			const companion = getTrackCompanion(set, trait);
			if (companion) {
				const cur = characterCurioFunctions.getTraitDice(companion, [set])[0] || 0;
				if (cur === size) {
					const customNamed =
						getView(companion)?.part === 'track' &&
						Boolean(String(companion.name || '').trim()) &&
						String(companion.name || '').trim() !== getTrackLabel(set);
					if (customNamed || companion.isOut) {
						if (companion.rating && typeof companion.rating === 'object') {
							companion.rating.value = [];
						}
					} else {
						const idx = trait.traits.indexOf(companion);
						if (idx !== -1) trait.traits.splice(idx, 1);
					}
				} else {
					characterCurioFunctions.setTraitDice(companion, [size]);
				}
			} else {
				const name = getTrackLabel(set) || 'Track';
				trait.traits.push({ name, rating: { type: 'Die', value: [size], range: getTrackScale(set).slice() } });
			}
			updateCharacter(nextChar);
		},
		[getTrackCompanion, getTrackLabel, getTrackScale, updateCharacter],
	);

	const handleTrackOutClick = useCallback(
		(sArg: number, t: number | null | undefined) => {
			const p = propsRef.current;
			if (p.submode === 'print' || typeof t !== 'number') return;
			if (!p.character?.traitSets?.[sArg]?.traits?.[t]) return;
			const nextChar = structuredClone(p.character);
			const set = nextChar.traitSets[sArg];
			const trait = set.traits[t];
			if (!Array.isArray(trait.traits)) trait.traits = [];
			let companion = getTrackCompanion(set, trait);
			if (!companion) {
				const name = getTrackLabel(set) || 'Track';
				const scale = getTrackScale(set);
				companion = {
					name,
					rating: { type: 'Die', value: [scale[0] || 4], range: scale.slice(), out: true } as Trait['rating'],
				};
				trait.traits.push(companion);
			} else {
				companion.isOut = !companion.isOut;
				const r = companion.rating as Record<string, unknown> | null | undefined;
				if (r && typeof r === 'object' && (r.type === 'Die' || r.type === 'Dice')) {
					r.out = Boolean(companion.isOut);
				}
				const customNamed =
					getView(companion)?.part === 'track' &&
					Boolean(String(companion.name || '').trim()) &&
					String(companion.name || '').trim() !== getTrackLabel(set);
				if (
					!companion.isOut &&
					!((characterCurioFunctions.getTraitDice(companion, [set])[0] || 0) > 0) &&
					!customNamed
				) {
					trait.traits.splice(trait.traits.indexOf(companion), 1);
				}
			}
			updateCharacter(nextChar);
		},
		[getTrackCompanion, getTrackLabel, getTrackScale, updateCharacter],
	);

	const {
		getPipConfig,
		getPipRowCount,
		getPipRowCols,
		getPipIndex,
		getPipTrack,
		setPipTrack,
		isPipFilled,
		handlePipClick,
		isPipLabels,
		pipRowFilled,
		pipRows,
		getTraitPipBubbles,
		toggleTraitPipBubble,
		getDynamicChildParts,
		parseChildPartKey,
		pipChildNouns,
		isPipChildPart,
		hasChildPartCell,
		getChildTraitByNoun,
		ensurePipTrait,
		togglePipRow,
		openPipRow,
		setPipRowName,
		addPipRow,
	} = useTraitSetPips({
		character,
		traitSet,
		traitSets,
		submode,
		printBlank,
		resolveTraitRating,
		getParts,
		partsGridFor,
		getPipChild,
		selectElement,
		onUpdateCharacter: updateCharacter,
	});

	const handleBranchFlatClick = useCallback(
		(sArg: number, t: number | null | undefined, trait: Trait) => {
			const p = propsRef.current;
			if (p.submode === 'play') {
				const traitSetArg = p.character.traitSets[sArg];
				const first = ratingDice(resolveRating(trait, [traitSetArg]))[0];
				if (first) {
					handleSingleDieClick(trait, first, traitSetArg, sArg, t);
				}
			} else {
				selectElement(['trait', sArg, t]);
			}
		},
		[handleSingleDieClick, selectElement],
	);

	const getSubtraitNameOr = useCallback(
		(trait: Trait, traitSetArg: TraitSet, index: number) => {
			const sub = characterCurioFunctions.ratedSubtraits(trait, traitSetArg)[index];
			if (sub && sub.name && String(sub.name).trim().length) {
				return sub.name;
			}
			return getTraitSetLabel(traitSetArg, 'slot' + index);
		},
		[getTraitSetLabel],
	);

	const getThreeColEffect = useCallback((trait: Trait) => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
		const entries = characterCurioFunctions.blockChildren(trait, ts);
		const effect = entries.find((e) => resolvePpDelta(e) <= 0 && !getView(e)?.altRoll) || entries[0];
		if (!effect) return '';
		return effect.description || effect.name || '';
	}, []);

	const getExplicitPoolCount = useCallback((trait: Trait) => {
		const raw = getView(trait)?.poolCount;
		if (raw === undefined || raw === null || raw === '') return null;
		const n = Number(raw);
		if (!Number.isFinite(n) || n < 0) return null;
		return Math.floor(n);
	}, []);

	const getDiceCount = useCallback(
		(trait: Trait) => {
			const dice = getTraitDice(trait);
			if (dice.length > 1) return dice.length;
			const poolCount = getExplicitPoolCount(trait);
			if (poolCount !== null) return poolCount;
			return dice.length;
		},
		[getExplicitPoolCount, getTraitDice],
	);

	const getDiceCountPool = useCallback(
		(trait: Trait, traitSetArg?: TraitSet) => {
			if (!trait) return [];
			const fallbackSet = traitSetArg || propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
			const dice = characterCurioFunctions.getTraitDice(trait, [fallbackSet]);
			if (dice.length > 1) return dice;
			const poolCount = getExplicitPoolCount(trait);
			const val = dice[0] || (traitSetArg ? getTraitSetRatings(traitSetArg)[0] : 6) || 6;
			if (poolCount !== null) {
				const res: number[] = [];
				for (let i = 0; i < poolCount; i++) res.push(val);
				return res;
			}
			return dice.length > 0 ? dice : [val];
		},
		[getExplicitPoolCount, getTraitSetRatings],
	);

	const getPrintTallyPips = useCallback(
		(trait: Trait) => {
			const count = getDiceCount(trait);
			const total = Math.max(5, count);
			const list: number[] = [];
			for (let n = 1; n <= total; n++) list.push(n);
			return list;
		},
		[getDiceCount],
	);

	const setDiceCount = useCallback(
		(sArg: number, t: number | null | undefined, count: number) => {
			if (typeof t !== 'number') return;
			const p = propsRef.current;
			if (!p.character?.traitSets?.[sArg]?.traits?.[t]) return;
			const nextChar = structuredClone(p.character);
			const traitSetArg = nextChar.traitSets[sArg];
			const trait = traitSetArg.traits[t];
			const clamped = Math.max(1, Math.min(5, Number(count) || 1));
			const ratings = getTraitSetRatings(traitSetArg);
			const size = ratingDice(resolveRating(trait, [traitSetArg]))[0] || ratings[0] || 6;
			const dice = [];
			for (let i = 0; i < clamped; i++) dice.push(size);
			characterCurioFunctions.setTraitDice(trait, dice);
			ensureView(trait).poolCount = clamped;
			updateCharacter(nextChar);
		},
		[getTraitSetRatings, updateCharacter],
	);

	const addTraitSetDiceToRoller = useCallback((traitSetArg: TraitSet) => {
		if (!traitSetArg) return;
		const diceToAdd: StagedDiePayload[] = [];
		const poolName = traitSetArg.name || propsRef.current.character.name || 'Challenge Pool';
		for (const tr of traitSetArg.traits || []) {
			if (getView(tr)?.part === 'block') continue;
			const dice = availableDice(tr, [traitSetArg]);
			const hitches = resolveHitches(tr, [traitSetArg]);
			const keep = keepsExtraDice(tr);
			for (const d of dice) {
				diceToAdd.push({ size: d, qty: 1, source: tr.name || poolName, hitches, keepsExtra: keep });
			}
		}
		if (diceToAdd.length > 0) {
			propsRef.current.onAddDieToRoller(diceToAdd);
		}
	}, []);

	const nodeSpendable = useCallback((node: unknown): boolean | undefined => {
		const n = (node && typeof node === 'object' ? node : undefined) as { spendable?: unknown } | undefined;
		if (n && typeof n.spendable === 'boolean') return n.spendable;
		return undefined;
	}, []);

	const isSpendable = useCallback(
		(trait: Trait, traitSetArg?: TraitSet) => {
			const t = nodeSpendable(trait);
			if (t !== undefined) return t;
			if (traitSetArg) {
				const st = nodeSpendable(traitSetArg);
				if (st !== undefined) return st;
			}
			return false;
		},
		[nodeSpendable],
	);

	const canMutatePoolOnCanvas = useCallback(
		(trait: Trait, traitSetArg?: TraitSet): boolean => {
			const p = propsRef.current;
			if (p.printBlank) return false;
			if (p.submode === 'edit') return true;
			if (p.submode !== 'play') return false;
			const ts = traitSetArg ?? p.character?.traitSets?.[p.traitSetID ?? 0];
			return Boolean(
				nodePool(trait) === true ||
				(ts && nodePool(ts) === true) ||
				isSpendable(trait, ts) ||
				(ts && isPlayMutableSet(ts)),
			);
		},
		[isSpendable, nodePool],
	);

	const getPoolAddRange = useCallback(
		(trait: Trait, traitSetArg?: TraitSet): number[] => {
			const ts = traitSetArg ?? propsRef.current.character?.traitSets?.[propsRef.current.traitSetID ?? 0];
			const resolved = resolveRating(trait, ts ? [ts] : undefined);
			if (resolved && Array.isArray(resolved.range) && resolved.range.length > 0) {
				return resolved.range;
			}
			const rCell = (getView(ts)?.parts as Record<string, { range?: number[] }> | undefined)?.rating;
			if (rCell && Array.isArray(rCell.range) && rCell.range.length > 0) {
				return rCell.range;
			}
			const setLadder = ts ? getTraitSetRatings(ts) : [];
			return setLadder.length > 0 ? setLadder : [4, 6, 8, 10, 12];
		},
		[getTraitSetRatings],
	);

	const addDieToPoolTrait = useCallback(
		(sArg: number, tIdx: number | null | undefined, dieSize: number) => {
			const p = propsRef.current;
			if (p.submode === 'print' || typeof tIdx !== 'number') return;
			if (!Number.isFinite(dieSize) || dieSize <= 0) return;
			if (!p.character?.traitSets?.[sArg]?.traits?.[tIdx]) return;
			const nextChar = structuredClone(p.character);
			const set = nextChar.traitSets[sArg];
			const trait = set.traits[tIdx];
			const cur = characterCurioFunctions.getTraitDice(trait, [set]);
			characterCurioFunctions.setTraitDice(trait, [...cur, Number(dieSize)]);
			if (trait.rating && typeof trait.rating === 'object') {
				trait.rating.type = 'Dice';
			}
			updateCharacter(nextChar);
		},
		[updateCharacter],
	);

	const removeDieFromPoolTrait = useCallback(
		(sArg: number, tIdx: number | null | undefined, dieIndex: number) => {
			const p = propsRef.current;
			if (p.submode === 'print' || typeof tIdx !== 'number') return;
			if (!p.character?.traitSets?.[sArg]?.traits?.[tIdx]) return;
			const nextChar = structuredClone(p.character);
			const set = nextChar.traitSets[sArg];
			const trait = set.traits[tIdx];
			const cur = characterCurioFunctions.getTraitDice(trait, [set]);
			if (dieIndex < 0 || dieIndex >= cur.length) return;
			const next = [...cur];
			next.splice(dieIndex, 1);
			characterCurioFunctions.setTraitDice(trait, next);
			if (next.length > 0 && trait.rating && typeof trait.rating === 'object') {
				trait.rating.type = 'Dice';
			}
			const viewBag = getView(trait);
			if (viewBag && Array.isArray(viewBag.spentDice)) {
				viewBag.spentDice = viewBag.spentDice
					.filter((i: number) => i !== dieIndex)
					.map((i: number) => (i > dieIndex ? i - 1 : i));
				if (!viewBag.spentDice.length) delete viewBag.spentDice;
			}
			updateCharacter(nextChar);
		},
		[updateCharacter],
	);

	const stageRawDie = useCallback((payload: StagedDiePayload | StagedDiePayload[]) => {
		propsRef.current.onAddDieToRoller(payload);
	}, []);

	return {
		traitSet,
		s,
		traitSets,
		character,
		submode,
		editing,
		printBlank,
		viewY,
		getView,
		ensureView,
		getTraitSetLabel,
		isSelected,
		renderText,
		renderNotesText,
		getTraitSetClasses,
		getRatingPlacement,
		getRatingDisplay,
		getPipChild,
		isChildPipFilled,
		togglePip,
		canEditChildOnSheet,
		setPipChildName,
		getParts,
		partsGridFor,
		partCellStyle,
		partsGridStyle,
		isPartsInline,
		getCounterLabel,
		getTraitCounter,
		hasTraitCounter,
		renderDieValue,
		selectElement,
		updateCharacter,
		addTrait,
		removeTrait,
		removeTraitSet,
		getTraitClasses,
		getRenderedTraits,
		createBlankSlotTrait,
		isFixedSystemTrait,
		renderDieValueForPrint,
		openTraitAt,
		fillPlaceholder,
		isTraitShown,
		getTraitSetRatings,
		getSubtraitRatings,
		getTraitDice,
		isDieSpent,
		toggleDieSpentInPlay,
		handleDieClick,
		handleSingleDieClick,
		handleSteppedDieClick,
		handleOutClick,
		shouldShowOut,
		isTraitOut,
		hasTrackPart,
		getTrackLabel,
		getTraitTrackLabel,
		getTrackScale,
		getTrackValue,
		getTrackCompanion,
		isTrackCompanion,
		visibleSubtraits,
		shouldShowTrackOut,
		isTrackOut,
		handleTrackClick,
		handleTrackOutClick,
		getPipConfig,
		getPipRowCount,
		getPipRowCols,
		getPipIndex,
		isPipFilled,
		handlePipClick,
		getPipTrack,
		setPipTrack,
		pipRowFilled,
		isPipLabels,
		pipRows,
		ensurePipTrait,
		togglePipRow,
		openPipRow,
		addPipRow,
		setPipRowName,
		getImageSetContainerStyle,
		getImageSetGraphicStyle,
		getBranchGroups,
		hasBranchSplit,
		hasBranchFlank,
		getFlankColumns,
		getBranchRole,
		getSetRatingDie,
		getBranchSide,
		branchSubs,
		handleBranchFlatClick,
		getSubtraitAt,
		getSubtraitSlotRatings,
		getSubtraitNameOr,
		getThreeColEffect,
		getDiceCount,
		setDiceCount,
		getDiceCountPool,
		getPrintTallyPips,
		isPoolSet,
		addTraitSetDiceToRoller,
		nodePool,
		stagesWholePool,
		stageTraitDice,
		nodeSpendable,
		isSpendable,
		firstDie,
		isDieActive,
		isTraitRated,
		resolveTraitRating,
		getRating,
		ratingDice,
		isRated,
		availableDice,
		resolveHitches,
		rollSeparate,
		keepsExtraDice,
		isHiddenIn,
		getTraitSetSlotCount,
		isPlayMutableSet,
		getAltRoll,
		handleAltRollClick,
		stageTrackDie,
		stageSetDie,
		stageRawDie,
		isSetPartActive,
		toggleSetPart,
		stepTraitCounter,
		isCanvasTraitActive,
		toggleCanvasTrait,
		openCanvasTrait,
		closeCanvasTrait,
		isTraitPartMenuOpen,
		toggleTraitPartMenu,
		requestCanvasFocus,
		isTraitDescInlineOpen,
		hasTraitPartActive,
		toggleTraitPart,
		isCanvasSetActive,
		openCanvasSet,
		closeCanvasSet,
		isInlineTrackLabelOpen,
		openInlineTrackLabel,
		closeInlineTrackLabel,
		setTraitTrackLabel,
		finalizeTraitTrackLabel,
		isPoolAddOpen,
		togglePoolAdd,
		closePoolAdd,
		canMutatePoolOnCanvas,
		getPoolAddRange,
		addDieToPoolTrait,
		removeDieFromPoolTrait,
		isCanvasPartDrawerOpen,
		toggleCanvasPartDrawer,
		getTraitPipBubbles,
		toggleTraitPipBubble,
		getDynamicChildParts,
		parseChildPartKey,
		isPipChildPart,
		hasChildPartCell,
		getChildTraitByNoun,
		resolvedBorder,
		resolvedFrame,
		traitArrayMode,
		portraitFrameShape,
		showPortraitHub,
		setOwnImageUrl,
		isFrameForcedOff,
		frameToggledOff,
		isFrameActive,
		isPositionalFrameActive,
		frameSvgPath,
		frameColorClass,
		frameStrokeClass,
		frameStrokeStyle,
		traitSetFrameStyle,
		frameAnchors,
		getTraitAnchorStyle,
		getTraitAnchorDock,
		getTraitAnchorHemisphere,
		getTraitNameAnchorStyle,
		containerWidth,
		observeContainer,
		effectiveImageUrl,
		effectiveAlignment,
		effectiveZoom,
		effectivePortraitStyle,
	};
}

export type TraitSetApi = ReturnType<typeof useTraitSetState>;

export const TraitSetContext = createContext<TraitSetApi | null>(null);

export interface TraitSetProviderProps {
	value: TraitSetApi;
	children: ReactNode;
}

export function TraitSetProvider({ value, children }: TraitSetProviderProps) {
	return <TraitSetContext.Provider value={value}>{children}</TraitSetContext.Provider>;
}

export function useTraitSet(): TraitSetApi {
	const api = useContext(TraitSetContext);
	if (!api) throw new Error('useTraitSet: useTraitSet() called outside a TraitSetProvider');
	return api;
}

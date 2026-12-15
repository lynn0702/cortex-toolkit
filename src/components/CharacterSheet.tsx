import {
	forwardRef,
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
	type ComponentType,
	type CSSProperties,
	type FormEvent,
	type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { EditingPath } from '@/hooks/useHistory.ts';
import { useToast } from '@/hooks/useToast.tsx';
import {
	CanvasInlineContext,
	PillarContext,
	type CanvasInlineContextValue,
	type PillarContextValue,
	type PillarOption,
} from '@/hooks/useSheetContexts.ts';
import type { DiceItem, DicePool } from '@engine/dice-pool.ts';
import { characterCurioFunctions, characterCurioSetPresets, type SetPresetEntry } from '@engine/functions.ts';
import {
	DIE_LADDER,
	getView,
	ensureView,
	isNameSet,
	getRating,
	ratingDice,
	resolveVisibility,
	isHiddenIn,
	resolveSetPillar,
	getPillarLabel,
	resolveAltRoll,
	getCuriosityGame,
	type Character,
	type SheetTemplate,
	type TraitSet,
	type Trait,
	type ViewBag,
} from '@engine/model.ts';
import {
	getSheetSections as gridGetSheetSections,
	getSheetGridStyle as gridGetSheetGridStyle,
	type SheetSection,
} from '@engine/sheet-grid.ts';
import { isHexColor, isLightHex } from '@engine/color-palette.ts';
import { TraitSetBlock } from './TraitSetBlock.tsx';
import { notifyLocalInlineOpen, subscribeLocalInlineOpen } from '@/hooks/useTraitSet.tsx';
import { parseCssTextToStyle } from './TraitSetList.tsx';
import { ModalDialog } from './ModalDialog.tsx';
import { cn } from '@/lib/utils';
import { Plus, Trash2 } from 'lucide-react';

const PrintToolbar = lazy(() => import('./PrintToolbar.tsx'));
const PresetGalleryCard = lazy(() => import('./PresetGalleryCard.tsx'));

export interface TraitSetMiniSlotProps {
	initialSet?: TraitSet | null;
	editingPreset?: SetPresetEntry | null;
	character?: Character;
	applyLabel?: string;
	onClose: () => void;
	onSaved: (preset: SetPresetEntry) => void;
	onApplyToSet: (updatedSet: TraitSet) => void;
}

export interface CharacterSheetProps {
	submode?: string | null;
	character?: Character;
	editing?: EditingPath | null;
	viewY?: number | null;
	dicePool?: DicePool | { items?: DiceItem[] } | null;
	isDesktopPillars?: boolean;
	sheetZoom?: number;
	sheetTemplates?: SheetTemplate[] | null;
	traitSetMiniComponent?: ComponentType<TraitSetMiniSlotProps>;
	onSelectElement?: (selector: EditingPath) => void;
	onUpdateCharacter?: (character: Character) => void;
	onExportCharacter?: (id: string) => void;
	onShareCharacter?: (asBlankTemplate: boolean) => void;
	onSaveSheetTemplate?: () => void;
	onExportSheetTemplate?: () => void;
	onAddDieToRoller?: (die: Partial<DiceItem> | Partial<DiceItem>[]) => void;
	onCloseDrawer?: () => void;
}

export interface CharacterSheetHandle {
	openPlayPresetPicker: (pillarKey?: string) => void;
	dismissInlineBars: () => boolean;
}

interface MobilePillarSetItem {
	traitSet: TraitSet;
	index: number;
	label: string;
}

interface MobilePillarColumn {
	key: string;
	label: string;
	sets: MobilePillarSetItem[];
	stagedCount: number;
}

const PLAY_EXCLUDED_PRESET_IDS = new Set(['framed-ring', 'divider-line']);
const INLINE_BUILT_IN_PRESETS = Object.values(characterCurioSetPresets);
const PLAY_BUILT_IN_PRESETS = INLINE_BUILT_IN_PRESETS.filter((p) => !PLAY_EXCLUDED_PRESET_IDS.has(p.id));

function isCoarsePointer(): boolean {
	return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
}

export const CharacterSheet = forwardRef<CharacterSheetHandle, CharacterSheetProps>(function CharacterSheet(
	{
		submode = null,
		character,
		editing = null,
		viewY = null,
		dicePool = null,
		isDesktopPillars,
		sheetZoom = 1,
		sheetTemplates = null,
		traitSetMiniComponent: TraitSetMiniComp,
		onSelectElement,
		onUpdateCharacter,
		onExportCharacter,
		onShareCharacter,
		onAddDieToRoller,
		onCloseDrawer,
	},
	forwardedRef,
) {
	const { showToast } = useToast();

	const rootElRef = useRef<HTMLElement | null>(null);
	const jumpStripRef = useRef<HTMLElement | null>(null);
	const pillarInputRef = useRef<HTMLInputElement | null>(null);

	const characterRef = useRef(character);
	characterRef.current = character;
	const editingRef = useRef(editing);
	editingRef.current = editing;
	const submodeRef = useRef(submode);
	submodeRef.current = submode;
	const sheetTemplatesRef = useRef(sheetTemplates);
	sheetTemplatesRef.current = sheetTemplates;
	const onSelectElementRef = useRef(onSelectElement);
	onSelectElementRef.current = onSelectElement;
	const onUpdateCharacterRef = useRef(onUpdateCharacter);
	onUpdateCharacterRef.current = onUpdateCharacter;
	const onCloseDrawerRef = useRef(onCloseDrawer);
	onCloseDrawerRef.current = onCloseDrawer;

	const [printPageView, setPrintPageView] = useState<'all' | number>('all');
	const [printBlank, setPrintBlank] = useState(false);
	const [printBW, setPrintBW] = useState(false);
	const [showInlineAddSet, setShowInlineAddSet] = useState(false);
	const [inlineAddPage, setInlineAddPage] = useState(1);
	const [inlineCustomPresets, setInlineCustomPresets] = useState<SetPresetEntry[]>(() =>
		characterCurioFunctions.getCustomSetPresets(),
	);

	const [canvasInlineTrait, setCanvasInlineTraitState] = useState<[number, number] | null>(null);
	const [canvasInlineTraitZone, setCanvasInlineTraitZone] = useState<'name' | 'rating' | 'description'>('name');
	const [canvasInlineSet, setCanvasInlineSetState] = useState<number | null>(null);
	const [canvasInlinePartSet, setCanvasInlinePartSetState] = useState<number | null>(null);
	const [canvasInlinePartTrait, setCanvasInlinePartTraitState] = useState<[number, number] | null>(null);

	const [showPlayPresetPicker, setShowPlayPresetPicker] = useState(false);
	const [showPlayMini, setShowPlayMini] = useState(false);
	const [editingCustomPreset, setEditingCustomPreset] = useState<SetPresetEntry | null>(null);
	const [miniOrigin, setMiniOrigin] = useState<'edit' | 'play'>('play');
	const [targetPlayPillar, setTargetPlayPillar] = useState<string | null>(null);
	const [isAddingPillar, setIsAddingPillar] = useState(false);
	const [newPillarName, setNewPillarName] = useState('');
	const [playCustomPresets, setPlayCustomPresets] = useState<SetPresetEntry[]>(() =>
		characterCurioFunctions.getCustomSetPresets(),
	);

	const [isMobileViewport, setIsMobileViewport] = useState(
		typeof window !== 'undefined' && Boolean(window.matchMedia && window.matchMedia('(max-width: 48rem)').matches),
	);
	const [internalDesktopPillars, setInternalDesktopPillars] = useState<boolean>(false);
	const [activeMobilePillarKey, setActiveMobilePillarKey] = useState<string>('prime');

	const pendingTraitFocusRef = useRef<{
		target: [number, number];
		focusName: boolean;
		zone: 'name' | 'rating' | 'description';
	} | null>(null);
	const [traitFocusTick, setTraitFocusTick] = useState(0);

	const pendingSetFocusRef = useRef<{ setIdx: number; focusNameInput: boolean } | null>(null);
	const [setFocusTick, setSetFocusTick] = useState(0);

	const pendingInlineAddFocusRef = useRef<{ triggerEl: HTMLElement | null } | null>(null);
	const pendingPillarFocusRef = useRef<{ triggerEl: HTMLElement | null } | null>(null);
	const pendingScrollRef = useRef<{ pillarKey: string; targetSetIndex?: number } | null>(null);
	const [scrollTick, setScrollTick] = useState(0);

	const savedSheetScrollYRef = useRef(0);
	const wasPillarPlayRef = useRef(false);
	const removeTraitTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
	const scrollToSetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const effectiveDesktopPillars = isDesktopPillars !== undefined ? isDesktopPillars : internalDesktopPillars;
	const isPillarPlay = (submode === 'play' || submode === 'edit') && (isMobileViewport || effectiveDesktopPillars);

	const selectElement = useCallback((selector: EditingPath) => {
		const mode = submodeRef.current;
		if (mode === 'print') return;
		if (mode === 'play') {
			if (!selector.length || selector[0] === 'trait') {
				onSelectElementRef.current?.(selector);
			}
			return;
		}
		onSelectElementRef.current?.(selector);
	}, []);

	const clearSelected = useCallback(() => {
		onSelectElementRef.current?.([]);
	}, []);

	const updateCharacter = useCallback((nextChar: Character) => {
		onUpdateCharacterRef.current?.(nextChar);
	}, []);

	const requestCanvasFocus = useCallback(
		(targetEl?: HTMLElement | null) => {
			if (Array.isArray(editingRef.current) && editingRef.current.length > 0) {
				clearSelected();
			}
			onCloseDrawerRef.current?.();
			if (!targetEl) return;
			const scrollRun = () => {
				if (typeof targetEl.scrollIntoView === 'function') {
					targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
				}
			};
			if (typeof requestAnimationFrame === 'function') requestAnimationFrame(scrollRun);
			else scrollRun();
		},
		[clearSelected],
	);

	const setActiveTrait = useCallback(
		(target: [number, number] | null, opts?: { focusName?: boolean; zone?: 'name' | 'rating' | 'description' }) => {
			setCanvasInlineTraitState(target);
			if (target) {
				const zone = opts?.zone ?? 'name';
				setCanvasInlineTraitZone(zone);
				setCanvasInlinePartTraitState((prev) =>
					prev && (prev[0] !== target[0] || prev[1] !== target[1]) ? null : prev,
				);
				setCanvasInlineSetState(null);
				setCanvasInlinePartSetState(null);
				setShowInlineAddSet(false);
				setIsAddingPillar(false);
				if (submodeRef.current === 'edit' || submodeRef.current === 'play') {
					pendingTraitFocusRef.current = { target, focusName: Boolean(opts?.focusName), zone };
					setTraitFocusTick((n) => n + 1);
				}
			} else {
				setCanvasInlinePartTraitState(null);
			}
		},
		[],
	);

	useEffect(() => {
		const pending = pendingTraitFocusRef.current;
		if (!pending) return;
		pendingTraitFocusRef.current = null;
		const { target, focusName, zone } = pending;
		const input = rootElRef.current?.querySelector<HTMLInputElement>(
			`[data-set-index="${target[0]}"] input.trait-name-inline-input`,
		);
		const descInput = rootElRef.current?.querySelector<HTMLInputElement>(
			`[data-set-index="${target[0]}"] input.trait-desc-inline-input`,
		);
		if (submodeRef.current === 'edit') {
			if (zone === 'name' && focusName && input) {
				input.focus();
				if (!isCoarsePointer()) input.select();
				requestCanvasFocus(input);
				return;
			}
			if (zone === 'description' && descInput) {
				descInput.focus();
				if (!isCoarsePointer()) descInput.select();
				requestCanvasFocus(descInput);
				return;
			}
			const el =
				rootElRef.current?.querySelector<HTMLElement>(`[data-set-index="${target[0]}"] .inline-rating-bar`) ||
				rootElRef.current?.querySelector<HTMLElement>(`[data-set-index="${target[0]}"] .inline-style-bar`) ||
				descInput ||
				input ||
				null;
			requestCanvasFocus(el);
		} else if (submodeRef.current === 'play') {
			const playTarget = zone === 'description' ? descInput : input;
			playTarget?.focus();
			if (!isCoarsePointer()) playTarget?.select();
		}
	}, [canvasInlineTrait, traitFocusTick, requestCanvasFocus]);

	const setActiveSet = useCallback((setIdx: number | null) => {
		setCanvasInlineSetState(setIdx);
		if (setIdx !== null) {
			setCanvasInlineTraitState(null);
			setCanvasInlinePartTraitState(null);
			setCanvasInlinePartSetState(null);
			setShowInlineAddSet(false);
			setIsAddingPillar(false);
			if (submodeRef.current === 'edit') {
				pendingSetFocusRef.current = { setIdx, focusNameInput: pendingSetFocusRef.current?.focusNameInput ?? false };
				setSetFocusTick((n) => n + 1);
			}
		}
	}, []);

	useEffect(() => {
		const pending = pendingSetFocusRef.current;
		if (!pending || canvasInlineSet !== pending.setIdx) return;
		pendingSetFocusRef.current = null;
		if (pending.focusNameInput) {
			const nameInput = rootElRef.current?.querySelector<HTMLInputElement>(
				`[data-set-index="${pending.setIdx}"] input.trait-set-name-inline-input`,
			);
			nameInput?.focus();
			if (!isCoarsePointer()) nameInput?.select();
		}
		if (submodeRef.current === 'edit') {
			const el = rootElRef.current?.querySelector<HTMLElement>(`[data-set-index="${pending.setIdx}"]`) || null;
			requestCanvasFocus(el);
		}
	}, [canvasInlineSet, setFocusTick, requestCanvasFocus]);

	const setActivePartSet = useCallback(
		(setIdx: number | null) => {
			setCanvasInlinePartSetState(setIdx);
			if (setIdx !== null) {
				setCanvasInlineTraitState(null);
				setCanvasInlineSetState(null);
				setCanvasInlinePartTraitState(null);
				setShowInlineAddSet(false);
				setIsAddingPillar(false);
				if (submodeRef.current === 'edit') {
					requestCanvasFocus();
				}
			}
		},
		[requestCanvasFocus],
	);

	const setActivePartTrait = useCallback(
		(target: [number, number] | null, triggerEl?: HTMLElement | null) => {
			setCanvasInlinePartTraitState(target);
			if (target) {
				setCanvasInlineTraitState((prev) => (prev && (prev[0] !== target[0] || prev[1] !== target[1]) ? null : prev));
				setCanvasInlineSetState(null);
				setCanvasInlinePartSetState(null);
				setShowInlineAddSet(false);
				setIsAddingPillar(false);
				if (submodeRef.current === 'edit') {
					requestCanvasFocus(triggerEl);
				}
			}
		},
		[requestCanvasFocus],
	);

	const canvasInlineValue = useMemo<CanvasInlineContextValue>(
		() => ({
			activeTrait: canvasInlineTrait,
			activeTraitZone: canvasInlineTraitZone,
			activeSet: canvasInlineSet,
			activePartSet: canvasInlinePartSet,
			activePartTrait: canvasInlinePartTrait,
			setActiveTrait,
			setActiveSet,
			setActivePartSet,
			setActivePartTrait,
			requestCanvasFocus,
		}),
		[
			canvasInlineTrait,
			canvasInlineTraitZone,
			canvasInlineSet,
			canvasInlinePartSet,
			canvasInlinePartTrait,
			setActiveTrait,
			setActiveSet,
			setActivePartSet,
			setActivePartTrait,
			requestCanvasFocus,
		],
	);

	useEffect(() => {
		if (Array.isArray(editing) && editing.length > 0) {
			setCanvasInlineTraitState(null);
			setCanvasInlineSetState(null);
			setCanvasInlinePartSetState(null);
			setCanvasInlinePartTraitState(null);
			setShowInlineAddSet(false);
			setIsAddingPillar(false);
		}
	}, [editing]);

	useEffect(() => {
		setCanvasInlineTraitState(null);
		setCanvasInlineSetState(null);
		setCanvasInlinePartSetState(null);
		setCanvasInlinePartTraitState(null);
		setShowInlineAddSet(false);
		setIsAddingPillar(false);
	}, [submode]);

	useEffect(() => {
		return () => {
			for (const timer of removeTraitTimersRef.current) clearTimeout(timer);
			removeTraitTimersRef.current = [];
			if (scrollToSetTimerRef.current) clearTimeout(scrollToSetTimerRef.current);
		};
	}, []);

	const name = character?.name ?? '';
	const game = getCuriosityGame(character);
	const traitSets = useMemo(() => character?.traitSets ?? [], [character?.traitSets]);

	const pageCount = useMemo(() => {
		const charView = getView(character);
		if (charView?.pageCount) {
			return Math.max(1, Number(charView.pageCount));
		}
		let maxPage = 1;
		for (const ts of character?.traitSets || []) {
			const p = getView(ts)?.page;
			if (p && p > maxPage) maxPage = p;
		}
		return maxPage;
	}, [character]);

	const [activePage, setActivePage] = useState(1);
	const pageTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

	useEffect(() => {
		setActivePage(1);
	}, [character?.id]);

	useEffect(() => {
		setActivePage((prev) => {
			if (prev > pageCount) return pageCount;
			if (prev < 1) return 1;
			return prev;
		});
	}, [pageCount]);

	useEffect(() => {
		if (!editing || editing[0] !== 'traitSet') return;
		const idx = Number(editing[1]);
		const ts = characterRef.current?.traitSets?.[idx];
		if (!ts) return;
		const tsPage = Math.max(1, Math.min(pageCount, Number(getView(ts)?.page) || 1));
		setActivePage(tsPage);
	}, [editing, pageCount]);

	const isPrintSubmode = submode === 'print';
	const effectivePrintBW = isPrintSubmode && printBW;
	const effectivePrintBlank = isPrintSubmode && printBlank;
	const pageJustification = getView(character)?.pageJustification || 'top-base';

	const pageOrientation = (() => {
		const charView = getView(character);
		const o = charView?.pageOrientation || charView?.orientation;
		return o === 'landscape' ? 'landscape' : 'portrait';
	})();
	const isLandscape = pageOrientation === 'landscape';

	const showPageTabs = !isPillarPlay && (submode === 'edit' || (submode === 'play' && pageCount > 1));

	const printPages = useMemo(() => {
		if (isPillarPlay) return [1];
		if (submode === 'print') {
			if (printPageView !== 'all') {
				return [Number(printPageView)];
			}
			const pages: number[] = [];
			for (let i = 1; i <= pageCount; i++) {
				pages.push(i);
			}
			return pages;
		}
		if (showPageTabs) {
			return [Math.max(1, Math.min(pageCount, activePage))];
		}
		const pages: number[] = [];
		for (let i = 1; i <= pageCount; i++) {
			pages.push(i);
		}
		return pages;
	}, [isPillarPlay, submode, printPageView, pageCount, showPageTabs, activePage]);

	const pageNumbers = useMemo(() => {
		const nums: number[] = [];
		for (let i = 1; i <= pageCount; i++) {
			nums.push(i);
		}
		return nums;
	}, [pageCount]);

	const handleAddPage = useCallback(() => {
		const cur = characterRef.current;
		if (!cur || pageCount >= 3) return;
		const nextCount = pageCount + 1;
		const nextChar = structuredClone(cur);
		ensureView(nextChar).pageCount = nextCount;
		updateCharacter(nextChar);
		setActivePage(nextCount);
	}, [pageCount, updateCharacter]);

	const handleRemoveActivePage = useCallback(() => {
		const cur = characterRef.current;
		if (!cur || pageCount <= 1 || activePage <= 1) return;
		const nextChar = structuredClone(cur);
		const nextCount = pageCount - 1;
		for (const ts of nextChar.traitSets || []) {
			if (!ts) continue;
			const p = Number(getView(ts)?.page) || 1;
			if (p === activePage) {
				ensureView(ts).page = activePage - 1;
			} else if (p > activePage) {
				ensureView(ts).page = p - 1;
			}
		}
		ensureView(nextChar).pageCount = nextCount;
		updateCharacter(nextChar);
		setActivePage(activePage - 1);
	}, [activePage, pageCount, updateCharacter]);

	const handlePageTabKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
			let nextIdx = -1;
			if (event.key === 'ArrowRight') nextIdx = (idx + 1) % pageCount;
			else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + pageCount) % pageCount;
			else if (event.key === 'Home') nextIdx = 0;
			else if (event.key === 'End') nextIdx = pageCount - 1;
			if (nextIdx >= 0) {
				event.preventDefault();
				event.stopPropagation();
				setActivePage(nextIdx + 1);
				pageTabRefs.current[nextIdx]?.focus();
			}
		},
		[pageCount],
	);

	const hasAnyWatermark = (() => {
		const wm = getView(character)?.watermark;
		return Boolean(wm?.enabled && wm?.url);
	})();

	const characterSheetStyle = useMemo<CSSProperties>(() => {
		const ctk: ViewBag = getView(character) || {};
		const style: Record<string, string> = {};

		if (isLandscape) {
			style['--page-width'] = '297.1mm';
			style['--page-height'] = '210mm';
		} else {
			style['--page-width'] = '210mm';
			style['--page-height'] = '297.1mm';
		}

		if (ctk.accentColor) style['--color-interactive'] = ctk.accentColor;
		if (ctk.primaryColor) style['--color-primary'] = ctk.primaryColor;
		if (ctk.secondaryColor) {
			style['--color-secondary'] = ctk.secondaryColor;
			if (isHexColor(ctk.secondaryColor)) {
				style['--pp-badge-ink'] = isLightHex(ctk.secondaryColor) ? '#0f172a' : '#ffffff';
			}
		}

		if (ctk.theme?.fonts?.heading) style['--font-heading'] = `'${ctk.theme.fonts.heading}', sans-serif`;
		if (ctk.theme?.fonts?.primary) style['--font-primary'] = `'${ctk.theme.fonts.primary}', sans-serif`;
		if (ctk.theme?.fonts?.secondary) style['--font-secondary'] = `'${ctk.theme.fonts.secondary}', sans-serif`;
		style['--heading-transform'] = ctk.theme?.headingTransform === 'uppercase' ? 'uppercase' : 'none';
		style['--trait-transform'] = ctk.theme?.traitTransform === 'uppercase' ? 'uppercase' : 'none';

		return style as CSSProperties;
	}, [character, isLandscape]);

	const applyFonts = useCallback((ch: Character | undefined) => {
		const ctk = getView(ch);
		if (!ctk || typeof characterCurioFunctions === 'undefined') return;
		const customNames = new Set<string>();
		if (Array.isArray(ctk.customFonts) && characterCurioFunctions.applyCustomFont) {
			ctk.customFonts.forEach((f) => {
				if (f.name && f.url && characterCurioFunctions.applyCustomFont(f.name, f.url)) {
					customNames.add(f.name.trim().toLowerCase());
				}
			});
		}
		if (ctk.theme?.fonts) {
			const isCustom = (fName?: string) => Boolean(fName && customNames.has(fName.trim().toLowerCase()));
			if (ctk.theme.fonts.heading && !isCustom(ctk.theme.fonts.heading) && characterCurioFunctions.loadGoogleFont)
				characterCurioFunctions.loadGoogleFont(ctk.theme.fonts.heading);
			if (ctk.theme.fonts.primary && !isCustom(ctk.theme.fonts.primary) && characterCurioFunctions.loadGoogleFont)
				characterCurioFunctions.loadGoogleFont(ctk.theme.fonts.primary);
			if (ctk.theme.fonts.secondary && !isCustom(ctk.theme.fonts.secondary) && characterCurioFunctions.loadGoogleFont)
				characterCurioFunctions.loadGoogleFont(ctk.theme.fonts.secondary);
		}
		if (ctk.diceConfig && typeof window !== 'undefined') {
			(window as Window & { __characterCurioActiveDiceConfig?: unknown }).__characterCurioActiveDiceConfig =
				ctk.diceConfig;
		}
	}, []);

	useEffect(() => {
		applyFonts(character);
	}, [character, applyFonts]);

	useEffect(() => {
		setInlineCustomPresets(characterCurioFunctions.getCustomSetPresets());
		setPlayCustomPresets(characterCurioFunctions.getCustomSetPresets());
		const unsubscribe = characterCurioFunctions.onCustomSetPresetsChange((next) => {
			setInlineCustomPresets(next);
			setPlayCustomPresets(next);
		});
		let mq: MediaQueryList | null = null;
		let handleMedia: (() => void) | null = null;
		if (typeof window !== 'undefined' && window.matchMedia) {
			mq = window.matchMedia('(max-width: 48rem)');
			setIsMobileViewport(mq.matches);
			handleMedia = () => {
				setIsMobileViewport(Boolean(mq && mq.matches));
			};
			mq.addEventListener('change', handleMedia);
		}
		return () => {
			unsubscribe();
			if (mq && handleMedia) {
				mq.removeEventListener('change', handleMedia);
			}
		};
	}, []);

	useEffect(() => {
		if (!wasPillarPlayRef.current && isPillarPlay) {
			if (typeof window !== 'undefined' && !savedSheetScrollYRef.current) {
				savedSheetScrollYRef.current = window.scrollY || document.documentElement.scrollTop || 0;
			}
		} else if (wasPillarPlayRef.current && !isPillarPlay) {
			const targetY = savedSheetScrollYRef.current;
			savedSheetScrollYRef.current = 0;
			if (typeof window !== 'undefined') {
				window.scrollTo(0, targetY);
				if (typeof requestAnimationFrame === 'function') {
					requestAnimationFrame(() => {
						window.scrollTo(0, targetY);
					});
				}
			}
		}
		wasPillarPlayRef.current = isPillarPlay;
	}, [isPillarPlay]);

	useEffect(() => {
		savedSheetScrollYRef.current = 0;
	}, [character?.id]);

	const sheetUsesPillars = useMemo<boolean>(() => {
		if (!character) return false;
		const explicitPillars = getView(character)?.pillars;
		if (Array.isArray(explicitPillars) && explicitPillars.length > 0) return true;
		if (pageCount > 1) return true;
		const allSets = Array.isArray(character.traitSets) ? character.traitSets : [];
		const visibleBaseSets = allSets.filter((ts) => {
			if (!ts || isHiddenIn(ts, 'play')) return false;
			const vis = resolveVisibility(ts);
			const v = getView(ts);
			if (vis === 'play-only' || v?.playMutable === true) return false;
			return true;
		});
		for (const ts of visibleBaseSets) {
			const v = getView(ts);
			if (typeof v?.pillar === 'string' && v.pillar.trim().length > 0) return true;
			const frameObj = typeof v?.frame === 'object' ? v.frame : null;
			if (
				(v?.style?.body === 'portrait-ring' || frameObj?.array === 'ring' || frameObj?.array === 'arc') &&
				visibleBaseSets.length > 1
			) {
				return true;
			}
			const place = v?.place;
			if (place && typeof place === 'object') {
				const rawW = (place as { width?: unknown }).width;
				const w = typeof rawW === 'string' ? Number(rawW.replace(/%/g, '')) : Number(rawW);
				if (Number.isFinite(w) && w > 0 && w < 99) return true;
				const rawL = (place as { left?: unknown }).left;
				const l = typeof rawL === 'string' ? Number(rawL.replace(/%/g, '')) : Number(rawL);
				if (Number.isFinite(l) && l > 0.5) return true;
			}
		}
		return false;
	}, [character, pageCount]);

	const pillarOptions = useMemo<ReadonlyArray<PillarOption>>(() => {
		const baseKeys = ['prime', 'plus', 'play'];
		const explicit = Array.isArray(getView(character)?.pillars)
			? getView(character)!.pillars!.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
			: [];
		const keys: string[] = [...baseKeys];
		for (const k of explicit) {
			if (!keys.includes(k)) keys.push(k);
		}
		for (const ts of character?.traitSets || []) {
			if (!ts) continue;
			const p = resolveSetPillar(ts);
			if (p && !keys.includes(p)) keys.push(p);
		}
		return [{ key: '', label: 'Auto' }, ...keys.map((k) => ({ key: k, label: getPillarLabel(character, k) }))];
	}, [character]);

	const setSetPillar = useCallback(
		(ts: TraitSet | null | undefined, val: string) => {
			const ch = characterRef.current;
			if (!ts || !ch) return;
			const setIdx = ch.traitSets.indexOf(ts);
			const idx = setIdx !== -1 ? setIdx : ts.id ? ch.traitSets.findIndex((s) => s?.id === ts.id) : -1;
			if (idx === -1) return;
			const nextChar = structuredClone(ch);
			const targetSet = nextChar.traitSets[idx];
			if (!targetSet) return;
			const v = ensureView(targetSet) as Record<string, unknown>;
			const trimmed = String(val || '').trim();
			if (trimmed) v.pillar = trimmed;
			else delete v.pillar;
			updateCharacter(nextChar);
		},
		[updateCharacter],
	);

	const pillarContextValue = useMemo<PillarContextValue>(
		() => ({
			sheetUsesPillars,
			pillarOptions,
			setSetPillar,
		}),
		[sheetUsesPillars, pillarOptions, setSetPillar],
	);

	function getMobileJumpPillLabel(traitSet: TraitSet | null | undefined, orderIdx: number): string {
		if (isNameSet(traitSet)) return character?.name?.trim() || traitSet?.name || 'Name';
		if (traitSet?.name && String(traitSet.name).trim().length) return String(traitSet.name).trim();
		if (traitSet?.noun && String(traitSet.noun).trim().length) return String(traitSet.noun).trim();
		const body = getView(traitSet)?.style?.body;
		if (body === 'image') return 'Portrait';
		return `Set ${orderIdx + 1}`;
	}

	function countStagedDiceForSets(sets: TraitSet[]): number {
		const items = dicePool?.items;
		if (!Array.isArray(items) || !items.length || !sets.length) return 0;
		const names = new Set<string>();
		for (const ts of sets) {
			if (!ts) continue;
			if (isNameSet(ts)) {
				const charName = character?.name?.trim().toLowerCase();
				if (charName) names.add(charName);
				names.add('sheet');
			}
			if (ts.name?.trim()) names.add(ts.name.trim().toLowerCase());
			if (ts.noun?.trim()) names.add(ts.noun.trim().toLowerCase());
			for (const tr of ts.traits || []) {
				if (getView(tr)?.part === 'block') continue;
				if (tr?.name?.trim()) {
					const n = tr.name.trim().toLowerCase();
					names.add(n);
					const alt = resolveAltRoll(tr, ts);
					if (alt) names.add(`${n} (${alt.label.toLowerCase()})`);
				}
				for (const sub of tr?.traits || []) {
					if (sub?.name?.trim()) names.add(sub.name.trim().toLowerCase());
				}
			}
		}
		if (!names.size) return 0;
		let count = 0;
		for (const item of items) {
			const src = String(item?.source || '')
				.trim()
				.toLowerCase();
			if (src && names.has(src)) count++;
		}
		return count;
	}

	const mobilePillarColumns = useMemo<MobilePillarColumn[]>(() => {
		if ((submode !== 'play' && submode !== 'edit') || !character) return [];
		const allSets = Array.isArray(character.traitSets) ? character.traitSets : [];

		if (!sheetUsesPillars) {
			const sheetSets: MobilePillarSetItem[] = [];
			allSets.forEach((ts, idx) => {
				if (submode === 'play' && isHiddenIn(ts, 'play')) return;
				sheetSets.push({
					traitSet: ts,
					index: idx,
					label: getMobileJumpPillLabel(ts, sheetSets.length),
				});
			});
			return [
				{
					key: 'sheet',
					label: getPillarLabel(character, 'sheet'),
					sets: sheetSets,
					stagedCount: countStagedDiceForSets(sheetSets.map((s) => s.traitSet)),
				},
			];
		}

		const explicitPillars = Array.isArray(getView(character)?.pillars)
			? getView(character)!.pillars!.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
			: [];
		const explicitSet = new Set<string>(explicitPillars);
		const byPillar = new Map<string, MobilePillarSetItem[]>();
		const seenCustomKeys: string[] = [];
		const standardOrder = ['prime', 'plus', 'play'];

		const ensureBucket = (key: string) => {
			if (!byPillar.has(key)) {
				byPillar.set(key, []);
				if (!standardOrder.includes(key) && !explicitSet.has(key)) {
					seenCustomKeys.push(key);
				}
			}
			return byPillar.get(key)!;
		};

		for (const expKey of explicitPillars) {
			ensureBucket(expKey);
		}

		allSets.forEach((ts, idx) => {
			if (submode === 'play' && isHiddenIn(ts, 'play')) return;
			const pKey = resolveSetPillar(ts);
			const bucket = ensureBucket(pKey);
			bucket.push({
				traitSet: ts,
				index: idx,
				label: getMobileJumpPillLabel(ts, bucket.length),
			});
		});

		const orderedKeys: string[] = [];
		const pushUnique = (k: string) => {
			if (byPillar.has(k) && !orderedKeys.includes(k)) orderedKeys.push(k);
		};
		for (const expKey of explicitPillars) pushUnique(expKey);
		for (const stdKey of standardOrder) pushUnique(stdKey);
		for (const customKey of seenCustomKeys) pushUnique(customKey);

		return orderedKeys
			.map((key) => {
				const sets = byPillar.get(key) || [];
				const setsForCount = sets.map((s) => s.traitSet);
				return {
					key,
					label: getPillarLabel(character, key),
					sets,
					stagedCount: countStagedDiceForSets(setsForCount),
				};
			})
			.filter((col) => col.sets.length > 0 || explicitSet.has(col.key));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [submode, character, sheetUsesPillars, dicePool]);

	useEffect(() => {
		if (mobilePillarColumns.length > 0 && !mobilePillarColumns.some((c) => c.key === activeMobilePillarKey)) {
			setActiveMobilePillarKey(mobilePillarColumns[0].key);
		}
	}, [mobilePillarColumns, activeMobilePillarKey]);

	const centerActiveJumpPill = useCallback((pillarKey: string) => {
		const stripEl = jumpStripRef.current;
		if (!stripEl || typeof stripEl.querySelector !== 'function') return;
		const pill = stripEl.querySelector(`[data-pillar-pill="${pillarKey}"]`) as HTMLElement | null;
		if (pill && typeof pill.scrollIntoView === 'function') {
			pill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
		}
	}, []);

	const scrollToSetInColumn = useCallback((pillarKey: string, setIndex: number) => {
		const root = rootElRef.current || document;
		const colEl = root.querySelector(`.mobile-pillar-column[data-pillar-key="${pillarKey}"]`) as HTMLElement | null;
		const scope = colEl || root;
		const card = scope.querySelector(`.trait-set[data-set-index="${setIndex}"]`) as HTMLElement | null;
		if (card && typeof card.scrollIntoView === 'function') {
			card.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
		}
	}, []);

	const scrollToPillar = useCallback(
		(pillarKey: string, targetSetIndex?: number) => {
			setActiveMobilePillarKey(pillarKey);
			const root = rootElRef.current || document;
			const colEl = root.querySelector(`.mobile-pillar-column[data-pillar-key="${pillarKey}"]`) as HTMLElement | null;
			if (colEl && typeof colEl.scrollIntoView === 'function') {
				colEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
			}
			if (targetSetIndex !== undefined) {
				if (scrollToSetTimerRef.current) clearTimeout(scrollToSetTimerRef.current);
				scrollToSetTimerRef.current = setTimeout(() => scrollToSetInColumn(pillarKey, targetSetIndex), 180);
			}
			centerActiveJumpPill(pillarKey);
		},
		[centerActiveJumpPill, scrollToSetInColumn],
	);

	useEffect(() => {
		const pending = pendingScrollRef.current;
		if (!pending) return;
		pendingScrollRef.current = null;
		scrollToPillar(pending.pillarKey, pending.targetSetIndex);
	}, [scrollTick, character, scrollToPillar]);

	useEffect(() => {
		if (!isPillarPlay || typeof IntersectionObserver === 'undefined') {
			return;
		}
		const root = rootElRef.current || document;
		const cols = root.querySelectorAll('.mobile-pillar-column[data-pillar-key]');
		if (!cols.length) return;

		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) {
						const rawKey = entry.target.getAttribute('data-pillar-key');
						if (rawKey) {
							setActiveMobilePillarKey(rawKey);
							centerActiveJumpPill(rawKey);
						}
					}
				}
			},
			{ threshold: 0.55 },
		);

		cols.forEach((col) => observer.observe(col));
		return () => {
			observer.disconnect();
		};
	}, [isPillarPlay, submode, mobilePillarColumns, centerActiveJumpPill]);

	const openPlayPresetPicker = useCallback((pillarKey?: string) => {
		setTargetPlayPillar(typeof pillarKey === 'string' && pillarKey.trim().length > 0 ? pillarKey.trim() : null);
		setPlayCustomPresets(characterCurioFunctions.getCustomSetPresets());
		setShowPlayPresetPicker(true);
	}, []);

	const dismissInlineBars = useCallback((): boolean => {
		const hasOpen =
			canvasInlineTrait !== null ||
			canvasInlineSet !== null ||
			canvasInlinePartSet !== null ||
			canvasInlinePartTrait !== null ||
			showInlineAddSet ||
			isAddingPillar;
		if (!hasOpen) return false;
		setCanvasInlineTraitState(null);
		setCanvasInlineSetState(null);
		setCanvasInlinePartSetState(null);
		setCanvasInlinePartTraitState(null);
		setShowInlineAddSet(false);
		setTargetPlayPillar(null);
		setIsAddingPillar(false);
		setNewPillarName('');
		return true;
	}, [
		canvasInlineTrait,
		canvasInlineSet,
		canvasInlinePartSet,
		canvasInlinePartTrait,
		showInlineAddSet,
		isAddingPillar,
	]);

	useImperativeHandle(
		forwardedRef,
		() => ({
			openPlayPresetPicker,
			dismissInlineBars,
		}),
		[openPlayPresetPicker, dismissInlineBars],
	);

	function toggleDesktopPillars() {
		const next = !effectiveDesktopPillars;
		if (next && typeof window !== 'undefined') {
			savedSheetScrollYRef.current = window.scrollY || document.documentElement.scrollTop || 0;
		}
		setInternalDesktopPillars(next);
	}

	const sheetInlineIdRef = useRef<symbol>(Symbol('character-sheet-inline'));

	useEffect(() => {
		return subscribeLocalInlineOpen((sourceId) => {
			if (sourceId !== sheetInlineIdRef.current) {
				setShowInlineAddSet(false);
				setTargetPlayPillar(null);
				setIsAddingPillar(false);
			}
		});
	}, []);

	function toggleInlineAdd(page = 1, triggerEl?: HTMLElement | null, pillarKey?: string) {
		const normalizedPillar = typeof pillarKey === 'string' && pillarKey.trim().length > 0 ? pillarKey.trim() : null;
		const wasOpenHere = showInlineAddSet && inlineAddPage === page && targetPlayPillar === normalizedPillar;
		setInlineAddPage(page);
		setInlineCustomPresets(characterCurioFunctions.getCustomSetPresets());
		if (!wasOpenHere) {
			notifyLocalInlineOpen(sheetInlineIdRef.current);
			setCanvasInlineTraitState(null);
			setCanvasInlineSetState(null);
		}
		setCanvasInlinePartSetState(null);
		setCanvasInlinePartTraitState(null);
		setIsAddingPillar(false);
		setTargetPlayPillar(wasOpenHere ? null : normalizedPillar);
		setShowInlineAddSet(!wasOpenHere);
		if (!wasOpenHere && submode === 'edit') {
			pendingInlineAddFocusRef.current = { triggerEl: triggerEl || null };
		}
	}

	useEffect(() => {
		const pending = pendingInlineAddFocusRef.current;
		if (!pending || !showInlineAddSet) return;
		pendingInlineAddFocusRef.current = null;
		const area = rootElRef.current?.querySelector<HTMLElement>('.inline-add-set-area') || pending.triggerEl || null;
		requestCanvasFocus(area);
	}, [showInlineAddSet, inlineAddPage, requestCanvasFocus]);

	function removeCustomPreset(id: string) {
		const removed = characterCurioFunctions.getCustomSetPresets().find((p) => p.id === id);
		const next = characterCurioFunctions.deleteCustomSetPreset(id);
		setInlineCustomPresets(next);
		setPlayCustomPresets(next);
		if (removed) {
			showToast(`Removed preset "${removed.label}"`, {
				actionLabel: 'Undo',
				onAction: () => {
					characterCurioFunctions.upsertCustomSetPresets([removed]);
				},
			});
		}
	}

	function editCustomPreset(preset: SetPresetEntry, origin: 'edit' | 'play') {
		setEditingCustomPreset(preset);
		setMiniOrigin(origin);
		setShowInlineAddSet(false);
		setShowPlayPresetPicker(false);
		setShowPlayMini(true);
	}

	function openMiniFromInline() {
		setEditingCustomPreset(null);
		setMiniOrigin('edit');
		setShowInlineAddSet(false);
		setShowPlayMini(true);
	}

	function openPlayMini() {
		setEditingCustomPreset(null);
		setMiniOrigin('play');
		setShowPlayPresetPicker(false);
		setShowPlayMini(true);
	}

	function closePlayMini() {
		setShowPlayMini(false);
		setEditingCustomPreset(null);
	}

	function addTraitSet(page = 1, targetPillar?: string) {
		const ch = characterRef.current;
		if (!ch) return;

		const nextChar = structuredClone(ch);
		const traitSet = structuredClone(characterCurioFunctions.defaultTraitSet) as unknown as TraitSet;

		traitSet.name = characterCurioFunctions.nextUniqueName(
			(nextChar.traitSets || []).map((ts) => ts?.name),
			'New Set',
		);
		traitSet.traits = [];
		ensureView(traitSet).header = 'top';
		if ((page ?? 1) > 1) {
			ensureView(traitSet).page = page;
		}
		const normalizedPillar =
			typeof targetPillar === 'string' && targetPillar.trim().length > 0 ? targetPillar.trim() : '';
		if (sheetUsesPillars && normalizedPillar && normalizedPillar !== 'sheet') {
			ensureView(traitSet).pillar = normalizedPillar;
		}
		characterCurioFunctions.ensureTraitSetIds({ traitSets: [...(nextChar.traitSets || []), traitSet] });
		if (!Array.isArray(nextChar.traitSets)) nextChar.traitSets = [];
		nextChar.traitSets.push(traitSet);
		const newTraitSetID = nextChar.traitSets.length - 1;
		updateCharacter(nextChar);
		setShowInlineAddSet(false);
		setTargetPlayPillar(null);
		setIsAddingPillar(false);

		pendingSetFocusRef.current = { setIdx: newTraitSetID, focusNameInput: true };
		setActiveSet(newTraitSetID);
		if (isPillarPlay) {
			pendingScrollRef.current = {
				pillarKey: normalizedPillar || activeMobilePillarKey || 'sheet',
				targetSetIndex: newTraitSetID,
			};
			setScrollTick((n) => n + 1);
		}
	}

	function removeTraitSet(traitSetID: number) {
		const ch = characterRef.current;
		if (!ch || isNameSet(ch.traitSets?.[traitSetID])) return;

		setCanvasInlineSetState(null);
		setCanvasInlineTraitState(null);
		setCanvasInlinePartSetState(null);
		clearSelected();

		const nextChar = structuredClone(ch);
		const entry = characterCurioFunctions.resolveTemplateFor(nextChar, sheetTemplatesRef.current);
		characterCurioFunctions.removeTraitSetFromSheet(nextChar, entry, traitSetID);
		updateCharacter(nextChar);
	}

	function stampPlaySetOptions(traitSet: TraitSet) {
		const v = ensureView(traitSet) as Record<string, unknown>;
		v.visibility = 'play-only';
		v.playMutable = true;
		if (sheetUsesPillars) {
			const pKey = targetPlayPillar || activeMobilePillarKey || mobilePillarColumns[0]?.key || 'sheet';
			v.pillar = pKey;
		} else {
			delete v.pillar;
		}
	}

	function addPresetSet(preset: SetPresetEntry, page?: number) {
		const ch = characterRef.current;
		if (!ch || !preset) return;
		const nextChar = structuredClone(ch);
		const traitSet: TraitSet = characterCurioFunctions.instantiateSetPreset(preset, nextChar, page ?? 1);
		let resolvedScrollPillar = 'sheet';
		if (submode === 'play') {
			stampPlaySetOptions(traitSet);
			resolvedScrollPillar = sheetUsesPillars ? resolveSetPillar(traitSet) : 'sheet';
		} else if (submode === 'edit') {
			const v = ensureView(traitSet) as Record<string, unknown>;
			if (Boolean(characterCurioSetPresets[preset.id])) {
				if (v.visibility === 'play-only') delete v.visibility;
				if (v.pillar === 'play') delete v.pillar;
			}
			if (sheetUsesPillars && targetPlayPillar && targetPlayPillar !== 'sheet') {
				v.pillar = targetPlayPillar;
			}
			resolvedScrollPillar = sheetUsesPillars ? targetPlayPillar || resolveSetPillar(traitSet) : 'sheet';
		}
		setTargetPlayPillar(null);
		if (!Array.isArray(nextChar.traitSets)) nextChar.traitSets = [];
		nextChar.traitSets.push(traitSet);
		const newTraitSetID = nextChar.traitSets.length - 1;
		updateCharacter(nextChar);
		setShowInlineAddSet(false);
		setShowPlayPresetPicker(false);
		if (submode === 'edit') {
			selectElement(['traitSet', newTraitSetID]);
			if (isPillarPlay) {
				pendingScrollRef.current = { pillarKey: resolvedScrollPillar, targetSetIndex: newTraitSetID };
				setScrollTick((n) => n + 1);
			}
		} else if (submode === 'play') {
			pendingScrollRef.current = { pillarKey: resolvedScrollPillar, targetSetIndex: newTraitSetID };
			setScrollTick((n) => n + 1);
		}
	}

	function applyMiniSet(builtSet: TraitSet) {
		const ch = characterRef.current;
		if (!ch || !builtSet) return;
		const nextChar = structuredClone(ch);
		const traitSet: TraitSet = structuredClone(builtSet);
		if (typeof traitSet.name === 'string' && traitSet.name.trim().length > 0) {
			traitSet.name = characterCurioFunctions.nextUniqueName(
				(nextChar.traitSets || []).map((ts) => ts?.name),
				traitSet.name.trim(),
			);
		}
		let resolvedScrollPillar = 'sheet';
		if (miniOrigin === 'play') {
			stampPlaySetOptions(traitSet);
			resolvedScrollPillar = sheetUsesPillars ? resolveSetPillar(traitSet) : 'sheet';
		} else {
			if ((inlineAddPage ?? 1) > 1) {
				ensureView(traitSet).page = inlineAddPage;
			}
			if (sheetUsesPillars && targetPlayPillar && targetPlayPillar !== 'sheet') {
				ensureView(traitSet).pillar = targetPlayPillar;
			}
			resolvedScrollPillar = sheetUsesPillars ? targetPlayPillar || resolveSetPillar(traitSet) : 'sheet';
		}
		setTargetPlayPillar(null);
		characterCurioFunctions.ensureTraitSetIds({ traitSets: [...(nextChar.traitSets || []), traitSet] });
		if (!Array.isArray(nextChar.traitSets)) nextChar.traitSets = [];
		nextChar.traitSets.push(traitSet);
		const newTraitSetID = nextChar.traitSets.length - 1;
		updateCharacter(nextChar);
		setShowPlayMini(false);
		if (submode === 'edit') {
			selectElement(['traitSet', newTraitSetID]);
			if (isPillarPlay) {
				pendingScrollRef.current = { pillarKey: resolvedScrollPillar, targetSetIndex: newTraitSetID };
				setScrollTick((n) => n + 1);
			}
		} else if (submode === 'play') {
			pendingScrollRef.current = { pillarKey: resolvedScrollPillar, targetSetIndex: newTraitSetID };
			setScrollTick((n) => n + 1);
		}
	}

	function startAddPillar(triggerEl?: HTMLElement | null) {
		notifyLocalInlineOpen(sheetInlineIdRef.current);
		setShowInlineAddSet(false);
		setCanvasInlineTraitState(null);
		setCanvasInlineSetState(null);
		setCanvasInlinePartSetState(null);
		setCanvasInlinePartTraitState(null);
		setIsAddingPillar(true);
		setNewPillarName('');
		pendingPillarFocusRef.current = { triggerEl: triggerEl || null };
	}

	useEffect(() => {
		if (!isAddingPillar) return;
		const pending = pendingPillarFocusRef.current;
		pendingPillarFocusRef.current = null;
		if (submode === 'edit') {
			const formArea =
				rootElRef.current?.querySelector<HTMLElement>(
					'.inline-add-pillar-area, .mobile-set-jump-strip .pillar-inline-form',
				) ||
				pending?.triggerEl ||
				null;
			requestCanvasFocus(formArea);
		}
		pillarInputRef.current?.focus();
	}, [isAddingPillar, submode, requestCanvasFocus]);

	function cancelAddPillar() {
		setIsAddingPillar(false);
		setNewPillarName('');
	}

	function onPillarInputKeydown(event: ReactKeyboardEvent<HTMLInputElement>) {
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			cancelAddPillar();
		} else if (event.key === 'Enter') {
			event.preventDefault();
			confirmAddPillar();
		}
	}

	function confirmAddPillar(event?: FormEvent<HTMLFormElement>) {
		event?.preventDefault();
		const ch = characterRef.current;
		if (!ch) return;
		const nextChar = structuredClone(ch);
		const wasUnified = !sheetUsesPillars;
		const charView = ensureView(nextChar);
		let existingKeys: string[];
		if (wasUnified) {
			existingKeys = ['sheet'];
		} else if (Array.isArray(charView.pillars) && charView.pillars.length > 0) {
			existingKeys = [...charView.pillars];
		} else if (mobilePillarColumns.length > 0) {
			existingKeys = mobilePillarColumns.map((c) => c.key);
		} else {
			const collected: string[] = [];
			for (const ts of nextChar.traitSets || []) {
				if (!ts) continue;
				const p = resolveSetPillar(ts);
				if (p && !collected.includes(p)) collected.push(p);
			}
			existingKeys = collected.length ? collected : ['prime'];
		}
		const rawLabel = newPillarName.trim() || `Pillar ${existingKeys.length + 1}`;
		const baseSlug =
			rawLabel
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-+|-+$/g, '') || 'pillar';
		const taken = new Set(existingKeys);
		let newKey = baseSlug;
		let suffix = 2;
		while (taken.has(newKey)) {
			newKey = `${baseSlug}-${suffix++}`;
		}
		if (wasUnified && Array.isArray(nextChar.traitSets)) {
			for (const ts of nextChar.traitSets) {
				if (!ts || isHiddenIn(ts, 'play')) continue;
				const tsView = ensureView(ts);
				if (!tsView.pillar) {
					tsView.pillar = 'sheet';
				}
			}
		}
		existingKeys.push(newKey);
		charView.pillars = existingKeys;
		if (!charView.labels || typeof charView.labels !== 'object') charView.labels = {};
		if (!charView.labels.pillars || typeof charView.labels.pillars !== 'object') charView.labels.pillars = {};
		charView.labels.pillars[newKey] = rawLabel;
		setIsAddingPillar(false);
		setNewPillarName('');
		updateCharacter(nextChar);
		if (isPillarPlay) {
			pendingScrollRef.current = { pillarKey: newKey };
			setScrollTick((n) => n + 1);
		}
	}

	function addTrait(traitSetID: number) {
		const ch = characterRef.current;
		if (!ch || !ch.traitSets?.[traitSetID]) return;
		const nextChar = structuredClone(ch);
		const traitSet = nextChar.traitSets[traitSetID];
		const noun = traitSet.noun && traitSet.noun.length ? traitSet.noun : 'Trait';

		const trait = structuredClone(characterCurioFunctions.defaultTrait) as unknown as Trait;
		trait.name = characterCurioFunctions.nextUniqueName(
			(Array.isArray(traitSet.traits) ? traitSet.traits : []).map((tr) => tr?.name),
			`New ${noun}`,
		);
		const setR = isNameSet(traitSet) ? undefined : getRating(traitSet);
		if (setR?.type === 'Pip') {
			trait.rating = { value: [false] };
		} else if (setR?.type === 'Counter') {
			trait.rating = { value: [typeof setR.value?.[0] === 'number' ? setR.value[0] : 0] };
		} else if (setR?.type === 'Dice') {
			const allowed = characterCurioFunctions.getTraitSetRatings(traitSet);
			const fallbackDie = allowed.includes(8) ? 8 : allowed[0] || 6;
			const setDice = ratingDice(setR);
			trait.rating = {
				value: setDice.length ? [...setDice] : [fallbackDie, fallbackDie],
			};
			if (traitSet.pool === true) trait.pool = true;
		} else if (!isNameSet(traitSet) && traitSet.rating === null) {
			delete trait.rating;
		} else {
			const allowed = characterCurioFunctions.getTraitSetRatings(traitSet);
			const cur =
				trait.rating &&
				typeof trait.rating === 'object' &&
				trait.rating.type === 'Die' &&
				Array.isArray(trait.rating.value)
					? Number(trait.rating.value[0]) || 0
					: 0;
			const isDefaultLadder = allowed.length === DIE_LADDER.length && allowed.every((x, i) => x === DIE_LADDER[i]);
			if (allowed.length > 0 && !allowed.includes(cur)) {
				trait.rating = isDefaultLadder
					? { type: 'Die', value: [allowed[0]] }
					: { type: 'Die', value: [allowed[0]], range: allowed.slice() };
			} else if (!isDefaultLadder && allowed.length > 0 && trait.rating && typeof trait.rating === 'object') {
				trait.rating.range = allowed.slice();
			}
		}

		if (!Array.isArray(traitSet.traits)) traitSet.traits = [];
		traitSet.traits.push(trait);
		const newTraitID = traitSet.traits.length - 1;
		updateCharacter(nextChar);

		const isPlayMutable = Boolean(getView(traitSet)?.playMutable || resolveVisibility(traitSet) === 'play-only');
		if (submode === 'edit' || (submode === 'play' && isPlayMutable)) {
			setActiveTrait([traitSetID, newTraitID], { zone: 'name', focusName: true });
		} else {
			selectElement(['trait', traitSetID, newTraitID]);
		}
	}

	function removeTrait(traitSetID: number, traitID: number) {
		setCanvasInlineTraitState(null);
		clearSelected();

		const timer = setTimeout(() => {
			removeTraitTimersRef.current = removeTraitTimersRef.current.filter((t) => t !== timer);
			const ch = characterRef.current;
			if (!ch) return;
			const nextChar = structuredClone(ch);
			const entry = characterCurioFunctions.resolveTemplateFor(nextChar, sheetTemplatesRef.current);
			characterCurioFunctions.removeTraitFromSheet(nextChar, entry, traitSetID, traitID);
			updateCharacter(nextChar);
		}, 200);
		removeTraitTimersRef.current.push(timer);
	}

	function exportCharacter() {
		if (character) onExportCharacter?.(character.id);
	}

	function hasWatermark(pageIndex: number) {
		const wm = getView(character)?.watermark;
		if (!wm || !wm.enabled || !wm.url) return false;
		if (!wm.page || wm.page === 'all') return true;
		return Number(wm.page) === Number(pageIndex);
	}

	function getWatermarkStyle(pageIndex: number): CSSProperties | undefined {
		const wm = getView(character)?.watermark;
		if (!wm) return undefined;
		const url = characterCurioFunctions.safeImageUrl(wm.url);
		if (!url) return undefined;
		const opacity = Number(wm.opacity);
		const scale = Number(wm.scale);
		return {
			backgroundImage: `url('${url}')`,
			opacity: isNaN(opacity) ? 0.08 : opacity,
			backgroundSize: `${isNaN(scale) ? 75 : scale}%`,
		};
	}

	function handlePrint() {
		let cleanup: (() => void) | null = null;
		if (isLandscape) {
			const style = document.createElement('style');
			style.id = 'dynamic-print-page';
			style.textContent = '@page { size: landscape; margin: 8mm; }';
			document.head.appendChild(style);
			cleanup = () => {
				style.remove();
				window.removeEventListener('afterprint', cleanup!);
			};
			window.addEventListener('afterprint', cleanup, { once: true });
		}
		window.print();
		if (cleanup) {
			setTimeout(cleanup, 1000);
		}
	}

	function getSheetSections(pageIndex: number): SheetSection[] {
		return gridGetSheetSections(traitSets, pageIndex, submode);
	}

	function columnStackItems(col: MobilePillarColumn): { index: number; label: string }[] {
		return col.sets.map((s) => ({ index: s.index, label: s.label }));
	}

	const isSingleMobilePillar = mobilePillarColumns.length === 1;
	const singlePillarSubItems = isSingleMobilePillar ? columnStackItems(mobilePillarColumns[0]) : [];

	const modalPortal =
		typeof document !== 'undefined'
			? createPortal(
					<>
						<ModalDialog
							open={showPlayPresetPicker}
							label="Add set"
							dialogClass="modal-style-gallery"
							onClose={() => setShowPlayPresetPicker(false)}
						>
							<button
								type="button"
								className="modal-close"
								aria-label="Close"
								onClick={(e) => {
									e.preventDefault();
									setShowPlayPresetPicker(false);
								}}
							>
								<i className="fas fa-times" aria-hidden="true" />
							</button>
							<div className="modal-inner">
								<div className="modal-header-actions">
									<h2>
										<i className="fas fa-layer-group" aria-hidden="true" /> Add Set
									</h2>
									<button
										type="button"
										className="btn-preset-add btn-open-mini btn-gallery-mini"
										onClick={(e) => {
											e.stopPropagation();
											openPlayMini();
										}}
									>
										<i className="fas fa-th-large" aria-hidden="true" /> Set Builder
									</button>
								</div>
								<Suspense fallback={null}>
									<div className="preset-gallery-grid">
										{PLAY_BUILT_IN_PRESETS.map((preset) => (
											<PresetGalleryCard
												key={`play-builtin-${preset.id}`}
												preset={preset}
												diceConfig={getView(character)?.diceConfig}
												onAdd={() => addPresetSet(preset)}
											/>
										))}
										{playCustomPresets.map((preset) => (
											<PresetGalleryCard
												key={`play-custom-${preset.id}`}
												preset={preset}
												diceConfig={getView(character)?.diceConfig}
												editable
												editLabel="Edit saved preset"
												deletable
												deleteLabel="Delete saved preset"
												onAdd={() => addPresetSet(preset)}
												onEdit={() => editCustomPreset(preset, 'play')}
												onDelete={() => removeCustomPreset(preset.id)}
											/>
										))}
									</div>
								</Suspense>
							</div>
						</ModalDialog>
						{showPlayMini && TraitSetMiniComp && (
							<TraitSetMiniComp
								editingPreset={editingCustomPreset}
								character={character}
								applyLabel={miniOrigin === 'play' ? 'Add Set' : 'Add to Sheet'}
								onApplyToSet={applyMiniSet}
								onClose={closePlayMini}
								onSaved={() => setPlayCustomPresets(characterCurioFunctions.getCustomSetPresets())}
							/>
						)}
					</>,
					document.body,
				)
			: null;

	const renderInlinePresetArea = (targetPage: number) => (
		<div className="inline-add-set-area">
			<div className="inline-add-header">
				<span className="inline-add-title">
					<i className="fas fa-layer-group" aria-hidden="true" /> Presets
				</span>
				<div className="inline-add-quick-actions">
					<button
						type="button"
						className="btn-inline-quick btn-inline-mini"
						onClick={(e) => {
							e.stopPropagation();
							openMiniFromInline();
						}}
					>
						<i className="fas fa-th-large" aria-hidden="true" /> Set Builder
					</button>
					<button
						type="button"
						className="btn-inline-close"
						title="Close"
						aria-label="Close"
						onClick={(e) => {
							e.stopPropagation();
							setShowInlineAddSet(false);
							setTargetPlayPillar(null);
						}}
					>
						<i className="fas fa-times" aria-hidden="true" />
					</button>
				</div>
			</div>
			<Suspense fallback={null}>
				<div className="preset-gallery-grid">
					{INLINE_BUILT_IN_PRESETS.map((preset) => (
						<PresetGalleryCard
							key={`builtin-${preset.id}`}
							preset={preset}
							diceConfig={getView(character)?.diceConfig}
							onAdd={() => addPresetSet(preset, targetPage)}
						/>
					))}
					{inlineCustomPresets.map((preset) => (
						<PresetGalleryCard
							key={`custom-${preset.id}`}
							preset={preset}
							diceConfig={getView(character)?.diceConfig}
							editable
							editLabel="Edit saved preset"
							deletable
							deleteLabel="Delete saved preset"
							onAdd={() => addPresetSet(preset, targetPage)}
							onEdit={() => editCustomPreset(preset, 'edit')}
							onDelete={() => removeCustomPreset(preset.id)}
						/>
					))}
				</div>
			</Suspense>
		</div>
	);

	return (
		<CanvasInlineContext.Provider value={canvasInlineValue}>
			<PillarContext.Provider value={pillarContextValue}>
				<section
					ref={rootElRef}
					className={cn(
						'character-sheet',
						`submode-${submode}`,
						`orientation-${pageOrientation}`,
						isPrintSubmode && 'print-sheet',
						effectivePrintBlank && 'print-blank-mode',
						effectivePrintBW && 'print-bw',
						hasAnyWatermark && 'has-watermark',
						isPillarPlay && 'pillar-deck-view',
					)}
					data-sheet-zoom={!isPrintSubmode && !isPillarPlay && sheetZoom !== 1 ? String(sheetZoom) : undefined}
					style={characterSheetStyle}
				>
					{submode === 'print' && (
						<Suspense fallback={null}>
							<PrintToolbar
								printBlank={printBlank}
								printBW={printBW}
								printPageView={printPageView}
								pageCount={pageCount}
								onPrint={handlePrint}
								onExport={exportCharacter}
								onShare={() => onShareCharacter?.(printBlank)}
								onUpdatePrintBlank={setPrintBlank}
								onUpdatePrintBW={setPrintBW}
								onUpdatePrintPageView={setPrintPageView}
							/>
						</Suspense>
					)}

					{showPageTabs && (
						<div className="sheet-page-bar font-ui" onClick={(e) => e.stopPropagation()}>
							<div className="sheet-page-tablist" role="tablist" aria-label="Sheet pages">
								{pageNumbers.map((p, idx) => {
									const isCurrent = activePage === p;
									return (
										<button
											key={`sheet-page-tab-${p}`}
											ref={(el) => {
												pageTabRefs.current[idx] = el;
											}}
											id={`sheet-page-tab-${p}`}
											type="button"
											role="tab"
											aria-selected={isCurrent}
											tabIndex={isCurrent ? 0 : -1}
											className="sheet-page-tab"
											onClick={(e) => {
												e.stopPropagation();
												setActivePage(p);
											}}
											onKeyDown={(e) => handlePageTabKeyDown(e, idx)}
										>
											Page {p}
										</button>
									);
								})}
							</div>
							{submode === 'edit' && (
								<div className="sheet-page-actions">
									{pageCount < 3 && (
										<button
											type="button"
											className="sheet-page-action-btn"
											title="Add page"
											aria-label="Add page"
											onClick={(e) => {
												e.stopPropagation();
												handleAddPage();
											}}
										>
											<Plus className="size-3.5" aria-hidden="true" />
											<span>Page</span>
										</button>
									)}
									{pageCount > 1 && activePage > 1 && (
										<button
											type="button"
											className="sheet-page-action-btn sheet-page-remove-btn"
											title={`Remove Page ${activePage}`}
											aria-label={`Remove Page ${activePage}`}
											onClick={(e) => {
												e.stopPropagation();
												handleRemoveActivePage();
											}}
										>
											<Trash2 className="size-3.5" aria-hidden="true" />
										</button>
									)}
								</div>
							)}
						</div>
					)}

					<div className={cn('pages', `orientation-${pageOrientation}`)}>
						{printPages.map((pageIndex) => (
							<div
								key={`page-${pageIndex}`}
								id={showPageTabs ? `sheet-page-panel-${pageIndex}` : undefined}
								role={showPageTabs ? 'tabpanel' : undefined}
								aria-labelledby={showPageTabs ? `sheet-page-tab-${pageIndex}` : undefined}
								className={cn(
									'page',
									`page-${pageIndex}`,
									`orientation-${pageOrientation}`,
									`page-justification-${pageJustification}`,
								)}
							>
								{hasWatermark(pageIndex) && <div className="page-watermark" style={getWatermarkStyle(pageIndex)} />}

								<div className="page-inner">
									{isPillarPlay && pageIndex === 1 && mobilePillarColumns.length > 0 && (
										<nav
											ref={jumpStripRef}
											className={cn(
												'mobile-set-jump-strip',
												isSingleMobilePillar && !sheetUsesPillars && 'is-unified-sheet-strip',
											)}
											aria-label="Character pillars"
										>
											{isSingleMobilePillar ? (
												<>
													{sheetUsesPillars && (
														<span className="jump-pillar-tag" data-pillar-pill={mobilePillarColumns[0].key}>
															<span className="jump-pill-label">{mobilePillarColumns[0].label}</span>
															{mobilePillarColumns[0].stagedCount > 0 && (
																<span className="jump-pill-badge">{mobilePillarColumns[0].stagedCount}</span>
															)}
														</span>
													)}
													{(sheetUsesPillars || singlePillarSubItems.length > 2) &&
														singlePillarSubItems.map((sub) => (
															<button
																key={`jump-sub-${sub.index}`}
																type="button"
																className="jump-pill jump-pill-sub"
																onClick={(e) => {
																	e.stopPropagation();
																	scrollToSetInColumn(mobilePillarColumns[0].key, sub.index);
																}}
															>
																<span className="jump-pill-label">{sub.label}</span>
															</button>
														))}
													<button
														type="button"
														className="jump-pill jump-pill-add-card jump-pill-add-set"
														title="Add Set"
														onClick={(e) => {
															e.stopPropagation();
															if (submode === 'edit') {
																addTraitSet(1, mobilePillarColumns[0]?.key);
															} else {
																openPlayPresetPicker();
															}
														}}
													>
														<i className="fas fa-plus" aria-hidden="true" />{' '}
														<span className="jump-pill-label">Set</span>
													</button>
												</>
											) : (
												mobilePillarColumns.map((col) => (
													<button
														key={`jump-pillar-${col.key}`}
														type="button"
														className={cn('jump-pill', activeMobilePillarKey === col.key && 'active')}
														data-pillar-pill={col.key}
														aria-current={activeMobilePillarKey === col.key ? 'true' : undefined}
														onClick={(e) => {
															e.stopPropagation();
															scrollToPillar(col.key);
														}}
													>
														<span className="jump-pill-label">{col.label}</span>
														{col.stagedCount > 0 && <span className="jump-pill-badge">{col.stagedCount}</span>}
													</button>
												))
											)}
											{isAddingPillar ? (
												<form
													className="pillar-inline-form"
													onSubmit={confirmAddPillar}
													onClick={(e) => e.stopPropagation()}
												>
													<input
														ref={pillarInputRef}
														value={newPillarName}
														onChange={(e) => setNewPillarName(e.target.value)}
														type="text"
														className="pillar-inline-input"
														placeholder="Pillar name..."
														aria-label="New pillar name"
														onKeyDown={onPillarInputKeydown}
													/>
													<button
														type="submit"
														className="btn-pillar-inline"
														title="Create pillar"
														aria-label="Create pillar"
													>
														<i className="fas fa-check" aria-hidden="true" />
													</button>
													<button
														type="button"
														className="btn-pillar-inline btn-pillar-inline-cancel"
														title="Cancel"
														aria-label="Cancel"
														onClick={(e) => {
															e.stopPropagation();
															cancelAddPillar();
														}}
													>
														<i className="fas fa-times" aria-hidden="true" />
													</button>
												</form>
											) : (
												<button
													type="button"
													className="jump-pill jump-pill-add-pillar"
													title="Add Pillar"
													onClick={(e) => {
														e.stopPropagation();
														startAddPillar();
													}}
												>
													<i className="fas fa-plus" aria-hidden="true" />{' '}
													<span className="jump-pill-label">Pillar</span>
												</button>
											)}
											{!isMobileViewport && (submode === 'play' || submode === 'edit') && (
												<button
													type="button"
													className="jump-pill jump-pill-view-toggle"
													onClick={(e) => {
														e.stopPropagation();
														toggleDesktopPillars();
													}}
													title={effectiveDesktopPillars ? 'Switch to Sheet View' : 'Switch to Pillars Deck'}
												>
													<i
														className={effectiveDesktopPillars ? 'fas fa-file-alt' : 'fas fa-building-columns'}
														aria-hidden="true"
													/>
													<span className="jump-pill-label">{effectiveDesktopPillars ? 'Sheet' : 'Pillars'}</span>
												</button>
											)}
										</nav>
									)}

									{isPillarPlay && pageIndex === 1 ? (
										<div className={cn('mobile-pillar-track', isSingleMobilePillar && 'is-single-pillar')}>
											{mobilePillarColumns.map((col) => (
												<div key={`pillar-col-${col.key}`} className="mobile-pillar-column" data-pillar-key={col.key}>
													{!isSingleMobilePillar && (
														<div className="mobile-substack-bar">
															{columnStackItems(col).map((sub) => (
																<button
																	key={`substack-${col.key}-${sub.index}`}
																	type="button"
																	className="substack-pill"
																	onClick={(e) => {
																		e.stopPropagation();
																		scrollToSetInColumn(col.key, sub.index);
																	}}
																>
																	{sub.label}
																</button>
															))}
															<button
																type="button"
																className="substack-pill substack-pill-add-set jump-pill-add-card"
																title={`Add set to ${col.label}`}
																aria-label={`Add set to ${col.label}`}
																onClick={(e) => {
																	e.stopPropagation();
																	if (submode === 'edit') {
																		addTraitSet(1, col.key);
																	} else {
																		openPlayPresetPicker(col.key);
																	}
																}}
															>
																<i className="fas fa-plus" aria-hidden="true" /> Set
															</button>
														</div>
													)}

													{character &&
														col.sets.map((item) => (
															<TraitSetBlock
																key={`mobile-set-${item.index}`}
																character={character}
																traitSetID={item.index}
																submode={submode}
																editing={editing}
																viewY={viewY}
																printBlank={effectivePrintBlank}
																isPillarPlay={true}
																onSelectElement={selectElement}
																onUpdateCharacter={updateCharacter}
																onRemoveTrait={removeTrait}
																onRemoveTraitSet={removeTraitSet}
																onAddTrait={addTrait}
																onAddDieToRoller={(die) => onAddDieToRoller?.(die)}
															/>
														))}

													{submode === 'edit' ? (
														<div className="sheet-add-set-bar pillar-edit-add-bar">
															<div className="add-set-slot slot-center sheet-organic-builder">
																<button
																	type="button"
																	className="btn-sheet-add btn-sheet-add-primary"
																	onClick={(e) => {
																		e.stopPropagation();
																		addTraitSet(1, col.key);
																	}}
																>
																	<i className="fas fa-plus" aria-hidden="true" /> Set
																</button>
																<button
																	type="button"
																	className={cn(
																		'btn-sheet-add btn-presets-toggle',
																		showInlineAddSet && targetPlayPillar === col.key && 'active',
																	)}
																	aria-expanded={showInlineAddSet && targetPlayPillar === col.key}
																	onClick={(e) => {
																		e.stopPropagation();
																		toggleInlineAdd(1, e.currentTarget, col.key);
																	}}
																>
																	<i className="fas fa-layer-group" aria-hidden="true" /> Presets
																</button>
															</div>
															{showInlineAddSet && targetPlayPillar === col.key && renderInlinePresetArea(1)}
														</div>
													) : (
														<button
															type="button"
															className="btn-mobile-add-play-card"
															onClick={(e) => {
																e.stopPropagation();
																openPlayPresetPicker(col.key);
															}}
														>
															<i className="fas fa-plus" aria-hidden="true" /> Add Set
														</button>
													)}
												</div>
											))}
										</div>
									) : (
										<div className="mobile-carousel-track">
											{pageIndex > 1 && (
												<header className="page-header page-2-header">
													<div className="page-2-header-inner">
														<div className="page-2-title">{name}</div>
														<div className="page-2-badge">
															{game ? `${game} — ` : ''}Page {pageIndex} of {pageCount}
														</div>
													</div>
												</header>
											)}

											{!isPillarPlay && (
												<div className="sheet-layout classic-grid-sections">
													{getSheetSections(pageIndex).map((section, secIdx) => (
														<div
															key={`classic-grid-${secIdx}`}
															className={cn(
																'columns',
																'sheet-columns',
																section.type === 'grid' ? 'sheet-grid' : 'cols-1',
															)}
															style={
																section.type === 'grid'
																	? parseCssTextToStyle(gridGetSheetGridStyle(section))
																	: undefined
															}
														>
															{character &&
																section.ordered.map(({ traitSet: tsItem, index: setIdx }) => (
																	<TraitSetBlock
																		key={setIdx}
																		character={character}
																		traitSetID={setIdx}
																		submode={submode}
																		editing={editing}
																		viewY={viewY}
																		printBlank={effectivePrintBlank}
																		isPillarPlay={false}
																		style={parseCssTextToStyle(section.cells[setIdx]?.style)}
																		className={getView(tsItem)?.flex === false ? 'trait-set-content' : undefined}
																		onSelectElement={selectElement}
																		onUpdateCharacter={updateCharacter}
																		onRemoveTrait={removeTrait}
																		onRemoveTraitSet={removeTraitSet}
																		onAddTrait={addTrait}
																		onAddDieToRoller={(die) => onAddDieToRoller?.(die)}
																	/>
																))}
														</div>
													))}

													{submode === 'edit' ? (
														<div className="sheet-add-set-bar">
															<div className="add-set-slot slot-center sheet-organic-builder">
																<button
																	type="button"
																	className="btn-sheet-add btn-sheet-add-primary"
																	onClick={(e) => {
																		e.stopPropagation();
																		addTraitSet(pageIndex);
																	}}
																>
																	<i className="fas fa-plus" aria-hidden="true" /> Set
																</button>
																<button
																	type="button"
																	className={cn(
																		'btn-sheet-add btn-presets-toggle',
																		showInlineAddSet && inlineAddPage === pageIndex && 'active',
																	)}
																	aria-expanded={showInlineAddSet && inlineAddPage === pageIndex}
																	onClick={(e) => {
																		e.stopPropagation();
																		toggleInlineAdd(pageIndex, e.currentTarget);
																	}}
																>
																	<i className="fas fa-layer-group" aria-hidden="true" /> Presets
																</button>
																<button
																	type="button"
																	className={cn('btn-sheet-add btn-pillar-toggle', isAddingPillar && 'active')}
																	aria-expanded={isAddingPillar}
																	onClick={(e) => {
																		e.stopPropagation();
																		if (isAddingPillar) cancelAddPillar();
																		else startAddPillar(e.currentTarget);
																	}}
																>
																	<i className="fas fa-building-columns" aria-hidden="true" /> Pillar
																</button>
															</div>

															{isAddingPillar && (
																<div className="inline-add-pillar-area">
																	<div className="inline-add-header">
																		<span className="inline-add-title">
																			<i className="fas fa-building-columns" aria-hidden="true" /> Add Pillar
																		</span>
																		<button
																			type="button"
																			className="btn-inline-close"
																			title="Close"
																			aria-label="Close"
																			onClick={(e) => {
																				e.stopPropagation();
																				cancelAddPillar();
																			}}
																		>
																			<i className="fas fa-times" aria-hidden="true" />
																		</button>
																	</div>
																	<form
																		className="pillar-inline-form"
																		onSubmit={confirmAddPillar}
																		onClick={(e) => e.stopPropagation()}
																	>
																		<input
																			ref={pillarInputRef}
																			value={newPillarName}
																			onChange={(e) => setNewPillarName(e.target.value)}
																			type="text"
																			className="pillar-inline-input"
																			placeholder="Pillar name..."
																			aria-label="New pillar name"
																			onKeyDown={onPillarInputKeydown}
																		/>
																		<button
																			type="submit"
																			className="btn-pillar-inline"
																			title="Create pillar"
																			aria-label="Create pillar"
																		>
																			<i className="fas fa-check" aria-hidden="true" />
																		</button>
																		<button
																			type="button"
																			className="btn-pillar-inline btn-pillar-inline-cancel"
																			title="Cancel"
																			aria-label="Cancel"
																			onClick={(e) => {
																				e.stopPropagation();
																				cancelAddPillar();
																			}}
																		>
																			<i className="fas fa-times" aria-hidden="true" />
																		</button>
																	</form>
																</div>
															)}

															{showInlineAddSet && inlineAddPage === pageIndex && renderInlinePresetArea(pageIndex)}
														</div>
													) : (
														submode === 'play' &&
														pageIndex === pageCount && (
															<div className="sheet-add-set-bar">
																<button
																	type="button"
																	className="btn-mobile-add-play-card"
																	onClick={(e) => {
																		e.stopPropagation();
																		openPlayPresetPicker();
																	}}
																>
																	<i className="fas fa-plus" aria-hidden="true" /> Add Set
																</button>
															</div>
														)
													)}
												</div>
											)}
										</div>
									)}
								</div>
							</div>
						))}
					</div>

					{modalPortal}
				</section>
			</PillarContext.Provider>
		</CanvasInlineContext.Provider>
	);
});

export default CharacterSheet;

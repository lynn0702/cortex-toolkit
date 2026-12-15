import { Check, Download, Minus, Plus, Save, Trash2, Undo2, Upload, X } from 'lucide-react';
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ChangeEvent,
	type CSSProperties,
	type FormEvent,
} from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import { describeExternalFontUrl } from '@engine/font-url.ts';
import { normalizeZoom } from '@engine/frame-geometry.ts';
import {
	DIE_LADDER,
	ensureCuriosityPortrait,
	ensureView,
	getCuriosityPortrait,
	getIdentityText,
	getPillarLabel,
	getRating,
	getView,
	hasPlotPoints,
	hasTemplateListing,
	isNameSet,
	nextVisibility,
	ratingDice,
	resolvePlotPoints,
	resolveRange,
	resolveSetPillar,
	resolveVisibility,
	setIdentityText,
	setRatingDice,
	setRatingDie,
	type Character,
	type IdentityFieldKey,
	type TemplateListing,
	type TraitSet,
	type Visibility,
} from '@engine/model.ts';
import type { EditingPath } from '@/hooks/useHistory.ts';
import { useSheetTheme } from '@/hooks/useSheetTheme.ts';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import ColorPicker from './ColorPicker.tsx';
import FontPicker from './FontPicker.tsx';
import PageLayoutMini from './PageLayoutMini.tsx';
import TagEditor from './TagEditor.tsx';
import VisibilityEye from './VisibilityEye.tsx';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface NameEditorProps {
	character: Character;
	open: boolean;
	tab?: 'sheet' | 'page' | 'theme' | string;
	viewY?: number | null;
	onSelectElement?: (selector: EditingPath) => void;
	onUpdateCharacter: (character: Character) => void;
	onSaveSheetTemplate?: () => void;
	onExportSheetTemplate?: () => void;
}

type NameRatingMode = 'Die' | 'Dice' | 'Pip' | 'Counter' | 'None';

const NAME_RATING_MODES: ReadonlyArray<NameRatingMode> = ['Die', 'Dice', 'Pip', 'Counter', 'None'];

const BORDER_OPTIONS: ReadonlyArray<{ id: 'none' | 'block' | 'line'; label: string }> = [
	{ id: 'none', label: 'None' },
	{ id: 'block', label: 'Block' },
	{ id: 'line', label: 'Line' },
];

const PORTRAIT_POSITIONS: ReadonlyArray<string> = [
	'top-left',
	'top-center',
	'top-right',
	'center-left',
	'center',
	'center-right',
	'bottom-left',
	'bottom-center',
	'bottom-right',
];

const STANDARD_PILLAR_KEYS = new Set(['prime', 'plus', 'play']);

const LISTING_RATING_OPTIONS = ['', 'd4', 'd6', 'd8', 'd10', 'd12'] as const;

const LISTING_RATING_FIELDS: ReadonlyArray<{
	key: keyof TemplateListing;
	label: string;
	id: string;
	name: string;
}> = [
	{ key: 'setting', label: 'Setting', id: 'char-listing-setting', name: 'listingSetting' },
	{ key: 'prep', label: 'Prep', id: 'char-listing-prep', name: 'listingPrep' },
	{ key: 'complexity', label: 'Complexity', id: 'char-listing-complexity', name: 'listingComplexity' },
];

function ensureNameSetOn(draft: Character): { set: TraitSet; index: number } {
	if (!Array.isArray(draft.traitSets)) draft.traitSets = [];
	let idx = draft.traitSets.findIndex((s) => isNameSet(s));
	if (idx === -1) {
		const set: TraitSet = { id: 'name', name: 'Name', traits: [] };
		draft.traitSets.unshift(set);
		idx = 0;
	}
	return { set: draft.traitSets[idx], index: idx };
}

function ensureCharacterPortraitOn(draft: Character) {
	if (!draft) return null;
	if (!(draft.traitSets || []).some((s) => isNameSet(s))) {
		draft.traitSets = [{ id: 'name', name: 'Name', traits: [] } as TraitSet, ...(draft.traitSets || [])];
	}
	return ensureCuriosityPortrait(draft) ?? null;
}

function ensureWatermarkStructOn(draft: Character) {
	const view = ensureView(draft);
	if (!view.watermark) {
		view.watermark = {
			enabled: false,
			url: '',
			opacity: 0.08,
			scale: 75,
			page: 'all',
		};
	}
}

export function NameEditor({
	character,
	open,
	tab = 'sheet',
	onSelectElement,
	onUpdateCharacter,
	onSaveSheetTemplate,
	onExportSheetTemplate,
}: NameEditorProps) {
	const currentTab = tab || 'sheet';

	const [watermarkError, setWatermarkError] = useState('');
	const [listingImageError, setListingImageError] = useState('');
	const [portraitError, setPortraitError] = useState('');
	const [newPillarDraft, setNewPillarDraft] = useState('');

	const inputNameRef = useRef<HTMLInputElement | null>(null);
	const watermarkFileInputRef = useRef<HTMLInputElement | null>(null);
	const listingImageFileInputRef = useRef<HTMLInputElement | null>(null);
	const portraitFileInputRef = useRef<HTMLInputElement | null>(null);
	const fontUrlInputRef = useRef<HTMLInputElement | null>(null);
	const fontUrlNameInputRef = useRef<HTMLInputElement | null>(null);

	const characterRef = useRef(character);
	characterRef.current = character;
	const onUpdateRef = useRef(onUpdateCharacter);
	onUpdateRef.current = onUpdateCharacter;

	const commitCharacter = useCallback((mutator: (draft: Character) => void) => {
		const cur = characterRef.current;
		if (!cur) return;
		const nextChar = structuredClone(cur);
		mutator(nextChar);
		onUpdateRef.current(nextChar);
	}, []);

	const {
		DICE_PREVIEW_SIZES,
		externalFontUrlDraft,
		externalFontNameDraft,
		fontUrlError,
		fontUrlFieldError,
		dicePresets,
		sheetThemePresets,
		styleKits,
		hasHarmonyOverrides,
		rematchFromPrimary,
		isStyleKitActive,
		applyStyleKit,
		rawAccentColor,
		rawPrimaryColor,
		rawSecondaryColor,
		effectivePrimaryHex,
		effectiveAccentHex,
		effectiveSecondaryHex,
		hasCustomSheetTheme,
		headingFont,
		setHeadingFont,
		primaryFont,
		setPrimaryFont,
		secondaryFont,
		setSecondaryFont,
		customFontEntries,
		customFontsList,
		diceConfig,
		setPrimaryColor,
		resetPrimary,
		setAccentColor,
		resetAccent,
		setSecondaryColor,
		resetSecondary,
		isPaletteActive,
		applySheetPalette,
		resetSheetPalette,
		resetThemeFont,
		onExternalFontUrlInput,
		onExternalFontNameInput,
		upsertCustomFontEntry,
		addExternalFont,
		onExternalFontEnter,
		removeExternalFont,
		handlePrefillExternalUrl,
		updateDiceProp,
		applyDicePreset,
		presetFillMode,
		presetWithMode,
		setPresetFillMode,
		resetDiceConfig,
		renderDicePreview,
		isDicePresetActive,
	} = useSheetTheme({
		character,
		onUpdateCharacter,
		fontUrlInputRef,
		fontUrlNameInputRef,
	});

	const prevOpenRef = useRef(false);
	useEffect(() => {
		if (open && !prevOpenRef.current && currentTab === 'sheet') {
			inputNameRef.current?.focus({ preventScroll: true });
		}
		prevOpenRef.current = open;
	}, [open, currentTab]);

	const name = character?.name ?? '';
	const game = getIdentityText(character, 'game');
	const player = getIdentityText(character, 'player');
	const nickname = getIdentityText(character, 'nickname') || (getView(character)?.nickname as string) || '';
	const description = getIdentityText(character, 'description');
	const pronouns = getIdentityText(character, 'pronouns');
	const notes = getIdentityText(character, 'notes');
	const characterTags = Array.isArray(character?.tags) ? character.tags : [];

	const setCharacterProperty = useCallback(
		(key: string, val: unknown) => {
			commitCharacter((draft) => {
				(draft as unknown as Record<string, unknown>)[key] = val;
			});
		},
		[commitCharacter],
	);

	const setIdentityField = useCallback(
		(key: IdentityFieldKey, val: string) => {
			commitCharacter((draft) => {
				setIdentityText(draft, key, val);
				if (key === 'nickname') {
					delete ensureView(draft).nickname;
				}
			});
		},
		[commitCharacter],
	);

	const nameTraitLabel = useCallback(
		(key: string): string => {
			const t = characterCurioFunctions.getNameTrait(character, key);
			const v = t?.label;
			return typeof v === 'string' ? v : '';
		},
		[character],
	);

	const setNameTraitLabel = useCallback(
		(key: string, val: string, trimValue = false) => {
			commitCharacter((draft) => {
				const t = characterCurioFunctions.ensureNameTrait(draft, key);
				if (!t) return;
				const next = trimValue ? val.trim() : val;
				if (typeof next === 'string' && next.trim().length) {
					t.label = next;
				} else {
					delete t.label;
				}
			});
		},
		[commitCharacter],
	);

	const nameTraitVisibility = useCallback(
		(key: string): Visibility => {
			if (key === 'plotPoints') {
				return hasPlotPoints(character) ? 'shown' : 'hidden';
			}
			const t = characterCurioFunctions.getNameTrait(character, key);
			if (!t && ['pronouns', 'description', 'game', 'player', 'notes', 'portrait'].includes(key)) {
				const hasValue =
					key === 'portrait'
						? Boolean(getCuriosityPortrait(character)?.url)
						: Boolean(getIdentityText(character, key as IdentityFieldKey));
				if (!hasValue) return 'hidden';
			}
			const v = getView(t) as Record<string, unknown> | undefined;
			const word = v?.visibility;
			if (word === 'hidden' || word === 'editor-only' || word === 'play-only' || word === 'shown') return word;
			return 'shown';
		},
		[character],
	);

	const toggleNameVisibility = useCallback(
		(key: string) => {
			const cur = nameTraitVisibility(key);
			const vis = nextVisibility(cur);
			commitCharacter((draft) => {
				const t = characterCurioFunctions.ensureNameTrait(draft, key);
				if (!t) return;
				const v = ensureView(t) as Record<string, unknown>;
				if (vis === 'shown') {
					delete v.visibility;
				} else {
					v.visibility = vis;
				}
			});
		},
		[commitCharacter, nameTraitVisibility],
	);

	const nameSetVisibility = useCallback((): Visibility => {
		const set = (character?.traitSets || []).find((s) => isNameSet(s));
		return resolveVisibility(set);
	}, [character?.traitSets]);

	const toggleNameSetVisibility = useCallback(() => {
		commitCharacter((draft) => {
			const { set } = ensureNameSetOn(draft);
			const cur = resolveVisibility(set);
			const next = nextVisibility(cur);
			const v = ensureView(set) as Record<string, unknown>;
			if (next === 'shown') delete v.visibility;
			else v.visibility = next;
		});
	}, [commitCharacter]);

	const sheetRatingSet = useMemo(() => (character?.traitSets || []).find((s) => isNameSet(s)), [character?.traitSets]);
	const sheetRating = useMemo(() => getRating(sheetRatingSet), [sheetRatingSet]);
	const sheetRatingDice = useMemo(() => ratingDice(sheetRating), [sheetRating]);
	const sheetRatingRange = useMemo(() => {
		const r = resolveRange(sheetRatingSet);
		return Array.isArray(r) && r.length > 0 ? r : [4, 6, 8, 10, 12];
	}, [sheetRatingSet]);

	const isSheetRatingDie = useCallback(
		(size: number): boolean => sheetRating?.type === 'Die' && sheetRatingDice[0] === size,
		[sheetRating?.type, sheetRatingDice],
	);

	const setSheetRatingDie = useCallback(
		(size: number | null) => {
			const wasSame = size !== null && isSheetRatingDie(size);
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const curRating = getRating(set);
				if (size === null || wasSame) {
					delete set.rating;
				} else {
					const prevRange = Array.isArray(curRating?.range) ? [...(curRating.range as number[])] : undefined;
					setRatingDie(set, size, prevRange);
				}
			});
		},
		[commitCharacter, isSheetRatingDie],
	);

	const sheetRatingMode: NameRatingMode = useMemo(() => {
		const t = sheetRating?.type;
		if (t === 'Die' || t === 'Dice' || t === 'Pip' || t === 'Counter') return t;
		return 'None';
	}, [sheetRating?.type]);

	const setSheetRatingMode = useCallback(
		(mode: NameRatingMode) => {
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const curRating = getRating(set);
				const curDice = ratingDice(curRating);
				if (mode === 'None') {
					delete set.rating;
				} else if (mode === 'Die') {
					const prevRange = Array.isArray(curRating?.range) ? [...(curRating.range as number[])] : undefined;
					const existingSize = curDice[0] || 8;
					setRatingDie(set, existingSize, prevRange);
				} else if (mode === 'Dice') {
					setRatingDice(set, curDice.length > 1 ? curDice : [8, 8]);
					if (set.rating) set.rating.type = 'Dice';
				} else if (mode === 'Pip') {
					const prev =
						Array.isArray(curRating?.value) && curRating?.type === 'Pip' ? [...curRating.value] : [false, false, false];
					set.rating = { type: 'Pip', value: prev };
				} else if (mode === 'Counter') {
					const curVal =
						curRating?.type === 'Counter' && typeof curRating?.value?.[0] === 'number'
							? (curRating.value[0] as number)
							: 0;
					set.rating = { type: 'Counter', value: [curVal], min: 0, max: 10 } as TraitSet['rating'];
				}
			});
		},
		[commitCharacter],
	);

	const sheetPoolDiceList = useMemo<number[]>(
		() => (sheetRatingMode === 'Dice' ? sheetRatingDice : []),
		[sheetRatingMode, sheetRatingDice],
	);

	const addNamePoolDie = useCallback(
		(size: number) => {
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const curDice = ratingDice(getRating(set));
				setRatingDice(set, [...curDice, size]);
				if (set.rating) set.rating.type = 'Dice';
			});
		},
		[commitCharacter],
	);

	const removeNamePoolDie = useCallback(
		(idx: number) => {
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const cur = [...ratingDice(getRating(set))];
				if (cur.length <= 1) return;
				cur.splice(idx, 1);
				setRatingDice(set, cur);
				if (set.rating) set.rating.type = 'Dice';
			});
		},
		[commitCharacter],
	);

	const toggleNameSetPoolFlag = useCallback(() => {
		commitCharacter((draft) => {
			const { set } = ensureNameSetOn(draft);
			if (set.pool === true) delete set.pool;
			else set.pool = true;
		});
	}, [commitCharacter]);

	const toggleNameSetSpendableFlag = useCallback(() => {
		commitCharacter((draft) => {
			const { set } = ensureNameSetOn(draft);
			const v = ensureView(set) as Record<string, unknown>;
			if (v.spendable === true) delete v.spendable;
			else v.spendable = true;
		});
	}, [commitCharacter]);

	const sheetPipValues = useMemo<boolean[]>(() => {
		const r = sheetRating;
		if (r?.type !== 'Pip' || !Array.isArray(r.value) || !r.value.length) return [false, false, false];
		return r.value.map((x: unknown) => Boolean(x));
	}, [sheetRating]);

	const toggleNameSetPip = useCallback(
		(idx: number) => {
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const r = getRating(set);
				const vals =
					r?.type === 'Pip' && Array.isArray(r.value) && r.value.length
						? r.value.map((x: unknown) => Boolean(x))
						: [false, false, false];
				vals[idx] = !vals[idx];
				set.rating = { type: 'Pip', value: vals };
			});
		},
		[commitCharacter],
	);

	const stepNameSetPipCount = useCallback(
		(delta: number) => {
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const r = getRating(set);
				const cur =
					r?.type === 'Pip' && Array.isArray(r.value) && r.value.length
						? r.value.map((x: unknown) => Boolean(x))
						: [false, false, false];
				const nextCount = Math.max(1, Math.min(12, cur.length + delta));
				while (cur.length < nextCount) cur.push(false);
				if (cur.length > nextCount) cur.length = nextCount;
				set.rating = { type: 'Pip', value: cur };
			});
		},
		[commitCharacter],
	);

	const getNameCounterField = useCallback(
		(field: 'value' | 'min' | 'max'): number => {
			const r = sheetRating as (typeof sheetRating & { min?: number; max?: number }) | undefined;
			if (r?.type !== 'Counter') return field === 'max' ? 10 : 0;
			if (field === 'value') return typeof r.value?.[0] === 'number' ? r.value[0] : 0;
			if (field === 'min') return typeof r.min === 'number' ? r.min : 0;
			return typeof r.max === 'number' ? r.max : 10;
		},
		[sheetRating],
	);

	const setNameCounterField = useCallback(
		(field: 'value' | 'min' | 'max', rawVal: string) => {
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const num = parseInt(rawVal, 10);
				const clean = Number.isFinite(num) ? num : 0;
				const cur = getRating(set) as (ReturnType<typeof getRating> & { min?: number; max?: number }) | undefined;
				const val = cur?.type === 'Counter' && typeof cur.value?.[0] === 'number' ? (cur.value[0] as number) : 0;
				const min = typeof cur?.min === 'number' ? cur.min : 0;
				const max = typeof cur?.max === 'number' ? cur.max : 10;
				const nextMin = field === 'min' ? clean : min;
				const nextMax = field === 'max' ? Math.max(nextMin, clean) : Math.max(nextMin, max);
				const nextVal =
					field === 'value' ? Math.max(nextMin, Math.min(nextMax, clean)) : Math.max(nextMin, Math.min(nextMax, val));
				set.rating = { type: 'Counter', value: [nextVal], min: nextMin, max: nextMax } as TraitSet['rating'];
			});
		},
		[commitCharacter],
	);

	const nameBorderShape = useMemo<'none' | 'block' | 'line'>(() => {
		const raw = getView(sheetRatingSet)?.border;
		const shape =
			typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? (raw as { shape?: unknown }).shape : undefined;
		return shape === 'none' || shape === 'line' ? shape : 'block';
	}, [sheetRatingSet]);

	const setNameBorderShape = useCallback(
		(shape: 'none' | 'block' | 'line') => {
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const v = ensureView(set) as Record<string, unknown>;
				if (shape === 'block') delete v.border;
				else v.border = shape;
			});
		},
		[commitCharacter],
	);

	const nameSetPillar = useMemo<string>(() => {
		const raw = getView(sheetRatingSet)?.pillar;
		return typeof raw === 'string' ? raw.trim() : '';
	}, [sheetRatingSet]);

	const setNameSetPillar = useCallback(
		(val: string) => {
			commitCharacter((draft) => {
				const { set } = ensureNameSetOn(draft);
				const v = ensureView(set) as Record<string, unknown>;
				const trimmed = String(val || '').trim();
				if (trimmed) v.pillar = trimmed;
				else delete v.pillar;
			});
		},
		[commitCharacter],
	);

	const activePillarKeys = useMemo<string[]>(() => {
		const seen: string[] = [];
		const defaults = ['prime', 'plus', 'play'];
		const sets = character?.traitSets || [];
		const explicit = Array.isArray(getView(character)?.pillars)
			? getView(character)!.pillars!.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
			: [];
		const used = new Set<string>(explicit);
		for (const ts of sets) {
			if (!ts) continue;
			used.add(resolveSetPillar(ts));
		}
		for (const d of defaults) {
			if (used.has(d) && !seen.includes(d)) seen.push(d);
		}
		for (const k of explicit) {
			if (!seen.includes(k)) seen.push(k);
		}
		for (const ts of sets) {
			if (!ts) continue;
			const p = resolveSetPillar(ts);
			if (!seen.includes(p)) seen.push(p);
		}
		if (seen.length === 0) seen.push('prime');
		return seen;
	}, [character]);

	const pillarSelectOptions = useMemo<ReadonlyArray<{ key: string; label: string }>>(() => {
		const keys = ['prime', 'plus', 'play'];
		for (const k of activePillarKeys) {
			if (!keys.includes(k)) keys.push(k);
		}
		return keys.map((k) => ({ key: k, label: getPillarLabel(character, k) }));
	}, [activePillarKeys, character]);

	const isPillarRemovable = useCallback(
		(key: string): boolean => {
			if (!key || STANDARD_PILLAR_KEYS.has(key) || key === 'sheet') return false;
			const sets = character?.traitSets || [];
			return !sets.some((ts) => ts && resolveSetPillar(ts) === key);
		},
		[character?.traitSets],
	);

	const addPillarFromEditor = useCallback(
		(e: FormEvent) => {
			e.preventDefault();
			const rawLabel = newPillarDraft.trim();
			if (!rawLabel) return;
			const baseSlug =
				rawLabel
					.toLowerCase()
					.replace(/[^a-z0-9]+/g, '-')
					.replace(/^-+|-+$/g, '') || 'pillar';
			commitCharacter((draft) => {
				const v = ensureView(draft);
				const existing = Array.isArray(v.pillars) ? [...v.pillars] : [];
				const taken = new Set([...activePillarKeys, ...existing]);
				let newKey = baseSlug;
				let suffix = 2;
				while (taken.has(newKey)) {
					newKey = `${baseSlug}-${suffix++}`;
				}
				if (!existing.length && draft.traitSets) {
					for (const k of activePillarKeys) {
						if (!existing.includes(k)) existing.push(k);
					}
					if (!existing.length) existing.push('prime');
				}
				existing.push(newKey);
				v.pillars = existing;
				if (!v.labels || typeof v.labels !== 'object') v.labels = {};
				if (!v.labels.pillars || typeof v.labels.pillars !== 'object' || Array.isArray(v.labels.pillars)) {
					v.labels.pillars = {};
				}
				v.labels.pillars[newKey] = rawLabel;
			});
			setNewPillarDraft('');
		},
		[activePillarKeys, commitCharacter, newPillarDraft],
	);

	const removeCustomPillar = useCallback(
		(key: string) => {
			if (!isPillarRemovable(key)) return;
			commitCharacter((draft) => {
				const v = ensureView(draft);
				if (Array.isArray(v.pillars)) {
					v.pillars = v.pillars.filter((k) => k !== key);
					if (!v.pillars.length) delete v.pillars;
				}
				if (v.labels && typeof v.labels === 'object') {
					const pillarsMap = v.labels.pillars as Record<string, unknown> | undefined;
					if (pillarsMap && typeof pillarsMap === 'object') {
						delete pillarsMap[key];
						if (!Object.keys(pillarsMap).length) delete v.labels.pillars;
					}
				}
			});
		},
		[commitCharacter, isPillarRemovable],
	);

	const pillarLabelValue = useCallback(
		(key: string): string => {
			const labels = getView(character)?.labels;
			return labels?.pillars?.[key] ?? '';
		},
		[character],
	);

	const pillarLabelPlaceholder = useCallback((key: string): string => {
		return key ? key.charAt(0).toUpperCase() + key.slice(1) : '';
	}, []);

	const setPillarLabel = useCallback(
		(key: string, val: string, trimValue = false) => {
			commitCharacter((draft) => {
				const v = ensureView(draft);
				if (!v.labels || typeof v.labels !== 'object') v.labels = {};
				if (!v.labels.pillars || typeof v.labels.pillars !== 'object' || Array.isArray(v.labels.pillars)) {
					v.labels.pillars = {};
				}
				const next = trimValue ? String(val || '').trim() : String(val || '');
				if (next.trim()) {
					v.labels.pillars[key] = next;
				} else {
					delete v.labels.pillars[key];
				}
			});
		},
		[commitCharacter],
	);

	const ppEnabled = hasPlotPoints(character);

	const togglePlotPointsEnabled = useCallback(() => {
		commitCharacter((draft) => {
			if (hasPlotPoints(draft)) {
				if (draft.sheet?.template) {
					draft.plotPoints = null;
				} else {
					delete draft.plotPoints;
				}
			} else {
				draft.plotPoints = 1;
			}
		});
	}, [commitCharacter]);

	const ppHeadingLabel = useMemo(() => {
		const custom = (getView(character)?.labels as Record<string, unknown> | undefined)?.pp;
		if (typeof custom === 'string' && custom.trim().length) return custom.trim();
		return nameTraitLabel('plotPoints');
	}, [character, nameTraitLabel]);

	const setPpHeadingLabel = useCallback(
		(val: string, trimValue = false) => {
			commitCharacter((draft) => {
				const v = ensureView(draft);
				v.labels = { ...(v.labels || {}) };
				const next = trimValue ? val.trim() : val;
				if (next && next.trim().length) {
					(v.labels as Record<string, string>).pp = next;
				} else {
					delete (v.labels as Record<string, unknown>).pp;
				}
			});
		},
		[commitCharacter],
	);

	const plotPoints = resolvePlotPoints(character);

	const setPlotPoints = useCallback(
		(val: number | string) => {
			const n = Math.max(0, parseInt(String(val), 10) || 0);
			setCharacterProperty('plotPoints', n);
		},
		[setCharacterProperty],
	);

	const pageCount = Math.max(1, Number(getView(character)?.pageCount) || 1);

	const setPageCount = useCallback(
		(count: number | string) => {
			commitCharacter((draft) => {
				ensureView(draft).pageCount = Math.max(1, parseInt(String(count), 10) || 1);
			});
		},
		[commitCharacter],
	);

	const pageOrientation = getView(character)?.pageOrientation || getView(character)?.orientation || 'portrait';

	const setPageOrientation = useCallback(
		(val: string) => {
			commitCharacter((draft) => {
				ensureView(draft).pageOrientation = val === 'landscape' ? 'landscape' : 'portrait';
			});
		},
		[commitCharacter],
	);

	const sheetTemplateId = useMemo(() => {
		const t = character?.sheet?.template;
		return t && typeof t === 'object' ? t.id || '' : '';
	}, [character?.sheet?.template]);

	const hasListingOrTemplate = Boolean(character?.isTemplate || hasTemplateListing(getView(character)?.listing));
	const [listingDetailsOpen, setListingDetailsOpen] = useState(() => hasListingOrTemplate);

	useEffect(() => {
		if (hasListingOrTemplate) setListingDetailsOpen(true);
	}, [hasListingOrTemplate]);

	const getListingField = useCallback(
		(key: keyof TemplateListing): string => String(getView(character)?.listing?.[key] ?? ''),
		[character],
	);

	const safeListingImage = useMemo(
		() => characterCurioFunctions.safeImageUrl(getListingField('image')),
		[getListingField],
	);

	const setListingField = useCallback(
		(key: keyof TemplateListing, raw: string, trimValue = true) => {
			commitCharacter((draft) => {
				const str = String(raw ?? '');
				const trimmed = str.trim();
				const view = ensureView(draft);
				if (trimmed.length > 0) {
					view.listing = { ...(view.listing || {}), [key]: trimValue ? trimmed : str };
				} else if (view.listing && typeof view.listing === 'object') {
					delete view.listing[key];
					if (!hasTemplateListing(view.listing)) {
						delete view.listing;
					}
				}
			});
		},
		[commitCharacter],
	);

	const pageJustification = getView(character)?.pageJustification || 'top-base';

	const setPageJustification = useCallback(
		(mode: string) => {
			commitCharacter((draft) => {
				ensureView(draft).pageJustification = mode;
			});
		},
		[commitCharacter],
	);

	const watermarkEnabled = Boolean(getView(character)?.watermark?.enabled);
	const [watermarkDetailsOpen, setWatermarkDetailsOpen] = useState(() => watermarkEnabled);
	useEffect(() => {
		if (watermarkEnabled) setWatermarkDetailsOpen(true);
	}, [watermarkEnabled]);

	const hasCustomPaletteColors = Boolean(hasHarmonyOverrides || rawAccentColor || rawSecondaryColor);
	const [paletteDetailsOpen, setPaletteDetailsOpen] = useState(() => hasCustomPaletteColors);
	useEffect(() => {
		if (hasCustomPaletteColors) setPaletteDetailsOpen(true);
	}, [hasCustomPaletteColors]);

	const [externalFontsDetailsOpen, setExternalFontsDetailsOpen] = useState(() => customFontEntries.length > 0);
	useEffect(() => {
		if (customFontEntries.length > 0) setExternalFontsDetailsOpen(true);
	}, [customFontEntries.length]);

	const hasCustomDiceStyling = Boolean(
		diceConfig.backgroundType === 'gradient' ||
		(diceConfig.borderWidth != null &&
			diceConfig.borderWidth !== 1.5 &&
			diceConfig.borderWidth !== 1 &&
			diceConfig.borderWidth !== 1.7),
	);
	const [customDiceDetailsOpen, setCustomDiceDetailsOpen] = useState(() => hasCustomDiceStyling);
	useEffect(() => {
		if (hasCustomDiceStyling) setCustomDiceDetailsOpen(true);
	}, [hasCustomDiceStyling]);
	const watermarkURL = getView(character)?.watermark?.url ?? '';
	const watermarkOpacity = getView(character)?.watermark?.opacity ?? 0.08;
	const watermarkScale = getView(character)?.watermark?.scale ?? 75;

	const setWatermarkProperty = useCallback(
		(key: string, val: unknown) => {
			commitCharacter((draft) => {
				ensureWatermarkStructOn(draft);
				(ensureView(draft).watermark as Record<string, unknown>)[key] = val;
			});
		},
		[commitCharacter],
	);

	const setWatermarkURL = useCallback(
		(val: string) => {
			commitCharacter((draft) => {
				ensureWatermarkStructOn(draft);
				const wm = ensureView(draft).watermark as Record<string, unknown>;
				wm.url = val;
				if (val && !wm.enabled) {
					wm.enabled = true;
				}
			});
		},
		[commitCharacter],
	);

	const handleImageUpload = useCallback(
		(
			event: ChangeEvent<HTMLInputElement>,
			setErrorMsg: (msg: string) => void,
			maxDimension: number,
			quality: number,
			onSuccess: (dataURL: string) => void,
		) => {
			const input = event.target;
			setErrorMsg('');
			if (!input.files || !input.files.length) return;
			characterCurioFunctions.processImageFile(input.files[0], maxDimension, quality).then(
				(dataURL: string) => {
					onSuccess(dataURL);
					input.value = '';
				},
				(error: unknown) => {
					setErrorMsg(error instanceof Error ? error.message : 'Could not process that image.');
					input.value = '';
				},
			);
		},
		[],
	);

	const uploadWatermarkProcess = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			handleImageUpload(event, setWatermarkError, 1280, 0.8, (dataURL) => {
				commitCharacter((draft) => {
					ensureWatermarkStructOn(draft);
					const wm = ensureView(draft).watermark as Record<string, unknown>;
					wm.url = dataURL;
					wm.enabled = true;
				});
			});
		},
		[commitCharacter, handleImageUpload],
	);

	const removeWatermark = useCallback(() => {
		commitCharacter((draft) => {
			ensureWatermarkStructOn(draft);
			const wm = ensureView(draft).watermark as Record<string, unknown>;
			wm.url = '';
			wm.enabled = false;
		});
	}, [commitCharacter]);

	const uploadListingImageProcess = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			handleImageUpload(event, setListingImageError, 1024, 0.85, (dataURL) => {
				setListingField('image', dataURL);
			});
		},
		[handleImageUpload, setListingField],
	);

	const removeListingImage = useCallback(() => {
		setListingImageError('');
		setListingField('image', '');
	}, [setListingField]);

	const activePortrait = useMemo(() => getCuriosityPortrait(character), [character]);
	const portraitURL = activePortrait?.url ?? '';
	const portraitIsDataUrl = portraitURL.trim().startsWith('data:');
	const portraitDataSizeKb = portraitIsDataUrl ? Math.round((portraitURL.length * 3) / 4 / 1024) : 0;
	const portraitSafeUrl = useMemo(() => characterCurioFunctions.safeImageUrl(portraitURL), [portraitURL]);
	const portraitAlignment = String(
		getView(activePortrait)?.alignment ||
			(activePortrait as { alignment?: unknown } | undefined)?.alignment ||
			'top-center',
	);
	const portraitZoom = normalizeZoom(getView(activePortrait)?.zoom) ?? 1;
	const portraitAlt = activePortrait?.alt ?? '';
	const portraitCaption = nameTraitLabel('caption');
	const portraitTags = useMemo<string[]>(
		() => (Array.isArray(activePortrait?.tags) ? activePortrait.tags : []),
		[activePortrait?.tags],
	);

	const [portraitDetailsOpen, setPortraitDetailsOpen] = useState(() => Boolean(portraitURL));
	useEffect(() => {
		if (portraitURL) setPortraitDetailsOpen(true);
	}, [portraitURL]);

	const setPortraitURL = useCallback(
		(val: string) => {
			commitCharacter((draft) => {
				const p = ensureCharacterPortraitOn(draft);
				if (p) p.url = val;
			});
		},
		[commitCharacter],
	);

	const setPortraitAlignment = useCallback(
		(val: string) => {
			commitCharacter((draft) => {
				const p = ensureCharacterPortraitOn(draft);
				if (p) ensureView(p).alignment = val;
			});
		},
		[commitCharacter],
	);

	const setPortraitZoom = useCallback(
		(val: number) => {
			commitCharacter((draft) => {
				const p = ensureCharacterPortraitOn(draft);
				if (p) ensureView(p).zoom = Number(val);
			});
		},
		[commitCharacter],
	);

	const setPortraitAlt = useCallback(
		(val: string) => {
			commitCharacter((draft) => {
				const p = ensureCharacterPortraitOn(draft);
				if (p) p.alt = val;
			});
		},
		[commitCharacter],
	);

	const setPortraitTags = useCallback(
		(val: string[]) => {
			commitCharacter((draft) => {
				const p = ensureCharacterPortraitOn(draft);
				if (p) p.tags = val;
			});
		},
		[commitCharacter],
	);

	const uploadPortraitProcess = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			handleImageUpload(event, setPortraitError, 1280, 0.85, (dataURL) => {
				setPortraitURL(dataURL);
			});
		},
		[handleImageUpload, setPortraitURL],
	);

	const removePortrait = useCallback(() => {
		setPortraitError('');
		setPortraitURL('');
	}, [setPortraitURL]);

	const scrollToStyleAnchor = useCallback((anchorId: string) => {
		const anchor = document.getElementById(anchorId);
		if (!anchor) return;
		const scroller = anchor.closest<HTMLElement>('.studio-panel-body');
		if (scroller) {
			const top = anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
			scroller.scrollTo({ top, behavior: 'smooth' });
		} else {
			anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	}, []);

	return (
		<aside className={cn('editor editor-character', open && 'open')} onClick={(e) => e.stopPropagation()}>
			<div className="editor-inner">
				<div>
					<div className="editor-fields">
						{currentTab === 'sheet' && (
							<>
								<div className="editor-field">
									<div className="name-heading-row editor-row-between mb-sm">
										<span className="editor-label m-0">Name Block Set</span>
										<VisibilityEye state={nameSetVisibility()} onToggle={toggleNameSetVisibility} />
									</div>
								</div>

								<div className="editor-field">
									<div className="name-heading-row">
										<input
											type="text"
											className={cn('name-heading-input', FOCUS_RING)}
											value={nameTraitLabel('name')}
											onChange={(e) => setNameTraitLabel('name', e.target.value, false)}
											onBlur={(e) => setNameTraitLabel('name', e.target.value, true)}
											placeholder="Character Name"
											title="Name heading"
											aria-label="Name heading"
										/>
										<VisibilityEye state={nameTraitVisibility('name')} onToggle={() => toggleNameVisibility('name')} />
									</div>
									<input
										ref={inputNameRef}
										type="text"
										id="char-field-name"
										name="characterName"
										className={FOCUS_RING}
										value={name}
										onChange={(e) => setCharacterProperty('name', e.target.value)}
										placeholder="Character name"
										aria-label="Character name"
									/>
								</div>

								<div className="editor-field">
									<label className="editor-field-label">Sheet Rating</label>
									<div className="editor-button-group mb-sm" role="group" aria-label="Sheet rating mode">
										{NAME_RATING_MODES.map((mode) => (
											<button
												key={`sheet-mode-${mode}`}
												type="button"
												className={cn('editor-group-btn', sheetRatingMode === mode && 'active', FOCUS_RING)}
												aria-pressed={sheetRatingMode === mode}
												onClick={() => setSheetRatingMode(mode)}
											>
												{mode}
											</button>
										))}
									</div>

									{sheetRatingMode === 'Die' || sheetRatingMode === 'None' ? (
										<div className="editor-die-chip-row" role="group" aria-label="Sheet rating">
											<button
												type="button"
												className={cn('editor-die-chip editor-die-chip-none', !sheetRating && 'active', FOCUS_RING)}
												aria-pressed={!sheetRating}
												onClick={() => setSheetRatingDie(null)}
											>
												None
											</button>
											{sheetRatingRange.map((size) => {
												const active = isSheetRatingDie(size);
												return (
													<button
														key={`sheet-rating-${size}`}
														type="button"
														className={cn('editor-die-chip', active && 'active', FOCUS_RING)}
														aria-pressed={active}
														aria-label={`Sheet rating d${size}`}
														onClick={() => setSheetRatingDie(size)}
													>
														<span
															className="diecon-wrapper"
															dangerouslySetInnerHTML={{ __html: renderDicePreview(size, active) }}
														/>
													</button>
												);
											})}
										</div>
									) : sheetRatingMode === 'Dice' ? (
										<div className="editor-dice-pool-panel">
											<div className="editor-die-chip-row" role="group" aria-label="Sheet pool dice">
												{sheetPoolDiceList.map((dSize, dIdx) => (
													<button
														key={`sheet-pool-${dIdx}-${dSize}`}
														type="button"
														className={cn('editor-die-chip active', FOCUS_RING)}
														aria-label={`Remove d${dSize}`}
														onClick={() => removeNamePoolDie(dIdx)}
													>
														<span
															className="diecon-wrapper"
															dangerouslySetInnerHTML={{ __html: renderDicePreview(dSize, true) }}
														/>
													</button>
												))}
											</div>
											<div className="editor-die-chip-row mt-sm" role="group" aria-label="Add die to sheet pool">
												{DIE_LADDER.map((size) => (
													<button
														key={`sheet-add-${size}`}
														type="button"
														className={cn('editor-die-chip', FOCUS_RING)}
														aria-label={`Add d${size}`}
														onClick={() => addNamePoolDie(size)}
													>
														<span>+</span>
														<span
															className="diecon-wrapper"
															dangerouslySetInnerHTML={{ __html: renderDicePreview(size, false) }}
														/>
													</button>
												))}
											</div>
											<div className="editor-button-group mt-sm">
												<button
													type="button"
													className={cn('editor-group-btn', sheetRatingSet?.pool === true && 'active', FOCUS_RING)}
													aria-pressed={sheetRatingSet?.pool === true}
													onClick={toggleNameSetPoolFlag}
												>
													Pool
												</button>
												<button
													type="button"
													className={cn(
														'editor-group-btn',
														getView(sheetRatingSet)?.spendable === true && 'active',
														FOCUS_RING,
													)}
													aria-pressed={getView(sheetRatingSet)?.spendable === true}
													onClick={toggleNameSetSpendableFlag}
												>
													Spendable
												</button>
											</div>
										</div>
									) : sheetRatingMode === 'Pip' ? (
										<div className="pip-editor-row">
											<div className="pip-editor-bubbles" role="group" aria-label="Sheet pip rating">
												{sheetPipValues.map((filled, pIdx) => (
													<button
														key={`sheet-pip-${pIdx}`}
														type="button"
														className={cn('pip-bubble-wrap', FOCUS_RING)}
														role="checkbox"
														aria-checked={filled ? 'true' : 'false'}
														aria-label={`Sheet pip ${pIdx + 1}`}
														onClick={() => toggleNameSetPip(pIdx)}
													>
														<span className={cn('pip-bubble', filled && 'filled')} />
													</button>
												))}
											</div>
											<div className="editor-button-group" role="group" aria-label="Pip count">
												<button
													type="button"
													className={cn('editor-group-btn', FOCUS_RING)}
													aria-label="Decrease sheet pip count"
													disabled={sheetPipValues.length <= 1}
													onClick={() => stepNameSetPipCount(-1)}
												>
													-
												</button>
												<span className="pip-editor-count">{sheetPipValues.length}</span>
												<button
													type="button"
													className={cn('editor-group-btn', FOCUS_RING)}
													aria-label="Increase sheet pip count"
													disabled={sheetPipValues.length >= 12}
													onClick={() => stepNameSetPipCount(1)}
												>
													+
												</button>
											</div>
										</div>
									) : sheetRatingMode === 'Counter' ? (
										<div className="editor-grid-2">
											<div>
												<label htmlFor="char-name-counter-val" className="editor-sub-label">
													Value
												</label>
												<div className="num-stepper">
													<button
														type="button"
														className={cn('btn-step', FOCUS_RING)}
														aria-label="Decrease counter"
														onClick={() =>
															setNameCounterField('value', String(Number(getNameCounterField('value') || 0) - 1))
														}
													>
														<Minus className="size-[1em]" aria-hidden="true" />
													</button>
													<input
														id="char-name-counter-val"
														type="number"
														inputMode="numeric"
														className={FOCUS_RING}
														value={getNameCounterField('value')}
														onChange={(e) => setNameCounterField('value', e.target.value)}
													/>
													<button
														type="button"
														className={cn('btn-step', FOCUS_RING)}
														aria-label="Increase counter"
														onClick={() =>
															setNameCounterField('value', String(Number(getNameCounterField('value') || 0) + 1))
														}
													>
														<Plus className="size-[1em]" aria-hidden="true" />
													</button>
												</div>
											</div>
											<div>
												<label htmlFor="char-name-counter-min" className="editor-sub-label">
													Min
												</label>
												<input
													id="char-name-counter-min"
													type="number"
													className={FOCUS_RING}
													value={getNameCounterField('min')}
													onChange={(e) => setNameCounterField('min', e.target.value)}
												/>
											</div>
											<div>
												<label htmlFor="char-name-counter-max" className="editor-sub-label">
													Max
												</label>
												<input
													id="char-name-counter-max"
													type="number"
													className={FOCUS_RING}
													value={getNameCounterField('max')}
													onChange={(e) => setNameCounterField('max', e.target.value)}
												/>
											</div>
										</div>
									) : null}
								</div>

								<div className="editor-field">
									<div className="editor-grid-2">
										<div>
											<div className="editor-label">Border</div>
											<div className="editor-button-group" role="group" aria-label="Name block border">
												{BORDER_OPTIONS.map((opt) => (
													<button
														key={`name-border-${opt.id}`}
														type="button"
														className={cn('editor-group-btn', nameBorderShape === opt.id && 'active', FOCUS_RING)}
														aria-pressed={nameBorderShape === opt.id}
														onClick={() => setNameBorderShape(opt.id)}
													>
														{opt.label}
													</button>
												))}
											</div>
										</div>
										<div>
											<label htmlFor="char-name-pillar" className="editor-sub-label">
												Pillar
											</label>
											<select
												id="char-name-pillar"
												name="namePillar"
												className={FOCUS_RING}
												value={nameSetPillar}
												onChange={(e) => setNameSetPillar(e.target.value)}
											>
												<option value="">Auto ({resolveSetPillar(sheetRatingSet)})</option>
												{pillarSelectOptions.map((opt) => (
													<option key={`name-opt-${opt.key}`} value={opt.key}>
														{opt.label}
													</option>
												))}
											</select>
										</div>
									</div>
								</div>

								<div className="editor-field">
									<div className="name-heading-row">
										<input
											type="text"
											className={cn('name-heading-input', FOCUS_RING)}
											value={nameTraitLabel('game')}
											onChange={(e) => setNameTraitLabel('game', e.target.value, false)}
											onBlur={(e) => setNameTraitLabel('game', e.target.value, true)}
											placeholder="Game / Campaign Title"
											title="Game heading"
											aria-label="Game heading"
										/>
										<VisibilityEye state={nameTraitVisibility('game')} onToggle={() => toggleNameVisibility('game')} />
									</div>
									<input
										type="text"
										id="char-field-game"
										name="gameTitle"
										className={FOCUS_RING}
										value={game}
										onChange={(e) => setIdentityField('game', e.target.value)}
										placeholder="Game title"
										aria-label="Game title"
									/>
								</div>

								<div className="editor-field">
									<div className="name-heading-row">
										<input
											type="text"
											className={cn('name-heading-input', FOCUS_RING)}
											value={nameTraitLabel('nickname')}
											onChange={(e) => setNameTraitLabel('nickname', e.target.value, false)}
											onBlur={(e) => setNameTraitLabel('nickname', e.target.value, true)}
											placeholder="Nickname / Call-Sign"
											title="Nickname heading"
											aria-label="Nickname heading"
										/>
										<VisibilityEye
											state={nameTraitVisibility('nickname')}
											onToggle={() => toggleNameVisibility('nickname')}
										/>
									</div>
									<input
										type="text"
										id="char-field-nickname"
										name="nickname"
										className={FOCUS_RING}
										value={nickname}
										onChange={(e) => setIdentityField('nickname', e.target.value)}
										placeholder="Nickname"
										aria-label="Nickname"
									/>
								</div>

								<div className="editor-field">
									<div className="name-heading-row">
										<input
											type="text"
											className={cn('name-heading-input', FOCUS_RING)}
											value={nameTraitLabel('player')}
											onChange={(e) => setNameTraitLabel('player', e.target.value, false)}
											onBlur={(e) => setNameTraitLabel('player', e.target.value, true)}
											placeholder="Player Name"
											title="Player heading"
											aria-label="Player heading"
										/>
										<VisibilityEye
											state={nameTraitVisibility('player')}
											onToggle={() => toggleNameVisibility('player')}
										/>
									</div>
									<input
										type="text"
										id="char-field-player"
										name="playerName"
										className={FOCUS_RING}
										value={player}
										onChange={(e) => setIdentityField('player', e.target.value)}
										placeholder="Player name..."
										aria-label="Player name"
									/>
								</div>

								<div className="editor-field">
									<div className="name-heading-row">
										<input
											type="text"
											className={cn('name-heading-input', FOCUS_RING)}
											value={nameTraitLabel('pronouns')}
											onChange={(e) => setNameTraitLabel('pronouns', e.target.value, false)}
											onBlur={(e) => setNameTraitLabel('pronouns', e.target.value, true)}
											placeholder="Pronouns"
											title="Pronouns heading"
											aria-label="Pronouns heading"
										/>
										<VisibilityEye
											state={nameTraitVisibility('pronouns')}
											onToggle={() => toggleNameVisibility('pronouns')}
										/>
									</div>
									<input
										type="text"
										id="char-field-pronouns"
										name="pronouns"
										className={FOCUS_RING}
										value={pronouns}
										onChange={(e) => setIdentityField('pronouns', e.target.value)}
										placeholder="Pronouns"
										aria-label="Pronouns"
									/>
								</div>

								<div className="editor-field">
									<div className="name-heading-row">
										<input
											type="text"
											className={cn('name-heading-input', FOCUS_RING)}
											value={ppHeadingLabel}
											onChange={(e) => setPpHeadingLabel(e.target.value, false)}
											onBlur={(e) => setPpHeadingLabel(e.target.value, true)}
											placeholder="Plot Points"
											title="Plot points heading"
											aria-label="Plot points heading"
										/>
										<button
											type="button"
											className={cn('organic-part-chip', ppEnabled && 'active', FOCUS_RING)}
											aria-pressed={ppEnabled}
											onClick={(e) => {
												e.stopPropagation();
												togglePlotPointsEnabled();
											}}
										>
											{ppEnabled ? (
												<Check className="size-[1em]" aria-hidden="true" />
											) : (
												<Plus className="size-[1em]" aria-hidden="true" />
											)}{' '}
											PP
										</button>
									</div>
									{ppEnabled && (
										<div className="num-stepper">
											<button
												type="button"
												className={cn('btn-step', FOCUS_RING)}
												disabled={plotPoints <= 0}
												title="Spend Plot Point"
												aria-label="Spend Plot Point"
												onClick={(e) => {
													e.stopPropagation();
													setPlotPoints(Math.max(0, plotPoints - 1));
												}}
											>
												-
											</button>
											<input
												type="number"
												id="char-field-plot-points"
												name="plotPoints"
												className={FOCUS_RING}
												min={0}
												value={plotPoints}
												onChange={(e) => setPlotPoints(e.target.value)}
												inputMode="numeric"
												aria-label="Plot Points"
											/>
											<button
												type="button"
												className={cn('btn-step', FOCUS_RING)}
												title="Gain Plot Point"
												aria-label="Gain Plot Point"
												onClick={(e) => {
													e.stopPropagation();
													setPlotPoints(plotPoints + 1);
												}}
											>
												+
											</button>
										</div>
									)}
								</div>

								<div className="editor-field">
									<div className="name-heading-row">
										<input
											type="text"
											className={cn('name-heading-input', FOCUS_RING)}
											value={nameTraitLabel('description')}
											onChange={(e) => setNameTraitLabel('description', e.target.value, false)}
											onBlur={(e) => setNameTraitLabel('description', e.target.value, true)}
											placeholder="Description / Bio"
											title="Description heading"
											aria-label="Description heading"
										/>
										<VisibilityEye
											state={nameTraitVisibility('description')}
											onToggle={() => toggleNameVisibility('description')}
										/>
									</div>
									<Textarea
										id="char-field-description"
										name="description"
										className={FOCUS_RING}
										value={description}
										onChange={(e) => setIdentityField('description', e.target.value)}
										rows={3}
										placeholder="Character narrative background..."
										aria-label="Description"
									/>
								</div>

								<div className="editor-field">
									<div className="name-heading-row">
										<input
											type="text"
											className={cn('name-heading-input', FOCUS_RING)}
											value={nameTraitLabel('notes')}
											onChange={(e) => setNameTraitLabel('notes', e.target.value, false)}
											onBlur={(e) => setNameTraitLabel('notes', e.target.value, true)}
											placeholder="Notes"
											title="Notes heading"
											aria-label="Notes heading"
										/>
										<VisibilityEye
											state={nameTraitVisibility('notes')}
											onToggle={() => toggleNameVisibility('notes')}
										/>
									</div>
									<Textarea
										id="char-field-notes"
										name="characterNotes"
										className={FOCUS_RING}
										value={notes}
										onChange={(e) => setIdentityField('notes', e.target.value)}
										rows={2}
										placeholder="Player notes..."
										aria-label="Notes"
									/>
								</div>

								<Separator decorative className="my-2 opacity-75" />

								<details
									className="editor-group"
									open={portraitDetailsOpen}
									onToggle={(e) => setPortraitDetailsOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>Portrait</summary>
									<div className="editor-field">
										<div className="name-heading-row editor-row-between mb-xs">
											<label htmlFor="char-portrait-url" className="m-0">
												Illustration
											</label>
											<VisibilityEye
												state={nameTraitVisibility('portrait')}
												onToggle={() => toggleNameVisibility('portrait')}
											/>
										</div>

										{portraitSafeUrl && (
											<div className="image-set-preview mb-sm">
												<img
													src={portraitSafeUrl}
													alt={portraitCaption || portraitAlt || 'Portrait preview'}
													className="editor-watermark-preview-img"
												/>
											</div>
										)}

										<div className="editor-row-inline mb-sm">
											<button
												type="button"
												className={cn('editor-button flex-1', FOCUS_RING)}
												onClick={(e) => {
													e.preventDefault();
													portraitFileInputRef.current?.click();
												}}
											>
												<span>
													<Upload className="size-[1em]" aria-hidden="true" /> {portraitURL ? 'Replace' : 'Upload'}
												</span>
											</button>
											{portraitURL && (
												<button
													type="button"
													className={cn('editor-button editor-btn-danger-mini', FOCUS_RING)}
													onClick={(e) => {
														e.preventDefault();
														removePortrait();
													}}
													title="Remove portrait"
												>
													<span>
														<Trash2 className="size-[1em]" aria-hidden="true" /> Remove
													</span>
												</button>
											)}
										</div>

										<input
											ref={portraitFileInputRef}
											type="file"
											id="char-portrait-file"
											name="portraitFile"
											className="sr-only"
											onChange={uploadPortraitProcess}
											accept="image/*"
											aria-label="Upload portrait file"
										/>

										{portraitError && (
											<div className="editor-upload-error" role="alert">
												{portraitError}
											</div>
										)}

										<input
											type="text"
											id="char-portrait-url"
											name="portraitURL"
											className={FOCUS_RING}
											value={portraitIsDataUrl ? '' : portraitURL}
											onChange={(e) => {
												const v = e.target.value;
												if (!v.trim() && portraitIsDataUrl) return;
												setPortraitURL(v);
											}}
											onBlur={(e) => {
												const trimmed = e.target.value.trim();
												if (!trimmed && portraitIsDataUrl) return;
												if (trimmed !== portraitURL) setPortraitURL(trimmed);
											}}
											placeholder={
												portraitIsDataUrl
													? 'Embedded upload — paste https:// URL to replace'
													: 'Image URL (https://...)'
											}
											autoCorrect="off"
											autoCapitalize="none"
											spellCheck={false}
										/>
										{portraitDataSizeKb >= 100 && (
											<span className="editor-field-hint">
												Embedded portrait (~{portraitDataSizeKb} KB). Paste an HTTPS image URL for lighter storage and
												share links.
											</span>
										)}
									</div>

									<div className="editor-field">
										<div className="editor-focus-zoom-row">
											<div>
												<div className="editor-label">Focus</div>
												<div className="editor-portrait-alignment">
													{PORTRAIT_POSITIONS.map((pos) => (
														<button
															key={pos}
															type="button"
															aria-label={`Align ${pos.replace('-', ' ')}`}
															aria-pressed={portraitAlignment === pos}
															className={cn(portraitAlignment === pos && 'active', FOCUS_RING)}
															onClick={(e) => {
																e.stopPropagation();
																setPortraitAlignment(pos);
															}}
														/>
													))}
												</div>
											</div>
											<div className="editor-focus-zoom-slider">
												<div className="editor-row-between">
													<label htmlFor="char-portrait-zoom" className="m-0">
														Zoom
													</label>
													<span className="slider-val">{Math.round((portraitZoom ?? 1) * 100)}%</span>
												</div>
												<input
													type="range"
													id="char-portrait-zoom"
													name="portraitZoom"
													aria-label="Portrait Zoom"
													min={0.5}
													max={2}
													step={0.05}
													value={portraitZoom}
													onChange={(e) => setPortraitZoom(Number(e.target.value))}
												/>
											</div>
										</div>
									</div>

									<div className="editor-field">
										<div className="name-heading-row editor-row-between mb-xs">
											<label htmlFor="char-portrait-caption" className="m-0">
												Caption
											</label>
											<VisibilityEye
												state={nameTraitVisibility('caption')}
												onToggle={() => toggleNameVisibility('caption')}
											/>
										</div>
										<input
											type="text"
											id="char-portrait-caption"
											name="portraitCaption"
											className={FOCUS_RING}
											value={portraitCaption}
											onChange={(e) => setNameTraitLabel('caption', e.target.value, false)}
											onBlur={(e) => setNameTraitLabel('caption', e.target.value, true)}
											placeholder="Optional caption"
										/>
									</div>

									<div className="editor-field">
										<label htmlFor="char-portrait-alt">Alt Text</label>
										<input
											type="text"
											id="char-portrait-alt"
											name="portraitAlt"
											className={FOCUS_RING}
											value={portraitAlt}
											onChange={(e) => setPortraitAlt(e.target.value)}
											placeholder="Accessible image description"
										/>
									</div>

									<div className="editor-field">
										<TagEditor
											value={portraitTags}
											inputId="char-portrait-tags"
											label="Portrait Tags"
											onChange={setPortraitTags}
										/>
									</div>
								</details>

								<div className="editor-field">
									<TagEditor
										value={characterTags}
										inputId="char-field-tags"
										label="Tags"
										onChange={(nextTags) => setCharacterProperty('tags', nextTags)}
									/>
								</div>

								<div className="editor-field">
									<div className="editor-label">Pillars</div>
									<form className="tag-editor-input-row mt-sm" onSubmit={addPillarFromEditor}>
										<input
											value={newPillarDraft}
											onChange={(e) => setNewPillarDraft(e.target.value)}
											type="text"
											name="newPillar"
											className={FOCUS_RING}
											placeholder="New pillar name"
											aria-label="New pillar name"
										/>
										<button type="submit" className={cn('editor-button tag-add-btn', FOCUS_RING)}>
											<span>
												<Plus className="size-[1em]" aria-hidden="true" /> Pillar
											</span>
										</button>
									</form>
									<div className="editor-grid-2 mt-sm">
										{activePillarKeys.map((pKey) => (
											<div key={`pillar-lbl-${pKey}`}>
												<div className="editor-row-between">
													<label htmlFor={`char-pillar-label-${pKey}`} className="editor-sub-label">
														{pKey}
													</label>
													{isPillarRemovable(pKey) && (
														<button
															type="button"
															className={cn('editor-btn-danger-mini', FOCUS_RING)}
															aria-label={`Remove pillar ${pillarLabelValue(pKey) || pKey}`}
															title="Remove pillar"
															onClick={(e) => {
																e.stopPropagation();
																removeCustomPillar(pKey);
															}}
														>
															<X className="size-[1em]" aria-hidden="true" />
														</button>
													)}
												</div>
												<input
													type="text"
													id={`char-pillar-label-${pKey}`}
													name={`pillarLabel_${pKey}`}
													className={FOCUS_RING}
													value={pillarLabelValue(pKey)}
													placeholder={pillarLabelPlaceholder(pKey)}
													onChange={(e) => setPillarLabel(pKey, e.target.value, false)}
													onBlur={(e) => setPillarLabel(pKey, e.target.value, true)}
												/>
											</div>
										))}
									</div>
								</div>

								<div className="editor-field">
									<div className="editor-label">Layout Template</div>
									<div className="editor-field-hint">
										{sheetTemplateId ? (
											<span>
												Resolves against <strong>{sheetTemplateId}</strong> — values you haven&apos;t changed come from
												the template, keeping this file clean.
											</span>
										) : (
											<span>Inline layout — everything is stored on this character.</span>
										)}
									</div>
									<div className="editor-button-container">
										<div className="editor-button-container-inner">
											<button
												type="button"
												className={cn('editor-button', FOCUS_RING)}
												onClick={(e) => {
													e.stopPropagation();
													onSaveSheetTemplate?.();
												}}
											>
												<span>
													<Save className="size-[1em]" aria-hidden="true" /> Save Layout as Template
												</span>
											</button>
											<button
												type="button"
												className={cn('editor-button', FOCUS_RING)}
												onClick={(e) => {
													e.stopPropagation();
													onExportSheetTemplate?.();
												}}
											>
												<span>
													<Download className="size-[1em]" aria-hidden="true" /> Export Layout File
												</span>
											</button>
										</div>
									</div>
								</div>

								<Separator decorative className="my-2 opacity-75" />

								<details
									className="editor-group"
									open={listingDetailsOpen}
									onToggle={(e) => setListingDetailsOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>Library Listing</summary>
									<div className="editor-field">
										<label htmlFor="char-listing-title">Card Title</label>
										<input
											type="text"
											id="char-listing-title"
											name="listingTitle"
											className={FOCUS_RING}
											value={getListingField('title')}
											placeholder="Defaults to game or name"
											onChange={(e) => setListingField('title', e.target.value, false)}
											onBlur={(e) => setListingField('title', e.target.value, true)}
										/>
									</div>

									<div className="editor-field">
										<label htmlFor="char-listing-subtitle">Subtitle</label>
										<input
											type="text"
											id="char-listing-subtitle"
											name="listingSubtitle"
											className={FOCUS_RING}
											value={getListingField('subtitle')}
											placeholder="Short tagline"
											onChange={(e) => setListingField('subtitle', e.target.value, false)}
											onBlur={(e) => setListingField('subtitle', e.target.value, true)}
										/>
									</div>

									<div className="editor-field">
										<div className="editor-grid-2">
											<div>
												<label htmlFor="char-listing-genre" className="editor-sub-label">
													Genre
												</label>
												<input
													type="text"
													id="char-listing-genre"
													name="listingGenre"
													className={FOCUS_RING}
													value={getListingField('genre')}
													placeholder="Genre"
													onChange={(e) => setListingField('genre', e.target.value, false)}
													onBlur={(e) => setListingField('genre', e.target.value, true)}
												/>
											</div>
											<div>
												<label htmlFor="char-listing-variant" className="editor-sub-label">
													Variant
												</label>
												<input
													type="text"
													id="char-listing-variant"
													name="listingVariant"
													className={FOCUS_RING}
													value={getListingField('variant')}
													placeholder="Edition or format"
													onChange={(e) => setListingField('variant', e.target.value, false)}
													onBlur={(e) => setListingField('variant', e.target.value, true)}
												/>
											</div>
										</div>
									</div>

									<div className="editor-field">
										<label htmlFor="char-listing-url">External Link</label>
										<input
											type="url"
											id="char-listing-url"
											name="listingUrl"
											className={FOCUS_RING}
											value={getListingField('url')}
											placeholder="https://..."
											onChange={(e) => setListingField('url', e.target.value, false)}
											onBlur={(e) => setListingField('url', e.target.value, true)}
										/>
									</div>

									<div className="editor-field">
										<label htmlFor="char-listing-image">Cover Image</label>
										<div className="editor-watermark-preview-box">
											{safeListingImage && (
												<div className="text-center p-xs">
													<img src={safeListingImage} className="editor-watermark-preview-img" alt="Cover preview" />
												</div>
											)}

											<div className="editor-button-container">
												<div className="editor-button-container-inner">
													<button
														type="button"
														className={cn('editor-button', FOCUS_RING)}
														onClick={(e) => {
															e.preventDefault();
															listingImageFileInputRef.current?.click();
														}}
													>
														<span>
															<Upload className="size-[1em]" aria-hidden="true" />{' '}
															{getListingField('image') ? 'Change' : 'Upload'} Cover
														</span>
													</button>
													{getListingField('image') && (
														<button
															type="button"
															className={cn('editor-button editor-btn-danger-mini', FOCUS_RING)}
															onClick={(e) => {
																e.preventDefault();
																removeListingImage();
															}}
														>
															<span>
																<Trash2 className="size-[1em]" aria-hidden="true" /> Remove
															</span>
														</button>
													)}
												</div>
											</div>

											<input
												ref={listingImageFileInputRef}
												type="file"
												id="char-listing-image-file"
												name="listingImageFile"
												className="sr-only"
												aria-label="Upload cover image"
												onChange={uploadListingImageProcess}
												accept="image/*"
											/>

											{listingImageError && <div className="editor-upload-error">{listingImageError}</div>}

											<div className="mt-sm">
												<label htmlFor="char-listing-image" className="editor-sub-label">
													Image URL
												</label>
												<input
													type="text"
													id="char-listing-image"
													name="listingImage"
													className={FOCUS_RING}
													value={getListingField('image')}
													placeholder="https://..."
													onChange={(e) => setListingField('image', e.target.value, false)}
													onBlur={(e) => setListingField('image', e.target.value, true)}
												/>
											</div>
										</div>
									</div>

									<div className="editor-field">
										<label htmlFor="char-listing-quote">Card Copy</label>
										<Textarea
											id="char-listing-quote"
											name="listingQuote"
											className={FOCUS_RING}
											value={getListingField('quote')}
											rows={3}
											placeholder="Defaults to description"
											onChange={(e) => setListingField('quote', e.target.value, false)}
											onBlur={(e) => setListingField('quote', e.target.value, true)}
										/>
									</div>

									<div className="editor-field">
										<div className="editor-label">Ratings</div>
										<div className="editor-listing-ratings-grid mt-xs">
											{LISTING_RATING_FIELDS.map((rf) => (
												<div key={rf.key}>
													<label htmlFor={rf.id} className="editor-sub-label">
														{rf.label}
													</label>
													<select
														id={rf.id}
														name={rf.name}
														className={FOCUS_RING}
														value={getListingField(rf.key)}
														onChange={(e) => setListingField(rf.key, e.target.value)}
													>
														{LISTING_RATING_OPTIONS.map((opt) => (
															<option key={`${rf.key}-${opt}`} value={opt}>
																{opt || '—'}
															</option>
														))}
													</select>
												</div>
											))}
										</div>
									</div>
								</details>

								<details
									className="editor-group editor-disclosure"
									open={watermarkDetailsOpen}
									onToggle={(e) => setWatermarkDetailsOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>Watermark</summary>
									<div className="editor-field">
										<div className="editor-checkbox-row mb-md">
											<input
												type="checkbox"
												id="name-editor-watermark-enabled"
												name="watermarkEnabled"
												checked={watermarkEnabled}
												onChange={(e) => setWatermarkProperty('enabled', Boolean(e.target.checked))}
											/>
											<label htmlFor="name-editor-watermark-enabled">Enable Background Watermark</label>
										</div>

										{watermarkEnabled && (
											<div className="watermark-settings editor-watermark-preview-box">
												{watermarkURL && (
													<div className="text-center p-xs">
														<img src={watermarkURL} alt="Watermark preview" className="editor-watermark-preview-img" />
													</div>
												)}

												<div className="editor-button-container">
													<div className="editor-button-container-inner">
														<button
															type="button"
															className={cn('editor-button', FOCUS_RING)}
															onClick={(e) => {
																e.preventDefault();
																watermarkFileInputRef.current?.click();
															}}
														>
															<span>
																<Upload className="size-[1em]" aria-hidden="true" />{' '}
																{watermarkURL ? 'Change' : 'Upload'} Watermark
															</span>
														</button>
														{watermarkURL && (
															<button
																type="button"
																className={cn('editor-button editor-btn-danger-mini', FOCUS_RING)}
																onClick={(e) => {
																	e.preventDefault();
																	removeWatermark();
																}}
															>
																<span>
																	<Trash2 className="size-[1em]" aria-hidden="true" /> Remove
																</span>
															</button>
														)}
													</div>
												</div>

												<input
													ref={watermarkFileInputRef}
													type="file"
													id="char-field-watermark-file"
													name="watermarkFile"
													className="sr-only"
													aria-label="Upload watermark file"
													onChange={uploadWatermarkProcess}
													accept="image/*"
												/>

												{watermarkError && <div className="editor-upload-error">{watermarkError}</div>}

												<div>
													<label htmlFor="char-field-watermark-url" className="editor-sub-label">
														Image URL
													</label>
													<input
														type="text"
														id="char-field-watermark-url"
														name="watermarkUrl"
														className={FOCUS_RING}
														value={watermarkURL}
														onChange={(e) => setWatermarkURL(e.target.value)}
														placeholder="https://example.com/watermark.png"
													/>
												</div>

												<div className="slider-row">
													<div className="slider-header">
														<label htmlFor="char-field-watermark-opacity">Opacity</label>
														<span>{Math.round(watermarkOpacity * 100)}%</span>
													</div>
													<input
														type="range"
														id="char-field-watermark-opacity"
														name="watermarkOpacity"
														min={0.02}
														max={0.35}
														step={0.01}
														value={watermarkOpacity}
														onChange={(e) => setWatermarkProperty('opacity', Number(e.target.value) || 0.08)}
													/>
												</div>

												<div className="slider-row">
													<div className="slider-header">
														<label htmlFor="char-field-watermark-scale">Scale</label>
														<span>{watermarkScale}%</span>
													</div>
													<input
														type="range"
														id="char-field-watermark-scale"
														name="watermarkScale"
														min={30}
														max={130}
														step={5}
														value={watermarkScale}
														onChange={(e) => setWatermarkProperty('scale', Number(e.target.value) || 75)}
													/>
												</div>
											</div>
										)}
									</div>
								</details>
							</>
						)}

						{currentTab === 'page' && (
							<>
								<div className="editor-field">
									<div className="editor-label">Page Justification</div>
									<div className="editor-segmented-wrap flex-col gap-sm mt-xs">
										<label htmlFor="char-field-just-top" className="editor-radio-row">
											<input
												type="radio"
												id="char-field-just-top"
												name="pageJustification"
												value="top-base"
												checked={pageJustification === 'top-base'}
												onChange={() => setPageJustification('top-base')}
											/>
											<strong>Top Base</strong>
										</label>
										<p className="editor-radio-hint">
											Columns start strictly level at the top base with flush vertical baselines.
										</p>

										<label htmlFor="char-field-just-dist" className="editor-radio-row">
											<input
												type="radio"
												id="char-field-just-dist"
												name="pageJustification"
												value="distributed"
												checked={pageJustification === 'distributed'}
												onChange={() => setPageJustification('distributed')}
											/>
											<strong>Distributed</strong>
										</label>
										<p className="editor-radio-hint">
											Sections distribute vertically to fill the full printable page height.
										</p>
									</div>
								</div>

								<div className="editor-field">
									<label htmlFor="char-field-page-orientation">Page Orientation</label>
									<select
										id="char-field-page-orientation"
										name="pageOrientation"
										className={FOCUS_RING}
										value={pageOrientation}
										onChange={(e) => setPageOrientation(e.target.value)}
									>
										<option value="portrait">Portrait</option>
										<option value="landscape">Landscape</option>
									</select>
									<span className="editor-field-hint">Selects page aspect ratio and printable page rotation.</span>
								</div>

								<div className="editor-field">
									<label htmlFor="char-field-page-count">Page Count</label>
									<select
										id="char-field-page-count"
										name="pageCount"
										className={FOCUS_RING}
										value={pageCount}
										onChange={(e) => setPageCount(Number(e.target.value))}
									>
										<option value={1}>1 Page</option>
										<option value={2}>2 Pages</option>
										<option value={3}>3 Pages</option>
									</select>
								</div>

								<div className="editor-field">
									<div className="editor-label">Page Layout</div>
									<PageLayoutMini
										character={character}
										onUpdateCharacter={onUpdateCharacter}
										onSelectElement={onSelectElement}
									/>
								</div>
							</>
						)}

						{currentTab === 'theme' && (
							<>
								<nav className="editor-jump-bar" aria-label="Style sections">
									<button
										type="button"
										className={cn('editor-jump-btn', FOCUS_RING)}
										onClick={(e) => {
											e.stopPropagation();
											scrollToStyleAnchor('theme-colors-anchor');
										}}
									>
										Colors
									</button>
									<button
										type="button"
										className={cn('editor-jump-btn', FOCUS_RING)}
										onClick={(e) => {
											e.stopPropagation();
											scrollToStyleAnchor('theme-fonts-anchor');
										}}
									>
										Fonts
									</button>
									<button
										type="button"
										className={cn('editor-jump-btn', FOCUS_RING)}
										onClick={(e) => {
											e.stopPropagation();
											scrollToStyleAnchor('die-style-anchor');
										}}
									>
										Dice
									</button>
								</nav>

								<div id="theme-colors-anchor" className="editor-field">
									<div className="editor-row-between mb-sm">
										<div className="editor-label m-0">Style Kits</div>
										{hasCustomSheetTheme && (
											<button
												type="button"
												className={cn('editor-tab-btn editor-border-subtle', FOCUS_RING)}
												onClick={(e) => {
													e.stopPropagation();
													resetSheetPalette();
												}}
											>
												Reset
											</button>
										)}
									</div>
									<div className="style-kit-grid" role="group" aria-label="Style kits">
										{styleKits.map((kit) => {
											const active = isStyleKitActive(kit);
											return (
												<button
													key={kit.id}
													type="button"
													className={cn('style-kit-btn', active && 'active', FOCUS_RING)}
													aria-pressed={active}
													onClick={(e) => {
														e.stopPropagation();
														applyStyleKit(kit);
													}}
												>
													<span className="sheet-palette-dots" aria-hidden="true">
														<span
															className="sheet-palette-dot"
															style={{ '--swatch-color': kit.primary } as CSSProperties}
														/>
														<span
															className="sheet-palette-dot"
															style={{ '--swatch-color': kit.accent } as CSSProperties}
														/>
														<span
															className="sheet-palette-dot"
															style={{ '--swatch-color': kit.secondary } as CSSProperties}
														/>
													</span>
													<span className="style-kit-meta">
														<span
															className="style-kit-name"
															style={{ fontFamily: `'${kit.fonts.heading}', sans-serif` }}
														>
															{kit.name}
														</span>
														<span
															className="style-kit-fonts"
															style={{ fontFamily: `'${kit.fonts.primary}', sans-serif` }}
														>
															{kit.fonts.heading}
														</span>
													</span>
													{active && <Check className="size-[1em] sheet-palette-check" aria-hidden="true" />}
												</button>
											);
										})}
									</div>
								</div>

								<div className="editor-field">
									<div className="editor-row-between mb-xs">
										<div className="editor-label m-0">Primary Color</div>
										{hasHarmonyOverrides && (
											<button
												type="button"
												className={cn('editor-tab-btn editor-border-subtle', FOCUS_RING)}
												onClick={(e) => {
													e.stopPropagation();
													rematchFromPrimary();
												}}
											>
												Re-match
											</button>
										)}
									</div>
									<ColorPicker
										value={rawPrimaryColor}
										inputId="char-primary-color"
										label="Primary Color"
										fallbackHex={effectivePrimaryHex}
										allowClear
										onChange={setPrimaryColor}
										onClear={resetPrimary}
									/>
								</div>

								<details
									className="editor-group editor-disclosure"
									open={paletteDetailsOpen}
									onToggle={(e) => setPaletteDetailsOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>Palette &amp; Color Overrides</summary>
									<div className="editor-field">
										<div className="editor-label">Sheet Palettes</div>
										<div className="sheet-palette-grid" role="group" aria-label="Sheet palettes">
											{sheetThemePresets.map((pal) => {
												const active = isPaletteActive(pal);
												return (
													<button
														key={pal.name}
														type="button"
														className={cn('sheet-palette-btn', active && 'active', FOCUS_RING)}
														aria-pressed={active}
														onClick={(e) => {
															e.stopPropagation();
															applySheetPalette(pal);
														}}
													>
														<span className="sheet-palette-dots" aria-hidden="true">
															<span
																className="sheet-palette-dot"
																style={{ '--swatch-color': pal.primary } as CSSProperties}
															/>
															<span
																className="sheet-palette-dot"
																style={{ '--swatch-color': pal.accent } as CSSProperties}
															/>
															<span
																className="sheet-palette-dot"
																style={{ '--swatch-color': pal.secondary } as CSSProperties}
															/>
														</span>
														<span className="sheet-palette-name">{pal.name}</span>
														{active && <Check className="size-[1em] sheet-palette-check" aria-hidden="true" />}
													</button>
												);
											})}
										</div>
									</div>

									<div className="editor-field">
										<div className="editor-label">Accent Color</div>
										<ColorPicker
											value={rawAccentColor}
											inputId="char-accent-color"
											label="Accent Color"
											fallbackHex={effectiveAccentHex}
											allowClear
											onChange={setAccentColor}
											onClear={resetAccent}
										/>
									</div>

									<div className="editor-field">
										<div className="editor-label">Secondary Color</div>
										<ColorPicker
											value={rawSecondaryColor}
											inputId="char-secondary-color"
											label="Secondary Color"
											fallbackHex={effectiveSecondaryHex}
											allowClear
											onChange={setSecondaryColor}
											onClear={resetSecondary}
										/>
									</div>
								</details>

								<div id="theme-fonts-anchor" className="editor-section-divider">
									Typography &amp; Fonts
								</div>

								<div className="editor-field">
									<label htmlFor="char-field-heading-font">Heading Font</label>
									<FontPicker
										value={headingFont}
										defaultFont="Josefin Sans"
										inputId="char-field-heading-font"
										name="headingFont"
										label="Heading Font"
										customFonts={customFontsList}
										onChange={setHeadingFont}
										onReset={() => resetThemeFont('heading')}
										onAddExternalFont={({ name: fName, url }) => upsertCustomFontEntry(fName, url)}
										onPrefillExternalUrl={handlePrefillExternalUrl}
									/>
								</div>

								<div className="editor-field">
									<label htmlFor="char-field-body-font">Body Font</label>
									<FontPicker
										value={primaryFont}
										defaultFont="Open Sans"
										inputId="char-field-body-font"
										name="bodyFont"
										label="Body Font"
										customFonts={customFontsList}
										onChange={setPrimaryFont}
										onReset={() => resetThemeFont('primary')}
										onAddExternalFont={({ name: fName, url }) => upsertCustomFontEntry(fName, url)}
										onPrefillExternalUrl={handlePrefillExternalUrl}
									/>
								</div>

								<div className="editor-field">
									<label htmlFor="char-field-secondary-font">Trait / Label Font</label>
									<FontPicker
										value={secondaryFont}
										defaultFont="Alegreya Sans SC"
										inputId="char-field-secondary-font"
										name="secondaryFont"
										label="Trait / Label Font"
										customFonts={customFontsList}
										describedBy="char-font-picker-hint"
										onChange={setSecondaryFont}
										onReset={() => resetThemeFont('secondary')}
										onAddExternalFont={({ name: fName, url }) => upsertCustomFontEntry(fName, url)}
										onPrefillExternalUrl={handlePrefillExternalUrl}
									/>
									<span id="char-font-picker-hint" className="editor-field-hint">
										Pick a font, type a Google Fonts name, or paste an HTTPS font URL.
									</span>
								</div>

								<details
									className="editor-group editor-disclosure"
									open={externalFontsDetailsOpen}
									onToggle={(e) => setExternalFontsDetailsOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>External Fonts</summary>
									<div className="editor-field editor-box-inset external-fonts-box">
										{customFontEntries.length > 0 && (
											<ul className="external-font-list" role="list">
												{customFontEntries.map((entry) => {
													const fontStack = `'${entry.name.replace(/'/g, '')}', 'Open Sans', sans-serif`;
													return (
														<li key={entry.name} className="external-font-item">
															<span className="external-font-ag" aria-hidden="true" style={{ fontFamily: fontStack }}>
																Ag
															</span>
															<div className="external-font-meta">
																<span className="external-font-name" style={{ fontFamily: fontStack }}>
																	{entry.name}
																</span>
																<span className="external-font-host" title={entry.url}>
																	{describeExternalFontUrl(entry.url)}
																</span>
															</div>
															<button
																type="button"
																className={cn('font-picker-icon-btn external-font-remove-btn', FOCUS_RING)}
																title={`Remove ${entry.name}`}
																aria-label={`Remove external font ${entry.name}`}
																onClick={(e) => {
																	e.stopPropagation();
																	removeExternalFont(entry.name);
																}}
															>
																<X className="size-[1em]" aria-hidden="true" />
															</button>
														</li>
													);
												})}
											</ul>
										)}

										<div className="external-font-form">
											<label htmlFor="char-field-font-url" className="editor-sub-label">
												Font or Stylesheet URL
											</label>
											<input
												ref={fontUrlInputRef}
												type="url"
												id="char-field-font-url"
												name="externalFontUrl"
												className={cn('external-font-input', FOCUS_RING)}
												value={externalFontUrlDraft}
												placeholder="https://..."
												inputMode="url"
												autoComplete="off"
												autoCorrect="off"
												autoCapitalize="none"
												spellCheck={false}
												enterKeyHint="next"
												aria-invalid={fontUrlFieldError === 'url' ? 'true' : undefined}
												aria-describedby={
													fontUrlError ? 'char-font-url-error char-font-url-hint' : 'char-font-url-hint'
												}
												onChange={(e) => onExternalFontUrlInput(e.target.value)}
												onKeyDown={(e) => {
													if (e.key === 'Enter') onExternalFontEnter(e);
												}}
											/>

											<label htmlFor="char-field-font-url-name" className="editor-sub-label mt-xs">
												Font Family
											</label>
											<div className="external-font-name-row">
												<input
													ref={fontUrlNameInputRef}
													type="text"
													id="char-field-font-url-name"
													name="externalFontName"
													className={cn('external-font-input', FOCUS_RING)}
													value={externalFontNameDraft}
													placeholder="Family name"
													autoComplete="off"
													autoCorrect="off"
													autoCapitalize="none"
													spellCheck={false}
													enterKeyHint="done"
													aria-invalid={fontUrlFieldError === 'name' ? 'true' : undefined}
													aria-describedby={
														fontUrlError ? 'char-font-url-error char-font-url-hint' : 'char-font-url-hint'
													}
													onChange={(e) => onExternalFontNameInput(e.target.value)}
													onKeyDown={(e) => {
														if (e.key === 'Enter') onExternalFontEnter(e);
													}}
												/>
												<button
													type="button"
													className={cn('editor-tab-btn external-font-add-btn', FOCUS_RING)}
													onClick={(e) => {
														e.stopPropagation();
														addExternalFont();
													}}
												>
													<Plus className="size-[1em]" aria-hidden="true" /> Add
												</button>
											</div>
										</div>

										{fontUrlError && (
											<div id="char-font-url-error" className="editor-upload-error" role="alert">
												{fontUrlError}
											</div>
										)}
										<span id="char-font-url-hint" className="editor-field-hint">
											Supports HTTPS .woff2, .woff, .ttf, .otf files or CSS stylesheet URLs.
										</span>
									</div>
								</details>

								<div id="die-style-anchor" className="editor-section-divider">
									Die Style &amp; Geometry
								</div>

								<div className="editor-field">
									<div className="editor-row-between">
										<div className="editor-label">Dice Themes</div>
										<div className="editor-dice-mode-toggle" role="group" aria-label="Dice theme fill style">
											<button
												type="button"
												className={cn('editor-dice-mode-btn', presetFillMode === 'solid' && 'active', FOCUS_RING)}
												aria-pressed={presetFillMode === 'solid'}
												onClick={(e) => {
													e.stopPropagation();
													setPresetFillMode('solid');
												}}
											>
												Solid
											</button>
											<button
												type="button"
												className={cn('editor-dice-mode-btn', presetFillMode === 'gradient' && 'active', FOCUS_RING)}
												aria-pressed={presetFillMode === 'gradient'}
												onClick={(e) => {
													e.stopPropagation();
													setPresetFillMode('gradient');
												}}
											>
												Gradient
											</button>
										</div>
									</div>
									<div className="editor-dice-preset-grid mt-xs" role="group" aria-label="Dice themes">
										{dicePresets.map((p) => {
											const active = isDicePresetActive(p);
											return (
												<button
													key={p.name}
													type="button"
													className={cn('editor-dice-preset-btn', active && 'active', FOCUS_RING)}
													title={p.name}
													aria-label={p.name}
													aria-pressed={active}
													onClick={(e) => {
														e.stopPropagation();
														applyDicePreset(p);
													}}
												>
													{DICE_PREVIEW_SIZES.map((d) => (
														<span
															key={`${p.name}-${presetFillMode}-d${d}`}
															className="editor-dice-preset-die"
															aria-hidden="true"
															dangerouslySetInnerHTML={{
																__html: renderDicePreview(d, d !== 4 && d !== 12, presetWithMode(p)),
															}}
														/>
													))}
												</button>
											);
										})}
									</div>
								</div>

								<details
									className="editor-group editor-disclosure"
									open={customDiceDetailsOpen}
									onToggle={(e) => setCustomDiceDetailsOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>Custom Die Styling</summary>
									<div className="editor-field">
										<div className="editor-label">Die Fill Background</div>
										<div className="editor-button-group mb-md">
											<button
												type="button"
												className={cn(
													'editor-group-btn',
													diceConfig.backgroundType === 'solid' && 'active',
													FOCUS_RING,
												)}
												onClick={(e) => {
													e.stopPropagation();
													updateDiceProp('backgroundType', 'solid');
												}}
											>
												Solid Color
											</button>
											<button
												type="button"
												className={cn(
													'editor-group-btn',
													diceConfig.backgroundType === 'gradient' && 'active',
													FOCUS_RING,
												)}
												onClick={(e) => {
													e.stopPropagation();
													updateDiceProp('backgroundType', 'gradient');
												}}
											>
												Linear Gradient
											</button>
										</div>

										<div className="flex-col gap-sm">
											<div>
												<div className="editor-sub-label">
													{diceConfig.backgroundType === 'gradient' ? 'Start Color' : 'Fill Color'}
												</div>
												<ColorPicker
													compact
													value={diceConfig.backgroundColor1 || '#ffffff'}
													inputId="char-field-dice-bg1"
													label={diceConfig.backgroundType === 'gradient' ? 'Die Fill Start Color' : 'Die Fill Color'}
													fallbackHex="#ffffff"
													onChange={(val) => updateDiceProp('backgroundColor1', val)}
												/>
											</div>

											{diceConfig.backgroundType === 'gradient' && (
												<>
													<div>
														<div className="editor-sub-label">End Color</div>
														<ColorPicker
															compact
															value={diceConfig.backgroundColor2 || '#f1f5f9'}
															inputId="char-field-dice-bg2"
															label="Die Fill End Color"
															fallbackHex="#f1f5f9"
															onChange={(val) => updateDiceProp('backgroundColor2', val)}
														/>
													</div>

													<div className="slider-row">
														<div className="slider-header">
															<label htmlFor="char-field-dice-gradient-angle">Gradient Angle</label>
															<span>{diceConfig.gradientAngle || 135}°</span>
														</div>
														<input
															type="range"
															id="char-field-dice-gradient-angle"
															name="diceGradientAngle"
															min={0}
															max={360}
															step={15}
															value={diceConfig.gradientAngle || 135}
															onChange={(e) => updateDiceProp('gradientAngle', Number(e.target.value))}
														/>
													</div>
												</>
											)}
										</div>
									</div>

									<div className="editor-field">
										<div className="editor-label">Numeral Color</div>
										<ColorPicker
											compact
											value={diceConfig.numeralColor || '#000000'}
											inputId="char-field-dice-numeral-color"
											label="Die Numeral Color"
											fallbackHex="#000000"
											onChange={(val) => updateDiceProp('numeralColor', val)}
										/>
									</div>

									<div className="editor-field">
										<div className="editor-label">Border Color</div>
										<ColorPicker
											compact
											value={diceConfig.borderColor || '#000000'}
											inputId="char-field-dice-border-color"
											label="Die Border Color"
											fallbackHex="#000000"
											onChange={(val) => updateDiceProp('borderColor', val)}
										/>
										<div className="slider-row mt-sm">
											<div className="slider-header">
												<label htmlFor="char-field-dice-border-width">Border Width</label>
												<span>{diceConfig.borderWidth || 1}px</span>
											</div>
											<input
												type="range"
												id="char-field-dice-border-width"
												name="diceBorderWidth"
												min={0.5}
												max={3}
												step={0.1}
												value={diceConfig.borderWidth || 1}
												onChange={(e) => updateDiceProp('borderWidth', Number(e.target.value))}
											/>
										</div>
									</div>

									<div className="editor-field">
										<div className="editor-label">Unfilled Outline</div>
										<ColorPicker
											compact
											value={
												typeof diceConfig.unfilledBorder === 'string' && diceConfig.unfilledBorder
													? diceConfig.unfilledBorder
													: '#000000'
											}
											inputId="char-field-dice-unfilled-border"
											label="Unfilled Die Outline"
											fallbackHex="#000000"
											onChange={(val) => updateDiceProp('unfilledBorder', val)}
										/>
									</div>

									<div className="editor-field">
										<div className="editor-label">Unfilled Numeral</div>
										<ColorPicker
											compact
											value={
												typeof diceConfig.unfilledNumeral === 'string' && diceConfig.unfilledNumeral
													? diceConfig.unfilledNumeral
													: '#000000'
											}
											inputId="char-field-dice-unfilled-numeral"
											label="Unfilled Die Numeral"
											fallbackHex="#000000"
											onChange={(val) => updateDiceProp('unfilledNumeral', val)}
										/>
									</div>

									<div className="editor-field mt-md">
										<button
											type="button"
											className={cn('editor-tab-btn editor-full-btn', FOCUS_RING)}
											onClick={(e) => {
												e.stopPropagation();
												resetDiceConfig();
											}}
										>
											<Undo2 className="size-[1em]" aria-hidden="true" /> Reset Dice
										</button>
									</div>
								</details>
							</>
						)}
					</div>
				</div>
			</div>
		</aside>
	);
}

export default NameEditor;

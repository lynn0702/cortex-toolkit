import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type RefObject,
} from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import { ensureView, getView, type Character, type DiceConfig } from '@engine/model.ts';
import { inferFontFamilyFromUrl, parseExternalFontUrl, sanitizeFontFamilyName } from '@engine/font-url.ts';
import {
	DICE_PRESETS,
	SHEET_THEME_PRESETS,
	expandHex6,
	type DicePreset,
	type SheetThemePreset,
} from '@engine/color-palette.ts';
import {
	SHEET_STYLE_KITS,
	applyPrimaryWithAutoMatch,
	applyStyleKit as applyStyleKitToCharacter,
	hasHarmonyOverrides as checkHarmonyOverrides,
	isStyleKitActive as checkStyleKitActive,
	rematchHarmonyFromPrimary,
	type SheetStyleKit,
} from '@engine/theme-harmony.ts';

export const DICE_PREVIEW_SIZES = [4, 6, 8, 10, 12] as const;

export interface UseSheetThemeDeps {
	character: Character;
	onUpdateCharacter: (character: Character) => void;
	fontUrlInputRef?: RefObject<HTMLInputElement | null>;
	fontUrlNameInputRef?: RefObject<HTMLInputElement | null>;
}

const DEFAULT_DICE_CONFIG: DiceConfig = {
	style: 'default',
	backgroundType: 'solid',
	backgroundColor1: '#ffffff',
	backgroundColor2: '#f1f5f9',
	gradientAngle: 135,
	numeralColor: '#000000',
	borderColor: '#000000',
	borderWidth: 1.7,
	unfilledBackground: 'none',
	unfilledNumeral: '#000000',
	unfilledBorder: '#000000',
};

export function useSheetTheme(deps: UseSheetThemeDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	const [externalFontUrlDraft, setExternalFontUrlDraft] = useState('');
	const [externalFontNameDraft, setExternalFontNameDraft] = useState('');
	const [externalFontNameTouched, setExternalFontNameTouched] = useState(false);
	const [fontUrlError, setFontUrlError] = useState('');
	const [fontUrlFieldError, setFontUrlFieldError] = useState<'url' | 'name' | ''>('');
	const [focusFontNameTick, setFocusFontNameTick] = useState(0);

	const character = deps.character;
	const view = getView(character);

	const rawAccentColor = view?.accentColor || '';
	const rawPrimaryColor = view?.primaryColor || '';
	const rawSecondaryColor = view?.secondaryColor || '';
	const effectivePrimaryHex = expandHex6(rawPrimaryColor || rawAccentColor || '#e11d48');
	const effectiveAccentHex = expandHex6(rawAccentColor || '#0ea5e9');
	const effectiveSecondaryHex = expandHex6(rawSecondaryColor || '#d0efda');
	const hasCustomSheetTheme = Boolean(rawPrimaryColor || rawAccentColor || rawSecondaryColor);

	const customFontEntries = useMemo(
		() =>
			(getView(character)?.customFonts || []).filter((f): f is { name: string; url: string } =>
				Boolean(f?.name && f?.url && parseExternalFontUrl(f.url)),
			),
		[character],
	);
	const customFontsList = useMemo(() => customFontEntries.map((f) => f.name), [customFontEntries]);
	const customFontEntriesRef = useRef(customFontEntries);
	customFontEntriesRef.current = customFontEntries;

	const commitCharacter = useCallback((nextChar: Character) => {
		depsRef.current = { ...depsRef.current, character: nextChar };
		customFontEntriesRef.current = (getView(nextChar)?.customFonts || []).filter(
			(f): f is { name: string; url: string } => Boolean(f?.name && f?.url && parseExternalFontUrl(f.url)),
		);
		depsRef.current.onUpdateCharacter(nextChar);
	}, []);

	const setThemeFont = useCallback(
		(target: 'heading' | 'primary' | 'secondary', fontName: string) => {
			const cur = depsRef.current.character;
			if (!cur) return;
			const nextChar = structuredClone(cur);
			const v = ensureView(nextChar);
			if (!v.theme) v.theme = {};
			if (!v.theme.fonts) v.theme.fonts = {};
			v.theme.fonts[target] = fontName;
			const isCustom = customFontEntriesRef.current.some(
				(f) => f.name.trim().toLowerCase() === fontName.trim().toLowerCase(),
			);
			if (!isCustom && typeof characterCurioFunctions !== 'undefined' && characterCurioFunctions.loadGoogleFont) {
				characterCurioFunctions.loadGoogleFont(fontName);
			}
			commitCharacter(nextChar);
		},
		[commitCharacter],
	);

	const resetThemeFont = useCallback(
		(target: 'heading' | 'primary' | 'secondary') => {
			const cur = depsRef.current.character;
			if (!cur) return;
			const nextChar = structuredClone(cur);
			const v = getView(nextChar);
			if (v?.theme?.fonts && target in v.theme.fonts) {
				delete (v.theme.fonts as Record<string, unknown>)[target];
				commitCharacter(nextChar);
			}
		},
		[commitCharacter],
	);

	const headingFont = view?.theme?.fonts?.heading || 'Josefin Sans';
	const primaryFont = view?.theme?.fonts?.primary || 'Open Sans';
	const secondaryFont = view?.theme?.fonts?.secondary || 'Alegreya Sans SC';

	const setHeadingFont = useCallback((val: string) => setThemeFont('heading', val), [setThemeFont]);
	const setPrimaryFont = useCallback((val: string) => setThemeFont('primary', val), [setThemeFont]);
	const setSecondaryFont = useCallback((val: string) => setThemeFont('secondary', val), [setThemeFont]);

	const diceConfig: DiceConfig = view?.diceConfig || DEFAULT_DICE_CONFIG;

	const syncWindowDiceConfig = useCallback((cfg: DiceConfig | undefined) => {
		if (cfg && typeof window !== 'undefined') {
			(window as Window & { __characterCurioActiveDiceConfig?: DiceConfig }).__characterCurioActiveDiceConfig = {
				...cfg,
			};
		}
	}, []);

	const setDiceConfig = useCallback(
		(cfg: DiceConfig) => {
			const cur = depsRef.current.character;
			if (!cur) return;
			const nextChar = structuredClone(cur);
			ensureView(nextChar).diceConfig = { ...cfg };
			syncWindowDiceConfig(cfg);
			commitCharacter(nextChar);
		},
		[commitCharacter, syncWindowDiceConfig],
	);

	const setPrimaryColor = useCallback(
		(hex: string) => {
			const cur = depsRef.current.character;
			if (!cur) return;
			const nextChar = applyPrimaryWithAutoMatch(cur, hex);
			syncWindowDiceConfig(getView(nextChar)?.diceConfig);
			commitCharacter(nextChar);
		},
		[commitCharacter, syncWindowDiceConfig],
	);

	const resetPrimary = useCallback(() => {
		const cur = depsRef.current.character;
		if (!cur) return;
		const nextChar = structuredClone(cur);
		delete ensureView(nextChar).primaryColor;
		commitCharacter(nextChar);
	}, [commitCharacter]);

	const setAccentColor = useCallback(
		(hex: string) => {
			const cur = depsRef.current.character;
			if (!cur) return;
			const nextChar = structuredClone(cur);
			ensureView(nextChar).accentColor = hex;
			commitCharacter(nextChar);
		},
		[commitCharacter],
	);

	const resetAccent = useCallback(() => {
		const cur = depsRef.current.character;
		if (!cur) return;
		const nextChar = structuredClone(cur);
		delete ensureView(nextChar).accentColor;
		commitCharacter(nextChar);
	}, [commitCharacter]);

	const setSecondaryColor = useCallback(
		(hex: string) => {
			const cur = depsRef.current.character;
			if (!cur) return;
			const nextChar = structuredClone(cur);
			ensureView(nextChar).secondaryColor = hex;
			commitCharacter(nextChar);
		},
		[commitCharacter],
	);

	const resetSecondary = useCallback(() => {
		const cur = depsRef.current.character;
		if (!cur) return;
		const nextChar = structuredClone(cur);
		delete ensureView(nextChar).secondaryColor;
		commitCharacter(nextChar);
	}, [commitCharacter]);

	const isPaletteActive = useCallback(
		(p: SheetThemePreset): boolean => {
			if (!rawPrimaryColor && !rawAccentColor && !rawSecondaryColor) return false;
			return (
				expandHex6(rawPrimaryColor) === p.primary &&
				expandHex6(rawAccentColor) === p.accent &&
				expandHex6(rawSecondaryColor) === p.secondary
			);
		},
		[rawPrimaryColor, rawAccentColor, rawSecondaryColor],
	);

	const applySheetPalette = useCallback(
		(p: SheetThemePreset) => {
			const cur = depsRef.current.character;
			if (!cur) return;
			const nextChar = structuredClone(cur);
			const v = ensureView(nextChar);
			v.primaryColor = p.primary;
			v.accentColor = p.accent;
			v.secondaryColor = p.secondary;
			commitCharacter(nextChar);
		},
		[commitCharacter],
	);

	const resetSheetPalette = useCallback(() => {
		const cur = depsRef.current.character;
		if (!cur) return;
		const nextChar = structuredClone(cur);
		const v = ensureView(nextChar);
		delete v.primaryColor;
		delete v.accentColor;
		delete v.secondaryColor;
		commitCharacter(nextChar);
	}, [commitCharacter]);

	const hasHarmonyOverrides = useMemo(() => checkHarmonyOverrides(character), [character]);

	const rematchFromPrimary = useCallback(() => {
		const cur = depsRef.current.character;
		if (!cur) return;
		const nextChar = rematchHarmonyFromPrimary(cur);
		syncWindowDiceConfig(getView(nextChar)?.diceConfig);
		commitCharacter(nextChar);
	}, [commitCharacter, syncWindowDiceConfig]);

	const isStyleKitActive = useCallback(
		(kit: SheetStyleKit): boolean => checkStyleKitActive(character, kit),
		[character],
	);

	const applyStyleKit = useCallback(
		(kit: SheetStyleKit) => {
			const cur = depsRef.current.character;
			if (!cur) return;
			const nextChar = applyStyleKitToCharacter(cur, kit);
			syncWindowDiceConfig(getView(nextChar)?.diceConfig);
			commitCharacter(nextChar);
		},
		[commitCharacter, syncWindowDiceConfig],
	);

	const onExternalFontUrlInput = useCallback(
		(nextVal?: string) => {
			const val = nextVal !== undefined ? nextVal : externalFontUrlDraft;
			if (nextVal !== undefined) setExternalFontUrlDraft(nextVal);
			setFontUrlError('');
			setFontUrlFieldError('');
			if (!val.trim()) {
				setExternalFontNameTouched(false);
				setExternalFontNameDraft('');
				return;
			}
			if (!externalFontNameTouched) {
				const inferred = inferFontFamilyFromUrl(val);
				if (inferred) {
					setExternalFontNameDraft(inferred);
				}
			}
		},
		[externalFontNameTouched, externalFontUrlDraft],
	);

	const onExternalFontNameInput = useCallback((nextVal?: string) => {
		if (nextVal !== undefined) setExternalFontNameDraft(nextVal);
		setFontUrlError('');
		setFontUrlFieldError('');
		if (nextVal !== undefined) {
			setExternalFontNameTouched(nextVal.trim().length > 0);
		} else {
			setExternalFontNameTouched((prev) => prev);
		}
	}, []);

	const upsertCustomFontEntry = useCallback(
		(name: string, url: string): boolean => {
			const cur = depsRef.current.character;
			if (!cur) return false;
			const cleanName = sanitizeFontFamilyName(name);
			const parsed = parseExternalFontUrl(url);
			if (!cleanName || !parsed) return false;

			if (typeof characterCurioFunctions !== 'undefined' && characterCurioFunctions.applyCustomFont) {
				characterCurioFunctions.applyCustomFont(cleanName, parsed.url);
			}
			const nextChar = structuredClone(cur);
			const v = ensureView(nextChar);
			const existing = Array.isArray(v.customFonts)
				? v.customFonts.filter((f) => f?.name && f?.url && f.name.trim().toLowerCase() !== cleanName.toLowerCase())
				: [];
			existing.push({ name: cleanName, url: parsed.url });
			v.customFonts = existing;
			commitCharacter(nextChar);
			return true;
		},
		[commitCharacter],
	);

	const addExternalFont = useCallback(() => {
		const parsed = parseExternalFontUrl(externalFontUrlDraft);
		if (!parsed) {
			setFontUrlError('Enter an https:// font or stylesheet URL.');
			setFontUrlFieldError('url');
			depsRef.current.fontUrlInputRef?.current?.focus();
			return;
		}
		const cleanName = sanitizeFontFamilyName(externalFontNameDraft || inferFontFamilyFromUrl(parsed.url));
		if (!cleanName) {
			setFontUrlError('Enter the font family name.');
			setFontUrlFieldError('name');
			depsRef.current.fontUrlNameInputRef?.current?.focus();
			return;
		}
		if (upsertCustomFontEntry(cleanName, parsed.url)) {
			setExternalFontUrlDraft('');
			setExternalFontNameDraft('');
			setExternalFontNameTouched(false);
			setFontUrlError('');
			setFontUrlFieldError('');
		}
	}, [externalFontNameDraft, externalFontUrlDraft, upsertCustomFontEntry]);

	const onExternalFontEnter = useCallback(
		(e: KeyboardEvent | ReactKeyboardEvent<HTMLInputElement>) => {
			if ('nativeEvent' in e ? e.nativeEvent.isComposing : e.isComposing) return;
			e.preventDefault();
			addExternalFont();
		},
		[addExternalFont],
	);

	const removeExternalFont = useCallback(
		(fontName: string) => {
			const cur = depsRef.current.character;
			if (!cur) return;
			if (typeof characterCurioFunctions !== 'undefined' && characterCurioFunctions.removeCustomFont) {
				characterCurioFunctions.removeCustomFont(fontName);
			}
			const nextChar = structuredClone(cur);
			const v = getView(nextChar);
			if (v && Array.isArray(v.customFonts)) {
				const target = fontName.trim().toLowerCase();
				const remaining = v.customFonts.filter((f) => (f?.name || '').trim().toLowerCase() !== target);
				if (remaining.length) {
					v.customFonts = remaining;
				} else {
					delete v.customFonts;
				}
				if (v.theme?.fonts) {
					for (const slot of ['heading', 'primary', 'secondary'] as const) {
						if ((v.theme.fonts[slot] || '').trim().toLowerCase() === target) {
							delete v.theme.fonts[slot];
						}
					}
				}
				commitCharacter(nextChar);
			}
		},
		[commitCharacter],
	);

	const handlePrefillExternalUrl = useCallback((url: string) => {
		setExternalFontUrlDraft(url);
		setExternalFontNameTouched(false);
		setExternalFontNameDraft(inferFontFamilyFromUrl(url));
		setFontUrlError('');
		setFontUrlFieldError('');
		setFocusFontNameTick((t) => t + 1);
	}, []);

	useEffect(() => {
		if (focusFontNameTick > 0) {
			depsRef.current.fontUrlNameInputRef?.current?.focus();
		}
	}, [focusFontNameTick]);

	const [presetFillMode, setPresetFillModeState] = useState<'solid' | 'gradient'>(
		diceConfig?.backgroundType === 'gradient' ? 'gradient' : 'solid',
	);

	useEffect(() => {
		setPresetFillModeState(diceConfig?.backgroundType === 'gradient' ? 'gradient' : 'solid');
	}, [diceConfig?.backgroundType]);

	const updateDiceProp = useCallback(
		(key: string, val: unknown) => {
			const cur = depsRef.current.character;
			const curCfg = getView(cur)?.diceConfig || DEFAULT_DICE_CONFIG;
			setDiceConfig({ ...curCfg, style: 'custom', [key]: val });
		},
		[setDiceConfig],
	);

	const presetWithMode = useCallback(
		(p: DicePreset, mode: 'solid' | 'gradient' = presetFillMode): DicePreset => {
			return { ...p, backgroundType: mode };
		},
		[presetFillMode],
	);

	const applyDicePreset = useCallback(
		(preset: DicePreset) => {
			const cur = depsRef.current.character;
			const curCfg = getView(cur)?.diceConfig || DEFAULT_DICE_CONFIG;
			const resolved = presetWithMode(preset);
			setDiceConfig({ ...curCfg, ...resolved, style: 'custom' });
		},
		[presetWithMode, setDiceConfig],
	);

	const setPresetFillMode = useCallback(
		(mode: 'solid' | 'gradient') => {
			setPresetFillModeState(mode);
			const curCfg = getView(depsRef.current.character)?.diceConfig || DEFAULT_DICE_CONFIG;
			if (curCfg?.style === 'custom') {
				updateDiceProp('backgroundType', mode);
			}
		},
		[updateDiceProp],
	);

	const resetDiceConfig = useCallback(() => {
		setDiceConfig({
			style: 'default',
			backgroundType: 'solid',
			backgroundColor1: '#ffffff',
			backgroundColor2: '#f1f5f9',
			gradientAngle: 135,
			numeralColor: '#000000',
			borderColor: '#000000',
			borderWidth: 1,
			unfilledBackground: 'none',
			unfilledNumeral: '#000000',
			unfilledBorder: '#000000',
		});
	}, [setDiceConfig]);

	const renderDicePreview = useCallback(
		(size: number, isFilled: boolean, cfgOverride?: DiceConfig | null) => {
			if (typeof characterCurioFunctions !== 'undefined' && characterCurioFunctions.renderDieconSVG) {
				return characterCurioFunctions.renderDieconSVG(size, isFilled, '', cfgOverride ?? diceConfig);
			}
			return String(size);
		},
		[diceConfig],
	);

	const isDicePresetActive = useCallback(
		(p: DicePreset): boolean => {
			const resolved = presetWithMode(p);
			const cfg = diceConfig;
			if (!cfg || cfg.style !== 'custom') return false;
			return (
				cfg.backgroundType === resolved.backgroundType &&
				expandHex6(cfg.backgroundColor1) === expandHex6(resolved.backgroundColor1) &&
				(resolved.backgroundType !== 'gradient' ||
					expandHex6(cfg.backgroundColor2) === expandHex6(resolved.backgroundColor2)) &&
				expandHex6(cfg.numeralColor) === expandHex6(resolved.numeralColor) &&
				expandHex6(cfg.borderColor) === expandHex6(resolved.borderColor) &&
				expandHex6(cfg.unfilledBorder) === expandHex6(resolved.unfilledBorder) &&
				expandHex6(cfg.unfilledNumeral) === expandHex6(resolved.unfilledNumeral)
			);
		},
		[diceConfig, presetWithMode],
	);

	return {
		DICE_PREVIEW_SIZES,
		externalFontUrlDraft,
		setExternalFontUrlDraft,
		externalFontNameDraft,
		setExternalFontNameDraft,
		fontUrlError,
		fontUrlFieldError,
		dicePresets: DICE_PRESETS,
		sheetThemePresets: SHEET_THEME_PRESETS,
		styleKits: SHEET_STYLE_KITS,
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
		setDiceConfig,
		setPrimaryColor,
		resetPrimary,
		setAccentColor,
		resetAccent,
		setSecondaryColor,
		resetSecondary,
		isPaletteActive,
		applySheetPalette,
		resetSheetPalette,
		setThemeFont,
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
	};
}

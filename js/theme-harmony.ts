import { expandHex6, isHexColor, isLightHex } from './color-palette.ts';
import { ensureView, getView, type Character, type DiceConfig } from './model.ts';

export interface SheetStyleKit {
	id: string;
	name: string;
	primary: string;
	accent: string;
	secondary: string;
	fonts: {
		heading: string;
		primary: string;
		secondary: string;
	};
	diceConfig: DiceConfig;
}

export interface FontPairingPreset {
	id: string;
	label: string;
	heading: string;
	primary: string;
	secondary: string;
}

export const FONT_PAIRINGS: readonly FontPairingPreset[] = [
	{
		id: 'modern-sans',
		label: 'Modern Sans',
		heading: 'Josefin Sans',
		primary: 'Open Sans',
		secondary: 'Alegreya Sans SC',
	},
	{
		id: 'editorial-serif',
		label: 'Editorial Serif',
		heading: 'EB Garamond',
		primary: 'Open Sans',
		secondary: 'Alegreya Sans SC',
	},
	{
		id: 'geometric-clean',
		label: 'Geometric Clean',
		heading: 'Josefin Sans',
		primary: 'Open Sans',
		secondary: 'Josefin Sans',
	},
	{
		id: 'classic-storybook',
		label: 'Classic Storybook',
		heading: 'EB Garamond',
		primary: 'EB Garamond',
		secondary: 'Alegreya Sans SC',
	},
];

function hexToRgb(hex: string): [number, number, number] {
	const full = expandHex6(hex, '#e11d48').slice(1);
	return [
		parseInt(full.slice(0, 2), 16) / 255,
		parseInt(full.slice(2, 4), 16) / 255,
		parseInt(full.slice(4, 6), 16) / 255,
	];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;
	if (max === min) return [0, 0, l];
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
	else if (max === g) h = (b - r) / d + 2;
	else h = (r - g) / d + 4;
	h /= 6;
	return [h * 360, s, l];
}

function hslToHex(hDeg: number, s: number, l: number): string {
	const h = (((hDeg % 360) + 360) % 360) / 360;
	const clampS = Math.max(0, Math.min(1, s));
	const clampL = Math.max(0, Math.min(1, l));
	if (clampS === 0) {
		const v = Math.round(clampL * 255)
			.toString(16)
			.padStart(2, '0');
		return `#${v}${v}${v}`;
	}
	const q = clampL < 0.5 ? clampL * (1 + clampS) : clampL + clampS - clampL * clampS;
	const p = 2 * clampL - q;
	const hue2rgb = (t: number) => {
		let nt = t;
		if (nt < 0) nt += 1;
		if (nt > 1) nt -= 1;
		if (nt < 1 / 6) return p + (q - p) * 6 * nt;
		if (nt < 1 / 2) return q;
		if (nt < 2 / 3) return p + (q - p) * (2 / 3 - nt) * 6;
		return p;
	};
	const toHex = (v: number) =>
		Math.round(Math.max(0, Math.min(1, v)) * 255)
			.toString(16)
			.padStart(2, '0');
	return `#${toHex(hue2rgb(h + 1 / 3))}${toHex(hue2rgb(h))}${toHex(hue2rgb(h - 1 / 3))}`;
}

export interface DerivedThemeHarmony {
	primary: string;
	secondary: string;
	accent: string;
	diceConfig: DiceConfig;
}

/**
 * Computes WCAG-safe secondary tint, harmonious accent color, and contrasting dice style
 * directly from a chosen primary hex color.
 */
export function deriveHarmonyFromPrimary(primaryHex: string): DerivedThemeHarmony {
	const primary = expandHex6(primaryHex, '#e11d48');
	const [r, g, b] = hexToRgb(primary);
	const [h, s, l] = rgbToHsl(r, g, b);
	const isNeutral = s < 0.1;

	const secondary = isNeutral ? '#f1f5f9' : hslToHex(h, Math.min(0.75, Math.max(0.35, s * 0.85)), 0.93);
	const accent = isNeutral ? '#0284c7' : hslToHex(h + 38, Math.min(0.85, Math.max(0.55, s)), 0.4);

	const lightPrimary = isLightHex(primary);
	const darkCompanion = isNeutral
		? hslToHex(215, 0.28, Math.max(0.16, l - 0.18))
		: hslToHex(h, Math.min(0.9, s), Math.max(0.14, l - 0.18));
	const borderColor = lightPrimary ? accent : hslToHex(h, Math.min(0.9, s), Math.max(0.22, Math.min(0.54, l + 0.08)));
	const unfilledColor = lightPrimary ? '#475569' : primary;

	const diceConfig: DiceConfig = {
		style: 'custom',
		backgroundType: 'solid',
		backgroundColor1: primary,
		backgroundColor2: darkCompanion,
		gradientAngle: 135,
		numeralColor: lightPrimary ? '#0f172a' : '#ffffff',
		borderColor,
		borderWidth: 1.5,
		unfilledBackground: 'none',
		unfilledNumeral: unfilledColor,
		unfilledBorder: unfilledColor,
	};

	return { primary, secondary, accent, diceConfig };
}

function makeKitDice(primary: string, borderColor: string, darkCompanion: string): DiceConfig {
	return {
		style: 'custom',
		backgroundType: 'solid',
		backgroundColor1: primary,
		backgroundColor2: darkCompanion,
		gradientAngle: 135,
		numeralColor: '#ffffff',
		borderColor,
		borderWidth: 1.5,
		unfilledBackground: 'none',
		unfilledNumeral: borderColor,
		unfilledBorder: borderColor,
	};
}

export const SHEET_STYLE_KITS: readonly SheetStyleKit[] = [
	{
		id: 'editorial',
		name: 'Crimson Print',
		primary: '#be123c',
		accent: '#0284c7',
		secondary: '#ffe4e6',
		fonts: { heading: 'EB Garamond', primary: 'Open Sans', secondary: 'Alegreya Sans SC' },
		diceConfig: makeKitDice('#be123c', '#e11d48', '#881337'),
	},
	{
		id: 'arcane',
		name: 'Violet Dusk',
		primary: '#6d28d9',
		accent: '#0d9488',
		secondary: '#ede9fe',
		fonts: { heading: 'Josefin Sans', primary: 'Open Sans', secondary: 'Alegreya Sans SC' },
		diceConfig: makeKitDice('#7c3aed', '#8b5cf6', '#4c1d95'),
	},
	{
		id: 'noir',
		name: 'Ink & Slate',
		primary: '#0f172a',
		accent: '#be123c',
		secondary: '#e2e8f0',
		fonts: { heading: 'Josefin Sans', primary: 'Open Sans', secondary: 'Alegreya Sans SC' },
		diceConfig: makeKitDice('#0f172a', '#94a3b8', '#334155'),
	},
	{
		id: 'botanical',
		name: 'Botanical',
		primary: '#047857',
		accent: '#b45309',
		secondary: '#dcfce7',
		fonts: { heading: 'EB Garamond', primary: 'Open Sans', secondary: 'Alegreya Sans SC' },
		diceConfig: makeKitDice('#059669', '#10b981', '#064e3b'),
	},
	{
		id: 'cobalt',
		name: 'Cobalt',
		primary: '#1d4ed8',
		accent: '#0f766e',
		secondary: '#dbeafe',
		fonts: { heading: 'Josefin Sans', primary: 'Open Sans', secondary: 'Josefin Sans' },
		diceConfig: makeKitDice('#2563eb', '#3b82f6', '#1e3a8a'),
	},
	{
		id: 'amber',
		name: 'Sunlit Amber',
		primary: '#b45309',
		accent: '#1d4ed8',
		secondary: '#fef3c7',
		fonts: { heading: 'EB Garamond', primary: 'Open Sans', secondary: 'Alegreya Sans SC' },
		diceConfig: makeKitDice('#d97706', '#f59e0b', '#92400e'),
	},
];

export function isDiceConfigMatching(a: DiceConfig | undefined | null, b: DiceConfig): boolean {
	if (!a || a.style !== b.style) return false;
	return (
		(a.backgroundType || 'solid') === (b.backgroundType || 'solid') &&
		expandHex6(a.backgroundColor1, '#ffffff') === expandHex6(b.backgroundColor1, '#ffffff') &&
		expandHex6(a.backgroundColor2, '#f1f5f9') === expandHex6(b.backgroundColor2, '#f1f5f9') &&
		expandHex6(a.numeralColor, '#000000') === expandHex6(b.numeralColor, '#000000') &&
		expandHex6(a.borderColor, '#000000') === expandHex6(b.borderColor, '#000000') &&
		expandHex6(a.unfilledBorder, '#000000') === expandHex6(b.unfilledBorder, '#000000') &&
		expandHex6(a.unfilledNumeral, '#000000') === expandHex6(b.unfilledNumeral, '#000000')
	);
}

/**
 * Updates `primaryColor` and auto-derives `secondaryColor`, `accentColor`, and `diceConfig`
 * while preserving any slot that the user manually overrode from the previous primary's harmony.
 */
export function applyPrimaryWithAutoMatch(character: Character, nextPrimaryHex: string): Character {
	const nextChar = structuredClone(character);
	const v = ensureView(nextChar);
	const prevPrimary = isHexColor(v.primaryColor) ? expandHex6(v.primaryColor) : null;
	const prevHarmony = prevPrimary ? deriveHarmonyFromPrimary(prevPrimary) : null;
	const nextHarmony = deriveHarmonyFromPrimary(nextPrimaryHex);

	v.primaryColor = nextHarmony.primary;

	const rawSecondary = isHexColor(v.secondaryColor) ? expandHex6(v.secondaryColor) : '';
	if (!rawSecondary || (prevHarmony && rawSecondary === prevHarmony.secondary)) {
		v.secondaryColor = nextHarmony.secondary;
	}

	const rawAccent = isHexColor(v.accentColor) ? expandHex6(v.accentColor) : '';
	if (!rawAccent || (prevHarmony && rawAccent === prevHarmony.accent)) {
		v.accentColor = nextHarmony.accent;
	}

	const rawDice = v.diceConfig;
	if (
		!rawDice ||
		rawDice.style === 'default' ||
		(prevHarmony && isDiceConfigMatching(rawDice, prevHarmony.diceConfig))
	) {
		v.diceConfig = { ...nextHarmony.diceConfig };
	}

	return nextChar;
}

export function hasHarmonyOverrides(character: Character | null | undefined): boolean {
	const v = getView(character);
	if (!v || !isHexColor(v.primaryColor)) return false;
	const harmony = deriveHarmonyFromPrimary(v.primaryColor);
	if (isHexColor(v.secondaryColor) && expandHex6(v.secondaryColor) !== harmony.secondary) return true;
	if (isHexColor(v.accentColor) && expandHex6(v.accentColor) !== harmony.accent) return true;
	if (v.diceConfig && v.diceConfig.style === 'custom' && !isDiceConfigMatching(v.diceConfig, harmony.diceConfig)) {
		return true;
	}
	return false;
}

export function rematchHarmonyFromPrimary(character: Character): Character {
	const nextChar = structuredClone(character);
	const v = ensureView(nextChar);
	const primary = isHexColor(v.primaryColor) ? v.primaryColor : '#e11d48';
	const harmony = deriveHarmonyFromPrimary(primary);
	v.primaryColor = harmony.primary;
	v.secondaryColor = harmony.secondary;
	v.accentColor = harmony.accent;
	v.diceConfig = { ...harmony.diceConfig };
	return nextChar;
}

export function applyStyleKit(character: Character, kit: SheetStyleKit): Character {
	const nextChar = structuredClone(character);
	const v = ensureView(nextChar);
	v.primaryColor = kit.primary;
	v.accentColor = kit.accent;
	v.secondaryColor = kit.secondary;
	if (!v.theme || typeof v.theme !== 'object') v.theme = {};
	v.theme.fonts = { ...kit.fonts };
	v.diceConfig = { ...kit.diceConfig };
	return nextChar;
}

export function isStyleKitActive(character: Character | null | undefined, kit: SheetStyleKit): boolean {
	const v = getView(character);
	if (!v) return false;
	if (
		!isHexColor(v.primaryColor) ||
		expandHex6(v.primaryColor) !== expandHex6(kit.primary) ||
		!isHexColor(v.accentColor) ||
		expandHex6(v.accentColor) !== expandHex6(kit.accent) ||
		!isHexColor(v.secondaryColor) ||
		expandHex6(v.secondaryColor) !== expandHex6(kit.secondary)
	) {
		return false;
	}
	const fonts = v.theme?.fonts;
	if (!fonts) return false;
	return (
		fonts.heading === kit.fonts.heading &&
		fonts.primary === kit.fonts.primary &&
		fonts.secondary === kit.fonts.secondary
	);
}

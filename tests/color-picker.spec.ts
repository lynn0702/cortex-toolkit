import { createElement, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import axe from 'axe-core';
import ColorPicker from '../src/components/ColorPicker.tsx';
import NameEditor from '../src/components/NameEditor.tsx';
import TraitSetBlock from '../src/components/TraitSetBlock.tsx';
import TraitSetFrame from '../src/components/TraitSetFrame.tsx';
import TraitSetEditor from '../src/components/TraitSetEditor.tsx';
import TraitEditor from '../src/components/TraitEditor.tsx';
import {
	CURIO_PALETTE,
	DICE_PRESETS,
	SHEET_THEME_PRESETS,
	getCharacterColorTokens,
	resolveFrameColorPresentation,
} from '../js/color-palette.ts';
import { normalizeRingSize, resolveFrame } from '../js/frame-geometry.ts';
import { DREAMER_ARCHITECT_SHOWCASE, VANGUARD_FRAME_SHOWCASE } from '../js/showcase-templates.ts';
import { inferFontFamilyFromUrl, parseExternalFontUrl, sanitizeFontFamilyName } from '../js/font-url.ts';
import type { Character, FrameConfig } from '../js/model.ts';

function cloneSampleCharacter(): Character {
	return structuredClone(VANGUARD_FRAME_SHOWCASE.character) as Character;
}

async function runAxeAudit(container: HTMLElement) {
	const needsAttach = !container.isConnected;
	if (needsAttach) {
		document.body.appendChild(container);
	}
	try {
		const results = await axe.run(container, {
			rules: {
				'color-contrast': { enabled: false },
				region: { enabled: false },
				'nested-interactive': { enabled: true },
				'button-name': { enabled: true },
				'aria-roles': { enabled: true },
				'aria-valid-attr': { enabled: true },
				'aria-valid-attr-value': { enabled: true },
				'aria-required-attr': { enabled: true },
				label: { enabled: true },
			},
		});
		if (results.violations.length > 0) {
			const summary = results.violations
				.map((v) => `[${v.id}] (${v.impact}): ${v.help}\n  Nodes: ${v.nodes.map((n) => n.html).join('\n         ')}`)
				.join('\n\n');
			expect.fail(`Axe Accessibility Violations Found:\n\n${summary}`);
		}
	} finally {
		if (needsAttach && container.parentNode === document.body) {
			document.body.removeChild(container);
		}
	}
}

describe('Color Choice Glow-Up & Frame Custom Colors', () => {
	it('resolves token frame colors, custom hex frame colors, and unknown fallback tokens', () => {
		expect(resolveFrameColorPresentation('primary')).toEqual({ className: 'frame-color-primary' });
		expect(resolveFrameColorPresentation('secondary')).toEqual({ className: 'frame-color-secondary' });
		expect(resolveFrameColorPresentation('#f59e0b')).toEqual({
			className: 'frame-color-custom',
			customColor: '#f59e0b',
		});
		expect(resolveFrameColorPresentation('#abc')).toEqual({
			className: 'frame-color-custom',
			customColor: '#abc',
		});
		expect(resolveFrameColorPresentation('unknown-neon')).toEqual({
			className: 'frame-color-primary',
			unknownToken: 'unknown-neon',
		});
	});

	it('applies .frame-color-custom and --frame-color on TraitSetFrame and TraitSetBlock portrait ring', () => {
		const character = cloneSampleCharacter();
		character.traitSets.push({
			id: 'ring-test',
			name: 'The Architect',
			traits: [],
			view: {
				style: { body: 'portrait-ring', header: 'default' },
				frame: { shape: 'ring', color: '#f59e0b' },
			},
		});
		const idx = character.traitSets.length - 1;

		const frameRender = render(createElement(TraitSetFrame, { traitSet: character.traitSets[idx] }));
		const frameEl = frameRender.container.firstElementChild as SVGSVGElement;
		expect(frameEl.classList.contains('frame-color-custom')).toBe(true);
		expect(frameEl.style.getPropertyValue('--frame-color')).toBe('#f59e0b');
		frameRender.unmount();

		const blockRender = render(
			createElement(TraitSetBlock, { character, traitSetID: idx, submode: 'edit', editing: [] }),
		);
		const blockEl = blockRender.container.firstElementChild as HTMLElement;
		expect(blockEl.classList.contains('frame-color-custom')).toBe(true);
		expect(blockEl.style.getPropertyValue('--frame-color')).toBe('#f59e0b');
		blockRender.unmount();
	});

	it('supports token selection, palette swatches, hex input, clear action, and passes axe-core', async () => {
		const character = cloneSampleCharacter();
		character.view = { primaryColor: '#be123c', accentColor: '#0284c7', secondaryColor: '#ffe4e6' };
		const tokens = getCharacterColorTokens(character, 'frame');

		const onChange = vi.fn();
		const onClear = vi.fn();

		const { container, unmount } = render(
			createElement(ColorPicker, {
				value: 'primary',
				inputId: 'test-frame-color',
				label: 'Frame Color',
				tokens,
				allowClear: true,
				onChange,
				onClear,
			}),
		);

		fireEvent.click(container.querySelectorAll('.color-token-chip')[2]);
		expect(onChange.mock.calls[0]).toEqual(['secondary']);

		fireEvent.click(container.querySelectorAll('.color-swatch-chip')[3]);
		expect(onChange.mock.calls[1]).toEqual([CURIO_PALETTE[3].hex]);

		const hexInput = container.querySelector('#test-frame-color-hex') as HTMLInputElement;
		fireEvent.focus(hexInput);
		fireEvent.change(hexInput, { target: { value: '#7c3aed' } });
		fireEvent.blur(hexInput);
		expect(onChange.mock.calls[onChange.mock.calls.length - 1]).toEqual(['#7c3aed']);

		fireEvent.click(container.querySelector('.color-clear-btn') as HTMLButtonElement);
		expect(onClear).toHaveBeenCalledTimes(1);

		await runAxeAudit(container.firstElementChild as HTMLElement);
		unmount();
	});

	it('uses human-authored preset names and exposes all 3 sheet theme colors & unfilled dice colors in NameEditor', async () => {
		const bannedAiPhrases =
			/cyberpunk|noir|solar flare|arcane|forge|curio sky|crimson ruby|indigo purple|amber gold|rose coral|teal cyan|slate dark/i;
		expect(CURIO_PALETTE).toHaveLength(11);
		expect(CURIO_PALETTE[0]).toEqual({ name: 'White', hex: '#ffffff' });
		expect(CURIO_PALETTE.some((s) => s.name === 'Rose')).toBe(false);
		for (const p of DICE_PRESETS) {
			expect(p.name).not.toMatch(bannedAiPhrases);
			expect(p.backgroundType).toBe('solid');
		}
		for (const p of SHEET_THEME_PRESETS) {
			expect(p.name).not.toMatch(bannedAiPhrases);
		}

		let latestCharacter = cloneSampleCharacter();
		function NameEditorHarness() {
			const [ch, setCh] = useState<Character>(latestCharacter);
			return createElement(NameEditor, {
				character: ch,
				open: true,
				tab: 'theme',
				onUpdateCharacter: (next: Character) => {
					latestCharacter = next;
					setCh(next);
				},
			});
		}

		const { container, unmount } = render(createElement(NameEditorHarness));

		expect(container.textContent).not.toMatch(bannedAiPhrases);
		expect(container.textContent).not.toContain('Match Sheet');
		expect(container.querySelector('.editor-dice-preview-card')).toBeNull();
		expect(container.textContent).not.toContain('Live Dice Appearance Preview');
		expect(container.querySelector('.font-picker-preview')).toBeNull();
		expect(container.querySelector('#char-primary-color-picker')).not.toBeNull();
		expect(container.querySelector('#char-accent-color-picker')).not.toBeNull();
		expect(container.querySelector('#char-secondary-color-picker')).not.toBeNull();
		expect(container.querySelector('#char-field-dice-unfilled-border-picker')).not.toBeNull();
		expect(container.querySelector('#char-field-dice-unfilled-numeral-picker')).not.toBeNull();

		const modeBtns = Array.from(container.querySelectorAll('.editor-dice-mode-btn'));
		expect(modeBtns).toHaveLength(2);
		expect(modeBtns[0].textContent).toBe('Solid');
		expect(modeBtns[0].getAttribute('aria-pressed')).toBe('true');
		expect(modeBtns[1].textContent).toBe('Gradient');
		expect(modeBtns[1].getAttribute('aria-pressed')).toBe('false');

		const presetBtns = Array.from(container.querySelectorAll('.editor-dice-preset-btn'));
		expect(presetBtns).toHaveLength(DICE_PRESETS.length);
		presetBtns.forEach((btn, i) => {
			expect(btn.getAttribute('title')).toBe(DICE_PRESETS[i].name);
			expect(btn.getAttribute('aria-label')).toBe(DICE_PRESETS[i].name);
			expect(btn.textContent).not.toContain(DICE_PRESETS[i].name);
			expect(btn.textContent).toBe('');
			expect(btn.querySelectorAll('svg.diecon .diecon-numeral')).toHaveLength(5);
			expect(btn.innerHTML).not.toContain('linearGradient');
			const dice = Array.from(btn.querySelectorAll('.editor-dice-preset-die'));
			expect(dice).toHaveLength(5);
			expect(dice[0].querySelector('.diecon-d4.diecon-unfilled')).not.toBeNull();
			expect(dice[1].querySelector('.diecon-d6.diecon-filled')).not.toBeNull();
			expect(dice[2].querySelector('.diecon-d8.diecon-filled')).not.toBeNull();
			expect(dice[3].querySelector('.diecon-d10.diecon-filled')).not.toBeNull();
			expect(dice[4].querySelector('.diecon-d12.diecon-unfilled')).not.toBeNull();
		});

		fireEvent.click(container.querySelectorAll('.sheet-palette-btn')[1]);
		expect(latestCharacter.view?.primaryColor).toBe(SHEET_THEME_PRESETS[1].primary);
		expect(latestCharacter.view?.accentColor).toBe(SHEET_THEME_PRESETS[1].accent);
		expect(latestCharacter.view?.secondaryColor).toBe(SHEET_THEME_PRESETS[1].secondary);

		fireEvent.click(presetBtns[2]);
		expect(latestCharacter.view?.diceConfig?.backgroundType).toBe('solid');
		expect(latestCharacter.view?.diceConfig?.backgroundColor1).toBe(DICE_PRESETS[2].backgroundColor1);
		expect(container.querySelectorAll('.editor-dice-preset-btn')[2].getAttribute('aria-pressed')).toBe('true');

		fireEvent.click(container.querySelectorAll('.editor-dice-mode-btn')[1]);
		expect(container.querySelectorAll('.editor-dice-mode-btn')[1].getAttribute('aria-pressed')).toBe('true');
		expect(latestCharacter.view?.diceConfig?.backgroundType).toBe('gradient');
		expect(container.querySelectorAll('.editor-dice-preset-btn')[2].getAttribute('aria-pressed')).toBe('true');
		Array.from(container.querySelectorAll('.editor-dice-preset-btn')).forEach((btn) => {
			expect(btn.innerHTML).toContain('linearGradient');
		});

		const unfilledHex = container.querySelector('#char-field-dice-unfilled-border-hex') as HTMLInputElement;
		fireEvent.focus(unfilledHex);
		fireEvent.change(unfilledHex, { target: { value: '#be123c' } });
		fireEvent.blur(unfilledHex);
		expect(latestCharacter.view?.diceConfig?.unfilledBorder).toBe('#be123c');

		await runAxeAudit(container.firstElementChild as HTMLElement);
		unmount();
	});

	it('renders fixed-token swatch chips without custom hex inputs for trait badges', () => {
		const initialChar = cloneSampleCharacter();
		initialChar.traitSets[0].traits = [
			{
				name: 'Heroic',
				rating: { type: 'Die', value: [8] },
				traits: [{ name: 'Hinder', noun: 'SFX', description: 'Gain a PP.', ppDelta: 1 }],
				view: { badge: { shape: 'pill', color: 'black', text: 'SFX' } },
			},
		];
		let latestCharacter = initialChar;
		function TraitEditorHarness() {
			const [ch, setCh] = useState<Character>(initialChar);
			return createElement(TraitEditor, {
				character: ch,
				traitSetID: 0,
				traitID: 0,
				open: true,
				onUpdateCharacter: (next: Character) => {
					latestCharacter = next;
					setCh(next);
				},
			});
		}

		const { container, unmount } = render(createElement(TraitEditorHarness));

		const primaryBadgeChip = Array.from(container.querySelectorAll('.color-token-chip')).find((btn) =>
			(btn.textContent || '').includes('Primary'),
		);
		expect(primaryBadgeChip).toBeDefined();
		fireEvent.click(primaryBadgeChip!);
		expect(latestCharacter.traitSets[0].traits[0].view?.badge?.color).toBe('primary');
		expect(container.querySelector('#trait-0-0-badge-color-picker')).toBeNull();

		unmount();
	});

	it('provides unified FontPicker comboboxes that preserve backspacing, filter options, apply custom Google fonts, and pass axe-core', async () => {
		let latestCharacter = cloneSampleCharacter();
		function NameEditorHarness() {
			const [ch, setCh] = useState<Character>(latestCharacter);
			return createElement(NameEditor, {
				character: ch,
				open: true,
				tab: 'theme',
				onUpdateCharacter: (next: Character) => {
					latestCharacter = next;
					setCh(next);
				},
			});
		}

		const { container, unmount } = render(createElement(NameEditorHarness));

		expect(container.querySelector('.editor-dice-preview-card')).toBeNull();
		expect(container.querySelector('.font-picker-preview')).toBeNull();

		const headingInput = container.querySelector('#char-field-heading-font') as HTMLInputElement;
		const bodyInput = container.querySelector('#char-field-body-font') as HTMLInputElement;
		const secondaryInput = container.querySelector('#char-field-secondary-font') as HTMLInputElement;
		expect(headingInput.getAttribute('role')).toBe('combobox');
		expect(bodyInput.getAttribute('role')).toBe('combobox');
		expect(secondaryInput.getAttribute('role')).toBe('combobox');

		// Focus opens unfiltered catalog showing all fonts even while "Open Sans" is in the input
		fireEvent.focus(bodyInput);
		expect(bodyInput.getAttribute('aria-expanded')).toBe('true');
		const bodyListbox = container.querySelector('#char-field-body-font-listbox') as HTMLElement;
		expect(bodyListbox.getAttribute('hidden')).toBeNull();
		const initialOptionCount = bodyListbox.querySelectorAll('[role="option"]').length;
		expect(initialOptionCount).toBeGreaterThan(20);

		// Audit accessibility while dropdown listbox is expanded
		await runAxeAudit(container.firstElementChild as HTMLElement);

		// Backspacing must NOT snap back to "Open Sans"
		fireEvent.change(bodyInput, { target: { value: 'Open San' } });
		expect(bodyInput.value).toBe('Open San');
		fireEvent.change(bodyInput, { target: { value: 'Open' } });
		expect(bodyInput.value).toBe('Open');
		fireEvent.change(bodyInput, { target: { value: '' } });
		expect(bodyInput.value).toBe('');
		expect(bodyListbox.querySelectorAll('[role="option"]').length).toBe(initialOptionCount);

		// Filtering narrows options and mousedown selects the font
		fireEvent.change(bodyInput, { target: { value: 'Cin' } });
		const cinOptions = Array.from(bodyListbox.querySelectorAll('[role="option"]'));
		expect(cinOptions.some((o) => (o.textContent || '').includes('Cinzel'))).toBe(true);
		const cinzelOpt = cinOptions.find((o) => (o.textContent || '').includes('Cinzel'));
		fireEvent.mouseDown(cinzelOpt!);
		expect(latestCharacter.view?.theme?.fonts?.primary).toBe('Cinzel');
		expect(bodyInput.value).toBe('Cinzel');
		expect(bodyInput.getAttribute('aria-expanded')).toBe('false');

		// Typing an arbitrary Google Font and pressing Enter applies it
		fireEvent.focus(bodyInput);
		fireEvent.change(bodyInput, { target: { value: 'MedievalSharp' } });
		fireEvent.keyDown(bodyInput, { key: 'Enter' });
		expect(latestCharacter.view?.theme?.fonts?.primary).toBe('MedievalSharp');
		expect(bodyInput.value).toBe('MedievalSharp');

		// Reset button restores the default font and clears theme.fonts.primary
		const resetBtn = container.querySelector('button[aria-label="Reset Body Font to Open Sans"]') as HTMLButtonElement;
		expect(resetBtn).not.toBeNull();
		fireEvent.click(resetBtn);
		expect(latestCharacter.view?.theme?.fonts?.primary).toBeUndefined();
		expect(bodyInput.value).toBe('Open Sans');

		await runAxeAudit(container.firstElementChild as HTMLElement);
		unmount();
	});

	it('parses HTTPS external font URLs, infers non-Google families, and rejects unsafe schemes', () => {
		expect(parseExternalFontUrl('https://cdn.example.com/fonts/Beleren-Bold.woff2')).toMatchObject({
			kind: 'file',
			format: 'woff2',
			shortFormat: 'woff2',
			host: 'cdn.example.com',
		});
		expect(parseExternalFontUrl('https://cdn.example.com/font.woff')?.format).toBe('woff');
		expect(parseExternalFontUrl('https://cdn.example.com/font.ttf')?.format).toBe('truetype');
		expect(parseExternalFontUrl('https://cdn.example.com/font.otf')?.format).toBe('opentype');
		expect(inferFontFamilyFromUrl('https://cdn.example.com/fonts/Beleren-Bold.woff2')).toBe('Beleren Bold');

		expect(parseExternalFontUrl('https://api.fontshare.com/v2/css?f[]=clash-display@400,700&display=swap')?.kind).toBe(
			'stylesheet',
		);
		expect(inferFontFamilyFromUrl('https://api.fontshare.com/v2/css?f[]=clash-display@400,700&display=swap')).toBe(
			'Clash Display',
		);
		expect(inferFontFamilyFromUrl('https://fonts.bunny.net/css?family=cinzel-decorative:400')).toBe(
			'Cinzel Decorative',
		);
		expect(inferFontFamilyFromUrl('https://fonts.cdnfonts.com/css/futura-pt')).toBe('Futura Pt');
		expect(inferFontFamilyFromUrl('https://use.typekit.net/abc1234.css')).toBe('');

		expect(parseExternalFontUrl('http://insecure.example.com/font.woff2')).toBeNull();
		expect(parseExternalFontUrl('data:font/woff2;base64,AAAA')).toBeNull();
		expect(parseExternalFontUrl('javascript:alert(1)')).toBeNull();
		expect(sanitizeFontFamilyName(`My "Evil"; {Font}\n`)).toBe('My Evil Font');
	});

	it('replaces font upload with HTTPS External Fonts URL retrieval, picker integration, removal, and axe-core compliance', async () => {
		document.head
			.querySelectorAll('style[id^="cfont-"], link[id^="cfont-"], link[id^="gfont-"]')
			.forEach((el) => el.remove());

		let latestCharacter = cloneSampleCharacter();
		function NameEditorHarness() {
			const [ch, setCh] = useState<Character>(latestCharacter);
			return createElement(NameEditor, {
				character: ch,
				open: true,
				tab: 'theme',
				onUpdateCharacter: (next: Character) => {
					latestCharacter = next;
					setCh(next);
				},
			});
		}

		const { container, unmount } = render(createElement(NameEditorHarness));

		expect(container.querySelector('#char-field-font-upload')).toBeNull();
		expect(container.textContent).not.toContain('Choose Font File');
		expect(container.textContent).not.toContain('Upload Custom Font');

		const urlInput = container.querySelector('#char-field-font-url') as HTMLInputElement;
		const nameInput = container.querySelector('#char-field-font-url-name') as HTMLInputElement;
		const addBtn = container.querySelector('.external-font-add-btn') as HTMLButtonElement;

		// Unsafe scheme rejected with accessible alert
		fireEvent.change(urlInput, { target: { value: 'http://insecure.example.com/font.woff2' } });
		fireEvent.click(addBtn);
		expect(container.querySelector('[role="alert"]')?.textContent).toContain('https://');
		expect(urlInput.getAttribute('aria-invalid')).toBe('true');

		await runAxeAudit(container.firstElementChild as HTMLElement);

		// Valid direct webfont file URL auto-infers family name and injects @font-face style
		fireEvent.change(urlInput, { target: { value: 'https://cdn.example.com/fonts/Beleren-Bold.woff2' } });
		expect(container.querySelector('[role="alert"]')).toBeNull();
		expect(nameInput.value).toBe('Beleren Bold');
		fireEvent.click(addBtn);

		expect(latestCharacter.view?.customFonts).toEqual([
			{ name: 'Beleren Bold', url: 'https://cdn.example.com/fonts/Beleren-Bold.woff2' },
		]);
		const styleEl = document.head.querySelector('#cfont-beleren-bold');
		expect(styleEl?.tagName).toBe('STYLE');
		expect(styleEl?.textContent).toContain("format('woff2')");
		expect(container.querySelectorAll('.external-font-item')).toHaveLength(1);

		// Valid non-Google CSS stylesheet URL injects <link rel="stylesheet">
		fireEvent.change(urlInput, {
			target: { value: 'https://api.fontshare.com/v2/css?f[]=clash-display@400,700&display=swap' },
		});
		expect(nameInput.value).toBe('Clash Display');
		fireEvent.click(addBtn);

		const linkEl = document.head.querySelector('#cfont-clash-display') as HTMLLinkElement | null;
		expect(linkEl?.tagName).toBe('LINK');
		expect(linkEl?.rel).toBe('stylesheet');
		expect(linkEl?.href).toContain('api.fontshare.com');

		// Selecting Clash Display in Heading Font sets theme.fonts.heading WITHOUT requesting Google Fonts
		const headingInput = container.querySelector('#char-field-heading-font') as HTMLInputElement;
		fireEvent.focus(headingInput);
		const headingListbox = container.querySelector('#char-field-heading-font-listbox') as HTMLElement;
		const clashOpt = Array.from(headingListbox.querySelectorAll('[role="option"]')).find((o) =>
			(o.textContent || '').includes('Clash Display'),
		);
		expect(clashOpt).toBeDefined();
		expect(clashOpt!.textContent).toContain('URL');
		fireEvent.mouseDown(clashOpt!);
		expect(latestCharacter.view?.theme?.fonts?.heading).toBe('Clash Display');
		expect(document.head.querySelector('#gfont-clash-display')).toBeNull();

		// Pasting an HTTPS URL directly into a FontPicker combobox and pressing Enter registers & applies it
		const bodyInput = container.querySelector('#char-field-body-font') as HTMLInputElement;
		fireEvent.focus(bodyInput);
		fireEvent.change(bodyInput, { target: { value: 'https://fonts.bunny.net/css?family=alegreya:400,700' } });
		fireEvent.keyDown(bodyInput, { key: 'Enter' });
		expect(latestCharacter.view?.theme?.fonts?.primary).toBe('Alegreya');
		expect(latestCharacter.view?.customFonts?.some((f) => f.name === 'Alegreya')).toBe(true);

		await runAxeAudit(container.firstElementChild as HTMLElement);

		// Removing Clash Display removes view.customFonts entry, head <link>, and resets Heading Font slot
		const removeClashBtn = container.querySelector(
			'button[aria-label="Remove external font Clash Display"]',
		) as HTMLButtonElement;
		fireEvent.click(removeClashBtn);
		expect(latestCharacter.view?.customFonts?.some((f) => f.name === 'Clash Display')).toBe(false);
		expect(document.head.querySelector('#cfont-clash-display')).toBeNull();
		expect(latestCharacter.view?.theme?.fonts?.heading).toBeUndefined();

		unmount();
		document.head
			.querySelectorAll('style[id^="cfont-"], link[id^="cfont-"], link[id^="gfont-"]')
			.forEach((el) => el.remove());
	});

	it('normalizes frame.size and emits --portrait-size on TraitSetBlock for The Architect vs The Dreamer', () => {
		expect(normalizeRingSize(50)).toBe(80);
		expect(normalizeRingSize(600)).toBe(520);
		expect(normalizeRingSize(289.6)).toBe(290);
		expect(normalizeRingSize('bad')).toBeUndefined();
		expect(normalizeRingSize(null)).toBeUndefined();

		const character = structuredClone(DREAMER_ARCHITECT_SHOWCASE.character) as Character;
		const architectIdx = character.traitSets.findIndex((s) => s.name === 'The Architect');
		const dreamerIdx = character.traitSets.findIndex((s) => s.name === 'The Dreamer');
		expect(resolveFrame(character.traitSets[architectIdx])?.size).toBe(190);
		expect(resolveFrame(character.traitSets[dreamerIdx])?.size).toBe(290);

		const architectBlock = render(
			createElement(TraitSetBlock, { character, traitSetID: architectIdx, submode: 'edit', editing: [] }),
		);
		expect((architectBlock.container.firstElementChild as HTMLElement).style.getPropertyValue('--portrait-size')).toBe(
			'11.875rem',
		);
		architectBlock.unmount();

		const dreamerBlock = render(
			createElement(TraitSetBlock, { character, traitSetID: dreamerIdx, submode: 'edit', editing: [] }),
		);
		expect((dreamerBlock.container.firstElementChild as HTMLElement).style.getPropertyValue('--portrait-size')).toBe(
			'18.125rem',
		);
		dreamerBlock.unmount();
	});

	it('exposes Portrait Size, Portrait Position, Bookmark without .editor-close, filled/unfilled die chips, and passes axe-core in TraitSetEditor', async () => {
		const initialChar = structuredClone(DREAMER_ARCHITECT_SHOWCASE.character) as Character;
		const dreamerIdx = initialChar.traitSets.findIndex((s) => s.name === 'The Dreamer');
		let latestCharacter = initialChar;

		function TraitSetEditorHarness() {
			const [ch, setCh] = useState<Character>(initialChar);
			return createElement(TraitSetEditor, {
				character: ch,
				traitSetID: dreamerIdx,
				open: true,
				onUpdateCharacter: (next: Character) => {
					latestCharacter = next;
					setCh(next);
				},
			});
		}

		const { container, unmount } = render(createElement(TraitSetEditorHarness));

		const bookmarkBtn = container.querySelector(
			'.editor-controls button[aria-label*="Bookmark"], .editor-controls button[aria-label*="Preset"]',
		) as HTMLElement | null;
		const closeBtn = container.querySelector('.editor-controls button.editor-close');
		expect(bookmarkBtn).not.toBeNull();
		expect(bookmarkBtn!.classList.contains('editor-close')).toBe(false);
		expect(closeBtn).toBeNull();

		// Range and Single Die chips expose aria-pressed, omit redundant d4-d12 text, and render filled/unfilled SVGs
		const rangeBtns = container.querySelectorAll('.editor-field .rating-scale-chips button[aria-pressed]');
		expect(rangeBtns.length).toBeGreaterThanOrEqual(6);
		const d4Include = container.querySelector('button[aria-label$=" d4"]') as HTMLButtonElement;
		expect(d4Include.getAttribute('aria-pressed')).toBe('true');
		expect(d4Include.textContent).not.toContain('d4');
		expect(d4Include.querySelector('.diecon-filled')).not.toBeNull();

		fireEvent.click(d4Include);
		expect(d4Include.getAttribute('aria-pressed')).toBe('false');
		expect(d4Include.querySelector('.diecon-unfilled')).not.toBeNull();

		// Portrait Size slider updates view.frame.size and Auto resets it
		const sizeInput = container.querySelector('input[type="range"][aria-label="Portrait Size"]') as HTMLInputElement;
		expect(sizeInput).not.toBeNull();
		fireEvent.change(sizeInput, { target: { value: '310' } });
		expect((latestCharacter.traitSets[dreamerIdx].view?.frame as FrameConfig | undefined)?.size).toBe(310);

		const autoResetBtn = container.querySelector('button[aria-label="Reset portrait size"]') as HTMLButtonElement;
		expect(autoResetBtn).not.toBeNull();
		fireEvent.click(autoResetBtn);
		expect((latestCharacter.traitSets[dreamerIdx].view?.frame as FrameConfig | undefined)?.size).toBeUndefined();

		// Portrait Position switches between Left, Center, Right with aria-pressed
		const ringPosField = Array.from(container.querySelectorAll('.editor-field')).find(
			(f) => f.querySelector('.editor-label')?.textContent?.trim() === 'Portrait Position',
		);
		expect(ringPosField).toBeDefined();
		const posButtons = Array.from(ringPosField!.querySelectorAll('.editor-group-btn'));
		const leftPosBtn = posButtons.find((b) => b.textContent?.trim() === 'Left') as HTMLButtonElement | undefined;
		const centerPosBtn = posButtons.find((b) => b.textContent?.trim() === 'Center') as HTMLButtonElement | undefined;
		const rightPosBtn = posButtons.find((b) => b.textContent?.trim() === 'Right') as HTMLButtonElement | undefined;
		expect(leftPosBtn).toBeDefined();
		expect(centerPosBtn).toBeDefined();
		expect(rightPosBtn?.getAttribute('aria-pressed')).toBe('true');
		fireEvent.click(centerPosBtn!);
		expect((latestCharacter.traitSets[dreamerIdx].view?.frame as FrameConfig | undefined)?.position).toBe('center');
		expect(centerPosBtn!.getAttribute('aria-pressed')).toBe('true');
		fireEvent.click(leftPosBtn!);
		expect((latestCharacter.traitSets[dreamerIdx].view?.frame as FrameConfig | undefined)?.position).toBeUndefined();
		expect(leftPosBtn!.getAttribute('aria-pressed')).toBe('true');

		await runAxeAudit(container.firstElementChild as HTMLElement);
		unmount();
	});

	it('renders multi-die pool tray, compact rows, and portrait ring controls on The Architect', async () => {
		const character = structuredClone(DREAMER_ARCHITECT_SHOWCASE.character) as Character;
		const architectIdx = character.traitSets.findIndex((s) => s.name === 'The Architect');
		const { container, unmount } = render(
			createElement(TraitSetEditor, { character, traitSetID: architectIdx, open: true, viewY: 0 }),
		);

		expect(container.querySelectorAll('.editor-die-steppers .die-stepper-item').length).toBeGreaterThanOrEqual(5);
		expect(container.querySelectorAll('.multidie-chip').length).toBe(3);
		expect(container.textContent).toContain('Pool (3)');

		const subtraitBtn = Array.from(container.querySelectorAll('button.editor-button')).find((b) =>
			(b.textContent || '').includes('Create subtrait'),
		);
		expect(subtraitBtn).toBeDefined();

		const optionChecks = container.querySelectorAll('.editor-checkbox-row input[type="checkbox"]');
		expect(optionChecks.length).toBeGreaterThanOrEqual(3);

		const printSlotsInput = container.querySelector('input[aria-label="Reserved slots for print"]');
		expect(printSlotsInput).not.toBeNull();
		const printSlotsRow = Array.from(container.querySelectorAll('.editor-row-between')).find(
			(r) => r.querySelector('label')?.textContent?.trim() === 'Print Slots',
		);
		expect(printSlotsRow).toBeDefined();

		const hitchesRow = Array.from(container.querySelectorAll('.editor-row-between')).find(
			(r) => r.querySelector('label')?.textContent?.trim() === 'Hitches on',
		);
		expect(hitchesRow).toBeDefined();
		expect(hitchesRow!.querySelector('input[aria-label="Hitches on"]')).not.toBeNull();

		await runAxeAudit(container.firstElementChild as HTMLElement);
		unmount();
	});
});

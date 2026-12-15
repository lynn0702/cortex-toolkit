import { createElement, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import NameEditor from '../src/components/NameEditor.tsx';
import TraitSetEditor from '../src/components/TraitSetEditor.tsx';
import TraitSetBlock from '../src/components/TraitSetBlock.tsx';
import CharacterSheet from '../src/components/CharacterSheet.tsx';
import InlineStyleBar from '../src/components/InlineStyleBar.tsx';
import AppFooter from '../src/components/AppFooter.tsx';
import {
	FONT_PAIRINGS,
	SHEET_STYLE_KITS,
	applyPrimaryWithAutoMatch,
	applyStyleKit,
	deriveHarmonyFromPrimary,
	hasHarmonyOverrides,
	isDiceConfigMatching,
	rematchHarmonyFromPrimary,
} from '../js/theme-harmony.ts';
import { isLightHex } from '../js/color-palette.ts';
import { isSelfHostedFont } from '../js/self-hosted-fonts.ts';
import {
	findPlaceOverlaps,
	getTraitSetWidthPresetId,
	nudgeTraitSetColumn,
	placeOf,
	setTraitSetWidthPreset,
	type ParsedPlace,
} from '../js/sheet-grid.ts';
import { mergePortableSettings, normalizePortableSettings, normalizeSheetZoom } from '../js/portable-settings.ts';
import { ToastProvider } from '../src/hooks/useToast.tsx';
import type { Character } from '../js/model.ts';
import { makeCharacter, makeTrait, makeTraitSet } from './fixtures.ts';

async function runAxeAudit(container: HTMLElement) {
	const needsAttach = !container.isConnected;
	if (needsAttach) document.body.appendChild(container);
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
			expect.fail(`Axe Violations:\n${summary}`);
		}
	} finally {
		if (needsAttach && container.parentNode === document.body) {
			document.body.removeChild(container);
		}
	}
}

describe('Fari-Inspired Sheet Editing & Theming UX Upgrades', () => {
	describe('#1 Style Kits & Live Auto-Match Accepting Overrides', () => {
		it('ensures all Style Kits and Font Pairings use offline self-hosted fonts only', () => {
			for (const kit of SHEET_STYLE_KITS) {
				expect(isSelfHostedFont(kit.fonts.heading)).toBe(true);
				expect(isSelfHostedFont(kit.fonts.primary)).toBe(true);
				expect(isSelfHostedFont(kit.fonts.secondary)).toBe(true);
				expect(isLightHex(kit.secondary)).toBe(true);
			}
			for (const pair of FONT_PAIRINGS) {
				expect(isSelfHostedFont(pair.heading)).toBe(true);
				expect(isSelfHostedFont(pair.primary)).toBe(true);
				expect(isSelfHostedFont(pair.secondary)).toBe(true);
			}
		});

		it('derives harmonious WCAG-safe secondary tint, accent, and dice from primary while respecting manual overrides', () => {
			let char = makeCharacter({ id: 'hero-1', name: 'Ayla', traitSets: [] });

			char = applyPrimaryWithAutoMatch(char, '#be123c');
			const firstHarmony = deriveHarmonyFromPrimary('#be123c');
			expect(char.view?.primaryColor).toBe('#be123c');
			expect(char.view?.secondaryColor).toBe(firstHarmony.secondary);
			expect(isLightHex(char.view?.secondaryColor || '')).toBe(true);
			expect(char.view?.accentColor).toBe(firstHarmony.accent);
			expect(isDiceConfigMatching(char.view?.diceConfig, firstHarmony.diceConfig)).toBe(true);
			expect(hasHarmonyOverrides(char)).toBe(false);

			// User manually overrides secondaryColor ONLY
			char.view!.secondaryColor = '#fef08a';
			expect(hasHarmonyOverrides(char)).toBe(true);

			// Changing primary updates non-overridden accent + dice, while preserving user's custom secondaryColor!
			char = applyPrimaryWithAutoMatch(char, '#1d4ed8');
			const nextHarmony = deriveHarmonyFromPrimary('#1d4ed8');
			expect(char.view?.primaryColor).toBe('#1d4ed8');
			expect(char.view?.secondaryColor).toBe('#fef08a');
			expect(char.view?.accentColor).toBe(nextHarmony.accent);
			expect(isDiceConfigMatching(char.view?.diceConfig, nextHarmony.diceConfig)).toBe(true);

			// Re-match brings overridden fields back into harmony with current primary
			char = rematchHarmonyFromPrimary(char);
			expect(char.view?.secondaryColor).toBe(nextHarmony.secondary);
			expect(hasHarmonyOverrides(char)).toBe(false);
		});

		it('applies Style Kits atomically and exposes Re-match button in NameEditor when overridden', async () => {
			let latestChar = makeCharacter({ id: 'hero-kit', name: 'Rook', traitSets: [] });

			function Harness() {
				const [ch, setCh] = useState<Character>(latestChar);
				return createElement(NameEditor, {
					character: ch,
					open: true,
					tab: 'theme',
					onUpdateCharacter: (next) => {
						latestChar = next;
						setCh(next);
					},
				});
			}

			const { container, unmount } = render(createElement(Harness));
			const kitButtons = Array.from(container.querySelectorAll('.style-kit-btn'));
			expect(kitButtons.length).toBe(SHEET_STYLE_KITS.length);

			fireEvent.click(kitButtons[1]);
			expect(latestChar.view?.primaryColor).toBe(SHEET_STYLE_KITS[1].primary);
			expect(latestChar.view?.theme?.fonts?.heading).toBe(SHEET_STYLE_KITS[1].fonts.heading);
			expect(kitButtons[1].getAttribute('aria-pressed')).toBe('true');

			// Overriding secondary reveals Re-match
			const secInput = container.querySelector('#char-secondary-color-hex') as HTMLInputElement;
			fireEvent.change(secInput, { target: { value: '#fde68a' } });
			fireEvent.blur(secInput);

			const rematchBtn = Array.from(container.querySelectorAll('button')).find(
				(b) => b.textContent?.trim() === 'Re-match',
			);
			expect(rematchBtn).toBeDefined();
			fireEvent.click(rematchBtn!);
			expect(latestChar.view?.secondaryColor).toBe(deriveHarmonyFromPrimary(SHEET_STYLE_KITS[1].primary).secondary);

			await runAxeAudit(container.firstElementChild as HTMLElement);
			unmount();
		});
	});

	describe('#2 Progressive Disclosure in NameEditor & TraitSetEditor', () => {
		it('starts secondary disclosures collapsed on uncustomized sheets and opens automatically when customized', async () => {
			const cleanChar = makeCharacter({
				id: 'clean',
				name: 'Plain Hero',
				traitSets: [makeTraitSet({ id: 'set-a', name: 'Distinctions', traits: [makeTrait({ name: 'Brave' })] })],
			});

			const { container: cleanNameContainer, unmount: unmountCleanName } = render(
				createElement(NameEditor, {
					character: cleanChar,
					open: true,
					tab: 'theme',
					onUpdateCharacter: vi.fn(),
				}),
			);

			const themeDisclosures = Array.from(cleanNameContainer.querySelectorAll('details.editor-disclosure'));
			expect(themeDisclosures.length).toBeGreaterThanOrEqual(3);
			themeDisclosures.forEach((d) => expect((d as HTMLDetailsElement).open).toBe(false));
			await runAxeAudit(cleanNameContainer.firstElementChild as HTMLElement);
			unmountCleanName();

			const customChar = applyStyleKit(cleanChar, SHEET_STYLE_KITS[0]);
			customChar.view!.customFonts = [{ name: 'Custom Sans', url: 'https://example.com/font.woff2' }];
			customChar.view!.diceConfig!.backgroundType = 'gradient';
			customChar.traitSets[0].description = 'Core traits';

			const { container: customNameContainer, unmount: unmountCustomName } = render(
				createElement(NameEditor, {
					character: customChar,
					open: true,
					tab: 'theme',
					onUpdateCharacter: vi.fn(),
				}),
			);
			Array.from(customNameContainer.querySelectorAll('details.editor-disclosure')).forEach((d) =>
				expect((d as HTMLDetailsElement).open).toBe(true),
			);
			unmountCustomName();

			const { container: cleanSetContainer, unmount: unmountCleanSet } = render(
				createElement(TraitSetEditor, {
					character: cleanChar,
					traitSetID: 0,
					open: true,
					onUpdateCharacter: vi.fn(),
				}),
			);
			const setDisclosures = Array.from(cleanSetContainer.querySelectorAll('details.editor-disclosure'));
			expect(setDisclosures.length).toBeGreaterThanOrEqual(2);
			setDisclosures.forEach((d) => expect((d as HTMLDetailsElement).open).toBe(false));
			await runAxeAudit(cleanSetContainer.firstElementChild as HTMLElement);
			unmountCleanSet();
		});
	});

	describe('#3 On-Canvas Layout Scaffolding in CREATE Mode', () => {
		it('sets width presets cleanly side-by-side without overlaps and nudges horizontally', () => {
			let char = makeCharacter({
				id: 'grid-hero',
				name: 'Grid',
				traitSets: [
					makeTraitSet({ id: 'name', name: 'Name', traits: [] }),
					makeTraitSet({ id: 'set-1', name: 'Attributes', traits: [makeTrait({ name: 'Brawn' })] }),
					makeTraitSet({ id: 'set-2', name: 'Skills', traits: [makeTrait({ name: 'Sneak' })] }),
				],
			});

			char = setTraitSetWidthPreset(char, 1, 50);
			char = setTraitSetWidthPreset(char, 2, 50);

			expect(getTraitSetWidthPresetId(char.traitSets[1])).toBe('50');
			expect(getTraitSetWidthPresetId(char.traitSets[2])).toBe('50');
			expect(placeOf(char.traitSets[1])?.left).toBe(0);
			expect(placeOf(char.traitSets[2])?.left).toBe(50);

			const placed = [1, 2].map((i) => ({ index: i, place: placeOf(char.traitSets[i]) as ParsedPlace }));
			expect(findPlaceOverlaps(placed)).toEqual([]);

			// Nudge set 1 right -> swaps cleanly with set 2
			char = nudgeTraitSetColumn(char, 1, 1);
			expect(placeOf(char.traitSets[1])?.left).toBe(50);
			expect(placeOf(char.traitSets[2])?.left).toBe(0);

			// Full clears view.place
			char = setTraitSetWidthPreset(char, 1, 100);
			expect(char.traitSets[1].view?.place).toBeUndefined();
			expect(getTraitSetWidthPresetId(char.traitSets[1])).toBe('100');
		});

		it('renders on-canvas scaffolding strictly in CREATE non-pillar mode and hides it in PLAY/PRINT/pillar', () => {
			const char = makeCharacter({
				id: 'block-hero',
				name: 'Block Hero',
				traitSets: [makeTraitSet({ id: 'set-1', name: 'Attributes', traits: [makeTrait({ name: 'Wit' })] })],
			});

			const onUpdate = vi.fn();
			const { container: editView, unmount: u1 } = render(
				createElement(TraitSetBlock, {
					character: char,
					traitSetID: 0,
					submode: 'edit',
					isPillarPlay: false,
					onUpdateCharacter: onUpdate,
				}),
			);
			const btns = editView.querySelectorAll('.canvas-layout-scaffold .canvas-scaffold-btn');
			expect(btns.length).toBe(4);
			fireEvent.click(btns[1]); // 1/2
			expect(onUpdate).toHaveBeenCalledTimes(1);
			expect(onUpdate.mock.calls[0][0].traitSets[0].view.place.width).toBe('50%');
			u1();

			for (const [submode, pillar] of [
				['play', false],
				['print', false],
				['edit', true],
			] as const) {
				const { container, unmount } = render(
					createElement(TraitSetBlock, {
						character: char,
						traitSetID: 0,
						submode,
						isPillarPlay: pillar,
					}),
				);
				expect(container.querySelector('.canvas-layout-scaffold')).toBeNull();
				unmount();
			}
		});
	});

	describe('#4 Multi-Page Sheet Tabs in CREATE & PLAY', () => {
		it('switches pages via tabs and keyboard, adds/removes pages safely, and keeps Print stacked', () => {
			let latestChar = makeCharacter({
				id: 'multi-page-hero',
				name: 'Paged Hero',
				view: { pageCount: 2 },
				traitSets: [
					makeTraitSet({ id: 'name', name: 'Name', traits: [], view: { page: 1 } }),
					makeTraitSet({
						id: 'set-1',
						name: 'Page One Set',
						traits: [makeTrait({ name: 'Alpha' })],
						view: { page: 1 },
					}),
					makeTraitSet({ id: 'set-2', name: 'Page Two Set', traits: [makeTrait({ name: 'Beta' })], view: { page: 2 } }),
				],
			});

			function Harness({ submode }: { submode: 'edit' | 'play' | 'print' }) {
				const [ch, setCh] = useState<Character>(latestChar);
				return createElement(
					ToastProvider,
					null,
					createElement(CharacterSheet, {
						submode,
						character: ch,
						onUpdateCharacter: (next) => {
							latestChar = next;
							setCh(next);
						},
					}),
				);
			}

			const { container, unmount } = render(createElement(Harness, { submode: 'edit' }));
			const tabs = container.querySelectorAll('[role="tab"].sheet-page-tab');
			expect(tabs).toHaveLength(2);
			expect(tabs[0].getAttribute('aria-selected')).toBe('true');
			expect(container.querySelectorAll('.pages > .page')).toHaveLength(1);
			expect(container.textContent).toContain('Page One Set');
			expect(container.textContent).not.toContain('Page Two Set');

			// Keyboard ArrowRight switches to Page 2
			fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
			expect(tabs[1].getAttribute('aria-selected')).toBe('true');
			expect(container.textContent).toContain('Page Two Set');
			expect(container.textContent).not.toContain('Page One Set');

			// + Page creates Page 3
			const addPageBtn = container.querySelector('button[aria-label="Add page"]') as HTMLButtonElement;
			fireEvent.click(addPageBtn);
			expect(latestChar.view?.pageCount).toBe(3);
			expect(container.querySelectorAll('[role="tab"].sheet-page-tab')).toHaveLength(3);

			// Remove Page 2 preserves set-2 by moving it to Page 1
			fireEvent.click(container.querySelectorAll('[role="tab"].sheet-page-tab')[1]);
			fireEvent.click(container.querySelector('button[aria-label="Remove Page 2"]') as HTMLButtonElement);
			expect(latestChar.view?.pageCount).toBe(2);
			expect(latestChar.traitSets[2].view?.page).toBe(1);
			unmount();

			// Print renders all stacked pages with zero tab bar
			const { container: printView, unmount: unmountPrint } = render(createElement(Harness, { submode: 'print' }));
			expect(printView.querySelector('.sheet-page-bar')).toBeNull();
			expect(printView.querySelectorAll('.pages > .page').length).toBeGreaterThanOrEqual(1);
			unmountPrint();
		});
	});

	describe('#6 Sheet Canvas Zoom & Quick Inline Style Popover', () => {
		it('normalizes and merges portable sheetZoom settings and scopes data-sheet-zoom on screen only', () => {
			expect(normalizeSheetZoom(0.8)).toBe(0.8);
			expect(normalizeSheetZoom(1.1)).toBe(1.1);
			expect(normalizeSheetZoom(99)).toBeUndefined();

			const norm = normalizePortableSettings({ sheetZoom: 0.9, playPillars: false });
			expect(norm.sheetZoom).toBe(0.9);

			const merged = mergePortableSettings({ sheetZoom: 0.8 }, { sheetZoom: 1.1 }, true);
			expect(merged.sheetZoom).toBe(1.1);

			const char = makeCharacter({ id: 'zoom-hero', name: 'Zoom Hero', traitSets: [] });
			const { container: editSheet, unmount: u1 } = render(
				createElement(
					ToastProvider,
					null,
					createElement(CharacterSheet, { submode: 'edit', character: char, sheetZoom: 0.9 }),
				),
			);
			expect(editSheet.querySelector('.character-sheet')?.getAttribute('data-sheet-zoom')).toBe('0.9');
			u1();

			const { container: printSheet, unmount: u2 } = render(
				createElement(
					ToastProvider,
					null,
					createElement(CharacterSheet, { submode: 'print', character: char, sheetZoom: 0.9 }),
				),
			);
			expect(printSheet.querySelector('.character-sheet')?.getAttribute('data-sheet-zoom')).toBeNull();
			u2();

			const onZoom = vi.fn();
			const { container: footer, unmount: u3 } = render(
				createElement(AppFooter, {
					mode: 'character',
					year: 2026,
					sheetZoom: 0.9,
					onChangeSheetZoom: onZoom,
				}),
			);
			fireEvent.click(footer.querySelector('button[aria-label="Zoom out"]')!);
			expect(onZoom).toHaveBeenCalledWith(0.8);
			fireEvent.click(footer.querySelector('.footer-zoom-readout')!);
			expect(onZoom).toHaveBeenCalledWith(1);
			u3();
		});

		it('opens QuickStylePopover from InlineStyleBar Colors button, updates sheet live, and hands off to Studio', async () => {
			let latestChar = makeCharacter({ id: 'pop-hero', name: 'Popover Hero', traitSets: [] });
			const onOpenColors = vi.fn();

			function Harness() {
				const [ch, setCh] = useState<Character>(latestChar);
				return createElement(InlineStyleBar, {
					character: ch,
					role: 'sheet-name',
					subjectLabel: 'Name',
					onChange: (next) => {
						latestChar = next;
						setCh(next);
					},
					onOpenColors,
				});
			}

			const { container, unmount } = render(createElement(Harness));
			const colorsBtn = container.querySelector('.inline-style-color-btn') as HTMLButtonElement;
			expect(colorsBtn).not.toBeNull();
			fireEvent.click(colorsBtn);

			await waitFor(() => {
				expect(container.querySelector('.quick-style-popover[data-open="true"]')).not.toBeNull();
			});

			const kits = container.querySelectorAll('.quick-style-kit-btn');
			expect(kits).toHaveLength(SHEET_STYLE_KITS.length);
			fireEvent.click(kits[0]);
			expect(latestChar.view?.primaryColor).toBe(SHEET_STYLE_KITS[0].primary);
			expect(latestChar.view?.theme?.fonts?.heading).toBe(SHEET_STYLE_KITS[0].fonts.heading);

			const swatchBtn = container.querySelector('button[aria-label="Primary Cobalt"]') as HTMLButtonElement;
			fireEvent.click(swatchBtn);
			expect(latestChar.view?.primaryColor).toBe('#2563eb');

			const studioBtn = container.querySelector('.quick-style-studio-btn') as HTMLButtonElement;
			fireEvent.click(studioBtn);
			expect(onOpenColors).toHaveBeenCalledTimes(1);
			unmount();
		});
	});
});

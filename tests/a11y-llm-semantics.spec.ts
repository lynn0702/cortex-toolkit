import { createElement, useRef, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import TraitSetBlock, { type TraitSetBlockProps } from '../src/components/TraitSetBlock.tsx';
import DiceRoller, { type DiceRollerProps } from '../src/components/DiceRoller.tsx';
import TraitEditor, { type TraitEditorProps } from '../src/components/TraitEditor.tsx';
import TraitSetEditor, { type TraitSetEditorProps } from '../src/components/TraitSetEditor.tsx';
import AppHeader from '../src/components/AppHeader.tsx';
import AppFooter from '../src/components/AppFooter.tsx';
import SessionNav from '../src/components/SessionNav.tsx';
import StudioPanel, { type StudioPropertiesContext } from '../src/components/StudioPanel.tsx';
import CharacterSheet, { type CharacterSheetProps } from '../src/components/CharacterSheet.tsx';
import TraitSetMini from '../src/components/TraitSetMini.tsx';
import PageLayoutMini from '../src/components/PageLayoutMini.tsx';
import CuriosityWebBar from '../src/components/CuriosityWebBar.tsx';
import PortraitRing from '../src/components/PortraitRing.tsx';
import { CuriosityGraphProvider, type CuriosityGraphContextValue } from '../src/hooks/useCuriosityGraph.tsx';
import { createBlankEmbeddedCuriosity } from '../js/curiosity-graph.ts';
import { ToastProvider } from '../src/hooks/useToast.tsx';
import type { EditingPath } from '../src/hooks/useHistory.ts';
import { useTraitSetState, type StagedDiePayload, type TraitSetProps } from '../src/hooks/useTraitSet.tsx';
import { resolveFrame, computeFrameAnchors } from '../js/frame-geometry.ts';
import { characterCurioFunctions, characterCurioSetPresets, type SetPresetEntry } from '../js/functions.ts';
import { dicePool, type NamedPool } from '../js/dice-pool.ts';
import type { Character as CharacterModel, FrameShape, SheetTemplate, TraitSet } from '../js/model.ts';
import { VANGUARD_FRAME_SHOWCASE } from '../js/showcase-templates.ts';
import { asRecord, makeCharacter, makePool, makeTrait, makeTraitSet } from './fixtures.ts';

// 1. Axe-core runner configured for JSDOM / Component testing
async function runAxeAudit(container: HTMLElement) {
	const needsAttach = !container.isConnected;
	if (needsAttach) {
		document.body.appendChild(container);
	}
	try {
		const results = await axe.run(container, {
			rules: {
				// JSDOM cannot compute real canvas/layout contrast; all structural & ARIA rules remain strictly enforced
				'color-contrast': { enabled: false },
				region: { enabled: false },
				// Critical interactive & ARIA rules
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

// 2. LLM DOM Semantics Contract Assertions
function assertLlmDomSemantics(container: HTMLElement) {
	// A. Trait Set landmark & data-set-index contract
	const sets = container.matches?.('.trait-set') ? [container] : Array.from(container.querySelectorAll('.trait-set'));
	expect(sets.length).toBeGreaterThan(0);
	sets.forEach((setEl) => {
		expect(setEl.getAttribute('data-set-index')).not.toBeNull();
		const label = setEl.getAttribute('aria-label') || setEl.getAttribute('data-set-name');
		expect(label?.trim().length, 'Every .trait-set must expose aria-label or data-set-name').toBeGreaterThan(0);
	});

	// B. Self-describing trait rows
	const traits = container.matches?.('.trait:not(.trait-placeholder-slot)')
		? [container]
		: Array.from(container.querySelectorAll('.trait:not(.trait-placeholder-slot)'));
	traits.forEach((traitEl) => {
		const name = traitEl.getAttribute('data-trait-name');
		expect(name?.trim().length, 'Rendered non-blank traits must expose data-trait-name').toBeGreaterThan(0);
	});

	// C. Zero nested interactive controls (hard check backing up axe)
	const nestedButtons = container.querySelectorAll(
		'[role="button"] [role="button"], [role="button"] button, button [role="button"], button button, [role="button"] [role="checkbox"], button [role="checkbox"]',
	);
	expect(
		nestedButtons.length,
		`Found nested interactive elements: ${Array.from(nestedButtons)
			.map((el) => el.outerHTML)
			.join(', ')}`,
	).toBe(0);

	// D. Interactive die controls must have accessible names
	const interactiveDice = container.querySelectorAll('.c[role="button"], button.c');
	interactiveDice.forEach((dieEl) => {
		const label = dieEl.getAttribute('aria-label') || dieEl.getAttribute('title');
		expect(label?.trim().length, `Interactive die glyph missing aria-label: ${dieEl.outerHTML}`).toBeGreaterThan(0);
	});
}

// 3. Stateful Test Harnesses (React components emit immutable clones via onUpdateCharacter)
function renderStatefulTraitSetBlock(
	initialCharacter: CharacterModel,
	props: Omit<TraitSetBlockProps, 'character' | 'onUpdateCharacter'> = {},
) {
	let latestCharacter = initialCharacter;
	function Harness() {
		const [character, setCharacter] = useState<CharacterModel>(initialCharacter);
		return createElement(TraitSetBlock, {
			...props,
			character,
			onUpdateCharacter: (next: CharacterModel) => {
				latestCharacter = next;
				setCharacter(next);
			},
		});
	}
	const result = render(createElement(Harness));
	return { ...result, getCharacter: () => latestCharacter };
}

function renderStatefulTraitEditor(
	initialCharacter: CharacterModel,
	props: Omit<TraitEditorProps, 'character' | 'onUpdateCharacter'>,
) {
	let latestCharacter = initialCharacter;
	function Harness() {
		const [character, setCharacter] = useState<CharacterModel>(initialCharacter);
		return createElement(TraitEditor, {
			...props,
			character,
			onUpdateCharacter: (next: CharacterModel) => {
				latestCharacter = next;
				setCharacter(next);
			},
		});
	}
	const result = render(createElement(Harness));
	return { ...result, getCharacter: () => latestCharacter };
}

function renderStatefulTraitSetEditor(
	initialCharacter: CharacterModel,
	props: Omit<TraitSetEditorProps, 'character' | 'onUpdateCharacter'>,
) {
	let latestCharacter = initialCharacter;
	function Harness() {
		const [character, setCharacter] = useState<CharacterModel>(initialCharacter);
		return createElement(TraitSetEditor, {
			...props,
			character,
			onUpdateCharacter: (next: CharacterModel) => {
				latestCharacter = next;
				setCharacter(next);
			},
		});
	}
	const result = render(createElement(Harness));
	return { ...result, getCharacter: () => latestCharacter };
}

function renderStatefulPageLayoutMini(
	initialCharacter: CharacterModel,
	onSelectElement?: (selector: EditingPath) => void,
) {
	let latestCharacter = initialCharacter;
	function Harness() {
		const [character, setCharacter] = useState<CharacterModel>(initialCharacter);
		return createElement(PageLayoutMini, {
			character,
			onUpdateCharacter: (next: CharacterModel) => {
				latestCharacter = next;
				setCharacter(next);
			},
			onSelectElement,
		});
	}
	const result = render(createElement(Harness));
	return { ...result, getCharacter: () => latestCharacter };
}

function renderStatefulCharacterSheet(
	initialCharacter: CharacterModel,
	props: Omit<CharacterSheetProps, 'character' | 'onUpdateCharacter'> = {},
) {
	let latestCharacter = initialCharacter;
	function Harness() {
		const [character, setCharacter] = useState<CharacterModel>(initialCharacter);
		return createElement(
			ToastProvider,
			null,
			createElement(CharacterSheet, {
				...props,
				character,
				onUpdateCharacter: (next: CharacterModel) => {
					latestCharacter = next;
					setCharacter(next);
				},
			}),
		);
	}
	const result = render(createElement(Harness));
	return { ...result, getCharacter: () => latestCharacter };
}

// 4. Fixture: Representative Character covering Rated Traits, Statements/Pips, Stress, Multi-Die Pools, and Play-Only Sets
function createTestCharacter(): CharacterModel {
	return makeCharacter({
		name: 'Valerie Vance',
		plotPoints: 2,
		traitSets: [
			makeTraitSet({
				name: 'Attributes',
				noun: 'Attribute',
				view: { pillar: 'prime', style: { body: 'default' } },
				traits: [
					{
						name: 'Agility',
						rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
						description: '',
						traits: [],
						tags: [],
						custom: {},
					},
					{
						name: 'Awareness',
						rating: { type: 'Die', value: [10], range: [4, 6, 8, 10, 12] },
						description: '',
						traits: [],
						tags: [],
						custom: {},
					},
				],
			}),
			makeTraitSet({
				name: 'Values',
				noun: 'Value',
				view: { pillar: 'prime' },
				traits: [
					{
						name: 'Justice',
						rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
						traits: [
							{
								name: 'No one gets left behind.',
								rating: { type: 'Pip', value: [true] },
							},
						],
						tags: [],
					},
				],
			}),
			makeTraitSet({
				name: 'Stress',
				noun: 'Stress',
				view: { pillar: 'play', style: { body: 'stress' }, outIndicator: true },
				traits: [
					{
						name: 'Physical',
						rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12], out: true },
						isOut: false,
						traits: [],
						tags: [],
						custom: {},
					},
				],
			}),
			makeTraitSet({
				name: 'XP Milestone',
				noun: 'XP',
				rating: { type: 'Pip', value: [true, true, false, false, false], range: [5] },
				view: { pillar: 'plus', style: { body: 'pips' }, pips: { perRow: 5, connected: true, labels: false } },
				traits: [],
			}),
		],
	});
}

describe('WCAG 2.2 AA, WAI-ARIA 1.2, & LLM Semantics Suite', () => {
	it('audits TraitSetBlock across Edit and Play submodes with zero violations', async () => {
		const character = createTestCharacter();

		for (const submode of ['edit', 'play'] as const) {
			for (let s = 0; s < character.traitSets.length; s++) {
				const { container, unmount } = render(
					createElement(TraitSetBlock, {
						character,
						traitSetID: s,
						submode,
						editing: [],
					}),
				);

				await runAxeAudit(container.firstElementChild as HTMLElement);

				if (submode === 'play') {
					assertLlmDomSemantics(container.firstElementChild as HTMLElement);
				}
				unmount();
			}
		}
	});

	it('verifies Pip Tracks expose spinbutton/checkbox ARIA roles and suppress 25-tab-stop traps in Play Mode', async () => {
		const character = createTestCharacter();
		const { container, unmount } = render(
			createElement(TraitSetBlock, {
				character,
				traitSetID: 3, // XP Milestone pips set
				submode: 'play',
				editing: [],
			}),
		);

		await runAxeAudit(container.firstElementChild as HTMLElement);

		const stepper = container.querySelector('[role="spinbutton"], [role="slider"]');
		expect(stepper, 'Pure pip tracks must expose role="spinbutton" or role="slider" in Play Mode').not.toBeNull();
		expect(stepper?.getAttribute('aria-valuenow')).toBe('2');
		expect(stepper?.getAttribute('aria-valuemax')).toBe('5');
		unmount();
	});

	it('audits DiceRoller staged chips and live-region output for screen readers & LLM scrapers', async () => {
		const mockPool = makePool([
			{ id: 'd1', size: 8, qty: 1, source: 'Agility', hitches: 1 },
			{ id: 'd2', size: 4, qty: 1, source: 'Distinction', hitches: 1, ppDelta: 1 },
		]);

		const { container, unmount } = render(
			createElement(DiceRoller, {
				open: true,
				pool: mockPool,
				position: 'right',
			}),
		);

		await runAxeAudit(container.firstElementChild as HTMLElement);

		const chips = container.querySelectorAll('.roller-chip');
		expect(chips.length).toBe(2);
		expect(chips[0].getAttribute('data-die-size')).toBe('8');
		expect(chips[0].getAttribute('data-die-source')).toBe('Agility');

		// Trigger a roll and verify aria-live region updates
		const rollBtn = container.querySelector('.roller-roll-btn');
		if (rollBtn) {
			fireEvent.click(rollBtn);
			const liveRegion = container.querySelector('[aria-live="polite"]');
			expect(liveRegion, 'DiceRoller must include an aria-live="polite" status/output region').not.toBeNull();
			expect(liveRegion?.textContent?.trim().length).toBeGreaterThan(0);
		}

		unmount();
	});

	it('DiceRoller Word Bank + Scale increments Keep and + Trait pre-search supports Dreamer traits, hinder, and shorthand', async () => {
		const raw = (await import('../data/templates/Dreamer_Architect.character.curio.json')).default;
		const initialDreamer = structuredClone(raw) as unknown as CharacterModel;
		const pool = new dicePool.DicePool();

		function Harness() {
			const [dreamer, setDreamer] = useState<CharacterModel>(initialDreamer);
			return createElement(DiceRoller, {
				open: true,
				pool,
				character: dreamer,
				onSettlePP: (delta: number) => {
					setDreamer((prev) => ({
						...prev,
						plotPoints: Math.max(0, (prev.plotPoints || 0) + delta),
					}));
				},
			});
		}

		const { container, unmount } = render(createElement(Harness));

		// + Scale adds word pill and increments Keep without staging a die
		expect(container.querySelector('#keepValue')?.textContent).toBe('2');
		fireEvent.click(container.querySelector('.wb-scale-btn')!);
		expect(container.querySelector('#keepValue')?.textContent).toBe('3');
		expect(Array.from(container.querySelectorAll('.word-bank-list .trait-chip')).map((w) => w.textContent)).toContain(
			'Scale×',
		);
		expect(container.querySelectorAll('.roller-chip').length).toBe(0);

		// + Trait opens pre-search popover listing Dreamer traits including The Architect (1d10 & 3d10) + Distinction hinder
		fireEvent.click(container.querySelector('.wb-trait-btn')!);
		await waitFor(() => {
			expect(container.querySelector('#traitInputContainer')).not.toBeNull();
		});
		const inputEl = container.querySelector('.trait-shorthand-input') as HTMLInputElement;
		fireEvent.focus(inputEl);
		await waitFor(() => {
			expect(container.querySelectorAll('.presearch-row').length).toBeGreaterThan(0);
		});
		const rowsText = Array.from(container.querySelectorAll('.presearch-row')).map((r) => r.textContent || '');
		expect(rowsText.some((t) => t.includes('The Architect') && t.includes('1d10'))).toBe(true);
		expect(rowsText.some((t) => t.includes('The Architect') && t.includes('3d10'))).toBe(true);

		const hinderBtn = container.querySelector('.presearch-hinder-btn');
		expect(hinderBtn).not.toBeNull();
		fireEvent.click(hinderBtn!);
		expect(
			Array.from(container.querySelectorAll('.roller-chip')).some((c) => c.getAttribute('data-die-size') === '4'),
		).toBe(true);
		expect(container.querySelector('.pp-pending-tag')?.textContent).toBe('+1');
		expect(container.querySelector('.word-bank-list')?.textContent).toContain('(Hinder)');

		// Shorthand input "Strength d6" stages Word Bank pill + d6 die
		fireEvent.change(inputEl, { target: { value: 'Strength d6' } });
		fireEvent.click(container.querySelector('.trait-submit-btn')!);
		expect(container.querySelector('.word-bank-list')?.textContent).toContain('Strength');
		expect(
			Array.from(container.querySelectorAll('.roller-chip')).some((c) => c.getAttribute('data-die-size') === '6'),
		).toBe(true);

		await runAxeAudit(container.firstElementChild as HTMLElement);
		for (const el of container.querySelectorAll('button, .roller-chip, .trait-chip')) {
			expect(el.getAttribute('style')).toBeNull();
		}

		unmount();
	});

	it('DiceRoller 4-button selected die bar mutates dice independently from Word Bank', () => {
		const pool = new dicePool.DicePool();
		pool.add([{ size: 8, qty: 1, source: 'Data' }]);
		const { container, unmount } = render(
			createElement(DiceRoller, {
				open: true,
				pool,
			}),
		);

		expect(container.querySelectorAll('.word-bank-list .trait-chip').length).toBe(1);
		fireEvent.click(container.querySelector('.roller-chip')!);
		expect(container.querySelector('.pool-action-bar')).not.toBeNull();

		// Step Up d8 -> d10, Duplicate, and Remove one die without touching Word Bank
		fireEvent.click(container.querySelector('.pool-act-step-up')!);
		expect(container.querySelector('.roller-chip')?.getAttribute('data-die-size')).toBe('10');
		expect(container.querySelectorAll('.word-bank-list .trait-chip').length).toBe(1);

		fireEvent.click(container.querySelector('.pool-act-dup')!);
		expect(container.querySelectorAll('.roller-chip').length).toBe(2);
		expect(container.querySelectorAll('.word-bank-list .trait-chip').length).toBe(1);

		fireEvent.click(container.querySelector('.pool-act-remove')!);
		expect(container.querySelectorAll('.roller-chip').length).toBe(1);
		expect(container.querySelectorAll('.word-bank-list .trait-chip').length).toBe(1);

		// Removing the Word Bank pill leaves staged dice intact
		fireEvent.click(container.querySelector('.trait-chip-remove')!);
		expect(container.querySelectorAll('.word-bank-list .trait-chip').length).toBe(0);
		expect(container.querySelectorAll('.roller-chip').length).toBe(1);

		unmount();
	});

	it('DiceRoller Dual-Pool Auto-Contest, PP spend, and Hitch activation audit cleanly', async () => {
		const initialChar = makeCharacter({ plotPoints: 2, traitSets: [] });
		let latestChar = initialChar;
		const playerPool = new dicePool.DicePool();
		const oppPool = new dicePool.DicePool();
		playerPool.add([{ size: 8, qty: 2, source: 'Data' }]);
		oppPool.add([{ size: 8, qty: 2, source: 'Guard' }]);

		function Harness() {
			const [character, setCharacter] = useState<CharacterModel>(initialChar);
			return createElement(DiceRoller, {
				open: true,
				pool: playerPool,
				oppositionPool: oppPool,
				character,
				onSettlePP: (delta: number) => {
					setCharacter((prev) => {
						const next = { ...prev, plotPoints: Math.max(0, (prev.plotPoints || 0) + delta) };
						latestChar = next;
						return next;
					});
				},
			});
		}

		const { container, unmount } = render(createElement(Harness));

		// PP Spend bar: 1 PP: +1 Keep & 1 PP: +d6
		const spendBtns = container.querySelectorAll('.pp-spend-btn');
		expect(spendBtns.length).toBe(2);
		fireEvent.click(spendBtns[0]);
		expect(latestChar.plotPoints).toBe(1);
		expect(container.querySelector('#keepValue')?.textContent).toBe('3');
		expect(container.querySelector('.word-bank-list')?.textContent).toContain('PP: +1 Keep');

		fireEvent.click(spendBtns[1]);
		expect(latestChar.plotPoints).toBe(0);
		expect(container.querySelector('.word-bank-list')?.textContent).toContain('PP: +d6');
		expect(playerPool.items.length).toBe(3);

		// Auto-Contest label and deterministic hitch roll
		const rollBtn = container.querySelector('.roller-roll-btn')!;
		expect(rollBtn.textContent).toContain('ROLL CONTEST');

		const randomSpy = vi.spyOn(Math, 'random').mockReturnValueOnce(0.0).mockReturnValue(0.85);
		try {
			fireEvent.click(rollBtn);
		} finally {
			randomSpy.mockRestore();
		}

		expect(container.querySelector('.roller-inline-outcome .contest-banner')).not.toBeNull();
		const playerHitchBtn = container.querySelector('.hitch-act-player');
		expect(playerHitchBtn).not.toBeNull();
		fireEvent.click(playerHitchBtn!);
		expect(latestChar.plotPoints).toBe(1);
		expect(container.querySelector('.word-bank-list')?.textContent).toContain('Complication');

		await runAxeAudit(container.firstElementChild as HTMLElement);
		unmount();
	});

	it('DiceRoller persists Session Roll Log in localStorage, updates active entry on re-evaluation, and clears cleanly', async () => {
		localStorage.removeItem('characterCurioRollLog');
		const pool = new dicePool.DicePool();
		pool.add([
			{ size: 8, qty: 1, source: 'Agility' },
			{ size: 10, qty: 1, source: 'Design' },
			{ size: 6, qty: 1, source: 'Distinction' },
		]);
		const { container, unmount } = render(
			createElement(DiceRoller, {
				open: true,
				pool,
				character: { id: 'log-tester', name: 'Log Tester', traitSets: [] },
			}),
		);

		const rollBtn = container.querySelector('.roller-roll-btn')!;
		const randomSpy = vi.spyOn(Math, 'random').mockReturnValueOnce(0.8).mockReturnValueOnce(0.5).mockReturnValue(0.9);
		try {
			fireEvent.click(rollBtn);
		} finally {
			randomSpy.mockRestore();
		}

		expect(container.querySelector('.roller-log-section')).not.toBeNull();
		expect(container.querySelectorAll('.roller-log-entry').length).toBe(1);
		const storedAfterRoll = JSON.parse(localStorage.getItem('characterCurioRollLog') || '[]') as Array<{
			characterName?: string;
		}>;
		expect(storedAfterRoll.length).toBe(1);
		expect(storedAfterRoll[0].characterName).toBe('Log Tester');

		// Switch preset / re-evaluate active roll: updates active entry in place rather than duplicating
		const effectBtn = Array.from(container.querySelectorAll('.preset-btn')).find((b) =>
			/best effect/i.test(b.textContent || ''),
		);
		if (effectBtn) {
			fireEvent.click(effectBtn);
			expect(container.querySelectorAll('.roller-log-entry').length).toBe(1);
		}

		await runAxeAudit(container.firstElementChild as HTMLElement);
		unmount();

		// Remount restores persisted roll log and Clear Log empties storage
		const reloaded = render(
			createElement(DiceRoller, {
				open: true,
				pool: new dicePool.DicePool(),
				character: { id: 'log-tester', name: 'Log Tester', traitSets: [] },
			}),
		);
		expect(reloaded.container.querySelectorAll('.roller-log-entry').length).toBe(1);
		fireEvent.click(reloaded.container.querySelector('button[aria-label="Clear roll log"]')!);
		expect(reloaded.container.querySelector('.roller-log-section')).toBeNull();
		expect(JSON.parse(localStorage.getItem('characterCurioRollLog') || '[]')).toEqual([]);
		reloaded.unmount();
	});

	it('audits Play-scoped TraitEditor for label immutability and zero structural leaks', async () => {
		const character = createTestCharacter();
		const { container, unmount } = render(
			createElement(TraitEditor, {
				character,
				traitSetID: 0,
				traitID: 0,
				open: true,
				submode: 'play',
				onUpdateCharacter: vi.fn(),
			}),
		);

		await runAxeAudit(container.firstElementChild as HTMLElement);

		// In Play Mode on a standard Prime set (Attributes), structural controls must not render
		expect(container.querySelector('.rating-scale-container')).toBeNull();
		expect(container.querySelector('.editor-copy')).toBeNull();
		expect(container.querySelector('input[name="traitName"]')).toBeNull();

		unmount();
	});

	it('audits Dark Mode toggle buttons and verifies zero hardcoded inline styles in DiceRoller', async () => {
		// 1. Verify DiceRoller has no inline styles on Word Bank / Quick Add / Die buttons
		const roller = render(
			createElement(DiceRoller, {
				open: true,
				pool: new dicePool.DicePool(),
			}),
		);
		const scaleBtn = roller.container.querySelector('.wb-scale-btn');
		expect(scaleBtn).not.toBeNull();
		expect(scaleBtn?.getAttribute('style')).toBeNull();

		const sepBtn = roller.container.querySelector('.sep-mode-toggle');
		expect(sepBtn).not.toBeNull();
		expect(sepBtn?.getAttribute('style')).toBeNull();

		const dieBtns = roller.container.querySelectorAll('.die-btn');
		expect(dieBtns.length).toBe(5);
		for (const btn of dieBtns) {
			expect(btn.getAttribute('style')).toBeNull();
		}

		roller.unmount();

		// 2. Verify AppHeader dark mode toggle button
		const header = render(
			createElement(AppHeader, {
				mode: 'character',
				submode: 'play',
				hasCharacter: true,
				canUndo: false,
				canRedo: false,
				isDarkMode: true,
			}),
		);
		const headerThemeBtn = header.container.querySelector('.header-btn-theme');
		expect(headerThemeBtn).not.toBeNull();
		expect(headerThemeBtn?.getAttribute('aria-label')).toBe('Switch to light mode');
		await runAxeAudit(header.container.firstElementChild as HTMLElement);
		header.unmount();

		// 3. Verify SessionNav does NOT render theme toggle (per spec: toggle is header-only)
		const sessionNav = render(
			createElement(SessionNav, {
				openCharacters: [
					{ id: 'char1', name: 'Test', traitSets: [] },
					{ id: 'char2', name: 'Companion', traitSets: [] },
				],
				characterID: 'char1',
				submode: 'play',
				playViewMode: 'split',
			}),
		);
		expect(sessionNav.container.querySelector('.sheet-bar-theme-toggle')).toBeNull();
		await runAxeAudit(sessionNav.container.firstElementChild as HTMLElement);
		sessionNav.unmount();
	});

	it('enforces WCAG 2.2 AA Color Contrast (Criterion 1.4.3 & 1.4.11) across Dark and Light mode tokens', () => {
		// Standard W3C relative luminance calculation: https://www.w3.org/WAI/GL/wiki/Relative_luminance
		function getLuminance(hex: string): number {
			const cleanHex = hex.replace('#', '');
			const r = parseInt(cleanHex.slice(0, 2), 16) / 255;
			const g = parseInt(cleanHex.slice(2, 4), 16) / 255;
			const b = parseInt(cleanHex.slice(4, 6), 16) / 255;

			const srgbToLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
			return 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
		}

		// WCAG Contrast Ratio formula: (L1 + 0.05) / (L2 + 0.05)
		function getContrastRatio(fgHex: string, bgHex: string): number {
			const l1 = getLuminance(fgHex);
			const l2 = getLuminance(bgHex);
			const lighter = Math.max(l1, l2);
			const darker = Math.min(l1, l2);
			return (lighter + 0.05) / (darker + 0.05);
		}

		// Dark Mode Palette tokens defined in _frame.scss
		const darkCardBg = '#111827';
		const darkElevatedBg = '#1e293b';
		const darkTextMain = '#f1f5f9';
		const darkTextSecondary = '#cbd5e1';
		const darkTextMuted = '#94a3b8';

		// WCAG 2.2 AA requirement: normal text >= 4.5:1, large/UI text >= 3.0:1
		expect(getContrastRatio(darkTextMain, darkCardBg)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(darkTextMain, darkElevatedBg)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(darkTextSecondary, darkCardBg)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(darkTextSecondary, darkElevatedBg)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(darkTextMuted, darkCardBg)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(darkTextMuted, darkElevatedBg)).toBeGreaterThanOrEqual(4.5);

		// Light Mode Palette tokens
		const lightCardBg = '#ffffff';
		const lightElevatedBg = '#f8fafc';
		const lightTextMain = '#0f172a';
		const lightTextSecondary = '#334155';
		expect(getContrastRatio(lightTextMain, lightCardBg)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(lightTextMain, lightElevatedBg)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(lightTextSecondary, lightCardBg)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(lightTextSecondary, lightElevatedBg)).toBeGreaterThanOrEqual(4.5);
	});

	it('TraitSetMini (Phase 3a): standalone authoring, companion track range, keyboard nudge, and preset round-trip', async () => {
		characterCurioFunctions.setCustomSetPresets([], { notify: false });
		const onSaved = vi.fn();

		const { container, unmount } = render(createElement(TraitSetMini, { onSaved }));
		await runAxeAudit(container.firstElementChild as HTMLElement);

		// 1. Standalone parts miniature: keyboard resize & column swap via TraitSetEditorRowMini
		const nameBox = container.querySelector('[data-grid-part="name"]')!;
		expect(nameBox).not.toBeNull();
		const initialTitle = nameBox.getAttribute('title') || '';
		expect(nameBox.querySelector('.row-mini-dims')?.textContent).toBe('70%');
		fireEvent.click(nameBox);
		fireEvent.keyDown(container.querySelector('[data-grid-part="name"]')!, { key: 'ArrowLeft', shiftKey: true });
		expect(container.querySelector('[data-grid-part="name"] .row-mini-dims')?.textContent).toBe('65%');
		fireEvent.keyDown(container.querySelector('[data-grid-part="name"]')!, { key: 'ArrowRight' });
		expect(container.querySelector('[data-grid-part="name"]')?.getAttribute('title')).not.toBe(initialTitle);

		// 2. Create companion track via TraitSetEditor -> drills into TraitEditor, set range to [6, 8, 10], return via breadcrumb
		const createSubBtn = Array.from(container.querySelectorAll('button.editor-button')).find((b) =>
			(b.textContent || '').includes('Create subtrait'),
		);
		expect(createSubBtn).toBeDefined();
		fireEvent.click(createSubBtn!);

		const toggleD4 = container.querySelector('button[title="Exclude d4"]');
		const toggleD12 = container.querySelector('button[title="Exclude d12"]');
		expect(toggleD4).not.toBeNull();
		expect(toggleD12).not.toBeNull();
		fireEvent.click(toggleD4!);
		fireEvent.click(toggleD12!);

		const backCrumb = container.querySelector('.mini-breadcrumb .crumb-link');
		expect(backCrumb).not.toBeNull();
		fireEvent.click(backCrumb!);

		const sfxChip = Array.from(container.querySelectorAll('.row-mini-part-chip')).find(
			(b) => (b.textContent || '').trim() === 'SFX',
		);
		expect(sfxChip).toBeDefined();
		fireEvent.click(sfxChip!);

		// Verify parts miniature renders trackLabel, track, and block with [6, 8, 10] scale
		expect(container.querySelector('[data-grid-part="trackLabel"]')).not.toBeNull();
		expect(container.querySelector('[data-grid-part="track"]')).not.toBeNull();
		expect(container.querySelector('[data-grid-part="block"]')).not.toBeNull();

		// 3. Save as Preset: creator-typed label, derived ID, collision check, and round-trip across Play, Edit, and Print
		const labelInput = container.querySelector('input[aria-label="Preset Label"]') as HTMLInputElement;
		fireEvent.change(labelInput, { target: { value: 'Pool' } }); // Collides with built-in preset
		expect(container.querySelector('.mini-collision-alert')).not.toBeNull();
		const saveBtn = container.querySelector('.mini-save-preset-btn') as HTMLButtonElement;
		expect(saveBtn.disabled).toBe(true);

		fireEvent.change(labelInput, { target: { value: 'Overload Tracker' } });
		expect(container.querySelector('.mini-collision-alert')).toBeNull();
		expect(saveBtn.disabled).toBe(false);

		fireEvent.click(saveBtn);
		expect(onSaved).toHaveBeenCalledTimes(1);
		const savedPreset = onSaved.mock.calls[0][0] as SetPresetEntry;
		expect(savedPreset.id).toBe('overload-tracker');
		expect(savedPreset.label).toBe('Overload Tracker');
		expect(savedPreset.preset.view?.pillar).toBeUndefined();

		// Verify collision blocks saving duplicate custom preset
		expect(container.querySelector('.mini-collision-alert')).not.toBeNull();

		// Instantiate saved preset onto a character and verify Play, Edit, and Print rendering
		const char = makeCharacter({ name: 'Tester', traitSets: [] });
		const addedSet = characterCurioFunctions.instantiateSetPreset(savedPreset, char, 1);
		char.traitSets.push(addedSet);
		expect(characterCurioFunctions.getTrackScale(addedSet)).toEqual([6, 8, 10]);

		for (const mode of ['play', 'edit', 'print']) {
			const block = render(
				createElement(TraitSetBlock, {
					character: char,
					traitSetID: 0,
					submode: mode,
				}),
			);
			expect(block.container.querySelector('.trait-set')).not.toBeNull();
			expect(block.container.querySelector('.attached-stress-track')).not.toBeNull();
			await runAxeAudit(block.container.firstElementChild as HTMLElement);
			block.unmount();
		}

		unmount();
		characterCurioFunctions.setCustomSetPresets([], { notify: false });
	});

	it('TraitSetMini mobile sticky preview: manual disclosure, text-input keyboard auto-collapse, peek override, and WCAG 2.2 AA audit', async () => {
		const originalMatchMedia = window.matchMedia;
		window.matchMedia = vi.fn((query: string) => ({
			matches: query.includes('56.25rem'),
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		})) as unknown as typeof window.matchMedia;

		const { container, unmount } = render(createElement(TraitSetMini));
		try {
			const collapseBtn = container.querySelector('.mini-preview-collapse-btn')!;
			expect(collapseBtn).not.toBeNull();
			expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');
			expect(collapseBtn.getAttribute('aria-controls')).toBe('mini-live-preview-frame');
			expect(container.querySelector('.mini-card-preview-section')?.classList.contains('is-collapsed')).toBe(false);

			// Focus text input inside .mini-inspector-pane -> auto-collapses mobile preview
			const nameInput = container.querySelector('input[name="traitSetName"]') as HTMLInputElement;
			expect(nameInput).not.toBeNull();
			act(() => {
				nameInput.focus();
			});
			fireEvent.focus(nameInput);

			expect(container.querySelector('.mini-card-preview-section')?.classList.contains('is-collapsed')).toBe(true);
			expect(collapseBtn.getAttribute('aria-expanded')).toBe('false');
			expect(container.querySelector('.preview-collapsed-summary')?.textContent).toBe('New Set');

			// Manual peek override while text input still holds focus
			fireEvent.click(collapseBtn);
			expect(container.querySelector('.mini-card-preview-section')?.classList.contains('is-collapsed')).toBe(false);
			expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');

			// Focus leaves text inputs -> keyboard closes, preview remains expanded and manual toggle works
			act(() => {
				(document.activeElement as HTMLElement | null)?.blur?.();
			});
			fireEvent.blur(nameInput);
			await act(async () => {
				await new Promise((r) => setTimeout(r, 80));
			});
			expect(container.querySelector('.mini-card-preview-section')?.classList.contains('is-collapsed')).toBe(false);
			expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');

			fireEvent.click(collapseBtn);
			expect(container.querySelector('.mini-card-preview-section')?.classList.contains('is-collapsed')).toBe(true);
			expect(collapseBtn.getAttribute('aria-expanded')).toBe('false');

			fireEvent.click(collapseBtn);
			expect(container.querySelector('.mini-card-preview-section')?.classList.contains('is-collapsed')).toBe(false);
			expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');
			await runAxeAudit(container.firstElementChild as HTMLElement);

			// Re-trigger text focus collapse and verify collapsed state passes WCAG 2.2 AA
			act(() => {
				nameInput.focus();
			});
			fireEvent.focus(nameInput);
			expect(container.querySelector('.mini-card-preview-section')?.classList.contains('is-collapsed')).toBe(true);
			await runAxeAudit(container.firstElementChild as HTMLElement);
		} finally {
			unmount();
			window.matchMedia = originalMatchMedia;
		}
	});

	it('supports trait-specific custom companion track names (Injured, Worried) with track fallback and T/L marker toggles', () => {
		const customSet = makeTraitSet({
			name: 'Attributes',
			view: {
				labels: { track: 'Stress' },
				parts: {
					name: { left: '0%', top: 0, width: '40%', height: 1 },
					trackLabel: { left: '40%', top: 0, width: '25%', height: 1 },
					track: { left: '65%', top: 0, width: '35%', height: 1 },
				},
			},
			traits: [
				{
					name: 'Physical',
					rating: { type: 'Die', value: [8] },
					traits: [{ name: 'Injured', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] } }],
				},
				{
					name: 'Mental',
					rating: { type: 'Die', value: [10] },
					traits: [{ name: 'Worried', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] } }],
				},
				{
					name: 'Social',
					rating: { type: 'Die', value: [6] },
					traits: [
						// Fallback to set track label
						{ name: 'Stress', rating: { type: 'Die', value: [4], range: [4, 6, 8, 10, 12] } },
					],
				},
			],
		});

		const char = makeCharacter({ name: 'Custom Track Tester', traitSets: [customSet] });
		const block = render(
			createElement(TraitSetBlock, {
				character: char,
				traitSetID: 0,
				submode: 'play',
			}),
		);

		const labels = Array.from(block.container.querySelectorAll('.attached-stress-label')).map(
			(el) => el.textContent || '',
		);
		expect(labels).toEqual(['Injured', 'Worried', 'Stress']);
		expect((customSet.view?.labels as Record<string, unknown> | undefined)?.stress).toBeUndefined();
		expect(customSet.view?.labels?.track).toBe('Stress');

		// Test TraitSetMini child marker toggle via unified RowMini behavior bar
		const mini = render(createElement(TraitSetMini, { initialSet: customSet }));

		const namePartBox = mini.container.querySelector('[data-grid-part="name"]')!;
		expect(namePartBox).not.toBeNull();
		fireEvent.click(namePartBox);
		expect(mini.container.querySelector('[data-grid-part="name"] .row-mini-marker')?.textContent).toBe('L');
		const textBtn = Array.from(mini.container.querySelectorAll('.row-mini-behavior-bar .editor-group-btn')).find(
			(b) => (b.textContent || '').trim() === 'Text',
		);
		expect(textBtn).toBeDefined();
		fireEvent.click(textBtn!);
		expect(mini.container.querySelector('[data-grid-part="name"] .row-mini-marker')?.textContent).toBe('T');

		mini.unmount();
		block.unmount();
	});

	describe('PageLayoutMini (Phase 4a & 4b)', () => {
		it('renders PageLayoutMini with placed boxes and stacked bands, maintaining accessibility', async () => {
			const char = makeCharacter({
				name: 'Layout Test Hero',
				view: { pageCount: 2 },
				traitSets: [
					makeTraitSet({
						name: 'Distinctions',
						view: { page: 1, place: { left: '0%', width: '100%', top: 0, height: 2 } },
						traits: [{ name: 'Ace Pilot' }],
					}),
					makeTraitSet({
						name: 'Attributes',
						view: { page: 1, place: { left: '0%', width: '50%', top: 2, height: 2 } },
						traits: [{ name: 'Physical' }],
					}),
					makeTraitSet({
						name: 'Skills',
						view: { page: 2 }, // unplaced band
						traits: [{ name: 'Fight' }],
					}),
				],
			});

			const { container, getCharacter, unmount } = renderStatefulPageLayoutMini(char);

			expect(container.querySelectorAll('.place-mini').length).toBe(2);
			const boxes = container.querySelectorAll('.place-mini-ghost');
			expect(boxes.length).toBeGreaterThanOrEqual(3);

			// Click to select
			fireEvent.pointerDown(boxes[0]);
			expect(container.querySelector('.place-mini-block')).not.toBeNull();

			// Check Full Width button clears place
			const fullWidthBtn = container.querySelector('button[title="Full width, stacked in document order"]');
			expect(fullWidthBtn).not.toBeNull();
			fireEvent.click(fullWidthBtn!);
			expect(getCharacter().traitSets[0].view?.place).toBeUndefined();

			await runAxeAudit(container.firstElementChild as HTMLElement);
			unmount();
		});

		it('commits place on release, while Escape key cancels gesture and leaves character model untouched', () => {
			const initialPlace = { left: '0%', width: '100%', top: 0, height: 2 };
			const char = makeCharacter({
				name: 'Drag Cancel Hero',
				view: { pageCount: 1 },
				traitSets: [
					makeTraitSet({
						name: 'Distinctions',
						view: { page: 1, place: { ...initialPlace } },
						traits: [{ name: 'Hero' }],
					}),
				],
			});

			const { container, getCharacter, unmount } = renderStatefulPageLayoutMini(char);

			// Select the block
			const ghost = container.querySelector('.place-mini-ghost')!;
			fireEvent.pointerDown(ghost);

			const block = container.querySelector('.place-mini-block')!;
			expect(block).not.toBeNull();

			// Start drag
			fireEvent.pointerDown(block, { clientX: 50, clientY: 20 });

			// Move
			act(() => {
				window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100, clientY: 20 }));
			});

			// Press Escape to cancel
			act(() => {
				window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
			});

			// End pointerup
			act(() => {
				window.dispatchEvent(new MouseEvent('pointerup', { clientX: 100, clientY: 20 }));
			});

			// Verify place remains untouched
			expect(getCharacter().traitSets[0].view?.place?.left).toBe('0%');
			expect(getCharacter().traitSets[0].view?.place?.width).toBe('100%');

			unmount();
		});

		it('starts drag on the first pointerdown on an unselected block and commits with 5% snap, with mouse and touch unified', () => {
			const char = makeCharacter({
				name: 'Pointer Drag Hero',
				view: { pageCount: 1 },
				traitSets: [
					makeTraitSet({
						name: 'Unselected Set',
						view: { page: 1, place: { left: '10%', width: '40%', top: 0, height: 1 } },
						traits: [],
					}),
				],
			});

			const onSelectElement = vi.fn();
			const { container, getCharacter, unmount } = renderStatefulPageLayoutMini(char, onSelectElement);

			const miniEl = container.querySelector('.place-mini') as HTMLElement;
			vi.spyOn(miniEl, 'getBoundingClientRect').mockReturnValue({
				left: 0,
				top: 0,
				right: 500,
				bottom: 300,
				width: 500,
				height: 300,
				x: 0,
				y: 0,
				toJSON: () => {},
			} as DOMRect);

			// Find block: currently unselected (has ghost class, does NOT have place-mini-block)
			const block = container.querySelector('[data-index="0"]')!;
			expect(block).not.toBeNull();
			expect(block.classList.contains('place-mini-ghost')).toBe(true);
			expect(block.classList.contains('place-mini-block')).toBe(false);

			// Direct pointerdown (mouse) on unselected block without prior click, moving right by 75px (15% of 500px)
			fireEvent.pointerDown(block, { clientX: 50, clientY: 10, pointerType: 'mouse' });

			// It is now selected
			expect(container.querySelector('[data-index="0"]')?.classList.contains('place-mini-block')).toBe(true);

			// Pointermove on window
			act(() => {
				window.dispatchEvent(new MouseEvent('pointermove', { clientX: 125, clientY: 10 }));
			});

			// Pointerup commits new position with 5% snap (10% + 15% = 25%)
			act(() => {
				window.dispatchEvent(new MouseEvent('pointerup', { clientX: 125, clientY: 10 }));
			});

			expect(getCharacter().traitSets[0].view?.place?.left).toBe('25%');

			// Now test touch pointerType drag moving by 38px (7.6% of 500px, snaps to 10% -> 25% + 10% = 35%)
			fireEvent.pointerDown(container.querySelector('[data-index="0"]')!, {
				clientX: 125,
				clientY: 10,
				pointerType: 'touch',
			});

			act(() => {
				window.dispatchEvent(new MouseEvent('pointermove', { clientX: 163, clientY: 10 }));
			});

			act(() => {
				window.dispatchEvent(new MouseEvent('pointerup', { clientX: 163, clientY: 10 }));
			});

			expect(getCharacter().traitSets[0].view?.place?.left).toBe('35%');

			// Verify selectElement is not emitted
			expect(onSelectElement).not.toHaveBeenCalled();

			unmount();
		});

		it('resizes width and height via pointer on resize edges with 5% snap', () => {
			const char = makeCharacter({
				name: 'Resize Edge Hero',
				view: { pageCount: 1 },
				traitSets: [
					makeTraitSet({
						name: 'Resizable Set',
						view: { page: 1, place: { left: '10%', width: '40%', top: 0, height: 1 } },
						traits: [],
					}),
				],
			});

			const { container, getCharacter, unmount } = renderStatefulPageLayoutMini(char);

			const miniEl = container.querySelector('.place-mini') as HTMLElement;
			vi.spyOn(miniEl, 'getBoundingClientRect').mockReturnValue({
				left: 0,
				top: 0,
				right: 500,
				bottom: 300,
				width: 500,
				height: 300,
				x: 0,
				y: 0,
				toJSON: () => {},
			} as DOMRect);

			// Select block so resize edges render
			const block = container.querySelector('[data-index="0"]')!;
			fireEvent.pointerDown(block);

			const edgeE = container.querySelector('.place-mini-edge-e')!;
			expect(edgeE).not.toBeNull();

			// Drag width edge by +50px (+10% of 500px width -> 40% + 10% = 50%)
			fireEvent.pointerDown(edgeE, { clientX: 250, clientY: 10 });
			act(() => {
				window.dispatchEvent(new MouseEvent('pointermove', { clientX: 300, clientY: 10 }));
			});
			act(() => {
				window.dispatchEvent(new MouseEvent('pointerup', { clientX: 300, clientY: 10 }));
			});

			expect(getCharacter().traitSets[0].view?.place?.width).toBe('50%');

			// Drag height edge down by 40px (2 rows of 20px -> 1 + 2 = 3)
			const edgeS = container.querySelector('.place-mini-edge-s')!;
			expect(edgeS).not.toBeNull();

			fireEvent.pointerDown(edgeS, { clientX: 250, clientY: 20 });
			act(() => {
				window.dispatchEvent(new MouseEvent('pointermove', { clientX: 250, clientY: 60 }));
			});
			act(() => {
				window.dispatchEvent(new MouseEvent('pointerup', { clientX: 250, clientY: 60 }));
			});

			expect(getCharacter().traitSets[0].view?.place?.height).toBe(3);

			unmount();
		});

		it('moves set across pages in PageLayoutMini, reordering array, updating view.page, and leaving view.pillar untouched', () => {
			const char = makeCharacter({
				name: 'Pillar Hero',
				view: { pageCount: 2 },
				traitSets: [
					makeTraitSet({
						name: 'Set 1',
						view: { page: 1, pillar: 'prime', place: { left: '0%', width: '50%', top: 0, height: 1 } },
						traits: [],
					}),
					makeTraitSet({
						name: 'Set 2',
						view: { page: 2, pillar: 'identity', place: { left: '0%', width: '100%', top: 0, height: 1 } },
						traits: [],
					}),
				],
			});

			const { container, getCharacter, unmount } = renderStatefulPageLayoutMini(char);

			// Select Set 1
			const ghost = container.querySelectorAll('.place-mini-ghost')[0];
			fireEvent.pointerDown(ghost);

			// Click Page 2 button
			const pageButtons = Array.from(container.querySelectorAll('.editor-group-btn'));
			const page2Btn = pageButtons.find((b) => b.textContent === 'Page 2');
			expect(page2Btn).toBeDefined();
			fireEvent.click(page2Btn!);

			const latest = getCharacter();
			expect(latest.traitSets[0].view?.page).toBe(2);
			// Pillar must never be disturbed!
			expect(latest.traitSets[0].view?.pillar).toBe('prime');
			expect(latest.traitSets[1].view?.pillar).toBe('identity');

			unmount();
		});

		it('supports keyboard navigation: arrows move, shift+arrows resize, enter/space opens block mini', () => {
			const char = makeCharacter({
				name: 'Keyboard Hero',
				view: { pageCount: 1 },
				traitSets: [
					makeTraitSet({
						name: 'Movable Set',
						view: { page: 1, place: { left: '10%', width: '40%', top: 1, height: 2 } },
						traits: [],
					}),
				],
			});

			const onSelectElement = vi.fn();
			const { container, getCharacter, unmount } = renderStatefulPageLayoutMini(char, onSelectElement);

			// Select Movable Set
			const ghost = container.querySelector('.place-mini-ghost')!;
			fireEvent.pointerDown(ghost);

			const block = container.querySelector('.place-mini-block')!;

			// Move right (ArrowRight -> +5%)
			fireEvent.keyDown(block, { key: 'ArrowRight' });
			expect(getCharacter().traitSets[0].view?.place?.left).toBe('15%');

			// Resize width (Shift+ArrowRight -> +5%)
			fireEvent.keyDown(container.querySelector('.place-mini-block')!, { key: 'ArrowRight', shiftKey: true });
			expect(getCharacter().traitSets[0].view?.place?.width).toBe('45%');

			// Move down (ArrowDown -> +1 row)
			fireEvent.keyDown(container.querySelector('.place-mini-block')!, { key: 'ArrowDown' });
			expect(getCharacter().traitSets[0].view?.place?.top).toBe(2);

			// Resize height (Shift+ArrowDown -> +1 row)
			fireEvent.keyDown(container.querySelector('.place-mini-block')!, { key: 'ArrowDown', shiftKey: true });
			expect(getCharacter().traitSets[0].view?.place?.height).toBe(3);

			// Enter selects the set in the docked editor without opening a modal
			fireEvent.keyDown(container.querySelector('.place-mini-block')!, { key: 'Enter' });
			expect(document.body.querySelector('.trait-set-mini')).toBeNull();
			expect(onSelectElement).toHaveBeenCalledWith(['traitSet', 0]);

			unmount();
		});

		it('acceptance case: stress-bearing set with track, trackLabel, block, and companion scale preserves structure through move/resize', () => {
			const stressSet = makeTraitSet({
				name: 'Attributes',
				view: {
					place: { left: '0%', top: 0, width: '50%', height: 2 },
					labels: { track: 'Stress' },
					parts: {
						name: { left: '0%', top: 0, width: '40%', height: 1 },
						trackLabel: { left: '40%', top: 0, width: '25%', height: 1 },
						track: { left: '65%', top: 0, width: '35%', height: 1 },
						block: { left: '0%', top: 1, width: '100%', height: 1 },
					},
				},
				traits: [
					{
						name: 'Physical',
						rating: { type: 'Die', value: [8] },
						traits: [{ name: 'Stress', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] } }],
					},
				],
			});

			const char = makeCharacter({
				name: 'Stress Acceptance Hero',
				view: { pageCount: 1 },
				traitSets: [stressSet],
			});

			const { container, getCharacter, unmount } = renderStatefulPageLayoutMini(char);

			// Select the stress set
			const ghost = container.querySelector('.place-mini-ghost')!;
			fireEvent.pointerDown(ghost);

			// Move set right and down via keyboard
			fireEvent.keyDown(container.querySelector('.place-mini-block')!, { key: 'ArrowRight' });
			fireEvent.keyDown(container.querySelector('.place-mini-block')!, { key: 'ArrowDown' });

			const latest = getCharacter();
			// Verify place changed correctly
			expect(latest.traitSets[0].view?.place?.left).toBe('5%');
			expect(latest.traitSets[0].view?.place?.top).toBe(1);

			// Verify stress parts and companion scale remain 100% intact
			expect(latest.traitSets[0].view?.parts?.track).toEqual({ left: '65%', top: 0, width: '35%', height: 1 });
			expect(latest.traitSets[0].view?.parts?.trackLabel).toEqual({ left: '40%', top: 0, width: '25%', height: 1 });
			expect(latest.traitSets[0].view?.parts?.block).toEqual({ left: '0%', top: 1, width: '100%', height: 1 });
			expect(latest.traitSets[0].traits[0].traits?.[0].rating?.range).toEqual([4, 6, 8, 10, 12]);

			unmount();
		});

		it('wires seamless Set Editor handoff from PageLayoutMini without modal overlay', () => {
			const char = makeCharacter({
				name: 'Handoff Hero',
				view: { pageCount: 1 },
				traitSets: [
					makeTraitSet({
						name: 'Handoff Set',
						view: { page: 1, place: { left: '0%', width: '100%', top: 0, height: 1 } },
						traits: [{ name: 'Initial Trait' }],
					}),
				],
			});

			const onSelectElement = vi.fn();
			const { container, unmount } = renderStatefulPageLayoutMini(char, onSelectElement);

			// Select the set
			const ghost = container.querySelector('.place-mini-ghost')!;
			fireEvent.pointerDown(ghost);

			// Click "Edit Set" button
			const editSetBtn = container.querySelector('.btn-open-set-editor');
			expect(editSetBtn).not.toBeNull();
			fireEvent.click(editSetBtn!);

			expect(document.body.querySelector('.trait-set-mini')).toBeNull();
			expect(onSelectElement).toHaveBeenCalledWith(['traitSet', 0]);
			expect(container.querySelector('.place-mini-block')).not.toBeNull();

			unmount();
		});
	});

	describe('Phase 3c: SVG Frames, Dynamic Positional Anchors, & Mobile Fallback', () => {
		function createStressBearingFramedSet(shape: FrameShape | Record<string, unknown> = 'ring'): TraitSet {
			return makeTraitSet({
				name: 'Attributes',
				view: {
					frame:
						typeof shape === 'string'
							? shape
							: ({ stroke: 'primary', ...shape } as TraitSet['view'] extends infer V
									? V extends { frame?: infer F }
										? F
										: never
									: never),
					labels: { track: 'Stress' },
					parts: {
						name: { left: '0%', top: 0, width: '35%', height: 1 },
						rating: { left: '35%', top: 0, width: '15%', height: 1 },
						trackLabel: { left: '50%', top: 0, width: '20%', height: 1 },
						track: { left: '70%', top: 0, width: '30%', height: 1 },
					},
				},
				traits: [
					{
						name: 'Physical',
						rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
						traits: [{ name: 'Stress', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] } }],
					},
					{
						name: 'Mental',
						rating: { type: 'Die', value: [10], range: [4, 6, 8, 10, 12] },
						traits: [{ name: 'Stress', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] } }],
					},
					{
						name: 'Social',
						rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] },
						traits: [{ name: 'Stress', rating: { type: 'Die', value: [4], range: [4, 6, 8, 10, 12] } }],
					},
				],
			});
		}

		it('1. Stress-Bearing Framed Set: renders ring frame with visible, clickable rating die and stress track in Edit, Play, and Print', async () => {
			const set = createStressBearingFramedSet('ring');
			const char = makeCharacter({ name: 'Framed Hero', traitSets: [set] });

			for (const mode of ['play', 'edit', 'print']) {
				const { container, unmount } = render(
					createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: mode }),
				);

				expect(container.querySelector('.portrait')).not.toBeNull();
				expect(container.querySelector('.ring-grid')).not.toBeNull();
				const svg = container.querySelector('.trait-set-frame-svg.frame-radial-svg');
				expect(svg).not.toBeNull();
				expect(svg?.getAttribute('aria-hidden')).toBe('true');
				expect(svg?.getAttribute('focusable')).toBe('false');

				// All 3 traits rendered in logical DOM order
				const traits = container.querySelectorAll('.ring-trait');
				expect(traits.length).toBe(3);
				expect(traits[0].textContent).toContain('Physical');
				expect(traits[1].textContent).toContain('Mental');
				expect(traits[2].textContent).toContain('Social');

				// Anchors present
				expect(traits[0].getAttribute('style')).toContain('left:');
				expect(traits[0].getAttribute('style')).toContain('top:');

				await runAxeAudit(container.firstElementChild as HTMLElement);
				unmount();
			}
		});

		it('2. Circle -> Ellipse -> Block Morph: traits preserve 0..N-1 order and internal view.parts across all three shapes', () => {
			const set = createStressBearingFramedSet('ring');
			const char = makeCharacter({ name: 'Morph Hero', traitSets: [set] });

			const { container, rerender, unmount } = render(
				createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: 'play' }),
			);

			// 1) Ring
			expect(container.querySelector('.portrait')).not.toBeNull();
			expect(container.querySelector('.ring-grid')).not.toBeNull();
			let names = Array.from(container.querySelectorAll('.ring-trait .ring-trait-name')).map((t) =>
				(t.textContent || '').trim(),
			);
			expect(names).toEqual(['Physical', 'Mental', 'Social']);

			// 2) Morph to Ellipse (ellipse without ring body renders standard list)
			const ellipseSet = makeTraitSet({
				...set,
				view: { ...set.view, frame: { shape: 'ellipse' as FrameShape, span: [0, 360], stroke: 'accent', corner: 8 } },
			});
			rerender(
				createElement(TraitSetBlock, {
					character: makeCharacter({ id: 'morph-hero', name: 'Morph Hero', traitSets: [ellipseSet] }),
					traitSetID: 0,
					submode: 'play',
				}),
			);
			expect(container.querySelector('.trait-list')).not.toBeNull();
			names = Array.from(container.querySelectorAll('.trait')).map((t) => t.getAttribute('data-trait-name') || '');
			expect(names).toEqual(['Physical', 'Mental', 'Social']);

			// 3) Morph to Block
			const blockSet = makeTraitSet({
				...set,
				view: {
					...set.view,
					border: { shape: 'block', corner: 'cut', stroke: 'primary' },
					frame: { shape: 'none', array: 'none' },
				},
			});
			rerender(
				createElement(TraitSetBlock, {
					character: makeCharacter({ id: 'morph-hero', name: 'Morph Hero', traitSets: [blockSet] }),
					traitSetID: 0,
					submode: 'play',
				}),
			);
			expect(container.querySelector('.trait-set-body-framed')).not.toBeNull();
			expect(container.querySelector('.frame-block-svg')).not.toBeNull();
			// Non-positional: portrait ring is removed, normal view.parts stack rendered
			expect(container.querySelector('.portrait')).toBeNull();
			names = Array.from(container.querySelectorAll('.trait')).map((t) => t.getAttribute('data-trait-name') || '');
			expect(names).toEqual(['Physical', 'Mental', 'Social']);

			// Parts intact
			expect(set.view?.parts?.track).toBeDefined();
			expect(set.view?.parts?.name).toBeDefined();

			unmount();
		});

		it('3. Dynamic Anchor Re-Derivation: recomputes positions dynamically on add/remove trait with zero stored anchor count in JSON', () => {
			const cfg = resolveFrame({ view: { frame: 'ring' } })!;
			expect(cfg).not.toBeNull();

			// 3 traits: 120° spacing
			const anchors3 = computeFrameAnchors(3, cfg);
			expect(anchors3.length).toBe(3);
			expect(anchors3[0].angle).toBe(0);
			expect(anchors3[1].angle).toBe(120);
			expect(anchors3[2].angle).toBe(240);

			// 4 traits: 90° spacing
			const anchors4 = computeFrameAnchors(4, cfg);
			expect(anchors4.length).toBe(4);
			expect(anchors4[0].angle).toBe(0);
			expect(anchors4[1].angle).toBe(90);
			expect(anchors4[2].angle).toBe(180);
			expect(anchors4[3].angle).toBe(270);

			// 2 traits open arc [45, 135] (1:30 to 4:30 centered at 3 o'clock)
			const arcCfg = resolveFrame({ view: { frame: { shape: 'arc', span: [45, 135] } } })!;
			const anchorsArc = computeFrameAnchors(2, arcCfg);
			expect(anchorsArc.length).toBe(2);
			expect(anchorsArc[0].angle).toBe(45);
			expect(anchorsArc[1].angle).toBe(135);
		});

		it('4. Bare-Path Section Line (border shape: "line"): renders crisp SVG section divider across Edit, Play, and Print', () => {
			const lineSet = makeTraitSet({
				name: 'Divider Section',
				view: { border: { shape: 'line', stroke: 'accent' } },
				traits: [{ name: 'Followup Trait' }],
			});
			const char = makeCharacter({ name: 'Line Hero', traitSets: [lineSet] });

			for (const mode of ['play', 'edit', 'print']) {
				const { container, unmount } = render(
					createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: mode }),
				);

				const lineSvg = container.querySelector('.trait-set-frame-svg.frame-line-svg');
				expect(lineSvg).not.toBeNull();
				expect(lineSvg?.getAttribute('viewBox')).toBe('0 0 100 12');
				expect(lineSvg?.getAttribute('preserveAspectRatio')).toBe('none');
				expect(lineSvg?.querySelector('path')?.getAttribute('d')).toBe('M 0,6 L 100,6');

				// Content guarantee: header and trait still render
				expect(container.querySelector('.trait-set-header')).not.toBeNull();
				expect(container.querySelector('.trait-set-header-name')?.textContent).toBe('Divider Section');
				expect(container.querySelector('.trait')).not.toBeNull();
				unmount();
			}
		});

		it('5. Mobile Forced-Off & User Toggled-Off Fallback (Zero Overspill): turns off radial frame cleanly to view.parts stack', () => {
			const set = createStressBearingFramedSet('ring');
			const char = makeCharacter({ name: 'Fallback Hero', traitSets: [set] });

			const { container, rerender, unmount } = render(
				createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: 'play' }),
			);

			expect(container.querySelector('.portrait')).not.toBeNull();
			expect(container.querySelector('.frame-radial-svg')).not.toBeNull();

			// 1. User selects "none" (or deletes frame in editor): turns frame off cleanly to view.parts
			const unframedSet = structuredClone(set);
			if (unframedSet.view) delete unframedSet.view.frame;
			rerender(
				createElement(TraitSetBlock, {
					character: makeCharacter({ id: 'fallback-hero', name: 'Fallback Hero', traitSets: [unframedSet] }),
					traitSetID: 0,
					submode: 'play',
				}),
			);
			expect(container.querySelector('.portrait')).toBeNull();
			expect(container.querySelector('.frame-radial-svg')).toBeNull();

			// Traits still render stacked with stress track intact
			const traits = container.querySelectorAll('.trait');
			expect(traits.length).toBe(3);
			expect(container.querySelectorAll('.attached-stress-track').length).toBe(3);

			// 2. User re-enables frame: restores frame cleanly
			const reframedSet = structuredClone(set);
			if (reframedSet.view) reframedSet.view.frame = { shape: 'ring', span: [0, 360] };
			rerender(
				createElement(TraitSetBlock, {
					character: makeCharacter({ id: 'fallback-hero', name: 'Fallback Hero', traitSets: [reframedSet] }),
					traitSetID: 0,
					submode: 'play',
				}),
			);
			expect(container.querySelector('.portrait')).not.toBeNull();
			expect(container.querySelector('.frame-radial-svg')).not.toBeNull();

			unmount();
		});

		it('6. A11y & Sparse JSON Compliance: SVG contains zero text, DOM order is 0..N-1, and JSON is terse', async () => {
			const set = createStressBearingFramedSet({ shape: 'ring', span: [0, 360], stroke: 'primary', corner: 8 });
			const char = makeCharacter({ name: 'A11y Hero', traitSets: [set] });

			const { container, unmount } = render(
				createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: 'play' }),
			);

			const svg = container.querySelector('.trait-set-frame-svg');
			expect(svg).not.toBeNull();
			// Zero SVG <text> or <textPath> nodes!
			expect(svg?.querySelector('text')).toBeNull();
			expect(svg?.querySelector('textPath')).toBeNull();
			expect(svg?.getAttribute('aria-hidden')).toBe('true');

			// DOM order strictly 0..N-1
			const traitElements = container.querySelectorAll('.ring-trait');
			expect(traitElements[0].textContent).toContain('Physical');
			expect(traitElements[1].textContent).toContain('Mental');
			expect(traitElements[2].textContent).toContain('Social');

			// Terse JSON compliance: no internal coordinates or IDs stored in JSON
			const cloned = structuredClone(set) as unknown as {
				view: { frame: Record<string, unknown> };
			};
			expect(cloned.view.frame).toEqual({ shape: 'ring', span: [0, 360], stroke: 'primary', corner: 8 });
			expect(cloned.view.frame.anchors).toBeUndefined();
			expect(cloned.view.frame.count).toBeUndefined();

			await runAxeAudit(container.firstElementChild as HTMLElement);
			unmount();
		});

		it('7. Frame = Arc fan-out distribution on PortraitRing & radial stroke arc', () => {
			const arcSet = makeTraitSet({
				name: 'Roles',
				view: {
					frame: { shape: 'circle', array: 'arc', span: [45, 135], traitsSpan: [45, 135] },
					ratingDisplay: 'rating',
				},
				traits: [
					{ name: 'Commander', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] } },
					{ name: 'Engineer', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] } },
					{ name: 'Navigator', rating: { type: 'Die', value: [10], range: [4, 6, 8, 10, 12] } },
				],
			});
			const char = makeCharacter({ name: 'Arc Hero', traitSets: [arcSet] });

			const { container, unmount } = render(
				createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: 'play' }),
			);

			// Portrait hub & radial arc rendered on PortraitRing
			expect(container.querySelector('.portrait.portrait-shape-circle')).not.toBeNull();
			expect(container.querySelector('.ring-grid')).not.toBeNull();
			const svg = container.querySelector('.trait-set-frame-svg.frame-radial-svg');
			expect(svg).not.toBeNull();
			const pathD = svg?.querySelector('path')?.getAttribute('d') || '';
			// Open arc path: M ... A ... with no Z (not closed circle)
			expect(pathD).toMatch(/^M [\d.]+,\s*[\d.]+ A /);
			expect(pathD.endsWith('Z')).toBe(false);

			// Radial traits render inside PortraitRing with die buttons
			const ringTraits = Array.from(container.querySelectorAll('.ring-trait'));
			expect(ringTraits.length).toBe(3);
			expect(ringTraits.map((t) => (t.querySelector('.ring-trait-name')?.textContent || '').trim())).toEqual([
				'Commander',
				'Engineer',
				'Navigator',
			]);
			for (const rt of ringTraits) {
				expect(rt.querySelectorAll('.ring-trait-inner[role="button"]').length).toBe(1);
				expect(rt.querySelector('svg.diecon')).not.toBeNull();
			}

			unmount();
		});
	});

	describe('Phase 4: Unified Set & Subtrait Editor (Rule of 3)', () => {
		it('renders identity (name line 1, description line 2) and unified rating types in TraitEditor for a subtrait', () => {
			const char = makeCharacter({
				name: 'Test Hero',
				traitSets: [
					makeTraitSet({
						name: 'Skills',
						traits: [
							{
								name: 'Combat',
								traits: [{ name: 'Swords', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] } }],
							},
						],
					}),
				],
			});

			const { container, getCharacter, unmount } = renderStatefulTraitEditor(char, {
				traitSetID: 0,
				traitID: 0,
				subtraitID: 0,
				traitPath: [0, 0],
				open: true,
				submode: 'edit',
			});

			// 1. Identity order (Trait Name in field 0, Description in field 1)
			const fields = container.querySelectorAll('.editor-field');
			expect(fields.length).toBeGreaterThanOrEqual(2);
			expect(fields[0].querySelector('input[name="traitName"]')).not.toBeNull();
			expect(fields[1].querySelector('textarea[name="traitDescription"]')).not.toBeNull();

			// 2. Rating type picker
			const typeButtons = Array.from(container.querySelectorAll('.editor-group-btn'));
			const buttonTexts = typeButtons.map((b) => b.textContent || '');
			expect(buttonTexts).toContain('Die');
			expect(buttonTexts).toContain('Dice');
			expect(buttonTexts).toContain('Counter');
			expect(buttonTexts).toContain('Pip');

			// 3. Switch to Pip (statement / questioned)
			const pipBtn = typeButtons.find((b) => b.textContent === 'Pip');
			expect(pipBtn).toBeDefined();
			fireEvent.click(pipBtn!);
			expect(getCharacter().traitSets[0].traits[0].traits?.[0].rating?.type).toBe('Pip');

			unmount();
		});

		it('derives counter column presence structurally from Counter rating traits without set flags', () => {
			const char = makeCharacter({
				name: 'Counter Hero',
				traitSets: [
					makeTraitSet({
						name: 'Badges',
						view: { style: { body: 'die-rows' } },
						traits: [
							{
								name: 'XP Badge',
								rating: { type: 'Counter', value: [5], range: [0, 20] },
							},
						],
					}),
				],
			});

			const { container, unmount } = render(
				createElement(TraitSetBlock, {
					character: char,
					traitSetID: 0,
					submode: 'play',
				}),
			);

			// Has counter column rendered structurally
			expect(container.querySelector('.die-row-counter')).not.toBeNull();
			unmount();
		});

		it('warns before rating-type change when child traits exist and confirms switch', () => {
			const char = makeCharacter({
				name: 'Complex Trait Hero',
				traitSets: [
					makeTraitSet({
						name: 'Powers',
						traits: [
							{
								name: 'Sorcery',
								traits: [
									{
										name: 'Spell',
										rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
										traits: [
											{
												name: 'Subordinate FX',
												rating: { type: 'Die', value: [6] },
											},
										],
									},
								],
							},
						],
					}),
				],
			});

			const { container, getCharacter, unmount } = renderStatefulTraitEditor(char, {
				traitSetID: 0,
				traitID: 0,
				subtraitID: 0,
				traitPath: [0, 0],
				open: true,
				submode: 'edit',
			});

			const typeButtons = Array.from(container.querySelectorAll('.editor-group-btn'));
			const counterBtn = typeButtons.find((b) => b.textContent === 'Counter');
			expect(counterBtn).toBeDefined();

			// Click Counter -> warning banner displayed
			fireEvent.click(counterBtn!);
			expect(container.querySelector('.editor-warning-banner')).not.toBeNull();
			expect(getCharacter().traitSets[0].traits[0].traits?.[0].rating?.type).toBe('Die');

			// Click Confirm in warning banner -> switches type to Counter
			const confirmBtn = container.querySelector('.btn-warning-confirm');
			expect(confirmBtn).not.toBeNull();
			fireEvent.click(confirmBtn!);
			expect(getCharacter().traitSets[0].traits[0].traits?.[0].rating?.type).toBe('Counter');

			unmount();
		});

		it('supports statement child trait in Play mode with read-only name and interactive pip toggle', () => {
			const char = makeCharacter({
				name: 'Statement Hero',
				traitSets: [
					makeTraitSet({
						name: 'Distinctions',
						traits: [
							{
								name: 'Bounty Hunter',
								traits: [
									{
										name: 'I always get my bounty.',
										rating: { type: 'Pip', value: [false] },
									},
								],
							},
						],
					}),
				],
			});

			const { container, getCharacter, unmount } = renderStatefulTraitEditor(char, {
				traitSetID: 0,
				traitID: 0,
				subtraitID: 0,
				traitPath: [0, 0],
				open: true,
				submode: 'play',
			});

			// In Play mode, name is rendered read-only
			expect(container.querySelector('.editor-readonly-title')).not.toBeNull();
			expect(container.querySelector('input[name="traitName"]')).toBeNull();

			// Pip bubble is interactive and toggles questioned state
			const pipWrap = container.querySelector('.pip-bubble-wrap');
			expect(pipWrap).not.toBeNull();
			expect(pipWrap?.getAttribute('aria-checked')).toBe('false');

			fireEvent.click(pipWrap!);
			expect((getCharacter().traitSets[0].traits[0].traits?.[0].rating?.value as unknown[])?.[0]).toBe(true);

			unmount();
		});

		it('renders [OUT] toggle chip in the scale row and updates out state', () => {
			const char = makeCharacter({
				name: 'Out Hero',
				traitSets: [
					makeTraitSet({
						name: 'Stress',
						view: { style: { body: 'die-track' }, parts: { track: true } as unknown as Record<string, never> },
						traits: [{ name: 'Physical', rating: { type: 'Die', value: [6] } }],
					}),
				],
			});

			const { container, unmount } = renderStatefulTraitSetEditor(char, {
				traitSetID: 0,
			});

			const outChip = container.querySelector('.rating-scale-chip-out');
			expect(outChip).not.toBeNull();
			expect(outChip?.textContent).toContain('OUT');

			// Click [OUT] -> toggles outIndicator
			fireEvent.click(outChip!);
			expect(container.querySelector('.rating-scale-chip-out')?.classList.contains('active')).toBe(true);

			unmount();
		});

		it('creates a subtrait from set editor, drills into TraitEditor with breadcrumb, and surfaces subtrait parts on parent mini', () => {
			const char = makeCharacter({
				name: 'Subtrait Hero',
				traitSets: [
					makeTraitSet({
						name: 'Attributes',
						noun: 'Attribute',
						view: {},
						traits: [
							{ name: 'Agility', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] }, traits: [] },
							{ name: 'Brawn', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] }, traits: [] },
						],
					}),
				],
			});

			// 1. Set editor offers "Create subtrait" (no SUBTRAIT SCALE or ATTACHED TRACK)
			const onSelectElement = vi.fn();
			const setEditor = renderStatefulTraitSetEditor(char, {
				traitSetID: 0,
				onSelectElement,
			});
			expect(setEditor.container.textContent).not.toContain('Subtrait scale');
			expect(setEditor.container.textContent).not.toContain('Attached track');

			const createSubBtn = Array.from(setEditor.container.querySelectorAll('button.editor-button')).find((b) =>
				(b.textContent || '').includes('Create subtrait'),
			);
			expect(createSubBtn).toBeDefined();
			fireEvent.click(createSubBtn!);

			expect(onSelectElement).toHaveBeenCalled();
			expect(onSelectElement.mock.calls[0][0]).toEqual(['subtrait', 0, 0, 0]);
			const updatedChar = setEditor.getCharacter();
			expect(characterCurioFunctions.hasTrackPart(updatedChar.traitSets[0])).toBe(true);
			setEditor.unmount();

			// 2. StudioPanel drills down into TraitEditor with breadcrumb "Sheet › Attributes › Track"
			const studio = render(
				createElement(StudioPanel, {
					character: updatedChar,
					editing: ['subtrait', 0, 0, 0],
					submode: 'edit',
					renderProperties: (ctx: StudioPropertiesContext) =>
						createElement(TraitEditor, {
							character: updatedChar,
							traitSetID: ctx.traitSetID,
							traitID: ctx.traitID,
							subtraitID: ctx.subtraitID,
							traitPath: ctx.traitPath,
							isSetSubtrait: ctx.editingType === 'subtrait',
							submode: 'edit',
							open: true,
							onUpdateCharacter: vi.fn(),
						}),
				}),
			);
			const crumbText = studio.container.querySelector('.studio-breadcrumb')?.textContent || '';
			expect(crumbText).toContain('Attributes');
			expect(crumbText).toContain('Track');
			expect(crumbText).not.toContain('Subtrait Track');
			expect(studio.container.querySelector('aside.editor')).not.toBeNull();
			studio.unmount();

			// 3. Parent's mini surfaces both parent's parts and subtraits' parts labelled by owner trait
			const mini = render(
				createElement(TraitSetMini, {
					initialSet: {
						id: 'values',
						name: 'Values',
						noun: 'Value',
						view: { labels: { track: 'Stress' } },
						traits: [
							{
								name: 'Justice',
								rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
								traits: [
									{ name: 'Stress', noun: 'Stress', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] } },
									{ name: 'Statement', noun: 'Statement', rating: { type: 'Pip', value: [false] } },
								],
							},
						],
					} as unknown as TraitSet,
				}),
			);

			const namePart = mini.container.querySelector('[data-grid-part="name"]');
			const ratingPart = mini.container.querySelector('[data-grid-part="rating"]');
			const trackPart = mini.container.querySelector('[data-grid-part="track"]');
			const statementPipPart = mini.container.querySelector('[data-grid-part="child:Statement:rating"]');

			expect(namePart).not.toBeNull();
			expect(namePart?.getAttribute('data-part-owner')).toBe('Value');
			expect(namePart?.textContent).toContain('Value · Name');

			expect(ratingPart).not.toBeNull();
			expect(ratingPart?.getAttribute('data-part-owner')).toBe('Value');
			expect(ratingPart?.textContent).toContain('Value · Rating');

			expect(trackPart).not.toBeNull();
			expect(trackPart?.getAttribute('data-part-owner')).toBe('Stress');
			expect(trackPart?.textContent).toContain('Stress · Rating');

			expect(statementPipPart).not.toBeNull();
			expect(statementPipPart?.getAttribute('data-part-owner')).toBe('Statement');
			expect(statementPipPart?.textContent).toContain('Statement · Rating');

			mini.unmount();
		});

		it('supports multiple subtraits with drill-in buttons, Noun vs Trait Name labels, and 3-level recursion cap', () => {
			const char = makeCharacter({
				name: 'Recursive Hero',
				traitSets: [
					makeTraitSet({
						name: 'Attributes',
						noun: 'Attribute',
						view: {},
						traits: [
							{
								name: 'Agility',
								rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
								traits: [
									{
										name: 'Stress',
										noun: 'Stress',
										rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] },
										traits: [],
									},
								],
							},
						],
					}),
				],
			});

			// 1. Set editor lists existing subtrait drill-in button AND Create subtrait button for adding more
			const setEditor = renderStatefulTraitSetEditor(char, { traitSetID: 0 });
			const drillBtns = setEditor.container.querySelectorAll('.editor-subtrait-drill');
			expect(drillBtns.length).toBe(1);
			expect(drillBtns[0].textContent).toContain('Stress');

			const createSubBtn = Array.from(setEditor.container.querySelectorAll('button.editor-button')).find((b) =>
				(b.textContent || '').includes('Create subtrait'),
			);
			expect(createSubBtn).toBeDefined();
			fireEvent.click(createSubBtn!);
			const charAfterAdd = setEditor.getCharacter();
			expect(charAfterAdd.traitSets[0].traits[0].traits?.length).toBe(2);
			expect(charAfterAdd.traitSets[0].traits[0].traits?.[1].noun).toBe('Subtrait 2');
			setEditor.unmount();

			// 2. Set-level drilldown uses "Noun" label; instance drilldown uses "Trait Name" label
			const setSubEditor = render(
				createElement(TraitEditor, {
					character: charAfterAdd,
					traitSetID: 0,
					traitID: 0,
					subtraitID: 0,
					traitPath: [0, 0],
					isSetSubtrait: true,
					open: true,
					submode: 'edit',
					onUpdateCharacter: vi.fn(),
				}),
			);
			expect(setSubEditor.container.querySelector('label[for="trait-name-0"]')?.textContent).toBe('Noun');
			setSubEditor.unmount();

			const onSelectLevel2 = vi.fn();
			const instanceSubEditor = renderStatefulTraitEditor(charAfterAdd, {
				traitSetID: 0,
				traitID: 0,
				subtraitID: 0,
				traitPath: [0, 0],
				isSetSubtrait: false,
				open: true,
				submode: 'edit',
				onSelectElement: onSelectLevel2,
			});
			expect(instanceSubEditor.container.querySelector('label[for="trait-name-0"]')?.textContent).toBe('Trait Name');

			// 3. Level 2 (Child) allows creating a Level 3 (Grandchild) subtrait and drills into ['trait', 0, 0, 0, 0]
			const lvl2CreateBtn = Array.from(instanceSubEditor.container.querySelectorAll('button.editor-button')).find((b) =>
				(b.textContent || '').includes('Create subtrait'),
			) as HTMLButtonElement | undefined;
			expect(lvl2CreateBtn).toBeDefined();
			expect(lvl2CreateBtn?.disabled).toBe(false);
			fireEvent.click(lvl2CreateBtn!);
			expect(onSelectLevel2).toHaveBeenCalledWith(['trait', 0, 0, 0, 0]);
			const charLvl3 = instanceSubEditor.getCharacter();
			instanceSubEditor.unmount();

			// 4. Level 3 (Grandchild) disables the "Create subtrait" button and StudioPanel renders 3-level breadcrumb
			const studioLvl3 = render(
				createElement(StudioPanel, {
					character: charLvl3,
					editing: ['trait', 0, 0, 0, 0],
					submode: 'edit',
					renderProperties: (ctx: StudioPropertiesContext) =>
						createElement(TraitEditor, {
							character: charLvl3,
							traitSetID: ctx.traitSetID,
							traitID: ctx.traitID,
							subtraitID: ctx.subtraitID,
							traitPath: ctx.traitPath,
							isSetSubtrait: ctx.editingType === 'subtrait',
							submode: 'edit',
							open: true,
							onUpdateCharacter: vi.fn(),
						}),
				}),
			);
			const crumbText = studioLvl3.container.querySelector('.studio-breadcrumb')?.textContent || '';
			expect(crumbText).toContain('Attributes');
			expect(crumbText).toContain('Agility');
			expect(crumbText).toContain('Stress');
			expect(crumbText).toContain('New subtrait');

			const lvl3CreateBtn = Array.from(studioLvl3.container.querySelectorAll('button.editor-button')).find((b) =>
				(b.textContent || '').includes('Create subtrait'),
			) as HTMLButtonElement | undefined;
			expect(lvl3CreateBtn).toBeDefined();
			expect(lvl3CreateBtn?.disabled).toBe(true);
			studioLvl3.unmount();
		});

		it('mirrors Range with OUT chip, applies range across the set automatically, and wires Attributes (4 rows) and Values (4 parts) in Section Layout mini', async () => {
			const char = structuredClone(VANGUARD_FRAME_SHOWCASE.character);

			// 1. Subtrait editor mirrors Range with OUT chip, inline Pool/Spendable, no Apply-to-all button, and auto-syncs range across set
			const subEditor = renderStatefulTraitEditor(char, {
				traitSetID: 0, // Attributes
				traitID: 0,
				subtraitID: 0, // Stress
				traitPath: [0, 0],
				isSetSubtrait: true,
				open: true,
				submode: 'edit',
			});
			expect(subEditor.container.textContent).not.toContain('Apply to all');
			const outChip = subEditor.container.querySelector('.rating-scale-chip-out');
			expect(outChip).not.toBeNull();
			fireEvent.click(outChip!);
			const syncedChar = subEditor.getCharacter();
			expect(syncedChar.traitSets[0].traits[0].traits?.[0].rating?.out).toBe(true);
			expect(syncedChar.traitSets[0].traits[4].traits?.[0].rating?.out).toBe(true);
			subEditor.unmount();

			// 2. Attributes Section Layout mini renders 4 stacked rows (Attribute · Name, Attribute · Rating, Stress · Label, Stress · Rating) with no Subtrait · Subtraits
			const attrEditor = render(
				createElement(TraitSetEditor, { character: char, traitSetID: 0, onUpdateCharacter: vi.fn() }),
			);
			const attrBoxes = Array.from(attrEditor.container.querySelectorAll('.row-mini-box'));
			expect(attrBoxes.length).toBe(4);
			expect(attrBoxes.map((b) => b.querySelector('.row-mini-name')?.textContent || '')).toEqual([
				'Attribute · Name',
				'Attribute · Rating',
				'Stress · Label',
				'Stress · Rating',
			]);
			attrEditor.unmount();

			// 3. Values Section Layout mini renders 4 parts (Value · Name, Statement · Rating, Value · Rating, Statement · Label)
			const valEditor = render(
				createElement(TraitSetEditor, { character: char, traitSetID: 4, onUpdateCharacter: vi.fn() }),
			);
			const valBoxes = Array.from(valEditor.container.querySelectorAll('.row-mini-box'));
			expect(valBoxes.length).toBe(4);
			const valNames = valBoxes.map((b) => b.querySelector('.row-mini-name')?.textContent || '');
			expect(valNames).toContain('Value · Name');
			expect(valNames).toContain('Statement · Rating');
			expect(valNames).toContain('Value · Rating');
			expect(valNames).toContain('Statement · Label');
			valEditor.unmount();

			// 4. Mini editor supports bottom header, removing header, and removing any trait element
			const distChar = makeCharacter({
				name: 'Tester',
				traitSets: [
					makeTraitSet({
						name: 'Distinctions',
						noun: 'Distinction',
						view: { header: 'top', headerAlign: 'center' },
						traits: [{ name: 'Clever', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] } }],
					}),
				],
			});
			const distEditor = renderStatefulTraitSetEditor(distChar, { traitSetID: 0 });
			// Set Header Bottom Bar updates row-mini to render header below body
			const bottomBtn = distEditor.container.querySelector('button[title="Bottom bar header"]');
			expect(bottomBtn).not.toBeNull();
			fireEvent.click(bottomBtn!);
			expect(distEditor.getCharacter().traitSets[0].view?.header).toBe('bottom');
			expect(distEditor.container.querySelector('.row-mini-headerbar-bottom')).not.toBeNull();

			// Remove header via row-mini remove button -> header = 'none', renders + Header restore button
			const removeHeaderBtn = distEditor.container.querySelector('.row-mini-header-remove');
			expect(removeHeaderBtn).not.toBeNull();
			fireEvent.click(removeHeaderBtn!);
			expect(distEditor.getCharacter().traitSets[0].view?.header).toBe('none');
			expect(distEditor.container.querySelector('.row-mini-headerbox')).toBeNull();
			expect(distEditor.container.querySelector('.row-mini-restore-header')).not.toBeNull();

			// TraitSetBlock hides .trait-set-header when header === 'none'
			const hiddenHeaderBlock = render(
				createElement(TraitSetBlock, {
					character: distEditor.getCharacter(),
					traitSetID: 0,
					submode: 'play',
				}),
			);
			expect(hiddenHeaderBlock.container.querySelector('.trait-set-header')).toBeNull();
			hiddenHeaderBlock.unmount();

			// Remove every trait element from row-mini one by one down to 0
			let miniRemovers = distEditor.container.querySelectorAll('.row-mini-box .row-mini-remove');
			expect(miniRemovers.length).toBe(2);
			fireEvent.click(miniRemovers[1]);
			expect(distEditor.container.querySelectorAll('.row-mini-box').length).toBe(1);
			miniRemovers = distEditor.container.querySelectorAll('.row-mini-box .row-mini-remove');
			fireEvent.click(miniRemovers[0]);
			expect(distEditor.container.querySelectorAll('.row-mini-box').length).toBe(0);
			expect(distEditor.getCharacter().traitSets[0].view?.parts).toEqual({});
			distEditor.unmount();

			// 5. Card Builder modal also supports bottom header, none header, and removing all parts
			const modalMini = render(
				createElement(TraitSetMini, {
					initialSet: { id: 'dist', name: 'Distinctions', noun: 'Distinction', traits: [] } as unknown as TraitSet,
				}),
			);
			const modalBottomBtn = modalMini.container.querySelector('button[title="Bottom bar header"]');
			expect(modalBottomBtn).not.toBeNull();
			expect(modalMini.container.querySelector('.row-mini-header-remove')).not.toBeNull();
			fireEvent.click(modalBottomBtn!);
			expect(modalMini.container.querySelector('.trait-set.trait-set-header-bottom')).not.toBeNull();
			const noneHeaderBtn = modalMini.container.querySelector('.row-mini-header-remove');
			expect(noneHeaderBtn).not.toBeNull();
			fireEvent.click(noneHeaderBtn!);
			expect(modalMini.container.querySelector('.trait-set-header')).toBeNull();

			let modalRemovers = modalMini.container.querySelectorAll('.row-mini-box .row-mini-remove');
			expect(modalRemovers.length).toBe(2);
			fireEvent.click(modalRemovers[1]);
			expect(modalMini.container.querySelectorAll('.row-mini-box').length).toBe(1);
			modalRemovers = modalMini.container.querySelectorAll('.row-mini-box .row-mini-remove');
			fireEvent.click(modalRemovers[0]);
			expect(modalMini.container.querySelectorAll('.row-mini-box').length).toBe(0);
			modalMini.unmount();

			// 6. Image block shows a resizable Image box in the section mini and applies stored width/height
			const imgChar = makeCharacter({
				name: 'Tester',
				traitSets: [
					makeTraitSet({
						name: 'Art',
						view: {
							style: { body: 'image' },
							imageConfig: { url: 'x.png', width: '50%', height: '180px' },
						},
						traits: [],
					}),
				],
			});
			const imgEditor = render(
				createElement(TraitSetEditor, { character: imgChar, traitSetID: 0, onUpdateCharacter: vi.fn() }),
			);
			expect(imgEditor.container.querySelector('.row-mini-imagebox')).not.toBeNull();
			expect(imgEditor.container.querySelector('.row-mini-imagebox')?.getAttribute('style')).toContain('width: 50%');
			expect(imgEditor.container.querySelector('.row-mini-imagebox')?.getAttribute('style')).toContain('height: 180px');
			imgEditor.unmount();
			const imgBlock = render(createElement(TraitSetBlock, { character: imgChar, traitSetID: 0, submode: 'play' }));
			expect(imgBlock.container.querySelector('.image-set-container')?.getAttribute('style')).toContain('width: 50%');
			imgBlock.unmount();

			// 6b. Border: Line preserves the Image set graphic and passes axe-core in edit & play
			const imgLineChar = makeCharacter({
				name: 'Tester',
				traitSets: [
					makeTraitSet({
						name: 'Art',
						view: {
							style: { body: 'image' },
							border: { shape: 'line', stroke: '2px', color: 'primary' },
							imageConfig: { url: 'x.png', height: 180 },
						},
						traits: [],
					}),
				],
			});
			for (const submode of ['edit', 'play'] as const) {
				const lineBlock = render(
					createElement(TraitSetBlock, { character: imgLineChar, traitSetID: 0, submode, editing: [] }),
				);
				expect(lineBlock.container.querySelector('.frame-line-svg')).not.toBeNull();
				expect(lineBlock.container.querySelector('.image-set-container')).not.toBeNull();
				expect(lineBlock.container.querySelector('.image-set-graphic')).not.toBeNull();
				await runAxeAudit(lineBlock.container.firstElementChild as HTMLElement);
				lineBlock.unmount();
			}

			// 6c. Image set hosts trait parts & traits with Background/Above/Below layering in editor & sheet
			const imgOverlayChar = makeCharacter({
				name: 'Tester',
				traitSets: [
					makeTraitSet({
						name: 'Backdrop',
						noun: 'Trait',
						view: {
							style: { body: 'image' },
							imageConfig: { url: 'x.png', width: '50%', height: '180px' },
						},
						traits: [],
					}),
				],
			});
			const imgOverlayEditor = renderStatefulTraitSetEditor(imgOverlayChar, { traitSetID: 0 });
			expect(imgOverlayEditor.container.querySelector('.row-mini-parts-bar')).not.toBeNull();
			const chipByLabel = (label: string) =>
				Array.from(imgOverlayEditor.container.querySelectorAll('.row-mini-part-chip')).find((b) =>
					(b.textContent || '').includes(label),
				);
			fireEvent.click(chipByLabel('Name')!);
			fireEvent.click(chipByLabel('Rating')!);
			expect(imgOverlayEditor.getCharacter().traitSets[0].view?.parts).toHaveProperty('name');
			expect(imgOverlayEditor.getCharacter().traitSets[0].view?.parts).toHaveProperty('rating');
			expect(imgOverlayEditor.container.querySelector('.row-mini-imagebox')).not.toBeNull();
			expect(imgOverlayEditor.container.querySelector('.row-mini-over-image .row-mini-box')).not.toBeNull();
			const layerBtn = (label: string) =>
				Array.from(imgOverlayEditor.container.querySelectorAll('.editor-group-btn')).find(
					(b) => (b.textContent || '').trim() === label,
				);
			fireEvent.click(layerBtn('Above')!);
			expect(imgOverlayEditor.getCharacter().traitSets[0].view?.imageConfig?.layout).toBe('above');
			expect(imgOverlayEditor.container.querySelector('.image-mini-layout-above')).not.toBeNull();
			fireEvent.click(layerBtn('Below')!);
			expect(imgOverlayEditor.getCharacter().traitSets[0].view?.imageConfig?.layout).toBe('below');
			expect(imgOverlayEditor.container.querySelector('.image-mini-layout-below')).not.toBeNull();
			fireEvent.click(layerBtn('Background')!);
			expect(imgOverlayEditor.getCharacter().traitSets[0].view?.imageConfig?.layout).toBeUndefined();
			expect(imgOverlayEditor.container.querySelector('.image-mini-layout-overlay')).not.toBeNull();
			expect(layerBtn('Background')!.getAttribute('aria-pressed')).toBe('true');
			await runAxeAudit(imgOverlayEditor.container.firstElementChild as HTMLElement);
			const overlayCharForBlock = structuredClone(imgOverlayEditor.getCharacter());
			imgOverlayEditor.unmount();

			overlayCharForBlock.traitSets[0].traits.push({
				name: 'Vanguard',
				rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
				traits: [],
				tags: [],
				description: '',
			});
			for (const submode of ['edit', 'play'] as const) {
				const onAddDieToRoller = vi.fn();
				const overlayBlock = render(
					createElement(TraitSetBlock, {
						character: overlayCharForBlock,
						traitSetID: 0,
						submode,
						editing: [],
						onAddDieToRoller,
					}),
				);
				expect(overlayBlock.container.querySelector('.image-set-container.has-overlay-traits')).not.toBeNull();
				expect(overlayBlock.container.querySelector('.image-set-graphic')).not.toBeNull();
				expect(overlayBlock.container.querySelector('.image-set-overlay-traits .trait-parts')).not.toBeNull();
				if (submode === 'play') {
					const dieBtn = overlayBlock.container.querySelector(
						'.image-set-overlay-traits .trait-part-rating [role="button"][aria-label*="Stage d8"]',
					);
					expect(dieBtn).not.toBeNull();
					fireEvent.click(dieBtn!);
					expect(onAddDieToRoller).toHaveBeenCalledTimes(1);
				}
				await runAxeAudit(overlayBlock.container.firstElementChild as HTMLElement);
				overlayBlock.unmount();
			}

			// 7. Ring set with no stored parts previews name and rating inline, as it renders
			const ringChar = makeCharacter({
				name: 'Tester',
				traitSets: [
					makeTraitSet({
						name: 'Ring Set',
						noun: 'Distinction',
						view: { frame: { shape: 'ring' } },
						traits: [{ name: 'A', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] } }],
					}),
				],
			});
			const ringEditor = render(
				createElement(TraitSetEditor, { character: ringChar, traitSetID: 0, onUpdateCharacter: vi.fn() }),
			);
			const ringBoxes = ringEditor.container.querySelectorAll('.row-mini-box');
			expect(ringBoxes.length).toBe(2);
			const rowOf = (b: Element) => (b.getAttribute('style') || '').match(/grid-row: (\d+)/)?.[1];
			expect(rowOf(ringBoxes[0])).toBe(rowOf(ringBoxes[1]));
			ringEditor.unmount();
		});

		it('renders Vanguard Values statement with zero duplication, places pip and box in dynamic grid cells, and renders Library card hero traits in 3 o clock arc distribution', () => {
			const char = structuredClone(VANGUARD_FRAME_SHOWCASE.character);

			// 1. Mount Values set: zero duplicate statements, pip in child:Statement:rating, box in child:Statement:label
			const valuesWrapper = renderStatefulTraitSetBlock(char, {
				traitSetID: 4, // Values
				submode: 'edit',
				editing: [],
			});

			const dutyRow = valuesWrapper.container.querySelector('.trait[data-trait-name="Duty"]');
			expect(dutyRow).not.toBeNull();

			// Exactly one occurrence of the statement text
			const textMatches = (dutyRow?.textContent || '').match(/The crew comes home before the cargo\./g);
			expect(textMatches?.length).toBe(1);

			// Statement pip is in child:Statement:rating cell, not in name cell
			const pipInRatingCell = dutyRow?.querySelector('.trait-part-child-Statement-rating .pip');
			expect(pipInRatingCell).not.toBeNull();
			const pipInNameCell = dutyRow?.querySelector('.trait-part-name .pip');
			expect(pipInNameCell).toBeNull();

			// Clicking pip toggles questioned state
			expect((valuesWrapper.getCharacter().traitSets[4].traits[0].traits?.[0].rating?.value as unknown[])?.[0]).toBe(
				false,
			);
			fireEvent.click(pipInRatingCell!);
			expect((valuesWrapper.getCharacter().traitSets[4].traits[0].traits?.[0].rating?.value as unknown[])?.[0]).toBe(
				true,
			);

			// Statement box is in child:Statement:label cell, not in name cell
			const boxInLabelCell = valuesWrapper.container.querySelector(
				'.trait[data-trait-name="Duty"] .trait-part-child-Statement-label .trait-pip-box',
			);
			expect(boxInLabelCell).not.toBeNull();
			const boxInNameCell = valuesWrapper.container.querySelector(
				'.trait[data-trait-name="Duty"] .trait-part-name .trait-pip-box',
			);
			expect(boxInNameCell).toBeNull();

			valuesWrapper.unmount();

			// 2. Library card hero: arc distribution at 3 o'clock (1:30, 3:00, 4:30)
			const mockLibraryTmpl = {
				id: 'snowfall',
				title: 'Snowfall Initiative',
				subtitle: 'Cold War Espionage',
				listing: {
					image: 'data:image/png;base64,mock',
					setting: 'd10',
					complexity: 'd8',
					prep: 'd8',
				},
			};
			const ringChar = {
				name: mockLibraryTmpl.title,
				portrait: { url: mockLibraryTmpl.listing.image },
				traitSets: [
					{
						id: 'ratings',
						name: 'Ratings',
						traits: [
							{ name: 'Setting', rating: { type: 'Die', value: [10] }, dice: [] },
							{ name: 'Prep', rating: { type: 'Die', value: [8] }, dice: [] },
							{ name: 'Complexity', rating: { type: 'Die', value: [8] }, dice: [] },
						],
					},
				],
			};

			const ringWrapper = render(
				createElement(PortraitRing, {
					character: ringChar,
					editing: [],
					ringTraitID: 0,
				}),
			);

			const ringTraits = ringWrapper.container.querySelectorAll('.ring-trait');
			expect(ringTraits.length).toBe(3);

			// Prep: angle 0° (3 o'clock) -> sits at tighter right baseline at 3 o'clock (x=100%, y=50%)
			expect(ringTraits[1].querySelector('.ring-trait-name')?.textContent).toBe('Prep');
			const style1 = ringTraits[1].getAttribute('style') || '';
			expect(style1).toContain('left: calc(100%)');
			expect(style1).toContain('top: calc(50%)');

			ringWrapper.unmount();
		});

		it('supports on-sheet editable toggle for statements, rating selector die chips with OUT option, and set-level subtrait noun editing', () => {
			const char = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
			const valuesSet = char.traitSets.find((ts) => ts.name === 'Values');
			expect(valuesSet).toBeDefined();

			// 1. With editableOnSheet true on Values trait, renders input on sheet
			const dutyTrait = valuesSet!.traits.find((t) => t.name === 'Duty')!;
			expect(dutyTrait).toBeDefined();
			dutyTrait.view = { editableOnSheet: true };

			const valuesWrapper = renderStatefulTraitSetBlock(char, {
				traitSetID: 4, // Values
				submode: 'play',
				editing: [],
			});

			const statementInput = valuesWrapper.container.querySelector(
				'.trait[data-trait-name="Duty"] input.trait-pip-input',
			) as HTMLInputElement;
			expect(statementInput).not.toBeNull();
			expect(statementInput.value).toBe('The crew comes home before the cargo.');

			// Typing in input updates statement text
			fireEvent.change(statementInput, { target: { value: 'Protect the outpost.' } });
			const dutyStatementChild = valuesWrapper.getCharacter().traitSets[4].traits.find((t) => t.name === 'Duty')!
				.traits![0];
			expect(dutyStatementChild.name).toBe('Protect the outpost.');

			valuesWrapper.unmount();

			// 2. TraitEditor Rating Selector with die chips and Range OUT integration
			const traitEditorWrapper = renderStatefulTraitEditor(char, {
				traitSetID: 4,
				traitID: 0, // Duty
				open: true,
				submode: 'edit',
			});

			// Verify rating selector renders rating-scale-chips
			const ratingChips = traitEditorWrapper.container.querySelectorAll(
				'.editor-field .rating-scale-chips .rating-scale-chip',
			);
			expect(ratingChips.length).toBeGreaterThanOrEqual(5);

			// Initially OUT is not in rating chips
			const ratingOutChipBefore = traitEditorWrapper.container.querySelector(
				'.editor-rating-chips .rating-scale-chip-out',
			);
			expect(ratingOutChipBefore).toBeNull();

			// Toggle OUT in Range section
			const rangeOutBtn = traitEditorWrapper.container.querySelector(
				'.range-scale-container .rating-scale-chip-out, .rating-scale-chip-out',
			);
			expect(rangeOutBtn).not.toBeNull();
			fireEvent.click(rangeOutBtn!);

			// Now OUT is displayed in Rating chips!
			const ratingOutChipAfter = traitEditorWrapper.container.querySelector(
				'.editor-rating-chips .rating-scale-chip-out',
			);
			expect(ratingOutChipAfter).not.toBeNull();

			// Click OUT in Rating chips
			fireEvent.click(ratingOutChipAfter!);
			expect(traitEditorWrapper.getCharacter().traitSets[4].traits[0].isOut).toBe(true);

			traitEditorWrapper.unmount();

			// 3. Drill down into set-level subtrait from parent set: shows Noun: Statement, Plural: Statements
			const setSubEditor = render(
				createElement(TraitEditor, {
					character: char,
					traitSetID: 4,
					traitID: 0,
					subtraitID: 0,
					traitPath: [0, 0],
					isSetSubtrait: true,
					open: true,
					submode: 'edit',
					onUpdateCharacter: vi.fn(),
				}),
			);

			// Displays Noun label and input with 'Statement', NOT instance text!
			expect(setSubEditor.container.querySelector('label[for="trait-name-0"]')?.textContent).toBe('Noun');
			const nounInput = setSubEditor.container.querySelector('input[name="subtraitNoun"]') as HTMLInputElement;
			expect(nounInput).not.toBeNull();
			expect(nounInput.value).toBe('Statement');

			const pluralInput = setSubEditor.container.querySelector('input[name="subtraitPlural"]') as HTMLInputElement;
			expect(pluralInput).not.toBeNull();
			expect(pluralInput.value).toBe('Statements');

			setSubEditor.unmount();
		});

		it('surfaces Distinctions SFX (Hinder) as child subtrait in TraitSetEditor and TraitEditor with delete and ratingDisplay options', () => {
			const char = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
			const distinctionsSetIdx = char.traitSets.findIndex((ts) => ts.name === 'Distinctions');
			expect(distinctionsSetIdx).toBeGreaterThanOrEqual(0);

			// 1. Mount TraitSetEditor for Distinctions
			const setEditor = renderStatefulTraitSetEditor(char, {
				traitSetID: distinctionsSetIdx,
			});

			// Rating display button group is rendered right under Rating
			const ratingDisplayBtns = Array.from(
				setEditor.container.querySelectorAll('.editor-field .editor-button-group .editor-group-btn'),
			);
			const displayTexts = ratingDisplayBtns.map((b) => b.textContent || '');
			expect(displayTexts).toContain('Full Track');
			expect(displayTexts).toContain('Single Die');

			// Clicking 'Full Track' or 'Single Die' toggles ratingDisplay
			const singleDieBtn = ratingDisplayBtns.find((b) => b.textContent === 'Single Die');
			expect(singleDieBtn).toBeDefined();
			fireEvent.click(singleDieBtn!);
			expect(setEditor.getCharacter().traitSets[distinctionsSetIdx].view?.ratingDisplay).toBe('rating');

			// Subtraits section displays Hinder with SFX summary badge
			const subtraitRows = Array.from(setEditor.container.querySelectorAll('.editor-subtrait-row'));
			expect(subtraitRows.length).toBeGreaterThanOrEqual(1);
			const hinderRow = subtraitRows.find((r) => (r.textContent || '').includes('Hinder'));
			expect(hinderRow).toBeDefined();
			expect(hinderRow?.querySelector('.editor-subtrait-badge')?.textContent).toBe('SFX');

			// Clicking delete on Hinder row removes Hinder from all distinctions in the set
			const deleteBtn = hinderRow?.querySelector('.editor-subtrait-delete');
			expect(deleteBtn).not.toBeNull();
			fireEvent.click(deleteBtn!);

			// Check that traits no longer have SFX
			for (const tr of setEditor.getCharacter().traitSets[distinctionsSetIdx].traits) {
				const hasHinder = tr.traits?.some((st) => st.name === 'Hinder' || st.name === 'SFX');
				expect(hasHinder).toBeFalsy();
			}

			setEditor.unmount();

			// 2. TraitEditor on an individual distinction also surfaces Hinder
			const charWithHinder = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
			const traitEditor = renderStatefulTraitEditor(charWithHinder, {
				traitSetID: distinctionsSetIdx,
				traitID: 0, // Slipstream Test Pilot
				open: true,
				submode: 'edit',
			});

			const traitSubRows = Array.from(traitEditor.container.querySelectorAll('.editor-subtrait-row'));
			const traitHinderRow = traitSubRows.find((r) => (r.textContent || '').includes('Hinder'));
			expect(traitHinderRow).toBeDefined();
			expect(traitHinderRow?.querySelector('.editor-subtrait-badge')?.textContent).toBe('SFX');

			// Delete on trait editor removes Hinder from this trait
			const traitDeleteBtn = traitHinderRow?.querySelector('.editor-subtrait-delete');
			fireEvent.click(traitDeleteBtn!);
			const firstTrait = traitEditor.getCharacter().traitSets[distinctionsSetIdx].traits[0];
			const stillHasHinder = firstTrait.traits?.some((st) => st.name === 'Hinder' || st.name === 'SFX');
			expect(stillHasHinder).toBeFalsy();

			traitEditor.unmount();
		});

		it('verifies Part A: ring into frame, frame images, zoom, and pointer events', () => {
			const char = makeCharacter({
				name: 'Test Pilot',
				portrait: { url: 'https://example.com/portrait.jpg', view: { zoom: 1 } },
				traitSets: [
					// Set 0: frame shape ring
					makeTraitSet({
						name: 'Roles',
						noun: 'Role',
						view: {
							frame: {
								shape: 'ring',
								image: { url: 'https://example.com/frame-hub.jpg', zoom: 1.5 },
								ring: { arcAngle: -45, arcSpread: 120 },
							},
						},
						traits: [
							{ name: 'Pilot', rating: { type: 'Die', value: [8] } },
							{ name: 'Engineer', rating: { type: 'Die', value: [10] } },
						],
					}),
					// Set 1: style alias portrait-ring with frame.ring + imageConfig
					makeTraitSet({
						name: 'Alias Roles',
						noun: 'Role',
						view: {
							style: { body: 'portrait-ring' },
							frame: { shape: 'ring', ring: { arcAngle: -90, arcSpread: 100 } },
							imageConfig: { url: 'https://example.com/alias-hub.jpg', zoom: 0.75 },
						},
						traits: [{ name: 'Gunner', rating: { type: 'Die', value: [8] } }],
					}),
					// Set 2: block border + portrait circle frame with image
					makeTraitSet({
						name: 'Equipment',
						noun: 'Item',
						view: {
							border: 'block',
							frame: {
								shape: 'circle',
								image: { url: 'https://example.com/hero.jpg' },
							},
						},
						traits: [{ name: 'Blaster', rating: { type: 'Die', value: [6] } }],
					}),
					// Set 3: line border divider (no portrait hub)
					makeTraitSet({
						name: 'Divider Set',
						noun: 'Divider',
						view: {
							border: 'line',
						},
						traits: [{ name: 'Note', rating: { type: 'Die', value: [6] } }],
					}),
				],
			});

			// 1. Ring framed set renders inside its block
			const w0 = render(createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: 'edit', editing: [] }));
			expect(w0.container.querySelector('.portrait')).not.toBeNull();
			expect(w0.container.querySelectorAll('.ring-trait').length).toBe(2);

			// Center circle uses frame.image.url and zoom 1.5 (150%)
			const circle0 = w0.container.querySelector('.portrait-circle');
			expect(circle0).not.toBeNull();
			const style0 = circle0?.getAttribute('style') || '';
			expect(style0).toContain('https://example.com/frame-hub.jpg');
			expect(style0).toContain('background-size: 150%');

			// Pointerdown drag test on ring trait
			const trait0 = w0.container.querySelector('.ring-trait')!;
			expect(trait0).not.toBeNull();
			expect(trait0.getAttribute('onmousedown')).toBeNull();
			fireEvent.pointerDown(trait0);
			w0.unmount();

			// 2. Style body alias portrait-ring renders ring with imageConfig
			const w1 = render(createElement(TraitSetBlock, { character: char, traitSetID: 1, submode: 'edit', editing: [] }));
			expect(w1.container.querySelector('.portrait')).not.toBeNull();
			const circle1 = w1.container.querySelector('.portrait-circle');
			const style1 = circle1?.getAttribute('style') || '';
			expect(style1).toContain('https://example.com/alias-hub.jpg');
			expect(style1).toContain('background-size: 75%');
			w1.unmount();

			// 3. Block border + portrait circle frame renders block border AND portrait hub
			const w2 = render(createElement(TraitSetBlock, { character: char, traitSetID: 2, submode: 'edit', editing: [] }));
			expect(w2.container.querySelector('.trait-set-frame-svg.frame-block-svg')).not.toBeNull();
			const circle2 = w2.container.querySelector('.portrait-circle');
			expect(circle2).not.toBeNull();
			expect(circle2?.getAttribute('style')).toContain('https://example.com/hero.jpg');
			w2.unmount();

			// 4. Line border renders line SVG without portrait hub
			const w3 = render(createElement(TraitSetBlock, { character: char, traitSetID: 3, submode: 'edit', editing: [] }));
			expect(w3.container.querySelector('.trait-set-frame-svg.frame-line-svg')).not.toBeNull();
			expect(w3.container.querySelector('.portrait')).toBeNull();
			w3.unmount();
		});

		it('verifies Part B: generic Pip-child path, removal of statement shortcuts, and editableOnSheet', () => {
			const newTraitWithoutChild = makeTrait({
				name: 'Justice',
				description: 'Justice description',
				rating: { type: 'Die', value: [8] },
			});
			const char = makeCharacter({
				name: 'Test Pilot',
				traitSets: [
					makeTraitSet({
						name: 'Values',
						noun: 'Value',
						view: {
							editableOnSheet: true,
						},
						traits: [
							{
								name: 'Duty',
								description: 'The crew comes home before the cargo.',
								rating: { type: 'Die', value: [8] },
								traits: [
									{
										name: 'Existing statement',
										description: '',
										tags: [],
										rating: { type: 'Pip', value: [false] },
										traits: [],
										view: {},
									},
								],
							},
							{
								name: 'Glory',
								description: 'No jump vector is impossible.',
								rating: { type: 'Die', value: [8] },
								// No pip child yet
							},
							newTraitWithoutChild,
						],
					}),
				],
			});

			const { result, unmount } = renderHook(() => {
				const [stateChar, setStateChar] = useState<CharacterModel>(char);
				const tsApi = useTraitSetState({
					character: stateChar,
					traitSetID: 0,
					submode: 'edit',
					onSelectElement: vi.fn(),
					onUpdateCharacter: setStateChar,
					onAddTrait: vi.fn(),
					onRemoveTrait: vi.fn(),
					onRemoveTraitSet: vi.fn(),
					onAddDieToRoller: vi.fn(),
				} as TraitSetProps);
				return { stateChar, tsApi };
			});

			// 1. Statement shortcuts are gone from API, generic ones present
			const tsApiRecord = result.current.tsApi as unknown as Record<string, unknown>;
			expect(tsApiRecord.canEditStatement).toBeUndefined();
			expect(tsApiRecord.getStatementText).toBeUndefined();
			expect(tsApiRecord.setStatementText).toBeUndefined();
			expect(typeof result.current.tsApi.canEditChildOnSheet).toBe('function');
			expect(typeof result.current.tsApi.setPipChildName).toBe('function');

			// 2. canEditChildOnSheet gate logic
			expect(
				result.current.tsApi.canEditChildOnSheet(
					result.current.stateChar.traitSets[0].traits[0],
					result.current.stateChar.traitSets[0],
				),
			).toBe(true);
			// In print mode, returns false
			const printHook = renderHook(() =>
				useTraitSetState({
					character: char,
					traitSetID: 0,
					submode: 'print',
					onSelectElement: vi.fn(),
					onUpdateCharacter: vi.fn(),
					onAddTrait: vi.fn(),
					onRemoveTrait: vi.fn(),
					onRemoveTraitSet: vi.fn(),
					onAddDieToRoller: vi.fn(),
				} as TraitSetProps),
			);
			expect(printHook.result.current.canEditChildOnSheet(char.traitSets[0].traits[0], char.traitSets[0])).toBe(false);
			printHook.unmount();

			// 3. getChildTraitByNoun has no statement branch and does not synthesize from description
			expect(
				result.current.tsApi.getChildTraitByNoun(result.current.stateChar.traitSets[0].traits[1], 'statement'),
			).toBeUndefined();

			// 4. togglePip on trait with NO child creates an UNNAMED child with empty view
			expect(result.current.tsApi.getPipChild(result.current.stateChar.traitSets[0].traits[1])).toBeUndefined();
			act(() => {
				result.current.tsApi.togglePip(0, 1);
			});
			const gloryAfterToggle = result.current.stateChar.traitSets[0].traits[1];
			const newPipChild = result.current.tsApi.getPipChild(gloryAfterToggle)!;
			expect(newPipChild).toBeDefined();
			expect(newPipChild.name).toBe('');
			expect(newPipChild.view).toEqual({});
			expect(newPipChild.rating).toEqual({ type: 'Pip', value: [true] });

			// 5. setPipChildName updates child name and creates unnamed pip child if missing
			act(() => {
				result.current.tsApi.setPipChildName(gloryAfterToggle, 'Updated glory text');
			});
			expect(result.current.tsApi.getPipChild(result.current.stateChar.traitSets[0].traits[1])?.name).toBe(
				'Updated glory text',
			);

			act(() => {
				result.current.tsApi.setPipChildName(
					result.current.stateChar.traitSets[0].traits[2],
					'Freshly typed statement',
				);
			});
			const createdChild = result.current.tsApi.getPipChild(result.current.stateChar.traitSets[0].traits[2])!;
			expect(createdChild).toBeDefined();
			expect(createdChild.name).toBe('Freshly typed statement');
			expect(createdChild.view).toEqual({});
			expect(createdChild.rating).toEqual({ type: 'Pip', value: [false] });

			unmount();

			// 6. Inline inputs in TraitSetBlock gate on editability and display fallback description
			const blockEditable = render(
				createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: 'edit', editing: [] }),
			);
			const inputs = blockEditable.container.querySelectorAll('input.trait-pip-input');
			expect(inputs.length).toBeGreaterThan(0);
			// First trait has existing pip child
			expect((inputs[0] as HTMLInputElement).value).toBe('Existing statement');
			blockEditable.unmount();

			// Without editableOnSheet and playMutable, inputs do not render
			const nonEditableChar = structuredClone(char);
			if (nonEditableChar.traitSets[0].view) delete nonEditableChar.traitSets[0].view.editableOnSheet;
			const blockNonEditable = render(
				createElement(TraitSetBlock, { character: nonEditableChar, traitSetID: 0, submode: 'edit', editing: [] }),
			);
			expect(blockNonEditable.container.querySelectorAll('input.trait-pip-input').length).toBe(0);
			blockNonEditable.unmount();
		});

		it('verifies trait editor has no dedicated statement field, Pip child is editable via Subtraits drill-in, and multidie badge has active without c', () => {
			const char = makeCharacter({
				name: 'Test Character',
				traitSets: [
					makeTraitSet({
						name: 'Values',
						noun: 'Value',
						traits: [
							{
								name: 'Duty',
								rating: { type: 'Die', value: [8] },
								traits: [
									{
										name: 'Initial Statement',
										rating: { type: 'Pip', value: [false] },
									},
								],
							},
						],
					}),
					makeTraitSet({
						name: 'Assets',
						noun: 'Asset',
						traits: [
							{
								name: 'Vehicle',
								rating: { type: 'Dice', value: [6, 8] },
							},
						],
					}),
				],
			});

			// 1. TraitEditor on parent trait has NO dedicated statement field
			const traitEditor = render(
				createElement(TraitEditor, {
					character: char,
					traitSetID: 0,
					traitID: 0,
					open: true,
					submode: 'edit',
					onUpdateCharacter: vi.fn(),
				}),
			);
			expect(traitEditor.container.querySelector('input[name="traitStatement"]')).toBeNull();
			expect(traitEditor.container.querySelector('#trait-statement-0')).toBeNull();

			// Subtrait row for the Pip child is listed in Subtraits drill-in list
			const subRows = traitEditor.container.querySelectorAll('.editor-subtrait-row');
			expect(subRows.length).toBe(1);
			expect(subRows[0].textContent).toContain('Initial Statement');
			traitEditor.unmount();

			// 2. Subtrait is editable via TraitEditor subtrait mode
			const subtraitEditor = renderStatefulTraitEditor(char, {
				traitSetID: 0,
				traitID: 0,
				subtraitID: 0,
				open: true,
				submode: 'edit',
			});
			const nameInput = subtraitEditor.container.querySelector('input[name="traitName"]') as HTMLInputElement;
			expect(nameInput).not.toBeNull();
			expect(nameInput.value).toBe('Initial Statement');
			fireEvent.change(nameInput, { target: { value: 'Edited via Drilldown' } });
			expect(subtraitEditor.getCharacter().traitSets[0].traits[0].traits?.[0].name).toBe('Edited via Drilldown');
			subtraitEditor.unmount();

			// 3. TraitSetBlock multidie badge: has 'active' class, NO 'c' class
			const block = render(
				createElement(TraitSetBlock, {
					character: char,
					traitSetID: 1,
					submode: 'edit',
					editing: [],
				}),
			);
			const badges = block.container.querySelectorAll('.multidie-badge-wrap span');
			expect(badges.length).toBeGreaterThanOrEqual(1);
			for (const b of badges) {
				expect(b.classList.contains('active')).toBe(true);
				expect(b.classList.contains('c')).toBe(false);
			}
			block.unmount();
		});

		it('empty portrait-ring renders interactive drop-zone in edit mode only and passes axe-core', async () => {
			const char = makeCharacter({
				id: 'ring-empty-test',
				name: 'Empty Ring',
				portrait: { url: '', alt: '', tags: [] },
				traitSets: [
					makeTraitSet({
						id: 'attr-ring',
						name: 'Attributes',
						noun: 'Attribute',
						plural: 'Attributes',
						description: '',
						tags: [],
						traits: [{ name: 'Agility', rating: { type: 'Die', value: [8] }, traits: [], description: '', tags: [] }],
						view: {
							style: { body: 'portrait-ring', header: 'none' },
							frame: { shape: 'ring', span: [0, 360], color: 'primary', stroke: '2px' },
						},
					}),
				],
			});

			const editWrapper = render(
				createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: 'edit', editing: [] }),
			);
			expect(editWrapper.container.querySelector('.ring-portrait-dropzone')).not.toBeNull();
			expect(editWrapper.container.innerHTML).not.toContain('cortex_prime_logo');
			await runAxeAudit(editWrapper.container.firstElementChild as HTMLElement);
			editWrapper.unmount();

			const playWrapper = render(
				createElement(TraitSetBlock, { character: char, traitSetID: 0, submode: 'play', editing: [] }),
			);
			expect(playWrapper.container.querySelector('.ring-portrait-dropzone')).toBeNull();
			expect(playWrapper.container.innerHTML).not.toContain('cortex_prime_logo');
			playWrapper.unmount();
		});

		it('exposes inline Parts Palette, Label/Text toggle, and non-exclusive Portrait Ring presetting in TraitSetEditor with zero a11y violations', async () => {
			const char = makeCharacter({
				id: 'parts-palette-test',
				name: 'Palette Hero',
				traitSets: [
					makeTraitSet({
						id: 'dist',
						name: 'Distinctions',
						noun: 'Distinction',
						view: {
							header: 'top',
							border: { shape: 'block', corner: 8, color: 'primary' },
							parts: {
								name: { left: '0%', top: 0, width: '70%', height: 1, marker: 'L' },
								rating: { left: '70%', top: 0, width: '30%', height: 1 },
							},
						},
						traits: [{ name: 'Clever', rating: { type: 'Die', value: [8] }, traits: [] }],
					}),
					makeTraitSet({
						id: 'skills',
						name: 'Skills',
						noun: 'Skill',
						view: {
							header: 'top',
							style: { body: 'portrait-ring' },
							frame: { shape: 'circle', array: 'ring', color: 'primary' },
						},
						traits: [{ name: 'Fly', rating: { type: 'Die', value: [6] }, traits: [] }],
					}),
				],
			});

			const { container, getCharacter, unmount } = renderStatefulTraitSetEditor(char, { traitSetID: 0, open: true });

			// Inline Parts Palette toggles view.parts directly inside docked editor
			const sfxChip = Array.from(container.querySelectorAll('.row-mini-parts-bar .row-mini-part-chip')).find(
				(b) => (b.textContent || '').trim() === 'SFX',
			);
			expect(sfxChip).toBeDefined();
			expect(sfxChip?.getAttribute('aria-pressed')).toBe('false');
			fireEvent.click(sfxChip!);
			expect(getCharacter().traitSets[0].view?.parts?.block).toBeDefined();
			expect(
				Array.from(container.querySelectorAll('.row-mini-parts-bar .row-mini-part-chip'))
					.find((b) => (b.textContent || '').trim() === 'SFX')
					?.getAttribute('aria-pressed'),
			).toBe('true');

			// Selecting Name box reveals Label/Text segmented behavior bar and toggles marker
			const nameBox = Array.from(container.querySelectorAll('.row-mini-box')).find((el) =>
				(el.querySelector('.row-mini-name')?.textContent || '').includes('Name'),
			);
			expect(nameBox).toBeDefined();
			fireEvent.click(nameBox!);
			const behaviorBar = container.querySelector('.row-mini-behavior-bar');
			expect(behaviorBar).not.toBeNull();
			const textBtn = Array.from(behaviorBar!.querySelectorAll('.editor-group-btn')).find(
				(b) => (b.textContent || '').trim() === 'Text',
			);
			expect(textBtn).toBeDefined();
			fireEvent.click(textBtn!);
			expect((getCharacter().traitSets[0].view?.parts?.name as { marker?: string } | undefined)?.marker).toBe('T');

			// Style: Portrait Ring presets set 0 without mutating sibling set 1
			const styleSelect = container.querySelector('#trait-set-style-select-0') as HTMLSelectElement | null;
			expect(styleSelect).not.toBeNull();
			fireEvent.change(styleSelect!, { target: { value: 'portrait-ring' } });
			const frame0 = getCharacter().traitSets[0].view?.frame as { shape?: string; array?: string } | undefined;
			expect(frame0?.shape).toBe('circle');
			expect(frame0?.array).toBe('ring');
			expect(getCharacter().traitSets[1].view?.style?.body).toBe('portrait-ring');

			await runAxeAudit(container.firstElementChild as HTMLElement);
			unmount();
		});
	});

	describe('Mobile Chrome Consolidation & Three-State Roller Drawer', () => {
		it('renders #mobile-sheet-menu in AppHeader with open-sheet switcher, session actions, and Play/Edit mode parity', async () => {
			const onFocusCharacter = vi.fn();
			const onAddCharacter = vi.fn();
			const onSaveSession = vi.fn();
			const onNavigate = vi.fn();
			const onToggleTheme = vi.fn();

			const playHeader = render(
				createElement(AppHeader, {
					mode: 'character',
					submode: 'play',
					hasCharacter: true,
					canUndo: false,
					canRedo: false,
					openCharacters: [
						{ id: 'c1', name: 'Ariadne', traitSets: [] },
						{ id: 'c2', name: 'Mal', traitSets: [] },
					],
					characterID: 'c1',
					activeCharacterName: 'Ariadne',
					sessionDirty: true,
					isDarkMode: false,
					drawerState: 'staged',
					onFocusCharacter,
					onAddCharacter,
					onSaveSession,
					onNavigate,
					onToggleTheme,
				}),
			);

			const headerEl = playHeader.container.querySelector('header.header')!;
			expect(headerEl.getAttribute('data-mode')).toBe('character');
			expect(headerEl.getAttribute('data-submode')).toBe('play');
			expect(headerEl.getAttribute('data-drawer-state')).toBe('staged');

			const trigger = playHeader.container.querySelector('.mobile-sheet-trigger')!;
			expect(trigger).not.toBeNull();
			fireEvent.click(trigger);

			const menu = playHeader.container.querySelector('#mobile-sheet-menu')!;
			expect(menu).not.toBeNull();

			const sheetItems = menu.querySelectorAll('.mobile-sheet-item');
			expect(sheetItems).toHaveLength(2);
			fireEvent.click(sheetItems[1]);
			expect(onFocusCharacter).toHaveBeenCalledWith('c2');

			const openSheetBtn = Array.from(menu.querySelectorAll('.mobile-sheet-action-btn')).find((b) =>
				(b.textContent || '').includes('Open Sheet'),
			);
			expect(openSheetBtn).toBeDefined();
			fireEvent.click(openSheetBtn!);
			expect(onAddCharacter).toHaveBeenCalledTimes(1);

			const saveBtn = Array.from(menu.querySelectorAll('.mobile-sheet-action-btn')).find((b) =>
				(b.textContent || '').includes('Save'),
			);
			expect(saveBtn).toBeDefined();
			fireEvent.click(saveBtn!);
			expect(onSaveSession).toHaveBeenCalledTimes(1);

			const printBtn = menu.querySelector('button[aria-label="Print"]');
			expect(printBtn).not.toBeNull();
			fireEvent.click(printBtn!);
			expect(onNavigate).toHaveBeenCalledWith('character', 'print');

			const themeBtn = menu.querySelector('button[aria-label="Switch to dark mode"]');
			expect(themeBtn).not.toBeNull();
			fireEvent.click(themeBtn!);
			expect(onToggleTheme).toHaveBeenCalledTimes(1);

			await runAxeAudit(playHeader.container.firstElementChild as HTMLElement);
			playHeader.unmount();

			const onToggleStudio = vi.fn();
			const onOpenSheetProperties = vi.fn();
			const onUndo = vi.fn();

			const editProps = {
				mode: 'character',
				submode: 'edit',
				hasCharacter: true,
				openCharacters: [{ id: 'c1', name: 'Ariadne', traitSets: [] }],
				characterID: 'c1',
				activeCharacterName: 'Ariadne',
				canUndo: true,
				canRedo: false,
				isDarkMode: false,
				isStudioOpen: false,
				onToggleStudio,
				onOpenSheetProperties,
				onUndo,
			};

			const editHeader = render(createElement(AppHeader, editProps));

			const studioToggleBtn = editHeader.container.querySelector('.header-btn-studio')!;
			expect(studioToggleBtn).not.toBeNull();
			expect(studioToggleBtn.getAttribute('aria-pressed')).toBe('false');
			fireEvent.click(studioToggleBtn);
			expect(onToggleStudio).toHaveBeenCalledTimes(1);
			editHeader.rerender(createElement(AppHeader, { ...editProps, isStudioOpen: true }));
			expect(editHeader.container.querySelector('.header-btn-studio')?.getAttribute('aria-pressed')).toBe('true');

			const editMenu = editHeader.container.querySelector('#mobile-sheet-menu')!;
			const settingsBtn = Array.from(editMenu.querySelectorAll('.mobile-sheet-action-btn')).find((b) =>
				(b.textContent || '').includes('Sheet Settings'),
			);
			expect(settingsBtn).toBeDefined();
			fireEvent.click(settingsBtn!);
			expect(onOpenSheetProperties).toHaveBeenCalledTimes(1);

			const undoBtn = Array.from(editMenu.querySelectorAll('.mobile-sheet-action-btn')).find((b) =>
				(b.textContent || '').includes('Undo'),
			);
			expect(undoBtn).toBeDefined();
			fireEvent.click(undoBtn!);
			expect(onUndo).toHaveBeenCalledTimes(1);

			await runAxeAudit(editHeader.container.firstElementChild as HTMLElement);
			editHeader.unmount();
		});

		it('drives three-state drawer transitions and sticky .roller-action-bar inside StudioPanel Play mode', async () => {
			const pool = makePool([{ size: 8, source: 'Distinctive' }]);
			const oppPool = makePool();
			const char = makeCharacter({
				id: 'drawer-char',
				name: 'Drawer Hero',
				plotPoints: 2,
				traitSets: [],
			});
			const onDrawerStateChange = vi.fn();

			const baseProps = {
				character: char,
				mode: 'character',
				submode: 'play',
				isOpen: true,
				panelTab: 'roller' as const,
				drawerState: 'split' as const,
				dicePool: pool,
				oppositionPool: oppPool,
				activePoolSide: 'player' as const,
				onDrawerStateChange,
			};

			const splitPanel = render(createElement(StudioPanel, baseProps));

			expect(splitPanel.container.querySelector('.studio-panel.is-play')?.getAttribute('data-state')).toBe('split');
			expect(splitPanel.container.querySelector('.studio-roller-heading')?.textContent).toBe('Dice Pool');
			// Sticky action bar is outside .roller-body so it stays pinned at drawer bottom
			const actionBar = splitPanel.container.querySelector('.roller-action-bar');
			expect(actionBar).not.toBeNull();
			expect(actionBar?.querySelector('.roller-roll-btn')).not.toBeNull();
			expect(splitPanel.container.querySelector('.roller-body .roller-roll-btn')).toBeNull();

			const expandBtn = splitPanel.container.querySelector(
				'.studio-mobile-drawer-controls button[aria-label="Expand roller"]',
			);
			expect(expandBtn).not.toBeNull();
			fireEvent.click(expandBtn!);
			expect(onDrawerStateChange).toHaveBeenNthCalledWith(1, 'full');

			splitPanel.rerender(createElement(StudioPanel, { ...baseProps, drawerState: 'full' }));
			expect(splitPanel.container.querySelector('.studio-panel.is-play')?.getAttribute('data-state')).toBe('full');

			const toSplitBtn = splitPanel.container.querySelector(
				'.studio-mobile-drawer-controls button[aria-label="Split roller"]',
			);
			expect(toSplitBtn).not.toBeNull();
			fireEvent.click(toSplitBtn!);
			expect(onDrawerStateChange).toHaveBeenNthCalledWith(2, 'split');

			const closeBtn = splitPanel.container.querySelector(
				'.studio-mobile-drawer-controls button[aria-label="Close roller"]',
			);
			expect(closeBtn).not.toBeNull();
			fireEvent.click(closeBtn!);
			expect(onDrawerStateChange).toHaveBeenNthCalledWith(3, 'staged');

			await runAxeAudit(splitPanel.container.firstElementChild as HTMLElement);
			splitPanel.unmount();
		});

		it('switches sibling Trait Sets via .crumb-set-select and toggles split/full Create drawer height in StudioPanel', async () => {
			const char = makeCharacter({
				id: 'create-drawer-char',
				name: 'Creator Hero',
				plotPoints: 1,
				traitSets: [
					makeTraitSet({
						id: 'name',
						name: 'Name',
						noun: 'Trait',
						view: { style: { header: 'default', body: 'name' } },
						traits: [],
					}),
					makeTraitSet({
						id: 'attributes',
						name: 'Attributes',
						noun: 'Attribute',
						view: { pillar: 'prime', style: { header: 'default', body: 'list' } },
						traits: [],
					}),
					makeTraitSet({
						id: 'skills',
						name: 'Skills',
						noun: 'Skill',
						view: { pillar: 'plus', style: { header: 'default', body: 'list' } },
						traits: [],
					}),
				],
			});
			const onSelectElement = vi.fn();

			const editPanel = render(
				createElement(StudioPanel, {
					character: char,
					mode: 'character',
					submode: 'edit',
					isOpen: true,
					panelTab: 'properties',
					editing: ['traitSet', 1],
					onSelectElement,
					renderProperties: (ctx: StudioPropertiesContext) =>
						createElement(TraitSetEditor, {
							character: char,
							traitSetID: ctx.traitSetID,
							open: true,
							onUpdateCharacter: vi.fn(),
						}),
				}),
			);

			const aside = editPanel.container.querySelector('.studio-panel')!;
			expect(aside.getAttribute('data-edit-size')).toBe('split');

			const setSelect = editPanel.container.querySelector('.studio-breadcrumb .crumb-set-select') as HTMLSelectElement;
			expect(setSelect).not.toBeNull();
			expect(Array.from(setSelect.querySelectorAll('option')).map((o) => o.textContent || '')).toEqual([
				'Attributes',
				'Skills',
			]);

			fireEvent.change(setSelect, { target: { value: '2' } });
			expect(onSelectElement).toHaveBeenCalledWith(['traitSet', 2]);

			const expandEditBtn = editPanel.container.querySelector(
				'.studio-mobile-edit-controls button[aria-label="Expand panel"]',
			);
			expect(expandEditBtn).not.toBeNull();
			fireEvent.click(expandEditBtn!);
			expect(aside.getAttribute('data-edit-size')).toBe('full');

			const splitEditBtn = editPanel.container.querySelector(
				'.studio-mobile-edit-controls button[aria-label="Split panel"]',
			);
			expect(splitEditBtn).not.toBeNull();
			fireEvent.click(splitEditBtn!);
			expect(aside.getAttribute('data-edit-size')).toBe('split');

			await runAxeAudit(editPanel.container.firstElementChild as HTMLElement);
			editPanel.unmount();
		});

		it('consolidates single-pillar Jump Strip in Character Play mode while preserving multi-pillar substack navigation', async () => {
			const singlePillarChar = makeCharacter({
				id: 'single-pillar-char',
				name: 'Solo Runner',
				game: 'Cortex Prime',
				plotPoints: 1,
				portrait: {},
				view: { pageCount: 1, sheetTheme: 'classic' },
				traitSets: [
					makeTraitSet({
						id: 'prime-dist',
						name: 'Distinctions',
						noun: 'Distinction',
						view: { page: 1, column: 1, pillar: 'prime', style: { body: 'list' } },
						traits: [{ id: 'd1', name: 'Scrappy', rating: { type: 'Die', value: [8] }, traits: [] }],
					}),
					makeTraitSet({
						id: 'prime-roles',
						name: 'Roles',
						noun: 'Role',
						view: { page: 1, column: 1, pillar: 'prime', style: { body: 'list' } },
						traits: [{ id: 'r1', name: 'Hacker', rating: { type: 'Die', value: [6] }, traits: [] }],
					}),
				],
			});

			const singleWrapper = render(
				createElement(
					ToastProvider,
					null,
					createElement(CharacterSheet, {
						character: singlePillarChar,
						submode: 'play',
						editing: [],
						isDesktopPillars: true,
					}),
				),
			);

			const singleStrip = singleWrapper.container.querySelector('.mobile-set-jump-strip')!;
			expect(singleStrip).not.toBeNull();
			expect(singleStrip.querySelector('.jump-pillar-tag')).not.toBeNull();
			expect(Array.from(singleStrip.querySelectorAll('.jump-pill-sub')).map((el) => el.textContent || '')).toEqual([
				'Distinctions',
				'Roles',
			]);
			expect(singleStrip.querySelector('.jump-pill-add-card')).not.toBeNull();
			expect(singleWrapper.container.querySelector('.mobile-substack-bar')).toBeNull();

			await runAxeAudit(singleWrapper.container.firstElementChild as HTMLElement);
			singleWrapper.unmount();

			const multiPillarChar = makeCharacter({
				id: 'multi-pillar-char',
				name: 'Dual Hero',
				game: 'Cortex Prime',
				plotPoints: 2,
				portrait: {},
				view: { pageCount: 1, sheetTheme: 'classic' },
				traitSets: [
					{
						id: 'name',
						name: 'Name',
						noun: 'Trait',
						view: { page: 1, style: { header: 'default', body: 'name' } },
						traits: [],
					},
					{
						id: 'p-dist',
						name: 'Distinctions',
						noun: 'Distinction',
						view: { page: 1, column: 1, pillar: 'prime', style: { body: 'list' } },
						traits: [{ id: 'd1', name: 'Bold', rating: { type: 'Die', value: [8] }, traits: [] }],
					},
					{
						id: 'p-attrs',
						name: 'Attributes',
						noun: 'Attribute',
						view: { page: 1, column: 1, pillar: 'prime', style: { body: 'list' } },
						traits: [{ id: 'a1', name: 'Agility', rating: { type: 'Die', value: [8] }, traits: [] }],
					},
					{
						id: 's-skills',
						name: 'Skills',
						noun: 'Skill',
						view: { page: 1, column: 2, pillar: 'abilities', style: { body: 'list' } },
						traits: [{ id: 'k1', name: 'Fight', rating: { type: 'Die', value: [6] }, traits: [] }],
					},
				],
			});

			const multiWrapper = render(
				createElement(
					ToastProvider,
					null,
					createElement(CharacterSheet, {
						character: multiPillarChar,
						submode: 'play',
						editing: [],
						isDesktopPillars: true,
					}),
				),
			);

			const multiStrip = multiWrapper.container.querySelector('.mobile-set-jump-strip')!;
			expect(multiStrip.querySelector('.jump-pillar-tag')).toBeNull();
			const pillarKeys = Array.from(multiStrip.querySelectorAll('.jump-pill[data-pillar-pill]')).map((el) =>
				el.getAttribute('data-pillar-pill'),
			);
			expect(pillarKeys).toEqual(['prime', 'abilities']);
			expect(
				multiWrapper.container.querySelector('.mobile-pillar-column[data-pillar-key="prime"] .sheet-header-meta-box'),
			).not.toBeNull();
			expect(multiWrapper.container.querySelector('.mobile-substack-bar')).not.toBeNull();

			await runAxeAudit(multiWrapper.container.firstElementChild as HTMLElement);
			multiWrapper.unmount();
		});
	});

	describe('Sets, Pillars, Play Pools, & Individual Track Labels', () => {
		it('keeps organic Play sheet unified without surprise PLAY pillar, supports + Pillar inline form, and places sticky + Set in every pillar', async () => {
			const organicChar = makeCharacter({
				id: 'organic-play-sheet',
				name: 'Jimmy',
				plotPoints: 1,
				portrait: {},
				view: { pageCount: 1 },
				traitSets: [
					makeTraitSet({
						id: 'name',
						name: 'Name',
						noun: 'Trait',
						rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
						view: { style: { header: 'default', body: 'name' } },
						traits: [],
					}),
					makeTraitSet({
						id: 'traits',
						name: 'Traits',
						noun: 'Trait',
						view: { style: { header: 'default', body: 'list' } },
						traits: [{ id: 't1', name: 'Snitch', rating: { type: 'Die', value: [8] }, traits: [] }],
					}),
				],
			});

			const wrapper = renderStatefulCharacterSheet(organicChar, {
				submode: 'play',
				editing: [],
				isDesktopPillars: true,
			});

			// Single unified pillar in Play mode with both + Set and + Pillar in the jump strip (and no noisy pillar tag)
			const strip = wrapper.container.querySelector('.mobile-set-jump-strip')!;
			expect(strip.classList.contains('is-unified-sheet-strip')).toBe(true);
			expect(strip.querySelector('.jump-pillar-tag')).toBeNull();
			expect(strip.querySelector('.jump-pill-add-card')?.textContent).toContain('Set');
			expect(strip.querySelector('.jump-pill-add-pillar')?.textContent).toContain('Pillar');
			expect(wrapper.container.querySelectorAll('.mobile-pillar-column').length).toBe(1);

			// Open Add Set gallery (teleported to body), verify framed-ring / divider-line / cut-corner-block are excluded in Play mode, and add Dice Pool
			fireEvent.click(strip.querySelector('.jump-pill-add-card')!);
			const modalEl = document.body.querySelector('dialog[aria-label="Add set"]')!;
			expect(modalEl).toBeTruthy();
			const presetTitles = Array.from(modalEl.querySelectorAll('.preset-gallery-name')).map((el) =>
				(el.textContent || '').trim(),
			);
			expect(presetTitles).toContain('Dice Pool');
			expect(presetTitles).toContain('Trait List');
			expect(presetTitles).toContain('Trait + Track');
			expect(presetTitles).not.toContain('Framed Ring');
			expect(presetTitles).not.toContain('Divider Line');
			expect(presetTitles).not.toContain('Cut-Corner Card');

			const poolCard = Array.from(modalEl.querySelectorAll('.preset-gallery-card')).find((c) =>
				(c.textContent || '').includes('Dice Pool'),
			)!;
			fireEvent.click(poolCard.querySelector('.btn-preset-add') as HTMLButtonElement);

			// Adding a Play set does NOT split into a surprise PLAY pillar
			expect(wrapper.container.querySelectorAll('.mobile-pillar-column').length).toBe(1);
			expect(wrapper.getCharacter().traitSets[2].view?.playMutable).toBe(true);
			expect(wrapper.getCharacter().traitSets[2].view?.visibility).toBe('play-only');

			// Click + Pillar, submit "Scene", and verify existing sets stay unified in SHEET while Scene appears with sticky + Set
			fireEvent.click(wrapper.container.querySelector('.jump-pill-add-pillar')!);
			const pillarInput = wrapper.container.querySelector('.pillar-inline-input') as HTMLInputElement;
			expect(pillarInput).not.toBeNull();
			fireEvent.change(pillarInput, { target: { value: 'Scene' } });
			fireEvent.submit(wrapper.container.querySelector('.pillar-inline-form')!);

			const cols = wrapper.container.querySelectorAll('.mobile-pillar-column');
			expect(cols.length).toBe(2);
			expect(
				Array.from(wrapper.container.querySelectorAll('.jump-pill[data-pillar-pill]')).map((el) =>
					(el.textContent || '').trim(),
				),
			).toEqual(['Sheet', 'Scene']);
			expect(wrapper.container.querySelectorAll('.substack-pill-add-set').length).toBe(2);

			await runAxeAudit(wrapper.container.firstElementChild as HTMLElement);
			wrapper.unmount();
		});

		it('adds dice to a Play pool on canvas and preserves Dice pool type when reduced to 1 die', async () => {
			const char = makeCharacter({
				id: 'pool-char',
				name: 'Pool Tester',
				plotPoints: 1,
				portrait: {},
				view: { pageCount: 1 },
				traitSets: [],
			});
			const poolPreset = characterCurioSetPresets['pool']!;
			const poolSet = characterCurioFunctions.instantiateSetPreset(poolPreset, char, 1);
			poolSet.spendable = false;
			poolSet.view = { ...(poolSet.view || {}), visibility: 'play-only', playMutable: true };
			char.traitSets.push(poolSet);

			const block = renderStatefulTraitSetBlock(char, { traitSetID: 0, submode: 'play' });

			expect(block.getCharacter().traitSets[0].traits[0].rating?.type).toBe('Dice');
			expect(block.getCharacter().traitSets[0].traits[0].rating?.value).toEqual([6, 6]);

			// Open inline + die picker on canvas and append d10
			const addBtn = block.container.querySelector('.btn-pool-add-die');
			expect(addBtn).not.toBeNull();
			fireEvent.click(addBtn!);

			const d10Btn = Array.from(block.container.querySelectorAll('.pool-add-picker .btn-pool-die-option')).find(
				(b) => b.getAttribute('title') === 'Add d10',
			)!;
			expect(d10Btn).toBeTruthy();
			fireEvent.click(d10Btn);
			expect(block.getCharacter().traitSets[0].traits[0].rating?.value).toEqual([6, 6, 10]);

			// Remove two dice so 1 remains, ensuring rating.type stays Dice
			const removeBtns = block.container.querySelectorAll('.btn-play-spend');
			expect(removeBtns.length).toBe(3);
			fireEvent.click(removeBtns[0]);
			fireEvent.click(block.container.querySelectorAll('.btn-play-spend')[0]);
			const finalPoolTrait = block.getCharacter().traitSets[0].traits[0];
			expect((finalPoolTrait.rating?.value as unknown[])?.length).toBe(1);
			expect(finalPoolTrait.rating?.type).toBe('Dice');
			expect(block.container.querySelector('.btn-pool-add-die')).not.toBeNull();

			await runAxeAudit(block.container.firstElementChild as HTMLElement);
			block.unmount();
		});

		it('edits individual trait track labels in Play mode without mutating sibling tracks or set track noun', async () => {
			const char = makeCharacter({
				id: 'track-char',
				name: 'Track Tester',
				plotPoints: 1,
				portrait: {},
				view: { pageCount: 1 },
				traitSets: [],
			});
			const trackPreset = characterCurioSetPresets['trait-track']!;
			const trackSet = characterCurioFunctions.instantiateSetPreset(trackPreset, char, 1);
			trackSet.view = { ...(trackSet.view || {}), visibility: 'play-only', playMutable: true };
			trackSet.traits.push({
				id: 'second-trait',
				name: 'Second',
				rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
				traits: [],
			});
			char.traitSets.push(trackSet);

			const block = renderStatefulTraitSetBlock(char, { traitSetID: 0, submode: 'play' });

			const labelBtns = block.container.querySelectorAll('.attached-stress-label-btn');
			expect(labelBtns.length).toBe(2);
			expect((labelBtns[0].textContent || '').trim()).toBe('Track');
			expect((labelBtns[1].textContent || '').trim()).toBe('Track');

			fireEvent.click(labelBtns[0]);
			const input = block.container.querySelector('.track-label-inline-input') as HTMLInputElement;
			expect(input).not.toBeNull();
			fireEvent.change(input, { target: { value: 'Injured' } });
			fireEvent.blur(input);

			const updatedBtns = block.container.querySelectorAll('.attached-stress-label-btn');
			expect((updatedBtns[0].textContent || '').trim()).toBe('Injured');
			expect((updatedBtns[1].textContent || '').trim()).toBe('Track');
			const latestChar = block.getCharacter();
			expect(latestChar.traitSets[0].view?.labels?.track).toBeUndefined();
			expect(latestChar.traitSets[0].traits[0].traits?.[0].name).toBe('Injured');
			expect((latestChar.traitSets[0].traits[0].traits?.[0].view as Record<string, unknown> | undefined)?.part).toBe(
				'track',
			);

			await runAxeAudit(block.container.firstElementChild as HTMLElement);
			block.unmount();
		});
	});

	describe('Multi-Pool Named-Owner Roller & Per-Owner PP (Slice 2)', () => {
		it('stages traits from any Curiosity into the active owner pool, shows every pool-owning entity PP in Roller, and syncs active owner PP to Footer', async () => {
			const initialKira: CharacterModel = {
				id: 'cur-kira',
				name: 'Kira',
				plotPoints: 2,
				traitSets: [
					{
						id: 'skills',
						name: 'Skills',
						noun: 'Skill',
						traits: [{ id: 'sneak', name: 'Sneak', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] } }],
					},
				],
			};
			const initialRival: CharacterModel = {
				id: 'cur-rival',
				name: 'Vex',
				plotPoints: 3,
				traitSets: [
					{
						id: 'roles',
						name: 'Roles',
						noun: 'Role',
						traits: [
							{ id: 'enforcer', name: 'Enforcer', rating: { type: 'Die', value: [10], range: [4, 6, 8, 10, 12] } },
						],
					},
				],
			};
			const initialLocation: CharacterModel = {
				id: 'cur-vault',
				name: 'Laser Vault',
				// No plotPoints — optional PP!
				traitSets: [
					{
						id: 'hazards',
						name: 'Hazards',
						noun: 'Hazard',
						traits: [
							{ id: 'turrets', name: 'Auto-Turrets', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] } },
						],
					},
				],
			};

			const initialPools: NamedPool[] = [
				dicePool.createNamedPool('Kira', 'cur-kira'),
				dicePool.createNamedPool('Vex', 'cur-rival'),
				dicePool.createNamedPool('Opposition', null, undefined, 'opposition'),
			];

			let latestPools = initialPools;
			let latestActiveId = initialPools[0].id;
			let latestCuriosities: CharacterModel[] = [initialKira, initialRival, initialLocation];

			function MultiPoolHarness() {
				const [pools, setPools] = useState<NamedPool[]>(initialPools);
				const [activeId, setActiveId] = useState<string>(initialPools[0].id);
				const [curios, setCurios] = useState<CharacterModel[]>(latestCuriosities);
				const [poolVersion, setPoolVersion] = useState(0);

				latestPools = pools;
				latestActiveId = activeId;
				latestCuriosities = curios;

				return createElement(DiceRoller, {
					open: true,
					namedPools: pools,
					activePoolId: activeId,
					poolVersion,
					curiosities: curios,
					character: curios[0],
					onActivePoolIdChange: (id: string) => {
						latestActiveId = id;
						setActiveId(id);
					},
					onAddNamedPool: (payload: { ownerId: string | null; ownerName: string; withPP?: boolean }) => {
						const created = dicePool.createNamedPool(
							payload.ownerName,
							payload.ownerId,
							payload.withPP ? 1 : undefined,
						);
						const nextPools = [...pools, created];
						latestPools = nextPools;
						latestActiveId = created.id;
						setPools(nextPools);
						setActiveId(created.id);
					},
					onSettlePP: (delta: number, poolId?: string) => {
						const target = pools.find((p) => p.id === (poolId || activeId));
						if (!target) return;
						setCurios((prev) =>
							prev.map((c) => {
								if (c.id === target.ownerId && typeof c.plotPoints === 'number') {
									return { ...c, plotPoints: Math.max(0, c.plotPoints + delta) };
								}
								return c;
							}),
						);
						if (!curios.some((c) => c.id === target.ownerId && typeof c.plotPoints === 'number')) {
							if (typeof target.plotPoints === 'number') {
								target.plotPoints = Math.max(0, target.plotPoints + delta);
								setPoolVersion((v) => v + 1);
							}
						}
					},
					onPoolMutate: () => setPoolVersion((v) => v + 1),
				});
			}

			const roller = render(createElement(MultiPoolHarness));

			// 1. Both PP-owning entities (Kira & Vex) show their PP steppers inside the Roller; Opposition (no PP) does not
			const ppTrackers = roller.container.querySelectorAll('.roller-owners-pp-bar .pp-tracker');
			expect(ppTrackers.length).toBe(2);
			expect(ppTrackers[0].textContent).toContain('Kira PP');
			expect(ppTrackers[0].textContent).toContain('2');
			expect(ppTrackers[1].textContent).toContain('Vex PP');
			expect(ppTrackers[1].textContent).toContain('3');

			// 2. Active pool is Kira -> Kira can stage Auto-Turrets from Laser Vault (cross-Curiosity staging!)
			fireEvent.click(roller.container.querySelector('.wb-trait-btn')!);
			await waitFor(() => {
				expect(roller.container.querySelector('#traitInputContainer')).not.toBeNull();
			});
			fireEvent.focus(roller.container.querySelector('.trait-shorthand-input')!);
			await waitFor(() => {
				expect(roller.container.querySelectorAll('.presearch-item-btn').length).toBeGreaterThan(0);
			});
			const turretRow = Array.from(roller.container.querySelectorAll('.presearch-item-btn')).find((b) =>
				(b.textContent || '').includes('Auto-Turrets'),
			);
			expect(turretRow, '+ Trait combobox must include traits from all Curiosities in graph').toBeDefined();
			fireEvent.click(turretRow!);
			expect(latestPools[0].pool.items.length).toBe(1);
			expect(latestPools[0].pool.items[0].source).toBe('Auto-Turrets');

			// 3. Switch active pool to Vex and stage Vex's Enforcer d10 + spend 1 of Vex's PP
			const vexTab = Array.from(roller.container.querySelectorAll('[role="tab"]')).find((t) =>
				(t.textContent || '').includes('Vex'),
			)!;
			fireEvent.click(vexTab);
			expect(latestActiveId).toBe(latestPools[1].id);
			fireEvent.click(roller.container.querySelectorAll('.roller-adhoc-btn')[3]); // Add d10
			fireEvent.click(roller.container.querySelectorAll('.pp-spend-btn')[0]); // 1 PP: +1 Keep for Vex
			expect(latestCuriosities.find((c) => c.id === 'cur-rival')?.plotPoints).toBe(2);
			expect(latestCuriosities.find((c) => c.id === 'cur-kira')?.plotPoints).toBe(2);

			// 4. Add a 4th pool via + Pool (ad-hoc "Guards" without PP; IME-safe Enter guard respected)
			fireEvent.click(roller.container.querySelector('.btn-add-pool')!);
			// Unpooled Curiosity quick-pick chip for Laser Vault appears
			expect(roller.container.querySelector('.add-pool-curiosity-chip')?.textContent).toContain('Laser Vault');
			const poolInput = roller.container.querySelector('.add-pool-input') as HTMLInputElement;
			fireEvent.change(poolInput, { target: { value: 'Guards' } });
			// Simulate IME composition Enter (keyCode 229) -> must NOT submit prematurely
			fireEvent.keyDown(poolInput, { key: 'Enter', isComposing: true, keyCode: 229 });
			expect(latestPools.length).toBe(3);
			// Real Enter submits
			fireEvent.keyDown(poolInput, { key: 'Enter' });
			expect(latestPools.length).toBe(4);
			expect(latestPools[3].ownerName).toBe('Guards');
			expect(latestActiveId).toBe(latestPools[3].id);

			// Stage d8 into Guards pool so we have a 3-way contest (Kira vs Vex vs Guards)
			fireEvent.click(roller.container.querySelectorAll('.roller-adhoc-btn')[2]);
			fireEvent.click(roller.container.querySelectorAll('.roller-adhoc-btn')[2]);

			// Footer visibility contract: Guards has no PP -> showPlotPoints is false; Kira has PP -> showPlotPoints is true
			const activeOwnerHasPP = () => {
				const cur = latestPools.find((p) => p.id === latestActiveId);
				const ent = latestCuriosities.find((c) => c.id === cur?.ownerId);
				return ent ? typeof ent.plotPoints === 'number' : typeof cur?.plotPoints === 'number';
			};
			expect(activeOwnerHasPP()).toBe(false);
			const footerHidden = render(
				createElement(AppFooter, { mode: 'character', year: 2026, showPlotPoints: activeOwnerHasPP(), plotPoints: 0 }),
			);
			expect(footerHidden.container.querySelector('.footer-pp-badge')).toBeNull();
			footerHidden.unmount();

			// Switch back to Kira -> active owner PP shows in footer
			fireEvent.click(roller.container.querySelectorAll('[role="tab"]')[0]);
			expect(activeOwnerHasPP()).toBe(true);
			const footerVisible = render(
				createElement(AppFooter, {
					mode: 'character',
					year: 2026,
					showPlotPoints: activeOwnerHasPP(),
					plotPoints: latestCuriosities.find((c) => c.id === 'cur-kira')?.plotPoints ?? undefined,
					plotPointsLabel: 'Kira PP',
				}),
			);
			expect(footerVisible.container.querySelector('.footer-pp-badge')?.textContent).toContain('Kira PP');
			expect(footerVisible.container.querySelector('.pp-count')?.textContent).toBe('2');
			footerVisible.unmount();

			// 5. Roll 3-pool contest (Kira, Vex, Guards) and audit WCAG 2.2 AA
			expect(roller.container.querySelector('.roller-roll-btn')?.textContent).toContain('ROLL CONTEST');
			const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.75);
			try {
				fireEvent.click(roller.container.querySelector('.roller-roll-btn')!);
			} finally {
				randomSpy.mockRestore();
			}
			expect(roller.container.querySelectorAll('.roller-inline-outcome .outcome-pool-section').length).toBe(3);

			await runAxeAudit(roller.container.firstElementChild as HTMLElement);
			roller.unmount();
		});
	});

	describe('Slice 3: Non-Linear Curiosity Graph, Trait/Set ref Edges & CuriosityWebBar', () => {
		it('renders TraitSetCuriosity setup, spawns embedded Curiosity with IME-safe Enter, stages dice in Play, and passes axe', async () => {
			const char = makeCharacter({
				id: 'root-adv',
				name: 'Starfall Sector',
				version: '0.2',
				traitSets: [
					makeTraitSet({ id: 'name', name: 'Starfall Sector', view: { style: { body: 'name' } }, traits: [] }),
					characterCurioFunctions.instantiateSetPreset(characterCurioSetPresets.curiosity, null),
				],
				curiosities: {
					'existing-npc': makeCharacter({
						id: 'existing-npc',
						name: 'Captain Vane',
						version: '0.2',
						traitSets: [
							makeTraitSet({
								id: 'name',
								name: 'Captain Vane',
								rating: { type: 'Die', value: [8] },
								view: { style: { body: 'name' } },
								traits: [{ name: 'Description', description: 'Smuggler of [[Rust Port]]' }],
							}),
							makeTraitSet({
								id: 'roles',
								name: 'Roles',
								traits: [{ name: 'Pilot', rating: { type: 'Die', value: [10] } }],
							}),
						],
					}),
				},
			});

			let latestChar = char;
			const stagedPayloads: StagedDiePayload[] = [];
			function CuriosityTestHarness() {
				const [character, setCharacter] = useState<CharacterModel>(char);
				const charRef = useRef(character);
				charRef.current = character;
				const activeSpawnRef = useRef<{ hostId: string; childId: string; childNode: CharacterModel } | null>(null);
				const updateChar = (nextRaw: CharacterModel) => {
					const next = structuredClone(nextRaw);
					const activeSpawn = activeSpawnRef.current;
					if (
						activeSpawn &&
						next.id === activeSpawn.hostId &&
						(!next.curiosities || !next.curiosities[activeSpawn.childId])
					) {
						next.curiosities = {
							...(next.curiosities && !Array.isArray(next.curiosities) ? next.curiosities : {}),
							[activeSpawn.childId]: activeSpawn.childNode,
						};
					}
					latestChar = next;
					charRef.current = next;
					setCharacter(next);
				};
				const graphValue: CuriosityGraphContextValue = {
					activeNode: character,
					activeHostRoot: null,
					resolveCuriosity: (id) => (id ? charRef.current.curiosities?.[id] || null : null),
					linkableCuriosities: Object.values(character.curiosities || {}),
					exploreCuriosity: () => false,
					spawnCuriosity: (opts) => {
						const created = createBlankEmbeddedCuriosity({ name: opts.name, die: opts.die, dice: opts.dice });
						const nextRoot = structuredClone(charRef.current);
						if (
							!nextRoot.curiosities ||
							typeof nextRoot.curiosities !== 'object' ||
							Array.isArray(nextRoot.curiosities)
						) {
							nextRoot.curiosities = {};
						}
						nextRoot.curiosities[created.id] = created;
						updateChar(nextRoot);
						activeSpawnRef.current = { hostId: nextRoot.id, childId: created.id, childNode: created };
						try {
							opts.onCreated?.(created.id, created);
						} finally {
							activeSpawnRef.current = null;
						}
						return created.id;
					},
					popOutCuriosity: () => false,
					pullInCuriosity: () => false,
				};
				return createElement(CuriosityGraphProvider, {
					value: graphValue,
					children: createElement(TraitSetBlock, {
						character,
						traitSetID: 1,
						submode: 'play',
						onUpdateCharacter: updateChar,
						onAddDieToRoller: (p: StagedDiePayload | StagedDiePayload[]) => {
							if (Array.isArray(p)) stagedPayloads.push(...p);
							else stagedPayloads.push(p);
						},
					}),
				});
			}
			const wrapper = render(createElement(CuriosityTestHarness));

			// 1. Unlinked setup state passes WCAG 2.2 AA & LLM DOM semantics
			expect(wrapper.container.querySelector('.curiosity-empty-setup')).not.toBeNull();
			expect(wrapper.container.querySelector('.curiosity-existing-chip')?.textContent).toContain('Captain Vane');
			await runAxeAudit(wrapper.container.firstElementChild as HTMLElement);
			assertLlmDomSemantics(wrapper.container.firstElementChild as HTMLElement);

			// 2. IME composition Enter (keyCode 229) must NOT prematurely create
			const nameInput = wrapper.container.querySelector('.curiosity-set-input') as HTMLInputElement;
			fireEvent.change(nameInput, { target: { value: 'Rust Port' } });
			fireEvent.keyDown(nameInput, { key: 'Enter', isComposing: true, keyCode: 229 });
			expect(latestChar.traitSets[1].ref ?? null).toBeNull();

			// 3. Clean Enter spawns embedded Curiosity and links traitSet.ref
			fireEvent.keyDown(nameInput, { key: 'Enter' });
			const spawnedId = latestChar.traitSets[1].ref;
			expect(typeof spawnedId).toBe('string');
			expect(latestChar.curiosities?.[spawnedId!]?.name).toBe('Rust Port');
			expect(wrapper.container.querySelector('.curiosity-card-name')?.textContent).toBe('Rust Port');

			// 4. Unlink and link existing Captain Vane -> stage Name d8 and Pilot d10 directly into Active Pool
			fireEvent.click(wrapper.container.querySelector('.btn-curiosity-unlink')!);
			fireEvent.click(wrapper.container.querySelector('.curiosity-existing-chip')!);
			expect(wrapper.container.querySelector('.curiosity-card-name')?.textContent).toBe('Captain Vane');
			expect(
				wrapper.container.querySelector('.curiosity-card-subtitle .curio-wikilink')?.getAttribute('data-curio-ref'),
			).toBe('Rust Port');

			fireEvent.click(wrapper.container.querySelector('.curiosity-card-die[role="button"]')!);
			fireEvent.click(wrapper.container.querySelector('.curiosity-trait-pill')!);
			expect(stagedPayloads.length).toBe(2);
			expect(stagedPayloads[0]).toMatchObject({ size: 8, source: 'Captain Vane' });
			expect(stagedPayloads[1]).toMatchObject({ size: 10, source: 'Pilot' });

			await runAxeAudit(wrapper.container.firstElementChild as HTMLElement);
			wrapper.unmount();
		});

		it('renders sibling trait-explore-btn (fa-lightbulb) for trait.ref without nested-interactive axe violations', async () => {
			const exploredIds: string[] = [];
			const char = makeCharacter({
				id: 'root-1',
				name: 'Expedition',
				version: '0.2',
				traitSets: [
					makeTraitSet({
						id: 'prime-contacts',
						name: 'Contacts',
						rating: { type: 'Die', value: [], range: [4, 6, 8, 10, 12] },
						traits: [{ name: 'Archivist Sera', ref: 'npc-sera', rating: { type: 'Die', value: [8] } }],
					}),
				],
				curiosities: {
					'npc-sera': makeCharacter({
						id: 'npc-sera',
						name: 'Archivist Sera',
						version: '0.2',
						traitSets: [
							makeTraitSet({ id: 'name', name: 'Archivist Sera', view: { style: { body: 'name' } }, traits: [] }),
						],
					}),
				},
			});

			const graphValue: CuriosityGraphContextValue = {
				activeNode: char,
				activeHostRoot: null,
				resolveCuriosity: (id: string | null | undefined) => (id ? char.curiosities?.[id] || null : null),
				linkableCuriosities: [char.curiosities!['npc-sera']],
				exploreCuriosity: (id: string) => {
					exploredIds.push(id);
					return true;
				},
				spawnCuriosity: () => null,
				popOutCuriosity: () => false,
				pullInCuriosity: () => false,
			};

			const { container, unmount } = render(
				createElement(CuriosityGraphProvider, {
					value: graphValue,
					children: createElement(TraitSetBlock, {
						character: char,
						traitSetID: 0,
						submode: 'play',
					}),
				}),
			);

			const exploreBtn = container.querySelector('button.trait-explore-btn');
			expect(exploreBtn).not.toBeNull();
			// Must be a sibling of button.trait-title-btn, never nested inside it
			expect(container.querySelector('button.trait-title-btn button')).toBeNull();

			fireEvent.click(exploreBtn!);
			expect(exploredIds).toEqual(['npc-sera']);

			await runAxeAudit(container.firstElementChild as HTMLElement);
			unmount();
		});

		it('renders CuriosityWebBar breadcrumbs (aria-current="page", middle collapse), backlinks, and Pop Out with zero axe violations', async () => {
			const navigated: string[] = [];
			const popped: string[] = [];
			const spawned: Array<{ name: string; navigate: boolean }> = [];

			const webBar = render(
				createElement(CuriosityWebBar, {
					activeNode: { id: 'n5', name: 'Inner Sanctum', traitSets: [] },
					hostRoot: { id: 'n1', name: 'Sunken Citadel', traitSets: [] },
					trail: [
						{ id: 'n1', name: 'Sunken Citadel' },
						{ id: 'n2', name: 'Outer Gate' },
						{ id: 'n3', name: 'Flooded Hall' },
						{ id: 'n4', name: 'Vault Door' },
						{ id: 'n5', name: 'Inner Sanctum' },
					],
					incomingBacklinks: [{ id: 'n4', name: 'Vault Door', via: 'trait' }],
					outgoingLinks: [{ id: 'n6', name: 'Oracle Core', via: 'wiki' }],
					pullableCuriosities: [{ id: 'ext-1', name: 'Wandering Knight', traitSets: [] }],
					submode: 'play',
					onNavigate: (id: string) => navigated.push(id),
					onPopOut: (id: string) => popped.push(id),
					onSpawnPeer: (payload: { name: string; navigate: boolean }) => spawned.push(payload),
				}),
			);

			// 1. Trail > 4 collapses middle crumbs to ellipsis button keeping first + last 2
			const navEl = webBar.container.querySelector('nav[aria-label="Curiosity trail"]');
			expect(navEl).not.toBeNull();
			expect(webBar.container.querySelectorAll('.curiosity-crumb-link').length).toBe(3);
			expect(webBar.container.querySelector('.curiosity-crumb-link[aria-current="page"]')?.textContent).toBe(
				'Inner Sanctum',
			);

			await runAxeAudit(webBar.container.firstElementChild as HTMLElement);

			// 2. Expand middle crumbs via ellipsis button -> all 5 crumbs visible
			fireEvent.click(webBar.container.querySelector('.curiosity-crumb-more')!);
			expect(webBar.container.querySelectorAll('.curiosity-crumb-link').length).toBe(5);

			// 3. Backlinks, outgoing links, Pop Out, and + Curiosity drawer work cleanly
			fireEvent.click(webBar.container.querySelector('.curiosity-edge-chip.is-backlink')!);
			fireEvent.click(webBar.container.querySelector('.curiosity-edge-chip.is-outgoing')!);
			expect(navigated).toEqual(['n4', 'n6']);

			const actionBtns = webBar.container.querySelectorAll('.curiosity-web-btn');
			fireEvent.click(actionBtns[0]); // Pop Out
			expect(popped).toEqual(['n5']);

			fireEvent.click(actionBtns[1]); // + Curiosity drawer
			expect(webBar.container.querySelector('.curiosity-web-drawer')).not.toBeNull();
			await runAxeAudit(webBar.container.firstElementChild as HTMLElement);

			const peerInput = webBar.container.querySelector(
				'.curiosity-web-drawer .curiosity-set-input',
			) as HTMLInputElement;
			fireEvent.change(peerInput, { target: { value: 'Altar Guardian' } });
			fireEvent.keyDown(peerInput, { key: 'Enter', isComposing: true, keyCode: 229 });
			expect(spawned.length).toBe(0);
			fireEvent.keyDown(peerInput, { key: 'Enter' });
			expect(spawned).toEqual([{ name: 'Altar Guardian', navigate: true }]);

			webBar.unmount();
		});
	});
});

/// <reference types="vite/client" />
import { createElement, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, renderHook } from '@testing-library/react';
import CharacterSheet from '../src/components/CharacterSheet.tsx';
import { ToastProvider } from '../src/hooks/useToast.tsx';
import { useTraitRating } from '../src/hooks/useTraitRating.ts';
import { characterCurioFunctions } from '../js/functions.ts';
import {
	getView,
	ratingDice,
	resolveRating,
	type Character,
	type SheetTemplate,
	type Trait,
	type TraitSet,
} from '../js/model.ts';
import { makeCharacter, makeTrait, makeTraitSet } from './fixtures.ts';

type RawTemplateModule = { default?: SheetTemplate & Partial<Character> } & Partial<SheetTemplate & Character>;

const templateModules = import.meta.glob<RawTemplateModule>('../data/templates/*.curio.json', { eager: true });

function templateFromKey(keyPart: string): Character {
	const entry = Object.entries(templateModules).find(([k]) => k.endsWith(`/${keyPart}`));
	if (!entry) {
		throw new Error(`Missing template module matching ${keyPart}`);
	}
	return materializeTemplateModule(entry[0], entry[1]);
}

function materializeTemplateModule(key: string, mod: RawTemplateModule): Character {
	const raw = (mod.default ?? mod) as SheetTemplate & Partial<Character>;
	const char = raw.character
		? characterCurioFunctions.findTemplateCharacter(raw)
		: Array.isArray(raw.traitSets)
			? (structuredClone(raw) as unknown as Character)
			: null;
	if (!char) {
		throw new Error(`Could not materialize template from ${key}`);
	}
	characterCurioFunctions.ensureTraitSetIds(char);
	characterCurioFunctions.assignLids(char);
	return char;
}

function SheetHarness({
	initialCharacter,
	submode,
}: {
	initialCharacter: Character;
	submode: 'edit' | 'play' | 'print';
}) {
	const [character, setCharacter] = useState<Character>(initialCharacter);
	return createElement(
		ToastProvider,
		null,
		createElement(CharacterSheet, {
			character,
			submode,
			editing: [],
			onUpdateCharacter: setCharacter,
			onSelectElement: () => {},
			onAddDieToRoller: () => {},
		}),
	);
}

describe('Restricted die ranges & reserved-slot placeholders', () => {
	it('Camp Bewilderwood Signature Assets shows d6 (zero d4), fills in-range d6–d12, and avoids dead play clicks', () => {
		const baseChar = templateFromKey('camp-bewilderwood.template.curio.json');

		// 1. Edit mode: placeholder slots must show d6 (not d4), and clicking materializes a trait with [6,8,10,12] picker
		const editRender = render(createElement(SheetHarness, { initialCharacter: baseChar, submode: 'edit' }));
		const sigSection = editRender.container.querySelector('[data-set-name="Signature Assets"]') as HTMLElement;
		expect(sigSection).not.toBeNull();
		expect(sigSection.querySelectorAll('.trait-value svg[aria-label="d4"]').length).toBe(0);
		expect(sigSection.querySelectorAll('.trait-value svg[aria-label="d6"]').length).toBe(3);

		const assetHints = Array.from(sigSection.querySelectorAll('.trait-asset-hint')).map((el) => el.textContent?.trim());
		expect(assetHints).toEqual(['Signature Asset...', 'Signature Asset...', 'Signature Asset...']);

		const firstAddDie = sigSection.querySelector('[role="button"][aria-label*="at d6"]') as HTMLElement | null;
		expect(firstAddDie).not.toBeNull();
		fireEvent.click(firstAddDie!);

		const inlineBar = sigSection.querySelector('.inline-rating-bar') as HTMLElement | null;
		expect(inlineBar).not.toBeNull();
		const pickerLabels = Array.from(
			inlineBar!.querySelectorAll('.inline-rating-dice-row button.inline-rating-die-btn'),
		).map((b) => b.getAttribute('aria-label'));
		expect(pickerLabels).toEqual(['Set d6', 'Set d8', 'Set d10', 'Set d12']);
		expect(inlineBar!.querySelector('button[aria-label="Set d4"]')).toBeNull();

		// Switching the newly created trait to d10 works cleanly
		fireEvent.click(inlineBar!.querySelector('button[aria-label="Set d10"]') as HTMLElement);
		expect(sigSection.querySelectorAll('.trait-value svg[aria-label="d10"]').length).toBe(1);
		editRender.unmount();

		// 2. Play mode: unfillable placeholders expose zero dead interactive controls
		const playRender = render(createElement(SheetHarness, { initialCharacter: baseChar, submode: 'play' }));
		const playSig = playRender.container.querySelector('[data-set-name="Signature Assets"]') as HTMLElement;
		expect(playSig.querySelectorAll('.trait-value svg[aria-label="d4"]').length).toBe(0);
		for (const slot of Array.from(playSig.querySelectorAll('.trait-placeholder-slot'))) {
			expect(slot.querySelectorAll('[role="button"], [role="checkbox"], button').length).toBe(0);
		}
		playRender.unmount();

		// 3. Print mode: prints full [6, 8, 10, 12] blank scale per slot, matching camp-bewilderwood.png
		const printRender = render(createElement(SheetHarness, { initialCharacter: baseChar, submode: 'print' }));
		const printSig = printRender.container.querySelector('[data-set-name="Signature Assets"]') as HTMLElement;
		expect(printSig.querySelectorAll('.trait-value svg[aria-label="d4"]').length).toBe(0);
		expect(printSig.querySelectorAll('.trait-value svg[aria-label="d6"]').length).toBe(3);
		expect(printSig.querySelectorAll('.trait-value svg[aria-label="d12"]').length).toBe(3);
		printRender.unmount();
	});

	it('Brighter Stars Distinctions 3rd slot renders d8 (never d4) in edit and print modes', () => {
		const baseChar = templateFromKey('brighter-stars.template.curio.json');

		for (const submode of ['edit', 'print'] as const) {
			const { container, unmount } = render(createElement(SheetHarness, { initialCharacter: baseChar, submode }));
			const distinctions = container.querySelector('[data-set-name="Distinctions"]') as HTMLElement;
			expect(distinctions).not.toBeNull();
			expect(distinctions.querySelectorAll('.trait-value svg[aria-label="d4"]').length).toBe(0);
			expect(distinctions.querySelectorAll('.trait-value svg[aria-label="d8"]').length).toBe(3);
			unmount();
		}
	});

	it('All 30 templates avoid out-of-range d4 glyphs in restricted-range sets and dead play placeholder buttons', () => {
		const entries = Object.entries(templateModules).sort(([a], [b]) => a.localeCompare(b));
		expect(entries.length).toBe(30);

		for (const [key, mod] of entries) {
			const char = materializeTemplateModule(key, mod);

			for (const submode of ['edit', 'play'] as const) {
				const { container, unmount } = render(createElement(SheetHarness, { initialCharacter: char, submode }));

				for (const ts of char.traitSets || []) {
					const ladder = getView(ts)?.ratingLadder;
					if (Array.isArray(ladder) && ladder.length > 0 && !ladder.includes(4)) {
						const setEl = container.querySelector(`[data-set-index="${(char.traitSets || []).indexOf(ts)}"]`);
						if (setEl) {
							const d4InValues = setEl.querySelectorAll('.trait-value svg[aria-label="d4"]').length;
							expect(d4InValues, `${key} / ${ts.name} (${submode}) leaked out-of-range d4`).toBe(0);
						}
					}
				}

				if (submode === 'play') {
					for (const slot of Array.from(container.querySelectorAll('.trait-placeholder-slot'))) {
						const setEl = slot.closest('[data-set-index]');
						const setIdx = Number(setEl?.getAttribute('data-set-index'));
						const ts = char.traitSets?.[setIdx];
						if (ts && !characterCurioFunctions.isPlayMutableSet(ts)) {
							expect(
								slot.querySelectorAll('[role="button"], [role="checkbox"], button').length,
								`${key} / ${ts.name} (play) exposed dead controls on placeholder`,
							).toBe(0);
						}
					}
				}

				unmount();
			}
		}
	}, 20_000);

	it('TraitSetDiceCount respects restricted ratingLadder on placeholders and clicks', () => {
		const initialChar = makeCharacter({
			traitSets: [
				makeTraitSet({
					id: 'res',
					name: 'Heavy Pools',
					noun: 'Pool',
					view: {
						style: { body: 'dice-count' },
						ratingLadder: [8, 10, 12],
						reservedSlots: 2,
					},
					traits: [],
				}),
			],
		});

		const { container, unmount } = render(
			createElement(SheetHarness, { initialCharacter: initialChar, submode: 'edit' }),
		);
		const setEl = container.querySelector('[data-set-name="Heavy Pools"]') as HTMLElement;
		expect(setEl.querySelectorAll('.trait-value svg[aria-label="d6"]').length).toBe(0);
		expect(setEl.querySelectorAll('.trait-value svg[aria-label="d8"]').length).toBe(2);

		const addDieBtn = setEl.querySelector('[role="button"][aria-label="Add pool at d8"]') as HTMLElement | null;
		expect(addDieBtn).not.toBeNull();
		fireEvent.click(addDieBtn!);
		expect(
			setEl.querySelectorAll('.trait:not(.trait-placeholder-slot), [data-trait-rating="d8"]').length,
		).toBeGreaterThan(0);
		unmount();
	});

	it('addTrait on Dice set respects restricted ratingLadder instead of defaulting to [8, 8]', () => {
		const char = templateFromKey('retired-aerial.template.curio.json');
		const resIndex = (char.traitSets || []).findIndex((ts) => ts.name === 'Resources');
		expect(resIndex).toBeGreaterThanOrEqual(0);

		let latestChar: Character = char;
		const { container, unmount } = render(
			createElement(
				ToastProvider,
				null,
				createElement(CharacterSheet, {
					character: latestChar,
					submode: 'edit',
					editing: [],
					onUpdateCharacter: (next) => {
						latestChar = next;
					},
					onSelectElement: () => {},
					onAddDieToRoller: () => {},
				}),
			),
		);

		const resSection = container.querySelector(`[data-set-index="${resIndex}"]`) as HTMLElement;
		const addBtn = resSection.querySelector('button.preview-button') as HTMLButtonElement;
		fireEvent.click(addBtn);

		const added = latestChar.traitSets?.[resIndex]?.traits?.at(-1);
		expect(added).toBeDefined();
		expect(ratingDice(resolveRating(added, [latestChar.traitSets?.[resIndex]]))).toEqual([6, 6]);
		unmount();
	});

	it('stepDownDieAtIndex removes minimum die in restricted range instead of stepping to d4', () => {
		const trait: Trait = makeTrait({
			name: 'Pool',
			rating: { type: 'Dice', value: [8, 6], range: [6, 8, 10, 12] },
		});
		const traitSet: TraitSet = makeTraitSet({
			id: 'pool-set',
			name: 'Pools',
			view: { ratingLadder: [6, 8, 10, 12] },
			traits: [trait],
		});
		let currentChar = makeCharacter({ traitSets: [traitSet] });
		const onUpdateCharacter = vi.fn((next: Character) => {
			currentChar = next;
		});

		const { result } = renderHook(
			({ ch }) => {
				const set = ch.traitSets![0];
				const tr = set.traits![0];
				return useTraitRating({
					character: ch,
					traitSet: set,
					trait: tr,
					ancestorFallbacks: [set],
					isSubtraitMode: false,
					isSetSubtraitMode: false,
					syncCompanionSubtraits: () => {},
					onUpdateCharacter,
				});
			},
			{ initialProps: { ch: currentChar } },
		);

		result.current.stepDownDieAtIndex(1);
		const updatedSet = currentChar.traitSets?.[0];
		expect(ratingDice(resolveRating(updatedSet?.traits?.[0], [updatedSet]))).toEqual([8]);
	});
});

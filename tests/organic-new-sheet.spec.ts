import { createElement, useEffect, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import CharacterSheet from '../src/components/CharacterSheet.tsx';
import NameEditor from '../src/components/NameEditor.tsx';
import TraitSetBlock from '../src/components/TraitSetBlock.tsx';
import TraitSetEditor from '../src/components/TraitSetEditor.tsx';
import TraitSetMini from '../src/components/TraitSetMini.tsx';
import TraitEditor from '../src/components/TraitEditor.tsx';
import JsonEditor from '../src/components/JsonEditor.tsx';
import PresetGalleryCard from '../src/components/PresetGalleryCard.tsx';
import StudioPanel, { type StudioPropertiesContext } from '../src/components/StudioPanel.tsx';
import AppHeader from '../src/components/AppHeader.tsx';
import App from '../src/App.tsx';
import { ToastProvider, useToast } from '../src/hooks/useToast.tsx';
import { characterCurioFunctions, characterCurioSetPresets } from '../js/functions.ts';
import { characterCurioStorage } from '../js/storage.ts';
import { asRecord, makePool, makeTraitSet } from './fixtures.ts';
import {
	getRating,
	getView,
	hasPlotPoints,
	isNameSet,
	resolvePlotPoints,
	resolveRange,
	type Character,
} from '../js/model.ts';
import type { EditingPath } from '../src/hooks/useHistory.ts';
import type { DiceItem } from '../js/dice-pool.ts';

function freshBlankCharacter(id = 'jimmy-1'): Character {
	const ch = structuredClone(characterCurioFunctions.defaultCharacter) as unknown as Character;
	ch.id = id;
	characterCurioFunctions.ensureTraitSetIds(ch);
	characterCurioFunctions.assignLids(ch);
	return ch;
}

interface SharedCharacterStore {
	get: () => Character;
	publish: (next: Character) => void;
	subscribe: (fn: (next: Character) => void) => () => void;
}

function createSharedCharacterStore(initial: Character): SharedCharacterStore {
	let current = initial;
	const listeners = new Set<(next: Character) => void>();
	return {
		get: () => current,
		publish: (next: Character) => {
			current = next;
			for (const fn of listeners) fn(next);
		},
		subscribe: (fn: (next: Character) => void) => {
			listeners.add(fn);
			return () => {
				listeners.delete(fn);
			};
		},
	};
}

function useSharedCharacter(store: SharedCharacterStore): Character {
	const [ch, setCh] = useState<Character>(() => store.get());
	useEffect(() => {
		setCh(store.get());
		return store.subscribe(setCh);
	}, [store]);
	return ch;
}

function SharedSheetHarness({
	store,
	submode,
	editing,
	dicePool,
	isDesktopPillars,
	onSelectElement,
	onCloseDrawer,
	onAddDieToRoller,
}: {
	store: SharedCharacterStore;
	submode: string;
	editing: EditingPath;
	dicePool?: { items?: DiceItem[] };
	isDesktopPillars?: boolean;
	onSelectElement?: (selector: EditingPath) => void;
	onCloseDrawer?: () => void;
	onAddDieToRoller?: (die: Partial<DiceItem> | Partial<DiceItem>[]) => void;
}) {
	const ch = useSharedCharacter(store);
	return createElement(CharacterSheet, {
		character: ch,
		submode,
		editing,
		dicePool,
		isDesktopPillars,
		onUpdateCharacter: store.publish,
		onSelectElement,
		onCloseDrawer,
		onAddDieToRoller,
	});
}

function SharedNameEditorHarness({ store, open, tab }: { store: SharedCharacterStore; open: boolean; tab: string }) {
	const ch = useSharedCharacter(store);
	return createElement(NameEditor, {
		character: ch,
		open,
		tab,
		onUpdateCharacter: store.publish,
	});
}

function SharedTraitEditorHarness({
	store,
	traitSetID,
	traitID,
	open,
	submode,
}: {
	store: SharedCharacterStore;
	traitSetID: number;
	traitID: number;
	open: boolean;
	submode?: string;
}) {
	const ch = useSharedCharacter(store);
	return createElement(TraitEditor, {
		character: ch,
		traitSetID,
		traitID,
		open,
		submode,
		onUpdateCharacter: store.publish,
	});
}

function SharedTraitSetEditorHarness({
	store,
	traitSetID,
	open,
	onRemoveTraitSet,
}: {
	store: SharedCharacterStore;
	traitSetID: number;
	open: boolean;
	onRemoveTraitSet?: (id: number) => void;
}) {
	const ch = useSharedCharacter(store);
	return createElement(TraitSetEditor, {
		character: ch,
		traitSetID,
		open,
		onUpdateCharacter: store.publish,
		onRemoveTraitSet,
	});
}

describe('Organic New Sheet ("Jimmy the Snitch d8")', () => {
	it('starts minimal with Name + d8 rating, compact header, inline name input, and zero starter sets to delete', async () => {
		const initial = freshBlankCharacter();
		expect(initial.traitSets).toHaveLength(1);
		expect(isNameSet(initial.traitSets[0])).toBe(true);
		expect(getRating(initial.traitSets[0])).toEqual({
			type: 'Die',
			value: [8],
			range: [],
		});
		expect(resolveRange(initial.traitSets[0])).toEqual([4, 6, 8, 10, 12]);
		expect(hasPlotPoints(initial)).toBe(false);
		expect(resolvePlotPoints(initial)).toBe(0);

		const store = createSharedCharacterStore(initial);
		const { container, unmount } = render(createElement(SharedSheetHarness, { store, submode: 'edit', editing: [] }));

		expect(container.querySelector('.page-header-inner.is-compact-header')).not.toBeNull();
		expect(container.querySelector('.sheet-header-desc-box')).toBeNull();
		expect(container.querySelector('.sheet-meta-pronoun-cell')).toBeNull();

		const nameInput = container.querySelector('input.sheet-name-inline-input') as HTMLInputElement | null;
		expect(nameInput).not.toBeNull();
		fireEvent.change(nameInput!, { target: { value: 'Jimmy the Snitch' } });
		expect(store.get().name).toBe('Jimmy the Snitch');

		// Compact single-die trigger (not a permanent 5-die array) opens InlineRatingBar on tap
		expect(container.querySelectorAll('.sheet-name-die-chip')).toHaveLength(0);
		const ratingTrigger = container.querySelector('button.sheet-name-rating-trigger') as HTMLButtonElement | null;
		expect(ratingTrigger).not.toBeNull();
		expect(container.querySelector('.inline-rating-bar')).toBeNull();

		fireEvent.click(ratingTrigger!);
		expect(container.querySelector('.inline-rating-bar')).not.toBeNull();

		const inlineAxe = await axe.run(container.firstElementChild as HTMLElement);
		expect(inlineAxe.violations).toHaveLength(0);

		// Switch rating to d10 inline, then None, then Pip, then Counter, then back to d8
		fireEvent.click(container.querySelector('.inline-rating-bar button[aria-label="Set d10"]') as HTMLElement);
		expect(getRating(store.get().traitSets[0])?.value).toEqual([10]);

		const findModeBtn = (label: string) =>
			Array.from(container.querySelectorAll('.inline-rating-bar .inline-rating-mode-btn')).find(
				(b) => b.textContent === label,
			) as HTMLElement;

		fireEvent.click(findModeBtn('None'));
		expect(getRating(store.get().traitSets[0])).toBeUndefined();

		fireEvent.click(findModeBtn('Pip'));
		expect(getRating(store.get().traitSets[0])?.type).toBe('Pip');
		expect(getRating(store.get().traitSets[0])?.value).toEqual([false, false, false]);

		fireEvent.click(findModeBtn('Counter'));
		expect(getRating(store.get().traitSets[0])?.type).toBe('Counter');

		fireEvent.click(findModeBtn('Die'));
		fireEvent.click(container.querySelector('.inline-rating-bar button[aria-label="Set d8"]') as HTMLElement);
		expect(getRating(store.get().traitSets[0])?.value).toEqual([8]);

		fireEvent.click(
			container.querySelector('.inline-rating-bar button[aria-label="Close rating picker"]') as HTMLElement,
		);
		expect(container.querySelector('.inline-rating-bar')).toBeNull();

		const editAxe = await axe.run(container.firstElementChild as HTMLElement);
		expect(editAxe.violations).toHaveLength(0);
		unmount();
	});

	it('stages sheet d8 rating in Play mode and syncs Sheet Rating in NameEditor', async () => {
		const initial = freshBlankCharacter();
		initial.name = 'Jimmy the Snitch';
		const store = createSharedCharacterStore(initial);
		const onAddDieToRoller = vi.fn();

		const playRender = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'play',
				editing: [],
				onAddDieToRoller,
				dicePool: {
					items: [{ id: 'd1', size: 8, qty: 1, source: 'Jimmy the Snitch', isScale: false, hitches: 1, keepsExtra: 0 }],
				},
			}),
		);

		const stageBadge = playRender.container.querySelector(
			'[aria-label="Stage d8 Jimmy the Snitch"]',
		) as HTMLElement | null;
		expect(stageBadge).not.toBeNull();
		fireEvent.click(stageBadge!);
		expect(onAddDieToRoller.mock.calls[0]?.[0]).toEqual({
			size: 8,
			qty: 1,
			source: 'Jimmy the Snitch',
			hitches: 1,
			ppDelta: 0,
		});

		const playAxe = await axe.run(playRender.container.firstElementChild as HTMLElement);
		expect(playAxe.violations).toHaveLength(0);
		playRender.unmount();

		const nameEdRender = render(
			createElement(SharedNameEditorHarness, {
				store,
				open: true,
				tab: 'sheet',
			}),
		);
		const getRatingButtons = () => Array.from(nameEdRender.container.querySelectorAll('.editor-die-chip'));
		expect(getRatingButtons()).toHaveLength(6); // None + d4..d12
		expect(getRatingButtons()[3].classList.contains('active')).toBe(true); // d8
		fireEvent.click(getRatingButtons()[0]); // None
		expect(getRating(store.get().traitSets[0])).toBeUndefined();
		fireEvent.click(getRatingButtons()[2]); // d6
		expect(getRating(store.get().traitSets[0])?.value).toEqual([6]);
		nameEdRender.unmount();
	});

	it('grows organically via Name + Trait / Name Parts, per-trait + Part, + Set, and + Pillar, and deletes empty sets in 1 click', () => {
		const initial = freshBlankCharacter();
		initial.name = 'Jimmy the Snitch';
		const store = createSharedCharacterStore(initial);
		const onSelectElement = vi.fn();
		const onCloseDrawer = vi.fn();

		const { container, unmount } = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'edit',
				editing: [],
				onSelectElement,
				onCloseDrawer,
			}),
		);

		const builderButtons = Array.from(container.querySelectorAll('.sheet-organic-builder .btn-sheet-add'));
		expect(builderButtons.map((b) => (b.textContent || '').trim())).toEqual(['Set', 'Presets', 'Pillar']);

		// 1. + Trait inside Name adds directly inside Name without creating a separate Traits set
		const nameTraitBtn = container.querySelector('.sheet-name-organic-actions .preview-button') as HTMLElement;
		fireEvent.click(nameTraitBtn);
		expect(store.get().traitSets).toHaveLength(1);
		expect(store.get().traitSets[0].traits.map((t) => t.name)).toEqual(['New Trait']);
		expect(getRating(store.get().traitSets[0].traits[0])?.type).toBe('Die');
		expect(getRating(store.get().traitSets[0].traits[0])?.value).toEqual([6]);
		expect(container.querySelector('.sheet-header-custom-traits')).not.toBeNull();
		expect(container.querySelector('.sheet-header-custom-traits input.trait-name-inline-input')).not.toBeNull();
		expect(onSelectElement).not.toHaveBeenCalled();
		expect(onCloseDrawer.mock.calls.length).toBeGreaterThanOrEqual(1);

		// Per-trait + Part appears directly under the active trait with 5 quick parts + More
		const perTraitPartBtn = container.querySelector(
			'.trait-active-part-bar .btn-trait-part-toggle',
		) as HTMLElement | null;
		expect(perTraitPartBtn).not.toBeNull();
		fireEvent.click(perTraitPartBtn!);
		const findTraitPartChip = (label: string) =>
			Array.from(container.querySelectorAll('[aria-label="Trait parts"] .organic-part-chip')).find((c) =>
				(c.textContent || '').includes(label),
			) as HTMLElement;
		expect(
			Array.from(container.querySelectorAll('[aria-label="Trait parts"] .organic-part-chip')).map((c) =>
				(c.textContent || '').trim(),
			),
		).toEqual(['Description', 'Subtrait', 'SFX', 'Track', 'Badge', 'More']);
		fireEvent.click(findTraitPartChip('Description'));
		const descInput = container.querySelector('input.trait-desc-inline-input') as HTMLInputElement | null;
		expect(descInput).not.toBeNull();
		fireEvent.change(descInput!, { target: { value: 'Trusted informant' } });
		expect(store.get().traitSets[0].traits[0].description).toBe('Trusted informant');
		fireEvent.click(findTraitPartChip('Subtrait'));
		expect(store.get().traitSets[0].traits[0].traits).toHaveLength(1);
		expect(container.querySelector('input.subtrait-name-inline-input')).not.toBeNull();

		// 2. + Part inside Name card opens Name Parts (PP, Notes, Description, Portrait, Pronouns...)
		const namePartBtn = container.querySelector('.sheet-name-organic-actions .preview-button-secondary') as HTMLElement;
		fireEvent.click(namePartBtn);
		expect(container.querySelector('.name-inline-part-drawer')).not.toBeNull();
		const getNamePartChips = () =>
			Array.from(container.querySelectorAll('[aria-label="Name parts"] .organic-part-chip'));
		expect(getNamePartChips().map((c) => (c.textContent || '').trim())).toEqual([
			'Rating',
			'PP',
			'Notes',
			'Description',
			'Portrait',
			'Pronouns',
			'Nickname',
			'Game',
			'Player',
		]);
		const ppChip = () => getNamePartChips().find((c) => (c.textContent || '').trim() === 'PP') as HTMLElement;
		expect(ppChip().classList.contains('active')).toBe(false);
		fireEvent.click(ppChip());
		expect(hasPlotPoints(store.get())).toBe(true);
		expect(store.get().plotPoints).toBe(1);
		fireEvent.click(ppChip());
		expect(hasPlotPoints(store.get())).toBe(false);
		expect(store.get().plotPoints).toBeUndefined();
		const pronounsChip = getNamePartChips().find((c) => (c.textContent || '').includes('Pronouns')) as HTMLElement;
		expect(pronounsChip.classList.contains('active')).toBe(false);
		fireEvent.click(pronounsChip);
		const pronounsTrait = characterCurioFunctions.getNameTrait(store.get(), 'pronouns');
		expect(getView(pronounsTrait)?.visibility).toBeUndefined();
		expect(container.querySelector('.sheet-meta-pronoun-cell input.sheet-part-inline-input')).not.toBeNull();

		// 3. + Set creates a unique empty set calmly inline on canvas; empty set deletes in 1 click without confirm modal
		fireEvent.click(builderButtons[0]);
		expect(store.get().traitSets).toHaveLength(2);
		expect(store.get().traitSets[1].name).toBe('New Set');
		expect(store.get().traitSets[1].traits).toHaveLength(0);
		expect(getView(store.get().traitSets[1])?.header).toBe('top');
		expect(getView(store.get().traitSets[1])?.ratingDisplay).toBeUndefined();
		expect(onSelectElement).not.toHaveBeenCalled();
		expect(container.querySelector('input.trait-set-name-inline-input')).not.toBeNull();
		expect(container.querySelector('[data-set-index="1"] .trait-set-header .set-header-settings-btn')).not.toBeNull();
		expect(
			container.querySelector('[data-set-index="1"] .trait-set-header button[aria-label="Delete set"]'),
		).not.toBeNull();

		// Add two traits into the standalone set and verify Dice pool & Counter interactions
		const setAddTraitBtn = () =>
			container.querySelector('[data-set-index="1"] .set-organic-actions .preview-button') as HTMLElement;
		fireEvent.click(setAddTraitBtn());
		fireEvent.click(setAddTraitBtn());
		expect(store.get().traitSets[1].traits.map((t) => t.name)).toEqual(['New Trait', 'New Trait 2']);
		expect(
			container.querySelector('[data-set-index="1"] .trait-set-header button[aria-label="Delete set"]'),
		).toBeNull();
		expect(container.querySelector('[data-set-index="1"] .preview-button-icon')).toBeNull();
		// Single active die rendered per trait on canvas, NOT a 5-die full array
		expect(
			container.querySelector('[data-set-index="1"] .trait')!.querySelectorAll('.single-die-value [role="button"]'),
		).toHaveLength(1);
		// Adding a trait focuses its name and opens the text style mini-bar, NOT the die rating bar
		expect(container.querySelector('[data-set-index="1"] .trait .inline-style-bar')).not.toBeNull();
		expect(container.querySelector('[data-set-index="1"] .trait .inline-rating-bar')).toBeNull();

		// Clicking the trait's die opens the inline rating bar
		const secondTraitDie = container
			.querySelectorAll('[data-set-index="1"] .trait')[1]
			.querySelector('.single-die-value [role="button"]') as HTMLElement;
		fireEvent.click(secondTraitDie);
		fireEvent.click(
			Array.from(
				container.querySelectorAll('[data-set-index="1"] .trait .inline-rating-bar .inline-rating-mode-btn'),
			).find((b) => b.textContent === 'Dice') as HTMLElement,
		);
		fireEvent.click(container.querySelector('.inline-pool-die-chip') as HTMLElement);
		fireEvent.click(container.querySelector('.inline-pool-die-chip') as HTMLElement);
		fireEvent.click(container.querySelector('.inline-dice-palette button[aria-label="Add d10"]') as HTMLElement);
		fireEvent.click(container.querySelector('.inline-dice-palette button[aria-label="Add d10"]') as HTMLElement);
		expect(getRating(store.get().traitSets[1].traits[1])?.value).toEqual([10, 10]);
		fireEvent.click(
			container.querySelector('.trait .inline-rating-bar button[aria-label="Close rating picker"]') as HTMLElement,
		);
		expect(container.querySelector('.trait .inline-rating-bar')).toBeNull();

		const secondSetTraits = container.querySelectorAll('[data-set-index="1"] .trait');
		const multiDieBadges = secondSetTraits[1].querySelectorAll('.multidie-badge-wrap > span[role="button"]');
		expect(multiDieBadges).toHaveLength(2);
		fireEvent.click(multiDieBadges[0]);
		expect(container.querySelector('.trait .inline-rating-bar')).not.toBeNull();
		fireEvent.click(container.querySelector('.inline-pool-die-chip[aria-label="Remove d10"]') as HTMLElement);
		expect(getRating(store.get().traitSets[1].traits[1])?.value).toEqual([10]);
		fireEvent.click(container.querySelector('.inline-dice-palette button[aria-label="Add d8"]') as HTMLElement);
		expect(getRating(store.get().traitSets[1].traits[1])?.value).toEqual([10, 8]);

		fireEvent.click(
			Array.from(container.querySelectorAll('.trait .inline-rating-bar .inline-rating-mode-btn')).find(
				(b) => b.textContent === 'Counter',
			) as HTMLElement,
		);
		fireEvent.click(
			container.querySelector('.trait .inline-rating-bar button[aria-label="Close rating picker"]') as HTMLElement,
		);
		fireEvent.click(
			container.querySelector('[data-set-index="1"] .counter-value button[aria-label*="Increase"]') as HTMLElement,
		);
		expect(getRating(store.get().traitSets[1].traits[1])?.value).toEqual([1]);

		// Add SFX on the active trait via per-trait + Part
		fireEvent.click(
			container.querySelector('[data-set-index="1"] .trait .single-die-value [role="button"]') as HTMLElement,
		);
		fireEvent.click(
			container.querySelector('[data-set-index="1"] .trait-active-part-bar .btn-trait-part-toggle') as HTMLElement,
		);
		const sfxChip = Array.from(
			container.querySelectorAll('[data-set-index="1"] [aria-label="Trait parts"] .organic-part-chip'),
		).find((c) => (c.textContent || '').includes('SFX')) as HTMLElement;
		fireEvent.click(sfxChip);
		expect(store.get().traitSets[1].traits[0].traits?.length).toBeGreaterThan(0);

		// Empty set (create a 3rd set) deletes in 1 click without confirm modal
		fireEvent.click(container.querySelectorAll('.sheet-organic-builder .btn-sheet-add')[0]);
		expect(store.get().traitSets).toHaveLength(3);
		const onRemoveEmpty = vi.fn();
		const emptySetEditor = render(
			createElement(SharedTraitSetEditorHarness, {
				store,
				traitSetID: 2,
				open: true,
				onRemoveTraitSet: onRemoveEmpty,
			}),
		);
		fireEvent.click(emptySetEditor.container.querySelector('button.editor-delete') as HTMLElement);
		expect(onRemoveEmpty.mock.calls[0]).toEqual([2]);
		emptySetEditor.unmount();

		// Non-empty set (index 1) still prompts confirmation before deletion
		const onRemovePopulated = vi.fn();
		const populatedSetEditor = render(
			createElement(SharedTraitSetEditorHarness, {
				store,
				traitSetID: 1,
				open: true,
				onRemoveTraitSet: onRemovePopulated,
			}),
		);
		fireEvent.click(populatedSetEditor.container.querySelector('button.editor-delete') as HTMLElement);
		expect(onRemovePopulated).not.toHaveBeenCalled();
		populatedSetEditor.unmount();

		// 4. Lossless layered round-trip (custom trait inside Name survives cleanly!)
		const layered = characterCurioFunctions.toLayeredEntity(store.get());
		const rematerialized = characterCurioFunctions.materializeCharacter(layered, null);
		expect(rematerialized.name).toBe('Jimmy the Snitch');
		const rematNameSet = (rematerialized.traitSets ?? []).find((s) => isNameSet(s));
		expect(getRating(rematNameSet)).toEqual({
			type: 'Die',
			value: [8],
			range: [],
		});
		expect((rematNameSet?.traits ?? []).some((t) => t.name === 'New Trait')).toBe(true);
		const rematTraitsSet = (rematerialized.traitSets ?? []).find((s) => s.name === 'New Set');
		expect((rematTraitsSet?.traits ?? []).map((t) => t.name)).toEqual(['New Trait', 'New Trait 2']);

		unmount();
	});

	it('defaults unconfigured sets to Single Die display and treats OUT as a range step without extra badge in single-die mode', () => {
		const ch = freshBlankCharacter('out-step-test');
		ch.traitSets.push(
			makeTraitSet({
				id: 'traits',
				name: 'Traits',
				noun: 'Trait',
				plural: 'Traits',
				tags: [],
				// Deliberately omit view.ratingDisplay to test default behavior
				view: { outIndicator: true, style: { header: 'default', body: 'default' } },
				traits: [
					{
						name: 'New Trait 2',
						description: '',
						tags: [],
						traits: [],
						rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] },
					},
				],
			}),
		);

		const store = createSharedCharacterStore(ch);
		const onAddDieToRoller = vi.fn();
		const onSelectElement = vi.fn();

		const { container, rerender, unmount } = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'edit',
				editing: [],
				onAddDieToRoller,
				onSelectElement,
			}),
		);

		const traitValue = () => container.querySelector('.trait-set[data-set-index="1"] .single-die-value')!;
		expect(container.querySelector('.trait-set[data-set-index="1"] .single-die-value')).not.toBeNull();
		// Single die by default (1 die glyph, not 5) and NO extra OUT badge alongside d6
		expect(traitValue().querySelectorAll('.diecon')).toHaveLength(1);
		expect(traitValue().querySelector('.out-badge')).toBeNull();

		// Open inline rating bar on canvas: OUT is offered at the end of the die row
		fireEvent.click(traitValue().querySelector('[role="button"]') as HTMLElement);
		const outInlineBtn = container.querySelector('.inline-rating-bar .inline-rating-out-btn') as HTMLElement | null;
		expect(outInlineBtn).not.toBeNull();
		fireEvent.click(outInlineBtn!);

		// Once stepped to OUT, OUT replaces the die in single-die mode (0 die glyphs, 1 active OUT badge)
		expect(store.get().traitSets[1].traits![0].isOut).toBe(true);
		expect(traitValue().querySelectorAll('.diecon')).toHaveLength(0);
		expect(traitValue().querySelectorAll('.out-badge.active')).toHaveLength(1);

		// TraitEditor also shows OUT in its Die row when inherited from set outIndicator
		const traitEditor = render(
			createElement(SharedTraitEditorHarness, {
				store,
				traitSetID: 1,
				traitID: 0,
				open: true,
				submode: 'edit',
			}),
		);
		expect(traitEditor.container.querySelector('.editor-rating-chips .rating-scale-chip-out.active')).not.toBeNull();
		traitEditor.unmount();

		// Switching to Play mode and clicking the active OUT badge opens inspector rather than staging a phantom d14
		rerender(
			createElement(SharedSheetHarness, {
				store,
				submode: 'play',
				editing: [],
				onAddDieToRoller,
				onSelectElement,
			}),
		);
		fireEvent.click(container.querySelector('.trait-set[data-set-index="1"] .single-die-value .out-badge.active')!);
		expect(onAddDieToRoller).not.toHaveBeenCalled();
		expect(onSelectElement.mock.calls.at(-1)).toEqual([['trait', 1, 0]]);

		// TraitSetEditor persists explicit 'track' when Full Track is chosen
		const setEditor = render(
			createElement(SharedTraitSetEditorHarness, {
				store,
				traitSetID: 1,
				open: true,
			}),
		);
		const fullTrackBtn = Array.from(setEditor.container.querySelectorAll('.editor-group-btn')).find(
			(b) => (b.textContent || '').trim() === 'Full Track',
		) as HTMLElement;
		fireEvent.click(fullTrackBtn);
		expect(getView(store.get().traitSets[1])?.ratingDisplay).toBe('track');
		setEditor.unmount();

		unmount();
	});

	it('keeps organic single-column sheets in one unified Play column while surfacing Pillar in TraitSetEditor Content', async () => {
		const ch = freshBlankCharacter('unified-play-test');
		ch.name = 'Jimmy the Snitch';
		ch.traitSets.push(
			makeTraitSet({
				id: 'traits',
				name: 'Traits',
				noun: 'Trait',
				plural: 'Traits',
				tags: [],
				view: { ratingDisplay: 'rating', style: { header: 'default', body: 'default' } },
				traits: [{ name: 'Streetwise', description: '', tags: [], traits: [], rating: { type: 'Die', value: [8] } }],
			}),
			makeTraitSet({
				id: 'new-set',
				name: 'New Set',
				noun: 'Trait',
				plural: 'Traits',
				tags: [],
				view: { ratingDisplay: 'rating', style: { header: 'default', body: 'default' } },
				traits: [],
			}),
		);

		const store = createSharedCharacterStore(ch);
		const { container, unmount } = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'play',
				editing: [],
				isDesktopPillars: true,
			}),
		);

		// Unified single-column Play view: Name, Traits, and New Set stay together in 1 column with no IDENTITY / PLUS split
		const cols = container.querySelectorAll('.mobile-pillar-column');
		expect(cols).toHaveLength(1);
		expect(cols[0].getAttribute('data-pillar-key')).toBe('sheet');
		expect(container.querySelector('.mobile-pillar-track.is-single-pillar')).not.toBeNull();
		expect(container.querySelector('.jump-pillar-tag')).toBeNull();
		expect(cols[0].querySelectorAll('.trait-set')).toHaveLength(3);

		const playAxe = await axe.run(container.firstElementChild as HTMLElement);
		expect(playAxe.violations).toHaveLength(0);

		// TraitSetEditor surfaces Pillar in top Content group with Auto default
		const setEditor = render(
			createElement(SharedTraitSetEditorHarness, {
				store,
				traitSetID: 1,
				open: true,
			}),
		);
		const contentGroup = setEditor.container.querySelector('details.editor-group')!;
		expect(contentGroup.querySelector('.editor-group-title')?.textContent?.trim()).toBe('Content');
		const pillarSelect = contentGroup.querySelector('select[aria-label="Pillar"]') as HTMLSelectElement | null;
		expect(pillarSelect).not.toBeNull();
		expect(pillarSelect!.value).toBe('');

		// Assigning an explicit pillar opts the sheet into multi-pillar Play columns
		fireEvent.change(pillarSelect!, { target: { value: 'plus' } });
		expect(getView(store.get().traitSets[1])?.pillar).toBe('plus');
		expect(container.querySelectorAll('.mobile-pillar-column').length).toBeGreaterThan(1);

		setEditor.unmount();
		unmount();
	});

	it('defaults Rating Dice to Pool, forces type Dice when Pool is enabled, and clears child overrides when set Rating switches to Pip', () => {
		const ch = freshBlankCharacter('dice-pool-invariants');
		ch.traitSets.push(
			makeTraitSet({
				id: 'traits',
				name: 'Traits',
				noun: 'Trait',
				plural: 'Traits',
				tags: [],
				view: { ratingDisplay: 'rating', style: { header: 'default', body: 'default' } },
				traits: [
					{
						name: 'New Trait',
						description: '',
						tags: [],
						traits: [],
						rating: { type: 'Die', value: [8] },
					},
				],
			}),
		);

		const store = createSharedCharacterStore(ch);
		const { container, unmount } = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'edit',
				editing: [],
			}),
		);

		// 1. Canvas InlineRatingBar: switching to Dice sets pool = true; switching back to Die deletes pool
		fireEvent.click(container.querySelector('.trait-set[data-set-index="1"] .single-die-value [role="button"]')!);
		const diceModeBtn = Array.from(container.querySelectorAll('.inline-rating-bar .inline-rating-mode-btn')).find(
			(b) => (b.textContent || '').trim() === 'Dice',
		) as HTMLElement;
		fireEvent.click(diceModeBtn);
		expect(store.get().traitSets[1].traits![0].rating?.type).toBe('Dice');
		expect(store.get().traitSets[1].traits![0].pool).toBe(true);
		expect(
			Array.from(container.querySelectorAll('.inline-dice-option-chip'))
				.find((b) => (b.textContent || '').trim() === 'Pool')!
				.classList.contains('active'),
		).toBe(true);

		const dieModeBtn = Array.from(container.querySelectorAll('.inline-rating-bar .inline-rating-mode-btn')).find(
			(b) => (b.textContent || '').trim() === 'Die',
		) as HTMLElement;
		fireEvent.click(dieModeBtn);
		expect(store.get().traitSets[1].traits![0].rating?.type).toBe('Die');
		expect(store.get().traitSets[1].traits![0].pool).toBeUndefined();

		// 2. TraitEditor: enabling Pool on a Die trait forces type: 'Dice'
		const traitEditor = render(
			createElement(SharedTraitEditorHarness, {
				store,
				traitSetID: 1,
				traitID: 0,
				open: true,
				submode: 'edit',
			}),
		);
		const traitPoolCheckbox = traitEditor.container.querySelector('input[type="checkbox"][id$="-pool"]')!;
		fireEvent.click(traitPoolCheckbox);
		expect(store.get().traitSets[1].traits![0].pool).toBe(true);
		expect(store.get().traitSets[1].traits![0].rating?.type).toBe('Dice');
		traitEditor.unmount();

		// 3. TraitSetEditor: connects Range & Rating Display under Rating for Die/Dice,
		//    hides Range & Rating Display for Pip and Counter (including child-inferred Pip),
		//    renders Pip count stepper inline inside .pip-editor-row, and checking Pool forces type: 'Dice'
		const setEditor = render(
			createElement(SharedTraitSetEditorHarness, {
				store,
				traitSetID: 1,
				open: true,
			}),
		);
		expect(setEditor.container.querySelector('.rating-connected-group')).not.toBeNull();
		expect(setEditor.container.querySelector('[role="group"][aria-label="Range"]')).not.toBeNull();

		const pipTypeBtn = Array.from(setEditor.container.querySelectorAll('.editor-group-btn')).find(
			(b) => (b.textContent || '').trim() === 'Pip',
		) as HTMLElement;
		fireEvent.click(pipTypeBtn);
		const proceedBtn = setEditor.container.querySelector('.btn-warning-confirm');
		if (proceedBtn) {
			fireEvent.click(proceedBtn);
		}
		expect(store.get().traitSets[1].rating?.type).toBe('Pip');
		expect(store.get().traitSets[1].traits![0].rating).toEqual({ value: [false] });
		expect(setEditor.container.querySelector('.rating-connected-group')).toBeNull();
		expect(setEditor.container.querySelector('[role="group"][aria-label="Range"]')).toBeNull();
		expect(setEditor.container.querySelector('[role="group"][aria-label="Rating Display"]')).toBeNull();
		expect(setEditor.container.querySelector('.pip-editor-row .pip-editor-bubbles')).not.toBeNull();
		expect(setEditor.container.querySelector('.pip-editor-row .pip-count-stepper')).not.toBeNull();
		expect(container.querySelector('.trait-set[data-set-index="1"] .pip-value')).not.toBeNull();
		expect(container.querySelectorAll('.trait-set[data-set-index="1"] .pip-value .pip-bubble')).toHaveLength(1);

		const moreBubblesBtn = setEditor.container.querySelector(
			'.pip-editor-row .pip-count-stepper button[aria-label="More bubbles"]',
		) as HTMLElement | null;
		expect(moreBubblesBtn).not.toBeNull();
		fireEvent.click(moreBubblesBtn!);
		expect(container.querySelectorAll('.trait-set[data-set-index="1"] .pip-value .pip-bubble')).toHaveLength(2);

		// Switching to Counter also hides Range and Rating Display
		const counterTypeBtn = Array.from(setEditor.container.querySelectorAll('.editor-group-btn')).find(
			(b) => (b.textContent || '').trim() === 'Counter',
		) as HTMLElement;
		fireEvent.click(counterTypeBtn);
		const proceedCounterBtn = setEditor.container.querySelector('.btn-warning-confirm');
		if (proceedCounterBtn) {
			fireEvent.click(proceedCounterBtn);
		}
		expect(store.get().traitSets[1].rating?.type).toBe('Counter');
		expect(setEditor.container.querySelector('[role="group"][aria-label="Range"]')).toBeNull();
		expect(setEditor.container.querySelector('[role="group"][aria-label="Rating Display"]')).toBeNull();

		const setPoolCheckbox = setEditor.container.querySelector('input[type="checkbox"][id$="-pool"]')!;
		fireEvent.click(setPoolCheckbox);
		expect(store.get().traitSets[1].pool).toBe(true);
		expect(store.get().traitSets[1].rating?.type).toBe('Dice');
		expect(setEditor.container.querySelector('[role="group"][aria-label="Range"]')).not.toBeNull();

		setEditor.unmount();
		unmount();
	});

	it('emits minimal, layperson-approachable JSON with date/version/$schema last and preserves defaults on null/omitted fields', () => {
		const ch = freshBlankCharacter('minimal-json-1');
		const now = '2026-11-15T16:38:26.913Z';
		ch.dateCreated = now;
		ch.dateModified = now;
		ch.dateTouched = now;

		const layered = characterCurioFunctions.toLayeredEntity(ch);
		expect(Object.keys(layered)).toEqual([
			'name',
			'sets',
			'id',
			'dateCreated',
			'dateModified',
			'dateTouched',
			'version',
			'$schema',
		]);
		expect(layered).toEqual({
			name: '',
			sets: {
				Name: {
					id: 'name',
					rating: {
						type: 'Die',
						value: [8],
					},
				},
			},
			id: 'minimal-json-1',
			dateCreated: now,
			dateModified: now,
			dateTouched: now,
			version: '0.2',
			$schema: '../schema/0.2/curiosity.schema.json',
		});

		// Toggling Pronouns on and back off via Name Parts leaves zero hidden-trait clutter
		const store = createSharedCharacterStore(ch);
		const viewRender = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'edit',
				editing: [],
			}),
		);
		const partBtn = viewRender.container.querySelector('.sheet-name-organic-actions .preview-button-secondary')!;
		fireEvent.click(partBtn);
		const pronounsChip = () =>
			Array.from(viewRender.container.querySelectorAll('[aria-label="Name parts"] .organic-part-chip')).find((c) =>
				(c.textContent || '').includes('Pronouns'),
			)!;
		fireEvent.click(pronounsChip());
		expect(viewRender.container.querySelector('.sheet-meta-pronoun-cell')).not.toBeNull();
		fireEvent.click(pronounsChip());
		expect(viewRender.container.querySelector('.sheet-meta-pronoun-cell')).toBeNull();
		const afterToggleLayered = characterCurioFunctions.toLayeredEntity(store.get());
		expect(asRecord(asRecord(afterToggleLayered.sets).Name).traits).toBeUndefined();
		viewRender.unmount();

		// JsonEditor shows clean JSON and accepts hand-edited minimal/null-valued JSON (preserving open id if omitted)
		const onApplyJson = vi.fn();
		const jsonRender = render(
			createElement(JsonEditor, {
				character: store.get(),
				open: true,
				onApplyJson,
			}),
		);
		const textarea = jsonRender.container.querySelector('textarea.json-text') as HTMLTextAreaElement | null;
		expect(textarea).not.toBeNull();
		const initialText = textarea!.value;
		expect(initialText.split('\n').length).toBeLessThanOrEqual(22);
		expect(initialText.trimStart().startsWith('{\n  "name": ""')).toBe(true);
		expect(initialText.trimEnd().endsWith('"$schema": "../schema/0.2/curiosity.schema.json"\n}')).toBe(true);

		const handEdited = JSON.stringify(
			{
				name: 'Jimmy the Snitch',
				plotPoints: null,
				sets: {
					Name: {
						id: 'name',
						rating: {
							type: 'Die',
							value: [10],
						},
					},
					Skills: {
						traits: {
							Sneak: {
								rating: {
									type: 'Die',
									value: [8],
								},
							},
						},
					},
				},
			},
			null,
			2,
		);
		fireEvent.change(textarea!, { target: { value: handEdited } });
		const applyBtn = Array.from(jsonRender.container.querySelectorAll('.editor-button')).find((b) =>
			(b.textContent || '').includes('Apply'),
		)!;
		fireEvent.click(applyBtn);

		const applied = onApplyJson.mock.calls[0]?.[0] as Record<string, unknown>;
		expect(applied.id).toBe('minimal-json-1');
		expect(characterCurioFunctions.isValidCurrentCharacter(applied)).toBe(true);

		const materialized = characterCurioFunctions.materializeCharacter(applied, null) as unknown as Character;
		expect(materialized.name).toBe('Jimmy the Snitch');
		expect(hasPlotPoints(materialized)).toBe(false);
		expect(resolvePlotPoints(materialized)).toBe(0);
		expect(resolvePlotPoints({ plotPoints: 2 })).toBe(2);
		const matNameSet = materialized.traitSets.find((s) => isNameSet(s));
		expect(getRating(matNameSet)?.value).toEqual([10]);
		const matSkills = materialized.traitSets.find((s) => s.name === 'Skills');
		expect(getRating(matSkills?.traits[0])?.value).toEqual([8]);

		jsonRender.unmount();
	});

	it('renders Name Pip bubbles interactively in Edit and Play and unifies Name controls in NameEditor / StudioPanel', () => {
		const ch = freshBlankCharacter('name-pip-1');
		ch.name = 'Pip Hero';
		ch.traitSets[0].rating = { type: 'Pip', value: [true, false, false] };
		const store = createSharedCharacterStore(ch);

		const editRender = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'edit',
				editing: [],
			}),
		);
		const pipGroup = editRender.container.querySelector('.pip-value.sheet-name-pip-group')!;
		expect(pipGroup).not.toBeNull();
		const pipButtons = pipGroup.querySelectorAll('.inline-pip-btn');
		expect(pipButtons).toHaveLength(3);
		expect(pipButtons[0].querySelector('.pip-bubble.filled')).not.toBeNull();
		fireEvent.click(pipButtons[2]);
		expect(store.get().traitSets[0].rating?.value).toEqual([true, false, true]);
		expect(editRender.container.querySelector('button.sheet-name-rating-trigger')).not.toBeNull();
		editRender.unmount();

		const playRender = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'play',
				editing: [],
			}),
		);
		expect(playRender.container.querySelectorAll('.sheet-name-pip-group .pip-bubble.filled')).toHaveLength(2);
		playRender.unmount();

		const nameEd = render(
			createElement(SharedNameEditorHarness, {
				store,
				open: true,
				tab: 'sheet',
			}),
		);
		expect(nameEd.container.textContent).not.toContain('Configure Name Set');
		expect(nameEd.container.querySelector('.pip-editor-row')).not.toBeNull();
		fireEvent.click(nameEd.container.querySelector('button[aria-label="Increase sheet pip count"]')!);
		expect(store.get().traitSets[0].rating?.value).toHaveLength(4);
		const lineBtn = Array.from(nameEd.container.querySelectorAll('.editor-group-btn')).find(
			(b) => (b.textContent || '').trim() === 'Line',
		)!;
		fireEvent.click(lineBtn);
		expect(getView(store.get().traitSets[0])?.border).toBe('line');
		nameEd.unmount();

		const studio = render(
			createElement(StudioPanel, {
				isOpen: true,
				panelTab: 'properties',
				submode: 'edit',
				character: store.get(),
				editing: ['traitSet', 0],
				dicePool: makePool(),
				renderProperties: (ctx: StudioPropertiesContext) =>
					ctx.editingType === 'sheet'
						? createElement(NameEditor, {
								character: store.get(),
								open: true,
								tab: ctx.sheetTab,
								onUpdateCharacter: store.publish,
							})
						: null,
			}),
		);
		expect(studio.container.querySelector('.editor-character')).not.toBeNull();
		studio.unmount();
	});

	it('supports Edit-mode + Pillar creation, set-header pillar chips, and accessible visual PresetGalleryCards', async () => {
		const ch = freshBlankCharacter('edit-pillar-1');
		ch.traitSets.push(makeTraitSet({ name: 'Roles', noun: 'Role', traits: [] }));
		const store = createSharedCharacterStore(ch);
		const onCloseDrawer = vi.fn();

		const { container, unmount } = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'edit',
				editing: [],
				onCloseDrawer,
			}),
		);
		expect(container.querySelector('.set-header-pillar-chip')).toBeNull();

		fireEvent.click(container.querySelector('.sheet-organic-builder .btn-pillar-toggle')!);
		expect(onCloseDrawer.mock.calls.length).toBeGreaterThanOrEqual(1);
		const pInput = container.querySelector('.inline-add-pillar-area input.pillar-inline-input') as HTMLInputElement;
		fireEvent.change(pInput, { target: { value: 'Scene' } });
		fireEvent.submit(container.querySelector('.inline-add-pillar-area form')!);

		expect(getView(store.get())?.pillars).toEqual(['sheet', 'scene']);
		const chips = container.querySelectorAll('.set-header-pillar-chip');
		expect(chips.length).toBeGreaterThanOrEqual(2);
		expect(container.querySelectorAll('.trait-set')).toHaveLength(2);
		unmount();

		const cardRender = render(
			createElement(PresetGalleryCard, {
				preset: characterCurioSetPresets['trait-track'],
				deletable: true,
			}),
		);
		expect(cardRender.container.querySelector('.preset-card-preview[data-preview-kind="track"]')).not.toBeNull();
		expect(cardRender.container.querySelector('.btn-preset-add .preset-gallery-name')?.textContent?.trim()).toBe(
			'Trait + Track',
		);
		expect(cardRender.container.querySelectorAll('button button')).toHaveLength(0);
		const cardAxe = await axe.run(cardRender.container.firstElementChild as HTMLElement);
		expect(cardAxe.violations).toHaveLength(0);
		cardRender.unmount();
	});

	it('places mobile Play pill clear next to dice, Roll on right, and offers Undo recovery on clear', async () => {
		await characterCurioStorage.clear();
		const g = globalThis as typeof globalThis & { characterCurioLibraryTemplates?: unknown[] };
		const prevLibraryTemplates = g.characterCurioLibraryTemplates;
		g.characterCurioLibraryTemplates = [];
		(window as typeof window & { characterCurioLibraryTemplates?: unknown[] }).characterCurioLibraryTemplates = [];
		const ch = freshBlankCharacter('mobile-pill-undo-1');
		ch.name = 'Jimmy';
		ch.traitSets.push(
			makeTraitSet({
				name: 'Skills',
				noun: 'Skill',
				traits: [{ name: 'Sneak', rating: { type: 'Die', value: [8] } }],
			}),
		);

		const appRender = render(createElement(App));
		try {
			await waitFor(() => expect(window.app?.storeReady).toBe(true));

			act(() => {
				window.app!.importCharacter(characterCurioFunctions.toLayeredEntity(ch));
			});
			act(() => {
				window.app!.loadCharacter(ch.id, 'play');
			});
			await waitFor(() => expect(appRender.container.querySelector('.character-sheet')).not.toBeNull());

			act(() => {
				window.app!.addDieToRoller({ size: 8, qty: 1, source: 'Sneak' });
			});

			const stagedGroup = appRender.container.querySelector('.mobile-roller-pill-staged-group');
			expect(stagedGroup).not.toBeNull();
			expect(stagedGroup!.querySelector('.mobile-roller-pill-left')).not.toBeNull();
			expect(stagedGroup!.querySelector('.btn-pill-clear')).not.toBeNull();

			const rightGroupButtons = Array.from(appRender.container.querySelectorAll('.mobile-roller-pill-right button'));
			expect(rightGroupButtons.map((b) => b.classList[0])).toEqual(['btn-pill-expand', 'btn-pill-roll']);

			fireEvent.click(appRender.container.querySelector('.btn-pill-clear')!);
			expect(appRender.container.querySelector('.pill-die')).toBeNull();
			const undoBtn = appRender.container.querySelector('.toast-action-btn');
			expect(undoBtn).not.toBeNull();
			expect(undoBtn!.textContent).toBe('Undo');
			expect(appRender.container.querySelector('.toast-notification')?.getAttribute('aria-hidden')).toBeNull();

			fireEvent.click(undoBtn!);
			expect(appRender.container.querySelector('.pill-die')).not.toBeNull();
			expect(appRender.container.querySelector('.toast-notification')).toBeNull();
		} finally {
			appRender.unmount();
			if (prevLibraryTemplates === undefined) {
				delete g.characterCurioLibraryTemplates;
				delete (window as typeof window & { characterCurioLibraryTemplates?: unknown[] })
					.characterCurioLibraryTemplates;
			} else {
				g.characterCurioLibraryTemplates = prevLibraryTemplates;
				(window as typeof window & { characterCurioLibraryTemplates?: unknown[] }).characterCurioLibraryTemplates =
					prevLibraryTemplates;
			}
			await characterCurioStorage.clear();
		}
	});

	it('avoids hidden game defaults (blank Counter header, explicit blank labels, neutral defaults) and keeps per-trait + Part persistent', async () => {
		const ch = freshBlankCharacter('slice-1a-defaults');
		ch.traitSets.push(
			makeTraitSet({
				name: 'Progress',
				noun: 'Step',
				plural: 'Steps',
				view: { header: 'top', outIndicator: true, style: { header: 'default', body: 'default' } },
				traits: [
					{ name: 'Clock', rating: { type: 'Counter', value: [2], range: [0, 10] } },
					{ name: 'Risk', rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] } },
				],
			}),
		);
		ch.traitSets.push(
			makeTraitSet({
				name: 'Branches',
				noun: 'Branch',
				view: { header: 'top', style: { header: 'default', body: 'subtrait-columns' } },
				traits: [{ name: 'Craft', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] }, traits: [] }],
			}),
		);
		ch.traitSets.push(
			makeTraitSet({
				name: 'Pips',
				view: { header: 'top', style: { header: 'default', body: 'pips' } },
				traits: [],
			}),
		);

		const store = createSharedCharacterStore(ch);
		const { container, unmount } = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'edit',
				editing: [],
			}),
		);

		// 1. Counter header is blank by default (never 'XP'); pips default to 5; subtrait-columns defaults to TRAIT / SUBTRAITS
		expect(container.querySelector('[data-set-index="1"] .trait-set-header-counter')).toBeNull();
		expect(
			Array.from(container.querySelectorAll('[data-set-index="2"] .branch-head-col')).map((n) =>
				(n.textContent || '').trim(),
			),
		).toEqual(['TRAIT', 'SUBTRAITS']);
		expect(container.querySelectorAll('[data-set-index="3"] .pip-bubble')).toHaveLength(5);

		// 2. Per-trait + Part stays visible in Edit mode even while set header is focused or rating bar is closed
		fireEvent.click(container.querySelector('[data-set-index="1"] .trait-set-header-inner')!);
		expect(container.querySelector('input.trait-set-name-inline-input')).not.toBeNull();
		const partToggles = container.querySelectorAll('[data-set-index="1"] .btn-trait-part-toggle');
		expect(partToggles).toHaveLength(2);
		expect(partToggles[0].getAttribute('aria-label')).toContain('Part');
		expect((await axe.run(container.firstElementChild as HTMLElement)).violations).toHaveLength(0);

		// Toggling + Badge on a trait with no SFX reveals Badge editor (without Prefix) inside TraitEditor
		fireEvent.click(partToggles[0]);
		const badgeChip = Array.from(
			container.querySelectorAll('[data-set-index="1"] [aria-label="Trait parts"] .organic-part-chip'),
		).find((c) => (c.textContent || '').includes('Badge'))!;
		fireEvent.click(badgeChip);
		expect(getView(store.get().traitSets[1].traits[0])?.badge).toBeTruthy();

		const traitEd = render(
			createElement(SharedTraitEditorHarness, {
				store,
				traitSetID: 1,
				traitID: 0,
				open: true,
				submode: 'edit',
			}),
		);
		expect(traitEd.container.querySelector('.editor-field .editor-label')).not.toBeNull();
		expect(traitEd.container.textContent).toContain('Badge');
		expect(traitEd.container.textContent).not.toContain('Prefix');
		traitEd.unmount();

		// 3. TraitSetEditor stores counter label under view.labels.counter and clears labels to explicit ""
		const setEd = render(
			createElement(SharedTraitSetEditorHarness, {
				store,
				traitSetID: 1,
				open: true,
			}),
		);
		const counterInput = setEd.container.querySelector('input[name="counterLabel"]') as HTMLInputElement | null;
		expect(counterInput).not.toBeNull();
		expect(counterInput!.value).toBe('');
		fireEvent.change(counterInput!, { target: { value: 'Marks' } });
		expect(getView(store.get().traitSets[1])?.labels?.counter).toBe('Marks');
		expect(asRecord(store.get().traitSets[1]).counterLabel).toBeUndefined();
		expect(container.querySelector('[data-set-index="1"] .trait-set-header-counter')?.textContent?.trim()).toBe(
			'Marks',
		);

		fireEvent.change(counterInput!, { target: { value: '' } });
		expect(getView(store.get().traitSets[1])?.labels?.counter).toBeUndefined();
		expect(container.querySelector('[data-set-index="1"] .trait-set-header-counter')).toBeNull();
		setEd.unmount();

		const branchEd = render(
			createElement(SharedTraitSetEditorHarness, {
				store,
				traitSetID: 2,
				open: true,
			}),
		);
		const leftHeading = branchEd.container.querySelector('input[name="subHeadingLeft"]') as HTMLInputElement;
		fireEvent.change(leftHeading, { target: { value: '' } });
		expect(getView(store.get().traitSets[2])?.labels?.left).toBe('');
		expect(container.querySelectorAll('[data-set-index="2"] .branch-head-col')[0].textContent?.trim()).toBe('');
		branchEd.unmount();

		unmount();
	});

	it('guards populated traitless sets from 1-click deletion and avoids nested interactive buttons on set-header dice in Edit mode', async () => {
		const ch = freshBlankCharacter('slice-1b-header');
		ch.traitSets.push(
			makeTraitSet({
				name: 'Showcase Pool',
				noun: 'Die',
				rating: { type: 'Dice', value: [10, 10, 10] },
				view: { header: 'top', style: { header: 'default', body: 'default' } },
				traits: [],
			}),
		);

		const blockRender = render(
			createElement(TraitSetBlock, {
				character: ch,
				traitSetID: 1,
				submode: 'edit',
				editing: [],
			}),
		);

		expect(blockRender.container.querySelector('button[aria-label="Delete set"]')).toBeNull();
		expect(blockRender.container.querySelectorAll('.trait-set-header-inner [role="button"]')).toHaveLength(0);
		expect((await axe.run(blockRender.container.firstElementChild as HTMLElement)).violations).toHaveLength(0);
		blockRender.unmount();

		const onRemoveTraitSet = vi.fn();
		const populatedEditor = render(
			createElement(TraitSetEditor, { character: ch, traitSetID: 1, open: true, onRemoveTraitSet }),
		);
		fireEvent.click(populatedEditor.container.querySelector('button.editor-delete')!);
		expect(onRemoveTraitSet).not.toHaveBeenCalled();
		populatedEditor.unmount();
	});

	it('saves built-in-named sets cleanly, displays preset blurb + edit-in-place via TraitSetMini, and exposes About in #mobile-sheet-menu', async () => {
		characterCurioFunctions.setCustomSetPresets([], { notify: false });
		const ch = freshBlankCharacter('preset-qol-1');
		ch.traitSets.push(
			makeTraitSet({
				name: 'Pool',
				noun: 'Pool',
				traits: [{ name: 'Agility', rating: { type: 'Die', value: [8] } }],
				view: { header: 'top', style: { header: 'default', body: 'default' } },
			}),
		);

		const edRender = render(createElement(TraitSetEditor, { character: ch, traitSetID: 1, open: true }));
		const saveBtn = edRender.container.querySelector('button[aria-label="Save Set Preset"]') as HTMLElement | null;
		expect(saveBtn).not.toBeNull();
		fireEvent.click(saveBtn!);

		const savedList = characterCurioFunctions.getCustomSetPresets();
		expect(savedList).toHaveLength(1);
		expect(savedList[0].id).toBe('custom-pool');
		expect(savedList[0].label).toBe('Custom Pool');
		expect(saveBtn!.textContent).toContain('Saved');
		edRender.unmount();

		const editablePreset = characterCurioFunctions.saveCustomSetPreset(ch.traitSets[1], {
			label: 'Custom Pool',
			blurb: 'Core physical trio',
			overwriteExistingCustom: true,
		})!;
		expect(editablePreset.blurb).toBe('Core physical trio');

		const onEdit = vi.fn();
		const onAdd = vi.fn();
		const cardRender = render(
			createElement(PresetGalleryCard, {
				preset: editablePreset,
				editable: true,
				deletable: true,
				onEdit,
				onAdd,
			}),
		);
		expect(cardRender.container.querySelector('.preset-gallery-blurb')?.textContent?.trim()).toBe('Core physical trio');
		expect(cardRender.container.querySelector('.btn-preset-edit')).not.toBeNull();
		fireEvent.click(cardRender.container.querySelector('.btn-preset-edit')!);
		expect(onEdit).toHaveBeenCalledTimes(1);
		expect(onAdd).not.toHaveBeenCalled();
		expect((await axe.run(cardRender.container.firstElementChild as HTMLElement)).violations).toHaveLength(0);
		cardRender.unmount();

		const miniRender = render(createElement(TraitSetMini, { editingPreset: editablePreset }));
		const labelInput = miniRender.container.querySelector('input[aria-label="Preset Label"]') as HTMLInputElement;
		expect(labelInput.value).toBe('Custom Pool');
		expect((miniRender.container.querySelector('input[aria-label="Preset Blurb"]') as HTMLInputElement).value).toBe(
			'Core physical trio',
		);
		expect(miniRender.container.querySelector('.mini-collision-alert')).toBeNull();
		expect(miniRender.container.querySelector('.mini-save-preset-btn')?.getAttribute('disabled')).toBeNull();

		fireEvent.change(labelInput, { target: { value: 'Hero Core Stats' } });
		fireEvent.change(miniRender.container.querySelector('input[aria-label="Preset Blurb"]')!, {
			target: { value: 'Updated blurb' },
		});
		fireEvent.click(miniRender.container.querySelector('.mini-save-preset-btn')!);
		expect(miniRender.container.querySelector('.mini-save-status.success')).not.toBeNull();
		const updatedList = characterCurioFunctions.getCustomSetPresets();
		expect(updatedList).toHaveLength(1);
		expect(updatedList[0].id).toBe('hero-core-stats');
		expect(updatedList[0].blurb).toBe('Updated blurb');
		miniRender.unmount();
		characterCurioFunctions.setCustomSetPresets([], { notify: false });

		const onNavigate = vi.fn();
		const headerRender = render(
			createElement(AppHeader, {
				mode: 'character',
				submode: 'play',
				hasCharacter: true,
				canUndo: false,
				canRedo: false,
				activeCharacterName: 'Jimmy',
				onNavigate,
			}),
		);
		const aboutBtn = headerRender.container.querySelector('#mobile-sheet-menu button[aria-label="About"]');
		expect(aboutBtn).not.toBeNull();
		fireEvent.click(aboutBtn!);
		expect(onNavigate.mock.calls.some((args) => args[0] === 'about')).toBe(true);
		headerRender.unmount();
	});

	it('defaults warning and error toasts to 5000ms dwell while info stays 2500ms', () => {
		vi.useFakeTimers();
		try {
			const { result } = renderHook(() => useToast(), { wrapper: ToastProvider });
			act(() => {
				result.current.showToast('Info saved');
			});
			expect(result.current.toastTone).toBe('info');
			act(() => {
				vi.advanceTimersByTime(2500);
			});
			expect(result.current.toastMessage).toBeNull();

			act(() => {
				result.current.showToast('Damaged backup', { tone: 'warn' });
			});
			expect(result.current.toastTone).toBe('warn');
			act(() => {
				vi.advanceTimersByTime(3000);
			});
			expect(result.current.toastMessage).toBe('Damaged backup');
			act(() => {
				vi.advanceTimersByTime(2000);
			});
			expect(result.current.toastMessage).toBeNull();

			act(() => {
				result.current.showToast('Storage full', { tone: 'error' });
			});
			expect(result.current.toastTone).toBe('error');
			act(() => {
				vi.advanceTimersByTime(4999);
			});
			expect(result.current.toastMessage).toBe('Storage full');
			act(() => {
				vi.advanceTimersByTime(1);
			});
			expect(result.current.toastMessage).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it('allows inline renaming of curiosity Name and auto-focuses initial play-mutable trait input in Play mode', async () => {
		const ch = freshBlankCharacter('play-inline-rename');
		ch.traitSets.push(
			makeTraitSet({
				id: 'play-traits',
				name: 'Traits',
				noun: 'Trait',
				plural: 'Traits',
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					ratingDisplay: 'rating',
					style: { header: 'default', body: 'default' },
				},
				traits: [{ name: '', description: '', tags: [], traits: [], rating: { type: 'Die', value: [8] } }],
			}),
		);

		const store = createSharedCharacterStore(ch);
		const { container, unmount } = render(
			createElement(SharedSheetHarness, {
				store,
				submode: 'play',
				editing: [],
				isDesktopPillars: true,
			}),
		);

		// 1. Tap curiosity Name in Play mode -> focused inline input -> rename -> blur closes input
		const nameBtn = container.querySelector('.sheet-name-play-btn');
		expect(nameBtn).not.toBeNull();
		fireEvent.click(nameBtn!);

		const nameInput = container.querySelector('.sheet-name-inline-input') as HTMLInputElement | null;
		expect(nameInput).not.toBeNull();
		expect(document.activeElement).toBe(nameInput);
		fireEvent.change(nameInput!, { target: { value: 'Starship Horizon' } });
		expect(store.get().name).toBe('Starship Horizon');
		fireEvent.blur(nameInput!);
		expect(container.querySelector('.sheet-name-inline-input')).toBeNull();
		expect(container.querySelector('.sheet-name-play-btn')?.textContent).toContain('Starship Horizon');

		// 2. Tap initial unnamed trait in play-mutable set -> focused inline input
		const initialTraitBtn = container.querySelector('.trait-set[data-set-index="1"] .trait-title-btn');
		expect(initialTraitBtn).not.toBeNull();
		fireEvent.click(initialTraitBtn!);

		const traitInput = container.querySelector(
			'.trait-set[data-set-index="1"] input.trait-name-inline-input',
		) as HTMLInputElement | null;
		expect(traitInput).not.toBeNull();
		expect(document.activeElement).toBe(traitInput);
		fireEvent.change(traitInput!, { target: { value: 'Hull Integrity' } });
		expect(store.get().traitSets[1].traits[0].name).toBe('Hull Integrity');

		const audit = await axe.run(container.firstElementChild as HTMLElement);
		expect(audit.violations).toHaveLength(0);

		unmount();
	});
});

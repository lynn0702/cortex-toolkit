import { createElement, useEffect, useRef, useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import DiceRoller, { type DiceRollerHandle } from '../src/components/DiceRoller.tsx';
import CharacterSheet from '../src/components/CharacterSheet.tsx';
import SessionNav from '../src/components/SessionNav.tsx';
import { ToastProvider } from '../src/hooks/useToast.tsx';
import type { EditingPath } from '../src/hooks/useHistory.ts';
import { characterCurioFunctions } from '../js/functions.ts';
import { dicePool, type DiceItem, type NamedPool } from '../js/dice-pool.ts';
import { getView, resolveRating, ratingDice, type Character, type SheetTemplate } from '../js/model.ts';
import hammerheadTemplate from '../data/templates/hammerheads-vehicle.template.curio.json';
import { makeCharacter, makePool, makeTrait, makeTraitSet } from './fixtures.ts';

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
				'aria-required-children': { enabled: true },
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

describe('Roller Pool Controls, Outcome Pane, Hammerhead Vehicle, & Edit Pillars', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('removes active pools via .btn-remove-pool while preserving remaining pools and passing axe-core', async () => {
		let currentPools: NamedPool[] = [
			{
				id: 'pool-alice',
				ownerId: 'c1',
				ownerName: 'Alice',
				pool: makePool([{ size: 8, source: 'Bold' }]),
			},
			{
				id: 'pool-bob',
				ownerId: null,
				ownerName: 'Bob',
				pool: makePool([{ size: 6, source: 'd6' }]),
			},
		];
		let currentActiveId = 'pool-bob';

		function PoolRemovalHarness() {
			const [pools, setPools] = useState<NamedPool[]>(currentPools);
			const [activeId, setActiveId] = useState<string>(currentActiveId);
			const [poolVersion, setPoolVersion] = useState(0);

			currentPools = pools;
			currentActiveId = activeId;

			return createElement(DiceRoller, {
				open: true,
				namedPools: pools,
				activePoolId: activeId,
				poolVersion,
				onActivePoolIdChange: (id: string) => setActiveId(id),
				onRemoveNamedPool: (poolId: string) => {
					setPools((prev) => {
						const remaining = prev.filter((p) => p.id !== poolId);
						if (activeId === poolId && remaining[0]) {
							setActiveId(remaining[0].id);
						}
						return remaining;
					});
					setPoolVersion((v) => v + 1);
				},
				onPoolMutate: () => setPoolVersion((v) => v + 1),
			});
		}

		const { container } = render(createElement(PoolRemovalHarness));
		const removeTopBtn = container.querySelector('.btn-remove-pool') as HTMLButtonElement | null;
		expect(removeTopBtn).not.toBeNull();
		expect(removeTopBtn?.disabled).toBe(false);
		expect(container.querySelector('.roller-remove-pool-link')?.textContent).toContain('Remove Pool');

		await runAxeAudit(container);

		fireEvent.click(removeTopBtn!);
		await waitFor(() => {
			expect(currentPools.map((p) => p.ownerName)).toEqual(['Alice']);
			expect(currentActiveId).toBe('pool-alice');
		});
		expect(container.querySelector('.btn-remove-pool')).toBeNull();
		expect(container.querySelectorAll('.pool-tab-btn').length).toBe(1);
	});

	it('supports Solo, single opponent vs <Pool>, and vs All target selection in DiceRoller', () => {
		const rollerRef = { current: null as DiceRollerHandle | null };
		const pools: NamedPool[] = [
			{
				id: 'p-hero',
				ownerId: 'c1',
				ownerName: 'Hero',
				pool: makePool([
					{ size: 8, source: 'Courage' },
					{ size: 6, source: 'Focus' },
				]),
			},
			{
				id: 'p-guard',
				ownerId: null,
				ownerName: 'Guard',
				pool: makePool([{ size: 6, source: 'Watch' }]),
			},
			{
				id: 'p-boss',
				ownerId: null,
				ownerName: 'Boss',
				pool: makePool([{ size: 10, source: 'Armor' }]),
			},
		];

		function TargetHarness() {
			const [activeId, setActiveId] = useState('p-hero');
			return createElement(DiceRoller, {
				ref: (inst: DiceRollerHandle | null) => {
					rollerRef.current = inst;
				},
				open: true,
				namedPools: pools,
				activePoolId: activeId,
				poolVersion: 1,
				onActivePoolIdChange: setActiveId,
			});
		}

		const { container } = render(createElement(TargetHarness));
		const radioButtons = () => Array.from(container.querySelectorAll('.roller-target-chip')) as HTMLButtonElement[];
		expect(radioButtons().map((b) => b.textContent?.trim())).toEqual(['Solo', 'vs Guard', 'vs Boss', 'vs All']);

		// 1. Solo rolls only the active pool (no forced opposition contest)
		fireEvent.click(radioButtons().find((b) => b.textContent?.trim() === 'Solo')!);
		expect(container.querySelector('.roller-roll-btn')?.textContent).toContain('ROLL HERO');
		fireEvent.click(container.querySelector('.roller-roll-btn')!);
		expect(rollerRef.current?.isContestRoll).toBe(false);
		expect(rollerRef.current?.orderedEvaluations.map((ev) => ev.poolId)).toEqual(['p-hero']);

		// 2. Specific opponent rolls active + selected opponent only
		fireEvent.click(radioButtons().find((b) => b.textContent?.trim() === 'vs Boss')!);
		expect(container.querySelector('.roller-roll-btn')?.textContent).toContain('ROLL CONTEST');
		fireEvent.click(container.querySelector('.roller-roll-btn')!);
		expect(rollerRef.current?.isContestRoll).toBe(true);
		expect(rollerRef.current?.orderedEvaluations.map((ev) => ev.poolId)).toEqual(['p-hero', 'p-boss']);

		// 3. vs All rolls all three non-empty pools
		fireEvent.click(radioButtons().find((b) => b.textContent?.trim() === 'vs All')!);
		expect(container.querySelector('.roller-roll-btn')?.textContent).toContain('ROLL CONTEST');
		fireEvent.click(container.querySelector('.roller-roll-btn')!);
		expect(rollerRef.current?.isContestRoll).toBe(true);
		expect(rollerRef.current?.orderedEvaluations.map((ev) => ev.poolId)).toEqual(['p-hero', 'p-guard', 'p-boss']);
	});

	it('transitions cleanly in-chrome to .roller-outcome-pane with zero <dialog> overlays, Log tab, Reroll, and Back to Pool', async () => {
		vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
			matches: query === '(max-width: 48rem)',
			media: query,
			onchange: null,
			addListener: () => {},
			removeListener: () => {},
			addEventListener: () => {},
			removeEventListener: () => {},
			dispatchEvent: () => false,
		}));

		const pools: NamedPool[] = [
			{
				id: 'p-1',
				ownerId: 'c1',
				ownerName: 'Unnamed',
				pool: makePool([
					{ size: 10, source: 'Engines' },
					{ size: 8, source: 'Systems' },
				]),
			},
			{
				id: 'p-2',
				ownerId: null,
				ownerName: 'Tom',
				pool: makePool([
					{ size: 8, source: 'Trouble' },
					{ size: 8, source: 'Hinder' },
				]),
			},
		];

		const { container } = render(
			createElement(DiceRoller, {
				open: true,
				namedPools: pools,
				activePoolId: 'p-1',
				poolVersion: 1,
			}),
		);

		fireEvent.click(container.querySelector('.roller-roll-btn')!);

		await waitFor(() => {
			expect(container.querySelector('.roller-outcome-pane')).not.toBeNull();
		});

		expect(container.querySelectorAll('dialog').length).toBe(0);
		expect(document.body.querySelectorAll('dialog#rollDialog').length).toBe(0);

		const actions = container.querySelector('.roller-outcome-actions');
		expect(actions).not.toBeNull();
		const rerollBtn = actions?.querySelector('.outcome-reroll-btn') as HTMLButtonElement | null;
		const backBtn = actions?.querySelector('.outcome-done-btn') as HTMLButtonElement | null;
		expect(rerollBtn?.textContent).toContain('Reroll');
		expect(backBtn?.textContent).toContain('Back to Pool');

		// Switch Outcome view tab from Dice to Log cleanly inside outcome pane
		const logTab = Array.from(container.querySelectorAll('.roller-view-tabs [role="tab"]')).find(
			(t) => t.textContent?.trim() === 'Log',
		)!;
		fireEvent.click(logTab);
		expect(container.querySelector('.roller-log-view')?.classList.contains('hidden')).toBe(false);

		// Reroll stays inside outcome pane
		fireEvent.click(rerollBtn!);
		expect(container.querySelector('.roller-outcome-pane')).not.toBeNull();

		// Escape closes outcome pane back to pool view WITHOUT bubbling to collapse the parent drawer
		let bubbleEscapeCount = 0;
		const onBubbleEscape = (e: KeyboardEvent) => {
			if (e.key === 'Escape') bubbleEscapeCount += 1;
		};
		window.addEventListener('keydown', onBubbleEscape);
		try {
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			await waitFor(() => {
				expect(container.querySelector('.roller-outcome-pane')).toBeNull();
			});
			expect(bubbleEscapeCount).toBe(0);

			// Subsequent Escape when already back in pool view reaches bubble listeners
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			expect(bubbleEscapeCount).toBe(1);
		} finally {
			window.removeEventListener('keydown', onBubbleEscape);
		}

		// Re-open outcome and verify Back to Pool button returns cleanly to pool view
		fireEvent.click(container.querySelector('.mobile-outcome-trigger')!);
		await waitFor(() => {
			expect(container.querySelector('.roller-outcome-pane')).not.toBeNull();
		});
		fireEvent.click(container.querySelector('.outcome-done-btn')!);
		await waitFor(() => {
			expect(container.querySelector('.roller-outcome-pane')).toBeNull();
			expect(container.querySelector('.roller-roll-btn')).not.toBeNull();
		});
	});

	it('materializes Hammerhead Vehicle with Systems/Engines/Frame main traits and 5 unrated Resource Pools rendering unfilled', () => {
		const vehicle = characterCurioFunctions.findTemplateCharacter(
			hammerheadTemplate as unknown as SheetTemplate,
		) as Character;
		expect(vehicle).toBeTruthy();

		const attrsSet = vehicle.traitSets.find((ts) => ts.name === 'Hammerhead Attributes');
		expect(attrsSet).toBeDefined();
		expect(attrsSet?.traits.map((tr) => tr.name)).toEqual(['Systems', 'Engines', 'Frame']);
		expect(attrsSet?.traits.some((tr) => /Hammerhead (One|Two|Three)/i.test(tr.name || ''))).toBe(false);
		const attrFeatures = getView(attrsSet)?.features as { subtraits?: boolean; description?: boolean } | undefined;
		expect(attrFeatures?.subtraits).toBe(false);
		expect(attrFeatures?.description).toBe(false);

		const resourcesSet = vehicle.traitSets.find((ts) => ts.name === 'Resource Pools');
		expect(resourcesSet).toBeDefined();
		const unassigned = resourcesSet?.traits.find((tr) => tr.name === 'Unassigned Resources');
		expect(ratingDice(resolveRating(unassigned, [resourcesSet]))).toEqual([6, 6, 6, 6, 6, 6, 6]);
		const blankPools = resourcesSet?.traits.filter((tr) => tr.name !== 'Unassigned Resources') || [];
		expect(blankPools.length).toBe(5);
		blankPools.forEach((tr) => {
			expect(ratingDice(resolveRating(tr, [resourcesSet]))).toEqual([]);
		});

		const { container } = render(
			createElement(
				ToastProvider,
				null,
				createElement(CharacterSheet, {
					character: vehicle,
					submode: 'play',
					editing: [],
					dicePool: { items: [] },
					isDesktopPillars: true,
					onUpdateCharacter: () => {},
				}),
			),
		);

		const resEl = container.querySelector('.trait-set[data-set-name="Resource Pools"]');
		expect(resEl).not.toBeNull();
		const rows = Array.from(resEl!.querySelectorAll('.dice-count-row'));
		expect(rows.length).toBe(6);

		const unassignedRow = rows[0];
		expect(unassignedRow.querySelectorAll('.multidie-badge-wrap > span.active').length).toBe(7);
		expect(unassignedRow.querySelectorAll('.btn-play-spend').length).toBe(7);

		for (let i = 1; i < rows.length; i++) {
			expect(rows[i].querySelectorAll('.multidie-badge-wrap > span.active').length).toBe(0);
			expect(rows[i].querySelectorAll('.btn-play-spend').length).toBe(0);
		}
	});

	it('enables Pillar Deck view and adding sets per pillar in Edit mode with zero axe violations', async () => {
		let latestChar = makeCharacter({
			id: 'edit-pillar-char',
			name: 'Hammerhead One',
			view: { pillars: ['prime', 'plus'] },
			traitSets: [
				makeTraitSet({
					id: 'name-set',
					name: 'Name',
					noun: 'Name',
					traits: [],
					view: { style: { body: 'name' }, pillar: 'prime' },
				}),
				makeTraitSet({
					id: 'distinctions',
					name: 'Distinctions',
					traits: [makeTrait({ name: 'Fast Boat', rating: { value: [8] } })],
					view: { pillar: 'prime', style: { body: 'list' } },
				}),
				makeTraitSet({
					id: 'systems',
					name: 'Attributes',
					traits: [makeTrait({ name: 'Engines', rating: { value: [10] } })],
					view: { pillar: 'plus', style: { body: 'list' } },
				}),
			],
		});

		let toggledPillars = false;

		const nav = render(
			createElement(SessionNav, {
				openCharacters: [
					makeCharacter({ id: 'edit-pillar-char', name: 'Hammerhead One' }),
					makeCharacter({ id: 'ally-char', name: 'Rescue Boat' }),
				],
				characterID: 'edit-pillar-char',
				submode: 'edit',
				playViewMode: 'tabs',
				isStudioPanelOpen: false,
				studioPanelTab: 'properties',
				rollerCount: 0,
				isDesktopPillars: true,
				onFocus: () => {},
				onClose: () => {},
				onAdd: () => {},
				onSetPlayView: () => {},
				onToggleStudio: () => {},
				onSaveSession: () => {},
				onTogglePillars: () => {
					toggledPillars = true;
				},
			}),
		);
		const navPillarBtn = nav.container.querySelector('.sheet-bar-pillars') as HTMLButtonElement | null;
		expect(navPillarBtn).not.toBeNull();
		fireEvent.click(navPillarBtn!);
		expect(toggledPillars).toBe(true);

		function EditPillarHarness() {
			const [ch, setCh] = useState<Character>(latestChar);
			const [editing, setEditing] = useState<EditingPath>([]);
			latestChar = ch;
			return createElement(
				ToastProvider,
				null,
				createElement(CharacterSheet, {
					character: ch,
					submode: 'edit',
					editing,
					dicePool: { items: [] as DiceItem[] },
					isDesktopPillars: true,
					onUpdateCharacter: (next: Character) => {
						latestChar = next;
						setCh(next);
					},
					onSelectElement: setEditing,
				}),
			);
		}

		const { container } = render(createElement(EditPillarHarness));
		expect(container.querySelector('.character-sheet.submode-edit.pillar-deck-view')).not.toBeNull();
		expect(container.querySelector('.jump-pill-view-toggle')).not.toBeNull();

		const cols = container.querySelectorAll('.mobile-pillar-column');
		expect(cols.length).toBe(2);
		expect(cols[1].getAttribute('data-pillar-key')).toBe('plus');

		const addSetInPlus = cols[1].querySelector(
			'.pillar-edit-add-bar .btn-sheet-add-primary',
		) as HTMLButtonElement | null;
		expect(addSetInPlus).not.toBeNull();
		fireEvent.click(addSetInPlus!);

		await waitFor(() => {
			expect(latestChar.traitSets.length).toBe(4);
		});
		const createdSet = latestChar.traitSets[3];
		expect(getView(createdSet)?.pillar).toBe('plus');

		await runAxeAudit(container);
	});
});

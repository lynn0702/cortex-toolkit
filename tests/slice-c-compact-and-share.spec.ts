import { createElement, useState } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, within } from '@testing-library/react';
import axe from 'axe-core';
import { CompactTableView } from '../src/components/CompactTableView.tsx';
import { SessionNav } from '../src/components/SessionNav.tsx';
import { countMatchingSharedIds, mergeSharedCharacters } from '../js/share.ts';
import { characterCurioStorage } from '../js/storage.ts';
import type { Character } from '../js/model.ts';
import { makeCharacter, makeTrait, makeTraitSet } from './fixtures.ts';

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
			throw new Error(`Accessibility violations detected:\n\n${summary}`);
		}
	} finally {
		if (needsAttach && container.parentNode) {
			container.parentNode.removeChild(container);
		}
	}
}

function makeRichSheet(
	id: string,
	name: string,
	opts: { game?: string; tags?: string[]; pp?: number | null } = {},
): Character {
	return makeCharacter({
		id,
		name,
		plotPoints: opts.pp === undefined ? 2 : opts.pp,
		tags: opts.tags ?? [],
		traitSets: [
			makeTraitSet({
				id: 'name',
				name: 'Name',
				view: { style: { body: 'name' } },
				traits: opts.game ? [makeTrait({ id: 'game', noun: 'Game', name: 'Game', description: opts.game })] : [],
			}),
			makeTraitSet({
				id: 'distinctions',
				name: 'Distinctions',
				traits: [
					makeTrait({
						id: 'd1',
						name: 'Void Pilot',
						rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
						view: { altRoll: { die: 4, ppDelta: 1, label: 'Hinder' } },
					}),
					makeTrait({
						id: 'd-spent',
						name: 'Spent Trait',
						spent: true,
						rating: { type: 'Die', value: [6] },
					}),
				],
			}),
			makeTraitSet({
				id: 'status',
				name: 'Status',
				traits: [
					makeTrait({
						id: 's1',
						name: 'Armor',
						rating: { type: 'Counter', value: [3], range: [0, 5] },
					}),
					makeTrait({
						id: 's2',
						name: 'Shield',
						rating: { type: 'Pip', value: [true, false, false], range: [3] },
					}),
				],
			}),
			makeTraitSet({
				id: 'hidden-set',
				name: 'GM Secret',
				view: { visibility: 'hidden' },
				traits: [makeTrait({ id: 'hs1', name: 'Hidden Note', rating: { type: 'Die', value: [10] } })],
			}),
		],
	});
}

describe('Slice C: Compact GM Table View & Smart Share Update', () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it('renders CompactTableView, filters tags, steps PP, stages dice + alt-roll, and passes axe-core WCAG 2.2 AA', async () => {
		const c1 = makeRichSheet('c1', 'Aria Vance', { game: 'Starflight', tags: ['PC'], pp: 2 });
		const c2 = makeCharacter({
			id: 'c2',
			name: 'Security Droid',
			plotPoints: null,
			tags: ['GMC'],
			traitSets: [
				makeTraitSet({
					id: 'swarm',
					name: 'Swarm',
					traits: [makeTrait({ id: 'sw1', name: 'Blaster Volley', rating: { type: 'Dice', value: [6, 6] } })],
				}),
			],
		});

		const stagedCalls: unknown[] = [];
		const openSheetSpy = vi.fn();
		const closeSpy = vi.fn();

		function Harness() {
			const [chars, setChars] = useState<Character[]>([c1, c2]);
			const [activeId, setActiveId] = useState<string>('c1');
			return createElement(CompactTableView, {
				openCharacters: chars,
				activeCharacterId: activeId,
				onFocusCharacter: setActiveId,
				onOpenFullSheet: openSheetSpy,
				onCloseCharacter: closeSpy,
				onUpdateCharacter: (updated) => {
					setChars((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
				},
				onAddDieToRoller: (dieData) => stagedCalls.push(dieData),
			});
		}

		const { container, getByRole, queryByRole, unmount } = render(createElement(Harness));

		// Both cards visible, hidden set & spent trait omitted
		const ariaCard = getByRole('article', { name: 'Aria Vance' });
		expect(getByRole('article', { name: 'Security Droid' })).toBeTruthy();
		expect(within(ariaCard).queryByText('GM Secret')).toBeNull();
		expect(within(ariaCard).queryByText('Spent Trait')).toBeNull();
		expect(within(ariaCard).getByText('3')).toBeTruthy();
		expect(within(ariaCard).getByText('1/3')).toBeTruthy();

		// PP stepper increments cleanly
		expect(ariaCard.querySelector('.compact-pp-value')?.textContent).toBe('2');
		fireEvent.click(within(ariaCard).getByRole('button', { name: 'Increase PP for Aria Vance' }));
		expect(ariaCard.querySelector('.compact-pp-value')?.textContent).toBe('3');

		// Stage primary trait die + alt-roll die + multi-die trait
		fireEvent.click(within(ariaCard).getByRole('button', { name: 'Stage Void Pilot d8' }));
		fireEvent.click(within(ariaCard).getByRole('button', { name: 'Hinder Void Pilot d4' }));
		fireEvent.click(getByRole('button', { name: 'Stage Blaster Volley 2d6' }));

		expect(stagedCalls).toEqual([
			{ size: 8, source: 'Void Pilot', hitches: 1, keepsExtra: 0 },
			{ size: 4, source: 'Void Pilot (Hinder)', hitches: 1, keepsExtra: 0, ppDelta: 1 },
			[
				{ size: 6, source: 'Blaster Volley', hitches: 1, keepsExtra: 0 },
				{ size: 6, source: 'Blaster Volley', hitches: 1, keepsExtra: 0 },
			],
		]);

		// Filter by GMC hides Aria Vance
		fireEvent.click(getByRole('button', { name: 'GMC' }));
		expect(queryByRole('article', { name: 'Aria Vance' })).toBeNull();
		expect(getByRole('article', { name: 'Security Droid' })).toBeTruthy();

		fireEvent.click(getByRole('button', { name: 'All (2)' }));
		fireEvent.click(getByRole('button', { name: 'Edit Aria Vance' }));
		expect(openSheetSpy).toHaveBeenCalledWith('c1', 'edit');

		fireEvent.click(getByRole('button', { name: 'Close Security Droid from session' }));
		expect(closeSpy).toHaveBeenCalledWith('c2');

		await runAxeAudit(container);
		unmount();
	});

	it('exposes Side-by-Side, Compact, and Tabbed play view modes in SessionNav', () => {
		const c1 = makeRichSheet('c1', 'Aria Vance');
		const c2 = makeRichSheet('c2', 'Security Droid');
		const setPlayViewSpy = vi.fn();

		const { getByRole, unmount } = render(
			createElement(SessionNav, {
				openCharacters: [c1, c2],
				characterID: 'c1',
				submode: 'play',
				playViewMode: 'compact',
				onSetPlayView: setPlayViewSpy,
			}),
		);

		expect(getByRole('button', { name: /Side-by-Side/i }).getAttribute('aria-pressed')).toBe('false');
		const compactBtn = getByRole('button', { name: 'Compact' });
		expect(compactBtn.getAttribute('aria-pressed')).toBe('true');
		fireEvent.click(compactBtn);
		expect(setPlayViewSpy).toHaveBeenCalledWith('compact');
		unmount();
	});

	it('merges shared curiosities in update mode (in-place) vs copy mode (remapped IDs & internal refs)', () => {
		const existingHero = makeRichSheet('hero-1', 'Aria v1', { pp: 1 });
		const existingOther = makeRichSheet('other-1', 'Bram', { pp: 2 });

		const incomingUpdatedHero = makeRichSheet('hero-1', 'Aria v2', { pp: 5 });
		const incomingShip = makeCharacter({
			id: 'ship-1',
			name: 'Starhopper',
			traitSets: [makeTraitSet({ id: 'pilot', name: 'Pilot', ref: 'hero-1' })],
		});

		expect(countMatchingSharedIds([existingHero, existingOther], [incomingUpdatedHero, incomingShip])).toBe(1);

		const updated = mergeSharedCharacters([existingHero, existingOther], [incomingUpdatedHero, incomingShip], 'update');
		expect(updated.updatedCount).toBe(1);
		expect(updated.addedCount).toBe(1);
		expect(updated.openedIds).toEqual(['hero-1', 'ship-1']);
		expect(updated.nextCharacters.map((c) => c.name)).toEqual(['Aria v2', 'Bram', 'Starhopper']);
		expect(updated.nextCharacters[0].plotPoints).toBe(5);

		const copied = mergeSharedCharacters([existingHero, existingOther], [incomingUpdatedHero, incomingShip], 'copy');
		expect(copied.updatedCount).toBe(0);
		expect(copied.addedCount).toBe(2);
		expect(copied.nextCharacters.map((c) => c.name)).toEqual(['Aria v1', 'Bram', 'Aria v2', 'Starhopper']);
		const copiedHeroId = copied.nextCharacters[2].id;
		expect(copiedHeroId).not.toBe('hero-1');
		expect(copied.nextCharacters[3].traitSets?.[0]?.ref).toBe(copiedHeroId);
	});

	it('persists compact playViewMode in storage without downgrading to split', async () => {
		await characterCurioStorage.save({
			characters: [],
			openCharacterIDs: [],
			playViewMode: 'compact',
			rollerPosition: 'left',
			templates: [],
			presets: [],
			preferences: { version: 1, global: {}, characters: {} },
		});
		const loaded = await characterCurioStorage.load();
		expect(loaded.playViewMode).toBe('compact');
	});
});

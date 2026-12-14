import { createElement, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, within } from '@testing-library/react';
import axe from 'axe-core';
import TraitSetBlock from '../src/components/TraitSetBlock.tsx';
import TraitSetEditor from '../src/components/TraitSetEditor.tsx';
import { ToastProvider } from '../src/hooks/useToast.tsx';
import { characterCurioFunctions } from '../js/functions.ts';
import { dicePool } from '../js/dice-pool.ts';
import { materializeCharacter, toLayeredEntity } from '../js/layered-materialize.ts';
import { resolveAltRoll, getView, type Character } from '../js/model.ts';
import { buildHinderSfxTrait } from '../js/sfx-composer.ts';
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

function BlockHarness({
	initialCharacter,
	traitSetID = 0,
	submode,
	onAddDieToRoller = () => {},
}: {
	initialCharacter: Character;
	traitSetID?: number;
	submode: 'edit' | 'play' | 'print';
	onAddDieToRoller?: (die: unknown) => void;
}) {
	const [character, setCharacter] = useState<Character>(initialCharacter);
	const [editing, setEditing] = useState<Array<string | number>>([]);
	return createElement(
		ToastProvider,
		null,
		createElement(TraitSetBlock, {
			character,
			traitSetID,
			submode,
			editing,
			onUpdateCharacter: setCharacter,
			onSelectElement: (sel) => setEditing(sel as Array<string | number>),
			onAddDieToRoller,
		}),
	);
}

function EditorHarness({
	initialCharacter,
	traitSetID = 0,
	onLatest,
}: {
	initialCharacter: Character;
	traitSetID?: number;
	onLatest?: (ch: Character) => void;
}) {
	const [character, setCharacter] = useState<Character>(initialCharacter);
	return createElement(
		ToastProvider,
		null,
		createElement(TraitSetEditor, {
			character,
			traitSetID,
			open: true,
			standalone: true,
			onSelectElement: () => {},
			onUpdateCharacter: (next) => {
				setCharacter(next);
				onLatest?.(next);
			},
			onRemoveTraitSet: () => {},
		}),
	);
}

describe('Slice A Primitives: Set-Level SFX, Portraitless Arc, and Pill Grid', () => {
	describe('1. Set-Level SFX authoring, filtering, and layered round-trip', () => {
		it('adds + Hinder, + Limit, and Build SFX entries, edits, deletes, and never duplicates in list/tally/roller', () => {
			let latestChar = makeCharacter({
				name: 'Interceptor',
				traitSets: [
					makeTraitSet({
						name: 'Distinctions',
						noun: 'Distinction',
						rating: { type: 'Die', value: [8], range: [8] },
						traits: [
							makeTrait({ name: 'Armored Hull', rating: { type: 'Die', value: [8], range: [8] } }),
							makeTrait({ name: 'Twin Thrusters', rating: { type: 'Die', value: [8], range: [8] } }),
						],
					}),
				],
			});

			const editorRender = render(
				createElement(EditorHarness, {
					initialCharacter: latestChar,
					onLatest: (c) => {
						latestChar = c;
					},
				}),
			);

			fireEvent.click(editorRender.getByRole('button', { name: '+ Hinder' }));
			fireEvent.click(editorRender.getByRole('button', { name: '+ Limit' }));
			fireEvent.click(editorRender.getByRole('button', { name: 'Build SFX' }));
			fireEvent.change(editorRender.getByLabelText('SFX Name'), { target: { value: 'Afterburner' } });
			fireEvent.click(editorRender.getByRole('button', { name: 'Add SFX' }));

			const setTraits = latestChar.traitSets![0].traits!;
			const blockEntries = setTraits.filter((t) => getView(t)?.part === 'block');
			expect(blockEntries.map((b) => b.name)).toEqual(['Hinder', 'Limit', 'Afterburner']);

			// Die tally excludes set-level Hinder d4 so only 2x d8 Distinctions count
			const tally = editorRender.container.querySelector('.editor-die-tally-values');
			expect(tally?.textContent).toBe('2×d8');

			// Edit and remove Afterburner
			const nameInputs = editorRender.getAllByLabelText('Set SFX Name') as HTMLInputElement[];
			expect(nameInputs.length).toBe(3);
			fireEvent.change(nameInputs[2], { target: { value: 'Boosted Burn' } });
			expect(latestChar.traitSets![0].traits!.filter((t) => getView(t)?.part === 'block').map((b) => b.name)).toContain(
				'Boosted Burn',
			);

			fireEvent.click(editorRender.getByRole('button', { name: 'Remove Boosted Burn' }));
			expect(latestChar.traitSets![0].traits!.filter((t) => getView(t)?.part === 'block').map((b) => b.name)).toEqual([
				'Hinder',
				'Limit',
			]);
			editorRender.unmount();

			// Render in TraitSetBlock: <ul className="sfx"> shows Hinder & Limit; TraitSetList has only 2 traits
			const blockRender = render(createElement(BlockHarness, { initialCharacter: latestChar, submode: 'play' }));
			const sfxItems = Array.from(blockRender.container.querySelectorAll('.trait-set-body > ul.sfx > li'));
			expect(sfxItems.map((el) => el.querySelector('.sfx-name')?.textContent)).toEqual(['Hinder', 'Limit']);
			const listRows = Array.from(blockRender.container.querySelectorAll('.trait-list > .trait'));
			expect(listRows.length).toBe(2);
			blockRender.unmount();

			// Dice pool trait extraction includes set-level Distinctions d8 and skips set-level SFX entries
			const extracted = dicePool.flattenCharacterTraits(latestChar);
			expect(extracted.map((e) => e.name)).toEqual(['Distinctions', 'Armored Hull', 'Twin Thrusters']);

			// Lossless layered serialize -> materialize round-trip preserves set-level part:'block'
			const layered = toLayeredEntity(latestChar as unknown as Record<string, unknown>);
			const roundTripped = materializeCharacter(layered as Parameters<typeof materializeCharacter>[0], null);
			const rtSets = (roundTripped.traitSets || []) as Array<{
				traits?: Array<{ name?: string; view?: { part?: string } }>;
			}>;
			expect((rtSets[0]?.traits || []).filter((t) => t?.view?.part === 'block').map((t) => t.name)).toEqual([
				'Hinder',
				'Limit',
			]);
		});
	});

	describe('2. Shared set-level altRoll / Hinder inheritance', () => {
		it('inherits set-level block Hinder for rated traits, respects trait-level override, and stages d4 +1 PP in Play mode', () => {
			const hinderBlock = buildHinderSfxTrait();
			const ownAltTrait = makeTrait({
				name: 'Overdrive Core',
				rating: { type: 'Die', value: [8], range: [8] },
				traits: [
					makeTrait({
						name: 'Burnout',
						ppDelta: 1,
						rating: { type: 'Die', value: [6], range: [6] },
						view: { part: 'block' },
					}),
				],
			});
			const sharedTrait = makeTrait({
				name: 'Agile Frame',
				rating: { type: 'Die', value: [8], range: [8] },
			});
			const unratedTrait = makeTrait({
				name: 'Callsign Note',
				rating: undefined,
			});
			const traitSet = makeTraitSet({
				name: 'Systems',
				traits: [hinderBlock, sharedTrait, ownAltTrait, unratedTrait],
			});

			expect(resolveAltRoll(sharedTrait, traitSet)).toMatchObject({ die: 4, ppDelta: 1, label: 'Hinder' });
			expect(resolveAltRoll(ownAltTrait, traitSet)).toMatchObject({ die: 6, ppDelta: 1, label: 'Burnout' });
			expect(resolveAltRoll(hinderBlock, traitSet)).toBeNull();
			expect(resolveAltRoll(unratedTrait, traitSet)).toBeNull();

			const staged: unknown[] = [];
			const playChar = makeCharacter({ name: 'Valkyrie', traitSets: [traitSet] });
			const playRender = render(
				createElement(BlockHarness, {
					initialCharacter: playChar,
					submode: 'play',
					onAddDieToRoller: (d) => staged.push(d),
				}),
			);

			const agileRow = playRender.container.querySelector('[data-trait-name="Agile Frame"]') as HTMLElement;
			const altBtn = within(agileRow).getByRole('button', { name: 'Take d4 +PP' });
			fireEvent.click(altBtn);
			expect(staged.length).toBe(1);
			expect(staged[0]).toMatchObject({ size: 4, ppDelta: 1, source: 'Agile Frame (Hinder)' });

			const overdriveRow = playRender.container.querySelector('[data-trait-name="Overdrive Core"]') as HTMLElement;
			expect(within(overdriveRow).getByRole('button', { name: 'Take d6 +PP' })).toBeTruthy();

			const unratedRow = playRender.container.querySelector('[data-trait-name="Callsign Note"]') as HTMLElement;
			expect(unratedRow.querySelector('.btn-hinder-pill')).toBeNull();
			playRender.unmount();
		});
	});

	describe('3. Portraitless shallow arc (shape: none, array: arc)', () => {
		it('renders ribbon SVG + arc-positioned traits with zero .portrait-circle/.ring-portrait-dropzone and keeps shape:none in editor', () => {
			const char = makeCharacter({
				name: 'Starhopper',
				traitSets: [
					makeTraitSet({
						name: 'Capabilities',
						noun: 'Attribute',
						view: {
							border: { shape: 'block', color: 'primary' },
							frame: { shape: 'none', array: 'arc', traitsSpan: [-55, 55] },
							style: { header: 'top', body: 'default' },
						},
						traits: [
							makeTrait({ name: 'Maneuver', rating: { type: 'Die', value: [8] }, view: { ring: true } }),
							makeTrait({ name: 'Sensors', rating: { type: 'Die', value: [6] }, view: { ring: true } }),
							makeTrait({ name: 'Firepower', rating: { type: 'Die', value: [10] }, view: { ring: true } }),
							buildHinderSfxTrait(),
						],
					}),
				],
			});

			const editRender = render(createElement(BlockHarness, { initialCharacter: char, submode: 'edit' }));
			const root = editRender.container;
			expect(root.querySelector('.portrait.portrait-arc-ribbon')).not.toBeNull();
			expect(root.querySelector('.frame-arc-ribbon-svg')).not.toBeNull();
			expect(root.querySelector('.ring-grid.arc-ribbon-grid')).not.toBeNull();
			expect(root.querySelectorAll('.ring-trait').length).toBe(3);
			expect(Array.from(root.querySelectorAll('.ring-trait-name')).map((el) => el.textContent)).toEqual([
				'Maneuver',
				'Sensors',
				'Firepower',
			]);
			// Set-level Hinder must NOT leak into ring slots or body trait list
			expect(root.querySelectorAll('.portrait-circle').length).toBe(0);
			expect(root.querySelectorAll('.ring-portrait-dropzone').length).toBe(0);
			expect(root.querySelectorAll('.trait-list').length).toBe(0);
			expect(root.querySelectorAll('.trait-set-body > ul.sfx > li').length).toBe(1);
			editRender.unmount();

			// Selecting Trait Array: Arc on a portraitless set preserves shape: 'none' and exposes Frame Width
			let editorLatest = makeCharacter({
				name: 'Blank',
				traitSets: [
					makeTraitSet({
						name: 'Hull Arc',
						traits: [makeTrait({ name: 'Speed', rating: { type: 'Die', value: [8] } })],
					}),
				],
			});
			const editorRender = render(
				createElement(EditorHarness, {
					initialCharacter: editorLatest,
					onLatest: (c) => {
						editorLatest = c;
					},
				}),
			);
			const layoutGroup = within(editorRender.container).getByText('Layout').closest('details')!;
			fireEvent.click(within(layoutGroup).getByRole('button', { name: 'Arc' }));
			const updatedFrame = getView(editorLatest.traitSets![0])?.frame as { shape?: string; array?: string };
			expect(updatedFrame?.array).toBe('arc');
			expect(updatedFrame?.shape).toBe('none');
			expect(within(layoutGroup).getByText('Frame Width')).toBeTruthy();
			editorRender.unmount();
		});
	});

	describe('4. Structural Pill-Badge Grid (style.body === pill-grid)', () => {
		it('selects Pill Grid in TraitSetEditor, renders .trait-set-style-pill-grid, stages Play dice, edits inline, and passes axe', async () => {
			let editorLatest = makeCharacter({
				name: 'Crew',
				traitSets: [
					makeTraitSet({
						name: 'Systems',
						noun: 'System',
						traits: [
							makeTrait({ name: 'Engines', rating: { type: 'Die', value: [8] } }),
							makeTrait({ name: 'Shields', rating: { type: 'Die', value: [6] } }),
						],
					}),
				],
			});

			const editorRender = render(
				createElement(EditorHarness, {
					initialCharacter: editorLatest,
					onLatest: (c) => {
						editorLatest = c;
					},
				}),
			);
			const styleSelect = editorRender.getByLabelText('Style') as HTMLSelectElement;
			fireEvent.change(styleSelect, { target: { value: 'pill-grid' } });
			expect(getView(editorLatest.traitSets![0])?.style?.body).toBe('pill-grid');
			expect(characterCurioFunctions.isValidCurrentCharacter(editorLatest)).toBe(true);
			editorRender.unmount();

			// Play mode staging + axe
			const staged: unknown[] = [];
			const playRender = render(
				createElement(BlockHarness, {
					initialCharacter: editorLatest,
					submode: 'play',
					onAddDieToRoller: (d) => staged.push(d),
				}),
			);
			const section = playRender.container.querySelector('section.trait-set');
			expect(section?.classList.contains('trait-set-style-pill-grid')).toBe(true);
			fireEvent.click(playRender.getByRole('button', { name: 'Stage d8 from Engines' }));
			expect(staged[0]).toMatchObject({ size: 8, source: 'Engines' });
			await runAxeAudit(playRender.container);
			playRender.unmount();

			// Edit mode inline editing + axe
			const editRender = render(createElement(BlockHarness, { initialCharacter: editorLatest, submode: 'edit' }));
			fireEvent.click(editRender.getByRole('button', { name: 'Engines edit' }));
			const inlineInput = editRender.container.querySelector('.trait-name-inline-input') as HTMLInputElement | null;
			expect(inlineInput).not.toBeNull();
			await runAxeAudit(editRender.container);
			editRender.unmount();
		});
	});
});

import { createElement } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import CharacterSheet from '../src/components/CharacterSheet.tsx';
import TraitSetBlock from '../src/components/TraitSetBlock.tsx';
import { makeCharacter, makeTrait, makeTraitSet } from './fixtures.ts';

describe('Gate 2 regression probes: print roles, subtraits & inline bar exclusivity', () => {
	it('controls printBlank subtrait placeholders strictly via features.subtraits', () => {
		const charFalse = makeCharacter({
			traitSets: [
				makeTraitSet({
					id: 'set-false',
					name: 'Distinctions',
					view: { features: { subtraits: false } },
					traits: [makeTrait({ name: 'Brave', rating: { type: 'Die', value: [8] } })],
				}),
			],
		});
		const rFalse = render(
			createElement(TraitSetBlock, {
				character: charFalse,
				traitSetID: 0,
				submode: 'print',
				printBlank: true,
				editing: [],
			}),
		);
		expect(rFalse.container.querySelectorAll('ul.subtraits').length).toBe(0);
		rFalse.unmount();

		const charTrue = makeCharacter({
			traitSets: [
				makeTraitSet({
					id: 'set-true',
					name: 'Skills',
					view: { features: { subtraits: true } },
					traits: [makeTrait({ name: 'Move', rating: { type: 'Die', value: [8] } })],
				}),
			],
		});
		const rTrue = render(
			createElement(TraitSetBlock, {
				character: charTrue,
				traitSetID: 0,
				submode: 'print',
				printBlank: true,
				editing: [],
			}),
		);
		expect(rTrue.container.querySelectorAll('ul.subtraits').length).toBe(1);
		expect(rTrue.container.querySelectorAll('.subtrait-blank-line').length).toBe(1);
		rTrue.unmount();

		const charOmitted = makeCharacter({
			traitSets: [
				makeTraitSet({
					id: 'set-omitted',
					name: 'Attributes',
					view: {},
					traits: [makeTrait({ name: 'Agility', rating: { type: 'Die', value: [8] } })],
				}),
			],
		});
		const rOmitted = render(
			createElement(TraitSetBlock, {
				character: charOmitted,
				traitSetID: 0,
				submode: 'print',
				printBlank: true,
				editing: [],
			}),
		);
		expect(rOmitted.container.querySelectorAll('ul.subtraits').length).toBe(0);
		rOmitted.unmount();
	});

	it('omits interactive roles and tabIndex in submode="print" on headerless Dice pool sets', () => {
		const char = makeCharacter({
			traitSets: [
				makeTraitSet({
					id: 'dice-pool-no-header',
					name: 'Doom Pool',
					rating: { type: 'Dice', value: [6, 8], range: [4, 6, 8, 10, 12] },
					view: { header: 'none' },
					traits: [],
				}),
			],
		});
		const { container, unmount } = render(
			createElement(TraitSetBlock, {
				character: char,
				traitSetID: 0,
				submode: 'print',
				printBlank: false,
				editing: [],
			}),
		);
		const interactiveEls = container.querySelectorAll(
			'[role="button"], [role="checkbox"], [role="spinbutton"], [tabindex]',
		);
		expect(interactiveEls.length).toBe(0);
		unmount();
	});

	it('maintains inline exclusivity across TraitSetName, poolAddOpen, and add-set without render-phase setState', () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const char = makeCharacter({
				traitSets: [
					makeTraitSet({
						id: 'name',
						name: 'Name',
						view: { style: { body: 'name' } },
						traits: [],
					}),
					makeTraitSet({
						id: 'pool-set',
						name: 'Pool',
						pool: true,
						rating: { type: 'Dice', value: [6, 8], range: [4, 6, 8, 10, 12] },
						traits: [
							makeTrait({
								name: 'My Pool',
								pool: true,
								rating: { type: 'Dice', value: [6, 8], range: [4, 6, 8, 10, 12] },
							}),
						],
					}),
				],
			});

			const { container, unmount } = render(
				createElement(CharacterSheet, {
					character: char,
					submode: 'edit',
					editing: [],
					onUpdateCharacter: () => {},
					onSelectElement: () => {},
				}),
			);

			const nameInput = container.querySelector('input.sheet-name-inline-input') as HTMLElement;
			const poolAddBtn = container.querySelector('.btn-pool-add-die') as HTMLElement;
			const presetsToggleBtn = container.querySelector('.btn-presets-toggle') as HTMLElement;
			expect(nameInput).not.toBeNull();
			expect(poolAddBtn).not.toBeNull();
			expect(presetsToggleBtn).not.toBeNull();

			// Opening poolAddOpen while TraitSetName bar is open closes TraitSetName bar cleanly
			fireEvent.focus(nameInput);
			expect(container.querySelector('.inline-style-bar')).not.toBeNull();
			fireEvent.click(poolAddBtn);
			expect(container.querySelector('.pool-add-picker')).not.toBeNull();
			expect(container.querySelector('.inline-style-bar')).toBeNull();

			// Escape closes FontPicker before closing TraitSetName InlineStyleBar
			fireEvent.focus(nameInput);
			const fontPickerInput = container.querySelector('.inline-style-bar .font-picker-input') as HTMLElement;
			expect(fontPickerInput).not.toBeNull();
			fireEvent.focus(fontPickerInput);
			expect(container.querySelector('.font-picker-control.is-open')).not.toBeNull();
			fireEvent.keyDown(fontPickerInput, { key: 'Escape' });
			expect(container.querySelector('.font-picker-control.is-open')).toBeNull();
			expect(container.querySelector('.inline-style-bar')).not.toBeNull();

			// Opening CharacterSheet add-set drawer closes poolAddOpen and vice versa
			fireEvent.click(poolAddBtn);
			expect(container.querySelector('.pool-add-picker')).not.toBeNull();
			fireEvent.click(presetsToggleBtn);
			expect(container.querySelector('.inline-add-set-area')).not.toBeNull();
			expect(container.querySelector('.pool-add-picker')).toBeNull();

			fireEvent.focus(nameInput);
			expect(container.querySelector('.inline-style-bar')).not.toBeNull();
			expect(container.querySelector('.inline-add-set-area')).toBeNull();

			const renderPhaseErrors = errorSpy.mock.calls.filter((args) =>
				args.some((a) => typeof a === 'string' && a.includes('Cannot update a component')),
			);
			expect(renderPhaseErrors.length).toBe(0);

			unmount();
		} finally {
			errorSpy.mockRestore();
		}
	});
});

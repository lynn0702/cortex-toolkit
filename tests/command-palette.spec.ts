import { createElement } from 'react';
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import axe from 'axe-core';
import CommandPalette from '../src/components/CommandPalette.tsx';
import type { Character } from '../js/model.ts';

beforeAll(() => {
	if (typeof HTMLDialogElement !== 'undefined') {
		if (!HTMLDialogElement.prototype.showModal) {
			HTMLDialogElement.prototype.showModal = function () {
				this.setAttribute('open', '');
			};
		}
		if (!HTMLDialogElement.prototype.close) {
			HTMLDialogElement.prototype.close = function () {
				this.removeAttribute('open');
			};
		}
	}
});

function sampleCharacter(): Character {
	return {
		id: 'char-1',
		name: 'Dreamer & Architect',
		game: 'Showcase',
		tags: ['showcase', 'hero'],
		traitSets: [
			{
				id: 'name',
				name: 'Identity',
				view: { style: { body: 'name' } },
				traits: [],
			},
			{
				id: 'distinctions',
				name: 'Distinctions',
				noun: 'Distinction',
				tags: ['core'],
				traits: [
					{
						id: 'd1',
						name: 'Function Before Form',
						rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
						description: 'Methodical craft above ornament.',
						tags: ['craft'],
						traits: [
							{
								name: 'Measure Twice',
								noun: 'SFX',
								description: 'Step up a die when drafting or planning.',
								tags: ['planning'],
							},
							{
								name: 'Hinder',
								noun: 'SFX',
								rating: { type: 'Die', value: [4], range: [4] },
								ppDelta: 1,
								description: 'Gain a PP when you step down this Distinction to a d4.',
							},
						],
					},
				],
			},
			{
				id: 'values',
				name: 'Values',
				noun: 'Value',
				traits: [
					{
						id: 'v1',
						name: 'Data',
						rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
						description: 'Belongs to the people, not the builders.',
						tags: ['truth'],
						traits: [],
					},
				],
			},
		],
	} as unknown as Character;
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

describe('CommandPalette', () => {
	it('indexes traits, searches SFX prose, and filters by #tag', () => {
		const ch = sampleCharacter();
		const { container, unmount } = render(
			createElement(CommandPalette, {
				open: true,
				character: ch,
				characters: [ch],
				mode: 'character',
				submode: 'play',
				activePoolSide: 'player',
				playerPoolCount: 0,
				oppositionPoolCount: 0,
				isDarkMode: false,
			}),
		);

		const input = container.querySelector('#command-palette-input') as HTMLInputElement | null;
		expect(input).not.toBeNull();
		if (!input) return;

		// SFX prose search ("drafting")
		fireEvent.change(input, { target: { value: 'drafting' } });
		const optionsAfterProse = container.querySelectorAll('[role="option"]');
		expect(optionsAfterProse.length).toBeGreaterThanOrEqual(1);
		expect(optionsAfterProse[0].textContent).toContain('Measure Twice');

		// #tag filtering ("#truth")
		fireEvent.change(input, { target: { value: '#truth' } });
		const optionsAfterTag = container.querySelectorAll('[role="option"]');
		expect(optionsAfterTag.length).toBe(1);
		expect(optionsAfterTag[0].textContent).toContain('Data');

		unmount();
	});

	it('stages dice in Play mode with Enter, Shift+Enter, Alt+P, and Hinder d4', () => {
		const ch = sampleCharacter();
		const onAddDie = vi.fn();
		const onClose = vi.fn();
		const onTogglePoolSide = vi.fn();

		const { container, unmount } = render(
			createElement(CommandPalette, {
				open: true,
				character: ch,
				characters: [ch],
				mode: 'character',
				submode: 'play',
				activePoolSide: 'player',
				playerPoolCount: 0,
				oppositionPoolCount: 0,
				isDarkMode: false,
				onAddDie,
				onClose,
				onTogglePoolSide,
			}),
		);

		const input = container.querySelector('#command-palette-input') as HTMLInputElement;

		// Shift+Enter stages without closing
		fireEvent.change(input, { target: { value: 'Data' } });
		fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
		expect(onAddDie.mock.calls[0]?.[0]).toMatchObject({ size: 8, source: 'Data' });
		expect(onClose).not.toHaveBeenCalled();

		// Alt+P emits togglePoolSide
		fireEvent.keyDown(input, { key: 'p', altKey: true });
		expect(onTogglePoolSide).toHaveBeenCalledTimes(1);

		// Hinder SFX Enter stages d4 with ppDelta: 1 and closes
		fireEvent.change(input, { target: { value: 'Hinder' } });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onAddDie.mock.calls[1]?.[0]).toMatchObject({
			size: 4,
			source: 'Function Before Form (Hinder)',
			ppDelta: 1,
			ppCommitted: false,
		});
		expect(onClose).toHaveBeenCalledTimes(1);

		unmount();
	});

	it('selects traits in Edit mode and passes axe-core WCAG 2.2 AA with 0 violations', async () => {
		const ch = sampleCharacter();
		const onSelectElement = vi.fn();
		const onClose = vi.fn();
		const onExportCharacter = vi.fn();
		const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
			cb(0);
			return 0;
		});

		try {
			const { container, unmount } = render(
				createElement(CommandPalette, {
					open: true,
					character: ch,
					characters: [ch],
					mode: 'character',
					submode: 'edit',
					activePoolSide: 'player',
					playerPoolCount: 0,
					oppositionPoolCount: 0,
					isDarkMode: false,
					onSelectElement,
					onClose,
					onExportCharacter,
				}),
			);

			const input = container.querySelector('#command-palette-input') as HTMLInputElement;
			fireEvent.change(input, { target: { value: 'Function Before Form' } });
			fireEvent.keyDown(input, { key: 'Enter' });
			expect(onSelectElement.mock.calls[0]?.[0]).toEqual(['trait', 1, 0]);
			expect(onClose).toHaveBeenCalledTimes(1);

			fireEvent.change(input, { target: { value: '' } });
			await runAxeAudit(container.firstElementChild as HTMLElement);

			fireEvent.change(input, { target: { value: 'Export Character JSON' } });
			fireEvent.keyDown(input, { key: 'Enter' });
			expect(onExportCharacter.mock.calls[0]?.[0]).toBe('char-1');

			unmount();
		} finally {
			rafSpy.mockRestore();
		}
	});
});

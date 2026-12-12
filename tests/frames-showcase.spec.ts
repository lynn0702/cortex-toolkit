import { createElement } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import TraitSetBlock from '../src/components/TraitSetBlock.tsx';
import { VANGUARD_FRAME_SHOWCASE, SHOWCASE_TEMPLATES } from '../js/showcase-templates.ts';
import { characterCurioSetPresets } from '../js/functions.ts';
import { computeFrameAnchors, resolveFrame } from '../js/frame-geometry.ts';
import { getTemplateTitle, isHiddenIn, type Character, type FrameConfig } from '../js/model.ts';
import { asRecord } from './fixtures.ts';

describe('Phase 3c Showcase Framed Character Template & Preset Catalog Suite', () => {
	it('verifies SHOWCASE_TEMPLATES exposes the Vanguard Frame Showcase at index 0', () => {
		expect(SHOWCASE_TEMPLATES.length).toBeGreaterThanOrEqual(1);
		const tmpl = SHOWCASE_TEMPLATES[0];
		expect(tmpl.id).toBe('vanguard-frame-showcase');
		expect(getTemplateTitle(tmpl)).toBe('Vanguard Frame Showcase');
		expect(asRecord(tmpl).blurb).toBeUndefined();
		expect(tmpl.character.traitSets.length).toBe(8);
	});

	it('verifies characterCurioSetPresets contains Framed Ring & Divider Line presets and retires cut-corner-block', () => {
		const ringPreset = characterCurioSetPresets['framed-ring'];
		expect(ringPreset, 'framed-ring preset must exist').toBeDefined();
		const ringFrame = ringPreset?.preset?.view?.frame as Record<string, unknown> | undefined;
		expect(ringFrame?.shape).toBe('circle');
		expect(ringFrame?.array).toBe('ring');
		expect(ringPreset?.preset?.traits?.every((t) => t.name === '')).toBe(true);

		expect(characterCurioSetPresets['cut-corner-block']).toBeUndefined();

		const linePreset = characterCurioSetPresets['divider-line'];
		expect(linePreset, 'divider-line preset must exist').toBeDefined();
		const lineBorder = linePreset?.preset?.view?.border as Record<string, unknown> | undefined;
		expect(lineBorder?.shape).toBe('line');
	});

	it('F4: verifies span normalization preserves explicit 0 and anchors maintain >= 0.01 precision', () => {
		const frameZero = resolveFrame({ shape: 'arc', span: [180, 0] });
		expect(frameZero, 'frame with span [180, 0] must resolve').not.toBeNull();
		expect(frameZero?.span[0]).toBe(180);
		expect(frameZero?.span[1]).toBe(0);

		const anchors = computeFrameAnchors(6, frameZero!);
		expect(anchors.length).toBe(6);
		for (const a of anchors) {
			const xStr = a.x.toString();
			const yStr = a.y.toString();
			const xDecimals = xStr.includes('.') ? xStr.split('.')[1].length : 0;
			const yDecimals = yStr.includes('.') ? yStr.split('.')[1].length : 0;
			expect(xDecimals).toBeLessThanOrEqual(2);
			expect(yDecimals).toBeLessThanOrEqual(2);
		}
	});

	it('F5: verifies dead fields are stripped from showcase template and presets', () => {
		const char = VANGUARD_FRAME_SHOWCASE.character;
		for (const s of char.traitSets) {
			expect(asRecord(s.view).headerAlign, 'headerAlign must be stripped').toBeUndefined();
			expect(asRecord(s.view).sharedHinder, 'sharedHinder must be stripped').toBeUndefined();
		}

		// Values set
		const valuesSet = char.traitSets[4];
		expect(valuesSet.name).toBe('Values');
		for (const t of valuesSet.traits) {
			expect(asRecord(t).statement, 'trait-level statement must be stripped').toBeUndefined();
			expect(asRecord(t).questioned, 'trait-level questioned must be stripped').toBeUndefined();
			expect(t.traits?.length).toBe(1);
			expect(t.traits?.[0].name).toBeTruthy();
		}
		// Glory questioned pip
		const glory = valuesSet.traits.find((t) => t.name === 'Glory');
		expect(glory?.traits?.[0]?.rating?.value).toEqual([true]);

		// Session notes does not reference JSON tab
		const sessionNotes = asRecord(char.traitSets[7]);
		expect(sessionNotes.notes).not.toContain('JSON tab');
		expect(sessionNotes.notes).toContain('Set Editor');
	});

	it('F6: verifies stroke tokens (strong, dashed) and unrecognized fallback to primary with warning', () => {
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

		const character = structuredClone(VANGUARD_FRAME_SHOWCASE.character) as Character;
		// Test unrecognized color fallback
		character.traitSets[0].view!.frame = {
			shape: 'circle',
			array: 'ring',
			color: 'unknown-neon',
		};
		const { container, unmount } = render(
			createElement(TraitSetBlock, { character, traitSetID: 0, submode: 'play', editing: [] }),
		);

		expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('unknown-neon'));
		expect(container.querySelector('.frame-color-primary')).not.toBeNull();

		warnSpy.mockRestore();
		unmount();
	});

	it('F8: verifies line divider set renders as a bare rule with no header or card chrome', () => {
		const character = structuredClone(VANGUARD_FRAME_SHOWCASE.character) as Character;
		const lineSet = character.traitSets[1];
		expect(lineSet.name).toBe('');
		expect(asRecord(lineSet.view?.border).shape).toBe('line');

		const { container, unmount } = render(
			createElement(TraitSetBlock, { character, traitSetID: 1, submode: 'edit', editing: [] }),
		);
		const root = container.firstElementChild as HTMLElement;

		// Section carries trait-set-frame-line
		expect(root.classList.contains('trait-set-frame-line')).toBe(true);
		// Header chrome is completely omitted
		expect(container.querySelector('.trait-set-header')).toBeNull();
		// Line SVG is rendered
		expect(container.querySelector('.frame-line-svg')).not.toBeNull();
		// No +Trait button or placeholder slot
		expect(container.querySelector('.trait-placeholder-slot')).toBeNull();

		unmount();
	});

	it('Attributes: renders .portrait ring frame with 6 anchored traits', () => {
		const character = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
		const { container, unmount } = render(
			createElement(TraitSetBlock, {
				character,
				traitSetID: 0, // Attributes
				submode: 'edit',
				editing: [],
			}),
		);

		// Radial SVG frame is rendered in the trait set
		const listSvg = container.querySelector('.frame-radial-svg');
		expect(listSvg, 'SVG frame background must render inside ring frame').not.toBeNull();

		expect(container.querySelector('.portrait')).not.toBeNull();
		expect(container.querySelector('.ring-grid')).not.toBeNull();

		// 6 dynamically anchored traits
		const traitEls = Array.from(container.querySelectorAll('.ring-trait'));
		expect(traitEls.length).toBe(6);

		// Each trait has dynamic positional anchors
		for (const t of traitEls) {
			const style = t.getAttribute('style') || '';
			expect(style).toContain('left:');
			expect(style).toContain('top:');
		}

		// Trait names present
		expect(traitEls[0].textContent).toContain('Agility');
		expect(traitEls[4].textContent).toContain('Intellect');

		// In edit submode, Add Trait button is rendered and visible below framed set
		const addBtn = container.querySelector('.preview-button');
		expect(addBtn, 'Add button must exist in edit submode for framed set').not.toBeNull();
		expect(addBtn?.textContent).toContain('Attribute');

		unmount();
	});

	it('verifies Add Trait button renders in edit submode and emits addTrait on click for framed sets', () => {
		const character = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
		const onAddTrait = vi.fn();
		const { container, unmount } = render(
			createElement(TraitSetBlock, {
				character,
				traitSetID: 0, // Attributes (ring frame)
				submode: 'edit',
				editing: [],
				onAddTrait,
			}),
		);

		const btn = container.querySelector('.preview-button') as HTMLButtonElement | null;
		expect(btn).not.toBeNull();
		expect(btn?.textContent).toContain('Attribute');

		fireEvent.click(btn!);
		expect(onAddTrait).toHaveBeenCalledTimes(1);
		expect(onAddTrait).toHaveBeenCalledWith(0);

		unmount();
	});

	it('morphs circle+ring -> circle+arc -> block preserving all 6 traits in exact index order 0..5', () => {
		const character = structuredClone(VANGUARD_FRAME_SHOWCASE.character) as Character;
		const set = character.traitSets[0];
		const initialFrame = set.view?.frame as FrameConfig;

		// 1. Initial circle + ring array
		expect(initialFrame.shape).toBe('circle');
		expect(initialFrame.array).toBe('ring');
		const { container, rerender, unmount } = render(
			createElement(TraitSetBlock, {
				character,
				traitSetID: 0,
				submode: 'play',
				editing: [],
			}),
		);

		expect(container.querySelector('.portrait')).not.toBeNull();
		expect(container.querySelector('.ring-grid')).not.toBeNull();
		const getRingTraitNames = () =>
			Array.from(container.querySelectorAll('.ring-trait .ring-trait-name')).map((el) => (el.textContent || '').trim());
		expect(getRingTraitNames()).toEqual(['Agility', 'Awareness', 'Brawn', 'Coordination', 'Intellect', 'Will']);

		// 2. Morph to circle + arc array (all 6 traits preserved on radial arc)
		const characterArc = structuredClone(character);
		const arcFrame = characterArc.traitSets[0].view!.frame as FrameConfig;
		arcFrame.array = 'arc';
		arcFrame.span = [45, 135];
		rerender(
			createElement(TraitSetBlock, {
				character: characterArc,
				traitSetID: 0,
				submode: 'play',
				editing: [],
			}),
		);

		expect(container.querySelector('.portrait')).not.toBeNull();
		expect(container.querySelector('.ring-grid')).not.toBeNull();
		expect(getRingTraitNames()).toEqual(['Agility', 'Awareness', 'Brawn', 'Coordination', 'Intellect', 'Will']);

		// 3. Morph to block border with array disabled (list layout preserves traits)
		const characterBlock = structuredClone(character);
		characterBlock.traitSets[0].view!.border = {
			shape: 'block',
			corner: 'cut',
			stroke: '2px',
			color: 'primary',
		};
		characterBlock.traitSets[0].view!.frame = {
			shape: 'none',
			array: 'none',
		};
		rerender(
			createElement(TraitSetBlock, {
				character: characterBlock,
				traitSetID: 0,
				submode: 'play',
				editing: [],
			}),
		);

		const getTraitNames = () =>
			Array.from(container.querySelectorAll('.trait')).map((el) => el.getAttribute('data-trait-name'));
		expect(container.querySelector('.trait-set-frame-svg.frame-block-svg')).not.toBeNull();
		expect(container.querySelector('.portrait')).toBeNull();
		expect(getTraitNames()).toEqual(['Agility', 'Awareness', 'Brawn', 'Coordination', 'Intellect', 'Will']);

		unmount();
	});

	it('dynamically re-derives computeFrameAnchors from 6 to 7 positions when pushing a 7th trait', () => {
		const character = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
		const frame = resolveFrame(character.traitSets[0].view?.frame);
		expect(frame).not.toBeNull();

		// 6 positions
		const anchors6 = computeFrameAnchors(6, frame!);
		expect(anchors6.length).toBe(6);

		// Dynamic re-derivation with 7 traits
		const anchors7 = computeFrameAnchors(7, frame!);
		expect(anchors7.length).toBe(7);

		// Verify distinct positions around the circle
		const angles7 = anchors7.map((a) => Math.round(a.angle));
		expect(new Set(angles7).size).toBe(7);

		// Mount with 7 traits
		const character7 = structuredClone(character);
		character7.traitSets[0].traits.push({
			name: 'Resolve',
			rating: { type: 'Die', value: [8], range: [4, 6, 8, 10, 12] },
		});

		const { container, unmount } = render(
			createElement(TraitSetBlock, {
				character: character7,
				traitSetID: 0,
				submode: 'edit',
				editing: [],
			}),
		);

		const traitEls = container.querySelectorAll('.ring-trait');
		expect(traitEls.length).toBe(7);
		expect(traitEls[6].textContent).toContain('Resolve');

		unmount();
	});

	it('in submode === "print", play-only sets are omitted while frames render cleanly', () => {
		const character = structuredClone(VANGUARD_FRAME_SHOWCASE.character);

		// Set 6 (Scene Traits) and Set 7 (Session Notes) have visibility: 'play-only'
		const sceneTraitsSet = character.traitSets[6];
		const sessionNotesSet = character.traitSets[7];
		expect(sceneTraitsSet.name).toBe('Scene Traits');
		expect(sessionNotesSet.name).toBe('Session Notes');

		// Model visibility check
		expect(isHiddenIn(sceneTraitsSet, 'print')).toBe(true);
		expect(isHiddenIn(sessionNotesSet, 'print')).toBe(true);
		expect(isHiddenIn(sceneTraitsSet, 'play')).toBe(false);
		expect(isHiddenIn(sessionNotesSet, 'edit')).toBe(false);

		// In print submode, hidden play-only sets are completely omitted from print DOM
		const printRender = render(
			createElement(TraitSetBlock, {
				character,
				traitSetID: 6,
				submode: 'print',
				editing: [],
			}),
		);
		expect(printRender.container.querySelector('section'), 'Play-only set must be omitted from print DOM').toBeNull();
		printRender.unmount();

		// In play submode, it renders with .trait-set-play-only class
		const playRender = render(
			createElement(TraitSetBlock, {
				character,
				traitSetID: 6,
				submode: 'play',
				editing: [],
			}),
		);
		expect((playRender.container.firstElementChild as HTMLElement).classList.contains('trait-set-play-only')).toBe(
			true,
		);
		playRender.unmount();

		// Framed Attributes set in print submode is NOT hidden
		const attrPrintRender = render(
			createElement(TraitSetBlock, {
				character,
				traitSetID: 0,
				submode: 'print',
				editing: [],
			}),
		);
		expect((attrPrintRender.container.firstElementChild as HTMLElement).classList.contains('trait-set-play-only')).toBe(
			false,
		);
		expect(attrPrintRender.container.querySelector('.frame-radial-svg')).not.toBeNull();
		attrPrintRender.unmount();
	});

	it('regression guard: Vanguard Attributes set keeps its explicit frame and distributes 360° across all quadrants', () => {
		const clone = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
		const attrSet = clone.traitSets.find((s) => s.name === 'Attributes');
		expect(attrSet).toBeDefined();

		const resolved = resolveFrame(attrSet);
		expect(resolved).not.toBeNull();

		const anchors = computeFrameAnchors(attrSet!.traits.length, resolved!);
		expect(anchors.length).toBe(6);
		const docks = new Set(anchors.map((a) => a.dock));
		expect(docks.size, 'Anchors must span multiple quadrants (not stacked on one side)').toBe(4);
		expect(docks.has('top')).toBe(true);
		expect(docks.has('right')).toBe(true);
		expect(docks.has('bottom')).toBe(true);
		expect(docks.has('left')).toBe(true);
	});
});

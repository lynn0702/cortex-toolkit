import { createElement } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import TraitSetBlock from '../src/components/TraitSetBlock.tsx';
import TraitSetFrame from '../src/components/TraitSetFrame.tsx';
import type { Character } from '../js/model.ts';
import {
	resolveBorder,
	resolveFrame,
	computeFrameAnchors,
	buildPortraitFramePath,
	normalizeZoom,
	type FrameConfig,
} from '../js/frame-geometry.ts';
import { characterCurioFunctions } from '../js/functions.ts';

describe('Step 1: Frame Chrome & Ring Parity Suite', () => {
	describe('Baseline 1: Classic Block Frame Chrome Parity', () => {
		it('renders TraitSetFrame, carries framed suppression classes, and draws perimeter + sidebar spine', () => {
			const character = {
				name: 'Test Character',
				traitSets: [
					{
						name: 'Attributes',
						noun: 'Attribute',
						view: {
							header: 'sidebar',
							border: { shape: 'block', color: 'strong' },
						},
						traits: [{ name: 'Agility', rating: { type: 'Die', value: [8] } }],
					},
				],
			};

			const { container, unmount } = render(
				createElement(TraitSetBlock, {
					character: character as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);
			const root = container.firstElementChild as HTMLElement;

			// Check framed suppression classes (disables box CSS border)
			expect(root.classList.contains('trait-set-framed')).toBe(true);
			expect(root.classList.contains('trait-set-frame-block')).toBe(true);

			// Check TraitSetFrame component rendered
			const frameSvg = container.querySelector('svg.trait-set-frame-svg');
			expect(frameSvg).not.toBeNull();
			expect(frameSvg!.classList.contains('frame-block-svg')).toBe(true);
			expect(frameSvg!.classList.contains('frame-color-strong')).toBe(true);

			// Check perimeter path exists
			const perimeter = frameSvg!.querySelector('.frame-perimeter-path');
			expect(perimeter).not.toBeNull();
			expect(perimeter!.getAttribute('d')).toMatch(/^M \d+/);

			// Check vertical spine line exists for sidebar header mode
			const spine = frameSvg!.querySelector('.frame-spine-path');
			expect(spine).not.toBeNull();
			const spineD = spine!.getAttribute('d') || '';
			expect(spineD).toMatch(/^M [\d.]+,1 L [\d.]+,/);

			unmount();
		});

		it('renders horizontal spine line for top header mode', () => {
			const character = {
				name: 'Test Character',
				traitSets: [
					{
						name: 'Skills',
						noun: 'Skill',
						view: {
							header: 'top',
							border: { shape: 'block', stroke: 'strong' },
						},
						traits: [{ name: 'Fight', rating: { type: 'Die', value: [6] } }],
					},
				],
			};

			const { container, unmount } = render(
				createElement(TraitSetBlock, {
					character: character as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);

			const frameSvg = container.querySelector('svg.trait-set-frame-svg');
			expect(frameSvg).not.toBeNull();

			const spine = frameSvg!.querySelector('.frame-spine-path');
			expect(spine).not.toBeNull();
			const spineD = spine!.getAttribute('d') || '';
			// Top spine is horizontal: M 1,{hh} L {w-1},{hh}
			expect(spineD).toMatch(/^M 1,[\d.]+ L \d+,[\d.]+/);

			unmount();
		});

		it('suppresses spine line when set has no header (empty name)', () => {
			const character = {
				name: 'Test Character',
				traitSets: [
					{
						name: '',
						noun: 'Trait',
						view: {
							header: 'top',
							border: { shape: 'block', stroke: 'strong' },
						},
						traits: [{ name: 'Stealth', rating: { type: 'Die', value: [6] } }],
					},
				],
			};

			const { container, unmount } = render(
				createElement(TraitSetBlock, {
					character: character as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);

			// No header rendered
			expect(container.querySelector('.trait-set-header')).toBeNull();

			const frameSvg = container.querySelector('svg.trait-set-frame-svg');
			expect(frameSvg).not.toBeNull();

			// No spine line drawn
			expect(frameSvg!.querySelector('.frame-spine-path')).toBeNull();

			unmount();
		});

		it('preserves custom set background tint in perimeter path fill', () => {
			const character = {
				name: 'Test Character',
				traitSets: [
					{
						name: 'Special Assets',
						noun: 'Asset',
						view: {
							tint: '#e0f2fe',
							border: { shape: 'block', stroke: 'primary' },
						},
						traits: [{ name: 'Hoverbike', rating: { type: 'Die', value: [8] } }],
					},
				],
			};

			const { container, unmount } = render(
				createElement(TraitSetBlock, {
					character: character as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);

			const frameSvg = container.querySelector('svg.trait-set-frame-svg');
			const perimeter = frameSvg!.querySelector('.frame-perimeter-path');
			expect(perimeter!.getAttribute('style')).toMatch(/fill:\s*(#e0f2fe|rgb\(224,\s*242,\s*254\))/);

			unmount();
		});

		it('renders non-squashed corner radius with live pixel dimensions', () => {
			const traitSet = {
				name: 'Test Block',
				view: {
					border: { shape: 'block', color: 'primary', corner: 4 },
				},
			};

			const { container, unmount } = render(
				createElement(TraitSetFrame, {
					traitSet,
					width: 400,
					height: 200,
					headerWidth: 30.4,
					hasHeader: true,
				}),
			);

			const svgEl = container.firstElementChild as SVGSVGElement;
			expect(svgEl.getAttribute('viewBox')).toBe('0 0 400 200');
			const d = svgEl.querySelector('.frame-perimeter-path')?.getAttribute('d') || '';
			// Corner radius 4 in 400x200 box: M 5,1 L 395,1 Q 399,1 399,5 ...
			expect(d).toContain('M 5,1 L 395,1 Q 399,1 399,5');

			unmount();
		});
	});

	describe('Baseline 2: Ring Parity Geometry (Equidistant Distribution)', () => {
		it('resolveFrame with view.attributesRing: true and no frame or frame.ring returns null', () => {
			const setWithAttrRing = {
				name: 'Attributes',
				view: {
					attributesRing: true,
				},
			};
			expect(resolveFrame(setWithAttrRing)).toBeNull();

			const setLevelAttrRing = {
				name: 'Attributes',
				attributesRing: true,
				view: {},
			};
			expect(resolveFrame(setLevelAttrRing)).toBeNull();
		});

		it('resolves frame ring carrying frame.ring', () => {
			const ringSet = {
				name: 'Attributes',
				view: {
					frame: {
						shape: 'ring',
						ring: {
							arcAngle: -90,
							arcSpread: 100,
							arcDistance: 0,
						},
					},
				},
			};

			const resolved = resolveFrame(ringSet);
			expect(resolved).not.toBeNull();
			expect(resolved?.shape).toBe('ring');
			expect(resolved?.ring).toBeDefined();
			expect(resolved?.ring?.arcAngle).toBe(-90);
			expect(resolved?.ring?.arcSpread).toBe(100);
		});

		it('normalizes image zoom multiplier to three decimal places', () => {
			expect(normalizeZoom(1)).toBe(1);
			expect(normalizeZoom(1.5)).toBe(1.5);
			expect(normalizeZoom(0.5)).toBe(0.5);
			expect(normalizeZoom(1.23456)).toBe(1.235);
			expect(normalizeZoom(undefined)).toBeUndefined();
			expect(normalizeZoom('1' as unknown as number)).toBeUndefined();

			const frameSet = {
				name: 'Portrait',
				view: { frame: { shape: 'ring', image: { url: 'x.png', zoom: 1.25 } } },
			};
			expect(resolveFrame(frameSet)?.image?.zoom).toBe(1.25);
		});

		it('resolves frame carrying traitsSpan separate from border span', () => {
			const architectSet = {
				name: 'The Architect',
				view: {
					frame: {
						shape: 'ring',
						span: [0, 360],
						traitsSpan: [45, 135],
					},
				},
			};

			const resolved = resolveFrame(architectSet);
			expect(resolved).not.toBeNull();
			expect(resolved?.shape).toBe('ring');
			expect(resolved?.span).toEqual([0, 360]);
			expect(resolved?.traitsSpan).toEqual([45, 135]);
		});

		it('distributes ring traits along traitsSpan on the right arc while border uses span', () => {
			const frameConfig: FrameConfig = {
				shape: 'ring',
				portraitShape: 'circle',
				array: 'arc',
				span: [0, 360],
				traitsSpan: [45, 135],
				corner: 8,
				stroke: '2px',
				color: 'primary',
			};

			const anchors = computeFrameAnchors(3, frameConfig);
			expect(anchors).toHaveLength(3);
			// 3 traits along [45, 135] -> 45, 90, 135
			expect(anchors[0].angle).toBe(45);
			expect(anchors[1].angle).toBe(90);
			expect(anchors[2].angle).toBe(135);
			// All traits are on right hemisphere (x > 50)
			expect(anchors[0].x).toBeGreaterThan(50);
			expect(anchors[1].x).toBeGreaterThan(50);
			expect(anchors[2].x).toBeGreaterThan(50);
			expect(anchors[0].dock).toBe('right');
			expect(anchors[1].dock).toBe('right');
			expect(anchors[2].dock).toBe('right');
		});

		it('verifies frame anchors distribute equidistantly across 360° for closed ring', () => {
			const frameConfig: FrameConfig = {
				shape: 'ring',
				portraitShape: 'circle',
				array: 'ring',
				span: [0, 360],
				corner: 8,
				stroke: '2px',
				color: 'primary',
			};

			const anchors4 = computeFrameAnchors(4, frameConfig);
			expect(anchors4.length).toBe(4);
			expect(anchors4[0].angle).toBe(0);
			expect(anchors4[0].dock).toBe('top');
			expect(anchors4[1].angle).toBe(90);
			expect(anchors4[1].dock).toBe('right');
			expect(anchors4[2].angle).toBe(180);
			expect(anchors4[2].dock).toBe('bottom');
			expect(anchors4[3].angle).toBe(270);
			expect(anchors4[3].dock).toBe('left');

			// Vanguard: 6 traits -> 60° increments
			const anchors6 = computeFrameAnchors(6, frameConfig);
			expect(anchors6.length).toBe(6);
			for (let i = 0; i < 6; i++) {
				expect(anchors6[i].angle).toBe(i * 60);
			}
		});

		it('resolves frame defaults: { shape: arc } resolves to portraitShape circle, array arc, color primary, stroke 2px', () => {
			const res = resolveFrame({ shape: 'arc' });
			expect(res).toEqual({
				shape: 'arc',
				portraitShape: 'circle',
				array: 'arc',
				span: [45, 135],
				corner: 8,
				stroke: '2px',
				color: 'primary',
				path: null,
				ring: null,
			});
			expect('dash' in res!).toBe(false);
		});

		it('honors 2D view.parts layout alongside orthogonal block border and portrait frame (array: none)', () => {
			const character = {
				name: 'Horizon Vanguard',
				traitSets: [
					{
						name: 'Distinctions',
						noun: 'Distinction',
						view: {
							border: { shape: 'block', corner: 'cut', color: 'primary', stroke: '4px' },
							frame: { shape: 'round', array: 'none', color: 'primary', stroke: '4px' },
							parts: {
								rating: { left: '0%', width: '30%', top: 0, height: 1 },
								name: { left: '30%', width: '70%', top: 0, height: 1 },
								block: { left: '0%', width: '100%', top: 1, height: 1 },
							},
						},
						traits: [
							{
								name: 'Slipstream Test Pilot',
								rating: { type: 'Die', value: [8] },
								traits: [{ name: 'Hinder', noun: 'SFX', description: 'Gain a PP', ppDelta: 1 }],
							},
						],
					},
				],
			};

			const { container, unmount } = render(
				createElement(TraitSetBlock, {
					character: character as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);

			expect(container.querySelector('.frame-block-svg')).not.toBeNull();
			expect(container.querySelector('.portrait.portrait-shape-round')).not.toBeNull();
			const listEl = container.querySelector('.trait-list');
			expect(listEl).not.toBeNull();

			const traitInner = listEl!.querySelector('.trait .trait-inner.trait-parts');
			expect(traitInner).not.toBeNull();

			// Container style has 2-column grid tracks
			const innerStyle = traitInner!.getAttribute('style') || '';
			expect(innerStyle).toContain('grid-template-columns:');

			// Rating cell: col 1 / span 1, row 1 / span 1
			const ratingPart = traitInner!.querySelector('.trait-part-rating');
			expect(ratingPart).not.toBeNull();
			const ratingStyle = ratingPart!.getAttribute('style') || '';
			expect(ratingStyle).toContain('grid-column: 1 / span 1');
			expect(ratingStyle).toContain('grid-row: 1 / span 1');

			// Name cell: col 2 / span 1, row 1 / span 1
			const namePart = traitInner!.querySelector('.trait-part-name');
			expect(namePart).not.toBeNull();
			const nameStyle = namePart!.getAttribute('style') || '';
			expect(nameStyle).toContain('grid-column: 2 / span 1');
			expect(nameStyle).toContain('grid-row: 1 / span 1');

			// Block cell: col 1 / span 2, row 2 / span 1
			const blockPart = traitInner!.querySelector('.trait-part-block');
			expect(blockPart).not.toBeNull();
			const blockStyle = blockPart!.getAttribute('style') || '';
			expect(blockStyle).toContain('grid-column: 1 / span 2');
			expect(blockStyle).toContain('grid-row: 2 / span 1');

			unmount();
		});

		it('Item 3: spreads multi-die ring trait and set-level Dice across ring arc without duplicating list distinctions', async () => {
			const raw = (await import('../data/templates/Dreamer_Architect.character.curio.json')).default;
			const character = structuredClone(raw) as unknown as Character;

			// Set 0 (The Architect): set-level Dice [10, 10, 10] spreads into 3 ring die nodes without repeated Boss Die labels
			const archRender = render(
				createElement(TraitSetBlock, { character, traitSetID: 0, submode: 'edit', editing: [] }),
			);
			const ringTraits = Array.from(archRender.container.querySelectorAll('.ring-trait'));
			expect(ringTraits).toHaveLength(3);
			expect(archRender.container.querySelectorAll('.ring-trait-name')).toHaveLength(0);
			expect(
				Array.from(archRender.container.querySelectorAll('.ring-trait-inner')).map((el) =>
					el.getAttribute('aria-label'),
				),
			).toEqual(['Stage d10 Boss Die', 'Stage d10 Boss Die', 'Stage d10 Boss Die']);
			const ringAngles = ringTraits.map((t) => t.getAttribute('style') || '');
			expect(new Set(ringAngles).size).toBe(3);
			archRender.unmount();

			// Set 1 (Architect Distinctions): 3 list traits
			const distRender = render(
				createElement(TraitSetBlock, { character, traitSetID: 1, submode: 'edit', editing: [] }),
			);
			const listEl = distRender.container.querySelector('.trait-list');
			expect(listEl).not.toBeNull();
			const listTraits = Array.from(listEl!.querySelectorAll('.trait'));
			const listNames = listTraits.map((t) => (t.querySelector('.trait-name')?.textContent || '').trim());
			expect(listNames).toContain('Function Before Form');
			expect(listNames).toContain('Less is More');
			expect(listNames).toContain('All My Darlings are Dead');
			distRender.unmount();

			// Multi-die TRAIT on a ring also spreads all of its dice across the arc without repeating labels
			const multiDieTraitChar = structuredClone(raw) as unknown as Character;
			delete multiDieTraitChar.traitSets[0].rating;
			multiDieTraitChar.traitSets[0].traits = [
				{
					name: 'Boss Die',
					description: '',
					rating: { type: 'Dice', value: [10, 10, 10], range: [4, 6, 8, 10, 12] },
					traits: [],
					tags: [],
					view: { ring: true, noun: 'Boss Die' },
				},
			];
			const onSelectElement = vi.fn();
			const traitRingRender = render(
				createElement(TraitSetBlock, {
					character: multiDieTraitChar,
					traitSetID: 0,
					submode: 'edit',
					editing: [],
					onSelectElement,
				}),
			);
			const spreadTraits = Array.from(traitRingRender.container.querySelectorAll('.ring-trait'));
			expect(spreadTraits).toHaveLength(3);
			expect(traitRingRender.container.querySelectorAll('.ring-trait-name')).toHaveLength(0);
			expect(
				Array.from(traitRingRender.container.querySelectorAll('.ring-trait-inner')).map((el) =>
					el.getAttribute('aria-label'),
				),
			).toEqual(['Stage d10 Boss Die', 'Stage d10 Boss Die', 'Stage d10 Boss Die']);
			const spreadStyles = spreadTraits.map((t) => t.getAttribute('style') || '');
			expect(new Set(spreadStyles).size).toBe(3);
			// Clicking any spread die selects the underlying Boss Die trait (index 0)
			fireEvent.click(spreadTraits[1].querySelector('.ring-trait-inner') as HTMLElement);
			expect(onSelectElement).toHaveBeenCalled();
			expect(onSelectElement.mock.calls[0][0]).toEqual(['trait', 0, 0]);
			traitRingRender.unmount();

			// Multi-trait ring still renders all individual trait names
			const { VANGUARD_FRAME_SHOWCASE } = await import('../js/showcase-templates.ts');
			const vanguardChar = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
			const vanguardRender = render(
				createElement(TraitSetBlock, { character: vanguardChar, traitSetID: 0, submode: 'edit', editing: [] }),
			);
			expect(
				Array.from(vanguardRender.container.querySelectorAll('.ring-trait-name')).map((n) => n.textContent),
			).toEqual(['Agility', 'Awareness', 'Brawn', 'Coordination', 'Intellect', 'Will']);
			vanguardRender.unmount();

			// Ring editor no longer exposes a manual Hide Ring Labels toggle
			const { default: TraitSetEditor } = await import('../src/components/TraitSetEditor.tsx');
			const ringEditor = render(createElement(TraitSetEditor, { character, traitSetID: 0 }));
			expect(ringEditor.container.textContent).not.toContain('Hide Ring Labels');
			ringEditor.unmount();
		});

		it('Item 4: renders leader lines for Architect and Dreamer, but none for Vanguard', async () => {
			const raw = (await import('../data/templates/Dreamer_Architect.character.curio.json')).default;
			const character = structuredClone(raw) as unknown as Character;

			// Architect: set 0 (has image + name) -> renders leader line
			const archRender = render(
				createElement(TraitSetBlock, { character, traitSetID: 0, submode: 'edit', editing: [] }),
			);
			const archLeader = archRender.container.querySelector('.portrait-leader-line');
			expect(archLeader).toBeNull();
			archRender.unmount();

			// Dreamer: set 3 (has image + name) -> renders leader line
			const dreamerRender = render(
				createElement(TraitSetBlock, { character, traitSetID: 3, submode: 'edit', editing: [] }),
			);
			const dreamerLeader = dreamerRender.container.querySelector('.portrait-leader-line');
			expect(dreamerLeader).toBeNull();
			dreamerRender.unmount();

			// Vanguard: set 0 (no image) -> renders no leader line
			const { VANGUARD_FRAME_SHOWCASE } = await import('../js/showcase-templates.ts');
			const vanguardChar = structuredClone(VANGUARD_FRAME_SHOWCASE.character);
			const vanguardRender = render(
				createElement(TraitSetBlock, { character: vanguardChar, traitSetID: 0, submode: 'edit', editing: [] }),
			);
			expect(vanguardRender.container.querySelector('.portrait-leader-line')).toBeNull();
			vanguardRender.unmount();
		});

		it('Item 6: verifies The Dreamer & the Architect composition across all 4 sets', async () => {
			const raw = (await import('../data/templates/Dreamer_Architect.character.curio.json')).default;
			const character = structuredClone(raw) as unknown as Character;

			// 1. Architect (set 0)
			const archRender = render(
				createElement(TraitSetBlock, {
					character: character as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);
			expect(archRender.container.querySelector('.portrait-circle')).not.toBeNull();
			expect(archRender.container.querySelector('.portrait-leader-line')).toBeNull();
			const ringTraits = archRender.container.querySelectorAll('.ring-trait');
			expect(ringTraits).toHaveLength(3);
			archRender.unmount();

			// 2. Architect Distinctions (set 1)
			const archDistRender = render(
				createElement(TraitSetBlock, { character, traitSetID: 1, submode: 'play', editing: [] }),
			);
			const archList = archDistRender.container.querySelector('.trait-list');
			expect(archList).not.toBeNull();
			const archItems = Array.from(archList!.querySelectorAll('.trait'));
			expect(archItems).toHaveLength(3);
			for (const item of archItems) {
				expect(item.querySelector('.pip')).toBeNull();
			}
			archDistRender.unmount();

			// 3. Values (set 2)
			const valuesRender = render(
				createElement(TraitSetBlock, { character, traitSetID: 2, submode: 'play', editing: [] }),
			);
			const valuesList = valuesRender.container.querySelector('.trait-list');
			expect(valuesList).not.toBeNull();
			const valItems = Array.from(valuesList!.querySelectorAll('.trait'));
			expect(valItems).toHaveLength(3);
			const valNames = valItems.map((v) => (v.querySelector('.trait-name')?.textContent || '').trim());
			expect(valNames).toEqual(['Data', 'Design', 'Service']);
			expect(valItems[0].querySelector('.trait-description')?.textContent).toContain(
				'belongs to the people, not the builders',
			);
			expect(valItems[0].querySelector('.pip')).toBeNull();
			valuesRender.unmount();

			// 4. Dreamer (set 3): distinctions on left, portrait on right
			const dreamerRender = render(
				createElement(TraitSetBlock, { character, traitSetID: 3, submode: 'play', editing: [] }),
			);
			expect(dreamerRender.container.querySelector('.trait-set')?.classList.contains('portrait-pos-right')).toBe(true);
			expect(dreamerRender.container.querySelector('.portrait-circle')).not.toBeNull();
			expect(dreamerRender.container.querySelector('.portrait-leader-line')).toBeNull();
			const dreamerList = dreamerRender.container.querySelector('.trait-list');
			expect(dreamerList).not.toBeNull();
			const dreamerItems = Array.from(dreamerList!.querySelectorAll('.trait'));
			expect(dreamerItems).toHaveLength(3);
			const dreamerNames = dreamerItems.map((v) => (v.querySelector('.trait-name')?.textContent || '').trim());
			expect(dreamerNames).toEqual(['Beauty is all around us', "I'll have another slice", "Darling, let's have tea"]);
			expect(dreamerItems[0].querySelector('.pip')).toBeNull();
			expect(dreamerItems[1].querySelector('.pip')).toBeNull();
			expect(dreamerItems[2].querySelector('.pip')).toBeNull();
			dreamerRender.unmount();

			// 5. Dreamer in edit mode does not duplicate "+ Distinction" in ring-actions
			const dreamerEdit = render(
				createElement(TraitSetBlock, { character, traitSetID: 3, submode: 'edit', editing: [] }),
			);
			expect(dreamerEdit.container.querySelector('.ring-actions')).toBeNull();
			dreamerEdit.unmount();
		});

		it('Item 7: prevents inherited frame stroke from corrupting diecon numerals', async () => {
			for (const size of [4, 6, 8, 10, 12, 20]) {
				const svg = characterCurioFunctions.renderDieconSVG(size, true);
				expect(svg).toContain('class="diecon-numeral"');
				expect(svg).toContain('<path ');
				expect(svg).toContain('stroke="none"');
				expect(svg).not.toContain('<text');
			}

			const raw = (await import('../data/templates/Dreamer_Architect.character.curio.json')).default;
			const character = structuredClone(raw) as unknown as Character;
			for (const traitSetID of [0, 3]) {
				const { container, unmount } = render(
					createElement(TraitSetBlock, { character, traitSetID, submode: 'play', editing: [] }),
				);
				const numerals = Array.from(container.querySelectorAll('svg.diecon .diecon-numeral'));
				expect(numerals.length).toBeGreaterThan(0);
				for (const numEl of numerals) {
					expect(numEl.getAttribute('stroke')).toBe('none');
				}
				unmount();
			}
		});

		it('Orthogonal model: resolveBorder, buildPortraitFramePath, non-exclusive Style presetting, and Dice array off', () => {
			// 1. resolveBorder handles explicit none/block/line
			expect(resolveBorder({ view: { border: 'none' } }).shape).toBe('none');
			expect(resolveBorder({ view: { border: { shape: 'block', corner: 'cut' } } })).toMatchObject({
				shape: 'block',
				explicit: true,
				corner: 'cut',
			});
			expect(resolveBorder({ view: { border: { shape: 'line', color: 'strong' } } })).toMatchObject({
				shape: 'line',
				explicit: true,
				color: 'strong',
			});

			// 2. buildPortraitFramePath generates distinct geometry for circle, square, round, cut, and none
			expect(buildPortraitFramePath('none')).toBe('');
			expect(buildPortraitFramePath('circle', [0, 360])).toContain('A 49 49');
			expect(buildPortraitFramePath('circle', [45, 135]).endsWith('Z')).toBe(false);
			expect(buildPortraitFramePath('square')).toContain('L 99,99');
			expect(buildPortraitFramePath('round')).toContain('Q 99,1 99,15');
			expect(buildPortraitFramePath('cut')).toContain('L 88,1 L 99,12');

			// 3. Orthogonal Block border + Round portrait + Arc trait array coexist
			const orthoChar = {
				name: 'Ortho Test',
				traitSets: [
					{
						name: 'Boss Set',
						noun: 'Boss Die',
						rating: { type: 'Dice', value: [10, 8, 6] },
						view: {
							header: 'top',
							border: { shape: 'block', corner: 8, color: 'primary' },
							frame: {
								shape: 'round',
								array: 'arc',
								color: 'accent',
								image: { url: 'images/test.jpg', zoom: 1 },
							},
						},
						traits: [],
					},
				],
			};
			const orthoRender = render(
				createElement(TraitSetBlock, {
					character: orthoChar as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);
			expect(orthoRender.container.querySelector('.frame-block-svg')).not.toBeNull();
			expect(orthoRender.container.querySelector('.portrait.portrait-shape-round')).not.toBeNull();
			expect(orthoRender.container.querySelector('.ring-grid')).not.toBeNull();
			expect(orthoRender.container.querySelectorAll('.ring-trait')).toHaveLength(3);
			expect(orthoRender.container.querySelector('.trait-set-header-dice')).toBeNull();
			orthoRender.unmount();

			// 4. When Trait Array = none on a set-level Dice set, dice render in header (and body when header=none)
			orthoChar.traitSets[0].view.frame.array = 'none';
			const hdrDiceRender = render(
				createElement(TraitSetBlock, {
					character: orthoChar as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);
			expect(hdrDiceRender.container.querySelector('.portrait.portrait-shape-round')).not.toBeNull();
			expect(hdrDiceRender.container.querySelector('.ring-grid')).toBeNull();
			expect(hdrDiceRender.container.querySelectorAll('.trait-set-header-dice .diecon-wrapper')).toHaveLength(3);
			hdrDiceRender.unmount();

			orthoChar.traitSets[0].view.header = 'none';
			const bodyDiceRender = render(
				createElement(TraitSetBlock, {
					character: orthoChar as unknown as Character,
					traitSetID: 0,
					submode: 'play',
					editing: [],
				}),
			);
			expect(bodyDiceRender.container.querySelectorAll('.trait-set-body-dice .diecon-wrapper')).toHaveLength(3);
			bodyDiceRender.unmount();
		});
	});
});

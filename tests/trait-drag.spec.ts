import { describe, expect, it } from 'vitest';
import { isMultiColumnTraitSet, reorderTraitArray } from '../src/hooks/useTraitDrag.ts';
import type { TraitSet } from '../js/model.ts';

describe('use-trait-drag helpers', () => {
	it('reorders items forward and backward cleanly', () => {
		const list = ['A', 'B', 'C', 'D'];
		expect(reorderTraitArray(list, 0, 2, 'after')).toBe(2);
		expect(list).toEqual(['B', 'C', 'A', 'D']);

		expect(reorderTraitArray(list, 3, 0, 'before')).toBe(0);
		expect(list).toEqual(['D', 'B', 'C', 'A']);
	});

	it('returns null on no-op or out-of-range moves', () => {
		const list = ['A', 'B', 'C'];
		expect(reorderTraitArray(list, 1, 1, 'before')).toBeNull();
		expect(reorderTraitArray(list, 1, 0, 'after')).toBeNull();
		expect(reorderTraitArray(list, 1, 2, 'before')).toBeNull();
		expect(reorderTraitArray(list, -1, 1, 'before')).toBeNull();
		expect(reorderTraitArray(list, 0, 5, 'after')).toBeNull();
		expect(list).toEqual(['A', 'B', 'C']);
	});

	it('detects multi-column trait sets from traitColumns and style.body', () => {
		expect(isMultiColumnTraitSet({ id: 'skills', name: 'Skills', traits: [] } as TraitSet)).toBe(false);
		expect(
			isMultiColumnTraitSet({ id: 'skills', name: 'Skills', traits: [], view: { traitColumns: 2 } } as TraitSet),
		).toBe(true);
		expect(
			isMultiColumnTraitSet({
				id: 'skills',
				name: 'Skills',
				traits: [],
				view: { style: { body: 'two-columns-compact' } },
			} as TraitSet),
		).toBe(true);
		expect(
			isMultiColumnTraitSet({
				id: 'skills',
				name: 'Skills',
				traits: [],
				view: { style: { body: 'two-columns-detailed' } },
			} as TraitSet),
		).toBe(true);
		expect(
			isMultiColumnTraitSet({
				id: 'skills',
				name: 'Skills',
				traits: [],
				view: { style: { body: 'list' } },
			} as TraitSet),
		).toBe(false);
	});
});

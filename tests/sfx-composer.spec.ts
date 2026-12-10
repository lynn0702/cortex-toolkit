import { describe, it, expect } from 'vitest';
import {
	SFX_COSTS,
	SFX_BENEFITS,
	composeSfxDescription,
	buildComposedSfxTrait,
	buildHinderSfxTrait,
	buildLimitTrait,
} from '../js/sfx-composer.ts';

describe('sfx-composer (ethical Cost + Benefit grammar)', () => {
	it('composes clean prose from Cost + Benefit + optional condition', () => {
		expect(composeSfxDescription('spend-pp', 'double-die')).toBe('Spend 1 PP to double a die in your pool.');
		expect(composeSfxDescription('step-down', 'create-asset', 'protecting an ally.')).toBe(
			'Step down a trait die to create a d8 asset for the scene when protecting an ally.',
		);
	});

	it('builds an SFX trait with block part and derived ppDelta', () => {
		const spend = buildComposedSfxTrait({
			name: 'Overclock',
			costId: 'spend-pp',
			benefitId: 'step-up',
			condition: 'pushing your gear',
		});
		expect(spend.name).toBe('Overclock');
		expect(spend.noun).toBe('SFX');
		expect(spend.ppDelta).toBe(-1);
		expect(spend.view?.part).toBe('block');
		expect(spend.description).toContain('Spend 1 PP to step up a die in your pool when pushing your gear.');

		const earn = buildComposedSfxTrait({ costId: 'shutdown', benefitId: 'earn-pp' });
		expect(earn.ppDelta).toBe(1);
	});

	it('builds standard Hinder SFX and Limit child traits', () => {
		const hinder = buildHinderSfxTrait();
		expect(hinder.name).toBe('Hinder');
		expect(hinder.noun).toBe('SFX');
		expect(hinder.ppDelta).toBe(1);
		expect(hinder.rating?.value).toEqual([4]);

		const limit = buildLimitTrait('exposed to cold iron');
		expect(limit.name).toBe('Limit');
		expect(limit.noun).toBe('Limit');
		expect(limit.ppDelta).toBe(1);
		expect(limit.description).toContain('exposed to cold iron');
		expect(SFX_COSTS.length).toBeGreaterThanOrEqual(4);
		expect(SFX_BENEFITS.length).toBeGreaterThanOrEqual(6);
	});
});

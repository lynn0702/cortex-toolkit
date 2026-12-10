import type { Trait } from './model.ts';

export interface SfxBuildingBlock {
	id: string;
	label: string;
	clause: string;
}

/**
 * Atomic mechanical Cost & Benefit primitives derived from the Cortex Codex
 * and the "SFX in the Margins" design-by-example grammar (Cost + Benefit + Condition).
 * Intentionally excludes copyrighted named Handbook SFX.
 */
export const SFX_COSTS: readonly SfxBuildingBlock[] = [
	{ id: 'spend-pp', label: 'Spend 1 PP', clause: 'Spend 1 PP' },
	{ id: 'step-down', label: 'Step down a die', clause: 'Step down a trait die' },
	{ id: 'complication', label: 'Take a d8 complication', clause: 'Take a d8 complication' },
	{ id: 'shutdown', label: 'Shut down trait', clause: 'Shut down this trait for the scene' },
	{ id: 'roll-d4', label: 'Roll as d4', clause: 'Roll this trait as d4' },
];

export const SFX_BENEFITS: readonly SfxBuildingBlock[] = [
	{ id: 'earn-pp', label: 'Earn 1 PP', clause: 'earn 1 PP' },
	{ id: 'add-d6', label: 'Add a d6', clause: 'add a d6 to your pool' },
	{ id: 'step-up', label: 'Step up a die', clause: 'step up a die in your pool' },
	{ id: 'double-die', label: 'Double a die', clause: 'double a die in your pool' },
	{ id: 'extra-keep', label: 'Keep an extra die', clause: 'keep an extra die in your total' },
	{ id: 'step-down-stress', label: 'Step down stress/comp.', clause: 'step down a stress or complication die' },
	{ id: 'reroll', label: 'Reroll a die', clause: 'reroll a single die' },
	{ id: 'create-asset', label: 'Create a d8 asset', clause: 'create a d8 asset for the scene' },
	{ id: 'narrative-detail', label: 'Story detail', clause: 'establish a helpful detail in the scene' },
];

export function composeSfxDescription(costId: string, benefitId: string, condition = ''): string {
	const cost = SFX_COSTS.find((c) => c.id === costId) || SFX_COSTS[0];
	const benefit = SFX_BENEFITS.find((b) => b.id === benefitId) || SFX_BENEFITS[0];
	const cond = condition.trim();
	const suffix = cond ? ` when ${cond.replace(/\.$/, '')}.` : '.';
	return `${cost.clause} to ${benefit.clause}${suffix}`;
}

export function buildComposedSfxTrait(opts: {
	name?: string;
	costId: string;
	benefitId: string;
	condition?: string;
}): Trait {
	const name = (opts.name || '').trim() || 'New SFX';
	const description = composeSfxDescription(opts.costId, opts.benefitId, opts.condition || '');
	const ppDelta = opts.costId === 'spend-pp' ? -1 : opts.benefitId === 'earn-pp' ? 1 : undefined;
	return {
		name,
		noun: 'SFX',
		description,
		...(ppDelta !== undefined ? { ppDelta } : {}),
		view: { part: 'block' },
		traits: [],
	};
}

export function buildHinderSfxTrait(): Trait {
	return {
		name: 'Hinder',
		noun: 'SFX',
		rating: { type: 'Die', value: [4], range: [4] },
		ppDelta: 1,
		description: 'Roll this trait as d4 instead of its normal die to earn 1 PP.',
		view: { part: 'block' },
		traits: [],
	};
}

export function buildLimitTrait(trigger = ''): Trait {
	const trig = trigger.trim();
	const description = trig
		? `Shut down this trait to earn 1 PP when ${trig.replace(/\.$/, '')}. Recover by taking an action against the difficulty.`
		: 'Shut down this trait to earn 1 PP when [trigger]. Recover by [action].';
	return {
		name: 'Limit',
		noun: 'Limit',
		ppDelta: 1,
		description,
		view: { part: 'block' },
		traits: [],
	};
}

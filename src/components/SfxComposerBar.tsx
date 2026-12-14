import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Trait } from '@engine/model.ts';
import {
	SFX_BENEFITS,
	SFX_COSTS,
	buildComposedSfxTrait,
	buildHinderSfxTrait,
	buildLimitTrait,
	composeSfxDescription,
} from '@engine/sfx-composer.ts';
import { cn } from '@/lib/utils';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface SfxComposerBarProps {
	idPrefix: string;
	onAddSfx: (trait: Trait) => void;
}

export function SfxComposerBar({ idPrefix, onAddSfx }: SfxComposerBarProps) {
	const [isOpen, setIsOpen] = useState(false);
	const [name, setName] = useState('');
	const [cost, setCost] = useState(SFX_COSTS[0].id);
	const [benefit, setBenefit] = useState(SFX_BENEFITS[0].id);
	const [condition, setCondition] = useState('');

	const preview = useMemo(() => composeSfxDescription(cost, benefit, condition), [cost, benefit, condition]);

	function submitComposed() {
		onAddSfx(
			buildComposedSfxTrait({
				name,
				costId: cost,
				benefitId: benefit,
				condition,
			}),
		);
		setName('');
		setCondition('');
		setIsOpen(false);
	}

	return (
		<>
			<div className="sfx-quick-row">
				<button
					type="button"
					className={cn('sfx-quick-btn', FOCUS_RING)}
					onClick={(e) => {
						e.stopPropagation();
						onAddSfx(buildHinderSfxTrait());
					}}
				>
					+ Hinder
				</button>
				<button
					type="button"
					className={cn('sfx-quick-btn', FOCUS_RING)}
					onClick={(e) => {
						e.stopPropagation();
						onAddSfx(buildLimitTrait());
					}}
				>
					+ Limit
				</button>
				<button
					type="button"
					className={cn('sfx-quick-btn', FOCUS_RING)}
					aria-expanded={isOpen}
					onClick={(e) => {
						e.stopPropagation();
						setIsOpen((prev) => !prev);
					}}
				>
					{isOpen ? 'Close SFX Builder' : 'Build SFX'}
				</button>
			</div>

			{isOpen && (
				<div className="sfx-builder-card">
					<div className="editor-field">
						<label className="editor-sub-label" htmlFor={`${idPrefix}-name`}>
							SFX Name
						</label>
						<input
							id={`${idPrefix}-name`}
							type="text"
							className={FOCUS_RING}
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder="Custom SFX name"
							onClick={(e) => e.stopPropagation()}
						/>
					</div>
					<div className="editor-grid-2">
						<div className="editor-field">
							<label className="editor-sub-label" htmlFor={`${idPrefix}-cost`}>
								Cost
							</label>
							<select
								id={`${idPrefix}-cost`}
								className={FOCUS_RING}
								value={cost}
								onChange={(e) => setCost(e.target.value)}
								onClick={(e) => e.stopPropagation()}
							>
								{SFX_COSTS.map((c) => (
									<option key={c.id} value={c.id}>
										{c.label}
									</option>
								))}
							</select>
						</div>
						<div className="editor-field">
							<label className="editor-sub-label" htmlFor={`${idPrefix}-benefit`}>
								Benefit
							</label>
							<select
								id={`${idPrefix}-benefit`}
								className={FOCUS_RING}
								value={benefit}
								onChange={(e) => setBenefit(e.target.value)}
								onClick={(e) => e.stopPropagation()}
							>
								{SFX_BENEFITS.map((b) => (
									<option key={b.id} value={b.id}>
										{b.label}
									</option>
								))}
							</select>
						</div>
					</div>
					<div className="editor-field">
						<label className="editor-sub-label" htmlFor={`${idPrefix}-cond`}>
							Condition
						</label>
						<input
							id={`${idPrefix}-cond`}
							type="text"
							className={FOCUS_RING}
							value={condition}
							onChange={(e) => setCondition(e.target.value)}
							placeholder="Optional trigger"
							onClick={(e) => e.stopPropagation()}
						/>
					</div>
					<p className="sfx-builder-preview">{preview}</p>
					<button
						type="button"
						className={cn('editor-button', FOCUS_RING)}
						onClick={(e) => {
							e.stopPropagation();
							submitComposed();
						}}
					>
						<span>
							<Plus className="size-[1em]" aria-hidden="true" /> Add SFX
						</span>
					</button>
				</div>
			)}
		</>
	);
}
export default SfxComposerBar;

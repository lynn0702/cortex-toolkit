import { Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getView } from '@engine/model.ts';
import { useTraitSet } from '@/hooks/useTraitSet.tsx';
import { cn } from '@/lib/utils';

interface PipLabelInputProps {
	value: string;
	ariaLabel: string;
	onCommit: (nextValue: string) => void;
}

function PipLabelInput({ value, ariaLabel, onCommit }: PipLabelInputProps) {
	const [draft, setDraft] = useState(value);
	const didCommitRef = useRef(false);

	useEffect(() => {
		setDraft(value);
	}, [value]);

	function commit(raw: string) {
		didCommitRef.current = true;
		setDraft(raw.trim());
		onCommit(raw);
	}

	function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
		if (event.key !== 'Enter') return;
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		commit(event.currentTarget.value);
		event.currentTarget.blur();
	}

	return (
		<input
			className="pip-label-input"
			type="text"
			value={draft}
			placeholder="Row..."
			aria-label={ariaLabel}
			onChange={(e) => {
				didCommitRef.current = false;
				setDraft(e.target.value);
			}}
			onBlur={(e) => {
				if (!didCommitRef.current) {
					commit(e.target.value);
				}
			}}
			onKeyDown={handleKeyDown}
			onClick={(e) => e.stopPropagation()}
		/>
	);
}

export function TraitSetPips() {
	const {
		traitSet,
		s,
		submode,
		printBlank,
		isSelected,
		selectElement,
		getPipConfig,
		getPipRowCount,
		getPipRowCols,
		getPipIndex,
		isPipFilled,
		handlePipClick,
		isPipLabels,
		pipRows,
		togglePipRow,
		addPipRow,
		setPipRowName,
		getPipTrack,
		setPipTrack,
	} = useTraitSet();

	if (getView(traitSet)?.style?.body !== 'pips') {
		return null;
	}

	const pipCfg = getPipConfig(traitSet);
	const pipTrack = getPipTrack(traitSet);
	const rowCount = getPipRowCount(traitSet);
	const rowIndices = Array.from({ length: rowCount }, (_, i) => i + 1);
	const interactive = submode !== 'print' && !printBlank;

	return (
		<div
			className="trait-pips-body"
			onClick={(e) => {
				e.stopPropagation();
				if (submode === 'edit') {
					selectElement(['traitSet', s]);
				}
			}}
		>
			{isPipLabels(traitSet) ? (
				<div className="pip-label-list">
					{pipRows(traitSet).map((row) => (
						<div
							key={`prow-${row.index}`}
							className={cn('pip-label-row', row.filled && 'filled', isSelected(['trait', s, row.index]) && 'selected')}
						>
							<div
								className="pip-bubble-wrap"
								tabIndex={interactive ? 0 : undefined}
								role={interactive ? 'checkbox' : undefined}
								aria-checked={interactive ? (row.filled ? 'true' : 'false') : undefined}
								aria-label={interactive ? row.name || `${traitSet.noun || 'Row'} ${row.index + 1}` : undefined}
								onKeyDown={(e) => {
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										togglePipRow(s, row.index);
									}
								}}
								onClick={(e) => {
									e.stopPropagation();
									togglePipRow(s, row.index);
								}}
								title={submode === 'play' ? (row.filled ? 'Uncheck' : 'Check') : 'Click to toggle'}
							>
								<div className={cn('pip-bubble', row.filled && 'filled')} aria-hidden="true" />
							</div>
							{submode === 'edit' && !printBlank ? (
								<PipLabelInput
									key={`prow-in-${row.index}`}
									value={row.name}
									ariaLabel={`${traitSet.noun && traitSet.noun.length ? traitSet.noun : 'Row'} name`}
									onCommit={(nextVal) => setPipRowName(s, row.index, nextVal)}
								/>
							) : row.name ? (
								<span className="pip-label-name">{row.name}</span>
							) : null}
						</div>
					))}
					{submode === 'edit' && (
						<div className="preview-button-container">
							<div className="preview-button-container-inner">
								<button
									type="button"
									className="preview-button"
									onClick={(e) => {
										e.stopPropagation();
										addPipRow(s);
									}}
								>
									<span>
										<Plus className="size-[1em]" aria-hidden="true" />{' '}
										{traitSet.noun && traitSet.noun.length ? traitSet.noun : 'Row'}
									</span>
								</button>
							</div>
						</div>
					)}
				</div>
			) : (
				<>
					{submode === 'play' && !printBlank && (
						<div className="pip-play-stepper" role="group" aria-label={`${traitSet.name || 'Pip'} Track`}>
							<button
								type="button"
								className="btn-pip-step"
								disabled={pipTrack.filled <= 0}
								onClick={(e) => {
									e.stopPropagation();
									setPipTrack(s, pipTrack.count, Math.max(0, pipTrack.filled - 1));
								}}
								title="Decrease filled pips"
								aria-label="Decrease filled pips"
							>
								<Minus className="size-[1em]" aria-hidden="true" />
							</button>
							<span
								className="pip-play-stepper-count"
								role="spinbutton"
								tabIndex={0}
								aria-label={`${traitSet.name || 'Pip'} Track`}
								aria-valuemin={0}
								aria-valuemax={pipTrack.count}
								aria-valuenow={pipTrack.filled}
								onKeyDown={(e) => {
									if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
										e.preventDefault();
										setPipTrack(s, pipTrack.count, Math.min(pipTrack.count, pipTrack.filled + 1));
									} else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
										e.preventDefault();
										setPipTrack(s, pipTrack.count, Math.max(0, pipTrack.filled - 1));
									}
								}}
							>
								{pipTrack.filled} / {pipTrack.count}
							</span>
							<button
								type="button"
								className="btn-pip-step"
								disabled={pipTrack.filled >= pipTrack.count}
								onClick={(e) => {
									e.stopPropagation();
									setPipTrack(s, pipTrack.count, Math.min(pipTrack.count, pipTrack.filled + 1));
								}}
								title="Increase filled pips"
								aria-label="Increase filled pips"
							>
								<Plus className="size-[1em]" aria-hidden="true" />
							</button>
						</div>
					)}
					<div
						className={cn(
							'pips-track-container',
							pipCfg.connected && 'connected pips-connected',
							pipCfg.perRow === 1 && 'vertical',
							`pips-per-row-${pipCfg.perRow}`,
						)}
						aria-hidden={submode === 'play' ? 'true' : undefined}
					>
						{pipCfg.connected && pipCfg.perRow === 1 && <div className="pip-spine-line" />}
						{rowIndices.map((rowIdx) => {
							const colCount = getPipRowCols(traitSet, rowIdx);
							const colIndices = Array.from({ length: colCount }, (_, i) => i + 1);
							return (
								<div key={`prow-${rowIdx}`} className="pip-row">
									{pipCfg.connected && colCount > 1 && <div className="pip-row-line" />}
									{colIndices.map((colIdx) => {
										const pipIndex = getPipIndex(traitSet, rowIdx, colIdx);
										return (
											<div
												key={`pcol-${colIdx}`}
												className="pip-bubble-wrap"
												tabIndex={interactive && submode !== 'play' ? 0 : undefined}
												role={interactive && submode !== 'play' ? 'button' : undefined}
												aria-label={interactive && submode !== 'play' ? `Pip ${pipIndex + 1}` : undefined}
												aria-hidden={submode === 'play' ? 'true' : undefined}
												onKeyDown={(e) => {
													if (e.key === 'Enter' || e.key === ' ') {
														e.preventDefault();
														handlePipClick(s, pipIndex);
													}
												}}
												onClick={(e) => {
													e.stopPropagation();
													handlePipClick(s, pipIndex);
												}}
												title={submode === 'play' ? `XP: ${pipIndex + 1}` : ''}
											>
												<div className={cn('pip-bubble', isPipFilled(traitSet, pipIndex) && 'filled')} />
											</div>
										);
									})}
								</div>
							);
						})}
					</div>
				</>
			)}
		</div>
	);
}

export default TraitSetPips;

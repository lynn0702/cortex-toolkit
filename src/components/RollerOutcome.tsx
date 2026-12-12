import { AlertTriangle, ArrowLeft, Copy, Sparkles, Undo2, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PoolEvaluation, RollResult, SeparateGroup } from '@engine/dice-pool.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface RollerOutcomeProps {
	isContest: boolean;
	playerEval: PoolEvaluation | null;
	oppositionEval: PoolEvaluation | null;
	evaluations?: PoolEvaluation[];
	activeSide: 'player' | 'opposition';
	activePoolId?: string;
	plotPoints: number;
	poolPlotPoints?: Record<string, number | null>;
	isModal: boolean;
	showBackButton?: boolean;
	initialTab?: 'roller' | 'log';
	dicePoolOutput: string;
	onCycleRole?: (targetId: string, dieId: string) => void;
	onApplyPreset?: (targetId: string, preset: 'total' | 'effect') => void;
	onActivateHitch?: (targetId: string, dieId: string) => void;
	onReroll?: () => void;
	onBackToPool?: () => void;
	onCloseDialog?: () => void;
}

function evKey(ev: PoolEvaluation): string {
	return ev.poolId || ev.side;
}

function shortPoolLabel(label: string, fallback: string): string {
	const cleaned = String(label || '')
		.replace(/\s+Pool$/i, '')
		.trim();
	return cleaned || fallback;
}

function effectSizeFromLabel(label: string): number {
	const parsed = parseInt(String(label || '').replace(/[^\d]/g, ''), 10);
	return [4, 6, 8, 10, 12].includes(parsed) ? parsed : 4;
}

function getDieDisplayValue(value: number): string {
	return characterCurioFunctions.renderDieconSVG(value, false, '', null);
}

function getGroupKeptValue(group: SeparateGroup): number {
	const kept = group.dice.find((d) => d.manualRole === 'total');
	return kept ? kept.value : 0;
}

function hitchesInEval(ev: PoolEvaluation): RollResult[] {
	return ev.results.filter((r) => r.isHitch);
}

export function RollerOutcome({
	isContest,
	playerEval,
	oppositionEval,
	evaluations,
	activeSide,
	activePoolId,
	plotPoints,
	poolPlotPoints,
	isModal,
	showBackButton = false,
	initialTab = 'roller',
	dicePoolOutput,
	onCycleRole,
	onApplyPreset,
	onActivateHitch,
	onReroll,
	onBackToPool,
	onCloseDialog,
}: RollerOutcomeProps) {
	const [viewTab, setViewTab] = useState<'roller' | 'log'>(initialTab);
	const [copiedNotice, setCopiedNotice] = useState(false);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		setViewTab(initialTab);
	}, [initialTab]);

	useEffect(() => {
		return () => {
			if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
		};
	}, []);

	function poolHasOwnPP(ev: PoolEvaluation): boolean {
		if (poolPlotPoints) {
			const key = evKey(ev);
			if (key in poolPlotPoints) {
				return typeof poolPlotPoints[key] === 'number';
			}
		}
		return ev.side === 'player';
	}

	const orderedEvals = useMemo<PoolEvaluation[]>(() => {
		if (Array.isArray(evaluations) && evaluations.length > 0) {
			const valid = evaluations.filter((ev) => ev && ev.results.length > 0);
			if (isContest) return valid;
			if (activePoolId) {
				const match = valid.find((ev) => ev.poolId === activePoolId);
				if (match) return [match];
			}
			return valid.slice(0, 1);
		}
		const list: PoolEvaluation[] = [];
		if (isContest) {
			if (playerEval && playerEval.results.length > 0) list.push(playerEval);
			if (oppositionEval && oppositionEval.results.length > 0) list.push(oppositionEval);
			return list;
		}
		const primary = activeSide === 'opposition' ? oppositionEval || playerEval : playerEval || oppositionEval;
		if (primary && primary.results.length > 0) list.push(primary);
		return list;
	}, [evaluations, isContest, activePoolId, playerEval, oppositionEval, activeSide]);

	const contestVerdict = useMemo(() => {
		if (!isContest) return null;
		const pEval = orderedEvals[0] || playerEval;
		const challengers = orderedEvals.length >= 2 ? orderedEvals.slice(1) : oppositionEval ? [oppositionEval] : [];
		if (!pEval || challengers.length === 0) return null;
		const oEval = challengers.reduce((best, cur) => {
			const curScore = cur.isBotch ? 0 : cur.manualTotal;
			const bestScore = best.isBotch ? 0 : best.manualTotal;
			return curScore > bestScore ? cur : best;
		}, challengers[0]);

		const pTotal = pEval.isBotch ? 0 : pEval.manualTotal;
		const oTotal = oEval.isBotch ? 0 : oEval.manualTotal;
		const margin = pTotal - oTotal;
		let badge = '';
		let tone = 'loss';
		if (pEval.isBotch) {
			badge = 'Botch';
			tone = 'botch';
		} else if (oEval.isBotch && challengers.every((c) => c.isBotch)) {
			badge = `Heroic (+${pTotal})`;
			tone = 'heroic';
		} else if (margin >= 5) {
			badge = `Heroic (+${margin})`;
			tone = 'heroic';
		} else if (margin > 0) {
			badge = `Success (+${margin})`;
			tone = 'win';
		} else if (margin === 0) {
			badge = 'Tie — Fails';
			tone = 'loss';
		} else {
			badge = `Failed (${margin})`;
			tone = 'loss';
		}
		const pLabel = shortPoolLabel(pEval.label, 'Player');
		const rawOLabel = shortPoolLabel(oEval.label, 'Opposition');
		const oLabel = challengers.length > 1 ? `Top (${rawOLabel})` : rawOLabel;
		return {
			pLabel,
			oLabel,
			pTotal,
			oTotal,
			pEffect: pEval.manualEffectDie,
			oEffect: oEval.manualEffectDie,
			pEffectSize: effectSizeFromLabel(pEval.manualEffectDie),
			oEffectSize: effectSizeFromLabel(oEval.manualEffectDie),
			badge,
			tone,
		};
	}, [isContest, orderedEvals, playerEval, oppositionEval]);

	function copyOutput() {
		if (!dicePoolOutput) return;
		navigator.clipboard?.writeText(dicePoolOutput).then(() => {
			setCopiedNotice(true);
			if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
			copyTimerRef.current = setTimeout(() => {
				setCopiedNotice(false);
			}, 2000);
		});
	}

	return (
		<div className={cn('outcome-shell font-ui text-card-foreground', isModal && 'is-modal')}>
			<div className="roller-results-header border-b border-border/80">
				<div className="outcome-title-group">
					{showBackButton && (
						<button
							type="button"
							className={cn('outcome-back-btn rounded-md transition-colors hover:bg-accent', FOCUS_RING)}
							aria-label="Back to dice pool"
							onClick={() => onBackToPool?.()}
						>
							<ArrowLeft className="size-[1em]" aria-hidden="true" />
							<span>Pool</span>
						</button>
					)}
					{isModal ? (
						<h2 id="rollDialogTitle" className="outcome-heading">
							{isContest ? 'Contest Outcome' : 'Roll Outcome'}
						</h2>
					) : (
						<span className="roller-label">{isContest ? 'Contest Outcome' : 'Results'}</span>
					)}
				</div>

				<div className="outcome-header-controls">
					<div
						className="roller-view-tabs rounded-lg border border-border bg-muted p-0.5"
						role="tablist"
						aria-label="Result view"
					>
						<button
							type="button"
							role="tab"
							aria-selected={viewTab === 'roller'}
							className={cn('rounded-md transition-colors', FOCUS_RING, viewTab === 'roller' && 'active')}
							onClick={() => setViewTab('roller')}
						>
							Dice
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={viewTab === 'log'}
							className={cn('rounded-md transition-colors', FOCUS_RING, viewTab === 'log' && 'active')}
							onClick={() => setViewTab('log')}
						>
							Log
						</button>
					</div>

					{isModal && (
						<button
							type="button"
							className={cn('outcome-close-btn rounded-md transition-colors hover:bg-accent', FOCUS_RING)}
							aria-label="Close outcome dialog"
							onClick={() => onCloseDialog?.()}
						>
							<X className="size-[1em]" aria-hidden="true" />
						</button>
					)}
				</div>
			</div>

			{contestVerdict && (
				<div className={cn('contest-banner', `tone-${contestVerdict.tone}`)}>
					<div className="contest-side contest-player">
						<span className="contest-side-label">{contestVerdict.pLabel}</span>
						<span className="contest-side-score">{contestVerdict.pTotal}</span>
						<span className="contest-side-effect" aria-label={`${contestVerdict.pLabel} effect`}>
							<span
								className="contest-effect-glyph"
								aria-hidden="true"
								dangerouslySetInnerHTML={{ __html: getDieDisplayValue(contestVerdict.pEffectSize) }}
							/>
							<span>{contestVerdict.pEffect}</span>
						</span>
					</div>
					<div className="contest-verdict-badge">{contestVerdict.badge}</div>
					<div className="contest-side contest-opposition">
						<span className="contest-side-label">{contestVerdict.oLabel}</span>
						<span className="contest-side-score">{contestVerdict.oTotal}</span>
						<span className="contest-side-effect" aria-label={`${contestVerdict.oLabel} effect`}>
							<span
								className="contest-effect-glyph"
								aria-hidden="true"
								dangerouslySetInnerHTML={{ __html: getDieDisplayValue(contestVerdict.oEffectSize) }}
							/>
							<span>{contestVerdict.oEffect}</span>
						</span>
					</div>
				</div>
			)}

			<div className={cn('roller-interactive-view', viewTab !== 'roller' && 'hidden')}>
				{orderedEvals.map((ev, evIdx) => {
					const hitches = hitchesInEval(ev);
					return (
						<section
							key={evKey(ev)}
							className={cn('outcome-pool-section', evIdx === 0 ? 'side-player' : 'side-opposition')}
						>
							{isContest && (
								<div className="outcome-pool-bar">
									<span className="outcome-pool-name">{ev.label}</span>
									<span className="outcome-pool-summary">
										{ev.isBotch ? 'Botch' : `${ev.manualTotal} • ${ev.manualEffectDie}`}
									</span>
								</div>
							)}

							{ev.isBotch && (
								<Badge variant="destructive" className="roller-botch-banner gap-1.5">
									<AlertTriangle className="size-[1em]" aria-hidden="true" />
									<strong>BOTCH</strong>
								</Badge>
							)}

							{!ev.combineSeparate && ev.separateGroups.length > 0 ? (
								<>
									{ev.actionResults.length > 0 && (
										<div className="roller-group-section">
											<div className="roller-group-header">
												<span>Action Pool</span>
												<span className="group-sub">Keep {Math.min(ev.keep, ev.actionResults.length)}</span>
											</div>
											<div className="roller-dice-grid">
												{ev.actionResults.map((die) => (
													<button
														key={die.id}
														type="button"
														className={cn(
															'roller-die-card rounded-lg shadow-2xs transition-all',
															FOCUS_RING,
															die.isHitch && 'is-hitch',
															die.manualRole === 'total' && 'role-total',
															die.manualRole === 'effect' && 'role-effect',
														)}
														disabled={die.isHitch}
														aria-label={`d${die.size} rolled ${die.value}${die.isHitch ? ', hitch' : `, role ${die.manualRole}`}`}
														onClick={() => onCycleRole?.(evKey(ev), die.id)}
													>
														<div className="card-top">
															<span
																aria-hidden="true"
																dangerouslySetInnerHTML={{ __html: getDieDisplayValue(die.size) }}
															/>
															<span className="card-size">d{die.size}</span>
														</div>
														<div className={cn('card-value', die.isHitch && 'hitch-value')}>{die.value}</div>
														{die.isHitch ? (
															<div className="card-badge">Hitch</div>
														) : die.manualRole === 'total' ? (
															<div className="card-badge badge-total">Total</div>
														) : die.manualRole === 'effect' ? (
															<div className="card-badge badge-effect">Effect</div>
														) : (
															<div className="card-badge badge-unused">Unused</div>
														)}
													</button>
												))}
											</div>
										</div>
									)}

									<div className="roller-resources-section">
										<div className="roller-group-header">
											<span>Separate</span>
											<span className="group-sub">No Hitches • Keep Highest</span>
										</div>
										{ev.separateGroups.map((group) => (
											<div key={group.name} className="roller-resource-group-card">
												<div className="resource-group-title">
													<span className="res-name">{group.name}</span>
													<span className="resource-group-tag">+{getGroupKeptValue(group)}</span>
												</div>
												<div className="roller-dice-grid">
													{group.dice.map((die) => (
														<button
															key={die.id}
															type="button"
															className={cn(
																'roller-die-card die-resource-card rounded-lg shadow-2xs transition-all',
																FOCUS_RING,
																die.manualRole === 'total' && 'role-total',
															)}
															aria-label={`Separate d${die.size} rolled ${die.value}`}
															onClick={() => onCycleRole?.(evKey(ev), die.id)}
														>
															<div className="card-top">
																<span
																	aria-hidden="true"
																	dangerouslySetInnerHTML={{ __html: getDieDisplayValue(die.size) }}
																/>
																<span className="card-size">d{die.size}</span>
															</div>
															<div className="card-value">{die.value}</div>
															{die.manualRole === 'total' ? (
																<div className="card-badge badge-res-kept">Kept +{die.value}</div>
															) : (
																<div className="card-badge badge-unused">Unused</div>
															)}
														</button>
													))}
												</div>
											</div>
										))}
									</div>
								</>
							) : (
								<div className="roller-dice-grid">
									{ev.results.map((die) => (
										<button
											key={die.id}
											type="button"
											className={cn(
												'roller-die-card rounded-lg shadow-2xs transition-all',
												FOCUS_RING,
												die.isHitch && 'is-hitch',
												die.hitches === 0 && 'die-resource-card',
												die.manualRole === 'total' && 'role-total',
												die.manualRole === 'effect' && 'role-effect',
											)}
											disabled={die.isHitch}
											aria-label={`d${die.size} rolled ${die.value}${die.isHitch ? ', hitch' : `, role ${die.manualRole}`}`}
											onClick={() => onCycleRole?.(evKey(ev), die.id)}
										>
											<div className="card-top">
												<span aria-hidden="true" dangerouslySetInnerHTML={{ __html: getDieDisplayValue(die.size) }} />
												<span className="card-size">d{die.size}</span>
											</div>
											<div className={cn('card-value', die.isHitch && 'hitch-value')}>{die.value}</div>
											{die.isHitch ? (
												<div className="card-badge">Hitch</div>
											) : die.manualRole === 'total' ? (
												<div className="card-badge badge-total">Total</div>
											) : die.manualRole === 'effect' ? (
												<div className="card-badge badge-effect">Effect</div>
											) : (
												<div className="card-badge badge-unused">Unused</div>
											)}
										</button>
									))}
								</div>
							)}

							{hitches.length > 0 && (
								<div className="roller-hitch-actions">
									<div className="roller-hitch-indicator">
										<Zap className="size-[1em]" aria-hidden="true" />
										<strong>{ev.totalHitches}</strong>
										<span>Hitch{ev.totalHitches > 1 ? 'es' : ''}</span>
									</div>
									<div className="hitch-btn-row">
										{hitches.map((hDie) => {
											const ownPP = poolHasOwnPP(ev);
											return (
												<button
													key={`hitch-${hDie.id}`}
													type="button"
													className={cn(
														'hitch-act-btn rounded-md shadow-2xs transition-colors',
														FOCUS_RING,
														ownPP ? 'hitch-act-player' : 'hitch-act-opp',
													)}
													disabled={Boolean(hDie.hitchActivated) || (!ownPP && plotPoints < 1)}
													onClick={() => onActivateHitch?.(evKey(ev), hDie.id)}
												>
													{ownPP
														? hDie.hitchActivated
															? '✓ +1 PP'
															: `⚡ d${hDie.size}: +1 PP`
														: hDie.hitchActivated
															? '✓ Asset d6'
															: `⚡ d${hDie.size}: -1 PP`}
												</button>
											);
										})}
									</div>
								</div>
							)}

							{!ev.isBotch && (
								<div className="roller-calc-box custom-calc">
									{!ev.combineSeparate && ev.separateGroups.length > 0 ? (
										<>
											<div className="calc-row">
												<span className="calc-label">Action</span>
												<span className="calc-val">{ev.manualActionTotal}</span>
											</div>
											<div className="calc-row">
												<span className="calc-label">Separate</span>
												<span className="calc-val calc-val-separate">+{ev.manualSeparateBonus}</span>
											</div>
											<div className="calc-row">
												<span className="calc-label">Total</span>
												<span className="calc-val">{ev.manualTotal}</span>
											</div>
											<div className="calc-row">
												<span className="calc-label">Effect</span>
												<span className="calc-val">{ev.manualEffectDie}</span>
											</div>
										</>
									) : (
										<>
											<div className="calc-row">
												<span className="calc-label">Total</span>
												<span className="calc-val">{ev.manualTotal}</span>
											</div>
											<div className="calc-row">
												<span className="calc-label">Effect</span>
												<span className="calc-val">{ev.manualEffectDie}</span>
											</div>
										</>
									)}
								</div>
							)}

							{!ev.isBotch && (
								<div className="roller-presets">
									{ev.bestTotalInfo && !ev.bestTotalInfo.isBotch && (
										<button
											type="button"
											className={cn('preset-card rounded-lg shadow-2xs transition-all', FOCUS_RING)}
											onClick={() => onApplyPreset?.(evKey(ev), 'total')}
										>
											<span className="preset-title">
												<Sparkles className="size-[1em]" aria-hidden="true" /> Best Total
											</span>
											<span className="preset-content tabular-nums">
												<strong>{ev.bestTotalInfo.total}</strong>
												<span>• {ev.bestTotalInfo.effect}</span>
											</span>
										</button>
									)}

									{ev.bestEffectInfo && !ev.bestEffectInfo.isBotch && (
										<button
											type="button"
											className={cn('preset-card rounded-lg shadow-2xs transition-all', FOCUS_RING)}
											onClick={() => onApplyPreset?.(evKey(ev), 'effect')}
										>
											<span className="preset-title">
												<Zap className="size-[1em]" aria-hidden="true" /> Best Effect
											</span>
											<span className="preset-content tabular-nums">
												<strong>{ev.bestEffectInfo.effect}</strong>
												<span>• {ev.bestEffectInfo.total}</span>
											</span>
										</button>
									)}
								</div>
							)}
						</section>
					);
				})}
			</div>

			<div className={cn('roller-log-view', viewTab !== 'log' && 'hidden')}>
				<pre className="roller-raw-log rounded-lg border border-border">{dicePoolOutput}</pre>
				<button
					type="button"
					className={cn('roller-copy-btn rounded-md shadow-2xs transition-colors', FOCUS_RING)}
					onClick={copyOutput}
				>
					<Copy className="size-[1em]" aria-hidden="true" /> {copiedNotice ? 'Copied' : 'Copy Log'}
				</button>
			</div>

			{isModal && (
				<div className="outcome-modal-footer border-t border-border">
					<button
						type="button"
						className={cn('action-btn outcome-reroll-btn rounded-md shadow-2xs transition-colors', FOCUS_RING)}
						onClick={() => onReroll?.()}
					>
						<Undo2 className="size-[1em]" aria-hidden="true" /> Reroll
					</button>
					<button
						type="button"
						className={cn('action-btn outcome-done-btn rounded-md shadow-xs transition-colors', FOCUS_RING)}
						onClick={() => onCloseDialog?.()}
					>
						Done
					</button>
				</div>
			)}
		</div>
	);
}

export default RollerOutcome;

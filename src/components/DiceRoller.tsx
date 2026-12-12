import { ArrowLeft, BookOpen, Copy, Dices, Lightbulb, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import {
	forwardRef,
	useCallback,
	useEffect,
	useId,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent,
	type TouchEventHandler,
} from 'react';
import {
	dicePool as dicePoolModel,
	DIE_SIZES,
	flattenCharacterTraits,
	flattenGraphTraits,
	loadRollLog,
	MAX_ROLL_LOG_ENTRIES,
	parseTraitShorthand,
	saveRollLog,
	type DiceItem,
	type DicePool,
	type FlattenedTraitSuggestion,
	type NamedPool,
	type PoolEvaluation,
	type PoolResultSummary,
	type RollLogEntry,
	type RollResult,
	type WordBankItem,
	type WordBankKind,
} from '@engine/dice-pool.ts';
import {
	buildContestSummary,
	buildPoolsLogSummary,
	buildRawResults,
	buildSideLogSummary,
	computePoolKeepStats,
	evaluatePoolResults,
	formatLogTime,
	isExempt,
	itemHitches,
	type ContestSummary,
} from '@engine/roller-evaluation.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { hasPlotPoints, resolvePlotPoints, type Character } from '@engine/model.ts';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { RollerOutcome } from './RollerOutcome.tsx';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export type PoolLike =
	| DicePool
	| {
			items?: DiceItem[];
			wordBank?: WordBankItem[];
			is_empty?: () => boolean;
			add?: (dice: unknown, options?: { skipWordBank?: boolean }) => void;
			addWord?: (label: string, kind?: WordBankKind) => WordBankItem | null;
			removeWord?: (idOrIndex: string | number) => WordBankItem | null;
			clear?: () => void;
			removeAt?: (index: number) => DiceItem | null;
			stepDownAt?: (index: number) => boolean;
			stepUpAt?: (index: number) => boolean;
			duplicateAt?: (index: number) => DiceItem | null;
	  };

interface DieAddPayload {
	size?: number;
	qty?: number;
	source?: string;
	isScale?: boolean;
	hitches?: number;
	keepsExtra?: number;
	ppDelta?: number;
	ppCommitted?: boolean;
}

export interface RollerOutcomeSnapshot {
	isRolled: boolean;
	isContestRoll: boolean;
	contestSummary: ContestSummary | null;
	bestTotalInfo: PoolResultSummary | null;
	bestEffectInfo: PoolResultSummary | null;
}

export interface DiceRollerHandle {
	roll: (opts?: { forceDialog?: boolean }) => void;
	clearPool: () => void;
	openOutcomeDialog: () => void;
	isRolled: boolean;
	lastRollResults: RollResult[];
	bestTotalInfo: PoolResultSummary | null;
	bestEffectInfo: PoolResultSummary | null;
	isContestRoll: boolean;
	contestSummary: ContestSummary | null;
	orderedEvaluations: PoolEvaluation[];
	rollLog: RollLogEntry[];
	clearRollLog: () => void;
}

export interface DiceRollerProps {
	open: boolean;
	pool?: PoolLike | null;
	oppositionPool?: PoolLike | null;
	activePoolSide?: 'player' | 'opposition';
	namedPools?: NamedPool[];
	activePoolId?: string;
	poolVersion?: number;
	curiosities?: Character[];
	character?: Character | null;
	history?: unknown[];
	position?: string;
	onAddDie?: (die: Partial<DiceItem> | Partial<DiceItem>[]) => void;
	onRemoveDie?: (index: number) => void;
	onClearPool?: () => void;
	onClearOppositionPool?: () => void;
	onSettlePP?: (delta: number, poolId?: string) => void;
	onActivePoolSideChange?: (side: 'player' | 'opposition') => void;
	onActivePoolIdChange?: (poolId: string) => void;
	onAddNamedPool?: (payload: { ownerId: string | null; ownerName: string; withPP?: boolean }) => void;
	onRemoveNamedPool?: (poolId: string) => void;
	onTogglePoolPP?: (poolId: string) => void;
	onPoolMutate?: () => void;
	onRequestOpenRoller?: () => void;
	onOutcomeChange?: (snapshot: RollerOutcomeSnapshot) => void;
}

function getUuid(): string {
	return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
		? crypto.randomUUID()
		: Math.random().toString(36).substring(2, 9);
}

function itemsForPool(poolObj: PoolLike | null | undefined): DiceItem[] {
	return poolObj && Array.isArray(poolObj.items) ? poolObj.items : [];
}

function getDieDisplayValue(value: number): string {
	return characterCurioFunctions.renderDieconSVG(value, false, '', null);
}

function isMobileViewport(): boolean {
	return Boolean(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 48rem)').matches);
}

export const DiceRoller = forwardRef<DiceRollerHandle, DiceRollerProps>(function DiceRoller(
	{
		open,
		pool,
		oppositionPool,
		activePoolSide,
		namedPools,
		activePoolId,
		poolVersion = 0,
		curiosities,
		character,
		onSettlePP,
		onActivePoolSideChange,
		onActivePoolIdChange,
		onAddNamedPool,
		onRemoveNamedPool,
		onTogglePoolPP,
		onPoolMutate,
		onRequestOpenRoller,
		onOutcomeChange,
	},
	forwardedRef,
) {
	const savedCombine =
		typeof localStorage !== 'undefined' ? localStorage.getItem('characterCurioCombineSeparate') : null;
	const newPoolInputId = useId();

	const localPlayerPoolRef = useRef(new dicePoolModel.DicePool());
	const localOppositionPoolRef = useRef(new dicePoolModel.DicePool());
	const [localSide, setLocalSide] = useState<'player' | 'opposition'>('player');
	const [localActivePoolId, setLocalActivePoolId] = useState<string>('');
	const [localPlotPoints, setLocalPlotPoints] = useState(1);
	const [localPoolTick, setLocalPoolTick] = useState(0);
	const [rollLog, setRollLog] = useState<RollLogEntry[]>(() => loadRollLog());
	const activeLogEntryIdRef = useRef<string | null>(null);
	const [copiedEntryId, setCopiedEntryId] = useState<string | null>(null);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const localWordsByPoolRef = useRef<Record<string, WordBankItem[]>>({});
	const poolTablistRef = useRef<HTMLDivElement | null>(null);
	const rollerBodyRef = useRef<HTMLDivElement | null>(null);
	const inlineOutcomeRef = useRef<HTMLDivElement | null>(null);

	const bumpPoolTick = useCallback(() => {
		setLocalPoolTick((t) => t + 1);
		onPoolMutate?.();
	}, [onPoolMutate]);

	const isMultiPoolMode = Array.isArray(namedPools) && namedPools.length > 0;
	const playerPoolRef = pool || localPlayerPoolRef.current;
	const oppositionPoolRef = oppositionPool || localOppositionPoolRef.current;

	const effectivePools = useMemo<NamedPool[]>(() => {
		if (isMultiPoolMode && namedPools) {
			return namedPools;
		}
		return [
			{
				id: 'player',
				ownerId: character?.id ?? null,
				ownerName: 'Player',
				pool: playerPoolRef as DicePool,
			},
			{
				id: 'opposition',
				ownerId: null,
				ownerName: 'Opposition',
				pool: oppositionPoolRef as DicePool,
			},
		];
	}, [isMultiPoolMode, namedPools, character?.id, playerPoolRef, oppositionPoolRef]);

	const currentSide: 'player' | 'opposition' = activePoolSide || localSide;

	const currentPoolId = useMemo<string>(() => {
		if (isMultiPoolMode) {
			if (activePoolId && effectivePools.some((p) => p.id === activePoolId)) {
				return activePoolId;
			}
			if (localActivePoolId && effectivePools.some((p) => p.id === localActivePoolId)) {
				return localActivePoolId;
			}
			return effectivePools[0]?.id || 'player';
		}
		return currentSide;
	}, [isMultiPoolMode, activePoolId, localActivePoolId, effectivePools, currentSide]);

	const activePoolEntry = useMemo<NamedPool>(
		() => effectivePools.find((p) => p.id === currentPoolId) || effectivePools[0],
		[effectivePools, currentPoolId],
	);

	const activePool = activePoolEntry?.pool;

	const isActiveChallengerTone = useMemo(() => {
		const entry = activePoolEntry;
		if (!entry) return false;
		if (entry.id === 'opposition') return true;
		const idx = effectivePools.findIndex((p) => p.id === entry.id);
		return !entry.ownerId && idx > 0;
	}, [activePoolEntry, effectivePools]);

	// Recompute whenever poolVersion or localPoolTick changes
	const stagedDice = useMemo<DiceItem[]>(() => {
		void poolVersion;
		void localPoolTick;
		return [...itemsForPool(activePool)];
	}, [activePool, poolVersion, localPoolTick]);

	const wordsForPool = useCallback((poolObj: PoolLike | null | undefined, poolId: string): WordBankItem[] => {
		if (poolObj && Array.isArray(poolObj.wordBank)) return poolObj.wordBank;
		if (!localWordsByPoolRef.current[poolId]) {
			localWordsByPoolRef.current[poolId] = [];
		}
		return localWordsByPoolRef.current[poolId];
	}, []);

	const activeWordBank = useMemo<WordBankItem[]>(() => {
		void poolVersion;
		void localPoolTick;
		return [...wordsForPool(activePool, currentPoolId)];
	}, [activePool, currentPoolId, wordsForPool, poolVersion, localPoolTick]);

	const allKnownCuriosities = useMemo<Character[]>(() => {
		const seen = new Set<unknown>();
		const result: Character[] = [];
		const pushEntity = (entity: Character | null | undefined) => {
			if (!entity || typeof entity !== 'object') return;
			const key = entity.id ?? entity;
			if (seen.has(key)) return;
			seen.add(key);
			result.push(entity);
			if (entity.curiosities && typeof entity.curiosities === 'object') {
				for (const child of Object.values(entity.curiosities)) {
					pushEntity(child);
				}
			}
		};
		if (Array.isArray(curiosities)) {
			for (const c of curiosities) pushEntity(c);
		}
		if (character) {
			pushEntity(character);
		}
		return result;
	}, [curiosities, character]);

	const findOwnerEntity = useCallback(
		(entry: NamedPool | null | undefined): Character | null => {
			if (!entry) return null;
			if (entry.ownerId) {
				const found = allKnownCuriosities.find((c) => c && String(c.id) === String(entry.ownerId));
				if (found) return found;
			}
			if (!isMultiPoolMode && entry.id === 'player' && character) {
				return character;
			}
			return null;
		},
		[allKnownCuriosities, isMultiPoolMode, character],
	);

	const resolveEntryName = useCallback(
		(entry: NamedPool | null | undefined): string => {
			if (!entry) return 'Pool';
			if (!isMultiPoolMode) return entry.ownerName;
			const owner = findOwnerEntity(entry);
			if (owner) {
				return String(owner.name || 'Unnamed').trim() || 'Unnamed';
			}
			return String(entry.ownerName || 'Unnamed').trim() || 'Unnamed';
		},
		[isMultiPoolMode, findOwnerEntity],
	);

	const doesPoolTrackPP = useCallback(
		(entry: NamedPool | null | undefined): boolean => {
			if (!entry) return false;
			if (!isMultiPoolMode) {
				if (entry.id === 'opposition') return false;
				if (character) return hasPlotPoints(character);
				return true;
			}
			const owner = findOwnerEntity(entry);
			if (owner) return hasPlotPoints(owner);
			return typeof entry.plotPoints === 'number' && Number.isFinite(entry.plotPoints);
		},
		[isMultiPoolMode, character, findOwnerEntity],
	);

	const getPoolPP = useCallback(
		(entry: NamedPool | null | undefined): number => {
			if (!entry) return 0;
			const owner = findOwnerEntity(entry);
			if (owner) return resolvePlotPoints(owner);
			if (typeof entry.plotPoints === 'number' && Number.isFinite(entry.plotPoints)) {
				return Math.max(0, Math.floor(entry.plotPoints));
			}
			if (!isMultiPoolMode && entry.id === 'player' && !character) {
				return localPlotPoints;
			}
			return 0;
		},
		[findOwnerEntity, isMultiPoolMode, character, localPlotPoints],
	);

	function pendingPPForPool(entry: NamedPool | null | undefined): number {
		if (!entry) return 0;
		return itemsForPool(entry.pool).reduce(
			(sum, item) => sum + (!item.ppCommitted && item.ppDelta ? Number(item.ppDelta) : 0),
			0,
		);
	}

	const ppBearingPools = useMemo<NamedPool[]>(
		() => effectivePools.filter((p) => doesPoolTrackPP(p)),
		[effectivePools, doesPoolTrackPP],
	);

	const activePoolTracksPP = doesPoolTrackPP(activePoolEntry);

	const effectivePlotPoints = useMemo<number>(() => {
		if (activePoolTracksPP) {
			return getPoolPP(activePoolEntry);
		}
		if (!isMultiPoolMode && ppBearingPools.length > 0) {
			return getPoolPP(ppBearingPools[0]);
		}
		return 0;
	}, [activePoolTracksPP, getPoolPP, activePoolEntry, isMultiPoolMode, ppBearingPools]);

	const adjustPoolPP = useCallback(
		(poolId: string, delta: number) => {
			if (delta === 0) return;
			const target = effectivePools.find((p) => p.id === poolId) || activePoolEntry;
			if (!target) return;
			const current = getPoolPP(target);
			if (delta < 0 && current + delta < 0) return;
			if (!isMultiPoolMode && !character && target.id === 'player') {
				setLocalPlotPoints((prev) => Math.max(0, prev + delta));
			}
			if (isMultiPoolMode) {
				onSettlePP?.(delta, target.id);
			} else {
				onSettlePP?.(delta);
			}
		},
		[effectivePools, activePoolEntry, getPoolPP, isMultiPoolMode, character, onSettlePP],
	);

	function adjustPP(delta: number) {
		const targetId = activePoolTracksPP ? activePoolEntry.id : ppBearingPools[0]?.id || activePoolEntry.id;
		adjustPoolPP(targetId, delta);
	}

	// + Pool inline creation bar
	const [isAddPoolOpen, setIsAddPoolOpen] = useState(false);
	const [newPoolName, setNewPoolName] = useState('');
	const [newPoolWithPP, setNewPoolWithPP] = useState(false);
	const newPoolInputRef = useRef<HTMLInputElement | null>(null);

	const unpooledCuriosities = useMemo<Character[]>(() => {
		if (!isMultiPoolMode) return [];
		const ownedIds = new Set(effectivePools.map((p) => (p.ownerId ? String(p.ownerId) : '')).filter(Boolean));
		return allKnownCuriosities.filter((c) => c && c.id && !c.isTemplate && !ownedIds.has(String(c.id)));
	}, [isMultiPoolMode, effectivePools, allKnownCuriosities]);

	useEffect(() => {
		if (!isAddPoolOpen) return;
		const raf = requestAnimationFrame(() => {
			newPoolInputRef.current?.focus();
		});
		return () => cancelAnimationFrame(raf);
	}, [isAddPoolOpen]);

	function toggleAddPool() {
		setIsAddPoolOpen((prev) => {
			const next = !prev;
			if (next) {
				setNewPoolName('');
				setNewPoolWithPP(false);
			}
			return next;
		});
	}

	function quickAddCuriosityPool(curiosity: Character) {
		if (!curiosity) return;
		onAddNamedPool?.({
			ownerId: String(curiosity.id),
			ownerName: String(curiosity.name || 'Unnamed').trim() || 'Unnamed',
		});
		setIsAddPoolOpen(false);
		setNewPoolName('');
	}

	function submitNewPool() {
		const trimmed = newPoolName.trim();
		if (!trimmed) return;
		onAddNamedPool?.({
			ownerId: null,
			ownerName: trimmed,
			withPP: newPoolWithPP,
		});
		setNewPoolName('');
		setNewPoolWithPP(false);
		setIsAddPoolOpen(false);
	}

	function onNewPoolKeydown(e: KeyboardEvent<HTMLInputElement>) {
		if (e.key === 'Escape') {
			e.preventDefault();
			setIsAddPoolOpen(false);
			setNewPoolName('');
			return;
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			if (e.nativeEvent.isComposing || e.keyCode === 229) {
				return;
			}
			submitNewPool();
		}
	}

	// Per-pool modifiers (backed by refs for synchronous reads during re-evaluation)
	const [combineSeparateByPool, setCombineSeparateByPoolState] = useState<Record<string, boolean>>({
		player: savedCombine !== null ? savedCombine === 'true' : false,
	});
	const combineSeparateByPoolRef = useRef(combineSeparateByPool);
	combineSeparateByPoolRef.current = combineSeparateByPool;

	const [keepOffsetByPool, setKeepOffsetByPoolState] = useState<Record<string, number>>({});
	const keepOffsetByPoolRef = useRef(keepOffsetByPool);
	keepOffsetByPoolRef.current = keepOffsetByPool;

	const [ppKeepBonusByPool, setPpKeepBonusByPoolState] = useState<Record<string, number>>({});
	const ppKeepBonusByPoolRef = useRef(ppKeepBonusByPool);
	ppKeepBonusByPoolRef.current = ppKeepBonusByPool;

	const getPoolCombineSeparate = useCallback(
		(poolId: string, idx = 0): boolean => {
			const map = combineSeparateByPoolRef.current;
			if (poolId in map) return Boolean(map[poolId]);
			if (idx === 0 && savedCombine !== null) return savedCombine === 'true';
			return false;
		},
		[savedCombine],
	);

	const getPoolKeepOffset = useCallback((poolId: string): number => {
		return keepOffsetByPoolRef.current[poolId] || 0;
	}, []);

	const getPoolPpKeepBonus = useCallback((poolId: string): number => {
		return ppKeepBonusByPoolRef.current[poolId] || 0;
	}, []);

	const combineSeparate = useMemo(() => {
		const idx = effectivePools.findIndex((p) => p.id === currentPoolId);
		return getPoolCombineSeparate(currentPoolId, Math.max(0, idx));
	}, [effectivePools, currentPoolId, getPoolCombineSeparate, combineSeparateByPool]);

	// Roll Evaluation State
	const [isRolled, setIsRolledState] = useState(false);
	const isRolledRef = useRef(isRolled);
	const setIsRolled = useCallback((next: boolean) => {
		isRolledRef.current = next;
		setIsRolledState(next);
	}, []);

	const [isContestRoll, setIsContestRollState] = useState(false);
	const isContestRollRef = useRef(isContestRoll);
	const setIsContestRoll = useCallback((next: boolean) => {
		isContestRollRef.current = next;
		setIsContestRollState(next);
	}, []);

	const [evaluationsByPool, setEvaluationsByPoolState] = useState<Record<string, PoolEvaluation>>({});
	const evaluationsByPoolRef = useRef(evaluationsByPool);
	const setEvaluationsByPool = useCallback((next: Record<string, PoolEvaluation>) => {
		evaluationsByPoolRef.current = next;
		setEvaluationsByPoolState(next);
	}, []);

	const [rolledPoolOrder, setRolledPoolOrderState] = useState<string[]>([]);
	const rolledPoolOrderRef = useRef(rolledPoolOrder);
	const setRolledPoolOrder = useCallback((next: string[]) => {
		rolledPoolOrderRef.current = next;
		setRolledPoolOrderState(next);
	}, []);

	const [dicePoolOutput, setDicePoolOutput] = useState('');
	const [rollerView, setRollerView] = useState<'pool' | 'outcome'>('pool');
	const [outcomeTab, setOutcomeTab] = useState<'roller' | 'log'>('roller');
	const [rollTargetMode, setRollTargetMode] = useState<'solo' | 'all' | string>('all');
	const pendingPostRollActionRef = useRef<'outcome' | 'scroll' | null>(null);

	const orderedEvaluations = useMemo<PoolEvaluation[]>(
		() => rolledPoolOrder.map((id) => evaluationsByPool[id]).filter((ev): ev is PoolEvaluation => Boolean(ev)),
		[rolledPoolOrder, evaluationsByPool],
	);

	const playerEvaluation = useMemo<PoolEvaluation | null>(() => {
		if (!isMultiPoolMode) return evaluationsByPool.player || null;
		return orderedEvaluations[0] || null;
	}, [isMultiPoolMode, evaluationsByPool, orderedEvaluations]);

	const oppEvaluation = useMemo<PoolEvaluation | null>(() => {
		if (!isMultiPoolMode) return evaluationsByPool.opposition || null;
		return orderedEvaluations[1] || null;
	}, [isMultiPoolMode, evaluationsByPool, orderedEvaluations]);

	const poolPlotPointsMap = useMemo<Record<string, number | null>>(() => {
		const map: Record<string, number | null> = {};
		for (const entry of effectivePools) {
			map[entry.id] = doesPoolTrackPP(entry) ? getPoolPP(entry) : null;
		}
		return map;
	}, [effectivePools, doesPoolTrackPP, getPoolPP]);

	const primaryEval = useMemo<PoolEvaluation | null>(() => {
		if (isContestRoll) return orderedEvaluations[0] || null;
		const activeEv = evaluationsByPool[currentPoolId];
		return activeEv || orderedEvaluations[0] || null;
	}, [isContestRoll, orderedEvaluations, evaluationsByPool, currentPoolId]);

	const lastRollResults = useMemo<RollResult[]>(() => primaryEval?.results || [], [primaryEval]);
	const bestTotalInfo = primaryEval?.bestTotalInfo || null;
	const bestEffectInfo = primaryEval?.bestEffectInfo || null;
	const manualTotal = primaryEval?.manualTotal || 0;
	const manualEffectDie = primaryEval?.manualEffectDie || 'd4';
	const totalHitches = primaryEval?.totalHitches || 0;
	const isBotch = Boolean(primaryEval?.isBotch);
	const contestSummary = useMemo(
		() => buildContestSummary(orderedEvaluations, isContestRoll),
		[orderedEvaluations, isContestRoll],
	);

	useEffect(() => {
		onOutcomeChange?.({
			isRolled,
			isContestRoll,
			contestSummary,
			bestTotalInfo,
			bestEffectInfo,
		});
	}, [isRolled, isContestRoll, contestSummary, bestTotalInfo, bestEffectInfo, onOutcomeChange]);

	const poolDisplayLabel = useCallback(
		(entry: NamedPool): string => {
			if (!isMultiPoolMode) {
				return entry.id === 'opposition' ? 'Opposition Pool' : 'Player Pool';
			}
			const base = resolveEntryName(entry);
			return /\bpool$/i.test(base) ? base : `${base} Pool`;
		},
		[isMultiPoolMode, resolveEntryName],
	);

	const computeCombinedLog = useCallback((evals: PoolEvaluation[], contest: boolean): string => {
		const parts: string[] = [];
		for (const ev of evals) {
			parts.push(ev.log);
		}
		const summary = buildContestSummary(evals, contest);
		if (contest && summary) {
			const diff = summary.playerTotal - summary.oppTotal;
			parts.push(`Contest Margin: ${diff >= 0 ? `+${diff}` : diff}`);
		}
		return parts.join('\n');
	}, []);

	function resolveLogCharacterName(evals: PoolEvaluation[]): string {
		if (isMultiPoolMode && evals.length > 0) {
			const firstLabel = evals[0].label.replace(/\s+Pool$/i, '').trim();
			if (firstLabel) return firstLabel;
		}
		return String(character?.name || 'Sheet').trim() || 'Sheet';
	}

	const recordRollLogEntry = useCallback(
		(evals: PoolEvaluation[], contest: boolean, summaryText: string) => {
			const pEv = !isMultiPoolMode ? evals.find((e) => e.side === 'player') || null : evals[0] || null;
			const oEv = !isMultiPoolMode ? evals.find((e) => e.side === 'opposition') || null : evals[1] || null;
			const entry: RollLogEntry = {
				id: getUuid(),
				timestamp: Date.now(),
				characterName: resolveLogCharacterName(evals),
				contest,
				player: buildSideLogSummary(pEv),
				opposition: buildSideLogSummary(oEv),
				pools: buildPoolsLogSummary(evals),
				summaryText,
			};
			setRollLog((prev) => {
				const next = [entry, ...prev].slice(0, MAX_ROLL_LOG_ENTRIES);
				saveRollLog(next);
				return next;
			});
			activeLogEntryIdRef.current = entry.id;
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[isMultiPoolMode, character?.name],
	);

	const syncActiveRollLogEntry = useCallback(
		(evals: PoolEvaluation[], contest: boolean, summaryText: string) => {
			const targetId = activeLogEntryIdRef.current;
			if (!targetId) return;
			const pEv = !isMultiPoolMode ? evals.find((e) => e.side === 'player') || null : evals[0] || null;
			const oEv = !isMultiPoolMode ? evals.find((e) => e.side === 'opposition') || null : evals[1] || null;
			setRollLog((prev) => {
				const idx = prev.findIndex((e) => e.id === targetId);
				if (idx === -1) return prev;
				const updated = [...prev];
				updated[idx] = {
					...prev[idx],
					contest,
					player: buildSideLogSummary(pEv),
					opposition: buildSideLogSummary(oEv),
					pools: buildPoolsLogSummary(evals),
					summaryText,
				};
				saveRollLog(updated);
				return updated;
			});
		},
		[isMultiPoolMode],
	);

	const reEvaluateRoll = useCallback(
		(preserveManualRoles = false) => {
			const order = rolledPoolOrderRef.current;
			const curEvals = evaluationsByPoolRef.current;
			const nextMap: Record<string, PoolEvaluation> = {};
			for (let i = 0; i < order.length; i++) {
				const poolId = order[i];
				const prevEval = curEvals[poolId];
				const entry = effectivePools.find((p) => p.id === poolId);
				if (!prevEval || !entry) continue;
				const poolIdx = effectivePools.findIndex((p) => p.id === poolId);
				const side: 'player' | 'opposition' = !isMultiPoolMode
					? poolId === 'opposition'
						? 'opposition'
						: 'player'
					: i === 0
						? 'player'
						: 'opposition';
				nextMap[poolId] = evaluatePoolResults(
					entry.id,
					poolDisplayLabel(entry),
					side,
					prevEval.results,
					itemsForPool(entry.pool),
					wordsForPool(entry.pool, poolId),
					getPoolCombineSeparate(poolId, Math.max(0, poolIdx)),
					getPoolPpKeepBonus(poolId),
					getPoolKeepOffset(poolId),
					preserveManualRoles,
				);
			}
			setEvaluationsByPool(nextMap);
			const nextOrdered = order.map((id) => nextMap[id]).filter((ev): ev is PoolEvaluation => Boolean(ev));
			const combinedLog = computeCombinedLog(nextOrdered, isContestRollRef.current);
			setDicePoolOutput(combinedLog);
			syncActiveRollLogEntry(nextOrdered, isContestRollRef.current, combinedLog);
		},
		[
			effectivePools,
			isMultiPoolMode,
			poolDisplayLabel,
			wordsForPool,
			getPoolCombineSeparate,
			getPoolPpKeepBonus,
			getPoolKeepOffset,
			setEvaluationsByPool,
			computeCombinedLog,
			syncActiveRollLogEntry,
		],
	);

	function handleToggleCombineSeparate(checked: boolean) {
		const id = currentPoolId;
		const nextMap = { ...combineSeparateByPoolRef.current, [id]: checked };
		combineSeparateByPoolRef.current = nextMap;
		setCombineSeparateByPoolState(nextMap);
		const idx = effectivePools.findIndex((p) => p.id === id);
		if (idx <= 0) {
			try {
				localStorage.setItem('characterCurioCombineSeparate', checked ? 'true' : 'false');
			} catch {
				// Ignore storage errors
			}
		}
		if (isRolledRef.current) {
			reEvaluateRoll();
		}
	}

	const [isSeparateAddMode, setIsSeparateAddMode] = useState(false);
	const [selectedDieId, setSelectedDieId] = useState<string | null>(null);

	// Word Bank & + Trait Pre-Search Combobox
	const [isTraitInputOpen, setIsTraitInputOpen] = useState(false);
	const [isPresearchOpen, setIsPresearchOpen] = useState(false);
	const [traitQuery, setTraitQuery] = useState('');
	const [highlightedIdx, setHighlightedIdx] = useState(0);
	const traitInputRef = useRef<HTMLInputElement | null>(null);
	const traitInputBarRef = useRef<HTMLDivElement | null>(null);
	const presearchPopoverRef = useRef<HTMLDivElement | null>(null);
	const suppressNextFocusOpenRef = useRef(false);

	const positionPopoverFallback = useCallback(() => {
		const pop = presearchPopoverRef.current;
		const bar = traitInputBarRef.current;
		if (!pop || !bar) return;
		const supportsAnchor =
			typeof window !== 'undefined' &&
			typeof window.CSS?.supports === 'function' &&
			window.CSS.supports('anchor-name: --a');
		if (supportsAnchor) return;
		const rect = bar.getBoundingClientRect();
		const popHeight = Math.min(240, window.innerHeight * 0.4);
		const spaceBelow = window.innerHeight - rect.bottom;
		const top = spaceBelow >= 160 || spaceBelow >= rect.top ? rect.bottom + 4 : Math.max(8, rect.top - popHeight - 4);
		pop.style.setProperty('--fallback-popover-top', `${Math.round(top)}px`);
		pop.style.setProperty('--fallback-popover-left', `${Math.round(rect.left)}px`);
		pop.style.setProperty('--fallback-popover-width', `${Math.round(rect.width)}px`);
	}, []);

	const closePresearch = useCallback(() => {
		setIsPresearchOpen(false);
		const pop = presearchPopoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
		if (pop && typeof pop.hidePopover === 'function') {
			try {
				if (pop.matches(':popover-open')) pop.hidePopover();
			} catch {
				// Ignore
			}
		}
	}, []);

	useEffect(() => {
		setSelectedDieId(null);
		closePresearch();
	}, [currentPoolId, closePresearch]);

	const selectedDieIndex = useMemo(() => {
		if (!selectedDieId) return -1;
		return stagedDice.findIndex((d) => d.id === selectedDieId);
	}, [selectedDieId, stagedDice]);

	const selectedDie = selectedDieIndex !== -1 ? stagedDice[selectedDieIndex] : null;

	function toggleSelectDie(id: string) {
		setSelectedDieId((prev) => (prev === id ? null : id));
	}

	const activeKeepStats = useMemo(
		() =>
			computePoolKeepStats(
				stagedDice,
				activeWordBank,
				combineSeparate,
				getPoolPpKeepBonus(currentPoolId),
				getPoolKeepOffset(currentPoolId),
			),
		[
			stagedDice,
			activeWordBank,
			combineSeparate,
			currentPoolId,
			getPoolPpKeepBonus,
			getPoolKeepOffset,
			ppKeepBonusByPool,
			keepOffsetByPool,
		],
	);

	const activeKeep = activeKeepStats.effectiveKeep;
	const separateDice = useMemo(() => stagedDice.filter((d) => isExempt(d)), [stagedDice]);
	const hasSeparateDice = separateDice.length > 0;
	const separateKeepBonus = activeKeepStats.sepBonus;

	const actionThreshold = useMemo(() => {
		let top = 1;
		for (const d of stagedDice) {
			if (isExempt(d)) continue;
			top = Math.max(top, itemHitches(d));
		}
		return top;
	}, [stagedDice]);

	const hitchLabel = actionThreshold > 1 ? `1–${actionThreshold}` : '1';

	function adjustKeep(delta: number) {
		const nextKeep = Math.min(12, Math.max(1, activeKeep + delta));
		const diff = nextKeep - activeKeep;
		if (diff === 0) return;
		const id = currentPoolId;
		const nextMap = { ...keepOffsetByPoolRef.current, [id]: getPoolKeepOffset(id) + diff };
		keepOffsetByPoolRef.current = nextMap;
		setKeepOffsetByPoolState(nextMap);
		if (isRolledRef.current) {
			reEvaluateRoll();
		}
	}

	function addWordToPool(
		targetPool: PoolLike | null | undefined,
		poolId: string,
		label: string,
		kind: WordBankKind = 'trait',
	) {
		if (targetPool && typeof targetPool.addWord === 'function') {
			const res = targetPool.addWord(label, kind);
			bumpPoolTick();
			return res;
		}
		const trimmed = String(label || '').trim();
		if (!trimmed) return null;
		const item: WordBankItem = { id: getUuid(), label: trimmed, kind };
		wordsForPool(targetPool, poolId).push(item);
		bumpPoolTick();
		return item;
	}

	function removeWordFromPool(targetPool: PoolLike | null | undefined, poolId: string, id: string) {
		if (targetPool && typeof targetPool.removeWord === 'function') {
			const res = targetPool.removeWord(id);
			bumpPoolTick();
			return res;
		}
		const list = wordsForPool(targetPool, poolId);
		const idx = list.findIndex((w) => w.id === id);
		if (idx !== -1) {
			const removed = list.splice(idx, 1)[0];
			bumpPoolTick();
			return removed;
		}
		return null;
	}

	function addDiceToTargetPool(
		targetPool: PoolLike | null | undefined,
		dicePayloads: DieAddPayload | DieAddPayload[],
		skipWordBank = true,
	) {
		if (targetPool && typeof targetPool.add === 'function') {
			targetPool.add(dicePayloads, { skipWordBank });
		} else if (targetPool && Array.isArray(targetPool.items)) {
			const list = Array.isArray(dicePayloads) ? dicePayloads : [dicePayloads];
			for (const p of list) {
				const qty = Math.max(1, Number(p?.qty) || 1);
				for (let i = 0; i < qty; i++) {
					targetPool.items.push({
						id: getUuid(),
						size: Number(p?.size) || 6,
						source: p?.source || '',
						isScale: Boolean(p?.isScale),
						hitches: typeof p?.hitches === 'number' ? p.hitches : 1,
						keepsExtra: typeof p?.keepsExtra === 'number' ? p.keepsExtra : 0,
						ppDelta: typeof p?.ppDelta === 'number' ? p.ppDelta : 0,
						ppCommitted: Boolean(p?.ppCommitted),
					});
				}
			}
		}
		setIsRolled(false);
		bumpPoolTick();
	}

	function tabDomId(entry: NamedPool): string {
		if (!isMultiPoolMode) {
			return entry.id === 'opposition' ? 'tabOpposition' : 'tabPlayer';
		}
		if (entry.id === 'opposition') return 'tabOpposition';
		return `tabPool-${entry.id}`;
	}

	function findTabButton(entry: NamedPool): HTMLElement | null {
		const domId = tabDomId(entry);
		const inList = Array.from(poolTablistRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') || []).find(
			(el) => el.id === domId,
		);
		if (inList) return inList;
		return typeof document !== 'undefined' ? document.getElementById(domId) : null;
	}

	function selectPoolById(poolId: string) {
		if (isMultiPoolMode) {
			setLocalActivePoolId(poolId);
			onActivePoolIdChange?.(poolId);
			const side: 'player' | 'opposition' = poolId === 'opposition' ? 'opposition' : 'player';
			setLocalSide(side);
			onActivePoolSideChange?.(side);
		} else {
			const side: 'player' | 'opposition' = poolId === 'opposition' ? 'opposition' : 'player';
			setLocalSide(side);
			onActivePoolSideChange?.(side);
		}
		requestAnimationFrame(() => {
			const target = effectivePools.find((p) => p.id === poolId);
			if (!target) return;
			const btn = findTabButton(target);
			if (btn && typeof btn.scrollIntoView === 'function') {
				try {
					btn.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
				} catch {
					btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
				}
			}
		});
	}

	function onPoolTabKeydown(e: KeyboardEvent<HTMLDivElement>) {
		if (effectivePools.length <= 1) return;
		if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
			e.preventDefault();
			const curIdx = Math.max(
				0,
				effectivePools.findIndex((p) => p.id === currentPoolId),
			);
			let nextIdx = curIdx;
			if (e.key === 'Home') nextIdx = 0;
			else if (e.key === 'End') nextIdx = effectivePools.length - 1;
			else if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % effectivePools.length;
			else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + effectivePools.length) % effectivePools.length;
			const nextEntry = effectivePools[nextIdx];
			if (!nextEntry) return;
			selectPoolById(nextEntry.id);
			requestAnimationFrame(() => {
				findTabButton(nextEntry)?.focus();
			});
		}
	}

	const allFlattenedTraits = useMemo<FlattenedTraitSuggestion[]>(() => {
		if (allKnownCuriosities.length > 0) {
			return flattenGraphTraits(allKnownCuriosities);
		}
		return flattenCharacterTraits(character);
	}, [allKnownCuriosities, character]);

	const filteredSuggestions = useMemo<FlattenedTraitSuggestion[]>(() => {
		const q = traitQuery.trim().toLowerCase();
		if (!q) return allFlattenedTraits;
		return allFlattenedTraits.filter(
			(s) =>
				s.name.toLowerCase().includes(q) || s.noun.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
		);
	}, [allFlattenedTraits, traitQuery]);

	const parsedShorthand = useMemo(() => parseTraitShorthand(traitQuery), [traitQuery]);

	useEffect(() => {
		if (highlightedIdx >= filteredSuggestions.length) {
			setHighlightedIdx(Math.max(0, filteredSuggestions.length - 1));
		}
	}, [filteredSuggestions.length, highlightedIdx]);

	function openPresearchWithList(listLength: number) {
		if (listLength === 0) {
			closePresearch();
			return;
		}
		setIsPresearchOpen(true);
		setHighlightedIdx(0);
		requestAnimationFrame(() => {
			const pop = presearchPopoverRef.current as (HTMLDivElement & { showPopover?: () => void }) | null;
			if (!pop) return;
			positionPopoverFallback();
			if (typeof pop.showPopover === 'function') {
				try {
					if (!pop.matches(':popover-open')) pop.showPopover();
				} catch {
					// Ignore
				}
			}
		});
	}

	function onTraitInputFocus() {
		if (suppressNextFocusOpenRef.current) {
			suppressNextFocusOpenRef.current = false;
			return;
		}
		openPresearchWithList(filteredSuggestions.length);
	}

	function focusTraitInputQuietly() {
		suppressNextFocusOpenRef.current = true;
		traitInputRef.current?.focus();
	}

	function toggleTraitInput() {
		const nextOpen = !isTraitInputOpen;
		setIsTraitInputOpen(nextOpen);
		if (nextOpen) {
			requestAnimationFrame(() => {
				traitInputRef.current?.focus();
				if (filteredSuggestions.length > 0) {
					openPresearchWithList(filteredSuggestions.length);
				}
			});
		} else {
			closePresearch();
			setTraitQuery('');
		}
	}

	function handleTraitQueryChange(nextVal: string) {
		setTraitQuery(nextVal);
		const q = nextVal.trim().toLowerCase();
		const nextList = !q
			? allFlattenedTraits
			: allFlattenedTraits.filter(
					(s) =>
						s.name.toLowerCase().includes(q) ||
						s.noun.toLowerCase().includes(q) ||
						s.description.toLowerCase().includes(q),
				);
		openPresearchWithList(nextList.length);
	}

	function selectSuggestion(sug: FlattenedTraitSuggestion) {
		addWordToPool(activePool, currentPoolId, sug.name, 'trait');
		const payloads = sug.dice.map((size) => ({
			size,
			qty: 1,
			source: sug.name,
			hitches: sug.hitches,
			keepsExtra: sug.keepsExtra,
		}));
		addDiceToTargetPool(activePool, payloads, true);
		setTraitQuery('');
		closePresearch();
		focusTraitInputQuietly();
	}

	function hinderSuggestion(sug: FlattenedTraitSuggestion) {
		const alt = sug.altRoll;
		const dieSize = alt?.die || 4;
		const ppDelta = alt ? alt.ppDelta : 1;
		const altTag = alt?.label || 'Alt';
		const sourceLabel = `${sug.name} (${altTag})`;
		addWordToPool(activePool, currentPoolId, sourceLabel, 'hinder');
		addDiceToTargetPool(
			activePool,
			{
				size: dieSize,
				qty: 1,
				source: sourceLabel,
				hitches: sug.hitches,
				keepsExtra: sug.keepsExtra,
				ppDelta: activePoolTracksPP ? ppDelta : 0,
				ppCommitted: false,
			},
			true,
		);
		setTraitQuery('');
		closePresearch();
		focusTraitInputQuietly();
	}

	function submitTraitInput() {
		const raw = traitQuery.trim();
		if (!raw) return;
		const parsed = parseTraitShorthand(raw);
		if (parsed.label) {
			addWordToPool(activePool, currentPoolId, parsed.label, 'trait');
		}
		if (parsed.dice) {
			addDiceToTargetPool(
				activePool,
				{
					size: parsed.dice.size,
					qty: parsed.dice.count,
					source: parsed.label || '',
					hitches: 1,
				},
				true,
			);
		}
		setTraitQuery('');
		closePresearch();
		focusTraitInputQuietly();
	}

	function onTraitInputKeydown(e: KeyboardEvent<HTMLInputElement>) {
		if (e.key === 'Escape') {
			e.preventDefault();
			if (isPresearchOpen) {
				closePresearch();
			} else {
				setIsTraitInputOpen(false);
				setTraitQuery('');
			}
			return;
		}
		if (e.key === 'ArrowDown' && isPresearchOpen && filteredSuggestions.length > 0) {
			e.preventDefault();
			setHighlightedIdx((prev) => (prev + 1) % filteredSuggestions.length);
			return;
		}
		if (e.key === 'ArrowUp' && isPresearchOpen && filteredSuggestions.length > 0) {
			e.preventDefault();
			setHighlightedIdx((prev) => (prev - 1 + filteredSuggestions.length) % filteredSuggestions.length);
			return;
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			if (e.nativeEvent.isComposing || e.keyCode === 229) {
				return;
			}
			if (parsedShorthand.dice) {
				submitTraitInput();
				return;
			}
			const exact = filteredSuggestions.find((s) => s.name.toLowerCase() === traitQuery.trim().toLowerCase());
			if (exact) {
				selectSuggestion(exact);
				return;
			}
			submitTraitInput();
		}
	}

	function addScalePill() {
		addWordToPool(activePool, currentPoolId, 'Scale', 'scale');
	}

	function removeWordPill(id: string) {
		removeWordFromPool(activePool, currentPoolId, id);
	}

	function addQuickDie(size: number) {
		const sep = isSeparateAddMode;
		addDiceToTargetPool(
			activePool,
			{
				size,
				qty: 1,
				source: sep ? 'Separate' : '',
				hitches: sep ? 0 : 1,
			},
			true,
		);
	}

	function stepDownSelected() {
		const idx = selectedDieIndex;
		if (idx === -1) return;
		if (typeof activePool?.stepDownAt === 'function') {
			activePool.stepDownAt(idx);
		} else {
			const item = stagedDice[idx];
			const cur = DIE_SIZES.indexOf(item.size);
			if (cur > 0) item.size = DIE_SIZES[cur - 1];
		}
		setIsRolled(false);
		bumpPoolTick();
	}

	function stepUpSelected() {
		const idx = selectedDieIndex;
		if (idx === -1) return;
		if (typeof activePool?.stepUpAt === 'function') {
			activePool.stepUpAt(idx);
		} else {
			const item = stagedDice[idx];
			const cur = DIE_SIZES.indexOf(item.size);
			if (cur !== -1 && cur < DIE_SIZES.length - 1) item.size = DIE_SIZES[cur + 1];
		}
		setIsRolled(false);
		bumpPoolTick();
	}

	function duplicateSelected() {
		const idx = selectedDieIndex;
		if (idx === -1) return;
		if (typeof activePool?.duplicateAt === 'function') {
			const created = activePool.duplicateAt(idx);
			if (created) setSelectedDieId(created.id);
		} else if (activePool && Array.isArray(activePool.items)) {
			const item = activePool.items[idx];
			const clone: DiceItem = { ...item, id: getUuid(), ppDelta: 0, ppCommitted: true };
			activePool.items.splice(idx + 1, 0, clone);
			setSelectedDieId(clone.id);
		}
		setIsRolled(false);
		bumpPoolTick();
	}

	function removeSelected() {
		const idx = selectedDieIndex;
		if (idx === -1) return;
		if (typeof activePool?.removeAt === 'function') {
			activePool.removeAt(idx);
		} else if (activePool && Array.isArray(activePool.items)) {
			activePool.items.splice(idx, 1);
		}
		setSelectedDieId(null);
		setIsRolled(false);
		bumpPoolTick();
	}

	function clearPoolById(poolId: string) {
		const entry = effectivePools.find((p) => p.id === poolId);
		const target = entry?.pool;
		if (target && typeof target.clear === 'function') {
			target.clear();
		} else if (target) {
			if (Array.isArray(target.items)) target.items = [];
			if (Array.isArray(target.wordBank)) target.wordBank = [];
		}
		localWordsByPoolRef.current[poolId] = [];
		const nextKeepOffset = { ...keepOffsetByPoolRef.current, [poolId]: 0 };
		keepOffsetByPoolRef.current = nextKeepOffset;
		setKeepOffsetByPoolState(nextKeepOffset);

		const nextPpKeep = { ...ppKeepBonusByPoolRef.current, [poolId]: 0 };
		ppKeepBonusByPoolRef.current = nextPpKeep;
		setPpKeepBonusByPoolState(nextPpKeep);

		const nextEvals = { ...evaluationsByPoolRef.current };
		delete nextEvals[poolId];
		setEvaluationsByPool(nextEvals);

		const nextOrder = rolledPoolOrderRef.current.filter((id) => id !== poolId);
		setRolledPoolOrder(nextOrder);
		setSelectedDieId(null);
		bumpPoolTick();
		return nextOrder;
	}

	function clearActivePool() {
		const remaining = clearPoolById(currentPoolId);
		if (remaining.length === 0) {
			setIsRolled(false);
			setDicePoolOutput('');
		}
	}

	const openOutcomeDialog = useCallback(() => {
		setOutcomeTab('roller');
		setRollerView('outcome');
		onRequestOpenRoller?.();
	}, [onRequestOpenRoller]);

	const clearPool = useCallback(() => {
		for (const entry of effectivePools) {
			const target = entry?.pool;
			if (target && typeof target.clear === 'function') {
				target.clear();
			} else if (target) {
				if (Array.isArray(target.items)) target.items = [];
				if (Array.isArray(target.wordBank)) target.wordBank = [];
			}
			localWordsByPoolRef.current[entry.id] = [];
		}
		keepOffsetByPoolRef.current = {};
		setKeepOffsetByPoolState({});
		ppKeepBonusByPoolRef.current = {};
		setPpKeepBonusByPoolState({});
		setEvaluationsByPool({});
		setRolledPoolOrder([]);
		setSelectedDieId(null);
		setIsRolled(false);
		setIsContestRoll(false);
		setDicePoolOutput('');
		setRollerView('pool');
		bumpPoolTick();
	}, [effectivePools, setEvaluationsByPool, setRolledPoolOrder, setIsRolled, setIsContestRoll, bumpPoolTick]);

	function removePoolById(poolId: string) {
		if (!isMultiPoolMode || effectivePools.length <= 1) return;
		const nextEvals = { ...evaluationsByPoolRef.current };
		delete nextEvals[poolId];
		setEvaluationsByPool(nextEvals);
		const nextOrder = rolledPoolOrderRef.current.filter((pid) => pid !== poolId);
		setRolledPoolOrder(nextOrder);
		if (localActivePoolId === poolId) {
			setLocalActivePoolId('');
		}
		setRollTargetMode((prev) => (prev === poolId ? 'all' : prev));
		if (nextOrder.length === 0) {
			setIsRolled(false);
			setDicePoolOutput('');
			setRollerView('pool');
		}
		onRemoveNamedPool?.(poolId);
	}

	// Pre-Roll PP Spend Bar
	function spendPPForKeep() {
		if (effectivePlotPoints < 1) return;
		adjustPP(-1);
		const id = currentPoolId;
		addWordToPool(activePool, id, 'PP: +1 Keep', 'pp');
		const nextMap = { ...ppKeepBonusByPoolRef.current, [id]: getPoolPpKeepBonus(id) + 1 };
		ppKeepBonusByPoolRef.current = nextMap;
		setPpKeepBonusByPoolState(nextMap);
		if (isRolledRef.current) reEvaluateRoll();
	}

	function spendPPForD6() {
		if (effectivePlotPoints < 1) return;
		adjustPP(-1);
		addWordToPool(activePool, currentPoolId, 'PP: +d6', 'pp');
		addDiceToTargetPool(
			activePool,
			{
				size: 6,
				qty: 1,
				source: 'PP: +d6',
				hitches: 1,
			},
			true,
		);
	}

	async function copyTextSafe(text: string, markerId: string) {
		try {
			if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(text);
			}
		} catch {
			// Ignore clipboard permission errors
		}
		setCopiedEntryId(markerId);
		if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
		copyTimerRef.current = setTimeout(() => {
			setCopiedEntryId((prev) => (prev === markerId ? null : prev));
		}, 1500);
	}

	function copyLogEntry(entry: RollLogEntry) {
		const text = `[${entry.characterName}] ${entry.summaryText}`;
		void copyTextSafe(text, entry.id);
	}

	function copyAllLogEntries() {
		const text = rollLog
			.map((entry) => `[${formatLogTime(entry.timestamp)} | ${entry.characterName}]\n${entry.summaryText}`)
			.join('\n\n');
		void copyTextSafe(text, '__all__');
	}

	const clearRollLog = useCallback(() => {
		setRollLog([]);
		activeLogEntryIdRef.current = null;
		saveRollLog([]);
	}, []);

	const nonEmptyPools = useMemo<NamedPool[]>(() => {
		void poolVersion;
		void localPoolTick;
		return effectivePools.filter((entry) => itemsForPool(entry.pool).length > 0);
	}, [effectivePools, poolVersion, localPoolTick]);

	const otherNonEmptyPools = useMemo<NamedPool[]>(
		() => nonEmptyPools.filter((entry) => entry.id !== currentPoolId),
		[nonEmptyPools, currentPoolId],
	);

	const effectiveRollTarget = useMemo<'solo' | 'all' | string>(() => {
		if (otherNonEmptyPools.length === 0) return 'solo';
		if (rollTargetMode === 'solo') return 'solo';
		if (rollTargetMode === 'all') {
			return otherNonEmptyPools.length === 1 ? otherNonEmptyPools[0].id : 'all';
		}
		if (otherNonEmptyPools.some((entry) => entry.id === rollTargetMode)) {
			return rollTargetMode;
		}
		return otherNonEmptyPools.length === 1 ? otherNonEmptyPools[0].id : 'all';
	}, [otherNonEmptyPools, rollTargetMode]);

	const orderedParticipatingPools = useCallback((): NamedPool[] => {
		const activeHasDice = Boolean(activePoolEntry && itemsForPool(activePoolEntry.pool).length > 0);
		if (effectiveRollTarget === 'solo') {
			return activeHasDice && activePoolEntry ? [activePoolEntry] : [];
		}
		if (effectiveRollTarget === 'all') {
			return activeHasDice && activePoolEntry ? [activePoolEntry, ...otherNonEmptyPools] : [...otherNonEmptyPools];
		}
		const opp = otherNonEmptyPools.find((entry) => entry.id === effectiveRollTarget);
		if (activeHasDice && activePoolEntry && opp) return [activePoolEntry, opp];
		if (opp) return [opp];
		return activeHasDice && activePoolEntry ? [activePoolEntry] : [];
	}, [activePoolEntry, effectiveRollTarget, otherNonEmptyPools]);

	const participatingPoolsPreview = useMemo<NamedPool[]>(
		() => orderedParticipatingPools(),
		[orderedParticipatingPools],
	);

	const hasAnyDiceToRoll = participatingPoolsPreview.length > 0;

	const rollButtonLabel = useMemo(() => {
		if (participatingPoolsPreview.length >= 2) return 'ROLL CONTEST';
		if (effectiveRollTarget === 'solo') {
			if (activePoolEntry?.id === 'opposition') return 'ROLL OPPOSITION';
			if (isMultiPoolMode && activePoolEntry) return `ROLL ${resolveEntryName(activePoolEntry).toUpperCase()}`;
			return 'ROLL POOL';
		}
		if (participatingPoolsPreview.length === 1 && participatingPoolsPreview[0].id === 'opposition') {
			return 'ROLL OPPOSITION';
		}
		return 'ROLL POOL';
	}, [participatingPoolsPreview, effectiveRollTarget, activePoolEntry, isMultiPoolMode, resolveEntryName]);

	const roll = useCallback(
		(opts?: { forceDialog?: boolean }) => {
			const participating = orderedParticipatingPools();
			if (participating.length === 0) return;

			for (const entry of participating) {
				let ppToSettle = 0;
				for (const item of itemsForPool(entry.pool)) {
					if (!item.ppCommitted && item.ppDelta) {
						ppToSettle += Number(item.ppDelta) || 0;
					}
					item.ppCommitted = true;
				}
				if (ppToSettle !== 0 && doesPoolTrackPP(entry)) {
					adjustPoolPP(entry.id, ppToSettle);
				}
			}

			const contest = participating.length >= 2;
			setIsContestRoll(contest);
			const nextEvals: Record<string, PoolEvaluation> = {};
			const nextOrder: string[] = [];

			for (let i = 0; i < participating.length; i++) {
				const entry = participating[i];
				const items = itemsForPool(entry.pool);
				const raw = buildRawResults(items, getUuid);
				const poolIdx = effectivePools.findIndex((p) => p.id === entry.id);
				const side: 'player' | 'opposition' = !isMultiPoolMode
					? entry.id === 'opposition'
						? 'opposition'
						: 'player'
					: i === 0
						? 'player'
						: 'opposition';
				nextEvals[entry.id] = evaluatePoolResults(
					entry.id,
					poolDisplayLabel(entry),
					side,
					raw,
					items,
					wordsForPool(entry.pool, entry.id),
					getPoolCombineSeparate(entry.id, Math.max(0, poolIdx)),
					getPoolPpKeepBonus(entry.id),
					getPoolKeepOffset(entry.id),
				);
				nextOrder.push(entry.id);
			}

			setEvaluationsByPool(nextEvals);
			setRolledPoolOrder(nextOrder);
			setIsRolled(true);
			const nextOrdered = nextOrder.map((id) => nextEvals[id]).filter((ev): ev is PoolEvaluation => Boolean(ev));
			const combinedLog = computeCombinedLog(nextOrdered, contest);
			setDicePoolOutput(combinedLog);
			recordRollLogEntry(nextOrdered, contest, combinedLog);

			if (opts?.forceDialog || isMobileViewport()) {
				pendingPostRollActionRef.current = 'outcome';
			} else {
				pendingPostRollActionRef.current = 'scroll';
			}
		},
		[
			orderedParticipatingPools,
			doesPoolTrackPP,
			adjustPoolPP,
			setIsContestRoll,
			effectivePools,
			isMultiPoolMode,
			poolDisplayLabel,
			wordsForPool,
			getPoolCombineSeparate,
			getPoolPpKeepBonus,
			getPoolKeepOffset,
			setEvaluationsByPool,
			setRolledPoolOrder,
			setIsRolled,
			computeCombinedLog,
			recordRollLogEntry,
		],
	);

	useEffect(() => {
		if (!isRolled || orderedEvaluations.length === 0) {
			setRollerView('pool');
			return;
		}
		const action = pendingPostRollActionRef.current;
		if (!action) return;
		pendingPostRollActionRef.current = null;
		if (action === 'outcome') {
			openOutcomeDialog();
			rollerBodyRef.current?.scrollTo?.({ top: 0, behavior: 'auto' });
		} else if (action === 'scroll') {
			inlineOutcomeRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
		}
	}, [isRolled, orderedEvaluations, openOutcomeDialog]);

	function resolveEvalTarget(targetId: string): { poolId: string; ev: PoolEvaluation | null } {
		const curEvals = evaluationsByPoolRef.current;
		if (curEvals[targetId]) {
			return { poolId: targetId, ev: curEvals[targetId] };
		}
		const ordered = rolledPoolOrderRef.current
			.map((id) => curEvals[id])
			.filter((ev): ev is PoolEvaluation => Boolean(ev));
		if (targetId === 'opposition' && ordered[1]) {
			const ev = ordered[1];
			return { poolId: ev.poolId || 'opposition', ev };
		}
		const first = ordered[0] || null;
		return { poolId: first?.poolId || targetId, ev: first };
	}

	function handleCycleRole(targetId: string, dieId: string) {
		const { ev: targetEval } = resolveEvalTarget(targetId);
		if (!targetEval) return;
		const die = targetEval.results.find((d) => d.id === dieId);
		if (!die || die.isHitch) return;

		if (!targetEval.combineSeparate && die.hitches === 0) {
			const group = targetEval.separateGroups.find((g) => g.dice.some((d) => d.id === die.id));
			if (group) {
				if (die.manualRole === 'total') {
					die.manualRole = 'none';
				} else {
					for (const d of group.dice) {
						d.manualRole = d.id === die.id ? 'total' : 'none';
					}
				}
				reEvaluateRoll(true);
				return;
			}
		}

		if (die.manualRole === 'none') die.manualRole = 'total';
		else if (die.manualRole === 'total') die.manualRole = 'effect';
		else die.manualRole = 'none';
		reEvaluateRoll(true);
	}

	function handleApplyPreset(targetId: string, preset: 'total' | 'effect') {
		const { poolId, ev: targetEval } = resolveEvalTarget(targetId);
		if (!targetEval || targetEval.isBotch) return;
		const entry = effectivePools.find((p) => p.id === poolId);
		if (!entry) return;

		if (preset === 'total') {
			const poolIdx = effectivePools.findIndex((p) => p.id === poolId);
			const posIdx = rolledPoolOrderRef.current.indexOf(poolId);
			const side: 'player' | 'opposition' = !isMultiPoolMode
				? poolId === 'opposition'
					? 'opposition'
					: 'player'
				: posIdx <= 0
					? 'player'
					: 'opposition';
			const nextEval = evaluatePoolResults(
				entry.id,
				poolDisplayLabel(entry),
				side,
				targetEval.results,
				itemsForPool(entry.pool),
				wordsForPool(entry.pool, poolId),
				getPoolCombineSeparate(poolId, Math.max(0, poolIdx)),
				getPoolPpKeepBonus(poolId),
				getPoolKeepOffset(poolId),
				false,
			);
			const nextMap = { ...evaluationsByPoolRef.current, [poolId]: nextEval };
			setEvaluationsByPool(nextMap);
			const nextOrdered = rolledPoolOrderRef.current
				.map((id) => nextMap[id])
				.filter((ev): ev is PoolEvaluation => Boolean(ev));
			const combinedLog = computeCombinedLog(nextOrdered, isContestRollRef.current);
			setDicePoolOutput(combinedLog);
			syncActiveRollLogEntry(nextOrdered, isContestRollRef.current, combinedLog);
			return;
		}

		const ppKeep = getPoolPpKeepBonus(poolId);
		const offset = getPoolKeepOffset(poolId);
		if (!targetEval.combineSeparate && targetEval.separateGroups.length > 0) {
			const stats = computePoolKeepStats(
				itemsForPool(entry.pool),
				wordsForPool(entry.pool, poolId),
				false,
				ppKeep,
				offset,
			);
			const actionKeep = Math.max(1, 2 + stats.actionKeepsExtra + stats.scaleWords + ppKeep + offset);
			const actionEligible = targetEval.actionResults
				.filter((r) => !r.isHitch)
				.sort((a, b) => (a.size !== b.size ? b.size - a.size : a.value - b.value));
			const effectSlice = actionEligible.slice(0, 1);
			const totalSlice = actionEligible
				.slice(1)
				.sort((a, b) => b.value - a.value)
				.slice(0, actionKeep);

			for (const r of targetEval.actionResults) {
				if (effectSlice.some((e) => e.id === r.id)) r.manualRole = 'effect';
				else if (totalSlice.some((t) => t.id === r.id)) r.manualRole = 'total';
				else r.manualRole = 'none';
			}
			for (const g of targetEval.separateGroups) {
				if (!g.dice.some((d) => d.manualRole === 'total') && g.dice.length > 0) {
					const topSep = g.dice.toSorted((a, b) => b.value - a.value)[0];
					topSep.manualRole = 'total';
				}
			}
		} else {
			const eligible = targetEval.results
				.filter((r) => !r.isHitch)
				.sort((a, b) => (a.size !== b.size ? b.size - a.size : a.value - b.value));
			const effectSlice = eligible.slice(0, 1);
			const totalSlice = eligible
				.slice(1)
				.sort((a, b) => b.value - a.value)
				.slice(0, targetEval.keep);
			for (const r of targetEval.results) {
				if (effectSlice.some((e) => e.id === r.id)) r.manualRole = 'effect';
				else if (totalSlice.some((t) => t.id === r.id)) r.manualRole = 'total';
				else r.manualRole = 'none';
			}
		}
		reEvaluateRoll(true);
	}

	const findPrimaryPPSpender = useCallback((): NamedPool | null => {
		if (activePoolTracksPP && getPoolPP(activePoolEntry) >= 1) {
			return activePoolEntry;
		}
		for (const id of rolledPoolOrderRef.current) {
			const p = effectivePools.find((entry) => entry.id === id);
			if (p && doesPoolTrackPP(p) && getPoolPP(p) >= 1) return p;
		}
		return ppBearingPools.find((p) => getPoolPP(p) >= 1) || ppBearingPools[0] || null;
	}, [activePoolTracksPP, getPoolPP, activePoolEntry, effectivePools, doesPoolTrackPP, ppBearingPools]);

	function handleActivateHitch(targetId: string, dieId: string) {
		const { poolId, ev: targetEval } = resolveEvalTarget(targetId);
		if (!targetEval) return;
		const die = targetEval.results.find((d) => d.id === dieId);
		if (!die || !die.isHitch || die.hitchActivated) return;
		const entry = effectivePools.find((p) => p.id === poolId);

		if (entry && doesPoolTrackPP(entry)) {
			die.hitchActivated = true;
			adjustPoolPP(entry.id, 1);
			addWordToPool(entry.pool, entry.id, 'Complication d6', 'hinder');
		} else {
			const spender = findPrimaryPPSpender();
			if (!spender || getPoolPP(spender) < 1) return;
			die.hitchActivated = true;
			adjustPoolPP(spender.id, -1);
			addWordToPool(spender.pool, spender.id, 'Opp Hitch Asset d6', 'asset');
		}
		setEvaluationsByPool({ ...evaluationsByPoolRef.current });
	}

	const hitchSpenderPlotPoints = useMemo<number>(() => {
		const spender = findPrimaryPPSpender();
		return spender ? getPoolPP(spender) : 0;
	}, [findPrimaryPPSpender, getPoolPP]);

	useEffect(() => {
		if (rollerView !== 'outcome') return;
		const onKeyDown = (e: globalThis.KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			if (document.querySelector('dialog[open], .command-palette, [role="dialog"]')) return;
			e.preventDefault();
			e.stopPropagation();
			e.stopImmediatePropagation();
			setRollerView('pool');
		};
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [rollerView]);

	useEffect(() => {
		if (!open) setRollerView('pool');
	}, [open]);

	useEffect(() => {
		if (typeof document !== 'undefined') {
			const handleDocumentPointerDown = (e: Event) => {
				if (!isPresearchOpen) return;
				const target = e.target as Node | null;
				if (!target) return;
				if (traitInputBarRef.current?.contains(target) || presearchPopoverRef.current?.contains(target)) return;
				closePresearch();
			};
			document.addEventListener('pointerdown', handleDocumentPointerDown);
			return () => document.removeEventListener('pointerdown', handleDocumentPointerDown);
		}
		return undefined;
	}, [isPresearchOpen, closePresearch]);

	useEffect(() => {
		if (typeof window === 'undefined') return;
		const handleWindowReposition = () => {
			if (isPresearchOpen) positionPopoverFallback();
		};
		window.addEventListener('resize', handleWindowReposition);
		window.addEventListener('scroll', handleWindowReposition, true);
		return () => {
			window.removeEventListener('resize', handleWindowReposition);
			window.removeEventListener('scroll', handleWindowReposition, true);
		};
	}, [isPresearchOpen, positionPopoverFallback]);

	useEffect(() => {
		return () => {
			if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
		};
	}, []);

	useImperativeHandle(
		forwardedRef,
		() => ({
			roll,
			clearPool,
			openOutcomeDialog,
			isRolled,
			lastRollResults,
			bestTotalInfo,
			bestEffectInfo,
			isContestRoll,
			contestSummary,
			orderedEvaluations,
			rollLog,
			clearRollLog,
		}),
		[
			roll,
			clearPool,
			openOutcomeDialog,
			isRolled,
			lastRollResults,
			bestTotalInfo,
			bestEffectInfo,
			isContestRoll,
			contestSummary,
			orderedEvaluations,
			rollLog,
			clearRollLog,
		],
	);

	return (
		<aside
			className={cn(
				'dice-roller-sidebar dice-roller-sheet font-ui',
				open && 'open',
				isActiveChallengerTone && 'is-opposition',
				rollerView === 'outcome' && 'is-outcome-view',
			)}
		>
			<div className="roller-results-announcement sr-only" aria-live="polite" role="status">
				{isRolled && isContestRoll && contestSummary
					? `Contest rolled. ${contestSummary.playerLabel} Total ${contestSummary.playerTotal}, Effect ${contestSummary.playerEffect}. ${contestSummary.oppLabel} Total ${contestSummary.oppTotal}, Effect ${contestSummary.oppEffect}.`
					: isRolled && !isBotch && lastRollResults.length > 0
						? `Rolled pool. Total: ${manualTotal}. Effect die: ${manualEffectDie}. Hitches: ${totalHitches}.`
						: isRolled && isBotch
							? 'Botch! All dice rolled hitches.'
							: null}
			</div>
			<output className="sr-only" aria-live="polite" aria-atomic="true">
				{dicePoolOutput}
			</output>

			<div ref={rollerBodyRef} className="roller-body">
				<div className={cn('roller-pane roller-pool-pane', rollerView === 'outcome' && 'hidden')}>
					<div className="roller-top-bar">
						<div className="pool-tabs-row">
							<div
								ref={poolTablistRef}
								className="pool-tabs rounded-lg border border-border bg-muted p-0.5"
								role="tablist"
								aria-label="Dice pools"
								onKeyDown={onPoolTabKeydown}
							>
								{effectivePools.map((entry, pIdx) => {
									const isOpp = entry.id === 'opposition' || (!entry.ownerId && pIdx > 0);
									const selected = currentPoolId === entry.id;
									return (
										<button
											key={entry.id}
											id={tabDomId(entry)}
											type="button"
											role="tab"
											className={cn(
												'pool-tab-btn rounded-md transition-colors',
												FOCUS_RING,
												isOpp ? 'pool-tab-opp' : 'pool-tab-player',
											)}
											aria-selected={selected}
											tabIndex={selected ? 0 : -1}
											onClick={() => selectPoolById(entry.id)}
										>
											<span className="pool-tab-label">{resolveEntryName(entry)}</span>
											<span className="pool-tab-count tabular-nums">{itemsForPool(entry.pool).length}</span>
										</button>
									);
								})}
							</div>

							{isMultiPoolMode && effectivePools.length > 1 && (
								<button
									type="button"
									className={cn('btn-remove-pool rounded-md shadow-2xs transition-colors', FOCUS_RING)}
									aria-label={`Remove ${resolveEntryName(activePoolEntry)} pool`}
									title={`Remove ${resolveEntryName(activePoolEntry)} pool`}
									onClick={() => removePoolById(activePoolEntry.id)}
								>
									− Pool
								</button>
							)}

							{isMultiPoolMode && (
								<button
									type="button"
									className={cn('btn-add-pool rounded-md shadow-2xs transition-colors', FOCUS_RING)}
									aria-expanded={isAddPoolOpen}
									aria-label="Add dice pool"
									onClick={toggleAddPool}
								>
									+ Pool
								</button>
							)}
						</div>

						{isAddPoolOpen && isMultiPoolMode && (
							<div className="add-pool-bar rounded-lg border border-border bg-muted/40 p-2 shadow-2xs">
								{unpooledCuriosities.length > 0 && (
									<div className="add-pool-curiosity-chips">
										{unpooledCuriosities.map((cur) => (
											<button
												key={`add-cur-pool-${cur.id}`}
												type="button"
												className={cn('add-pool-curiosity-chip rounded-full transition-colors', FOCUS_RING)}
												onClick={() => quickAddCuriosityPool(cur)}
											>
												<Lightbulb className="size-[1em]" aria-hidden="true" />
												<span>+ {cur.name || 'Unnamed'}</span>
											</button>
										))}
									</div>
								)}
								<div className="add-pool-custom-row">
									<Label htmlFor={newPoolInputId} className="sr-only">
										Pool owner name
									</Label>
									<Input
										id={newPoolInputId}
										ref={newPoolInputRef}
										value={newPoolName}
										onChange={(e) => setNewPoolName(e.target.value)}
										type="text"
										className="add-pool-input h-8 bg-card"
										placeholder="Owner name"
										onKeyDown={onNewPoolKeydown}
									/>
									<button
										type="button"
										className={cn(
											'add-pool-pp-chip rounded-md transition-colors',
											FOCUS_RING,
											newPoolWithPP && 'active',
										)}
										aria-pressed={newPoolWithPP}
										onClick={() => setNewPoolWithPP((prev) => !prev)}
									>
										<Sparkles className="size-[1em]" aria-hidden="true" />
										<span>+ PP</span>
									</button>
									<button
										type="button"
										className={cn('trait-submit-btn rounded-md transition-colors', FOCUS_RING)}
										disabled={!newPoolName.trim()}
										onClick={submitNewPool}
									>
										Add
									</button>
								</div>
							</div>
						)}

						{(ppBearingPools.length > 0 || (isMultiPoolMode && !activePoolTracksPP)) && (
							<div className="roller-owners-pp-bar">
								{ppBearingPools.map((ppEntry) => {
									const ppVal = getPoolPP(ppEntry);
									const pending = pendingPPForPool(ppEntry);
									const entryName = resolveEntryName(ppEntry);
									return (
										<div
											key={`pp-${ppEntry.id}`}
											className={cn(
												'pp-tracker rounded-full border border-border bg-card shadow-2xs transition-colors',
												ppEntry.id === currentPoolId && 'is-active-owner',
											)}
											role="group"
											aria-label={
												isMultiPoolMode || ppBearingPools.length > 1 ? `${entryName} Plot Points` : 'Plot Points'
											}
										>
											<span className="pp-tracker-label">{isMultiPoolMode ? `${entryName} PP` : 'PP'}</span>
											<button
												type="button"
												className={cn('pp-adj-btn rounded-full transition-colors', FOCUS_RING)}
												disabled={ppVal <= 0}
												aria-label={
													isMultiPoolMode && ppBearingPools.length > 1
														? `Spend Plot Point for ${entryName}`
														: 'Spend Plot Point'
												}
												onClick={() => adjustPoolPP(ppEntry.id, -1)}
											>
												−
											</button>
											<span
												id={ppEntry.id === currentPoolId ? 'ppCountDisplay' : undefined}
												className="pp-count-val tabular-nums"
											>
												{ppVal}
												{pending > 0 && <small className="pp-pending-tag">+{pending}</small>}
											</span>
											<button
												type="button"
												className={cn('pp-adj-btn rounded-full transition-colors', FOCUS_RING)}
												aria-label={
													isMultiPoolMode && ppBearingPools.length > 1
														? `Gain Plot Point for ${entryName}`
														: 'Gain Plot Point'
												}
												onClick={() => adjustPoolPP(ppEntry.id, 1)}
											>
												+
											</button>
										</div>
									);
								})}

								{isMultiPoolMode && !activePoolTracksPP && (
									<button
										type="button"
										className={cn('roller-enable-pp-chip rounded-full transition-colors', FOCUS_RING)}
										aria-label={`Enable Plot Points for ${resolveEntryName(activePoolEntry)}`}
										onClick={() => onTogglePoolPP?.(activePoolEntry.id)}
									>
										<Sparkles className="size-[1em]" aria-hidden="true" />
										<span>+ {resolveEntryName(activePoolEntry)} PP</span>
									</button>
								)}
							</div>
						)}
					</div>

					<section
						className={cn(
							'roller-section word-bank-section',
							activeWordBank.length === 0 && !isTraitInputOpen && 'is-empty',
						)}
						aria-label="Word Bank"
					>
						<div className="roller-section-header">
							<span className="roller-label">WORD BANK</span>
							<div className="wb-header-actions">
								<button
									type="button"
									className={cn('wb-action-btn wb-scale-btn rounded-md transition-colors', FOCUS_RING)}
									onClick={addScalePill}
								>
									+ Scale
								</button>
								<button
									type="button"
									className={cn('wb-action-btn wb-trait-btn rounded-md transition-colors', FOCUS_RING)}
									aria-expanded={isTraitInputOpen}
									aria-controls="traitInputContainer"
									onClick={toggleTraitInput}
								>
									+ Trait
								</button>
							</div>
						</div>

						{isTraitInputOpen && (
							<div id="traitInputContainer" ref={traitInputBarRef} className="trait-input-bar">
								<input
									ref={traitInputRef}
									value={traitQuery}
									type="search"
									role="combobox"
									autoComplete="off"
									className={cn('trait-shorthand-input rounded-md transition-colors', FOCUS_RING)}
									aria-label="Add trait or die shorthand"
									aria-expanded={isPresearchOpen}
									aria-controls="traitPresearchDropdown"
									placeholder="Trait or Strength d6"
									onFocus={onTraitInputFocus}
									onClick={() => openPresearchWithList(filteredSuggestions.length)}
									onChange={(e) => handleTraitQueryChange(e.target.value)}
									onKeyDown={onTraitInputKeydown}
								/>
								{parsedShorthand.dice && (
									<span className="shorthand-preview" aria-hidden="true">
										{parsedShorthand.dice.count > 1 && (
											<span className="shorthand-qty">{parsedShorthand.dice.count}×</span>
										)}
										<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(parsedShorthand.dice.size) }} />
									</span>
								)}
								<button
									type="button"
									className={cn('trait-submit-btn rounded-md transition-colors', FOCUS_RING)}
									onClick={submitTraitInput}
								>
									Add
								</button>
							</div>
						)}

						<div
							id="traitPresearchDropdown"
							ref={presearchPopoverRef}
							popover="manual"
							className={cn(
								'trait-presearch-popover rounded-lg border border-border bg-popover text-popover-foreground shadow-xl',
								isPresearchOpen && 'is-fallback-open',
							)}
							aria-label="Curiosity trait suggestions"
						>
							{filteredSuggestions.length > 0 && (
								<ul className="presearch-list">
									{filteredSuggestions.map((sug, sIdx) => (
										<li key={sug.key} className={cn('presearch-row', sIdx === highlightedIdx && 'is-highlighted')}>
											<button
												type="button"
												className={cn('presearch-item-btn rounded-md transition-colors', FOCUS_RING)}
												onClick={() => selectSuggestion(sug)}
											>
												<span className="presearch-main">
													<span className="presearch-name">{sug.name}</span>
													{(sug.noun || sug.description) && (
														<span className="presearch-meta">
															{sug.noun}
															{sug.noun && sug.description ? ' • ' : ''}
															{sug.description}
														</span>
													)}
												</span>
												<span className="presearch-dice">
													{sug.dice.length > 1 && <span className="presearch-qty">{sug.dice.length}×</span>}
													<span
														className="presearch-die-glyph"
														aria-hidden="true"
														dangerouslySetInnerHTML={{ __html: getDieDisplayValue(sug.dice[0]) }}
													/>
													<span className="presearch-notation">{sug.notation}</span>
												</span>
											</button>
											{sug.canHinder && (
												<button
													type="button"
													className={cn('presearch-hinder-btn rounded-md transition-colors', FOCUS_RING)}
													aria-label={`${sug.altRoll?.label || 'Alt'} ${sug.name} as d${sug.altRoll?.die || 4} for ${sug.altRoll ? (sug.altRoll.ppDelta > 0 ? `+${sug.altRoll.ppDelta}` : sug.altRoll.ppDelta) : '+1'} PP`}
													onClick={(e) => {
														e.stopPropagation();
														hinderSuggestion(sug);
													}}
												>
													{sug.altRoll
														? `d${sug.altRoll.die} ${sug.altRoll.ppDelta > 0 ? `+${sug.altRoll.ppDelta}` : sug.altRoll.ppDelta} PP`
														: 'd4 +1 PP'}
												</button>
											)}
										</li>
									))}
								</ul>
							)}
						</div>

						{activeWordBank.length > 0 && (
							<div className="word-bank-list">
								{activeWordBank.map((word) => (
									<span key={word.id} className={cn('trait-chip rounded-full shadow-2xs', `kind-${word.kind}`)}>
										<span className="trait-chip-label">{word.label}</span>
										<button
											type="button"
											className={cn('trait-chip-remove rounded-full transition-colors', FOCUS_RING)}
											aria-label={`Remove ${word.label}`}
											onClick={() => removeWordPill(word.id)}
										>
											×
										</button>
									</span>
								))}
							</div>
						)}
					</section>

					<section className="roller-section quick-add-section" aria-label="Quick Add Dice">
						<div className="roller-section-header">
							<span className="roller-label">QUICK ADD</span>
							<button
								type="button"
								className={cn(
									'sep-mode-toggle rounded-md transition-colors',
									FOCUS_RING,
									isSeparateAddMode && 'is-active',
								)}
								aria-pressed={isSeparateAddMode}
								onClick={() => setIsSeparateAddMode((prev) => !prev)}
							>
								SEP Mode
							</button>
						</div>
						<div className="roller-adhoc-grid">
							{DIE_SIZES.map((size) => (
								<button
									key={`adhoc-d${size}`}
									type="button"
									className={cn(
										'die-btn roller-adhoc-btn rounded-lg shadow-2xs transition-all',
										FOCUS_RING,
										isSeparateAddMode && 'is-sep-mode',
									)}
									aria-label={`${isSeparateAddMode ? 'Add Separate d' : 'Add d'}${size}`}
									onClick={() => addQuickDie(size)}
								>
									<span aria-hidden="true" dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size) }} />
								</button>
							))}
						</div>
					</section>

					<section className="roller-section dice-pool-section" aria-label="Dice Pool">
						<div className="roller-section-header">
							<span className="roller-label">
								{isMultiPoolMode ? `${resolveEntryName(activePoolEntry)} POOL` : 'DICE POOL'}
								<span className="pool-count-badge tabular-nums">{stagedDice.length}</span>
							</span>
							<div className="roller-pool-header-actions">
								{(stagedDice.length > 0 || activeWordBank.length > 0) && (
									<button
										type="button"
										className={cn('roller-clear-link rounded transition-colors', FOCUS_RING)}
										onClick={clearActivePool}
									>
										Clear
									</button>
								)}
								{isMultiPoolMode && effectivePools.length > 1 && (
									<button
										type="button"
										className={cn('roller-remove-pool-link rounded transition-colors', FOCUS_RING)}
										aria-label={`Remove ${resolveEntryName(activePoolEntry)} pool`}
										onClick={() => removePoolById(activePoolEntry.id)}
									>
										Remove Pool
									</button>
								)}
							</div>
						</div>

						{stagedDice.length > 0 ? (
							<div className="roller-pool-grid">
								{stagedDice.map((item) => (
									<button
										key={item.id}
										type="button"
										className={cn(
											'pool-die roller-chip rounded-lg shadow-2xs transition-all',
											FOCUS_RING,
											selectedDieId === item.id && 'is-selected',
											isExempt(item) && 'chip-resource',
											item.isScale && 'chip-scale',
										)}
										aria-pressed={selectedDieId === item.id}
										aria-label={`d${item.size}${isExempt(item) ? ' separate die' : ' die'}`}
										data-die-size={item.size}
										data-die-source={item.source || 'ad-hoc'}
										data-die-exempt={isExempt(item) ? 'true' : 'false'}
										onClick={() => toggleSelectDie(item.id)}
									>
										<span aria-hidden="true" dangerouslySetInnerHTML={{ __html: getDieDisplayValue(item.size) }} />
										{isExempt(item) && (
											<span className="die-sep-badge" aria-hidden="true">
												SEP
											</span>
										)}
									</button>
								))}
							</div>
						) : (
							<div className="roller-empty-pool rounded-lg border border-dashed border-border">
								<p>Tap traits on any sheet or quick add above</p>
							</div>
						)}

						{selectedDie && (
							<div
								className="pool-action-bar rounded-lg border border-border bg-muted/50 p-1.5"
								role="group"
								aria-label="Selected die actions"
							>
								<button
									type="button"
									className={cn('action-btn pool-act-step-down rounded-md transition-colors', FOCUS_RING)}
									disabled={selectedDie.size <= 4}
									aria-label="Step down die"
									onClick={stepDownSelected}
								>
									▼ Step
								</button>
								<button
									type="button"
									className={cn('action-btn pool-act-step-up rounded-md transition-colors', FOCUS_RING)}
									disabled={selectedDie.size >= 12}
									aria-label="Step up die"
									onClick={stepUpSelected}
								>
									▲ Step
								</button>
								<button
									type="button"
									className={cn('action-btn pool-act-dup rounded-md transition-colors', FOCUS_RING)}
									aria-label="Duplicate die"
									onClick={duplicateSelected}
								>
									×2
								</button>
								<button
									type="button"
									className={cn('action-btn pool-act-remove rounded-md transition-colors', FOCUS_RING)}
									aria-label="Remove die"
									onClick={removeSelected}
								>
									✕ Remove
								</button>
							</div>
						)}
					</section>

					<section className="roller-controls" aria-label="Roll Controls">
						{(!isMultiPoolMode || activePoolTracksPP) && (
							<div className="pp-spend-bar">
								<button
									type="button"
									className={cn('action-btn pp-spend-btn rounded-md shadow-2xs transition-colors', FOCUS_RING)}
									disabled={effectivePlotPoints < 1}
									onClick={spendPPForKeep}
								>
									1 PP: +1 Keep
								</button>
								<button
									type="button"
									className={cn('action-btn pp-spend-btn rounded-md shadow-2xs transition-colors', FOCUS_RING)}
									disabled={effectivePlotPoints < 1}
									onClick={spendPPForD6}
								>
									1 PP: +d6
								</button>
							</div>
						)}

						{hasSeparateDice && (
							<div className="roller-toggle-row">
								<div className="roller-toggle-label">
									<Switch
										id="roller-combine-separate"
										checked={combineSeparate}
										onCheckedChange={(checked) => handleToggleCombineSeparate(Boolean(checked))}
									/>
									<Label htmlFor="roller-combine-separate" className="toggle-text cursor-pointer mb-0">
										Pool SEP Dice
									</Label>
								</div>
								<Badge variant="secondary" className="toggle-hint">
									{combineSeparate ? `+${separateKeepBonus} Keep` : 'Separate'}
								</Badge>
							</div>
						)}

						<div className="roller-modifiers-row">
							<div className="roller-option keep-stepper-group">
								<span className="option-label">Keep</span>
								<button
									type="button"
									className={cn('step-btn rounded-md transition-colors', FOCUS_RING)}
									disabled={activeKeep <= 1}
									aria-label="Decrease keep"
									onClick={() => adjustKeep(-1)}
								>
									−
								</button>
								<span id="keepValue" className="keep-val tabular-nums">
									{activeKeep}
								</span>
								<button
									type="button"
									className={cn('step-btn rounded-md transition-colors', FOCUS_RING)}
									disabled={activeKeep >= 12}
									aria-label="Increase keep"
									onClick={() => adjustKeep(1)}
								>
									+
								</button>
							</div>

							<div className="roller-option">
								<span className="option-label">Hitches</span>
								<span className="roller-hitch-readout tabular-nums">{hitchLabel}</span>
							</div>
						</div>
					</section>

					{isRolled && (
						<button type="button" className="mobile-outcome-trigger" onClick={openOutcomeDialog}>
							<span>
								{isContestRoll && contestSummary
									? `Contest: ${contestSummary.playerTotal} vs ${contestSummary.oppTotal}`
									: isBotch
										? 'Last Roll: Botch'
										: `Last Roll: ${manualTotal} • ${manualEffectDie}`}
							</span>
							<span className="mobile-outcome-open-label">View Outcome</span>
						</button>
					)}

					{isRolled && orderedEvaluations.length > 0 && (
						<div ref={inlineOutcomeRef} className="roller-results roller-inline-outcome">
							<RollerOutcome
								isContest={isContestRoll}
								playerEval={playerEvaluation}
								oppositionEval={oppEvaluation}
								evaluations={orderedEvaluations}
								activeSide={currentSide}
								activePoolId={currentPoolId}
								plotPoints={hitchSpenderPlotPoints}
								poolPlotPoints={poolPlotPointsMap}
								isModal={false}
								dicePoolOutput={dicePoolOutput}
								onCycleRole={handleCycleRole}
								onApplyPreset={handleApplyPreset}
								onActivateHitch={handleActivateHitch}
								onReroll={() => roll()}
							/>
						</div>
					)}

					{rollLog.length > 0 && (
						<details className="roller-section roller-log-section">
							<summary className="roller-log-summary">
								<BookOpen className="size-[1em]" aria-hidden="true" />
								<span>Roll Log ({rollLog.length})</span>
							</summary>
							<div className="roller-log-toolbar">
								<button
									type="button"
									className="roller-log-btn"
									aria-label="Copy all roll log entries"
									onClick={copyAllLogEntries}
								>
									<Copy className="size-[1em]" aria-hidden="true" />
									<span>{copiedEntryId === '__all__' ? 'Copied' : 'Copy All'}</span>
								</button>
								<button type="button" className="roller-log-btn" aria-label="Clear roll log" onClick={clearRollLog}>
									<Trash2 className="size-[1em]" aria-hidden="true" />
									<span>Clear Log</span>
								</button>
							</div>
							<ul className="roller-log-list">
								{rollLog.map((entry) => {
									const singleSide = entry.player || entry.opposition;
									const multiHitches = entry.pools ? entry.pools.reduce((s, p) => s + p.hitches, 0) : 0;
									return (
										<li key={entry.id} className="roller-log-entry">
											<div className="roller-log-meta">
												<span>
													{entry.characterName} · {formatLogTime(entry.timestamp)}
												</span>
												<button
													type="button"
													className="roller-log-btn"
													aria-label={`Copy roll log entry for ${entry.characterName}`}
													onClick={() => copyLogEntry(entry)}
												>
													<Copy className="size-[1em]" aria-hidden="true" />
													<span>{copiedEntryId === entry.id ? 'Copied' : 'Copy'}</span>
												</button>
											</div>
											{entry.contest && entry.pools && entry.pools.length >= 2 ? (
												<div className="roller-log-outcome">
													<span>
														{entry.pools
															.map((p) => `${p.label} ${p.isBotch ? 'Botch' : p.total} (${p.effectDie})`)
															.join(' vs ')}
													</span>
													{multiHitches > 0 && <span className="roller-log-hitch-badge">{multiHitches} Hitch</span>}
												</div>
											) : entry.contest && entry.player && entry.opposition ? (
												<div className="roller-log-outcome">
													<span>
														Player {entry.player.isBotch ? 'Botch' : entry.player.total} ({entry.player.effectDie}) vs
														Opp {entry.opposition.isBotch ? 'Botch' : entry.opposition.total} (
														{entry.opposition.effectDie})
													</span>
													{entry.player.hitches + entry.opposition.hitches > 0 && (
														<span className="roller-log-hitch-badge">
															{entry.player.hitches + entry.opposition.hitches} Hitch
														</span>
													)}
												</div>
											) : singleSide ? (
												<div className="roller-log-outcome">
													<span>
														{singleSide.isBotch ? 'Botch' : `Total ${singleSide.total}`} · Effect {singleSide.effectDie}
													</span>
													{singleSide.hitches > 0 && (
														<span className="roller-log-hitch-badge">{singleSide.hitches} Hitch</span>
													)}
												</div>
											) : null}
											{entry.pools && entry.pools.length > 0 ? (
												<div className="roller-log-dice">
													{entry.pools
														.map((p) => p.diceSummary)
														.filter(Boolean)
														.join(' | ')}
												</div>
											) : entry.player?.diceSummary || entry.opposition?.diceSummary ? (
												<div className="roller-log-dice">
													{[entry.player?.diceSummary, entry.opposition?.diceSummary].filter(Boolean).join(' | ')}
												</div>
											) : null}
										</li>
									);
								})}
							</ul>
						</details>
					)}
				</div>

				{rollerView === 'outcome' && isRolled && orderedEvaluations.length > 0 && (
					<div className="roller-pane roller-outcome-pane">
						<RollerOutcome
							isContest={isContestRoll}
							playerEval={playerEvaluation}
							oppositionEval={oppEvaluation}
							evaluations={orderedEvaluations}
							activeSide={currentSide}
							activePoolId={currentPoolId}
							plotPoints={hitchSpenderPlotPoints}
							poolPlotPoints={poolPlotPointsMap}
							isModal={false}
							showBackButton
							initialTab={outcomeTab}
							dicePoolOutput={dicePoolOutput}
							onCycleRole={handleCycleRole}
							onApplyPreset={handleApplyPreset}
							onActivateHitch={handleActivateHitch}
							onReroll={() => roll({ forceDialog: true })}
							onBackToPool={() => setRollerView('pool')}
						/>
					</div>
				)}
			</div>

			<div className="roller-action-bar border-t border-border bg-card">
				{rollerView === 'outcome' && isRolled && orderedEvaluations.length > 0 ? (
					<div className="roller-outcome-actions">
						<button
							type="button"
							className={cn('action-btn outcome-reroll-btn rounded-md shadow-2xs transition-colors', FOCUS_RING)}
							onClick={() => roll({ forceDialog: true })}
						>
							<Undo2 className="size-[1em]" aria-hidden="true" /> Reroll
						</button>
						<button
							type="button"
							className={cn('action-btn outcome-done-btn rounded-md shadow-xs transition-colors', FOCUS_RING)}
							onClick={() => setRollerView('pool')}
						>
							<ArrowLeft className="size-[1em]" aria-hidden="true" /> Back to Pool
						</button>
					</div>
				) : (
					<>
						{otherNonEmptyPools.length > 0 && (
							<div className="roller-target-bar" role="radiogroup" aria-label="Roll target">
								<button
									type="button"
									role="radio"
									aria-checked={effectiveRollTarget === 'solo'}
									className={cn(
										'roller-target-chip rounded-full transition-colors',
										FOCUS_RING,
										effectiveRollTarget === 'solo' && 'is-selected',
									)}
									onClick={() => setRollTargetMode('solo')}
								>
									Solo
								</button>
								{otherNonEmptyPools.map((opp) => {
									const isChosen = effectiveRollTarget === opp.id;
									return (
										<button
											key={`target-${opp.id}`}
											type="button"
											role="radio"
											aria-checked={isChosen}
											className={cn(
												'roller-target-chip rounded-full transition-colors',
												FOCUS_RING,
												isChosen && 'is-selected',
											)}
											onClick={() => setRollTargetMode(opp.id)}
										>
											vs {resolveEntryName(opp)}
										</button>
									);
								})}
								{otherNonEmptyPools.length >= 2 && (
									<button
										type="button"
										role="radio"
										aria-checked={effectiveRollTarget === 'all'}
										className={cn(
											'roller-target-chip rounded-full transition-colors',
											FOCUS_RING,
											effectiveRollTarget === 'all' && 'is-selected',
										)}
										onClick={() => setRollTargetMode('all')}
									>
										vs All
									</button>
								)}
							</div>
						)}
						<button
							type="button"
							className={cn('roller-roll-btn rounded-lg shadow-sm transition-all', FOCUS_RING)}
							disabled={!hasAnyDiceToRoll}
							onClick={() => roll()}
						>
							<Dices className="size-[1em]" aria-hidden="true" /> {rollButtonLabel}
						</button>
					</>
				)}
			</div>
		</aside>
	);
});

export interface MobileRollerPillBarProps {
	showPlotPoints: boolean;
	plotPoints: number;
	plotPointsLabel: string;
	isMobileViewport: boolean;
	isStudioPanelOpen: boolean;
	studioPanelTab: 'properties' | 'roller' | 'json';
	totalStagedDiceCount: number;
	nonEmptyNamedPools: NamedPool[];
	outcomeSummary?: RollerOutcomeSnapshot | null;
	onAdjustPlotPoints?: (delta: number) => void;
	onOpenOutcomeDialog?: () => void;
	onToggleDrawer?: () => void;
	onClearPool?: () => void;
	onRollPool?: () => void;
	onTouchStart?: TouchEventHandler<HTMLDivElement>;
	onTouchEnd?: TouchEventHandler<HTMLDivElement>;
}

export function MobileRollerPillBar({
	showPlotPoints,
	plotPoints,
	plotPointsLabel,
	isMobileViewport: mobileViewport,
	isStudioPanelOpen,
	studioPanelTab,
	totalStagedDiceCount,
	nonEmptyNamedPools,
	outcomeSummary,
	onAdjustPlotPoints,
	onOpenOutcomeDialog,
	onToggleDrawer,
	onClearPool,
	onRollPool,
	onTouchStart,
	onTouchEnd,
}: MobileRollerPillBarProps) {
	return (
		<div
			className={cn(
				'mobile-roller-pill-bar font-ui',
				totalStagedDiceCount > 0 && 'has-dice',
				isStudioPanelOpen && studioPanelTab === 'roller' && 'is-open',
			)}
			onTouchStart={onTouchStart}
			onTouchEnd={onTouchEnd}
		>
			{mobileViewport && showPlotPoints && (
				<div
					className="character-pp-badge footer-pp-badge"
					onClick={(e) => e.stopPropagation()}
					onTouchStart={(e) => e.stopPropagation()}
					onTouchEnd={(e) => e.stopPropagation()}
				>
					<span className="pp-badge-label">{plotPointsLabel}</span>
					<button
						type="button"
						className="btn-pp-step"
						disabled={plotPoints <= 0}
						title="Spend Plot Point"
						aria-label="Spend Plot Point"
						onClick={(e) => {
							e.stopPropagation();
							onAdjustPlotPoints?.(-1);
						}}
					>
						-
					</button>
					<span className="pp-count">{plotPoints}</span>
					<button
						type="button"
						className="btn-pp-step"
						title="Gain Plot Point"
						aria-label="Gain Plot Point"
						onClick={(e) => {
							e.stopPropagation();
							onAdjustPlotPoints?.(1);
						}}
					>
						+
					</button>
				</div>
			)}

			<div className="mobile-roller-pill-staged-group">
				<div
					className="mobile-roller-pill-left"
					onClick={() => (outcomeSummary?.isRolled ? onOpenOutcomeDialog?.() : onToggleDrawer?.())}
				>
					{outcomeSummary?.isRolled && outcomeSummary.isContestRoll && outcomeSummary.contestSummary ? (
						<>
							<span className="pill-result-total">
								{outcomeSummary.contestSummary.playerLabel || 'Player'}{' '}
								<strong>{outcomeSummary.contestSummary.playerTotal}</strong>
							</span>
							<span className="pill-bullet">vs</span>
							<span className="pill-result-effect">
								{outcomeSummary.contestSummary.oppLabel || 'Opp'}{' '}
								<strong>{outcomeSummary.contestSummary.oppTotal}</strong>
							</span>
						</>
					) : outcomeSummary?.isRolled && outcomeSummary.bestTotalInfo ? (
						<>
							<span className="pill-result-total">
								Total: <strong>{outcomeSummary.bestTotalInfo.total}</strong>
							</span>
							<span className="pill-bullet">•</span>
							<span className="pill-result-effect">
								Effect: <strong>{outcomeSummary.bestTotalInfo.effect}</strong>
							</span>
						</>
					) : totalStagedDiceCount > 0 ? (
						nonEmptyNamedPools.map((npEntry, npIdx) => (
							<span key={`pill-np-${npEntry.id}`} className="contents">
								{npIdx > 0 && <span className="pill-vs-tag">vs</span>}
								{npEntry.pool.items.map((item, dIdx) => (
									<span
										key={`pd-${npEntry.id}-${dIdx}`}
										className={cn(
											'pill-die',
											(npEntry.id === 'opposition' || (!npEntry.ownerId && npIdx > 0)) && 'pill-die-opp',
										)}
									>
										<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(item.size) }} />
										{Boolean(item.ppDelta) && <span className="pill-pp-tag">+PP</span>}
									</span>
								))}
							</span>
						))
					) : (
						<span className="pill-empty-label">
							<Dices className="size-[1em]" aria-hidden="true" /> Tap traits
						</span>
					)}
				</div>
				{totalStagedDiceCount > 0 && (
					<button
						type="button"
						className="btn-pill-clear"
						title="Clear pool"
						aria-label="Clear pool"
						onClick={(e) => {
							e.stopPropagation();
							onClearPool?.();
						}}
					>
						<X className="size-[1em]" aria-hidden="true" />
					</button>
				)}
			</div>

			<div className="mobile-roller-pill-right">
				<button
					type="button"
					className={cn('btn-pill-expand rounded-full transition-colors', FOCUS_RING)}
					title="Open dice roller"
					onClick={(e) => {
						e.stopPropagation();
						onToggleDrawer?.();
					}}
				>
					<Dices className="size-[1em]" aria-hidden="true" />
					{totalStagedDiceCount > 0 ? 'Pool' : 'Roller'}
				</button>
				{totalStagedDiceCount > 0 && (
					<button
						type="button"
						className={cn('btn-pill-roll rounded-full shadow-xs transition-colors', FOCUS_RING)}
						title="Roll dice"
						onClick={(e) => {
							e.stopPropagation();
							onRollPool?.();
						}}
					>
						<Dices className="size-[1em]" aria-hidden="true" /> Roll
					</button>
				)}
			</div>
		</div>
	);
}

export default DiceRoller;

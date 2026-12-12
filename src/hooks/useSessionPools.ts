import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dicePool as dicePoolModel, type DiceItem, type DicePool, type NamedPool } from '@engine/dice-pool.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { hasPlotPoints, resolveCurrencyLabel, resolvePlotPoints, type Character } from '@engine/model.ts';
import type { PersistOptions } from './usePersistence.ts';
import type { ToastOptions } from './useToast.tsx';

export interface SessionPoolsDeps {
	mode: string;
	submode: string | null;
	character: Character | null;
	characters: Character[];
	setCharacters: (updater: Character[] | ((prev: Character[]) => Character[])) => void;
	previewCharacter: Character | null;
	openCharacters: Character[];
	getLatestOpenCharacters?: () => Character[];
	getLatestCharacter?: () => Character | null;
	setIsStudioPanelOpen: (open: boolean) => void;
	setStudioPanelTab: (tab: 'properties' | 'roller' | 'json') => void;
	isNarrowViewport: () => boolean;
	updateCharacter: (characterData: Character) => void;
	persist: (options?: PersistOptions) => void;
	showToast: (msg: string, options?: ToastOptions) => void;
}

export function useSessionPools(deps: SessionPoolsDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	const fallbackDicePoolRef = useRef<DicePool>(new dicePoolModel.DicePool());
	const oppositionPoolRef = useRef<DicePool>(new dicePoolModel.DicePool());
	const [activeRollerSide, setActiveRollerSide] = useState<'player' | 'opposition'>('player');
	const [namedPools, setNamedPoolsState] = useState<NamedPool[]>([]);
	const [activePoolId, setActivePoolIdState] = useState<string>('');
	const [poolVersion, setPoolVersion] = useState(0);

	const namedPoolsRef = useRef<NamedPool[]>([]);
	const activePoolIdRef = useRef<string>('');
	const explicitlyAddedPoolIdsRef = useRef<Set<string>>(new Set());
	const manuallyRemovedPoolKeysRef = useRef<Set<string>>(new Set());
	const userSelectedOppositionRef = useRef(false);

	const setNamedPoolsSync = useCallback((next: NamedPool[]) => {
		namedPoolsRef.current = next;
		setNamedPoolsState(next);
	}, []);

	const setActivePoolIdSync = useCallback((nextId: string) => {
		activePoolIdRef.current = nextId;
		setActivePoolIdState(nextId);
	}, []);

	const bumpPoolVersion = useCallback(() => {
		setPoolVersion((v) => v + 1);
	}, []);

	const resolveOwnerCuriosity = useCallback(
		(ownerId: string | null | undefined, extraChars?: Character[]): Character | null => {
			if (!ownerId) return null;
			const targetId = String(ownerId);
			const d = depsRef.current;
			const latestChar = d.getLatestCharacter?.() ?? d.character;
			if (latestChar) {
				if (String(latestChar.id) === targetId) return latestChar;
				if (latestChar.curiosities?.[targetId]) return latestChar.curiosities[targetId];
			}
			const { previewCharacter, characters } = d;
			if (previewCharacter) {
				if (String(previewCharacter.id) === targetId) return previewCharacter;
				if (previewCharacter.curiosities?.[targetId]) return previewCharacter.curiosities[targetId];
			}
			for (const c of extraChars || []) {
				if (!c) continue;
				if (String(c.id) === targetId) return c;
				if (c.curiosities && typeof c.curiosities === 'object' && c.curiosities[targetId]) {
					return c.curiosities[targetId];
				}
			}
			for (const c of d.getLatestOpenCharacters?.() ?? d.openCharacters) {
				if (!c) continue;
				if (String(c.id) === targetId) return c;
				if (c.curiosities && typeof c.curiosities === 'object' && c.curiosities[targetId]) {
					return c.curiosities[targetId];
				}
			}
			for (const c of characters) {
				if (!c) continue;
				if (String(c.id) === targetId) return c;
				if (c.curiosities && typeof c.curiosities === 'object' && c.curiosities[targetId]) {
					return c.curiosities[targetId];
				}
			}
			return null;
		},
		[],
	);

	const activeNamedPool = useMemo<NamedPool | null>(
		() => namedPools.find((p) => p.id === activePoolId) || namedPools[0] || null,
		[namedPools, activePoolId],
	);

	const dicePool = activeNamedPool?.pool || fallbackDicePoolRef.current;

	const totalStagedDiceCount = useMemo(
		() => namedPools.reduce((sum, entry) => sum + (entry.pool?.items?.length || 0), 0),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[namedPools, poolVersion],
	);

	const nonEmptyNamedPools = useMemo(
		() => namedPools.filter((entry) => (entry.pool?.items?.length || 0) > 0),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[namedPools, poolVersion],
	);

	const activePlayPlotPoints = useMemo(() => {
		if (deps.submode === 'play' && activeNamedPool) {
			const owner = resolveOwnerCuriosity(activeNamedPool.ownerId);
			if (owner) return resolvePlotPoints(owner);
			if (typeof activeNamedPool.plotPoints === 'number') {
				return Math.max(0, Math.floor(activeNamedPool.plotPoints));
			}
			return 0;
		}
		return deps.character ? resolvePlotPoints(deps.character) : 0;
	}, [deps.submode, deps.character, activeNamedPool, resolveOwnerCuriosity]);

	const activePlayPlotPointsLabel = useMemo(() => {
		if (deps.submode === 'play' && activeNamedPool) {
			const owner = resolveOwnerCuriosity(activeNamedPool.ownerId);
			const base = resolveCurrencyLabel(owner);
			const isSingleMatchingOwner =
				owner &&
				deps.character &&
				String(owner.id) === String(deps.character.id) &&
				namedPools.filter((p) => p.id !== 'opposition').length <= 1;
			if (isSingleMatchingOwner) return base;
			const resolvedOwnerName = owner ? String(owner.name || 'Unnamed').trim() || 'Unnamed' : activeNamedPool.ownerName;
			return `${resolvedOwnerName} ${base}`;
		}
		return resolveCurrencyLabel(deps.character);
	}, [deps.submode, deps.character, activeNamedPool, namedPools, resolveOwnerCuriosity]);

	const showPlayPlotPoints = useMemo(() => {
		if (deps.mode !== 'character' || (deps.submode !== 'play' && deps.submode !== 'edit')) {
			return false;
		}
		if (deps.submode === 'play') {
			if (!activeNamedPool) return Boolean(deps.character && hasPlotPoints(deps.character));
			const owner = resolveOwnerCuriosity(activeNamedPool.ownerId);
			if (owner) return hasPlotPoints(owner);
			return typeof activeNamedPool.plotPoints === 'number' && Number.isFinite(activeNamedPool.plotPoints);
		}
		return Boolean(deps.character && hasPlotPoints(deps.character));
	}, [deps.mode, deps.submode, deps.character, activeNamedPool, resolveOwnerCuriosity]);

	const rollerCuriosities = useMemo(() => {
		const seen = new Set<string>();
		const list: Character[] = [];
		const add = (c: Character | null | undefined) => {
			if (!c || typeof c !== 'object' || c.isTemplate) return;
			const id = String(c.id || '');
			if (id && seen.has(id)) return;
			if (id) seen.add(id);
			list.push(c);
			if (c.curiosities && typeof c.curiosities === 'object') {
				for (const sub of Object.values(c.curiosities)) add(sub);
			}
		};
		for (const oc of deps.openCharacters) add(oc);
		for (const c of deps.characters) add(c);
		return list;
	}, [deps.openCharacters, deps.characters]);

	const syncSessionPools = useCallback(
		(preferCharacterId?: string | null, openCharactersOverride?: Character[]): void => {
			const d = depsRef.current;
			const rawTargets = openCharactersOverride ?? d.getLatestOpenCharacters?.() ?? d.openCharacters;
			const targets = [...rawTargets];
			if (preferCharacterId && !targets.some((c) => c && String(c.id) === String(preferCharacterId))) {
				const prefOwner = resolveOwnerCuriosity(preferCharacterId, targets);
				if (prefOwner) targets.push(prefOwner);
			}
			const targetIds = new Set(targets.map((c) => String(c?.id || '')).filter(Boolean));
			const prevPools = namedPoolsRef.current;
			const next: NamedPool[] = [];
			let changed = false;

			// Keep existing pools unless they are empty session pools for closed sheets
			for (const entry of prevPools) {
				if (entry.ownerId) {
					const owner = resolveOwnerCuriosity(entry.ownerId, targets);
					const nextOwnerName = owner ? String(owner.name || 'Unnamed').trim() || 'Unnamed' : entry.ownerName;
					const isEmpty = (entry.pool?.items?.length || 0) === 0 && (entry.pool?.wordBank?.length || 0) === 0;
					if (
						!owner ||
						(!targetIds.has(String(entry.ownerId)) && isEmpty && !explicitlyAddedPoolIdsRef.current.has(entry.id))
					) {
						changed = true;
						continue;
					}
					if (nextOwnerName !== entry.ownerName) {
						changed = true;
						next.push({ ...entry, ownerName: nextOwnerName });
						continue;
					}
				}
				next.push(entry);
			}

			// Ensure every open sheet in the session has a NamedPool (inserted before Opposition)
			for (const c of targets) {
				if (!c || !c.id) continue;
				const cid = String(c.id);
				if (manuallyRemovedPoolKeysRef.current.has('owner:' + cid)) continue;
				if (!next.some((p) => p.ownerId && String(p.ownerId) === cid)) {
					const created = dicePoolModel.createNamedPool(String(c.name || 'Unnamed').trim() || 'Unnamed', cid);
					const oppIdx = next.findIndex((p) => p.id === 'opposition');
					if (oppIdx !== -1) {
						next.splice(oppIdx, 0, created);
					} else {
						next.push(created);
					}
					changed = true;
				}
			}

			// Ensure default Opposition pool exists unless manually removed
			if (!manuallyRemovedPoolKeysRef.current.has('opposition') && !next.some((p) => p.id === 'opposition')) {
				next.push({
					id: 'opposition',
					ownerId: null,
					ownerName: 'Opposition',
					pool: oppositionPoolRef.current,
				});
				changed = true;
			}

			// Fallback if everything was removed
			if (next.length === 0) {
				next.push({
					id: 'opposition',
					ownerId: null,
					ownerName: 'Opposition',
					pool: oppositionPoolRef.current,
				});
				changed = true;
			}

			if (changed || next.length !== prevPools.length) {
				setNamedPoolsSync(next);
			}

			const prevOwnerCount = prevPools.filter((p) => Boolean(p.ownerId)).length;
			const nextOwnerCount = next.filter((p) => Boolean(p.ownerId)).length;
			if (nextOwnerCount === 0) {
				userSelectedOppositionRef.current = false;
			}

			if (preferCharacterId) {
				const preferred = next.find((p) => p.ownerId && String(p.ownerId) === String(preferCharacterId));
				if (preferred) {
					userSelectedOppositionRef.current = false;
					setActivePoolIdSync(preferred.id);
					setActiveRollerSide('player');
					return;
				}
			}

			const curChar = d.getLatestCharacter?.() ?? d.character;
			const curActiveId = activePoolIdRef.current;
			const shouldAutoLeaveOpposition =
				curActiveId === 'opposition' &&
				nextOwnerCount > 0 &&
				(!userSelectedOppositionRef.current || prevOwnerCount === 0);
			if (!curActiveId || !next.some((p) => p.id === curActiveId) || shouldAutoLeaveOpposition) {
				const forCurrent = curChar && next.find((p) => p.ownerId && String(p.ownerId) === String(curChar.id));
				const firstOwner = next.find((p) => Boolean(p.ownerId));
				const chosen = forCurrent || firstOwner || next[0];
				setActivePoolIdSync(chosen?.id || '');
				setActiveRollerSide(chosen?.id === 'opposition' ? 'opposition' : 'player');
				if (chosen?.id !== 'opposition') {
					userSelectedOppositionRef.current = false;
				}
			}
		},
		[resolveOwnerCuriosity, setActivePoolIdSync, setNamedPoolsSync],
	);

	useEffect(() => {
		syncSessionPools();
	}, [deps.openCharacters, deps.character, deps.character?.name, syncSessionPools]);

	const selectActivePoolId = useCallback(
		(poolId: string): void => {
			if (!poolId) return;
			userSelectedOppositionRef.current = poolId === 'opposition';
			setActivePoolIdSync(poolId);
			setActiveRollerSide(poolId === 'opposition' ? 'opposition' : 'player');
		},
		[setActivePoolIdSync],
	);

	const handleActivePoolSideChange = useCallback(
		(side: 'player' | 'opposition'): void => {
			setActiveRollerSide(side);
			const pools = namedPoolsRef.current;
			if (side === 'opposition') {
				const opp = pools.find((p) => p.id === 'opposition') || pools[1];
				if (opp) {
					userSelectedOppositionRef.current = opp.id === 'opposition';
					setActivePoolIdSync(opp.id);
				}
			} else if (activePoolIdRef.current === 'opposition') {
				const primary = pools.find((p) => p.id !== 'opposition') || pools[0];
				if (primary) {
					userSelectedOppositionRef.current = primary.id === 'opposition';
					setActivePoolIdSync(primary.id);
				}
			} else {
				userSelectedOppositionRef.current = false;
			}
		},
		[setActivePoolIdSync],
	);

	const cycleActiveNamedPool = useCallback((): void => {
		const pools = namedPoolsRef.current;
		if (pools.length <= 1) return;
		const idx = Math.max(
			0,
			pools.findIndex((p) => p.id === activePoolIdRef.current),
		);
		const next = pools[(idx + 1) % pools.length];
		if (next) selectActivePoolId(next.id);
	}, [selectActivePoolId]);

	const handleAddNamedPool = useCallback(
		(payload: { ownerId: string | null; ownerName: string; withPP?: boolean }): void => {
			const pools = [...namedPoolsRef.current];
			if (payload.ownerId) {
				const cid = String(payload.ownerId);
				manuallyRemovedPoolKeysRef.current.delete('owner:' + cid);
				const existing = pools.find((p) => p.ownerId && String(p.ownerId) === cid);
				if (existing) {
					selectActivePoolId(existing.id);
					return;
				}
				const owner = resolveOwnerCuriosity(cid);
				const created = dicePoolModel.createNamedPool(
					String(owner?.name || payload.ownerName || 'Unnamed').trim() || 'Unnamed',
					cid,
				);
				explicitlyAddedPoolIdsRef.current.add(created.id);
				const oppIdx = pools.findIndex((p) => p.id === 'opposition');
				if (oppIdx !== -1) {
					pools.splice(oppIdx, 0, created);
				} else {
					pools.push(created);
				}
				setNamedPoolsSync(pools);
				selectActivePoolId(created.id);
				return;
			}

			const cleanName = String(payload.ownerName || '').trim();
			if (!cleanName) return;
			if (cleanName.toLowerCase() === 'opposition' && !pools.some((p) => p.id === 'opposition')) {
				manuallyRemovedPoolKeysRef.current.delete('opposition');
				const oppEntry: NamedPool = {
					id: 'opposition',
					ownerId: null,
					ownerName: 'Opposition',
					pool: oppositionPoolRef.current,
					...(payload.withPP ? { plotPoints: 1 } : {}),
				};
				pools.push(oppEntry);
				setNamedPoolsSync(pools);
				selectActivePoolId(oppEntry.id);
				return;
			}
			const created = dicePoolModel.createNamedPool(cleanName, null, payload.withPP ? 1 : undefined);
			explicitlyAddedPoolIdsRef.current.add(created.id);
			pools.push(created);
			setNamedPoolsSync(pools);
			selectActivePoolId(created.id);
		},
		[resolveOwnerCuriosity, selectActivePoolId, setNamedPoolsSync],
	);

	const handleRemoveNamedPool = useCallback(
		(poolId: string): void => {
			const pools = namedPoolsRef.current;
			if (pools.length <= 1) return;
			const idx = pools.findIndex((p) => p.id === poolId);
			if (idx === -1) return;
			const removed = pools[idx];
			explicitlyAddedPoolIdsRef.current.delete(removed.id);
			if (removed.id === 'opposition') {
				manuallyRemovedPoolKeysRef.current.add('opposition');
			} else if (removed.ownerId) {
				manuallyRemovedPoolKeysRef.current.add('owner:' + String(removed.ownerId));
			}
			removed.pool?.clear?.();
			const nextPools = pools.filter((_, i) => i !== idx);
			setNamedPoolsSync(nextPools);
			bumpPoolVersion();
			if (activePoolIdRef.current === poolId) {
				const fallback = nextPools[Math.max(0, idx - 1)] || nextPools[0];
				if (fallback) selectActivePoolId(fallback.id);
			}
		},
		[bumpPoolVersion, selectActivePoolId, setNamedPoolsSync],
	);

	const updateOwnerPlotPoints = useCallback((owner: Character, nextValue: number | null): void => {
		const d = depsRef.current;
		const curChar = d.getLatestCharacter?.() ?? d.character;
		if (curChar && String(curChar.id) === String(owner.id)) {
			const cloned = structuredClone(curChar);
			characterCurioFunctions.setPlotPoints(cloned, nextValue);
			d.updateCharacter(cloned);
			return;
		}
		const topIdx = d.characters.findIndex((c) => c && String(c.id) === String(owner.id));
		if (topIdx !== -1) {
			const cloned = structuredClone(d.characters[topIdx]);
			characterCurioFunctions.setPlotPoints(cloned, nextValue);
			cloned.dateModified = new Date().toISOString();
			const ordered = characterCurioFunctions.orderCharacterKeys(cloned);
			const nextChars = d.characters.map((c, i) => (i === topIdx ? ordered : c));
			d.setCharacters(nextChars);
			d.persist({ charactersOverride: nextChars });
			return;
		}
		for (let i = 0; i < d.characters.length; i++) {
			const parent = d.characters[i];
			if (parent?.curiosities && parent.curiosities[owner.id]) {
				const clonedParent = structuredClone(parent);
				const targetSub = clonedParent.curiosities![owner.id];
				characterCurioFunctions.setPlotPoints(targetSub, nextValue);
				clonedParent.dateModified = new Date().toISOString();
				const nextChars = d.characters.map((c, idx) => (idx === i ? clonedParent : c));
				d.setCharacters(nextChars);
				d.persist({ charactersOverride: nextChars });
				return;
			}
		}
		d.persist();
	}, []);

	const handleTogglePoolPP = useCallback(
		(poolId: string): void => {
			const pools = namedPoolsRef.current;
			const idx = pools.findIndex((p) => p.id === poolId);
			if (idx === -1) return;
			const entry = pools[idx];
			const owner = resolveOwnerCuriosity(entry.ownerId);
			if (owner) {
				updateOwnerPlotPoints(owner, hasPlotPoints(owner) ? null : 1);
			} else {
				const nextEntry: NamedPool = {
					...entry,
					plotPoints: typeof entry.plotPoints === 'number' ? null : 1,
				};
				setNamedPoolsSync(pools.map((p, i) => (i === idx ? nextEntry : p)));
			}
		},
		[resolveOwnerCuriosity, setNamedPoolsSync, updateOwnerPlotPoints],
	);

	const addDieToRoller = useCallback(
		(dieData: Partial<DiceItem> | Partial<DiceItem>[]): void => {
			if (namedPoolsRef.current.length === 0) {
				syncSessionPools();
			}
			const pools = namedPoolsRef.current;
			const targetEntry = pools.find((p) => p.id === activePoolIdRef.current) || pools[0] || null;
			const targetPool = targetEntry ? targetEntry.pool : fallbackDicePoolRef.current;
			targetPool.add(dieData);
			bumpPoolVersion();
			const d = depsRef.current;
			if (d.submode === 'play' && !d.isNarrowViewport()) {
				d.setIsStudioPanelOpen(true);
				d.setStudioPanelTab('roller');
			}
			let label: string;
			if (Array.isArray(dieData)) {
				const poolName = dieData[0]?.source || 'Pool';
				label = `${dieData.length} dice (${poolName})`;
			} else {
				label = dieData.source ? dieData.source : `d${dieData.size}`;
			}
			const ownerTag = targetEntry ? `${targetEntry.ownerName} pool` : 'dice pool';
			d.showToast(`Added ${label} to ${ownerTag}`);
		},
		[bumpPoolVersion, syncSessionPools],
	);

	const removeDieFromRoller = useCallback(
		(index: number): void => {
			const pools = namedPoolsRef.current;
			const targetEntry = pools.find((p) => p.id === activePoolIdRef.current) || pools[0] || null;
			const target = targetEntry?.pool || fallbackDicePoolRef.current;
			target.removeAt(index);
			bumpPoolVersion();
		},
		[bumpPoolVersion],
	);

	const clearDicePool = useCallback((): void => {
		for (const entry of namedPoolsRef.current) {
			entry.pool.clear();
		}
		fallbackDicePoolRef.current.clear();
		bumpPoolVersion();
	}, [bumpPoolVersion]);

	const clearOppositionPool = useCallback((): void => {
		oppositionPoolRef.current.clear();
		bumpPoolVersion();
	}, [bumpPoolVersion]);

	const handleSettlePP = useCallback(
		(delta: number, poolId?: string): void => {
			if (delta === 0) return;
			const d = depsRef.current;
			const pools = namedPoolsRef.current;
			if (d.submode === 'play' || poolId) {
				const targetIdx = poolId
					? pools.findIndex((p) => p.id === poolId)
					: pools.findIndex((p) => p.id === activePoolIdRef.current);
				const target = (targetIdx !== -1 ? pools[targetIdx] : !poolId ? pools[0] : undefined) || null;
				if (target) {
					const owner = resolveOwnerCuriosity(target.ownerId);
					if (owner) {
						const currentPP = characterCurioFunctions.resolvePlotPoints(owner);
						updateOwnerPlotPoints(owner, Math.max(0, currentPP + delta));
						return;
					}
					if (typeof target.plotPoints === 'number') {
						const nextEntry: NamedPool = {
							...target,
							plotPoints: Math.max(0, target.plotPoints + delta),
						};
						setNamedPoolsSync(pools.map((p) => (p.id === target.id ? nextEntry : p)));
						return;
					}
				}
			}
			if (d.character) {
				const currentPP = characterCurioFunctions.resolvePlotPoints(d.character);
				const cloned = structuredClone(d.character);
				characterCurioFunctions.setPlotPoints(cloned, Math.max(0, currentPP + delta));
				d.updateCharacter(cloned);
			}
		},
		[resolveOwnerCuriosity, setNamedPoolsSync, updateOwnerPlotPoints],
	);

	return {
		fallbackDicePool: fallbackDicePoolRef.current,
		oppositionPool: oppositionPoolRef.current,
		activeRollerSide,
		namedPools,
		activePoolId,
		poolVersion,
		bumpPoolVersion,
		manuallyRemovedPoolKeys: manuallyRemovedPoolKeysRef.current,
		activeNamedPool,
		dicePool,
		totalStagedDiceCount,
		nonEmptyNamedPools,
		activePlayPlotPoints,
		activePlayPlotPointsLabel,
		showPlayPlotPoints,
		rollerCuriosities,
		syncSessionPools,
		selectActivePoolId,
		handleActivePoolSideChange,
		cycleActiveNamedPool,
		handleAddNamedPool,
		handleRemoveNamedPool,
		handleTogglePoolPP,
		addDieToRoller,
		removeDieFromRoller,
		clearDicePool,
		clearOppositionPool,
		handleSettlePP,
	};
}

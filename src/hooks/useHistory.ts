import { useCallback, useEffect, useRef, useState } from 'react';
import type { Character, Trait } from '@engine/model.ts';
import type { PersistOptions } from './usePersistence.ts';

export type EditingPath = Array<string | number>;

export interface HistoryDeps {
	mode: string;
	character: Character | null;
	characters: Character[];
	characterIndex: number;
	setCharacters?: (updater: Character[] | ((prev: Character[]) => Character[])) => void;
	restoreCharacter?: (restored: Character) => void;
	editing: EditingPath;
	setEditing: (next: EditingPath) => void;
	showToast: (msg: string) => void;
	saveLocalData: (options?: PersistOptions) => void;
}

export function useHistory(deps: HistoryDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	const [history, setHistoryState] = useState<string[]>([]);
	const [historyIndex, setHistoryIndexState] = useState(-1);
	const [hasUncommittedChanges, setHasUncommittedChangesState] = useState(false);
	const [navCommitTick, setNavCommitTick] = useState(0);

	const historyRef = useRef<string[]>([]);
	const historyIndexRef = useRef(-1);
	const hasUncommittedChangesRef = useRef(false);
	const isNavigatingHistoryRef = useRef(false);
	const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const setHistorySync = useCallback((next: string[]) => {
		historyRef.current = next;
		setHistoryState(next);
	}, []);

	const setHistoryIndexSync = useCallback((next: number) => {
		historyIndexRef.current = next;
		setHistoryIndexState(next);
	}, []);

	const setHasUncommittedSync = useCallback((next: boolean) => {
		hasUncommittedChangesRef.current = next;
		setHasUncommittedChangesState(next);
	}, []);

	const markDirty = useCallback(() => {
		setHasUncommittedSync(true);
	}, [setHasUncommittedSync]);

	const canUndo = (() => {
		if (deps.mode !== 'character') return false;
		if (historyIndex > 0) return true;
		return Boolean(deps.character && historyIndex >= 0 && hasUncommittedChanges);
	})();

	const canRedo = deps.mode === 'character' && historyIndex < history.length - 1;

	const cancelScheduledSnapshot = useCallback(() => {
		if (snapshotTimerRef.current !== null) {
			clearTimeout(snapshotTimerRef.current);
			snapshotTimerRef.current = null;
		}
	}, []);

	const commitHistorySnapshot = useCallback(
		(overrideChar?: Character | null) => {
			cancelScheduledSnapshot();
			const targetChar = overrideChar !== undefined ? overrideChar : depsRef.current.character;
			if (isNavigatingHistoryRef.current || !targetChar) return;
			setHasUncommittedSync(false);
			const snap = JSON.stringify(targetChar);
			const curHistory = historyRef.current;
			const curIdx = historyIndexRef.current;
			if (curIdx >= 0 && curHistory[curIdx] === snap) return;
			const base = curIdx < curHistory.length - 1 ? curHistory.slice(0, curIdx + 1) : [...curHistory];
			base.push(snap);
			if (base.length > 50) {
				base.shift();
				setHistorySync(base);
			} else {
				setHistorySync(base);
				setHistoryIndexSync(curIdx + 1);
			}
		},
		[cancelScheduledSnapshot, setHasUncommittedSync, setHistoryIndexSync, setHistorySync],
	);

	const scheduleHistorySnapshot = useCallback(
		(delayMs = 400) => {
			if (isNavigatingHistoryRef.current || !depsRef.current.character) return;
			cancelScheduledSnapshot();
			snapshotTimerRef.current = setTimeout(() => {
				snapshotTimerRef.current = null;
				commitHistorySnapshot();
			}, delayMs);
		},
		[cancelScheduledSnapshot, commitHistorySnapshot],
	);

	const initHistory = useCallback(
		(overrideChar?: Character | null) => {
			cancelScheduledSnapshot();
			setHasUncommittedSync(false);
			const targetChar = overrideChar !== undefined ? overrideChar : depsRef.current.character;
			if (targetChar) {
				setHistorySync([JSON.stringify(targetChar)]);
				setHistoryIndexSync(0);
			} else {
				setHistorySync([]);
				setHistoryIndexSync(-1);
			}
		},
		[cancelScheduledSnapshot, setHasUncommittedSync, setHistoryIndexSync, setHistorySync],
	);

	const validateEditing = useCallback((characterData: Character | null | undefined) => {
		const { editing: curEditing, setEditing } = depsRef.current;
		if (!curEditing || !curEditing.length || !characterData) return;
		const [type, rawSetIdx, ...rest] = curEditing;
		const s = Number(rawSetIdx);
		if (type === 'traitSet' && !characterData.traitSets?.[s]) {
			setEditing([]);
		} else if (type === 'trait' || type === 'subtrait') {
			const set = characterData.traitSets?.[s];
			if (!set || !Array.isArray(set.traits)) {
				setEditing([]);
				return;
			}
			const indices = type === 'subtrait' && rest.length === 1 ? [0, Number(rest[0])] : rest.map(Number);
			let list: Trait[] | undefined = set.traits;
			for (const idx of indices) {
				if (!Array.isArray(list) || !list[idx]) {
					setEditing([]);
					return;
				}
				list = list[idx].traits;
			}
		}
	}, []);

	const applyRestored = useCallback(
		(restored: Character) => {
			const d = depsRef.current;
			const curChars = d.characters || [];
			let nextChars: Character[] | undefined;
			const topIdx = curChars.findIndex((c) => c && c.id === restored.id);
			if (topIdx !== -1) {
				nextChars = curChars.map((c, idx) => (idx === topIdx ? restored : c));
			} else {
				const hostIdx = curChars.findIndex(
					(c) => c?.curiosities && typeof c.curiosities === 'object' && Boolean(c.curiosities[restored.id]),
				);
				if (hostIdx !== -1) {
					const now = new Date().toISOString();
					nextChars = curChars.map((c, idx) => {
						if (idx !== hostIdx) return c;
						const nextHost = structuredClone(c);
						if (nextHost.curiosities) {
							nextHost.curiosities[restored.id] = restored;
						}
						nextHost.dateModified = now;
						return nextHost;
					});
				}
			}
			depsRef.current = {
				...d,
				character: restored,
				...(nextChars ? { characters: nextChars } : {}),
			};
			if (d.restoreCharacter) {
				d.restoreCharacter(restored);
			} else if (d.setCharacters && d.characterIndex !== -1) {
				d.setCharacters((prev) => prev.map((c, idx) => (idx === d.characterIndex ? restored : c)));
			}
			validateEditing(restored);
			depsRef.current.saveLocalData(nextChars ? { charactersOverride: nextChars } : undefined);
		},
		[validateEditing],
	);

	const undo = useCallback(() => {
		commitHistorySnapshot();
		const { mode, character, showToast } = depsRef.current;
		const idx = historyIndexRef.current;
		const canDoUndo =
			mode === 'character' && (idx > 0 || Boolean(character && idx >= 0 && hasUncommittedChangesRef.current));
		if (!canDoUndo || idx <= 0) return;
		setHasUncommittedSync(false);
		isNavigatingHistoryRef.current = true;
		const nextIdx = idx - 1;
		setHistoryIndexSync(nextIdx);
		const restored = JSON.parse(historyRef.current[nextIdx]) as Character;
		applyRestored(restored);
		showToast('Undo');
		setNavCommitTick((t) => t + 1);
	}, [applyRestored, commitHistorySnapshot, setHasUncommittedSync, setHistoryIndexSync]);

	const redo = useCallback(() => {
		cancelScheduledSnapshot();
		const { mode, showToast } = depsRef.current;
		const idx = historyIndexRef.current;
		const list = historyRef.current;
		if (mode !== 'character' || idx >= list.length - 1) return;
		setHasUncommittedSync(false);
		isNavigatingHistoryRef.current = true;
		const nextIdx = idx + 1;
		setHistoryIndexSync(nextIdx);
		const restored = JSON.parse(list[nextIdx]) as Character;
		applyRestored(restored);
		showToast('Redo');
		setNavCommitTick((t) => t + 1);
	}, [applyRestored, cancelScheduledSnapshot, setHasUncommittedSync, setHistoryIndexSync]);

	useEffect(() => {
		if (isNavigatingHistoryRef.current) {
			isNavigatingHistoryRef.current = false;
		}
	}, [navCommitTick]);

	useEffect(() => {
		return () => {
			cancelScheduledSnapshot();
		};
	}, [cancelScheduledSnapshot]);

	return {
		history,
		historyIndex,
		isNavigatingHistoryRef,
		canUndo,
		canRedo,
		initHistory,
		commitHistorySnapshot,
		scheduleHistorySnapshot,
		cancelScheduledSnapshot,
		markDirty,
		validateEditing,
		undo,
		redo,
	};
}

import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react';
import {
	CURIOSITY_GRAPH_KEY,
	collectAllGraphNodes,
	createBlankEmbeddedCuriosity,
	findCuriosityEverywhere,
	type CuriosityGraphContext as EngineCuriosityGraphContext,
	type FoundCuriosity,
	type GraphLinkEdge,
	type SpawnCuriosityOptions,
} from '@engine/curiosity-graph.ts';
import type { Curiosity } from '@engine/model.ts';

export type { FoundCuriosity, GraphLinkEdge, SpawnCuriosityOptions };
export type CuriosityGraphContextValue = EngineCuriosityGraphContext;
export { CURIOSITY_GRAPH_KEY };

export const CuriosityGraphContext = createContext<CuriosityGraphContextValue | null>(null);

export interface CuriosityGraphProviderProps {
	value: CuriosityGraphContextValue;
	children: ReactNode;
}

export function CuriosityGraphProvider({ value, children }: CuriosityGraphProviderProps) {
	return <CuriosityGraphContext.Provider value={value}>{children}</CuriosityGraphContext.Provider>;
}

interface ActiveSpawnGuard {
	hostId: string;
	childId: string;
	childNode: Curiosity;
}

let activeFallbackSpawn: ActiveSpawnGuard | null = null;

export function mergeActiveFallbackSpawn<T extends Curiosity>(characterData: T): T {
	const activeSpawn = activeFallbackSpawn;
	if (
		activeSpawn &&
		characterData.id === activeSpawn.hostId &&
		(!characterData.curiosities ||
			Array.isArray(characterData.curiosities) ||
			!characterData.curiosities[activeSpawn.childId])
	) {
		const next = structuredClone(characterData);
		next.curiosities = {
			...(next.curiosities && !Array.isArray(next.curiosities) ? next.curiosities : {}),
			[activeSpawn.childId]: activeSpawn.childNode,
		};
		return next;
	}
	return characterData;
}

export function useCuriosityGraph(
	localCharacter?: Curiosity | null | (() => Curiosity | null | undefined),
	onLocalMutate?: (ch: Curiosity) => void,
): CuriosityGraphContextValue {
	const injected = useContext(CuriosityGraphContext);
	const localCharacterRef = useRef(localCharacter);
	localCharacterRef.current = localCharacter;
	const onLocalMutateRef = useRef(onLocalMutate);
	onLocalMutateRef.current = onLocalMutate;
	const activeSpawnRef = useRef<ActiveSpawnGuard | null>(null);

	const activeNode = typeof localCharacter === 'function' ? (localCharacter() ?? null) : (localCharacter ?? null);
	const activeNodeRef = useRef(activeNode);
	activeNodeRef.current = activeNode;

	const fallback = useMemo<CuriosityGraphContextValue>(() => {
		const linkableCuriosities = activeNode
			? collectAllGraphNodes(activeNode, null, [activeNode]).filter((c) => c && String(c.id) !== String(activeNode.id))
			: [];

		const resolveCuriosity = (refOrName: string | null | undefined): Curiosity | null => {
			const root = activeNodeRef.current;
			if (!root) return null;
			return findCuriosityEverywhere(refOrName, [root], null, true)?.node || null;
		};

		const applyActiveSpawnGuard = (raw: Curiosity): Curiosity => {
			const activeSpawn = activeSpawnRef.current;
			if (
				activeSpawn &&
				raw.id === activeSpawn.hostId &&
				(!raw.curiosities || Array.isArray(raw.curiosities) || !raw.curiosities[activeSpawn.childId])
			) {
				const next = structuredClone(raw);
				next.curiosities = {
					...(next.curiosities && !Array.isArray(next.curiosities) ? next.curiosities : {}),
					[activeSpawn.childId]: activeSpawn.childNode,
				};
				return next;
			}
			return raw;
		};

		const spawnCuriosity = (opts: SpawnCuriosityOptions): string | null => {
			const curLocal = localCharacterRef.current;
			const root = (typeof curLocal === 'function' ? curLocal() : activeNodeRef.current) ?? activeNodeRef.current;
			if (!root) return null;
			const created = createBlankEmbeddedCuriosity({
				name: opts.name,
				die: opts.die,
				dice: opts.dice,
			});
			const nextRoot = structuredClone(root);
			if (!nextRoot.curiosities || typeof nextRoot.curiosities !== 'object' || Array.isArray(nextRoot.curiosities)) {
				nextRoot.curiosities = {};
			}
			nextRoot.curiosities[created.id] = created;
			activeNodeRef.current = nextRoot;
			onLocalMutateRef.current?.(nextRoot);

			const guard: ActiveSpawnGuard = {
				hostId: root.id,
				childId: created.id,
				childNode: created,
			};
			activeSpawnRef.current = guard;
			activeFallbackSpawn = guard;
			try {
				opts.onCreated?.(created.id, created);
				const getter = localCharacterRef.current;
				if (typeof getter === 'function') {
					const after = getter();
					if (after && after.id === root.id && (!after.curiosities || !after.curiosities[created.id])) {
						const merged = applyActiveSpawnGuard(after);
						activeNodeRef.current = merged;
						onLocalMutateRef.current?.(merged);
					}
				}
			} finally {
				activeSpawnRef.current = null;
				if (activeFallbackSpawn === guard) {
					activeFallbackSpawn = null;
				}
			}
			return created.id;
		};

		return {
			activeNode,
			activeHostRoot: null,
			resolveCuriosity,
			linkableCuriosities,
			exploreCuriosity: () => false,
			spawnCuriosity,
			popOutCuriosity: () => false,
			pullInCuriosity: () => false,
		};
	}, [activeNode]);

	return injected ?? fallback;
}

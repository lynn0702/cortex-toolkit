import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { TraitSet } from '@engine/model.ts';

export interface CanvasInlineContextValue {
	activeTrait: [number, number] | null;
	activeTraitZone: 'name' | 'rating' | 'description';
	activeSet: number | null;
	activePartSet: number | null;
	activePartTrait: [number, number] | null;
	setActiveTrait: (
		target: [number, number] | null,
		opts?: { focusName?: boolean; zone?: 'name' | 'rating' | 'description' },
	) => void;
	setActiveSet: (setIdx: number | null) => void;
	setActivePartSet: (setIdx: number | null) => void;
	setActivePartTrait: (target: [number, number] | null, triggerEl?: HTMLElement | null) => void;
	requestCanvasFocus: (targetEl?: HTMLElement | null) => void;
}

export const CanvasInlineContext = createContext<CanvasInlineContextValue | null>(null);

export function useCanvasInline(): CanvasInlineContextValue {
	const ctx = useContext(CanvasInlineContext);

	const [fallbackActiveTrait, setFallbackActiveTrait] = useState<[number, number] | null>(null);
	const [fallbackActiveTraitZone, setFallbackActiveTraitZone] = useState<'name' | 'rating' | 'description'>('name');
	const [fallbackActiveSet, setFallbackActiveSet] = useState<number | null>(null);
	const [fallbackActivePartSet, setFallbackActivePartSet] = useState<number | null>(null);
	const [fallbackTraitPartMenu, setFallbackTraitPartMenu] = useState<[number, number] | null>(null);

	const setActiveTrait = useCallback(
		(target: [number, number] | null, opts?: { focusName?: boolean; zone?: 'name' | 'rating' | 'description' }) => {
			setFallbackActiveTrait(target);
			if (target) {
				setFallbackActiveTraitZone(opts?.zone ?? (opts?.focusName ? 'name' : 'rating'));
				setFallbackActiveSet(null);
				setFallbackTraitPartMenu((prev) => (prev && (prev[0] !== target[0] || prev[1] !== target[1]) ? null : prev));
			} else {
				setFallbackTraitPartMenu(null);
			}
		},
		[],
	);

	const setActiveSet = useCallback((setIdx: number | null) => {
		setFallbackActiveSet(setIdx);
		if (setIdx !== null) {
			setFallbackActiveTrait(null);
			setFallbackTraitPartMenu(null);
		}
	}, []);

	const setActivePartSet = useCallback((setIdx: number | null) => {
		setFallbackActivePartSet(setIdx);
		if (setIdx !== null) {
			setFallbackTraitPartMenu(null);
		}
	}, []);

	const setActivePartTrait = useCallback((target: [number, number] | null) => {
		setFallbackTraitPartMenu(target);
		if (target) {
			setFallbackActiveTrait((prev) => (prev && (prev[0] !== target[0] || prev[1] !== target[1]) ? null : prev));
		}
	}, []);

	const requestCanvasFocus = useCallback((_targetEl?: HTMLElement | null) => {}, []);

	const fallback = useMemo<CanvasInlineContextValue>(
		() => ({
			activeTrait: fallbackActiveTrait,
			activeTraitZone: fallbackActiveTraitZone,
			activeSet: fallbackActiveSet,
			activePartSet: fallbackActivePartSet,
			activePartTrait: fallbackTraitPartMenu,
			setActiveTrait,
			setActiveSet,
			setActivePartSet,
			setActivePartTrait,
			requestCanvasFocus,
		}),
		[
			fallbackActiveTrait,
			fallbackActiveTraitZone,
			fallbackActiveSet,
			fallbackActivePartSet,
			fallbackTraitPartMenu,
			setActiveTrait,
			setActiveSet,
			setActivePartSet,
			setActivePartTrait,
			requestCanvasFocus,
		],
	);

	return ctx ?? fallback;
}

export interface PillarOption {
	key: string;
	label: string;
}

export interface PillarContextValue {
	sheetUsesPillars: boolean;
	pillarOptions: ReadonlyArray<PillarOption>;
	setSetPillar: (ts: TraitSet | null | undefined, val: string) => void;
}

export const PillarContext = createContext<PillarContextValue | null>(null);

export function usePillarContext(): PillarContextValue | null {
	return useContext(PillarContext);
}

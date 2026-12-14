import {
	forwardRef,
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	type PointerEvent as ReactPointerEvent,
} from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import { resolveFrame } from '@engine/frame-geometry.ts';
import {
	getView,
	ensureView,
	getRating,
	resolveRating,
	ratingDice,
	resolveHitches,
	keepsExtraDice,
	isRingBadgeTrait,
	getRingBadgeDie,
	setRingBadgeDie,
	type Character,
	type FrameConfig,
	type RingConfig,
	type Trait,
} from '@engine/model.ts';
import type { EditingPath } from '@/hooks/useHistory.ts';
import type { StagedDiePayload } from '@/hooks/useTraitSet.tsx';
import { cn } from '@/lib/utils';

export interface PortraitRingProps {
	character?: Partial<Character> | Record<string, unknown>;
	editing: EditingPath | null | undefined;
	submode?: string | null;
	viewY?: number | null;
	ringTraitID: number;
	portraitlessArc?: boolean;
	onSelectElement?: (selector: EditingPath) => void;
	onUpdateCharacter?: (character: Character) => void;
	onAddDieToRoller?: (die: StagedDiePayload | StagedDiePayload[]) => void;
	onRemoveTrait?: (traitSetID: number, traitID: number) => void;
}

export interface PortraitRingHandle {
	setScaleDieValue: (val: number | string) => void;
	handleTraitClick: (ringTraitIDVal: number | string, t: number | string, trait: Trait) => void;
	handleScaleDieClick: () => void;
	scaleDieValue: number;
}

interface RingSlot {
	key: string;
	trait: Trait | null;
	traitIdx: number;
	dieIndex: number;
	dieSize: number;
	label: string;
	source: string;
	isSetLevel: boolean;
}

export const PortraitRing = forwardRef<PortraitRingHandle, PortraitRingProps>(function PortraitRing(
	{
		character,
		editing,
		submode,
		ringTraitID,
		portraitlessArc = false,
		onSelectElement,
		onUpdateCharacter,
		onAddDieToRoller,
	},
	forwardedRef,
) {
	const rootElRef = useRef<HTMLDivElement | null>(null);
	const [isRingDragging, setIsRingDragging] = useState(false);
	const isRingDraggingRef = useRef(false);
	const [dragArcAngle, setDragArcAngle] = useState<number | null>(null);
	const [dragScaleAngle, setDragScaleAngle] = useState<number | null>(null);

	const dragCleanupRef = useRef<(() => void) | null>(null);
	const dragResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			dragCleanupRef.current?.();
			if (dragResetTimerRef.current) clearTimeout(dragResetTimerRef.current);
		};
	}, []);

	const charTyped = character as Character | undefined;
	const ringSet = charTyped?.traitSets?.[ringTraitID] ?? null;

	const ringBadgeTrait = useMemo(() => {
		if (!ringSet || !Array.isArray(ringSet.traits)) return null;
		return ringSet.traits.find((t) => isRingBadgeTrait(t)) ?? null;
	}, [ringSet]);

	const traits = useMemo<Trait[]>(() => {
		const frameCfg = resolveFrame(ringSet);
		if (frameCfg && frameCfg.array === 'none') {
			return [];
		}
		const all = (ringSet?.traits || []) as Trait[];
		const nonBadge = all.filter((t) => !isRingBadgeTrait(t) && getView(t)?.part !== 'block');
		const ringOnly = nonBadge.filter((t) => Boolean(getView(t)?.ring));
		if (ringOnly.length > 0) return ringOnly;
		const hasExplicitRing = all.some((t) => Boolean(getView(t)?.ring));
		if (hasExplicitRing) return [];
		return nonBadge;
	}, [ringSet]);

	const isRingPool = useMemo(() => {
		const node = (ringSet && typeof ringSet === 'object' ? ringSet : undefined) as { pool?: unknown } | undefined;
		if (node && typeof node.pool === 'boolean') return node.pool;
		return Boolean(getView(ringSet)?.pool);
	}, [ringSet]);

	const ringSlots = useMemo<RingSlot[]>(() => {
		const allTraits = (ringSet?.traits || []) as Trait[];
		const slots: RingSlot[] = [];
		const isSingleMultiDieTraitSpread =
			traits.length === 1 &&
			(resolveRating(traits[0], [ringSet])?.type === 'Dice' ||
				ratingDice(resolveRating(traits[0], [ringSet])).length > 1);
		for (const trait of traits) {
			const traitIdx = allTraits.indexOf(trait);
			const dice = ratingDice(resolveRating(trait, [ringSet]));
			const label = isSingleMultiDieTraitSpread ? '' : trait.name || '';
			const source = (getView(trait)?.noun as string) || (getView(ringSet)?.ringNoun as string) || trait.name || '';
			if (dice.length === 0) {
				slots.push({
					key: `t-${traitIdx}-0`,
					trait,
					traitIdx,
					dieIndex: 0,
					dieSize: 0,
					label,
					source,
					isSetLevel: false,
				});
			} else {
				dice.forEach((dieSize, dieIndex) => {
					slots.push({
						key: `t-${traitIdx}-${dieIndex}`,
						trait,
						traitIdx,
						dieIndex,
						dieSize,
						label,
						source,
						isSetLevel: false,
					});
				});
			}
		}
		const activeFrame = resolveFrame(ringSet);
		if (activeFrame && activeFrame.array === 'none') {
			return slots;
		}
		if (slots.length === 0 && ringSet) {
			const setRating = getRating(ringSet);
			const hasRingConfig = Boolean(activeFrame?.ring || activeFrame?.traitsSpan);
			if (setRating && (setRating.type === 'Dice' || hasRingConfig)) {
				const dice = ratingDice(setRating);
				const sourceLabel = (getView(ringSet)?.ringNoun as string) || ringSet.noun || ringSet.name || '';
				dice.forEach((dieSize, dieIndex) => {
					slots.push({
						key: `s-${dieIndex}`,
						trait: null,
						traitIdx: -1,
						dieIndex,
						dieSize,
						label: '',
						source: sourceLabel || 'Pool',
						isSetLevel: true,
					});
				});
			}
		}
		return slots;
	}, [ringSet, traits]);

	const badgeLabel = useMemo(() => {
		const st = ringBadgeTrait;
		return (st && (st.name?.trim() || (getView(st)?.noun as string))) || 'Ring Die';
	}, [ringBadgeTrait]);

	const badgeKeepCount = useMemo(() => {
		const extra = ringBadgeTrait ? keepsExtraDice(ringBadgeTrait) : 1;
		return 2 + (extra > 0 ? extra : 1);
	}, [ringBadgeTrait]);

	const scaleDieValue = useMemo(() => getRingBadgeDie(ringSet), [ringSet]);

	const isTraitEditorOpen = Boolean(editing && editing[0] === 'trait' && editing[1] === ringTraitID);

	const isSelected = useCallback(
		(selector: EditingPath) => characterCurioFunctions.arraysMatch(editing, selector),
		[editing],
	);

	const isScaleSelected = isSelected(['scaleDie', ringTraitID]) || isSelected(['scaleDie']);

	const ringConfig = useMemo(() => {
		const frameCfg = resolveFrame(ringSet);
		const cfg = frameCfg?.ring;
		const baseArcAngle = cfg?.arcAngle ?? -90;
		const baseScaleAngle = cfg?.scaleAngle ?? 0;
		return {
			arcAngle: dragArcAngle !== null ? dragArcAngle : baseArcAngle,
			arcSpread: cfg?.arcSpread ?? 100,
			arcDistance: cfg?.arcDistance ?? 0,
			scaleAngle: dragScaleAngle !== null ? dragScaleAngle : baseScaleAngle,
			scaleDistance: cfg?.scaleDistance ?? 0,
			scaleDieX: cfg?.scaleDieX ?? 0,
			scaleDieY: cfg?.scaleDieY ?? 0,
		};
	}, [ringSet, dragArcAngle, dragScaleAngle]);

	const renderDieValue = useCallback(
		(value: number | string | null | undefined, isFilled = true) => {
			return characterCurioFunctions.renderDieconSVG(
				Number(value) || 0,
				isFilled,
				'',
				getView(character)?.diceConfig ?? null,
			);
		},
		[character],
	);

	function getTraitAngle(t: number): number {
		const idx = Number(t);
		const count = ringSlots.length;
		if (count <= 0) return 0;

		const frameCfg = resolveFrame(ringSet);
		if (frameCfg?.array === 'arc') {
			let s0: number;
			let s1: number;
			if (dragArcAngle !== null) {
				const centerClock = dragArcAngle + 180;
				const half = frameCfg.traitsSpan
					? (frameCfg.traitsSpan[1] - frameCfg.traitsSpan[0]) / 2
					: (((ringConfig.arcSpread ?? 25) / 100) * 360) / 2;
				s0 = centerClock - half;
				s1 = centerClock + half;
			} else if (frameCfg.traitsSpan) {
				s0 = frameCfg.traitsSpan[0];
				s1 = frameCfg.traitsSpan[1];
			} else {
				const arcSpread = ringConfig.arcSpread ?? 25;
				const totalSpan = (arcSpread / 100) * 360;
				const centerClock = (ringConfig.arcAngle ?? -90) + 180;
				s0 = centerClock - totalSpan / 2;
				s1 = centerClock + totalSpan / 2;
			}
			const baseAngle = s0 - 90;
			const delta = s1 - s0;
			const alpha = count === 1 ? 0.5 : idx / (count - 1);
			return baseAngle + alpha * delta;
		}

		const cfg = ringConfig;
		if (frameCfg?.array === 'ring') {
			const spreadPct = cfg.arcSpread ?? 100;
			if (spreadPct >= 99.9) {
				const baseAngle =
					dragArcAngle !== null ? dragArcAngle : (frameCfg.ring?.arcAngle ?? (frameCfg.span[0] ?? 0) - 90);
				return baseAngle + (idx / count) * 360;
			}
		}

		const centerAngle = 90 + (cfg.arcAngle ?? -90);
		const spreadFactor = (cfg.arcSpread ?? 100) / 100;
		const totalSpan = 85 * spreadFactor;
		const alpha = count === 1 ? 0.5 : idx / (count - 1);
		return centerAngle + (alpha - 0.5) * totalSpan;
	}

	const isPortraitlessBottomArch = useMemo(() => {
		const frameCfg = resolveFrame(ringSet);
		let arcAngle =
			frameCfg?.ring?.arcAngle ??
			(frameCfg?.traitsSpan
				? (frameCfg.traitsSpan[0] + frameCfg.traitsSpan[1]) / 2 - 180
				: (ringConfig.arcAngle ?? 180));
		while (arcAngle > 180) arcAngle -= 360;
		while (arcAngle < -180) arcAngle += 360;
		return Math.abs(arcAngle) < 90;
	}, [ringConfig.arcAngle, ringSet]);

	function getRibbonTraitStyle(t: number): CSSProperties {
		const count = ringSlots.length;
		const u = count <= 1 ? 0.5 : t / (count - 1);
		const halfSpanPct = Math.max(20, Math.min(43, 18 + ((ringConfig.arcSpread ?? 31) / 100) * 55));
		const leftPct = 50 + (u - 0.5) * 2 * halfSpanPct;
		const sag = 4 * (u - 0.5) * (u - 0.5);
		const topPct = isPortraitlessBottomArch ? 46 - sag * 30 : 6 + sag * 32;
		return {
			left: `${leftPct.toFixed(2)}%`,
			top: `${topPct.toFixed(2)}%`,
		};
	}

	function getTraitStyle(t: number): CSSProperties {
		if (portraitlessArc) return getRibbonTraitStyle(t);
		const cfg = ringConfig;
		const angleDeg = getTraitAngle(t);
		const rad = (angleDeg * Math.PI) / 180;
		const cos = Math.cos(rad);
		const sin = Math.sin(rad);
		const arcDistance = cfg.arcDistance ?? 0;

		const percentX = (50 * cos).toFixed(4);
		const percentY = (50 * sin).toFixed(4);

		if (arcDistance !== 0) {
			const mmX = (arcDistance * cos).toFixed(4);
			const mmY = (arcDistance * sin).toFixed(4);
			return {
				left: `calc(50% + ${percentX}% + ${mmX}mm)`,
				top: `calc(50% + ${percentY}% + ${mmY}mm)`,
			};
		}

		return {
			left: `calc(50% + ${percentX}%)`,
			top: `calc(50% + ${percentY}%)`,
		};
	}

	function getTraitNameStyle(t: number): CSSProperties {
		const angleDeg = getTraitAngle(t);
		const rad = (angleDeg * Math.PI) / 180;
		const cos = Math.cos(rad);
		const distMm = 6;
		const offX = cos * distMm;

		if (cos > 0.35) {
			return {
				position: 'absolute',
				left: `calc(50% + ${offX.toFixed(2)}mm)`,
				top: '50%',
				transform: 'translate(0, -50%)',
				textAlign: 'left',
			};
		}
		if (cos < -0.35) {
			return {
				position: 'absolute',
				left: `calc(50% + ${offX.toFixed(2)}mm)`,
				top: '50%',
				transform: 'translate(-100%, -50%)',
				textAlign: 'right',
			};
		}

		const sin = Math.sin(rad);
		const offY = sin * distMm;
		return {
			position: 'absolute',
			left: '50%',
			top: `calc(50% + ${offY.toFixed(2)}mm)`,
			transform: 'translate(-50%, 0)',
			textAlign: 'center',
		};
	}

	function getScaleDieStyle(): CSSProperties {
		const cfg = ringConfig;
		const R_percent = (29 / 84) * 100;
		const angleDeg = 90 + (cfg.scaleAngle ?? 0);
		const rad = (angleDeg * Math.PI) / 180;
		const cos = Math.cos(rad);
		const sin = Math.sin(rad);

		const percentX = (R_percent * cos).toFixed(4);
		const percentY = (R_percent * sin).toFixed(4);

		const extraMmX = ((cfg.scaleDistance ?? 0) * cos + (cfg.scaleDieX ?? 0)).toFixed(4);
		const extraMmY = ((cfg.scaleDistance ?? 0) * sin + (cfg.scaleDieY ?? 0)).toFixed(4);

		return {
			left: `calc(50% + ${percentX}% + ${extraMmX}mm)`,
			top: `calc(50% + ${percentY}% + ${extraMmY}mm)`,
		};
	}

	function isSlotSelected(slot: RingSlot): boolean {
		return slot.isSetLevel ? isSelected(['traitSet', ringTraitID]) : isSelected(['trait', ringTraitID, slot.traitIdx]);
	}

	function handleSlotClick(slot: RingSlot) {
		if (isRingDraggingRef.current) return;
		const setIdx = Number(ringTraitID);
		if (submode === 'play') {
			const ts = ringSet;
			if (isRingPool) {
				const diceToAdd: StagedDiePayload[] = [];
				const poolName = (getView(ts)?.ringNoun as string) || ts?.name || String(character?.name || '') || 'Pool';
				for (const s of ringSlots) {
					if (s.dieSize > 0) {
						const node = s.trait || ts;
						diceToAdd.push({
							size: s.dieSize,
							qty: 1,
							source: s.source || poolName,
							hitches: s.trait ? resolveHitches(s.trait, [ts]) : resolveHitches(ts, []),
							keepsExtra: node ? keepsExtraDice(node) : 0,
						});
					}
				}
				if (diceToAdd.length > 0) {
					onAddDieToRoller?.(diceToAdd);
				}
			} else if (slot.dieSize > 0) {
				const node = slot.trait || ts;
				onAddDieToRoller?.({
					size: slot.dieSize,
					qty: 1,
					source: slot.source,
					hitches: slot.trait ? resolveHitches(slot.trait, [ts]) : resolveHitches(ts, []),
					keepsExtra: node ? keepsExtraDice(node) : 0,
				});
			}
		} else if (slot.isSetLevel) {
			onSelectElement?.(['traitSet', setIdx]);
		} else {
			onSelectElement?.(['trait', setIdx, slot.traitIdx]);
		}
	}

	const handleTraitClick = useCallback(
		(ringTraitIDVal: number | string, t: number | string, trait: Trait) => {
			if (isRingDraggingRef.current) return;
			const traitIdx = Number(t);
			const setIdx = Number(ringTraitIDVal);
			const matching = ringSlots.find((s) => s.trait === trait || (!s.isSetLevel && s.traitIdx === traitIdx));
			if (matching) {
				handleSlotClick(matching);
				return;
			}
			if (submode === 'play') {
				const ts = charTyped?.traitSets?.[setIdx];
				const first = ratingDice(resolveRating(trait, [ts]))[0];
				if (first) {
					onAddDieToRoller?.({
						size: first,
						qty: 1,
						source: (getView(trait)?.noun as string) || (getView(ts)?.ringNoun as string) || trait.name,
						hitches: resolveHitches(trait, [ts]),
						keepsExtra: keepsExtraDice(trait),
					});
				}
			} else {
				onSelectElement?.(['trait', setIdx, traitIdx]);
			}
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[ringSlots, submode, charTyped, onAddDieToRoller, onSelectElement],
	);

	const handleScaleDieClick = useCallback(() => {
		if (isRingDraggingRef.current) return;
		if (submode === 'play') {
			if (scaleDieValue > 0) {
				const st = ringBadgeTrait;
				const extra = st ? keepsExtraDice(st) : 1;
				onAddDieToRoller?.({
					size: scaleDieValue,
					qty: 1,
					source: badgeLabel,
					hitches: st ? resolveHitches(st, [ringSet]) : resolveHitches(ringSet, []),
					keepsExtra: extra > 0 ? extra : 1,
				});
			}
		} else {
			if (ringBadgeTrait) {
				const traitIdx = (ringSet?.traits || []).indexOf(ringBadgeTrait);
				if (traitIdx !== -1) {
					onSelectElement?.(['trait', ringTraitID, traitIdx]);
					return;
				}
			}
			onSelectElement?.(['scaleDie', ringTraitID]);
		}
	}, [submode, scaleDieValue, ringBadgeTrait, badgeLabel, ringSet, ringTraitID, onAddDieToRoller, onSelectElement]);

	const setScaleDieValue = useCallback(
		(val: number | string) => {
			if (!charTyped) return;
			const nextChar = structuredClone(charTyped);
			const nextSet = nextChar.traitSets?.[ringTraitID];
			if (nextSet) {
				setRingBadgeDie(nextSet, Number(val) || 0);
			}
			onUpdateCharacter?.(nextChar);
		},
		[charTyped, ringTraitID, onUpdateCharacter],
	);

	useImperativeHandle(
		forwardedRef,
		() => ({
			setScaleDieValue,
			handleTraitClick,
			handleScaleDieClick,
			scaleDieValue,
		}),
		[setScaleDieValue, handleTraitClick, handleScaleDieClick, scaleDieValue],
	);

	function applyRingConfigPropToSet<K extends keyof RingConfig>(
		targetSet: NonNullable<typeof ringSet>,
		key: K,
		value: RingConfig[K],
	) {
		const view = ensureView(targetSet);
		view.frame ??= { shape: 'ring' };
		const frameObj: FrameConfig =
			typeof view.frame === 'object' && view.frame !== null
				? (view.frame as FrameConfig)
				: ({ shape: view.frame as FrameConfig['shape'] } as FrameConfig);
		view.frame = frameObj;
		const existingRing = frameObj.ring;
		frameObj.ring ??= {
			arcAngle: existingRing?.arcAngle ?? -90,
			arcSpread: existingRing?.arcSpread ?? 100,
			arcDistance: existingRing?.arcDistance ?? 0,
			scaleAngle: existingRing?.scaleAngle ?? 0,
			scaleDistance: existingRing?.scaleDistance ?? 0,
			scaleDieX: existingRing?.scaleDieX ?? 0,
			scaleDieY: existingRing?.scaleDieY ?? 0,
		};
		frameObj.ring[key] = value;
	}

	function startRingDrag(event: ReactPointerEvent<HTMLElement>, targetType: 'traits' | 'scale') {
		if (submode !== 'edit') return;
		if (event.button !== undefined && event.button !== 0) return;

		const host = rootElRef.current?.closest('.portrait') || rootElRef.current;
		if (!host || typeof host.querySelector !== 'function') return;
		const portraitEl = host.querySelector('.portrait-circle') || host.querySelector('.portrait-inner');
		if (!portraitEl) return;

		const pRect = portraitEl.getBoundingClientRect();
		const centerX = pRect.left + pRect.width / 2;
		const centerY = pRect.top + pRect.height / 2;

		const startX = event.clientX;
		const startY = event.clientY;

		const initialRad = Math.atan2(startY - centerY, startX - centerX);
		const initialDeg = (initialRad * 180) / Math.PI;

		const startFrameCfg = resolveFrame(ringSet);
		const startArcAngle =
			startFrameCfg?.array === 'arc' && startFrameCfg?.traitsSpan
				? (startFrameCfg.traitsSpan[0] + startFrameCfg.traitsSpan[1]) / 2 - 180
				: (ringConfig.arcAngle ?? -90);
		const startScaleAngle = ringConfig.scaleAngle ?? 0;
		const startArcSpread = ringConfig.arcSpread ?? 25;

		let hasMoved = false;
		let latestArcAngle: number | null = null;
		let latestScaleAngle: number | null = null;

		const cleanup = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onCancel);
			window.removeEventListener('keydown', onKeyDown);
			dragCleanupRef.current = null;
		};

		const onMove = (e: PointerEvent) => {
			const clientX = e.clientX;
			const clientY = e.clientY;

			const dist = Math.hypot(clientX - startX, clientY - startY);
			if (dist > 4) {
				hasMoved = true;
				isRingDraggingRef.current = true;
				setIsRingDragging(true);
			}

			if (!hasMoved) return;

			e.preventDefault();

			const currRad = Math.atan2(clientY - centerY, clientX - centerX);
			const currDeg = (currRad * 180) / Math.PI;

			let deltaDeg = currDeg - initialDeg;
			while (deltaDeg > 180) deltaDeg -= 360;
			while (deltaDeg < -180) deltaDeg += 360;

			if (targetType === 'traits') {
				let newAngle = Math.round(startArcAngle + deltaDeg);
				while (newAngle > 180) newAngle -= 360;
				while (newAngle < -180) newAngle += 360;
				latestArcAngle = newAngle;
				setDragArcAngle(newAngle);
			} else if (targetType === 'scale') {
				let newAngle = Math.round(startScaleAngle + deltaDeg);
				while (newAngle > 180) newAngle -= 360;
				while (newAngle < -180) newAngle += 360;
				latestScaleAngle = newAngle;
				setDragScaleAngle(newAngle);
			}
		};

		const onCancel = () => {
			cleanup();
			setDragArcAngle(null);
			setDragScaleAngle(null);
			isRingDraggingRef.current = false;
			setIsRingDragging(false);
		};

		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				onCancel();
			}
		};

		const onUp = () => {
			cleanup();

			if (hasMoved && charTyped) {
				const nextChar = structuredClone(charTyped);
				const nextSet = nextChar.traitSets?.[ringTraitID];
				if (nextSet) {
					if (targetType === 'traits' && latestArcAngle !== null) {
						applyRingConfigPropToSet(nextSet, 'arcAngle', latestArcAngle);
						const fCfg = resolveFrame(nextSet);
						if (fCfg?.array === 'arc') {
							const v = ensureView(nextSet);
							const frameObj: Partial<FrameConfig> =
								typeof v.frame === 'object' && v.frame !== null ? (v.frame as FrameConfig) : { shape: 'ring' };
							const half = fCfg.traitsSpan
								? (fCfg.traitsSpan[1] - fCfg.traitsSpan[0]) / 2
								: ((startArcSpread / 100) * 360) / 2;
							const centerClock = latestArcAngle + 180;
							frameObj.traitsSpan = [Math.round(centerClock - half), Math.round(centerClock + half)];
							if (Math.abs((fCfg.span?.[1] ?? 360) - (fCfg.span?.[0] ?? 0)) < 360) {
								frameObj.span = [...frameObj.traitsSpan];
							}
							v.frame = frameObj as FrameConfig;
						}
					} else if (targetType === 'scale' && latestScaleAngle !== null) {
						applyRingConfigPropToSet(nextSet, 'scaleAngle', latestScaleAngle);
					}
					onUpdateCharacter?.(nextChar);
				}
				setDragArcAngle(null);
				setDragScaleAngle(null);
				if (dragResetTimerRef.current) clearTimeout(dragResetTimerRef.current);
				dragResetTimerRef.current = setTimeout(() => {
					isRingDraggingRef.current = false;
					setIsRingDragging(false);
				}, 60);
			} else {
				setDragArcAngle(null);
				setDragScaleAngle(null);
				isRingDraggingRef.current = false;
				setIsRingDragging(false);
			}
		};

		dragCleanupRef.current = cleanup;
		window.addEventListener('pointermove', onMove, { passive: false });
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onCancel);
		window.addEventListener('keydown', onKeyDown);
	}

	function handleSlotKeyDown(e: ReactKeyboardEvent<HTMLElement>, slot: RingSlot) {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			handleSlotClick(slot);
		}
	}

	function handleScaleKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			handleScaleDieClick();
		}
	}

	const interactive = submode !== 'print';

	return (
		<div
			ref={rootElRef}
			className={cn(
				'ring-grid',
				portraitlessArc && 'arc-ribbon-grid',
				portraitlessArc && (isPortraitlessBottomArch ? 'arc-ribbon-bottom' : 'arc-ribbon-top'),
				isRingDragging && 'is-ring-dragging',
			)}
		>
			<div className={cn('ring-items', isTraitEditorOpen && 'has-open-editor')}>
				{ringSlots.map((slot, t) => (
					<div
						key={slot.key}
						className={cn(
							'ring-trait',
							isSlotSelected(slot) && 'has-open-editor',
							submode === 'edit' && !portraitlessArc && 'is-draggable',
						)}
						style={getTraitStyle(t)}
						onPointerDown={portraitlessArc ? undefined : (e) => startRingDrag(e, 'traits')}
					>
						<div
							className={cn('ring-trait-inner', isSlotSelected(slot) && 'selected')}
							role={interactive ? 'button' : undefined}
							tabIndex={interactive ? 0 : undefined}
							aria-label={
								interactive
									? slot.label
										? `Stage d${slot.dieSize || 8} ${slot.label}`
										: slot.dieSize
											? `Stage d${slot.dieSize} ${slot.source || 'Trait'}`
											: slot.source || 'Trait'
									: undefined
							}
							onClick={(e) => {
								e.stopPropagation();
								handleSlotClick(slot);
							}}
							onKeyDown={(e) => handleSlotKeyDown(e, slot)}
							title={
								submode === 'play'
									? isRingPool
										? 'Pool: Click to add all dice to roller'
										: `Click to add d${slot.dieSize} to roller`
									: ''
							}
						>
							<span
								className={cn(`die-${slot.dieSize || 8}`, !slot.dieSize && 'die-empty')}
								dangerouslySetInnerHTML={{ __html: renderDieValue(slot.dieSize) }}
								title={!slot.dieSize && submode === 'edit' ? 'Unrated — click to set a die rating' : ''}
								aria-hidden="true"
							/>

							{slot.label && (
								<div className="ring-trait-name" style={portraitlessArc ? undefined : getTraitNameStyle(t)}>
									{slot.label}
								</div>
							)}
						</div>
					</div>
				))}
			</div>

			{scaleDieValue > 0 && (
				<div
					className={cn('scale-die', submode === 'edit' && 'is-draggable')}
					style={getScaleDieStyle()}
					onPointerDown={(e) => startRingDrag(e, 'scale')}
				>
					<div
						className={cn('scale-die-inner', isScaleSelected && 'selected')}
						role={interactive ? 'button' : undefined}
						tabIndex={interactive ? 0 : undefined}
						aria-label={
							interactive
								? submode === 'play'
									? `Stage d${scaleDieValue} ${badgeLabel}`
									: `Edit ${badgeLabel}`
								: undefined
						}
						onClick={(e) => {
							e.stopPropagation();
							handleScaleDieClick();
						}}
						onKeyDown={handleScaleKeyDown}
						title={
							submode === 'play'
								? `Click to add d${scaleDieValue} ${badgeLabel} to pool (Keep ${badgeKeepCount})`
								: `Click to edit ${badgeLabel}`
						}
					>
						<span
							className={`die-${scaleDieValue || 8}`}
							dangerouslySetInnerHTML={{ __html: renderDieValue(scaleDieValue) }}
							aria-hidden="true"
						/>
						<div className="scale-name">{badgeLabel.toUpperCase()}</div>
					</div>
				</div>
			)}
		</div>
	);
});

export default PortraitRing;

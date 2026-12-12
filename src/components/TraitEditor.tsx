import { ArrowLeft, ArrowRight, ChevronRight, Copy, Lightbulb, Minus, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { getCharacterColorTokens } from '@engine/color-palette.ts';
import { resolveFrame } from '@engine/frame-geometry.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	DIE_LADDER,
	ensureView,
	getRating,
	getView,
	isRated,
	isRingBadgeTrait,
	nextVisibility,
	ratingDice,
	resolvePpDelta,
	resolveRating,
	resolveSubtraitNoun,
	resolveSubtraitPlural,
	resolveVisibility,
	setRatingDie,
	type Character,
	type SheetTemplate,
	type Trait,
	type TraitSet,
	type Visibility,
} from '@engine/model.ts';
import {
	SFX_BENEFITS,
	SFX_COSTS,
	buildComposedSfxTrait,
	buildHinderSfxTrait,
	buildLimitTrait,
	composeSfxDescription,
} from '@engine/sfx-composer.ts';
import { buildParts } from '@engine/sheet-grid.ts';
import { useCuriosityGraph } from '@/hooks/useCuriosityGraph.tsx';
import type { EditingPath } from '@/hooks/useHistory.ts';
import { useTraitRating } from '@/hooks/useTraitRating.ts';
import { NumberStepper } from '@/components/ui/number-stepper';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import ColorPicker from './ColorPicker.tsx';
import TagEditor from './TagEditor.tsx';
import VisibilityEye from './VisibilityEye.tsx';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface TraitEditorProps {
	character: Character;
	traitSetID: number;
	traitID: number;
	subtraitID?: number;
	traitPath?: number[];
	isSetSubtrait?: boolean;
	open: boolean;
	submode?: string | null;
	viewY?: number | null;
	sheetTemplates?: SheetTemplate[] | null;
	onSelectElement?: (selector: EditingPath) => void;
	onUpdateCharacter: (character: Character) => void;
	onRemoveTrait?: (traitSetID: number, traitID: number) => void;
}

interface ChildSubtraitItem {
	idx: number;
	sub: Trait;
	label: string;
	summary: string;
}

function resolveChainIn(
	char: Character,
	setIdx: number,
	path: number[],
): {
	nextSet: TraitSet;
	nextChain: Trait[];
	nextParentTrait: Trait | null;
	nextParentNode: Trait | TraitSet;
	nextTrait: Trait;
} | null {
	const nextSet = char?.traitSets?.[setIdx];
	if (!nextSet || !Array.isArray(nextSet.traits)) return null;
	const nextChain: Trait[] = [];
	let list: Trait[] | undefined = nextSet.traits;
	for (const idx of path) {
		if (!Array.isArray(list) || !list[idx]) return null;
		const node: Trait = list[idx];
		nextChain.push(node);
		list = node.traits;
	}
	if (!nextChain.length) return null;
	const nextParentTrait = nextChain[0] ?? null;
	const nextParentNode = nextChain.length >= 2 ? nextChain[nextChain.length - 2] : nextSet;
	const nextTrait = nextChain[nextChain.length - 1];
	return { nextSet, nextChain, nextParentTrait, nextParentNode, nextTrait };
}

export function TraitEditor({
	character,
	traitSetID,
	traitID,
	subtraitID,
	traitPath,
	isSetSubtrait = false,
	open,
	submode = null,
	viewY = null,
	sheetTemplates = null,
	onSelectElement,
	onUpdateCharacter,
	onRemoveTrait,
}: TraitEditorProps) {
	const rootElRef = useRef<HTMLElement | null>(null);
	const inputNameRef = useRef<HTMLInputElement | null>(null);
	const scrollContainerRef = useRef<HTMLDivElement | null>(null);

	const [scrollPosition, setScrollPosition] = useState('none');
	const [anchorPosition, setAnchorPosition] = useState('top');
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [nameBeforeEdit, setNameBeforeEdit] = useState('');

	const [isSfxBuilderOpen, setIsSfxBuilderOpen] = useState(false);
	const [sfxBuilderName, setSfxBuilderName] = useState('');
	const [sfxBuilderCost, setSfxBuilderCost] = useState('spend-pp');
	const [sfxBuilderBenefit, setSfxBuilderBenefit] = useState('step-up');
	const [sfxBuilderCondition, setSfxBuilderCondition] = useState('');

	const currentShiftYRef = useRef(0);
	const currentArrowShiftYRef = useRef(0);

	const characterRef = useRef(character);
	characterRef.current = character;
	const onUpdateRef = useRef(onUpdateCharacter);
	onUpdateRef.current = onUpdateCharacter;
	const onSelectRef = useRef(onSelectElement);
	onSelectRef.current = onSelectElement;
	const onRemoveTraitRef = useRef(onRemoveTrait);
	onRemoveTraitRef.current = onRemoveTrait;

	const handleUpdateCharacter = useCallback((nextChar: Character) => {
		characterRef.current = nextChar;
		onUpdateRef.current(nextChar);
	}, []);

	const traitSet = character?.traitSets?.[traitSetID];
	const badgeColorTokens = useMemo(() => getCharacterColorTokens(character, 'badge'), [character]);

	const resolvedPath = useMemo<number[]>(() => {
		if (Array.isArray(traitPath) && traitPath.length > 0) {
			return traitPath
				.slice(0, 3)
				.map((n) => Number(n))
				.filter((n) => Number.isFinite(n) && n >= 0);
		}
		if (typeof subtraitID === 'number' && subtraitID >= 0) {
			return [traitID, subtraitID];
		}
		return [traitID];
	}, [traitPath, subtraitID, traitID]);

	const depth = resolvedPath.length;
	const isSubtraitMode = depth >= 2;
	const isSetSubtraitMode = Boolean(isSetSubtrait && depth >= 2);
	const canCreateSubtrait = depth < 3;

	const traitChain = useMemo<Trait[]>(() => {
		if (!traitSet || !Array.isArray(traitSet.traits)) return [];
		const chain: Trait[] = [];
		let list: Trait[] | undefined = traitSet.traits;
		for (const idx of resolvedPath) {
			if (!Array.isArray(list) || !list[idx]) return [];
			const node: Trait = list[idx];
			chain.push(node);
			list = node.traits;
		}
		return chain;
	}, [traitSet, resolvedPath]);

	const parentTrait = traitChain[0] ?? null;
	const trait = traitChain.length > 0 ? traitChain[traitChain.length - 1] : undefined;
	const ancestorFallbacks = useMemo(() => [...traitChain.slice(0, -1).reverse(), traitSet], [traitChain, traitSet]);

	const isPlay = submode === 'play';
	const canDeleteInPlay = characterCurioFunctions.isPlayMutableSet(traitSet);

	const withClonedNode = useCallback(
		(
			fn: (ctx: {
				nextChar: Character;
				nextSet: TraitSet;
				nextChain: Trait[];
				nextParentTrait: Trait | null;
				nextParentNode: Trait | TraitSet;
				nextTrait: Trait;
			}) => boolean | void,
		) => {
			const cur = characterRef.current;
			if (!cur) return;
			const nextChar = structuredClone(cur);
			const resolved = resolveChainIn(nextChar, traitSetID, resolvedPath);
			if (!resolved) return;
			const res = fn({ nextChar, ...resolved });
			if (res !== false) {
				handleUpdateCharacter(nextChar);
			}
		},
		[traitSetID, resolvedPath, handleUpdateCharacter],
	);

	const threeColPartNoun = useMemo(() => {
		const parts = getView(traitSet)?.parts;
		if (!parts || typeof parts !== 'object' || Array.isArray(parts)) return '';
		for (const k of Object.keys(parts)) {
			if (k.startsWith('child:')) {
				const segs = k.slice(6).split(':');
				if (segs.length === 1 && segs[0]?.trim()) return segs[0].trim();
			} else if (k.startsWith('child_')) {
				const rest = k.slice(6);
				if (!/_(rating|label|text)$/i.test(rest) && rest.trim()) return rest.trim();
			}
		}
		return '';
	}, [traitSet]);

	const isThreeColumnTable = !isSubtraitMode && Boolean(threeColPartNoun);

	const findThreeColEffectChildOn = useCallback(
		(targetTrait: Trait | undefined, targetSet: TraitSet | undefined): Trait | undefined => {
			const subs = Array.isArray(targetTrait?.traits) ? targetTrait.traits : [];
			const nounLower = threeColPartNoun.toLowerCase();
			if (nounLower) {
				const byNoun = subs.filter((e) => {
					if (!e || typeof e !== 'object') return false;
					const eNoun = typeof e.noun === 'string' ? e.noun.trim().toLowerCase() : '';
					const eName = typeof e.name === 'string' ? e.name.trim().toLowerCase() : '';
					return eNoun === nounLower || eName === nounLower;
				});
				if (byNoun.length) {
					return byNoun.find((e) => resolvePpDelta(e) <= 0 && !getView(e)?.altRoll) || byNoun[0];
				}
			}
			const blocks = characterCurioFunctions.blockChildren(targetTrait, targetSet);
			return blocks.find((e) => resolvePpDelta(e) <= 0 && !getView(e)?.altRoll) || blocks[0];
		},
		[threeColPartNoun],
	);

	const syncCompanionSubtraits = useCallback(
		(prevName?: string, draftCharacter?: Character) => {
			if (!isSetSubtraitMode) return;
			const targetChar = draftCharacter ?? structuredClone(characterRef.current);
			const resolved = resolveChainIn(targetChar, traitSetID, resolvedPath);
			if (!resolved) return;
			const { nextSet, nextParentTrait, nextTrait: src } = resolved;
			const targetNoun = resolveSubtraitNoun(src);
			const targetPlural = resolveSubtraitPlural(src);
			const prevLower = String(prevName ?? targetNoun)
				.trim()
				.toLowerCase();
			const traits = Array.isArray(nextSet.traits) ? nextSet.traits : [];
			traits.forEach((tr) => {
				if (!tr || typeof tr !== 'object' || tr === nextParentTrait) return;
				if (!Array.isArray(tr.traits)) tr.traits = [];
				let sibling = tr.traits.find(
					(st) =>
						st &&
						typeof st === 'object' &&
						(String(st.name || '')
							.trim()
							.toLowerCase() === prevLower ||
							String(st.noun || '')
								.trim()
								.toLowerCase() === prevLower),
				);
				if (!sibling && typeof resolvedPath[1] === 'number' && tr.traits[resolvedPath[1]]) {
					sibling = tr.traits[resolvedPath[1]];
				}
				if (depth === 3 && sibling && typeof resolvedPath[2] === 'number') {
					if (!Array.isArray(sibling.traits)) sibling.traits = [];
					sibling = sibling.traits[resolvedPath[2]];
				}
				if (sibling && typeof sibling === 'object') {
					sibling.noun = targetNoun;
					sibling.plural = targetPlural;
					ensureView(sibling).noun = targetNoun;
					ensureView(sibling).plural = targetPlural;
					if (!sibling.name || sibling.name.trim().toLowerCase() === prevLower) {
						sibling.name = targetNoun;
					}
					if (src.rating) {
						sibling.rating = structuredClone(src.rating);
					}
				}
			});
			const trackTarget = characterCurioFunctions.getTrackLabel(nextSet).toLowerCase();
			if (targetNoun.toLowerCase() === trackTarget) {
				const view = ensureView(nextSet);
				const body = view.style?.body;
				if (body !== 'portrait-ring' && body !== 'pips' && body !== 'die-track') {
					const existingParts = view.parts && typeof view.parts === 'object' ? view.parts : null;
					if (!existingParts || !existingParts.track) {
						const frameShape = typeof view.frame === 'string' ? view.frame : view.frame?.shape;
						const features = view.features as { description?: unknown } | undefined;
						view.parts = buildParts({
							rating: frameShape === 'ring' ? 'below' : 'inline',
							ratingDice: characterCurioFunctions.getTraitSetRatings(nextSet).length || 5,
							trackDice: Array.isArray(src.rating?.range) && src.rating.range.length ? src.rating.range.length : 5,
							description: Boolean(features?.description),
							block: false,
							subtraits: false,
						});
					}
				}
			}
			if (!draftCharacter) {
				handleUpdateCharacter(targetChar);
			}
		},
		[depth, isSetSubtraitMode, resolvedPath, traitSetID, handleUpdateCharacter],
	);

	const {
		RATING_TYPES,
		isLabeledPipsSet,
		pipRowChecked,
		setPipRowChecked,
		dice,
		firstDieOf,
		isDieActiveOf,
		dieRange,
		isRangeInherited,
		isRatedTrait,
		confirmRatingChange,
		setConfirmRatingChange,
		addRating,
		clearRating,
		ratingType,
		isOut,
		outLabel,
		ratingHasOut,
		setRatingHasOut,
		shouldShowTrackOut,
		requestRatingType,
		setRatingType,
		counterBounds,
		counterNumber,
		setCounterNumber,
		commitCounterBound,
		commitPipBubbleCount,
		pipBubbleCount,
		pipBubbleAt,
		togglePipBubble,
		setPipBubbleCount,
		isRangeIncluded,
		toggleRangeOption,
		traitPool,
		setTraitPool,
		traitSpendable,
		setTraitSpendable,
		traitHitches,
		setTraitHitches,
		hitchesDiffers,
		traitKeepsExtra,
		setTraitKeepsExtra,
		traitPpDelta,
		setTraitPpDelta,
		getDieCount,
		addDieToTrait,
		removeDieFromTrait,
		removeDieAtIndex,
		stepDownDieAtIndex,
		toggleTraitValue,
		toggleOutValue,
		getDieStepPrev,
		getDieStepNext,
		singleDieStepPrev,
		singleDieStepNext,
		stepSingleDieDown,
		stepSingleDieUp,
		stepDownDieAtIndexAlongRange,
		stepUpDieAtIndexAlongRange,
		stepCounterDown,
		stepCounterUp,
		isCustomTraitRange,
	} = useTraitRating({
		character,
		traitSet,
		trait,
		ancestorFallbacks,
		isSubtraitMode,
		isSetSubtraitMode,
		syncCompanionSubtraits,
		onUpdateCharacter: handleUpdateCharacter,
	});

	const traitCuriositySelectId = useId();
	const graph = useCuriosityGraph(() => characterRef.current, handleUpdateCharacter);

	const traitRef = typeof trait?.ref === 'string' ? trait.ref.trim() : '';
	const linkedCuriosity = traitRef ? graph.resolveCuriosity(traitRef) : null;

	const setTraitRef = useCallback(
		(val: string) => {
			withClonedNode(({ nextTrait }) => {
				const clean = String(val || '').trim();
				if (clean) nextTrait.ref = clean;
				else delete nextTrait.ref;
			});
		},
		[withClonedNode],
	);

	const exploreTraitAsCuriosity = useCallback(() => {
		if (!trait) return;
		if (traitRef && linkedCuriosity) {
			graph.exploreCuriosity(linkedCuriosity.id);
			return;
		}
		const seedDice = ratingDice(resolveRating(trait, ancestorFallbacks));
		const seedName = String(trait.name || '').trim() || 'New Curiosity';
		graph.spawnCuriosity({
			name: seedName,
			dice: seedDice,
			navigate: true,
			onCreated: (newId) => {
				setTraitRef(newId);
			},
		});
	}, [ancestorFallbacks, graph, linkedCuriosity, setTraitRef, trait, traitRef]);

	const templateEntry = useMemo(
		() => characterCurioFunctions.resolveTemplateFor(character, sheetTemplates ?? null),
		[character, sheetTemplates],
	);

	const templateHasTrait = useCallback(
		(traitName: string) => {
			if (!traitName) return false;
			const setId = traitSet ? traitSet.id : null;
			const base = setId ? characterCurioFunctions.templateSetById(templateEntry, setId) : null;
			return Boolean(base && Array.isArray(base.traits) && base.traits.some((b) => b && b.name === traitName));
		},
		[templateEntry, traitSet],
	);

	const name = isSetSubtraitMode ? resolveSubtraitNoun(trait) : (trait?.name ?? '');

	const templateTraitMatched = !isSubtraitMode && templateHasTrait(trait ? trait.name : '');
	const renameWarning = Boolean(
		!isSubtraitMode && nameBeforeEdit && nameBeforeEdit !== name && templateHasTrait(nameBeforeEdit),
	);

	const identityLabel = isSetSubtraitMode ? 'Noun' : isLabeledPipsSet ? 'Label' : 'Trait Name';

	const subtraitNoun = resolveSubtraitNoun(trait);
	const setSubtraitNoun = useCallback(
		(val: string) => {
			withClonedNode(({ nextChar, nextTrait }) => {
				const prev = resolveSubtraitNoun(nextTrait);
				nextTrait.noun = val;
				ensureView(nextTrait).noun = val;
				if (!nextTrait.name || nextTrait.name.trim().toLowerCase() === prev.toLowerCase()) {
					nextTrait.name = val;
				}
				syncCompanionSubtraits(prev, nextChar);
			});
		},
		[syncCompanionSubtraits, withClonedNode],
	);

	const subtraitPlural = resolveSubtraitPlural(trait);
	const setSubtraitPlural = useCallback(
		(val: string) => {
			withClonedNode(({ nextSet, nextParentTrait, nextTrait }) => {
				nextTrait.plural = val;
				ensureView(nextTrait).plural = val;
				const traits = Array.isArray(nextSet.traits) ? nextSet.traits : [];
				traits.forEach((tr) => {
					if (!tr || typeof tr !== 'object' || tr === nextParentTrait) return;
					if (typeof resolvedPath[1] === 'number' && tr.traits?.[resolvedPath[1]]) {
						const sibling = tr.traits[resolvedPath[1]];
						sibling.plural = val;
						ensureView(sibling).plural = val;
					}
				});
			});
		},
		[resolvedPath, withClonedNode],
	);

	const setProperty = useCallback(
		(key: string, val: unknown) => {
			withClonedNode(({ nextChar, nextTrait }) => {
				const target = nextTrait as Record<string, unknown>;
				const prevName = typeof target.name === 'string' ? target.name : undefined;
				target[key] = val;
				if (isSetSubtraitMode && key === 'name') {
					target.noun = val;
					syncCompanionSubtraits(prevName, nextChar);
				}
			});
		},
		[isSetSubtraitMode, syncCompanionSubtraits, withClonedNode],
	);

	const setName = useCallback(
		(val: string) => {
			if (isSetSubtraitMode) {
				setSubtraitNoun(val);
				return;
			}
			withClonedNode(({ nextSet, nextTrait }) => {
				nextTrait.name = val;
				if (isThreeColumnTable) {
					const effect = findThreeColEffectChildOn(nextTrait, nextSet);
					if (effect && typeof effect === 'object') {
						effect.name = val;
					}
				}
			});
		},
		[findThreeColEffectChildOn, isSetSubtraitMode, isThreeColumnTable, setSubtraitNoun, withClonedNode],
	);

	const isListStyle = useMemo(() => {
		if (isSubtraitMode) return false;
		const b = getView(traitSet)?.style?.body;
		const parts = getView(traitSet)?.parts;
		return b === 'list' || Boolean(parts && !parts.rating);
	}, [isSubtraitMode, traitSet]);

	const hasSfxChildren = useMemo(
		() => characterCurioFunctions.blockChildren(trait, traitSet).length > 0,
		[trait, traitSet],
	);
	const hasBadge = Boolean(getView(trait)?.badge);

	const editableOnSheet = Boolean(getView(trait)?.editableOnSheet ?? getView(traitSet)?.editableOnSheet);
	const setEditableOnSheet = useCallback(
		(val: boolean) => {
			withClonedNode(({ nextSet, nextTrait }) => {
				const v = ensureView(nextTrait);
				if (val) v.editableOnSheet = true;
				else delete v.editableOnSheet;
				if (isSetSubtraitMode) {
					const traits = Array.isArray(nextSet.traits) ? nextSet.traits : [];
					traits.forEach((tr) => {
						if (!tr || typeof tr !== 'object') return;
						if (typeof resolvedPath[1] === 'number' && tr.traits?.[resolvedPath[1]]) {
							const sv = ensureView(tr.traits[resolvedPath[1]]);
							if (val) sv.editableOnSheet = true;
							else delete sv.editableOnSheet;
						}
					});
				}
			});
		},
		[isSetSubtraitMode, resolvedPath, withClonedNode],
	);

	const isNameSetFlag = characterCurioFunctions.isNameSet(traitSet);
	const traitLabel = typeof trait?.label === 'string' ? trait.label : '';
	const setTraitLabel = useCallback(
		(val: string, trimValue = false) => {
			withClonedNode(({ nextTrait }) => {
				const next = trimValue ? val.trim() : val;
				if (typeof next === 'string' && next.trim().length) nextTrait.label = next;
				else delete nextTrait.label;
			});
		},
		[withClonedNode],
	);

	const traitVisibility: Visibility = resolveVisibility(trait);
	const setTraitVisibility = useCallback(
		(val: Visibility) => {
			withClonedNode(({ nextTrait }) => {
				const v = ensureView(nextTrait);
				if (val === 'shown') delete v.visibility;
				else v.visibility = val;
			});
		},
		[withClonedNode],
	);

	const description = trait?.description ?? '';
	const traitTags = useMemo<string[]>(() => (Array.isArray(trait?.tags) ? trait.tags : []), [trait?.tags]);

	const childSubtraits = useMemo<ChildSubtraitItem[]>(() => {
		const subs = trait?.traits;
		if (!Array.isArray(subs)) return [];
		const result: ChildSubtraitItem[] = [];
		subs.forEach((sub, idx: number) => {
			if (!sub || typeof sub !== 'object') return;
			const r = resolveRating(sub, [trait, ...ancestorFallbacks]);
			const isBlockOrMod = resolvePpDelta(sub) !== 0 || !r || getView(sub)?.part === 'block';
			const label =
				String(
					(isSetSubtraitMode && !isBlockOrMod ? sub.noun || sub.name : sub.name || sub.noun) || 'Subtrait',
				).trim() || 'Subtrait';
			const nounStr = typeof sub.noun === 'string' ? sub.noun.trim() : '';
			const summary =
				nounStr && nounStr.toLowerCase() !== label.toLowerCase()
					? nounStr
					: r?.type
						? r.type
						: Array.isArray(sub.traits) && sub.traits.length
							? `${sub.traits.length}`
							: 'Unrated';
			result.push({ sub, idx, label, summary });
		});
		return result;
	}, [ancestorFallbacks, isSetSubtraitMode, trait]);

	const scrollable = childSubtraits.length > 0;

	const tableCol1Label = useMemo(() => {
		const labels = getView(traitSet)?.labels;
		if (labels && typeof labels.col1 === 'string') return labels.col1;
		return characterCurioFunctions.labelDefaultForStyle('three-column-table', 'col1') || 'ITEM';
	}, [traitSet]);

	const tableCol2Label = useMemo(() => {
		const labels = getView(traitSet)?.labels;
		if (labels && typeof labels.col2 === 'string') return labels.col2;
		return characterCurioFunctions.labelDefaultForStyle('three-column-table', 'col2') || 'TRIGGER';
	}, [traitSet]);

	const tableCol3Label = useMemo(() => {
		const labels = getView(traitSet)?.labels;
		if (labels && typeof labels.col3 === 'string') return labels.col3;
		return characterCurioFunctions.labelDefaultForStyle('three-column-table', 'col3') || 'DETAIL';
	}, [traitSet]);

	const tableCol3Text = useMemo(() => {
		const effect = findThreeColEffectChildOn(trait, traitSet);
		if (!effect) return '';
		return effect.description || effect.name || '';
	}, [findThreeColEffectChildOn, trait, traitSet]);

	const setTableCol3Text = useCallback(
		(val: string) => {
			withClonedNode(({ nextSet, nextTrait }) => {
				if (!Array.isArray(nextTrait.traits)) nextTrait.traits = [];
				const existing = findThreeColEffectChildOn(nextTrait, nextSet);
				if (existing && typeof existing === 'object') {
					existing.description = val;
					existing.name = nextTrait.name || '';
					if (threeColPartNoun && !existing.noun) {
						existing.noun = threeColPartNoun;
					}
				} else {
					nextTrait.traits.push({
						name: nextTrait.name || '',
						...(threeColPartNoun ? { noun: threeColPartNoun } : {}),
						description: val,
						tags: [],
						custom: {},
					});
				}
			});
		},
		[findThreeColEffectChildOn, threeColPartNoun, withClonedNode],
	);

	const hasRingFrame = useMemo(() => {
		const f = resolveFrame(traitSet);
		return Boolean((f && f.array !== 'none') || getView(traitSet)?.style?.body === 'portrait-ring');
	}, [traitSet]);

	const isRingBadge = isRingBadgeTrait(trait);
	const setIsRingBadge = useCallback(
		(val: boolean) => {
			withClonedNode(({ nextTrait }) => {
				const v = ensureView(nextTrait);
				if (val) v.ringBadge = true;
				else delete v.ringBadge;
			});
		},
		[withClonedNode],
	);

	const parentIsBranch = getView(traitSet)?.style?.body === 'subtrait-columns';
	const branchRole = getView(trait)?.branchRole === 'specialty' ? 'specialty' : 'skill';
	const setBranchRole = useCallback(
		(val: string) => {
			withClonedNode(({ nextTrait }) => {
				const v = ensureView(nextTrait);
				v.branchRole = val === 'specialty' ? 'specialty' : 'skill';
				if (val !== 'specialty') {
					v.linkTo = undefined;
				}
			});
		},
		[withClonedNode],
	);

	const branchParentOptions = useMemo(() => {
		const traits = traitSet?.traits || [];
		const fallbackNoun = traitSet?.noun || 'Trait';
		const opts: Array<{ index: number; name: string }> = [];
		traits.forEach((tr, idx: number) => {
			if (idx === traitID) return;
			if (getView(tr)?.branchRole === 'specialty') return;
			opts.push({ index: idx, name: tr?.name?.length ? tr.name : `${fallbackNoun} ${idx + 1}` });
		});
		return opts;
	}, [traitID, traitSet]);

	const branchLink = (() => {
		const v = getView(trait)?.linkTo;
		return typeof v === 'number' ? v : null;
	})();

	const setBranchLink = useCallback(
		(val: number | string | null | undefined) => {
			withClonedNode(({ nextTrait }) => {
				ensureView(nextTrait).linkTo = val === null || val === undefined || val === '' ? undefined : Number(val);
			});
		},
		[withClonedNode],
	);

	const branchSide = getView(trait)?.branchSide === 'left' ? 'left' : 'right';
	const setBranchSide = useCallback(
		(val: string) => {
			withClonedNode(({ nextTrait }) => {
				ensureView(nextTrait).branchSide = val === 'left' ? 'left' : 'right';
			});
		},
		[withClonedNode],
	);

	const setRating = useMemo(() => {
		const d = ratingDice(getRating(traitSet));
		return d.length ? d[0] : null;
	}, [traitSet]);

	const hideUnratedSetDie = Boolean(
		!isSubtraitMode && parentIsBranch && branchRole !== 'specialty' && setRating && !isRated(trait, ancestorFallbacks),
	);

	const parentIsFullWidth = useMemo(() => {
		const place = getView(traitSet)?.place;
		if (!place || typeof place !== 'object') return true;
		const raw = (place as { width?: unknown }).width;
		const w = typeof raw === 'string' ? Number(raw.replace(/%/g, '')) : Number(raw);
		return !Number.isFinite(w) || w >= 99.9;
	}, [traitSet]);

	const editorDock = getView(traitSet)?.editorDock === 'right' ? 'right' : 'left';

	const checkScrollPosition = useCallback(() => {
		const element = scrollContainerRef.current;
		if (!element) return;
		const distance = element.scrollTop;
		const max = element.scrollHeight - element.clientHeight;
		if (max <= 0) {
			setScrollPosition('none');
			return;
		}
		if (distance === 0) {
			setScrollPosition('top');
			return;
		}
		if (distance >= max - 1) {
			setScrollPosition('bottom');
			return;
		}
		setScrollPosition('middle');
	}, []);

	const checkAnchorPosition = useCallback(() => {
		const rootEl = rootElRef.current;
		if (!rootEl || !rootEl.parentElement) return;

		const windowHeight = window.innerHeight || document.documentElement.clientHeight;
		const parentRect = rootEl.parentElement.getBoundingClientRect();
		const traitMidpoint = parentRect.top + parentRect.height / 2;
		const nextAnchor = traitMidpoint < windowHeight / 2 ? 'top' : 'bottom';
		setAnchorPosition(nextAnchor);

		requestAnimationFrame(() => {
			const el = rootElRef.current;
			if (!el) return;
			const rect = el.getBoundingClientRect();
			const naturalTop = rect.top - currentShiftYRef.current;
			const naturalBottom = rect.bottom - currentShiftYRef.current;
			const pad = 16;
			let shiftY = 0;

			if (naturalTop < pad) {
				shiftY = pad - naturalTop;
			} else if (naturalBottom > windowHeight - pad) {
				shiftY = windowHeight - pad - naturalBottom;
			}

			const nextShift = Math.abs(shiftY) > 0.5 ? shiftY : 0;
			let nextArrowShift = 0;
			if (nextShift !== 0) {
				const arrowNaturalY = nextAnchor === 'bottom' ? rect.height - 16 : 16;
				const targetArrowY = arrowNaturalY - nextShift;
				const clampedArrowY = Math.max(16, Math.min(rect.height - 16, targetArrowY));
				nextArrowShift = clampedArrowY - arrowNaturalY;
			}

			if (nextShift !== currentShiftYRef.current) {
				el.style.setProperty('--editor-shift-y', `${nextShift}px`);
				currentShiftYRef.current = nextShift;
			}
			if (nextArrowShift !== currentArrowShiftYRef.current) {
				el.style.setProperty('--arrow-shift-y', `${nextArrowShift}px`);
				currentArrowShiftYRef.current = nextArrowShift;
			}
			checkScrollPosition();
		});
	}, [checkScrollPosition]);

	const focusFirstInput = useCallback(() => {
		if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 56.25rem), (pointer: coarse)').matches) {
			return;
		}
		requestAnimationFrame(() => {
			inputNameRef.current?.focus({ preventScroll: true });
		});
	}, []);

	useEffect(() => {
		setConfirmDelete(false);
	}, [traitID]);

	useEffect(() => {
		checkAnchorPosition();
	}, [character, viewY, checkAnchorPosition]);

	useEffect(() => {
		checkAnchorPosition();
		checkScrollPosition();
		window.addEventListener('resize', checkAnchorPosition);
		return () => {
			window.removeEventListener('resize', checkAnchorPosition);
		};
	}, [checkAnchorPosition, checkScrollPosition]);

	const prevOpenRef = useRef(false);
	useEffect(() => {
		const wasOpen = prevOpenRef.current;
		prevOpenRef.current = open;
		setConfirmDelete(false);
		let timer: ReturnType<typeof setTimeout> | null = null;
		if (open && !wasOpen) {
			focusFirstInput();
			checkAnchorPosition();
			timer = setTimeout(() => {
				checkAnchorPosition();
			}, 220);
		} else if (!open && rootElRef.current) {
			if (currentShiftYRef.current !== 0) {
				rootElRef.current.style.setProperty('--editor-shift-y', '0px');
				currentShiftYRef.current = 0;
			}
			if (currentArrowShiftYRef.current !== 0) {
				rootElRef.current.style.setProperty('--arrow-shift-y', '0px');
				currentArrowShiftYRef.current = 0;
			}
		}
		return () => {
			if (timer) clearTimeout(timer);
		};
	}, [open, focusFirstInput, checkAnchorPosition]);

	const badgeValue = useCallback(
		(key: 'text' | 'shape' | 'color' | 'icon'): string => getView(trait)?.badge?.[key] ?? '',
		[trait],
	);

	const setBadgeValue = useCallback(
		(key: 'text' | 'shape' | 'color' | 'icon', val: string | null | undefined) => {
			withClonedNode(({ nextTrait }) => {
				const v = ensureView(nextTrait);
				if (!v.badge || typeof v.badge !== 'object') {
					v.badge = { text: '', shape: '', color: '' };
				}
				const badgeRec = v.badge as Record<string, string | undefined>;
				if (val === '' || val === null || val === undefined) {
					delete badgeRec[key];
					if (Object.keys(badgeRec).length === 0) delete v.badge;
				} else {
					badgeRec[key] = val;
				}
			});
		},
		[withClonedNode],
	);

	const prefixValue = getView(trait)?.prefix?.text ?? '';
	const setPrefixValue = useCallback(
		(val: string) => {
			withClonedNode(({ nextTrait }) => {
				const v = ensureView(nextTrait);
				if (!val) {
					delete v.prefix;
				} else {
					if (!v.prefix || typeof v.prefix !== 'object') v.prefix = { text: '' };
					v.prefix.text = val;
				}
			});
		},
		[withClonedNode],
	);

	const duplicateTrait = useCallback(() => {
		const path = resolvedPath;
		const lastIdx = path[path.length - 1];
		let duplicated = false;
		withClonedNode(({ nextParentNode, nextTrait }) => {
			if (!nextParentNode || !Array.isArray(nextParentNode.traits)) return false;
			const clone = structuredClone(nextTrait);
			delete clone._lid;
			delete clone.id;
			characterCurioFunctions.stripInternalIds({ traits: [clone] });
			nextParentNode.traits.splice(lastIdx + 1, 0, clone);
			duplicated = true;
			return true;
		});
		if (duplicated) {
			const nextPath = [...path.slice(0, -1), lastIdx + 1];
			onSelectRef.current?.([isSetSubtraitMode ? 'subtrait' : 'trait', traitSetID, ...nextPath]);
		}
	}, [isSetSubtraitMode, resolvedPath, traitSetID, withClonedNode]);

	const removeTrait = useCallback(() => {
		setConfirmDelete(false);
		const path = resolvedPath;
		const s = traitSetID;
		if (depth >= 2) {
			const lastIdx = path[path.length - 1];
			withClonedNode(({ nextChar, nextSet, nextParentNode }) => {
				if (isSetSubtraitMode && depth === 2 && Array.isArray(nextSet.traits)) {
					const target = nextParentNode?.traits?.[lastIdx];
					const targetKey = String(target?.noun || target?.name || '')
						.trim()
						.toLowerCase();
					nextSet.traits.forEach((tr) => {
						if (!tr || typeof tr !== 'object' || !Array.isArray(tr.traits)) return;
						if (targetKey) {
							const hit = tr.traits.findIndex(
								(st) =>
									st &&
									typeof st === 'object' &&
									(String(st.noun || '')
										.trim()
										.toLowerCase() === targetKey ||
										String(st.name || '')
											.trim()
											.toLowerCase() === targetKey),
							);
							if (hit !== -1) {
								tr.traits.splice(hit, 1);
								return;
							}
						}
						if (lastIdx >= 0 && lastIdx < tr.traits.length) {
							tr.traits.splice(lastIdx, 1);
						}
					});
					return true;
				}
				if (depth === 2) {
					const entry = characterCurioFunctions.resolveTemplateFor(nextChar, sheetTemplates ?? null);
					characterCurioFunctions.removeSubtraitFromSheet(nextChar, entry, s, path[0], lastIdx);
					return true;
				}
				if (nextParentNode && Array.isArray(nextParentNode.traits)) {
					nextParentNode.traits.splice(lastIdx, 1);
					return true;
				}
				return false;
			});
			if (isSetSubtraitMode && depth === 2) {
				onSelectRef.current?.(['traitSet', s]);
			} else {
				onSelectRef.current?.([isSetSubtraitMode ? 'subtrait' : 'trait', s, ...path.slice(0, -1)]);
			}
			return;
		}
		onRemoveTraitRef.current?.(s, traitID);
	}, [depth, isSetSubtraitMode, resolvedPath, sheetTemplates, traitID, traitSetID, withClonedNode]);

	const removeFromSheet = useCallback(() => {
		const nextChar = structuredClone(characterRef.current);
		const entry = characterCurioFunctions.resolveTemplateFor(nextChar, sheetTemplates ?? null);
		characterCurioFunctions.removeTraitFromSheet(nextChar, entry, traitSetID, traitID);
		setConfirmDelete(false);
		onSelectRef.current?.([]);
		handleUpdateCharacter(nextChar);
	}, [sheetTemplates, traitID, traitSetID, handleUpdateCharacter]);

	const openChildSubtrait = useCallback(
		(item: ChildSubtraitItem) => {
			if (resolvedPath.length >= 3) return;
			onSelectRef.current?.([isSetSubtraitMode ? 'subtrait' : 'trait', traitSetID, ...resolvedPath, item.idx]);
		},
		[isSetSubtraitMode, resolvedPath, traitSetID],
	);

	const sfxBuilderPreview = useMemo(
		() => composeSfxDescription(sfxBuilderCost, sfxBuilderBenefit, sfxBuilderCondition),
		[sfxBuilderCost, sfxBuilderBenefit, sfxBuilderCondition],
	);

	const appendChildBlockTrait = useCallback(
		(child: Trait) => {
			if (!canCreateSubtrait) return;
			let newIdx = -1;
			withClonedNode(({ nextTrait }) => {
				if (!Array.isArray(nextTrait.traits)) nextTrait.traits = [];
				nextTrait.traits.push(child);
				newIdx = nextTrait.traits.length - 1;
				return true;
			});
			if (newIdx !== -1) {
				onSelectRef.current?.([isSetSubtraitMode ? 'subtrait' : 'trait', traitSetID, ...resolvedPath, newIdx]);
			}
		},
		[canCreateSubtrait, isSetSubtraitMode, resolvedPath, traitSetID, withClonedNode],
	);

	const addHinderSfx = useCallback(() => {
		appendChildBlockTrait(buildHinderSfxTrait());
	}, [appendChildBlockTrait]);

	const addLimitChild = useCallback(() => {
		appendChildBlockTrait(buildLimitTrait());
	}, [appendChildBlockTrait]);

	const submitComposedSfx = useCallback(() => {
		appendChildBlockTrait(
			buildComposedSfxTrait({
				name: sfxBuilderName,
				costId: sfxBuilderCost,
				benefitId: sfxBuilderBenefit,
				condition: sfxBuilderCondition,
			}),
		);
		setSfxBuilderName('');
		setSfxBuilderCondition('');
		setIsSfxBuilderOpen(false);
	}, [appendChildBlockTrait, sfxBuilderBenefit, sfxBuilderCondition, sfxBuilderCost, sfxBuilderName]);

	const addSubtrait = useCallback(() => {
		if (!canCreateSubtrait) return;
		let newIdx = -1;
		withClonedNode(({ nextSet, nextTrait }) => {
			if (!Array.isArray(nextTrait.traits)) nextTrait.traits = [];
			const subtrait = structuredClone(characterCurioFunctions.defaultTrait) as Trait;
			const nextNum = nextTrait.traits.length + 1;
			subtrait.name = nextNum === 1 ? 'New subtrait' : `New subtrait ${nextNum}`;
			subtrait.noun = nextNum === 1 ? 'Subtrait' : `Subtrait ${nextNum}`;
			const allowed = characterCurioFunctions.getSubtraitRatings(nextSet);
			const cur =
				subtrait.rating && subtrait.rating.type === 'Die' && Array.isArray(subtrait.rating.value)
					? Number(subtrait.rating.value[0])
					: 0;
			if (allowed.length > 0 && !allowed.includes(cur)) {
				const isDefaultLadder = allowed.length === DIE_LADDER.length && allowed.every((x, i) => x === DIE_LADDER[i]);
				subtrait.rating = { type: 'Die', value: [allowed[0]], ...(isDefaultLadder ? {} : { range: allowed.slice() }) };
			}
			nextTrait.traits.push(subtrait);
			newIdx = nextTrait.traits.length - 1;

			if (isSetSubtraitMode && depth === 2 && Array.isArray(nextSet.traits)) {
				const u = resolvedPath[1];
				nextSet.traits.forEach((setTrait, tIdx: number) => {
					if (tIdx === resolvedPath[0] || !setTrait || typeof setTrait !== 'object') return;
					const comp = Array.isArray(setTrait.traits) ? setTrait.traits[u] : null;
					if (comp && typeof comp === 'object') {
						if (!Array.isArray(comp.traits)) comp.traits = [];
						comp.traits.push(structuredClone(subtrait));
					}
				});
			}
			return true;
		});
		if (newIdx !== -1) {
			onSelectRef.current?.([isSetSubtraitMode ? 'subtrait' : 'trait', traitSetID, ...resolvedPath, newIdx]);
		}
	}, [canCreateSubtrait, depth, isSetSubtraitMode, resolvedPath, traitSetID, withClonedNode]);

	const removeSubtrait = useCallback(
		(item: ChildSubtraitItem) => {
			const subtraitIdx = item.idx ?? 0;
			withClonedNode(({ nextChar, nextSet, nextTrait }) => {
				if (depth === 1) {
					const entry = characterCurioFunctions.resolveTemplateFor(nextChar, sheetTemplates ?? null);
					characterCurioFunctions.removeSubtraitFromSheet(nextChar, entry, traitSetID, resolvedPath[0], subtraitIdx);
					return true;
				}
				if (Array.isArray(nextTrait.traits)) {
					nextTrait.traits.splice(subtraitIdx, 1);
					if (isSetSubtraitMode && depth === 2 && Array.isArray(nextSet.traits)) {
						const u = resolvedPath[1];
						nextSet.traits.forEach((setTrait, tIdx: number) => {
							if (tIdx === resolvedPath[0] || !setTrait || typeof setTrait !== 'object') return;
							const comp = Array.isArray(setTrait.traits) ? setTrait.traits[u] : null;
							if (comp && Array.isArray(comp.traits) && subtraitIdx < comp.traits.length) {
								comp.traits.splice(subtraitIdx, 1);
							}
						});
					}
					return true;
				}
				return false;
			});
		},
		[depth, isSetSubtraitMode, resolvedPath, sheetTemplates, traitSetID, withClonedNode],
	);

	const getDieDisplayValue = useCallback(
		(val: number, isFilled = false) => {
			return characterCurioFunctions.renderDieconSVG(val, isFilled, '', getView(character)?.diceConfig);
		},
		[character],
	);

	const hasAdvancedTraitSettings = Boolean(
		traitTags.length > 0 ||
		traitVisibility !== 'shown' ||
		(ratingType === 'Dice' ? trait?.pool === false : traitPool) ||
		traitSpendable ||
		editableOnSheet ||
		hitchesDiffers ||
		traitKeepsExtra !== 0 ||
		traitPpDelta !== 0 ||
		isCustomTraitRange ||
		Boolean((trait?.rating as { out?: unknown } | null | undefined)?.out === true) ||
		hasBadge,
	);

	const [advancedOpen, setAdvancedOpen] = useState(() => hasAdvancedTraitSettings);

	const bounds = counterBounds();
	const resolvedPathKey = resolvedPath.join(',');
	const [counterMinDraft, setCounterMinDraft] = useState(() => String(bounds[0]));
	const [counterMaxDraft, setCounterMaxDraft] = useState(() => String(bounds[1]));
	const [pipBubbleCountDraft, setPipBubbleCountDraft] = useState(() => String(pipBubbleCount));
	const skipCounterMinBlurRef = useRef(false);
	const skipCounterMaxBlurRef = useRef(false);
	const skipPipBubbleBlurRef = useRef(false);

	useEffect(() => {
		setCounterMinDraft(String(bounds[0]));
	}, [bounds[0], traitSetID, traitID, subtraitID, resolvedPathKey]);

	useEffect(() => {
		setCounterMaxDraft(String(bounds[1]));
	}, [bounds[1], traitSetID, traitID, subtraitID, resolvedPathKey]);

	useEffect(() => {
		setPipBubbleCountDraft(String(pipBubbleCount));
	}, [pipBubbleCount, traitSetID, traitID, subtraitID, resolvedPathKey]);

	return (
		<aside
			ref={rootElRef}
			className={cn(
				'editor',
				open && 'open',
				scrollable && 'scrollable',
				`anchor-position-${anchorPosition}`,
				parentIsFullWidth && `dock-${editorDock}`,
				scrollable && `scroll-position-${scrollPosition}`,
			)}
			onClick={(e) => e.stopPropagation()}
		>
			<div className="editor-controls">
				{!isPlay && (
					<button
						type="button"
						className={cn('editor-copy', FOCUS_RING)}
						onClick={(e) => {
							e.stopPropagation();
							duplicateTrait();
						}}
						title="Duplicate trait"
						aria-label="Duplicate trait"
					>
						<Copy className="size-[1em]" aria-hidden="true" />
					</button>
				)}
				{(!isPlay || canDeleteInPlay) &&
					(!confirmDelete ? (
						<button
							type="button"
							className={cn('editor-delete', FOCUS_RING)}
							onClick={(e) => {
								e.stopPropagation();
								setConfirmDelete(true);
							}}
							title="Delete trait"
							aria-label="Delete trait"
						>
							<Trash2 className="size-[1em]" aria-hidden="true" />
						</button>
					) : (
						<button
							type="button"
							className={cn('editor-delete editor-delete-confirm', FOCUS_RING)}
							onClick={(e) => {
								e.stopPropagation();
								removeTrait();
							}}
							title="Click again to confirm deletion"
							aria-label="Confirm delete trait"
						>
							<span>Confirm?</span>
						</button>
					))}
				{templateTraitMatched && !isPlay && (
					<button
						type="button"
						className={cn('editor-delete', FOCUS_RING)}
						onClick={(e) => {
							e.stopPropagation();
							removeFromSheet();
						}}
						title="Remove from sheet — reversible via restore, no confirmation needed"
						aria-label="Remove trait from sheet"
					>
						<X className="size-[1em]" aria-hidden="true" />
					</button>
				)}
			</div>

			<div className="editor-inner">
				<div ref={scrollContainerRef} onScroll={checkScrollPosition}>
					<div className="editor-fields">
						{isThreeColumnTable ? (
							<>
								<div className="editor-field">
									<label htmlFor={`trait-col1-${traitID}`}>{tableCol1Label}</label>
									{isPlay ? (
										<div className="editor-readonly-title">{name}</div>
									) : (
										<input
											ref={inputNameRef}
											type="text"
											id={`trait-col1-${traitID}`}
											name="col1Name"
											className={FOCUS_RING}
											value={name}
											onChange={(e) => setName(e.target.value)}
											onFocus={() => setNameBeforeEdit(name)}
										/>
									)}
								</div>

								<div className="editor-field">
									<label htmlFor={`trait-col2-${traitID}`}>{tableCol2Label}</label>
									{isPlay ? (
										<div className="editor-readonly-text">{description}</div>
									) : (
										<Textarea
											id={`trait-col2-${traitID}`}
											name="col2Description"
											className={FOCUS_RING}
											value={description}
											onChange={(e) => setProperty('description', e.target.value)}
											rows={2}
										/>
									)}
								</div>

								<div className="editor-field">
									<label htmlFor={`trait-col3-${traitID}`}>{tableCol3Label}</label>
									{isPlay ? (
										<div className="editor-readonly-text">{tableCol3Text}</div>
									) : (
										<Textarea
											id={`trait-col3-${traitID}`}
											name="col3Text"
											className={FOCUS_RING}
											value={tableCol3Text}
											onChange={(e) => setTableCol3Text(e.target.value)}
											rows={3}
										/>
									)}
								</div>
							</>
						) : isSetSubtraitMode ? (
							<div className="editor-field">
								<div className="editor-label">Nouns</div>
								<div className="editor-row-inline">
									<div className="flex-1">
										<label htmlFor={`trait-name-${traitID}`} className="editor-sub-label">
											Noun
										</label>
										<input
											ref={inputNameRef}
											type="text"
											id={`trait-name-${traitID}`}
											name="subtraitNoun"
											className={FOCUS_RING}
											value={subtraitNoun}
											onChange={(e) => setSubtraitNoun(e.target.value)}
											placeholder="Subtrait"
										/>
									</div>
									<div className="flex-1">
										<label htmlFor={`subtrait-noun-plural-${traitID}`} className="editor-sub-label">
											Plural
										</label>
										<input
											type="text"
											id={`subtrait-noun-plural-${traitID}`}
											name="subtraitPlural"
											className={FOCUS_RING}
											value={subtraitPlural}
											onChange={(e) => setSubtraitPlural(e.target.value)}
											placeholder="Subtraits"
										/>
									</div>
								</div>
							</div>
						) : (
							<div className="editor-field">
								<label htmlFor={`trait-name-${traitID}`}>{identityLabel}</label>
								{isPlay && !canDeleteInPlay ? (
									<div className="editor-readonly-title">{name}</div>
								) : (
									<input
										ref={inputNameRef}
										type="text"
										id={`trait-name-${traitID}`}
										name="traitName"
										className={FOCUS_RING}
										value={name}
										onChange={(e) => setName(e.target.value)}
										onFocus={() => setNameBeforeEdit(name)}
									/>
								)}
							</div>
						)}

						{renameWarning && !isPlay && (
							<div className="editor-hint">
								Renaming unlinks this trait from template updates — the original name will reappear as inherited.
							</div>
						)}

						{isNameSetFlag && !isSubtraitMode && !isPlay && (
							<div className="editor-field">
								<label htmlFor={`trait-label-${traitID}`}>Label</label>
								<input
									type="text"
									id={`trait-label-${traitID}`}
									name="traitLabel"
									className={FOCUS_RING}
									value={traitLabel}
									onChange={(e) => setTraitLabel(e.target.value, false)}
									onBlur={(e) => setTraitLabel(e.target.value, true)}
									placeholder="Label shown on the sheet"
								/>
							</div>
						)}

						{!isPlay && !isThreeColumnTable && !isLabeledPipsSet && (
							<div className="editor-field">
								<label htmlFor={`trait-desc-${traitID}`}>Description</label>
								<Textarea
									id={`trait-desc-${traitID}`}
									name="traitDescription"
									className={FOCUS_RING}
									value={description}
									onChange={(e) => setProperty('description', e.target.value)}
									rows={2}
								/>
							</div>
						)}

						{isLabeledPipsSet && (
							<div className="editor-field">
								<div className="editor-toggles">
									<div>
										<input
											type="checkbox"
											id={`trait-${traitID}-pip-checked`}
											name="pipRowChecked"
											checked={pipRowChecked}
											onChange={(e) => setPipRowChecked(e.target.checked)}
										/>
									</div>
									<div>
										<label htmlFor={`trait-${traitID}-pip-checked`}>Filled</label>
									</div>
								</div>
							</div>
						)}

						{hasRingFrame && !isPlay && (
							<div className="editor-field">
								<div className="editor-toggles">
									<div>
										<input
											type="checkbox"
											id={`trait-${traitID}-ring-badge`}
											name="isRingBadge"
											checked={isRingBadge}
											onChange={(e) => setIsRingBadge(e.target.checked)}
										/>
									</div>
									<div>
										<label htmlFor={`trait-${traitID}-ring-badge`}>Ring Badge</label>
									</div>
								</div>
							</div>
						)}

						{parentIsBranch && !isPlay && (
							<div className="editor-field">
								<div className="editor-label">Branch Role</div>
								<div className="editor-button-group">
									<button
										type="button"
										className={cn('editor-group-btn', branchRole === 'skill' && 'active', FOCUS_RING)}
										onClick={(e) => {
											e.stopPropagation();
											setBranchRole('skill');
										}}
									>
										<ArrowRight className="size-[1em]" aria-hidden="true" /> {traitSet?.noun || 'Trait'}
									</button>
									<button
										type="button"
										className={cn('editor-group-btn', branchRole === 'specialty' && 'active', FOCUS_RING)}
										onClick={(e) => {
											e.stopPropagation();
											setBranchRole('specialty');
										}}
									>
										Subtrait
									</button>
								</div>
							</div>
						)}

						{parentIsBranch && branchRole === 'specialty' && !isPlay && (
							<>
								<div className="editor-field">
									<label htmlFor={`trait-branch-link-${traitID}`}>Connects To {traitSet?.noun || 'Trait'}</label>
									<select
										id={`trait-branch-link-${traitID}`}
										name="branchLink"
										className={FOCUS_RING}
										value={branchLink === null ? '' : String(branchLink)}
										onChange={(e) => setBranchLink(e.target.value === '' ? null : Number(e.target.value))}
									>
										<option value="">Unlinked</option>
										{branchParentOptions.map((opt) => (
											<option key={opt.index} value={String(opt.index)}>
												{opt.name}
											</option>
										))}
									</select>
									<span className="editor-field-hint mt-xs">
										Draws the connecting arrow from this subtrait to any parent trait in the set.
									</span>
								</div>

								<div className="editor-field">
									<div className="editor-label">Side</div>
									<div className="editor-button-group">
										<button
											type="button"
											className={cn('editor-group-btn', branchSide === 'left' && 'active', FOCUS_RING)}
											onClick={(e) => {
												e.stopPropagation();
												setBranchSide('left');
											}}
										>
											<ArrowLeft className="size-[1em]" aria-hidden="true" /> Left
										</button>
										<button
											type="button"
											className={cn('editor-group-btn', branchSide === 'right' && 'active', FOCUS_RING)}
											onClick={(e) => {
												e.stopPropagation();
												setBranchSide('right');
											}}
										>
											Right <ArrowRight className="size-[1em]" aria-hidden="true" />
										</button>
									</div>
								</div>
							</>
						)}

						{!isListStyle && !isLabeledPipsSet && !hideUnratedSetDie && (
							<div className="editor-field">
								{(!isPlay || isRatedTrait) && (
									<div className="name-heading-row">
										<div className="editor-label">Rating</div>
										{isRatedTrait && !isPlay && (
											<button
												type="button"
												className={cn('btn-unset-rating', FOCUS_RING)}
												title="Remove rating"
												aria-label="Remove rating"
												onClick={(e) => {
													e.stopPropagation();
													clearRating();
												}}
											>
												None
											</button>
										)}
									</div>
								)}

								{!isRatedTrait && !isPlay && (
									<div className="editor-button-container my-2">
										<div className="editor-button-container-inner">
											<button
												type="button"
												className={cn('editor-button', FOCUS_RING)}
												onClick={(e) => {
													e.stopPropagation();
													addRating();
												}}
											>
												<span>
													<Plus className="size-[1em] me-1" aria-hidden="true" /> Add Rating
												</span>
											</button>
										</div>
									</div>
								)}

								{confirmRatingChange && (
									<div className="editor-warning-prompt editor-warning-banner mb-sm">
										<span>Changing rating type will clear existing ratings. Proceed?</span>
										<div className="mt-xs">
											<button
												type="button"
												className={cn('btn-step btn-warning-confirm px-2', FOCUS_RING)}
												onClick={(e) => {
													e.stopPropagation();
													setRatingType(confirmRatingChange);
												}}
											>
												Proceed
											</button>
											<button
												type="button"
												className={cn('btn-step px-2 ms-2', FOCUS_RING)}
												onClick={(e) => {
													e.stopPropagation();
													setConfirmRatingChange(null);
												}}
											>
												Cancel
											</button>
										</div>
									</div>
								)}

								{isRatedTrait && !isPlay && (
									<div className="editor-button-group">
										{RATING_TYPES.map((rt) => (
											<button
												key={`rating-type-${rt}`}
												type="button"
												className={cn('editor-group-btn', ratingType === rt && 'active', FOCUS_RING)}
												aria-pressed={ratingType === rt}
												onClick={(e) => {
													e.stopPropagation();
													requestRatingType(rt);
												}}
											>
												{rt}
											</button>
										))}
									</div>
								)}

								{ratingType === 'Die' && !isPlay ? (
									<div className="rating-scale-container editor-rating-chips">
										<div className={cn('rating-scale-chips', shouldShowTrackOut && 'has-out-chip')}>
											{dieRange.map((val) => {
												const active = isDieActiveOf(trait, val) && !isOut;
												return (
													<button
														key={`rating-die-${val}`}
														type="button"
														className={cn('rating-scale-chip', active && 'active', FOCUS_RING)}
														aria-pressed={active}
														aria-label={`${active ? 'Clear d' : 'Set d'}${val}`}
														title={`${isDieActiveOf(trait, val) ? 'Clear d' : 'Set d'}${val}`}
														onClick={(e) => {
															e.stopPropagation();
															toggleTraitValue(val);
														}}
													>
														<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(val, active) }} />
													</button>
												);
											})}
											{shouldShowTrackOut && (
												<button
													type="button"
													className={cn('rating-scale-chip rating-scale-chip-out', isOut && 'active', FOCUS_RING)}
													aria-pressed={isOut}
													onClick={(e) => {
														e.stopPropagation();
														toggleOutValue();
													}}
													title="Out"
												>
													<span className="chip-label chip-out-label">{outLabel}</span>
												</button>
											)}
										</div>
									</div>
								) : ratingType === 'Die' && isPlay ? (
									<div className="die-rating-stepper">
										<button
											type="button"
											className={cn('btn-step', FOCUS_RING)}
											disabled={singleDieStepPrev === null}
											onClick={(e) => {
												e.stopPropagation();
												stepSingleDieDown();
											}}
											title="Step down"
											aria-label="Step down"
										>
											-
										</button>
										<div className="die-rating-current">
											{isOut ? (
												<span className="out-badge active">{outLabel}</span>
											) : (
												<>
													<span
														dangerouslySetInnerHTML={{
															__html: getDieDisplayValue(firstDieOf(trait), firstDieOf(trait) > 0),
														}}
													/>
													<span className="die-rating-text">d{firstDieOf(trait)}</span>
												</>
											)}
										</div>
										<button
											type="button"
											className={cn('btn-step', FOCUS_RING)}
											disabled={singleDieStepNext === null}
											onClick={(e) => {
												e.stopPropagation();
												stepSingleDieUp();
											}}
											title="Step up"
											aria-label="Step up"
										>
											+
										</button>
										{firstDieOf(trait) > 0 && (
											<button
												type="button"
												className={cn('btn-unset-rating', FOCUS_RING)}
												onClick={(e) => {
													e.stopPropagation();
													withClonedNode(({ nextTrait }) => {
														setRatingDie(nextTrait, null);
													});
												}}
												title="Clear rating"
												aria-label="Clear rating"
											>
												<X className="size-[1em]" aria-hidden="true" />
											</button>
										)}
									</div>
								) : ratingType === 'Dice' ? (
									<div className="editor-multidie-container">
										<div className="editor-die-steppers">
											{dieRange.map((size) => {
												const count = getDieCount(size);
												return (
													<div key={`stepper-${size}`} className={cn('die-stepper-item', count > 0 && 'active')}>
														<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size, count > 0) }} />
														<div className="stepper-controls">
															<button
																type="button"
																className={cn('btn-step', FOCUS_RING)}
																disabled={count === 0 || (isPlay && dice.length <= 1)}
																aria-label={`Remove d${size}`}
																title={`Remove d${size}`}
																onClick={(e) => {
																	e.stopPropagation();
																	removeDieFromTrait(size);
																}}
															>
																-
															</button>
															<span className="stepper-count">{count}</span>
															<button
																type="button"
																className={cn('btn-step', FOCUS_RING)}
																aria-label={`Add d${size}`}
																title={`Add d${size}`}
																onClick={(e) => {
																	e.stopPropagation();
																	addDieToTrait(size);
																}}
															>
																+
															</button>
														</div>
													</div>
												);
											})}
										</div>

										{dice.length > 0 && (
											<div className="multidie-active-list">
												<span className="sub-label">Pool ({dice.length})</span>
												<div className="multidie-chips">
													{dice.map((dieSize, dIdx) => (
														<div key={dIdx} className="multidie-chip">
															<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(dieSize, true) }} />
															{isPlay ? (
																<>
																	<button
																		type="button"
																		className={cn('btn-step-play', FOCUS_RING)}
																		disabled={getDieStepPrev(dieSize) === null}
																		onClick={(e) => {
																			e.stopPropagation();
																			stepDownDieAtIndexAlongRange(dIdx);
																		}}
																		title="Step down"
																		aria-label="Step down"
																	>
																		-
																	</button>
																	<button
																		type="button"
																		className={cn('btn-step-play', FOCUS_RING)}
																		disabled={getDieStepNext(dieSize) === null}
																		onClick={(e) => {
																			e.stopPropagation();
																			stepUpDieAtIndexAlongRange(dIdx);
																		}}
																		title="Step up"
																		aria-label="Step up"
																	>
																		+
																	</button>
																	{dice.length > 1 && (
																		<button
																			type="button"
																			className={cn('btn-remove-die', FOCUS_RING)}
																			onClick={(e) => {
																				e.stopPropagation();
																				removeDieAtIndex(dIdx);
																			}}
																			title="Remove die"
																			aria-label="Remove die"
																		>
																			×
																		</button>
																	)}
																</>
															) : (
																<>
																	<button
																		type="button"
																		className={cn('btn-step-down', FOCUS_RING)}
																		onClick={(e) => {
																			e.stopPropagation();
																			stepDownDieAtIndex(dIdx);
																		}}
																		title="Step down die size"
																		aria-label="Step down die size"
																	>
																		-2
																	</button>
																	<button
																		type="button"
																		className={cn('btn-remove-die', FOCUS_RING)}
																		onClick={(e) => {
																			e.stopPropagation();
																			removeDieAtIndex(dIdx);
																		}}
																		title="Remove die"
																		aria-label="Remove die"
																	>
																		×
																	</button>
																</>
															)}
														</div>
													))}
												</div>
											</div>
										)}
									</div>
								) : ratingType === 'Counter' ? (
									<div>
										{!isPlay ? (
											<div className="editor-row-inline flex-wrap">
												<div className="flex-1 min-w-5rem">
													<label htmlFor={`trait-${traitID}-counter-number`} className="editor-sub-label">
														Count
													</label>
													<NumberStepper
														id={`trait-${traitID}-counter-number`}
														name="counterNumber"
														size="sm"
														ariaLabel="Count"
														decreaseLabel="Decrease counter"
														increaseLabel="Increase counter"
														min={bounds[0]}
														max={bounds[1]}
														value={counterNumber}
														onChange={(next) => setCounterNumber(next)}
													/>
												</div>
												<div className="flex-1 min-w-4rem">
													<label htmlFor={`trait-${traitID}-counter-min`} className="editor-sub-label">
														Min
													</label>
													<input
														type="number"
														id={`trait-${traitID}-counter-min`}
														name="counterMin"
														value={counterMinDraft}
														onChange={(e) => setCounterMinDraft(e.target.value)}
														onBlur={(e) => {
															if (skipCounterMinBlurRef.current) {
																skipCounterMinBlurRef.current = false;
																return;
															}
															const trimmed = counterMinDraft.trim();
															const parsed = Number(trimmed);
															if (!trimmed || !Number.isFinite(parsed)) {
																setCounterMinDraft(String(bounds[0]));
																return;
															}
															commitCounterBound(0, e.nativeEvent);
															setCounterMinDraft(String(Math.floor(parsed)));
														}}
														onKeyDown={(e) => {
															if (e.key !== 'Enter') return;
															e.preventDefault();
															const trimmed = counterMinDraft.trim();
															const parsed = Number(trimmed);
															if (!trimmed || !Number.isFinite(parsed)) {
																setCounterMinDraft(String(bounds[0]));
																e.currentTarget.blur();
																return;
															}
															skipCounterMinBlurRef.current = document.activeElement === e.currentTarget;
															commitCounterBound(0, e.nativeEvent);
															setCounterMinDraft(String(Math.floor(parsed)));
														}}
														inputMode="numeric"
														className={cn('w-full', FOCUS_RING)}
													/>
												</div>
												<div className="flex-1 min-w-4rem">
													<label htmlFor={`trait-${traitID}-counter-max`} className="editor-sub-label">
														Max
													</label>
													<input
														type="number"
														id={`trait-${traitID}-counter-max`}
														name="counterMax"
														value={counterMaxDraft}
														onChange={(e) => setCounterMaxDraft(e.target.value)}
														onBlur={(e) => {
															if (skipCounterMaxBlurRef.current) {
																skipCounterMaxBlurRef.current = false;
																return;
															}
															const trimmed = counterMaxDraft.trim();
															const parsed = Number(trimmed);
															if (!trimmed || !Number.isFinite(parsed)) {
																setCounterMaxDraft(String(bounds[1]));
																return;
															}
															commitCounterBound(1, e.nativeEvent);
															setCounterMaxDraft(String(Math.floor(parsed)));
														}}
														onKeyDown={(e) => {
															if (e.key !== 'Enter') return;
															e.preventDefault();
															const trimmed = counterMaxDraft.trim();
															const parsed = Number(trimmed);
															if (!trimmed || !Number.isFinite(parsed)) {
																setCounterMaxDraft(String(bounds[1]));
																e.currentTarget.blur();
																return;
															}
															skipCounterMaxBlurRef.current = document.activeElement === e.currentTarget;
															commitCounterBound(1, e.nativeEvent);
															setCounterMaxDraft(String(Math.floor(parsed)));
														}}
														inputMode="numeric"
														className={cn('w-full', FOCUS_RING)}
													/>
												</div>
											</div>
										) : (
											<div className="num-stepper">
												<button
													type="button"
													className={cn('btn-step', FOCUS_RING)}
													disabled={counterNumber <= bounds[0]}
													onClick={(e) => {
														e.stopPropagation();
														stepCounterDown();
													}}
													title="Decrease count"
													aria-label="Decrease count"
												>
													-
												</button>
												<span className="stepper-count">{counterNumber}</span>
												<button
													type="button"
													className={cn('btn-step', FOCUS_RING)}
													disabled={counterNumber >= bounds[1]}
													onClick={(e) => {
														e.stopPropagation();
														stepCounterUp();
													}}
													title="Increase count"
													aria-label="Increase count"
												>
													+
												</button>
											</div>
										)}
									</div>
								) : ratingType === 'Pip' ? (
									<div>
										<div className="pip-editor-row">
											<div className="pip-editor-bubbles" role="group" aria-label="Pips">
												{Array.from({ length: pipBubbleCount }, (_, idx) => {
													const bubbleIndex = idx + 1;
													const filled = pipBubbleAt(idx);
													return (
														<div
															key={`pip-${bubbleIndex}`}
															className={cn('pip-bubble-wrap', FOCUS_RING)}
															tabIndex={0}
															role="checkbox"
															aria-checked={filled ? 'true' : 'false'}
															aria-label={`Pip ${bubbleIndex}`}
															onKeyDown={(e) => {
																if (e.key === 'Enter' || e.key === ' ') {
																	e.preventDefault();
																	togglePipBubble(idx);
																}
															}}
															onClick={(e) => {
																e.stopPropagation();
																togglePipBubble(idx);
															}}
															title={filled ? 'Unfill bubble' : 'Fill bubble'}
														>
															<div className={cn('pip-bubble', filled && 'filled')} />
														</div>
													);
												})}
												{pipBubbleCount === 0 && <span className="pip-editor-count">No bubbles</span>}
											</div>
											{!isPlay && (
												<div className="num-stepper pip-count-stepper">
													<button
														type="button"
														className={cn('btn-step', FOCUS_RING)}
														onClick={(e) => {
															e.stopPropagation();
															setPipBubbleCount(pipBubbleCount - 1);
														}}
														disabled={pipBubbleCount <= 1}
														title="Fewer bubbles"
														aria-label="Fewer bubbles"
													>
														-
													</button>
													<input
														type="number"
														id={`trait-${traitID}-pip-count`}
														name="pipBubbleCount"
														min={1}
														max={100}
														value={pipBubbleCountDraft}
														onChange={(e) => setPipBubbleCountDraft(e.target.value)}
														onBlur={(e) => {
															if (skipPipBubbleBlurRef.current) {
																skipPipBubbleBlurRef.current = false;
																return;
															}
															const trimmed = pipBubbleCountDraft.trim();
															const parsed = Number(trimmed);
															if (!trimmed || !Number.isFinite(parsed)) {
																setPipBubbleCountDraft(String(pipBubbleCount));
																return;
															}
															commitPipBubbleCount(e.nativeEvent);
															setPipBubbleCountDraft(String(Math.max(1, Math.min(100, Math.floor(parsed) || 1))));
														}}
														onKeyDown={(e) => {
															if (e.key !== 'Enter') return;
															e.preventDefault();
															const trimmed = pipBubbleCountDraft.trim();
															const parsed = Number(trimmed);
															if (!trimmed || !Number.isFinite(parsed)) {
																setPipBubbleCountDraft(String(pipBubbleCount));
																e.currentTarget.blur();
																return;
															}
															skipPipBubbleBlurRef.current = document.activeElement === e.currentTarget;
															commitPipBubbleCount(e.nativeEvent);
															setPipBubbleCountDraft(String(Math.max(1, Math.min(100, Math.floor(parsed) || 1))));
														}}
														inputMode="numeric"
														aria-label="Bubble count"
														className={cn('editor-input-short', FOCUS_RING)}
													/>
													<button
														type="button"
														className={cn('btn-step', FOCUS_RING)}
														onClick={(e) => {
															e.stopPropagation();
															setPipBubbleCount(pipBubbleCount + 1);
														}}
														title="More bubbles"
														aria-label="More bubbles"
													>
														+
													</button>
												</div>
											)}
										</div>
									</div>
								) : null}
							</div>
						)}

						{(!isPlay || childSubtraits.length > 0) && (
							<div className="editor-field">
								<div className="editor-label">Subtraits</div>

								{childSubtraits.length > 0 && (
									<div className="editor-subtrait-list">
										{childSubtraits.map((item, itemIdx) => (
											<div key={`child-sub-${item.idx}-${itemIdx}`} className="editor-subtrait-row">
												<button
													type="button"
													className={cn('editor-subtrait-drill', FOCUS_RING)}
													onClick={(e) => {
														e.stopPropagation();
														openChildSubtrait(item);
													}}
													title={`${isPlay ? 'Inspect ' : 'Edit '}${item.label}`}
												>
													<span className="editor-subtrait-name">{item.label}</span>
													<span className="editor-subtrait-meta">
														<span className="editor-subtrait-badge">{item.summary}</span>
														<ChevronRight className="size-[1em] editor-subtrait-chevron" aria-hidden="true" />
													</span>
												</button>
												{!isPlay && (
													<button
														type="button"
														className={cn('editor-subtrait-delete', FOCUS_RING)}
														onClick={(e) => {
															e.stopPropagation();
															removeSubtrait(item);
														}}
														title={`Delete ${item.label}`}
														aria-label={`Delete ${item.label}`}
													>
														<Trash2 className="size-[1em]" aria-hidden="true" />
													</button>
												)}
											</div>
										))}
									</div>
								)}

								{!isPlay && (
									<div className="editor-button-container">
										<div className="editor-button-container-inner">
											<button
												type="button"
												className={cn('editor-button', FOCUS_RING)}
												disabled={!canCreateSubtrait}
												title={canCreateSubtrait ? 'Create subtrait' : 'Maximum subtrait depth (3 levels) reached'}
												onClick={(e) => {
													e.stopPropagation();
													addSubtrait();
												}}
											>
												<span>
													<Plus className="size-[1em]" aria-hidden="true" /> Create subtrait
												</span>
											</button>
										</div>
									</div>
								)}

								{!isPlay && canCreateSubtrait && (
									<div className="sfx-quick-row">
										<button
											type="button"
											className={cn('sfx-quick-btn', FOCUS_RING)}
											onClick={(e) => {
												e.stopPropagation();
												addHinderSfx();
											}}
										>
											+ Hinder
										</button>
										<button
											type="button"
											className={cn('sfx-quick-btn', FOCUS_RING)}
											onClick={(e) => {
												e.stopPropagation();
												addLimitChild();
											}}
										>
											+ Limit
										</button>
										<button
											type="button"
											className={cn('sfx-quick-btn', FOCUS_RING)}
											aria-expanded={isSfxBuilderOpen}
											onClick={(e) => {
												e.stopPropagation();
												setIsSfxBuilderOpen((prev) => !prev);
											}}
										>
											{isSfxBuilderOpen ? 'Close SFX Builder' : 'Build SFX'}
										</button>
									</div>
								)}

								{!isPlay && canCreateSubtrait && isSfxBuilderOpen && (
									<div className="sfx-builder-card">
										<div className="editor-field">
											<label className="editor-sub-label" htmlFor="sfx-builder-name">
												SFX Name
											</label>
											<input
												id="sfx-builder-name"
												type="text"
												className={FOCUS_RING}
												value={sfxBuilderName}
												onChange={(e) => setSfxBuilderName(e.target.value)}
												placeholder="Custom SFX name"
												onClick={(e) => e.stopPropagation()}
											/>
										</div>
										<div className="editor-grid-2">
											<div className="editor-field">
												<label className="editor-sub-label" htmlFor="sfx-builder-cost">
													Cost
												</label>
												<select
													id="sfx-builder-cost"
													className={FOCUS_RING}
													value={sfxBuilderCost}
													onChange={(e) => setSfxBuilderCost(e.target.value)}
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
												<label className="editor-sub-label" htmlFor="sfx-builder-benefit">
													Benefit
												</label>
												<select
													id="sfx-builder-benefit"
													className={FOCUS_RING}
													value={sfxBuilderBenefit}
													onChange={(e) => setSfxBuilderBenefit(e.target.value)}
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
											<label className="editor-sub-label" htmlFor="sfx-builder-cond">
												Condition
											</label>
											<input
												id="sfx-builder-cond"
												type="text"
												className={FOCUS_RING}
												value={sfxBuilderCondition}
												onChange={(e) => setSfxBuilderCondition(e.target.value)}
												placeholder="Optional trigger"
												onClick={(e) => e.stopPropagation()}
											/>
										</div>
										<p className="sfx-builder-preview">{sfxBuilderPreview}</p>
										<button
											type="button"
											className={cn('editor-button', FOCUS_RING)}
											onClick={(e) => {
												e.stopPropagation();
												submitComposedSfx();
											}}
										>
											<span>
												<Plus className="size-[1em]" aria-hidden="true" /> Add SFX
											</span>
										</button>
									</div>
								)}
							</div>
						)}

						{(!isPlay || canDeleteInPlay || Boolean(traitRef)) && (
							<div className="editor-field trait-curiosity-edge-field">
								{!isPlay || canDeleteInPlay ? (
									<label className="editor-label" htmlFor={traitCuriositySelectId}>
										Curiosity
									</label>
								) : (
									<div className="editor-label">Curiosity</div>
								)}
								<div className="trait-curiosity-edge-row">
									<button
										type="button"
										className={cn('btn-curiosity-explore', FOCUS_RING)}
										aria-label={
											linkedCuriosity ? `Explore ${linkedCuriosity.name || 'Unnamed'}` : 'Explore as Curiosity'
										}
										onClick={(e) => {
											e.stopPropagation();
											exploreTraitAsCuriosity();
										}}
									>
										<Lightbulb className="size-[1em]" aria-hidden="true" />
										<span>{linkedCuriosity ? `Explore ${linkedCuriosity.name || 'Unnamed'}` : 'Explore'}</span>
									</button>

									{traitRef && (!isPlay || canDeleteInPlay) && (
										<button
											type="button"
											className={cn('btn-curiosity-unlink', FOCUS_RING)}
											title="Unlink curiosity"
											aria-label="Unlink curiosity"
											onClick={(e) => {
												e.stopPropagation();
												setTraitRef('');
											}}
										>
											<X className="size-[1em]" aria-hidden="true" />
											<span>Unlink</span>
										</button>
									)}

									{(!isPlay || canDeleteInPlay) && (
										<select
											id={traitCuriositySelectId}
											className={cn('editor-select trait-curiosity-select', FOCUS_RING)}
											value={traitRef}
											onChange={(e) => setTraitRef(e.target.value)}
										>
											<option value="">{traitRef ? 'Unlink' : 'Link existing'}</option>
											{graph.linkableCuriosities.map((c) => (
												<option key={`tr-cur-${c.id}`} value={c.id}>
													{c.name || 'Unnamed'}
												</option>
											))}
										</select>
									)}
								</div>
							</div>
						)}

						{!isPlay && (
							<>
								<Separator decorative className="my-2 opacity-75" />
								<details
									className="editor-group"
									open={advancedOpen}
									onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>Advanced</summary>

									{isRatedTrait &&
										(ratingType === 'Die' || ratingType === 'Dice') &&
										!isListStyle &&
										!isLabeledPipsSet &&
										!hideUnratedSetDie && (
											<div className="editor-field">
												<div className="editor-label">Range{isRangeInherited ? ' · inherited' : ''}</div>
												<div className="rating-scale-container">
													<div className="rating-scale-chips">
														{[4, 6, 8, 10, 12].map((size) => (
															<button
																key={`range-${size}`}
																type="button"
																className={cn('rating-scale-chip', isRangeIncluded(size) && 'active', FOCUS_RING)}
																onClick={(e) => {
																	e.stopPropagation();
																	toggleRangeOption(size);
																}}
																title={`${isRangeIncluded(size) ? 'Exclude d' : 'Include d'}${size}`}
															>
																<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size) }} />
																<span className="chip-label">d{size}</span>
															</button>
														))}
														<button
															type="button"
															className={cn(
																'rating-scale-chip rating-scale-chip-out',
																ratingHasOut && 'active',
																FOCUS_RING,
															)}
															onClick={(e) => {
																e.stopPropagation();
																setRatingHasOut(!ratingHasOut);
															}}
															title={`${ratingHasOut ? 'Disable' : 'Enable'} Out marker`}
														>
															<span className="chip-label chip-out-label">OUT</span>
														</button>
													</div>
												</div>
											</div>
										)}

									{isRatedTrait && !isListStyle && !isLabeledPipsSet && (
										<div className="editor-field">
											<div className="editor-label">Options</div>
											<div className="editor-row-inline flex-wrap">
												<div className="editor-checkbox-row">
													<input
														type="checkbox"
														id={`trait-${traitID}-pool`}
														checked={traitPool}
														onChange={(e) => setTraitPool(e.target.checked)}
													/>
													<label
														htmlFor={`trait-${traitID}-pool`}
														title="Adding the trait stages its whole array of available dice"
													>
														Pool
													</label>
												</div>
												<div className="editor-checkbox-row">
													<input
														type="checkbox"
														id={`trait-${traitID}-spendable`}
														checked={traitSpendable}
														onChange={(e) => setTraitSpendable(e.target.checked)}
													/>
													<label htmlFor={`trait-${traitID}-spendable`}>Spendable</label>
												</div>
												<div className="editor-checkbox-row">
													<input
														type="checkbox"
														id={`trait-${traitID}-editable-sheet`}
														checked={editableOnSheet}
														onChange={(e) => setEditableOnSheet(e.target.checked)}
													/>
													<label
														htmlFor={`trait-${traitID}-editable-sheet`}
														title="Allow this trait or its detail/text to be edited directly on the sheet in play/edit mode"
													>
														Editable on sheet
													</label>
												</div>
											</div>
											{hitchesDiffers && (
												<div className="editor-toggles mt-sm">
													<div>
														<label htmlFor={`trait-${traitID}-hitches`}>Hitches</label>
													</div>
													<div>
														<input
															type="number"
															id={`trait-${traitID}-hitches`}
															name="traitHitches"
															min={0}
															max={12}
															value={traitHitches}
															onChange={(e) => setTraitHitches(e.target.value)}
															className={cn('editor-input-short', FOCUS_RING)}
														/>
													</div>
												</div>
											)}
											<div className="editor-toggles mt-sm">
												<div>
													<label htmlFor={`trait-${traitID}-keeps-extra`}>Keeps Extra</label>
												</div>
												<div>
													<input
														type="number"
														id={`trait-${traitID}-keeps-extra`}
														name="traitKeepsExtra"
														min={0}
														max={4}
														value={traitKeepsExtra}
														onChange={(e) => setTraitKeepsExtra(Number(e.target.value) || 0)}
														className={cn('editor-input-short', FOCUS_RING)}
													/>
												</div>
											</div>
											<div className="editor-toggles mt-sm">
												<div>
													<label htmlFor={`trait-${traitID}-pp-delta`}>PP Delta</label>
												</div>
												<div>
													<input
														type="number"
														id={`trait-${traitID}-pp-delta`}
														name="traitPpDelta"
														min={-5}
														max={5}
														value={traitPpDelta}
														onChange={(e) => setTraitPpDelta(Number(e.target.value) || 0)}
														className={cn('editor-input-short', FOCUS_RING)}
													/>
												</div>
											</div>
										</div>
									)}

									<div className="editor-field">
										<div className="name-heading-row">
											<label>Visibility</label>
											<VisibilityEye
												state={traitVisibility}
												onToggle={() => setTraitVisibility(nextVisibility(traitVisibility))}
											/>
										</div>
									</div>

									<div className="editor-field">
										<TagEditor
											value={traitTags}
											inputId={`trait-tags-${traitSetID}-${traitID}${
												subtraitID !== null && subtraitID !== undefined ? `-${subtraitID}` : ''
											}`}
											label="Tags"
											onChange={(nextTags) => setProperty('tags', nextTags)}
										/>
									</div>

									{(hasSfxChildren || hasBadge) && (
										<div className="editor-field">
											<div className="editor-label">Badge</div>
											<div className="editor-row-inline flex-wrap mb-sm">
												<div className="flex-1 min-w-8rem">
													<label htmlFor={`trait-${traitSetID}-${traitID}-badge-text`} className="editor-sub-label">
														Text
													</label>
													<input
														id={`trait-${traitSetID}-${traitID}-badge-text`}
														type="text"
														className={FOCUS_RING}
														value={badgeValue('text')}
														onChange={(e) => setBadgeValue('text', e.target.value)}
														placeholder={badgeValue('text') || 'Badge'}
													/>
												</div>
												<div className="min-w-7rem">
													<label htmlFor={`trait-${traitSetID}-${traitID}-badge-shape`} className="editor-sub-label">
														Shape
													</label>
													<select
														id={`trait-${traitSetID}-${traitID}-badge-shape`}
														className={FOCUS_RING}
														value={badgeValue('shape') || 'vertical-bar'}
														onChange={(e) => setBadgeValue('shape', e.target.value)}
													>
														<option value="vertical-bar">Vertical bar</option>
														<option value="pill">Pill</option>
														<option value="square">Square</option>
														<option value="chamfer">Chamfer</option>
													</select>
												</div>
												<div className="w-full">
													<div className="editor-sub-label">Color</div>
													<ColorPicker
														compact
														allowCustom={false}
														showSwatches={false}
														value={badgeValue('color') || 'black'}
														inputId={`trait-${traitSetID}-${traitID}-badge-color`}
														label="Badge Color"
														tokens={badgeColorTokens}
														onChange={(val) => setBadgeValue('color', val)}
													/>
												</div>
												<div className="flex-1 min-w-8rem">
													<label htmlFor={`trait-${traitSetID}-${traitID}-badge-icon`} className="editor-sub-label">
														Icon
													</label>
													<input
														id={`trait-${traitSetID}-${traitID}-badge-icon`}
														type="text"
														className={FOCUS_RING}
														value={badgeValue('icon')}
														onChange={(e) => setBadgeValue('icon', e.target.value)}
														placeholder="fa-bolt"
													/>
												</div>
											</div>
											{hasSfxChildren && (
												<div className="mb-sm">
													<label htmlFor={`trait-${traitSetID}-${traitID}-badge-prefix`} className="editor-sub-label">
														Prefix
													</label>
													<input
														id={`trait-${traitSetID}-${traitID}-badge-prefix`}
														type="text"
														className={FOCUS_RING}
														value={prefixValue}
														onChange={(e) => setPrefixValue(e.target.value)}
														placeholder={prefixValue}
													/>
												</div>
											)}
										</div>
									)}
								</details>
							</>
						)}
					</div>
				</div>
			</div>
		</aside>
	);
}

export default TraitEditor;

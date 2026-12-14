import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ChangeEvent as ReactChangeEvent,
	type ReactNode,
} from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import { buildParts, parsePct } from '@engine/sheet-grid.ts';
import {
	DIE_LADDER,
	getView,
	ensureView,
	isNameSet,
	getRating,
	preserveInheritedTraitTypes,
	ratingDice,
	resolveRating,
	setRatingDie,
	resolveVisibility,
	nextVisibility,
	resolveSetPillar,
	resolveSubtraitNoun,
	resolvePpDelta,
	type Character,
	type Trait,
	type TraitSet,
	type SheetTemplate,
	type CharacterCurioCustom,
	type PipsConfig,
	type Visibility,
} from '@engine/model.ts';
import { FLEX_BODIES, useTraitSetParts, resolveBranchShares } from './useTraitSetParts.ts';
import { useTraitSetFrame, type MutableFrameConfig } from './useTraitSetFrame.ts';
import { useToast } from './useToast.tsx';

export { resolveBranchShares };

export interface SetSubtraitItem {
	idx: number;
	sub: Trait;
	label: string;
	summary: string;
}

export interface TraitSetEditorProps {
	character: Character;
	traitSetID: number;
	open?: boolean;
	viewY?: number | null;
	sheetTemplates?: SheetTemplate[] | null;
	onSelectElement: (selector: Array<string | number>) => void;
	onUpdateCharacter: (character: Character) => void;
	onRemoveTraitSet: (traitSetID: number) => void;
}

const STYLE_OPTIONS = [
	{ id: 'default', label: 'Default' },
	{ id: 'portrait-ring', label: 'Portrait Ring' },
	{ id: 'two-columns-compact', label: 'Compact Columns' },
	{ id: 'two-columns-detailed', label: 'Detailed Columns' },
	{ id: 'pill-grid', label: 'Pill Grid' },
	{ id: 'pool-rows', label: 'Pool Rows' },
	{ id: 'dice-count', label: 'Dice Count' },
	{ id: 'subtrait-columns', label: 'Subtrait Columns' },
	{ id: 'die-rows', label: 'Die Rows' },
	{ id: 'die-track', label: 'Die Track' },
	{ id: 'list', label: 'List' },
	{ id: 'image', label: 'Image' },
	{ id: 'pips', label: 'Pips' },
	{ id: 'curiosity', label: 'Curiosity' },
];

export function useTraitSetEditorState(props: TraitSetEditorProps) {
	const propsRef = useRef(props);
	propsRef.current = props;

	const { showToast } = useToast();
	const showToastRef = useRef(showToast);
	showToastRef.current = showToast;

	const rootElRef = useRef<HTMLElement | null>(null);
	const inputNameRef = useRef<HTMLInputElement | null>(null);
	const imageFileInputRef = useRef<HTMLInputElement | null>(null);

	const [scrollPosition, setScrollPosition] = useState('none');
	const [anchorPosition, setAnchorPosition] = useState('top');
	const anchorPositionRef = useRef(anchorPosition);
	anchorPositionRef.current = anchorPosition;

	const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
	const [uploadError, setUploadError] = useState('');
	const [presetSaved, setPresetSaved] = useState(false);
	const presetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	// Live drag preview for the row miniature: the miniature writes the
	// box as it moves and commits on release. Cleared on set switch so
	// no stale box survives.
	const [partPreview, setPartPreview] = useState<{
		key: string;
		left: number;
		width: number;
		top: number;
		height: number;
	} | null>(null);

	const character = props.character;
	const traitSetID = props.traitSetID;
	const traitSet: TraitSet | null = character?.traitSets?.[traitSetID] || null;

	const withClonedSet = useCallback((fn: (nextChar: Character, nextSet: TraitSet, sIdx: number) => boolean | void) => {
		const p = propsRef.current;
		const sIdx = p.traitSetID;
		if (!p.character?.traitSets?.[sIdx]) return;
		const nextChar = structuredClone(p.character);
		const nextSet = nextChar.traitSets[sIdx];
		if (!nextSet) return;
		const res = fn(nextChar, nextSet, sIdx);
		if (res !== false) {
			propsRef.current = { ...p, character: nextChar };
			p.onUpdateCharacter(nextChar);
		}
	}, []);

	const updateCharacter = useCallback((nextChar?: Character) => {
		if (!nextChar) return;
		propsRef.current = { ...propsRef.current, character: nextChar };
		propsRef.current.onUpdateCharacter(nextChar);
	}, []);

	const commitCharacter = useCallback(() => {
		const nextChar = structuredClone(propsRef.current.character);
		propsRef.current = { ...propsRef.current, character: nextChar };
		propsRef.current.onUpdateCharacter(nextChar);
	}, []);

	const selectElement = useCallback((selector: Array<string | number>) => {
		propsRef.current.onSelectElement(selector);
	}, []);

	const targetValue = useCallback(
		(event: Event | ReactChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>): string => {
			const el = event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
			return el?.value ?? '';
		},
		[],
	);

	const setProperty = useCallback(
		<K extends keyof TraitSet>(key: K, value: TraitSet[K]) => {
			withClonedSet((_nextChar, nextSet) => {
				nextSet[key] = value;
			});
		},
		[withClonedSet],
	);

	const setCustomProperty = useCallback(
		(key: string, value: unknown) => {
			withClonedSet((_nextChar, nextSet) => {
				ensureView(nextSet)[key] = value;
			});
		},
		[withClonedSet],
	);

	const name = traitSet?.name ?? '';
	const setName = useCallback((v: string) => setProperty('name', v), [setProperty]);

	const description = traitSet?.description ?? '';
	const setDescription = useCallback((v: string) => setProperty('description', v), [setProperty]);

	const tags = useMemo<string[]>(() => (Array.isArray(traitSet?.tags) ? traitSet.tags : []), [traitSet?.tags]);
	const setTags = useCallback((v: string[]) => setProperty('tags', v), [setProperty]);

	const noun = traitSet?.noun ?? '';
	const setNoun = useCallback((v: string) => setProperty('noun', v), [setProperty]);

	const plural = useMemo(() => {
		const stored = traitSet?.plural;
		if (stored !== undefined && stored !== null && stored !== '') return stored;
		const singular = traitSet?.noun;
		return singular && singular.length ? singular + 's' : '';
	}, [traitSet?.plural, traitSet?.noun]);
	const setPlural = useCallback((v: string) => setProperty('plural', v), [setProperty]);

	const setEditableOnSheet = Boolean(getView(traitSet)?.editableOnSheet);
	const setSetEditableOnSheet = useCallback(
		(v: boolean) => {
			withClonedSet((_nextChar, nextSet) => {
				const view = ensureView(nextSet);
				if (v) view.editableOnSheet = true;
				else delete view.editableOnSheet;
			});
		},
		[withClonedSet],
	);

	const styleBody = useMemo(() => {
		const view = getView(traitSet);
		const body = view?.style?.body;
		if (body === 'portrait-ring') {
			return 'portrait-ring';
		}
		return body || 'default';
	}, [traitSet]);

	const isName = useMemo(() => isNameSet(traitSet), [traitSet]);

	const isFullWidthSpan = useMemo(() => {
		const place = getView(traitSet)?.place;
		if (!place || typeof place !== 'object' || Array.isArray(place)) return true;
		const w = parsePct((place as unknown as Record<string, unknown>).width);
		return w === null || w >= 99.9;
	}, [traitSet]);

	const ratingLadder = useMemo(() => characterCurioFunctions.getTraitSetRatings(traitSet), [traitSet]);
	const setRatingLadder = useCallback(
		(scale: number[]) => {
			setCustomProperty('ratingLadder', scale);
		},
		[setCustomProperty],
	);

	const trackLabel = useMemo(() => {
		const labels = getView(traitSet)?.labels;
		if (labels && typeof labels.track === 'string') return labels.track;
		return characterCurioFunctions.getTrackLabel(traitSet);
	}, [traitSet]);

	const setTrackLabel = useCallback(
		(val: string) => {
			withClonedSet((_nextChar, nextSet) => {
				const view = ensureView(nextSet);
				const prev = getView(nextSet)?.labels?.track ?? characterCurioFunctions.getTrackLabel(nextSet);
				if (!view.labels || typeof view.labels !== 'object') view.labels = {};
				if (typeof val === 'string') view.labels.track = val;
				else delete view.labels.track;
				const next = typeof val === 'string' ? val : '';
				if (prev.length > 0 && next.length > 0 && next !== prev && Array.isArray(nextSet.traits)) {
					nextSet.traits.forEach((tr) => {
						if (!tr || typeof tr !== 'object' || !Array.isArray(tr.traits)) return;
						const hit = tr.traits.findIndex((st) => st && typeof st === 'object' && st.name === prev);
						if (hit === -1) return;
						const occupied = tr.traits.some((st) => st && typeof st === 'object' && st.name === next);
						if (!occupied) tr.traits[hit].name = next;
					});
				}
			});
		},
		[withClonedSet],
	);

	const partsHaveTrack = useCallback(() => {
		return characterCurioFunctions.hasTrackPart(propsRef.current.character?.traitSets?.[propsRef.current.traitSetID]);
	}, []);

	const isRingFrameCurrent = useCallback(() => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID] || null;
		const f = getView(ts)?.frame;
		return Boolean(
			f &&
			typeof f === 'object' &&
			((f as { array?: unknown }).array === 'ring' || (f as { array?: unknown }).array === 'arc'),
		);
	}, []);

	const currentPartRatingPlacement = useCallback((): 'inline' | 'above' | 'below' | 'none' => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID] || null;
		const rawParts = getView(ts)?.parts;
		if (rawParts && typeof rawParts === 'object') {
			if (isRingFrameCurrent()) {
				const raw = rawParts as Record<string, { top?: unknown }>;
				if (
					raw.name &&
					raw.rating &&
					raw.trackLabel &&
					raw.track &&
					Number(raw.name.top || 0) === 0 &&
					Number(raw.rating.top || 0) === 0
				) {
					return 'below';
				}
			}
			const cells = rawParts as Record<string, { top?: unknown }>;
			if (!cells.rating) return 'none';
			const rTop = Number(cells.rating.top) || 0;
			const nTop = cells.name ? Number(cells.name.top) || 0 : 0;
			if (rTop === 0 && nTop === 0) return 'inline';
			if (rTop === 0) return 'above';
			return 'below';
		}
		if (isRingFrameCurrent() && partsHaveTrack()) return 'below';
		return 'inline';
	}, [isRingFrameCurrent, partsHaveTrack]);

	const partsSpecRef = useRef<() => Parameters<typeof buildParts>[0]>(() => ({
		rating: 'inline',
		ratingDice: 5,
		trackDice: 0,
		description: false,
		block: false,
		subtraits: false,
	}));

	const rebuildParts = useCallback(
		(rating: 'inline' | 'above' | 'below' | 'none', track?: boolean) => {
			withClonedSet((_nextChar, nextSet) => {
				const view = ensureView(nextSet);
				const spec = partsSpecRef.current();
				if (track === true && !spec.trackDice) spec.trackDice = 5;
				if (track === false) spec.trackDice = 0;
				view.parts = buildParts({ ...spec, rating }) as unknown as typeof view.parts;
			});
		},
		[withClonedSet],
	);

	const hasTrackPart = partsHaveTrack();
	const setHasTrackPart = useCallback(
		(val: boolean) => {
			if (!val) {
				withClonedSet((_nextChar, nextSet) => {
					const parts = getView(nextSet)?.parts;
					if (parts && typeof parts !== 'string') {
						delete (parts as Record<string, unknown>).trackLabel;
						delete (parts as Record<string, unknown>).track;
					}
				});
				return;
			}
			rebuildParts(currentPartRatingPlacement(), true);
		},
		[currentPartRatingPlacement, rebuildParts, withClonedSet],
	);

	const {
		partsSpec,
		isRingFrame,
		normalizeEffectiveParts,
		partCells,
		hasParts,
		isPartsDriven,
		isRowBody,
		effectivePartCells,
		isPartsPreview,
		hasCustomParts,
		editablePartCells,
		setPartCell,
		removePartCell,
		activePartKeys,
		togglePartCell,
		getPartMarker,
		setPartMarker,
		addChildPartSlot,
		branchShares,
		setBranchShare,
		hasCustomBranch,
		resetParts,
	} = useTraitSetParts({
		character,
		traitSet,
		traitSetID,
		styleBody,
		getRatingLadder: () =>
			characterCurioFunctions.getTraitSetRatings(
				propsRef.current.character?.traitSets?.[propsRef.current.traitSetID] || null,
			),
		toggleTrackPart: () => {
			setHasTrackPart(!partsHaveTrack());
		},
		partsHaveTrack,
		currentPartRatingPlacement,
		rebuildParts,
		onUpdateCharacter: updateCharacter,
	});

	partsSpecRef.current = partsSpec;

	const templateEntry = useMemo(
		() => characterCurioFunctions.resolveTemplateFor(character, props.sheetTemplates ?? null),
		[character, props.sheetTemplates],
	);

	const restorableTraitNames = useMemo(
		() => characterCurioFunctions.restorableTraits(character, templateEntry, traitSetID),
		[character, templateEntry, traitSetID],
	);

	const {
		ringSpread,
		setRingSpread,
		ringDistance,
		setRingDistance,
		ringAngle,
		setRingAngle,
		ringAngleLabel,
		scaleAngle,
		setScaleAngle,
		scaleAngleLabel,
		scaleDistance,
		setScaleDistance,
		ringScaleY,
		setRingScaleY,
		ringScaleX,
		setRingScaleX,
		scaleDieValue,
		setScaleDieValue,
		setRingConfig,
		resetRingPlacement,
		imageURL,
		setImageURL,
		imageAlignment,
		setImageAlignment,
		imageHeight,
		setImageHeight,
		imageWidth,
		setImageWidth,
		imageCaption,
		setImageCaption,
		imageZoom,
		setImageZoom,
		imageLayout,
		setImageLayout,
		setImageConfig,
		uploadImageStart,
		uploadImageProcess,
		removeImage,
		normalizedFrameBase,
		frameImageUrl,
		setFrameImageUrl,
		frameImageAlignment,
		setFrameImageAlignment,
		frameImageZoom,
		setFrameImageZoom,
		setFrameImage,
		uploadPortraitImageProcess,
		frameColorTokens,
		borderOptions,
		resolvedBorder,
		borderShape,
		setBorderShape,
		borderWidth,
		setBorderWidth,
		borderColor,
		setBorderColor,
		borderCorner,
		setBorderCorner,
		borderDash,
		setBorderDash,
		frameTint,
		setFrameTint,
		portraitFrameOptions,
		traitArrayOptions,
		portraitFrameShape,
		setPortraitFrameShape,
		traitArrayMode,
		setTraitArrayMode,
		arcStrokeMode,
		setArcStrokeMode,
		frameWidth,
		setFrameWidth,
		frameColor,
		setFrameColor,
		frameDash,
		setFrameDash,
		frameSize,
		setFrameSize,
		framePosition,
		setFramePosition,
		hasPortraitOrArray,
	} = useTraitSetFrame({
		character,
		traitSetID,
		traitSet,
		styleBody,
		imageFileInputRef,
		setUploadError,
		onUpdateCharacter: updateCharacter,
	});

	const setStyleBody = useCallback(
		(value: string) => {
			withClonedSet((_nextChar, nextSet) => {
				const view = ensureView(nextSet);
				if (!view.style) view.style = {};
				if (value === 'portrait-ring') {
					view.style.body = 'portrait-ring';
					view.style.header = 'portrait-ring';
					delete (view as Record<string, unknown>).location;
					(view as Record<string, unknown>).border = 'none';
					const prev = normalizedFrameBase();
					const nextFrame: MutableFrameConfig = {
						...prev,
						shape: 'circle',
						array: 'ring',
						span: [0, 360],
					};
					delete nextFrame.traitsSpan;
					view.frame = nextFrame;
				} else {
					view.style.body = value;
					view.style.header = value;
					if ((FLEX_BODIES as readonly string[]).includes(value)) {
						delete view.parts;
					}
					if (value !== 'subtrait-columns') {
						delete (view as Record<string, unknown>).branch;
					}
					delete (view as Record<string, unknown>).location;
				}
			});
		},
		[normalizedFrameBase, withClonedSet],
	);

	const addTraitInEditor = useCallback(() => {
		let createdIndex = -1;
		withClonedSet((_nextChar, ts) => {
			const n = ts.noun && ts.noun.length ? ts.noun : 'Trait';
			const trait = structuredClone(characterCurioFunctions.defaultTrait) as Trait;
			trait.name = characterCurioFunctions.nextUniqueName(
				(Array.isArray(ts.traits) ? ts.traits : []).map((tr) => tr?.name ?? ''),
				'New ' + n,
			);
			const allowed = characterCurioFunctions.getTraitSetRatings(ts);
			const cur =
				trait.rating && trait.rating.type === 'Die' && Array.isArray(trait.rating.value)
					? Number(trait.rating.value[0])
					: 0;
			const isDefaultLadder = allowed.length === DIE_LADDER.length && allowed.every((x, i) => x === DIE_LADDER[i]);
			if (allowed.length > 0 && !allowed.includes(cur)) {
				trait.rating = isDefaultLadder
					? { type: 'Die', value: [allowed[0]] }
					: { type: 'Die', value: [allowed[0]], range: allowed.slice() };
			} else if (!isDefaultLadder && allowed.length > 0 && trait.rating) {
				trait.rating.range = allowed.slice();
			}
			if (!Array.isArray(ts.traits)) ts.traits = [];
			ts.traits.push(trait);
			if (getView(ts)?.style?.body === 'image' && !getView(ts)?.parts) {
				ensureView(ts).parts = buildParts(partsSpec()) as unknown as CharacterCurioCustom['parts'];
			}
			createdIndex = ts.traits.length - 1;
		});
		if (createdIndex !== -1) {
			selectElement(['trait', propsRef.current.traitSetID, createdIndex]);
		}
	}, [partsSpec, selectElement, withClonedSet]);

	const includeOut = Boolean(getView(traitSet)?.outIndicator);
	const setIncludeOut = useCallback(
		(value: boolean) => {
			setCustomProperty('outIndicator', Boolean(value));
		},
		[setCustomProperty],
	);

	const endWord = useMemo(() => {
		const view = getView(traitSet);
		if (view && view.labels && typeof view.labels.out === 'string') return view.labels.out;
		if (view && typeof view.endWord === 'string') return view.endWord;
		return 'OUT';
	}, [traitSet]);

	const setEndWord = useCallback(
		(val: string) => {
			const str = typeof val === 'string' ? val : '';
			withClonedSet((_nextChar, nextSet) => {
				const view = ensureView(nextSet);
				view.endWord = str;
				if (!view.labels) view.labels = {};
				view.labels.out = str;
			});
		},
		[withClonedSet],
	);

	const hasCounterTrait = useMemo(() => {
		const traits = Array.isArray(traitSet?.traits) ? traitSet.traits : [];
		return traits.some((t) => resolveRating(t, [traitSet])?.type === 'Counter');
	}, [traitSet]);

	const isPool = useMemo(() => {
		const ts = traitSet as unknown as Record<string, unknown> | null;
		return ts !== null && ts.pool === true;
	}, [traitSet]);

	const setIsPool = useCallback(
		(value: boolean) => {
			withClonedSet((_nextChar, nextSet) => {
				const ts = nextSet as unknown as Record<string, unknown>;
				const next = Boolean(value);
				ts.pool = next;
				if (next) {
					const scale = characterCurioFunctions.getTraitSetRatings(nextSet);
					const defaultDie = Array.isArray(scale) && scale.length ? scale[0] : 8;
					const cur = getRating(ts);
					if (cur && cur.type !== 'Dice') {
						const dice = ratingDice(cur);
						const ownRange = Array.isArray(cur.range) && cur.range.length ? [...cur.range] : undefined;
						ts.rating = {
							type: 'Dice',
							value: dice.length ? dice : [defaultDie],
							...(ownRange ? { range: ownRange } : {}),
							...((cur as { out?: unknown }).out === true ? { out: true } : {}),
						};
					}
					let hasRatedTrait = false;
					if (Array.isArray(ts.traits)) {
						(ts.traits as Trait[]).forEach((ct) => {
							if (!ct || typeof ct !== 'object' || !ct.rating || typeof ct.rating !== 'object') return;
							hasRatedTrait = true;
							const trCur = getRating(ct);
							if (trCur) {
								if (trCur.type !== 'Dice') {
									const dice = ratingDice(trCur);
									const ownRange = Array.isArray(trCur.range) && trCur.range.length ? [...trCur.range] : undefined;
									ct.rating = {
										type: 'Dice',
										value: dice.length ? dice : [defaultDie],
										...(ownRange ? { range: ownRange } : {}),
										...((trCur as { out?: unknown }).out === true ? { out: true } : {}),
									} as Trait['rating'];
								}
							} else {
								const rawVals = Array.isArray(ct.rating.value)
									? ct.rating.value.filter((v: unknown): v is number => typeof v === 'number' && v > 0)
									: [];
								ct.rating.value = rawVals.length ? rawVals : [defaultDie];
							}
						});
					}
					if (!ts.rating && !hasRatedTrait) {
						ts.rating = { type: 'Dice', value: [defaultDie] };
					}
				}
			});
		},
		[withClonedSet],
	);

	const setRating = useMemo(() => {
		const dice = ratingDice(getRating(traitSet));
		if (dice.length) return dice[0];
		return null;
	}, [traitSet]);

	const setSetRating = useCallback(
		(value: number | null) => {
			withClonedSet((_nextChar, nextSet) => {
				const ts = nextSet as unknown as Record<string, unknown>;
				if (Number(value) > 0) {
					setRatingDie(ts, Number(value));
					delete ts.pool;
				} else {
					preserveInheritedTraitTypes(ts);
					delete ts.rating;
					delete ts.pool;
				}
			});
		},
		[withClonedSet],
	);

	const setSpendable = useMemo(() => {
		const ts = traitSet as unknown as Record<string, unknown> | null;
		return Boolean(ts && typeof ts.spendable === 'boolean' && ts.spendable);
	}, [traitSet]);

	const setSetSpendable = useCallback(
		(value: boolean) => {
			withClonedSet((_nextChar, nextSet) => {
				(nextSet as unknown as Record<string, unknown>).spendable = Boolean(value);
			});
		},
		[withClonedSet],
	);

	const setHitches = useMemo(() => {
		const ts = traitSet as unknown as Record<string, unknown> | null;
		return ts && typeof ts.hitches === 'number' ? ts.hitches : null;
	}, [traitSet]);

	const setSetHitches = useCallback(
		(value: number | null) => {
			withClonedSet((_nextChar, nextSet) => {
				const ts = nextSet as unknown as Record<string, unknown>;
				if (value === null || value === undefined || value === ('' as unknown as number)) {
					delete ts.hitches;
				} else {
					const n = Math.floor(Number(value));
					if (Number.isFinite(n) && n >= 0) ts.hitches = n;
				}
			});
		},
		[withClonedSet],
	);

	const reservedSlots = useMemo<number | ''>(() => {
		const val = getView(traitSet)?.reservedSlots;
		return val !== undefined && val !== null && String(val) !== '' ? Number(val) : '';
	}, [traitSet]);

	const setReservedSlots = useCallback(
		(val: number | '') => {
			const num = val === '' || val === null || isNaN(val) ? null : Math.max(0, parseInt(String(val), 10));
			setCustomProperty('reservedSlots', num);
		},
		[setCustomProperty],
	);

	const traitColumns = getView(traitSet)?.traitColumns ?? 1;
	const setTraitColumns = useCallback(
		(val: number) => {
			setCustomProperty('traitColumns', parseInt(String(val), 10) || 1);
		},
		[setCustomProperty],
	);

	const setVisibility: Visibility = resolveVisibility(traitSet);
	const setSetVisibility = useCallback(
		(val: Visibility) => {
			withClonedSet((_nextChar, nextSet) => {
				const v = ensureView(nextSet);
				if (val === 'shown') {
					delete v.visibility;
				} else {
					v.visibility = val;
				}
			});
		},
		[withClonedSet],
	);

	const cycleSetVisibility = useCallback(() => {
		setSetVisibility(
			nextVisibility(resolveVisibility(propsRef.current.character?.traitSets?.[propsRef.current.traitSetID])),
		);
	}, [setSetVisibility]);

	const setPillar = getView(traitSet)?.pillar ?? '';
	const setSetPillar = useCallback(
		(val: string) => {
			withClonedSet((_nextChar, nextSet) => {
				const v = ensureView(nextSet);
				const trimmed = String(val || '').trim();
				if (trimmed) {
					v.pillar = trimmed;
				} else {
					delete v.pillar;
				}
			});
		},
		[withClonedSet],
	);

	const resolvedPillar = useMemo(() => resolveSetPillar(traitSet), [traitSet]);

	const saveSetAsPreset = useCallback(() => {
		const ts = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID];
		if (!ts) return;
		const saved = characterCurioFunctions.saveCustomSetPreset(structuredClone(ts), {
			overwriteExistingCustom: true,
			disambiguateBuiltIn: true,
		});
		if (!saved) {
			showToastRef.current('Could not save preset', { tone: 'error' });
			return;
		}
		setPresetSaved(true);
		showToastRef.current(`Saved preset "${saved.label}"`);
		if (presetTimerRef.current) clearTimeout(presetTimerRef.current);
		presetTimerRef.current = setTimeout(() => {
			presetTimerRef.current = null;
			setPresetSaved(false);
		}, 1600);
	}, []);

	const characterCustomPillars = useMemo<string[]>(() => {
		const list: string[] = [];
		const std = ['prime', 'plus', 'play'];
		for (const ts of character?.traitSets || []) {
			const p = getView(ts)?.pillar;
			if (typeof p === 'string' && p.trim()) {
				const low = p.trim().toLowerCase();
				if (!std.includes(low) && !list.includes(low)) {
					list.push(low);
				}
			}
		}
		return list;
	}, [character]);

	const firstNonBlockTraitIdx = useMemo(() => {
		const traits = traitSet?.traits;
		if (!Array.isArray(traits) || traits.length === 0) return 0;
		const withSubsIdx = traits.findIndex(
			(tr) =>
				tr &&
				typeof tr === 'object' &&
				getView(tr)?.part !== 'block' &&
				Array.isArray(tr.traits) &&
				tr.traits.length > 0,
		);
		if (withSubsIdx !== -1) return withSubsIdx;
		const firstIdx = traits.findIndex((tr) => tr && typeof tr === 'object' && getView(tr)?.part !== 'block');
		return firstIdx !== -1 ? firstIdx : 0;
	}, [traitSet]);

	const setSubtraits = useMemo<SetSubtraitItem[]>(() => {
		const traits = traitSet?.traits;
		if (!Array.isArray(traits) || traits.length === 0) return [];
		const nonBlockTraits = traits.filter((tr) => tr && typeof tr === 'object' && getView(tr)?.part !== 'block');
		if (nonBlockTraits.length === 0) return [];
		const firstTrait =
			nonBlockTraits.find((tr) => Array.isArray(tr.traits) && tr.traits.length > 0) || nonBlockTraits[0];
		const subs = firstTrait?.traits;
		if (!Array.isArray(subs)) return [];
		const result: SetSubtraitItem[] = [];
		subs.forEach((sub, idx: number) => {
			if (!sub || typeof sub !== 'object') return;
			const r = resolveRating(sub, [firstTrait, traitSet]);
			const isBlockOrMod = resolvePpDelta(sub) !== 0 || !r || getView(sub)?.part === 'block';
			const label =
				String((isBlockOrMod ? sub.name || sub.noun : resolveSubtraitNoun(sub, traitSet)) || 'Subtrait').trim() ||
				'Subtrait';
			const nounStr = typeof sub.noun === 'string' ? sub.noun.trim() : '';
			const summary = nounStr && nounStr.toLowerCase() !== label.toLowerCase() ? nounStr : r?.type ? r.type : 'Unrated';
			result.push({ idx, sub, label, summary });
		});
		return result;
	}, [traitSet]);

	const openSetSubtrait = useCallback(
		(item: number | SetSubtraitItem | { idx?: number }) => {
			const targetItem = typeof item === 'number' ? setSubtraits[item] || { idx: item } : item;
			const subIdx = targetItem?.idx ?? 0;
			selectElement(['subtrait', propsRef.current.traitSetID, firstNonBlockTraitIdx, subIdx]);
		},
		[firstNonBlockTraitIdx, selectElement, setSubtraits],
	);

	const removeSetSubtrait = useCallback(
		(item: number | SetSubtraitItem | { idx?: number }) => {
			const curSubs = setSubtraits;
			const targetItem = typeof item === 'number' ? curSubs[item] || { idx: item } : item;
			const subIdx = targetItem?.idx ?? 0;
			withClonedSet((_nextChar, nextSet) => {
				if (!Array.isArray(nextSet.traits)) return false;
				const firstTrait =
					nextSet.traits.find((tr) => tr && typeof tr === 'object' && getView(tr)?.part !== 'block') ??
					nextSet.traits[0];
				const firstSubs = firstTrait?.traits;
				const target: Trait | null = Array.isArray(firstSubs) ? (firstSubs[subIdx] ?? null) : null;
				const targetRating = target ? resolveRating(target, [firstTrait, nextSet]) : undefined;
				const targetIsBlock = Boolean(
					target && (resolvePpDelta(target) !== 0 || !targetRating || getView(target)?.part === 'block'),
				);
				const targetNameKey = String(target?.name || '')
					.trim()
					.toLowerCase();
				const targetKey = String(target?.noun || target?.name || '')
					.trim()
					.toLowerCase();
				nextSet.traits.forEach((tr) => {
					if (!tr || typeof tr !== 'object' || getView(tr)?.part === 'block' || !Array.isArray(tr.traits)) return;
					if (targetIsBlock && targetNameKey) {
						const nameHit = tr.traits.findIndex(
							(st) =>
								st &&
								typeof st === 'object' &&
								String(st.name || '')
									.trim()
									.toLowerCase() === targetNameKey,
						);
						if (nameHit !== -1) {
							tr.traits.splice(nameHit, 1);
							return;
						}
					}
					if (targetKey) {
						const matchIdx = tr.traits.findIndex(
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
						if (matchIdx !== -1) {
							tr.traits.splice(matchIdx, 1);
							return;
						}
					}
					if (subIdx >= 0 && subIdx < tr.traits.length) {
						tr.traits.splice(subIdx, 1);
					}
				});
				const hasRemainingBlock = nextSet.traits.some(
					(tr) => getView(tr)?.part !== 'block' && characterCurioFunctions.blockChildren(tr, nextSet).length > 0,
				);
				if (!hasRemainingBlock) {
					const v = getView(nextSet);
					if (v?.parts?.block) {
						delete v.parts.block;
					}
				}
				const curTrackLabel =
					typeof getView(nextSet)?.labels?.track === 'string'
						? getView(nextSet)!.labels!.track!
						: characterCurioFunctions.getTrackLabel(nextSet);
				if (targetKey && targetKey === curTrackLabel.toLowerCase()) {
					const parts = getView(nextSet)?.parts;
					if (parts && typeof parts !== 'string') {
						delete (parts as Record<string, unknown>).trackLabel;
						delete (parts as Record<string, unknown>).track;
					}
				}
				return true;
			});
		},
		[setSubtraits, withClonedSet],
	);

	const allowsTraitColumns = !['subtrait-columns', 'die-rows', 'dice-count', 'name'].includes(styleBody);

	const createSubtrait = useCallback(() => {
		let targetTraitIdx = 0;
		let targetSubIdx = 0;
		withClonedSet((_nextChar, nextSet) => {
			if (!Array.isArray(nextSet.traits)) {
				nextSet.traits = [];
			}
			const hasNonBlock = nextSet.traits.some((tr) => tr && typeof tr === 'object' && getView(tr)?.part !== 'block');
			if (!hasNonBlock) {
				const baseTrait = structuredClone(characterCurioFunctions.defaultTrait) as Trait;
				baseTrait.name = 'New ' + (nextSet.noun || 'Trait');
				nextSet.traits.push(baseTrait);
			}
			const firstNonBlockIdx = nextSet.traits.findIndex(
				(tr) => tr && typeof tr === 'object' && getView(tr)?.part !== 'block',
			);
			targetTraitIdx = firstNonBlockIdx !== -1 ? firstNonBlockIdx : 0;
			const firstTrait = nextSet.traits[targetTraitIdx];
			const existingSubs = Array.isArray(firstTrait?.traits) ? firstTrait.traits : [];
			const curTrackLabel =
				typeof getView(nextSet)?.labels?.track === 'string'
					? getView(nextSet)!.labels!.track!
					: characterCurioFunctions.getTrackLabel(nextSet);
			let subNoun = '';
			if (existingSubs.length === 0) {
				subNoun = getView(nextSet)?.labels?.subtrait || curTrackLabel;
			} else {
				let n = existingSubs.length + 1;
				subNoun = `Subtrait ${n}`;
				while (
					existingSubs.some(
						(st) =>
							st &&
							typeof st === 'object' &&
							(String(st.name || '')
								.trim()
								.toLowerCase() === subNoun.toLowerCase() ||
								String(st.noun || '')
									.trim()
									.toLowerCase() === subNoun.toLowerCase()),
					)
				) {
					n++;
					subNoun = `Subtrait ${n}`;
				}
			}
			nextSet.traits.forEach((tr, tIdx: number) => {
				if (!tr || typeof tr !== 'object' || getView(tr)?.part === 'block') return;
				if (!Array.isArray(tr.traits)) tr.traits = [];
				const subScale = characterCurioFunctions.getSubtraitRatings(nextSet);
				const subDie = subScale.includes(8) ? 8 : subScale[0] || 8;
				const sub: Trait = {
					name: subNoun,
					noun: subNoun,
					description: '',
					tags: [],
					rating: { type: 'Die', value: [subDie], range: subScale.slice() },
					traits: [],
				};
				tr.traits.push(sub);
				if (tIdx === targetTraitIdx) targetSubIdx = tr.traits.length - 1;
			});
			const body = getView(nextSet)?.style?.body || 'default';
			const setAllowsCols = !['subtrait-columns', 'die-rows', 'dice-count', 'name'].includes(body);
			if (
				subNoun.toLowerCase() === curTrackLabel.toLowerCase() &&
				setAllowsCols &&
				body !== 'pips' &&
				body !== 'die-track'
			) {
				const spec = partsSpec();
				spec.trackDice = spec.trackDice || 5;
				ensureView(nextSet).parts = buildParts({
					...spec,
					rating: currentPartRatingPlacement(),
				}) as unknown as CharacterCurioCustom['parts'];
			}
		});
		selectElement(['subtrait', propsRef.current.traitSetID, targetTraitIdx, targetSubIdx]);
	}, [currentPartRatingPlacement, partsSpec, selectElement, withClonedSet]);

	const setSfxItems = useMemo<Array<{ idx: number; sfx: Trait }>>(() => {
		const traits = traitSet?.traits;
		if (!Array.isArray(traits)) return [];
		const list: Array<{ idx: number; sfx: Trait }> = [];
		traits.forEach((tr, idx) => {
			if (tr && typeof tr === 'object' && getView(tr)?.part === 'block') {
				list.push({ idx, sfx: tr });
			}
		});
		return list;
	}, [traitSet]);

	const addSetSfx = useCallback(
		(sfxTrait: Trait) => {
			withClonedSet((_nextChar, nextSet) => {
				if (!Array.isArray(nextSet.traits)) {
					nextSet.traits = [];
				}
				const entry = structuredClone(sfxTrait);
				if (!String(entry.name || '').trim()) {
					entry.name = 'New SFX';
				}
				ensureView(entry).part = 'block';
				nextSet.traits.push(entry);
			});
		},
		[withClonedSet],
	);

	const updateSetSfx = useCallback(
		(idx: number, patch: { name?: string; description?: string }) => {
			withClonedSet((_nextChar, nextSet) => {
				const target = nextSet.traits?.[idx];
				if (!target || typeof target !== 'object' || getView(target)?.part !== 'block') return false;
				if (patch.name !== undefined) {
					target.name = patch.name;
				}
				if (patch.description !== undefined) {
					target.description = patch.description;
				}
				return true;
			});
		},
		[withClonedSet],
	);

	const removeSetSfx = useCallback(
		(idx: number) => {
			withClonedSet((_nextChar, nextSet) => {
				const target = nextSet.traits?.[idx];
				if (!target || typeof target !== 'object' || getView(target)?.part !== 'block') return false;
				nextSet.traits!.splice(idx, 1);
				return true;
			});
		},
		[withClonedSet],
	);

	const ratingDisplay: 'track' | 'rating' = useMemo(() => {
		const v = getView(traitSet);
		const raw =
			(v?.ratingDisplay as 'track' | 'rating') || (traitSet as { ratingDisplay?: unknown } | null)?.ratingDisplay;
		return raw === 'track' ? 'track' : 'rating';
	}, [traitSet]);

	const setRatingDisplay = useCallback(
		(val: 'track' | 'rating') => {
			withClonedSet((_nextChar, nextSet) => {
				const view = ensureView(nextSet);
				view.ratingDisplay = val === 'track' ? 'track' : 'rating';
				if (nextSet && typeof nextSet === 'object') {
					delete (nextSet as Record<string, unknown>).ratingDisplay;
				}
			});
		},
		[withClonedSet],
	);

	const labelPosition: 'horizontal' | 'vertical' =
		getView(traitSet)?.labelPosition === 'vertical' ? 'vertical' : 'horizontal';
	const setLabelPosition = useCallback(
		(val: 'horizontal' | 'vertical') => {
			setCustomProperty('labelPosition', val === 'vertical' ? 'vertical' : null);
		},
		[setCustomProperty],
	);

	const counterLabel = useMemo(() => {
		const fromLabels = (getView(traitSet)?.labels as Record<string, unknown> | undefined)?.counter;
		return typeof fromLabels === 'string' ? fromLabels : '';
	}, [traitSet]);
	const setCounterLabel = useCallback(
		(val: string) => {
			withClonedSet((_nextChar, nextSet) => {
				const view = ensureView(nextSet);
				const str = typeof val === 'string' ? val : '';
				if (!view.labels || typeof view.labels !== 'object') view.labels = {};
				if (str.length > 0) view.labels.counter = str;
				else delete view.labels.counter;
			});
		},
		[withClonedSet],
	);

	const ringNoun = useMemo(() => {
		const v = getView(traitSet)?.ringNoun;
		return typeof v === 'string' ? v : '';
	}, [traitSet]);
	const setRingNoun = useCallback(
		(val: string) => {
			withClonedSet((_nextChar, nextSet) => {
				const view = ensureView(nextSet);
				const trimmed = typeof val === 'string' ? val.trim() : '';
				if (trimmed.length) view.ringNoun = trimmed;
				else delete view.ringNoun;
			});
		},
		[withClonedSet],
	);

	const pipCount = useMemo(() => {
		const rating = getRating(traitSet);
		if (rating && rating.type === 'Pip' && Array.isArray(rating.value)) {
			return rating.value.length;
		}
		return 5;
	}, [traitSet]);

	const pipsFilled = useMemo(() => {
		const rating = getRating(traitSet);
		if (rating && rating.type === 'Pip' && Array.isArray(rating.value)) {
			return rating.value.filter((v) => v === true).length;
		}
		return 0;
	}, [traitSet]);

	const setPipTrack = useCallback(
		(count: number, filled: number) => {
			withClonedSet((_nextChar, ts) => {
				const bubbles: boolean[] = [];
				for (let i = 0; i < count; i++) bubbles.push(i < filled);
				ts.rating = { type: 'Pip', value: bubbles };
			});
		},
		[withClonedSet],
	);

	const setPipCount = useCallback(
		(val: number) => {
			const count = Math.max(1, parseInt(String(val), 10) || 5);
			withClonedSet((_nextChar, ts) => {
				const r = getRating(ts);
				const filled = r && r.type === 'Pip' && Array.isArray(r.value) ? r.value.filter((v) => v === true).length : 0;
				const bubbles: boolean[] = [];
				for (let i = 0; i < count; i++) bubbles.push(i < filled);
				ts.rating = { type: 'Pip', value: bubbles };
			});
		},
		[withClonedSet],
	);

	const setPipsFilled = useCallback(
		(val: number) => {
			const filled = Math.max(0, parseInt(String(val), 10) || 0);
			withClonedSet((_nextChar, ts) => {
				const r = getRating(ts);
				const count = r && r.type === 'Pip' && Array.isArray(r.value) ? r.value.length : 5;
				const bubbles: boolean[] = [];
				for (let i = 0; i < count; i++) bubbles.push(i < filled);
				ts.rating = { type: 'Pip', value: bubbles };
			});
		},
		[withClonedSet],
	);

	const ensurePipStruct = useCallback(() => {
		withClonedSet((_nextChar, ts) => {
			const ctk = ensureView(ts);
			ctk.pips ??= {
				perRow: 5,
				connected: true,
			};
			if (!ts.rating || typeof ts.rating !== 'object' || ts.rating.type !== 'Pip') {
				ts.rating = { type: 'Pip', value: Array.from({ length: 25 }, () => false) };
			}
		});
	}, [withClonedSet]);

	const setPipProperty = useCallback(
		<K extends keyof PipsConfig>(key: K, value: PipsConfig[K]) => {
			withClonedSet((_nextChar, ts) => {
				const ctk = ensureView(ts);
				ctk.pips ??= {
					perRow: 5,
					connected: true,
				};
				if (!ts.rating || typeof ts.rating !== 'object' || ts.rating.type !== 'Pip') {
					ts.rating = { type: 'Pip', value: Array.from({ length: 25 }, () => false) };
				}
				ctk.pips[key] = value;
			});
		},
		[withClonedSet],
	);

	const pipsPerRow = getView(traitSet)?.pips?.perRow ?? 5;
	const setPipsPerRow = useCallback(
		(val: number) => setPipProperty('perRow', Math.max(1, parseInt(String(val), 10) || 5)),
		[setPipProperty],
	);

	const pipsConnected = getView(traitSet)?.pips?.connected !== false;
	const setPipsConnected = useCallback((val: boolean) => setPipProperty('connected', Boolean(val)), [setPipProperty]);

	const pipLabels = getView(traitSet)?.pips?.labels === true;
	const setPipLabels = useCallback((val: boolean) => setPipProperty('labels', Boolean(val)), [setPipProperty]);

	const scrollable = true;
	const needsDiceUI = styleBody !== 'name';

	const editorDock: 'left' | 'right' = getView(traitSet)?.editorDock === 'right' ? 'right' : 'left';
	const setEditorDock = useCallback(
		(val: 'left' | 'right') => setCustomProperty('editorDock', val === 'right' ? 'right' : 'left'),
		[setCustomProperty],
	);

	const headerMode: 'sidebar' | 'top' | 'bottom' | 'none' = useMemo(() => {
		const h = getView(traitSet)?.header;
		return h === 'top' || h === 'bottom' || h === 'none' ? h : 'sidebar';
	}, [traitSet]);
	const setHeaderMode = useCallback(
		(val: 'sidebar' | 'top' | 'bottom' | 'none') =>
			setCustomProperty('header', val === 'top' || val === 'bottom' || val === 'none' ? val : 'sidebar'),
		[setCustomProperty],
	);

	const headerAlign: 'left' | 'center' | 'right' = useMemo(() => {
		const a = getView(traitSet)?.headerAlign;
		return a === 'center' || a === 'right' ? a : 'left';
	}, [traitSet]);
	const setHeaderAlign = useCallback(
		(val: 'left' | 'center' | 'right') =>
			setCustomProperty('headerAlign', val === 'center' || val === 'right' ? val : 'left'),
		[setCustomProperty],
	);

	const verticalAlign: 'top' | 'center' | 'bottom' = useMemo(() => {
		const v = getView(traitSet)?.verticalAlign;
		return v === 'center' || v === 'bottom' ? v : 'top';
	}, [traitSet]);
	const setVerticalAlign = useCallback(
		(val: 'top' | 'center' | 'bottom') =>
			setCustomProperty('verticalAlign', val === 'center' || val === 'bottom' ? val : 'top'),
		[setCustomProperty],
	);

	const branchArrows = getView(traitSet)?.branchArrows !== false;
	const setBranchArrows = useCallback(
		(val: boolean) => setCustomProperty('branchArrows', Boolean(val)),
		[setCustomProperty],
	);

	const cssClass = useMemo(() => {
		const css: Record<string, boolean> = {
			editor: true,
			open: props.open === true,
			scrollable,
		};

		css['anchor-position-' + anchorPosition] = true;

		if (isFullWidthSpan) {
			css['dock-' + editorDock] = true;
		}

		if (scrollable) {
			css['scroll-position-' + scrollPosition] = true;
		}

		return css;
	}, [props.open, scrollable, anchorPosition, isFullWidthSpan, editorDock, scrollPosition]);

	const promptDeleteTraitSet = useCallback(() => {
		if (isName) return;
		const setNode = propsRef.current.character?.traitSets?.[propsRef.current.traitSetID];
		const hasPopulatedTraits = (setNode?.traits || []).some(
			(t) =>
				(typeof t?.name === 'string' && t.name.trim().length > 0) ||
				(typeof t?.description === 'string' && t.description.trim().length > 0),
		);
		const setR = getRating(setNode);
		const hasSetRating = Boolean(
			setR &&
			(ratingDice(setR).length > 0 ||
				(setR.type === 'Pip' && Array.isArray(setR.value) && setR.value.length > 0) ||
				setR.type === 'Counter'),
		);
		const hasSetMediaOrRef = Boolean(frameImageUrl || imageURL || setNode?.ref);
		if (!hasPopulatedTraits && !hasSetRating && !hasSetMediaOrRef) {
			setShowDeleteConfirm(false);
			propsRef.current.onRemoveTraitSet(propsRef.current.traitSetID);
			return;
		}
		setShowDeleteConfirm(true);
	}, [frameImageUrl, imageURL, isName]);

	const cancelDeleteTraitSet = useCallback(() => {
		setShowDeleteConfirm(false);
	}, []);

	const confirmDeleteTraitSet = useCallback(() => {
		if (isName) return;
		setShowDeleteConfirm(false);
		propsRef.current.onRemoveTraitSet(propsRef.current.traitSetID);
	}, [isName]);

	const restoreTrait = useCallback((traitName: string) => {
		const p = propsRef.current;
		const nextChar = structuredClone(p.character);
		const tpl = characterCurioFunctions.resolveTemplateFor(nextChar, p.sheetTemplates ?? null);
		if (characterCurioFunctions.restoreTraitOnSheet(nextChar, tpl, p.traitSetID, traitName)) {
			updateCharacter(nextChar);
		}
	}, []);

	const styleLabel = useCallback(
		(key: string) => {
			const labels = getView(traitSet)?.labels;
			if (labels && typeof labels[key] === 'string') {
				return labels[key];
			}
			return characterCurioFunctions.labelDefaultForStyle(styleBody, key);
		},
		[styleBody, traitSet],
	);

	const styleLabelPlaceholder = useCallback(
		(key: string) => {
			return characterCurioFunctions.labelDefaultForStyle(styleBody, key);
		},
		[styleBody],
	);

	const setStyleLabel = useCallback(
		(key: string, value: unknown) => {
			withClonedSet((_nextChar, nextSet) => {
				const ctk = ensureView(nextSet);
				ctk.labels ??= {};
				ctk.labels[key] = typeof value === 'string' ? value : '';
			});
		},
		[withClonedSet],
	);

	const hasLabelContent = useMemo(() => {
		const body = styleBody;
		if (
			body === 'subtrait-columns' ||
			body === 'dice-count' ||
			body === 'three-column-table' ||
			body === 'paired-slots'
		) {
			return true;
		}
		if (hasCounterTrait || hasTrackPart || traitArrayMode === 'ring' || Boolean(ringNoun)) {
			return true;
		}
		return body !== 'pips' && body !== 'name';
	}, [styleBody, hasCounterTrait, hasTrackPart, traitArrayMode, ringNoun]);

	const isRatingIncluded = useCallback(
		(size: number) => {
			return ratingLadder.includes(size);
		},
		[ratingLadder],
	);

	const toggleRatingOption = useCallback(
		(size: number) => {
			let current = [...ratingLadder];
			if (current.includes(size)) {
				if (current.length > 1) {
					current = current.filter((s: number) => s !== size);
				}
			} else {
				current.push(size);
				current.sort((a, b) => a - b);
			}
			setRatingLadder(current);
		},
		[ratingLadder, setRatingLadder],
	);

	const getDieDisplayValue = useCallback(
		(value: number, isFilled = false) => {
			return characterCurioFunctions.renderDieconSVG(value, isFilled, '', getView(character)?.diceConfig);
		},
		[character],
	);

	const checkScrollPosition = useCallback(() => {
		const rootEl = rootElRef.current;
		if (!rootEl || typeof rootEl.querySelector !== 'function') return;
		const element = rootEl.querySelector('.editor-inner > div');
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

		if (distance >= max) {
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

			checkScrollPosition();

			const applied = parseFloat(getComputedStyle(el).getPropertyValue('--editor-shift-y') || '0');
			const currentShift = Number.isFinite(applied) ? applied : 0;
			const rect = el.getBoundingClientRect();
			const naturalTop = rect.top - currentShift;
			const naturalBottom = rect.bottom - currentShift;
			const pad = 16;
			let shiftY = 0;

			if (naturalTop < pad) {
				shiftY = pad - naturalTop;
			} else if (naturalBottom > windowHeight - pad) {
				shiftY = windowHeight - pad - naturalBottom;
			}

			if (Math.abs(shiftY) > 0.5) {
				el.style.setProperty('--editor-shift-y', `${shiftY}px`);
				const arrowNaturalY = nextAnchor === 'bottom' ? rect.height - 16 : 16;
				const targetArrowY = arrowNaturalY - shiftY;
				const clampedArrowY = Math.max(16, Math.min(rect.height - 16, targetArrowY));
				el.style.setProperty('--arrow-shift-y', `${clampedArrowY - arrowNaturalY}px`);
			} else {
				el.style.setProperty('--editor-shift-y', '0px');
				el.style.setProperty('--arrow-shift-y', '0px');
			}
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
		checkAnchorPosition();
		window.addEventListener('resize', checkAnchorPosition);
		return () => {
			window.removeEventListener('resize', checkAnchorPosition);
			if (presetTimerRef.current) {
				clearTimeout(presetTimerRef.current);
				presetTimerRef.current = null;
			}
		};
	}, [checkAnchorPosition]);

	useEffect(() => {
		setShowDeleteConfirm(false);
		setPartPreview(null);
	}, [props.traitSetID]);

	useEffect(() => {
		checkAnchorPosition();
	}, [props.character, props.viewY, checkAnchorPosition]);

	const prevOpenRef = useRef<boolean | undefined>(props.open);
	useEffect(() => {
		const wasOpen = prevOpenRef.current;
		const isOpen = props.open;
		prevOpenRef.current = isOpen;
		setShowDeleteConfirm(false);
		let timer: ReturnType<typeof setTimeout> | null = null;
		if (isOpen && !wasOpen) {
			focusFirstInput();
			checkAnchorPosition();
			timer = setTimeout(() => {
				checkAnchorPosition();
			}, 220);
		} else if (!isOpen && rootElRef.current) {
			rootElRef.current.style.setProperty('--editor-shift-y', '0px');
			rootElRef.current.style.setProperty('--arrow-shift-y', '0px');
		}
		return () => {
			if (timer) clearTimeout(timer);
		};
	}, [props.open, focusFirstInput, checkAnchorPosition]);

	return {
		rootElRef,
		inputNameRef,
		imageFileInputRef,
		scrollPosition,
		anchorPosition,
		showDeleteConfirm,
		setShowDeleteConfirm,
		uploadError,
		setUploadError,
		styleOptions: STYLE_OPTIONS,
		traitSet,
		character,
		traitSetID,
		name,
		setName,
		description,
		setDescription,
		tags,
		setTags,
		noun,
		setNoun,
		plural,
		setPlural,
		styleBody,
		setStyleBody,
		isName,
		isFullWidthSpan,
		partPreview,
		setPartPreview,
		partCells,
		effectivePartCells,
		isPartsPreview,
		isRowBody,
		hasParts,
		hasCustomParts,
		activePartKeys,
		togglePartCell,
		getPartMarker,
		setPartMarker,
		addChildPartSlot,
		setPartCell,
		removePartCell,
		resetParts,
		branchShares,
		setBranchShare,
		hasCustomBranch,
		templateEntry,
		restorableTraitNames,
		ringSpread,
		setRingSpread,
		ringDistance,
		setRingDistance,
		ringAngle,
		setRingAngle,
		ringAngleLabel,
		scaleAngle,
		setScaleAngle,
		scaleAngleLabel,
		scaleDistance,
		setScaleDistance,
		ringScaleY,
		setRingScaleY,
		ringScaleX,
		setRingScaleX,
		scaleDieValue,
		setScaleDieValue,
		imageURL,
		setImageURL,
		imageAlignment,
		setImageAlignment,
		imageHeight,
		setImageHeight,
		imageWidth,
		setImageWidth,
		imageCaption,
		setImageCaption,
		imageLayout,
		setImageLayout,
		addTraitInEditor,
		includeOut,
		setIncludeOut,
		endWord,
		setEndWord,
		hasCounterTrait,
		ratingLadder,
		setRatingLadder,
		isPool,
		setIsPool,
		setRating,
		setSetRating,
		setSpendable,
		setSetSpendable,
		setEditableOnSheet,
		setSetEditableOnSheet,
		setHitches,
		setSetHitches,
		reservedSlots,
		setReservedSlots,
		traitColumns,
		setTraitColumns,
		setVisibility,
		setSetVisibility,
		cycleSetVisibility,
		setPillar,
		setSetPillar,
		resolvedPillar,
		presetSaved,
		saveSetAsPreset,
		characterCustomPillars,
		hasTrackPart,
		setHasTrackPart,
		setSubtraits,
		openSetSubtrait,
		removeSetSubtrait,
		createSubtrait,
		setSfxItems,
		addSetSfx,
		updateSetSfx,
		removeSetSfx,
		trackLabel,
		setTrackLabel,
		ratingDisplay,
		setRatingDisplay,
		labelPosition,
		setLabelPosition,
		counterLabel,
		setCounterLabel,
		ringNoun,
		setRingNoun,
		pipCount,
		setPipCount,
		pipsPerRow,
		setPipsPerRow,
		pipsConnected,
		setPipsConnected,
		pipsFilled,
		setPipsFilled,
		pipLabels,
		setPipLabels,
		frameColorTokens,
		borderOptions,
		resolvedBorder,
		borderShape,
		setBorderShape,
		borderWidth,
		setBorderWidth,
		borderColor,
		setBorderColor,
		borderCorner,
		setBorderCorner,
		borderDash,
		setBorderDash,
		frameTint,
		setFrameTint,
		portraitFrameOptions,
		traitArrayOptions,
		portraitFrameShape,
		setPortraitFrameShape,
		traitArrayMode,
		setTraitArrayMode,
		arcStrokeMode,
		setArcStrokeMode,
		hasPortraitOrArray,
		frameWidth,
		setFrameWidth,
		frameColor,
		setFrameColor,
		frameDash,
		setFrameDash,
		frameSize,
		setFrameSize,
		framePosition,
		setFramePosition,
		frameImageUrl,
		setFrameImageUrl,
		frameImageAlignment,
		setFrameImageAlignment,
		frameImageZoom,
		setFrameImageZoom,
		setFrameImage,
		uploadPortraitImageProcess,
		imageZoom,
		setImageZoom,
		scrollable,
		needsDiceUI,
		allowsTraitColumns,
		editorDock,
		setEditorDock,
		branchArrows,
		setBranchArrows,
		headerMode,
		setHeaderMode,
		headerAlign,
		setHeaderAlign,
		verticalAlign,
		setVerticalAlign,
		cssClass,
		selectElement,
		focusFirstInput,
		targetValue,
		setProperty,
		promptDeleteTraitSet,
		cancelDeleteTraitSet,
		confirmDeleteTraitSet,
		restoreTrait,
		setRingConfig,
		resetRingPlacement,
		setCustomProperty,
		styleLabel,
		styleLabelPlaceholder,
		setStyleLabel,
		hasLabelContent,
		setImageConfig,
		uploadImageStart,
		uploadImageProcess,
		removeImage,
		isRatingIncluded,
		toggleRatingOption,
		getDieDisplayValue,
		updateCharacter,
		commitCharacter,
		ensurePipStruct,
		setPipProperty,
		checkAnchorPosition,
		checkScrollPosition,
		partsSpec,
		isRingFrame,
		normalizeEffectiveParts,
		editablePartCells,
		rebuildParts,
		partsHaveTrack,
		currentPartRatingPlacement,
	};
}

export type TraitSetEditorApi = ReturnType<typeof useTraitSetEditorState>;

export const TraitSetEditorContext = createContext<TraitSetEditorApi | null>(null);

export interface TraitSetEditorProviderProps {
	value: TraitSetEditorApi;
	children: ReactNode;
}

export function TraitSetEditorProvider({ value, children }: TraitSetEditorProviderProps) {
	return <TraitSetEditorContext.Provider value={value}>{children}</TraitSetEditorContext.Provider>;
}

export function useTraitSetEditor(): TraitSetEditorApi {
	const api = useContext(TraitSetEditorContext);
	if (!api) throw new Error('useTraitSetEditor: useTraitSetEditor() called outside TraitSetEditorProvider');
	return api;
}

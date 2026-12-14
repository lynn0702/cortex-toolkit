import { useCallback, useMemo, useRef, type ChangeEvent as ReactChangeEvent, type RefObject } from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	ensureView,
	getRingBadgeDie,
	getView,
	setRingBadgeDie,
	type Character,
	type CharacterCurioCustom,
	type ImageConfig,
	type ImageLayoutMode,
	type RingConfig,
	type TraitSet,
} from '@engine/model.ts';
import {
	normalizeRingSize,
	normalizeZoom,
	resolveBorder,
	resolveFrame,
	type BorderConfig,
	type BorderShape,
	type FrameConfig,
	type PortraitFrameShape,
	type TraitArrayMode,
} from '@engine/frame-geometry.ts';
import { getCharacterColorTokens } from '@engine/color-palette.ts';

export type MutableFrameConfig = Partial<FrameConfig> & {
	ring?: RingConfig | null;
	image?: { url?: string; alignment?: string; zoom?: number } | null;
	[k: string]: unknown;
};

export type MutableBorderConfig = Partial<BorderConfig> & Record<string, unknown>;

export interface UseTraitSetFrameDeps {
	character: Character;
	traitSetID: number;
	traitSet: TraitSet | null;
	styleBody: string;
	imageFileInputRef: RefObject<HTMLInputElement | null>;
	setUploadError: (err: string) => void;
	onUpdateCharacter: (character: Character) => void;
}

function normalizedFrameBaseFromSet(ts: TraitSet | null | undefined): MutableFrameConfig {
	const raw = getView(ts)?.frame;
	const res = resolveFrame(ts);
	if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
		const copy = structuredClone(raw) as MutableFrameConfig;
		if (res) {
			copy.shape = res.portraitShape;
			copy.array = res.array;
		}
		return copy;
	}
	if (res) {
		return {
			shape: res.portraitShape,
			array: res.array,
			span: [...res.span],
			...(res.traitsSpan ? { traitsSpan: [...res.traitsSpan] } : {}),
			color: res.color,
			stroke: res.stroke,
			...(res.size !== undefined ? { size: res.size } : {}),
			...(res.position ? { position: res.position } : {}),
			...(res.image ? { image: structuredClone(res.image) } : {}),
			...(res.ring ? { ring: structuredClone(res.ring) } : {}),
		};
	}
	return {
		shape: 'none',
		array: 'none',
		span: [0, 360],
		color: 'primary',
		stroke: '2px',
	};
}

function getFrameRing(view: CharacterCurioCustom | undefined): RingConfig | null {
	const f = view?.frame;
	if (!f || typeof f !== 'object') return null;
	return f.ring ?? null;
}

function syncArcTraitsSpan(ctk: CharacterCurioCustom, angle: number, spread: number) {
	const frameObj = typeof ctk.frame === 'object' && ctk.frame !== null ? (ctk.frame as MutableFrameConfig) : null;
	if (!frameObj || frameObj.array !== 'arc') return;
	const centerClock = angle + 180;
	const totalSpan = Math.max(15, (spread / 100) * 360);
	const nextSpan: [number, number] = [Math.round(centerClock - totalSpan / 2), Math.round(centerClock + totalSpan / 2)];
	frameObj.traitsSpan = nextSpan;
	if (Array.isArray(frameObj.span) && Math.abs((frameObj.span[1] ?? 360) - (frameObj.span[0] ?? 0)) < 360) {
		frameObj.span = [...nextSpan];
	}
}

export function useTraitSetFrame(deps: UseTraitSetFrameDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	const { character, traitSet, styleBody } = deps;

	const withClonedSet = useCallback(
		(fn: (nextChar: Character, nextSet: TraitSet, ctk: CharacterCurioCustom) => boolean | void) => {
			const d = depsRef.current;
			if (!d.character?.traitSets?.[d.traitSetID]) return;
			const nextChar = structuredClone(d.character);
			const nextSet = nextChar.traitSets[d.traitSetID];
			if (!nextSet) return;
			const ctk = ensureView(nextSet);
			const res = fn(nextChar, nextSet, ctk);
			if (res !== false) {
				depsRef.current = { ...d, character: nextChar, traitSet: nextSet };
				d.onUpdateCharacter(nextChar);
			}
		},
		[],
	);

	const normalizedFrameBase = useCallback((): MutableFrameConfig => {
		return normalizedFrameBaseFromSet(depsRef.current.traitSet);
	}, []);

	const applyRingField = <K extends keyof RingConfig>(
		nextSet: TraitSet,
		ctk: CharacterCurioCustom,
		key: K,
		value: RingConfig[K],
	) => {
		const frameObj = normalizedFrameBaseFromSet(nextSet);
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
		ctk.frame = frameObj;
	};

	const setRingConfig = useCallback(
		<K extends keyof RingConfig>(key: K, value: RingConfig[K]) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				applyRingField(nextSet, ctk, key, value);
			});
		},
		[withClonedSet],
	);

	const resetRingPlacement = useCallback(() => {
		withClonedSet((_nextChar, nextSet, ctk) => {
			const frameObj = normalizedFrameBaseFromSet(nextSet);
			frameObj.ring = {
				arcAngle: -90,
				arcSpread: 100,
				arcDistance: 0,
				scaleAngle: 0,
				scaleDistance: 0,
				scaleDieX: 0,
				scaleDieY: 0,
			};
			ctk.frame = frameObj;
		});
	}, [withClonedSet]);

	const ringSpread = useMemo(() => {
		const res = resolveFrame(traitSet);
		if (res?.array === 'arc' && res.traitsSpan) {
			const raw = ((res.traitsSpan[1] - res.traitsSpan[0]) / 360) * 100;
			return Math.max(10, Math.min(100, Math.round(raw)));
		}
		return getFrameRing(getView(traitSet))?.arcSpread ?? 100;
	}, [traitSet]);

	const ringAngle = useMemo(() => {
		const res = resolveFrame(traitSet);
		if (res?.array === 'arc' && res.traitsSpan) {
			let a = Math.round((res.traitsSpan[0] + res.traitsSpan[1]) / 2 - 180);
			while (a > 180) a -= 360;
			while (a < -180) a += 360;
			return a;
		}
		const cfg = getFrameRing(getView(traitSet));
		return cfg?.arcAngle ?? -90;
	}, [traitSet]);

	const setRingSpread = useCallback(
		(val: number) => {
			const num = Number(val);
			withClonedSet((_nextChar, nextSet, ctk) => {
				applyRingField(nextSet, ctk, 'arcSpread', num);
				const res = resolveFrame(nextSet);
				let angle = getFrameRing(getView(nextSet))?.arcAngle ?? -90;
				if (res?.array === 'arc' && res.traitsSpan) {
					angle = Math.round((res.traitsSpan[0] + res.traitsSpan[1]) / 2 - 180);
					while (angle > 180) angle -= 360;
					while (angle < -180) angle += 360;
				}
				syncArcTraitsSpan(ctk, angle, num);
			});
		},
		[withClonedSet],
	);

	const ringDistance = getFrameRing(getView(traitSet))?.arcDistance ?? 0;
	const setRingDistance = useCallback((val: number) => setRingConfig('arcDistance', Number(val)), [setRingConfig]);

	const setRingAngle = useCallback(
		(val: number) => {
			const num = Number(val);
			withClonedSet((_nextChar, nextSet, ctk) => {
				applyRingField(nextSet, ctk, 'arcAngle', num);
				const res = resolveFrame(nextSet);
				let spread = getFrameRing(getView(nextSet))?.arcSpread ?? 100;
				if (res?.array === 'arc' && res.traitsSpan) {
					const raw = ((res.traitsSpan[1] - res.traitsSpan[0]) / 360) * 100;
					spread = Math.max(10, Math.min(100, Math.round(raw)));
				}
				syncArcTraitsSpan(ctk, num, spread);
			});
		},
		[withClonedSet],
	);

	const ringAngleLabel = useMemo(() => {
		if (ringAngle === 0) return 'Bottom';
		if (ringAngle === -90) return 'Right';
		if (ringAngle === 90) return 'Left';
		if (ringAngle === 180 || ringAngle === -180) return 'Top';
		return (ringAngle > 0 ? '+' + ringAngle : ringAngle) + '°';
	}, [ringAngle]);

	const scaleAngle = getFrameRing(getView(traitSet))?.scaleAngle ?? 0;
	const setScaleAngle = useCallback((val: number) => setRingConfig('scaleAngle', Number(val)), [setRingConfig]);

	const scaleAngleLabel = useMemo(() => {
		if (scaleAngle === 0) return 'Bottom';
		if (scaleAngle === -90) return 'Right';
		if (scaleAngle === 90) return 'Left';
		if (scaleAngle === 180 || scaleAngle === -180) return 'Top';
		return (scaleAngle > 0 ? '+' + scaleAngle : scaleAngle) + '°';
	}, [scaleAngle]);

	const scaleDistance = getFrameRing(getView(traitSet))?.scaleDistance ?? 0;
	const setScaleDistance = useCallback((val: number) => setRingConfig('scaleDistance', Number(val)), [setRingConfig]);

	const ringScaleY = getFrameRing(getView(traitSet))?.scaleDieY ?? 0;
	const setRingScaleY = useCallback((val: number) => setRingConfig('scaleDieY', Number(val)), [setRingConfig]);

	const ringScaleX = getFrameRing(getView(traitSet))?.scaleDieX ?? 0;
	const setRingScaleX = useCallback((val: number) => setRingConfig('scaleDieX', Number(val)), [setRingConfig]);

	const scaleDieValue = useMemo(() => getRingBadgeDie(traitSet), [traitSet]);
	const setScaleDieValue = useCallback(
		(val: number) => {
			withClonedSet((_nextChar, nextSet) => {
				setRingBadgeDie(nextSet, val);
			});
		},
		[withClonedSet],
	);

	const setImageConfig = useCallback(
		<K extends keyof ImageConfig>(key: K, value: ImageConfig[K]) => {
			withClonedSet((_nextChar, _nextSet, ctk) => {
				ctk.imageConfig ??= {};
				if (value === undefined) {
					delete ctk.imageConfig[key];
				} else {
					ctk.imageConfig[key] = value;
				}
			});
		},
		[withClonedSet],
	);

	const imageURL = getView(traitSet)?.imageConfig?.url ?? '';
	const setImageURL = useCallback((val: string) => setImageConfig('url', val), [setImageConfig]);

	const imageAlignment = getView(traitSet)?.imageConfig?.alignment ?? 'center';
	const setImageAlignment = useCallback((val: string) => setImageConfig('alignment', val), [setImageConfig]);

	const imageHeight = getView(traitSet)?.imageConfig?.height ?? 'auto';
	const setImageHeight = useCallback((val: string) => setImageConfig('height', val), [setImageConfig]);

	const imageWidth = getView(traitSet)?.imageConfig?.width ?? '100%';
	const setImageWidth = useCallback((val: string) => setImageConfig('width', val), [setImageConfig]);

	const imageCaption = getView(traitSet)?.imageConfig?.caption ?? '';
	const setImageCaption = useCallback((val: string) => setImageConfig('caption', val), [setImageConfig]);

	const imageZoom = useMemo(() => {
		const cfgZoom = normalizeZoom(getView(traitSet)?.imageConfig?.zoom);
		return typeof cfgZoom === 'number' ? cfgZoom : 1;
	}, [traitSet]);
	const setImageZoom = useCallback((val: number) => setImageConfig('zoom', Number(val)), [setImageConfig]);

	const imageLayout: ImageLayoutMode = useMemo(() => {
		const l = getView(traitSet)?.imageConfig?.layout;
		return l === 'above' || l === 'below' ? l : 'overlay';
	}, [traitSet]);
	const setImageLayout = useCallback(
		(val: ImageLayoutMode) => setImageConfig('layout', val === 'overlay' ? undefined : val),
		[setImageConfig],
	);

	const uploadImageStart = useCallback(() => {
		depsRef.current.imageFileInputRef.current?.click();
	}, []);

	const uploadImageProcess = useCallback(
		(event: Event | ReactChangeEvent<HTMLInputElement>) => {
			depsRef.current.setUploadError('');
			const input = event.target as HTMLInputElement | null;
			if (!input?.files || !input.files.length) {
				setImageURL('');
				return;
			}
			characterCurioFunctions.processImageFile(input.files[0], 1280, 0.85).then(
				(dataURL: string) => {
					setImageURL(dataURL);
					input.value = '';
				},
				(error: unknown) => {
					depsRef.current.setUploadError(error instanceof Error ? error.message : 'Could not process that image.');
					input.value = '';
				},
			);
		},
		[setImageURL],
	);

	const removeImage = useCallback(() => {
		setImageURL('');
	}, [setImageURL]);

	const setFrameImage = useCallback(
		(key: 'url' | 'alignment' | 'zoom', value: string | number | undefined) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const frameObj = normalizedFrameBaseFromSet(nextSet);
				if (key === 'url' && value && (!frameObj.shape || frameObj.shape === 'none')) {
					frameObj.shape = 'circle';
				}
				frameObj.image ??= {};
				if (value === '' || value === undefined) {
					delete frameObj.image[key];
					if (key === 'url' && ctk.imageConfig && typeof ctk.imageConfig === 'object') {
						delete ctk.imageConfig.url;
					}
					if (Object.keys(frameObj.image).length === 0) {
						delete frameObj.image;
					}
				} else {
					(frameObj.image as Record<string, unknown>)[key] = value;
				}
				ctk.frame = frameObj;
			});
		},
		[withClonedSet],
	);

	const resolvedFrameMemo = useMemo(() => resolveFrame(traitSet), [traitSet]);

	const frameImageUrl = resolvedFrameMemo?.image?.url || getView(traitSet)?.imageConfig?.url || '';
	const setFrameImageUrl = useCallback((val: string) => setFrameImage('url', val), [setFrameImage]);

	const frameImageAlignment =
		resolvedFrameMemo?.image?.alignment || getView(traitSet)?.imageConfig?.alignment || 'center';
	const setFrameImageAlignment = useCallback((val: string) => setFrameImage('alignment', val), [setFrameImage]);

	const frameImageZoom = useMemo(() => {
		const z = normalizeZoom(resolvedFrameMemo?.image?.zoom ?? getView(traitSet)?.imageConfig?.zoom);
		return typeof z === 'number' ? z : 1;
	}, [resolvedFrameMemo, traitSet]);
	const setFrameImageZoom = useCallback((val: number) => setFrameImage('zoom', Number(val)), [setFrameImage]);

	const uploadPortraitImageProcess = useCallback(
		(event: Event | ReactChangeEvent<HTMLInputElement>) => {
			depsRef.current.setUploadError('');
			const input = event.target as HTMLInputElement | null;
			const files = input?.files;
			if (!files || !files.length) return;
			characterCurioFunctions.processImageFile(files[0], 1280, 0.85).then(
				(dataURL: string) => {
					setFrameImageUrl(dataURL);
					if (input) input.value = '';
				},
				(error: unknown) => {
					depsRef.current.setUploadError(error instanceof Error ? error.message : 'Could not process that image.');
					if (input) input.value = '';
				},
			);
		},
		[setFrameImageUrl],
	);

	const frameColorTokens = useMemo(() => getCharacterColorTokens(character, 'frame'), [character]);

	const borderOptions = useMemo(
		() => [
			{ id: 'none', label: 'None' },
			{ id: 'block', label: 'Block' },
			{ id: 'line', label: 'Line' },
		],
		[],
	);

	const resolvedBorder = useMemo(() => resolveBorder(traitSet), [traitSet]);

	const normalizedBorderObjForSet = (nextSet: TraitSet, defaultShape: BorderShape): MutableBorderConfig => {
		const cur = resolveBorder(nextSet);
		const obj: MutableBorderConfig = {
			shape: defaultShape,
			color: cur.color || (defaultShape === 'line' ? 'strong' : 'primary'),
			stroke: cur.stroke || '2px',
		};
		if (defaultShape === 'block') {
			obj.corner = cur.corner === 'cut' ? 'cut' : cur.corner === 0 ? 0 : 8;
		}
		if (cur.dash) {
			obj.dash = cur.dash;
		}
		return obj;
	};

	const setBorderShape = useCallback(
		(shape: BorderShape) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				ctk.border = shape === 'none' ? 'none' : normalizedBorderObjForSet(nextSet, shape);
			});
		},
		[withClonedSet],
	);

	const borderShape: BorderShape = resolvedBorder.shape;

	const setBorderProp = useCallback(
		(key: string, value: unknown) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const curBorder = resolveBorder(nextSet);
				const shape = curBorder.shape === 'none' ? 'block' : curBorder.shape;
				const obj = normalizedBorderObjForSet(nextSet, shape);
				if (value === undefined || value === '') {
					delete obj[key];
				} else {
					obj[key] = value;
				}
				ctk.border = obj;
			});
		},
		[withClonedSet],
	);

	const borderWidth = resolvedBorder.stroke || '2px';
	const setBorderWidth = useCallback(
		(stroke: string) => setBorderProp('stroke', stroke && stroke.trim() ? stroke.trim() : '2px'),
		[setBorderProp],
	);

	const borderColor = resolvedBorder.color || 'primary';
	const setBorderColor = useCallback((color: string) => setBorderProp('color', color || 'primary'), [setBorderProp]);

	const borderCorner: 'square' | 'round' | 'cut' = useMemo(() => {
		const c = resolvedBorder.corner;
		if (c === 'cut') return 'cut';
		if (c === 0) return 'square';
		return 'round';
	}, [resolvedBorder.corner]);

	const setBorderCorner = useCallback(
		(val: 'square' | 'round' | 'cut') => {
			const mapped = val === 'cut' ? 'cut' : val === 'square' ? 0 : 8;
			setBorderProp('corner', mapped);
		},
		[setBorderProp],
	);

	const borderDash = resolvedBorder.dash || '';
	const setBorderDash = useCallback((dash: string) => setBorderProp('dash', dash.trim() || undefined), [setBorderProp]);

	const setFrameTint = useCallback(
		(tint: string) => {
			withClonedSet((_nextChar, _nextSet, ctk) => {
				const trimmed = String(tint || '').trim();
				if (trimmed) {
					ctk.tint = trimmed;
				} else {
					delete ctk.tint;
				}
			});
		},
		[withClonedSet],
	);

	const frameTint = useMemo(() => {
		const t = getView(traitSet)?.tint;
		return typeof t === 'string' ? t : '';
	}, [traitSet]);

	const portraitFrameOptions = useMemo(
		() => [
			{ id: 'none', label: 'None' },
			{ id: 'circle', label: 'Circle' },
			{ id: 'square', label: 'Square' },
			{ id: 'round', label: 'Round' },
			{ id: 'cut', label: 'Cut' },
		],
		[],
	);

	const traitArrayOptions = useMemo(
		() => [
			{ id: 'none', label: 'None' },
			{ id: 'ring', label: 'Ring' },
			{ id: 'arc', label: 'Arc' },
		],
		[],
	);

	const portraitFrameShape: PortraitFrameShape = resolvedFrameMemo?.portraitShape ?? 'none';
	const setPortraitFrameShape = useCallback(
		(shape: PortraitFrameShape) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const f = normalizedFrameBaseFromSet(nextSet);
				f.shape = shape;
				if (!f.array) f.array = 'none';
				ctk.frame = f;
			});
		},
		[withClonedSet],
	);

	const traitArrayMode: TraitArrayMode = resolvedFrameMemo?.array ?? 'none';
	const setTraitArrayMode = useCallback(
		(mode: TraitArrayMode) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const f = normalizedFrameBaseFromSet(nextSet);
				f.array = mode;
				if (mode === 'ring') {
					if (!f.shape || (f.shape as string) === 'block' || (f.shape as string) === 'line') {
						f.shape = 'circle';
					}
					f.span = [0, 360];
					delete f.traitsSpan;
				} else if (mode === 'arc') {
					if ((f.shape as string) === 'block' || (f.shape as string) === 'line') {
						f.shape = f.image?.url ? 'circle' : 'none';
					} else if (!f.shape) {
						f.shape = f.image?.url ? 'circle' : 'none';
					}
					if (!Array.isArray(f.traitsSpan) || f.traitsSpan.length < 2) {
						f.traitsSpan = f.shape === 'none' ? [-55, 55] : [45, 135];
					}
					f.ring ??= {};
					let a = Math.round((f.traitsSpan[0] + f.traitsSpan[1]) / 2 - 180);
					while (a > 180) a -= 360;
					while (a < -180) a += 360;
					f.ring.arcAngle = a;
					f.ring.arcSpread = Math.max(10, Math.min(100, Math.round(((f.traitsSpan[1] - f.traitsSpan[0]) / 360) * 100)));
					f.span ??= [0, 360];
				} else {
					if (f.shape === 'ring' || f.shape === 'arc') {
						f.shape = 'circle';
					}
				}
				ctk.frame = f;
			});
		},
		[withClonedSet],
	);

	const arcStrokeMode: 'full' | 'arc' = useMemo(() => {
		return resolvedFrameMemo &&
			Math.abs((resolvedFrameMemo.span?.[1] ?? 360) - (resolvedFrameMemo.span?.[0] ?? 0)) < 360
			? 'arc'
			: 'full';
	}, [resolvedFrameMemo]);

	const setArcStrokeMode = useCallback(
		(val: 'full' | 'arc') => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const f = normalizedFrameBaseFromSet(nextSet);
				if (val === 'arc') {
					const tSpan = Array.isArray(f.traitsSpan) && f.traitsSpan.length >= 2 ? f.traitsSpan : [45, 135];
					f.span = [Number(tSpan[0]) || 45, Number(tSpan[1]) || 135];
				} else {
					f.span = [0, 360];
				}
				ctk.frame = f;
			});
		},
		[withClonedSet],
	);

	const setFrameWidth = useCallback(
		(stroke: string) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const f = normalizedFrameBaseFromSet(nextSet);
				if (stroke && stroke.trim() && stroke.trim() !== '2px') {
					f.stroke = stroke.trim();
				} else {
					delete f.stroke;
				}
				ctk.frame = f;
			});
		},
		[withClonedSet],
	);
	const frameWidth = resolvedFrameMemo?.stroke ?? '2px';

	const setFrameColor = useCallback(
		(color: string) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const f = normalizedFrameBaseFromSet(nextSet);
				if (color && color !== 'primary') {
					f.color = color;
				} else {
					delete f.color;
				}
				ctk.frame = f;
			});
		},
		[withClonedSet],
	);
	const frameColor = resolvedFrameMemo?.color ?? 'primary';

	const setFrameDash = useCallback(
		(dash: string) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const f = normalizedFrameBaseFromSet(nextSet);
				if (dash && dash.trim()) {
					f.dash = dash.trim();
				} else {
					delete f.dash;
				}
				ctk.frame = f;
			});
		},
		[withClonedSet],
	);
	const frameDash = resolvedFrameMemo?.dash ?? '';

	const setFrameSize = useCallback(
		(size: number | null) => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const f = normalizedFrameBaseFromSet(nextSet);
				const normalized = size === null ? undefined : normalizeRingSize(size);
				if (normalized !== undefined) {
					f.size = normalized;
				} else {
					delete f.size;
				}
				ctk.frame = f;
			});
		},
		[withClonedSet],
	);
	const frameSize: number | null = typeof resolvedFrameMemo?.size === 'number' ? resolvedFrameMemo.size : null;

	const setFramePosition = useCallback(
		(pos: 'left' | 'center' | 'right') => {
			withClonedSet((_nextChar, nextSet, ctk) => {
				const f = normalizedFrameBaseFromSet(nextSet);
				if (pos === 'center' || pos === 'right') {
					f.position = pos;
				} else {
					delete f.position;
				}
				ctk.frame = f;
			});
		},
		[withClonedSet],
	);
	const framePosition: 'left' | 'center' | 'right' =
		resolvedFrameMemo?.position === 'center' || resolvedFrameMemo?.position === 'right'
			? resolvedFrameMemo.position
			: 'left';

	const hasPortraitOrArray =
		portraitFrameShape !== 'none' ||
		Boolean(frameImageUrl) ||
		traitArrayMode !== 'none' ||
		styleBody === 'portrait-ring';

	return {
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
		setBorderProp,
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
	};
}

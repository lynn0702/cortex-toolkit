import { AlertTriangle, Check, ChevronDown, ChevronUp, Download, LayoutGrid, Save, Upload } from 'lucide-react';
import {
	Fragment,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ChangeEvent,
	type FocusEvent as ReactFocusEvent,
} from 'react';
import {
	DIE_LADDER,
	ensureView,
	getRating,
	getView,
	ratingDice,
	resolvePpDelta,
	resolveSubtraitNoun,
	type Character,
	type Trait,
	type TraitSet,
} from '@engine/model.ts';
import { characterCurioFunctions, type SetPresetEntry } from '@engine/functions.ts';
import type { EditingPath } from '@/hooks/useHistory.ts';
import { cn } from '@/lib/utils';
import { ModalDialog } from './ModalDialog.tsx';
import { TraitSetBlock } from './TraitSetBlock.tsx';
import { TraitSetEditor } from './TraitSetEditor.tsx';
import { TraitEditor } from './TraitEditor.tsx';

export interface TraitSetMiniProps {
	initialSet?: TraitSet | null;
	editingPreset?: SetPresetEntry | null;
	character?: Character;
	applyLabel?: string;
	onClose?: () => void;
	onSaved?: (preset: SetPresetEntry) => void;
	onApplyToSet?: (updatedSet: TraitSet) => void;
}

interface Crumb {
	label: string;
	selector: EditingPath | null;
}

const PREVIEW_SUBMODES: ReadonlyArray<{ id: 'edit' | 'play' | 'print'; label: string }> = [
	{ id: 'edit', label: 'Edit' },
	{ id: 'play', label: 'Play' },
	{ id: 'print', label: 'Print' },
];
const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

const NARROW_MEDIA = '(max-width: 56.25rem)';
const NON_KEYBOARD_INPUT_TYPES = new Set([
	'checkbox',
	'radio',
	'range',
	'button',
	'submit',
	'reset',
	'file',
	'color',
	'hidden',
]);

function createWorkingSet(source?: Partial<TraitSet> | Record<string, unknown> | null): TraitSet {
	if (source) {
		const copy = characterCurioFunctions.cloneDeep(source) as TraitSet;
		if (!copy.id) copy.id = characterCurioFunctions.generateUUID();
		ensureView(copy);
		if (!Array.isArray(copy.traits)) copy.traits = [];
		return copy;
	}
	return {
		id: characterCurioFunctions.generateUUID(),
		name: 'New Set',
		noun: '',
		traits: [
			{
				id: characterCurioFunctions.generateUUID(),
				name: 'New Trait',
				rating: { type: 'Die', value: [8] },
				traits: [],
			},
		],
		view: {
			header: 'top',
			ratingDisplay: 'rating',
		},
	};
}

function buildWorkingCharacter(
	hostCharacter?: Character,
	sourceSet?: Partial<TraitSet> | Record<string, unknown> | null,
): Character {
	const hostView = hostCharacter ? getView(hostCharacter) : undefined;
	return {
		id: 'mini-preview-character',
		name: hostCharacter?.name || 'Preview',
		dateCreated: new Date().toISOString(),
		dateModified: new Date().toISOString(),
		...(hostView ? { view: structuredClone(hostView) } : {}),
		traitSets: [createWorkingSet(sourceSet)],
	};
}

function isVirtualKeyboardTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	if (!target.closest('.mini-inspector-pane, .mini-save-section')) return false;
	if ('disabled' in target && (target as HTMLInputElement).disabled) return false;
	if ('readOnly' in target && (target as HTMLInputElement).readOnly) return false;
	if (target instanceof HTMLTextAreaElement) return true;
	if (target.isContentEditable || target.getAttribute('contenteditable') === 'true') return true;
	if (target instanceof HTMLInputElement) {
		const type = (target.type || 'text').toLowerCase();
		return !NON_KEYBOARD_INPUT_TYPES.has(type);
	}
	return false;
}

export function TraitSetMini({
	initialSet,
	editingPreset,
	character,
	applyLabel,
	onClose,
	onSaved,
	onApplyToSet,
}: TraitSetMiniProps) {
	const [workingCharacter, setWorkingCharacter] = useState<Character>(() =>
		buildWorkingCharacter(character, editingPreset?.preset ?? initialSet),
	);
	const [editing, setEditing] = useState<EditingPath>(['traitSet', 0]);
	const [previewSubmode, setPreviewSubmode] = useState<'edit' | 'play' | 'print'>('edit');

	const [activeReplaceId, setActiveReplaceId] = useState<string | undefined>(() => editingPreset?.id || undefined);
	const [presetLabel, setPresetLabel] = useState<string>(() => editingPreset?.label || '');
	const [presetBlurb, setPresetBlurb] = useState<string>(() => editingPreset?.blurb || '');
	const [saveStatusMessage, setSaveStatusMessage] = useState<string>('');
	const [saveErrorMessage, setSaveErrorMessage] = useState<string>('');
	const [savedVersion, setSavedVersion] = useState<number>(0);

	const fileImportInputRef = useRef<HTMLInputElement | null>(null);
	const bodyElRef = useRef<HTMLDivElement | null>(null);

	const [isNarrowViewport, setIsNarrowViewport] = useState(false);
	const [userCollapsedPreview, setUserCollapsedPreview] = useState(false);
	const [isTextEntryFocused, setIsTextEntryFocused] = useState(false);
	const [isVisualViewportCompressed, setIsVisualViewportCompressed] = useState(false);
	const [keyboardPeekOverride, setKeyboardPeekOverride] = useState(false);

	const characterRef = useRef(character);
	characterRef.current = character;

	const prevSourceRef = useRef<{ preset: typeof editingPreset; initial: typeof initialSet }>({
		preset: editingPreset,
		initial: initialSet,
	});
	useEffect(() => {
		if (prevSourceRef.current.preset === editingPreset && prevSourceRef.current.initial === initialSet) {
			return;
		}
		prevSourceRef.current = { preset: editingPreset, initial: initialSet };
		if (editingPreset) {
			setActiveReplaceId(editingPreset.id);
			setPresetLabel(editingPreset.label || '');
			setPresetBlurb(editingPreset.blurb || '');
			setWorkingCharacter(buildWorkingCharacter(characterRef.current, editingPreset.preset));
			setEditing(['traitSet', 0]);
			setSaveStatusMessage('');
			setSaveErrorMessage('');
		} else if (initialSet) {
			setActiveReplaceId(undefined);
			setPresetLabel('');
			setPresetBlurb('');
			setWorkingCharacter(buildWorkingCharacter(characterRef.current, initialSet));
			setEditing(['traitSet', 0]);
			setSaveStatusMessage('');
			setSaveErrorMessage('');
		}
	}, [editingPreset, initialSet]);

	const workingSet = workingCharacter?.traitSets?.[0] ?? null;

	const editingType = useMemo<'traitSet' | 'trait' | 'subtrait'>(() => {
		if (!Array.isArray(editing) || editing.length < 3) return 'traitSet';
		if (editing[0] === 'subtrait') return 'subtrait';
		if (editing[0] === 'trait') return 'trait';
		return 'traitSet';
	}, [editing]);

	const traitPath = useMemo<number[]>(() => {
		if (!Array.isArray(editing)) return [];
		if (editingType === 'trait') {
			return editing
				.slice(2, 5)
				.map((n) => Number(n))
				.filter((n) => Number.isFinite(n) && n >= 0);
		}
		if (editingType === 'subtrait') {
			if (editing.length >= 4) {
				return editing
					.slice(2, 5)
					.map((n) => Number(n))
					.filter((n) => Number.isFinite(n) && n >= 0);
			}
			const u = Number(editing[2]);
			return Number.isFinite(u) && u >= 0 ? [0, u] : [];
		}
		return [];
	}, [editing, editingType]);

	const traitID = traitPath.length >= 1 ? traitPath[0] : -1;
	const subtraitID = traitPath.length >= 2 ? traitPath[1] : -1;

	const resolvedTraitChain = useMemo<Trait[]>(() => {
		if (!workingSet || !Array.isArray(workingSet.traits) || !traitPath.length) return [];
		const chain: Trait[] = [];
		let currentList: Trait[] | undefined = workingSet.traits;
		for (const idx of traitPath) {
			if (!Array.isArray(currentList) || !currentList[idx]) return [];
			const node: Trait = currentList[idx];
			chain.push(node);
			currentList = node.traits;
		}
		return chain;
	}, [workingSet, traitPath]);

	const activeTraitNode = resolvedTraitChain.length ? resolvedTraitChain[resolvedTraitChain.length - 1] : null;

	const crumbs = useMemo<Crumb[]>(() => {
		const setLabel = workingSet?.name || 'Set';
		const list: Crumb[] = [{ label: setLabel, selector: ['traitSet', 0] }];
		if (editingType === 'subtrait') {
			for (let k = 1; k < resolvedTraitChain.length; k++) {
				const node = resolvedTraitChain[k];
				const isLast = k === resolvedTraitChain.length - 1;
				list.push({
					label: resolveSubtraitNoun(node, workingSet),
					selector: isLast ? null : ['subtrait', 0, ...traitPath.slice(0, k + 1)],
				});
			}
		} else if (editingType === 'trait') {
			for (let k = 0; k < resolvedTraitChain.length; k++) {
				const node = resolvedTraitChain[k];
				const isLast = k === resolvedTraitChain.length - 1;
				const label =
					k === 0
						? node?.name || (workingSet?.noun ? `New ${workingSet.noun}` : 'Trait')
						: node?.name || node?.noun || 'Subtrait';
				list.push({
					label,
					selector: isLast ? null : ['trait', 0, ...traitPath.slice(0, k + 1)],
				});
			}
		}
		return list;
	}, [workingSet, editingType, resolvedTraitChain, traitPath]);

	const onSelectElement = useCallback((sel: EditingPath) => {
		if (Array.isArray(sel) && (sel[0] === 'trait' || sel[0] === 'subtrait') && sel.length >= 3) {
			setEditing([sel[0], 0, ...sel.slice(2)]);
			return;
		}
		setEditing(['traitSet', 0]);
	}, []);

	const onUpdateCharacter = useCallback((nextChar: Character) => {
		if (nextChar) {
			setWorkingCharacter(nextChar);
		}
	}, []);

	const onAddTrait = useCallback(() => {
		setWorkingCharacter((prev) => {
			const next = structuredClone(prev);
			const ts = next.traitSets?.[0];
			if (!ts) return prev;
			const noun = ts.noun && ts.noun.length ? ts.noun : 'Trait';
			const trait = structuredClone(characterCurioFunctions.defaultTrait) as unknown as Trait;
			trait.name = characterCurioFunctions.nextUniqueName(
				(Array.isArray(ts.traits) ? ts.traits : []).map((tr) => tr?.name),
				`New ${noun}`,
			);
			const setR = getRating(ts);
			if (setR?.type === 'Pip') {
				trait.rating = { value: [false] };
			} else if (setR?.type === 'Counter') {
				trait.rating = { value: [typeof setR.value?.[0] === 'number' ? setR.value[0] : 0] };
			} else if (setR?.type === 'Dice') {
				const setDice = ratingDice(setR);
				trait.rating = { value: setDice.length ? [...setDice] : [8, 8] };
				if (ts.pool === true) trait.pool = true;
			} else if (ts.rating === null) {
				delete trait.rating;
			} else {
				const allowed = characterCurioFunctions.getTraitSetRatings(ts);
				const cur =
					trait.rating && trait.rating.type === 'Die' && Array.isArray(trait.rating.value)
						? Number(trait.rating.value[0]) || 0
						: 0;
				const isDefaultLadder = allowed.length === DIE_LADDER.length && allowed.every((x, i) => x === DIE_LADDER[i]);
				if (allowed.length > 0 && !allowed.includes(cur)) {
					trait.rating = isDefaultLadder
						? { type: 'Die', value: [allowed[0]] }
						: { type: 'Die', value: [allowed[0]], range: allowed.slice() };
				} else if (!isDefaultLadder && allowed.length > 0 && trait.rating) {
					trait.rating.range = allowed.slice();
				}
			}

			const templateSubs = Array.isArray(ts.traits?.[0]?.traits) ? ts.traits[0].traits : [];
			if (!Array.isArray(trait.traits)) trait.traits = [];
			for (const st of templateSubs) {
				if (!st || typeof st !== 'object' || resolvePpDelta(st) !== 0 || getView(st)?.part === 'block') continue;
				const copySub = characterCurioFunctions.cloneDeep(st);
				copySub.id = characterCurioFunctions.generateUUID();
				trait.traits.push(copySub);
			}

			if (!Array.isArray(ts.traits)) ts.traits = [];
			ts.traits.push(trait);
			return next;
		});
	}, []);

	const onRemoveTrait = useCallback((_setIdx: number, tIdx: number) => {
		setWorkingCharacter((prev) => {
			const next = structuredClone(prev);
			const ts = next.traitSets?.[0];
			if (!ts || !Array.isArray(ts.traits)) return prev;
			if (tIdx >= 0 && tIdx < ts.traits.length) {
				ts.traits.splice(tIdx, 1);
			}
			return next;
		});
		setEditing(['traitSet', 0]);
	}, []);

	const derivedId = useMemo(() => characterCurioFunctions.derivePresetId(presetLabel), [presetLabel]);
	const hasCollision = useMemo(() => {
		void savedVersion;
		if (!derivedId) return false;
		return characterCurioFunctions.hasPresetCollision(derivedId, activeReplaceId);
	}, [savedVersion, derivedId, activeReplaceId]);

	function saveAsPresetCard() {
		setSaveErrorMessage('');
		setSaveStatusMessage('');

		const label = (presetLabel || '').trim();
		if (!label) {
			setSaveErrorMessage('Preset label is required.');
			return;
		}

		const id = derivedId;
		if (!id) {
			setSaveErrorMessage('Could not derive preset ID from label.');
			return;
		}

		const cardPayload = characterCurioFunctions.cloneDeep(workingSet);
		const saved = characterCurioFunctions.saveCustomSetPreset(cardPayload, {
			label,
			blurb: presetBlurb.trim(),
			replaceId: activeReplaceId,
		});

		if (saved) {
			if (editingPreset) {
				setActiveReplaceId(saved.id);
			}
			setSavedVersion((v) => v + 1);
			setSaveStatusMessage(`Saved "${label}" into preset library.`);
			onSaved?.(saved);
		} else {
			setSaveErrorMessage('Could not save preset.');
		}
	}

	function applyToCurrentSheet() {
		if (!workingSet) return;
		onApplyToSet?.(characterCurioFunctions.cloneDeep(workingSet));
		onClose?.();
	}

	function exportCardJson() {
		const data = {
			format: 'character-curio-set',
			version: '0.2',
			exportedAt: new Date().toISOString(),
			traitSet: workingSet,
		};
		const jsonStr = JSON.stringify(data, null, 2);
		const blob = new Blob([jsonStr], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		const filename = `${(workingSet?.name || 'character-curio-card').toLowerCase().replace(/[^a-z0-9_-]/g, '-')}.card.json`;
		a.href = url;
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	}

	function triggerImportCardJson() {
		fileImportInputRef.current?.click();
	}

	function onFileImportSelected(ev: ChangeEvent<HTMLInputElement>) {
		const input = ev.target;
		const file = input?.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = (e) => {
			try {
				const parsed = JSON.parse(e.target?.result as string);
				const importedSet = parsed.traitSet || parsed;
				const nextChar = buildWorkingCharacter(characterRef.current, importedSet);
				setWorkingCharacter(nextChar);
				setEditing(['traitSet', 0]);
				setSaveErrorMessage('');
				setSaveStatusMessage(`Imported set "${nextChar.traitSets?.[0]?.name || 'Set'}".`);
			} catch {
				setSaveErrorMessage('Invalid set JSON file.');
			}
		};
		reader.readAsText(file);
		input.value = '';
	}

	const keyboardOpen = isNarrowViewport && (isTextEntryFocused || isVisualViewportCompressed);
	const effectivePreviewCollapsed = isNarrowViewport && (keyboardOpen ? !keyboardPeekOverride : userCollapsedPreview);

	const isTextEntryFocusedRef = useRef(isTextEntryFocused);
	isTextEntryFocusedRef.current = isTextEntryFocused;
	const isVisualViewportCompressedRef = useRef(isVisualViewportCompressed);
	isVisualViewportCompressedRef.current = isVisualViewportCompressed;
	const isNarrowViewportRef = useRef(isNarrowViewport);
	isNarrowViewportRef.current = isNarrowViewport;

	const baselineHeightRef = useRef(0);
	const lastIsLandscapeRef = useRef(false);
	const focusOutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const narrowMqlRef = useRef<MediaQueryList | null>(null);

	const getDialogElement = useCallback((): HTMLElement | null => {
		return (bodyElRef.current?.closest('dialog') as HTMLElement | null) ?? null;
	}, []);

	const clearViewportVars = useCallback(
		(dialogEl?: HTMLElement | null) => {
			const target = dialogEl ?? getDialogElement();
			target?.style.removeProperty('--mini-vvh');
			target?.style.removeProperty('--mini-vv-top');
		},
		[getDialogElement],
	);

	const syncViewportMetrics = useCallback(() => {
		if (typeof window === 'undefined') return;
		const narrowed = narrowMqlRef.current
			? narrowMqlRef.current.matches
			: Boolean(window.matchMedia?.(NARROW_MEDIA)?.matches);
		isNarrowViewportRef.current = narrowed;
		setIsNarrowViewport(narrowed);

		const vv = window.visualViewport;
		const layoutHeight = window.innerHeight || document.documentElement?.clientHeight || 0;
		const layoutWidth = window.innerWidth || document.documentElement?.clientWidth || 0;
		const isLandscape = layoutWidth > layoutHeight;
		const currentHeight = vv ? vv.height : layoutHeight;

		if (isLandscape !== lastIsLandscapeRef.current) {
			lastIsLandscapeRef.current = isLandscape;
			baselineHeightRef.current = currentHeight;
		} else if (!isTextEntryFocusedRef.current && (!vv || vv.height >= layoutHeight - 2)) {
			if (
				baselineHeightRef.current === 0 ||
				currentHeight >= baselineHeightRef.current * 0.9 ||
				currentHeight > baselineHeightRef.current
			) {
				baselineHeightRef.current = currentHeight;
			}
		}

		const wasCompressed = isVisualViewportCompressedRef.current;
		const vvCompressed = Boolean(narrowed && vv && layoutHeight > 0 && vv.height < layoutHeight * 0.78);
		const layoutCompressed = Boolean(
			narrowed &&
			baselineHeightRef.current > 0 &&
			layoutHeight < baselineHeightRef.current * 0.78 &&
			layoutHeight < 560,
		);
		const nextCompressed = vvCompressed || layoutCompressed;
		isVisualViewportCompressedRef.current = nextCompressed;
		setIsVisualViewportCompressed(nextCompressed);

		if (wasCompressed && !nextCompressed) {
			setKeyboardPeekOverride(false);
		}

		const dialogEl = getDialogElement();
		if (dialogEl) {
			if (narrowed && vv && layoutHeight > 0 && vv.height < layoutHeight - 2) {
				dialogEl.style.setProperty('--mini-vvh', `${Math.round(vv.height)}px`);
				dialogEl.style.setProperty('--mini-vv-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
			} else {
				clearViewportVars(dialogEl);
			}
		}
	}, [clearViewportVars, getDialogElement]);

	useEffect(() => {
		if (typeof window === 'undefined') return;
		narrowMqlRef.current = window.matchMedia?.(NARROW_MEDIA) ?? null;
		lastIsLandscapeRef.current = (window.innerWidth || 0) > (window.innerHeight || 0);
		syncViewportMetrics();
		narrowMqlRef.current?.addEventListener?.('change', syncViewportMetrics);
		window.addEventListener('resize', syncViewportMetrics);
		window.visualViewport?.addEventListener?.('resize', syncViewportMetrics);
		window.visualViewport?.addEventListener?.('scroll', syncViewportMetrics);
		return () => {
			if (focusOutTimerRef.current !== null) {
				clearTimeout(focusOutTimerRef.current);
				focusOutTimerRef.current = null;
			}
			narrowMqlRef.current?.removeEventListener?.('change', syncViewportMetrics);
			window.removeEventListener('resize', syncViewportMetrics);
			window.visualViewport?.removeEventListener?.('resize', syncViewportMetrics);
			window.visualViewport?.removeEventListener?.('scroll', syncViewportMetrics);
			clearViewportVars();
		};
	}, [clearViewportVars, syncViewportMetrics]);

	function onBodyFocusIn(ev: ReactFocusEvent<HTMLDivElement>) {
		if (focusOutTimerRef.current !== null) {
			clearTimeout(focusOutTimerRef.current);
			focusOutTimerRef.current = null;
		}
		if (isNarrowViewportRef.current && isVirtualKeyboardTarget(ev.target)) {
			setIsTextEntryFocused(true);
			const targetEl = ev.target as HTMLElement;
			queueMicrotask(() => {
				targetEl.scrollIntoView?.({ block: 'nearest' });
			});
		}
	}

	function onBodyFocusOut() {
		if (focusOutTimerRef.current !== null) {
			clearTimeout(focusOutTimerRef.current);
		}
		focusOutTimerRef.current = setTimeout(() => {
			focusOutTimerRef.current = null;
			const active = typeof document !== 'undefined' ? document.activeElement : null;
			const insideBody = active instanceof HTMLElement && bodyElRef.current?.contains(active);
			if (isNarrowViewportRef.current && insideBody && isVirtualKeyboardTarget(active)) {
				setIsTextEntryFocused(true);
				return;
			}
			setIsTextEntryFocused(false);
			setKeyboardPeekOverride(false);
			syncViewportMetrics();
		}, 60);
	}

	function togglePreviewCollapsed() {
		if (keyboardOpen) {
			setKeyboardPeekOverride((prev) => !prev);
		} else {
			setUserCollapsedPreview((prev) => !prev);
		}
	}

	const collapsedStyle = effectivePreviewCollapsed ? { display: 'none' } : undefined;

	return (
		<ModalDialog
			open={true}
			label="Set Builder"
			dialogClass="trait-set-mini-dialog trait-set-mini"
			onClose={() => onClose?.()}
		>
			<header className="mini-header">
				<div className="mini-header-left">
					<span className="mini-header-icon" aria-hidden="true">
						<LayoutGrid className="size-[1em]" />
					</span>
					<h2 id="trait-set-mini-title" className="mini-title">
						Set Builder
					</h2>
				</div>
				<div className="mini-header-actions">
					{character && (
						<button
							type="button"
							className={cn('btn-apply-sheet mini-header-apply-btn transition-colors', FOCUS_RING)}
							onClick={applyToCurrentSheet}
						>
							{applyLabel || 'Add to Sheet'}
						</button>
					)}
					<button
						type="button"
						className={cn('mini-close-btn transition-colors', FOCUS_RING)}
						aria-label="Close dialog"
						onClick={() => onClose?.()}
					>
						&times;
					</button>
				</div>
			</header>

			<div ref={bodyElRef} className="mini-body" onFocus={onBodyFocusIn} onBlur={onBodyFocusOut}>
				<section
					className={cn('mini-card-preview-section', effectivePreviewCollapsed && 'is-collapsed')}
					aria-label="Live Set Preview"
				>
					<div className="preview-mode-bar">
						<div className="preview-mode-heading">
							<span className="preview-mode-title">Preview</span>
							{effectivePreviewCollapsed && (
								<span className="preview-collapsed-summary">{workingSet?.name || 'Set'}</span>
							)}
						</div>
						<div className="preview-mode-actions">
							<div className="preview-mode-toggles" style={collapsedStyle} role="group" aria-label="Preview mode">
								{PREVIEW_SUBMODES.map((m) => (
									<button
										key={m.id}
										type="button"
										className={cn('mini-toggle-btn transition-colors', previewSubmode === m.id && 'active', FOCUS_RING)}
										aria-pressed={previewSubmode === m.id}
										onClick={() => setPreviewSubmode(m.id)}
									>
										{m.label}
									</button>
								))}
							</div>
							<button
								type="button"
								className={cn('mini-preview-collapse-btn transition-colors', FOCUS_RING)}
								aria-expanded={!effectivePreviewCollapsed}
								aria-controls="mini-live-preview-frame"
								aria-label={effectivePreviewCollapsed ? 'Show preview' : 'Hide preview'}
								onClick={togglePreviewCollapsed}
							>
								<span>{effectivePreviewCollapsed ? 'Show' : 'Hide'}</span>
								{effectivePreviewCollapsed ? (
									<ChevronDown className="size-[1em]" aria-hidden="true" />
								) : (
									<ChevronUp className="size-[1em]" aria-hidden="true" />
								)}
							</button>
						</div>
					</div>

					<div id="mini-live-preview-frame" style={collapsedStyle} className="mini-preview-sheet-frame">
						<div className={cn('character-sheet', `submode-${previewSubmode}`)}>
							<TraitSetBlock
								character={workingCharacter}
								traitSetID={0}
								submode={previewSubmode}
								editing={editing}
								onSelectElement={onSelectElement}
								onUpdateCharacter={onUpdateCharacter}
								onAddTrait={onAddTrait}
								onRemoveTrait={onRemoveTrait}
							/>
						</div>
					</div>
				</section>

				<div className="mini-authoring-column studio-panel-body mini-inspector-pane">
					{editingType !== 'traitSet' && (
						<nav className="studio-breadcrumb mini-breadcrumb" aria-label="Set breadcrumb">
							{crumbs.map((c, idx) => (
								<Fragment key={idx}>
									{idx > 0 && <span className="crumb-sep">›</span>}
									{c.selector ? (
										<button
											type="button"
											className={cn('crumb-link transition-colors', FOCUS_RING)}
											onClick={() => onSelectElement(c.selector!)}
										>
											{c.label}
										</button>
									) : (
										<span className="crumb-current">{c.label}</span>
									)}
								</Fragment>
							))}
						</nav>
					)}

					{(editingType === 'trait' || editingType === 'subtrait') && activeTraitNode ? (
						<TraitEditor
							key={`${editingType}-0-${traitPath.join('-')}`}
							character={workingCharacter}
							traitSetID={0}
							traitID={traitID}
							subtraitID={traitPath.length >= 2 ? subtraitID : undefined}
							traitPath={traitPath}
							isSetSubtrait={editingType === 'subtrait'}
							submode="edit"
							open={true}
							onSelectElement={onSelectElement}
							onUpdateCharacter={onUpdateCharacter}
							onRemoveTrait={onRemoveTrait}
						/>
					) : (
						<TraitSetEditor
							character={workingCharacter}
							traitSetID={0}
							open={true}
							standalone={true}
							onSelectElement={onSelectElement}
							onUpdateCharacter={onUpdateCharacter}
						/>
					)}
				</div>

				<section className="mini-save-section" aria-label="Save Preset">
					<h3 className="mini-save-title">Preset &amp; JSON</h3>

					<div className="mini-save-fields">
						<label className="mini-field">
							<span className="mini-field-label">Preset Name</span>
							<input
								value={presetLabel}
								onChange={(e) => setPresetLabel(e.target.value)}
								type="text"
								className={cn('mini-input transition-colors', FOCUS_RING)}
								placeholder="Preset name"
								aria-label="Preset Label"
							/>
							{hasCollision && (
								<div className="mini-collision-alert">A preset with ID &quot;{derivedId}&quot; already exists.</div>
							)}
						</label>

						<label className="mini-field">
							<span className="mini-field-label">Blurb</span>
							<input
								value={presetBlurb}
								onChange={(e) => setPresetBlurb(e.target.value)}
								type="text"
								className={cn('mini-input transition-colors', FOCUS_RING)}
								placeholder="Short description"
								aria-label="Preset Blurb"
							/>
						</label>

						{saveStatusMessage && (
							<div className="mini-save-status success">
								<Check className="size-[1em]" aria-hidden="true" /> {saveStatusMessage}
							</div>
						)}
						{saveErrorMessage && (
							<div className="mini-save-status error">
								<AlertTriangle className="size-[1em]" aria-hidden="true" /> {saveErrorMessage}
							</div>
						)}
					</div>

					<div className="mini-save-actions">
						{character && (
							<button
								type="button"
								className={cn('btn-apply-sheet transition-colors', FOCUS_RING)}
								onClick={applyToCurrentSheet}
							>
								{applyLabel || 'Add to Sheet'}
							</button>
						)}

						<button
							type="button"
							className={cn('btn-save-preset mini-save-preset-btn transition-colors', FOCUS_RING)}
							disabled={!presetLabel.trim() || hasCollision}
							onClick={saveAsPresetCard}
						>
							<Save className="size-[1em]" aria-hidden="true" /> Save Preset
						</button>

						<div className="mini-json-card-actions">
							<button
								type="button"
								className={cn('btn-json-action transition-colors', FOCUS_RING)}
								title="Export standalone .json set"
								onClick={exportCardJson}
							>
								<Download className="size-[1em]" aria-hidden="true" /> Export JSON
							</button>

							<button
								type="button"
								className={cn('btn-json-action transition-colors', FOCUS_RING)}
								title="Import standalone .json set"
								onClick={triggerImportCardJson}
							>
								<Upload className="size-[1em]" aria-hidden="true" /> Import JSON
							</button>
						</div>
					</div>
				</section>
			</div>

			<input
				ref={fileImportInputRef}
				type="file"
				accept=".json,application/json"
				className="sr-only"
				tabIndex={-1}
				aria-label="Import trait set file"
				onChange={onFileImportSelected}
			/>
		</ModalDialog>
	);
}

export default TraitSetMini;

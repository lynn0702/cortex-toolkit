import {
	forwardRef,
	Fragment,
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
	type ChangeEvent,
	type KeyboardEvent,
	type ReactNode,
	type TouchEvent,
} from 'react';
import {
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	ChevronUp,
	Code,
	Columns2,
	Dices,
	LayoutGrid,
	Palette,
	Settings,
	Trash2,
	X,
	type LucideIcon,
} from 'lucide-react';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	getRingBadgeDie,
	getView,
	isNameSet,
	isRingBadgeTrait,
	resolveSubtraitNoun,
	setRingBadgeDie,
	type Character,
	type Trait,
	type TraitSet,
} from '@engine/model.ts';
import type { DiceItem, DicePool, NamedPool } from '@engine/dice-pool.ts';
import { badgeVariants } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { EditingPath } from '@/hooks/useHistory.ts';
import { DiceRoller, type DiceRollerHandle, type RollerOutcomeSnapshot } from './DiceRoller.tsx';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export type StudioSheetTab = 'sheet' | 'page' | 'theme';
export type StudioEditingType = 'sheet' | 'traitSet' | 'trait' | 'subtrait' | 'scaleDie';

export interface StudioPropertiesContext {
	editingType: StudioEditingType;
	sheetTab: StudioSheetTab;
	traitSetID: number;
	traitID: number;
	subtraitID: number | undefined;
	traitPath: number[];
	activeTraitNode: Trait | null;
	traitSet: TraitSet | null;
}

export interface StudioPanelHandle {
	diceRoller: DiceRollerHandle | null;
	roll: (opts?: { forceDialog?: boolean }) => void;
	clearPool: () => void;
	openOutcomeDialog: () => void;
}

export interface StudioPanelProps {
	character?: Character | null;
	curiosities?: Character[];
	editing?: EditingPath;
	submode?: string | null;
	mode?: string;
	isOpen?: boolean;
	position?: 'left' | 'right';
	panelTab?: 'properties' | 'roller' | 'json';
	dicePool?: DicePool | null;
	oppositionPool?: DicePool | null;
	activePoolSide?: 'player' | 'opposition';
	namedPools?: NamedPool[];
	activePoolId?: string;
	poolVersion?: number;
	combineSeparate?: boolean;
	viewY?: number | null;
	drawerState?: 'staged' | 'split' | 'full';
	sheetTab?: StudioSheetTab;
	children?: ReactNode;
	renderProperties?: (ctx: StudioPropertiesContext) => ReactNode;
	jsonContent?: ReactNode;
	onPanelTabChange?: (tab: 'properties' | 'roller' | 'json') => void;
	onOpenChange?: (open: boolean) => void;
	onTogglePosition?: () => void;
	onSelectElement?: (selector: EditingPath) => void;
	onUpdateCharacter?: (character: Character) => void;
	onDrawerStateChange?: (state: 'staged' | 'split' | 'full') => void;
	onSheetTabChange?: (tab: StudioSheetTab) => void;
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
	onCombineSeparateChange?: (checked: boolean) => void;
}

const SHEET_TABS: { key: StudioSheetTab; Icon: LucideIcon; label: string }[] = [
	{ key: 'sheet', Icon: LayoutGrid, label: 'Sheet' },
	{ key: 'page', Icon: Columns2, label: 'Page' },
	{ key: 'theme', Icon: Palette, label: 'Style' },
];

interface Crumb {
	label: string;
	selector: EditingPath | null;
}

export const StudioPanel = forwardRef<StudioPanelHandle, StudioPanelProps>(function StudioPanel(
	{
		character,
		curiosities,
		editing = [],
		submode = 'edit',
		mode: _mode = 'character',
		isOpen = true,
		position = 'right',
		panelTab = 'properties',
		dicePool,
		oppositionPool,
		activePoolSide,
		namedPools,
		activePoolId,
		poolVersion = 0,
		combineSeparate,
		drawerState,
		sheetTab: controlledSheetTab,
		children,
		renderProperties,
		jsonContent,
		onPanelTabChange,
		onOpenChange,
		onTogglePosition,
		onSelectElement,
		onUpdateCharacter,
		onDrawerStateChange,
		onSheetTabChange,
		onAddDie,
		onRemoveDie,
		onClearPool,
		onClearOppositionPool,
		onSettlePP,
		onActivePoolSideChange,
		onActivePoolIdChange,
		onAddNamedPool,
		onRemoveNamedPool,
		onTogglePoolPP,
		onPoolMutate,
		onRequestOpenRoller,
		onOutcomeChange,
		onCombineSeparateChange,
	},
	forwardedRef,
) {
	const [editDrawerSize, setEditDrawerSize] = useState<'split' | 'full'>('split');
	const [internalSheetTab, setInternalSheetTab] = useState<StudioSheetTab>('sheet');
	const sheetTab = controlledSheetTab ?? internalSheetTab;

	const panelEl = useRef<HTMLElement | null>(null);
	const diceRollerRef = useRef<DiceRollerHandle | null>(null);
	const headerTouchStartYRef = useRef(0);

	const setSheetTab = useCallback(
		(next: StudioSheetTab) => {
			setInternalSheetTab(next);
			onSheetTabChange?.(next);
		},
		[onSheetTabChange],
	);

	function onHeaderTouchStart(event: TouchEvent<HTMLDivElement>) {
		if ((event.target as HTMLElement | null)?.closest('button, select')) return;
		headerTouchStartYRef.current = event.touches[0]?.clientY ?? 0;
	}

	function onHeaderTouchEnd(event: TouchEvent<HTMLDivElement>) {
		if (!headerTouchStartYRef.current) return;
		const endY = event.changedTouches[0]?.clientY ?? headerTouchStartYRef.current;
		const deltaY = endY - headerTouchStartYRef.current;
		headerTouchStartYRef.current = 0;
		if (submode === 'play') {
			const current = drawerState ?? 'staged';
			if (deltaY < -32 && current === 'split') {
				onDrawerStateChange?.('full');
			} else if (deltaY > 32) {
				onDrawerStateChange?.(current === 'full' ? 'split' : 'staged');
			}
			return;
		}
		if (deltaY < -32) {
			setEditDrawerSize('full');
		} else if (deltaY > 32) {
			if (editDrawerSize === 'full') {
				setEditDrawerSize('split');
			} else {
				onOpenChange?.(false);
			}
		}
	}

	const editingType = useMemo<StudioEditingType>(() => {
		const sel = editing;
		if (!Array.isArray(sel) || !sel.length) return 'sheet';
		const type = sel[0];
		if (type === 'subtrait' && sel[1] !== undefined && sel[2] !== undefined) return 'subtrait';
		if (type === 'trait' && sel[1] !== undefined && sel[2] !== undefined) return 'trait';
		if (type === 'traitSet' && sel[1] !== undefined) {
			const target = character?.traitSets?.[Number(sel[1])];
			if (target && isNameSet(target)) return 'sheet';
			return 'traitSet';
		}
		if (type === 'scaleDie') return 'scaleDie';
		return 'sheet';
	}, [editing, character?.traitSets]);

	const traitSetID = useMemo(() => {
		if (editingType === 'trait' || editingType === 'subtrait' || editingType === 'traitSet') {
			return Number(editing?.[1]);
		}
		return -1;
	}, [editingType, editing]);

	const traitPath = useMemo<number[]>(() => {
		const sel = editing;
		if (!Array.isArray(sel)) return [];
		if (editingType === 'trait') {
			return sel
				.slice(2, 5)
				.map((n) => Number(n))
				.filter((n) => Number.isFinite(n) && n >= 0);
		}
		if (editingType === 'subtrait') {
			if (sel.length >= 4) {
				return sel
					.slice(2, 5)
					.map((n) => Number(n))
					.filter((n) => Number.isFinite(n) && n >= 0);
			}
			const u = Number(sel[2]);
			return Number.isFinite(u) && u >= 0 ? [0, u] : [];
		}
		return [];
	}, [editing, editingType]);

	const traitID = traitPath.length >= 1 ? traitPath[0] : -1;
	const subtraitID = traitPath.length >= 2 ? traitPath[1] : -1;

	const traitSet = useMemo<TraitSet | null>(() => {
		if (traitSetID >= 0 && character?.traitSets) {
			return character.traitSets[traitSetID] ?? null;
		}
		return null;
	}, [traitSetID, character?.traitSets]);

	const resolvedTraitChain = useMemo<Trait[]>(() => {
		if (!traitSet || !Array.isArray(traitSet.traits) || !traitPath.length) return [];
		const chain: Trait[] = [];
		let currentList: Trait[] | undefined = traitSet.traits;
		for (const idx of traitPath) {
			if (!Array.isArray(currentList) || !currentList[idx]) return [];
			const node: Trait = currentList[idx];
			chain.push(node);
			currentList = node.traits;
		}
		return chain;
	}, [traitSet, traitPath]);

	const activeTraitNode = resolvedTraitChain.length ? resolvedTraitChain[resolvedTraitChain.length - 1] : null;
	const traitSetName = traitSet?.name || 'Trait Set';

	const scaleRingSetIndex = useMemo<number>(() => {
		if (editingType !== 'scaleDie') return -1;
		const idx = editing?.[1];
		if (idx !== undefined && Number.isFinite(Number(idx)) && Number(idx) >= 0) {
			return Number(idx);
		}
		const sets = character?.traitSets;
		if (!Array.isArray(sets)) return -1;
		return sets.findIndex((s) => Array.isArray(s?.traits) && s.traits.some((t) => isRingBadgeTrait(t)));
	}, [editingType, editing, character?.traitSets]);

	const scaleRingSet = scaleRingSetIndex >= 0 ? (character?.traitSets?.[scaleRingSetIndex] ?? null) : null;

	const ringBadgeTrait = useMemo(
		() => (Array.isArray(scaleRingSet?.traits) ? (scaleRingSet.traits.find((t) => isRingBadgeTrait(t)) ?? null) : null),
		[scaleRingSet],
	);

	const ringBadgeLabel =
		(ringBadgeTrait && (ringBadgeTrait.name?.trim() || (getView(ringBadgeTrait)?.noun as string))) || 'Ring Die';

	const scaleDieValue = getRingBadgeDie(scaleRingSet);

	function setScaleDieValue(val: number) {
		if (!character) return;
		const num = Number(val) || 0;
		const cloned = structuredClone(character);
		const targetSet = scaleRingSetIndex >= 0 ? cloned.traitSets?.[scaleRingSetIndex] : null;
		if (targetSet) {
			setRingBadgeDie(targetSet, num);
		}
		onUpdateCharacter?.(cloned);
		if (num <= 0) {
			onSelectElement?.([]);
		}
	}

	function getDieDisplayValue(val: number, isFilled = false): string {
		return characterCurioFunctions.renderDieconSVG(val, isFilled, '', getView(character)?.diceConfig);
	}

	function pickSheetTab(tab: StudioSheetTab) {
		setSheetTab(tab);
		if (panelTab !== 'properties') onPanelTabChange?.('properties');
	}

	function onSheetTabKeydown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
		const len = SHEET_TABS.length;
		let nextIdx = -1;
		if (e.key === 'ArrowRight') nextIdx = (idx + 1) % len;
		else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + len) % len;
		else if (e.key === 'Home') nextIdx = 0;
		else if (e.key === 'End') nextIdx = len - 1;
		else return;
		e.preventDefault();
		const nextTab = SHEET_TABS[nextIdx];
		pickSheetTab(nextTab.key);
		requestAnimationFrame(() => {
			panelEl.current?.querySelector<HTMLButtonElement>(`#studio-tab-${nextTab.key}`)?.focus();
		});
	}

	function toggleJson() {
		onPanelTabChange?.(panelTab === 'json' ? 'properties' : 'json');
	}

	function goCrumb(selector: EditingPath) {
		if (panelTab !== 'properties') onPanelTabChange?.('properties');
		onSelectElement?.(selector);
	}

	useEffect(() => {
		const primary = Array.isArray(editing) ? editing[0] : undefined;
		if (primary === 'page') {
			setSheetTab('page');
		} else if (
			primary === 'name' ||
			(primary === 'traitSet' && isNameSet(character?.traitSets?.[Number(editing?.[1])]))
		) {
			setSheetTab('sheet');
		} else if (primary === 'theme' || primary === 'fonts' || primary === 'dice') {
			setSheetTab('theme');
			requestAnimationFrame(() => {
				const body = panelEl.current?.querySelector<HTMLElement>('.studio-panel-body');
				if (!body) return;
				const anchorId = primary === 'fonts' ? '#theme-fonts-anchor' : primary === 'dice' ? '#die-style-anchor' : '';
				if (anchorId) {
					const anchor = panelEl.current?.querySelector<HTMLElement>(anchorId);
					if (anchor) {
						const top = anchor.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
						body.scrollTo({ top, behavior: 'auto' });
						return;
					}
				}
				body.scrollTo({ top: 0, behavior: 'auto' });
			});
		}
	}, [editing, character?.traitSets, setSheetTab]);

	const canNavigate = submode !== 'play';

	const crumbs = useMemo<Crumb[]>(() => {
		const list: Crumb[] = [];
		const sheet: Crumb = { label: 'Sheet', selector: [] };
		if (editingType === 'subtrait') {
			if (canNavigate) list.push(sheet);
			list.push({ label: traitSetName, selector: ['traitSet', traitSetID] });
			for (let k = 1; k < resolvedTraitChain.length; k++) {
				const node = resolvedTraitChain[k];
				const label = resolveSubtraitNoun(node);
				const isLast = k === resolvedTraitChain.length - 1;
				list.push({
					label,
					selector: isLast ? null : ['subtrait', traitSetID, ...traitPath.slice(0, k + 1)],
				});
			}
		} else if (editingType === 'trait') {
			if (canNavigate) list.push(sheet);
			list.push({ label: traitSetName, selector: ['traitSet', traitSetID] });
			for (let k = 0; k < resolvedTraitChain.length; k++) {
				const node = resolvedTraitChain[k];
				const label =
					k === 0
						? node?.name || (traitSet?.noun ? `New ${traitSet.noun}` : 'Trait')
						: node?.name || node?.noun || 'Subtrait';
				const isLast = k === resolvedTraitChain.length - 1;
				list.push({
					label,
					selector: isLast ? null : ['trait', traitSetID, ...traitPath.slice(0, k + 1)],
				});
			}
		} else if (editingType === 'traitSet') {
			list.push(sheet, { label: traitSetName, selector: null });
		} else if (editingType === 'scaleDie') {
			if (canNavigate) list.push(sheet);
			if (scaleRingSet) {
				list.push({
					label: scaleRingSet.name || 'Trait Set',
					selector: canNavigate ? ['traitSet', scaleRingSetIndex] : null,
				});
			}
			list.push({ label: `${ringBadgeLabel} Die`, selector: null });
		}
		return list;
	}, [
		editingType,
		canNavigate,
		traitSetName,
		traitSetID,
		resolvedTraitChain,
		traitPath,
		traitSet?.noun,
		scaleRingSet,
		scaleRingSetIndex,
		ringBadgeLabel,
	]);

	const switchableTraitSets = useMemo<{ index: number; label: string }[]>(() => {
		const sets = character?.traitSets;
		if (!Array.isArray(sets)) return [];
		const out: { index: number; label: string }[] = [];
		sets.forEach((ts, idx) => {
			if (!ts || isNameSet(ts)) return;
			const label = String(ts.name || ts.noun || `Set ${out.length + 1}`).trim() || `Set ${out.length + 1}`;
			out.push({ index: idx, label });
		});
		return out;
	}, [character?.traitSets]);

	function onSwitchTraitSet(event: ChangeEvent<HTMLSelectElement>) {
		const nextIdx = Number(event.target.value);
		if (Number.isFinite(nextIdx) && nextIdx >= 0) {
			goCrumb(['traitSet', nextIdx]);
		}
	}

	const diceCount = useMemo(() => {
		void poolVersion;
		if (Array.isArray(namedPools) && namedPools.length > 0) {
			return namedPools.reduce((sum, p) => sum + (p.pool?.items?.length || 0), 0);
		}
		return (dicePool?.items?.length || 0) + (oppositionPool?.items?.length || 0);
	}, [namedPools, dicePool, oppositionPool, poolVersion]);

	useImperativeHandle(
		forwardedRef,
		() => ({
			get diceRoller() {
				return diceRollerRef.current;
			},
			roll: (opts?: { forceDialog?: boolean }) => diceRollerRef.current?.roll(opts),
			clearPool: () => diceRollerRef.current?.clearPool(),
			openOutcomeDialog: () => diceRollerRef.current?.openOutcomeDialog(),
		}),
		[],
	);

	const propertiesContext: StudioPropertiesContext = {
		editingType,
		sheetTab,
		traitSetID,
		traitID,
		subtraitID: traitPath.length >= 2 ? subtraitID : undefined,
		traitPath,
		activeTraitNode,
		traitSet,
	};

	const isSheetRootTabpanel = submode !== 'play' && editingType === 'sheet' && panelTab === 'properties';

	function renderPropertiesPaneContent(): ReactNode {
		if (!character) {
			return (
				<div className="studio-empty-state">
					<p>No character active.</p>
				</div>
			);
		}

		if ((editingType === 'trait' || editingType === 'subtrait') && activeTraitNode) {
			return renderProperties ? renderProperties(propertiesContext) : children;
		}

		if (submode === 'play') {
			return (
				<div className="studio-empty-state">
					<p>Tap any trait on the sheet to inspect or adjust its rating.</p>
				</div>
			);
		}

		if (editingType === 'scaleDie') {
			return (
				<aside className="editor open" onClick={(e) => e.stopPropagation()}>
					<div className="editor-controls">
						<button
							type="button"
							className="editor-delete"
							title={`Remove ${ringBadgeLabel} Die`}
							aria-label={`Remove ${ringBadgeLabel} Die`}
							onClick={(e) => {
								e.stopPropagation();
								setScaleDieValue(0);
							}}
						>
							<Trash2 className="size-[1em]" aria-hidden="true" />
							<span className="editor-control-label">Remove {ringBadgeLabel}</span>
						</button>
					</div>
					<div className="editor-inner">
						<div>
							<div className="editor-fields">
								<div className="editor-field">
									<span className="editor-label">{ringBadgeLabel} Die Rating</span>
									<div className="rating-scale-chips">
										{[4, 6, 8, 10, 12].map((s) => (
											<button
												key={`scale-${s}`}
												type="button"
												className={cn('rating-scale-chip', scaleDieValue === s && 'active')}
												aria-pressed={scaleDieValue === s}
												aria-label={`${ringBadgeLabel} d${s}`}
												title={`${ringBadgeLabel} d${s}`}
												onClick={(e) => {
													e.stopPropagation();
													setScaleDieValue(s);
												}}
											>
												<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(s, scaleDieValue === s) }} />
											</button>
										))}
									</div>
								</div>
							</div>
						</div>
					</div>
				</aside>
			);
		}

		return renderProperties ? renderProperties(propertiesContext) : children;
	}

	return (
		<aside
			ref={panelEl}
			className={cn(
				'studio-panel font-ui border-sidebar-border shadow-xl',
				`position-${position}`,
				!isOpen && 'panel-collapsed',
				submode === 'play' && 'is-play',
			)}
			data-state={submode === 'play' ? (drawerState ?? 'staged') : undefined}
			data-edit-size={submode !== 'play' ? editDrawerSize : undefined}
		>
			<div
				className="studio-panel-header border-b border-sidebar-border"
				onTouchStart={onHeaderTouchStart}
				onTouchEnd={onHeaderTouchEnd}
			>
				<div className="studio-toolbar-left">
					{submode !== 'play' && editingType === 'sheet' ? (
						<div className="studio-sheet-tabs" role="tablist" aria-label="Sheet sections">
							{SHEET_TABS.map((t, idx) => {
								const selected = panelTab === 'properties' && sheetTab === t.key;
								const TabIcon = t.Icon;
								return (
									<button
										key={t.key}
										id={`studio-tab-${t.key}`}
										type="button"
										role="tab"
										className={cn('studio-tab-btn rounded-md transition-colors', FOCUS_RING, selected && 'active')}
										aria-selected={selected}
										tabIndex={selected ? 0 : -1}
										aria-controls="studio-panel-body"
										title={t.label}
										onClick={() => pickSheetTab(t.key)}
										onKeyDown={(e) => onSheetTabKeydown(e, idx)}
									>
										<TabIcon className="size-[1em]" aria-hidden="true" />
										<span className="studio-tab-text">{t.label}</span>
									</button>
								);
							})}
						</div>
					) : submode !== 'play' || panelTab === 'properties' ? (
						<div className="studio-breadcrumb">
							{crumbs.map((c, i) => (
								<Fragment key={`${i}-${c.label}`}>
									{i > 0 && <span className="crumb-sep">›</span>}
									{c.selector && canNavigate ? (
										<button
											type="button"
											className={cn('crumb-link rounded transition-colors', FOCUS_RING)}
											onClick={() => goCrumb(c.selector!)}
										>
											{c.label}
										</button>
									) : canNavigate && editingType === 'traitSet' && switchableTraitSets.length > 1 ? (
										<select
											className={cn('crumb-set-select rounded-md transition-colors', FOCUS_RING)}
											aria-label="Inspect trait set"
											value={traitSetID}
											onChange={onSwitchTraitSet}
										>
											{switchableTraitSets.map((opt) => (
												<option key={`crumb-set-${opt.index}`} value={opt.index}>
													{opt.label}
												</option>
											))}
										</select>
									) : (
										<span className="crumb-current">{c.label}</span>
									)}
								</Fragment>
							))}
						</div>
					) : submode === 'play' && panelTab === 'roller' ? (
						<span className="studio-roller-heading">Dice Pool</span>
					) : null}
				</div>

				<div className="studio-panel-actions">
					{submode === 'play' ? (
						<>
							<button
								type="button"
								className={cn(
									'studio-tab-btn rounded-md transition-colors',
									FOCUS_RING,
									panelTab === 'properties' && 'active',
									editingType === 'sheet' && 'is-empty-play-inspector',
								)}
								title="Properties"
								onClick={() => onPanelTabChange?.('properties')}
							>
								<Settings className="size-[1em]" aria-hidden="true" />
								<span className="studio-tab-label">Properties</span>
							</button>
							<button
								type="button"
								className={cn(
									'studio-tab-btn rounded-md transition-colors',
									FOCUS_RING,
									panelTab === 'roller' && 'active',
								)}
								title="Roller"
								onClick={() => onPanelTabChange?.('roller')}
							>
								<Dices className="size-[1em]" aria-hidden="true" />
								<span className="studio-tab-label">Roller</span>
								{diceCount > 0 && (
									<span className={cn(badgeVariants({ variant: 'interactive' }), 'studio-tab-badge tabular-nums')}>
										{diceCount}
									</span>
								)}
							</button>
						</>
					) : (
						<button
							type="button"
							className={cn(
								'studio-action-btn studio-action-json rounded-md transition-colors',
								FOCUS_RING,
								panelTab === 'json' && 'active',
							)}
							aria-pressed={panelTab === 'json'}
							title="Raw JSON Editor"
							aria-label="Raw JSON Editor"
							onClick={toggleJson}
						>
							<Code className="size-[1em]" aria-hidden="true" />
						</button>
					)}

					<button
						type="button"
						className={cn('studio-action-btn studio-action-dock rounded-md transition-colors', FOCUS_RING)}
						title={position === 'right' ? 'Dock left' : 'Dock right'}
						aria-label={position === 'right' ? 'Dock left' : 'Dock right'}
						onClick={() => onTogglePosition?.()}
					>
						<Columns2 className="size-[1em]" aria-hidden="true" />
					</button>

					{submode === 'play' ? (
						<span className="studio-mobile-drawer-controls">
							{(drawerState ?? 'staged') === 'split' ? (
								<button
									type="button"
									className={cn('studio-action-btn rounded-md transition-colors', FOCUS_RING)}
									title="Expand roller"
									aria-label="Expand roller"
									onClick={() => onDrawerStateChange?.('full')}
								>
									<ChevronUp className="size-[1em]" aria-hidden="true" />
								</button>
							) : (
								<button
									type="button"
									className={cn('studio-action-btn rounded-md transition-colors', FOCUS_RING)}
									title="Split roller"
									aria-label="Split roller"
									onClick={() => onDrawerStateChange?.('split')}
								>
									<ChevronDown className="size-[1em]" aria-hidden="true" />
								</button>
							)}
							<button
								type="button"
								className={cn('studio-action-btn rounded-md transition-colors', FOCUS_RING)}
								title="Close roller"
								aria-label="Close roller"
								onClick={() => onDrawerStateChange?.('staged')}
							>
								{(drawerState ?? 'staged') === 'full' ? (
									<X className="size-[1em]" aria-hidden="true" />
								) : (
									<ChevronDown className="size-[1em]" aria-hidden="true" />
								)}
							</button>
						</span>
					) : (
						<span className="studio-mobile-edit-controls">
							{editDrawerSize === 'split' ? (
								<button
									type="button"
									className={cn('studio-action-btn rounded-md transition-colors', FOCUS_RING)}
									title="Expand panel"
									aria-label="Expand panel"
									onClick={() => setEditDrawerSize('full')}
								>
									<ChevronUp className="size-[1em]" aria-hidden="true" />
								</button>
							) : (
								<button
									type="button"
									className={cn('studio-action-btn rounded-md transition-colors', FOCUS_RING)}
									title="Split panel"
									aria-label="Split panel"
									onClick={() => setEditDrawerSize('split')}
								>
									<ChevronDown className="size-[1em]" aria-hidden="true" />
								</button>
							)}
						</span>
					)}

					<button
						type="button"
						className={cn('studio-action-btn studio-action-collapse-desktop rounded-md transition-colors', FOCUS_RING)}
						title="Collapse panel"
						aria-label="Collapse panel"
						onClick={() => onOpenChange?.(false)}
					>
						{position === 'right' ? (
							<ChevronRight className="size-[1em]" aria-hidden="true" />
						) : (
							<ChevronLeft className="size-[1em]" aria-hidden="true" />
						)}
					</button>
				</div>
			</div>

			<div
				id="studio-panel-body"
				className={cn('studio-panel-body', panelTab === 'roller' && 'is-roller-tab')}
				role={isSheetRootTabpanel ? 'tabpanel' : undefined}
				aria-labelledby={isSheetRootTabpanel ? `studio-tab-${sheetTab}` : undefined}
			>
				<div className={cn('studio-tab-pane', panelTab !== 'properties' && 'hidden')}>
					{renderPropertiesPaneContent()}
				</div>

				<div className={cn('studio-tab-pane', panelTab !== 'roller' && 'hidden')}>
					<DiceRoller
						ref={diceRollerRef}
						open
						pool={dicePool}
						oppositionPool={oppositionPool}
						activePoolSide={activePoolSide}
						namedPools={namedPools}
						activePoolId={activePoolId}
						poolVersion={poolVersion}
						combineSeparate={combineSeparate}
						curiosities={curiosities}
						character={character}
						onAddDie={onAddDie}
						onRemoveDie={onRemoveDie}
						onClearPool={onClearPool}
						onClearOppositionPool={onClearOppositionPool}
						onSettlePP={onSettlePP}
						onActivePoolSideChange={onActivePoolSideChange}
						onActivePoolIdChange={onActivePoolIdChange}
						onAddNamedPool={onAddNamedPool}
						onRemoveNamedPool={onRemoveNamedPool}
						onTogglePoolPP={onTogglePoolPP}
						onPoolMutate={onPoolMutate}
						onRequestOpenRoller={onRequestOpenRoller}
						onOutcomeChange={onOutcomeChange}
						onCombineSeparateChange={onCombineSeparateChange}
					/>
				</div>

				<div className={cn('studio-tab-pane', panelTab !== 'json' && 'hidden')}>
					{character ? (
						(jsonContent ?? null)
					) : (
						<div className="studio-empty-state">
							<p>No character active.</p>
						</div>
					)}
				</div>
			</div>
		</aside>
	);
});

export default StudioPanel;

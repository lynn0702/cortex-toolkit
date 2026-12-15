import {
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type MouseEvent as ReactMouseEvent,
	type TouchEvent as ReactTouchEvent,
} from 'react';
import { characterCurioFunctions, type SetPresetEntry } from '@engine/functions.ts';
import {
	characterCurioStorage,
	type CommunityCatalogFeedRecord,
	type PortableWorkspaceSettings,
	type PreferencesRecord,
} from '@engine/storage.ts';
import { cloneDeep } from '@engine/clone-deep.ts';
import type { DiceItem, DicePool, NamedPool } from '@engine/dice-pool.ts';
import {
	collectAllGraphNodes,
	collectIncomingBacklinks,
	collectOutgoingLinks,
	createBlankEmbeddedCuriosity,
	findCuriosityEverywhere,
	popOutFromRoot,
	pullInToRoot,
	type CuriosityGraphContext,
	type SpawnCuriosityOptions,
} from '@engine/curiosity-graph.ts';
import { DREAMER_ARCHITECT_SHOWCASE } from '@engine/showcase-templates.ts';
import type { ShareHashRoute, ThemeDeepLinkPatch } from '@engine/share.ts';
import type { GitHubRepoConfig } from '@engine/byos-providers.ts';
import type { VaultConflict } from '@engine/byos-sync.ts';
import {
	getCuriosityGame,
	getCuriosityThumbnailUrl,
	getTemplateTitle,
	getView,
	type Character as CharacterModel,
	type SheetTemplate,
} from '@engine/model.ts';
import { useToastState, ToastProvider, type ToastOptions } from '@/hooks/useToast.tsx';
import { CuriosityGraphProvider } from '@/hooks/useCuriosityGraph.tsx';
import { useHistory, type EditingPath } from '@/hooks/useHistory.ts';
import { usePersistence, type PersistOptions } from '@/hooks/usePersistence.ts';
import { useSheetTemplates, downloadJson } from '@/hooks/useSheetTemplates.ts';
import { useSessionPools } from '@/hooks/useSessionPools.ts';
import { useRosterActions } from '@/hooks/useRosterActions.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { AppHeader } from '@/components/AppHeader.tsx';
import { AppFooter } from '@/components/AppFooter.tsx';
import { SessionNav } from '@/components/SessionNav.tsx';
import { CuriosityWebBar } from '@/components/CuriosityWebBar.tsx';
import { ModalDialog } from '@/components/ModalDialog.tsx';
import { CharacterSheet, type CharacterSheetHandle, type TraitSetMiniSlotProps } from '@/components/CharacterSheet.tsx';
import type { RollerOutcomeSnapshot } from '@/components/DiceRoller.tsx';
import type { StudioPanelHandle, StudioPropertiesContext } from '@/components/StudioPanel.tsx';
import type { ImportedCharacterRecord } from '@/components/Roster.tsx';
import type { StorageHubTab } from '@/components/StorageHubModal.tsx';

const Roster = lazy(() => import('@/components/Roster.tsx'));
const AddCharacterModal = lazy(() => import('@/components/AddCharacterModal.tsx'));
const CommandPalette = lazy(() => import('@/components/CommandPalette.tsx'));
const CompactTableView = lazy(() => import('@/components/CompactTableView.tsx'));
const AboutGuidePage = lazy(() => import('@/components/AboutGuidePage.tsx'));
const StorageHubModal = lazy(() => import('@/components/StorageHubModal.tsx'));
const StudioPanel = lazy(() => import('@/components/StudioPanel.tsx'));
const NameEditor = lazy(() => import('@/components/NameEditor.tsx'));
const TraitSetEditor = lazy(() => import('@/components/TraitSetEditor.tsx'));
const TraitEditor = lazy(() => import('@/components/TraitEditor.tsx'));
const TraitSetMini = lazy(() => import('@/components/TraitSetMini.tsx'));
const JsonEditor = lazy(() => import('@/components/JsonEditor.tsx'));

function LazyTraitSetMiniSlot(props: TraitSetMiniSlotProps) {
	return (
		<Suspense fallback={null}>
			<TraitSetMini {...props} />
		</Suspense>
	);
}

export interface AppImperativeHandle {
	readonly localData: Record<string, unknown>;
	readonly characters: CharacterModel[];
	readonly characterID: string | null;
	readonly previewCharacter: CharacterModel | null;
	readonly isPreview: boolean;
	readonly openCharacterIDs: string[];
	readonly sheetTemplates: SheetTemplate[];
	readonly customSetPresets: SetPresetEntry[];
	readonly prefs: PreferencesRecord;
	readonly playViewMode: string;
	readonly isAddCharacterModalOpen: boolean;
	readonly isPaletteOpen: boolean;
	readonly sessionCharacterSearch: string;
	readonly mode: string;
	readonly submode: string | null;
	readonly editing: EditingPath;
	readonly viewY: number | null;
	readonly dicePool: DicePool;
	readonly oppositionPool: DicePool;
	readonly activeRollerSide: 'player' | 'opposition';
	readonly namedPools: NamedPool[];
	readonly activePoolId: string;
	readonly isStudioPanelOpen: boolean;
	readonly studioPanelTab: 'properties' | 'roller' | 'json';
	readonly panelPosition: 'left' | 'right';
	readonly toastMessage: string | null;
	readonly history: string[];
	readonly historyIndex: number;
	readonly storeReady: boolean;
	readonly storeError: unknown;
	readonly character: CharacterModel | null;
	readonly openCharacters: CharacterModel[];
	readonly availableToOpen: CharacterModel[];
	readonly pendingTemplateUpdate: { id: string; pinned: number; current: number } | null;
	readonly canUndo: boolean;
	readonly canRedo: boolean;
	readonly webTrailIds: string[];
	readonly studioPanelRef: StudioPanelHandle | null;
	readonly showPlaySaveConfirm: boolean;
	readonly baselineCharacters: Map<string, string>;
	readonly mobileDrawerState: 'staged' | 'split' | 'full';
	readonly colorSchemePref: 'light' | 'dark' | 'system';
	readonly isDarkMode: boolean;
	openPreview: (showcase?: SheetTemplate) => void;
	closePreview: () => void;
	usePreviewTemplate: () => void;
	selectActivePoolId: (poolId: string) => void;
	handleAddNamedPool: (payload: { ownerId: string | null; ownerName: string; withPP?: boolean }) => void;
	handleRemoveNamedPool: (poolId: string) => void;
	handleTogglePoolPP: (poolId: string) => void;
	safeImageUrl: (url: string | null | undefined) => string;
	setMode: (m: string, sub: string | null, updateHash?: boolean) => void;
	parseRouteHash: () => void;
	updateRouteHash: () => void;
	addDieToRoller: (dieData: Partial<DiceItem> | Partial<DiceItem>[]) => void;
	removeDieFromRoller: (index: number) => void;
	clearDicePool: () => void;
	showToast: (msg: string, options?: ToastOptions) => void;
	ensureLibraryTemplates: () => Promise<boolean>;
	resolveTemplateEntry: (
		id: string | null,
		version?: number | null,
		override?: SheetTemplate[],
	) => SheetTemplate | null;
	charPrefs: (charId: string) => Record<string, unknown>;
	applyPrefs: (c: CharacterModel, prefsOverride?: PreferencesRecord) => CharacterModel;
	recordCharOrder: (c: CharacterModel) => void;
	resolveStoredCharacter: (
		raw: unknown,
		context?: { templatesRef?: { current: SheetTemplate[] }; prefsOverride?: PreferencesRecord },
	) => CharacterModel;
	setViewY: () => void;
	setPageTitle: (overrideChar?: CharacterModel | null, overrideMode?: string) => void;
	saveOpenCharacterIDs: (openIdsOverride?: string[]) => void;
	setPlayViewMode: (m: string) => void;
	focusCharacter: (id: string) => void;
	closeOpenCharacter: (id: string) => void;
	exploreCuriosity: (targetIdOrName: string) => boolean;
	spawnCuriosity: (opts: SpawnCuriosityOptions) => string | null;
	popOutCuriosity: (curiosityId: string) => boolean;
	pullInCuriosity: (curiosityId: string) => boolean;
	openAlongside: (id: string) => void;
	resumeSession: () => void;
	setModeForChar: (charId: string, sub: string) => void;
	createCharacter: (isTemplate?: boolean | string, templateId?: string | null) => void;
	createTemplate: () => void;
	createFromTemplate: (templateId: string) => void;
	createFromLibrary: (libraryItem: SheetTemplate | null | undefined, asTemplate?: boolean, openPrint?: boolean) => void;
	toggleTemplate: (characterId: string) => void;
	deleteCharacter: (id: string) => void;
	deleteAllCharacters: () => void;
	duplicateCharacter: (id: string, options?: { open?: boolean }) => void;
	openGroupInSession: (ids: string[], groupLabel?: string) => void;
	updateCharacterTags: (id: string, nextTags: string[]) => void;
	loadCharacter: (id: string, targetSubmode?: string | null) => void;
	importSheetTemplate: (entry: SheetTemplate | null | undefined) => void;
	applyTemplateUpdate: () => Promise<void>;
	stayOnTemplateSnapshot: () => void;
	importCharacter: (characterData: unknown) => void;
	downloadJson: (filename: string, payload: unknown) => void;
	sheetTemplateForExport: (characterData: CharacterModel | null | undefined) => SheetTemplate | null;
	exportCharacter: (id: string) => Promise<void>;
	saveSheetTemplate: () => void;
	exportSheetTemplate: () => void;
	importSetPresets: (entries: SetPresetEntry[]) => void;
	exportAllCharacters: () => Promise<void>;
	updateCharacter: (characterData: CharacterModel) => Promise<void>;
	initHistory: (overrideChar?: CharacterModel | null) => void;
	commitHistorySnapshot: (overrideChar?: CharacterModel | null) => void;
	validateEditing: (characterData: CharacterModel | null | undefined) => void;
	undo: () => void;
	redo: () => void;
	handleGlobalKeydown: (event: KeyboardEvent) => void;
	touchCharacter: (id: string) => void;
	selectElement: (selector: EditingPath) => void;
	handleGlobalPointerDown: (event: Event) => void;
	handleMainClick: (event: Event) => void;
	clearSelected: () => void;
	handleEditorFocusIn: (event: Event) => void;
	bootFromStorage: () => Promise<void>;
	persist: (options?: PersistOptions) => Promise<void>;
	saveLocalData: (options?: PersistOptions) => Promise<void>;
	isNarrowViewport: () => boolean;
	handleToggleStudio: (tab: 'properties' | 'roller' | 'json') => void;
	confirmPlaySave: () => Promise<void>;
	discardPlaySession: () => void;
	cancelPlaySave: () => void;
	hasUncommittedSessionChanges: () => boolean;
	triggerRollFromPill: () => void;
	triggerClearFromPill: () => void;
	toggleMobileRollerDrawer: () => void;
	setMobileDrawerState: (next: 'staged' | 'split' | 'full') => void;
	toggleDarkMode: () => void;
}

declare global {
	interface Window {
		app?: AppImperativeHandle;
	}
}

const DEFAULT_OUTCOME: RollerOutcomeSnapshot = {
	isRolled: false,
	isContestRoll: false,
	contestSummary: null,
	bestTotalInfo: null,
	bestEffectInfo: null,
};

function readStoredColorScheme(): 'light' | 'dark' | 'system' {
	if (typeof localStorage === 'undefined') return 'system';
	const stored = localStorage.getItem('characterCurioColorScheme');
	return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
}

function readSystemPrefersDark(): boolean {
	return Boolean(
		typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches,
	);
}

function readIsMobileViewport(): boolean {
	return Boolean(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 48rem)').matches);
}

function isNarrowViewport(): boolean {
	return Boolean(
		typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 87.4375rem)').matches,
	);
}

function isMobilePlayViewport(): boolean {
	return readIsMobileViewport();
}

function readByosSummarySync(hasLocalData: boolean): {
	connected: boolean;
	provider: 'googledrive' | 'filesystem' | 'github' | null;
	label: string;
	autoSync: boolean;
	backupOverdue: boolean;
	footerText: string | null;
	rosterText: string | null;
} {
	let activeProvider: 'googledrive' | 'filesystem' | 'github' | null = null;
	let autoSync = false;
	let lastBackupAt: string | null = null;
	try {
		if (typeof localStorage !== 'undefined') {
			const raw = localStorage.getItem('characterCurioByosConfig');
			if (raw) {
				const parsed = JSON.parse(raw) as {
					activeProvider?: unknown;
					autoSync?: unknown;
					lastBackupAt?: unknown;
				} | null;
				if (
					parsed?.activeProvider === 'googledrive' ||
					parsed?.activeProvider === 'filesystem' ||
					parsed?.activeProvider === 'github'
				) {
					activeProvider = parsed.activeProvider;
				}
				autoSync = Boolean(parsed?.autoSync);
				if (typeof parsed?.lastBackupAt === 'string') lastBackupAt = parsed.lastBackupAt;
			}
		}
	} catch {
		// Ignore restricted storage
	}
	const label =
		activeProvider === 'googledrive'
			? 'Drive'
			: activeProvider === 'filesystem'
				? 'Folder'
				: activeProvider === 'github'
					? 'GitHub'
					: 'Local';
	let backupOverdue = false;
	if (hasLocalData && !activeProvider) {
		const ts = lastBackupAt ? Date.parse(lastBackupAt) : NaN;
		backupOverdue = !Number.isFinite(ts) || Date.now() - ts > 7 * 24 * 60 * 60 * 1000;
	}
	return {
		connected: activeProvider !== null,
		provider: activeProvider,
		label,
		autoSync,
		backupOverdue,
		footerText: activeProvider ? label : null,
		rosterText: activeProvider ? label : backupOverdue ? 'Backup' : null,
	};
}

export function App() {
	// ---- core state + synchronous ref mirrors ----
	const [localData] = useState<Record<string, unknown>>({});
	const [characters, setCharacters] = useState<CharacterModel[]>([]);
	const charactersRef = useRef<CharacterModel[]>(characters);

	const [characterID, setCharacterID] = useState<string | null>(null);
	const characterIDRef = useRef<string | null>(characterID);

	const [openCharacterIDs, setOpenCharacterIDs] = useState<string[]>([]);
	const openCharacterIDsRef = useRef<string[]>(openCharacterIDs);

	const [previewCharacter, setPreviewCharacter] = useState<CharacterModel | null>(null);
	const previewCharacterRef = useRef<CharacterModel | null>(previewCharacter);

	const [previewTemplateEntry, setPreviewTemplateEntry] = useState<SheetTemplate | null>(null);
	const previewTemplateEntryRef = useRef<SheetTemplate | null>(previewTemplateEntry);

	const [previewDismissed, setPreviewDismissed] = useState(false);
	const previewDismissedRef = useRef(previewDismissed);

	const [sheetTemplates, setSheetTemplates] = useState<SheetTemplate[]>([]);
	const sheetTemplatesRef = useRef<SheetTemplate[]>(sheetTemplates);

	const [customSetPresets, setCustomSetPresets] = useState<SetPresetEntry[]>(() =>
		characterCurioFunctions.getCustomSetPresets(),
	);
	const customSetPresetsRef = useRef<SetPresetEntry[]>(customSetPresets);

	const [prefs, setPrefs] = useState<PreferencesRecord>({ version: 1, global: {}, characters: {} });
	const prefsRef = useRef<PreferencesRecord>(prefs);

	const [playViewMode, setPlayViewModeState] = useState<string>('split');
	const playViewModeRef = useRef<string>(playViewMode);

	const [isAddCharacterModalOpen, setIsAddCharacterModalOpen] = useState(false);
	const [hasOpenedAddModal, setHasOpenedAddModal] = useState(false);
	const [isPaletteOpen, setIsPaletteOpen] = useState(false);
	const [hasOpenedPalette, setHasOpenedPalette] = useState(false);
	const [storageHubOpen, setStorageHubOpen] = useState(false);
	const [hasOpenedStorageHub, setHasOpenedStorageHub] = useState(false);
	const [storageHubTab, setStorageHubTab] = useState<StorageHubTab>('vault');
	const [byosEpoch, setByosEpoch] = useState(0);
	const [vaultConflicts, setVaultConflicts] = useState<VaultConflict[]>([]);
	const [isVaultSyncing, setIsVaultSyncing] = useState(false);
	const isVaultSyncingRef = useRef(false);
	const autoSyncInitialDoneRef = useRef(false);
	const [vaultSyncMessage, setVaultSyncMessage] = useState<string | null>(null);
	const [hasOpenedJson, setHasOpenedJson] = useState(false);
	const [sessionCharacterSearch, setSessionCharacterSearch] = useState('');

	const [mode, setModeState] = useState('roster');
	const modeRef = useRef(mode);

	const [submode, setSubmodeState] = useState<string | null>(null);
	const submodeRef = useRef<string | null>(submode);

	const [editing, setEditing] = useState<EditingPath>([]);
	const editingRef = useRef<EditingPath>(editing);

	const [viewY, setViewYState] = useState<number | null>(null);
	const [isStudioPanelOpen, setIsStudioPanelOpen] = useState(false);
	const isStudioPanelOpenRef = useRef(isStudioPanelOpen);

	const [studioPanelTab, setStudioPanelTab] = useState<'properties' | 'roller' | 'json'>('properties');
	const studioPanelTabRef = useRef<'properties' | 'roller' | 'json'>(studioPanelTab);

	const [mobileDrawerState, setMobileDrawerStateState] = useState<'staged' | 'split' | 'full'>('staged');
	const mobileDrawerStateRef = useRef<'staged' | 'split' | 'full'>(mobileDrawerState);

	const [panelPosition, setPanelPosition] = useState<'left' | 'right'>('right');
	const panelPositionRef = useRef<'left' | 'right'>(panelPosition);

	const [storeReady, setStoreReady] = useState(false);
	const storeReadyRef = useRef(storeReady);
	const [storeError, setStoreError] = useState<unknown>(null);

	const [webTrailIds, setWebTrailIds] = useState<string[]>([]);
	const webTrailIdsRef = useRef<string[]>(webTrailIds);

	const [showPlaySaveConfirm, setShowPlaySaveConfirm] = useState(false);
	const [pendingThemePatch, setPendingThemePatch] = useState<ThemeDeepLinkPatch | null>(null);
	const [pendingSharedBundle, setPendingSharedBundle] = useState<{
		title: string;
		characters: CharacterModel[];
	} | null>(null);
	const [pendingSharedCharacter, setPendingSharedCharacter] = useState<{
		title: string;
		character: CharacterModel;
		template: SheetTemplate;
	} | null>(null);

	const [colorSchemePref, setColorSchemePref] = useState<'light' | 'dark' | 'system'>(readStoredColorScheme);
	const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(readSystemPrefersDark);
	const [isMobileViewport, setIsMobileViewport] = useState<boolean>(readIsMobileViewport);
	const [aboutFocusGuide, setAboutFocusGuide] = useState<boolean>(false);
	const aboutFocusGuideRef = useRef<boolean>(false);
	const [rollerOutcome, setRollerOutcome] = useState<RollerOutcomeSnapshot>(DEFAULT_OUTCOME);

	// ---- sync setter helpers ----
	const setCharactersSync = useCallback(
		(updater: CharacterModel[] | ((prev: CharacterModel[]) => CharacterModel[])) => {
			const next = typeof updater === 'function' ? updater(charactersRef.current) : updater;
			charactersRef.current = next;
			setCharacters(next);
		},
		[],
	);

	const setCharacterIDSync = useCallback((next: string | null) => {
		characterIDRef.current = next;
		setCharacterID(next);
	}, []);

	const setOpenCharacterIDsSync = useCallback((updater: string[] | ((prev: string[]) => string[])) => {
		const next = typeof updater === 'function' ? updater(openCharacterIDsRef.current) : updater;
		openCharacterIDsRef.current = next;
		setOpenCharacterIDs(next);
	}, []);

	const setPreviewCharacterSync = useCallback((next: CharacterModel | null) => {
		previewCharacterRef.current = next;
		setPreviewCharacter(next);
	}, []);

	const setPreviewTemplateEntrySync = useCallback((next: SheetTemplate | null) => {
		previewTemplateEntryRef.current = next;
		setPreviewTemplateEntry(next);
	}, []);

	const setPreviewDismissedSync = useCallback((next: boolean) => {
		previewDismissedRef.current = next;
		setPreviewDismissed(next);
	}, []);

	const setSheetTemplatesSync = useCallback(
		(updater: SheetTemplate[] | ((prev: SheetTemplate[]) => SheetTemplate[])) => {
			const next = typeof updater === 'function' ? updater(sheetTemplatesRef.current) : updater;
			sheetTemplatesRef.current = next;
			setSheetTemplates(next);
		},
		[],
	);

	const setCustomSetPresetsSync = useCallback((next: SetPresetEntry[]) => {
		customSetPresetsRef.current = next;
		setCustomSetPresets(next);
	}, []);

	const setPrefsSync = useCallback((updater: PreferencesRecord | ((prev: PreferencesRecord) => PreferencesRecord)) => {
		const next = typeof updater === 'function' ? updater(prefsRef.current) : updater;
		prefsRef.current = next;
		setPrefs(next);
	}, []);

	const setPlayViewModeSync = useCallback((next: string) => {
		playViewModeRef.current = next;
		setPlayViewModeState(next);
	}, []);

	const setModeSync = useCallback((next: string) => {
		modeRef.current = next;
		setModeState(next);
	}, []);

	const setSubmodeSync = useCallback((next: string | null) => {
		submodeRef.current = next;
		setSubmodeState(next);
	}, []);

	const setEditingSync = useCallback((next: EditingPath) => {
		editingRef.current = next;
		setEditing(next);
	}, []);

	const setIsStudioPanelOpenSync = useCallback((next: boolean) => {
		isStudioPanelOpenRef.current = next;
		setIsStudioPanelOpen(next);
	}, []);

	const setStudioPanelTabSync = useCallback((next: 'properties' | 'roller' | 'json') => {
		studioPanelTabRef.current = next;
		setStudioPanelTab(next);
		if (next === 'json') setHasOpenedJson(true);
	}, []);

	const setMobileDrawerStateSync = useCallback((next: 'staged' | 'split' | 'full') => {
		mobileDrawerStateRef.current = next;
		setMobileDrawerStateState(next);
	}, []);

	const setPanelPositionSync = useCallback((next: 'left' | 'right') => {
		panelPositionRef.current = next;
		setPanelPosition(next);
	}, []);

	const setStoreReadySync = useCallback((next: boolean) => {
		storeReadyRef.current = next;
		setStoreReady(next);
	}, []);

	const setWebTrailIdsSync = useCallback((next: string[]) => {
		webTrailIdsRef.current = next;
		setWebTrailIds(next);
	}, []);

	// ---- refs & DOM handles ----
	const mainRef = useRef<HTMLElement | null>(null);
	const studioPanelRef = useRef<StudioPanelHandle | null>(null);
	const characterRef = useRef<CharacterSheetHandle | null>(null);
	const splitCharacterRefs = useRef<Map<string, CharacterSheetHandle>>(new Map());
	const baselineCharactersRef = useRef<Map<string, string>>(new Map());
	const pendingNavigationRef = useRef<(() => void) | null>(null);
	const mouseDownInsideEditorRef = useRef(false);
	const isHandlingHashRef = useRef(false);
	const deferredSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pillTouchStartRef = useRef({ x: 0, y: 0 });
	const postCommitWaitersRef = useRef<Array<() => void>>([]);
	const activeSpawnRef = useRef<{ hostId: string; childId: string; childNode: CharacterModel } | null>(null);

	// Late-bound hook bridge refs
	const saveLocalDataRef = useRef<(options?: PersistOptions) => Promise<void>>(() => Promise.resolve());
	const persistRef = useRef<(options?: PersistOptions) => Promise<void>>(() => Promise.resolve());
	const updateCharacterRef = useRef<(characterData: CharacterModel) => Promise<void>>(() => Promise.resolve());
	const setModeRef = useRef<(m: string, sub: string | null, updateHash?: boolean) => void>(() => {});
	const totalStagedDiceCountRef = useRef(0);
	const syncSessionPoolsRef = useRef<
		(preferCharacterId?: string | null, openCharactersOverride?: CharacterModel[]) => void
	>(() => {});

	const toast = useToastState();
	const { showToast, toastMessage, toastActionLabel, toastTone, triggerToastAction, pauseToast, resumeToast } = toast;

	useEffect(() => {
		if (isAddCharacterModalOpen) setHasOpenedAddModal(true);
	}, [isAddCharacterModalOpen]);

	useEffect(() => {
		if (isPaletteOpen) setHasOpenedPalette(true);
	}, [isPaletteOpen]);

	useEffect(() => {
		if (submode !== 'play' && studioPanelTabRef.current === 'roller') {
			setStudioPanelTabSync('properties');
		}
	}, [submode, setStudioPanelTabSync]);

	const waitForNextCommit = useCallback((): Promise<void> => {
		return new Promise((resolve) => {
			postCommitWaitersRef.current.push(resolve);
		});
	}, []);

	useEffect(() => {
		if (postCommitWaitersRef.current.length > 0) {
			const waiters = postCommitWaitersRef.current.splice(0, postCommitWaitersRef.current.length);
			for (const resolve of waiters) resolve();
		}
	});

	// ---- dark mode ----
	const isDarkMode = useMemo(() => {
		if (submode === 'print') return false;
		if (colorSchemePref === 'dark') return true;
		if (colorSchemePref === 'light') return false;
		return systemPrefersDark;
	}, [submode, colorSchemePref, systemPrefersDark]);

	const toggleDarkMode = useCallback(() => {
		const next = isDarkMode ? 'light' : 'dark';
		setColorSchemePref(next);
		try {
			localStorage.setItem('characterCurioColorScheme', next);
		} catch {
			// Ignore storage errors
		}
	}, [isDarkMode]);

	useEffect(() => {
		if (typeof document !== 'undefined') {
			document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
			document.documentElement.classList.toggle('theme-dark', isDarkMode);
			const schemeMeta = document.querySelector('meta[name="color-scheme"]');
			if (schemeMeta) schemeMeta.setAttribute('content', isDarkMode ? 'dark' : 'light');
			if (document.body) {
				document.body.classList.toggle('theme-dark', isDarkMode);
			}
		}
	}, [isDarkMode]);

	const isDesktopPillars = Boolean(prefs.global?.playPillars);
	const portableRosterGroupBy =
		prefs.global?.rosterGroupBy === 'game' || prefs.global?.rosterGroupBy === 'tag'
			? prefs.global.rosterGroupBy
			: 'none';
	const portableCombineSeparate = Boolean(prefs.global?.combineSeparate);
	const portableCommunityFeeds: CommunityCatalogFeedRecord[] = Array.isArray(prefs.global?.communityFeeds)
		? (prefs.global.communityFeeds as CommunityCatalogFeedRecord[])
		: [];

	const updateGlobalPrefs = useCallback(
		(patch: Partial<PortableWorkspaceSettings>) => {
			const cur = prefsRef.current || { version: 1, global: {}, characters: {} };
			const nextGlobal = { ...(cur.global || {}), ...patch };
			const nextPrefs: PreferencesRecord = {
				...cur,
				global: nextGlobal,
			};
			setPrefsSync(nextPrefs);
			void persistRef.current({ prefsOverride: nextPrefs });
		},
		[setPrefsSync],
	);

	const importPortableSettings = useCallback(
		async (rawSettings: unknown) => {
			const { extractPortableSettings, mergePortableSettings, normalizePortableSettings } =
				await import('@engine/portable-settings.ts');
			const incoming = normalizePortableSettings(rawSettings);
			const cur = prefsRef.current || { version: 1, global: {}, characters: {} };
			const merged = mergePortableSettings(extractPortableSettings(cur), incoming, true);
			const nextPrefs: PreferencesRecord = {
				...cur,
				global: { ...(cur.global || {}), ...merged },
			};
			setPrefsSync(nextPrefs);
			void persistRef.current({ prefsOverride: nextPrefs });
			showToast('Imported workspace settings');
		},
		[setPrefsSync, showToast],
	);

	const toggleDesktopPillars = useCallback(() => {
		updateGlobalPrefs({ playPillars: !Boolean(prefsRef.current?.global?.playPillars) });
	}, [updateGlobalPrefs]);

	const setSplitCharacterRef = useCallback((id: string, el: CharacterSheetHandle | null) => {
		if (el) {
			splitCharacterRefs.current.set(id, el);
		} else {
			splitCharacterRefs.current.delete(id);
		}
	}, []);

	const openActivePlayPresetPicker = useCallback(() => {
		const splitTarget = characterIDRef.current ? splitCharacterRefs.current.get(characterIDRef.current) : null;
		const target = splitTarget || characterRef.current;
		target?.openPlayPresetPicker?.();
	}, []);

	// ---- derived character / graph selectors ----
	const year = useMemo(() => new Date().getFullYear(), []);
	const isPreview = Boolean(previewCharacter);

	const getActiveFoundFromRefs = useCallback(
		() => findCuriosityEverywhere(characterIDRef.current, charactersRef.current, previewCharacterRef.current, false),
		[],
	);

	const getActiveCharacterFromRefs = useCallback((): CharacterModel | null => {
		const found = getActiveFoundFromRefs();
		if (previewCharacterRef.current) return found?.node ?? previewCharacterRef.current;
		const idx = charactersRef.current.findIndex((c) => c.id === characterIDRef.current);
		return found?.node ?? charactersRef.current[idx] ?? null;
	}, [getActiveFoundFromRefs]);

	const getOpenCharactersFromRefs = useCallback((): CharacterModel[] => {
		const activeChar = getActiveCharacterFromRefs();
		if (previewCharacterRef.current) return [activeChar || previewCharacterRef.current];
		const list: CharacterModel[] = [];
		const chars = charactersRef.current;
		for (const id of openCharacterIDsRef.current) {
			const found = findCuriosityEverywhere(id, chars, null, false);
			if (found?.node) list.push(found.node);
		}
		if (activeChar && !list.some((c) => String(c.id) === String(activeChar.id))) {
			const host = getActiveFoundFromRefs()?.hostRoot;
			const hostIdx = host ? list.findIndex((c) => String(c.id) === String(host.id)) : -1;
			if (hostIdx !== -1) {
				list[hostIdx] = activeChar;
			} else {
				list.push(activeChar);
			}
		}
		if (!list.length && activeChar) {
			return [activeChar];
		}
		return list;
	}, [getActiveCharacterFromRefs, getActiveFoundFromRefs]);

	const activeFound = useMemo(
		() => findCuriosityEverywhere(characterID, characters, previewCharacter, false),
		[characterID, characters, previewCharacter],
	);

	const characterIndex = useMemo(() => characters.findIndex((ch) => ch.id === characterID), [characters, characterID]);

	const character = useMemo<CharacterModel | null>(() => {
		if (previewCharacter) return activeFound?.node ?? previewCharacter;
		return activeFound?.node ?? characters[characterIndex] ?? null;
	}, [previewCharacter, activeFound, characters, characterIndex]);

	const activeHostRoot = activeFound?.hostRoot ?? null;
	const canPlay = Boolean(character || openCharacterIDs.length);

	const setPageTitle = useCallback(
		(overrideChar?: CharacterModel | null, overrideMode?: string) => {
			const activeMode = overrideMode ?? modeRef.current;
			const activeChar = overrideChar !== undefined ? overrideChar : getActiveCharacterFromRefs();
			let pageTitle = 'Character Curio';
			if (activeMode === 'character' && activeChar && activeChar.name?.length) {
				pageTitle = `${activeChar.name} - ${pageTitle}`;
			}
			document.title = pageTitle;
		},
		[getActiveCharacterFromRefs, getOpenCharactersFromRefs],
	);

	useEffect(() => {
		setPageTitle(character, mode);
	}, [mode, characterID, character, setPageTitle]);

	const restoreCharacterForHistory = useCallback(
		(restored: CharacterModel) => {
			if (!restored || !restored.id) return;
			const idx = charactersRef.current.findIndex((c) => c.id === restored.id);
			if (idx !== -1) {
				setCharactersSync((prev) => prev.map((c, i) => (i === idx ? restored : c)));
				return;
			}
			const host = getActiveFoundFromRefs()?.hostRoot;
			if (host?.curiosities && host.curiosities[restored.id]) {
				const now = new Date().toISOString();
				setCharactersSync((prev) =>
					prev.map((c) => {
						if (c.id !== host.id) return c;
						const nextHost = structuredClone(c);
						if (nextHost.curiosities) {
							nextHost.curiosities[restored.id] = restored;
						}
						nextHost.dateModified = now;
						return nextHost;
					}),
				);
			}
		},
		[getActiveFoundFromRefs, setCharactersSync],
	);

	const {
		history,
		historyIndex,
		canUndo,
		canRedo,
		initHistory,
		commitHistorySnapshot,
		scheduleHistorySnapshot,
		markDirty,
		validateEditing,
		undo,
		redo,
	} = useHistory({
		mode,
		character,
		characters,
		characterIndex,
		setCharacters: setCharactersSync,
		restoreCharacter: restoreCharacterForHistory,
		editing,
		setEditing: setEditingSync,
		showToast,
		saveLocalData: (opts) => {
			void saveLocalDataRef.current(opts);
		},
	});

	const openCharacters = useMemo<CharacterModel[]>(() => {
		if (previewCharacter) return [character || previewCharacter];
		const list: CharacterModel[] = [];
		for (const id of openCharacterIDs) {
			const found = findCuriosityEverywhere(id, characters, null, false);
			if (found?.node) list.push(found.node);
		}
		if (character && !list.some((c) => String(c.id) === String(character.id))) {
			const hostIdx = activeHostRoot ? list.findIndex((c) => String(c.id) === String(activeHostRoot.id)) : -1;
			if (hostIdx !== -1) {
				list[hostIdx] = character;
			} else {
				list.push(character);
			}
		}
		if (!list.length && character) {
			return [character];
		}
		return list;
	}, [previewCharacter, character, openCharacterIDs, characters, activeHostRoot]);

	const resolveCuriosity = useCallback(
		(refOrName: string | null | undefined): CharacterModel | null => {
			if (!refOrName) return null;
			const foundActive = getActiveFoundFromRefs();
			const active = getActiveCharacterFromRefs();
			const bundleRoot = foundActive?.hostRoot || active;
			const searchRoots = bundleRoot ? [bundleRoot, ...charactersRef.current] : charactersRef.current;
			return findCuriosityEverywhere(refOrName, searchRoots, previewCharacterRef.current, true)?.node || null;
		},
		[getActiveCharacterFromRefs, getActiveFoundFromRefs],
	);

	const allGraphNodes = useMemo(
		() => collectAllGraphNodes(character, activeHostRoot, characters),
		[character, activeHostRoot, characters],
	);

	const linkableCuriosities = useMemo(() => {
		const selfId = String(character?.id || '');
		return allGraphNodes.filter((n) => n && String(n.id) !== selfId);
	}, [character?.id, allGraphNodes]);

	const outgoingLinks = useMemo(() => collectOutgoingLinks(character, resolveCuriosity), [character, resolveCuriosity]);

	const incomingBacklinks = useMemo(
		() => collectIncomingBacklinks(character, allGraphNodes, resolveCuriosity),
		[character, allGraphNodes, resolveCuriosity],
	);

	const pullableCuriosities = useMemo(() => {
		const bundleRoot = activeHostRoot || character;
		if (!bundleRoot || isPreview) return [];
		const rootId = String(bundleRoot.id || '');
		return characters.filter(
			(c) => c && !c.isTemplate && String(c.id) !== rootId && !(bundleRoot.curiosities && bundleRoot.curiosities[c.id]),
		);
	}, [activeHostRoot, character, isPreview, characters]);

	const webTrailCrumbs = useMemo(() => {
		const crumbs: Array<{ id: string; name: string }> = [];
		for (const id of webTrailIds) {
			const found = findCuriosityEverywhere(id, characters, previewCharacter, false);
			if (found?.node) {
				crumbs.push({
					id: String(found.node.id),
					name: String(found.node.name || 'Unnamed').trim() || 'Unnamed',
				});
			}
		}
		return crumbs;
	}, [webTrailIds, characters, previewCharacter]);

	const showCuriosityWebBar = useMemo(() => {
		if (mode !== 'character' || submode === 'print' || !character) return false;
		const hasEmbedded =
			character.curiosities &&
			typeof character.curiosities === 'object' &&
			Object.keys(character.curiosities).length > 0;
		return Boolean(
			activeHostRoot ||
			webTrailCrumbs.length > 1 ||
			outgoingLinks.length > 0 ||
			incomingBacklinks.length > 0 ||
			hasEmbedded,
		);
	}, [mode, submode, character, activeHostRoot, webTrailCrumbs.length, outgoingLinks.length, incomingBacklinks.length]);

	// ---- session pools ----
	const {
		fallbackDicePool,
		oppositionPool,
		activeRollerSide,
		namedPools,
		activePoolId,
		poolVersion,
		bumpPoolVersion,
		manuallyRemovedPoolKeys,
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
	} = useSessionPools({
		mode,
		submode,
		character,
		characters,
		setCharacters: setCharactersSync,
		previewCharacter,
		openCharacters,
		getLatestOpenCharacters: getOpenCharactersFromRefs,
		getLatestCharacter: getActiveCharacterFromRefs,
		setIsStudioPanelOpen: setIsStudioPanelOpenSync,
		setStudioPanelTab: setStudioPanelTabSync,
		isNarrowViewport,
		updateCharacter: (c) => {
			void updateCharacterRef.current(c);
		},
		persist: (opts) => {
			void persistRef.current(opts);
		},
		showToast,
	});

	totalStagedDiceCountRef.current = totalStagedDiceCount;
	syncSessionPoolsRef.current = syncSessionPools;

	// ---- templates ----
	const {
		ensureLibraryTemplates,
		resolveTemplateEntry,
		charPrefs,
		applyPrefs,
		recordCharOrder,
		resolveStoredCharacter,
		pendingTemplateUpdate,
		importSheetTemplate,
		deleteSheetTemplate,
		applyTemplateUpdate,
		stayOnTemplateSnapshot,
		sheetTemplateForExport,
		saveSheetTemplate,
		exportSheetTemplate,
	} = useSheetTemplates({
		mode,
		character,
		characters,
		setCharacters: setCharactersSync,
		characterIndex,
		sheetTemplates,
		setSheetTemplates: setSheetTemplatesSync,
		prefs,
		setPrefs: setPrefsSync,
		initHistory,
		saveLocalData: (opts) => {
			void saveLocalDataRef.current(opts);
		},
		showToast,
	});

	const availableToOpen = useMemo(() => {
		const q = (sessionCharacterSearch || '').toLowerCase().trim();
		return characters.filter((c) => {
			if (c.isTemplate) return false;
			if (openCharacterIDs.includes(c.id)) return false;
			if (
				q.length &&
				!c.name?.toLowerCase().includes(q) &&
				!getCuriosityGame(c).toLowerCase().includes(q) &&
				!characterCurioFunctions.characterMatchesTagQuery(c, q)
			) {
				return false;
			}
			return true;
		});
	}, [sessionCharacterSearch, characters, openCharacterIDs]);

	// ---- deferred save & baseline ----
	const cancelDeferredSave = useCallback(() => {
		if (deferredSaveTimerRef.current !== null) {
			clearTimeout(deferredSaveTimerRef.current);
			deferredSaveTimerRef.current = null;
		}
	}, []);

	const flushDeferredSave = useCallback(() => {
		if (deferredSaveTimerRef.current === null) return Promise.resolve();
		cancelDeferredSave();
		return saveLocalDataRef.current();
	}, [cancelDeferredSave]);

	const initBaseline = useCallback((chars: CharacterModel[]) => {
		baselineCharactersRef.current.clear();
		(chars || []).forEach((c) => {
			if (c && c.id != null) {
				baselineCharactersRef.current.set(String(c.id), JSON.stringify(c));
			}
		});
	}, []);

	const hasUncommittedSessionChanges = useCallback((): boolean => {
		for (const c of charactersRef.current) {
			if (!c || c.id == null) continue;
			const id = String(c.id);
			const base = baselineCharactersRef.current.get(id);
			if (base !== undefined && base !== JSON.stringify(c)) {
				return true;
			}
		}
		return false;
	}, []);

	// ---- persistence ----
	const { bootFromStorage, persist, saveLocalData } = usePersistence({
		characters,
		setCharacters: setCharactersSync,
		characterID,
		openCharacterIDs,
		setOpenCharacterIDs: setOpenCharacterIDsSync,
		isPreview,
		submode,
		sheetTemplates,
		setSheetTemplates: setSheetTemplatesSync,
		customSetPresets,
		setCustomSetPresets: setCustomSetPresetsSync,
		prefs,
		setPrefs: setPrefsSync,
		playViewMode,
		setPlayViewMode: setPlayViewModeSync,
		panelPosition,
		setPanelPosition: setPanelPositionSync,
		setStoreReady: setStoreReadySync,
		setStoreError,
		setShowPlaySaveConfirm,
		baselineCharacters: baselineCharactersRef.current,
		ensureLibraryTemplates,
		resolveTemplateEntry,
		resolveStoredCharacter,
		initBaseline,
		cancelDeferredSave,
		showToast,
		getLatestState: () => ({
			characters: charactersRef.current,
			openCharacterIDs: openCharacterIDsRef.current,
			sheetTemplates: sheetTemplatesRef.current,
			customSetPresets: customSetPresetsRef.current,
			prefs: prefsRef.current,
			mode: modeRef.current,
			submode: submodeRef.current,
			previewCharacter: previewCharacterRef.current,
			playViewMode: playViewModeRef.current,
			panelPosition: panelPositionRef.current,
			characterID: characterIDRef.current,
		}),
	});

	persistRef.current = persist;
	saveLocalDataRef.current = saveLocalData;

	const saveOpenCharacterIDs = useCallback((openIdsOverride?: string[]) => {
		if (previewCharacterRef.current) return;
		void persistRef.current(openIdsOverride ? { openCharacterIDsOverride: openIdsOverride } : undefined);
	}, []);

	const updateRouteHash = useCallback(() => {
		if (isHandlingHashRef.current) return;
		if (previewCharacterRef.current) return;
		let target = '#/roster';
		if (modeRef.current === 'about') {
			target = aboutFocusGuideRef.current ? '#/guide' : '#/about';
		} else if (modeRef.current === 'character' && characterIDRef.current) {
			target = `#/character/${characterIDRef.current}/${submodeRef.current || 'edit'}`;
		}
		if (window.location.hash !== target) {
			window.history.replaceState(null, '', target);
		}
	}, []);

	const openPreview = useCallback(
		(showcase: SheetTemplate = DREAMER_ARCHITECT_SHOWCASE as SheetTemplate) => {
			try {
				const templateChar = showcase ? characterCurioFunctions.findTemplateCharacter(showcase) : null;
				if (!showcase || !templateChar) {
					console.warn('Dreamer & Architect template missing or invalid — falling back to roster');
					setPreviewCharacterSync(null);
					setPreviewTemplateEntrySync(null);
					setCharacterIDSync(null);
					setModeRef.current('roster', null, false);
					return;
				}
				const materialized = structuredClone(templateChar) as CharacterModel;
				const title = getTemplateTitle(showcase) || materialized.name || 'Preview';
				if (!materialized.id) {
					materialized.id = showcase.id || characterCurioFunctions.generateUUID();
				}
				if (!materialized.name) materialized.name = title;
				characterCurioFunctions.ensureTraitSetIds(materialized);
				characterCurioFunctions.assignLids(materialized);
				setPreviewTemplateEntrySync(showcase);
				setPreviewCharacterSync(materialized);
				setCharacterIDSync(materialized.id);
				setModeRef.current('character', 'play', false);
			} catch (err) {
				console.warn('Failed to load Dreamer & Architect template preview:', err);
				setPreviewCharacterSync(null);
				setPreviewTemplateEntrySync(null);
				setCharacterIDSync(null);
				setModeRef.current('roster', null, false);
			}
		},
		[setCharacterIDSync, setPreviewCharacterSync, setPreviewTemplateEntrySync],
	);

	const setMode = useCallback(
		(m: string, sub: string | null, updateHash = true) => {
			if (
				!previewCharacterRef.current &&
				modeRef.current === 'character' &&
				submodeRef.current === 'play' &&
				(m !== 'character' || sub !== 'play')
			) {
				if (hasUncommittedSessionChanges()) {
					void persistRef.current({ allowSessionCharacterSave: true });
					for (const c of charactersRef.current) {
						if (c && c.id != null) {
							baselineCharactersRef.current.set(String(c.id), JSON.stringify(c));
						}
					}
					showToast('Saved session changes.', { durationMs: 3200 });
				}
			}
			if (previewCharacterRef.current && m !== 'character') {
				setPreviewCharacterSync(null);
				setPreviewTemplateEntrySync(null);
				setCharacterIDSync(null);
				setPreviewDismissedSync(true);
			}
			if (m === 'character' && sub === 'play' && !previewCharacterRef.current) {
				if (!openCharacterIDsRef.current.length && charactersRef.current.length) {
					const nextOpen = characterIDRef.current ? [characterIDRef.current] : [charactersRef.current[0].id];
					setOpenCharacterIDsSync(nextOpen);
					saveOpenCharacterIDs(nextOpen);
				} else if (!charactersRef.current.length && !openCharacterIDsRef.current.length) {
					openPreview();
					return;
				}
				if (
					(!characterIDRef.current || !openCharacterIDsRef.current.includes(characterIDRef.current)) &&
					openCharacterIDsRef.current.length
				) {
					setCharacterIDSync(openCharacterIDsRef.current[0]);
				}
			}
			const activeChar = getActiveCharacterFromRefs();
			if (m === 'character' && !activeChar) return;
			if (m !== 'character' || sub !== 'edit') {
				void flushDeferredSave();
				commitHistorySnapshot(activeChar);
				setEditingSync([]);
			}
			setModeSync(m);
			setSubmodeSync(sub);
			if (m === 'character' && sub === 'play') {
				if (totalStagedDiceCountRef.current === 0 && activeChar?.id) {
					syncSessionPoolsRef.current(activeChar.id, getOpenCharactersFromRefs());
				}
				setMobileDrawerStateSync('staged');
				setIsStudioPanelOpenSync(false);
				setStudioPanelTabSync('roller');
			} else if (m === 'character' && sub === 'edit') {
				setMobileDrawerStateSync('staged');
				setIsStudioPanelOpenSync(false);
				setStudioPanelTabSync('properties');
			} else {
				setMobileDrawerStateSync('staged');
				if (studioPanelTabRef.current === 'roller') {
					setStudioPanelTabSync('properties');
				}
			}
			setPageTitle(activeChar, m);
			if (m !== 'about') {
				aboutFocusGuideRef.current = false;
				setAboutFocusGuide(false);
			}
			if (updateHash) {
				updateRouteHash();
			}
		},
		[
			commitHistorySnapshot,
			flushDeferredSave,
			getActiveCharacterFromRefs,
			getOpenCharactersFromRefs,
			hasUncommittedSessionChanges,
			openPreview,
			saveOpenCharacterIDs,
			setCharacterIDSync,
			setEditingSync,
			setIsStudioPanelOpenSync,
			setMobileDrawerStateSync,
			setModeSync,
			setOpenCharacterIDsSync,
			setPageTitle,
			setPreviewCharacterSync,
			setPreviewDismissedSync,
			setPreviewTemplateEntrySync,
			setStudioPanelTabSync,
			setSubmodeSync,
			showToast,
			updateRouteHash,
		],
	);

	setModeRef.current = setMode;

	const closePreview = useCallback(() => {
		setPendingSharedBundle(null);
		setPendingSharedCharacter(null);
		setPreviewCharacterSync(null);
		setPreviewTemplateEntrySync(null);
		setCharacterIDSync(null);
		setPreviewDismissedSync(true);
		setMode('roster', null, true);
	}, [setCharacterIDSync, setMode, setPreviewCharacterSync, setPreviewDismissedSync, setPreviewTemplateEntrySync]);

	const touchCharacter = useCallback(
		(id: string) => {
			const c = charactersRef.current.findIndex((savedCharacter) => savedCharacter.id === id);
			if (c === -1) return;
			const now = new Date().toISOString();
			setCharactersSync((prev) => prev.map((item, idx) => (idx === c ? { ...item, dateTouched: now } : item)));
		},
		[setCharactersSync],
	);

	const updateCharacter = useCallback(
		(rawCharacterData: CharacterModel): Promise<void> => {
			const characterData = structuredClone(rawCharacterData);
			const activeSpawn = activeSpawnRef.current;
			if (
				activeSpawn &&
				characterData.id === activeSpawn.hostId &&
				(!characterData.curiosities || !characterData.curiosities[activeSpawn.childId])
			) {
				characterData.curiosities = {
					...(characterData.curiosities && !Array.isArray(characterData.curiosities) ? characterData.curiosities : {}),
					[activeSpawn.childId]: activeSpawn.childNode,
				};
			}

			if (previewCharacterRef.current) {
				let matched = false;
				if (previewCharacterRef.current.id === characterData.id) {
					setPreviewCharacterSync(characterData);
					matched = true;
				} else if (previewCharacterRef.current.curiosities?.[characterData.id]) {
					const nextPreview = structuredClone(previewCharacterRef.current);
					if (nextPreview.curiosities) {
						nextPreview.curiosities[characterData.id] = characterData;
					}
					setPreviewCharacterSync(nextPreview);
					matched = true;
				}
				return matched ? waitForNextCommit() : Promise.resolve();
			}

			const curChars = charactersRef.current;
			const c = curChars.findIndex((savedCharacter) => savedCharacter.id === characterData.id);
			let hostIdx = -1;
			if (c === -1) {
				hostIdx = curChars.findIndex(
					(root) =>
						root?.curiosities && typeof root.curiosities === 'object' && Boolean(root.curiosities[characterData.id]),
				);
				if (hostIdx === -1) return Promise.resolve();
			}

			const now = new Date().toISOString();
			characterData.dateModified = now;
			characterData.dateTouched = now;
			characterCurioFunctions.ensureTraitSetIds(characterData);
			characterCurioFunctions.assignLids(characterData);

			if (c !== -1) {
				setCharactersSync((prev) => prev.map((item, idx) => (idx === c ? characterData : item)));
				recordCharOrder(characterData);
			} else {
				setCharactersSync((prev) =>
					prev.map((item, idx) => {
						if (idx !== hostIdx) return item;
						const nextHost = structuredClone(item);
						if (nextHost.curiosities) {
							nextHost.curiosities[characterData.id] = characterCurioFunctions.orderCharacterKeys(characterData);
						}
						nextHost.dateModified = now;
						nextHost.dateTouched = now;
						return nextHost;
					}),
				);
				recordCharOrder(characterData);
			}

			const activeChar = getActiveCharacterFromRefs();
			setPageTitle(activeChar, modeRef.current);
			if (submodeRef.current === 'play') {
				return waitForNextCommit();
			}
			markDirty();
			if (editingRef.current && editingRef.current.length > 0) {
				cancelDeferredSave();
				deferredSaveTimerRef.current = setTimeout(() => {
					deferredSaveTimerRef.current = null;
					void saveLocalDataRef.current();
				}, 120);
				scheduleHistorySnapshot(400);
				return waitForNextCommit();
			}
			const commitPromise = waitForNextCommit();
			const saved = saveLocalDataRef.current({ charactersOverride: charactersRef.current });
			commitHistorySnapshot(activeChar);
			return Promise.all([commitPromise, saved]).then(() => undefined);
		},
		[
			cancelDeferredSave,
			commitHistorySnapshot,
			getActiveCharacterFromRefs,
			markDirty,
			recordCharOrder,
			scheduleHistorySnapshot,
			setCharactersSync,
			setPageTitle,
			setPreviewCharacterSync,
			waitForNextCommit,
		],
	);

	updateCharacterRef.current = updateCharacter;

	// ---- roster actions ----
	const {
		createCharacter,
		createTemplate,
		createFromTemplate,
		createFromLibrary,
		toggleTemplate,
		deleteCharacter,
		deleteAllCharacters,
		duplicateCharacter,
		openGroupInSession,
		updateCharacterTags,
		loadCharacter,
		importCharacter,
		exportCharacter,
		exportCuriosityPack,
		importSetPresets,
		exportAllCharacters,
	} = useRosterActions({
		characters,
		getLatestCharacters: () => charactersRef.current,
		setCharacters: setCharactersSync,
		characterID,
		setCharacterID: setCharacterIDSync,
		openCharacterIDs,
		setOpenCharacterIDs: setOpenCharacterIDsSync,
		setWebTrailIds: setWebTrailIdsSync,
		submode,
		sheetTemplates,
		setSheetTemplates: setSheetTemplatesSync,
		customSetPresets,
		prefs,
		setPrefs: setPrefsSync,
		previewCharacter,
		setPreviewCharacter: setPreviewCharacterSync,
		setPreviewTemplateEntry: setPreviewTemplateEntrySync,
		setPreviewDismissed: setPreviewDismissedSync,
		totalStagedDiceCount,
		manuallyRemovedPoolKeys,
		cloneDeep,
		ensureLibraryTemplates,
		resolveTemplateEntry,
		sheetTemplateForExport,
		downloadJson,
		recordCharOrder,
		applyPrefs,
		saveOpenCharacterIDs,
		syncSessionPools,
		initHistory,
		setMode,
		setPageTitle,
		touchCharacter,
		saveLocalData: (opts) => {
			void saveLocalDataRef.current(opts);
		},
		persist: (opts) => {
			void persistRef.current(opts);
		},
		showToast,
	});

	const usePreviewTemplate = useCallback(() => {
		const target = previewTemplateEntryRef.current || (DREAMER_ARCHITECT_SHOWCASE as SheetTemplate);
		setPendingSharedBundle(null);
		setPendingSharedCharacter(null);
		setPreviewCharacterSync(null);
		setPreviewTemplateEntrySync(null);
		setPreviewDismissedSync(true);
		createFromLibrary(target, false, false);
	}, [createFromLibrary, setPreviewCharacterSync, setPreviewDismissedSync, setPreviewTemplateEntrySync]);

	const startBlankFromPreview = useCallback(() => {
		setPendingSharedBundle(null);
		setPendingSharedCharacter(null);
		setPreviewCharacterSync(null);
		setPreviewTemplateEntrySync(null);
		setPreviewDismissedSync(true);
		createCharacter();
	}, [createCharacter, setPreviewCharacterSync, setPreviewDismissedSync, setPreviewTemplateEntrySync]);

	// ---- share / deep-link routing ----
	const openParsedSharedPayload = useCallback(
		(parsed: import('@engine/share.ts').ParsedSharedPayload) => {
			if (parsed.kind === 'bundle' && parsed.characters && parsed.characters.length > 0) {
				setPendingSharedCharacter(null);
				setPendingSharedBundle({ title: parsed.title, characters: parsed.characters });
				openPreview(parsed.template);
				showToast(`Loaded shared pack: ${parsed.title} (${parsed.characters.length} sheets)`);
				return;
			}
			if (parsed.kind === 'character' && parsed.character) {
				setPendingSharedBundle(null);
				setPendingSharedCharacter({
					title: parsed.title,
					character: parsed.character,
					template: parsed.template,
				});
				openPreview(parsed.template);
				showToast(`Loaded shared curiosity: ${parsed.title}`);
				return;
			}
			setPendingSharedBundle(null);
			setPendingSharedCharacter(null);
			openPreview(parsed.template);
			showToast(`Loaded shared ${parsed.kind}: ${parsed.title}`);
		},
		[openPreview, showToast],
	);

	const handleImportFromUrl = useCallback(
		async (rawUrl: string): Promise<boolean> => {
			const shareMod = await import('@engine/share.ts');
			const raw = await shareMod.fetchExternalShareUrl(rawUrl);
			const parsed = shareMod.parseSharedPayload(raw);
			if (!parsed) {
				throw new Error(characterCurioFunctions.INVALID_FILE_MESSAGE);
			}
			openParsedSharedPayload(parsed);
			return true;
		},
		[openParsedSharedPayload],
	);

	const handleIncomingShareRoute = useCallback(
		async (route: ShareHashRoute | null) => {
			if (!route) return;
			if (route.type === 'new-template') {
				await ensureLibraryTemplates();
				const tmpl = resolveTemplateEntry(route.templateId);
				if (!tmpl) {
					showToast('Template not found.', { tone: 'error' });
					setMode('roster', null, true);
					return;
				}
				if (route.directCreate) {
					createFromLibrary(tmpl, false, false);
				} else {
					openPreview(tmpl);
					window.history.replaceState(null, '', '#/roster');
				}
				return;
			}
			if (route.type === 'theme') {
				setPendingThemePatch(route.patch);
				if (charactersRef.current.length) {
					const targetId = characterIDRef.current || openCharacterIDsRef.current[0] || charactersRef.current[0].id;
					setCharacterIDSync(targetId);
					if (!openCharacterIDsRef.current.includes(targetId)) {
						setOpenCharacterIDsSync([targetId]);
					}
					setMode('character', 'edit', true);
				} else {
					openPreview();
					window.history.replaceState(null, '', '#/roster');
				}
				return;
			}

			try {
				const shareMod = await import('@engine/share.ts');
				let raw: unknown = null;
				if (route.type === 'stateless') {
					raw = await shareMod.decodeSharePayload(route.token);
				} else if (route.type === 'short-id') {
					raw = await shareMod.fetchSharedById(route.id);
				} else if (route.type === 'import-url') {
					raw = await shareMod.fetchExternalShareUrl(route.url);
				} else if (route.type === 'share-target') {
					raw = await shareMod.consumePendingPwaSharedPayload();
				}

				const parsed = shareMod.parseSharedPayload(raw);
				if (!parsed) {
					showToast(characterCurioFunctions.INVALID_FILE_MESSAGE, { tone: 'error' });
					setMode('roster', null, true);
					return;
				}
				openParsedSharedPayload(parsed);
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Could not open shared link.', { tone: 'error' });
				setMode('roster', null, true);
			}
		},
		[
			createFromLibrary,
			ensureLibraryTemplates,
			openParsedSharedPayload,
			openPreview,
			resolveTemplateEntry,
			setCharacterIDSync,
			setMode,
			setOpenCharacterIDsSync,
			showToast,
		],
	);

	const applyPendingThemePatch = useCallback(async () => {
		const patch = pendingThemePatch;
		if (!patch) return;
		const target = getActiveCharacterFromRefs();
		if (!target) {
			showToast('Open or create a character to apply this theme.', { tone: 'warn' });
			return;
		}
		const { applyThemePatchToCharacter } = await import('@engine/share.ts');
		const cloned = structuredClone(target);
		applyThemePatchToCharacter(cloned, patch);
		if (previewCharacterRef.current) {
			setPreviewCharacterSync(cloned);
		} else {
			void updateCharacter(cloned);
		}
		setPendingThemePatch(null);
		showToast(`Applied theme${patch.label ? `: ${patch.label}` : ''}`);
	}, [getActiveCharacterFromRefs, pendingThemePatch, setPreviewCharacterSync, showToast, updateCharacter]);

	const dismissPendingThemePatch = useCallback(() => {
		setPendingThemePatch(null);
	}, []);

	const importPendingSharedBundle = useCallback(
		async (mergeMode: 'update' | 'copy' = 'update') => {
			const pack = pendingSharedBundle;
			if (!pack || !pack.characters.length) return;
			setPendingSharedBundle(null);
			setPendingSharedCharacter(null);
			setPreviewCharacterSync(null);
			setPreviewTemplateEntrySync(null);
			setPreviewDismissedSync(true);

			const { mergeSharedCharacters } = await import('@engine/share.ts');
			const { nextCharacters, openedIds, updatedCount, addedCount } = mergeSharedCharacters(
				charactersRef.current,
				pack.characters,
				mergeMode,
			);
			if (openedIds.length > 0) {
				setCharactersSync(nextCharacters);
				setOpenCharacterIDsSync(openedIds.slice());
				setCharacterIDSync(openedIds[0]);
				for (const c of nextCharacters) {
					if (c && c.id != null && openedIds.includes(String(c.id))) {
						baselineCharactersRef.current.set(String(c.id), JSON.stringify(c));
					}
				}
				const openList = nextCharacters.filter((c) => openedIds.includes(String(c.id)));
				syncSessionPools(openedIds[0], openList);
				void persistRef.current({
					charactersOverride: nextCharacters,
					openCharacterIDsOverride: openedIds.slice(),
					allowSessionCharacterSave: true,
				});
				setMode('character', 'play', true);
				if (mergeMode === 'update' && updatedCount > 0) {
					showToast(`Updated ${updatedCount}, imported ${addedCount} from ${pack.title}`);
				} else {
					showToast(`Imported pack: ${pack.title} (${openedIds.length} curiosities)`);
				}
			}
		},
		[
			pendingSharedBundle,
			setCharacterIDSync,
			setCharactersSync,
			setMode,
			setOpenCharacterIDsSync,
			setPreviewCharacterSync,
			setPreviewDismissedSync,
			setPreviewTemplateEntrySync,
			showToast,
			syncSessionPools,
		],
	);

	const dismissPendingSharedBundle = useCallback(() => {
		setPendingSharedBundle(null);
	}, []);

	const importPendingSharedCharacter = useCallback(
		async (mergeMode: 'update' | 'copy') => {
			const shared = pendingSharedCharacter;
			if (!shared?.character) return;
			setPendingSharedCharacter(null);
			setPendingSharedBundle(null);
			setPreviewCharacterSync(null);
			setPreviewTemplateEntrySync(null);
			setPreviewDismissedSync(true);

			const { mergeSharedCharacters } = await import('@engine/share.ts');
			const { nextCharacters, openedIds, updatedCount } = mergeSharedCharacters(
				charactersRef.current,
				[shared.character],
				mergeMode,
			);
			const targetId = openedIds[0];
			if (!targetId) return;
			const nextOpenIds = [...new Set([...openCharacterIDsRef.current, targetId])].filter((id) =>
				nextCharacters.some((c) => String(c.id) === String(id)),
			);
			setCharactersSync(nextCharacters);
			setOpenCharacterIDsSync(nextOpenIds);
			setCharacterIDSync(targetId);
			for (const c of nextCharacters) {
				if (c && c.id != null && String(c.id) === targetId) {
					baselineCharactersRef.current.set(targetId, JSON.stringify(c));
				}
			}
			const openList = nextCharacters.filter((c) => nextOpenIds.includes(String(c.id)));
			syncSessionPools(targetId, openList);
			void persistRef.current({
				charactersOverride: nextCharacters,
				openCharacterIDsOverride: nextOpenIds,
				allowSessionCharacterSave: true,
			});
			setMode('character', 'play', true);
			showToast(mergeMode === 'update' && updatedCount > 0 ? `Updated ${shared.title}` : `Imported ${shared.title}`);
		},
		[
			pendingSharedCharacter,
			setCharacterIDSync,
			setCharactersSync,
			setMode,
			setOpenCharacterIDsSync,
			setPreviewCharacterSync,
			setPreviewDismissedSync,
			setPreviewTemplateEntrySync,
			showToast,
			syncSessionPools,
		],
	);

	const dismissPendingSharedCharacter = useCallback(() => {
		setPendingSharedCharacter(null);
	}, []);

	const handleExportOpenPack = useCallback(async () => {
		const list = openCharacters;
		if (!list.length) return;
		await exportCuriosityPack(
			list,
			list
				.map((c) => c.name || 'Curiosity')
				.slice(0, 2)
				.join('_'),
		);
	}, [exportCuriosityPack, openCharacters]);

	const handleShareOpenPack = useCallback(async () => {
		const list = openCharacters;
		if (!list.length) return;
		try {
			const { buildBundleShareEnvelope, createShareLink, MAX_SHARE_PAYLOAD_BYTES } = await import('@engine/share.ts');
			const { payload, kind, title, strippedEmbeddedImages } = buildBundleShareEnvelope(list);
			if (new TextEncoder().encode(JSON.stringify(payload)).byteLength > MAX_SHARE_PAYLOAD_BYTES) {
				showToast('Pack is too large for a link — use Export Pack (.bundle.curio.json).', {
					tone: 'warn',
					durationMs: 4200,
				});
				return;
			}
			const result = await createShareLink(payload, { title, kind });
			if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(result.shareUrl);
				let msg = result.viaApi ? 'Short pack share link copied' : 'Pack share link copied';
				if (strippedEmbeddedImages) msg += ' (large embedded images omitted)';
				if (!result.viaApi && result.shareUrl.length > 2000) {
					msg += ' — long offline link, Export Pack recommended for chat';
				}
				showToast(msg, {
					durationMs: strippedEmbeddedImages || (!result.viaApi && result.shareUrl.length > 2000) ? 4000 : 2500,
				});
			} else {
				window.prompt('Copy pack share link:', result.shareUrl);
			}
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Could not create pack share link.', { tone: 'error' });
		}
	}, [openCharacters, showToast]);

	const handleShareActiveCharacter = useCallback(
		async (asBlankTemplate = false) => {
			const target = getActiveCharacterFromRefs();
			if (!target) return;
			try {
				const { buildShareEnvelope, createShareLink } = await import('@engine/share.ts');
				const { payload, kind, title, strippedEmbeddedImages } = buildShareEnvelope(target, asBlankTemplate);
				const result = await createShareLink(payload, { title, kind });
				if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
					await navigator.clipboard.writeText(result.shareUrl);
					const baseMsg = result.viaApi ? 'Short share link copied' : 'Share link copied';
					showToast(strippedEmbeddedImages ? `${baseMsg} (embedded image omitted)` : baseMsg, {
						durationMs: strippedEmbeddedImages ? 3500 : 2500,
					});
				} else {
					window.prompt('Copy share link:', result.shareUrl);
				}
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Could not create share link.', { tone: 'error' });
			}
		},
		[getActiveCharacterFromRefs, showToast],
	);

	// ---- BYOS vault sync & Storage Hub ----
	const refreshByosSummary = useCallback(() => {
		setByosEpoch((n) => n + 1);
	}, []);

	const byosSummary = useMemo(() => {
		void byosEpoch;
		return readByosSummarySync(characters.length > 0 || customSetPresets.length > 0);
	}, [byosEpoch, characters.length, customSetPresets.length]);

	const openSyncGuide = useCallback(() => {
		aboutFocusGuideRef.current = true;
		setAboutFocusGuide(true);
		setMode('about', null, true);
	}, [setMode]);

	const openStorageHub = useCallback((tab: StorageHubTab = 'vault') => {
		setStorageHubTab(tab);
		setHasOpenedStorageHub(true);
		setStorageHubOpen(true);
		setVaultSyncMessage(null);
	}, []);

	const applyVaultStateUpdate = useCallback(
		(nextCharacters: CharacterModel[], nextPresets?: SetPresetEntry[], nextSettings?: PortableWorkspaceSettings) => {
			setCharactersSync(nextCharacters);
			for (const c of nextCharacters) {
				if (c && c.id != null) {
					baselineCharactersRef.current.set(String(c.id), JSON.stringify(c));
				}
			}
			const nextOpenIds = openCharacterIDsRef.current.filter((id) =>
				nextCharacters.some((c) => String(c.id) === String(id)),
			);
			setOpenCharacterIDsSync(nextOpenIds);
			if (characterIDRef.current && !nextCharacters.some((c) => String(c.id) === String(characterIDRef.current))) {
				const fallbackId = nextOpenIds[0] || nextCharacters[0]?.id || null;
				setCharacterIDSync(fallbackId);
			}
			if (nextPresets) {
				setCustomSetPresetsSync(nextPresets);
				characterCurioFunctions.setCustomSetPresets(nextPresets, { notify: false });
			}
			let prefsOverride: PreferencesRecord | undefined;
			if (nextSettings) {
				const cur = prefsRef.current || { version: 1, global: {}, characters: {} };
				const nextGlobal: Record<string, unknown> = { ...(cur.global || {}) };
				delete nextGlobal.rosterGroupBy;
				delete nextGlobal.playPillars;
				delete nextGlobal.combineSeparate;
				delete nextGlobal.communityFeeds;
				prefsOverride = {
					...cur,
					global: { ...nextGlobal, ...nextSettings },
				};
				setPrefsSync(prefsOverride);
			}
			void persistRef.current({
				charactersOverride: nextCharacters,
				...(nextPresets ? { presetsOverride: nextPresets } : {}),
				...(prefsOverride ? { prefsOverride } : {}),
				openCharacterIDsOverride: nextOpenIds,
				allowSessionCharacterSave: true,
			});
		},
		[setCharacterIDSync, setCharactersSync, setCustomSetPresetsSync, setOpenCharacterIDsSync, setPrefsSync],
	);

	const runVaultSyncWithProvider = useCallback(
		async (
			provider: import('@engine/byos-providers.ts').StorageProvider,
			providerKey: string,
			opts?: { silent?: boolean },
		) => {
			if (isVaultSyncingRef.current) return;
			isVaultSyncingRef.current = true;
			setIsVaultSyncing(true);
			if (!opts?.silent) setVaultSyncMessage(null);
			try {
				const [{ readByosConfig, writeByosConfig }, { syncWithVault }, { extractPortableSettings }] = await Promise.all(
					[import('@engine/byos-providers.ts'), import('@engine/byos-sync.ts'), import('@engine/portable-settings.ts')],
				);
				const res = await syncWithVault({
					provider,
					providerKey,
					localCharacters: charactersRef.current,
					localPresets: customSetPresetsRef.current,
					localSettings: extractPortableSettings(prefsRef.current),
				});
				applyVaultStateUpdate(res.nextCharacters, res.nextPresets, res.settingsChanged ? res.nextSettings : undefined);
				const curCfg = readByosConfig();
				writeByosConfig({ ...curCfg, lastSyncedAt: new Date().toISOString() });
				refreshByosSummary();
				setVaultConflicts(res.conflicts);

				if (res.conflicts.length > 0) {
					setStorageHubTab('vault');
					setHasOpenedStorageHub(true);
					setStorageHubOpen(true);
					setVaultSyncMessage(
						`${res.conflicts.length} sync conflict${res.conflicts.length === 1 ? '' : 's'} need resolution.`,
					);
				} else {
					const changes = res.pushed + res.pulled + res.deletedLocal + res.deletedRemote;
					const msg = changes > 0 ? `Synced (${res.pushed} pushed, ${res.pulled} pulled)` : 'Vault is up to date';
					setVaultSyncMessage(msg);
					if (!opts?.silent || changes > 0) {
						showToast(msg);
					}
				}
			} catch (err) {
				const msg = err instanceof Error ? err.message : 'Vault sync failed.';
				setVaultSyncMessage(msg);
				if (!opts?.silent) showToast(msg, { tone: 'error' });
			} finally {
				isVaultSyncingRef.current = false;
				setIsVaultSyncing(false);
			}
		},
		[applyVaultStateUpdate, refreshByosSummary, showToast],
	);

	const resolveActiveVaultProvider = useCallback(async () => {
		const {
			FileSystemVaultProvider,
			GitHubRepoVaultProvider,
			GoogleDriveVaultProvider,
			getDriveToken,
			getGitHubToken,
			readByosConfig,
		} = await import('@engine/byos-providers.ts');
		const cfg = readByosConfig();
		if (cfg.activeProvider === 'googledrive') {
			if (!getDriveToken()) throw new Error('Google Drive session expired. Reconnect in Data & Storage.');
			return { provider: new GoogleDriveVaultProvider(), providerKey: 'googledrive' };
		}
		if (cfg.activeProvider === 'filesystem') {
			const provider = new FileSystemVaultProvider();
			const ok = await provider.ensurePermission(false);
			if (!ok) throw new Error('Local folder access needs permission. Click Reconnect Folder in Data & Storage.');
			return { provider, providerKey: 'filesystem' };
		}
		if (cfg.activeProvider === 'github') {
			if (!getGitHubToken() || !cfg.github.owner || !cfg.github.repo) {
				throw new Error('GitHub repo configuration is incomplete.');
			}
			return {
				provider: new GitHubRepoVaultProvider(cfg.github),
				providerKey: `github:${cfg.github.owner}/${cfg.github.repo}:${cfg.github.branch}:${cfg.github.folder}`,
			};
		}
		throw new Error('No vault provider connected.');
	}, []);

	const runVaultSyncNow = useCallback(
		async (opts?: { silent?: boolean }) => {
			const resolved = await resolveActiveVaultProvider();
			await runVaultSyncWithProvider(resolved.provider, resolved.providerKey, opts);
		},
		[resolveActiveVaultProvider, runVaultSyncWithProvider],
	);

	const connectDriveAndSync = useCallback(
		async (customClientId?: string) => {
			const { GoogleDriveVaultProvider, readByosConfig, writeByosConfig } = await import('@engine/byos-providers.ts');
			const provider = new GoogleDriveVaultProvider();
			await provider.connect(customClientId);
			writeByosConfig({ ...readByosConfig(), activeProvider: 'googledrive' });
			refreshByosSummary();
			await runVaultSyncWithProvider(provider, 'googledrive');
		},
		[refreshByosSummary, runVaultSyncWithProvider],
	);

	const connectFolderAndSync = useCallback(
		async (reconnectOnly = false) => {
			const { FileSystemVaultProvider, readByosConfig, writeByosConfig } = await import('@engine/byos-providers.ts');
			const provider = new FileSystemVaultProvider();
			if (reconnectOnly) {
				const ok = await provider.ensurePermission(true);
				if (!ok) throw new Error('Folder permission was not granted.');
			} else {
				await provider.promptForDirectory();
			}
			writeByosConfig({ ...readByosConfig(), activeProvider: 'filesystem' });
			refreshByosSummary();
			await runVaultSyncWithProvider(provider, 'filesystem');
		},
		[refreshByosSummary, runVaultSyncWithProvider],
	);

	const connectGitHubAndSync = useCallback(
		async (ghConfig: GitHubRepoConfig, token: string) => {
			const { GitHubRepoVaultProvider, readByosConfig, writeByosConfig } = await import('@engine/byos-providers.ts');
			const provider = new GitHubRepoVaultProvider(ghConfig, token);
			await provider.verifyRepoAccess();
			writeByosConfig({ ...readByosConfig(), activeProvider: 'github', github: ghConfig });
			refreshByosSummary();
			const key = `github:${ghConfig.owner}/${ghConfig.repo}:${ghConfig.branch}:${ghConfig.folder}`;
			await runVaultSyncWithProvider(provider, key);
		},
		[refreshByosSummary, runVaultSyncWithProvider],
	);

	const disconnectVault = useCallback(async () => {
		const { readByosConfig, writeByosConfig } = await import('@engine/byos-providers.ts');
		writeByosConfig({ ...readByosConfig(), activeProvider: null, autoSync: false });
		setVaultConflicts([]);
		setVaultSyncMessage(null);
		refreshByosSummary();
		showToast('Disconnected vault');
	}, [refreshByosSummary, showToast]);

	const resolveVaultConflictAction = useCallback(
		async (conflict: VaultConflict, resolution: 'local' | 'remote' | 'both') => {
			const resolved = await resolveActiveVaultProvider();
			const { resolveVaultConflict } = await import('@engine/byos-sync.ts');
			const res = await resolveVaultConflict({
				conflict,
				resolution,
				provider: resolved.provider,
				providerKey: resolved.providerKey,
				localCharacters: charactersRef.current,
			});
			applyVaultStateUpdate(res.nextCharacters);
			setVaultConflicts((prev) => prev.filter((item) => item.id !== conflict.id));
			showToast(`Resolved conflict for ${conflict.title}`);
		},
		[applyVaultStateUpdate, resolveActiveVaultProvider, showToast],
	);

	const handleExportAllWithBackup = useCallback(async () => {
		await exportAllCharacters();
		const { recordLastBackup } = await import('@engine/byos-providers.ts');
		recordLastBackup();
		refreshByosSummary();
	}, [exportAllCharacters, refreshByosSummary]);

	const handleShareBackupFile = useCallback(async () => {
		if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
			await handleExportAllWithBackup();
			return;
		}
		await ensureLibraryTemplates();
		const out = (charactersRef.current || []).map((c) => {
			const entry = sheetTemplateForExport(c);
			const o = characterCurioFunctions.stripCharacterForExport(c, entry);
			const filePrefs = characterCurioFunctions.prefsForExport(
				prefsRef.current && prefsRef.current.characters ? prefsRef.current.characters[c.id] : null,
				c,
			);
			if (filePrefs) o.prefs = filePrefs;
			return characterCurioFunctions.orderCharacterKeys(o);
		});
		const exportedPresets = characterCurioStorage.normalizePresets(customSetPresetsRef.current);
		const { extractPortableSettings } = await import('@engine/portable-settings.ts');
		const exportedSettings = extractPortableSettings(prefsRef.current);
		const bundle = {
			version: '0.2',
			type: 'bundle',
			dateExported: new Date().toISOString(),
			count: out.length,
			characters: out,
			presets: cloneDeep(exportedPresets),
			settings: exportedSettings,
		};
		const filename = `Character_Curio_${new Date().toISOString().slice(0, 10)}.bundle.curio.json`;
		const file = new File([JSON.stringify(bundle, null, 2)], filename, { type: 'application/json' });
		await navigator.share({ files: [file], title: 'Character Curio Backup' });
		const { recordLastBackup } = await import('@engine/byos-providers.ts');
		recordLastBackup();
		refreshByosSummary();
	}, [ensureLibraryTemplates, handleExportAllWithBackup, refreshByosSummary, sheetTemplateForExport]);

	const handleImportBackupFiles = useCallback(
		(rawFiles: FileList | File[]) => {
			const list = Array.from(rawFiles || []);
			for (const file of list) {
				const reader = new FileReader();
				reader.onload = () => {
					try {
						const data = JSON.parse(String(reader.result || '')) as Record<string, unknown>;
						if (data && !Array.isArray(data) && data.format === 'character-curio-set' && data.traitSet) {
							importSetPresets([data as unknown as SetPresetEntry]);
							return;
						}
						if (data && !Array.isArray(data) && Array.isArray(data.presets) && data.presets.length > 0) {
							importSetPresets(data.presets as SetPresetEntry[]);
						}
						if (data && !Array.isArray(data) && data.settings && typeof data.settings === 'object') {
							void importPortableSettings(data.settings);
						}
						const candidates: unknown[] = Array.isArray(data)
							? data
							: data && Array.isArray(data.characters)
								? data.characters
								: [data];
						let importedCount = 0;
						for (const candidate of candidates) {
							if (!characterCurioFunctions.isValidCurrentCharacter(candidate)) continue;
							if (characterCurioFunctions.isSheetTemplateFile(candidate)) {
								importSheetTemplate(candidate as unknown as SheetTemplate);
								importedCount++;
							} else {
								const clean = characterCurioFunctions.sanitizeImportedCharacter(candidate);
								if (clean) {
									importCharacter(clean as ImportedCharacterRecord);
									importedCount++;
								}
							}
						}
						if (importedCount > 0) {
							showToast(`Imported from ${file.name}`);
						}
					} catch {
						showToast(`Could not import ${file.name}`, { tone: 'error' });
					}
				};
				reader.readAsText(file);
			}
		},
		[importCharacter, importPortableSettings, importSetPresets, importSheetTemplate, showToast],
	);

	// Opt-in vault auto-sync (initial pull on ready + debounced push on local changes)
	useEffect(() => {
		if (!storeReady || previewCharacter || !byosSummary.connected || !byosSummary.autoSync) return;
		if (vaultConflicts.length > 0) return;

		if (!autoSyncInitialDoneRef.current) {
			autoSyncInitialDoneRef.current = true;
			void runVaultSyncNow({ silent: true }).catch(() => {});
			return;
		}

		const timer = setTimeout(() => {
			void runVaultSyncNow({ silent: true }).catch(() => {});
		}, 2500);
		return () => clearTimeout(timer);
	}, [
		storeReady,
		previewCharacter,
		byosSummary.connected,
		byosSummary.autoSync,
		characters,
		customSetPresets,
		prefs.global,
		vaultConflicts.length,
		runVaultSyncNow,
	]);

	// ---- route hash parsing ----
	const parseRouteHash = useCallback(() => {
		const hash = window.location.hash || '#/roster';
		isHandlingHashRef.current = true;

		if (/^#(?:share=|\/?(?:share(?:\/|$)|share-target$|import-url[?=]|theme\?|new\/))/.test(hash.trim())) {
			void (async () => {
				const { parseShareHashRoute } = await import('@engine/share.ts');
				const shareRoute = parseShareHashRoute(hash);
				if (shareRoute) {
					await handleIncomingShareRoute(shareRoute);
				}
				isHandlingHashRef.current = false;
			})();
			return;
		}

		const clean = hash.replace(/^#\/?/, '');
		const parts = clean.split('/');
		const primary = parts[0] || 'roster';

		if (primary === 'about' || primary === 'guide') {
			const focus = primary === 'guide';
			aboutFocusGuideRef.current = focus;
			setAboutFocusGuide(focus);
			setMode('about', null, false);
		} else if (primary === 'character') {
			const id = parts[1];
			let sub = parts[2] || 'edit';
			if (sub !== 'edit' && sub !== 'play' && sub !== 'print') sub = 'edit';
			const found = findCuriosityEverywhere(id, charactersRef.current, null, false);
			if (found?.node) {
				const targetId = String(found.node.id);
				setCharacterIDSync(targetId);
				const curTrail = webTrailIdsRef.current;
				const trailIdx = curTrail.indexOf(targetId);
				if (trailIdx !== -1) {
					setWebTrailIdsSync(curTrail.slice(0, trailIdx + 1));
				} else {
					setWebTrailIdsSync(found.hostRoot ? [String(found.hostRoot.id), targetId] : [targetId]);
				}
				setMode('character', sub, false);
				initHistory(found.node);
			} else {
				setMode('roster', null, true);
			}
		} else {
			const isDefaultOrEmptyHash =
				!window.location.hash ||
				window.location.hash === '#' ||
				window.location.hash === '#/' ||
				window.location.hash === '#/roster';

			if (charactersRef.current.length && isDefaultOrEmptyHash && !window.location.hash.startsWith('#/roster')) {
				const targetId = openCharacterIDsRef.current[0] || charactersRef.current[0].id;
				setCharacterIDSync(targetId);
				if (!openCharacterIDsRef.current.includes(targetId)) {
					setOpenCharacterIDsSync([targetId]);
				}
				setMode('character', 'play', true);
				queueMicrotask(() => {
					isHandlingHashRef.current = false;
				});
				return;
			}

			if (
				!charactersRef.current.length &&
				!openCharacterIDsRef.current.length &&
				!previewDismissedRef.current &&
				isDefaultOrEmptyHash
			) {
				openPreview();
				queueMicrotask(() => {
					isHandlingHashRef.current = false;
				});
				return;
			}

			setMode('roster', null, false);
			if (window.location.hash !== '#/roster') {
				window.history.replaceState(null, '', '#/roster');
			}
		}
		queueMicrotask(() => {
			isHandlingHashRef.current = false;
		});
	}, [
		handleIncomingShareRoute,
		initHistory,
		openPreview,
		setCharacterIDSync,
		setMode,
		setOpenCharacterIDsSync,
		setWebTrailIdsSync,
	]);

	// ---- drawer / panel / selection controls ----
	const setMobileDrawerState = useCallback(
		(next: 'staged' | 'split' | 'full') => {
			setMobileDrawerStateSync(next);
			if (modeRef.current === 'character' && submodeRef.current === 'play') {
				setIsStudioPanelOpenSync(next !== 'staged');
			}
		},
		[setIsStudioPanelOpenSync, setMobileDrawerStateSync],
	);

	const setPanelOpen = useCallback(
		(open: boolean) => {
			setIsStudioPanelOpenSync(open);
			if (submodeRef.current === 'play' && isMobilePlayViewport()) {
				setMobileDrawerStateSync(
					open ? (mobileDrawerStateRef.current === 'staged' ? 'split' : mobileDrawerStateRef.current) : 'staged',
				);
			}
		},
		[setIsStudioPanelOpenSync, setMobileDrawerStateSync],
	);

	const handleToggleStudio = useCallback(
		(tab: 'properties' | 'roller' | 'json') => {
			const nextTab = tab === 'roller' && submodeRef.current !== 'play' ? 'properties' : tab;
			if (isStudioPanelOpenRef.current && studioPanelTabRef.current === nextTab) {
				setPanelOpen(false);
			} else {
				setStudioPanelTabSync(nextTab);
				setPanelOpen(true);
			}
		},
		[setPanelOpen, setStudioPanelTabSync],
	);

	const togglePanelPosition = useCallback(() => {
		const next: 'left' | 'right' = panelPositionRef.current === 'right' ? 'left' : 'right';
		setPanelPositionSync(next);
		void persistRef.current({ panelPositionOverride: next });
	}, [setPanelPositionSync]);

	const selectElement = useCallback(
		(selector: EditingPath) => {
			if (
				Array.isArray(selector) &&
				selector.length &&
				characterCurioFunctions.arraysMatch(editingRef.current, selector)
			) {
				setIsStudioPanelOpenSync(true);
				setStudioPanelTabSync('properties');
				if (submodeRef.current === 'play' && isMobilePlayViewport() && mobileDrawerStateRef.current === 'staged') {
					setMobileDrawerState('split');
				}
				return;
			}

			commitHistorySnapshot();
			setEditingSync(selector);

			if (selector.length > 0) {
				setIsStudioPanelOpenSync(true);
				setStudioPanelTabSync('properties');
				if (submodeRef.current === 'play' && isMobilePlayViewport() && mobileDrawerStateRef.current === 'staged') {
					setMobileDrawerState('split');
				}
			} else if (
				submodeRef.current === 'play' &&
				isMobilePlayViewport() &&
				studioPanelTabRef.current === 'properties'
			) {
				setStudioPanelTabSync('roller');
				setMobileDrawerState('staged');
			}

			if (
				selector.length &&
				modeRef.current === 'character' &&
				submodeRef.current !== 'print' &&
				typeof window !== 'undefined' &&
				window.matchMedia &&
				window.matchMedia('(max-width: 48rem)').matches
			) {
				requestAnimationFrame(() => {
					const open =
						document.querySelector('.studio-panel') ||
						document.querySelector('.editor.open') ||
						document.querySelector('aside.editor');
					if (open && 'scrollIntoView' in open && typeof open.scrollIntoView === 'function') {
						try {
							open.scrollIntoView({ block: 'nearest' });
						} catch {
							// Ignore scroll errors
						}
					}
				});
			}
		},
		[commitHistorySnapshot, setEditingSync, setIsStudioPanelOpenSync, setMobileDrawerState, setStudioPanelTabSync],
	);

	const openSheetPropertiesFromHeader = useCallback(() => {
		selectElement([]);
		setStudioPanelTabSync('properties');
		setPanelOpen(true);
	}, [selectElement, setPanelOpen, setStudioPanelTabSync]);

	const clearSelected = useCallback(() => {
		void flushDeferredSave();
		selectElement([]);
	}, [flushDeferredSave, selectElement]);

	const closeStudioDrawer = useCallback(() => {
		setEditingSync([]);
		if (submodeRef.current === 'play' && isMobilePlayViewport()) {
			setMobileDrawerState('staged');
		} else {
			setIsStudioPanelOpenSync(false);
		}
	}, [setEditingSync, setIsStudioPanelOpenSync, setMobileDrawerState]);

	const toggleMobileRollerDrawer = useCallback(() => {
		if (mobileDrawerStateRef.current === 'staged') {
			setStudioPanelTabSync('roller');
			setMobileDrawerState('split');
		} else {
			setMobileDrawerState('staged');
		}
	}, [setMobileDrawerState, setStudioPanelTabSync]);

	const triggerRollFromPill = useCallback(() => {
		setStudioPanelTabSync('roller');
		setPanelOpen(true);
		if (isNarrowViewport()) {
			setMobileDrawerState('full');
		}
		requestAnimationFrame(() => {
			if (studioPanelRef.current && typeof studioPanelRef.current.roll === 'function') {
				studioPanelRef.current.roll({ forceDialog: true });
			}
		});
	}, [isNarrowViewport, setMobileDrawerState, setPanelOpen, setStudioPanelTabSync]);

	const triggerClearFromPill = useCallback(() => {
		const poolSnapshots = namedPools.map((entry) => ({
			id: entry.id,
			items: structuredClone(entry.pool.items),
			wordBank: structuredClone(entry.pool.wordBank || []),
		}));
		const fallbackSnapshot = {
			items: structuredClone(fallbackDicePool.items),
			wordBank: structuredClone(fallbackDicePool.wordBank || []),
		};
		const oppSnapshot = {
			items: structuredClone(oppositionPool.items),
			wordBank: structuredClone(oppositionPool.wordBank || []),
		};
		const clearedCount =
			poolSnapshots.reduce((sum, s) => sum + s.items.length, 0) +
			fallbackSnapshot.items.length +
			(poolSnapshots.some((s) => s.id === 'opposition') ? 0 : oppSnapshot.items.length);

		if (studioPanelRef.current && typeof studioPanelRef.current.clearPool === 'function') {
			studioPanelRef.current.clearPool();
		} else {
			clearDicePool();
			clearOppositionPool();
		}

		if (clearedCount > 0) {
			showToast('Pool cleared', {
				actionLabel: 'Undo',
				durationMs: 4500,
				onAction: () => {
					for (const snap of poolSnapshots) {
						const target = namedPools.find((p) => p.id === snap.id);
						if (target) {
							target.pool.items.splice(0, target.pool.items.length, ...structuredClone(snap.items));
							target.pool.wordBank = structuredClone(snap.wordBank);
							target.pool._syncDiceFromItems();
						}
					}
					fallbackDicePool.items.splice(0, fallbackDicePool.items.length, ...structuredClone(fallbackSnapshot.items));
					fallbackDicePool.wordBank = structuredClone(fallbackSnapshot.wordBank);
					fallbackDicePool._syncDiceFromItems();
					if (!poolSnapshots.some((s) => s.id === 'opposition')) {
						oppositionPool.items.splice(0, oppositionPool.items.length, ...structuredClone(oppSnapshot.items));
						oppositionPool.wordBank = structuredClone(oppSnapshot.wordBank);
						oppositionPool._syncDiceFromItems();
					}
					bumpPoolVersion();
				},
			});
		}
	}, [bumpPoolVersion, clearDicePool, clearOppositionPool, fallbackDicePool, namedPools, oppositionPool, showToast]);

	const onPillTouchStart = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
		const t = event.touches?.[0];
		if (!t) return;
		pillTouchStartRef.current = { x: t.clientX, y: t.clientY };
	}, []);

	const onPillTouchEnd = useCallback(
		(event: ReactTouchEvent<HTMLDivElement>) => {
			const t = event.changedTouches?.[0];
			if (!t) return;
			const dx = t.clientX - pillTouchStartRef.current.x;
			const dy = t.clientY - pillTouchStartRef.current.y;
			if (dy < -32 && Math.abs(dy) > Math.abs(dx)) {
				setStudioPanelTabSync('roller');
				setMobileDrawerState('split');
			}
		},
		[setMobileDrawerState, setStudioPanelTabSync],
	);

	// ---- play-save modal actions ----
	const confirmPlaySave = useCallback(async () => {
		setShowPlaySaveConfirm(false);
		await persistRef.current({ allowSessionCharacterSave: true });
		for (const c of charactersRef.current) {
			if (c && c.id != null) {
				baselineCharactersRef.current.set(String(c.id), JSON.stringify(c));
			}
		}
		showToast('Saved session changes to character.');
		if (pendingNavigationRef.current) {
			const nav = pendingNavigationRef.current;
			pendingNavigationRef.current = null;
			nav();
		}
	}, [showToast]);

	const discardPlaySession = useCallback(() => {
		setShowPlaySaveConfirm(false);
		setCharactersSync((prev) =>
			prev.map((c) => {
				if (c && c.id != null) {
					const baseJson = baselineCharactersRef.current.get(String(c.id));
					if (baseJson) {
						return structuredClone(JSON.parse(baseJson)) as CharacterModel;
					}
				}
				return c;
			}),
		);
		clearDicePool();
		oppositionPool.clear();
		bumpPoolVersion();
		showToast('Discarded session changes.');
		if (pendingNavigationRef.current) {
			const nav = pendingNavigationRef.current;
			pendingNavigationRef.current = null;
			nav();
		}
	}, [bumpPoolVersion, clearDicePool, oppositionPool, setCharactersSync, showToast]);

	const cancelPlaySave = useCallback(() => {
		setShowPlaySaveConfirm(false);
		pendingNavigationRef.current = null;
		updateRouteHash();
	}, [updateRouteHash]);

	const safeImageUrl = useCallback((url: string | null | undefined) => characterCurioFunctions.safeImageUrl(url), []);

	const setViewY = useCallback(() => {
		setViewYState(mainRef.current ? mainRef.current.scrollTop : null);
	}, []);

	// ---- session & multi-character ----
	const setPlayViewMode = useCallback(
		(m: string) => {
			setPlayViewModeSync(m);
			if (!previewCharacterRef.current) {
				void persistRef.current({ playViewModeOverride: m });
			}
		},
		[setPlayViewModeSync],
	);

	const focusCharacter = useCallback(
		(id: string) => {
			if (
				previewCharacterRef.current &&
				id !== previewCharacterRef.current.id &&
				!previewCharacterRef.current.curiosities?.[id]
			) {
				setPreviewCharacterSync(null);
				setPreviewTemplateEntrySync(null);
				setPreviewDismissedSync(true);
			}
			const found = findCuriosityEverywhere(id, charactersRef.current, previewCharacterRef.current, false);
			let nextOpen = openCharacterIDsRef.current;
			if (!found?.hostRoot && !nextOpen.includes(id)) {
				nextOpen = [...nextOpen, id];
				setOpenCharacterIDsSync(nextOpen);
			}
			const curTrail = webTrailIdsRef.current;
			const trailIdx = curTrail.indexOf(id);
			if (trailIdx !== -1) {
				setWebTrailIdsSync(curTrail.slice(0, trailIdx + 1));
			} else {
				setWebTrailIdsSync(found?.hostRoot ? [String(found.hostRoot.id), id] : [id]);
			}
			setCharacterIDSync(id);
			initHistory(found?.node ?? null);
			setPageTitle(found?.node ?? null);
			updateRouteHash();
			saveOpenCharacterIDs(nextOpen);
		},
		[
			initHistory,
			saveOpenCharacterIDs,
			setCharacterIDSync,
			setOpenCharacterIDsSync,
			setPageTitle,
			setWebTrailIdsSync,
			updateRouteHash,
		],
	);

	const closeOpenCharacter = useCallback(
		(id: string) => {
			const found = findCuriosityEverywhere(id, charactersRef.current, null, false);
			const hostId = found?.hostRoot?.id ? String(found.hostRoot.id) : null;
			const nextOpen = openCharacterIDsRef.current.filter((x) => x !== id && x !== hostId);
			setOpenCharacterIDsSync(nextOpen);
			setWebTrailIdsSync(webTrailIdsRef.current.filter((x) => x !== id && x !== hostId));
			if (characterIDRef.current === id) {
				const nextId = nextOpen[0] || null;
				setCharacterIDSync(nextId);
				if (!nextId) {
					setMode('roster', null, true);
				} else {
					setWebTrailIdsSync([nextId]);
					const nextFound = findCuriosityEverywhere(nextId, charactersRef.current, null, false);
					initHistory(nextFound?.node ?? null);
					updateRouteHash();
				}
			}
			saveOpenCharacterIDs(nextOpen);
		},
		[
			initHistory,
			saveOpenCharacterIDs,
			setCharacterIDSync,
			setMode,
			setOpenCharacterIDsSync,
			setWebTrailIdsSync,
			updateRouteHash,
		],
	);

	// ---- curiosity graph operations ----
	const exploreCuriosity = useCallback(
		(targetIdOrName: string): boolean => {
			const activeFoundNow = getActiveFoundFromRefs();
			const activeCharNow = getActiveCharacterFromRefs();
			const bundleRoot = activeFoundNow?.hostRoot || activeCharNow;
			const searchRoots = bundleRoot ? [bundleRoot, ...charactersRef.current] : charactersRef.current;
			const found = findCuriosityEverywhere(targetIdOrName, searchRoots, previewCharacterRef.current, true);
			if (!found?.node?.id) return false;
			const targetId = String(found.node.id);
			const currentId = activeCharNow?.id ? String(activeCharNow.id) : null;

			commitHistorySnapshot(activeCharNow);
			void flushDeferredSave();
			setEditingSync([]);

			const nextTrail = [...webTrailIdsRef.current];
			if (currentId && !nextTrail.includes(currentId)) {
				if (activeFoundNow?.hostRoot?.id && !nextTrail.includes(String(activeFoundNow.hostRoot.id))) {
					nextTrail.push(String(activeFoundNow.hostRoot.id));
				}
				nextTrail.push(currentId);
			}
			const existingIdx = nextTrail.indexOf(targetId);
			if (existingIdx !== -1) {
				setWebTrailIdsSync(nextTrail.slice(0, existingIdx + 1));
			} else {
				nextTrail.push(targetId);
				setWebTrailIdsSync(nextTrail);
			}

			setCharacterIDSync(targetId);
			if (!found.hostRoot && !previewCharacterRef.current && !openCharacterIDsRef.current.includes(targetId)) {
				const nextOpen = [...openCharacterIDsRef.current, targetId];
				setOpenCharacterIDsSync(nextOpen);
				saveOpenCharacterIDs(nextOpen);
			}
			initHistory(found.node);
			setPageTitle(found.node);
			if (modeRef.current !== 'character') {
				setMode('character', submodeRef.current || 'edit', true);
			} else {
				updateRouteHash();
			}
			if (mainRef.current) {
				mainRef.current.scrollTop = 0;
			}
			return true;
		},
		[
			commitHistorySnapshot,
			flushDeferredSave,
			getActiveCharacterFromRefs,
			getActiveFoundFromRefs,
			initHistory,
			saveOpenCharacterIDs,
			setCharacterIDSync,
			setEditingSync,
			setMode,
			setOpenCharacterIDsSync,
			setPageTitle,
			setWebTrailIdsSync,
			updateRouteHash,
		],
	);

	const spawnCuriosity = useCallback(
		(opts: SpawnCuriosityOptions): string | null => {
			const activeFoundNow = getActiveFoundFromRefs();
			const activeCharNow = getActiveCharacterFromRefs();
			const bundleRoot = activeFoundNow?.hostRoot || activeCharNow;
			if (!bundleRoot) return null;

			const created = createBlankEmbeddedCuriosity({
				name: opts.name,
				die: opts.die,
				dice: opts.dice,
			});
			characterCurioFunctions.ensureTraitSetIds(created);
			characterCurioFunctions.assignLids(created);
			const orderedCreated = characterCurioFunctions.orderCharacterKeys(created);

			const nextBundleRoot = structuredClone(bundleRoot);
			if (
				!nextBundleRoot.curiosities ||
				typeof nextBundleRoot.curiosities !== 'object' ||
				Array.isArray(nextBundleRoot.curiosities)
			) {
				nextBundleRoot.curiosities = {};
			}
			nextBundleRoot.curiosities[created.id] = orderedCreated;

			// Commit the spawned child curiosity to React state/ref before invoking onCreated
			void updateCharacter(nextBundleRoot);

			activeSpawnRef.current = {
				hostId: bundleRoot.id,
				childId: created.id,
				childNode: orderedCreated,
			};
			try {
				opts.onCreated?.(created.id, orderedCreated);
			} finally {
				activeSpawnRef.current = null;
			}

			if (opts.navigate) {
				exploreCuriosity(created.id);
			} else {
				showToast(`Created curiosity "${created.name || 'Unnamed'}"`);
			}
			return created.id;
		},
		[exploreCuriosity, getActiveCharacterFromRefs, getActiveFoundFromRefs, showToast, updateCharacter],
	);

	const popOutCuriosity = useCallback(
		(curiosityId: string): boolean => {
			const nextChars = structuredClone(charactersRef.current);
			const found = findCuriosityEverywhere(curiosityId, nextChars, null, false);
			if (!found?.hostRoot) return false;
			const promoted = popOutFromRoot(found.hostRoot, curiosityId, nextChars);
			if (!promoted) return false;
			characterCurioFunctions.ensureTraitSetIds(promoted);
			characterCurioFunctions.assignLids(promoted);
			setCharactersSync(nextChars);

			let nextOpen = openCharacterIDsRef.current;
			if (!nextOpen.includes(promoted.id)) {
				nextOpen = [...nextOpen, promoted.id];
				setOpenCharacterIDsSync(nextOpen);
			}
			saveOpenCharacterIDs(nextOpen);
			if (submodeRef.current !== 'play') {
				void saveLocalDataRef.current({ charactersOverride: nextChars, openCharacterIDsOverride: nextOpen });
			}
			showToast(`Popped out "${promoted.name || 'Unnamed'}" to Roster`);
			return true;
		},
		[saveOpenCharacterIDs, setCharactersSync, setOpenCharacterIDsSync, showToast],
	);

	const pullInCuriosity = useCallback(
		(curiosityId: string): boolean => {
			if (previewCharacterRef.current) return false;
			const activeFoundNow = getActiveFoundFromRefs();
			const activeCharNow = getActiveCharacterFromRefs();
			const bundleRoot = activeFoundNow?.hostRoot || activeCharNow;
			if (!bundleRoot) return false;

			const nextChars = structuredClone(charactersRef.current);
			const targetRoot = nextChars.find((c) => c.id === bundleRoot.id);
			if (!targetRoot) return false;
			const pulled = pullInToRoot(targetRoot, curiosityId, nextChars);
			if (!pulled) return false;
			characterCurioFunctions.ensureTraitSetIds(targetRoot);
			characterCurioFunctions.assignLids(targetRoot);
			setCharactersSync(nextChars);

			let nextOpen = openCharacterIDsRef.current.filter((x) => x !== curiosityId);
			if (!nextOpen.includes(targetRoot.id)) {
				nextOpen = [...nextOpen, targetRoot.id];
			}
			setOpenCharacterIDsSync(nextOpen);
			saveOpenCharacterIDs(nextOpen);
			if (submodeRef.current !== 'play') {
				void saveLocalDataRef.current({ charactersOverride: nextChars, openCharacterIDsOverride: nextOpen });
			}
			showToast(`Pulled "${pulled.name || 'Unnamed'}" into ${targetRoot.name || 'bundle'}`);
			return true;
		},
		[
			getActiveCharacterFromRefs,
			getActiveFoundFromRefs,
			saveOpenCharacterIDs,
			setCharactersSync,
			setOpenCharacterIDsSync,
			showToast,
		],
	);

	const curiosityGraphValue = useMemo<CuriosityGraphContext>(
		() => ({
			activeNode: character,
			activeHostRoot,
			resolveCuriosity,
			linkableCuriosities,
			exploreCuriosity,
			spawnCuriosity,
			popOutCuriosity,
			pullInCuriosity,
		}),
		[
			character,
			activeHostRoot,
			resolveCuriosity,
			linkableCuriosities,
			exploreCuriosity,
			spawnCuriosity,
			popOutCuriosity,
			pullInCuriosity,
		],
	);

	const openAlongside = useCallback(
		(id: string) => {
			let nextOpen = openCharacterIDsRef.current;
			if (!nextOpen.includes(id)) {
				nextOpen = [...nextOpen, id];
				setOpenCharacterIDsSync(nextOpen);
			}
			setCharacterIDSync(id);
			setIsAddCharacterModalOpen(false);
			saveOpenCharacterIDs(nextOpen);
			setMode('character', submodeRef.current || 'play', true);
			const char = charactersRef.current.find((c) => c.id === id);
			showToast(`Opened ${char?.name || 'character'} in session`);
		},
		[saveOpenCharacterIDs, setCharacterIDSync, setMode, setOpenCharacterIDsSync, showToast],
	);

	const resumeSession = useCallback(() => {
		if (!openCharacterIDsRef.current.length && charactersRef.current.length) {
			setOpenCharacterIDsSync([charactersRef.current[0].id]);
		} else if (!charactersRef.current.length && !openCharacterIDsRef.current.length && !previewCharacterRef.current) {
			openPreview();
			return;
		}
		if (!characterIDRef.current && openCharacterIDsRef.current.length) {
			setCharacterIDSync(openCharacterIDsRef.current[0]);
		}
		setMode('character', 'play', true);
	}, [openPreview, setCharacterIDSync, setMode, setOpenCharacterIDsSync]);

	const setModeForChar = useCallback(
		(charId: string, sub: string) => {
			focusCharacter(charId);
			setMode('character', sub, true);
		},
		[focusCharacter, setMode],
	);

	const removeTrait = useCallback(
		(traitSetID: number, traitID: number) => {
			clearSelected();
			const active = getActiveCharacterFromRefs();
			if (!active) return;
			const cloned = structuredClone(active);
			const entry = characterCurioFunctions.resolveTemplateFor(cloned, sheetTemplatesRef.current);
			characterCurioFunctions.removeTraitFromSheet(cloned, entry, traitSetID, traitID);
			void updateCharacter(cloned);
		},
		[clearSelected, getActiveCharacterFromRefs, updateCharacter],
	);

	const removeTraitSet = useCallback(
		(traitSetID: number) => {
			clearSelected();
			const active = getActiveCharacterFromRefs();
			if (!active) return;
			const cloned = structuredClone(active);
			const entry = characterCurioFunctions.resolveTemplateFor(cloned, sheetTemplatesRef.current);
			characterCurioFunctions.removeTraitSetFromSheet(cloned, entry, traitSetID);
			void updateCharacter(cloned);
		},
		[clearSelected, getActiveCharacterFromRefs, updateCharacter],
	);

	// ---- global events ----
	const handleGlobalKeydown = useCallback(
		(event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault();
				setIsPaletteOpen((prev) => !prev);
				return;
			}

			const el = event.target as HTMLElement | null;
			const target = el ? el.tagName : '';
			const isTypingTarget =
				target === 'INPUT' || target === 'TEXTAREA' || target === 'SELECT' || Boolean(el?.isContentEditable);

			if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTypingTarget && !isPaletteOpen) {
				event.preventDefault();
				setIsPaletteOpen(true);
				return;
			}

			if (event.key === 'Escape') {
				if (isPaletteOpen || isAddCharacterModalOpen) return;
				const openDialog = document.querySelector('dialog[open], [role="dialog"]:not(.command-palette)');
				if (openDialog) return;
				if (document.querySelector('.font-picker-control.is-open')) return;
				if (document.querySelector('.roller-outcome-pane')) return;

				if (modeRef.current === 'character' && (submodeRef.current === 'edit' || submodeRef.current === 'play')) {
					let dismissedInline = Boolean(characterRef.current?.dismissInlineBars?.());
					for (const splitHandle of splitCharacterRefs.current.values()) {
						if (splitHandle?.dismissInlineBars?.()) dismissedInline = true;
					}
					if (dismissedInline) {
						event.preventDefault();
						if (event.target instanceof HTMLElement && event.target.closest('.character-sheet')) {
							event.target.blur();
						}
						return;
					}
					if (submodeRef.current === 'play' && isMobilePlayViewport() && mobileDrawerStateRef.current !== 'staged') {
						event.preventDefault();
						setMobileDrawerState('staged');
						return;
					}
					if (editingRef.current && editingRef.current.length) {
						event.preventDefault();
						if (event.target instanceof HTMLElement) {
							event.target.blur();
						}
						clearSelected();
						if (!isMobilePlayViewport() && isStudioPanelOpenRef.current) {
							setPanelOpen(false);
						}
						return;
					}
					if (isStudioPanelOpenRef.current) {
						event.preventDefault();
						if (event.target instanceof HTMLElement && event.target.closest('.studio-panel')) {
							event.target.blur();
						}
						setPanelOpen(false);
						return;
					}
				}
			}

			if (modeRef.current !== 'character' || submodeRef.current !== 'edit') return;

			if (isTypingTarget) return;

			if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
				event.preventDefault();
				undo();
			} else if (
				((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') ||
				((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'z')
			) {
				event.preventDefault();
				redo();
			}
		},
		[clearSelected, isAddCharacterModalOpen, isPaletteOpen, redo, setMobileDrawerState, setPanelOpen, undo],
	);

	const handleGlobalPointerDown = useCallback((event: Event) => {
		mouseDownInsideEditorRef.current = Boolean(
			event?.target instanceof Element &&
			event.target.closest(
				'.header, .editor, .modal, .studio-panel, .sheet-bar-btn, .mobile-sheet-popover, .mobile-roller-pill-bar, .curiosity-web-bar',
			),
		);
	}, []);

	const handleMainClick = useCallback(
		(event: Event) => {
			const wikiEl = (event?.target as HTMLElement | null)?.closest?.('a.curio-wikilink') as HTMLElement | null;
			if (wikiEl) {
				event.preventDefault();
				const refTarget = wikiEl.getAttribute('data-curio-ref') || '';
				if (refTarget) {
					if (!exploreCuriosity(refTarget) && !previewCharacterRef.current && getActiveCharacterFromRefs()) {
						spawnCuriosity({ name: refTarget, navigate: true });
					}
				}
				return;
			}
			if (mouseDownInsideEditorRef.current) {
				return;
			}
			if (
				event?.target instanceof Element &&
				event.target.closest(
					'.header, .editor, .modal, .studio-panel, .sheet-bar-btn, .mobile-sheet-popover, .mobile-roller-pill-bar, .curiosity-web-bar',
				)
			) {
				return;
			}
			const selection = window.getSelection ? window.getSelection() : null;
			if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) {
				return;
			}
			clearSelected();
		},
		[clearSelected, exploreCuriosity, getActiveCharacterFromRefs, spawnCuriosity],
	);

	const handleEditorFocusIn = useCallback((event: Event) => {
		if (!window.matchMedia || !window.matchMedia('(max-width: 48rem)').matches) return;
		const t = event && (event.target as HTMLElement);
		if (!t || !t.closest) return;
		if (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA' && t.tagName !== 'SELECT') return;
		const panel = t.closest('.editor');
		if (!panel) return;
		setTimeout(() => {
			try {
				const el =
					document.activeElement && (document.activeElement as HTMLElement).scrollIntoView
						? (document.activeElement as HTMLElement)
						: t;
				el.scrollIntoView({ block: 'nearest' });
			} catch {
				// Ignore scroll errors
			}
		}, 350);
	}, []);

	// ---- lifecycle: boot & window listeners ----
	const handleGlobalKeydownRef = useRef(handleGlobalKeydown);
	handleGlobalKeydownRef.current = handleGlobalKeydown;
	const parseRouteHashRef = useRef(parseRouteHash);
	parseRouteHashRef.current = parseRouteHash;

	useEffect(() => {
		let cancelled = false;
		setViewY();

		void (async () => {
			await bootFromStorage();
			if (cancelled) return;
			parseRouteHashRef.current();
			setStoreReadySync(true);
		})();

		const onHashChange = () => parseRouteHashRef.current();
		const onKeydown = (e: KeyboardEvent) => handleGlobalKeydownRef.current(e);
		const onPointerDown = (e: Event) => handleGlobalPointerDown(e);
		const onPointerUp = () => {
			setTimeout(() => {
				mouseDownInsideEditorRef.current = false;
			}, 120);
		};
		const onFocusIn = (e: Event) => handleEditorFocusIn(e);
		const onVisibilityChange = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
				void flushDeferredSave();
			}
		};
		const onBeforeUnload = () => {
			void flushDeferredSave();
		};
		const onStorage = (e: StorageEvent) => {
			if (e.key === 'characterCurioColorScheme') {
				setColorSchemePref(readStoredColorScheme());
			}
		};

		const unsubscribePresets = characterCurioFunctions.onCustomSetPresetsChange((next) => {
			setCustomSetPresetsSync(cloneDeep(next));
			if (storeReadyRef.current) {
				void persistRef.current({ allowSessionOnlyInPreview: true });
			}
		});

		window.addEventListener('hashchange', onHashChange);
		window.addEventListener('keydown', onKeydown);
		window.addEventListener('pointerdown', onPointerDown, true);
		window.addEventListener('mousedown', onPointerDown, true);
		window.addEventListener('pointerup', onPointerUp);
		window.addEventListener('mouseup', onPointerUp);
		document.addEventListener('focusin', onFocusIn);
		document.addEventListener('visibilitychange', onVisibilityChange);
		window.addEventListener('beforeunload', onBeforeUnload);
		window.addEventListener('storage', onStorage);

		let darkMql: MediaQueryList | null = null;
		let darkHandler: ((e: MediaQueryListEvent) => void) | null = null;
		let mobileMql: MediaQueryList | null = null;
		let mobileHandler: ((e: MediaQueryListEvent) => void) | null = null;

		if (typeof window !== 'undefined' && window.matchMedia) {
			darkMql = window.matchMedia('(prefers-color-scheme: dark)');
			darkHandler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
			darkMql.addEventListener('change', darkHandler);

			mobileMql = window.matchMedia('(max-width: 48rem)');
			setIsMobileViewport(mobileMql.matches);
			mobileHandler = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
			mobileMql.addEventListener('change', mobileHandler);
		}

		return () => {
			cancelled = true;
			cancelDeferredSave();
			unsubscribePresets();
			window.removeEventListener('hashchange', onHashChange);
			window.removeEventListener('keydown', onKeydown);
			window.removeEventListener('pointerdown', onPointerDown, true);
			window.removeEventListener('mousedown', onPointerDown, true);
			window.removeEventListener('pointerup', onPointerUp);
			window.removeEventListener('mouseup', onPointerUp);
			document.removeEventListener('focusin', onFocusIn);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			window.removeEventListener('beforeunload', onBeforeUnload);
			window.removeEventListener('storage', onStorage);
			if (darkMql && darkHandler) darkMql.removeEventListener('change', darkHandler);
			if (mobileMql && mobileHandler) mobileMql.removeEventListener('change', mobileHandler);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// ---- imperative window.app handle (live getter-backed) ----
	const latestApi = {
		localData,
		characters,
		characterID,
		previewCharacter,
		isPreview,
		openCharacterIDs,
		sheetTemplates,
		customSetPresets,
		prefs,
		playViewMode,
		isAddCharacterModalOpen,
		isPaletteOpen,
		sessionCharacterSearch,
		mode,
		submode,
		editing,
		viewY,
		dicePool,
		oppositionPool,
		activeRollerSide,
		namedPools,
		activePoolId,
		isStudioPanelOpen,
		studioPanelTab,
		panelPosition,
		toastMessage,
		history,
		historyIndex,
		storeReady,
		storeError,
		character,
		openCharacters,
		availableToOpen,
		pendingTemplateUpdate,
		canUndo,
		canRedo,
		webTrailIds,
		showPlaySaveConfirm,
		mobileDrawerState,
		colorSchemePref,
		isDarkMode,
		openPreview,
		closePreview,
		usePreviewTemplate,
		selectActivePoolId,
		handleAddNamedPool,
		handleRemoveNamedPool,
		handleTogglePoolPP,
		safeImageUrl,
		setMode,
		parseRouteHash,
		updateRouteHash,
		addDieToRoller,
		removeDieFromRoller,
		clearDicePool,
		showToast,
		ensureLibraryTemplates,
		resolveTemplateEntry,
		charPrefs,
		applyPrefs,
		recordCharOrder,
		resolveStoredCharacter,
		setViewY,
		setPageTitle,
		saveOpenCharacterIDs,
		setPlayViewMode,
		focusCharacter,
		closeOpenCharacter,
		exploreCuriosity,
		spawnCuriosity,
		popOutCuriosity,
		pullInCuriosity,
		openAlongside,
		resumeSession,
		setModeForChar,
		createCharacter,
		createTemplate,
		createFromTemplate,
		createFromLibrary,
		toggleTemplate,
		deleteCharacter,
		deleteAllCharacters,
		duplicateCharacter,
		openGroupInSession,
		updateCharacterTags,
		loadCharacter,
		importSheetTemplate,
		applyTemplateUpdate,
		stayOnTemplateSnapshot,
		importCharacter,
		downloadJson,
		sheetTemplateForExport,
		exportCharacter,
		saveSheetTemplate,
		exportSheetTemplate,
		importSetPresets,
		exportAllCharacters,
		updateCharacter,
		initHistory,
		commitHistorySnapshot,
		validateEditing,
		undo,
		redo,
		handleGlobalKeydown,
		touchCharacter,
		selectElement,
		handleGlobalPointerDown,
		handleMainClick,
		clearSelected,
		handleEditorFocusIn,
		bootFromStorage,
		persist,
		saveLocalData,
		handleToggleStudio,
		confirmPlaySave,
		discardPlaySession,
		cancelPlaySave,
		hasUncommittedSessionChanges,
		triggerRollFromPill,
		triggerClearFromPill,
		toggleMobileRollerDrawer,
		setMobileDrawerState,
		toggleDarkMode,
	};
	const latestApiRef = useRef(latestApi);
	latestApiRef.current = latestApi;

	const appHandle = useMemo<AppImperativeHandle>(
		() => ({
			get localData() {
				return latestApiRef.current.localData;
			},
			get characters() {
				return charactersRef.current;
			},
			get characterID() {
				return characterIDRef.current;
			},
			get previewCharacter() {
				return previewCharacterRef.current;
			},
			get isPreview() {
				return Boolean(previewCharacterRef.current);
			},
			get openCharacterIDs() {
				return openCharacterIDsRef.current;
			},
			get sheetTemplates() {
				return sheetTemplatesRef.current;
			},
			get customSetPresets() {
				return customSetPresetsRef.current;
			},
			get prefs() {
				return prefsRef.current;
			},
			get playViewMode() {
				return playViewModeRef.current;
			},
			get isAddCharacterModalOpen() {
				return latestApiRef.current.isAddCharacterModalOpen;
			},
			get isPaletteOpen() {
				return latestApiRef.current.isPaletteOpen;
			},
			get sessionCharacterSearch() {
				return latestApiRef.current.sessionCharacterSearch;
			},
			get mode() {
				return modeRef.current;
			},
			get submode() {
				return submodeRef.current;
			},
			get editing() {
				return editingRef.current;
			},
			get viewY() {
				return latestApiRef.current.viewY;
			},
			get dicePool() {
				return latestApiRef.current.dicePool;
			},
			get oppositionPool() {
				return latestApiRef.current.oppositionPool;
			},
			get activeRollerSide() {
				return latestApiRef.current.activeRollerSide;
			},
			get namedPools() {
				return latestApiRef.current.namedPools;
			},
			get activePoolId() {
				return latestApiRef.current.activePoolId;
			},
			get isStudioPanelOpen() {
				return isStudioPanelOpenRef.current;
			},
			get studioPanelTab() {
				return studioPanelTabRef.current;
			},
			get panelPosition() {
				return panelPositionRef.current;
			},
			get toastMessage() {
				return latestApiRef.current.toastMessage;
			},
			get history() {
				return latestApiRef.current.history;
			},
			get historyIndex() {
				return latestApiRef.current.historyIndex;
			},
			get storeReady() {
				return storeReadyRef.current;
			},
			get storeError() {
				return latestApiRef.current.storeError;
			},
			get character() {
				return getActiveCharacterFromRefs();
			},
			get openCharacters() {
				return getOpenCharactersFromRefs();
			},
			get availableToOpen() {
				return latestApiRef.current.availableToOpen;
			},
			get pendingTemplateUpdate() {
				return latestApiRef.current.pendingTemplateUpdate;
			},
			get canUndo() {
				return latestApiRef.current.canUndo;
			},
			get canRedo() {
				return latestApiRef.current.canRedo;
			},
			get webTrailIds() {
				return webTrailIdsRef.current;
			},
			get studioPanelRef() {
				return studioPanelRef.current;
			},
			get showPlaySaveConfirm() {
				return latestApiRef.current.showPlaySaveConfirm;
			},
			get baselineCharacters() {
				return baselineCharactersRef.current;
			},
			get mobileDrawerState() {
				return mobileDrawerStateRef.current;
			},
			get colorSchemePref() {
				return latestApiRef.current.colorSchemePref;
			},
			get isDarkMode() {
				return latestApiRef.current.isDarkMode;
			},
			openPreview: (s) => latestApiRef.current.openPreview(s),
			closePreview: () => latestApiRef.current.closePreview(),
			usePreviewTemplate: () => latestApiRef.current.usePreviewTemplate(),
			selectActivePoolId: (id) => latestApiRef.current.selectActivePoolId(id),
			handleAddNamedPool: (p) => latestApiRef.current.handleAddNamedPool(p),
			handleRemoveNamedPool: (id) => latestApiRef.current.handleRemoveNamedPool(id),
			handleTogglePoolPP: (id) => latestApiRef.current.handleTogglePoolPP(id),
			safeImageUrl: (u) => latestApiRef.current.safeImageUrl(u),
			setMode: (m, s, u) => latestApiRef.current.setMode(m, s, u),
			parseRouteHash: () => latestApiRef.current.parseRouteHash(),
			updateRouteHash: () => latestApiRef.current.updateRouteHash(),
			addDieToRoller: (d) => latestApiRef.current.addDieToRoller(d),
			removeDieFromRoller: (i) => latestApiRef.current.removeDieFromRoller(i),
			clearDicePool: () => latestApiRef.current.clearDicePool(),
			showToast: (m, o) => latestApiRef.current.showToast(m, o),
			ensureLibraryTemplates: () => latestApiRef.current.ensureLibraryTemplates(),
			resolveTemplateEntry: (id, v, o) => latestApiRef.current.resolveTemplateEntry(id, v, o),
			charPrefs: (id) => latestApiRef.current.charPrefs(id),
			applyPrefs: (c, p) => latestApiRef.current.applyPrefs(c, p),
			recordCharOrder: (c) => latestApiRef.current.recordCharOrder(c),
			resolveStoredCharacter: (r, ctx) => latestApiRef.current.resolveStoredCharacter(r, ctx),
			setViewY: () => latestApiRef.current.setViewY(),
			setPageTitle: (c, m) => latestApiRef.current.setPageTitle(c, m),
			saveOpenCharacterIDs: (o) => latestApiRef.current.saveOpenCharacterIDs(o),
			setPlayViewMode: (m) => latestApiRef.current.setPlayViewMode(m),
			focusCharacter: (id) => latestApiRef.current.focusCharacter(id),
			closeOpenCharacter: (id) => latestApiRef.current.closeOpenCharacter(id),
			exploreCuriosity: (t) => latestApiRef.current.exploreCuriosity(t),
			spawnCuriosity: (o) => latestApiRef.current.spawnCuriosity(o),
			popOutCuriosity: (id) => latestApiRef.current.popOutCuriosity(id),
			pullInCuriosity: (id) => latestApiRef.current.pullInCuriosity(id),
			openAlongside: (id) => latestApiRef.current.openAlongside(id),
			resumeSession: () => latestApiRef.current.resumeSession(),
			setModeForChar: (cid, sub) => latestApiRef.current.setModeForChar(cid, sub),
			createCharacter: (it, tid) => latestApiRef.current.createCharacter(it, tid),
			createTemplate: () => latestApiRef.current.createTemplate(),
			createFromTemplate: (tid) => latestApiRef.current.createFromTemplate(tid),
			createFromLibrary: (li, at, op) => latestApiRef.current.createFromLibrary(li, at, op),
			toggleTemplate: (cid) => latestApiRef.current.toggleTemplate(cid),
			deleteCharacter: (id) => latestApiRef.current.deleteCharacter(id),
			deleteAllCharacters: () => latestApiRef.current.deleteAllCharacters(),
			duplicateCharacter: (id, opts) => latestApiRef.current.duplicateCharacter(id, opts),
			openGroupInSession: (ids, lbl) => latestApiRef.current.openGroupInSession(ids, lbl),
			updateCharacterTags: (id, tags) => latestApiRef.current.updateCharacterTags(id, tags),
			loadCharacter: (id, s) => latestApiRef.current.loadCharacter(id, s),
			importSheetTemplate: (e) => latestApiRef.current.importSheetTemplate(e),
			applyTemplateUpdate: () => latestApiRef.current.applyTemplateUpdate(),
			stayOnTemplateSnapshot: () => latestApiRef.current.stayOnTemplateSnapshot(),
			importCharacter: (c) => latestApiRef.current.importCharacter(c),
			downloadJson: (f, p) => latestApiRef.current.downloadJson(f, p),
			sheetTemplateForExport: (c) => latestApiRef.current.sheetTemplateForExport(c),
			exportCharacter: (id) => latestApiRef.current.exportCharacter(id),
			saveSheetTemplate: () => latestApiRef.current.saveSheetTemplate(),
			exportSheetTemplate: () => latestApiRef.current.exportSheetTemplate(),
			importSetPresets: (e) => latestApiRef.current.importSetPresets(e),
			exportAllCharacters: () => latestApiRef.current.exportAllCharacters(),
			updateCharacter: (c) => latestApiRef.current.updateCharacter(c),
			initHistory: (c) => latestApiRef.current.initHistory(c),
			commitHistorySnapshot: (c) => latestApiRef.current.commitHistorySnapshot(c),
			validateEditing: (c) => latestApiRef.current.validateEditing(c),
			undo: () => latestApiRef.current.undo(),
			redo: () => latestApiRef.current.redo(),
			handleGlobalKeydown: (e) => latestApiRef.current.handleGlobalKeydown(e),
			touchCharacter: (id) => latestApiRef.current.touchCharacter(id),
			selectElement: (s) => latestApiRef.current.selectElement(s),
			handleGlobalPointerDown: (e) => latestApiRef.current.handleGlobalPointerDown(e),
			handleMainClick: (e) => latestApiRef.current.handleMainClick(e),
			clearSelected: () => latestApiRef.current.clearSelected(),
			handleEditorFocusIn: (e) => latestApiRef.current.handleEditorFocusIn(e),
			bootFromStorage: () => latestApiRef.current.bootFromStorage(),
			persist: (o) => latestApiRef.current.persist(o),
			saveLocalData: (o) => latestApiRef.current.saveLocalData(o),
			isNarrowViewport,
			handleToggleStudio: (t) => latestApiRef.current.handleToggleStudio(t),
			confirmPlaySave: () => latestApiRef.current.confirmPlaySave(),
			discardPlaySession: () => latestApiRef.current.discardPlaySession(),
			cancelPlaySave: () => latestApiRef.current.cancelPlaySave(),
			hasUncommittedSessionChanges: () => latestApiRef.current.hasUncommittedSessionChanges(),
			triggerRollFromPill: () => latestApiRef.current.triggerRollFromPill(),
			triggerClearFromPill: () => latestApiRef.current.triggerClearFromPill(),
			toggleMobileRollerDrawer: () => latestApiRef.current.toggleMobileRollerDrawer(),
			setMobileDrawerState: (n) => latestApiRef.current.setMobileDrawerState(n),
			toggleDarkMode: () => latestApiRef.current.toggleDarkMode(),
		}),
		[getActiveCharacterFromRefs, getOpenCharactersFromRefs],
	);

	if (typeof window !== 'undefined') {
		window.app = appHandle;
	}

	// ---- StudioPanel slot renderers ----
	const renderStudioProperties = useCallback(
		(ctx: StudioPropertiesContext) => {
			if (!character) return null;
			if ((ctx.editingType === 'trait' || ctx.editingType === 'subtrait') && ctx.activeTraitNode) {
				return (
					<Suspense fallback={null}>
						<TraitEditor
							key={`${ctx.editingType}-${ctx.traitSetID}-${ctx.traitPath.join('-')}`}
							character={character}
							traitSetID={ctx.traitSetID}
							traitID={ctx.traitID}
							subtraitID={ctx.subtraitID}
							traitPath={ctx.traitPath}
							isSetSubtrait={ctx.editingType === 'subtrait'}
							submode={submode}
							open
							viewY={viewY}
							sheetTemplates={sheetTemplates}
							onSelectElement={selectElement}
							onUpdateCharacter={updateCharacter}
							onRemoveTrait={removeTrait}
						/>
					</Suspense>
				);
			}
			if (ctx.editingType === 'traitSet' && ctx.traitSet) {
				return (
					<Suspense fallback={null}>
						<TraitSetEditor
							key={`set-${character?.id ?? 'none'}-${ctx.traitSetID}`}
							character={character}
							traitSetID={ctx.traitSetID}
							open
							viewY={viewY}
							sheetTemplates={sheetTemplates}
							onSelectElement={selectElement}
							onUpdateCharacter={updateCharacter}
							onRemoveTraitSet={removeTraitSet}
						/>
					</Suspense>
				);
			}
			return (
				<Suspense fallback={null}>
					<NameEditor
						character={character}
						open
						tab={ctx.sheetTab}
						viewY={viewY}
						onSelectElement={selectElement}
						onUpdateCharacter={updateCharacter}
						onSaveSheetTemplate={saveSheetTemplate}
						onExportSheetTemplate={exportSheetTemplate}
					/>
				</Suspense>
			);
		},
		[
			character,
			exportSheetTemplate,
			removeTrait,
			removeTraitSet,
			saveSheetTemplate,
			selectElement,
			sheetTemplates,
			submode,
			updateCharacter,
			viewY,
		],
	);

	const jsonContent = useMemo(
		() =>
			hasOpenedJson || studioPanelTab === 'json' ? (
				<Suspense fallback={null}>
					<JsonEditor character={character} open={studioPanelTab === 'json'} onApplyJson={importCharacter} />
				</Suspense>
			) : null,
		[character, hasOpenedJson, importCharacter, studioPanelTab],
	);

	const toastSrMessage =
		toastMessage && toastTone !== 'error'
			? toastActionLabel
				? `${toastMessage} — Actions available`
				: toastMessage
			: '';
	const toastAlertMessage =
		toastMessage && toastTone === 'error'
			? toastActionLabel
				? `${toastMessage} — Actions available`
				: toastMessage
			: '';

	return (
		<ToastProvider value={toast}>
			<CuriosityGraphProvider value={curiosityGraphValue}>
				<AppHeader
					mode={mode}
					submode={submode}
					hasCharacter={Boolean(character)}
					canPlay={canPlay}
					canUndo={canUndo}
					canRedo={canRedo}
					isDarkMode={isDarkMode}
					openCharacters={openCharacters}
					characterID={characterID}
					activeCharacterName={character?.name || 'Unnamed'}
					sessionDirty={submode === 'play' && hasUncommittedSessionChanges()}
					drawerState={mobileDrawerState}
					isStudioOpen={isStudioPanelOpen}
					onNavigate={setMode}
					onUndo={undo}
					onRedo={redo}
					onToggleTheme={toggleDarkMode}
					onToggleStudio={() => handleToggleStudio(submode === 'play' ? 'roller' : 'properties')}
					onOpenPalette={() => setIsPaletteOpen(true)}
					onFocusCharacter={focusCharacter}
					onCloseCharacter={closeOpenCharacter}
					onAddCharacter={() => setIsAddCharacterModalOpen(true)}
					onSaveSession={() => {
						void saveLocalData();
					}}
					onOpenSheetProperties={openSheetPropertiesFromHeader}
					onExportCharacter={() => {
						if (character) void exportCharacter(character.id);
					}}
				/>

				{/* PLAY SHELL: STUDIO PANEL (INSPECTOR + ROLLER) + SHEET VIEWPORT */}
				<div
					className={cn(
						'play-shell',
						!(storeReady || isPreview || Boolean(character)) && 'hidden',
						isDarkMode && 'theme-dark',
						isStudioPanelOpen && mode === 'character' && submode !== 'print' && 'panel-open',
						panelPosition === 'right' ? 'panel-right' : 'panel-left',
					)}
					data-mode={mode}
					data-submode={submode || ''}
					data-drawer-state={mobileDrawerState}
				>
					{/* STUDIO PANEL: PROPERTIES INSPECTOR & DICE ROLLER */}
					{mode === 'character' && submode !== 'print' && (
						<Suspense fallback={null}>
							<StudioPanel
								ref={studioPanelRef}
								character={character}
								curiosities={rollerCuriosities}
								editing={editing}
								submode={submode}
								mode={mode}
								isOpen={isStudioPanelOpen}
								drawerState={mobileDrawerState}
								position={panelPosition}
								panelTab={studioPanelTab}
								dicePool={dicePool}
								oppositionPool={oppositionPool}
								activePoolSide={activeRollerSide}
								namedPools={namedPools}
								activePoolId={activePoolId}
								poolVersion={poolVersion}
								combineSeparate={portableCombineSeparate}
								viewY={viewY}
								renderProperties={renderStudioProperties}
								jsonContent={jsonContent}
								onPanelTabChange={setStudioPanelTabSync}
								onCombineSeparateChange={(checked) => updateGlobalPrefs({ combineSeparate: checked })}
								onActivePoolSideChange={handleActivePoolSideChange}
								onActivePoolIdChange={selectActivePoolId}
								onAddNamedPool={handleAddNamedPool}
								onRemoveNamedPool={handleRemoveNamedPool}
								onTogglePoolPP={handleTogglePoolPP}
								onOpenChange={setPanelOpen}
								onDrawerStateChange={setMobileDrawerState}
								onTogglePosition={togglePanelPosition}
								onSelectElement={selectElement}
								onUpdateCharacter={updateCharacter}
								onAddDie={addDieToRoller}
								onRemoveDie={removeDieFromRoller}
								onClearPool={clearDicePool}
								onClearOppositionPool={clearOppositionPool}
								onSettlePP={handleSettlePP}
								onPoolMutate={bumpPoolVersion}
								onRequestOpenRoller={() => {
									setStudioPanelTabSync('roller');
									setPanelOpen(true);
									if (isNarrowViewport()) {
										setMobileDrawerState('full');
									}
								}}
								onOutcomeChange={setRollerOutcome}
							/>
						</Suspense>
					)}

					<div className="sheet-column">
						{mode === 'character' && submode !== 'print' && (
							<SessionNav
								openCharacters={openCharacters}
								characterID={characterID}
								submode={submode}
								playViewMode={playViewMode}
								isStudioPanelOpen={isStudioPanelOpen}
								studioPanelTab={studioPanelTab}
								rollerCount={totalStagedDiceCount}
								isDesktopPillars={isDesktopPillars}
								onFocus={focusCharacter}
								onClose={closeOpenCharacter}
								onAdd={() => setIsAddCharacterModalOpen(true)}
								onSetPlayView={setPlayViewMode}
								onToggleStudio={handleToggleStudio}
								onSaveSession={() => {
									void saveLocalData();
								}}
								onTogglePillars={toggleDesktopPillars}
								onAddPlayCard={openActivePlayPresetPicker}
								onExportPack={() => {
									void handleExportOpenPack();
								}}
								onSharePack={() => {
									void handleShareOpenPack();
								}}
							/>
						)}

						<main
							className="main"
							ref={mainRef}
							tabIndex={submode === 'print' ? 0 : undefined}
							aria-label={submode === 'print' ? 'Printable sheet' : undefined}
							onScroll={setViewY}
							onClick={(e: ReactMouseEvent<HTMLElement>) => {
								e.stopPropagation();
								handleMainClick(e.nativeEvent);
							}}
						>
							{/* CURIOSITY GRAPH WEB BAR */}
							{showCuriosityWebBar && (
								<CuriosityWebBar
									activeNode={character}
									hostRoot={activeHostRoot}
									trail={webTrailCrumbs}
									incomingBacklinks={incomingBacklinks}
									outgoingLinks={outgoingLinks}
									pullableCuriosities={pullableCuriosities}
									submode={submode}
									onNavigate={exploreCuriosity}
									onPopOut={popOutCuriosity}
									onPullIn={pullInCuriosity}
									onSpawnPeer={spawnCuriosity}
								/>
							)}

							{/* THEME DEEP-LINK BANNER */}
							{pendingThemePatch && (
								<div className="template-update-banner theme-patch-banner shadow-sm ring-1 ring-border/50">
									<span className="template-banner-label">
										<span className="template-banner-badge">
											<i className="fas fa-palette" aria-hidden="true" /> Theme
										</span>
										<span className="template-banner-title">{pendingThemePatch.label || 'Shared Palette'}</span>
										<span className="theme-patch-swatches" aria-hidden="true">
											{pendingThemePatch.primaryColor && (
												<span
													className="theme-patch-swatch"
													style={{ backgroundColor: pendingThemePatch.primaryColor }}
												/>
											)}
											{pendingThemePatch.secondaryColor && (
												<span
													className="theme-patch-swatch"
													style={{ backgroundColor: pendingThemePatch.secondaryColor }}
												/>
											)}
											{pendingThemePatch.accentColor && (
												<span
													className="theme-patch-swatch"
													style={{ backgroundColor: pendingThemePatch.accentColor }}
												/>
											)}
										</span>
									</span>
									<div className="template-banner-actions">
										<Button
											variant="interactive"
											size="sm"
											className="btn-update-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
											onClick={(e) => {
												e.stopPropagation();
												applyPendingThemePatch().catch(() => {});
											}}
										>
											Apply theme
										</Button>
										<Button
											variant="outline"
											size="sm"
											className="btn-update-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
											onClick={(e) => {
												e.stopPropagation();
												dismissPendingThemePatch();
											}}
										>
											Dismiss
										</Button>
									</div>
								</div>
							)}

							{/* SHARED PACK IMPORT BANNER */}
							{pendingSharedBundle &&
								(() => {
									const existingIds = new Set(characters.map((c) => String(c.id || '').trim()).filter(Boolean));
									const matchingCount = pendingSharedBundle.characters.filter((inc) =>
										existingIds.has(String(inc?.id || '').trim()),
									).length;
									return (
										<div className="template-update-banner template-preview-banner shadow-sm ring-1 ring-border/50">
											<span className="template-banner-label">
												<span className="template-banner-badge">Pack</span>
												<span className="template-banner-title">
													{pendingSharedBundle.title} ({pendingSharedBundle.characters.length} curiosities)
												</span>
											</span>
											<div className="template-banner-actions">
												{matchingCount > 0 ? (
													<>
														<Button
															variant="interactive"
															size="sm"
															className="btn-update-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
															onClick={(e) => {
																e.stopPropagation();
																void importPendingSharedBundle('update');
															}}
														>
															Update Matching ({matchingCount})
														</Button>
														<Button
															variant="outline"
															size="sm"
															className="btn-update-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
															onClick={(e) => {
																e.stopPropagation();
																void importPendingSharedBundle('copy');
															}}
														>
															Import as Copies
														</Button>
													</>
												) : (
													<Button
														variant="interactive"
														size="sm"
														className="btn-update-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
														onClick={(e) => {
															e.stopPropagation();
															void importPendingSharedBundle('update');
														}}
													>
														Import &amp; Open Pack
													</Button>
												)}
												<Button
													variant="outline"
													size="sm"
													className="btn-update-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
													onClick={(e) => {
														e.stopPropagation();
														dismissPendingSharedBundle();
													}}
												>
													Dismiss
												</Button>
											</div>
										</div>
									);
								})()}

							{/* SHARED CURIOSITY SMART IMPORT BANNER */}
							{pendingSharedCharacter &&
								!pendingSharedBundle &&
								(() => {
									const incomingId = String(pendingSharedCharacter.character.id || '').trim();
									const match = characters.find((c) => String(c.id || '').trim() === incomingId) ?? null;
									return (
										<div className="template-update-banner template-preview-banner shadow-sm ring-1 ring-border/50">
											<span className="template-banner-label">
												<span className="template-banner-badge">Shared</span>
												<span className="template-banner-title">
													{match
														? `${pendingSharedCharacter.title} · matches "${match.name || 'Unnamed'}"`
														: pendingSharedCharacter.title}
												</span>
											</span>
											<div className="template-banner-actions">
												{match ? (
													<>
														<Button
															variant="interactive"
															size="sm"
															className="btn-update-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
															onClick={(e) => {
																e.stopPropagation();
																void importPendingSharedCharacter('update');
															}}
														>
															Update Existing
														</Button>
														<Button
															variant="outline"
															size="sm"
															className="btn-update-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
															onClick={(e) => {
																e.stopPropagation();
																void importPendingSharedCharacter('copy');
															}}
														>
															Import as Copy
														</Button>
													</>
												) : (
													<Button
														variant="interactive"
														size="sm"
														className="btn-update-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
														onClick={(e) => {
															e.stopPropagation();
															void importPendingSharedCharacter('update');
														}}
													>
														Import Curiosity
													</Button>
												)}
												<Button
													variant="outline"
													size="sm"
													className="btn-update-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
													onClick={(e) => {
														e.stopPropagation();
														dismissPendingSharedCharacter();
													}}
												>
													Dismiss
												</Button>
											</div>
										</div>
									);
								})()}

							{/* TEMPLATE PREVIEW BANNER */}
							{isPreview && !pendingSharedBundle && !pendingSharedCharacter && (
								<div className="template-update-banner template-preview-banner shadow-sm ring-1 ring-border/50">
									<span className="template-banner-label">
										<span className="template-banner-badge">Preview</span>
										<span className="template-banner-title">
											{previewCharacter?.name ||
												(previewTemplateEntry ? getTemplateTitle(previewTemplateEntry) : '') ||
												'Template'}
										</span>
									</span>
									<div className="template-banner-actions">
										<Button
											variant="interactive"
											size="sm"
											className="btn-update-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
											onClick={(e) => {
												e.stopPropagation();
												usePreviewTemplate();
											}}
										>
											Use this template
										</Button>
										<Button
											variant="outline"
											size="sm"
											className="btn-update-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
											onClick={(e) => {
												e.stopPropagation();
												startBlankFromPreview();
											}}
										>
											New blank
										</Button>
										<Button
											variant="outline"
											size="sm"
											className="btn-update-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
											onClick={(e) => {
												e.stopPropagation();
												closePreview();
											}}
										>
											Close preview
										</Button>
									</div>
								</div>
							)}

							{/* TEMPLATE VERSION SWITCH PROMPT */}
							{pendingTemplateUpdate && submode === 'edit' && (
								<div className="template-update-banner shadow-sm ring-1 ring-border/50">
									<span>
										<i className="fas fa-layer-group" aria-hidden="true" /> A newer layout (v
										{pendingTemplateUpdate.current}) is available for this sheet — you are on your saved v
										{pendingTemplateUpdate.pinned}. Your content and arrangement carry over.
									</span>
									<Button
										variant="interactive"
										size="sm"
										className="btn-update-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
										onClick={(e) => {
											e.stopPropagation();
											void applyTemplateUpdate();
										}}
									>
										Update layout
									</Button>
									<Button
										variant="outline"
										size="sm"
										className="btn-update-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
										onClick={(e) => {
											e.stopPropagation();
											stayOnTemplateSnapshot();
										}}
									>
										Stay on v{pendingTemplateUpdate.pinned}
									</Button>
								</div>
							)}

							{/* ROSTER / CHARACTER SHEET / ABOUT */}
							{mode === 'roster' && storeReady ? (
								<Suspense fallback={null}>
									<Roster
										characters={characters}
										openCharacterIDs={openCharacterIDs}
										sheetTemplates={sheetTemplates}
										customPresets={customSetPresets}
										traitSetMiniComponent={LazyTraitSetMiniSlot}
										onCreateCharacter={createCharacter}
										onCreateFromTemplate={createFromTemplate}
										onToggleTemplate={toggleTemplate}
										onLoadCharacter={loadCharacter}
										onPlayCharacter={(id) => loadCharacter(id, 'play')}
										onDuplicateCharacter={duplicateCharacter}
										onOpenGroup={openGroupInSession}
										onUpdateCharacterTags={updateCharacterTags}
										onExportCharacter={(id) => {
											void exportCharacter(id);
										}}
										onExportAllCharacters={() => {
											void handleExportAllWithBackup();
										}}
										onDeleteCharacter={deleteCharacter}
										onDeleteAllCharacters={deleteAllCharacters}
										onImportCharacter={(rec: ImportedCharacterRecord) => importCharacter(rec)}
										onImportSheetTemplate={importSheetTemplate}
										onImportSetPresets={importSetPresets}
										onDeleteSheetTemplate={deleteSheetTemplate}
										onCreateFromLibrary={createFromLibrary}
										onPreviewTemplate={openPreview}
										onImportFromUrl={handleImportFromUrl}
										onOpenStorageHub={(tab) => openStorageHub(tab ?? 'vault')}
										groupMode={portableRosterGroupBy}
										onGroupModeChange={(gm) => updateGlobalPrefs({ rosterGroupBy: gm })}
										communityFeeds={portableCommunityFeeds}
										onUpdateCommunityFeeds={(feeds) => updateGlobalPrefs({ communityFeeds: feeds })}
										onImportPortableSettings={(s) => {
											void importPortableSettings(s);
										}}
										vaultStatusLabel={byosSummary.rosterText}
										vaultNeedsAttention={byosSummary.backupOverdue}
									/>
								</Suspense>
							) : mode === 'character' &&
							  submode === 'play' &&
							  playViewMode === 'compact' &&
							  openCharacters.length > 1 ? (
								<Suspense fallback={null}>
									<CompactTableView
										openCharacters={openCharacters}
										activeCharacterId={characterID}
										onFocusCharacter={focusCharacter}
										onOpenFullSheet={(id, targetSub) => {
											focusCharacter(id);
											if (targetSub && targetSub !== 'play') {
												setModeForChar(id, targetSub);
											} else {
												setPlayViewMode('tabs');
											}
										}}
										onCloseCharacter={closeOpenCharacter}
										onUpdateCharacter={updateCharacter}
										onAddDieToRoller={addDieToRoller}
									/>
								</Suspense>
							) : mode === 'character' &&
							  submode === 'play' &&
							  !isMobileViewport &&
							  playViewMode === 'split' &&
							  openCharacters.length > 1 ? (
								<div className="multi-character-workspace" key="multi-character-split">
									{openCharacters.map((char) => {
										const thumbUrl = getCuriosityThumbnailUrl(char);
										const safeThumb = thumbUrl ? safeImageUrl(thumbUrl) : '';
										const game = getCuriosityGame(char);
										return (
											<div
												key={char.id}
												className={cn('multi-character-column', char.id === characterID && 'is-active-column')}
											>
												<div className="multi-character-banner">
													<div className="banner-title-group" onClick={() => focusCharacter(char.id)}>
														{safeThumb ? (
															<span className="banner-avatar" style={{ backgroundImage: `url('${safeThumb}')` }} />
														) : (
															<span className="banner-icon">
																<i className="fas fa-lightbulb" aria-hidden="true" />
															</span>
														)}
														<span className="banner-name">{char.name || 'Unnamed'}</span>
														{game && <span className="banner-game">{game}</span>}
													</div>
													<div className="banner-actions">
														<button
															type="button"
															className="btn-banner-action"
															title="Edit this character"
															onClick={(e) => {
																e.stopPropagation();
																setModeForChar(char.id, 'edit');
															}}
														>
															<i className="fas fa-pencil" aria-hidden="true" />
														</button>
														<button
															type="button"
															className="btn-banner-action"
															title="Print this character"
															onClick={(e) => {
																e.stopPropagation();
																setModeForChar(char.id, 'print');
															}}
														>
															<i className="fas fa-print" aria-hidden="true" />
														</button>
														<button
															type="button"
															className="btn-banner-action"
															title="Close from session"
															onClick={(e) => {
																e.stopPropagation();
																closeOpenCharacter(char.id);
															}}
														>
															<i className="fas fa-times" aria-hidden="true" />
														</button>
													</div>
												</div>

												<CharacterSheet
													ref={(el) => setSplitCharacterRef(char.id, el)}
													submode="play"
													character={char}
													editing={editing}
													viewY={viewY}
													dicePool={dicePool}
													isDesktopPillars={isDesktopPillars}
													sheetTemplates={sheetTemplates}
													traitSetMiniComponent={LazyTraitSetMiniSlot}
													onSelectElement={selectElement}
													onUpdateCharacter={updateCharacter}
													onExportCharacter={(id) => {
														void exportCharacter(id);
													}}
													onSaveSheetTemplate={saveSheetTemplate}
													onExportSheetTemplate={exportSheetTemplate}
													onAddDieToRoller={addDieToRoller}
													onCloseDrawer={closeStudioDrawer}
												/>
											</div>
										);
									})}
								</div>
							) : mode === 'character' && character ? (
								<CharacterSheet
									ref={characterRef}
									submode={submode}
									character={character}
									editing={editing}
									viewY={viewY}
									dicePool={dicePool}
									isDesktopPillars={isDesktopPillars}
									sheetTemplates={sheetTemplates}
									traitSetMiniComponent={LazyTraitSetMiniSlot}
									onSelectElement={selectElement}
									onUpdateCharacter={updateCharacter}
									onExportCharacter={(id) => {
										void exportCharacter(id);
									}}
									onShareCharacter={(asBlank) => {
										void handleShareActiveCharacter(asBlank);
									}}
									onSaveSheetTemplate={saveSheetTemplate}
									onExportSheetTemplate={exportSheetTemplate}
									onAddDieToRoller={addDieToRoller}
									onCloseDrawer={closeStudioDrawer}
								/>
							) : mode === 'about' ? (
								<Suspense fallback={null}>
									<AboutGuidePage
										year={year}
										focusGuide={aboutFocusGuide}
										onOpenStorageHub={() => openStorageHub('vault')}
										onBackToRoster={() => {
											aboutFocusGuideRef.current = false;
											setAboutFocusGuide(false);
											setMode('roster', null, true);
										}}
									/>
								</Suspense>
							) : null}
						</main>

						{/* DOCKED MOBILE ROLLER PILL BAR (rendered outside StudioPanel's transformed container) */}
						{mode === 'character' && submode === 'play' && (
							<div
								className={cn(
									'mobile-roller-pill-bar',
									totalStagedDiceCount > 0 && 'has-dice',
									isStudioPanelOpen && studioPanelTab === 'roller' && 'is-open',
								)}
								onTouchStart={onPillTouchStart}
								onTouchEnd={onPillTouchEnd}
							>
								{isMobileViewport && showPlayPlotPoints && (
									<div
										className="character-pp-badge footer-pp-badge"
										onClick={(e) => e.stopPropagation()}
										onTouchStart={(e) => e.stopPropagation()}
										onTouchEnd={(e) => e.stopPropagation()}
									>
										<span className="pp-badge-label">{activePlayPlotPointsLabel}</span>
										<button
											type="button"
											className="btn-pp-step"
											disabled={activePlayPlotPoints <= 0}
											title="Spend Plot Point"
											aria-label="Spend Plot Point"
											onClick={(e) => {
												e.stopPropagation();
												handleSettlePP(-1);
											}}
										>
											-
										</button>
										<span className="pp-count">{activePlayPlotPoints}</span>
										<button
											type="button"
											className="btn-pp-step"
											title="Gain Plot Point"
											aria-label="Gain Plot Point"
											onClick={(e) => {
												e.stopPropagation();
												handleSettlePP(1);
											}}
										>
											+
										</button>
									</div>
								)}
								<div className="mobile-roller-pill-staged-group">
									<div
										className="mobile-roller-pill-left"
										onClick={() => {
											if (rollerOutcome.isRolled) {
												setStudioPanelTabSync('roller');
												setPanelOpen(true);
												if (isNarrowViewport()) {
													setMobileDrawerState('full');
												}
												requestAnimationFrame(() => {
													studioPanelRef.current?.openOutcomeDialog();
												});
											} else {
												toggleMobileRollerDrawer();
											}
										}}
									>
										{rollerOutcome.isRolled && rollerOutcome.isContestRoll && rollerOutcome.contestSummary ? (
											<>
												<span className="pill-result-total">
													{rollerOutcome.contestSummary.playerLabel || 'Player'}{' '}
													<strong>{rollerOutcome.contestSummary.playerTotal}</strong>
												</span>
												<span className="pill-bullet">vs</span>
												<span className="pill-result-effect">
													{rollerOutcome.contestSummary.oppLabel || 'Opp'}{' '}
													<strong>{rollerOutcome.contestSummary.oppTotal}</strong>
												</span>
											</>
										) : rollerOutcome.isRolled && rollerOutcome.bestTotalInfo ? (
											<>
												<span className="pill-result-total">
													Total: <strong>{rollerOutcome.bestTotalInfo.total}</strong>
												</span>
												<span className="pill-bullet">•</span>
												<span className="pill-result-effect">
													Effect: <strong>{rollerOutcome.bestTotalInfo.effect}</strong>
												</span>
											</>
										) : totalStagedDiceCount > 0 ? (
											nonEmptyNamedPools.map((npEntry, npIdx) => (
												<span key={`pill-np-${npEntry.id}`}>
													{npIdx > 0 && <span className="pill-vs-tag">vs</span>}
													{npEntry.pool.items.map((item, dIdx) => (
														<span
															key={`pd-${npEntry.id}-${dIdx}`}
															className={cn(
																'pill-die',
																(npEntry.id === 'opposition' || (!npEntry.ownerId && npIdx > 0)) && 'pill-die-opp',
															)}
														>
															<span
																dangerouslySetInnerHTML={{
																	__html: characterCurioFunctions.renderDieconSVG(item.size, false, '', null),
																}}
															/>
															{Boolean(item.ppDelta) && <span className="pill-pp-tag">+PP</span>}
														</span>
													))}
												</span>
											))
										) : (
											<span className="pill-empty-label">
												<i className="fas fa-dice" aria-hidden="true" /> Tap traits
											</span>
										)}
									</div>
									{totalStagedDiceCount > 0 && (
										<button
											type="button"
											className="btn-pill-clear"
											title="Clear pool"
											aria-label="Clear pool"
											onClick={(e) => {
												e.stopPropagation();
												triggerClearFromPill();
											}}
										>
											<i className="fas fa-times" aria-hidden="true" />
										</button>
									)}
								</div>
								<div className="mobile-roller-pill-right">
									<button
										type="button"
										className="btn-pill-expand"
										title="Open dice roller"
										onClick={(e) => {
											e.stopPropagation();
											toggleMobileRollerDrawer();
										}}
									>
										<i className="fas fa-dice" aria-hidden="true" /> {totalStagedDiceCount > 0 ? 'Pool' : 'Roller'}
									</button>
									{totalStagedDiceCount > 0 && (
										<button
											type="button"
											className="btn-pill-roll"
											title="Roll dice"
											onClick={(e) => {
												e.stopPropagation();
												triggerRollFromPill();
											}}
										>
											<i className="fas fa-dice" aria-hidden="true" /> Roll
										</button>
									)}
								</div>
							</div>
						)}
					</div>
					{/* /.sheet-column */}
				</div>
				{/* /.play-shell */}

				{(hasOpenedAddModal || isAddCharacterModalOpen) && (
					<Suspense fallback={null}>
						<AddCharacterModal
							open={isAddCharacterModalOpen}
							items={availableToOpen}
							search={sessionCharacterSearch}
							onOpenChange={setIsAddCharacterModalOpen}
							onSearchChange={setSessionCharacterSearch}
							onOpenAlongside={openAlongside}
							onGotoRoster={() => {
								setIsAddCharacterModalOpen(false);
								setMode('roster', null);
							}}
						/>
					</Suspense>
				)}

				{(hasOpenedPalette || isPaletteOpen) && (
					<Suspense fallback={null}>
						<CommandPalette
							open={isPaletteOpen}
							character={character}
							characters={characters}
							mode={mode}
							submode={submode}
							activePoolSide={activeRollerSide}
							playerPoolCount={dicePool.items.length}
							oppositionPoolCount={Math.max(0, totalStagedDiceCount - dicePool.items.length)}
							isDarkMode={isDarkMode}
							onClose={() => setIsPaletteOpen(false)}
							onAddDie={addDieToRoller}
							onRollPool={triggerRollFromPill}
							onClearPools={triggerClearFromPill}
							onTogglePoolSide={cycleActiveNamedPool}
							onSelectElement={selectElement}
							onNavigate={setMode}
							onLoadCharacter={(id) => loadCharacter(id)}
							onDuplicateCharacter={(id) => duplicateCharacter(id, { open: true })}
							onExportCharacter={(id) => {
								void exportCharacter(id);
							}}
							onToggleTheme={toggleDarkMode}
							vaultConnected={byosSummary.connected}
							onOpenStorageHub={() => openStorageHub('vault')}
							onSyncVaultNow={() => {
								void runVaultSyncNow();
							}}
						/>
					</Suspense>
				)}

				{(hasOpenedStorageHub || storageHubOpen) && (
					<Suspense fallback={null}>
						<StorageHubModal
							open={storageHubOpen}
							initialTab={storageHubTab}
							characters={characters}
							customPresets={customSetPresets}
							conflicts={vaultConflicts}
							isSyncing={isVaultSyncing}
							syncMessage={vaultSyncMessage}
							onClose={() => setStorageHubOpen(false)}
							onConfigChanged={refreshByosSummary}
							onConnectDriveAndSync={connectDriveAndSync}
							onConnectFolderAndSync={connectFolderAndSync}
							onConnectGitHubAndSync={connectGitHubAndSync}
							onSyncNow={() => runVaultSyncNow()}
							onDisconnectVault={disconnectVault}
							onResolveConflict={resolveVaultConflictAction}
							onExportAll={handleExportAllWithBackup}
							onShareBackupFile={handleShareBackupFile}
							onImportFiles={handleImportBackupFiles}
							onDeleteAll={deleteAllCharacters}
							onOpenCharacter={(id) => loadCharacter(id, 'edit')}
							onOpenGuide={() => {
								setStorageHubOpen(false);
								openSyncGuide();
							}}
						/>
					</Suspense>
				)}

				{/* PLAY-SAVE CONFIRMATION MODAL */}
				<ModalDialog
					open={showPlaySaveConfirm}
					label="Save session state"
					dialogClass="modal-confirm"
					onClose={cancelPlaySave}
				>
					<button
						type="button"
						className="modal-close focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
						aria-label="Close"
						onClick={(e) => {
							e.preventDefault();
							cancelPlaySave();
						}}
					>
						<i className="fas fa-times" aria-hidden="true" />
					</button>
					<div className="modal-inner">
						<p>
							Save session state to character <strong>{character?.name || 'this character'}</strong>?
						</p>
						<p className="modal-warning-text">
							<i className="fas fa-exclamation-triangle" aria-hidden="true" /> This will overwrite the baseline
							character with current session changes.
						</p>
						<div className="modal-button-container">
							<div className="modal-button-container-inner">
								<button
									type="button"
									className="modal-button modal-button-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
									onClick={(e) => {
										e.stopPropagation();
										void confirmPlaySave();
									}}
								>
									<span>
										<i className="fas fa-save" aria-hidden="true" /> Save session into character
									</span>
								</button>
								<button
									type="button"
									className="modal-button modal-button-danger focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
									onClick={(e) => {
										e.stopPropagation();
										discardPlaySession();
									}}
								>
									<span>
										<i className="fas fa-undo" aria-hidden="true" /> Discard session changes
									</span>
								</button>
								<button
									type="button"
									className="modal-button modal-button-no focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
									onClick={(e) => {
										e.stopPropagation();
										cancelPlaySave();
									}}
								>
									<span>
										<i className="fas fa-times" aria-hidden="true" /> Cancel
									</span>
								</button>
							</div>
						</div>
					</div>
				</ModalDialog>

				{/* TOAST NOTIFICATION */}
				<div className="sr-only" role="status" aria-live="polite">
					{toastSrMessage}
				</div>
				<div className="sr-only" role="alert" aria-live="assertive">
					{toastAlertMessage}
				</div>
				{toastMessage && (
					<div
						className={cn(
							'toast-notification shadow-lg ring-1 ring-border/40',
							`toast-${toastTone}`,
							Boolean(toastActionLabel) && 'has-action',
						)}
						role="status"
						aria-live="polite"
						onMouseEnter={pauseToast}
						onMouseLeave={() => resumeToast()}
						onFocus={pauseToast}
						onBlur={(e) => resumeToast(e)}
					>
						<i
							className={cn(
								'fas',
								toastTone === 'error'
									? 'fa-exclamation-circle'
									: toastTone === 'warn'
										? 'fa-exclamation-triangle'
										: 'fa-check-circle',
							)}
							aria-hidden="true"
						/>
						<span>{toastMessage}</span>
						{toastActionLabel && (
							<button
								type="button"
								className="toast-action-btn focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
								onClick={(e) => {
									e.stopPropagation();
									triggerToastAction();
								}}
							>
								{toastActionLabel}
							</button>
						)}
					</div>
				)}

				<AppFooter
					mode={mode}
					year={year}
					showPlotPoints={!isMobileViewport && showPlayPlotPoints}
					plotPoints={activePlayPlotPoints}
					plotPointsLabel={activePlayPlotPointsLabel}
					onNavigate={setMode}
					onAdjustPlotPoints={handleSettlePP}
					onOpenStorageHub={() => openStorageHub('vault')}
					vaultBadgeText={byosSummary.footerText}
					vaultConnected={byosSummary.connected}
				/>
			</CuriosityGraphProvider>
		</ToastProvider>
	);
}

export default App;

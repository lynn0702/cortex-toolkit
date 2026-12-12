import { useCallback, useRef } from 'react';
import { cloneDeep } from '@engine/clone-deep.ts';
import { characterCurioFunctions, type SetPresetEntry } from '@engine/functions.ts';
import type { Character, SheetTemplate } from '@engine/model.ts';
import { characterCurioStorage, type CustomSetPresetRecord, type PreferencesRecord } from '@engine/storage.ts';
import type { ToastOptions } from './useToast.tsx';

export interface PersistOptions {
	allowSessionCharacterSave?: boolean;
	allowSessionOnlyInPreview?: boolean;
	charactersOverride?: Character[];
	openCharacterIDsOverride?: string[];
	templatesOverride?: SheetTemplate[];
	presetsOverride?: SetPresetEntry[];
	prefsOverride?: PreferencesRecord;
	playViewModeOverride?: string;
	panelPositionOverride?: 'left' | 'right';
}

export interface PersistenceLatestState {
	characters: Character[];
	openCharacterIDs: string[];
	sheetTemplates: SheetTemplate[];
	customSetPresets: SetPresetEntry[];
	prefs: PreferencesRecord;
	mode: string;
	submode: string | null;
	previewCharacter: Character | null;
	playViewMode: string;
	panelPosition: 'left' | 'right';
	characterID?: string | null;
}

export interface PersistenceDeps {
	characters: Character[];
	setCharacters: (next: Character[]) => void;
	characterID: string | null;
	openCharacterIDs: string[];
	setOpenCharacterIDs: (next: string[]) => void;
	isPreview: boolean;
	submode: string | null;
	sheetTemplates: SheetTemplate[];
	setSheetTemplates: (next: SheetTemplate[]) => void;
	customSetPresets: SetPresetEntry[];
	setCustomSetPresets: (next: SetPresetEntry[]) => void;
	prefs: PreferencesRecord;
	setPrefs: (next: PreferencesRecord) => void;
	playViewMode: string;
	setPlayViewMode: (next: string) => void;
	panelPosition: 'left' | 'right';
	setPanelPosition: (next: 'left' | 'right') => void;
	setStoreReady: (next: boolean) => void;
	setStoreError: (next: unknown) => void;
	setShowPlaySaveConfirm: (next: boolean) => void;
	baselineCharacters: Map<string, string>;
	ensureLibraryTemplates: () => Promise<boolean>;
	resolveTemplateEntry: (
		id: string | null,
		version?: number | null,
		templatesOverride?: SheetTemplate[],
	) => SheetTemplate | null;
	resolveStoredCharacter: (
		raw: unknown,
		context?: { templatesRef?: { current: SheetTemplate[] }; prefsOverride?: PreferencesRecord },
	) => Character;
	initBaseline: (chars: Character[]) => void;
	cancelDeferredSave: () => void;
	showToast: (msg: string, options?: ToastOptions) => void;
	getLatestState?: () => PersistenceLatestState;
}

function normalizePlayViewMode(mode: unknown): 'split' | 'tabs' {
	return mode === 'tabs' ? 'tabs' : 'split';
}

export function usePersistence(deps: PersistenceDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	// Last successful save: characters keyed by id (storage form as JSON) and
	// the session JSON. The next save skips no-ops and upserts only what changed.
	const lastSavedCharactersRef = useRef<Record<string, string> | null>(null);
	const lastSavedSessionRef = useRef<string | null>(null);

	const readLatest = useCallback(() => {
		const d = depsRef.current;
		const latest = d.getLatestState?.();
		if (!latest) return d;
		return {
			...d,
			characters: latest.characters,
			openCharacterIDs: latest.openCharacterIDs,
			sheetTemplates: latest.sheetTemplates,
			customSetPresets: latest.customSetPresets,
			prefs: latest.prefs,
			submode: latest.submode,
			isPreview: Boolean(latest.previewCharacter),
			playViewMode: latest.playViewMode,
			panelPosition: latest.panelPosition,
			characterID: latest.characterID !== undefined ? latest.characterID : d.characterID,
		};
	}, []);

	const bootFromStorage = useCallback(async (): Promise<void> => {
		const d = depsRef.current;
		d.setStoreReady(false);
		d.setStoreError(null);

		try {
			const stored = await characterCurioStorage.load();
			const workingTemplatesRef = {
				current: characterCurioStorage.normalizeTemplates(stored.templates) as unknown as SheetTemplate[],
			};
			const loadedPresets: CustomSetPresetRecord[] = characterCurioStorage.normalizePresets(stored.presets);
			const clonedPresets = cloneDeep(loadedPresets);
			const normalizedPrefs = characterCurioStorage.normalizePreferences(stored.preferences);

			d.setSheetTemplates(workingTemplatesRef.current);
			d.setCustomSetPresets(clonedPresets);
			characterCurioFunctions.setCustomSetPresets(loadedPresets, { notify: false });
			d.setPrefs(normalizedPrefs);

			await d.ensureLibraryTemplates();

			const storedChars = (stored.characters || []) as Record<string, unknown>[];
			const resolvedChars = storedChars.map((c) =>
				d.resolveStoredCharacter(c, { templatesRef: workingTemplatesRef, prefsOverride: normalizedPrefs }),
			);
			d.setSheetTemplates(workingTemplatesRef.current);
			d.setCharacters(resolvedChars);
			d.initBaseline(resolvedChars);

			const savedCharMap: Record<string, string> = {};
			storedChars.forEach((c) => {
				if (c && c.id != null) {
					savedCharMap[String(c.id)] = JSON.stringify(c);
				}
			});
			lastSavedCharactersRef.current = savedCharMap;

			const nextPlayViewMode = stored.playViewMode || 'split';
			const nextPanelPos: 'left' | 'right' =
				stored.rollerPosition === 'left' || stored.rollerPosition === 'right' ? stored.rollerPosition : 'right';
			d.setPlayViewMode(nextPlayViewMode);
			d.setPanelPosition(nextPanelPos);

			const curCharId = readLatest().characterID;
			const nextOpenIds = (stored.openCharacterIDs || []).filter((id: string) =>
				resolvedChars.some((c) => c.id === id),
			);
			if (curCharId && !nextOpenIds.includes(curCharId)) {
				nextOpenIds.push(curCharId);
			}
			d.setOpenCharacterIDs(nextOpenIds);

			lastSavedSessionRef.current = JSON.stringify({
				openCharacterIDs: nextOpenIds,
				playViewMode: normalizePlayViewMode(nextPlayViewMode),
				rollerPosition: nextPanelPos,
				templates: characterCurioStorage.pruneTemplates(workingTemplatesRef.current, resolvedChars),
				presets: clonedPresets,
				preferences: normalizedPrefs,
			});

			if (stored.loadError) {
				d.setStoreError(stored.loadError);
				d.showToast('Saved data was damaged — starting fresh. Export backups regularly.', { tone: 'warn' });
			}
		} catch (err: unknown) {
			depsRef.current.setStoreError(err);
			depsRef.current.showToast('Could not open the local library — starting empty.', { tone: 'error' });
		}

		void characterCurioStorage.requestPersistence();
	}, [readLatest]);

	const persist = useCallback(
		async (options?: PersistOptions): Promise<void> => {
			const initialDeps = readLatest();
			if (initialDeps.isPreview && !options?.allowSessionOnlyInPreview) return;

			let upsert: Record<string, unknown>[] = [];
			let remove: string[] = [];
			let session: {
				openCharacterIDs: string[];
				playViewMode: 'split' | 'tabs';
				rollerPosition: 'left' | 'right';
				templates: unknown[];
				presets: CustomSetPresetRecord[];
				preferences: unknown;
			};
			let snapshot: Record<string, string> | null = null;
			let sessionJson: string | null = null;

			try {
				await initialDeps.ensureLibraryTemplates();
				const d = readLatest();
				const activeChars = options?.charactersOverride ?? d.characters ?? [];
				const activeOpenIds = options?.openCharacterIDsOverride ?? d.openCharacterIDs;
				const activeTemplates = options?.templatesOverride ?? d.sheetTemplates;
				const activePresets = options?.presetsOverride ?? d.customSetPresets;
				const activePrefs = options?.prefsOverride ?? d.prefs;
				const activePlayViewMode = options?.playViewModeOverride ?? d.playViewMode;
				const activePanelPos = options?.panelPositionOverride ?? d.panelPosition;

				const sparse = activeChars.map((c) => {
					const sheet = c.sheet as { template?: { id?: string; version?: number | null } } | undefined;
					const ct = sheet && sheet.template;
					const ref = ct && typeof ct === 'object' && ct.id ? { id: ct.id, version: ct.version || null } : null;
					// Strip against the PINNED version (the base this
					// character was merged from), never the newer bundle.
					const entry = ref ? d.resolveTemplateEntry(ref.id, ref.version, activeTemplates) : null;
					const templateChar = entry ? characterCurioFunctions.findTemplateCharacter(entry) : null;
					let out: Record<string, unknown>;
					if (entry && templateChar) {
						// Layered storage: lossless content + per-entity
						// override entity (presentation is preserved), pinned ref.
						const delta = characterCurioFunctions.stripCharacterToDeltas(c, entry);
						out = characterCurioFunctions.toLayeredEntity(delta) as Record<string, unknown>;
					} else {
						// Standalone / no template: keep the array form.
						out = cloneDeep(c);
					}
					// Storage form keeps a pinned { id, version } reference —
					// the full template object lives in the template store
					// (embedded only on file export).
					if (ref && ref.id) {
						out.sheet = ref.version ? { template: { id: ref.id, version: ref.version } } : { template: { id: ref.id } };
					} else {
						delete out.sheet;
					}
					return characterCurioFunctions.orderCharacterKeys(out) as Record<string, unknown>;
				});

				session = cloneDeep({
					openCharacterIDs: activeOpenIds,
					playViewMode: normalizePlayViewMode(activePlayViewMode),
					rollerPosition: activePanelPos,
					templates: characterCurioStorage.pruneTemplates(activeTemplates, activeChars),
					presets: activePresets,
					preferences: activePrefs,
				});

				// Dirty diff against the last save: whole entries by id, never
				// field-merged. New ids are upserts; vanished ids are deletes.
				const curr: Record<string, string> = {};
				const currObj: Record<string, Record<string, unknown>> = {};
				sparse.forEach((c) => {
					if (c && c.id != null) {
						const id = String(c.id);
						curr[id] = JSON.stringify(c);
						currObj[id] = c;
					}
				});
				const lastChars = lastSavedCharactersRef.current;
				if (lastChars) {
					for (const id of Object.keys(curr)) {
						if (lastChars[id] !== curr[id]) upsert.push(currObj[id]);
					}
					for (const id of Object.keys(lastChars)) {
						if (curr[id] === undefined) remove.push(id);
					}
				} else {
					// No baseline yet (first save since boot): upsert the roster,
					// then the merge keeps anything this tab does not know about.
					upsert = sparse.filter((c) => c && c.id != null);
				}

				// Persist gating in Play or Preview:
				const isCharacterGated = d.isPreview || (d.submode === 'play' && !options?.allowSessionCharacterSave);
				if (isCharacterGated) {
					upsert = [];
					remove = [];
				}

				sessionJson = JSON.stringify(session);
				// No-op gate: nothing changed since the last save, no write.
				if (!upsert.length && !remove.length && lastSavedSessionRef.current === sessionJson) return;
				snapshot = isCharacterGated ? lastChars || {} : curr;
			} catch {
				depsRef.current.showToast('Could not save changes.', { tone: 'error' });
				return;
			}

			try {
				const result = await characterCurioStorage.saveChanges({ upsert, remove, session });
				const d = readLatest();
				if (result.merged && Array.isArray(result.presets)) {
					d.setCustomSetPresets(cloneDeep(result.presets));
					characterCurioFunctions.setCustomSetPresets(result.presets, { notify: false });
					session.presets = result.presets;
					sessionJson = JSON.stringify(session);
				}
				lastSavedCharactersRef.current = snapshot;
				lastSavedSessionRef.current = sessionJson;
				const activeChars = options?.charactersOverride ?? d.characters;
				if (!d.isPreview && (d.submode !== 'play' || options?.allowSessionCharacterSave)) {
					const changedIds = new Set(upsert.filter((u) => u && u.id != null).map((u) => String(u.id)));
					for (const c of activeChars) {
						if (c && c.id != null) {
							const id = String(c.id);
							if (changedIds.has(id) || !d.baselineCharacters.has(id)) {
								d.baselineCharacters.set(id, JSON.stringify(c));
							}
						}
					}
				}
				if (result.merged) d.showToast('Merged changes from another tab.');
			} catch (err: unknown) {
				const e = err as { name?: string; code?: number; message?: string } | null;
				if (e && (e.name === 'QuotaExceededError' || e.code === 22)) {
					depsRef.current.showToast('Local storage is full — export a backup, then remove large images.', {
						tone: 'error',
					});
				} else if (
					e &&
					/blocked|unavailable|security|denied|invalidstate/i.test((e.name || '') + ' ' + (e.message || ''))
				) {
					depsRef.current.showToast('Browser storage is blocked — check site settings, then export a backup.', {
						tone: 'error',
					});
				} else {
					depsRef.current.showToast('Could not save changes. Export a backup to be safe.', { tone: 'error' });
				}
			}
		},
		[readLatest],
	);

	const saveLocalData = useCallback(
		(options?: PersistOptions): Promise<void> => {
			const d = readLatest();
			d.cancelDeferredSave();
			if (d.submode === 'play' && !options?.allowSessionCharacterSave) {
				d.setShowPlaySaveConfirm(true);
				return Promise.resolve();
			}
			return persist(options);
		},
		[persist, readLatest],
	);

	return {
		bootFromStorage,
		persist,
		saveLocalData,
	};
}

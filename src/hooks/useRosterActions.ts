import { useCallback, useRef } from 'react';
import { characterCurioFunctions, type SetPresetEntry } from '@engine/functions.ts';
import { characterCurioStorage, type PreferencesRecord } from '@engine/storage.ts';
import {
	getCuriosityGame,
	getTemplateTitle,
	getView,
	type Character as CharacterModel,
	type SheetTemplate,
} from '@engine/model.ts';
import type { PersistOptions } from './usePersistence.ts';
import type { ToastOptions } from './useToast.tsx';

export interface UseRosterActionsDeps {
	characters: CharacterModel[];
	getLatestCharacters?: () => CharacterModel[];
	setCharacters: (updater: CharacterModel[] | ((prev: CharacterModel[]) => CharacterModel[])) => void;
	characterID: string | null;
	setCharacterID: (next: string | null) => void;
	openCharacterIDs: string[];
	setOpenCharacterIDs: (updater: string[] | ((prev: string[]) => string[])) => void;
	setWebTrailIds: (next: string[]) => void;
	submode: string | null;
	sheetTemplates: SheetTemplate[];
	setSheetTemplates: (updater: SheetTemplate[] | ((prev: SheetTemplate[]) => SheetTemplate[])) => void;
	customSetPresets: SetPresetEntry[];
	prefs: PreferencesRecord;
	setPrefs: (updater: PreferencesRecord | ((prev: PreferencesRecord) => PreferencesRecord)) => void;
	previewCharacter: CharacterModel | null;
	setPreviewCharacter: (next: CharacterModel | null) => void;
	setPreviewTemplateEntry: (next: SheetTemplate | null) => void;
	setPreviewDismissed: (next: boolean) => void;
	totalStagedDiceCount: number;
	manuallyRemovedPoolKeys: Set<string>;
	cloneDeep: <T>(val: T) => T;
	ensureLibraryTemplates: () => Promise<boolean>;
	resolveTemplateEntry: (id: string, version?: number | null) => SheetTemplate | null;
	sheetTemplateForExport: (c: CharacterModel) => SheetTemplate | null;
	downloadJson: (filename: string, data: unknown) => void;
	recordCharOrder: (c: CharacterModel) => void;
	applyPrefs: (c: CharacterModel) => CharacterModel;
	saveOpenCharacterIDs: (openIdsOverride?: string[]) => void;
	syncSessionPools: (preferredOwnerId?: string | null, openCharactersOverride?: CharacterModel[]) => void;
	initHistory: (overrideChar?: CharacterModel | null) => void;
	setMode: (m: string, sub: string | null, updateHash?: boolean) => void;
	setPageTitle: (overrideChar?: CharacterModel | null) => void;
	touchCharacter: (id: string) => void;
	saveLocalData: (options?: PersistOptions) => void;
	persist: (options?: PersistOptions) => void;
	showToast: (message: string, opts?: ToastOptions) => void;
}

function resolveOpenCharactersFor(ids: string[], chars: CharacterModel[]): CharacterModel[] {
	const result: CharacterModel[] = [];
	for (const id of ids) {
		const direct = chars.find((c) => c && String(c.id) === String(id));
		if (direct) {
			result.push(direct);
			continue;
		}
		for (const root of chars) {
			if (root?.curiosities && typeof root.curiosities === 'object' && root.curiosities[id]) {
				result.push(root.curiosities[id]);
				break;
			}
		}
	}
	return result;
}

export function useRosterActions(deps: UseRosterActionsDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	const createCharacter = useCallback((isTemplate: boolean | string = false, templateId?: string | null) => {
		const d = depsRef.current;
		if (d.previewCharacter) {
			d.setPreviewCharacter(null);
			d.setPreviewTemplateEntry(null);
			d.setPreviewDismissed(true);
		}
		let asTemplate = false;
		let targetTemplateId: string | null = null;
		if (typeof isTemplate === 'boolean') {
			asTemplate = isTemplate;
			targetTemplateId = templateId || null;
		} else if (typeof isTemplate === 'string') {
			targetTemplateId = isTemplate;
			asTemplate = false;
		}

		const curChars = d.getLatestCharacters?.() ?? d.characters;
		if (targetTemplateId) {
			const template = curChars.find((c) => c.id === targetTemplateId);
			if (template) {
				const currentRef =
					template.sheet && template.sheet.template && typeof template.sheet.template === 'object'
						? template.sheet.template.id
						: null;
				const reuse =
					currentRef && !characterCurioFunctions.findLibraryTemplate(currentRef) ? currentRef : 'custom-' + template.id;
				const entry = characterCurioFunctions.extractSheetTemplate(template, {
					id: reuse,
					version: 1,
					title:
						getView(template)?.listing?.title ||
						(!getCuriosityGame(template) ? template.name || 'Template' : undefined),
				});
				const nextTemplates = characterCurioStorage.upsertTemplate(d.sheetTemplates, {
					...d.cloneDeep(entry),
					userSaved: true,
				}) as unknown as SheetTemplate[];
				d.setSheetTemplates(nextTemplates);

				const now = new Date().toISOString();
				const entity = {
					name: asTemplate ? template.name || 'New Template' : '',
					sets: {},
					template: { id: entry.id, version: entry.version || 1 },
					id: characterCurioFunctions.generateUUID(),
					...(asTemplate ? { isTemplate: true } : {}),
					dateCreated: now,
					dateModified: now,
					dateTouched: now,
				};
				let characterData: CharacterModel = characterCurioFunctions.materializeCharacter(
					entity,
					entry.character,
				) as CharacterModel;
				characterData.sheet = { template: { id: entry.id, version: entry.version || 1 } };
				characterData = characterCurioFunctions.orderCharacterKeys(characterData);
				characterCurioFunctions.ensureTraitSetIds(characterData);
				characterCurioFunctions.assignLids(characterData);
				d.recordCharOrder(characterData);

				const nextChars = [...curChars, characterData];
				const nextOpen = d.openCharacterIDs.includes(characterData.id)
					? d.openCharacterIDs
					: [...d.openCharacterIDs, characterData.id];

				depsRef.current = {
					...d,
					characters: nextChars,
					characterID: characterData.id,
					openCharacterIDs: nextOpen,
					sheetTemplates: nextTemplates,
					previewCharacter: null,
				};
				d.setCharacters(nextChars);
				d.setWebTrailIds([characterData.id]);
				d.setCharacterID(characterData.id);
				d.setOpenCharacterIDs(nextOpen);
				d.saveOpenCharacterIDs(nextOpen);
				d.initHistory(characterData);
				d.setMode('character', 'edit', true);

				d.saveLocalData({
					charactersOverride: nextChars,
					openCharacterIDsOverride: nextOpen,
					templatesOverride: nextTemplates,
				});
				d.showToast(
					asTemplate
						? `Created template from "${template.name || 'Template'}"`
						: `Created sheet from "${template.name || 'Template'}"`,
				);
				return;
			}
		}

		let characterData: CharacterModel = structuredClone(
			characterCurioFunctions.defaultCharacter,
		) as unknown as CharacterModel;

		characterData.id = characterCurioFunctions.generateUUID();
		if (asTemplate) {
			characterData.isTemplate = true;
			characterData.name = 'New Template';
		} else {
			delete characterData.isTemplate;
		}

		const now = new Date().toISOString();
		characterData.dateCreated = now;
		characterData.dateModified = now;
		characterData.dateTouched = now;
		characterData = characterCurioFunctions.orderCharacterKeys(characterData);
		characterCurioFunctions.ensureTraitSetIds(characterData);
		characterCurioFunctions.assignLids(characterData);

		const nextChars = [...curChars, characterData];
		const nextOpen = d.openCharacterIDs.includes(characterData.id)
			? d.openCharacterIDs
			: [...d.openCharacterIDs, characterData.id];

		depsRef.current = {
			...d,
			characters: nextChars,
			characterID: characterData.id,
			openCharacterIDs: nextOpen,
			previewCharacter: null,
		};
		d.setCharacters(nextChars);
		d.setWebTrailIds([characterData.id]);
		d.setCharacterID(characterData.id);
		d.setOpenCharacterIDs(nextOpen);
		d.saveOpenCharacterIDs(nextOpen);
		if (d.totalStagedDiceCount === 0) {
			d.syncSessionPools(characterData.id, resolveOpenCharactersFor(nextOpen, nextChars));
		}
		d.initHistory(characterData);
		d.setMode('character', 'edit', true);

		d.saveLocalData({ charactersOverride: nextChars, openCharacterIDsOverride: nextOpen });
	}, []);

	const createTemplate = useCallback(() => {
		createCharacter(true);
	}, [createCharacter]);

	const createFromTemplate = useCallback(
		(templateId: string) => {
			createCharacter(false, templateId);
		},
		[createCharacter],
	);

	const createFromLibrary = useCallback(
		(libraryItem: SheetTemplate | null | undefined, asTemplate = false, openPrint = false) => {
			const d = depsRef.current;
			const templateChar = libraryItem ? characterCurioFunctions.findTemplateCharacter(libraryItem) : null;
			if (!libraryItem || !templateChar) return;

			const itemTitle = getTemplateTitle(libraryItem);
			const now = new Date().toISOString();
			const entity = {
				name: asTemplate ? (itemTitle ? itemTitle.replace(/\s*\([^)]*\)/g, '').trim() : 'Template') : '',
				sets: {},
				template: { id: libraryItem.id, version: libraryItem.version || 1 },
				id: characterCurioFunctions.generateUUID(),
				...(asTemplate ? { isTemplate: true } : {}),
				dateCreated: now,
				dateModified: now,
				dateTouched: now,
			};
			const characterData: CharacterModel = characterCurioFunctions.materializeCharacter(
				entity,
				templateChar,
			) as CharacterModel;
			characterCurioFunctions.ensureTraitSetIds(characterData);
			characterCurioFunctions.assignLids(characterData);

			const nextTemplates = characterCurioStorage.upsertTemplate(
				d.sheetTemplates,
				d.cloneDeep(libraryItem),
			) as unknown as SheetTemplate[];
			d.setSheetTemplates(nextTemplates);
			d.recordCharOrder(characterData);

			const curChars = d.getLatestCharacters?.() ?? d.characters;
			const nextChars = [...curChars, characterData];
			const nextOpen = d.openCharacterIDs.includes(characterData.id)
				? d.openCharacterIDs
				: [...d.openCharacterIDs, characterData.id];

			depsRef.current = {
				...d,
				characters: nextChars,
				characterID: characterData.id,
				openCharacterIDs: nextOpen,
				sheetTemplates: nextTemplates,
				previewCharacter: null,
			};
			d.setCharacters(nextChars);
			d.setWebTrailIds([characterData.id]);
			d.setCharacterID(characterData.id);
			d.setOpenCharacterIDs(nextOpen);
			d.saveOpenCharacterIDs(nextOpen);
			d.initHistory(characterData);

			if (openPrint) {
				d.setMode('character', 'print', true);
			} else {
				d.setMode('character', 'edit', true);
			}

			d.saveLocalData({
				charactersOverride: nextChars,
				openCharacterIDsOverride: nextOpen,
				templatesOverride: nextTemplates,
			});
			d.showToast(asTemplate ? `Added "${itemTitle}" to templates` : `Created character from "${itemTitle}"`);
		},
		[],
	);

	const toggleTemplate = useCallback((characterId: string) => {
		const d = depsRef.current;
		const curChars = d.getLatestCharacters?.() ?? d.characters;
		const idx = curChars.findIndex((c) => c.id === characterId);
		if (idx === -1) return;
		const copy = structuredClone(curChars[idx]);
		if (copy.isTemplate) {
			delete copy.isTemplate;
		} else {
			copy.isTemplate = true;
		}
		copy.dateModified = new Date().toISOString();
		const ordered = characterCurioFunctions.orderCharacterKeys(copy);
		const nextChars = curChars.map((c, i) => (i === idx ? ordered : c));
		depsRef.current = { ...d, characters: nextChars };
		d.setCharacters(nextChars);
		d.saveLocalData({ charactersOverride: nextChars });
		d.showToast(ordered.isTemplate ? 'Saved as template' : 'Converted to regular character');
	}, []);

	const deleteCharacter = useCallback((id: string) => {
		const d = depsRef.current;
		const curChars = d.getLatestCharacters?.() ?? d.characters;
		const nextOpen = d.openCharacterIDs.filter((x: string) => x !== id);
		d.setOpenCharacterIDs(nextOpen);
		d.saveOpenCharacterIDs(nextOpen);

		const cIdx = curChars.findIndex((characterData) => characterData.id === id);
		if (cIdx === -1) return;

		const nextChars = curChars.filter((_, i) => i !== cIdx);
		depsRef.current = { ...d, characters: nextChars, openCharacterIDs: nextOpen };
		d.setCharacters(nextChars);

		let nextPrefs = d.prefs;
		if (d.prefs && d.prefs.characters && d.prefs.characters[id]) {
			nextPrefs = structuredClone(d.prefs);
			delete nextPrefs.characters[id];
			depsRef.current.prefs = nextPrefs;
			d.setPrefs(nextPrefs);
		}

		let nextActiveChar: CharacterModel | null = curChars.find((c) => c.id === d.characterID) ?? null;
		if (d.characterID === id) {
			if (nextOpen.length) {
				const nextId = nextOpen[0];
				nextActiveChar = nextChars.find((c) => c.id === nextId) ?? null;
				depsRef.current.characterID = nextId;
				d.setCharacterID(nextId);
				d.initHistory(nextActiveChar);
			} else {
				nextActiveChar = null;
				depsRef.current.characterID = null;
				d.setCharacterID(null);
				d.setMode('roster', null, true);
			}
		}

		d.setPageTitle(nextActiveChar);
		d.saveLocalData({
			charactersOverride: nextChars,
			openCharacterIDsOverride: nextOpen,
			prefsOverride: nextPrefs,
		});
	}, []);

	const deleteAllCharacters = useCallback(() => {
		const d = depsRef.current;
		const curChars = d.getLatestCharacters?.() ?? d.characters;
		const count = curChars.length;
		const nextPrefs: PreferencesRecord = d.prefs
			? { ...structuredClone(d.prefs), characters: {} }
			: { version: 1, global: {}, characters: {} };
		depsRef.current = {
			...d,
			characters: [],
			characterID: null,
			openCharacterIDs: [],
			prefs: nextPrefs,
		};
		d.setCharacters([]);
		d.setCharacterID(null);
		d.setOpenCharacterIDs([]);
		d.setPrefs(nextPrefs);
		d.saveOpenCharacterIDs([]);
		d.setMode('roster', null, true);
		d.setPageTitle(null);
		d.saveLocalData({ charactersOverride: [], openCharacterIDsOverride: [], prefsOverride: nextPrefs });
		d.showToast(`Deleted all ${count} characters`);
	}, []);

	const duplicateCharacter = useCallback((id: string, options?: { open?: boolean }) => {
		const d = depsRef.current;
		const curChars = d.getLatestCharacters?.() ?? d.characters;
		const original = curChars.find((characterData) => characterData.id === id);
		if (!original) return;

		const characterData = d.cloneDeep(original);
		characterData.id = characterCurioFunctions.generateUUID();
		characterData.name = characterData.name && characterData.name.length ? `${characterData.name} (Copy)` : 'Copy';
		characterCurioFunctions.stripInternalIds(characterData);
		characterCurioFunctions.ensureTraitSetIds(characterData);
		characterCurioFunctions.assignLids(characterData);
		d.recordCharOrder(characterData);
		const now = new Date().toISOString();
		characterData.dateCreated = now;
		characterData.dateModified = now;
		characterData.dateTouched = now;

		const nextChars = [...curChars, characterData];
		if (options?.open) {
			d.manuallyRemovedPoolKeys.delete('owner:' + String(characterData.id));
			const nextOpen = d.openCharacterIDs.includes(characterData.id)
				? d.openCharacterIDs
				: [...d.openCharacterIDs, characterData.id];
			depsRef.current = {
				...d,
				characters: nextChars,
				openCharacterIDs: nextOpen,
				characterID: characterData.id,
			};
			d.setCharacters(nextChars);
			d.setOpenCharacterIDs(nextOpen);
			d.setWebTrailIds([characterData.id]);
			d.setCharacterID(characterData.id);
			d.saveOpenCharacterIDs(nextOpen);
			d.syncSessionPools(null, resolveOpenCharactersFor(nextOpen, nextChars));
			d.initHistory(characterData);
			d.saveLocalData({
				charactersOverride: nextChars,
				openCharacterIDsOverride: nextOpen,
				allowSessionCharacterSave: true,
			});
			d.showToast(`Duplicated "${characterData.name}"`);
			return;
		}
		depsRef.current = { ...d, characters: nextChars };
		d.setCharacters(nextChars);
		d.saveLocalData({ charactersOverride: nextChars });
	}, []);

	const openGroupInSession = useCallback((ids: string[], groupLabel?: string) => {
		const d = depsRef.current;
		const curChars = d.getLatestCharacters?.() ?? d.characters;
		const seen = new Set<string>();
		const validIds: string[] = [];
		for (const rawId of ids || []) {
			if (!rawId || seen.has(rawId)) continue;
			if (curChars.some((c) => c.id === rawId)) {
				seen.add(rawId);
				validIds.push(rawId);
			}
		}
		if (validIds.length === 0) return;
		if (d.previewCharacter) {
			d.setPreviewCharacter(null);
			d.setPreviewTemplateEntry(null);
			d.setPreviewDismissed(true);
		}
		const wasAllEmpty = d.totalStagedDiceCount === 0;
		for (const vid of validIds) {
			d.manuallyRemovedPoolKeys.delete('owner:' + String(vid));
		}
		const firstId = validIds[0];
		const firstChar = curChars.find((c) => c.id === firstId) ?? null;
		depsRef.current = {
			...d,
			openCharacterIDs: validIds,
			characterID: firstId,
			previewCharacter: null,
		};
		d.setOpenCharacterIDs(validIds);
		d.setWebTrailIds([firstId]);
		d.setCharacterID(firstId);
		d.touchCharacter(firstId);
		d.saveOpenCharacterIDs(validIds);
		d.syncSessionPools(wasAllEmpty ? firstId : null, resolveOpenCharactersFor(validIds, curChars));
		d.persist({ openCharacterIDsOverride: validIds });
		d.initHistory(firstChar);
		d.setMode('character', 'play', true);
		d.showToast(groupLabel ? `Opened ${groupLabel} (${validIds.length})` : `Opened ${validIds.length} in Play`);
	}, []);

	const updateCharacterTags = useCallback((id: string, nextTags: string[]) => {
		const d = depsRef.current;
		const curChars = d.getLatestCharacters?.() ?? d.characters;
		const idx = curChars.findIndex((c) => c.id === id);
		if (idx === -1) return;
		const seen = new Set<string>();
		const normalized: string[] = [];
		for (const raw of nextTags || []) {
			const trimmed = String(raw || '').trim();
			if (!trimmed) continue;
			const key = trimmed.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			normalized.push(trimmed);
		}
		const updated = d.cloneDeep(curChars[idx]);
		updated.tags = normalized;
		updated.dateModified = new Date().toISOString();
		const nextChars = curChars.map((c, i) => (i === idx ? updated : c));
		depsRef.current = { ...d, characters: nextChars };
		d.setCharacters(nextChars);
		d.saveLocalData({ charactersOverride: nextChars });
	}, []);

	const loadCharacter = useCallback((id: string, targetSubmode?: string | null) => {
		const d = depsRef.current;
		const curChars = d.getLatestCharacters?.() ?? d.characters;
		if (d.previewCharacter) {
			d.setPreviewCharacter(null);
			d.setPreviewTemplateEntry(null);
			d.setPreviewDismissed(true);
		}
		const wasAllEmpty = d.totalStagedDiceCount === 0;
		d.manuallyRemovedPoolKeys.delete('owner:' + String(id));
		const nextOpen = d.openCharacterIDs.includes(id) ? d.openCharacterIDs : [...d.openCharacterIDs, id];
		depsRef.current = {
			...d,
			openCharacterIDs: nextOpen,
			characterID: id,
			previewCharacter: null,
		};
		d.setOpenCharacterIDs(nextOpen);
		d.setWebTrailIds([id]);
		d.setCharacterID(id);
		d.touchCharacter(id);
		d.saveOpenCharacterIDs(nextOpen);
		d.syncSessionPools(wasAllEmpty ? id : null, resolveOpenCharactersFor(nextOpen, curChars));
		d.persist({ openCharacterIDsOverride: nextOpen });
		const targetChar = curChars.find((c) => c.id === id) ?? null;
		d.initHistory(targetChar);
		d.setMode('character', targetSubmode ?? d.submode ?? 'edit', true);
	}, []);

	const importCharacter = useCallback((characterData: unknown) => {
		const d = depsRef.current;
		if (!characterCurioFunctions.isValidCurrentCharacter(characterData)) {
			d.showToast(characterCurioFunctions.INVALID_FILE_MESSAGE, { tone: 'error' });
			return;
		}
		let incoming = structuredClone(characterData) as CharacterModel & { prefs?: unknown };
		let nextTemplates = d.sheetTemplates;
		const tref = incoming && incoming.sheet && incoming.sheet.template;
		if (tref && typeof tref === 'object') {
			let tplEntry: SheetTemplate | null = null;
			if ('character' in tref && tref.character && tref.id) {
				nextTemplates = characterCurioStorage.upsertTemplate(nextTemplates, tref) as unknown as SheetTemplate[];
				d.setSheetTemplates(nextTemplates);
				tplEntry = tref as SheetTemplate;
			} else if (tref.id) {
				tplEntry = d.resolveTemplateEntry(tref.id, tref.version || null);
			}
			const templateChar = tplEntry ? characterCurioFunctions.findTemplateCharacter(tplEntry) : null;
			if (templateChar && tplEntry) {
				const layered =
					incoming &&
					!Array.isArray(incoming.traitSets) &&
					incoming.sets &&
					typeof incoming.sets === 'object' &&
					!Array.isArray(incoming.sets)
						? incoming
						: characterCurioFunctions.toLayeredEntity(incoming);
				incoming = characterCurioFunctions.materializeCharacter(layered, templateChar) as CharacterModel;
				incoming.sheet = { template: { id: tplEntry.id, version: tplEntry.version || 1 } };
			} else if (tplEntry) {
				incoming = characterCurioFunctions.mergeTemplateIntoCharacter(incoming, tplEntry);
			}
		} else if (
			incoming &&
			!Array.isArray(incoming.traitSets) &&
			incoming.sets &&
			typeof incoming.sets === 'object' &&
			!Array.isArray(incoming.sets)
		) {
			incoming = characterCurioFunctions.materializeCharacter(incoming) as CharacterModel;
		}
		if (typeof incoming.id !== 'string' || !incoming.id.length) {
			incoming.id = characterCurioFunctions.generateUUID();
		}
		if (typeof incoming.name !== 'string') {
			incoming.name = '';
		}
		characterCurioFunctions.ensureTraitSetIds(incoming);
		characterCurioFunctions.assignLids(incoming);

		const curChars = d.getLatestCharacters?.() ?? d.characters;
		const cIdx = curChars.findIndex((existingCharacter) => existingCharacter.id === incoming.id);
		const embeddedHostIdx =
			cIdx === -1
				? curChars.findIndex(
						(root) =>
							root?.curiosities && typeof root.curiosities === 'object' && Boolean(root.curiosities[incoming.id]),
					)
				: -1;
		const now = new Date().toISOString();
		const prev =
			cIdx !== -1
				? curChars[cIdx]
				: embeddedHostIdx !== -1
					? curChars[embeddedHostIdx].curiosities?.[incoming.id]
					: null;
		if (!incoming.dateCreated) {
			incoming.dateCreated = prev?.dateCreated || now;
		}
		if (!incoming.dateModified) {
			incoming.dateModified = now;
		}
		if (!incoming.dateTouched) {
			incoming.dateTouched = now;
		}
		incoming = characterCurioFunctions.orderCharacterKeys(incoming);

		let nextPrefs = d.prefs ? structuredClone(d.prefs) : { version: 1, global: {}, characters: {} };
		if (incoming.prefs && typeof incoming.prefs === 'object') {
			const live = characterCurioFunctions.prefsFromImport(
				incoming.prefs as Parameters<typeof characterCurioFunctions.prefsFromImport>[0],
				incoming,
			);
			if (live) {
				nextPrefs.characters[incoming.id] = live;
			} else if (nextPrefs.characters) {
				delete nextPrefs.characters[incoming.id];
			}
			delete incoming.prefs;
			d.setPrefs(nextPrefs);
		} else {
			d.recordCharOrder(incoming);
		}
		d.applyPrefs(incoming);
		incoming.dateTouched = new Date().toISOString();

		let nextChars: CharacterModel[];
		if (cIdx !== -1) {
			nextChars = curChars.map((ch, i) => (i === cIdx ? incoming : ch));
		} else if (embeddedHostIdx !== -1) {
			nextChars = curChars.map((ch, i) => {
				if (i !== embeddedHostIdx) return ch;
				const nextHost = structuredClone(ch);
				if (nextHost.curiosities) {
					nextHost.curiosities[incoming.id] = incoming;
				}
				nextHost.dateModified = now;
				return nextHost;
			});
		} else {
			nextChars = [...curChars, incoming];
		}

		depsRef.current = {
			...d,
			characters: nextChars,
			sheetTemplates: nextTemplates,
			prefs: nextPrefs,
		};
		d.setCharacters(nextChars);
		d.touchCharacter(incoming.id);
		d.saveLocalData({
			charactersOverride: nextChars,
			templatesOverride: nextTemplates,
			prefsOverride: nextPrefs,
		});
		d.showToast(`Imported ${incoming.name || 'character'}`);
	}, []);

	const exportCharacter = useCallback(async (id: string) => {
		const d = depsRef.current;
		const characterData = d.characters.find((c) => c.id === id);
		if (!characterData) return;

		await d.ensureLibraryTemplates();
		const latest = depsRef.current;
		const entry = latest.sheetTemplateForExport(characterData);
		let out = characterCurioFunctions.stripCharacterForExport(characterData, entry);
		const filePrefs = characterCurioFunctions.prefsForExport(
			latest.prefs && latest.prefs.characters ? latest.prefs.characters[characterData.id] : null,
			characterData,
		);
		if (filePrefs) out.prefs = filePrefs;
		out = characterCurioFunctions.orderCharacterKeys(out);

		let name = out.name && out.name.length ? out.name : 'Name';
		const timestamp = new Date(out.dateModified || Date.now()).getTime() || Date.now();
		name = name.replaceAll(/\s+/g, '_');
		const filename = `${name}_${timestamp}.character.curio.json`;

		latest.downloadJson(filename, out);
	}, []);

	const importSetPresets = useCallback((entries: SetPresetEntry[]) => {
		const { importedCount } = characterCurioFunctions.upsertCustomSetPresets(entries);
		if (importedCount > 0) {
			depsRef.current.showToast(`Imported ${importedCount} ${importedCount === 1 ? 'preset' : 'presets'}`);
		}
	}, []);

	const exportCuriosityPack = useCallback(async (list: CharacterModel[], label = 'Character_Curio') => {
		const d = depsRef.current;
		await d.ensureLibraryTemplates();
		const latest = depsRef.current;
		const out = (list || []).map((c) => {
			const entry = latest.sheetTemplateForExport(c);
			const o = characterCurioFunctions.stripCharacterForExport(c, entry);
			const filePrefs = characterCurioFunctions.prefsForExport(
				latest.prefs && latest.prefs.characters ? latest.prefs.characters[c.id] : null,
				c,
			);
			if (filePrefs) o.prefs = filePrefs;
			return characterCurioFunctions.orderCharacterKeys(o);
		});
		const bundle = {
			version: '0.2',
			type: 'bundle',
			title: label.replaceAll('_', ' '),
			dateExported: new Date().toISOString(),
			count: out.length,
			characters: out,
		};
		const safeSlug = label.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'Curiosity_Pack';
		const timestamp = new Date().getTime();
		latest.downloadJson(`${safeSlug}_${timestamp}.bundle.curio.json`, bundle);
		latest.showToast(`Exported pack (${out.length} ${out.length === 1 ? 'curiosity' : 'curiosities'})`);
	}, []);

	const exportAllCharacters = useCallback(async () => {
		const d = depsRef.current;
		await d.ensureLibraryTemplates();
		const latest = depsRef.current;
		const out = (latest.characters || []).map((c) => {
			const entry = latest.sheetTemplateForExport(c);
			const o = characterCurioFunctions.stripCharacterForExport(c, entry);
			const filePrefs = characterCurioFunctions.prefsForExport(
				latest.prefs && latest.prefs.characters ? latest.prefs.characters[c.id] : null,
				c,
			);
			if (filePrefs) o.prefs = filePrefs;
			return characterCurioFunctions.orderCharacterKeys(o);
		});
		const exportedPresets = characterCurioStorage.normalizePresets(latest.customSetPresets);
		const { extractPortableSettings } = await import('@engine/portable-settings.ts');
		const exportedSettings = extractPortableSettings(latest.prefs);

		const bundle = {
			version: '0.2',
			type: 'bundle',
			dateExported: new Date().toISOString(),
			count: out.length,
			characters: out,
			presets: latest.cloneDeep(exportedPresets),
			settings: exportedSettings,
		};

		const timestamp = new Date().getTime();
		const filename = `Character_Curio_${timestamp}.bundle.curio.json`;

		latest.downloadJson(filename, bundle);
		latest.showToast(
			exportedPresets.length > 0
				? `Exported ${out.length} curiosities and ${exportedPresets.length} ${exportedPresets.length === 1 ? 'preset' : 'presets'}`
				: `Exported ${out.length} curiosities`,
		);
	}, []);

	return {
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
	};
}

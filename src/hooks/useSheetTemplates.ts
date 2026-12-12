import { useCallback, useMemo, useRef } from 'react';
import { cloneDeep } from '@engine/clone-deep.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import {
	getCuriosityGame,
	getTemplateTitle,
	getView,
	type Character,
	type SheetTemplate,
	type Trait,
	type TraitSet,
} from '@engine/model.ts';
import { characterCurioStorage, type CharacterPreferences, type PreferencesRecord } from '@engine/storage.ts';
import type { PersistOptions } from './usePersistence.ts';
import type { ToastOptions } from './useToast.tsx';

declare const characterCurioLibraryTemplates: SheetTemplate[] | undefined;

export interface SheetTemplatesDeps {
	mode: string;
	character: Character | null;
	characters: Character[];
	setCharacters: (updater: Character[] | ((prev: Character[]) => Character[])) => void;
	characterIndex: number;
	sheetTemplates: SheetTemplate[];
	setSheetTemplates: (updater: SheetTemplate[] | ((prev: SheetTemplate[]) => SheetTemplate[])) => void;
	prefs: PreferencesRecord;
	setPrefs: (updater: PreferencesRecord | ((prev: PreferencesRecord) => PreferencesRecord)) => void;
	initHistory: (overrideChar?: Character | null) => void;
	saveLocalData: (options?: PersistOptions) => void;
	showToast: (msg: string, options?: ToastOptions) => void;
}

export function downloadJson(filename: string, payload: unknown): void {
	const uri = encodeURI('data:application/json;charset=utf-8,' + JSON.stringify(payload, null, 2)).replace(/#/g, '%23');

	const link = document.createElement('a');
	document.body.appendChild(link); // Required for Firefox
	link.setAttribute('href', uri);
	link.setAttribute('download', filename);
	link.click();
	link.remove();
}

export function useSheetTemplates(deps: SheetTemplatesDeps) {
	const depsRef = useRef(deps);
	depsRef.current = deps;

	const libraryLoadingRef = useRef<Promise<boolean> | null>(null);

	// Templates resolve store-first, then the built-in library.
	// Static ids dedupe: re-imports replace, never append.
	const ensureLibraryTemplates = useCallback((): Promise<boolean> => {
		if (typeof characterCurioLibraryTemplates !== 'undefined') return Promise.resolve(true);
		if (libraryLoadingRef.current) return libraryLoadingRef.current;
		if (typeof document === 'undefined') return Promise.resolve(false);
		const existing = document.querySelector<HTMLScriptElement>('script[data-curio-library-bundle]');
		if (existing) {
			libraryLoadingRef.current = new Promise<boolean>((resolve) => {
				existing.addEventListener('load', () => resolve(true), { once: true });
				existing.addEventListener(
					'error',
					() => {
						libraryLoadingRef.current = null;
						resolve(false);
					},
					{ once: true },
				);
			});
			return libraryLoadingRef.current;
		}
		libraryLoadingRef.current = new Promise<boolean>((resolve) => {
			const script = document.createElement('script');
			script.setAttribute('data-curio-library-bundle', 'true');
			// `?v=` is rewritten to the content hash of js/templates.bundle.js by
			// scripts/version-assets.js during `npm run build`.
			script.src = 'js/templates.bundle.js?v=33';
			script.onload = () => resolve(true);
			script.onerror = () => {
				libraryLoadingRef.current = null;
				resolve(false);
			};
			document.head.appendChild(script);
		});
		return libraryLoadingRef.current;
	}, []);

	const resolveTemplateEntry = useCallback(
		(id: string | null, version?: number | null, templatesOverride?: SheetTemplate[]): SheetTemplate | null => {
			if (!id) return null;
			const store = templatesOverride ?? depsRef.current.sheetTemplates ?? [];
			if (version) {
				const snap = store.find((t) => t.id === id && (t.version || 1) === version);
				if (snap) return snap;
				const builtin = characterCurioFunctions.findLibraryTemplate(id);
				if (builtin && (builtin.version || 1) === version) return builtin;
				if (builtin) return builtin; // degraded: snapshot lost, use current
				const matches = store.filter((t) => t.id === id).sort((a, b) => (b.version || 1) - (a.version || 1));
				return matches[0] || null;
			}
			const matches = store.filter((t) => t.id === id).sort((a, b) => (b.version || 1) - (a.version || 1));
			if (matches.length) return matches[0];
			const builtin = characterCurioFunctions.findLibraryTemplate(id);
			if (builtin) return builtin;
			return null;
		},
		[],
	);

	// Preference layer (D11): arrangement lives here, applied
	// after every merge so user arrangement always wins.
	const charPrefs = useCallback((charId: string): CharacterPreferences => {
		const cur = depsRef.current.prefs;
		if (cur?.characters?.[charId]) {
			return cur.characters[charId];
		}
		const created: CharacterPreferences = {};
		const nextPrefs: PreferencesRecord = cur ? structuredClone(cur) : { version: 1, global: {}, characters: {} };
		if (!nextPrefs.characters[charId]) nextPrefs.characters[charId] = {};
		depsRef.current = { ...depsRef.current, prefs: nextPrefs };
		depsRef.current.setPrefs((prev) => {
			const base: PreferencesRecord = prev ? structuredClone(prev) : { version: 1, global: {}, characters: {} };
			if (!base.characters[charId]) base.characters[charId] = {};
			return base;
		});
		return created;
	}, []);

	const applyPrefs = useCallback((characterData: Character, prefsOverride?: PreferencesRecord): Character => {
		if (!characterData || !characterData.id) return characterData;
		const activePrefs = prefsOverride ?? depsRef.current.prefs;
		const cp = activePrefs && activePrefs.characters ? activePrefs.characters[characterData.id] : null;
		if (!cp) return characterData;
		if (Array.isArray(cp.setOrder) && cp.setOrder.length && Array.isArray(characterData.traitSets)) {
			const byId = new Map<string, TraitSet>();
			characterData.traitSets.forEach((ts) => {
				if (ts && ts.id && !byId.has(ts.id)) byId.set(ts.id, ts);
			});
			const ordered: TraitSet[] = [];
			cp.setOrder.forEach((id) => {
				const match = byId.get(id);
				if (match) {
					ordered.push(match);
					byId.delete(id);
				}
			});
			byId.forEach((ts) => ordered.push(ts));
			characterData.traitSets.forEach((ts) => {
				if (!ordered.includes(ts)) ordered.push(ts);
			});
			characterData.traitSets = ordered;
		}
		if (cp.traitOrders && Array.isArray(characterData.traitSets)) {
			characterData.traitSets.forEach((ts) => {
				const order = ts && ts.id ? cp.traitOrders?.[ts.id] : null;
				if (!Array.isArray(order) || !order.length || !Array.isArray(ts.traits)) return;
				const byLid = new Map<string, Trait>();
				ts.traits.forEach((tr) => {
					if (tr && tr._lid && !byLid.has(tr._lid)) byLid.set(tr._lid, tr);
				});
				const ordered: Trait[] = [];
				order.forEach((lid) => {
					const match = byLid.get(lid);
					if (match) {
						ordered.push(match);
						byLid.delete(lid);
					}
				});
				byLid.forEach((tr) => ordered.push(tr));
				ts.traits.forEach((tr) => {
					if (!ordered.includes(tr)) ordered.push(tr);
				});
				ts.traits = ordered;
			});
		}
		return characterData;
	}, []);

	const recordCharOrder = useCallback((characterData: Character): void => {
		if (!characterData || !characterData.id || !Array.isArray(characterData.traitSets)) return;
		const charId = characterData.id;
		const setOrder = characterData.traitSets.map((ts) => ts && ts.id).filter((id): id is string => Boolean(id));
		const traitOrders: Record<string, string[]> = {};
		characterData.traitSets.forEach((ts) => {
			if (ts && ts.id && Array.isArray(ts.traits)) {
				traitOrders[ts.id] = ts.traits.map((tr) => tr && tr._lid).filter((lid): lid is string => Boolean(lid));
			}
		});
		const cur = depsRef.current.prefs;
		const nextSync: PreferencesRecord = cur ? structuredClone(cur) : { version: 1, global: {}, characters: {} };
		const existingSync = nextSync.characters[charId] ?? {};
		nextSync.characters[charId] = {
			...existingSync,
			setOrder,
			traitOrders: { ...(existingSync.traitOrders ?? {}), ...traitOrders },
		};
		depsRef.current = { ...depsRef.current, prefs: nextSync };
		depsRef.current.setPrefs((prev) => {
			const next: PreferencesRecord = prev ? structuredClone(prev) : { version: 1, global: {}, characters: {} };
			const existing = next.characters[charId] ?? {};
			next.characters[charId] = {
				...existing,
				setOrder,
				traitOrders: { ...(existing.traitOrders ?? {}), ...traitOrders },
			};
			return next;
		});
	}, []);

	// Normalize one stored character: stable set ids, sheet.template
	// forms (full embed -> upsert + collapse to a pinned { id, version }),
	// snapshot-on-first-see for unversioned refs (D16), then merge +
	// internal ids + preferences.
	const resolveStoredCharacter = useCallback(
		(
			raw: unknown,
			context?: { templatesRef?: { current: SheetTemplate[] }; prefsOverride?: PreferencesRecord },
		): Character => {
			if (!raw || typeof raw !== 'object') return raw as Character;
			let c = structuredClone(raw) as Character;
			characterCurioFunctions.ensureTraitSetIds(c);
			const readTemplates = () =>
				context?.templatesRef ? context.templatesRef.current : depsRef.current.sheetTemplates;
			const writeTemplates = (next: SheetTemplate[]) => {
				if (context?.templatesRef) {
					context.templatesRef.current = next;
				} else {
					depsRef.current.setSheetTemplates(next);
				}
			};

			let ref: { id: string; version: number | null } | null = null;
			const t = c.sheet && c.sheet.template;
			if (t && typeof t === 'object') {
				if ('character' in t && t.character && t.id) {
					writeTemplates(characterCurioStorage.upsertTemplate(readTemplates(), t) as unknown as SheetTemplate[]);
					ref = { id: t.id, version: t.version || 1 };
					c.sheet = { template: { id: t.id, version: t.version || 1 } };
				} else if (t.id) {
					ref = { id: t.id, version: t.version || null };
					c.sheet = { template: t.version ? { id: t.id, version: t.version } : { id: t.id } };
				}
			}
			if (ref) {
				let entry = resolveTemplateEntry(ref.id, ref.version, readTemplates());
				if (entry) {
					const ver = ref.version || entry.version || 1;
					// Snapshot the exact pinned base into the store (D16):
					// a later bundle update must never move existing
					// characters until the user accepts the switch.
					const inStore = (readTemplates() || []).some((s) => s.id === entry!.id && (s.version || 1) === ver);
					if (!inStore && characterCurioFunctions.findLibraryTemplate(entry.id) === entry) {
						writeTemplates(characterCurioStorage.upsertTemplate(readTemplates(), entry) as unknown as SheetTemplate[]);
					}
					ref = { id: ref.id, version: ver };
					c.sheet = { template: { id: ref.id, version: ver } };
					entry = resolveTemplateEntry(ref.id, ref.version, readTemplates()) || entry;
				}
				if (entry) {
					const templateChar = characterCurioFunctions.findTemplateCharacter(entry);
					if (templateChar && c.sets) {
						// Layered storage form: fold content onto the template.
						c = characterCurioFunctions.materializeCharacter(c, templateChar) as Character;
						c.sheet = ref.version ? { template: { id: ref.id, version: ref.version } } : { template: { id: ref.id } };
					} else {
						c = characterCurioFunctions.mergeTemplateIntoCharacter(c, entry);
					}
				} else if (c.sets) {
					c = characterCurioFunctions.materializeCharacter(c, null) as Character;
				}
			} else if (c.sets && !Array.isArray(c.traitSets)) {
				c = characterCurioFunctions.materializeCharacter(c, null) as Character;
			}
			if (c.curiosities && typeof c.curiosities === 'object' && !Array.isArray(c.curiosities)) {
				for (const [cid, sub] of Object.entries(c.curiosities)) {
					const subObj = sub as Character | null | undefined;
					if (subObj && typeof subObj === 'object') {
						if (subObj.sets && !Array.isArray(subObj.traitSets)) {
							c.curiosities[cid] = characterCurioFunctions.materializeCharacter(subObj, null) as Character;
						}
						if (!c.curiosities[cid].id) c.curiosities[cid].id = cid;
					}
				}
			}
			characterCurioFunctions.ensureTraitSetIds(c);
			characterCurioFunctions.assignLids(c);
			applyPrefs(c, context?.prefsOverride);
			return c;
		},
		[applyPrefs, resolveTemplateEntry],
	);

	// Template version switch prompt (D16): the bundle moved on but
	// this character still resolves against its pinned snapshot.
	const pendingTemplateUpdate = useMemo(() => {
		if (deps.mode !== 'character' || !deps.character) return null;
		const t = deps.character.sheet && deps.character.sheet.template;
		const id = t && typeof t === 'object' ? t.id : null;
		if (!id) return null;
		const pinned = (t && typeof t === 'object' && t.version) || 1;
		if (typeof characterCurioLibraryTemplates === 'undefined') return null;
		const builtin = characterCurioFunctions.findLibraryTemplate(id);
		if (!builtin) return null;
		const current = builtin.version || 1;
		if (current <= pinned) return null;
		const declined =
			deps.prefs && deps.prefs.characters && deps.prefs.characters[deps.character.id]
				? deps.prefs.characters[deps.character.id].declinedTemplateVersions
				: null;
		if (declined && declined[id] && declined[id] >= current) return null;
		return { id, pinned, current };
	}, [deps.mode, deps.character, deps.prefs]);

	const pendingTemplateUpdateRef = useRef(pendingTemplateUpdate);
	pendingTemplateUpdateRef.current = pendingTemplateUpdate;

	const importSheetTemplate = useCallback((entry: SheetTemplate | null | undefined): void => {
		const d = depsRef.current;
		if (!entry || !entry.id) return;
		if (!characterCurioFunctions.isValidCurrentCharacter(entry)) {
			d.showToast(characterCurioFunctions.INVALID_FILE_MESSAGE, { tone: 'error' });
			return;
		}
		const savedEntry = {
			...cloneDeep(entry),
			userSaved: true,
		};
		const nextTemplates = characterCurioStorage.upsertTemplate(
			d.sheetTemplates || [],
			savedEntry,
		) as unknown as SheetTemplate[];
		depsRef.current = { ...d, sheetTemplates: nextTemplates };
		d.setSheetTemplates(
			(prev) =>
				characterCurioStorage.upsertTemplate(prev || [], {
					...cloneDeep(entry),
					userSaved: true,
				}) as unknown as SheetTemplate[],
		);
		d.saveLocalData({ templatesOverride: nextTemplates });
		d.showToast(`Saved layout template “${getTemplateTitle(entry) || entry.id}”`);
	}, []);

	const deleteSheetTemplate = useCallback((id: string): void => {
		const d = depsRef.current;
		if (!id) return;
		const removed = (d.sheetTemplates || []).find((t) => t?.id === id);
		const nextTemplates = (d.sheetTemplates || []).filter((t) => t?.id !== id);
		depsRef.current = { ...d, sheetTemplates: nextTemplates };
		d.setSheetTemplates((prev) => (prev || []).filter((t) => t?.id !== id));
		d.saveLocalData({ templatesOverride: nextTemplates });
		d.showToast(
			'Removed saved template',
			removed
				? {
						actionLabel: 'Undo',
						onAction: () => {
							const latest = depsRef.current;
							const restored = characterCurioStorage.upsertTemplate(
								latest.sheetTemplates || [],
								removed,
							) as unknown as SheetTemplate[];
							depsRef.current = { ...latest, sheetTemplates: restored };
							latest.setSheetTemplates(
								(prev) => characterCurioStorage.upsertTemplate(prev || [], removed) as unknown as SheetTemplate[],
							);
							latest.saveLocalData({ templatesOverride: restored });
						},
					}
				: undefined,
		);
	}, []);

	// D16 switch: rebase pure overrides (strip vs pinned snapshot)
	// onto the newer bundle version, then re-merge and re-apply
	// preferences. Stay records a decline so it stops nagging.
	const applyTemplateUpdate = useCallback(async (): Promise<void> => {
		const u = pendingTemplateUpdateRef.current;
		const charSnapshot = depsRef.current.character;
		if (!u || !charSnapshot) return;
		await ensureLibraryTemplates();
		const d = depsRef.current;
		const targetChar = d.character ?? charSnapshot;
		const oldEntry = resolveTemplateEntry(u.id, u.pinned);
		const newEntry = characterCurioFunctions.findLibraryTemplate(u.id);
		if (!newEntry) return;
		const stripped = oldEntry
			? characterCurioFunctions.stripCharacterToDeltas(targetChar, oldEntry)
			: cloneDeep(targetChar);
		const rebased = characterCurioFunctions.mergeTemplateIntoCharacter(stripped, newEntry);
		rebased.sheet = { template: { id: u.id, version: newEntry.version || 1 } };
		characterCurioFunctions.assignLids(rebased);
		applyPrefs(rebased);
		const nextChars = (d.characters || []).map((c) => (c.id === targetChar.id ? rebased : c));
		depsRef.current = { ...d, character: rebased, characters: nextChars };
		d.setCharacters((prev) => prev.map((c) => (c.id === targetChar.id ? rebased : c)));
		recordCharOrder(rebased);
		d.initHistory(rebased);
		d.saveLocalData({ charactersOverride: nextChars, prefsOverride: depsRef.current.prefs });
		d.showToast('Layout updated — your content and arrangement were kept');
	}, [applyPrefs, ensureLibraryTemplates, recordCharOrder, resolveTemplateEntry]);

	const stayOnTemplateSnapshot = useCallback((): void => {
		const u = pendingTemplateUpdateRef.current;
		const d = depsRef.current;
		if (!u || !d.character) return;
		const charId = d.character.id;
		const nextPrefsSync: PreferencesRecord = d.prefs
			? structuredClone(d.prefs)
			: { version: 1, global: {}, characters: {} };
		const existingSync = nextPrefsSync.characters[charId] ?? {};
		nextPrefsSync.characters[charId] = {
			...existingSync,
			declinedTemplateVersions: {
				...(existingSync.declinedTemplateVersions ?? {}),
				[u.id]: u.current,
			},
		};
		depsRef.current = { ...d, prefs: nextPrefsSync };
		d.setPrefs((prev) => {
			const next: PreferencesRecord = prev ? structuredClone(prev) : { version: 1, global: {}, characters: {} };
			const existing = next.characters[charId] ?? {};
			next.characters[charId] = {
				...existing,
				declinedTemplateVersions: {
					...(existing.declinedTemplateVersions ?? {}),
					[u.id]: u.current,
				},
			};
			return next;
		});
		d.saveLocalData({ prefsOverride: nextPrefsSync });
		d.showToast('Staying on your saved layout version');
	}, []);

	const sheetTemplateForExport = useCallback(
		(characterData: Character | null | undefined): SheetTemplate | null => {
			if (!characterData) return null;
			const t = characterData.sheet && characterData.sheet.template;
			const ref = t && typeof t === 'object' ? { id: t.id, version: t.version || null } : null;
			if (!ref || !ref.id) return null;
			if (t && typeof t === 'object' && 'character' in t && t.character) return t as SheetTemplate;
			return resolveTemplateEntry(ref.id, ref.version);
		},
		[resolveTemplateEntry],
	);

	const fallbackTemplateTitle = useCallback((characterData: Character): string | undefined => {
		return (
			getView(characterData)?.listing?.title ||
			(getCuriosityGame(characterData)
				? undefined
				: characterData.name
					? `${characterData.name} Layout`
					: 'Custom Layout')
		);
	}, []);

	const saveSheetTemplate = useCallback((): void => {
		const d = depsRef.current;
		const characterData = d.character;
		if (!characterData) return;
		const currentRef =
			characterData.sheet && characterData.sheet.template && typeof characterData.sheet.template === 'object'
				? characterData.sheet.template.id
				: null;
		// Re-saving a custom template updates it in place (version bump);
		// forking off a built-in (or nothing) mints a fresh static id.
		const reuse = currentRef && !characterCurioFunctions.findLibraryTemplate(currentRef) ? currentRef : null;
		const prev = reuse ? resolveTemplateEntry(reuse) : null;
		const entry = characterCurioFunctions.extractSheetTemplate(characterData, {
			id: reuse || undefined,
			version: reuse ? ((prev && prev.version) || 1) + 1 : 1,
			title: fallbackTemplateTitle(characterData),
		});
		const nextTemplates = characterCurioStorage.upsertTemplate(d.sheetTemplates || [], {
			...cloneDeep(entry),
			userSaved: true,
		}) as unknown as SheetTemplate[];
		const updatedChar = structuredClone(characterData);
		updatedChar.sheet = { template: { id: entry.id, version: entry.version } };
		const nextChars = (d.characters || []).map((c) => (c.id === updatedChar.id ? updatedChar : c));
		depsRef.current = {
			...d,
			sheetTemplates: nextTemplates,
			character: updatedChar,
			characters: nextChars,
		};
		d.setSheetTemplates(
			(prevList) =>
				characterCurioStorage.upsertTemplate(prevList || [], {
					...cloneDeep(entry),
					userSaved: true,
				}) as unknown as SheetTemplate[],
		);
		d.setCharacters((prevList) => prevList.map((c) => (c.id === updatedChar.id ? updatedChar : c)));
		d.saveLocalData({ templatesOverride: nextTemplates, charactersOverride: nextChars });
		d.showToast('Saved layout as reusable template');
	}, [fallbackTemplateTitle, resolveTemplateEntry]);

	const exportSheetTemplate = useCallback((): void => {
		const characterData = depsRef.current.character;
		if (!characterData) return;
		const ref =
			characterData.sheet && characterData.sheet.template && typeof characterData.sheet.template === 'object'
				? characterData.sheet.template.id
				: null;
		let entry = ref ? resolveTemplateEntry(ref) : null;
		if (!entry) {
			entry = characterCurioFunctions.extractSheetTemplate(characterData, {
				title: fallbackTemplateTitle(characterData),
			});
		}
		const slug = String(getTemplateTitle(entry) || entry.id || 'template').replace(/\s+/g, '_');
		downloadJson(`${slug}.curio-template.json`, entry);
	}, [fallbackTemplateTitle, resolveTemplateEntry]);

	return {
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
		fallbackTemplateTitle,
		saveSheetTemplate,
		exportSheetTemplate,
	};
}

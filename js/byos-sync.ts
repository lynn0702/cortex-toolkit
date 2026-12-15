/**
 * File-per-entity BYOS vault serializer, 3-way sync engine, conflict resolver,
 * and local storage footprint analyzer. Zero application backend.
 */
import type { StorageProvider } from './byos-providers.ts';
import { characterCurioFunctions, type SetPresetEntry } from './functions.ts';
import type { Character } from './model.ts';
import { parseSharedPayload } from './share.ts';
import { mergePortableSettings, normalizePortableSettings } from './portable-settings.ts';
import { characterCurioStorage, type PortableWorkspaceSettings } from './storage.ts';

export const PRESETS_VAULT_PATH = 'presets.curio.json';
export const SETTINGS_VAULT_PATH = 'settings.curio.json';

const LEDGER_PREFIX = 'characterCurioVaultLedger:';

export interface SyncLedgerEntry {
	path: string;
	hash: string;
}

export interface SyncLedger {
	entities: Record<string, SyncLedgerEntry>;
	presetsHash?: string;
	settingsHash?: string;
}

export type VaultConflictReason = 'both-modified' | 'local-modified-remote-deleted' | 'remote-modified-local-deleted';

export interface VaultConflict {
	id: string;
	title: string;
	reason: VaultConflictReason;
	localChar: Character | null;
	remoteChar: Character | null;
	remotePath: string | null;
}

export interface SyncVaultResult {
	nextCharacters: Character[];
	nextPresets: SetPresetEntry[];
	nextSettings: PortableWorkspaceSettings;
	settingsChanged: boolean;
	pushed: number;
	pulled: number;
	deletedLocal: number;
	deletedRemote: number;
	conflicts: VaultConflict[];
	warnings: string[];
	ledger: SyncLedger;
}

export interface StorageBreakdownItem {
	id: string;
	name: string;
	isTemplate: boolean;
	bytes: number;
	hasEmbeddedImage: boolean;
}

export interface StorageBreakdownReport {
	totalBytes: number;
	presetsBytes: number;
	items: StorageBreakdownItem[];
}

export function slugifyVaultName(name: string): string {
	const cleaned = String(name || '')
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return (cleaned || 'unnamed').slice(0, 48);
}

export function shortEntityId(id: string): string {
	const compact = String(id || '')
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '');
	return (compact || 'sheet').slice(0, 8);
}

export function characterVaultPath(ch: Character): string {
	const slug = slugifyVaultName(ch.name || 'unnamed');
	const shortId = shortEntityId(ch.id || 'sheet');
	if (ch.isTemplate === true) {
		return `templates/${slug}--${shortId}.template.curio.json`;
	}
	return `characters/${slug}--${shortId}.character.curio.json`;
}

export function serializeCharacterForVault(ch: Character): string {
	const cloned = structuredClone(ch) as Character;
	const layered = characterCurioFunctions.toLayeredEntity(cloned as unknown as Record<string, unknown>);
	const ordered = characterCurioFunctions.orderCharacterKeys(layered);
	return JSON.stringify(ordered, null, 2);
}

function stableHashString(input: string): string {
	let h1 = 0x811c9dc5;
	let h2 = 0x9e3779b9;
	for (let i = 0; i < input.length; i++) {
		const c = input.charCodeAt(i);
		h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
		h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
	}
	return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function computeEntityHash(ch: Character): string {
	const cloned = structuredClone(ch) as Character;
	const layered = characterCurioFunctions.toLayeredEntity(cloned as unknown as Record<string, unknown>);
	delete layered.dateTouched;
	const ordered = characterCurioFunctions.orderCharacterKeys(layered);
	return stableHashString(JSON.stringify(ordered));
}

function computePresetsHash(presets: SetPresetEntry[]): string {
	const normalized = characterCurioStorage.normalizePresets(presets);
	return stableHashString(JSON.stringify(normalized));
}

function computeSettingsHash(settings: PortableWorkspaceSettings): string {
	const norm = normalizePortableSettings(settings);
	return stableHashString(
		JSON.stringify({
			rosterGroupBy: norm.rosterGroupBy ?? null,
			playPillars: norm.playPillars ?? null,
			combineSeparate: norm.combineSeparate ?? null,
			sheetZoom: norm.sheetZoom ?? null,
			communityFeeds: norm.communityFeeds ?? [],
		}),
	);
}

function hasAnyPortableSetting(settings: PortableWorkspaceSettings): boolean {
	return Boolean(
		(settings.communityFeeds && settings.communityFeeds.length > 0) ||
		(settings.rosterGroupBy && settings.rosterGroupBy !== 'none') ||
		settings.playPillars === true ||
		settings.combineSeparate === true ||
		(settings.sheetZoom !== undefined && settings.sheetZoom !== 1),
	);
}

export function readSyncLedger(providerKey: string): SyncLedger {
	try {
		if (typeof localStorage === 'undefined') return { entities: {} };
		const raw = localStorage.getItem(LEDGER_PREFIX + providerKey);
		if (!raw) return { entities: {} };
		const parsed = JSON.parse(raw) as Partial<SyncLedger> | null;
		if (!parsed || typeof parsed !== 'object' || !parsed.entities || typeof parsed.entities !== 'object') {
			return { entities: {} };
		}
		return {
			entities: { ...parsed.entities },
			...(typeof parsed.presetsHash === 'string' ? { presetsHash: parsed.presetsHash } : {}),
			...(typeof parsed.settingsHash === 'string' ? { settingsHash: parsed.settingsHash } : {}),
		};
	} catch {
		return { entities: {} };
	}
}

export function writeSyncLedger(providerKey: string, ledger: SyncLedger): void {
	try {
		if (typeof localStorage === 'undefined') return;
		localStorage.setItem(LEDGER_PREFIX + providerKey, JSON.stringify(ledger));
	} catch {
		// Ignore quota errors
	}
}

export function clearSyncLedger(providerKey: string): void {
	try {
		if (typeof localStorage === 'undefined') return;
		localStorage.removeItem(LEDGER_PREFIX + providerKey);
	} catch {
		// Ignore
	}
}

function isEntityVaultPath(path: string): boolean {
	return /\.(?:character|template)\.curio\.json$/i.test(path);
}

function mergePresetsUnion(localPresets: SetPresetEntry[], remotePresets: SetPresetEntry[]): SetPresetEntry[] {
	const byId = new Map<string, SetPresetEntry>();
	for (const p of characterCurioStorage.normalizePresets(remotePresets)) {
		byId.set(p.id, p);
	}
	for (const p of characterCurioStorage.normalizePresets(localPresets)) {
		byId.set(p.id, p);
	}
	return [...byId.values()];
}

export async function syncWithVault({
	provider,
	providerKey,
	localCharacters,
	localPresets,
	localSettings,
}: {
	provider: StorageProvider;
	providerKey: string;
	localCharacters: Character[];
	localPresets: SetPresetEntry[];
	localSettings?: PortableWorkspaceSettings;
}): Promise<SyncVaultResult> {
	const prevLedger = readSyncLedger(providerKey);
	const nextLedger: SyncLedger = {
		entities: { ...prevLedger.entities },
		presetsHash: prevLedger.presetsHash,
		settingsHash: prevLedger.settingsHash,
	};
	const warnings: string[] = [];

	const entries = await provider.listFiles();
	const remoteById = new Map<string, { char: Character; path: string; hash: string }>();
	let remotePresets: SetPresetEntry[] | null = null;
	let hasRemotePresetsFile = false;
	let remoteSettings: PortableWorkspaceSettings = {};
	let hasRemoteSettingsFile = false;

	for (const entry of entries) {
		if (entry.path === PRESETS_VAULT_PATH) {
			hasRemotePresetsFile = true;
			try {
				const raw = await provider.readFile(entry.path);
				const parsed = JSON.parse(raw) as unknown;
				const list = Array.isArray(parsed)
					? parsed
					: parsed && typeof parsed === 'object' && Array.isArray((parsed as { presets?: unknown }).presets)
						? (parsed as { presets: unknown[] }).presets
						: [];
				remotePresets = characterCurioStorage.normalizePresets(list);
			} catch {
				warnings.push(`Skipped invalid ${PRESETS_VAULT_PATH}`);
			}
			continue;
		}
		if (entry.path === SETTINGS_VAULT_PATH) {
			hasRemoteSettingsFile = true;
			try {
				const raw = await provider.readFile(entry.path);
				const parsed = JSON.parse(raw) as unknown;
				const inner =
					parsed && typeof parsed === 'object' && !Array.isArray(parsed) && 'settings' in parsed
						? (parsed as { settings: unknown }).settings
						: parsed;
				remoteSettings = normalizePortableSettings(inner);
			} catch {
				warnings.push(`Skipped invalid ${SETTINGS_VAULT_PATH}`);
			}
			continue;
		}
		if (!isEntityVaultPath(entry.path)) continue;
		try {
			const raw = await provider.readFile(entry.path);
			const parsedJson = JSON.parse(raw) as unknown;
			const parsed = parseSharedPayload(parsedJson);
			if (!parsed?.character) {
				warnings.push(`Skipped invalid vault file: ${entry.path}`);
				continue;
			}
			const ch = parsed.character;
			const hash = computeEntityHash(ch);
			remoteById.set(String(ch.id), { char: ch, path: entry.path, hash });
		} catch {
			warnings.push(`Could not read vault file: ${entry.path}`);
		}
	}

	const localById = new Map<string, Character>();
	for (const ch of localCharacters) {
		if (ch && ch.id != null) {
			localById.set(String(ch.id), ch);
		}
	}

	const allIds = new Set<string>([...localById.keys(), ...remoteById.keys()]);
	const nextMap = new Map<string, Character>();
	const conflicts: VaultConflict[] = [];
	let pushed = 0;
	let pulled = 0;
	let deletedLocal = 0;
	let deletedRemote = 0;

	for (const id of allIds) {
		const localChar = localById.get(id) ?? null;
		const remote = remoteById.get(id) ?? null;
		const base = prevLedger.entities[id] ?? null;

		if (localChar && remote) {
			const localHash = computeEntityHash(localChar);
			if (localHash === remote.hash) {
				const canonicalPath = characterVaultPath(localChar);
				if (remote.path !== canonicalPath) {
					await provider.writeFile(canonicalPath, serializeCharacterForVault(localChar));
					await provider.deleteFile(remote.path);
				}
				nextMap.set(id, localChar);
				nextLedger.entities[id] = { path: canonicalPath, hash: localHash };
				continue;
			}

			if (base) {
				if (localHash === base.hash && remote.hash !== base.hash) {
					nextMap.set(id, remote.char);
					nextLedger.entities[id] = { path: remote.path, hash: remote.hash };
					pulled++;
					continue;
				}
				if (remote.hash === base.hash && localHash !== base.hash) {
					const targetPath = characterVaultPath(localChar);
					await provider.writeFile(targetPath, serializeCharacterForVault(localChar));
					if (remote.path !== targetPath) {
						await provider.deleteFile(remote.path);
					}
					nextMap.set(id, localChar);
					nextLedger.entities[id] = { path: targetPath, hash: localHash };
					pushed++;
					continue;
				}
			}

			// Both changed (or fresh connect with differing local & remote) -> keep local safely in cache and prompt user
			nextMap.set(id, localChar);
			conflicts.push({
				id,
				title: localChar.name || remote.char.name || 'Unnamed Curiosity',
				reason: 'both-modified',
				localChar,
				remoteChar: remote.char,
				remotePath: remote.path,
			});
			continue;
		}

		if (localChar && !remote) {
			const localHash = computeEntityHash(localChar);
			if (!base) {
				const targetPath = characterVaultPath(localChar);
				await provider.writeFile(targetPath, serializeCharacterForVault(localChar));
				nextMap.set(id, localChar);
				nextLedger.entities[id] = { path: targetPath, hash: localHash };
				pushed++;
			} else if (localHash === base.hash) {
				delete nextLedger.entities[id];
				deletedLocal++;
			} else {
				nextMap.set(id, localChar);
				conflicts.push({
					id,
					title: localChar.name || 'Unnamed Curiosity',
					reason: 'local-modified-remote-deleted',
					localChar,
					remoteChar: null,
					remotePath: base.path,
				});
			}
			continue;
		}

		if (!localChar && remote) {
			if (!base) {
				nextMap.set(id, remote.char);
				nextLedger.entities[id] = { path: remote.path, hash: remote.hash };
				pulled++;
			} else if (remote.hash === base.hash) {
				await provider.deleteFile(remote.path);
				delete nextLedger.entities[id];
				deletedRemote++;
			} else {
				conflicts.push({
					id,
					title: remote.char.name || 'Unnamed Curiosity',
					reason: 'remote-modified-local-deleted',
					localChar: null,
					remoteChar: remote.char,
					remotePath: remote.path,
				});
			}
		}
	}

	// Preserve existing order where possible, appending pulled items
	const orderedChars: Character[] = [];
	const emitted = new Set<string>();
	for (const c of localCharacters) {
		const id = c && c.id != null ? String(c.id) : '';
		const resolved = id ? nextMap.get(id) : undefined;
		if (resolved) {
			orderedChars.push(resolved);
			emitted.add(id);
		}
	}
	for (const [id, ch] of nextMap.entries()) {
		if (!emitted.has(id)) orderedChars.push(ch);
	}

	// Sync custom presets union cleanly
	const nextPresets = mergePresetsUnion(localPresets, remotePresets || []);
	const nextPresetsHash = computePresetsHash(nextPresets);
	const remotePresetsHash = remotePresets ? computePresetsHash(remotePresets) : '';
	if ((nextPresets.length > 0 || hasRemotePresetsFile) && nextPresetsHash !== remotePresetsHash) {
		await provider.writeFile(PRESETS_VAULT_PATH, JSON.stringify({ version: '0.2', presets: nextPresets }, null, 2));
	}
	nextLedger.presetsHash = nextPresetsHash;

	// Sync portable workspace settings cleanly (3-way diff + feed union merge)
	const localNormSettings = normalizePortableSettings(localSettings);
	const localSettingsHash = computeSettingsHash(localNormSettings);
	const remoteSettingsHash = hasRemoteSettingsFile ? computeSettingsHash(remoteSettings) : '';
	const baseSettingsHash = prevLedger.settingsHash;
	let nextSettings: PortableWorkspaceSettings = localNormSettings;
	let settingsChanged = false;

	if (!hasRemoteSettingsFile) {
		if (hasAnyPortableSetting(localNormSettings)) {
			await provider.writeFile(
				SETTINGS_VAULT_PATH,
				JSON.stringify({ version: '0.2', settings: localNormSettings }, null, 2),
			);
			nextLedger.settingsHash = localSettingsHash;
		}
	} else if (!baseSettingsHash) {
		nextSettings = mergePortableSettings(localNormSettings, remoteSettings, true);
		const mergedHash = computeSettingsHash(nextSettings);
		if (mergedHash !== remoteSettingsHash) {
			await provider.writeFile(
				SETTINGS_VAULT_PATH,
				JSON.stringify({ version: '0.2', settings: nextSettings }, null, 2),
			);
		}
		settingsChanged = mergedHash !== localSettingsHash;
		nextLedger.settingsHash = mergedHash;
	} else if (localSettingsHash === remoteSettingsHash) {
		nextLedger.settingsHash = localSettingsHash;
	} else if (localSettingsHash === baseSettingsHash && remoteSettingsHash !== baseSettingsHash) {
		nextSettings = remoteSettings;
		settingsChanged = true;
		nextLedger.settingsHash = remoteSettingsHash;
	} else if (remoteSettingsHash === baseSettingsHash && localSettingsHash !== baseSettingsHash) {
		await provider.writeFile(
			SETTINGS_VAULT_PATH,
			JSON.stringify({ version: '0.2', settings: localNormSettings }, null, 2),
		);
		nextLedger.settingsHash = localSettingsHash;
	} else {
		nextSettings = mergePortableSettings(localNormSettings, remoteSettings, false);
		const mergedHash = computeSettingsHash(nextSettings);
		if (mergedHash !== remoteSettingsHash) {
			await provider.writeFile(
				SETTINGS_VAULT_PATH,
				JSON.stringify({ version: '0.2', settings: nextSettings }, null, 2),
			);
		}
		settingsChanged = mergedHash !== localSettingsHash;
		nextLedger.settingsHash = mergedHash;
	}

	writeSyncLedger(providerKey, nextLedger);

	return {
		nextCharacters: orderedChars,
		nextPresets,
		nextSettings,
		settingsChanged,
		pushed,
		pulled,
		deletedLocal,
		deletedRemote,
		conflicts,
		warnings,
		ledger: nextLedger,
	};
}

export async function resolveVaultConflict({
	conflict,
	resolution,
	provider,
	providerKey,
	localCharacters,
	ledger,
}: {
	conflict: VaultConflict;
	resolution: 'local' | 'remote' | 'both';
	provider: StorageProvider;
	providerKey: string;
	localCharacters: Character[];
	ledger?: SyncLedger;
}): Promise<{ nextCharacters: Character[]; ledger: SyncLedger }> {
	const nextLedger: SyncLedger = ledger
		? { entities: { ...ledger.entities }, presetsHash: ledger.presetsHash, settingsHash: ledger.settingsHash }
		: readSyncLedger(providerKey);
	let nextChars = localCharacters.slice();

	if (resolution === 'local') {
		if (conflict.localChar) {
			const targetPath = characterVaultPath(conflict.localChar);
			await provider.writeFile(targetPath, serializeCharacterForVault(conflict.localChar));
			if (conflict.remotePath && conflict.remotePath !== targetPath) {
				await provider.deleteFile(conflict.remotePath);
			}
			nextLedger.entities[conflict.id] = {
				path: targetPath,
				hash: computeEntityHash(conflict.localChar),
			};
		} else {
			if (conflict.remotePath) await provider.deleteFile(conflict.remotePath);
			delete nextLedger.entities[conflict.id];
			nextChars = nextChars.filter((c) => String(c.id) !== conflict.id);
		}
	} else if (resolution === 'remote') {
		if (conflict.remoteChar) {
			const idx = nextChars.findIndex((c) => String(c.id) === conflict.id);
			if (idx !== -1) nextChars[idx] = conflict.remoteChar;
			else nextChars.push(conflict.remoteChar);
			const path = conflict.remotePath || characterVaultPath(conflict.remoteChar);
			nextLedger.entities[conflict.id] = {
				path,
				hash: computeEntityHash(conflict.remoteChar),
			};
		} else {
			nextChars = nextChars.filter((c) => String(c.id) !== conflict.id);
			if (conflict.remotePath) await provider.deleteFile(conflict.remotePath);
			delete nextLedger.entities[conflict.id];
		}
	} else {
		// Keep Both: keep/push local, clone remote with fresh UUID + (Remote Copy)
		if (conflict.localChar) {
			const localPath = characterVaultPath(conflict.localChar);
			await provider.writeFile(localPath, serializeCharacterForVault(conflict.localChar));
			if (conflict.remotePath && conflict.remotePath !== localPath) {
				await provider.deleteFile(conflict.remotePath);
			}
			nextLedger.entities[conflict.id] = {
				path: localPath,
				hash: computeEntityHash(conflict.localChar),
			};
		}
		if (conflict.remoteChar) {
			const copy = structuredClone(conflict.remoteChar) as Character;
			copy.id = characterCurioFunctions.generateUUID();
			copy.name = copy.name ? `${copy.name} (Remote Copy)` : 'Remote Copy';
			copy.dateModified = new Date().toISOString();
			copy.dateTouched = copy.dateModified;
			characterCurioFunctions.ensureTraitSetIds(copy);
			characterCurioFunctions.assignLids(copy);
			const copyPath = characterVaultPath(copy);
			await provider.writeFile(copyPath, serializeCharacterForVault(copy));
			nextChars.push(copy);
			nextLedger.entities[String(copy.id)] = {
				path: copyPath,
				hash: computeEntityHash(copy),
			};
		}
	}

	writeSyncLedger(providerKey, nextLedger);
	return { nextCharacters: nextChars, ledger: nextLedger };
}

function hasEmbeddedDataImage(node: unknown): boolean {
	if (!node || typeof node !== 'object') return false;
	if (Array.isArray(node)) return node.some((item) => hasEmbeddedDataImage(item));
	for (const val of Object.values(node as Record<string, unknown>)) {
		if (typeof val === 'string' && /^data:image\//i.test(val.trim())) return true;
		if (val && typeof val === 'object' && hasEmbeddedDataImage(val)) return true;
	}
	return false;
}

export function computeLocalStorageBreakdown(
	characters: Character[],
	presets: SetPresetEntry[],
): StorageBreakdownReport {
	const encoder = new TextEncoder();
	const items: StorageBreakdownItem[] = [];
	let totalBytes = 0;

	for (const ch of characters) {
		if (!ch || ch.id == null) continue;
		const json = JSON.stringify(
			characterCurioFunctions.toLayeredEntity(structuredClone(ch) as unknown as Record<string, unknown>),
		);
		const bytes = encoder.encode(json).byteLength;
		totalBytes += bytes;
		items.push({
			id: String(ch.id),
			name: ch.name || (ch.isTemplate ? 'Unnamed Template' : 'Unnamed'),
			isTemplate: Boolean(ch.isTemplate),
			bytes,
			hasEmbeddedImage: hasEmbeddedDataImage(ch),
		});
	}

	items.sort((a, b) => b.bytes - a.bytes);
	const presetsBytes = encoder.encode(JSON.stringify(characterCurioStorage.normalizePresets(presets))).byteLength;
	totalBytes += presetsBytes;

	return {
		totalBytes,
		presetsBytes,
		items,
	};
}

import { cloneDeep } from './clone-deep.ts';
import { characterCurioFunctions, type SetPresetEntry } from './functions.ts';
import { extractPortableSettings } from './portable-settings.ts';
import { characterCurioStorage, type PreferencesRecord } from './storage.ts';
import {
	FileSystemVaultProvider,
	GitHubRepoVaultProvider,
	GoogleDriveVaultProvider,
	getDriveToken,
	getGitHubToken,
	readByosConfig,
	recordLastBackup,
	writeByosConfig,
	type GitHubRepoConfig,
	type StorageProvider,
} from './byos-providers.ts';
import type { Character as CharacterModel, SheetTemplate } from './model.ts';
import { resolveVaultConflict, syncWithVault, type VaultConflict } from './byos-sync.ts';

export async function resolveActiveVaultProvider(): Promise<{ provider: StorageProvider; providerKey: string }> {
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
}

export async function runVaultSyncAction(args: {
	provider: StorageProvider;
	providerKey: string;
	localCharacters: CharacterModel[];
	localPresets: SetPresetEntry[];
	prefs: PreferencesRecord | null | undefined;
}) {
	const res = await syncWithVault({
		provider: args.provider,
		providerKey: args.providerKey,
		localCharacters: args.localCharacters,
		localPresets: args.localPresets,
		localSettings: extractPortableSettings(args.prefs),
	});
	const curCfg = readByosConfig();
	writeByosConfig({ ...curCfg, lastSyncedAt: new Date().toISOString() });
	return res;
}

export async function connectDriveVault(customClientId?: string): Promise<StorageProvider> {
	const provider = new GoogleDriveVaultProvider();
	await provider.connect(customClientId);
	writeByosConfig({ ...readByosConfig(), activeProvider: 'googledrive' });
	return provider;
}

export async function connectFolderVault(reconnectOnly = false): Promise<StorageProvider> {
	const provider = new FileSystemVaultProvider();
	if (reconnectOnly) {
		const ok = await provider.ensurePermission(true);
		if (!ok) throw new Error('Folder permission was not granted.');
	} else {
		await provider.promptForDirectory();
	}
	writeByosConfig({ ...readByosConfig(), activeProvider: 'filesystem' });
	return provider;
}

export async function connectGitHubVault(
	ghConfig: GitHubRepoConfig,
	token: string,
): Promise<{ provider: StorageProvider; providerKey: string }> {
	const provider = new GitHubRepoVaultProvider(ghConfig, token);
	await provider.verifyRepoAccess();
	writeByosConfig({ ...readByosConfig(), activeProvider: 'github', github: ghConfig });
	const providerKey = `github:${ghConfig.owner}/${ghConfig.repo}:${ghConfig.branch}:${ghConfig.folder}`;
	return { provider, providerKey };
}

export function disconnectVaultConfig(): void {
	writeByosConfig({ ...readByosConfig(), activeProvider: null, autoSync: false });
}

export function recordLastBackupAction(): void {
	recordLastBackup();
}

export async function resolveConflictAction(
	conflict: VaultConflict,
	resolution: 'local' | 'remote' | 'both',
	localCharacters: CharacterModel[],
) {
	const resolved = await resolveActiveVaultProvider();
	return resolveVaultConflict({
		conflict,
		resolution,
		provider: resolved.provider,
		providerKey: resolved.providerKey,
		localCharacters,
	});
}

export async function shareBackupBundleFile(args: {
	characters: CharacterModel[];
	customSetPresets: SetPresetEntry[];
	prefs: PreferencesRecord | null | undefined;
	sheetTemplateForExport: (c: CharacterModel) => SheetTemplate | null;
}): Promise<void> {
	const out = (args.characters || []).map((c) => {
		const entry = args.sheetTemplateForExport(c);
		const o = characterCurioFunctions.stripCharacterForExport(c, entry);
		const filePrefs = characterCurioFunctions.prefsForExport(
			args.prefs && args.prefs.characters ? args.prefs.characters[c.id] : null,
			c,
		);
		if (filePrefs) o.prefs = filePrefs;
		return characterCurioFunctions.orderCharacterKeys(o);
	});
	const exportedPresets = characterCurioStorage.normalizePresets(args.customSetPresets);
	const exportedSettings = extractPortableSettings(args.prefs);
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
	recordLastBackup();
}

export interface ParsedBackupPayload {
	singlePreset: SetPresetEntry | null;
	presets: SetPresetEntry[];
	settings: unknown | null;
	templates: SheetTemplate[];
	characters: Record<string, unknown>[];
}

export function parseBackupFileText(text: string): ParsedBackupPayload {
	const data = JSON.parse(text) as Record<string, unknown>;
	if (data && !Array.isArray(data) && data.format === 'character-curio-set' && data.traitSet) {
		return {
			singlePreset: data as unknown as SetPresetEntry,
			presets: [],
			settings: null,
			templates: [],
			characters: [],
		};
	}
	const presets: SetPresetEntry[] =
		data && !Array.isArray(data) && Array.isArray(data.presets) && data.presets.length > 0
			? (data.presets as SetPresetEntry[])
			: [];
	const settings =
		data && !Array.isArray(data) && data.settings && typeof data.settings === 'object' ? data.settings : null;
	const candidates: unknown[] = Array.isArray(data)
		? data
		: data && Array.isArray(data.characters)
			? data.characters
			: [data];
	const templates: SheetTemplate[] = [];
	const characters: Record<string, unknown>[] = [];
	for (const candidate of candidates) {
		if (!characterCurioFunctions.isValidCurrentCharacter(candidate)) continue;
		if (characterCurioFunctions.isSheetTemplateFile(candidate)) {
			templates.push(candidate as unknown as SheetTemplate);
		} else {
			const clean = characterCurioFunctions.sanitizeImportedCharacter(candidate);
			if (clean) characters.push(clean as Record<string, unknown>);
		}
	}
	return { singlePreset: null, presets, settings, templates, characters };
}

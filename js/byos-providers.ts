/**
 * Pluggable BYOS (Bring Your Own Storage) Providers.
 * Zero application backend; all auth tokens, repo config, and directory handles
 * remain exclusively client-side in browser storage.
 */

export type StorageProviderKind = 'googledrive' | 'filesystem' | 'github' | 'memory';

export interface StorageFileEntry {
	path: string;
	name: string;
	size?: number;
	lastModified?: number;
}

export interface StorageProvider {
	readonly id: string;
	readonly kind: StorageProviderKind;
	readonly label: string;
	isAvailable(): Promise<boolean>;
	listFiles(): Promise<StorageFileEntry[]>;
	readFile(path: string): Promise<string>;
	writeFile(path: string, content: string): Promise<void>;
	deleteFile(path: string): Promise<void>;
}

export interface GitHubRepoConfig {
	owner: string;
	repo: string;
	branch: string;
	folder: string;
}

export interface ByosConfig {
	activeProvider: StorageProviderKind | null;
	autoSync: boolean;
	lastSyncedAt: string | null;
	lastBackupAt: string | null;
	github: GitHubRepoConfig;
}

export interface VaultStatusSummary {
	connected: boolean;
	provider: StorageProviderKind | null;
	label: string;
	autoSync: boolean;
	lastSyncedAt: string | null;
	lastBackupAt: string | null;
	backupOverdue: boolean;
}

export const DEFAULT_GDRIVE_CLIENT_ID = '746481605201-h8djhlpo75uo2f32bn107vr8uhqkbesu.apps.googleusercontent.com';

const BYOS_CONFIG_KEY = 'characterCurioByosConfig';
const GDRIVE_CLIENT_ID_KEY = 'characterCurioGDriveClientId';
const GDRIVE_TOKEN_KEY = 'characterCurioGDriveToken';
const GITHUB_TOKEN_KEY = 'characterCurioGitHubToken';

const HANDLE_DB_NAME = 'character-curio-byos-handles';
const HANDLE_STORE_NAME = 'handles';
const HANDLE_RECORD_KEY = 'vaultDir';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const TOKEN_SKEW_MS = 60_000;
const DRIVE_ROOT_FOLDER_NAME = 'Character Curio';
const BACKUP_OVERDUE_MS = 7 * 24 * 60 * 60 * 1000;

interface DriveTokenRecord {
	accessToken: string;
	expiresAt: number;
}

interface GisTokenResponse {
	access_token?: string;
	expires_in?: number;
	error?: string;
	error_description?: string;
}

interface GisAccounts {
	oauth2: {
		initTokenClient: (config: { client_id: string; scope: string; callback: (resp: GisTokenResponse) => void }) => {
			requestAccessToken: (opts?: { prompt?: string }) => void;
		};
	};
}

type GisLoader = () => Promise<void>;

let gisLoadPromise: Promise<void> | null = null;
let gisLoaderOverride: GisLoader | null = null;

/** Test seam: replaces dynamic Google Identity Services <script> injection. */
export function __setGisLoaderForTests(loader: GisLoader | null): void {
	gisLoaderOverride = loader;
	gisLoadPromise = null;
}

function safeLsGet(key: string): string | null {
	try {
		if (typeof localStorage === 'undefined') return null;
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function safeLsSet(key: string, value: string): void {
	try {
		if (typeof localStorage === 'undefined') return;
		localStorage.setItem(key, value);
	} catch {
		// Ignore storage quota or restricted context
	}
}

function safeLsRemove(key: string): void {
	try {
		if (typeof localStorage === 'undefined') return;
		localStorage.removeItem(key);
	} catch {
		// Ignore restricted context
	}
}

export function normalizeVaultPath(rawPath: string): string {
	return String(rawPath || '')
		.replace(/\\/g, '/')
		.replace(/^\/+|\/+$/g, '')
		.replace(/\/{2,}/g, '/');
}

export function defaultByosConfig(): ByosConfig {
	return {
		activeProvider: null,
		autoSync: false,
		lastSyncedAt: null,
		lastBackupAt: null,
		github: {
			owner: '',
			repo: '',
			branch: 'main',
			folder: 'character-curio',
		},
	};
}

export function readByosConfig(): ByosConfig {
	const raw = safeLsGet(BYOS_CONFIG_KEY);
	const base = defaultByosConfig();
	if (!raw) return base;
	try {
		const parsed = JSON.parse(raw) as Partial<ByosConfig> | null;
		if (!parsed || typeof parsed !== 'object') return base;
		const provider =
			parsed.activeProvider === 'googledrive' ||
			parsed.activeProvider === 'filesystem' ||
			parsed.activeProvider === 'github'
				? parsed.activeProvider
				: null;
		const gh = parsed.github && typeof parsed.github === 'object' ? parsed.github : base.github;
		return {
			activeProvider: provider,
			autoSync: Boolean(parsed.autoSync),
			lastSyncedAt: typeof parsed.lastSyncedAt === 'string' && parsed.lastSyncedAt ? parsed.lastSyncedAt : null,
			lastBackupAt: typeof parsed.lastBackupAt === 'string' && parsed.lastBackupAt ? parsed.lastBackupAt : null,
			github: {
				owner: typeof gh.owner === 'string' ? gh.owner.trim() : '',
				repo: typeof gh.repo === 'string' ? gh.repo.trim() : '',
				branch: typeof gh.branch === 'string' && gh.branch.trim() ? gh.branch.trim() : 'main',
				folder: typeof gh.folder === 'string' ? normalizeVaultPath(gh.folder) : 'character-curio',
			},
		};
	} catch {
		return base;
	}
}

export function writeByosConfig(next: ByosConfig): ByosConfig {
	const clean: ByosConfig = {
		activeProvider: next.activeProvider,
		autoSync: Boolean(next.autoSync),
		lastSyncedAt: next.lastSyncedAt || null,
		lastBackupAt: next.lastBackupAt || null,
		github: {
			owner: String(next.github?.owner || '').trim(),
			repo: String(next.github?.repo || '').trim(),
			branch: String(next.github?.branch || 'main').trim() || 'main',
			folder: normalizeVaultPath(String(next.github?.folder || '')),
		},
	};
	safeLsSet(BYOS_CONFIG_KEY, JSON.stringify(clean));
	return clean;
}

export function recordLastBackup(iso: string = new Date().toISOString()): ByosConfig {
	const cur = readByosConfig();
	return writeByosConfig({ ...cur, lastBackupAt: iso });
}

export function getVaultStatusSummary(hasLocalData = false): VaultStatusSummary {
	const cfg = readByosConfig();
	let label = 'Local Only';
	if (cfg.activeProvider === 'googledrive') label = 'Drive';
	else if (cfg.activeProvider === 'filesystem') label = 'Folder';
	else if (cfg.activeProvider === 'github') label = 'GitHub';

	let backupOverdue = false;
	if (hasLocalData && !cfg.activeProvider) {
		if (!cfg.lastBackupAt) {
			backupOverdue = true;
		} else {
			const ts = Date.parse(cfg.lastBackupAt);
			if (!Number.isFinite(ts) || Date.now() - ts > BACKUP_OVERDUE_MS) {
				backupOverdue = true;
			}
		}
	}
	return {
		connected: cfg.activeProvider !== null,
		provider: cfg.activeProvider,
		label,
		autoSync: cfg.autoSync,
		lastSyncedAt: cfg.lastSyncedAt,
		lastBackupAt: cfg.lastBackupAt,
		backupOverdue,
	};
}

export function getCustomDriveClientId(): string | null {
	const raw = safeLsGet(GDRIVE_CLIENT_ID_KEY);
	return raw && raw.trim() ? raw.trim() : null;
}

export function getDriveClientId(): string {
	return getCustomDriveClientId() || DEFAULT_GDRIVE_CLIENT_ID;
}

export function setDriveClientId(clientId: string): void {
	const trimmed = clientId.trim();
	if (!trimmed) {
		safeLsRemove(GDRIVE_CLIENT_ID_KEY);
		return;
	}
	safeLsSet(GDRIVE_CLIENT_ID_KEY, trimmed);
}

export function clearDriveClientId(): void {
	safeLsRemove(GDRIVE_CLIENT_ID_KEY);
}

export function getDriveToken(): DriveTokenRecord | null {
	const raw = safeLsGet(GDRIVE_TOKEN_KEY);
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as Partial<DriveTokenRecord> | null;
		if (
			parsed &&
			typeof parsed.accessToken === 'string' &&
			parsed.accessToken &&
			typeof parsed.expiresAt === 'number' &&
			parsed.expiresAt > Date.now()
		) {
			return { accessToken: parsed.accessToken, expiresAt: parsed.expiresAt };
		}
		return null;
	} catch {
		return null;
	}
}

export function setDriveToken(token: DriveTokenRecord): void {
	safeLsSet(GDRIVE_TOKEN_KEY, JSON.stringify(token));
}

export function clearDriveToken(): void {
	safeLsRemove(GDRIVE_TOKEN_KEY);
}

export function getGitHubToken(): string | null {
	const raw = safeLsGet(GITHUB_TOKEN_KEY);
	return raw && raw.trim() ? raw.trim() : null;
}

export function setGitHubToken(token: string): void {
	const trimmed = token.trim();
	if (!trimmed) {
		safeLsRemove(GITHUB_TOKEN_KEY);
		return;
	}
	safeLsSet(GITHUB_TOKEN_KEY, trimmed);
}

export function clearGitHubToken(): void {
	safeLsRemove(GITHUB_TOKEN_KEY);
}

function openHandleDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('IndexedDB unavailable'));
			return;
		}
		const req = indexedDB.open(HANDLE_DB_NAME, 1);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
				db.createObjectStore(HANDLE_STORE_NAME);
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error || new Error('Could not open handle store'));
	});
}

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
	try {
		const db = await openHandleDb();
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
			const req = tx.objectStore(HANDLE_STORE_NAME).put(handle, HANDLE_RECORD_KEY);
			req.onsuccess = () => resolve();
			req.onerror = () => reject(req.error || new Error('Failed to store folder handle'));
		});
	} catch {
		// Safe no-op in environments without IDB structured clone support for FileSystemHandle
	}
}

export async function loadDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
	try {
		const db = await openHandleDb();
		return await new Promise<FileSystemDirectoryHandle | null>((resolve) => {
			const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
			const req = tx.objectStore(HANDLE_STORE_NAME).get(HANDLE_RECORD_KEY);
			req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null);
			req.onerror = () => resolve(null);
		});
	} catch {
		return null;
	}
}

export async function clearDirectoryHandle(): Promise<void> {
	try {
		const db = await openHandleDb();
		await new Promise<void>((resolve) => {
			const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
			const req = tx.objectStore(HANDLE_STORE_NAME).delete(HANDLE_RECORD_KEY);
			req.onsuccess = () => resolve();
			req.onerror = () => resolve();
		});
	} catch {
		// Ignore
	}
}

export class MemoryVaultProvider implements StorageProvider {
	readonly id = 'memory-vault';
	readonly kind: StorageProviderKind = 'memory';
	readonly label = 'Memory Vault';
	private files = new Map<string, { content: string; lastModified: number }>();

	async isAvailable(): Promise<boolean> {
		return true;
	}

	async listFiles(): Promise<StorageFileEntry[]> {
		const out: StorageFileEntry[] = [];
		for (const [path, data] of this.files.entries()) {
			out.push({
				path,
				name: path.split('/').pop() || path,
				size: data.content.length,
				lastModified: data.lastModified,
			});
		}
		return out.sort((a, b) => a.path.localeCompare(b.path));
	}

	async readFile(path: string): Promise<string> {
		const norm = normalizeVaultPath(path);
		const found = this.files.get(norm);
		if (!found) throw new Error(`File not found: ${norm}`);
		return found.content;
	}

	async writeFile(path: string, content: string): Promise<void> {
		const norm = normalizeVaultPath(path);
		this.files.set(norm, { content, lastModified: Date.now() });
	}

	async deleteFile(path: string): Promise<void> {
		this.files.delete(normalizeVaultPath(path));
	}
}

type PermissionCapableDirectoryHandle = FileSystemDirectoryHandle & {
	values?: () => AsyncIterable<FileSystemHandle>;
	queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
	requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
};

export class FileSystemVaultProvider implements StorageProvider {
	readonly id = 'filesystem-vault';
	readonly kind: StorageProviderKind = 'filesystem';
	readonly label = 'Local Folder';
	private rootHandle: FileSystemDirectoryHandle | null;

	constructor(rootHandle?: FileSystemDirectoryHandle | null) {
		this.rootHandle = rootHandle ?? null;
	}

	static isSupported(): boolean {
		return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
	}

	async isAvailable(): Promise<boolean> {
		return FileSystemVaultProvider.isSupported() || this.rootHandle !== null;
	}

	getDirectoryName(): string | null {
		return this.rootHandle?.name || null;
	}

	async promptForDirectory(): Promise<FileSystemDirectoryHandle> {
		if (!FileSystemVaultProvider.isSupported()) {
			throw new Error('Local Folder picker is not supported in this browser.');
		}
		const picker = (
			window as unknown as {
				showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
			}
		).showDirectoryPicker;
		const handle = await picker({ mode: 'readwrite' });
		this.rootHandle = handle;
		await saveDirectoryHandle(handle);
		return handle;
	}

	async ensurePermission(promptUser = false): Promise<boolean> {
		if (!this.rootHandle) {
			const stored = await loadDirectoryHandle();
			if (stored) this.rootHandle = stored;
		}
		const handle = this.rootHandle as PermissionCapableDirectoryHandle | null;
		if (!handle) return false;
		if (typeof handle.queryPermission !== 'function') return true;
		const status = await handle.queryPermission({ mode: 'readwrite' });
		if (status === 'granted') return true;
		if (promptUser && typeof handle.requestPermission === 'function') {
			const next = await handle.requestPermission({ mode: 'readwrite' });
			return next === 'granted';
		}
		return false;
	}

	private async resolveParentAndName(
		rawPath: string,
		createDirs: boolean,
	): Promise<{ dir: FileSystemDirectoryHandle; fileName: string }> {
		if (!this.rootHandle) {
			const ok = await this.ensurePermission(false);
			if (!ok || !this.rootHandle) {
				throw new Error('No local folder connected.');
			}
		}
		const parts = normalizeVaultPath(rawPath).split('/').filter(Boolean);
		if (parts.length === 0) throw new Error('Invalid file path');
		let dir = this.rootHandle;
		for (let i = 0; i < parts.length - 1; i++) {
			dir = await dir.getDirectoryHandle(parts[i], { create: createDirs });
		}
		return { dir, fileName: parts[parts.length - 1] };
	}

	private async walkDirectory(
		dir: PermissionCapableDirectoryHandle,
		prefix: string,
		out: StorageFileEntry[],
	): Promise<void> {
		if (typeof dir.values !== 'function') return;
		for await (const entry of dir.values()) {
			const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
			if (entry.kind === 'file') {
				const file = await (entry as FileSystemFileHandle).getFile();
				out.push({
					path: relPath,
					name: entry.name,
					size: file.size,
					lastModified: file.lastModified,
				});
			} else if (entry.kind === 'directory' && (entry.name === 'characters' || entry.name === 'templates')) {
				await this.walkDirectory(entry as PermissionCapableDirectoryHandle, relPath, out);
			}
		}
	}

	async listFiles(): Promise<StorageFileEntry[]> {
		if (!this.rootHandle) {
			const ok = await this.ensurePermission(false);
			if (!ok || !this.rootHandle) {
				throw new Error('Local folder access needs permission.');
			}
		}
		const entries: StorageFileEntry[] = [];
		await this.walkDirectory(this.rootHandle as PermissionCapableDirectoryHandle, '', entries);
		return entries.sort((a, b) => a.path.localeCompare(b.path));
	}

	async readFile(path: string): Promise<string> {
		const { dir, fileName } = await this.resolveParentAndName(path, false);
		const fileHandle = await dir.getFileHandle(fileName);
		const file = await fileHandle.getFile();
		return file.text();
	}

	async writeFile(path: string, content: string): Promise<void> {
		const { dir, fileName } = await this.resolveParentAndName(path, true);
		const fileHandle = await dir.getFileHandle(fileName, { create: true });
		const writable = await fileHandle.createWritable();
		await writable.write(content);
		await writable.close();
	}

	async deleteFile(path: string): Promise<void> {
		try {
			const { dir, fileName } = await this.resolveParentAndName(path, false);
			await dir.removeEntry(fileName);
		} catch (err) {
			const e = err as { name?: string } | null;
			if (e?.name === 'NotFoundError') return;
			throw err;
		}
	}
}

export function loadGisScript(): Promise<void> {
	if (gisLoaderOverride) return gisLoaderOverride();
	if (gisLoadPromise) return gisLoadPromise;
	gisLoadPromise = new Promise<void>((resolve, reject) => {
		if (typeof document === 'undefined') {
			reject(new Error('Google Identity Services requires a browser document.'));
			return;
		}
		if (document.querySelector(`script[src="${GIS_SCRIPT_SRC}"]`)) {
			resolve();
			return;
		}
		const script = document.createElement('script');
		script.src = GIS_SCRIPT_SRC;
		script.async = true;
		script.defer = true;
		script.onload = () => resolve();
		script.onerror = () => {
			gisLoadPromise = null;
			reject(new Error('Failed to load Google Identity Services.'));
		};
		document.head.appendChild(script);
	});
	return gisLoadPromise;
}

interface DriveFileMeta {
	id: string;
	name: string;
	mimeType?: string;
	modifiedTime?: string;
	size?: string;
}

export class GoogleDriveVaultProvider implements StorageProvider {
	readonly id = 'googledrive-vault';
	readonly kind: StorageProviderKind = 'googledrive';
	readonly label = 'Google Drive';

	private memoryToken: DriveTokenRecord | null = null;
	private folderIdCache = new Map<string, string>();
	private fileIdCache = new Map<string, string>();

	async isAvailable(): Promise<boolean> {
		return typeof fetch !== 'undefined';
	}

	private validAccessToken(): string | null {
		for (const candidate of [this.memoryToken, getDriveToken()]) {
			if (candidate && candidate.expiresAt > Date.now()) {
				return candidate.accessToken;
			}
		}
		return null;
	}

	isConnected(): boolean {
		return this.validAccessToken() !== null;
	}

	async connect(customClientId?: string): Promise<void> {
		const trimmed = (customClientId || '').trim();
		if (trimmed) setDriveClientId(trimmed);
		const clientId = trimmed || getDriveClientId();
		await loadGisScript();
		const accounts =
			typeof window !== 'undefined'
				? (window as unknown as { google?: { accounts?: GisAccounts } }).google?.accounts
				: undefined;
		if (!accounts) {
			throw new Error('Google Identity Services did not initialize.');
		}
		await new Promise<void>((resolve, reject) => {
			const tokenClient = accounts.oauth2.initTokenClient({
				client_id: clientId,
				scope: DRIVE_SCOPE,
				callback: (resp: GisTokenResponse) => {
					if (resp.error || !resp.access_token) {
						reject(new Error(resp.error_description || resp.error || 'Google Drive authorization failed.'));
						return;
					}
					const ttlMs = (Number(resp.expires_in) || 3600) * 1000 - TOKEN_SKEW_MS;
					const record: DriveTokenRecord = {
						accessToken: resp.access_token,
						expiresAt: Date.now() + Math.max(30_000, ttlMs),
					};
					this.memoryToken = record;
					setDriveToken(record);
					resolve();
				},
			});
			tokenClient.requestAccessToken({ prompt: '' });
		});
	}

	disconnect(): void {
		this.memoryToken = null;
		this.folderIdCache.clear();
		this.fileIdCache.clear();
		clearDriveToken();
	}

	private async driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
		const token = this.validAccessToken();
		if (!token) {
			throw new Error('Google Drive session expired. Reconnect in Data & Storage.');
		}
		const headers = new Headers(init.headers);
		headers.set('Authorization', `Bearer ${token}`);
		const res = await fetch(url, { ...init, headers });
		if (res.status === 401) {
			this.disconnect();
			throw new Error('Google Drive authorization expired. Reconnect in Data & Storage.');
		}
		if (!res.ok) {
			const body = await res.text().catch(() => '');
			throw new Error(`Google Drive API error (${res.status}): ${body.slice(0, 180) || res.statusText}`);
		}
		return res;
	}

	private async ensureFolder(name: string, parentId?: string): Promise<string> {
		const cacheKey = `${parentId || 'root'}:${name}`;
		const cached = this.folderIdCache.get(cacheKey);
		if (cached) return cached;

		const escapedName = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
		let q = `name='${escapedName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
		if (parentId) q += ` and '${parentId}' in parents`;
		const res = await this.driveFetch(
			`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10`,
		);
		const data = (await res.json()) as { files?: DriveFileMeta[] };
		const existing = data.files?.[0];
		if (existing?.id) {
			this.folderIdCache.set(cacheKey, existing.id);
			return existing.id;
		}

		const createRes = await this.driveFetch('https://www.googleapis.com/drive/v3/files?fields=id', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				name,
				mimeType: 'application/vnd.google-apps.folder',
				...(parentId ? { parents: [parentId] } : {}),
			}),
		});
		const created = (await createRes.json()) as { id: string };
		this.folderIdCache.set(cacheKey, created.id);
		return created.id;
	}

	private async listFolderItems(folderId: string): Promise<DriveFileMeta[]> {
		const q = `'${folderId}' in parents and trashed=false`;
		const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,modifiedTime,size)&pageSize=1000`;
		const res = await this.driveFetch(url);
		const data = (await res.json()) as { files?: DriveFileMeta[] };
		return Array.isArray(data.files) ? data.files : [];
	}

	async listFiles(): Promise<StorageFileEntry[]> {
		const rootId = await this.ensureFolder(DRIVE_ROOT_FOLDER_NAME);
		const rootItems = await this.listFolderItems(rootId);
		const out: StorageFileEntry[] = [];

		for (const item of rootItems) {
			if (item.mimeType === 'application/vnd.google-apps.folder') {
				if (item.name === 'characters' || item.name === 'templates') {
					this.folderIdCache.set(`${rootId}:${item.name}`, item.id);
					const subItems = await this.listFolderItems(item.id);
					for (const sub of subItems) {
						if (sub.mimeType === 'application/vnd.google-apps.folder') continue;
						const path = `${item.name}/${sub.name}`;
						this.fileIdCache.set(path, sub.id);
						out.push({
							path,
							name: sub.name,
							size: sub.size ? Number(sub.size) : undefined,
							lastModified: sub.modifiedTime ? Date.parse(sub.modifiedTime) : undefined,
						});
					}
				}
				continue;
			}
			this.fileIdCache.set(item.name, item.id);
			out.push({
				path: item.name,
				name: item.name,
				size: item.size ? Number(item.size) : undefined,
				lastModified: item.modifiedTime ? Date.parse(item.modifiedTime) : undefined,
			});
		}

		return out.sort((a, b) => a.path.localeCompare(b.path));
	}

	private async findFileId(path: string): Promise<string | null> {
		const norm = normalizeVaultPath(path);
		const cached = this.fileIdCache.get(norm);
		if (cached) return cached;
		const files = await this.listFiles();
		const match = files.find((f) => f.path === norm);
		if (!match) return null;
		return this.fileIdCache.get(norm) || null;
	}

	async readFile(path: string): Promise<string> {
		const id = await this.findFileId(path);
		if (!id) throw new Error(`Drive file not found: ${path}`);
		const res = await this.driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
		return res.text();
	}

	async writeFile(path: string, content: string): Promise<void> {
		const norm = normalizeVaultPath(path);
		const existingId = await this.findFileId(norm);
		if (existingId) {
			await this.driveFetch(
				`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingId)}?uploadType=media`,
				{
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json; charset=utf-8' },
					body: content,
				},
			);
			return;
		}

		const rootId = await this.ensureFolder(DRIVE_ROOT_FOLDER_NAME);
		const parts = norm.split('/');
		let parentId = rootId;
		let fileName = parts[0];
		if (parts.length > 1) {
			parentId = await this.ensureFolder(parts[0], rootId);
			fileName = parts.slice(1).join('_');
		}

		const boundary = 'curio_drive_' + Math.random().toString(36).slice(2, 12);
		const metadata = JSON.stringify({
			name: fileName,
			parents: [parentId],
			mimeType: 'application/json',
		});
		const body =
			`--${boundary}\r\n` +
			`Content-Type: application/json; charset=UTF-8\r\n\r\n` +
			`${metadata}\r\n` +
			`--${boundary}\r\n` +
			`Content-Type: application/json; charset=UTF-8\r\n\r\n` +
			`${content}\r\n` +
			`--${boundary}--`;

		const res = await this.driveFetch(
			'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
			{
				method: 'POST',
				headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
				body,
			},
		);
		const created = (await res.json()) as { id?: string };
		if (created.id) this.fileIdCache.set(norm, created.id);
	}

	async deleteFile(path: string): Promise<void> {
		const norm = normalizeVaultPath(path);
		const id = await this.findFileId(norm);
		if (!id) return;
		await this.driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		});
		this.fileIdCache.delete(norm);
	}
}

function toBase64Utf8(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let bin = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(bin);
}

function fromBase64Utf8(b64: string): string {
	const bin = atob(b64.replace(/\s+/g, ''));
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) {
		bytes[i] = bin.charCodeAt(i);
	}
	return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

interface GitHubContentItem {
	name: string;
	path: string;
	sha: string;
	size?: number;
	type: 'file' | 'dir' | string;
	content?: string;
}

export class GitHubRepoVaultProvider implements StorageProvider {
	readonly id = 'github-vault';
	readonly kind: StorageProviderKind = 'github';
	readonly label = 'GitHub Repo';

	private config: GitHubRepoConfig;
	private tokenOverride: string | null;
	private shaCache = new Map<string, string>();

	constructor(config: GitHubRepoConfig, tokenOverride?: string | null) {
		this.config = {
			owner: config.owner.trim(),
			repo: config.repo.trim(),
			branch: (config.branch || 'main').trim() || 'main',
			folder: normalizeVaultPath(config.folder || ''),
		};
		this.tokenOverride = tokenOverride ?? null;
	}

	async isAvailable(): Promise<boolean> {
		return typeof fetch !== 'undefined';
	}

	private getToken(): string {
		const token = this.tokenOverride || getGitHubToken() || '';
		if (!token) throw new Error('GitHub Personal Access Token is required.');
		return token;
	}

	private repoPath(relPath: string): string {
		const norm = normalizeVaultPath(relPath);
		if (!this.config.folder) return norm;
		return norm ? `${this.config.folder}/${norm}` : this.config.folder;
	}

	private contentsUrl(relPath: string, withRef = false): string {
		const full = this.repoPath(relPath);
		const encodedPath = full
			.split('/')
			.filter(Boolean)
			.map((seg) => encodeURIComponent(seg))
			.join('/');
		const suffix = encodedPath ? `/${encodedPath}` : '';
		const base = `https://api.github.com/repos/${encodeURIComponent(this.config.owner)}/${encodeURIComponent(this.config.repo)}/contents${suffix}`;
		return withRef ? `${base}?ref=${encodeURIComponent(this.config.branch)}` : base;
	}

	private async ghFetch(url: string, init: RequestInit = {}): Promise<Response> {
		if (!this.config.owner || !this.config.repo) {
			throw new Error('Enter GitHub owner and repository name first.');
		}
		const token = this.getToken();
		const headers = new Headers(init.headers);
		headers.set('Authorization', `Bearer ${token}`);
		headers.set('Accept', 'application/vnd.github+json');
		headers.set('X-GitHub-Api-Version', '2022-11-28');
		const res = await fetch(url, { ...init, headers });
		if (res.status === 401 || res.status === 403) {
			throw new Error('GitHub token rejected or missing Contents permission for this repo.');
		}
		return res;
	}

	async verifyRepoAccess(): Promise<void> {
		const token = this.getToken();
		const url = `https://api.github.com/repos/${encodeURIComponent(this.config.owner)}/${encodeURIComponent(this.config.repo)}`;
		const res = await fetch(url, {
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: 'application/vnd.github+json',
				'X-GitHub-Api-Version': '2022-11-28',
			},
		});
		if (!res.ok) {
			throw new Error(`Could not access ${this.config.owner}/${this.config.repo} (${res.status}).`);
		}
	}

	private async listDir(relDir: string): Promise<GitHubContentItem[]> {
		const res = await this.ghFetch(this.contentsUrl(relDir, true));
		if (res.status === 404) return [];
		if (!res.ok) {
			throw new Error(`GitHub list error (${res.status}) for ${relDir || '/'}`);
		}
		const data = (await res.json()) as unknown;
		return Array.isArray(data) ? (data as GitHubContentItem[]) : [];
	}

	async listFiles(): Promise<StorageFileEntry[]> {
		const entries: StorageFileEntry[] = [];
		const rootItems = await this.listDir('');
		for (const item of rootItems) {
			if (item.type === 'file') {
				this.shaCache.set(item.name, item.sha);
				entries.push({ path: item.name, name: item.name, size: item.size });
			} else if (item.type === 'dir' && (item.name === 'characters' || item.name === 'templates')) {
				const subItems = await this.listDir(item.name);
				for (const sub of subItems) {
					if (sub.type !== 'file') continue;
					const relPath = `${item.name}/${sub.name}`;
					this.shaCache.set(relPath, sub.sha);
					entries.push({ path: relPath, name: sub.name, size: sub.size });
				}
			}
		}
		return entries.sort((a, b) => a.path.localeCompare(b.path));
	}

	async readFile(path: string): Promise<string> {
		const norm = normalizeVaultPath(path);
		const res = await this.ghFetch(this.contentsUrl(norm, true));
		if (res.status === 404) throw new Error(`GitHub file not found: ${norm}`);
		if (!res.ok) throw new Error(`GitHub read error (${res.status}) for ${norm}`);
		const data = (await res.json()) as GitHubContentItem;
		if (data.sha) this.shaCache.set(norm, data.sha);
		return fromBase64Utf8(data.content || '');
	}

	private async fetchShaIfExists(norm: string): Promise<string | undefined> {
		const cached = this.shaCache.get(norm);
		if (cached) return cached;
		const res = await this.ghFetch(this.contentsUrl(norm, true));
		if (res.status === 404) return undefined;
		if (!res.ok) return undefined;
		const data = (await res.json()) as GitHubContentItem;
		if (data.sha) this.shaCache.set(norm, data.sha);
		return data.sha;
	}

	async writeFile(path: string, content: string): Promise<void> {
		const norm = normalizeVaultPath(path);
		const sha = await this.fetchShaIfExists(norm);
		const res = await this.ghFetch(this.contentsUrl(norm, false), {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				message: sha ? `Update ${norm}` : `Add ${norm}`,
				content: toBase64Utf8(content),
				branch: this.config.branch,
				...(sha ? { sha } : {}),
			}),
		});
		if (!res.ok) {
			const msg = await res.text().catch(() => '');
			throw new Error(`GitHub write error (${res.status}): ${msg.slice(0, 160)}`);
		}
		const payload = (await res.json()) as { content?: { sha?: string } };
		if (payload.content?.sha) {
			this.shaCache.set(norm, payload.content.sha);
		}
	}

	async deleteFile(path: string): Promise<void> {
		const norm = normalizeVaultPath(path);
		const sha = await this.fetchShaIfExists(norm);
		if (!sha) return;
		const res = await this.ghFetch(this.contentsUrl(norm, false), {
			method: 'DELETE',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				message: `Remove ${norm}`,
				sha,
				branch: this.config.branch,
			}),
		});
		if (!res.ok && res.status !== 404) {
			throw new Error(`GitHub delete error (${res.status}) for ${norm}`);
		}
		this.shaCache.delete(norm);
	}
}

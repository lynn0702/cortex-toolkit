import {
	AlertTriangle,
	BookOpen,
	Check,
	Cloud,
	Download,
	FolderGit2,
	FolderOpen,
	HardDrive,
	RefreshCw,
	Share2,
	Trash2,
	Upload,
	X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import {
	FileSystemVaultProvider,
	clearDirectoryHandle,
	clearDriveToken,
	clearGitHubToken,
	getCustomDriveClientId,
	getDriveClientId,
	getDriveToken,
	getGitHubToken,
	loadDirectoryHandle,
	readByosConfig,
	setDriveClientId,
	setGitHubToken,
	writeByosConfig,
	type ByosConfig,
	type GitHubRepoConfig,
	type StorageProviderKind,
} from '@engine/byos-providers.ts';
import { computeLocalStorageBreakdown, type StorageBreakdownReport, type VaultConflict } from '@engine/byos-sync.ts';
import type { SetPresetEntry } from '@engine/functions.ts';
import type { Character } from '@engine/model.ts';
import { characterCurioStorage } from '@engine/storage.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ModalDialog } from '@/components/ModalDialog.tsx';
import { cn } from '@/lib/utils';

export type StorageHubTab = 'vault' | 'backup' | 'storage';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface StorageHubModalProps {
	open: boolean;
	initialTab?: StorageHubTab;
	characters: Character[];
	customPresets: SetPresetEntry[];
	conflicts: VaultConflict[];
	isSyncing: boolean;
	syncMessage?: string | null;
	onClose: () => void;
	onConfigChanged: () => void;
	onConnectDriveAndSync: (customClientId?: string) => Promise<void>;
	onConnectFolderAndSync: (reconnectOnly?: boolean) => Promise<void>;
	onConnectGitHubAndSync: (config: GitHubRepoConfig, token: string) => Promise<void>;
	onSyncNow: () => Promise<void>;
	onDisconnectVault: () => Promise<void>;
	onResolveConflict: (conflict: VaultConflict, resolution: 'local' | 'remote' | 'both') => Promise<void>;
	onExportAll: () => Promise<void>;
	onShareBackupFile: () => Promise<void>;
	onImportFiles: (files: FileList | File[]) => void;
	onDeleteAll: () => void;
	onOpenCharacter?: (id: string) => void;
	onOpenGuide?: () => void;
}

function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso: string | null): string {
	if (!iso) return 'Never';
	const dt = new Date(iso);
	if (Number.isNaN(dt.getTime())) return 'Never';
	return dt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function providerDisplayName(kind: StorageProviderKind | null): string {
	if (kind === 'googledrive') return 'Google Drive';
	if (kind === 'filesystem') return 'Local Folder';
	if (kind === 'github') return 'GitHub Repo';
	return 'None';
}

function conflictReasonText(reason: VaultConflict['reason']): string {
	if (reason === 'local-modified-remote-deleted') return 'Edited locally, deleted in vault';
	if (reason === 'remote-modified-local-deleted') return 'Edited in vault, deleted locally';
	return 'Edited locally and in vault';
}

export function StorageHubModal({
	open,
	initialTab = 'vault',
	characters,
	customPresets,
	conflicts,
	isSyncing,
	syncMessage,
	onClose,
	onConfigChanged,
	onConnectDriveAndSync,
	onConnectFolderAndSync,
	onConnectGitHubAndSync,
	onSyncNow,
	onDisconnectVault,
	onResolveConflict,
	onExportAll,
	onShareBackupFile,
	onImportFiles,
	onDeleteAll,
	onOpenCharacter,
	onOpenGuide,
}: StorageHubModalProps) {
	const uid = useId();
	const [activeTab, setActiveTab] = useState<StorageHubTab>(initialTab);
	const [config, setConfig] = useState<ByosConfig>(() => readByosConfig());
	const [errorMsg, setErrorMsg] = useState<string | null>(null);
	const [localBusy, setLocalBusy] = useState(false);

	// Google Drive fields
	const [showDriveAdvanced, setShowDriveAdvanced] = useState(false);
	const [driveClientIdDraft, setDriveClientIdDraft] = useState(() => getCustomDriveClientId() || '');

	// Local Folder persisted handle detection
	const [savedFolderName, setSavedFolderName] = useState<string | null>(null);
	const folderPickerSupported = FileSystemVaultProvider.isSupported();

	// GitHub Repo form fields
	const [ghOwner, setGhOwner] = useState(() => config.github.owner);
	const [ghRepo, setGhRepo] = useState(() => config.github.repo);
	const [ghBranch, setGhBranch] = useState(() => config.github.branch || 'main');
	const [ghFolder, setGhFolder] = useState(() => config.github.folder);
	const [ghToken, setGhToken] = useState(() => getGitHubToken() || '');

	// Backup / Import / Delete All states
	const [isDragOver, setIsDragOver] = useState(false);
	const [confirmingDeleteAll, setConfirmingDeleteAll] = useState(false);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		if (!open) return;
		setActiveTab(initialTab);
		const fresh = readByosConfig();
		setConfig(fresh);
		setGhOwner(fresh.github.owner);
		setGhRepo(fresh.github.repo);
		setGhBranch(fresh.github.branch || 'main');
		setGhFolder(fresh.github.folder);
		setGhToken(getGitHubToken() || '');
		setDriveClientIdDraft(getCustomDriveClientId() || '');
		setErrorMsg(null);
		setConfirmingDeleteAll(false);
		void loadDirectoryHandle().then((handle) => {
			setSavedFolderName(handle?.name || null);
		});
	}, [open, initialTab]);

	const refreshConfig = useCallback(() => {
		setConfig(readByosConfig());
		onConfigChanged();
	}, [onConfigChanged]);

	const hasDriveToken = Boolean(getDriveToken());
	const canShareFiles = useMemo(() => {
		if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
		if (typeof navigator.canShare !== 'function') return true;
		try {
			const sample = new File(['{}'], 'backup.json', { type: 'application/json' });
			return navigator.canShare({ files: [sample] });
		} catch {
			return false;
		}
	}, []);

	const breakdown = useMemo<StorageBreakdownReport>(() => {
		if (!open || activeTab !== 'storage') {
			return { totalBytes: 0, presetsBytes: 0, items: [] };
		}
		return computeLocalStorageBreakdown(characters, customPresets);
	}, [open, activeTab, characters, customPresets]);

	function handleToggleAutoSync(nextAuto: boolean) {
		const updated = writeByosConfig({ ...readByosConfig(), autoSync: nextAuto });
		setConfig(updated);
		onConfigChanged();
	}

	async function runAction(fn: () => Promise<void>) {
		setErrorMsg(null);
		setLocalBusy(true);
		try {
			await fn();
			refreshConfig();
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : 'Storage operation failed.');
		} finally {
			setLocalBusy(false);
		}
	}

	function handleDropImport(e: ReactDragEvent<HTMLDivElement>) {
		e.preventDefault();
		e.stopPropagation();
		setIsDragOver(false);
		if (e.dataTransfer?.files?.length) {
			onImportFiles(e.dataTransfer.files);
		}
	}

	const busy = isSyncing || localBusy;
	const presetsNormalizedCount = characterCurioStorage.normalizePresets(customPresets).length;
	const hasAnyLocalData = characters.length > 0 || presetsNormalizedCount > 0;

	return (
		<ModalDialog open={open} label="Data & Storage" dialogClass="modal-storage-hub" onClose={onClose}>
			<button
				type="button"
				className={cn(
					'modal-close inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
					FOCUS_RING,
				)}
				aria-label="Close"
				onClick={(e) => {
					e.preventDefault();
					onClose();
				}}
			>
				<X className="size-5" aria-hidden="true" />
			</button>

			<div className="storage-hub font-ui">
				<header className="storage-hub-header">
					<div className="storage-hub-title-row">
						<HardDrive className="size-5 text-primary" aria-hidden="true" />
						<h2 className="storage-hub-title">Data &amp; Storage</h2>
					</div>
					<div className="storage-hub-tabs" role="tablist" aria-label="Storage sections">
						<button
							id={`${uid}-tab-vault`}
							type="button"
							role="tab"
							aria-selected={activeTab === 'vault'}
							aria-controls={`${uid}-panel-vault`}
							className={cn('storage-hub-tab', FOCUS_RING)}
							onClick={() => setActiveTab('vault')}
						>
							<Cloud className="size-4" aria-hidden="true" />
							<span>Sync Vault</span>
							{conflicts.length > 0 && <Badge variant="destructive">{conflicts.length}</Badge>}
						</button>
						<button
							id={`${uid}-tab-backup`}
							type="button"
							role="tab"
							aria-selected={activeTab === 'backup'}
							aria-controls={`${uid}-panel-backup`}
							className={cn('storage-hub-tab', FOCUS_RING)}
							onClick={() => setActiveTab('backup')}
						>
							<Download className="size-4" aria-hidden="true" />
							<span>Backup &amp; Files</span>
						</button>
						<button
							id={`${uid}-tab-storage`}
							type="button"
							role="tab"
							aria-selected={activeTab === 'storage'}
							aria-controls={`${uid}-panel-storage`}
							className={cn('storage-hub-tab', FOCUS_RING)}
							onClick={() => setActiveTab('storage')}
						>
							<HardDrive className="size-4" aria-hidden="true" />
							<span>Storage</span>
						</button>
					</div>
				</header>

				{errorMsg && (
					<div className="storage-hub-alert is-error" role="alert">
						<AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
						<span>{errorMsg}</span>
					</div>
				)}

				{syncMessage && !errorMsg && (
					<div className="storage-hub-alert is-status" role="status">
						<Check className="size-4 shrink-0" aria-hidden="true" />
						<span>{syncMessage}</span>
					</div>
				)}

				{activeTab === 'vault' && (
					<div
						id={`${uid}-panel-vault`}
						role="tabpanel"
						aria-labelledby={`${uid}-tab-vault`}
						className="storage-hub-panel"
					>
						{onOpenGuide && (
							<div className="storage-hub-guide-row">
								<span className="storage-hub-status-sub">
									Keep characters, templates, presets, feeds, and settings synced across devices.
								</span>
								<Button type="button" variant="outline" size="sm" className={FOCUS_RING} onClick={onOpenGuide}>
									<BookOpen className="size-3.5" aria-hidden="true" />
									<span>Setup &amp; Migration Guide</span>
								</Button>
							</div>
						)}
						{config.activeProvider && (
							<section className="storage-hub-status-card" aria-label="Active vault">
								<div className="storage-hub-status-meta">
									<div className="storage-hub-status-heading">
										<strong>{providerDisplayName(config.activeProvider)}</strong>
										<Badge variant="interactive">Connected</Badge>
									</div>
									<div className="storage-hub-status-sub">Last synced: {formatTimestamp(config.lastSyncedAt)}</div>
									<label className="storage-hub-checkbox">
										<input
											type="checkbox"
											checked={config.autoSync}
											onChange={(e) => handleToggleAutoSync(e.target.checked)}
										/>
										<span>Auto-sync changes</span>
									</label>
								</div>
								<div className="storage-hub-status-actions">
									<Button
										variant="interactive"
										size="sm"
										disabled={busy}
										className={cn(FOCUS_RING)}
										onClick={() => void runAction(() => onSyncNow())}
									>
										<RefreshCw className={cn('size-3.5', busy && 'animate-spin')} aria-hidden="true" />
										<span>{busy ? 'Syncing' : 'Sync Now'}</span>
									</Button>
									<Button
										variant="outline"
										size="sm"
										disabled={busy}
										className={cn(FOCUS_RING)}
										onClick={() =>
											void runAction(async () => {
												clearDriveToken();
												clearGitHubToken();
												await clearDirectoryHandle();
												setSavedFolderName(null);
												await onDisconnectVault();
											})
										}
									>
										<span>Disconnect</span>
									</Button>
								</div>
							</section>
						)}

						{conflicts.length > 0 && (
							<section className="storage-hub-conflicts" aria-label="Sync conflicts">
								<h3 className="storage-hub-section-title">Resolve Conflicts</h3>
								{conflicts.map((conflict) => (
									<div key={conflict.id} className="storage-hub-conflict-card">
										<div className="storage-hub-conflict-info">
											<strong>{conflict.title}</strong>
											<span>{conflictReasonText(conflict.reason)}</span>
										</div>
										<div className="storage-hub-conflict-actions">
											<Button
												variant="outline"
												size="xs"
												disabled={busy}
												className={cn(FOCUS_RING)}
												onClick={() => void runAction(() => onResolveConflict(conflict, 'local'))}
											>
												Keep Local
											</Button>
											<Button
												variant="outline"
												size="xs"
												disabled={busy}
												className={cn(FOCUS_RING)}
												onClick={() => void runAction(() => onResolveConflict(conflict, 'remote'))}
											>
												Keep Remote
											</Button>
											{conflict.localChar && conflict.remoteChar && (
												<Button
													variant="interactive"
													size="xs"
													disabled={busy}
													className={cn(FOCUS_RING)}
													onClick={() => void runAction(() => onResolveConflict(conflict, 'both'))}
												>
													Keep Both
												</Button>
											)}
										</div>
									</div>
								))}
							</section>
						)}

						<div className="storage-hub-providers">
							{/* GOOGLE DRIVE */}
							<section
								className={cn('storage-hub-provider-card', config.activeProvider === 'googledrive' && 'is-active')}
							>
								<div className="storage-hub-provider-head">
									<div className="storage-hub-provider-title">
										<Cloud className="size-4 text-primary" aria-hidden="true" />
										<h3>Google Drive</h3>
									</div>
									{config.activeProvider === 'googledrive' && <Badge variant="secondary">Active</Badge>}
								</div>
								<p className="storage-hub-provider-desc">
									Syncs each sheet and template to a dedicated Character Curio folder using least-privilege file access.
								</p>
								<div className="storage-hub-provider-actions">
									<Button
										variant={config.activeProvider === 'googledrive' && hasDriveToken ? 'outline' : 'default'}
										size="sm"
										disabled={busy}
										className={cn(FOCUS_RING)}
										onClick={() =>
											void runAction(() => {
												if (driveClientIdDraft.trim()) {
													setDriveClientId(driveClientIdDraft.trim());
												}
												return onConnectDriveAndSync(driveClientIdDraft.trim() || undefined);
											})
										}
									>
										<span>
											{config.activeProvider === 'googledrive' && hasDriveToken
												? 'Reconnect Google Drive'
												: 'Connect Google Drive'}
										</span>
									</Button>
									<button
										type="button"
										className={cn('storage-hub-text-link', FOCUS_RING)}
										onClick={() => setShowDriveAdvanced((v) => !v)}
									>
										{showDriveAdvanced ? 'Hide Client ID' : 'Custom Client ID'}
									</button>
								</div>
								{showDriveAdvanced && (
									<div className="storage-hub-field-group">
										<label className="storage-hub-field">
											<span>OAuth Client ID</span>
											<Input
												type="text"
												value={driveClientIdDraft}
												placeholder={getDriveClientId()}
												onChange={(e) => setDriveClientIdDraft(e.target.value)}
											/>
										</label>
									</div>
								)}
							</section>

							{/* LOCAL FOLDER */}
							<section
								className={cn('storage-hub-provider-card', config.activeProvider === 'filesystem' && 'is-active')}
							>
								<div className="storage-hub-provider-head">
									<div className="storage-hub-provider-title">
										<FolderOpen className="size-4 text-primary" aria-hidden="true" />
										<h3>Local Folder</h3>
									</div>
									{config.activeProvider === 'filesystem' && <Badge variant="secondary">Active</Badge>}
								</div>
								<p className="storage-hub-provider-desc">
									{folderPickerSupported
										? 'Writes clean .curio.json files directly into any local, Dropbox, OneDrive, or iCloud folder.'
										: 'Desktop Chrome or Edge required for direct folder mounting. Use Backup & Files on this device.'}
								</p>
								{savedFolderName && <div className="storage-hub-provider-meta">Folder: {savedFolderName}</div>}
								<div className="storage-hub-provider-actions">
									<Button
										variant={config.activeProvider === 'filesystem' ? 'outline' : 'default'}
										size="sm"
										disabled={busy || !folderPickerSupported}
										className={cn(FOCUS_RING)}
										onClick={() => void runAction(() => onConnectFolderAndSync(false))}
									>
										<span>{savedFolderName ? 'Choose Folder' : 'Connect Local Folder'}</span>
									</Button>
									{savedFolderName && folderPickerSupported && (
										<Button
											variant="outline"
											size="sm"
											disabled={busy}
											className={cn(FOCUS_RING)}
											onClick={() => void runAction(() => onConnectFolderAndSync(true))}
										>
											<span>Reconnect Folder</span>
										</Button>
									)}
								</div>
							</section>

							{/* GITHUB REPO */}
							<section className={cn('storage-hub-provider-card', config.activeProvider === 'github' && 'is-active')}>
								<div className="storage-hub-provider-head">
									<div className="storage-hub-provider-title">
										<FolderGit2 className="size-4 text-primary" aria-hidden="true" />
										<h3>GitHub Repo</h3>
									</div>
									{config.activeProvider === 'github' && <Badge variant="secondary">Active</Badge>}
								</div>
								<p className="storage-hub-provider-desc">
									Syncs structured files directly to a personal repository directory using a Fine-Grained PAT.
								</p>
								<div className="storage-hub-github-grid">
									<label className="storage-hub-field">
										<span>Owner</span>
										<Input
											type="text"
											value={ghOwner}
											placeholder="username"
											onChange={(e) => setGhOwner(e.target.value)}
										/>
									</label>
									<label className="storage-hub-field">
										<span>Repository</span>
										<Input
											type="text"
											value={ghRepo}
											placeholder="curio-vault"
											onChange={(e) => setGhRepo(e.target.value)}
										/>
									</label>
									<label className="storage-hub-field">
										<span>Branch</span>
										<Input
											type="text"
											value={ghBranch}
											placeholder="main"
											onChange={(e) => setGhBranch(e.target.value)}
										/>
									</label>
									<label className="storage-hub-field">
										<span>Directory</span>
										<Input
											type="text"
											value={ghFolder}
											placeholder="character-curio"
											onChange={(e) => setGhFolder(e.target.value)}
										/>
									</label>
								</div>
								<label className="storage-hub-field">
									<span>Fine-Grained PAT</span>
									<Input
										type="password"
										value={ghToken}
										autoComplete="off"
										placeholder="github_pat_..."
										onChange={(e) => setGhToken(e.target.value)}
									/>
								</label>
								<div className="storage-hub-provider-actions">
									<Button
										variant={config.activeProvider === 'github' ? 'outline' : 'default'}
										size="sm"
										disabled={busy || !ghOwner.trim() || !ghRepo.trim() || !ghToken.trim()}
										className={cn(FOCUS_RING)}
										onClick={() =>
											void runAction(() => {
												setGitHubToken(ghToken.trim());
												return onConnectGitHubAndSync(
													{
														owner: ghOwner.trim(),
														repo: ghRepo.trim(),
														branch: ghBranch.trim() || 'main',
														folder: ghFolder.trim(),
													},
													ghToken.trim(),
												);
											})
										}
									>
										<span>{config.activeProvider === 'github' ? 'Update GitHub Repo' : 'Connect GitHub Repo'}</span>
									</Button>
								</div>
							</section>
						</div>
					</div>
				)}

				{activeTab === 'backup' && (
					<div
						id={`${uid}-panel-backup`}
						role="tabpanel"
						aria-labelledby={`${uid}-tab-backup`}
						className="storage-hub-panel"
					>
						<div className="storage-hub-backup-summary">
							<div>
								<h3 className="storage-hub-section-title">Full Library Backup</h3>
								<p className="storage-hub-provider-desc">Last backed up: {formatTimestamp(config.lastBackupAt)}</p>
							</div>
							<div className="storage-hub-provider-actions">
								<Button
									variant="default"
									size="sm"
									disabled={!hasAnyLocalData}
									className={cn('roster-button-export', FOCUS_RING)}
									onClick={() => void runAction(() => onExportAll())}
								>
									<Download className="size-4" aria-hidden="true" />
									<span>Export All</span>
								</Button>
								{canShareFiles && (
									<Button
										variant="outline"
										size="sm"
										disabled={!hasAnyLocalData}
										className={cn(FOCUS_RING)}
										onClick={() => void runAction(() => onShareBackupFile())}
									>
										<Share2 className="size-4" aria-hidden="true" />
										<span>Share Backup</span>
									</Button>
								)}
							</div>
						</div>

						<div
							className={cn('storage-hub-dropzone', isDragOver && 'is-drag-over')}
							onDragOver={(e) => {
								e.preventDefault();
								e.stopPropagation();
								setIsDragOver(true);
							}}
							onDragLeave={(e) => {
								e.preventDefault();
								e.stopPropagation();
								setIsDragOver(false);
							}}
							onDrop={handleDropImport}
						>
							<Upload className="size-5 text-primary" aria-hidden="true" />
							<p>Drop .curio.json sheets, templates, or backup bundles here.</p>
							<Button
								variant="outline"
								size="sm"
								className={cn(FOCUS_RING)}
								onClick={() => fileInputRef.current?.click()}
							>
								<span>Choose Files</span>
							</Button>
							<input
								ref={fileInputRef}
								type="file"
								className="sr-only"
								multiple
								accept=".json,.curio.json,.character.curio.json,.template.curio.json,.bundle.curio.json,application/json"
								aria-label="Import backup files"
								onChange={(e) => {
									if (e.target.files?.length) {
										onImportFiles(e.target.files);
									}
									e.target.value = '';
								}}
							/>
						</div>
					</div>
				)}

				{activeTab === 'storage' && (
					<div
						id={`${uid}-panel-storage`}
						role="tabpanel"
						aria-labelledby={`${uid}-tab-storage`}
						className="storage-hub-panel"
					>
						<div className="storage-hub-footprint-bar">
							<div>
								<h3 className="storage-hub-section-title">Local Footprint</h3>
								<p className="storage-hub-provider-desc">
									{characters.length} {characters.length === 1 ? 'curiosity' : 'curiosities'}
									{presetsNormalizedCount > 0 ? `, ${presetsNormalizedCount} presets` : ''}
								</p>
							</div>
							<span className="storage-hub-total-size tabular-nums">{formatBytes(breakdown.totalBytes)}</span>
						</div>

						{breakdown.items.length > 0 && (
							<ul className="storage-hub-size-list" aria-label="Per-sheet storage size">
								{breakdown.items.map((item) => (
									<li key={item.id} className="storage-hub-size-row">
										<div className="storage-hub-size-name">
											{onOpenCharacter ? (
												<button
													type="button"
													className={cn('storage-hub-size-link', FOCUS_RING)}
													onClick={() => {
														onOpenCharacter(item.id);
														onClose();
													}}
												>
													{item.name}
												</button>
											) : (
												<span>{item.name}</span>
											)}
											{item.isTemplate && <Badge variant="secondary">Template</Badge>}
											{item.hasEmbeddedImage && <Badge variant="outline">Embedded Image</Badge>}
										</div>
										<span className="storage-hub-size-bytes tabular-nums">{formatBytes(item.bytes)}</span>
									</li>
								))}
							</ul>
						)}

						{characters.length > 0 && (
							<section className="storage-hub-danger-zone" aria-label="Danger Zone">
								<div className="storage-hub-danger-info">
									<h3>Clear Local Library</h3>
									<p>Removes all locally saved sheets from this browser.</p>
								</div>
								{confirmingDeleteAll ? (
									<div className="storage-hub-provider-actions">
										<Button
											variant="destructive"
											size="sm"
											className={cn(FOCUS_RING)}
											onClick={() => {
												onDeleteAll();
												setConfirmingDeleteAll(false);
												onClose();
											}}
										>
											<Trash2 className="size-4" aria-hidden="true" />
											<span>Confirm Delete ({characters.length})</span>
										</Button>
										<Button
											variant="outline"
											size="sm"
											className={cn(FOCUS_RING)}
											onClick={() => setConfirmingDeleteAll(false)}
										>
											<span>Cancel</span>
										</Button>
									</div>
								) : (
									<Button
										variant="outline"
										size="sm"
										className={cn(
											'text-destructive border-destructive/35 hover:bg-destructive/10 hover:text-destructive',
											FOCUS_RING,
										)}
										onClick={() => setConfirmingDeleteAll(true)}
									>
										<Trash2 className="size-4" aria-hidden="true" />
										<span>Delete All</span>
									</Button>
								)}
							</section>
						)}
					</div>
				)}
			</div>
		</ModalDialog>
	);
}

export default StorageHubModal;

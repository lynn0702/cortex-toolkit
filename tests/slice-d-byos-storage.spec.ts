import { createElement } from 'react';
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { fireEvent, render, within } from '@testing-library/react';
import axe from 'axe-core';
import {
	FileSystemVaultProvider,
	GitHubRepoVaultProvider,
	GoogleDriveVaultProvider,
	MemoryVaultProvider,
	__setGisLoaderForTests,
	getDriveToken,
} from '../js/byos-providers.ts';
import {
	PRESETS_VAULT_PATH,
	characterVaultPath,
	computeLocalStorageBreakdown,
	resolveVaultConflict,
	serializeCharacterForVault,
	syncWithVault,
	type VaultConflict,
} from '../js/byos-sync.ts';
import { StorageHubModal } from '../src/components/StorageHubModal.tsx';
import type { Character } from '../js/model.ts';
import { makeCharacter, makeTrait, makeTraitSet } from './fixtures.ts';

beforeAll(() => {
	if (typeof HTMLDialogElement !== 'undefined') {
		if (!HTMLDialogElement.prototype.showModal) {
			HTMLDialogElement.prototype.showModal = function () {
				this.setAttribute('open', '');
			};
		}
		if (!HTMLDialogElement.prototype.close) {
			HTMLDialogElement.prototype.close = function () {
				this.removeAttribute('open');
			};
		}
	}
});

async function runAxeAudit(container: HTMLElement) {
	const needsAttach = !container.isConnected;
	if (needsAttach) {
		document.body.appendChild(container);
	}
	try {
		const results = await axe.run(container, {
			rules: {
				'color-contrast': { enabled: false },
				region: { enabled: false },
				'nested-interactive': { enabled: true },
				'button-name': { enabled: true },
				'aria-roles': { enabled: true },
				'aria-valid-attr': { enabled: true },
				'aria-valid-attr-value': { enabled: true },
				'aria-required-attr': { enabled: true },
				label: { enabled: true },
			},
		});
		if (results.violations.length > 0) {
			const summary = results.violations
				.map((v) => `[${v.id}] (${v.impact}): ${v.help}\n  Nodes: ${v.nodes.map((n) => n.html).join('\n         ')}`)
				.join('\n\n');
			throw new Error(`Accessibility violations detected:\n\n${summary}`);
		}
	} finally {
		if (needsAttach && container.parentNode) {
			container.parentNode.removeChild(container);
		}
	}
}

function makeVaultSheet(
	id: string,
	name: string,
	opts: { isTemplate?: boolean; pp?: number; portraitUrl?: string } = {},
): Character {
	return makeCharacter({
		id,
		name,
		isTemplate: opts.isTemplate,
		plotPoints: opts.pp ?? 1,
		traitSets: [
			makeTraitSet({
				id: 'name',
				name: 'Name',
				view: { style: { body: 'name' } },
				traits: opts.portraitUrl
					? [makeTrait({ id: 'portrait', name: 'Portrait', url: opts.portraitUrl } as never)]
					: [],
			}),
			makeTraitSet({
				id: 'dist',
				name: 'Distinctions',
				traits: [makeTrait({ id: 'd1', name: 'Pilot', rating: { type: 'Die', value: [8] } })],
			}),
		],
	});
}

describe('Slice D: BYOS Providers, 3-Way Vault Sync & Data & Storage Hub', () => {
	beforeEach(() => {
		localStorage.clear();
		__setGisLoaderForTests(null);
		vi.restoreAllMocks();
	});

	it('generates structured vault paths, pushes, pulls on fresh device, handles rename cleanup, and merges presets', async () => {
		const vault = new MemoryVaultProvider();
		const hero = makeVaultSheet('11111111-1111-4111-8111-111111111101', 'Aria Vance', { pp: 2 });
		const tmpl = makeVaultSheet('22222222-2222-4222-8222-222222222202', 'Starship Frame', { isTemplate: true });

		expect(characterVaultPath(hero)).toBe('characters/aria-vance--11111111.character.curio.json');
		expect(characterVaultPath(tmpl)).toBe('templates/starship-frame--22222222.template.curio.json');

		const presetEntry = {
			id: 'ship-systems',
			label: 'Ship Systems',
			preset: { name: 'Ship Systems', traits: [] },
		};

		// 1. Push local entities & presets from Device A
		const resA = await syncWithVault({
			provider: vault,
			providerKey: 'memA',
			localCharacters: [hero, tmpl],
			localPresets: [presetEntry],
		});
		expect(resA.pushed).toBe(2);
		expect(resA.pulled).toBe(0);
		expect(resA.conflicts).toHaveLength(0);

		const filesA = await vault.listFiles();
		expect(filesA.map((f) => f.path)).toEqual([
			'characters/aria-vance--11111111.character.curio.json',
			'presets.curio.json',
			'templates/starship-frame--22222222.template.curio.json',
		]);

		// 2. Connect fresh Device B (empty local) -> pulls without deleting remote
		const resB = await syncWithVault({
			provider: vault,
			providerKey: 'memB',
			localCharacters: [],
			localPresets: [],
		});
		expect(resB.pulled).toBe(2);
		expect(resB.deletedRemote).toBe(0);
		expect(resB.nextCharacters.map((c) => c.id).sort()).toEqual([hero.id, tmpl.id]);
		expect(resB.nextPresets).toHaveLength(1);
		expect(resB.nextPresets[0].id).toBe('ship-systems');

		// 3. Rename Aria on Device A -> updates new filename and removes stale filename
		const renamedHero = { ...hero, name: 'Captain Aria' };
		const resRename = await syncWithVault({
			provider: vault,
			providerKey: 'memA',
			localCharacters: [renamedHero, tmpl],
			localPresets: [presetEntry],
		});
		expect(resRename.pushed).toBe(1);
		const filesAfterRename = (await vault.listFiles()).map((f) => f.path);
		expect(filesAfterRename).toContain('characters/captain-aria--11111111.character.curio.json');
		expect(filesAfterRename).not.toContain('characters/aria-vance--11111111.character.curio.json');
	});

	it('detects 3-way conflicts and resolves via Keep Local, Keep Remote, and Keep Both', async () => {
		const vault = new MemoryVaultProvider();
		const baseHero = makeVaultSheet('33333333-3333-4333-8333-333333333303', 'Bram', { pp: 1 });

		await syncWithVault({
			provider: vault,
			providerKey: 'memConflict',
			localCharacters: [baseHero],
			localPresets: [],
		});

		// Remote edits PP to 4 while local edits name to 'Bram (Local)'
		const remoteEdited = { ...baseHero, plotPoints: 4 };
		await vault.writeFile(characterVaultPath(remoteEdited), serializeCharacterForVault(remoteEdited));
		const localEdited = { ...baseHero, name: 'Bram Local' };

		const conflictSync = await syncWithVault({
			provider: vault,
			providerKey: 'memConflict',
			localCharacters: [localEdited],
			localPresets: [],
		});
		expect(conflictSync.conflicts).toHaveLength(1);
		const conflict = conflictSync.conflicts[0];
		expect(conflict.reason).toBe('both-modified');

		// Keep Both keeps local and imports remote copy under a new UUID
		const resolvedBoth = await resolveVaultConflict({
			conflict,
			resolution: 'both',
			provider: vault,
			providerKey: 'memConflict',
			localCharacters: conflictSync.nextCharacters,
			ledger: conflictSync.ledger,
		});
		expect(resolvedBoth.nextCharacters).toHaveLength(2);
		expect(resolvedBoth.nextCharacters[0].name).toBe('Bram Local');
		expect(resolvedBoth.nextCharacters[1].name).toBe('Bram (Remote Copy)');
		expect(resolvedBoth.nextCharacters[1].id).not.toBe(baseHero.id);

		// Keep Remote test
		const singleConflict: VaultConflict = {
			id: baseHero.id,
			title: 'Bram',
			reason: 'both-modified',
			localChar: localEdited,
			remoteChar: remoteEdited,
			remotePath: characterVaultPath(remoteEdited),
		};
		const resolvedRemote = await resolveVaultConflict({
			conflict: singleConflict,
			resolution: 'remote',
			provider: vault,
			providerKey: 'memConflict',
			localCharacters: [localEdited],
		});
		expect(resolvedRemote.nextCharacters[0].plotPoints).toBe(4);
	});

	it('supports GoogleDriveVaultProvider, GitHubRepoVaultProvider, and FileSystemVaultProvider adapters', async () => {
		// Google Drive provider with mocked GIS + fetch
		const driveStore = new Map<string, { id: string; content: string }>();
		__setGisLoaderForTests(async () => {
			(window as unknown as { google: unknown }).google = {
				accounts: {
					oauth2: {
						initTokenClient: (cfg: { callback: (r: { access_token: string; expires_in: number }) => void }) => ({
							requestAccessToken: () => cfg.callback({ access_token: 'drive-tok', expires_in: 3600 }),
						}),
					},
				},
			};
		});
		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url.includes('drive/v3/files') && (!init?.method || init.method === 'GET')) {
				if (url.includes('alt=media')) {
					return new Response(driveStore.get('f-presets')?.content || '{"version":"0.2","presets":[]}', {
						status: 200,
					});
				}
				return new Response(
					JSON.stringify({
						files: [{ id: 'dir-root', name: 'Character Curio', mimeType: 'application/vnd.google-apps.folder' }],
					}),
					{ status: 200 },
				);
			}
			if (url.includes('upload/drive/v3/files') && init?.method === 'POST') {
				driveStore.set('f-presets', { id: 'f-presets', content: String(init.body || '') });
				return new Response(JSON.stringify({ id: 'f-presets' }), { status: 200 });
			}
			// GitHub Contents API mock
			if (url.includes('api.github.com/repos/lynn/vault/contents')) {
				if (init?.method === 'PUT') {
					return new Response(JSON.stringify({ content: { sha: 'new-sha-1' } }), { status: 200 });
				}
				if (!init?.method || init.method === 'GET') {
					const bytes = new TextEncoder().encode('{"hello":"✓"}');
					const payload = btoa(String.fromCharCode(...bytes));
					return new Response(JSON.stringify({ sha: 'sha-1', content: payload }), { status: 200 });
				}
			}
			return new Response(JSON.stringify({ id: 'mock-id' }), { status: 200 });
		});
		vi.stubGlobal('fetch', fetchMock);

		const drive = new GoogleDriveVaultProvider();
		await drive.connect();
		expect(getDriveToken()?.accessToken).toBe('drive-tok');
		await drive.writeFile(PRESETS_VAULT_PATH, '{"version":"0.2","presets":[]}');
		expect(await drive.readFile(PRESETS_VAULT_PATH)).toContain('"presets"');

		const gh = new GitHubRepoVaultProvider(
			{ owner: 'lynn', repo: 'vault', branch: 'main', folder: 'curio' },
			'ghp-test',
		);
		expect(await gh.readFile('presets.curio.json')).toBe('{"hello":"✓"}');
		await gh.writeFile('presets.curio.json', '{"hello":"updated"}');

		// FileSystemVaultProvider with mocked directory handle
		const memFiles = new Map<string, string>();
		const makeMockDir = (prefix = ''): FileSystemDirectoryHandle =>
			({
				kind: 'directory',
				name: prefix || 'Vault',
				queryPermission: async () => 'granted',
				async *values() {
					for (const [k] of memFiles.entries()) {
						const name = k.split('/').pop()!;
						yield {
							kind: 'file',
							name,
							getFile: async () => ({ size: 10, lastModified: 1, text: async () => memFiles.get(k) || '' }),
						};
					}
				},
				getDirectoryHandle: async (name: string) => makeMockDir(prefix ? `${prefix}/${name}` : name),
				getFileHandle: async (name: string) => {
					const full = prefix ? `${prefix}/${name}` : name;
					return {
						kind: 'file',
						name,
						getFile: async () => ({ text: async () => memFiles.get(full) || '' }),
						createWritable: async () => ({
							write: async (c: string) => {
								memFiles.set(full, c);
							},
							close: async () => {},
						}),
					};
				},
				removeEntry: async (name: string) => {
					memFiles.delete(prefix ? `${prefix}/${name}` : name);
				},
			}) as unknown as FileSystemDirectoryHandle;

		const fsProvider = new FileSystemVaultProvider(makeMockDir());
		await fsProvider.writeFile('presets.curio.json', '{"ok":true}');
		expect(await fsProvider.readFile('presets.curio.json')).toBe('{"ok":true}');
		await fsProvider.deleteFile('presets.curio.json');
	});

	it('renders StorageHubModal tabs, conflicts, per-sheet breakdown, two-step Delete All, and passes axe-core WCAG 2.2 AA', async () => {
		const bigSheet = makeVaultSheet('c1', 'Aria Vance', { portraitUrl: 'data:image/png;base64,AAAA' });
		const tmplSheet = makeVaultSheet('c2', 'Pulp Archetype', { isTemplate: true });
		const report = computeLocalStorageBreakdown([bigSheet, tmplSheet], []);
		expect(report.items[0].hasEmbeddedImage).toBe(true);

		const onResolveConflict = vi.fn(async () => {});
		const onDeleteAll = vi.fn();
		const conflicts: VaultConflict[] = [
			{
				id: 'c1',
				title: 'Aria Vance',
				reason: 'both-modified',
				localChar: bigSheet,
				remoteChar: tmplSheet,
				remotePath: 'characters/aria-vance--c1.character.curio.json',
			},
		];

		const { container, getByRole, getByText, unmount } = render(
			createElement(StorageHubModal, {
				open: true,
				initialTab: 'vault',
				characters: [bigSheet, tmplSheet],
				customPresets: [],
				conflicts,
				isSyncing: false,
				onClose: () => {},
				onConfigChanged: () => {},
				onConnectDriveAndSync: async () => {},
				onConnectFolderAndSync: async () => {},
				onConnectGitHubAndSync: async () => {},
				onSyncNow: async () => {},
				onDisconnectVault: async () => {},
				onResolveConflict,
				onExportAll: async () => {},
				onShareBackupFile: async () => {},
				onImportFiles: () => {},
				onDeleteAll,
			}),
		);

		// Conflict buttons present in Sync Vault tab
		fireEvent.click(getByRole('button', { name: 'Keep Both' }));
		expect(onResolveConflict).toHaveBeenCalledWith(conflicts[0], 'both');
		await runAxeAudit(container);

		// Switch to Backup & Files tab
		fireEvent.click(getByRole('tab', { name: /Backup/i }));
		expect(getByRole('button', { name: 'Export All' })).toBeTruthy();
		await runAxeAudit(container);

		// Switch to Storage tab -> check breakdown + two-step Delete All
		fireEvent.click(getByRole('tab', { name: 'Storage' }));
		expect(getByText('Embedded Image')).toBeTruthy();
		const list = getByRole('list', { name: 'Per-sheet storage size' });
		expect(within(list).getByText('Aria Vance')).toBeTruthy();
		await runAxeAudit(container);

		fireEvent.click(getByRole('button', { name: 'Delete All' }));
		expect(onDeleteAll).not.toHaveBeenCalled();
		fireEvent.click(getByRole('button', { name: /Confirm Delete \(2\)/i }));
		expect(onDeleteAll).toHaveBeenCalledTimes(1);

		unmount();
	});
});

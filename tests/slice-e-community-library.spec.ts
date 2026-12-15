import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryVaultProvider } from '../js/byos-providers.ts';
import { SETTINGS_VAULT_PATH, clearSyncLedger, syncWithVault } from '../js/byos-sync.ts';
import { characterCurioFunctions } from '../js/functions.ts';
import {
	MAX_CATALOG_BYTES,
	buildTemplateLaunchUrl,
	fetchCommunityCatalog,
	fetchCommunityTemplate,
	normalizeExternalCurioUrl,
	parseCommunityCatalog,
	refreshCommunityFeed,
	removeCommunityFeed,
	resolveCatalogEntryUrl,
	subscribeCommunityFeed,
} from '../js/community-catalog.ts';
import { fetchExternalShareUrl, parseShareHashRoute } from '../js/share.ts';
import { extractPortableSettings, mergePortableSettings, normalizePortableSettings } from '../js/portable-settings.ts';
import { type SheetTemplate } from '../js/model.ts';
import { AboutGuidePage } from '../src/components/AboutGuidePage.tsx';
import Roster from '../src/components/Roster.tsx';
import { ToastProvider } from '../src/hooks/useToast.tsx';

type GlobalWithLibrary = typeof globalThis & { characterCurioLibraryTemplates?: SheetTemplate[] };

const VALID_REMOTE_TEMPLATE = {
	id: 'skyline-courier',
	version: 1,
	character: {
		schema: '0.2',
		id: 'skyline-courier',
		description: 'Fast rooftop parkour sheet',
		view: {
			listing: {
				title: 'Skyline Courier',
				subtitle: 'Rooftop Runner Pack',
				genre: 'Urban Action',
			},
		},
		sets: {
			Name: {
				view: { layoutStyle: 'name', order: 0 },
				traits: { Runner: {} },
			},
			Distinctions: {
				view: { layoutStyle: 'list', order: 1 },
				traits: {
					Lightweight: { dice: ['d8'] },
				},
			},
		},
	},
};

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

beforeEach(() => {
	localStorage.clear();
	vi.restoreAllMocks();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('Slice E: Community Catalog Engine & URL Validation', () => {
	it('normalizes HTTPS URLs and GitHub blob URLs while rejecting unsafe schemes', () => {
		expect(
			normalizeExternalCurioUrl('https://github.com/lynn0702/hacks/blob/main/templates/courier.template.curio.json'),
		).toBe('https://raw.githubusercontent.com/lynn0702/hacks/main/templates/courier.template.curio.json');
		expect(normalizeExternalCurioUrl('https://community.example.test/catalog.json')).toBe(
			'https://community.example.test/catalog.json',
		);
		expect(normalizeExternalCurioUrl('http://localhost:5174/tpl.json')).toBe('http://localhost:5174/tpl.json');
		expect(normalizeExternalCurioUrl('http://insecure.example.test/tpl.json')).toBeNull();
		expect(normalizeExternalCurioUrl('javascript:alert(1)')).toBeNull();
	});

	it('resolves relative entry paths and drops invalid or unsafe catalog entries', () => {
		const catalogUrl = 'https://community.example.test/hacks/catalog.json';
		expect(resolveCatalogEntryUrl('./templates/courier.template.curio.json', catalogUrl)).toBe(
			'https://community.example.test/hacks/templates/courier.template.curio.json',
		);

		const feed = parseCommunityCatalog(
			{
				title: 'Cortex Hacks Index',
				homepage: 'https://community.example.test/hacks',
				templates: [
					{
						id: 'skyline-courier',
						title: 'Skyline Courier',
						subtitle: 'Rooftop Runner Pack',
						genre: 'Urban Action',
						author: 'KaelriFan',
						url: './templates/courier.template.curio.json',
						sourceUrl: 'javascript:alert(1)',
						heroImage: './images/courier.webp',
						traitSets: ['Name', 'Distinctions'],
						tags: ['urban', 'fast'],
					},
					{
						id: 'bad-http',
						title: 'Insecure Sheet',
						url: 'http://evil.example.test/bad.json',
					},
					{
						id: 'missing-title',
						title: '   ',
						url: './templates/empty.json',
					},
				],
			},
			catalogUrl,
		);

		expect(feed.title).toBe('Cortex Hacks Index');
		expect(feed.homepage).toBe('https://community.example.test/hacks');
		expect(feed.entries).toHaveLength(1);
		expect(feed.entries[0].url).toBe('https://community.example.test/hacks/templates/courier.template.curio.json');
		expect(feed.entries[0].heroImage).toBe('https://community.example.test/hacks/images/courier.webp');
		expect(feed.entries[0].sourceUrl).toBeUndefined();
		expect(feed.entries[0].traitSetNames).toEqual(['Name', 'Distinctions']);
	});

	it('enforces MAX_CATALOG_BYTES and validates fetched 0.2 templates against 0.1 rejection', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				if (url.includes('oversize')) {
					return { ok: true, status: 200, text: async () => 'x'.repeat(MAX_CATALOG_BYTES + 32) };
				}
				if (url.includes('legacy')) {
					return { ok: true, status: 200, text: async () => JSON.stringify({ schema: '0.1', name: 'Old' }) };
				}
				return { ok: true, status: 200, text: async () => JSON.stringify(VALID_REMOTE_TEMPLATE) };
			}),
		);

		await expect(fetchCommunityCatalog('https://community.example.test/oversize.json')).rejects.toThrow(
			/exceeds maximum allowed size/i,
		);
		await expect(fetchCommunityTemplate('https://community.example.test/legacy.json')).rejects.toThrow(
			characterCurioFunctions.INVALID_FILE_MESSAGE,
		);
		const valid = await fetchCommunityTemplate('https://community.example.test/courier.template.curio.json');
		expect(valid.kind).toBe('template');
		expect(valid.title).toBe('Skyline Courier');
	});

	it('subscribes, preserves offline cache on refresh failure, removes feeds, and builds launch URLs', async () => {
		let failRefresh = false;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				if (failRefresh) {
					return { ok: false, status: 503, text: async () => 'Service unavailable' };
				}
				return {
					ok: true,
					status: 200,
					text: async () =>
						JSON.stringify({
							title: 'Community Index',
							templates: [
								{
									id: 'skyline-courier',
									title: 'Skyline Courier',
									url: './courier.template.curio.json',
								},
							],
						}),
				};
			}),
		);

		const sub = await subscribeCommunityFeed('https://community.example.test/catalog.json', []);
		expect(sub.feeds).toHaveLength(1);
		expect(localStorage.getItem('characterCurioCommunityFeeds')).toBeNull();

		failRefresh = true;
		const failedRefresh = await refreshCommunityFeed(sub.feed.id, sub.feeds);
		expect(failedRefresh.feed?.lastError).toMatch(/503/);
		expect(failedRefresh.feed?.entries).toHaveLength(1);

		const remaining = removeCommunityFeed(sub.feed.id, failedRefresh.feeds);
		expect(remaining).toHaveLength(0);

		expect(buildTemplateLaunchUrl('eidolon-alpha', null, 'https://curio.emberlite.net')).toBe(
			'https://curio.emberlite.net/#/new/eidolon-alpha',
		);
		expect(
			buildTemplateLaunchUrl(
				'skyline-courier',
				'https://community.example.test/courier.template.curio.json',
				'https://curio.emberlite.net/',
			),
		).toBe(
			'https://curio.emberlite.net/#/import-url?url=https%3A%2F%2Fcommunity.example.test%2Fcourier.template.curio.json',
		);
	});
});

describe('Slice E: Hash Routing (#/new/<id>) & GitHub URL Normalization', () => {
	it('parses #/new/<template-id> and ?create=1 while rejecting traversal patterns', () => {
		expect(parseShareHashRoute('#/new/eidolon-alpha')).toEqual({
			type: 'new-template',
			templateId: 'eidolon-alpha',
		});
		expect(parseShareHashRoute('#/new/eidolon-alpha?create=1')).toEqual({
			type: 'new-template',
			templateId: 'eidolon-alpha',
			directCreate: true,
		});
		expect(parseShareHashRoute('#/new/eidolon-alpha?mode=create')).toEqual({
			type: 'new-template',
			templateId: 'eidolon-alpha',
			directCreate: true,
		});
		expect(parseShareHashRoute('#/new/../secret')).toBeNull();
		expect(parseShareHashRoute('#/new/a/b')).toBeNull();
		expect(parseShareHashRoute('#/new/%3Cscript%3E')).toBeNull();
	});

	it('normalizes GitHub blob URLs when fetching via fetchExternalShareUrl', async () => {
		const fetchMock = vi.fn(async () => ({
			ok: true,
			status: 200,
			text: async () => JSON.stringify(VALID_REMOTE_TEMPLATE),
		}));
		vi.stubGlobal('fetch', fetchMock);

		await fetchExternalShareUrl('https://github.com/lynn0702/hacks/blob/main/courier.template.curio.json');
		expect(fetchMock).toHaveBeenCalledWith(
			'https://raw.githubusercontent.com/lynn0702/hacks/main/courier.template.curio.json',
			expect.objectContaining({ headers: { Accept: 'application/json' } }),
		);
	});
});

describe('Slice E: Roster Library Modal (From URL, Feeds, Launch Link, Axe)', () => {
	const mockBuiltin: SheetTemplate[] = [
		{
			id: 'eidolon-alpha',
			character: {
				schema: '0.2',
				id: 'eidolon-alpha',
				name: 'Eidolon Alpha',
				view: {
					listing: {
						title: 'Eidolon Alpha',
						genre: 'Cyberpunk',
						description: 'Official Cortex Prime setting',
					},
				},
				traitSets: [],
			},
		} as unknown as SheetTemplate,
	];

	beforeEach(() => {
		(window as GlobalWithLibrary).characterCurioLibraryTemplates = mockBuiltin;
		(globalThis as GlobalWithLibrary).characterCurioLibraryTemplates = mockBuiltin;
	});

	it('supports From URL import, Community feed subscription, preview launch, Link copy, feed removal, and 0 axe violations', async () => {
		const clipboardWrite = vi.fn(async () => undefined);
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText: clipboardWrite },
			configurable: true,
		});

		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				if (url.endsWith('/catalog.json')) {
					return {
						ok: true,
						status: 200,
						text: async () =>
							JSON.stringify({
								title: 'Cortex Hacks',
								templates: [
									{
										id: 'skyline-courier',
										title: 'Skyline Courier',
										genre: 'Urban Action',
										author: 'KaelriFan',
										url: './skyline-courier.template.curio.json',
										traitSets: ['Name', 'Distinctions'],
									},
								],
							}),
					};
				}
				return {
					ok: true,
					status: 200,
					text: async () => JSON.stringify(VALID_REMOTE_TEMPLATE),
				};
			}),
		);

		const onPreviewTemplate = vi.fn();
		const onImportFromUrl = vi.fn(async () => true);

		const { container, unmount } = render(
			createElement(
				ToastProvider,
				null,
				createElement(Roster, {
					characters: [],
					onPreviewTemplate,
					onImportFromUrl,
				}),
			),
		);

		// Open Library
		fireEvent.click(container.querySelector('.roster-button-library') as HTMLButtonElement);
		const dialog = await waitFor(() => container.querySelector('dialog.modal.modal-library') as HTMLElement);
		expect(dialog).not.toBeNull();

		// Test Link copy on built-in template
		const linkBtns = within(dialog).getAllByRole('button', { name: /^Link$/i });
		await act(async () => {
			fireEvent.click(linkBtns[0]);
		});
		await waitFor(() => {
			expect(clipboardWrite).toHaveBeenCalledWith(expect.stringMatching(/#\/new\/[a-z0-9-]+$/));
		});

		// Re-open or ensure Feeds drawer works
		fireEvent.click(within(dialog).getByRole('button', { name: /^Feeds$/i }));
		const feedInput = within(dialog).getByLabelText('Catalog feed URL');
		fireEvent.change(feedInput, { target: { value: 'https://community.example.test/catalog.json' } });
		await act(async () => {
			fireEvent.click(within(dialog).getByRole('button', { name: /^Add$/i }));
		});

		await waitFor(() => {
			expect(within(dialog).getByRole('button', { name: /Community/i })).toBeTruthy();
			expect(within(dialog).getByText('Skyline Courier')).toBeTruthy();
		});

		// Audit Library modal with Feeds drawer & Community cards rendered
		await runAxeAudit(dialog);

		// Preview community entry validates schema 0.2 and fires callback
		await act(async () => {
			fireEvent.click(within(dialog).getByRole('button', { name: /^Preview$/i }));
		});
		await waitFor(() => {
			expect(onPreviewTemplate).toHaveBeenCalledWith(
				expect.objectContaining({
					character: expect.objectContaining({
						id: 'skyline-courier',
					}),
				}),
			);
		});

		// Re-open Library and test From URL drawer -> calls onImportFromUrl with normalized raw URL
		fireEvent.click(container.querySelector('.roster-button-library') as HTMLButtonElement);
		const reopened = await waitFor(() => container.querySelector('dialog.modal.modal-library') as HTMLElement);
		fireEvent.click(within(reopened).getByRole('button', { name: /^From URL$/i }));
		const urlInput = within(reopened).getByLabelText('Template or curiosity URL');
		fireEvent.change(urlInput, {
			target: { value: 'https://github.com/lynn0702/hacks/blob/main/courier.template.curio.json' },
		});
		await act(async () => {
			fireEvent.click(within(reopened).getByRole('button', { name: /^Load$/i }));
		});
		await waitFor(() => {
			expect(onImportFromUrl).toHaveBeenCalledWith(
				'https://raw.githubusercontent.com/lynn0702/hacks/main/courier.template.curio.json',
			);
		});

		// Re-open Library and remove the feed
		fireEvent.click(container.querySelector('.roster-button-library') as HTMLButtonElement);
		const reopenedForRemove = await waitFor(() => container.querySelector('dialog.modal.modal-library') as HTMLElement);
		fireEvent.click(within(reopenedForRemove).getByRole('button', { name: /Feeds/i }));
		await act(async () => {
			fireEvent.click(within(reopenedForRemove).getByRole('button', { name: 'Remove Cortex Hacks' }));
		});
		await waitFor(() => {
			expect(within(reopenedForRemove).queryByText('Skyline Courier')).toBeNull();
		});

		unmount();
	});
});

describe('Slice E: Portable IndexedDB Settings, Vault Sync & AboutGuidePage', () => {
	it('normalizes and merges portable settings while stripping unknown/secret keys', () => {
		const cleaned = normalizePortableSettings({
			rosterGroupBy: 'tag',
			playPillars: true,
			combineSeparate: false,
			githubToken: 'ghp_secret_must_not_leak',
			byosConfig: { activeProvider: 'github' },
			communityFeeds: [
				{
					id: 'feed_1',
					url: 'https://community.example.test/catalog.json',
					title: 'Feed One',
					addedAt: '2026-12-15T10:00:00Z',
					entries: [
						{
							id: 'tpl-1',
							title: 'Courier',
							url: 'https://community.example.test/courier.template.curio.json',
							feedId: 'feed_1',
							feedTitle: 'Feed One',
						},
					],
				},
			],
		});
		expect(Object.keys(cleaned)).not.toContain('githubToken');
		expect(Object.keys(cleaned)).not.toContain('byosConfig');
		expect(cleaned.rosterGroupBy).toBe('tag');
		expect(cleaned.communityFeeds).toHaveLength(1);

		const prefs = {
			version: 1,
			global: {
				rosterGroupBy: 'game',
				playPillars: true,
				combineSeparate: true,
				githubToken: 'secret',
			},
			characters: {},
		};
		expect(extractPortableSettings(prefs)).toEqual({
			rosterGroupBy: 'game',
			playPillars: true,
			combineSeparate: true,
		});

		const merged = mergePortableSettings(
			cleaned,
			{
				rosterGroupBy: 'game',
				communityFeeds: [
					{
						id: 'feed_2',
						url: 'https://second.example.test/catalog.json',
						title: 'Feed Two',
						addedAt: '2026-12-15T11:00:00Z',
						entries: [],
					},
				],
			},
			true,
		);
		expect(merged.rosterGroupBy).toBe('game');
		expect(merged.playPillars).toBe(true);
		expect(merged.communityFeeds?.map((f) => f.id)).toEqual(['feed_1', 'feed_2']);
	});

	it('syncs settings.curio.json across devices via syncWithVault and merges feeds cleanly', async () => {
		clearSyncLedger('mem-settings-a');
		clearSyncLedger('mem-settings-b');
		const vault = new MemoryVaultProvider();
		const feedA = {
			id: 'feed_a',
			url: 'https://a.example.test/catalog.json',
			title: 'Feed A',
			addedAt: '2026-12-15T10:00:00Z',
			entries: [],
		};

		const pushRes = await syncWithVault({
			provider: vault,
			providerKey: 'mem-settings-a',
			localCharacters: [],
			localPresets: [],
			localSettings: {
				rosterGroupBy: 'game',
				playPillars: true,
				combineSeparate: true,
				communityFeeds: [feedA],
			},
		});
		expect(pushRes.ledger.settingsHash).toBeTruthy();
		const storedFiles = await vault.listFiles();
		expect(storedFiles.some((f) => f.path === SETTINGS_VAULT_PATH)).toBe(true);

		// Fresh Device B connects and pulls Device A's portable settings automatically
		const pullRes = await syncWithVault({
			provider: vault,
			providerKey: 'mem-settings-b',
			localCharacters: [],
			localPresets: [],
			localSettings: {},
		});
		expect(pullRes.settingsChanged).toBe(true);
		expect(pullRes.nextSettings.rosterGroupBy).toBe('game');
		expect(pullRes.nextSettings.playPillars).toBe(true);
		expect(pullRes.nextSettings.combineSeparate).toBe(true);
		expect(pullRes.nextSettings.communityFeeds?.map((f) => f.id)).toEqual(['feed_a']);
	});

	it('renders AboutGuidePage migration steps, GitHub guide, actions, and passes axe-core WCAG 2.2 AA', async () => {
		const onOpenStorageHub = vi.fn();
		const onBackToRoster = vi.fn();
		const { container, getByRole, getByText, unmount } = render(
			createElement(AboutGuidePage, {
				year: 2026,
				focusGuide: false,
				onOpenStorageHub,
				onBackToRoster,
			}),
		);

		expect(getByText('Sync, Backup & Moving Devices')).toBeTruthy();
		expect(getByText('Step-by-Step: Personal GitHub Repo')).toBeTruthy();
		expect(getByText('What Migrates With You')).toBeTruthy();
		expect(getByText('What Stays on This Device')).toBeTruthy();

		fireEvent.click(getByRole('button', { name: /Open Data & Storage/i }));
		expect(onOpenStorageHub).toHaveBeenCalledTimes(1);

		fireEvent.click(getByRole('button', { name: /Back to Roster/i }));
		expect(onBackToRoster).toHaveBeenCalledTimes(1);

		await runAxeAudit(container);
		unmount();
	});
});

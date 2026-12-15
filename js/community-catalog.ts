import { characterCurioFunctions } from './functions.ts';
import {
	fetchExternalShareUrl,
	isAllowedExternalShareUrl,
	parseSharedPayload,
	type ParsedSharedPayload,
} from './share.ts';

export const MAX_CATALOG_BYTES = 512 * 1024;
export const MAX_CATALOG_ENTRIES = 200;

export interface CommunityCatalogEntry {
	id: string;
	title: string;
	subtitle?: string;
	genre?: string;
	author?: string;
	description?: string;
	url: string;
	sourceUrl?: string;
	tags?: string[];
	traitSetNames?: string[];
	heroImage?: string;
	feedId: string;
	feedTitle: string;
}

export interface CommunityCatalogFeed {
	id: string;
	url: string;
	title: string;
	description?: string;
	homepage?: string;
	addedAt: string;
	lastSyncedAt?: string;
	lastError?: string;
	entries: CommunityCatalogEntry[];
}

function asTrimmedString(val: unknown, maxLen = 400): string {
	if (typeof val !== 'string') return '';
	return val.trim().slice(0, maxLen);
}

function asStringArray(val: unknown, maxItems = 12, maxLen = 48): string[] | undefined {
	if (!Array.isArray(val)) return undefined;
	const out: string[] = [];
	const seen = new Set<string>();
	for (const item of val) {
		const s = asTrimmedString(item, maxLen);
		if (!s) continue;
		const key = s.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(s);
		if (out.length >= maxItems) break;
	}
	return out.length ? out : undefined;
}

export function normalizeExternalCurioUrl(rawUrl: string): string | null {
	const trimmed = String(rawUrl || '').trim();
	if (!trimmed) return null;
	const parsed = isAllowedExternalShareUrl(trimmed);
	return parsed ? parsed.toString() : null;
}

export function resolveCatalogEntryUrl(rawEntryUrl: string, catalogUrl: string): string | null {
	const trimmed = String(rawEntryUrl || '').trim();
	if (!trimmed) return null;
	try {
		const base = normalizeExternalCurioUrl(catalogUrl) || catalogUrl;
		const resolved = new URL(trimmed, base).toString();
		return normalizeExternalCurioUrl(resolved);
	} catch {
		return null;
	}
}

function deriveFeedId(normalizedUrl: string): string {
	let hash = 2166136261;
	for (let i = 0; i < normalizedUrl.length; i++) {
		hash ^= normalizedUrl.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return `feed_${(hash >>> 0).toString(36)}`;
}

function deriveFallbackFeedTitle(catalogUrl: string): string {
	try {
		const parsed = new URL(catalogUrl);
		const file = parsed.pathname.split('/').filter(Boolean).pop() || 'catalog.json';
		return `${parsed.hostname} · ${file}`;
	} catch {
		return 'Community Feed';
	}
}

export function parseCommunityCatalog(
	raw: unknown,
	catalogUrl: string,
): Omit<CommunityCatalogFeed, 'addedAt' | 'lastSyncedAt' | 'lastError'> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		throw new Error('Catalog must be a JSON object.');
	}
	const rec = raw as Record<string, unknown>;
	const rawList = Array.isArray(rec.templates)
		? rec.templates
		: Array.isArray(rec.entries)
			? rec.entries
			: Array.isArray(rec.items)
				? rec.items
				: null;
	if (!rawList) {
		throw new Error('Catalog must contain a templates array.');
	}

	const normalizedUrl = normalizeExternalCurioUrl(catalogUrl) || String(catalogUrl || '').trim();
	const feedId = deriveFeedId(normalizedUrl);
	const feedTitle = asTrimmedString(rec.title || rec.name, 120) || deriveFallbackFeedTitle(normalizedUrl);
	const description = asTrimmedString(rec.description, 400) || undefined;
	const rawHomepage = asTrimmedString(rec.homepage || rec.url, 500);
	const homepageUrl = rawHomepage ? isAllowedExternalShareUrl(rawHomepage)?.toString() : undefined;

	const entries: CommunityCatalogEntry[] = [];
	const seenIds = new Set<string>();
	for (let i = 0; i < rawList.length && entries.length < MAX_CATALOG_ENTRIES; i++) {
		const item = rawList[i];
		if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
		const e = item as Record<string, unknown>;
		const title = asTrimmedString(e.title || e.name, 140);
		const rawEntryUrl = asTrimmedString(e.url || e.templateUrl || e.file, 1000);
		const resolvedUrl = resolveCatalogEntryUrl(rawEntryUrl, normalizedUrl);
		if (!title || !resolvedUrl) continue;

		let entryId = asTrimmedString(e.id, 120) || `entry_${entries.length + 1}`;
		if (seenIds.has(entryId)) {
			entryId = `${entryId}_${entries.length + 1}`;
		}
		seenIds.add(entryId);

		const rawSource = asTrimmedString(e.sourceUrl || e.homepage, 1000);
		const sourceUrl = rawSource ? isAllowedExternalShareUrl(rawSource)?.toString() : undefined;

		const rawHero = asTrimmedString(e.heroImage || e.image || e.portrait, 1000);
		const resolvedHero = rawHero ? resolveCatalogEntryUrl(rawHero, normalizedUrl) : null;

		entries.push({
			id: entryId,
			title,
			subtitle: asTrimmedString(e.subtitle, 160) || undefined,
			genre: asTrimmedString(e.genre, 64) || undefined,
			author: asTrimmedString(e.author, 80) || undefined,
			description: asTrimmedString(e.description, 400) || undefined,
			url: resolvedUrl,
			sourceUrl,
			tags: asStringArray(e.tags, 10, 40),
			traitSetNames: asStringArray(e.traitSetNames || e.traitSets, 12, 48),
			heroImage: resolvedHero || undefined,
			feedId,
			feedTitle,
		});
	}

	if (!entries.length) {
		throw new Error('Catalog has no valid HTTPS template entries.');
	}

	return {
		id: feedId,
		url: normalizedUrl,
		title: feedTitle,
		description,
		homepage: homepageUrl,
		entries,
	};
}

export async function fetchCommunityCatalog(
	rawUrl: string,
): Promise<Omit<CommunityCatalogFeed, 'addedAt' | 'lastSyncedAt' | 'lastError'>> {
	const normalized = normalizeExternalCurioUrl(rawUrl);
	if (!normalized) {
		throw new Error('Catalog URL must use HTTPS.');
	}
	const res = await fetch(normalized, {
		headers: { Accept: 'application/json' },
	});
	if (!res.ok) {
		throw new Error(`Could not fetch catalog (${res.status}).`);
	}
	const text = await res.text();
	if (new TextEncoder().encode(text).byteLength > MAX_CATALOG_BYTES) {
		throw new Error('Catalog file exceeds maximum allowed size.');
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw new Error('Catalog is not valid JSON.');
	}
	return parseCommunityCatalog(parsed, normalized);
}

export async function subscribeCommunityFeed(
	rawUrl: string,
	currentFeeds: CommunityCatalogFeed[] = [],
): Promise<{ feed: CommunityCatalogFeed; feeds: CommunityCatalogFeed[] }> {
	const catalog = await fetchCommunityCatalog(rawUrl);
	const now = new Date().toISOString();
	const current = Array.isArray(currentFeeds) ? currentFeeds : [];
	const existing = current.find((f) => f.id === catalog.id || f.url === catalog.url);
	const nextFeed: CommunityCatalogFeed = {
		...catalog,
		addedAt: existing?.addedAt || now,
		lastSyncedAt: now,
		lastError: undefined,
	};
	const nextFeeds = existing ? current.map((f) => (f.id === existing.id ? nextFeed : f)) : [nextFeed, ...current];
	return { feed: nextFeed, feeds: nextFeeds };
}

export async function refreshCommunityFeed(
	feedId: string,
	currentFeeds: CommunityCatalogFeed[] = [],
): Promise<{ feed: CommunityCatalogFeed | null; feeds: CommunityCatalogFeed[] }> {
	const current = Array.isArray(currentFeeds) ? currentFeeds : [];
	const target = current.find((f) => f.id === feedId);
	if (!target) {
		return { feed: null, feeds: current };
	}
	try {
		const updated = await fetchCommunityCatalog(target.url);
		const now = new Date().toISOString();
		const nextFeed: CommunityCatalogFeed = {
			...updated,
			id: target.id,
			addedAt: target.addedAt,
			lastSyncedAt: now,
			lastError: undefined,
		};
		const nextFeeds = current.map((f) => (f.id === feedId ? nextFeed : f));
		return { feed: nextFeed, feeds: nextFeeds };
	} catch (err) {
		const errMsg = err instanceof Error ? err.message : 'Could not refresh feed.';
		const nextFeed: CommunityCatalogFeed = {
			...target,
			lastError: errMsg,
		};
		const nextFeeds = current.map((f) => (f.id === feedId ? nextFeed : f));
		return { feed: nextFeed, feeds: nextFeeds };
	}
}

export function removeCommunityFeed(feedId: string, currentFeeds: CommunityCatalogFeed[] = []): CommunityCatalogFeed[] {
	return (Array.isArray(currentFeeds) ? currentFeeds : []).filter((f) => f.id !== feedId);
}

export async function fetchCommunityTemplate(rawUrl: string): Promise<ParsedSharedPayload> {
	const normalized = normalizeExternalCurioUrl(rawUrl);
	if (!normalized) {
		throw new Error('External import links must use HTTPS.');
	}
	const raw = await fetchExternalShareUrl(normalized);
	const parsed = parseSharedPayload(raw);
	if (!parsed) {
		throw new Error(characterCurioFunctions.INVALID_FILE_MESSAGE);
	}
	return parsed;
}

export function buildTemplateLaunchUrl(tmplId: string, remoteUrl?: string | null, originBase?: string): string {
	const rawBase =
		originBase ||
		(typeof window !== 'undefined'
			? `${window.location.origin}${window.location.pathname}`
			: 'https://curio.emberlite.net/');
	const base = rawBase.endsWith('/') || rawBase.endsWith('.html') ? rawBase : `${rawBase}/`;
	if (remoteUrl) {
		const normalizedRemote = normalizeExternalCurioUrl(remoteUrl) || remoteUrl;
		return `${base}#/import-url?url=${encodeURIComponent(normalizedRemote)}`;
	}
	return `${base}#/new/${encodeURIComponent(tmplId)}`;
}

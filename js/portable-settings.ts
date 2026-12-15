import type {
	CommunityCatalogEntryRecord,
	CommunityCatalogFeedRecord,
	PortableWorkspaceSettings,
	PreferencesRecord,
} from './storage.ts';

function isAllowedSettingHttpUrl(raw: unknown): raw is string {
	if (typeof raw !== 'string') return false;
	const trimmed = raw.trim();
	if (!trimmed) return false;
	return /^https:\/\//i.test(trimmed) || /^http:\/\/(?:localhost|127\.0\.0\.1)(?:[:/]|$)/i.test(trimmed);
}

function normalizeCommunityFeedRecord(raw: unknown): CommunityCatalogFeedRecord | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const r = raw as Record<string, unknown>;
	if (typeof r.id !== 'string' || !r.id.trim() || !isAllowedSettingHttpUrl(r.url) || typeof r.title !== 'string') {
		return null;
	}
	const title = r.title.trim();
	if (!title || !Array.isArray(r.entries)) return null;
	const entries: CommunityCatalogEntryRecord[] = [];
	for (const item of r.entries) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
		const e = item as Record<string, unknown>;
		if (typeof e.id !== 'string' || !e.id.trim() || typeof e.title !== 'string' || !isAllowedSettingHttpUrl(e.url)) {
			continue;
		}
		entries.push({
			id: e.id.trim(),
			title: e.title.trim(),
			...(typeof e.subtitle === 'string' && e.subtitle.trim() ? { subtitle: e.subtitle.trim() } : {}),
			...(typeof e.genre === 'string' && e.genre.trim() ? { genre: e.genre.trim() } : {}),
			...(typeof e.author === 'string' && e.author.trim() ? { author: e.author.trim() } : {}),
			...(typeof e.description === 'string' && e.description.trim() ? { description: e.description.trim() } : {}),
			url: e.url.trim(),
			...(isAllowedSettingHttpUrl(e.sourceUrl) ? { sourceUrl: e.sourceUrl.trim() } : {}),
			...(Array.isArray(e.tags)
				? { tags: e.tags.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())) }
				: {}),
			...(Array.isArray(e.traitSetNames)
				? { traitSetNames: e.traitSetNames.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())) }
				: {}),
			...(isAllowedSettingHttpUrl(e.heroImage) ? { heroImage: e.heroImage.trim() } : {}),
			feedId: typeof e.feedId === 'string' && e.feedId.trim() ? e.feedId.trim() : r.id.trim(),
			feedTitle: typeof e.feedTitle === 'string' && e.feedTitle.trim() ? e.feedTitle.trim() : title,
		});
	}
	return {
		id: r.id.trim(),
		url: r.url.trim(),
		title,
		...(typeof r.description === 'string' && r.description.trim() ? { description: r.description.trim() } : {}),
		...(isAllowedSettingHttpUrl(r.homepage) ? { homepage: r.homepage.trim() } : {}),
		addedAt: typeof r.addedAt === 'string' && r.addedAt.trim() ? r.addedAt.trim() : new Date().toISOString(),
		...(typeof r.lastSyncedAt === 'string' && r.lastSyncedAt.trim() ? { lastSyncedAt: r.lastSyncedAt.trim() } : {}),
		entries,
	};
}

export const SHEET_ZOOM_LEVELS = [0.8, 0.9, 1, 1.1] as const;

export function normalizeSheetZoom(raw: unknown): number | undefined {
	if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
	const match = SHEET_ZOOM_LEVELS.find((lvl) => Math.abs(lvl - raw) < 0.01);
	return match;
}

export function normalizePortableSettings(raw: unknown): PortableWorkspaceSettings {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
	const src = raw as Record<string, unknown>;
	const out: PortableWorkspaceSettings = {};
	if (src.rosterGroupBy === 'none' || src.rosterGroupBy === 'game' || src.rosterGroupBy === 'tag') {
		out.rosterGroupBy = src.rosterGroupBy;
	}
	if (typeof src.playPillars === 'boolean') {
		out.playPillars = src.playPillars;
	}
	if (typeof src.combineSeparate === 'boolean') {
		out.combineSeparate = src.combineSeparate;
	}
	const zoom = normalizeSheetZoom(src.sheetZoom);
	if (zoom !== undefined && zoom !== 1) {
		out.sheetZoom = zoom;
	}
	if (Array.isArray(src.communityFeeds)) {
		const feeds: CommunityCatalogFeedRecord[] = [];
		const seen = new Set<string>();
		for (const item of src.communityFeeds) {
			const clean = normalizeCommunityFeedRecord(item);
			if (!clean) continue;
			const key = clean.url.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			feeds.push(clean);
		}
		if (feeds.length > 0) {
			out.communityFeeds = feeds;
		}
	}
	return out;
}

export function extractPortableSettings(prefs: PreferencesRecord | null | undefined): PortableWorkspaceSettings {
	return normalizePortableSettings(prefs?.global);
}

export function mergePortableSettings(
	local: PortableWorkspaceSettings,
	remote: PortableWorkspaceSettings,
	preferRemoteScalars = false,
): PortableWorkspaceSettings {
	const l = normalizePortableSettings(local);
	const r = normalizePortableSettings(remote);
	const out: PortableWorkspaceSettings = {};

	const rosterGroupBy = preferRemoteScalars
		? (r.rosterGroupBy ?? l.rosterGroupBy)
		: (l.rosterGroupBy ?? r.rosterGroupBy);
	if (rosterGroupBy !== undefined) out.rosterGroupBy = rosterGroupBy;

	const playPillars = preferRemoteScalars ? (r.playPillars ?? l.playPillars) : (l.playPillars ?? r.playPillars);
	if (playPillars !== undefined) out.playPillars = playPillars;

	const combineSeparate = preferRemoteScalars
		? (r.combineSeparate ?? l.combineSeparate)
		: (l.combineSeparate ?? r.combineSeparate);
	if (combineSeparate !== undefined) out.combineSeparate = combineSeparate;

	const sheetZoom = preferRemoteScalars ? (r.sheetZoom ?? l.sheetZoom) : (l.sheetZoom ?? r.sheetZoom);
	if (sheetZoom !== undefined && sheetZoom !== 1) out.sheetZoom = sheetZoom;

	const feedByUrl = new Map<string, CommunityCatalogFeedRecord>();
	const stampOf = (f: CommunityCatalogFeedRecord) => Date.parse(f.lastSyncedAt || f.addedAt || '') || 0;
	for (const f of l.communityFeeds || []) {
		feedByUrl.set(f.url.toLowerCase(), f);
	}
	for (const f of r.communityFeeds || []) {
		const key = f.url.toLowerCase();
		const existing = feedByUrl.get(key);
		if (!existing || stampOf(f) > stampOf(existing)) {
			feedByUrl.set(key, f);
		}
	}
	if (feedByUrl.size > 0) {
		out.communityFeeds = [...feedByUrl.values()];
	}
	return out;
}

import { characterCurioFunctions } from './functions.ts';
import { ensureView, getView, type Character, type SheetTemplate } from './model.ts';
import { expandHex6 } from './color-palette.ts';
import { sanitizeFontFamilyName } from './font-url.ts';

export const DEFAULT_SHARE_API_BASE = 'https://character-curio-edge-api.lynn-jones-0702.workers.dev';
export const MAX_SHARE_PAYLOAD_BYTES = 256 * 1024;
export const SHARE_TARGET_CACHE = 'character-curio-share-target';
export const SHARE_TARGET_CACHE_KEY = '/__curio_shared_payload__';

export interface ThemeDeepLinkPatch {
	primaryColor?: string;
	secondaryColor?: string;
	accentColor?: string;
	headingFont?: string;
	primaryFont?: string;
	secondaryFont?: string;
	label?: string;
}

export type ShareHashRoute =
	| { type: 'stateless'; token: string }
	| { type: 'short-id'; id: string }
	| { type: 'import-url'; url: string }
	| { type: 'new-template'; templateId: string; directCreate?: boolean }
	| { type: 'theme'; patch: ThemeDeepLinkPatch }
	| { type: 'share-target' };

export interface ParsedSharedPayload {
	kind: 'template' | 'character' | 'bundle';
	title: string;
	template: SheetTemplate;
	character: Character;
	characters?: Character[];
}

export interface CreateShareResult {
	shareUrl: string;
	statelessHashUrl: string;
	shareId?: string;
	viaApi: boolean;
}

function getConfiguredApiBase(override?: string): string {
	if (override) return override.replace(/\/+$/, '');
	if (typeof window !== 'undefined') {
		const winBase = (window as unknown as { characterCurioShareApiBase?: unknown }).characterCurioShareApiBase;
		if (typeof winBase === 'string' && winBase.trim()) {
			return winBase.trim().replace(/\/+$/, '');
		}
	}
	return DEFAULT_SHARE_API_BASE;
}

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
	const cleaned = input.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
	const padLen = (4 - (cleaned.length % 4)) % 4;
	const padded = cleaned + '='.repeat(padLen);
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

async function compressDeflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
	if (typeof CompressionStream === 'undefined') return null;
	try {
		const cs = new CompressionStream('deflate-raw');
		const writer = cs.writable.getWriter();
		const copy = new Uint8Array(bytes.byteLength);
		copy.set(bytes);
		await writer.write(copy);
		await writer.close();
		const chunks: Uint8Array[] = [];
		const reader = cs.readable.getReader();
		let total = 0;
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			if (value) {
				chunks.push(value);
				total += value.byteLength;
			}
		}
		const out = new Uint8Array(total);
		let offset = 0;
		for (const c of chunks) {
			out.set(c, offset);
			offset += c.byteLength;
		}
		return out;
	} catch {
		return null;
	}
}

async function decompressDeflateRaw(bytes: Uint8Array, maxBytes: number): Promise<Uint8Array> {
	if (typeof DecompressionStream === 'undefined') {
		throw new Error('This browser does not support compressed share links.');
	}
	const ds = new DecompressionStream('deflate-raw');
	const writer = ds.writable.getWriter();
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	const writePromise = writer
		.write(copy)
		.then(() => writer.close())
		.catch(() => {});
	const reader = ds.readable.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { value, done } = await reader.read();
		if (done) break;
		if (value) {
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel();
				throw new Error('Shared payload exceeds maximum allowed size.');
			}
			chunks.push(value);
		}
	}
	await writePromise;
	const out = new Uint8Array(total);
	let offset = 0;
	for (const c of chunks) {
		out.set(c, offset);
		offset += c.byteLength;
	}
	return out;
}

export async function encodeSharePayload(payload: unknown): Promise<string> {
	const json = JSON.stringify(payload);
	const utf8 = new TextEncoder().encode(json);
	if (utf8.byteLength > MAX_SHARE_PAYLOAD_BYTES) {
		throw new Error('Payload is too large to encode in a share link.');
	}
	const compressed = await compressDeflateRaw(utf8);
	if (compressed && compressed.byteLength < utf8.byteLength) {
		return 'z.' + bytesToBase64Url(compressed);
	}
	return 'u.' + bytesToBase64Url(utf8);
}

export async function decodeSharePayload(token: string): Promise<unknown> {
	const trimmed = String(token || '').trim();
	if (!trimmed) {
		throw new Error('Empty share payload.');
	}
	let rawBytes: Uint8Array;
	if (trimmed.startsWith('z.')) {
		const compressed = base64UrlToBytes(trimmed.slice(2));
		if (compressed.byteLength > MAX_SHARE_PAYLOAD_BYTES) {
			throw new Error('Shared payload exceeds maximum allowed size.');
		}
		rawBytes = await decompressDeflateRaw(compressed, MAX_SHARE_PAYLOAD_BYTES);
	} else if (trimmed.startsWith('u.')) {
		rawBytes = base64UrlToBytes(trimmed.slice(2));
		if (rawBytes.byteLength > MAX_SHARE_PAYLOAD_BYTES) {
			throw new Error('Shared payload exceeds maximum allowed size.');
		}
	} else {
		rawBytes = base64UrlToBytes(trimmed);
		if (rawBytes.byteLength > MAX_SHARE_PAYLOAD_BYTES) {
			throw new Error('Shared payload exceeds maximum allowed size.');
		}
	}
	const text = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
	return JSON.parse(text);
}

function isLayeredCharacterObject(obj: Record<string, unknown>): boolean {
	return !Array.isArray(obj.traitSets) && Boolean(obj.sets && typeof obj.sets === 'object' && !Array.isArray(obj.sets));
}

export function parseSharedPayload(raw: unknown): ParsedSharedPayload | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const rec = raw as Record<string, unknown>;

	if (rec.type === 'bundle' || Array.isArray(rec.characters)) {
		const rawList = Array.isArray(rec.characters) ? rec.characters : [];
		const parsedChars: Character[] = [];
		for (const item of rawList) {
			const one = parseSharedPayload(item);
			if (one && one.character) {
				parsedChars.push(one.character);
			}
		}
		if (parsedChars.length === 0) return null;
		const title =
			(typeof rec.title === 'string' && rec.title.trim()) ||
			`Shared Pack (${parsedChars.length} ${parsedChars.length === 1 ? 'curiosity' : 'curiosities'})`;
		const first = parsedChars[0];
		return {
			kind: 'bundle',
			title,
			template: { id: `shared-pack-${first.id}`, version: 1, character: first },
			character: first,
			characters: parsedChars,
		};
	}

	let kind: 'template' | 'character' = 'character';
	let rawChar: unknown = rec;
	let tplId = '';
	let tplVersion = 1;

	if (rec.character && typeof rec.character === 'object' && !Array.isArray(rec.character)) {
		kind = 'template';
		rawChar = rec.character;
		tplId = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `shared-${Date.now()}`;
		tplVersion = typeof rec.version === 'number' && Number.isFinite(rec.version) ? rec.version : 1;
	}

	if (!characterCurioFunctions.isValidCurrentCharacter(rawChar)) {
		return null;
	}

	const rawCharRec = rawChar as Record<string, unknown>;
	if (!Array.isArray(rawCharRec.traitSets) && !isLayeredCharacterObject(rawCharRec)) {
		return null;
	}

	const charRec = structuredClone(rawChar) as Record<string, unknown>;
	const materialized = isLayeredCharacterObject(charRec)
		? (characterCurioFunctions.materializeCharacter(charRec) as Character)
		: (charRec as unknown as Character);

	if (typeof materialized.id !== 'string' || !materialized.id.trim()) {
		materialized.id = tplId || characterCurioFunctions.generateUUID();
	}
	if (typeof materialized.name !== 'string') {
		materialized.name = '';
	}
	characterCurioFunctions.ensureTraitSetIds(materialized);
	characterCurioFunctions.assignLids(materialized);

	const view = getView(materialized);
	const listing = view?.listing && typeof view.listing === 'object' ? (view.listing as Record<string, unknown>) : null;
	const title =
		(typeof materialized.name === 'string' && materialized.name.trim()) ||
		(typeof listing?.title === 'string' && listing.title.trim()) ||
		(typeof view?.template === 'string' && view.template.trim()) ||
		(kind === 'template' ? 'Shared Template' : 'Shared Character');

	const template: SheetTemplate = {
		id: tplId || `shared-${materialized.id}`,
		version: tplVersion,
		character: materialized,
	};

	return { kind, title, template, character: materialized };
}

function stripEmbeddedDataImages(value: unknown, targetMaxBytes = MAX_SHARE_PAYLOAD_BYTES): boolean {
	const entries: Array<{ parent: Record<string, unknown>; key: string; length: number }> = [];
	const walk = (node: unknown) => {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node)) {
			for (const item of node) walk(item);
			return;
		}
		const rec = node as Record<string, unknown>;
		for (const key of Object.keys(rec)) {
			const val = rec[key];
			if (typeof val === 'string' && /^data:image\//i.test(val.trim())) {
				entries.push({ parent: rec, key, length: val.length });
			} else if (val && typeof val === 'object') {
				walk(val);
			}
		}
	};
	walk(value);
	if (entries.length === 0) return false;

	entries.sort((a, b) => b.length - a.length);
	let stripped = false;
	for (const entry of entries) {
		if (new TextEncoder().encode(JSON.stringify(value)).byteLength <= targetMaxBytes) {
			break;
		}
		entry.parent[entry.key] = '';
		stripped = true;
	}
	return stripped;
}

export function remapBundleCuriosityIds(list: Character[], existingIds: ReadonlySet<string>): Character[] {
	const used = new Set<string>(existingIds);
	const idMap = new Map<string, string>();
	const copies = list.map((ch) => {
		const copy = structuredClone(ch) as Character;
		const oldId = typeof copy.id === 'string' ? copy.id.trim() : '';
		if (!oldId || used.has(oldId)) {
			const nextId = characterCurioFunctions.generateUUID();
			if (oldId) idMap.set(oldId, nextId);
			copy.id = nextId;
			used.add(nextId);
		} else {
			used.add(oldId);
		}
		return copy;
	});

	if (idMap.size === 0) return copies;

	const rewriteTraitRefs = (traits: unknown) => {
		if (!Array.isArray(traits)) return;
		for (const tr of traits) {
			if (!tr || typeof tr !== 'object') continue;
			const rec = tr as { ref?: unknown; traits?: unknown };
			if (typeof rec.ref === 'string' && idMap.has(rec.ref)) {
				rec.ref = idMap.get(rec.ref);
			}
			rewriteTraitRefs(rec.traits);
		}
	};

	for (const ch of copies) {
		if (!Array.isArray(ch.traitSets)) continue;
		for (const ts of ch.traitSets) {
			if (!ts || typeof ts !== 'object') continue;
			const rec = ts as { ref?: unknown; traits?: unknown };
			if (typeof rec.ref === 'string' && idMap.has(rec.ref)) {
				rec.ref = idMap.get(rec.ref);
			}
			rewriteTraitRefs(rec.traits);
		}
	}

	return copies;
}

export function countMatchingSharedIds(existingList: Character[], incomingList: Character[]): number {
	const existingIds = new Set(existingList.map((c) => (typeof c?.id === 'string' ? c.id.trim() : '')).filter(Boolean));
	let count = 0;
	for (const inc of incomingList) {
		const id = typeof inc?.id === 'string' ? inc.id.trim() : '';
		if (id && existingIds.has(id)) count++;
	}
	return count;
}

export function mergeSharedCharacters(
	existingList: Character[],
	incomingList: Character[],
	mode: 'update' | 'copy',
): {
	nextCharacters: Character[];
	openedIds: string[];
	updatedCount: number;
	addedCount: number;
} {
	const existingIds = new Set(existingList.map((c) => (typeof c?.id === 'string' ? c.id.trim() : '')).filter(Boolean));
	const now = new Date().toISOString();

	if (mode === 'copy') {
		const copies = remapBundleCuriosityIds(incomingList, existingIds).map((copy) => {
			characterCurioFunctions.ensureTraitSetIds(copy);
			characterCurioFunctions.assignLids(copy);
			copy.dateModified = now;
			copy.dateTouched = now;
			return copy;
		});
		return {
			nextCharacters: [...existingList, ...copies],
			openedIds: copies.map((c) => String(c.id)),
			updatedCount: 0,
			addedCount: copies.length,
		};
	}

	const nextCharacters = existingList.slice();
	const indexById = new Map<string, number>();
	for (let i = 0; i < nextCharacters.length; i++) {
		const id = typeof nextCharacters[i]?.id === 'string' ? nextCharacters[i].id.trim() : '';
		if (id) indexById.set(id, i);
	}

	const openedIds: string[] = [];
	const seenOpened = new Set<string>();
	let updatedCount = 0;
	let addedCount = 0;

	for (const item of incomingList) {
		const copy = structuredClone(item) as Character;
		let id = typeof copy.id === 'string' ? copy.id.trim() : '';
		if (!id) {
			id = characterCurioFunctions.generateUUID();
			copy.id = id;
		}
		characterCurioFunctions.ensureTraitSetIds(copy);
		characterCurioFunctions.assignLids(copy);
		if (!copy.dateCreated) copy.dateCreated = now;
		copy.dateModified = now;
		copy.dateTouched = now;

		const existingIdx = indexById.get(id);
		if (existingIdx !== undefined) {
			nextCharacters[existingIdx] = copy;
			updatedCount++;
		} else {
			indexById.set(id, nextCharacters.length);
			nextCharacters.push(copy);
			addedCount++;
		}

		if (!seenOpened.has(id)) {
			seenOpened.add(id);
			openedIds.push(id);
		}
	}

	return {
		nextCharacters,
		openedIds,
		updatedCount,
		addedCount,
	};
}

export function buildShareEnvelope(
	ch: Character,
	asBlankTemplate = false,
): {
	payload: Record<string, unknown>;
	kind: 'template' | 'character';
	title: string;
	strippedEmbeddedImages: boolean;
} {
	const clone = structuredClone(ch) as Character;
	const layered = characterCurioFunctions.toLayeredEntity(clone as unknown as Record<string, unknown>);
	const view = getView(clone);
	const baseTitle =
		(typeof clone.name === 'string' && clone.name.trim()) ||
		(typeof view?.template === 'string' && view.template.trim()) ||
		'Character Sheet';

	let payload: Record<string, unknown>;
	let kind: 'template' | 'character';
	if (asBlankTemplate) {
		const templateChar = structuredClone(layered);
		templateChar.name = '';
		templateChar.isTemplate = true;
		const slug =
			baseTitle
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-|-$/g, '') || 'shared-template';
		payload = characterCurioFunctions.orderTemplateKeys({
			id: `shared-${slug}`,
			version: 1,
			character: templateChar,
		});
		kind = 'template';
	} else {
		payload = layered;
		kind = 'character';
	}

	let strippedEmbeddedImages = false;
	const initialBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
	if (initialBytes > MAX_SHARE_PAYLOAD_BYTES) {
		strippedEmbeddedImages = stripEmbeddedDataImages(payload);
	}

	return { payload, kind, title: baseTitle, strippedEmbeddedImages };
}

export function buildBundleShareEnvelope(
	list: Character[],
	title?: string,
): {
	payload: Record<string, unknown>;
	kind: 'bundle';
	title: string;
	strippedEmbeddedImages: boolean;
} {
	const layeredList = (list || []).map((ch) =>
		characterCurioFunctions.toLayeredEntity(structuredClone(ch) as unknown as Record<string, unknown>),
	);
	const packTitle =
		(typeof title === 'string' && title.trim()) ||
		layeredList
			.map((c) => (typeof c.name === 'string' ? c.name.trim() : ''))
			.filter(Boolean)
			.slice(0, 3)
			.join(' + ') ||
		`Curiosity Pack (${layeredList.length})`;

	const payload: Record<string, unknown> = {
		version: '0.2',
		type: 'bundle',
		title: packTitle,
		count: layeredList.length,
		characters: layeredList,
	};

	let strippedEmbeddedImages = false;
	const initialBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
	if (initialBytes > MAX_SHARE_PAYLOAD_BYTES) {
		strippedEmbeddedImages = stripEmbeddedDataImages(payload);
	}

	return { payload, kind: 'bundle', title: packTitle, strippedEmbeddedImages };
}

export async function createShareLink(
	payload: unknown,
	opts: { title?: string; kind?: 'template' | 'character' | 'bundle'; apiBase?: string; appOrigin?: string } = {},
): Promise<CreateShareResult> {
	const token = await encodeSharePayload(payload);
	const originBase =
		opts.appOrigin ||
		(typeof window !== 'undefined'
			? `${window.location.origin}${window.location.pathname}`
			: 'https://curio.emberlite.net/');
	const normalizedBase = originBase.endsWith('/') ? originBase : originBase;
	const statelessHashUrl = `${normalizedBase}#/share/data/${token}`;

	const apiBase = getConfiguredApiBase(opts.apiBase);
	if (typeof fetch === 'function' && apiBase) {
		const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
		const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
		try {
			const res = await fetch(`${apiBase}/v1/share`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title: opts.title || 'Shared Character Curio',
					kind: opts.kind || 'template',
					payload,
				}),
				signal: controller?.signal,
			});
			if (res.ok) {
				const data = (await res.json()) as { shareId?: string; shareUrl?: string };
				if (typeof data?.shareId === 'string' && /^[a-zA-Z0-9_-]{4,32}$/.test(data.shareId)) {
					return {
						shareId: data.shareId,
						shareUrl: `${normalizedBase}#/share/${data.shareId}`,
						statelessHashUrl,
						viaApi: true,
					};
				}
			}
		} catch {
			// Fall back to stateless hash URL when offline or API unavailable
		} finally {
			if (timer) clearTimeout(timer);
		}
	}

	return {
		shareUrl: statelessHashUrl,
		statelessHashUrl,
		viaApi: false,
	};
}

export async function fetchSharedById(shareId: string, apiBase?: string): Promise<unknown> {
	if (!/^[a-zA-Z0-9_-]{4,32}$/.test(shareId)) {
		throw new Error('Invalid share link ID.');
	}
	const base = getConfiguredApiBase(apiBase);
	const res = await fetch(`${base}/v1/share/${encodeURIComponent(shareId)}`, {
		headers: { Accept: 'application/json' },
	});
	if (!res.ok) {
		if (res.status === 404) {
			throw new Error('This share link has expired or does not exist.');
		}
		throw new Error(`Could not load share link (${res.status}).`);
	}
	const text = await res.text();
	if (new TextEncoder().encode(text).byteLength > MAX_SHARE_PAYLOAD_BYTES) {
		throw new Error('Shared payload exceeds maximum allowed size.');
	}
	return JSON.parse(text);
}

export function isAllowedExternalShareUrl(rawUrl: string): URL | null {
	try {
		let parsed = new URL(String(rawUrl || '').trim());
		if (parsed.protocol === 'https:' && parsed.hostname === 'github.com') {
			const match = /^\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(parsed.pathname);
			if (match) {
				const [, owner, repo, rest] = match;
				parsed = new URL(`https://raw.githubusercontent.com/${owner}/${repo}/${rest}`);
			}
		}
		if (parsed.protocol === 'https:') return parsed;
		if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
			return parsed;
		}
		return null;
	} catch {
		return null;
	}
}

export async function fetchExternalShareUrl(rawUrl: string): Promise<unknown> {
	const parsed = isAllowedExternalShareUrl(rawUrl);
	if (!parsed) {
		throw new Error('External import links must use HTTPS.');
	}
	const res = await fetch(parsed.toString(), {
		headers: { Accept: 'application/json' },
	});
	if (!res.ok) {
		throw new Error(`Could not fetch external file (${res.status}).`);
	}
	const text = await res.text();
	if (new TextEncoder().encode(text).byteLength > MAX_SHARE_PAYLOAD_BYTES) {
		throw new Error('External file exceeds maximum allowed size.');
	}
	return JSON.parse(text);
}

function sanitizeHexParam(raw: string | null): string | undefined {
	if (!raw) return undefined;
	const trimmed = raw.trim();
	const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
	if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(withHash)) return undefined;
	return expandHex6(withHash);
}

export function parseThemeDeepLink(queryStr: string): ThemeDeepLinkPatch | null {
	const params = new URLSearchParams(queryStr.replace(/^\?/, ''));
	const patch: ThemeDeepLinkPatch = {};

	const primary = sanitizeHexParam(params.get('primary') || params.get('primaryColor'));
	const secondary = sanitizeHexParam(params.get('secondary') || params.get('secondaryColor'));
	const accent = sanitizeHexParam(params.get('accent') || params.get('accentColor'));
	if (primary) patch.primaryColor = primary;
	if (secondary) patch.secondaryColor = secondary;
	if (accent) patch.accentColor = accent;

	const cleanFontParam = (raw: string | null): string => {
		if (!raw || /[<>:/\\]/.test(raw)) return '';
		return sanitizeFontFamilyName(raw);
	};

	const headingFont = cleanFontParam(params.get('headingFont') || params.get('font'));
	const primaryFont = cleanFontParam(params.get('bodyFont') || params.get('primaryFont'));
	const secondaryFont = cleanFontParam(params.get('secondaryFont'));
	if (headingFont) patch.headingFont = headingFont;
	if (primaryFont) patch.primaryFont = primaryFont;
	if (secondaryFont) patch.secondaryFont = secondaryFont;

	const label = (params.get('label') || params.get('name') || '').trim().slice(0, 60);
	if (label) patch.label = label;

	const hasAny = Boolean(
		patch.primaryColor ||
		patch.secondaryColor ||
		patch.accentColor ||
		patch.headingFont ||
		patch.primaryFont ||
		patch.secondaryFont,
	);
	return hasAny ? patch : null;
}

export function applyThemePatchToCharacter(ch: Character, patch: ThemeDeepLinkPatch): void {
	const view = ensureView(ch);
	if (patch.primaryColor) view.primaryColor = patch.primaryColor;
	if (patch.secondaryColor) view.secondaryColor = patch.secondaryColor;
	if (patch.accentColor) view.accentColor = patch.accentColor;

	if (patch.headingFont || patch.primaryFont || patch.secondaryFont) {
		if (!view.theme) view.theme = {};
		if (!view.theme.fonts) view.theme.fonts = {};
		if (patch.headingFont) {
			view.theme.fonts.heading = patch.headingFont;
			characterCurioFunctions.loadGoogleFont?.(patch.headingFont);
		}
		if (patch.primaryFont) {
			view.theme.fonts.primary = patch.primaryFont;
			characterCurioFunctions.loadGoogleFont?.(patch.primaryFont);
		}
		if (patch.secondaryFont) {
			view.theme.fonts.secondary = patch.secondaryFont;
			characterCurioFunctions.loadGoogleFont?.(patch.secondaryFont);
		}
	}
}

export function parseShareHashRoute(hash: string): ShareHashRoute | null {
	const raw = String(hash || '').trim();
	if (!raw || raw === '#' || raw === '#/') return null;

	// Legacy / EmberLite-style #share=<token>
	if (raw.startsWith('#share=')) {
		const token = raw.slice('#share='.length).trim();
		return token ? { type: 'stateless', token } : null;
	}

	const clean = raw.replace(/^#\/?/, '');
	if (clean.startsWith('share/data/')) {
		const token = clean.slice('share/data/'.length).trim();
		return token ? { type: 'stateless', token } : null;
	}
	if (clean.startsWith('share/')) {
		const id = clean.slice('share/'.length).split(/[/?#]/)[0].trim();
		return id ? { type: 'short-id', id } : null;
	}
	if (clean === 'share-target') {
		return { type: 'share-target' };
	}
	if (clean.startsWith('import-url?')) {
		const params = new URLSearchParams(clean.slice('import-url?'.length));
		const url = (params.get('url') || '').trim();
		return url ? { type: 'import-url', url } : null;
	}
	if (clean.startsWith('import-url=')) {
		const url = decodeURIComponent(clean.slice('import-url='.length)).trim();
		return url ? { type: 'import-url', url } : null;
	}
	if (clean.startsWith('theme?')) {
		const patch = parseThemeDeepLink(clean.slice('theme?'.length));
		return patch ? { type: 'theme', patch } : null;
	}
	if (clean.startsWith('new/')) {
		const afterNew = clean.slice('new/'.length).split('#')[0];
		const qIdx = afterNew.indexOf('?');
		const rawId = qIdx === -1 ? afterNew : afterNew.slice(0, qIdx);
		const query = qIdx === -1 ? '' : afterNew.slice(qIdx + 1);
		if (!rawId || rawId.includes('/')) return null;
		let templateId = '';
		try {
			templateId = decodeURIComponent(rawId).trim();
		} catch {
			return null;
		}
		if (!templateId || templateId.includes('/') || templateId.includes('..') || /[<>]/.test(templateId)) {
			return null;
		}
		const params = new URLSearchParams(query);
		const directCreate =
			params.get('create') === '1' || params.get('create') === 'true' || params.get('mode') === 'create';
		return directCreate
			? { type: 'new-template', templateId, directCreate: true }
			: { type: 'new-template', templateId };
	}
	return null;
}

export async function consumePendingPwaSharedPayload(): Promise<unknown | null> {
	if (typeof caches === 'undefined') return null;
	try {
		const cache = await caches.open(SHARE_TARGET_CACHE);
		const res = await cache.match(SHARE_TARGET_CACHE_KEY);
		if (!res) return null;
		await cache.delete(SHARE_TARGET_CACHE_KEY);
		return await res.json();
	} catch {
		return null;
	}
}

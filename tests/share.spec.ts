import { describe, it, expect, vi, afterEach } from 'vitest';
import {
	encodeSharePayload,
	decodeSharePayload,
	parseSharedPayload,
	buildShareEnvelope,
	buildBundleShareEnvelope,
	createShareLink,
	fetchSharedById,
	isAllowedExternalShareUrl,
	parseThemeDeepLink,
	applyThemePatchToCharacter,
	parseShareHashRoute,
	remapBundleCuriosityIds,
	MAX_SHARE_PAYLOAD_BYTES,
} from '../js/share.ts';
import { ensureCuriosityPortrait, type Character } from '../js/model.ts';

function makeSampleCharacter(): Character {
	return {
		id: 'char-1',
		name: 'Kaelen Vance',
		description: 'Void navigator',
		view: {
			primaryColor: '#1f4e79',
			secondaryColor: '#e8eff5',
			accentColor: '#d97706',
			headingFont: 'Cinzel',
			primaryFont: 'Open Sans',
		},
		traitSets: [
			{
				id: 'ts-name',
				name: 'Name',
				view: { style: { body: 'name' }, order: 0 },
				traits: [{ id: 't-name', name: 'Kaelen Vance', description: 'Void navigator' }],
			},
			{
				id: 'ts-dist',
				name: 'Distinctions',
				view: { layoutStyle: 'list', order: 1 },
				traits: [
					{
						id: 't-d1',
						name: 'Born Between Stars',
						rating: { value: [8] },
						description: 'Never lost in the dark.',
					},
				],
			},
		],
	};
}

function makeSampleLayeredTemplate(): Record<string, unknown> {
	return {
		id: 'tpl-palette',
		version: 1,
		listing: {
			title: 'Crimson Tide',
			author: 'PaletteDesign',
		},
		character: {
			schema: '0.2',
			name: 'Crimson Tide',
			description: 'Generated from PaletteDesign',
			view: {
				primaryColor: '#8b1e3f',
				secondaryColor: '#f5ebe0',
				accentColor: '#e09f3e',
			},
			sets: {
				Name: {
					view: { layoutStyle: 'name', order: 0 },
					traits: { 'Character Name': { description: 'Concept' } },
				},
				Distinctions: {
					view: { layoutStyle: 'list', order: 1 },
					traits: { 'Distinction 1': { dice: ['d8'] } },
				},
			},
		},
	};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('share codec (encodeSharePayload / decodeSharePayload)', () => {
	it('round-trips a character payload via deflate-raw compression', async () => {
		const original = makeSampleCharacter();
		const token = await encodeSharePayload(original);
		expect(token.startsWith('z.') || token.startsWith('u.')).toBe(true);

		const decoded = await decodeSharePayload(token);
		expect(decoded).toEqual(original);
	});

	it('decodes explicit uncompressed u. tokens cleanly', async () => {
		const original = { id: 'raw-1', name: 'Uncompressed', traitSets: [] };
		const b64 = btoa(JSON.stringify(original)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
		const decoded = await decodeSharePayload(`u.${b64}`);
		expect(decoded).toEqual(original);
	});

	it('rejects empty or corrupted tokens', async () => {
		await expect(decodeSharePayload('')).rejects.toThrow(/empty/i);
		await expect(decodeSharePayload('z.!!!not-valid-base64!!!')).rejects.toThrow();
	});

	it('rejects payloads exceeding MAX_SHARE_PAYLOAD_BYTES', async () => {
		const huge = { name: 'Huge', blob: 'x'.repeat(MAX_SHARE_PAYLOAD_BYTES + 1024), traitSets: [] };
		await expect(encodeSharePayload(huge)).rejects.toThrow(/too large/i);
	});
});

describe('parseSharedPayload', () => {
	it('parses a schema 0.2 layered template into template + materialized character', () => {
		const parsed = parseSharedPayload(makeSampleLayeredTemplate());
		expect(parsed).not.toBeNull();
		if (!parsed) return;
		expect(parsed.kind).toBe('template');
		expect(parsed.title).toBe('Crimson Tide');
		expect(parsed.template.id).toBe('tpl-palette');
		expect(parsed.character.traitSets.length).toBeGreaterThanOrEqual(2);
		expect(parsed.character.view?.primaryColor).toBe('#8b1e3f');
	});

	it('parses a materialized character into template + character', () => {
		const parsed = parseSharedPayload(makeSampleCharacter());
		expect(parsed).not.toBeNull();
		if (!parsed) return;
		expect(parsed.kind).toBe('character');
		expect(parsed.title).toBe('Kaelen Vance');
		expect(parsed.character.traitSets).toHaveLength(2);
	});

	it('returns null for legacy v1 or malformed payloads', () => {
		expect(parseSharedPayload({ version: 1, name: 'Legacy' })).toBeNull();
		expect(parseSharedPayload('not an object')).toBeNull();
		expect(parseSharedPayload({})).toBeNull();
	});
});

describe('buildShareEnvelope', () => {
	it('builds a character envelope when asBlankTemplate is false', () => {
		const char = makeSampleCharacter();
		const env = buildShareEnvelope(char, false);
		expect(env.kind).toBe('character');
		expect(env.title).toBe('Kaelen Vance');
		expect(env.payload.name).toBe('Kaelen Vance');
	});

	it('builds a blank template envelope when asBlankTemplate is true', () => {
		const char = makeSampleCharacter();
		const env = buildShareEnvelope(char, true);
		expect(env.kind).toBe('template');
		expect(env.title).toBe('Kaelen Vance');
		const tplChar = env.payload.character as Record<string, unknown>;
		expect(tplChar.name).toBe('');
		expect(tplChar.isTemplate).toBe(true);
	});

	it('strips oversize embedded data:image portraits while preserving https portrait URLs', () => {
		const big = makeSampleCharacter();
		const bigPortrait = ensureCuriosityPortrait(big);
		if (bigPortrait) {
			bigPortrait.url = 'data:image/png;base64,' + 'A'.repeat(MAX_SHARE_PAYLOAD_BYTES + 2048);
		}
		const bigEnv = buildShareEnvelope(big, false);
		expect(bigEnv.strippedEmbeddedImages).toBe(true);
		expect(JSON.stringify(bigEnv.payload)).not.toContain('data:image/png;base64');

		const hosted = makeSampleCharacter();
		const hostedPortrait = ensureCuriosityPortrait(hosted);
		if (hostedPortrait) {
			hostedPortrait.url = 'https://example.com/kaelen.webp';
		}
		const hostedEnv = buildShareEnvelope(hosted, false);
		expect(hostedEnv.strippedEmbeddedImages).toBe(false);
		expect(JSON.stringify(hostedEnv.payload)).toContain('https://example.com/kaelen.webp');
	});

	it('builds and parses multi-curiosity bundle share envelopes', async () => {
		const pilot = makeSampleCharacter();
		const ship = makeSampleCharacter();
		ship.id = 'ship-1';
		ship.name = 'Starlance';
		const env = buildBundleShareEnvelope([pilot, ship], 'Pilot & Ship');
		expect(env.kind).toBe('bundle');
		expect(env.title).toBe('Pilot & Ship');
		const token = await encodeSharePayload(env.payload);
		const decoded = await decodeSharePayload(token);
		const parsed = parseSharedPayload(decoded);
		expect(parsed).not.toBeNull();
		expect(parsed?.kind).toBe('bundle');
		expect(parsed?.characters).toHaveLength(2);
		expect(parsed?.characters?.[1].name).toBe('Starlance');
	});

	it('strips only the largest embedded data:image portraits first in a bundle', () => {
		const smallChar = makeSampleCharacter();
		const smallPortrait = ensureCuriosityPortrait(smallChar);
		if (smallPortrait) {
			smallPortrait.url = 'data:image/png;base64,' + 'S'.repeat(4096);
		}
		const hugeChar = makeSampleCharacter();
		hugeChar.id = 'char-2';
		hugeChar.name = 'Giant';
		const hugePortrait = ensureCuriosityPortrait(hugeChar);
		if (hugePortrait) {
			hugePortrait.url = 'data:image/png;base64,' + 'L'.repeat(MAX_SHARE_PAYLOAD_BYTES + 2048);
		}
		const env = buildBundleShareEnvelope([smallChar, hugeChar], 'Mixed Pack');
		expect(env.strippedEmbeddedImages).toBe(true);
		const serialized = JSON.stringify(env.payload);
		expect(serialized).toContain('S'.repeat(100));
		expect(serialized).not.toContain('L'.repeat(100));
	});

	it('remaps colliding curiosity IDs and preserves internal pack ref links', () => {
		const pilot = makeSampleCharacter();
		pilot.id = 'pilot-1';
		pilot.traitSets[1].traits![0].ref = 'ship-1';
		const ship = makeSampleCharacter();
		ship.id = 'ship-1';
		ship.name = 'Starlance';

		const remapped = remapBundleCuriosityIds([pilot, ship], new Set(['ship-1']));
		expect(remapped[0].id).toBe('pilot-1');
		expect(remapped[1].id).not.toBe('ship-1');
		expect(remapped[0].traitSets[1].traits![0].ref).toBe(remapped[1].id);
	});
});

describe('createShareLink & fetchSharedById', () => {
	it('returns API short link when POST /v1/share succeeds', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: true,
				json: async () => ({
					shareId: 'abc12345',
					shareUrl: 'https://characters.lynnjones.rocks/#/share/abc12345',
				}),
			})),
		);

		const res = await createShareLink(makeSampleCharacter(), {
			apiBase: 'https://api.example.test',
			appOrigin: 'https://characters.lynnjones.rocks/',
		});

		expect(res.viaApi).toBe(true);
		expect(res.shareId).toBe('abc12345');
		expect(res.shareUrl).toBe('https://characters.lynnjones.rocks/#/share/abc12345');
		expect(res.statelessHashUrl).toContain('#/share/data/');
	});

	it('falls back to stateless hash URL when API fails', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new Error('network down');
			}),
		);

		const res = await createShareLink(makeSampleCharacter(), {
			apiBase: 'https://api.example.test',
			appOrigin: 'https://characters.lynnjones.rocks/',
		});

		expect(res.viaApi).toBe(false);
		expect(res.shareUrl).toBe(res.statelessHashUrl);
		expect(res.shareUrl).toContain('https://characters.lynnjones.rocks/#/share/data/');
	});

	it('validates share ID format before fetching', async () => {
		await expect(fetchSharedById('../bad-id')).rejects.toThrow(/invalid share link id/i);
	});
});

describe('parseThemeDeepLink & applyThemePatchToCharacter', () => {
	it('parses valid colors, fonts, and label from query string', () => {
		const patch = parseThemeDeepLink(
			'primary=8b1e3f&secondary=%23f5ebe0&accent=e09f3e&headingFont=Cinzel&bodyFont=Open+Sans&label=Crimson+Tide',
		);
		expect(patch).toEqual({
			primaryColor: '#8b1e3f',
			secondaryColor: '#f5ebe0',
			accentColor: '#e09f3e',
			headingFont: 'Cinzel',
			primaryFont: 'Open Sans',
			label: 'Crimson Tide',
		});
	});

	it('ignores invalid hex colors and malicious font strings', () => {
		const patch = parseThemeDeepLink('primary=javascript:alert(1)&headingFont=<script>bad</script>');
		expect(patch).toBeNull();
	});

	it('applies a theme patch cleanly onto a character view', () => {
		const char = makeSampleCharacter();
		applyThemePatchToCharacter(char, {
			primaryColor: '#112233',
			accentColor: '#445566',
			headingFont: 'Alegreya Sans SC',
		});
		expect(char.view?.primaryColor).toBe('#112233');
		expect(char.view?.accentColor).toBe('#445566');
		expect(char.view?.theme?.fonts?.heading).toBe('Alegreya Sans SC');
		expect(char.view?.secondaryColor).toBe('#e8eff5');
	});
});

describe('parseShareHashRoute & isAllowedExternalShareUrl', () => {
	it('recognizes all supported hash route shapes', () => {
		expect(parseShareHashRoute('#/share/data/z.abc123')).toEqual({
			type: 'stateless',
			token: 'z.abc123',
		});
		expect(parseShareHashRoute('#share=u.xyz789')).toEqual({
			type: 'stateless',
			token: 'u.xyz789',
		});
		expect(parseShareHashRoute('#/share/AbCd1234')).toEqual({
			type: 'short-id',
			id: 'AbCd1234',
		});
		expect(parseShareHashRoute('#/import-url?url=https%3A%2F%2Fexample.com%2Fsheet.json')).toEqual({
			type: 'import-url',
			url: 'https://example.com/sheet.json',
		});
		expect(parseShareHashRoute('#/theme?primary=8b1e3f&label=Palette')).toEqual({
			type: 'theme',
			patch: { primaryColor: '#8b1e3f', label: 'Palette' },
		});
		expect(parseShareHashRoute('#/share-target')).toEqual({ type: 'share-target' });
		expect(parseShareHashRoute('#/play')).toBeNull();
	});

	it('allows https URLs and rejects javascript/data/external http URLs', () => {
		expect(isAllowedExternalShareUrl('https://raw.githubusercontent.com/user/repo/main/sheet.json')).not.toBeNull();
		expect(isAllowedExternalShareUrl('http://localhost:8080/sheet.json')).not.toBeNull();
		expect(isAllowedExternalShareUrl('http://example.com/sheet.json')).toBeNull();
		expect(isAllowedExternalShareUrl('javascript:alert(1)')).toBeNull();
		expect(isAllowedExternalShareUrl('data:application/json,{}')).toBeNull();
	});
});

import { describe, it, expect } from 'vitest';
import worker from '../src/index.ts';
import type { Env, KVNamespaceLike, SharePayloadResponse } from '../src/types.ts';

function createMockKV(): KVNamespaceLike & { store: Map<string, string> } {
	const store = new Map<string, string>();
	return {
		store,
		async get(key: string, type?: 'text' | 'json') {
			const val = store.get(key);
			if (val === undefined) return null;
			return type === 'json' ? JSON.parse(val) : val;
		},
		async put(key: string, value: string) {
			store.set(key, value);
		},
	};
}

function makeEnv(withKv = true): Env {
	return {
		APP_ORIGIN: 'https://characters.lynnjones.rocks',
		API_ORIGIN: 'https://api.characters.lynnjones.rocks',
		...(withKv ? { CURIO_SHARE_KV: createMockKV() } : {}),
	};
}

const VALID_TEMPLATE = {
	id: 'tpl-1',
	listing: {
		title: 'Crimson Tide',
		genre: 'Swashbuckling',
		description: 'A swashbuckling Cortex template',
	},
	character: {
		schema: '0.2',
		name: 'Crimson Tide',
		description: 'A swashbuckling Cortex template',
		view: {
			primaryColor: '#8b1e3f',
			secondaryColor: '#f5ebe0',
			accentColor: '#e09f3e',
		},
		sets: {
			Name: {
				view: { layoutStyle: 'name', order: 0 },
				traits: { Captain: {} },
			},
			Distinctions: {
				view: { layoutStyle: 'list', order: 1 },
				traits: { Bold: { dice: ['d8'] } },
			},
		},
	},
};

describe('Character Curio Share API Worker', () => {
	it('returns healthy status on GET /v1/health', async () => {
		const res = await worker.fetch(new Request('https://api.characters.lynnjones.rocks/v1/health'), makeEnv(true));
		expect(res.status).toBe(200);
		const body = (await res.json()) as { ok: boolean; kvConfigured: boolean };
		expect(body.ok).toBe(true);
		expect(body.kvConfigured).toBe(true);
	});

	it('handles CORS preflight OPTIONS cleanly', async () => {
		const req = new Request('https://api.characters.lynnjones.rocks/v1/share', {
			method: 'OPTIONS',
			headers: { Origin: 'https://lynn0702.github.io' },
		});
		const res = await worker.fetch(req, makeEnv(true));
		expect(res.status).toBe(204);
		expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
	});

	it('validates schema 0.2 templates and rejects legacy payloads on POST /v1/validate', async () => {
		const env = makeEnv(true);
		const okRes = await worker.fetch(
			new Request('https://api.characters.lynnjones.rocks/v1/validate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(VALID_TEMPLATE),
			}),
			env,
		);
		expect(okRes.status).toBe(200);
		const okBody = (await okRes.json()) as { valid: boolean; kind: string; summary: { setCount: number } };
		expect(okBody.valid).toBe(true);
		expect(okBody.kind).toBe('template');
		expect(okBody.summary.setCount).toBe(1);

		const badRes = await worker.fetch(
			new Request('https://api.characters.lynnjones.rocks/v1/validate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ schema: '0.1', name: 'Legacy' }),
			}),
			env,
		);
		expect(badRes.status).toBe(422);
		const badBody = (await badRes.json()) as { valid: boolean; errors: string[] };
		expect(badBody.valid).toBe(false);
		expect(badBody.errors.length).toBeGreaterThan(0);
	});

	it('creates a short share link in KV and retrieves it via GET /v1/share/:id', async () => {
		const env = makeEnv(true);
		const createRes = await worker.fetch(
			new Request('https://api.characters.lynnjones.rocks/v1/share', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(VALID_TEMPLATE),
			}),
			env,
		);
		expect(createRes.status).toBe(201);
		const created = (await createRes.json()) as SharePayloadResponse;
		expect(created.shareId).toMatch(/^[A-Za-z0-9_-]{8}$/);
		expect(created.storedInKv).toBe(true);
		expect(created.shareUrl).toBe(`https://characters.lynnjones.rocks/#/share/${created.shareId}`);
		expect(created.previewUrl).toBe(`https://api.characters.lynnjones.rocks/v1/preview/${created.shareId}`);
		expect(created.statelessHashUrl).toContain('#/share/data/');

		const getRes = await worker.fetch(
			new Request(`https://api.characters.lynnjones.rocks/v1/share/${created.shareId}`),
			env,
		);
		expect(getRes.status).toBe(200);
		const fetched = (await getRes.json()) as typeof VALID_TEMPLATE;
		expect(fetched.listing.title).toBe('Crimson Tide');

		const missingRes = await worker.fetch(
			new Request('https://api.characters.lynnjones.rocks/v1/share/missing99'),
			env,
		);
		expect(missingRes.status).toBe(404);
	});

	it('falls back to stateless hash URL when KV is not configured', async () => {
		const env = makeEnv(false);
		const res = await worker.fetch(
			new Request('https://api.characters.lynnjones.rocks/v1/share', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(VALID_TEMPLATE),
			}),
			env,
		);
		expect(res.status).toBe(201);
		const body = (await res.json()) as SharePayloadResponse;
		expect(body.storedInKv).toBe(false);
		expect(body.shareUrl).toBe(body.statelessHashUrl);
	});

	it('renders OpenGraph HTML and escaped SVG preview cards on /v1/preview/:id(.svg)', async () => {
		const env = makeEnv(true);
		const xssTemplate = {
			...VALID_TEMPLATE,
			listing: {
				...VALID_TEMPLATE.listing,
				title: '<script>alert("xss")</script> & Sons',
				description: 'A "dangerous" <tag> description',
			},
			character: {
				...VALID_TEMPLATE.character,
				name: '<script>alert("xss")</script> & Sons',
				description: 'A "dangerous" <tag> description',
			},
		};
		const createRes = await worker.fetch(
			new Request('https://api.characters.lynnjones.rocks/v1/share', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(xssTemplate),
			}),
			env,
		);
		expect(createRes.status).toBe(201);
		const created = (await createRes.json()) as SharePayloadResponse;

		const htmlRes = await worker.fetch(
			new Request(`https://api.characters.lynnjones.rocks/v1/preview/${created.shareId}`),
			env,
		);
		expect(htmlRes.status).toBe(200);
		expect(htmlRes.headers.get('Content-Type')).toContain('text/html');
		const html = await htmlRes.text();
		expect(html).toContain('og:title');
		expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
		expect(html).not.toContain('<script>alert("xss")</script>');

		const svgRes = await worker.fetch(
			new Request(`https://api.characters.lynnjones.rocks/v1/preview/${created.shareId}.svg`),
			env,
		);
		expect(svgRes.status).toBe(200);
		expect(svgRes.headers.get('Content-Type')).toContain('image/svg+xml');
		const svg = await svgRes.text();
		expect(svg).toContain('<svg');
		expect(svg).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
		expect(svg).not.toContain('<script>alert');
	});

	it('validates and shares multi-curiosity bundle packs', async () => {
		const env = makeEnv(true);
		const pack = {
			version: '0.2',
			type: 'bundle',
			title: 'Starter Party',
			characters: [VALID_TEMPLATE.character, { ...VALID_TEMPLATE.character, name: 'Starlance' }],
		};
		const valRes = await worker.fetch(
			new Request('https://api.characters.lynnjones.rocks/v1/validate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(pack),
			}),
			env,
		);
		expect(valRes.status).toBe(200);
		const valBody = (await valRes.json()) as { valid: boolean; kind: string; summary: { setCount: number } };
		expect(valBody.valid).toBe(true);
		expect(valBody.kind).toBe('bundle');
		expect(valBody.summary.setCount).toBe(2);

		const shareRes = await worker.fetch(
			new Request('https://api.characters.lynnjones.rocks/v1/share', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(pack),
			}),
			env,
		);
		expect(shareRes.status).toBe(201);
		const shared = (await shareRes.json()) as SharePayloadResponse;
		const svgRes = await worker.fetch(
			new Request(`https://api.characters.lynnjones.rocks/v1/preview/${shared.shareId}.svg`),
			env,
		);
		expect(svgRes.status).toBe(200);
		const svg = await svgRes.text();
		expect(svg).toContain('CURIOSITIES (2)');
	});
});

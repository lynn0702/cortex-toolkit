import { errorResponse, jsonResponse } from '../utils/cors.ts';
import { MAX_PAYLOAD_BYTES, validateCurioPayload } from '../utils/validate.ts';
import type { Env, SharePayloadRequest, SharePayloadResponse } from '../types.ts';

const DEFAULT_APP_ORIGIN = 'https://characters.lynnjones.rocks';
const DEFAULT_API_ORIGIN = 'https://character-curio-edge-api.lynn-jones-0702.workers.dev';
const MAX_TTL_SECONDS = 2592000; // 30 days

export function generateShortId(length = 8): string {
	const chars = '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	let out = '';
	for (let i = 0; i < length; i++) {
		out += chars[bytes[i] % chars.length];
	}
	return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function encodeStatelessToken(payload: unknown): Promise<string> {
	const utf8 = new TextEncoder().encode(JSON.stringify(payload));
	if (typeof CompressionStream !== 'undefined') {
		try {
			const cs = new CompressionStream('deflate-raw');
			const writer = cs.writable.getWriter();
			const copy = new Uint8Array(utf8.byteLength);
			copy.set(utf8);
			await writer.write(copy);
			await writer.close();
			const reader = cs.readable.getReader();
			const chunks: Uint8Array[] = [];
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
			if (out.byteLength < utf8.byteLength) {
				return 'z.' + bytesToBase64Url(out);
			}
		} catch {
			// Fall back to uncompressed base64url
		}
	}
	return 'u.' + bytesToBase64Url(utf8);
}

export async function handleCreateShare(request: Request, env: Env): Promise<Response> {
	if (request.method !== 'POST') {
		return errorResponse('Method Not Allowed. Use POST.', 405);
	}

	let rawText: string;
	try {
		rawText = await request.text();
	} catch (err) {
		return errorResponse(`Could not read request body: ${(err as Error).message}`, 400);
	}

	if (new TextEncoder().encode(rawText).byteLength > MAX_PAYLOAD_BYTES) {
		return errorResponse(`Payload exceeds ${MAX_PAYLOAD_BYTES} byte limit.`, 413);
	}

	let body: unknown;
	try {
		body = JSON.parse(rawText);
	} catch (err) {
		return errorResponse(`Invalid JSON: ${(err as Error).message}`, 400);
	}

	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return errorResponse('Payload must be a JSON object.', 400);
	}

	const req = body as SharePayloadRequest;
	const payloadToStore = req.payload !== undefined ? req.payload : body;
	const validation = validateCurioPayload(payloadToStore);
	if (!validation.valid) {
		return jsonResponse({ error: 'Invalid Character Curio payload.', details: validation.errors }, 422);
	}

	const shortId = generateShortId(8);
	const ttlSeconds =
		req.ttlSeconds && Number.isFinite(req.ttlSeconds) && req.ttlSeconds > 0 && req.ttlSeconds <= MAX_TTL_SECONDS
			? Math.floor(req.ttlSeconds)
			: MAX_TTL_SECONDS;
	const now = Math.floor(Date.now() / 1000);
	const expiresAt = now + ttlSeconds;

	let storedInKv = false;
	if (env.CURIO_SHARE_KV) {
		try {
			await env.CURIO_SHARE_KV.put(shortId, JSON.stringify(payloadToStore), {
				expirationTtl: ttlSeconds,
				metadata: {
					title: req.title || validation.summary?.title || 'Shared Character Curio',
					kind: req.kind || validation.kind,
					createdAt: now,
					expiresAt,
				},
			});
			storedInKv = true;
		} catch {
			// Fall through to stateless response
		}
	}

	const appOrigin = (env.APP_ORIGIN || DEFAULT_APP_ORIGIN).replace(/\/+$/, '');
	const apiOrigin = (env.API_ORIGIN || DEFAULT_API_ORIGIN).replace(/\/+$/, '');
	const token = await encodeStatelessToken(payloadToStore);
	const statelessHashUrl = `${appOrigin}/#/share/data/${token}`;
	const shareUrl = storedInKv ? `${appOrigin}/#/share/${shortId}` : statelessHashUrl;
	const previewUrl = `${apiOrigin}/v1/preview/${shortId}`;

	const response: SharePayloadResponse = {
		shareId: shortId,
		shareUrl,
		previewUrl,
		statelessHashUrl,
		expiresAt,
		storedInKv,
	};

	return jsonResponse(response, 201);
}

export async function handleGetShare(shareId: string, env: Env): Promise<Response> {
	if (!shareId || !/^[a-zA-Z0-9_-]{4,32}$/.test(shareId)) {
		return errorResponse('Invalid shareId.', 400);
	}

	if (!env.CURIO_SHARE_KV) {
		return errorResponse('Ephemeral KV storage is not configured on this worker instance.', 501);
	}

	try {
		const data = await env.CURIO_SHARE_KV.get(shareId, 'json');
		if (!data) {
			return errorResponse('Share link has expired or does not exist.', 404);
		}
		return jsonResponse(data, 200, {
			'Cache-Control': 'public, max-age=3600',
		});
	} catch (err) {
		return errorResponse(`Failed to retrieve share: ${(err as Error).message}`, 500);
	}
}

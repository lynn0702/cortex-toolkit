import { jsonResponse } from '../utils/cors.ts';
import type { Env } from '../types.ts';

export function handleHealth(env: Env): Response {
	return jsonResponse({
		ok: true,
		service: 'character-curio-edge-api',
		version: '1.0.0',
		kvConfigured: Boolean(env.CURIO_SHARE_KV),
		endpoints: [
			'GET /v1/health',
			'POST /v1/validate',
			'POST /v1/share',
			'GET /v1/share/:id',
			'GET /v1/preview/:id',
			'GET /v1/preview/:id.svg',
		],
	});
}

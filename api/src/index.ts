import { errorResponse, handleOptions } from './utils/cors.ts';
import { handleHealth } from './endpoints/health.ts';
import { handleValidate } from './endpoints/validate.ts';
import { handleCreateShare, handleGetShare } from './endpoints/share.ts';
import { handlePreview } from './endpoints/preview.ts';
import type { Env, ExecutionContextLike } from './types.ts';

export default {
	async fetch(request: Request, env: Env, _ctx?: ExecutionContextLike): Promise<Response> {
		if (request.method === 'OPTIONS') {
			return handleOptions();
		}

		const url = new URL(request.url);
		const pathname = url.pathname.replace(/\/+$/, '') || '/';

		if (pathname === '/' || pathname === '/v1/health' || pathname === '/health') {
			return handleHealth(env);
		}

		if (pathname === '/v1/validate') {
			return handleValidate(request);
		}

		if (pathname === '/v1/share') {
			return handleCreateShare(request, env);
		}

		if (pathname.startsWith('/v1/share/')) {
			const shareId = pathname.slice('/v1/share/'.length);
			return handleGetShare(shareId, env);
		}

		if (pathname.startsWith('/v1/preview/')) {
			const raw = pathname.slice('/v1/preview/'.length);
			const asSvg = raw.endsWith('.svg');
			const shareId = asSvg ? raw.slice(0, -4) : raw;
			return handlePreview(request, env, shareId, asSvg);
		}

		return errorResponse(`Route not found: ${pathname}`, 404);
	},
};

import { errorResponse, textResponse } from '../utils/cors.ts';
import { validateCurioPayload } from '../utils/validate.ts';
import type { Env, ValidationSummary } from '../types.ts';

const DEFAULT_APP_ORIGIN = 'https://characters.lynnjones.rocks';
const DEFAULT_API_ORIGIN = 'https://character-curio-edge-api.lynn-jones-0702.workers.dev';

function escapeXml(str: string): string {
	return str
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function renderPreviewSvg(summary: ValidationSummary): string {
	const title = escapeXml(summary.title || 'Character Curio Sheet');
	const subtitle = escapeXml(summary.subtitle || summary.genre || 'Cortex Prime Sheet Template');
	const primary = escapeXml(summary.primaryColor);
	const accent = escapeXml(summary.accentColor);

	const pills = summary.setNames.slice(0, 8);
	let pillsSvg = '';
	let x = 72;
	let y = 390;
	for (const name of pills) {
		const label = escapeXml(name.slice(0, 22));
		const w = Math.max(96, label.length * 11 + 36);
		if (x + w > 1128) {
			x = 72;
			y += 52;
		}
		pillsSvg += `<g transform="translate(${x}, ${y})">
			<rect width="${w}" height="38" rx="19" fill="#1e293b" stroke="${accent}" stroke-opacity="0.55" stroke-width="1.5" />
			<text x="${w / 2}" y="24" text-anchor="middle" fill="#e2e8f0" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="600">${label}</text>
		</g>`;
		x += w + 14;
	}

	return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
	<rect width="1200" height="630" fill="#0f172a" />
	<rect x="0" y="0" width="1200" height="10" fill="${primary}" />
	<rect x="48" y="48" width="1104" height="534" rx="20" fill="#111827" stroke="#334155" stroke-width="2" />
	<rect x="72" y="88" width="210" height="32" rx="16" fill="${primary}" fill-opacity="0.22" stroke="${primary}" stroke-opacity="0.6" />
	<text x="177" y="109" text-anchor="middle" fill="#f8fafc" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="700" letter-spacing="1.5">CHARACTER CURIO</text>
	<text x="72" y="210" fill="#f8fafc" font-family="system-ui, -apple-system, sans-serif" font-size="56" font-weight="800">${title}</text>
	<text x="72" y="264" fill="#cbd5e1" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="400">${subtitle}</text>
	<line x1="72" y1="318" x2="1128" y2="318" stroke="${accent}" stroke-opacity="0.4" stroke-width="2" />
	<text x="72" y="362" fill="#94a3b8" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" letter-spacing="1.4">${summary.genre === 'Bundle' ? 'CURIOSITIES' : 'TRAIT SETS'} (${summary.setCount})</text>
	${pillsSvg}
	<text x="72" y="552" fill="#64748b" font-family="system-ui, -apple-system, sans-serif" font-size="18">characters.lynnjones.rocks</text>
</svg>`;
}

export async function handlePreview(request: Request, env: Env, shareId: string, asSvg: boolean): Promise<Response> {
	if (!shareId || !/^[a-zA-Z0-9_-]{4,32}$/.test(shareId)) {
		return errorResponse('Invalid shareId.', 400);
	}
	if (!env.CURIO_SHARE_KV) {
		return errorResponse('Ephemeral KV storage is not configured.', 501);
	}

	const data = await env.CURIO_SHARE_KV.get(shareId, 'json');
	if (!data) {
		return errorResponse('Share link has expired or does not exist.', 404);
	}

	const validated = validateCurioPayload(data);
	const summary: ValidationSummary = validated.summary || {
		title: 'Character Curio Sheet',
		subtitle: 'Cortex Prime Sheet Template',
		genre: '',
		setCount: 0,
		setNames: [],
		primaryColor: '#be123c',
		secondaryColor: '#d0efda',
		accentColor: '#0ea5e9',
	};

	const accept = request.headers.get('Accept') || '';
	if (asSvg || accept.includes('image/svg+xml')) {
		return textResponse(renderPreviewSvg(summary), 'image/svg+xml; charset=utf-8', 200, {
			'Cache-Control': 'public, max-age=3600',
		});
	}

	const appOrigin = (env.APP_ORIGIN || DEFAULT_APP_ORIGIN).replace(/\/+$/, '');
	const apiOrigin = (env.API_ORIGIN || DEFAULT_API_ORIGIN).replace(/\/+$/, '');
	const targetUrl = `${appOrigin}/#/share/${encodeURIComponent(shareId)}`;
	const imageUrl = `${apiOrigin}/v1/preview/${encodeURIComponent(shareId)}.svg`;
	const title = escapeXml(summary.title);
	const desc = escapeXml(
		summary.subtitle || summary.genre || `Cortex Prime sheet with ${summary.setCount} trait sets on Character Curio.`,
	);

	const html = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<title>${title} — Character Curio</title>
	<meta property="og:type" content="website">
	<meta property="og:title" content="${title} — Character Curio">
	<meta property="og:description" content="${desc}">
	<meta property="og:image" content="${escapeXml(imageUrl)}">
	<meta property="og:url" content="${escapeXml(targetUrl)}">
	<meta name="twitter:card" content="summary_large_image">
	<meta name="twitter:title" content="${title} — Character Curio">
	<meta name="twitter:description" content="${desc}">
	<meta name="twitter:image" content="${escapeXml(imageUrl)}">
	<meta http-equiv="refresh" content="0;url=${escapeXml(targetUrl)}">
</head>
<body>
	<p>Opening <a href="${escapeXml(targetUrl)}">${title}</a> in Character Curio…</p>
</body>
</html>`;

	return textResponse(html, 'text/html; charset=utf-8', 200, {
		'Cache-Control': 'public, max-age=300',
	});
}

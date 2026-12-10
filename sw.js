/* Character Curio — Auto-versioned Offline Service Worker */
const CACHE_PREFIX = 'character-curio-';
const CACHE_VERSION = '__CURIO_SW_VERSION__';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
const SHARE_TARGET_CACHE = 'character-curio-share-target';
const SHARE_TARGET_KEY = '/__curio_shared_payload__';
// Local PWA Share Target writes only to browser Cache Storage, so allow embedded portraits up to 5 MB (network share links remain capped at 256 KB).
const MAX_SHARED_BYTES = 5 * 1024 * 1024;

// Populated by scripts/version-assets.js --site _site during deploy.
const PRECACHE_URLS = ['__CURIO_SW_PRECACHE__'];

self.addEventListener('install', (event) => {
	const urls = PRECACHE_URLS.filter((u) => typeof u === 'string' && !u.includes('__CURIO_SW_'));
	if (urls.length === 0) {
		self.skipWaiting();
		return;
	}
	event.waitUntil(
		caches
			.open(CACHE_NAME)
			.then((cache) => cache.addAll(urls))
			.then(() => self.skipWaiting()),
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== SHARE_TARGET_CACHE)
						.map((key) => caches.delete(key)),
				),
			)
			.then(() => self.clients.claim()),
	);
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin) return;

	if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
		event.respondWith(
			(async () => {
				try {
					const formData = await req.formData();
					const file = formData.get('file');
					let text = '';
					if (file && typeof file !== 'string' && typeof file.text === 'function') {
						text = await file.text();
					} else {
						const rawText = formData.get('text');
						if (typeof rawText === 'string') text = rawText;
					}
					if (text && new TextEncoder().encode(text).byteLength <= MAX_SHARED_BYTES) {
						JSON.parse(text);
						const cache = await caches.open(SHARE_TARGET_CACHE);
						await cache.put(
							SHARE_TARGET_KEY,
							new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8' } }),
						);
					}
				} catch {
					// Ignore malformed share payloads and redirect cleanly
				}
				return Response.redirect('./#/share-target', 303);
			})(),
		);
		return;
	}

	if (req.method !== 'GET') return;

	if (req.mode === 'navigate') {
		event.respondWith(
			fetch(req)
				.then((res) => {
					if (res && res.ok) {
						const copy = res.clone();
						caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
					}
					return res;
				})
				.catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./'))),
		);
		return;
	}

	event.respondWith(
		caches.match(req).then((cached) => {
			if (cached) return cached;
			return fetch(req).then((res) => {
				if (res && res.ok && res.type === 'basic') {
					const copy = res.clone();
					caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
				}
				return res;
			});
		}),
	);
});

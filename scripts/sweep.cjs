// Portable 30-template visual, geometry, contrast, and print-parity sweep.
// Usage:
//   node scripts/sweep.cjs [--shots] [--shots-dir <dir>] [--print-shots <dir>] [--only-print-shots]
//                          [--filter <substr>] [--skip-preview] [--skip-matrix] [--skip-chrome]
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = parseInt(process.env.SWEEP_PORT || '3124', 10);
const AXE_MIN_PATH = path.join(ROOT, 'node_modules', 'axe-core', 'axe.min.js');
const LAYERED_SAMPLE_PATH = path.join(ROOT, 'data', 'templates', 'snowfall-initiative.template.curio.json');

const PRINT_PARITY_IDS = [
	'alien-us',
	'brighter-stars',
	'camp-bewilderwood',
	'cosa-nostra',
	'eidolon-alpha',
	'hammerheads-character',
	'hammerheads-vehicle',
	'inheritors-character',
	'inheritors-family',
	'kitbash-hero',
	'kitbash-team',
	'misty-cove',
	'necromancer',
	'retired-aerial',
	'retired-crystalline',
	'safe-zone-colony',
	'safe-zone-survivor',
	'snowfall-initiative',
	'solarpunk-citizen',
	'solarpunk-commune',
	'spellcaught',
	'strange-towns',
	'terraverse',
	'titans-handler',
	'titans-titan',
	'trace-20',
];

function parseArgs(argv) {
	const opts = {
		shots: argv.includes('--shots'),
		shotsDir: path.join(os.tmpdir(), 'cortex-toolkit-react-sweep-shots'),
		printShotsDir: null,
		onlyPrintShots: argv.includes('--only-print-shots'),
		filter: null,
		skipPreview: argv.includes('--skip-preview'),
		skipMatrix: argv.includes('--skip-matrix'),
		skipChrome: argv.includes('--skip-chrome'),
	};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--shots-dir' && argv[i + 1]) {
			opts.shots = true;
			opts.shotsDir = path.resolve(argv[++i]);
		} else if (arg.startsWith('--shots-dir=')) {
			opts.shots = true;
			opts.shotsDir = path.resolve(arg.slice('--shots-dir='.length));
		} else if (arg === '--print-shots' && argv[i + 1]) {
			opts.printShotsDir = path.resolve(argv[++i]);
		} else if (arg.startsWith('--print-shots=')) {
			opts.printShotsDir = path.resolve(arg.slice('--print-shots='.length));
		} else if (arg === '--filter' && argv[i + 1]) {
			opts.filter = argv[++i].toLowerCase();
		} else if (arg.startsWith('--filter=')) {
			opts.filter = arg.slice('--filter='.length).toLowerCase();
		}
	}
	return opts;
}

function buildSelfHostedFontPattern() {
	try {
		const css = fs.readFileSync(path.join(ROOT, 'css', 'fonts.css'), 'utf8');
		const families = [...new Set([...css.matchAll(/font-family:\s*['"]([^'"]+)['"]/g)].map((m) => m[1].trim()))];
		if (families.length > 0) {
			const alts = families.map((fam) => fam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '(?:\\+|%20|\\s)'));
			return new RegExp(alts.join('|'), 'i');
		}
	} catch {
		// fall back to base defaults
	}
	return /josefin|open(?:\+|%20)sans|alegreya/i;
}

const SELF_HOSTED_FONT_RE = buildSelfHostedFontPattern();

function resolvePlaywrightCore() {
	if (process.env.PLAYWRIGHT_CORE_DIR) {
		return require(process.env.PLAYWRIGHT_CORE_DIR);
	}
	try {
		return require('playwright-core');
	} catch {
		// Fall through to npx cache discovery
	}
	const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
	const cacheRoots = [path.join(localAppData, 'npm-cache', '_npx'), path.join(os.homedir(), '.npm', '_npx')];
	for (const root of cacheRoots) {
		if (!fs.existsSync(root)) continue;
		for (const entry of fs.readdirSync(root)) {
			const candidate = path.join(root, entry, 'node_modules', 'playwright-core');
			if (fs.existsSync(candidate)) {
				return require(candidate);
			}
		}
	}
	throw new Error('Could not resolve playwright-core. Install it or set PLAYWRIGHT_CORE_DIR.');
}

function resolveChromeExecutable() {
	if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
		return process.env.CHROME_PATH;
	}
	const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
	const msPlaywrightDir = path.join(localAppData, 'ms-playwright');
	if (fs.existsSync(msPlaywrightDir)) {
		const dirs = fs
			.readdirSync(msPlaywrightDir)
			.filter((d) => /^chromium-/i.test(d))
			.sort()
			.reverse();
		for (const d of dirs) {
			const winExe = path.join(msPlaywrightDir, d, 'chrome-win64', 'chrome.exe');
			if (fs.existsSync(winExe)) return winExe;
			const linExe = path.join(msPlaywrightDir, d, 'chrome-linux64', 'chrome');
			if (fs.existsSync(linExe)) return linExe;
		}
	}
	const commonPaths = [
		'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
		'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
		'/usr/bin/google-chrome',
		'/usr/bin/chromium',
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	];
	for (const p of commonPaths) {
		if (fs.existsSync(p)) return p;
	}
	return undefined;
}

async function waitForServer(port, timeoutMs = 15000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const ok = await new Promise((resolve) => {
			const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
				res.resume();
				resolve(res.statusCode >= 200 && res.statusCode < 500);
			});
			req.on('error', () => resolve(false));
			req.setTimeout(1000, () => {
				req.destroy();
				resolve(false);
			});
		});
		if (ok) return;
		await new Promise((r) => setTimeout(r, 150));
	}
	throw new Error(`Timed out waiting for serve.js on port ${port}`);
}

function attachListeners(page, tag, errors, fontRequests) {
	page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${String((e && e.message) || e)}`));
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text()}`);
	});
	page.on('request', (req) => {
		const url = req.url();
		if (/fonts\.googleapis\.com/i.test(url) && SELF_HOSTED_FONT_RE.test(url)) {
			fontRequests.push(`[${tag}] blocked remote self-hosted font request: ${url}`);
		}
	});
}

async function waitForAppReady(page) {
	await page.waitForFunction(() => Boolean(window.app && window.app.storeReady), { timeout: 15000 });
	await page.evaluate(() => window.app.ensureLibraryTemplates());
}

async function createContextWithAxe(browser, width, height, theme = 'light') {
	const context = await browser.newContext({ viewport: { width, height } });
	if (fs.existsSync(AXE_MIN_PATH)) {
		await context.addInitScript({ path: AXE_MIN_PATH });
	}
	await context.addInitScript((initialTheme) => {
		try {
			localStorage.setItem('characterCurioColorScheme', initialTheme);
		} catch {
			// ignore storage errors
		}
	}, theme);
	return context;
}

async function setTheme(page, theme) {
	await page.evaluate((nextTheme) => {
		try {
			localStorage.setItem('characterCurioColorScheme', nextTheme);
		} catch {
			// ignore
		}
		if (window.app && typeof window.app.toggleDarkMode === 'function') {
			const wantDark = nextTheme === 'dark';
			if (Boolean(window.app.isDarkMode) !== wantDark) {
				window.app.toggleDarkMode();
			}
		}
		document.documentElement.setAttribute('data-theme', nextTheme);
		document.documentElement.classList.toggle('theme-dark', nextTheme === 'dark');
	}, theme);
	await page.waitForTimeout(160);
}

async function runLiveAxeAudit(page, stageLabel, errors) {
	if (!fs.existsSync(AXE_MIN_PATH)) return;
	const hasAxe = await page.evaluate(() => Boolean(window.axe));
	if (!hasAxe) return;
	const violations = await page.evaluate(async () => {
		const res = await window.axe.run(document, {
			runOnly: {
				type: 'tag',
				values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
			},
		});
		return res.violations.map((v) => ({
			id: v.id,
			impact: v.impact,
			help: v.help,
			targets: v.nodes.slice(0, 3).map((n) => n.target),
		}));
	});
	for (const v of violations) {
		errors.push(`[${stageLabel}] axe ${v.id} (${v.impact}): ${v.help} -> ${JSON.stringify(v.targets)}`);
	}
}

async function getAllTemplatesMeta(page, filter) {
	return page.evaluate((filterSubstr) => {
		const list = [];
		const seen = new Set();
		const pushItem = (id, title, source, index) => {
			if (!id || seen.has(id)) return;
			seen.add(id);
			if (filterSubstr && !id.toLowerCase().includes(filterSubstr) && !title.toLowerCase().includes(filterSubstr)) {
				return;
			}
			list.push({ id, title, source, index });
		};
		pushItem('dreamer-architect', 'Dreamer & Architect', 'dreamer', -1);
		const showcases = Array.isArray(window.characterCurioShowcaseTemplates)
			? window.characterCurioShowcaseTemplates
			: [];
		showcases.forEach((t, idx) => {
			const title = t?.character?.view?.template || t?.character?.name || t?.id || '';
			pushItem(t?.id, title, 'showcase', idx);
		});
		const lib = Array.isArray(window.characterCurioLibraryTemplates) ? window.characterCurioLibraryTemplates : [];
		lib.forEach((t, idx) => {
			const title = t?.character?.view?.template || t?.character?.name || t?.id || '';
			pushItem(t?.id, title, 'library', idx);
		});
		return list;
	}, filter);
}

// -----------------------------------------------------------------------------
// Phase 1: Dynamic Enumeration & Layered 0.2 Preview With Pre-Existing Character
// -----------------------------------------------------------------------------
async function runEnumerationAndLayeredPreviewCheck(browser, errors, fontRequests) {
	const context = await createContextWithAxe(browser, 1440, 900, 'light');
	const page = await context.newPage();
	attachListeners(page, 'phase1', errors, fontRequests);
	try {
		await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle', timeout: 30000 });
		await page.waitForSelector('.character-sheet', { timeout: 10000 });
		await waitForAppReady(page);

		// Materialize Dreamer_Architect as a real pre-existing open character (reproduces Bug 1A setup)
		const useBtn = page.locator('.btn-update-primary', { hasText: /use this template/i });
		if ((await useBtn.count()) > 0) {
			await useBtn.first().click();
			await page.waitForSelector('.character-sheet.submode-edit', { timeout: 10000 });
		}

		const counts = await page.evaluate(() => ({
			libraryBundle: Array.isArray(window.characterCurioLibraryTemplates)
				? window.characterCurioLibraryTemplates.length
				: 0,
			showcases: Array.isArray(window.characterCurioShowcaseTemplates)
				? window.characterCurioShowcaseTemplates.length
				: 0,
		}));
		const templates = await getAllTemplatesMeta(page, null);
		if (templates.length < 30) {
			errors.push(`[phase1] Expected >= 30 templates (28 library + 2 showcases), found ${templates.length}`);
		}

		// Import a layered 0.2 .template.curio.json (uses character.sets, NO traitSets) and preview via Library
		if (!fs.existsSync(LAYERED_SAMPLE_PATH)) {
			errors.push(`[phase1] Missing layered sample template: ${LAYERED_SAMPLE_PATH}`);
			return templates;
		}
		const layeredJson = JSON.parse(fs.readFileSync(LAYERED_SAMPLE_PATH, 'utf8'));
		layeredJson.id = 'snowfall-layered-test';
		layeredJson.title = 'Snowfall Layered Test';
		if (layeredJson.character?.view) {
			layeredJson.character.view.template = 'Snowfall Layered Test';
		}
		if ('traitSets' in layeredJson.character) {
			delete layeredJson.character.traitSets;
		}

		const priorCharId = await page.evaluate((entry) => {
			const prev = window.app.characterID;
			window.app.importSheetTemplate(entry);
			return prev;
		}, layeredJson);

		await page.locator('.header button[aria-label="Roster"]').first().click();
		await page.waitForSelector('.roster-button-library', { timeout: 8000 });
		await page.locator('.roster-button-library').first().click();
		await page.waitForSelector('.modal-library .library-card', { timeout: 8000 });
		const libraryUiCountBefore = await page.locator('.modal-library .library-card').count();

		const targetCard = page.locator('.modal-library .library-card', { hasText: 'Snowfall Layered Test' }).first();
		await targetCard.waitFor({ state: 'visible', timeout: 5000 });
		await targetCard
			.locator('button', { hasText: /^preview$/i })
			.first()
			.click();
		await page.waitForSelector('.template-preview-banner', { timeout: 8000 });
		await page.waitForSelector('.character-sheet', { timeout: 8000 });
		await page.waitForTimeout(150);

		const previewCheck = await page.evaluate((prevId) => {
			const sheet = document.querySelector('.character-sheet');
			const sets = sheet ? sheet.querySelectorAll('.trait-set').length : 0;
			const textLen = sheet ? sheet.textContent.trim().length : 0;
			const bannerText =
				document.querySelector('.template-preview-banner .template-banner-title')?.textContent?.trim() || '';
			return {
				isPreview: Boolean(window.app?.isPreview),
				characterID: window.app?.characterID || null,
				clobbered: window.app?.characterID === prevId,
				sets,
				textLen,
				bannerText,
			};
		}, priorCharId);

		if (!previewCheck.isPreview) {
			errors.push('[phase1:layered-preview] Expected window.app.isPreview === true');
		}
		if (previewCheck.clobbered) {
			errors.push(`[phase1:layered-preview] Preview characterID clobbered back to prior character (${priorCharId})`);
		}
		if (previewCheck.sets <= 0 || previewCheck.textLen === 0) {
			const detail = `sets=${previewCheck.sets}, textLen=${previewCheck.textLen}`;
			errors.push(`[phase1:layered-preview] Layered 0.2 template materialized blank (${detail})`);
		}

		// Verify preview persists when switching Print <-> Play
		await page.locator('button[aria-label="Print"]').first().click();
		await page.waitForSelector('.character-sheet.submode-print', { timeout: 5000 });
		await page.locator('button[aria-label="Play"]').first().click();
		await page.waitForSelector('.character-sheet.submode-play', { timeout: 5000 });
		const afterSwitchSets = await page.locator('.character-sheet .trait-set').count();
		if (afterSwitchSets <= 0) {
			errors.push('[phase1:layered-preview] Preview lost after Print <-> Play switch');
		}

		await page
			.locator('.template-preview-banner button', { hasText: /close preview/i })
			.first()
			.click();
		await page.waitForSelector('.roster', { timeout: 5000 });
		console.log(
			`[phase1] Enumerated ${templates.length} templates ` +
				`(libraryBundle=${counts.libraryBundle}, showcaseGlobal=${counts.showcases} + dreamer=1, ` +
				`libraryUiWithLayered=${libraryUiCountBefore}); layered 0.2 preview OK ` +
				`(sets=${previewCheck.sets}, banner="${previewCheck.bannerText}")`,
		);
		return templates;
	} finally {
		await context.close();
	}
}

// -----------------------------------------------------------------------------
// Phase 2: Library Preview Verification (All Library Cards) + SessionNav
// -----------------------------------------------------------------------------
async function runLibraryPreviewMatrix(browser, filter, errors, fontRequests) {
	const context = await createContextWithAxe(browser, 1440, 900, 'light');
	const page = await context.newPage();
	attachListeners(page, 'phase2', errors, fontRequests);
	try {
		await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle', timeout: 30000 });
		await page.waitForSelector('.character-sheet', { timeout: 10000 });
		await waitForAppReady(page);

		// Create a pre-existing open character first so every Library Preview tests non-clobbering
		const useBtn = page.locator('.btn-update-primary', { hasText: /use this template/i });
		if ((await useBtn.count()) > 0) {
			await useBtn.first().click();
			await page.waitForSelector('.character-sheet.submode-edit', { timeout: 10000 });
		}
		const preExistingId = await page.evaluate(() => window.app.characterID);

		await page.locator('.header button[aria-label="Roster"]').first().click();
		await page.waitForSelector('.roster-button-library', { timeout: 8000 });
		await page.locator('.roster-button-library').first().click();
		await page.waitForSelector('.modal-library .library-card', { timeout: 8000 });

		const cardTitles = await page.evaluate(() =>
			[...document.querySelectorAll('.modal-library .library-card .library-card-title')].map((el) =>
				el.textContent.trim(),
			),
		);
		if (!filter && cardTitles.length < 30) {
			errors.push(`[phase2] Expected >= 30 library cards, found ${cardTitles.length}`);
		}

		let checked = 0;
		for (let i = 0; i < cardTitles.length; i++) {
			const title = cardTitles[i];
			if (filter && !title.toLowerCase().includes(filter)) continue;

			if ((await page.locator('.modal-library').count()) === 0) {
				await page.locator('.roster-button-library').first().click();
				await page.waitForSelector('.modal-library .library-card', { timeout: 8000 });
			}
			const card = page.locator('.modal-library .library-card').nth(i);
			const previewBtn = card.locator('button', { hasText: /^preview$/i });
			if ((await previewBtn.count()) === 0) {
				errors.push(`[phase2] Library card "${title}" missing Preview button`);
				continue;
			}
			await previewBtn.first().click();
			await page.waitForSelector('.template-preview-banner', { timeout: 8000 });
			await page.waitForSelector('.character-sheet', { timeout: 8000 });
			await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

			const result = await page.evaluate(
				({ expectedTitle, prevId }) => {
					const sheet = document.querySelector('.character-sheet');
					const sets = sheet ? sheet.querySelectorAll('.trait-set').length : 0;
					const textLen = sheet ? sheet.textContent.trim().length : 0;
					const bannerTitle =
						document.querySelector('.template-preview-banner .template-banner-title')?.textContent?.trim() || '';
					const viewTemplate = window.app?.character?.view?.template || '';
					const charName = window.app?.character?.name || '';
					const charId = window.app?.characterID || null;
					const isPrev = Boolean(window.app?.isPreview);
					const norm = expectedTitle.toLowerCase();
					const allTmpls = [
						...(Array.isArray(window.characterCurioShowcaseTemplates) ? window.characterCurioShowcaseTemplates : []),
						...(Array.isArray(window.characterCurioLibraryTemplates) ? window.characterCurioLibraryTemplates : []),
					];
					const matchedEntry = allTmpls.find((t) => {
						const lTitle = String(t?.character?.view?.listing?.title || t?.title || '').toLowerCase();
						const gTitle = String(t?.character?.view?.template || '').toLowerCase();
						const cName = String(t?.character?.name || '').toLowerCase();
						return lTitle === norm || gTitle === norm || cName === norm;
					});
					const expectedCharName = String(matchedEntry?.character?.name || '').trim();
					return { sets, textLen, bannerTitle, viewTemplate, charName, charId, isPrev, prevId, expectedCharName };
				},
				{ expectedTitle: title, prevId: preExistingId },
			);

			if (!result.isPrev) {
				errors.push(`[phase2:${title}] window.app.isPreview is false`);
			}
			if (result.charId === preExistingId && !/dreamer/i.test(title)) {
				errors.push(`[phase2:${title}] Active character clobbered back to pre-existing character ${preExistingId}`);
			}
			if (result.sets <= 0 || result.textLen === 0) {
				errors.push(`[phase2:${title}] Rendered blank sheet (sets=${result.sets}, textLen=${result.textLen})`);
			}
			const normExpected = title.toLowerCase();
			const normExpectedChar = result.expectedCharName.toLowerCase();
			const matchesTitle =
				result.bannerTitle.toLowerCase().includes(normExpected) ||
				result.viewTemplate.toLowerCase().includes(normExpected) ||
				result.charName.toLowerCase().includes(normExpected) ||
				(normExpectedChar.length > 0 && result.charName.toLowerCase() === normExpectedChar);
			if (!matchesTitle) {
				const got = `banner="${result.bannerTitle}", view.template="${result.viewTemplate}", name="${result.charName}"`;
				errors.push(`[phase2:${title}] Rendered mismatch: ${got}`);
			}

			await page
				.locator('.template-preview-banner button', { hasText: /close preview/i })
				.first()
				.click();
			await page.waitForSelector('.roster', { timeout: 5000 });
			checked++;
		}

		// Test Use Template + multi-character SessionNav tab switching (>= 2 open characters)
		await page.locator('.roster-button-library').first().click();
		await page.waitForSelector('.modal-library .library-card', { timeout: 8000 });
		const snowfallCard = page.locator('.modal-library .library-card', { hasText: /snowfall initiative/i }).first();
		if ((await snowfallCard.count()) > 0) {
			await snowfallCard
				.locator('button', { hasText: /^character$/i })
				.first()
				.click();
		} else {
			await page
				.locator('.modal-library .library-card')
				.nth(1)
				.locator('button', { hasText: /^character$/i })
				.first()
				.click();
		}
		await page.waitForSelector('.character-sheet.submode-edit', { timeout: 8000 });
		await page.waitForSelector('.session-nav .session-tab', { timeout: 5000 });

		const tabState = await page.evaluate(() => ({
			openCount: window.app?.openCharacterIDs?.length || 0,
			tabCount: document.querySelectorAll('.session-nav .session-tab').length,
			activeId: window.app?.characterID || null,
		}));
		if (tabState.openCount < 2 || tabState.tabCount < 2) {
			errors.push(`[phase2:session-nav] Expected >= 2 open characters & tabs, got ${JSON.stringify(tabState)}`);
		} else {
			const inactiveTrigger = page.locator('.session-nav .session-tab:not(.active) .session-tab-trigger').first();
			await inactiveTrigger.click();
			await page.waitForTimeout(150);
			const nextId = await page.evaluate(() => window.app?.characterID || null);
			if (nextId === tabState.activeId) {
				errors.push('[phase2:session-nav] Clicking inactive SessionNav tab did not switch active character');
			}
		}

		console.log(
			`[phase2] Library UI cards rendered: ${cardTitles.length}; preview verified (${checked} cards) + SessionNav OK`,
		);
	} finally {
		await context.close();
	}
}

// -----------------------------------------------------------------------------
// Phase 3: Full Matrix Sweep (All Templates x 3 Submodes x 2 Themes x 2 Viewports)
// -----------------------------------------------------------------------------
async function runCellChecksInPage(page, label, submode, theme, errors) {
	const findings = await page.evaluate(
		({ sub, th }) => {
			const issues = [];
			const sheets = [...document.querySelectorAll('.character-sheet')];
			const sheet = sheets[0];
			if (!sheet) {
				return { issues: ['Missing .character-sheet'], sets: 0 };
			}
			const setEls = sheets.flatMap((sh) => [...sh.querySelectorAll('.trait-set')]);
			const sets = setEls.length;
			if (sets === 0) {
				issues.push('Zero .trait-set elements rendered');
			}
			if (sheets.some((sh) => sh.textContent.trim().length === 0)) {
				issues.push('Empty .character-sheet textContent');
			}

			// 1. Page horizontal overflow (edit and play)
			if (sub === 'edit' || sub === 'play') {
				const sw = document.documentElement.scrollWidth;
				const iw = window.innerWidth;
				if (sw > iw + 1) {
					issues.push(`Horizontal overflow: scrollWidth=${sw} > innerWidth=${iw}`);
				}
			}

			// Helper: resolve bounding rect of actual text nodes inside an element
			function getTextRangeBounds(el) {
				const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
				let minLeft = Infinity;
				let maxRight = -Infinity;
				let minTop = Infinity;
				let maxBottom = -Infinity;
				let hasText = false;
				let node;
				while ((node = walker.nextNode())) {
					if (!node.nodeValue || !node.nodeValue.trim()) continue;
					const range = document.createRange();
					range.selectNodeContents(node);
					const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
					for (const r of rects) {
						hasText = true;
						if (r.left < minLeft) minLeft = r.left;
						if (r.right > maxRight) maxRight = r.right;
						if (r.top < minTop) minTop = r.top;
						if (r.bottom > maxBottom) maxBottom = r.bottom;
					}
				}
				return hasText ? { left: minLeft, right: maxRight, top: minTop, bottom: maxBottom } : null;
			}

			// 2. Trait-set header containment & sibling non-overlap
			const headerEntries = [];
			for (let i = 0; i < setEls.length; i++) {
				const setEl = setEls[i];
				const setRect = setEl.getBoundingClientRect();
				if (setRect.width < 2 || setRect.height < 2) continue;

				const setName = setEl.getAttribute('data-set-name') || setEl.getAttribute('data-set-index') || String(i);
				const pageEl = setEl.closest('.page');
				const headerEl = setEl.querySelector(':scope > .trait-set-header');
				const innerEl = setEl.querySelector(':scope > .trait-set-header > .trait-set-header-inner');

				if (headerEl && innerEl) {
					const headerRect = headerEl.getBoundingClientRect();
					const innerRect = innerEl.getBoundingClientRect();
					if (innerRect.width >= 1 && innerRect.height >= 1) {
						const cs = getComputedStyle(innerEl);
						const isVertical = /vertical/i.test(cs.writingMode) || setEl.classList.contains('trait-set-header-left');
						const textBounds = getTextRangeBounds(innerEl);

						if (isVertical) {
							if (
								innerRect.left < setRect.left - 2 ||
								innerRect.right > setRect.right + 2 ||
								innerRect.top < setRect.top - 2 ||
								innerRect.bottom > setRect.bottom + 2
							) {
								const ib = `${Math.round(innerRect.left)},${Math.round(innerRect.top)},${Math.round(innerRect.right)},${Math.round(innerRect.bottom)}`;
								const sb = `${Math.round(setRect.left)},${Math.round(setRect.top)},${Math.round(setRect.right)},${Math.round(setRect.bottom)}`;
								issues.push(`Vertical header "${setName}" overflows trait-set bounds: inner=(${ib}) vs set=(${sb})`);
							}
						} else {
							const checkLeft = textBounds ? Math.min(innerRect.left, textBounds.left) : innerRect.left;
							const checkRight = textBounds ? Math.max(innerRect.right, textBounds.right) : innerRect.right;
							if (checkLeft < setRect.left - 2 || checkRight > setRect.right + 2) {
								const hb = `[${Math.round(checkLeft)},${Math.round(checkRight)}]`;
								const sb = `[${Math.round(setRect.left)},${Math.round(setRect.right)}]`;
								issues.push(`Header "${setName}" overspills trait-set horizontally: header=${hb} vs set=${sb}`);
							}
							const hWalker = document.createTreeWalker(innerEl, NodeFilter.SHOW_TEXT);
							let hNode;
							while ((hNode = hWalker.nextNode())) {
								const val = hNode.nodeValue || '';
								for (const match of val.matchAll(/\S+/g)) {
									const word = match[0];
									if (word.length < 2) continue;
									const r = document.createRange();
									r.setStart(hNode, match.index);
									r.setEnd(hNode, match.index + word.length);
									const rects = [...r.getClientRects()].filter((cr) => cr.width > 0.5 && cr.height > 0.5);
									if (rects.length > 1) {
										const lines = [];
										for (const cr of rects) {
											if (!lines.some((y) => Math.abs(y - cr.top) < 3)) lines.push(cr.top);
										}
										if (lines.length > 1) {
											issues.push(`Mid-word wrap on "${word}" inside header "${setName}"`);
										}
									}
								}
							}
						}

						headerEntries.push({
							setIndex: i,
							setName,
							pageEl,
							rect: {
								left: textBounds ? Math.min(headerRect.left, textBounds.left) : headerRect.left,
								right: textBounds ? Math.max(headerRect.right, textBounds.right) : headerRect.right,
								top: headerRect.top,
								bottom: headerRect.bottom,
							},
						});
					}
				}

				// 3. Button mid-word break & clipping check (Edit mode)
				if (sub === 'edit') {
					const buttons = [...setEl.querySelectorAll('.preview-button')];
					for (const btn of buttons) {
						const btnRect = btn.getBoundingClientRect();
						if (btnRect.width < 1 || btnRect.height < 1) continue;
						if (btnRect.left < setRect.left - 2 || btnRect.right > setRect.right + 2) {
							const bb = `[${Math.round(btnRect.left)},${Math.round(btnRect.right)}]`;
							const sb = `[${Math.round(setRect.left)},${Math.round(setRect.right)}]`;
							issues.push(
								`Button "${btn.textContent.trim()}" in "${setName}" overflows trait-set: btn=${bb} vs set=${sb}`,
							);
						}
						const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
						let tNode;
						while ((tNode = walker.nextNode())) {
							const val = tNode.nodeValue || '';
							for (const match of val.matchAll(/\S+/g)) {
								const word = match[0];
								if (word.length < 2) continue;
								const r = document.createRange();
								r.setStart(tNode, match.index);
								r.setEnd(tNode, match.index + word.length);
								const rects = [...r.getClientRects()].filter((cr) => cr.width > 0.5 && cr.height > 0.5);
								if (rects.length > 1) {
									const lines = [];
									for (const cr of rects) {
										if (!lines.some((y) => Math.abs(y - cr.top) < 3)) lines.push(cr.top);
									}
									if (lines.length > 1) {
										issues.push(`Mid-word wrap on "${word}" inside .preview-button in "${setName}"`);
									}
								}
							}
						}
					}
				}
			}

			// Sibling header overlap check (same page, distinct trait-sets)
			for (let a = 0; a < headerEntries.length; a++) {
				for (let b = a + 1; b < headerEntries.length; b++) {
					const A = headerEntries[a];
					const B = headerEntries[b];
					if (A.pageEl && B.pageEl && A.pageEl !== B.pageEl) continue;
					const overlapX = Math.min(A.rect.right, B.rect.right) - Math.max(A.rect.left, B.rect.left);
					const overlapY = Math.min(A.rect.bottom, B.rect.bottom) - Math.max(A.rect.top, B.rect.top);
					if (overlapX > 2 && overlapY > 2) {
						issues.push(`Sibling header collision between "${A.setName}" and "${B.setName}"`);
					}
				}
			}

			// 4. Print Dark-Mode Immunity
			if (sub === 'print' && th === 'dark') {
				const canvas = document.createElement('canvas');
				canvas.width = 1;
				canvas.height = 1;
				const ctx = canvas.getContext('2d');
				function toRgb(colorStr) {
					if (!ctx || !colorStr) return [255, 255, 255, 1];
					ctx.clearRect(0, 0, 1, 1);
					ctx.fillStyle = '#ffffff';
					ctx.fillStyle = colorStr;
					ctx.fillRect(0, 0, 1, 1);
					const d = ctx.getImageData(0, 0, 1, 1).data;
					return [d[0], d[1], d[2], d[3] / 255];
				}
				function luminance(rgb) {
					const c = [rgb[0], rgb[1], rgb[2]].map((v) => {
						const s = v / 255;
						return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
					});
					return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
				}
				const pageEl = sheet.querySelector('.page');
				if (pageEl) {
					const bgStr = getComputedStyle(pageEl).backgroundColor;
					const bgRgb = toRgb(bgStr);
					const bgLum = luminance(bgRgb);
					if (bgLum <= 0.7) {
						issues.push(`Print page dark-mode leak: bg=${bgStr} luminance=${bgLum.toFixed(3)} <= 0.7`);
					}
					const inkEl = sheet.querySelector('.trait-name, .sheet-cell-content, .page') || pageEl;
					const inkStr = getComputedStyle(inkEl).color;
					const inkLum = luminance(toRgb(inkStr));
					const contrast = (Math.max(bgLum, inkLum) + 0.05) / (Math.min(bgLum, inkLum) + 0.05);
					if (contrast < 4.5) {
						issues.push(
							`Print ink contrast too low in dark mode: ${contrast.toFixed(2)} < 4.5 (${inkStr} on ${bgStr})`,
						);
					}
				}
			}

			return { issues, sets };
		},
		{ sub: submode, th: theme },
	);

	for (const issue of findings.issues) {
		errors.push(`[${label}] ${issue}`);
	}
}

async function runFullMatrixSweep(browser, templates, opts, errors, fontRequests) {
	const viewports = [
		{ name: 'desktop', width: 1440, height: 900 },
		{ name: 'mobile', width: 390, height: 844 },
	];
	const themes = ['light', 'dark'];
	const submodes = ['edit', 'play', 'print'];

	let totalCells = 0;
	const startTime = Date.now();

	for (const vp of viewports) {
		for (const theme of themes) {
			const context = await createContextWithAxe(browser, vp.width, vp.height, theme);
			const page = await context.newPage();
			attachListeners(page, `matrix:${vp.name}:${theme}`, errors, fontRequests);

			try {
				await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle', timeout: 30000 });
				await page.waitForSelector('.character-sheet', { timeout: 10000 });
				await waitForAppReady(page);
				await setTheme(page, theme);

				for (const tmpl of templates) {
					for (const submode of submodes) {
						totalCells++;
						const label = `${tmpl.id}|${submode}|${theme}|${vp.name}`;
						await page.evaluate(
							({ t, sub }) => {
								let entry;
								if (t.source === 'dreamer') {
									entry = undefined;
								} else if (t.source === 'showcase') {
									entry = window.characterCurioShowcaseTemplates[t.index];
								} else {
									entry = window.characterCurioLibraryTemplates[t.index];
								}
								window.app.openPreview(entry);
								window.app.setMode('character', sub, false);
							},
							{ t: tmpl, sub: submode },
						);

						await page.waitForSelector(`.character-sheet.submode-${submode}`, { timeout: 8000 });
						await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
						await runCellChecksInPage(page, label, submode, theme, errors);

						if (opts.shots && submode === 'print' && theme === 'light' && vp.name === 'desktop') {
							fs.mkdirSync(opts.shotsDir, { recursive: true });
							await page.screenshot({ path: path.join(opts.shotsDir, `${tmpl.id}-print.png`), fullPage: true });
						}
					}
				}
			} finally {
				await context.close();
			}
		}
	}

	const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
	console.log(`[phase3] Full matrix sweep complete: ${totalCells} cells in ${elapsedSec}s`);
}

// -----------------------------------------------------------------------------
// Phase 4: Chrome, Contrast, Inline Exclusivity, Escape & Axe Audits
// -----------------------------------------------------------------------------
async function measureChromeContrast(page, label, selectors, errors) {
	const results = await page.evaluate((sels) => {
		const canvas = document.createElement('canvas');
		canvas.width = 1;
		canvas.height = 1;
		const ctx = canvas.getContext('2d');
		function parseRgba(str) {
			if (!ctx || !str || str === 'transparent') return [0, 0, 0, 0];
			ctx.clearRect(0, 0, 1, 1);
			ctx.fillStyle = 'rgba(0, 0, 0, 0)';
			ctx.fillStyle = str;
			ctx.fillRect(0, 0, 1, 1);
			const d = ctx.getImageData(0, 0, 1, 1).data;
			return [d[0], d[1], d[2], d[3] / 255];
		}
		function blendOver(fg, bg) {
			const a = fg[3] + bg[3] * (1 - fg[3]);
			if (a <= 0) return [255, 255, 255, 1];
			return [
				(fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
				(fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
				(fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
				a,
			];
		}
		function effectiveBg(el) {
			const stack = [];
			let cur = el;
			while (cur && cur.nodeType === 1) {
				stack.unshift(getComputedStyle(cur).backgroundColor);
				cur = cur.parentElement;
			}
			const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
			let acc = isDark ? [15, 23, 42, 1] : [255, 255, 255, 1];
			for (const layerStr of stack) {
				const rgba = parseRgba(layerStr);
				if (rgba[3] > 0) acc = blendOver(rgba, acc);
			}
			return acc;
		}
		function luminance(rgb) {
			const c = [rgb[0], rgb[1], rgb[2]].map((v) => {
				const s = v / 255;
				return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
			});
			return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
		}

		const out = [];
		for (const sel of sels) {
			const els = [...document.querySelectorAll(sel)].filter((el) => {
				const r = el.getBoundingClientRect();
				return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
			});
			for (const el of els) {
				const cs = getComputedStyle(el);
				const fg = parseRgba(cs.color);
				const bg = effectiveBg(el);
				const effFg = fg[3] < 1 ? blendOver(fg, bg) : fg;
				const l1 = luminance(effFg);
				const l2 = luminance(bg);
				const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
				out.push({
					selector: sel,
					text: el.textContent.trim().slice(0, 32),
					ratio,
					fg: cs.color,
					bg: `rgb(${Math.round(bg[0])}, ${Math.round(bg[1])}, ${Math.round(bg[2])})`,
				});
			}
		}
		return out;
	}, selectors);

	for (const r of results) {
		if (r.ratio < 4.5) {
			errors.push(
				`[${label}] Contrast ${r.ratio.toFixed(2)}:1 < 4.5:1 on ${r.selector} ("${r.text}") fg=${r.fg} bg=${r.bg}`,
			);
		}
	}
}

async function verifyContainedInViewport(page, label, selector, errors) {
	const check = await page.evaluate((sel) => {
		const el = document.querySelector(sel);
		if (!el) return { found: false };
		const r = el.getBoundingClientRect();
		return {
			found: true,
			visible: r.width > 0 && r.height > 0,
			left: r.left,
			right: r.right,
			top: r.top,
			bottom: r.bottom,
			iw: window.innerWidth,
			ih: window.innerHeight,
		};
	}, selector);
	if (!check.found || !check.visible) {
		errors.push(`[${label}] Expected visible element ${selector}`);
		return;
	}
	if (check.left < -2 || check.right > check.iw + 2) {
		const bounds = `[${Math.round(check.left)}, ${Math.round(check.right)}] vs [0, ${check.iw}]`;
		errors.push(`[${label}] ${selector} clipped horizontally outside viewport ${bounds}`);
	}
}

async function countActiveInlineBars(page) {
	return page.evaluate(() => {
		const sels = [
			'.inline-style-bar',
			'.inline-rating-bar',
			'.set-inline-part-drawer',
			'.inline-add-set-drawer',
			'.pool-add-picker',
		];
		return sels.reduce((sum, s) => {
			const visible = [...document.querySelectorAll(s)].filter((el) => {
				const r = el.getBoundingClientRect();
				return r.width > 0 && r.height > 0;
			});
			return sum + visible.length;
		}, 0);
	});
}

async function runChromeAndInteractiveChecks(browser, opts, errors, fontRequests) {
	const configs = [
		{ name: 'desktop', width: 1440, height: 900 },
		{ name: 'mobile', width: 390, height: 844 },
	];
	const themes = ['light', 'dark'];

	for (const cfg of configs) {
		for (const theme of themes) {
			const context = await createContextWithAxe(browser, cfg.width, cfg.height, theme);
			const page = await context.newPage();
			const tag = `chrome:${cfg.name}:${theme}`;
			attachListeners(page, tag, errors, fontRequests);

			try {
				await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle', timeout: 30000 });
				await page.waitForSelector('.character-sheet', { timeout: 10000 });
				await waitForAppReady(page);
				await setTheme(page, theme);

				// Create 2 open characters from library (Dreamer_Architect + Snowfall Initiative)
				const useBtn = page.locator('.btn-update-primary', { hasText: /use this template/i });
				if ((await useBtn.count()) > 0) {
					await useBtn.first().click();
					await page.waitForSelector('.character-sheet.submode-edit', { timeout: 8000 });
				}
				await page.evaluate(() => {
					const snowfall = window.characterCurioLibraryTemplates.find((t) => t.id === 'snowfall-initiative');
					if (snowfall) window.app.createFromLibrary(snowfall, false, false);
				});
				await page.waitForSelector('.character-sheet.submode-edit', { timeout: 8000 });
				await page.waitForTimeout(200);
				if (opts.shots) {
					fs.mkdirSync(opts.shotsDir, { recursive: true });
					await page.screenshot({ path: path.join(opts.shotsDir, `ui-${cfg.name}-${theme}-snowfall-edit.png`) });
				}

				// 1. SessionNav contrast on Desktop
				if (cfg.name === 'desktop') {
					await page.waitForSelector('.session-nav .session-tab.active', { timeout: 5000 });
					await measureChromeContrast(
						page,
						`${tag}:session-nav`,
						[
							'.session-nav .session-tab.active .session-tab-trigger',
							'.session-nav .session-tab:not(.active) .session-tab-trigger',
							'.session-nav .btn-session-add',
							'.session-nav .sheet-bar-btn',
						],
						errors,
					);
				}

				// Focus Dreamer_Architect (tab 0) so rated single-die & pool traits are present while >=2 tabs remain open
				await page.evaluate(() => {
					const ids = window.app?.openCharacterIDs || [];
					if (ids.length > 0 && window.app?.focusCharacter) {
						window.app.focusCharacter(ids[0]);
					}
				});
				await page.waitForTimeout(150);
				if (opts.shots) {
					await page.screenshot({ path: path.join(opts.shotsDir, `ui-${cfg.name}-${theme}-edit.png`) });
				}

				// 2. Single-active inline bar exclusivity & Escape dismissal (Edit mode)
				try {
					const nameInput = page.locator('.sheet-name-inline-input').first();
					if ((await nameInput.count()) > 0) {
						await nameInput.click();
						await page.waitForSelector('.inline-style-bar', { timeout: 5000 });
						await verifyContainedInViewport(page, `${tag}:inline-style-bar`, '.inline-style-bar', errors);
						const openAfterName = await countActiveInlineBars(page);
						if (openAfterName !== 1) {
							errors.push(`[${tag}:edit] Expected 1 active inline bar after name focus, got ${openAfterName}`);
						}

						// Click a set header to verify switching between inline style bars preserves single-active exclusivity
						const setHeaderInner = page.locator('.trait-set.trait-set-header-top .trait-set-header-inner').first();
						if ((await setHeaderInner.count()) > 0 && (await setHeaderInner.isVisible())) {
							await setHeaderInner.click();
							await page.waitForTimeout(120);
							const openAfterSet = await countActiveInlineBars(page);
							if (openAfterSet !== 1) {
								errors.push(
									`[${tag}:edit] Single-active exclusivity violated on set header: expected 1 active bar, got ${openAfterSet}`,
								);
							}
						}

						// Trigger an InlineRatingBar on a trait (add-rating, edit-rating, or a single-button single-die-value)
						const ratingTargetIdx = await page.evaluate(() => {
							const explicit = document.querySelector('.btn-canvas-add-rating, .btn-canvas-edit-rating');
							if (explicit) {
								explicit.setAttribute('data-sweep-rating-target', '1');
								return true;
							}
							const singleVals = [...document.querySelectorAll('.trait-value.single-die-value')];
							for (const sv of singleVals) {
								const btns = sv.querySelectorAll('[role="button"]');
								if (btns.length === 1 && btns[0].getBoundingClientRect().width > 0) {
									btns[0].setAttribute('data-sweep-rating-target', '1');
									return true;
								}
							}
							return false;
						});
						if (ratingTargetIdx) {
							await page.locator('[data-sweep-rating-target="1"]').first().click();
							await page.waitForSelector('.inline-rating-bar', { timeout: 5000 });
							await verifyContainedInViewport(page, `${tag}:inline-rating-bar`, '.inline-rating-bar', errors);
							const openAfterRating = await countActiveInlineBars(page);
							if (openAfterRating !== 1) {
								errors.push(
									`[${tag}:edit] Single-active exclusivity violated: expected 1 active bar, got ${openAfterRating}`,
								);
							}
						} else {
							errors.push(`[${tag}:edit] Could not locate an InlineRatingBar trigger`);
						}

						// Press Escape -> must dismiss active inline bar
						await page.keyboard.press('Escape');
						await page.waitForTimeout(150);
						const openAfterEsc = await countActiveInlineBars(page);
						if (openAfterEsc !== 0) {
							errors.push(`[${tag}:edit] Escape did not dismiss inline bar (remaining=${openAfterEsc})`);
						}
					}
				} catch (err) {
					errors.push(`[${tag}:edit-inline] ${String((err && err.message) || err)}`);
				}

				// 3. StudioPanel Properties (Edit mode) containment + axe
				try {
					const studioToggle = page.locator('.header-btn-studio, .sheet-bar-properties').first();
					if ((await studioToggle.count()) > 0 && (await studioToggle.isVisible())) {
						await studioToggle.click();
						await page.waitForSelector('.studio-panel:not(.panel-collapsed)', { timeout: 5000 });
						await page.waitForTimeout(380);
						await verifyContainedInViewport(
							page,
							`${tag}:studio-properties`,
							'.studio-panel:not(.panel-collapsed)',
							errors,
						);
						await runLiveAxeAudit(page, `${tag}:edit-studio`, errors);
						if (opts.shots) {
							await page.screenshot({ path: path.join(opts.shotsDir, `ui-${cfg.name}-${theme}-studio.png`) });
						}
						await page.keyboard.press('Escape');
						await page.waitForTimeout(150);
						if ((await page.locator('.studio-panel:not(.panel-collapsed)').count()) > 0) {
							const closeBtn = page.locator('.header-btn-studio').first();
							if ((await closeBtn.count()) > 0 && (await closeBtn.isVisible())) {
								await closeBtn.click();
								await page.waitForTimeout(150);
							}
						}
					} else {
						await runLiveAxeAudit(page, `${tag}:edit`, errors);
					}
				} catch (err) {
					errors.push(`[${tag}:studio-edit] ${String((err && err.message) || err)}`);
				}

				// 4. Play mode: StudioPanel Roller + Inline bar Escape + axe
				await page.locator('button[aria-label="Play"]').first().click();
				await page.waitForSelector('.character-sheet.submode-play', { timeout: 5000 });
				await page.waitForTimeout(150);
				if (opts.shots) {
					await page.screenshot({ path: path.join(opts.shotsDir, `ui-${cfg.name}-${theme}-play.png`) });
				}

				if (cfg.name === 'desktop') {
					await measureChromeContrast(
						page,
						`${tag}:session-nav-play`,
						['.session-nav .session-view-segmented button.active', '.session-nav .session-view-segmented button'],
						errors,
					);
					await runCellChecksInPage(page, `${tag}:play-split`, 'play', theme, errors);
				}

				// Test Play-mode inline pool-add-picker + Escape
				try {
					const poolAddBtn = page.locator('.btn-pool-add-die').first();
					if ((await poolAddBtn.count()) > 0 && (await poolAddBtn.isVisible())) {
						await poolAddBtn.click();
						await page.waitForSelector('.pool-add-picker', { timeout: 5000 });
						await page.keyboard.press('Escape');
						await page.waitForTimeout(150);
						if ((await page.locator('.pool-add-picker').count()) > 0) {
							errors.push(`[${tag}:play] Escape did not dismiss .pool-add-picker`);
						}
					}
				} catch (err) {
					errors.push(`[${tag}:play-inline] ${String((err && err.message) || err)}`);
				}

				// Open Roller drawer
				try {
					const expandPill = page.locator('.btn-pill-expand');
					if (cfg.name === 'mobile' && (await expandPill.count()) > 0) {
						await expandPill.first().click();
						await page
							.locator('.studio-panel.is-play[data-state="split"]')
							.waitFor({ state: 'visible', timeout: 5000 });
					} else {
						const rollerBtn = page.locator('.header-btn-studio, .sheet-bar-roller').first();
						if ((await rollerBtn.count()) > 0 && (await rollerBtn.isVisible())) {
							await rollerBtn.click();
						}
					}
					await page.waitForSelector('.dice-roller-sidebar, .studio-panel:not(.panel-collapsed)', { timeout: 5000 });
					await page.waitForTimeout(380);
					await verifyContainedInViewport(page, `${tag}:studio-roller`, '.studio-panel:not(.panel-collapsed)', errors);
					if (opts.shots) {
						await page.screenshot({ path: path.join(opts.shotsDir, `ui-${cfg.name}-${theme}-roller.png`) });
					}
					await runLiveAxeAudit(page, `${tag}:play-roller`, errors);

					// Close roller cleanly before switching to Print
					await page.evaluate(() => {
						const closeBtn = document.querySelector(
							'.studio-panel button[aria-label="Close roller"], .studio-panel button[aria-label="Collapse panel"]',
						);
						if (closeBtn instanceof HTMLElement) closeBtn.click();
					});
					await page.waitForTimeout(150);
				} catch (err) {
					errors.push(`[${tag}:play-roller] ${String((err && err.message) || err)}`);
				}

				// 5. Print mode axe audit
				if (cfg.name === 'mobile') {
					await page.locator('.mobile-sheet-trigger').first().click();
					await page.locator('#mobile-sheet-menu button[aria-label="Print"]').first().click();
				} else {
					await page.locator('button[aria-label="Print"]').first().click();
				}
				await page.waitForSelector('.character-sheet.submode-print', { timeout: 5000 });
				await page.waitForTimeout(150);
				await runLiveAxeAudit(page, `${tag}:print`, errors);

				// 6. Roster + Library axe audit
				await page.locator('.header button[aria-label="Roster"]').first().click();
				await page.waitForSelector('.roster-item', { timeout: 5000 });
				await runLiveAxeAudit(page, `${tag}:roster`, errors);

				await page.locator('.roster-button-library').first().click();
				await page.waitForSelector('.modal-library .library-card', { timeout: 8000 });
				if (opts.shots) {
					await page.screenshot({ path: path.join(opts.shotsDir, `ui-${cfg.name}-${theme}-library.png`) });
				}
				await runLiveAxeAudit(page, `${tag}:library`, errors);
			} finally {
				await context.close();
			}
		}
	}
	console.log('[phase4] Chrome contrast, inline exclusivity, Escape dismissal, and axe-core checks complete');
}

// -----------------------------------------------------------------------------
// Phase 5: Print Parity Capture Mode (--print-shots <dir>)
// -----------------------------------------------------------------------------
async function runPrintParityCapture(browser, outDir, filter, errors, fontRequests) {
	fs.mkdirSync(outDir, { recursive: true });
	const context = await createContextWithAxe(browser, 1440, 900, 'light');
	const page = await context.newPage();
	attachListeners(page, 'print-shots', errors, fontRequests);

	let capturedCount = 0;
	try {
		await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle', timeout: 30000 });
		await page.waitForSelector('.character-sheet', { timeout: 10000 });
		await waitForAppReady(page);
		await page.addStyleTag({
			content:
				'body.sweep-clean-capture .header, body.sweep-clean-capture .footer, body.sweep-clean-capture .print-toolbar, body.sweep-clean-capture .template-update-banner, body.sweep-clean-capture .toast-notification { display: none !important; }',
		});

		for (const id of PRINT_PARITY_IDS) {
			if (filter && !id.toLowerCase().includes(filter)) continue;
			const ok = await page.evaluate((targetId) => {
				const entry = (window.characterCurioLibraryTemplates || []).find((t) => t.id === targetId);
				if (!entry) return false;
				window.app.openPreview(entry);
				window.app.setMode('character', 'print', false);
				return true;
			}, id);
			if (!ok) {
				errors.push(`[print-shots] Template not found: ${id}`);
				continue;
			}
			await page.waitForSelector('.character-sheet.submode-print .page', { timeout: 8000 });
			const blankCheckbox = page.locator('#print-blank-sheet');
			if ((await blankCheckbox.count()) > 0 && !(await blankCheckbox.isChecked())) {
				await blankCheckbox.check();
			}
			await page.evaluate(() => document.fonts.ready);
			await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

			const pages = page.locator('.character-sheet.submode-print .page');
			const pageCount = await pages.count();
			if (pageCount <= 0) {
				errors.push(`[print-shots] ${id} rendered 0 .page elements`);
				continue;
			}
			await page.evaluate(() => document.body.classList.add('sweep-clean-capture'));
			for (let p = 0; p < pageCount; p++) {
				const fileName = pageCount > 1 ? `${id}-p${p + 1}.png` : `${id}.png`;
				await pages.nth(p).screenshot({ path: path.join(outDir, fileName) });
				capturedCount++;
			}
			await page.evaluate(() => document.body.classList.remove('sweep-clean-capture'));
		}
		console.log(`[phase5] Captured ${capturedCount} print parity PNGs into ${outDir}`);
	} finally {
		await context.close();
	}
}

async function main() {
	const opts = parseArgs(process.argv.slice(2));
	if (
		!fs.existsSync(path.join(ROOT, 'js/app.min.js')) ||
		!fs.existsSync(path.join(ROOT, 'css/app.min.css')) ||
		!fs.existsSync(path.join(ROOT, 'js/templates.bundle.js'))
	) {
		execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
	}

	const { chromium } = resolvePlaywrightCore();
	const executablePath = resolveChromeExecutable();
	const server = spawn(process.execPath, [path.join(__dirname, 'serve.js')], {
		env: { ...process.env, PORT: String(PORT), NO_WATCH: '1' },
		stdio: 'ignore',
	});

	const errors = [];
	const fontRequests = [];
	let browser = null;
	try {
		await waitForServer(PORT);
		browser = await chromium.launch({
			...(executablePath ? { executablePath } : {}),
			args: ['--no-sandbox'],
		});

		if (opts.printShotsDir && opts.onlyPrintShots) {
			await runPrintParityCapture(browser, opts.printShotsDir, opts.filter, errors, fontRequests);
		} else {
			const templates = await runEnumerationAndLayeredPreviewCheck(browser, errors, fontRequests);
			const filteredTemplates = opts.filter
				? templates.filter(
						(t) => t.id.toLowerCase().includes(opts.filter) || t.title.toLowerCase().includes(opts.filter),
					)
				: templates;

			if (!opts.skipPreview) {
				await runLibraryPreviewMatrix(browser, opts.filter, errors, fontRequests);
			}
			if (!opts.skipMatrix) {
				await runFullMatrixSweep(browser, filteredTemplates, opts, errors, fontRequests);
			}
			if (!opts.skipChrome) {
				await runChromeAndInteractiveChecks(browser, opts, errors, fontRequests);
			}
			if (opts.printShotsDir) {
				await runPrintParityCapture(browser, opts.printShotsDir, opts.filter, errors, fontRequests);
			}
		}
	} finally {
		if (browser) await browser.close();
		server.kill();
	}

	const fatal = errors.filter((e) => !/favicon/i.test(e));
	if (fontRequests.length) {
		console.log('REMOTE FONT REQUESTS DETECTED:');
		fontRequests.slice(0, 50).forEach((r) => console.log('  ' + r));
		process.exit(1);
	}
	if (fatal.length) {
		console.log(`SWEEP ERRORS (${fatal.length} total):`);
		fatal.slice(0, 200).forEach((e) => console.log('  ' + e));
		process.exit(1);
	}
	console.log('sweep: clean (all templates, submodes, themes, viewports, contrast, geometry, and axe checks passed)');
}

main().catch((e) => {
	console.error('SWEEP FAIL: ' + ((e && e.stack) || e));
	process.exit(1);
});

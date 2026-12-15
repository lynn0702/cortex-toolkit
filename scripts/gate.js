#!/usr/bin/env node
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.resolve(__dirname, '..');

function run(label, command) {
	const start = Date.now();
	process.stdout.write(`\n[GATE] === ${label} ===\n$ ${command}\n`);
	try {
		execSync(command, { cwd: root, stdio: 'inherit' });
		const duration = ((Date.now() - start) / 1000).toFixed(2);
		console.log(`[PASS] ${label} (${duration}s)`);
	} catch (err) {
		console.error(`\n[FAIL] ${label} failed!`);
		process.exit(1);
	}
}

// 1. Production Build (compiles types, bundles assets; formatting is verified read-only in Step 2)
run('1. Production Build (vite + asset versioning)', 'npm run build');

// 2. Code Style
run('2. Code Style (prettier)', 'npx prettier --check --cache .');

// 3. Type Check (+ zero-any ratchet on src/, js/ & tests/)
run('3. Type Check (tsc)', 'npm run check');
{
	const anyRe = /(?::\s*any\b|\bas\s+any\b|<any>|any\[\]|Record<[^,>]+,\s*any>)/;
	const violations = [];
	function checkNoAny(dir) {
		if (!fs.existsSync(dir)) return;
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (entry.name === 'chunks') continue;
				checkNoAny(full);
			} else if (/\.(ts|tsx|vue)$/.test(entry.name) && entry.name !== 'model.generated.ts') {
				const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
				lines.forEach((line, idx) => {
					const trimmed = line.trim();
					if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('<!--')) return;
					if (anyRe.test(line)) {
						violations.push(`${path.relative(root, full)}:${idx + 1}: ${trimmed}`);
					}
				});
			}
		}
	}
	checkNoAny(path.join(root, 'src'));
	checkNoAny(path.join(root, 'js'));
	checkNoAny(path.join(root, 'tests'));
	if (violations.length > 0) {
		console.error(`[FAIL] Explicit TypeScript 'any' found in src/, js/, or tests/ (${violations.length}):`);
		violations.slice(0, 20).forEach((v) => console.error(`  ${v}`));
		process.exit(1);
	}
	console.log('[PASS] TypeScript zero-any ratchet: 0 explicit any annotations in src/, js/, and tests/');
}

// 4. Test Suites
run('4. Test Suites (vitest + 8 node suites)', 'npm test');

// 5. Schema & Data Validation
run('5. Schema & Corpus Validation', 'npm run validate');

// 6. Security audit (dangerouslySetInnerHTML & legacy Vue scan)
console.log('\n[GATE] === 6. Security Audit: dangerouslySetInnerHTML & legacy scan ===');
const allowedPatterns = [
	'renderText',
	'renderMarkdown',
	'renderNotesText',
	'renderNameHtml',
	'getDieDisplayValue',
	'renderDieValueForPrint',
	'renderDieValue',
	'renderDate',
	'renderDicePreview',
	'singleDieSVG',
	'bundleDiceSVG',
	'renderDieconSVG',
];
const vettedCallRe = new RegExp(`^(?:characterCurioFunctions\\.)?(?:${allowedPatterns.join('|')})\\s*\\(`);

function findMatchingBrace(src, openIdx) {
	let depth = 0;
	let quote = null;
	for (let i = openIdx; i < src.length; i++) {
		const ch = src[i];
		if (quote) {
			if (ch === '\\') {
				i++;
			} else if (ch === quote) {
				quote = null;
			}
			continue;
		}
		if (ch === "'" || ch === '"' || ch === '`') {
			quote = ch;
		} else if (ch === '{') {
			depth++;
		} else if (ch === '}') {
			depth--;
			if (depth === 0) return i;
		}
	}
	return -1;
}

function isVettedHtmlExpr(expr) {
	const trimmed = expr.trim();
	if (!trimmed) return false;
	let depth = 0;
	let quote = null;
	let qMarkIdx = -1;
	let colonIdx = -1;
	for (let i = 0; i < trimmed.length; i++) {
		const ch = trimmed[i];
		if (quote) {
			if (ch === '\\') i++;
			else if (ch === quote) quote = null;
			continue;
		}
		if (ch === "'" || ch === '"' || ch === '`') quote = ch;
		else if (ch === '(' || ch === '[' || ch === '{') depth++;
		else if (ch === ')' || ch === ']' || ch === '}') depth--;
		else if (depth === 0) {
			if (ch === '?' && trimmed[i + 1] !== '.' && trimmed[i + 1] !== '?' && qMarkIdx === -1) qMarkIdx = i;
			else if (ch === ':' && qMarkIdx !== -1 && colonIdx === -1) {
				colonIdx = i;
				break;
			}
		}
	}
	if (qMarkIdx !== -1 && colonIdx !== -1) {
		const branchA = trimmed.slice(qMarkIdx + 1, colonIdx).trim();
		const branchB = trimmed.slice(colonIdx + 1).trim();
		return isVettedHtmlExpr(branchA) && isVettedHtmlExpr(branchB);
	}
	return vettedCallRe.test(trimmed);
}

const remainingVueFiles = [];
const remainingVHtml = [];
function scanSecurity(dir) {
	if (!fs.existsSync(dir)) return;
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === 'chunks') continue;
			scanSecurity(full);
		} else if (entry.name.endsWith('.vue')) {
			remainingVueFiles.push(path.relative(root, full));
		} else if (
			/\.(ts|tsx|js)$/.test(entry.name) &&
			!entry.name.endsWith('.min.js') &&
			!entry.name.endsWith('.bundle.js')
		) {
			const content = fs.readFileSync(full, 'utf8');
			if (/\bv-html\s*=/.test(content)) {
				remainingVHtml.push(path.relative(root, full));
			}
			const attrRe = /\bdangerouslySetInnerHTML\s*=\s*\{/g;
			let match;
			while ((match = attrRe.exec(content)) !== null) {
				const openIdx = match.index + match[0].length - 1;
				const closeIdx = findMatchingBrace(content, openIdx);
				if (closeIdx === -1) {
					console.error(`[FAIL] Unterminated dangerouslySetInnerHTML in ${path.relative(root, full)}`);
					process.exit(1);
				}
				const outerExpr = content.slice(openIdx + 1, closeIdx).trim();
				const innerObjMatch = /^\{\s*__html\s*:\s*([\s\S]+?)\s*,?\s*\}$/.exec(outerExpr);
				if (!innerObjMatch || !isVettedHtmlExpr(innerObjMatch[1])) {
					console.error(`[FAIL] Unsafe or unvetted dangerouslySetInnerHTML found in ${path.relative(root, full)}`);
					console.error(`Expr: {${outerExpr}}`);
					process.exit(1);
				}
				attrRe.lastIndex = closeIdx + 1;
			}
		}
	}
}
scanSecurity(path.join(root, 'src'));
scanSecurity(path.join(root, 'js'));
if (remainingVHtml.length > 0) {
	console.error(`[FAIL] Legacy v-html directive(s) remain in: ${remainingVHtml.join(', ')}`);
	process.exit(1);
}
if (remainingVueFiles.length > 0) {
	console.error(
		`[FAIL] Legacy .vue file(s) remain (${remainingVueFiles.length}): ${remainingVueFiles.slice(0, 10).join(', ')}`,
	);
	process.exit(1);
}

// Verify index.html security & SEO head metadata + inline script CSP SHA-256 hash
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
if (!/<meta\s+name="description"\s+content="[^"]{20,}"/i.test(indexHtml)) {
	console.error('[FAIL] index.html is missing a non-empty <meta name="description"> tag');
	process.exit(1);
}
if (!/<meta\s+name="referrer"\s+content="strict-origin-when-cross-origin"/i.test(indexHtml)) {
	console.error('[FAIL] index.html is missing <meta name="referrer" content="strict-origin-when-cross-origin">');
	process.exit(1);
}
const cspMatch = indexHtml.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
const inlineScriptMatch = indexHtml.match(/<script>([\s\S]*?)<\/script>/i);
if (!cspMatch) {
	console.error('[FAIL] index.html is missing <meta http-equiv="Content-Security-Policy">');
	process.exit(1);
}
if (inlineScriptMatch && cspMatch.index > inlineScriptMatch.index) {
	console.error('[FAIL] <meta http-equiv="Content-Security-Policy"> must appear before inline <script> in index.html');
	process.exit(1);
}
const cspContent = cspMatch[1];
if (
	!cspContent.includes("object-src 'none'") ||
	!cspContent.includes("base-uri 'self'") ||
	/frame-ancestors/i.test(cspContent)
) {
	console.error(
		"[FAIL] CSP meta tag must include object-src 'none', base-uri 'self', and omit header-only frame-ancestors",
	);
	process.exit(1);
}
if (inlineScriptMatch) {
	const expectedHash = `sha256-${crypto.createHash('sha256').update(inlineScriptMatch[1], 'utf8').digest('base64')}`;
	if (!cspContent.includes(`'${expectedHash}'`)) {
		console.error(`[FAIL] index.html CSP script-src hash mismatch! Expected '${expectedHash}'`);
		process.exit(1);
	}
}
console.log(
	'[PASS] Security Audit: all dangerouslySetInnerHTML instances use vetted renderers, 0 v-html/vue files, CSP hash verified',
);

const vscodeSettingsPath = path.join(root, '.vscode', 'settings.json');
if (fs.existsSync(vscodeSettingsPath)) {
	const vscodeSettings = JSON.parse(fs.readFileSync(vscodeSettingsPath, 'utf8'));
	if (JSON.stringify(vscodeSettings).includes('editor.defaultFormatter')) {
		console.error(
			'[FAIL] .vscode/settings.json must not pin editor.defaultFormatter; use .editorconfig + npm run gate instead',
		);
		process.exit(1);
	}
	for (const entry of Array.isArray(vscodeSettings['json.schemas']) ? vscodeSettings['json.schemas'] : []) {
		if (typeof entry?.url === 'string' && !fs.existsSync(path.resolve(root, entry.url))) {
			console.error(`[FAIL] .vscode/settings.json references missing schema: ${entry.url}`);
			process.exit(1);
		}
	}
}

// 7. Icon Subset Coverage
console.log('\n[GATE] === 7. Icon Subset Coverage ===');
const faCss = fs.readFileSync(path.join(root, 'css', 'fontawesome.css'), 'utf8');
const definedIcons = new Set([...faCss.matchAll(/\.fa-([a-z0-9-]+):before/g)].map((m) => `fa-${m[1]}`));
const ignoredFaClasses = new Set([
	'fa-solid',
	'fa-regular',
	'fa-brands',
	'fa-fw',
	'fa-xs',
	'fa-sm',
	'fa-lg',
	'fa-xl',
	'fa-2x',
	'fa-spin',
]);
const missingIcons = new Map();
function checkIcons(dir) {
	if (!fs.existsSync(dir)) return;
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === 'chunks') continue;
			checkIcons(full);
		} else if (
			/\.(tsx|ts)$/.test(entry.name) &&
			!entry.name.endsWith('.min.js') &&
			!entry.name.endsWith('.bundle.js')
		) {
			const content = fs.readFileSync(full, 'utf8');
			for (const match of content.matchAll(/\bfa-([a-z0-9-]+)\b/g)) {
				const cls = `fa-${match[1]}`;
				if (ignoredFaClasses.has(cls) || definedIcons.has(cls)) continue;
				if (!missingIcons.has(cls)) missingIcons.set(cls, []);
				const rel = path.relative(root, full);
				if (!missingIcons.get(cls).includes(rel)) missingIcons.get(cls).push(rel);
			}
		}
	}
}
checkIcons(path.join(root, 'src'));
checkIcons(path.join(root, 'js'));
if (missingIcons.size > 0) {
	const detail = [...missingIcons.entries()].map(([cls, files]) => `${cls} (${files.join(', ')})`).join('; ');
	console.error(`[FAIL] Missing Font Awesome subset icon(s): ${detail}`);
	process.exit(1);
}
console.log('[PASS] Icon Subset Coverage: all fa-* classes exist in css/fontawesome.css');

// 8. CSS Syntax Validation (Lightning CSS), Style Controls & Gzip Payload Budgets
console.log('\n[GATE] === 8. CSS Validation, Style Controls & Payload Budgets ===');
const lcssPath = require.resolve('lightningcss', {
	paths: [path.join(root, 'node_modules', 'vite'), root],
});
const lightningcss = require(lcssPath);
const allCssFiles = fs.readdirSync(path.join(root, 'css')).filter((f) => f.endsWith('.css'));
for (const file of allCssFiles) {
	const full = path.join(root, 'css', file);
	const res = lightningcss.transform({
		filename: `css/${file}`,
		code: fs.readFileSync(full),
		minify: false,
		errorRecovery: true,
	});
	if (res.warnings && res.warnings.length > 0) {
		console.error(`[FAIL] Lightning CSS syntax warning(s) in css/${file}:`);
		for (const w of res.warnings) {
			console.error(`  line ${w.loc?.line}:${w.loc?.column} - ${w.message}`);
		}
		process.exit(1);
	}
}

function stripMediaPrintBlocks(cssText) {
	let out = '';
	let i = 0;
	while (i < cssText.length) {
		if (cssText.startsWith('@media', i)) {
			const braceIdx = cssText.indexOf('{', i);
			if (braceIdx !== -1) {
				const header = cssText.slice(i, braceIdx);
				if (/\bprint\b/i.test(header)) {
					const endIdx = findMatchingBrace(cssText, braceIdx);
					if (endIdx !== -1) {
						i = endIdx + 1;
						continue;
					}
				}
			}
		}
		out += cssText[i];
		i++;
	}
	return out;
}

const sourceScreenCss = allCssFiles.filter(
	(f) => !['app.min.css', 'print.css', 'fonts.css', 'fontawesome.css'].includes(f),
);
let importantCount = 0;
let zHard = 0;
let emptyRulesets = 0;
let subFloorFonts = 0;
function scanScreenCssText(s) {
	importantCount += (s.match(/!important/g) || []).length;
	zHard += (s.match(/z-index:\s*\d+/g) || []).length;
	emptyRulesets += (s.match(/\{\s*\}/g) || []).length;
	for (const m of s.matchAll(/font-size:\s*([\d.]+)rem/g)) {
		if (Number.parseFloat(m[1]) < 0.75) subFloorFonts++;
	}
}
for (const file of sourceScreenCss) {
	scanScreenCssText(fs.readFileSync(path.join(root, 'css', file), 'utf8'));
}
const shadcnCssPath = path.join(root, 'src', 'styles', 'shadcn.css');
if (fs.existsSync(shadcnCssPath)) {
	scanScreenCssText(stripMediaPrintBlocks(fs.readFileSync(shadcnCssPath, 'utf8')));
}
let staticStyle = 0;
(function walkSource(dir) {
	if (!fs.existsSync(dir)) return;
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const fp = path.join(dir, e.name);
		if (e.isDirectory()) walkSource(fp);
		else if (/\.(tsx|ts)$/.test(e.name)) {
			const s = fs.readFileSync(fp, 'utf8');
			staticStyle += (s.match(/\sstyle="/g) || []).length;
		}
	}
})(path.join(root, 'src'));

const MAX_SUB_FLOOR_FONTS = 110;
if (staticStyle > 0 || emptyRulesets > 0 || importantCount > 4 || zHard > 3 || subFloorFonts > MAX_SUB_FLOOR_FONTS) {
	console.error(
		`[FAIL] Style control budget exceeded: ${JSON.stringify({ staticStyle, emptyRulesets, importantCount, zHard, subFloorFonts, maxSubFloorFonts: MAX_SUB_FLOOR_FONTS })}`,
	);
	process.exit(1);
}

// Verify splash showcase fonts in Dreamer_Architect.character.curio.json are self-hosted in css/fonts.css
const fontsCss = fs.readFileSync(path.join(root, 'css', 'fonts.css'), 'utf8');
const bundledFontSet = new Set(
	[...fontsCss.matchAll(/font-family:\s*['"]([^'"]+)['"]/g)].map((m) => m[1].trim().toLowerCase()),
);
const splashJson = JSON.parse(
	fs.readFileSync(path.join(root, 'data', 'templates', 'Dreamer_Architect.character.curio.json'), 'utf8'),
);
const customSplashFontUrls = splashJson?.view?.theme?.customFonts || {};
for (const fam of Object.values(splashJson?.view?.theme?.fonts || {})) {
	if (typeof fam !== 'string' || !fam.trim()) continue;
	const trimmed = fam.trim();
	if (customSplashFontUrls[trimmed]) continue;
	if (!bundledFontSet.has(trimmed.toLowerCase())) {
		console.error(
			`[FAIL] Splash font "${trimmed}" in Dreamer_Architect.character.curio.json is missing from css/fonts.css (run node scripts/fetch-fonts.mjs --ensure)`,
		);
		process.exit(1);
	}
}

const cssGzipKb = zlib.gzipSync(fs.readFileSync(path.join(root, 'css', 'app.min.css'))).length / 1024;
const appMinPath = path.join(root, 'js', 'app.min.js');
const appMinText = fs.readFileSync(appMinPath, 'utf8');
const entryOnlyGzipKb = zlib.gzipSync(Buffer.from(appMinText, 'utf8')).length / 1024;
const bootChunkNames = new Set(
	[...appMinText.slice(0, 4096).matchAll(/from\s*["']\.\/chunks\/([^"']+\.js)["']/g)].map((m) => m[1]),
);
let bootGzipKb = entryOnlyGzipKb;
let lazyGzipKb = 0;
const chunksDir = path.join(root, 'js', 'chunks');
if (fs.existsSync(chunksDir)) {
	for (const f of fs.readdirSync(chunksDir)) {
		if (!f.endsWith('.js')) continue;
		const gz = zlib.gzipSync(fs.readFileSync(path.join(chunksDir, f))).length / 1024;
		if (bootChunkNames.has(f)) bootGzipKb += gz;
		else lazyGzipKb += gz;
	}
}
// Vue 3 baseline: 204.7 kB boot / 295.9 kB total (limits were 210 / 310 kB).
// React 19 + react-dom (~+33 kB gz over Vue 3), tailwind-merge (~9.4 kB gz),
// cmdk, and Radix/shadcn/ui chrome polish (including boot FontPicker/Slot/Separator)
// measure ~214.5 kB boot / ~328.8 kB total; calibrated with headroom for lazy slices A & B.
const CSS_GZIP_LIMIT_KB = 90;
const JS_BOOT_GZIP_LIMIT_KB = 230;
const JS_TOTAL_GZIP_LIMIT_KB = 385;
if (
	cssGzipKb > CSS_GZIP_LIMIT_KB ||
	bootGzipKb > JS_BOOT_GZIP_LIMIT_KB ||
	bootGzipKb + lazyGzipKb > JS_TOTAL_GZIP_LIMIT_KB
) {
	console.error(
		`[FAIL] Gzip bundle budget exceeded: css=${cssGzipKb.toFixed(1)}kB (max ${CSS_GZIP_LIMIT_KB}kB), bootJs=${bootGzipKb.toFixed(1)}kB (max ${JS_BOOT_GZIP_LIMIT_KB}kB), totalJs=${(bootGzipKb + lazyGzipKb).toFixed(1)}kB (max ${JS_TOTAL_GZIP_LIMIT_KB}kB)`,
	);
	process.exit(1);
}
console.log(
	`[PASS] CSS Validation (${allCssFiles.length} files, 0 warnings), Style Controls (!important=${importantCount}/4, staticStyle=0), Splash Fonts (${bundledFontSet.size} bundled) & Gzip Budgets (CSS=${cssGzipKb.toFixed(1)}kB/${CSS_GZIP_LIMIT_KB}kB, BootJS=${bootGzipKb.toFixed(1)}kB/${JS_BOOT_GZIP_LIMIT_KB}kB, DeferredJS=${lazyGzipKb.toFixed(1)}kB)`,
);

console.log('\n=========================================');
console.log(' ALL GATES PASSED (Definition of Done) ');
console.log('=========================================\n');

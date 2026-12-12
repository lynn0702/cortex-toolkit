import { defineConfig, createLogger } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readSelfHostedFonts() {
	try {
		const css = fs.readFileSync(path.resolve(__dirname, 'css/fonts.css'), 'utf8');
		const seen = new Set();
		const list = [];
		for (const m of css.matchAll(/font-family:\s*['"]([^'"]+)['"]/g)) {
			const fam = m[1].trim();
			const low = fam.toLowerCase();
			if (fam && !seen.has(low)) {
				seen.add(low);
				list.push(fam);
			}
		}
		if (list.length > 0) return list;
	} catch {
		// fall back to base defaults
	}
	return ['Josefin Sans', 'Open Sans', 'Alegreya Sans SC'];
}

const logger = createLogger();
const originalWarn = logger.warn;
logger.warn = (msg, options) => {
	if (msg.includes('build.outDir must not be the same directory of root')) return;
	originalWarn(msg, options);
};

export default defineConfig(({ mode, command }) => ({
	base: command === 'build' ? './' : '/',
	customLogger: logger,
	server: {
		port: 5174,
		watch: {
			ignored: ['**/js/app.min.js', '**/js/chunks/**', '**/css/app.min.css', '**/js/templates.bundle.js'],
		},
	},
	plugins: [
		{
			name: 'clean-js-chunks',
			buildStart() {
				if (command === 'build') {
					fs.rmSync(path.resolve(__dirname, 'js/chunks'), { recursive: true, force: true });
				}
			},
		},
		{
			name: 'dev-entry-rewrite',
			transformIndexHtml: {
				order: 'pre',
				handler(html) {
					if (command !== 'serve') return html;
					return html
						.replace(
							/(<meta[^>]+http-equiv="Content-Security-Policy"[^>]+script-src\s+'self')\s*(?:'sha256-[^']*'\s*)?/i,
							"$1 'unsafe-inline' ",
						)
						.replace(/<link\s+rel="stylesheet"\s+href="\/?css\/app\.min\.css(?:\?[^"]*)?"\s*>/i, '')
						.replace(
							/<script\s+type="module"\s+src="\/?js\/app\.min\.js(?:\?[^"]*)?"\s*><\/script>/i,
							'<script type="module" src="/src/main.tsx"></script>',
						);
				},
			},
		},
		{
			name: 'preserve-font-urls',
			enforce: 'post',
			generateBundle(_, bundle) {
				if (command !== 'build') return;
				const rewrites = [];
				for (const [key, asset] of Object.entries(bundle)) {
					if (asset.type === 'asset' && key.startsWith('assets/') && /\.woff2$/i.test(key)) {
						const orig =
							(asset.names && asset.names[0]) || key.replace(/^assets\/(.+?)-[A-Za-z0-9_-]+(\.woff2)$/, '$1$2');
						rewrites.push([key, `../fonts/${orig}`]);
						delete bundle[key];
					}
				}
				const cssAsset = bundle['css/app.min.css'];
				if (cssAsset && cssAsset.type === 'asset' && rewrites.length > 0) {
					let cssText =
						typeof cssAsset.source === 'string' ? cssAsset.source : Buffer.from(cssAsset.source).toString('utf8');
					for (const [key, target] of rewrites) {
						cssText = cssText.replaceAll(`../${key}`, target).replaceAll(`./${key}`, target);
					}
					cssAsset.source = cssText;
				}
			},
		},
		{
			name: 'cmdk-pure-annotations',
			enforce: 'pre',
			transform(code, id) {
				if (id.replace(/\\/g, '/').endsWith('/node_modules/cmdk/dist/index.mjs')) {
					return code
						.replace(/=t\.forwardRef\(/g, '=/*#__PURE__*/t.forwardRef(')
						.replace(/=Object\.assign\(/g, '=/*#__PURE__*/Object.assign(');
				}
			},
		},
		tailwindcss(),
		react(),
	],
	define: {
		'process.env.NODE_ENV': JSON.stringify(mode === 'development' ? 'development' : 'production'),
		'process.env': {},
		__SELF_HOSTED_FONTS__: JSON.stringify(readSelfHostedFonts()),
	},
	resolve: {
		alias: {
			'@': path.resolve(__dirname, 'src'),
			'@engine': path.resolve(__dirname, 'js'),
		},
	},
	esbuild: {
		legalComments: 'none',
	},
	build: {
		target: 'es2024',
		outDir: '.',
		emptyOutDir: false,
		sourcemap: mode === 'development',
		minify: 'esbuild',
		cssMinify: true,
		cssCodeSplit: false,
		assetsInlineLimit: 0,
		chunkSizeWarningLimit: 2000,
		rollupOptions: {
			input: path.resolve(__dirname, 'src/main.tsx'),
			output: {
				entryFileNames: 'js/app.min.js',
				chunkFileNames: 'js/chunks/[name]-[hash].js',
				assetFileNames: (assetInfo) =>
					assetInfo.names?.some((n) => n.endsWith('.css')) ? 'css/app.min.css' : 'assets/[name]-[hash][extname]',
				manualChunks(id) {
					const norm = id.replace(/\\/g, '/');
					if (
						/\/node_modules\/(?:react|react-dom|scheduler|clsx|tailwind-merge|class-variance-authority|@radix-ui\/(?:react-slot|react-separator|react-primitive|react-compose-refs))\//.test(
							norm,
						)
					) {
						return 'core';
					}
					if (
						/\/js\/(?:functions|model|model\.generated|layered-materialize|character-curio-trait-helpers|clone-deep|dice-pool|curiosity-graph|sheet-grid|color-palette|frame-geometry|font-url|self-hosted-fonts|showcase-templates|storage)\.(?:ts|js)$/.test(
							norm,
						) ||
						/\/src\/hooks\/(?:useToast|useHistory|useTraitSet|useCuriosityGraph|useSheetContexts)\.(?:ts|tsx)$/.test(
							norm,
						) ||
						/\/src\/components\/ui\/(?:badge|button|input|label|separator)\.tsx$/.test(norm) ||
						/\/src\/components\/(?:ModalDialog|VisibilityEye|InlineRatingBar|PresetGalleryCard|PortraitRing|TraitRowTitle|TraitRowRating|TraitRowPart|TraitSetFrame|TraitSetBlock|TraitSetName|TraitSetPips|TraitSetList|TraitSetImage|TraitSetDieRows|TraitSetDiceCount|TraitSetSubtraitColumns|TraitSetCuriosity)\.tsx$/.test(
							norm,
						)
					) {
						return 'core';
					}
					if (
						/\/src\/hooks\/useTraitSetEditor\.(?:ts|tsx)$/.test(norm) ||
						/\/src\/components\/(?:TagEditor|ColorPicker|PageLayoutMini|TraitSetEditor(?:Confirm|Dice|Image|Layout|Ring|RowMini))\.tsx$/.test(
							norm,
						) ||
						/\/src\/components\/ui\/(?:textarea|number-stepper)\.tsx$/.test(norm)
					) {
						return 'editor-shared';
					}
				},
			},
		},
	},
}));

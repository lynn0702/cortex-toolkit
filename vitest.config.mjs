import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
	plugins: [react()],
	resolve: {
		alias: {
			'@': path.resolve(__dirname, 'src'),
			'@engine': path.resolve(__dirname, 'js'),
		},
	},
	define: {
		__SELF_HOSTED_FONTS__: JSON.stringify(['Josefin Sans', 'Open Sans', 'Alegreya Sans SC', 'EB Garamond']),
	},
	test: {
		environment: 'jsdom',
		globals: true,
		setupFiles: ['./tests/setup.ts'],
	},
});

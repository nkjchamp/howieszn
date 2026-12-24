import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.HOWIESZN_API_TARGET ?? 'http://127.0.0.1:4000';

const require = createRequire(import.meta.url);
const licensedAssets = ['@fontsource-variable/inter', '@fontsource/barlow-semi-condensed', 'lucide-react', 'daisyui', 'tailwindcss'];

export default defineConfig({
  build: {
    manifest: true,
    rolldownOptions: { input: { index: resolve(import.meta.dirname, 'index.html'), leagues: resolve(import.meta.dirname, 'leagues.html') } },
  },
  plugins: [react(), tailwindcss(), {
    name: 'howieszn-ui-notices',
    generateBundle() {
      const source = licensedAssets.map(name => {
        const folder = dirname(require.resolve(name + '/package.json'));
        return name + '\n' + readFileSync(resolve(folder, 'LICENSE'), 'utf8');
      }).join('\n\n');
      this.emitFile({ type: 'asset', fileName: 'ui-licenses.txt', source });
    },
  }],
  server: {
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/events': { target: apiTarget.replace(/^http/, 'ws'), ws: true },
    },
  },
});

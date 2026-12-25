// Package the real draft component and rules for offline review. No server
// configuration, database, external fonts or network dependencies.
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../apps/web');
const require = createRequire(resolve(root, 'package.json'));
const bundle = await build({
  root, configFile: false, publicDir: false, plugins: [react(), tailwindcss()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false, lib: { entry: resolve(root, 'src/DraftPreview.tsx'), name: 'HowieDraft', formats: ['iife'] },
    cssCodeSplit: false, minify: true,
  },
});
const output = [bundle].flat().flatMap(result => result.output);
const javascript = output.find(file => file.type === 'chunk')?.code;
const css = output.find(file => file.fileName.endsWith('.css'))?.source;
if (!javascript || !css || output.some(file => file.type === 'asset' && !file.fileName.endsWith('.css'))) {
  throw new Error('Expected a single self-contained draft preview.');
}
const packages = ['react', 'react-dom', 'scheduler', '@fontsource-variable/inter', '@fontsource/barlow-semi-condensed',
  'lucide-react', 'daisyui', 'tailwindcss'];
const notices = await Promise.all(packages.map(async name => {
  const dir = dirname(require.resolve(name + '/package.json'));
  return name + '\n' + await readFile(resolve(dir, 'LICENSE'), 'utf8');
}));
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'">
<title>Howie SZN · Draft rehearsal</title>
<style>${css}</style></head>
<body><div id="root"></div>
<template id="licenses">${notices.join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</template>
<script>${javascript.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
const dir = resolve(root, '../../.local');
await mkdir(dir, { recursive: true });
const path = resolve(dir, 'Howie-SZN-Draft.html');
await writeFile(path, html);
console.log(path);

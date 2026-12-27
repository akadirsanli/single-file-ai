#!/usr/bin/env node
// Generates the test page test/out/test.html: ONE file with worker.js, both wasm builds and the test GGUFs embedded as base64.
// The page template is test/page.html; the generated page is not committed (test/out/ is gitignored).
// usage: node test/build-test.mjs      (first: node build.mjs)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const KOK = path.dirname(HERE);
const DEPO = path.resolve(KOK, '../..');   // repository root
const CIKTI = path.join(HERE, 'out');
if (!fs.existsSync(path.join(KOK, 'dist/worker.js'))) {
  console.error('dist/worker.js not found: run "npm ci && node build.mjs" in engines/llm first.');
  process.exit(1);
}
const r = await build({ entryPoints: [path.join(HERE, 'page.js')], bundle: true, format: 'iife', minify: false, write: false, target: 'chrome110' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const yuk = [
  ['rt/llm/worker.js', path.join(KOK, 'dist/worker.js'), 'text/javascript'],
  ['rt/llm/wllama.wasm', path.join(KOK, 'dist/wllama.wasm'), 'application/wasm'],
  ['rt/llm/wllama-compat.wasm', path.join(KOK, 'dist/wllama-compat.wasm'), 'application/wasm'],
  // the trained toy model lives once in the repository, under models/dev-src
  ['m/tiny-tr/model.gguf', path.join(DEPO, 'models/dev-src/tiny-tr.gguf'), 'application/octet-stream'],
  ['m/tiny-tr/lora.gguf', path.join(HERE, 'models/tiny-tr-lora.gguf'), 'application/octet-stream'],
];
let etiketler = '';
for (const [ad, dosya, tur] of yuk) {
  etiketler += `<script type="application/octet-stream" data-ad="${ad}" data-tur="${tur}">${fs.readFileSync(dosya).toString('base64')}</script>\n`;
}
const html = fs.readFileSync(path.join(HERE, 'page.html'), 'utf8').replace('<!--YUK-->', () => etiketler + '<script>' + js + '</script>');
fs.mkdirSync(CIKTI, { recursive: true });
fs.writeFileSync(path.join(CIKTI, 'test.html'), html);
console.log('test/out/test.html', (html.length / 1e6).toFixed(1), 'MB');

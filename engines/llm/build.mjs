#!/usr/bin/env node
// Builds the LLM engine:  dist/worker.js (single classic-worker IIFE) + dist/wllama.wasm + dist/wllama-compat.wasm + dist/assets.json
// usage: npm ci && node build.mjs [--no-minify]
// Nothing in node_modules is patched at build time. The one deviation from wllama's defaults is made at run time in src/worker.js:
// the compat-wasm CDN fallback is disabled (`setCompat(null)` unless the compat wasm is embedded), so the engine never touches the network.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(HERE, 'dist');
const kucult = !process.argv.includes('--no-minify');
fs.mkdirSync(DIST, { recursive: true });

const wllamaPkg = JSON.parse(fs.readFileSync(path.join(HERE, 'node_modules/@wllama/wllama/package.json'), 'utf8'));
const compatPkg = JSON.parse(fs.readFileSync(path.join(HERE, 'node_modules/@wllama/wllama-compat/package.json'), 'utf8'));

const r = await build({
  entryPoints: [path.join(HERE, 'src/worker.js')],
  bundle: true, format: 'iife', platform: 'browser', target: 'chrome110', minify: kucult, legalComments: 'none', write: false,
  banner: { js: `/* YZ Cekirdek LLM engine - wllama ${wllamaPkg.version} (MIT) - classic worker */` },
});
let js = r.outputFiles[0].text;
// so that it can be inlined into HTML: the script end tag and the comment opener are escaped
js = js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
for (const yasak of ['import.meta', 'import(']) {
  // wllama must not use dynamic import at run time (classic worker)
  if (new RegExp('(^|[^.\\w$"\'`])' + yasak.replace(/[.(]/g, '\\$&')).test(js.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""'))) {
    console.warn('WARNING: worker.js contains "' + yasak + '" (outside a string literal).');
  }
}
fs.writeFileSync(path.join(DIST, 'worker.js'), js);

const kopya = [
  ['node_modules/@wllama/wllama/esm/wasm/wllama.wasm', 'wllama.wasm'],
  ['node_modules/@wllama/wllama-compat/wasm/wllama.wasm', 'wllama-compat.wasm'],
];
for (const [k, h] of kopya) fs.copyFileSync(path.join(HERE, k), path.join(DIST, h));

const ozet = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(DIST, f))).digest('hex');
const boyut = (f) => fs.statSync(path.join(DIST, f)).size;
const varlik = (dosya, ek = {}) => ({ ad: 'rt/llm/' + dosya, dosya, boyut: boyut(dosya), sha256: ozet(dosya), ...ek });
const assets = {
  motor: 'llm',
  surum: '1.0.0',
  wllama: wllamaPkg.version,
  wllamaCompat: compatPkg.version,
  isci: 'rt/llm/worker.js',
  // Kernel builder: always embed the required ones, embed the optional ones in the "wide compatibility" build.
  varliklar: [
    varlik('worker.js', { tur: 'text/javascript', zorunlu: true, aciklama: 'Classic worker (single IIFE). Opens a second, nested classic Blob worker (wllama/emscripten).' }),
    varlik('wllama.wasm', { tur: 'application/wasm', zorunlu: true, aciklama: 'llama.cpp wasm (JSPI + relaxed SIMD; Chrome/Edge 137+). The Emscripten JS glue is inside the wasm.' }),
    varlik('wllama-compat.wasm', { tur: 'application/wasm', zorunlu: false, aciklama: 'Asyncify build: for browsers without JSPI or relaxed SIMD. If absent, on a browser without JSPI the main wasm runs with synchronous file reads; if relaxed SIMD is missing too, the engine raises a Turkish error.' }),
  ],
  secim: 'At run time: wllama.wasm if JSPI and relaxed SIMD are available; otherwise wllama-compat.wasm if it was provided; if it was not (and relaxed SIMD is available) wllama.wasm.',
};
fs.writeFileSync(path.join(DIST, 'assets.json'), JSON.stringify(assets, null, 2) + '\n');
for (const v of assets.varliklar) console.log(`  ${v.ad.padEnd(28)} ${(v.boyut / 1e6).toFixed(2).padStart(7)} MB ${v.zorunlu ? '' : '(optional)'}`);

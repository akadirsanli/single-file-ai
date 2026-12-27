#!/usr/bin/env node
// enc engine builder:  npm ci && node build.mjs [--no-webgpu] [--no-minify] [--no-test-page]
//   dist/worker.js                (single classic-worker IIFE: transformers.js + ORT js, wasm-only ORT)  -> rt/enc/worker.js
//   dist/ort-wasm-simd-threaded.wasm                                                                     -> rt/enc/ort.wasm
//   dist/worker.webgpu.js + dist/ort-wasm-simd-threaded.asyncify.wasm   (optional WebGPU-capable flavor, same asset names)
//   dist/client.iife.js           (client.js without its exports; `var YZEncIstemci`)
//   dist/assets.json              (asset list, sizes, sha256, dev roles)
//   test/out/sayfa.html           (self-contained test page, generated from test/sayfa.src.html; mimics the kernel store)
//   test/out/sayfa.webgpu.html    (the same page with the WebGPU-capable flavor)
// dist/ and test/out/ are generated and not committed.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const KOK = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(KOK, 'dist');
const NM = path.join(KOK, 'node_modules');
const bayrak = (k) => process.argv.includes(`--${k}`);
const require = createRequire(import.meta.url);
let SURUM = JSON.parse(fs.readFileSync(path.join(KOK, 'package.json'), 'utf8')).version;
try { SURUM = require(path.join(KOK, '../../core/version.js')).SURUM || SURUM; } catch {}   // single source of the version (if present)
fs.mkdirSync(DIST, { recursive: true });

const ORT = {
  wasm:   { js: 'ort.wasm.bundle.min.mjs',   wasm: 'ort-wasm-simd-threaded.wasm' },            // CPU only
  webgpu: { js: 'ort.webgpu.bundle.min.mjs', wasm: 'ort-wasm-simd-threaded.asyncify.wasm' },   // CPU + WebGPU EP
};
const ortDist = path.join(NM, 'onnxruntime-web/dist');
const surumOku = (p) => JSON.parse(fs.readFileSync(path.join(NM, p, 'package.json'), 'utf8')).version;

// Patches to vendored code, applied at build time (node_modules is not modified; the source is rewritten while esbuild loads it).
// transformers.js 4.3.2 serialises session creation and inference through two promise chains. After the first error such a chain
// stays REJECTED, so every later load / inference fails with the same error. Both chains get a `.catch(() => {})` link.
// If a target string is not found exactly once (for example after a dependency upgrade) the build stops.
const YAMALAR = [
  ['webInitChain = webInitChain.then(load)', 'webInitChain = webInitChain.catch(() => {}).then(load)'],
  ['webInferenceChain = webInferenceChain.then(run)', 'webInferenceChain = webInferenceChain.catch(() => {}).then(run)'],
];
const yamaEklentisi = { name: 'yama-transformers', setup(b) {
  b.onLoad({ filter: /@huggingface[\\/]transformers[\\/]dist[\\/]transformers\.web\.js$/ }, (a) => {
    let src = fs.readFileSync(a.path, 'utf8');
    for (const [eski, yeni] of YAMALAR) {
      if (src.split(eski).length !== 2) throw new Error(`patch target not found exactly once: ${eski}`);
      src = src.replace(eski, yeni);
    }
    return { contents: src, loader: 'js' };
  });
} };

async function workerDerle(tur, cikti) {
  const ortJs = path.join(ortDist, ORT[tur].js);
  const r = await build({
    entryPoints: [path.join(KOK, 'src/worker.js')],
    bundle: true, format: 'iife', platform: 'browser', target: 'chrome113', write: false,
    minify: !bayrak('no-minify'), legalComments: 'none', charset: 'utf8',
    alias: { 'onnxruntime-web/webgpu': ortJs, 'onnxruntime-web': ortJs, 'onnxruntime-common': ortJs },   // a single Tensor class
    define: { __ORT_FLAVOR__: JSON.stringify(tur), __SURUM__: JSON.stringify(SURUM), 'import.meta.url': 'self.location.href' },
    plugins: [yamaEklentisi], logLevel: 'warning',
  });
  const lisans = `/*! YZ Çekirdek enc worker v${SURUM} (${tur}): includes @huggingface/transformers ${surumOku('@huggingface/transformers')} (Apache-2.0), onnxruntime-web ${surumOku('onnxruntime-web')} (MIT). */\n`;
  let kod = lisans + Buffer.from(r.outputFiles[0].contents).toString('utf8');
  // so that it can also be embedded into HTML as raw text: no script end tag / comment opener may remain (the JS meaning does not change)
  kod = kod.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  if (/<\/script|<!--/i.test(kod)) throw new Error('worker.js cannot be embedded into HTML safely');
  fs.writeFileSync(path.join(DIST, cikti), kod);
  return Buffer.from(kod);
}

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const b64 = (n) => Math.ceil(n / 3) * 4;
function kunye(b, ad, dosya, ek) {
  const gz = zlib.gzipSync(b, { level: 9 }).length;
  return { ad, dosya, bayt: b.length, sha256: sha(b), gzipBayt: gz, gzipBase64Bayt: b64(gz), hamBase64Bayt: b64(b.length), gzipli: false, ...ek };
}
function kopya(kaynak, hedef, ad, ek) {
  const b = fs.readFileSync(kaynak);
  fs.writeFileSync(path.join(DIST, hedef), b);
  return kunye(b, ad, hedef, ek);
}

const wb = await workerDerle('wasm', 'worker.js');
const assets = {
  motor: 'enc', surum: SURUM,
  uretim: { transformers: surumOku('@huggingface/transformers'), 'onnxruntime-web': surumOku('onnxruntime-web'), esbuild: surumOku('esbuild'),
    yamalar: YAMALAR.map((y) => y[0]) },
  worker: kunye(wb, 'rt/enc/worker.js', 'worker.js', { ortTuru: 'wasm' }),
  calismaZamani: [kopya(path.join(ortDist, ORT.wasm.wasm), ORT.wasm.wasm, 'rt/enc/ort.wasm', { zorunlu: true, aciklama: 'ORT wasm (single thread, CPU only). Not needed for static embedding (tur:"statik").' })],
  secenekler: {},
  modeller: [],
  istemci: { esm: '../client.js', iife: 'client.iife.js', fabrika: 'encIstemci' },
};
if (!bayrak('no-webgpu')) {
  const gb = await workerDerle('webgpu', 'worker.webgpu.js');
  assets.secenekler.webgpu = {
    aciklama: 'ORT with the WebGPU execution provider. These two are embedded INSTEAD of worker.js + ort.wasm, under the same asset names. Same CPU speed, larger size.',
    worker: kunye(gb, 'rt/enc/worker.js', 'worker.webgpu.js', { ortTuru: 'webgpu' }),
    calismaZamani: [kopya(path.join(ortDist, ORT.webgpu.wasm), ORT.webgpu.wasm, 'rt/enc/ort.wasm', { zorunlu: true })],
  };
}

// client.js -> classic script without exports (the kernel can put it inside its own closure, where it becomes a local variable)
const istemci = fs.readFileSync(path.join(KOK, 'client.js'), 'utf8');
const iife = `var YZEncIstemci=(function(){\n${istemci.replace(/^export\s+/gm, '')}\nreturn { encIstemci: encIstemci, lruOlustur: lruOlustur, metinOzeti: metinOzeti };\n})();\n`;
fs.writeFileSync(path.join(DIST, 'client.iife.js'), iife);

// dev models (committed fixtures under test/models): manifest roles + file mapping (the kernel builder can embed them as "m/<id>/…")
const MODELLER = path.join(KOK, 'test/models');
const yuru = (d) => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
  .flatMap((e) => (e.isDirectory() ? yuru(path.join(d, e.name)) : [path.join(d, e.name)]));
const denemeDosyalari = {};
if (fs.existsSync(MODELLER)) {
  for (const f of yuru(MODELLER)) {
    const g = path.relative(MODELLER, f).split(path.sep).join('/');
    if (g.endsWith('expected.json')) continue;
    denemeDosyalari['m/' + g] = f;
  }
}
const D = (id, ...ds) => ds.map((d) => `m/${id}/${d}`);
const denemeRolleri = {
  embed: { id: 'e5-tiny', tur: 'onnx', dosyalar: D('e5-tiny', 'config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'),
    boyut: 64, onek: { sorgu: 'query: ', belge: 'passage: ' }, havuzlama: 'mean' },
  imgEmbed: { id: 'img-tiny', tur: 'onnx', dosyalar: D('img-tiny', 'config.json', 'preprocessor_config.json', 'onnx/model_quantized.onnx'), boyut: 32, havuzlama: 'cls' },
};
assets.deneme = {
  aciklama: 'Random-weight dev models (test/gen_models.py). NO semantic quality; they only show that the path works.',
  roller: denemeRolleri,
  dosyalar: Object.fromEntries([...new Set([...denemeRolleri.embed.dosyalar, ...denemeRolleri.imgEmbed.dosyalar])]
    .filter((ad) => denemeDosyalari[ad]).map((ad) => [ad, { dosya: path.relative(DIST, denemeDosyalari[ad]).split(path.sep).join('/'), bayt: fs.statSync(denemeDosyalari[ad]).size }])),
};
fs.writeFileSync(path.join(DIST, 'assets.json'), JSON.stringify(assets, null, 2) + '\n');

// ---- self-contained test page: assets in base64 <script> tags (mimics the kernel store) ----
if (!bayrak('no-test-page') && fs.existsSync(path.join(KOK, 'test/sayfa.src.html'))) {
  const etiket = (ad, b) => `<script type="application/x-yz-varlik" data-ad="${ad}">${b.toString('base64')}</script>`;
  const yaz = (hedef, worker, wasm) => {
    const parca = [etiket('rt/enc/worker.js', worker), etiket('rt/enc/ort.wasm', wasm)];
    for (const [ad, f] of Object.entries(denemeDosyalari)) parca.push(etiket(ad, fs.readFileSync(f)));
    const beklenen = {};
    for (const id of fs.existsSync(MODELLER) ? fs.readdirSync(MODELLER) : []) {
      const p = path.join(MODELLER, id, 'expected.json');
      if (fs.existsSync(p)) beklenen[id] = JSON.parse(fs.readFileSync(p, 'utf8'));
    }
    const sayfa = fs.readFileSync(path.join(KOK, 'test/sayfa.src.html'), 'utf8')
      .replace('/*__ISTEMCI__*/', () => iife)
      .replace('/*__BEKLENEN__*/null', () => JSON.stringify(beklenen).replace(/</g, '\\u003c'))
      .replace('<!--__VARLIKLAR__-->', () => parca.join('\n'));
    fs.mkdirSync(path.dirname(path.join(KOK, hedef)), { recursive: true });
    fs.writeFileSync(path.join(KOK, hedef), sayfa);
    return fs.statSync(path.join(KOK, hedef)).size;
  };
  console.log('test/out/sayfa.html', yaz('test/out/sayfa.html', wb, fs.readFileSync(path.join(DIST, ORT.wasm.wasm))), 'B');
  if (assets.secenekler.webgpu) {
    console.log('test/out/sayfa.webgpu.html', yaz('test/out/sayfa.webgpu.html', fs.readFileSync(path.join(DIST, 'worker.webgpu.js')),
      fs.readFileSync(path.join(DIST, ORT.webgpu.wasm))), 'B');
  }
}

const mb = (x) => (x / 1048576).toFixed(2) + ' MB';
for (const v of [assets.worker, ...assets.calismaZamani, ...(assets.secenekler.webgpu ? [assets.secenekler.webgpu.worker, ...assets.secenekler.webgpu.calismaZamani] : [])]) {
  console.log(v.dosya.padEnd(44), 'raw', mb(v.bayt), '| gzip', mb(v.gzipBayt), '| gzip+base64', mb(v.gzipBase64Bayt));
}

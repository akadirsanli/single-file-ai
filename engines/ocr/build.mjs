// OCR engine builder: dist/worker.js (single classic-worker IIFE) + dist/assets.json + asset copies
// (two tesseract-core wasm builds and the tur / eng traineddata), and the self-contained test pages under test/out/.
// Usage: npm ci && node build.mjs [--hedef=20] [--psm=<json>] [--genislet=1] [--no-test-page]
// dist/ and test/out/ are generated and not committed. No bundler is involved: the worker is assembled by concatenation.
// Vendored code is not patched; the tesseract.js-core Emscripten glue files are only wrapped (see sar() below).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const KOK = path.dirname(fileURLToPath(import.meta.url));
const NM = path.join(KOK, 'node_modules');
const DIST = path.join(KOK, 'dist');
const arg = (ad, vars) => {
  const a = process.argv.find((x) => x.startsWith('--' + ad + '='));
  return a ? a.split('=')[1] : vars;
};
const SURUM = JSON.parse(fs.readFileSync(path.join(KOK, 'package.json'), 'utf8')).version;
const HEDEF = arg('hedef', '20');
const PSM = arg('psm', '{"ekran":3,"belge":3,"tablo":3}');

fs.mkdirSync(DIST, { recursive: true });

const coreDir = path.join(NM, 'tesseract.js-core');
const coreSurum = JSON.parse(fs.readFileSync(path.join(coreDir, 'package.json'), 'utf8')).version;

function sar(ad, dosya) {
  // the emscripten MODULARIZE output has the form `var TesseractCore=...; if(typeof exports...)`: pull it into a local scope
  // and hide the CommonJS / AMD / Node globals so that the glue takes its plain-browser path inside the worker.
  const kod = fs.readFileSync(path.join(coreDir, dosya), 'utf8');
  return `var ${ad}=(function(){var exports=undefined,module=undefined,define=undefined,require=undefined,process=undefined,__filename=undefined,__dirname=undefined;\n${kod}\nreturn TesseractCore;})();\n`;
}

let src = fs.readFileSync(path.join(KOK, 'src/worker.src.js'), 'utf8');
src = src.replace('__OCR_SURUM__', SURUM).replace('__HEDEF_YUKSEKLIK__', HEDEF).replace('__PSM_VARSAYILAN__', PSM).replace('__GENISLET__', arg('genislet', '1'));

const lisans = `/*! YZ Çekirdek OCR worker v${SURUM}: includes the glue code of tesseract.js-core ${coreSurum} (Apache-2.0, https://github.com/naptha/tesseract.js-core). */\n`;
const worker = `${lisans}(function(){\n${sar('__CEKIRDEK_SIMD', 'tesseract-core-simd-lstm.js')}${sar('__CEKIRDEK_DUZ', 'tesseract-core-lstm.js')}\n${src}\n})();\n`;
if (/<\/script|<!--/i.test(worker)) throw new Error('worker.js cannot be embedded into HTML safely (it contains a script end tag / comment opener)');
fs.writeFileSync(path.join(DIST, 'worker.js'), worker);

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const gzB64 = (b) => Math.ceil(zlib.gzipSync(b, { level: 9 }).length / 3) * 4;
const b64 = (b) => Math.ceil(b.length / 3) * 4;

function kopya(kaynak, hedefAd, ad, ek) {
  const b = fs.readFileSync(kaynak);
  fs.writeFileSync(path.join(DIST, hedefAd), b);
  const zatenGz = b[0] === 0x1f && b[1] === 0x8b;
  return Object.assign({
    ad, dosya: hedefAd, bayt: b.length, sha256: sha(b),
    // when embedded into HTML: plain base64 if it is already gzip; otherwise gzip+base64
    gzipBayt: zatenGz ? b.length : zlib.gzipSync(b, { level: 9 }).length,
    gzipBase64Bayt: zatenGz ? b64(b) : gzB64(b),
    hamBase64Bayt: b64(b),
    gzipli: zatenGz
  }, ek || {});
}

const wb = fs.readFileSync(path.join(DIST, 'worker.js'));
const assets = {
  motor: 'ocr',
  surum: SURUM,
  uretim: { 'tesseract.js-core': coreSurum, hedefYukseklik: +HEDEF, psm: JSON.parse(PSM) },
  worker: { ad: 'rt/ocr/worker.js', dosya: 'worker.js', bayt: wb.length, sha256: sha(wb), gzipBayt: zlib.gzipSync(wb, { level: 9 }).length, gzipBase64Bayt: gzB64(wb), hamBase64Bayt: b64(wb) },
  calismaZamani: [
    kopya(path.join(coreDir, 'tesseract-core-simd-lstm.wasm'), 'tesseract-core-simd-lstm.wasm', 'rt/ocr/tesseract-core-simd-lstm.wasm', { zorunlu: true, aciklama: 'SIMD + LSTM-only core' }),
    kopya(path.join(coreDir, 'tesseract-core-lstm.wasm'), 'tesseract-core-lstm.wasm', 'rt/ocr/tesseract-core-lstm.wasm', { zorunlu: false, aciklama: 'Fallback for browsers without SIMD support (optional)' })
  ],
  modeller: [
    kopya(path.join(NM, '@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz'), 'tur.traineddata.gz', 'm/tess/tur.traineddata.gz', { dil: 'tur', zorunlu: true }),
    kopya(path.join(NM, '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), 'eng.traineddata.gz', 'm/tess/eng.traineddata.gz', { dil: 'eng', zorunlu: false })
  ],
  manifestRol: { diller: ['tur', 'eng'], dosyalar: ['m/tess/tur.traineddata.gz', 'm/tess/eng.traineddata.gz'] }
};
fs.writeFileSync(path.join(DIST, 'assets.json'), JSON.stringify(assets, null, 2));

// ---- self-contained test pages (mimic the kernel store: assets in base64 script tags); template: test/sayfa.html
if (!process.argv.includes('--no-test-page')) {
  const client = fs.readFileSync(path.join(KOK, 'client.js'), 'utf8').replace(/^export\s+/gm, '');
  const sablon = fs.readFileSync(path.join(KOK, 'test/sayfa.html'), 'utf8');
  const etiket = (ad, b) => `<script type="application/x-yz-varlik" data-ad="${ad}">${b.toString('base64')}</script>`;
  const oku = (d) => fs.readFileSync(path.join(DIST, d));
  const SAYFALAR = path.join(KOK, 'test/out');
  fs.mkdirSync(SAYFALAR, { recursive: true });
  const yaz = (ad, { yedek, csp }) => {
    const varliklar = [
      etiket('rt/ocr/worker.js', wb),
      etiket('rt/ocr/tesseract-core-simd-lstm.wasm', oku('tesseract-core-simd-lstm.wasm')),
      yedek ? etiket('rt/ocr/tesseract-core-lstm.wasm', oku('tesseract-core-lstm.wasm')) : '',
      etiket('m/tess/tur.traineddata.gz', oku('tur.traineddata.gz')),
      etiket('m/tess/eng.traineddata.gz', oku('eng.traineddata.gz'))
    ].join('\n');
    let sayfa = sablon.replace('/*__CLIENT__*/', () => client).replace('<!--__VARLIKLAR__-->', () => varliklar);
    if (csp) sayfa = sayfa.replace('connect-src blob:', "connect-src 'none'");
    fs.writeFileSync(path.join(SAYFALAR, ad), sayfa);
    console.log('test page:', path.relative(KOK, path.join(SAYFALAR, ad)), fs.statSync(path.join(SAYFALAR, ad)).size);
  };
  yaz('ocr-deneme.html', {});
  yaz('ocr-deneme-yedek.html', { yedek: true });
  yaz('ocr-deneme-siki.html', { csp: true });
}

const t = (x) => (x / 1048576).toFixed(2) + ' MB';
console.log('worker.js', wb.length, 'B');
for (const v of [assets.worker, ...assets.calismaZamani, ...assets.modeller]) {
  console.log(v.ad.padEnd(40), 'raw', t(v.bayt), '| gzip', t(v.gzipBayt), '| gzip+base64', t(v.gzipBase64Bayt));
}

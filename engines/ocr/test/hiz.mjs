// Start-up and recognition times: SIMD / non-SIMD core, eng loaded / not loaded. Usage: node test/hiz.mjs   (first: node build.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const KOK = path.dirname(fileURLToPath(import.meta.url));
const oku = (ad) => { const f = fs.readdirSync(path.join(KOK, 'veri')).find((x) => x.startsWith(ad + '.')); return { b64: fs.readFileSync(path.join(KOK, 'veri', f)).toString('base64'), tur: f.endsWith('jpg') ? 'image/jpeg' : 'image/png', ad }; };
const ornekler = ['tablo-inter12-acik', 'siparis-arial12-koyu', 'not-inter12-acik', 'tarama-serif-egik'].map(oku);

const b = await chromium.launch();
const s = await b.newPage();
await s.goto(pathToFileURL(path.join(KOK, 'out/ocr-deneme-yedek.html')).href);
const sonuc = await s.evaluate(async (ornekler) => {
  const T = window.__ocrTest;
  const out = {};
  const ortanca = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
  for (const [ad, ek] of [['simd-lstm, tur+eng loaded', {}], ['lstm (no SIMD), tur+eng loaded', { ayar: { simd: false } }], ['simd-lstm, only tur loaded', { haric: ['m/tess/eng.traineddata.gz'] }]]) {
    const bas = [];
    let c = null;
    for (let i = 0; i < 3; i++) { if (c) c.kapat(); c = T.yeniIstemci(ek); const t0 = performance.now(); await c.baslat(); bas.push(performance.now() - t0); }
    const d = await c.durum();
    const sat = {};
    for (const o of ornekler) {
      const blob = T.b64Blob(o.b64, o.tur);
      const ms = [];
      for (let i = 0; i < 3; i++) { const r = await c.oku(blob, {}); ms.push(r.bilgi.sureMs); }
      const en = ms.slice().sort((x, y) => x.toplam - y.toplam)[0];
      sat[o.ad] = { ilk: ms[0].toplam, enIyi: en.toplam, hazirlik: en.cozme + en.hazirlik, tanima: en.tanima };
    }
    c.kapat();
    out[ad] = { varyant: d.varyant, baslatMs: bas.map(Math.round), baslatOrtanca: Math.round(ortanca(bas)), oku: sat };
  }
  return out;
}, ornekler);
console.log(JSON.stringify(sonuc, null, 1));
fs.writeFileSync(path.join(KOK, 'out/hiz.json'), JSON.stringify({ tarih: new Date().toISOString(), cekirdek: require('os').cpus()[0].model, sonuc }, null, 1));
await b.close();

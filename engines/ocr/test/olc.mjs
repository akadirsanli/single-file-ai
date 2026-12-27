// Accuracy + time measurement (Chromium, file://, network off). First: node build.mjs
// Usage: node test/olc.mjs [--set=name] [--filtre=tablo] [--cikti=file.json] [--ayrinti]
//   the sets are in the SETLER object below; every variant = options for oku().
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { olc } from './olcut.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const KOK = path.dirname(fileURLToPath(import.meta.url));
const arg = (ad, v) => { const a = process.argv.find((x) => x.startsWith('--' + ad + '=')); return a ? a.slice(ad.length + 3) : v; };
const SAYFA = arg('sayfa', path.join(KOK, 'out/ocr-deneme.html'));
const dizin = JSON.parse(fs.readFileSync(path.join(KOK, 'veri/dizin.json'), 'utf8'));

const SETLER = {
  varsayilan: [{ ad: 'varsayilan', sec: {} }],
  // contribution of preprocessing / settings: step by step, starting from the state closest to the tesseract.js default
  onisleme: [
    { ad: '0 raw: tur+eng, scale=1, no preprocessing, psm 3', sec: { dil: 'tur+eng', olcek: 1, ters: false, kontrast: false, yerel: false, egim: false, onar: false, sira: 'tess' } },
    { ad: '1 + geometric line order', sec: { dil: 'tur+eng', olcek: 1, ters: false, kontrast: false, yerel: false, egim: false, onar: false, sira: 'geometri' } },
    { ad: '2 + dark-theme inversion (global Otsu)', sec: { dil: 'tur+eng', olcek: 1, kontrast: false, yerel: false, egim: false, onar: false } },
    { ad: '3 + scaling (letter height → target)', sec: { dil: 'tur+eng', kontrast: false, yerel: false, egim: false, onar: false } },
    { ad: '4 + deskew (auto)', sec: { dil: 'tur+eng', kontrast: false, yerel: false, onar: false } },
    { ad: '5 + local background normalisation + line removal', sec: { dil: 'tur+eng', onar: false } },
    { ad: '6 + dil=tur (q repair off)', sec: { dil: 'tur', qOnar: false, onar: false } },
    { ad: '7 + q repair (eng auxiliary)', sec: { onar: false } },
    { ad: '8 + number/date repair = default', sec: {} }
  ],
  hedef: [16, 20, 24, 28, 32, 36, 42, 50].map((h) => ({ ad: 'hedef=' + h, sec: { hedefYukseklik: h } })),
  olcek: [1, 2, 3, 4, 5].map((o) => ({ ad: 'scale=' + o, sec: { olcek: o } })),
  psm: [3, 4, 6, 11, 12].map((p) => ({ ad: 'psm=' + p, sec: { psm: p, sira: 'geometri' } })),
  psmTess: [3, 4, 6].map((p) => ({ ad: 'psm=' + p + ' sira=tess', sec: { psm: p, sira: 'tess' } })),
  dil: ['tur', 'tur+eng', 'eng+tur', 'eng'].map((d) => ({ ad: 'dil=' + d, sec: { dil: d } })),
  ikili: [{ ad: 'gri', sec: {} }, { ad: 'otsu(js)', sec: { ikili: true } },
    { ad: 'tess thresholding=1', sec: { tess: { thresholding_method: 1 } } }, { ad: 'tess thresholding=2', sec: { tess: { thresholding_method: 2 } } }],
  yumusatma: [{ ad: 'canvas high', sec: {} }, { ad: 'nearest neighbour', sec: { yumusatma: false } }],
  egim: [{ ad: 'skew=off', sec: { egim: false, mod: 'belge' } }, { ad: 'skew=auto', sec: { egim: 'oto', mod: 'belge' } }],
  yerel: [{ ad: 'local=off', sec: { yerel: false } }, { ad: 'local, no line removal', sec: { cizgiSil: false } }, { ad: 'local + line removal', sec: {} }],
  mod: ['oto', 'ekran', 'belge', 'tablo'].map((m) => ({ ad: 'mod=' + m, sec: { mod: m } }))
};
const setAd = arg('set', 'varsayilan');
const varyantlar = arg('sec') ? [{ ad: arg('sec'), sec: JSON.parse(arg('sec')) }] : SETLER[setAd];
const filtre = arg('filtre', '');
const ornekler = dizin.filter((o) => !filtre || new RegExp(filtre).test(o.ad));
const tekrar = +arg('tekrar', '1');

const tarayici = await chromium.launch();
const ctx = await tarayici.newContext();
const disIstek = [];
await ctx.route('**/*', (r) => {
  const u = r.request().url();
  if (u.startsWith('file:') || u.startsWith('blob:') || u.startsWith('data:')) return r.continue();
  disIstek.push(u);
  return r.abort();
});
const s = await ctx.newPage();
s.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
s.on('pageerror', (e) => console.log('[page error]', e.message));
await s.goto(pathToFileURL(SAYFA).href);
const t0 = Date.now();
const d = await s.evaluate(() => window.__ocrTest.ocr.baslat());
console.log('baslat', Date.now() - t0, 'ms', JSON.stringify(d));

const sonuc = [];
for (const v of varyantlar) {
  const sat = [];
  for (const o of ornekler) {
    const b64 = fs.readFileSync(path.join(KOK, 'veri', o.dosya)).toString('base64');
    let r = null, enIyiMs = 1e9;
    for (let k = 0; k < tekrar; k++) {
      r = await s.evaluate(async ({ b64, tur, sec }) => {
        const blob = window.__ocrTest.b64Blob(b64, tur);
        try { return await window.__ocrTest.ocr.oku(blob, sec); } catch (e) { return { hata: e.message }; }
      }, { b64, tur: o.dosya.endsWith('jpg') ? 'image/jpeg' : 'image/png', sec: v.sec });
      if (r.hata) break;
      enIyiMs = Math.min(enIyiMs, r.bilgi.sureMs.toplam);
    }
    if (r.hata) { console.log(v.ad, o.ad, 'ERROR', r.hata); continue; }
    const m = olc(o.gercek, r.metin);
    sat.push({ ornek: o.ad, tur: o.tur, cer: m.cer, n: m.n, mesafe: m.mesafe, trTop: m.trTop, trHata: m.trHata, iTop: m.iTop, iHata: m.iHata,
      kelimeGeri: m.kelimeGeri, ms: enIyiMs, sure: r.bilgi.sureMs, bilgi: r.bilgi, karisan: m.karisan, metin: process.argv.includes('--metin') ? r.metin : undefined });
    if (process.argv.includes('--ayrinti')) {
      console.log(`  ${o.ad.padEnd(28)} CER ${(m.cer * 100).toFixed(2).padStart(6)}%  TR ${m.trHata}/${m.trTop}  Iİıi ${m.iHata}/${m.iTop}  words ${(m.kelimeGeri * 100).toFixed(1)}%  ${String(enIyiMs).padStart(5)} ms  scale ${r.bilgi.olcek} h=${r.bilgi.harfYuksekligi} skew ${r.bilgi.egim} mod ${r.bilgi.mod} psm ${r.bilgi.psm}  ${m.karisan.slice(0, 12).join(' ')}`);
    }
    if (process.argv.includes('--metin')) console.log(r.metin + '\n-----');
  }
  const grup = (f) => {
    const g = sat.filter(f);
    if (!g.length) return null;
    const N = g.reduce((a, x) => a + x.n, 0), M = g.reduce((a, x) => a + x.mesafe, 0);
    const T = g.reduce((a, x) => a + x.trTop, 0), TH = g.reduce((a, x) => a + x.trHata, 0);
    return { adet: g.length, cer: M / N, tr: T ? TH / T : 0, trHata: TH, trTop: T, kelimeGeri: g.reduce((a, x) => a + x.kelimeGeri, 0) / g.length, ms: Math.round(g.reduce((a, x) => a + x.ms, 0) / g.length) };
  };
  const oz = { ad: v.ad, sec: v.sec, ekran: grup((x) => ['tablo', 'form', 'not'].includes(x.tur)), tamekran: grup((x) => x.tur === 'tamekran'), yabanci: grup((x) => x.tur === 'ingilizce' || x.tur === 'karma'), karisik: grup((x) => x.tur === 'karisik'), tarama: grup((x) => x.tur.startsWith('tarama')), hepsi: grup((x) => x.tur !== 'tamekran'), satirlar: sat };
  sonuc.push(oz);
  const yaz = (e, g) => g ? `${e}: CER ${(g.cer * 100).toFixed(2)}% TR ${(g.tr * 100).toFixed(1)}% (${g.trHata}/${g.trTop}) words ${(g.kelimeGeri * 100).toFixed(1)}% avg ${g.ms} ms [${g.adet}]` : '';
  console.log(`${v.ad.padEnd(40)} | ${yaz('screen', oz.ekran)} | ${yaz('mixed bg', oz.karisik)} | ${yaz('eng/mixed lang', oz.yabanci)} | ${yaz('full screen', oz.tamekran)} | ${yaz('scan', oz.tarama)}`);
}
console.log('external requests:', disIstek.length);
if (arg('cikti')) fs.writeFileSync(arg('cikti'), JSON.stringify({ tarih: new Date().toISOString(), set: setAd, disIstek, sonuc }, null, 1));
await tarayici.close();

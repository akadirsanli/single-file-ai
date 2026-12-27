// Functional tests: file://, network off, zero external requests. Usage: node test/test.mjs   (first: node build.mjs; or simply npm test)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { olc } from './olcut.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const KOK = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(KOK, 'out');   // generated test pages (node build.mjs)
if (!fs.existsSync(path.join(DIST, 'ocr-deneme.html'))) { console.error('test/out/ocr-deneme.html not found: run "npm ci && node build.mjs" in engines/ocr first.'); process.exit(2); }
const dizin = JSON.parse(fs.readFileSync(path.join(KOK, 'veri/dizin.json'), 'utf8'));
const veri = (ad) => { const o = dizin.find((x) => x.ad === ad); return { o, b64: fs.readFileSync(path.join(KOK, 'veri', o.dosya)).toString('base64'), tur: o.dosya.endsWith('jpg') ? 'image/jpeg' : 'image/png' }; };

let gecen = 0, kalan = 0;
const sonuclar = [];
function denetle(ad, kosul, ek) {
  if (kosul) gecen++; else kalan++;
  sonuclar.push({ ad, gecti: !!kosul, ek });
  console.log((kosul ? 'PASS  ' : 'FAIL  ') + ad + (ek ? '  — ' + ek : ''));
}

const tarayici = await chromium.launch();
async function sayfaAc(dosya) {
  const ctx = await tarayici.newContext();
  const dis = [];
  const hepsi = [];
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    hepsi.push(u.slice(0, 60));
    if (u.startsWith('file:') || u.startsWith('blob:') || u.startsWith('data:')) return r.continue();
    dis.push(u);
    return r.abort();
  });
  const s = await ctx.newPage();
  const hatalar = [];
  s.on('pageerror', (e) => hatalar.push(e.message));
  s.on('console', (m) => { if (m.type() === 'error') hatalar.push(m.text()); });
  await s.goto(pathToFileURL(path.join(DIST, dosya)).href);
  return { ctx, s, dis, hepsi, hatalar };
}

const A = await sayfaAc('ocr-deneme.html');
const s = A.s;
denetle('page opened over file://', (await s.evaluate(() => location.protocol)) === 'file:');

// 1) start
const d = await s.evaluate(() => window.__ocrTest.ocr.baslat());
denetle('baslat: simd-lstm core + tur,eng', d.hazir && d.varyant === 'simd-lstm' && d.diller.join() === 'tur,eng' && d.etkinDil === 'tur', JSON.stringify(d));

// 2) Blob → result shape
const t1 = veri('tablo-inter12-acik');
const r1 = await s.evaluate(async ({ b64, tur }) => {
  const olaylar = [];
  const r = await window.__ocrTest.ocr.oku(window.__ocrTest.b64Blob(b64, tur), {}, { ilerleme: (p) => olaylar.push(p) });
  r.olaylar = olaylar;
  return r;
}, t1);
const m1 = olc(t1.o.gercek, r1.metin);
denetle('oku(Blob): the text is read (CER < 3%)', m1.cer < 0.03, 'CER ' + (m1.cer * 100).toFixed(2) + '%');
denetle('oku: result shape {metin, satirlar[{metin,kutu,guven}], kelimeler[...]}',
  typeof r1.metin === 'string' && r1.satirlar.length > 10 && r1.kelimeler.length > 50 &&
  r1.satirlar.every((x) => typeof x.metin === 'string' && x.kutu.length === 4 && x.guven >= 0 && x.guven <= 1) &&
  r1.kelimeler.every((x) => typeof x.metin === 'string' && x.kutu.length === 4 && x.guven >= 0 && x.guven <= 1),
  r1.satirlar.length + ' lines, ' + r1.kelimeler.length + ' words');
denetle('oku: boxes lie inside the source image bounds', r1.kelimeler.every((k) => k.kutu[0] >= 0 && k.kutu[1] >= 0 && k.kutu[0] + k.kutu[2] <= r1.bilgi.w + 0.5 && k.kutu[1] + k.kutu[3] <= r1.bilgi.h + 0.5));
denetle('oku: progress events arrived', r1.olaylar.some((p) => p.asama === 'hazirlik') && r1.olaylar.some((p) => p.asama === 'tanima'), r1.olaylar.length + ' events');

// 3) box accuracy: text drawn at a known position
const kutuT = await s.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 520; c.height = 160;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 520, 160);
  x.fillStyle = '#111'; x.font = '20px Arial, sans-serif'; x.textBaseline = 'alphabetic';   // large enough to be found with any fallback font
  x.fillText('Bakiye', 40, 60); x.fillText('ÖDEME', 300, 120);
  const m1 = x.measureText('Bakiye'), m2 = x.measureText('ÖDEME');
  const r = await window.__ocrTest.ocr.oku(c, { mod: 'ekran' });
  return { r, beklenen: [
    { metin: 'Bakiye', kutu: [40, 60 - m1.actualBoundingBoxAscent, m1.width, m1.actualBoundingBoxAscent + m1.actualBoundingBoxDescent] },
    { metin: 'ÖDEME', kutu: [300, 120 - m2.actualBoundingBoxAscent, m2.width, m2.actualBoundingBoxAscent + m2.actualBoundingBoxDescent] }] };
});
{
  let tamam = true, bulunamayan = 0; const ek = [];   // a word the engine does not detect at all (font-dependent) is reported but tolerated once
  for (const b of kutuT.beklenen) {
    // This check is about box geometry, not reading accuracy (which depends on the fonts installed on the machine):
    // take the recognised word whose box overlaps the drawn word, whatever text was read.
    const kesisim = (x) => Math.max(0, Math.min(x.kutu[0] + x.kutu[2], b.kutu[0] + b.kutu[2]) - Math.max(x.kutu[0], b.kutu[0])) * Math.max(0, Math.min(x.kutu[1] + x.kutu[3], b.kutu[1] + b.kutu[3]) - Math.max(x.kutu[1], b.kutu[1]));
    const k = kutuT.r.kelimeler.slice().sort((x, y) => kesisim(y) - kesisim(x)).find((x) => kesisim(x) > 0);
    if (!k) { bulunamayan++; ek.push('no word box at the position of ' + b.metin + ' (' + kutuT.r.metin.replace(/\n/g, ' | ') + ')'); continue; }
    const fark = Math.max(Math.abs(k.kutu[0] - b.kutu[0]), Math.abs(k.kutu[1] - b.kutu[1]), Math.abs(k.kutu[0] + k.kutu[2] - b.kutu[0] - b.kutu[2]), Math.abs(k.kutu[1] + k.kutu[3] - b.kutu[1] - b.kutu[3]));
    ek.push(b.metin + ' largest edge difference ' + fark.toFixed(1) + ' px');
    if (fark > 3) tamam = false;
  }
  denetle('oku(Canvas): word boxes are in source pixels (±3 px)', tamam && bulunamayan < kutuT.beklenen.length, ek.join('; '));
}

// 4) input kinds: ImageBitmap and ImageData give the same text
const tur = await s.evaluate(async ({ b64, tur }) => {
  const blob = window.__ocrTest.b64Blob(b64, tur);
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
  const id = x.getImageData(0, 0, c.width, c.height);
  const a = await window.__ocrTest.ocr.oku(blob, { mod: 'ekran' });
  const b = await window.__ocrTest.ocr.oku(bmp, { mod: 'ekran' });
  const cc = await window.__ocrTest.ocr.oku(id, { mod: 'ekran' });
  return { a: a.metin, b: b.metin, c: cc.metin, bmpHalaGecerli: bmp.width > 0 };
}, veri('form-inter13-acik'));
denetle('oku(ImageBitmap) and oku(ImageData) give the same text as the Blob', tur.a === tur.b && tur.a === tur.c && tur.a.length > 100);
denetle('oku(ImageBitmap): the caller keeps its bitmap', tur.bmpHalaGecerli);

// 5) dark theme
const k1 = veri('tablo-arial11-koyu');
const rk = await s.evaluate(async ({ b64, tur }) => window.__ocrTest.ocr.oku(window.__ocrTest.b64Blob(b64, tur)), k1);
const mk = olc(k1.o.gercek, rk.metin);
denetle('dark theme: polarity corrected (local normalisation or inversion) + reading (CER < 2%)', (rk.bilgi.ters === true || !!rk.bilgi.yerel) && mk.cer < 0.02, 'CER ' + (mk.cer * 100).toFixed(2) + '%, scale ' + rk.bilgi.olcek);

// 6) table mode
const rt = await s.evaluate(async ({ b64, tur }) => window.__ocrTest.ocr.oku(window.__ocrTest.b64Blob(b64, tur), { mod: 'tablo' }), t1);
{
  const hucre = t1.o.hucre;
  // match the body rows by date
  let dogru = 0, toplam = 0, dortSutun = 0;
  for (const g of hucre.slice(1)) {
    const sat = rt.tablo.satirlar.find((x) => x.hucreler.join(' ').includes(g[3]));
    toplam += 4;
    if (!sat) continue;
    const dolu = sat.hucreler.filter((x) => x !== '');
    if (dolu.length === 4) dortSutun++;
    for (let i = 0; i < 4; i++) if (dolu[i] === g[i]) dogru++;
  }
  denetle('table mode: 4 columns found', rt.tablo.sutunlar.length === 4, rt.tablo.sutunlar.length + ' columns');
  denetle('table mode: all 16 body rows were split into 4 cells', dortSutun === 16, dortSutun + '/16');
  denetle('table mode: >= 85% of the cells are letter-for-letter correct', dogru / toplam >= 0.85, dogru + '/' + toplam);
  denetle('table mode: tablo.metin is tab-separated', rt.tablo.metin.split('\n').some((l) => l.split('\t').length === 4));
}

// 7) skewed scan
const e1 = veri('tarama-serif-egik');
const re = await s.evaluate(async ({ b64, tur }) => window.__ocrTest.ocr.oku(window.__ocrTest.b64Blob(b64, tur)), e1);
const me = olc(e1.o.gercek, re.metin);
denetle('skewed scan: skew found (2.4° ± 0.3) and read (CER < 2%)', Math.abs(re.bilgi.egim - 2.4) <= 0.3 && me.cer < 0.02, 'skew ' + re.bilgi.egim + '°, CER ' + (me.cer * 100).toFixed(2) + '%');
denetle('skewed scan: boxes lie inside the source bounds', re.kelimeler.every((k) => k.kutu[0] >= 0 && k.kutu[1] >= 0 && k.kutu[0] + k.kutu[2] <= re.bilgi.w + 0.5 && k.kutu[1] + k.kutu[3] <= re.bilgi.h + 0.5));

// 7b) mixed backgrounds (selected row white-on-blue, dark header band, buttons) + 6-column table
const kr = veri('siparis-inter12-acik');
const rkr = await s.evaluate(async ({ b64, tur }) => window.__ocrTest.ocr.oku(window.__ocrTest.b64Blob(b64, tur), { mod: 'tablo' }), kr);
{
  const mkr = olc(kr.o.gercek, rkr.metin);
  denetle('mixed backgrounds: local normalisation switched on, CER < 2%', !!rkr.bilgi.yerel && mkr.cer < 0.02, 'CER ' + (mkr.cer * 100).toFixed(2) + '%, zeminOran ' + rkr.bilgi.zeminOran);
  denetle('mixed backgrounds: the selected row (blue background, white text) was read', rkr.metin.includes('Ayşe Gül Öztürk Işık') && rkr.metin.includes('2.640.000,00'));
  denetle('mixed backgrounds: the dark header band and the button labels were read', /Müşteri \/ unvan/.test(rkr.metin) && /Teslim tarihi/.test(rkr.metin) && /Dışa aktar/.test(rkr.metin) && /Süzgeç/.test(rkr.metin));
  let dogru = 0, toplam = 0, tam = 0;
  for (const g of kr.o.hucre.slice(1)) {
    const sat = rkr.tablo.satirlar.find((x) => x.hucreler[0] === g[0]);
    toplam += 6;
    if (!sat) continue;
    if (sat.hucreler.length === 6) tam++;
    for (let i = 0; i < 6; i++) if (sat.hucreler[i] === g[i]) dogru++;
  }
  denetle('table mode (6 columns): all 10 rows have 6 cells', rkr.tablo.sutunlar.length === 6 && tam === 10, rkr.tablo.sutunlar.length + ' columns, ' + tam + '/10 rows');
  denetle('table mode (6 columns): >= 90% of the cells are letter-for-letter correct', dogru / toplam >= 0.9, dogru + '/' + toplam);
}

// 7c) q repair (the tur model does not know q) and number / date repair
const en = veri('eng-inter12-acik');
const ren = await s.evaluate(async ({ b64, tur }) => {
  const blob = window.__ocrTest.b64Blob(b64, tur);
  const a = await window.__ocrTest.ocr.oku(blob, {});
  const b = await window.__ocrTest.ocr.oku(blob, { qOnar: false });
  return { a: a.metin, b: b.metin, q: a.bilgi.q };
}, en);
denetle('q repair: "request/quality/Quincy" correct; q→g when it is off', /request/.test(ren.a) && /quality/.test(ren.a) && /Quincy/.test(ren.a) && !/q/i.test(ren.b), JSON.stringify(ren.q));
const so = await s.evaluate(async ({ b64, tur }) => {
  const blob = window.__ocrTest.b64Blob(b64, tur);
  const a = await window.__ocrTest.ocr.oku(blob, {});
  const b = await window.__ocrTest.ocr.oku(blob, { onar: false });
  return { a: a.metin, b: b.metin, n: a.bilgi.onarilan, ham: a.kelimeler.filter((k) => k.ham).map((k) => k.ham + '→' + k.metin) };
}, t1);
{
  const tarihler = t1.o.hucre.slice(1).map((h) => h[0]);
  const bul = (m) => tarihler.filter((t, i) => m.split('\n').some((l) => l.startsWith(t + ' '))).length;
  denetle('number/date repair: all 16 transaction dates correct (fewer without the repair)', bul(so.a) === 16 && bul(so.b) <= bul(so.a), bul(so.a) + '/16 (without repair ' + bul(so.b) + '/16); ' + so.ham.join(', '));
}

// 7d) reading order: two-column running text is read column by column
const iki = veri('tarama-iki-sutun');
const riki = await s.evaluate(async ({ b64, tur }) => window.__ocrTest.ocr.oku(window.__ocrTest.b64Blob(b64, tur)), iki);
const miki = olc(iki.o.gercek, riki.metin);
denetle('reading order: two-column text in column order (sira=tess), CER < 1%', riki.bilgi.sira === 'tess' && miki.cer < 0.01, 'sira ' + riki.bilgi.sira + ', CER ' + (miki.cer * 100).toFixed(2) + '%');

// 8) language selection and errors
const dl = await s.evaluate(async ({ b64, tur }) => {
  const blob = window.__ocrTest.b64Blob(b64, tur);
  const a = await window.__ocrTest.ocr.oku(blob, { dil: 'tur+eng' });
  let h = null;
  try { await window.__ocrTest.ocr.oku(blob, { dil: 'deu' }); } catch (e) { h = { kod: e.kod, mesaj: e.message }; }
  let g = null;
  try { await window.__ocrTest.ocr.oku(new Blob(['bu bir görsel değil']), {}); } catch (e) { g = { kod: e.kod, mesaj: e.message }; }
  const sonra = await window.__ocrTest.ocr.oku(blob, {});
  return { dil: a.bilgi.dil, n: a.metin.length, h, g, sonraDil: sonra.bilgi.dil };
}, veri('not-inter12-acik'));
denetle('language: "tur+eng" can be selected, then it returns to the default (tur)', dl.dil === 'tur+eng' && dl.n > 300 && dl.sonraDil === 'tur');
denetle('error: language not loaded → Turkish error (OCR_DIL_EKSIK)', dl.h && dl.h.kod === 'OCR_DIL_EKSIK', dl.h && dl.h.mesaj);
denetle('error: corrupt image → Turkish error (OCR_GORSEL)', dl.g && dl.g.kod === 'OCR_GORSEL', dl.g && dl.g.mesaj);

// 9) missing asset → clear Turkish error
const ev = await s.evaluate(async () => {
  const out = {};
  const a = window.__ocrTest.yeniIstemci({ haric: ['rt/ocr/tesseract-core-simd-lstm.wasm'] });
  try { await a.baslat(); } catch (e) { out.cekirdek = { kod: e.kod, mesaj: e.message }; } a.kapat();
  const b = window.__ocrTest.yeniIstemci({ haric: ['m/tess/tur.traineddata.gz', 'm/tess/eng.traineddata.gz'] });
  try { await b.baslat(); } catch (e) { out.dil = { kod: e.kod, mesaj: e.message }; } b.kapat();
  const c = window.__ocrTest.yeniIstemci({ haric: Object.keys(window.__ocrTest.depo) });
  try { await c.baslat(); } catch (e) { out.hic = { kod: e.kod, mesaj: e.message }; } c.kapat();
  const d2 = window.__ocrTest.yeniIstemci({ haric: ['m/tess/eng.traineddata.gz'] });
  const dd = await d2.baslat(); out.yalnizTur = dd.etkinDil; d2.kapat();
  return out;
});
denetle('error: no core wasm → OCR_CEKIRDEK_YOK', ev.cekirdek && ev.cekirdek.kod === 'OCR_CEKIRDEK_YOK', ev.cekirdek && ev.cekirdek.mesaj);
denetle('error: no language data → OCR_DIL_YOK', ev.dil && ev.dil.kod === 'OCR_DIL_YOK', ev.dil && ev.dil.mesaj);
denetle('error: no assets at all → OCR_YOK', ev.hic && ev.hic.kod === 'OCR_YOK', ev.hic && ev.hic.mesaj);
denetle('works with tur when only tur is embedded (eng is optional)', ev.yalnizTur === 'tur');

// 10) cancel: during recognition (hard cancel = the worker is rebuilt) + the engine keeps working afterwards
const buyuk = veri('tarama-serif-egik');
const ip = await s.evaluate(async ({ b64, tur }) => {
  const blob = window.__ocrTest.b64Blob(b64, tur);
  const ham = window.__ocrTest.ocr;
  const ac = new AbortController();
  const t0 = performance.now();
  let tanimaBasladi = null, sonIlerleme = null;
  const soz = ham.oku(blob, {}, { sinyal: ac.signal, ilerleme: (p) => { if (p.asama === 'tanima' && tanimaBasladi == null) { tanimaBasladi = performance.now() - t0; setTimeout(() => ac.abort(), 250); } sonIlerleme = performance.now() - t0; } });
  let hata = null;
  try { await soz; } catch (e) { hata = { kod: e.kod, ad: e.name }; }
  const tRed = performance.now() - t0;
  // has the worker really been freed: give it a small job right after and look at its duration
  const t1 = performance.now();
  await new Promise((r) => setTimeout(r, 200)); // let the kill wait time (150 ms) elapse
  const d0 = await ham.durum();
  const d = await ham.baslat();
  const tDurum = performance.now() - t1;
  const sonra = await ham.oku(blob, { mod: 'belge' });
  return { hata, tanimaBasladi, tRed, tDurum, sonraN: sonra.metin.length, sonraMs: sonra.bilgi.sureMs.toplam, hazir: d.hazir };
}, buyuk);
denetle('cancel: signal → AbortError/IPTAL', ip.hata && ip.hata.kod === 'IPTAL' && ip.hata.ad === 'AbortError', JSON.stringify(ip.hata) + ' ' + Math.round(ip.tRed) + ' ms later');
denetle('hard cancel: the worker was killed and rebuilt (cancel + ready again < 80% of the full read time)', ip.tRed + ip.tDurum < ip.sonraMs * 0.8, 'cancel+state ' + Math.round(ip.tRed + ip.tDurum) + ' ms; full read ' + ip.sonraMs + ' ms');
denetle('the engine is usable again after a cancel', ip.hazir && ip.sonraN > 500, ip.sonraN + ' characters');

// 11) cancelling a queued job + an already aborted signal
const ip2 = await s.evaluate(async ({ b64, tur }) => {
  const blob = window.__ocrTest.b64Blob(b64, tur);
  const ocr = window.__ocrTest.ocr;
  const ac = new AbortController();
  const p1 = ocr.oku(blob, {});
  const p2 = ocr.oku(blob, {}, { sinyal: ac.signal });
  ac.abort();
  let h2 = null; try { await p2; } catch (e) { h2 = e.kod; }
  const r1 = await p1;
  const ac3 = new AbortController(); ac3.abort();
  let h3 = null; try { await ocr.oku(blob, {}, { sinyal: ac3.signal }); } catch (e) { h3 = e.kod; }
  return { h2, h3, n1: r1.metin.length };
}, veri('not-inter12-acik'));
denetle('cancel: the queued job is cancelled, the running job is unaffected', ip2.h2 === 'IPTAL' && ip2.n1 > 300);
denetle('cancel: an already aborted signal is rejected immediately', ip2.h3 === 'IPTAL');

// 11b) during a hard cancel another queued job is not lost (it is sent again to the new worker)
const ip3 = await s.evaluate(async ({ buyuk, kucuk }) => {
  const ocr = window.__ocrTest.ocr;
  const b1 = window.__ocrTest.b64Blob(buyuk.b64, buyuk.tur), b2 = window.__ocrTest.b64Blob(kucuk.b64, kucuk.tur);
  await ocr.baslat();
  const ac = new AbortController();
  const p1 = ocr.oku(b1, {}, { sinyal: ac.signal, ilerleme: (p) => { if (p.asama === 'tanima' && !ac.signal.aborted) setTimeout(() => ac.abort(), 100); } });
  const p2 = ocr.oku(b2, {});
  let h1 = null; try { await p1; } catch (e) { h1 = e.kod; }
  const r2 = await p2;
  return { h1, n2: r2.metin.length, metin: r2.metin.slice(0, 40) };
}, { buyuk: veri('tarama-serif-egik'), kucuk: veri('not-inter12-acik') });
denetle('hard cancel: the other queued job completes on the new worker', ip3.h1 === 'IPTAL' && ip3.n2 > 300, ip3.metin);

// 12) raw worker protocol (spec): {id, op, args} → {id, ev, veri}
const pr = await s.evaluate(async ({ b64, tur }) => {
  const depo = window.__ocrTest.depo;
  // open the worker code directly, not through the client
  const kod = await (await window.__ocrTest.workerKod()).text();
  const w = new Worker(URL.createObjectURL(new Blob([kod], { type: 'text/javascript' })));
  const olaylar = [];
  const bekle = (id) => new Promise((coz) => { const f = (e) => { olaylar.push({ id: e.data.id, ev: e.data.ev }); if (e.data.id === id && (e.data.ev === 'bitti' || e.data.ev === 'hata')) { w.removeEventListener('message', f); coz(e.data); } }; w.addEventListener('message', f); });
  let b = bekle(1); w.postMessage({ id: 1, op: 'oku', args: { gorsel: window.__ocrTest.b64Blob(b64, tur) } }); const once = await b;
  b = bekle(2); w.postMessage({ id: 2, op: 'baslat', args: { varliklar: depo, ayar: {} } }); const bas = await b;
  b = bekle(3); w.postMessage({ id: 3, op: 'oku', args: { gorsel: window.__ocrTest.b64Blob(b64, tur), secenek: { mod: 'ekran' } } }); const oku = await b;
  b = bekle(4); w.postMessage({ id: 4, op: 'bilinmeyen', args: {} }); const bil = await b;
  b = bekle(5); w.postMessage({ id: 5, op: 'iptal', args: { hedefId: 99 } }); const ipt = await b;
  w.terminate();
  return { once: once.ev + ':' + once.veri.kod, bas: bas.ev, oku: oku.ev, okuN: oku.veri.metin.length, bil: bil.ev + ':' + bil.veri.kod, ipt: ipt.ev, evler: Array.from(new Set(olaylar.map((o) => o.ev))) };
}, veri('not-inter12-acik'));
denetle('protocol: oku before baslat → error OCR_HAZIR_DEGIL', pr.once === 'hata:OCR_HAZIR_DEGIL');
denetle('protocol: baslat/oku/iptal → bitti; unknown op → hata', pr.bas === 'bitti' && pr.oku === 'bitti' && pr.okuN > 300 && pr.bil === 'hata:OCR_OP' && pr.ipt === 'bitti', JSON.stringify(pr));
denetle('protocol: only ilerleme/bitti/hata events', pr.evler.every((e) => ['ilerleme', 'bitti', 'hata'].includes(e)), pr.evler.join(','));

// 13) no global leak (apart from the test page's own hook)
// pure black/white single line (the case of the kernel smoke test): 12..72 px, light and dark
const sb = await s.evaluate(async () => {
  const out = [];
  for (const px of [12, 18, 40, 72]) for (const koyu of [false, true]) {
    const c = document.createElement('canvas'); c.width = px * 16; c.height = px * 3;
    const x = c.getContext('2d'); x.fillStyle = koyu ? '#000' : '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = koyu ? '#fff' : '#000'; x.font = px + 'px Arial'; x.fillText('Müşteri hesap özeti 2024', px / 2, px * 1.9);
    const r = await window.__ocrTest.ocr.oku(c, { dil: 'tur', ilerleme: () => {}, sinyal: new AbortController().signal });
    out.push({ px, koyu, metin: r.metin });
  }
  return out;
});
denetle('pure black/white single line 12–72 px (light+dark) letter for letter; ilerleme/sinyal inside secenek are accepted', sb.every((x) => x.metin === 'Müşteri hesap özeti 2024'), sb.filter((x) => x.metin !== 'Müşteri hesap özeti 2024').map((x) => x.px + (x.koyu ? 'k' : 'a') + ':' + x.metin).join(' | ') || '8/8');

const gl = await s.evaluate(() => Object.keys(window).filter((k) => /ocr|tess|yz/i.test(k)));
denetle('no OCR-originated global on the page (only the test hook)', gl.length === 1 && gl[0] === '__ocrTest', gl.join(','));

denetle('zero external network requests (main page)', A.dis.length === 0, A.dis.join(' ') || ('requests seen: ' + Array.from(new Set(A.hepsi.map((u) => u.split(':')[0]))).join(',')));
denetle('no console/page errors', A.hatalar.length === 0, A.hatalar.slice(0, 3).join(' | '));
await A.ctx.close();

// 14) fallback core without SIMD (if present)
if (fs.existsSync(path.join(DIST, 'ocr-deneme-yedek.html'))) {
  const B = await sayfaAc('ocr-deneme-yedek.html');
  const y = await B.s.evaluate(async ({ b64, tur }) => {
    const c = window.__ocrTest.yeniIstemci({ ayar: { simd: false } });
    const d = await c.baslat();
    const r = await c.oku(window.__ocrTest.b64Blob(b64, tur), {});
    c.kapat();
    return { varyant: d.varyant, metin: r.metin, ms: r.bilgi.sureMs.toplam };
  }, veri('not-inter12-acik'));
  const my = olc(veri('not-inter12-acik').o.gercek, y.metin);
  denetle('fallback: the core without SIMD (lstm) works', y.varyant === 'lstm' && my.cer < 0.02, 'CER ' + (my.cer * 100).toFixed(2) + '%, ' + y.ms + ' ms');
  denetle('fallback page: zero external network requests', B.dis.length === 0);
  await B.ctx.close();
}

// 15) strict CSP (connect-src 'none'): reading and cancelling work
if (fs.existsSync(path.join(DIST, 'ocr-deneme-siki.html'))) {
  const C = await sayfaAc('ocr-deneme-siki.html');
  const y = await C.s.evaluate(async ({ b64, tur }) => {
    const ocr = window.__ocrTest.ocr;
    const blob = window.__ocrTest.b64Blob(b64, tur);
    const r = await ocr.oku(blob, {}, { sinyal: new AbortController().signal });
    const ac = new AbortController();
    const t0 = performance.now();
    const p = ocr.oku(blob, {}, { sinyal: ac.signal, ilerleme: (q) => { if (q.asama === 'tanima') ac.abort(); } });
    let h = null; try { await p; } catch (e) { h = e.kod; }
    const tRed = performance.now() - t0;
    const sonra = await ocr.oku(blob, {});
    return { n: r.metin.length, h, tRed, sonraN: sonra.metin.length, tam: r.bilgi.sureMs.toplam };
  }, veri('not-inter12-acik'));
  denetle('strict CSP (connect-src \'none\'): reading works', y.n > 300);
  denetle('strict CSP: cancel returns to the caller immediately, the engine works afterwards too', y.h === 'IPTAL' && y.sonraN > 300, 'rejected after ' + Math.round(y.tRed) + ' ms (full read ' + y.tam + ' ms)');
  denetle('strict CSP page: zero external network requests', C.dis.length === 0);
  await C.ctx.close();
}

await tarayici.close();
console.log(`\n${gecen} passed, ${kalan} failed`);
fs.writeFileSync(path.join(DIST, 'test-sonuc.json'), JSON.stringify({ tarih: new Date().toISOString(), gecen, kalan, sonuclar }, null, 1));
process.exit(kalan ? 1 : 0);

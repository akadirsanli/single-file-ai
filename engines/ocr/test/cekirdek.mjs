// Kernel integration trial: YZ.oku in an HTML produced by the core builder (ocr engine only).
// Usage: node test/cekirdek.mjs <kernel.html>   (see the README section "Trying it with the kernel" for producing the HTML)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const KOK = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2];
const o = JSON.parse(fs.readFileSync(path.join(KOK, 'veri/dizin.json'), 'utf8')).find((x) => x.ad === 'tablo-inter12-acik');
const b64 = fs.readFileSync(path.join(KOK, 'veri', o.dosya)).toString('base64');
const b = await chromium.launch(); const ctx = await b.newContext(); const dis = [];
await ctx.route('**/*', (r) => { const u = r.request().url(); if (/^(file|blob|data):/.test(u)) return r.continue(); dis.push(u); return r.abort(); });
const s = await ctx.newPage(); const hata = [];
s.on('pageerror', (e) => hata.push(e.message)); s.on('console', (m) => { if (m.type() === 'error') hata.push(m.text()); });
await s.goto(pathToFileURL(path.resolve(html)).href);
const r = await s.evaluate(async (b64) => {
  await YZ.hazir;
  const out = { rol: YZ.durum().roller.ocr };
  const c = document.createElement('canvas'); c.width = 640; c.height = 120; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 640, 120); x.fillStyle = '#000'; x.font = '40px Arial'; x.fillText('Müşteri hesap özeti 2024', 20, 75);
  const blob = await new Promise((q) => c.toBlob(q));
  let t = performance.now();
  const a = await YZ.oku(blob, { dil: 'tur' }); out.blob = { metin: a.metin, satir: a.satirlar.length, kelime: a.kelimeler.length, ilkMs: Math.round(performance.now() - t) };
  out.canvas = (await YZ.oku(c)).metin;
  out.bitmap = (await YZ.oku(await createImageBitmap(c), { dil: ['tur', 'eng'] })).metin;
  const u = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  t = performance.now();
  const tb = await YZ.oku(new Blob([u], { type: 'image/png' }), { mod: 'tablo' });
  out.tablo = { ms: Math.round(performance.now() - t), sutun: tb.tablo.sutunlar.length, satir: tb.tablo.satirlar.length, ilk3: tb.tablo.satirlar.slice(0, 4).map((q) => q.hucreler) };
  try { await YZ.oku(new Blob(['bozuk']), {}); } catch (e) { out.hata = { kod: e.kod, mesaj: e.message }; }
  try { await YZ.oku(blob, { dil: 'deu' }); } catch (e) { out.hata2 = { kod: e.kod, mesaj: e.message }; }
  const ac = new AbortController(); const p = YZ.oku(new Blob([u], { type: 'image/png' }), { sinyal: ac.signal }); setTimeout(() => ac.abort(), 300);
  t = performance.now(); try { await p; out.iptal = 'was not cancelled'; } catch (e) { out.iptal = { kod: e.kod, ad: e.name, ms: Math.round(performance.now() - t) }; }
  out.iptalSonrasi = (await YZ.oku(blob)).metin;
  out.motor = YZ.motor.durum('ocr');
  return out;
}, b64);
console.log(JSON.stringify(r, null, 1)); console.log('external requests:', dis.length, 'page errors:', JSON.stringify(hata));
await b.close();

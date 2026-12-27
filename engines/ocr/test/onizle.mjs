// Debugging: saves the preprocessed image that goes to the core as a PNG. node test/onizle.mjs <sample> '<options json>' <out.png>
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const KOK = path.dirname(fileURLToPath(import.meta.url));
const [ad, sec, cikti] = process.argv.slice(2);
const dosya = fs.readdirSync(path.join(KOK, 'veri')).find((f) => f.startsWith(ad + '.'));
const b = await chromium.launch(); const s = await b.newPage();
await s.goto(pathToFileURL(path.join(KOK, 'out/ocr-deneme.html')).href);
const r = await s.evaluate(async ({ b64, tur, sec }) => {
  const x = await window.__ocrTest.ocr.oku(window.__ocrTest.b64Blob(b64, tur), Object.assign({ onizleme: true }, sec));
  const o = x.onizleme; const c = document.createElement('canvas'); c.width = o.w; c.height = o.h;
  const id = new ImageData(o.w, o.h); for (let i = 0; i < o.gri.length; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = o.gri[i]; id.data[i * 4 + 3] = 255; }
  c.getContext('2d').putImageData(id, 0, 0);
  return { png: c.toDataURL('image/png').split(',')[1], metin: x.metin, bilgi: x.bilgi };
}, { b64: fs.readFileSync(path.join(KOK, 'veri', dosya)).toString('base64'), tur: dosya.endsWith('jpg') ? 'image/jpeg' : 'image/png', sec: JSON.parse(sec || '{}') });
fs.writeFileSync(cikti, Buffer.from(r.png, 'base64')); console.log(JSON.stringify(r.bilgi)); console.log(r.metin); await b.close();

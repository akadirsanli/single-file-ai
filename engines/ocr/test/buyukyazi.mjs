// Large / single-line text trial: a single line drawn in the browser, 10..96 px font. Usage: node test/buyukyazi.mjs [optionsJSON]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const KOK = path.dirname(fileURLToPath(import.meta.url));
const sec = process.argv[2] ? JSON.parse(process.argv[2]) : {};
const b = await chromium.launch();
const s = await b.newPage();
await s.goto(pathToFileURL(path.join(KOK, 'out/ocr-deneme.html')).href);
const r = await s.evaluate(async (sec) => {
  const T = window.__ocrTest, out = [];
  const metinler = ['Müşteri hesap özeti 2024', 'Kod: SP12 0000 0000 0011 2345 6789 01', 'Toplam tutar: 12.500,00 TL ödendi'];
  for (const px of [10, 12, 14, 18, 24, 32, 40, 56, 72, 96]) {
    for (const koyu of [false, true]) {
      for (const metin of metinler) {
        const c = document.createElement('canvas'); c.width = Math.round(px * 22); c.height = Math.round(px * 3);
        const x = c.getContext('2d'); x.fillStyle = koyu ? '#1e1e1e' : '#fff'; x.fillRect(0, 0, c.width, c.height);
        x.fillStyle = koyu ? '#e6e6e6' : '#000'; x.font = px + 'px Arial'; x.fillText(metin, px / 2, px * 1.9);
        const blob = await new Promise((q) => c.toBlob(q));
        const o = await T.ocr.oku(blob, sec);
        out.push({ px, koyu, dogru: o.metin === metin, metin: o.metin, olcek: o.bilgi.olcek, h: o.bilgi.harfYuksekligi, mod: o.bilgi.mod, ms: o.bilgi.sureMs.toplam });
      }
    }
  }
  return out;
}, sec);
let d = 0;
for (const x of r) { if (x.dogru) d++; else console.log('WRONG', JSON.stringify(x)); }
console.log(d + '/' + r.length + ' exactly right; options', JSON.stringify(sec));
const ozet = {}; for (const x of r) { (ozet[x.px] = ozet[x.px] || { dogru: 0, n: 0, olcek: x.olcek, ms: 0 }); ozet[x.px].n++; ozet[x.px].dogru += x.dogru ? 1 : 0; ozet[x.px].ms += x.ms / 6; }
console.log(JSON.stringify(ozet));
await b.close();

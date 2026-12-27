// Memory-leak measurement: consecutive reads on the same page, wasm heap and renderer RSS (Linux: uses ps). node test/bellek.mjs [rounds=6] [sampleRegex] [optionsJSON]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const KOK = path.dirname(fileURLToPath(import.meta.url));
const tur = +(process.argv[2] || 6), re = new RegExp(process.argv[3] || '.'), sec = JSON.parse(process.argv[4] || '{}');
const dizin = JSON.parse(fs.readFileSync(path.join(KOK, 'veri/dizin.json'), 'utf8')).filter((o) => re.test(o.ad));
const b = await chromium.launch(); const s = await b.newPage();
await s.goto(pathToFileURL(path.join(KOK, 'out/ocr-deneme.html')).href);
const rss = () => { try { return execSync("ps -eo rss,args | grep -- '--type=renderer' | grep -v grep | sort -n | tail -1").toString().trim().split(/\s+/)[0] / 1024 | 0; } catch (e) { return -1; } };
const sat = [];
for (let t = 0; t < tur; t++) {
  for (const o of dizin) {
    const b64 = fs.readFileSync(path.join(KOK, 'veri', o.dosya)).toString('base64');
    await s.evaluate(async ({ b64, tur, sec }) => { await window.__ocrTest.ocr.oku(window.__ocrTest.b64Blob(b64, tur), sec); }, { b64, tur: o.dosya.endsWith('jpg') ? 'image/jpeg' : 'image/png', sec });
  }
  const d = await s.evaluate(() => window.__ocrTest.ocr.durum());
  sat.push({ tur: t + 1, okuma: (t + 1) * dizin.length, wasmMB: Math.round(d.yiginBayt / 1048576), yenidenKurma: d.yenidenKurma, islemciRssMB: rss() });
  console.log(JSON.stringify(sat[sat.length - 1]));
}
await b.close();

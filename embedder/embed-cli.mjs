#!/usr/bin/env node
/*
 * YZ Çekirdek — embedder CLI (offline; for the build pipeline). Uses the SAME code (embedder.js) as YZ.gomucu in the browser.
 *
 * Commands and flags keep their original Turkish names: gom = embed, bagimsiz = standalone, cikar = extract, incele = inspect;
 * --ev = host file, --cekirdek = kernel JS, --cikti = output, --mod ince|tam = thin|full, --varlik = asset, --roller = roles.
 *
 *   node embed-cli.mjs gom      --ev tool.html --cekirdek kernel.js --manifest manifest.json --cikti tool_YZ.html
 *                               [--mod ince|tam] [--css style.css] [--roller llm,embed] [--sohbet-dugmesi 0|1] [--motorlar llm,…  (engines whose runtime is embedded even without a role)]
 *                               [--varlik name=path]... [--varlik-dizini dir] [--parca-mb 16] [--tarih ISO|yok]
 *                               [--kanca "js"] [--son-kanca "js"] [--ascii 0|1] [--gz 0|1] [--kati] [--olc] [--eksikleri-atla]
 *                               [--eklenti-kayit registration.js]... [--eklenti oto|name,name]   (host-specific add-on; the registration script calls YZ.gomucu.eklentiKaydet)
 *   node embed-cli.mjs bagimsiz --cekirdek kernel.js --manifest manifest.json --cikti YZ_Cekirdek_v1.0.0.html [--mod tam|ince] [--bas head.html --son tail.html] …
 *   node embed-cli.mjs cikar    --ev tool_YZ.html --cikti tool.html
 *   node embed-cli.mjs incele   --ev tool.html
 *
 * --varlik-dizini: the directory tree maps one-to-one onto asset names (dir/rt/llm/worker.js → "rt/llm/worker.js").
 * --tarih yok: write no timestamp (deterministic output).  --kati: strict.  --olc: add timing / peak RSS to the report.
 * --dil tr|en: language of the warning and error texts (default en, whatever the system locale; the produced file does not depend on it).
 * Output: a JSON report on stdout; warnings on stderr. Exit code: 0 ok, 1 error, 2 usage, 3 (with --kati) clash warning.
 * Huge files are never loaded into memory: input via fs.openAsBlob, output written as a stream, chunk by chunk.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const G = require('./embedder.js');
const IC = G._ic;

function argOku(argv) {
  const o = { _: [], varlik: [], 'eklenti-kayit': [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    let k = a.slice(2), v;
    if (k.includes('=')) { v = k.slice(k.indexOf('=') + 1); k = k.slice(0, k.indexOf('=')); }
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) v = argv[++i];
    else v = '1';
    if (k === 'varlik' || k === 'eklenti-kayit') o[k].push(v); else o[k] = v;
  }
  return o;
}
function kullanim(msg) {
  if (msg) console.error('Error: ' + msg + '\n');
  console.error(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].split('\n').slice(2).map((l) => l.replace(/^ \* ?/, '')).join('\n'));
  process.exit(2);
}
function yuruyus(dizin, on = '') {
  const out = [];
  for (const e of fs.readdirSync(dizin, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.name.startsWith('.')) continue;
    const tam = path.join(dizin, e.name), ad = on ? on + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...yuruyus(tam, ad)); else if (e.isFile()) out.push([ad, tam]);
  }
  return out;
}
async function varliklariOku(o) {
  const m = new Map();
  if (o['varlik-dizini']) for (const [ad, yol] of yuruyus(o['varlik-dizini'])) m.set(ad, await fs.openAsBlob(yol));
  for (const v of o.varlik) {
    const i = v.indexOf('='); if (i < 1) kullanim('--varlik must have the form name=path: ' + v);
    m.set(v.slice(0, i), await fs.openAsBlob(v.slice(i + 1)));
  }
  return m;
}
/** Streams the chunk generator into a file; returns {bayt, sha256}. Writes to a .tmp file first, then renames it. */
async function dosyayaAkit(gen, cikti) {
  const tmp = cikti + '.tmp-' + process.pid, out = fs.createWriteStream(tmp), h = createHash('sha256');
  let bayt = 0;
  const yaz = (buf) => new Promise((res, rej) => { h.update(buf); bayt += buf.length; out.write(buf, (e) => (e ? rej(e) : res())); });
  try {
    for await (const p of gen) {
      if (typeof p === 'string') await yaz(Buffer.from(p, 'utf8'));
      else if (p instanceof Blob) { for await (const c of p.stream()) await yaz(Buffer.from(c.buffer, c.byteOffset, c.byteLength)); }
      else await yaz(Buffer.from(p.buffer, p.byteOffset, p.byteLength));
    }
    await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
    fs.renameSync(tmp, cikti);
  } catch (e) { out.destroy(); try { fs.unlinkSync(tmp); } catch {} throw e; }
  return { bayt, sha256: h.digest('hex') };
}
function ayniDosya(a, b) { try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; } }

const T0 = performance.now();
async function main() {
  const o = argOku(process.argv.slice(2)), is = o._[0];
  if (!is || o.yardim || o.help) kullanim();
  G.dil(o.dil === 'tr' ? 'tr' : 'en');   // fixed default so that the output does not follow the system locale
  const tarih = o.tarih === 'yok' ? '' : (o.tarih || new Date().toISOString().replace(/\.\d+Z$/, 'Z'));
  const uyarilar = [];
  const uyar = (kod, mesaj) => { if (!uyarilar.some((u) => u.kod === kod)) uyarilar.push({ kod, mesaj }); };

  if (is === 'incele') {
    if (!o.ev) kullanim('--ev is required');
    const r = await G.incele(await fs.openAsBlob(o.ev));
    console.log(JSON.stringify(r, null, 1)); return;
  }
  if (is === 'cikar') {
    if (!o.ev || !o.cikti) kullanim('--ev and --cikti are required');
    if (ayniDosya(o.ev, o.cikti)) kullanim('--cikti must not be the same file as --ev');
    const host = await fs.openAsBlob(o.ev), inc = await G.incele(host);
    if (!inc.onceki) { console.log(JSON.stringify({ degisti: false })); return; }
    const ozgun = await IC.ozguneDon(host, inc);   // removes the embedding and reverts add-on patches
    const y = await dosyayaAkit((async function* () { yield ozgun; })(), o.cikti);
    console.log(JSON.stringify({ degisti: true, cikti: o.cikti, ...y, sokulen: inc.onceki }, null, 1)); return;
  }
  if (is !== 'gom' && is !== 'bagimsiz') kullanim('unknown command: ' + is);
  if (!o.cekirdek || !o.manifest || !o.cikti) kullanim('--cekirdek, --manifest and --cikti are required');
  const mod = o.mod || (is === 'gom' ? 'ince' : 'tam');
  if (mod !== 'ince' && mod !== 'tam') kullanim('--mod must be ince or tam');
  const manifestTam = JSON.parse(fs.readFileSync(o.manifest, 'utf8'));
  const roller = o.roller ? o.roller.split(',').map((s) => s.trim()).filter(Boolean) : null;
  const manifest = IC.manifestSuz(manifestTam, roller);
  const hepsi = await varliklariOku(o), varliklar = new Map();
  if (mod === 'tam') {
    const eksik = [];
    for (const ad of IC.gerekliVarliklar(manifest, [...hepsi.keys()], o.motorlar ? o.motorlar.split(',').map((s) => s.trim()).filter(Boolean) : null)) { if (hepsi.has(ad)) varliklar.set(ad, hepsi.get(ad)); else eksik.push(ad); }
    if (eksik.length && !o['eksikleri-atla']) throw new Error('Full embedding needs these assets, which were not given: ' + eksik.join(', ') + ' (--varlik / --varlik-dizini)');
  }
  const k = { kernelJs: fs.readFileSync(o.cekirdek, 'utf8'), css: o.css ? fs.readFileSync(o.css, 'utf8') : '', manifest, varliklar };
  if (o.bas && o.son) { k.bas = fs.readFileSync(o.bas, 'utf8'); k.son = fs.readFileSync(o.son, 'utf8'); }
  const go = { mod, surum: manifest.surum || '0.0.0', tarih, uyar, parcaBoyu: o['parca-mb'] ? Math.round(parseFloat(o['parca-mb']) * 1048576) : undefined,
    kanca: o.kanca, son: o['son-kanca'], sohbetDugmesi: o['sohbet-dugmesi'] === undefined ? true : o['sohbet-dugmesi'] !== '0' };
  if (o.ascii !== undefined) go.ascii = o.ascii !== '0';
  if (o.gz !== undefined) go.gz = o.gz !== '0';
  const rapor = { komut: is, mod, surum: go.surum, cikti: o.cikti, roller: Object.keys(manifest.roller || {}), varliklar: [...varliklar.keys()].map((ad) => ({ ad, boyut: varliklar.get(ad).size })) };
  let y;
  if (is === 'bagimsiz') y = await dosyayaAkit(IC.bagimsizParcalar(k, go), o.cikti);
  else {
    if (!o.ev) kullanim('--ev is required');
    if (ayniDosya(o.ev, o.cikti)) kullanim('--cikti must not be the same file as --ev (the original file is never touched)');
    let host = await fs.openAsBlob(o.ev), inc = await G.incele(host);
    inc.uyarilar.forEach((u) => uyar(u.kod, u.mesaj));
    /* registration scripts are trusted code of the caller: they are run against a stand-in window.YZ.gomucu */
    for (const f of o['eklenti-kayit']) new Function('window', fs.readFileSync(f, 'utf8'))({ YZ: { gomucu: G } });
    const ek = await IC.eklentiUygula(host, inc, o.eklenti === undefined ? null : (o.eklenti === 'oto' ? 'oto' : o.eklenti.split(',').filter(Boolean)), uyar);
    host = ek.host; inc = ek.inc;
    if (ek.ekler.length) go.eklentiler = ek.ekler;
    if (ek.yamalar) go.yamalar = ek.yamalar;
    Object.assign(rapor, { eklentiler: ek.ekler.map((e) => ({ ad: e.ad, surum: e.surum, bayt: Buffer.byteLength(e.js) })), yamalar: ek.yamalar || [] });
    y = await dosyayaAkit(IC.gomParcalari(host, k, go, inc), o.cikti);
    Object.assign(rapor, { ev: o.ev, evBoyut: inc.boyut, kodlama: inc.kodlama, konum: inc.konum, konumTuru: inc.konumTuru, onceki: inc.onceki, yzTanimli: inc.yzTanimli, csp: inc.csp,
      eklenenBayt: y.bayt - (inc.boyut - (inc.kesBit - inc.kesBas)) });
  }
  Object.assign(rapor, y, { uyarilar });
  if (o.olc) Object.assign(rapor, { sureMs: Math.round(performance.now() - T0), azamiRssMB: Math.round(process.resourceUsage().maxRSS / 1024) });
  for (const u of uyarilar) console.error('WARNING [' + u.kod + '] ' + u.mesaj);
  console.log(JSON.stringify(rapor, null, 1));
  if (o.kati && uyarilar.some((u) => ['yz-cakisma', 'csp', 'vis-imi', 'cekirdek-yorum'].includes(u.kod))) process.exit(3);
}
main().catch((e) => { console.error('Error: ' + (e && e.message || e)); process.exit(1); });

#!/usr/bin/env node
/* Kernel builder — plain node (no dependencies), deterministic (same input → byte-identical output; no date/time is written).
 * Run it from the repository root (the repository root is the kernel root, --kok):
 *
 *   node core/build/build.mjs [--mod=tam|ince] [--manifest=models/manifest.dev.json|yok] [--out=dist | file.html]
 *        [--kok=.] [--yukleme=tam|serit|yok] [--motorlar=llm,enc,ocr] [--moduller=skills,ui,embedder]
 *        [--motor=name=dir]… [--betik=name=file.js]… [--ek=assetName=file]… [--gzip=auto|yok] [--hafif] [--dogrula=0] [--uygulama=0]
 *        [--baslik=…] [--ad=fileName.html  ({surum} in it is replaced by the version)] [--hazirla=0] [--eksik=hata|uyar] [--sessiz]
 *
 * tam  ("full") : core + modules + every asset (rt/…, m/…) inside the HTML.
 * ince ("thin") : only core + modules + manifest; assets come from the model store (IndexedDB 'yz_depo') at run time.
 *
 * Generated inputs. ui/ui.js and skills/skills.js are not committed: the command line (re)generates them first with their own
 * dependency-free builders (node ui/build.mjs, node skills/build.mjs) when they are missing or older than their sources.
 * The engines (engines/llm, enc, ocr) need npm packages and are NOT built here: build them once with `npm run build:engines`.
 *
 * Missing parts. From the command line an engine without dist/worker.js, or a module without its script, stops the build with a
 * message that says how to build it. Leave a part out on purpose with --motorlar= / --moduller= (e.g. --motorlar=enc,ocr), or pass
 * --eksik=uyar to get the old behaviour (a warning, and a kernel without that part). derle() called from code keeps that tolerant
 * behaviour unless it is given {eksik:'hata'}.
 * Option names are Turkish, like the rest of the code base; core/README.md explains each one.
 * Programmatic use:  import { derle } from './build.mjs';  const report = derle({mod:'tam', …});
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
export const BLOK = 16 * 1024 * 1024;            // payload chunk = digest block (must equal BLOK in the core)
const GZIP_UZANTI = /\.(js|mjs|wasm|json|txt|css|html|svg|onnx)$/i;   // onnx: q8 embedding models shrink by 20-30% (kept only if a chunk gets below 95%); GGUF does not compress and is not tried
export const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:",
  "worker-src blob: data:",
  "child-src blob: data:",
  "frame-src blob: data:",
  "connect-src blob: data:",
  "img-src blob: data:",
  "media-src blob: data:",
  "font-src blob: data:",
  "style-src 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const varMi = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const dizinMi = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

export function surumOku(kok) {
  const s = fs.readFileSync(path.join(kok, 'core', 'version.js'), 'utf8');
  const m = /YZ_SURUM\s*=\s*'([^']+)'/.exec(s);
  if (!m) throw new Error('YZ_SURUM not found in core/version.js');
  return m[1];
}

/** Makes script text safe to embed in a script tag (the meaning inside strings/regexes/templates does not change). */
export function betikKacir(js) {
  return js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\x21--');
}
const jsonGom = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

/** Concatenates the core source files (core/src/NN_*.js) into one IIFE. */
export function cekirdekBirlestir(kok, surum) {
  const src = path.join(kok, 'core', 'src');
  const dosyalar = fs.readdirSync(src).filter((f) => /^\d\d_.*\.js$/.test(f)).sort();
  let govde = dosyalar.map((f) => fs.readFileSync(path.join(src, f), 'utf8').replace(/\r\n/g, '\n').trimEnd()).join('\n\n');
  govde = govde.split('__YZ_SURUM__').join(surum);
  return `/* YZ Çekirdek v${surum} — core (payload store + model store + engine manager + window.YZ / window.LocalAI) */\n(function () {\n'use strict';\nif (window.YZ && window.YZ._cekirdek) return;\n${govde}\n})();\n`;
}

/** Turns a client written as an ES module (exports only, no imports) into a classic script; the exports are handed over through `kayitIfadesi(exportsObject)`. */
export function esmCevir(kaynak, kayitIfadesi) {
  if (/^\s*import\s[^(]/m.test(kaynak)) throw new Error('a module that contains imports cannot be bundled (make it a single file in its own build step first)');
  const adlar = [];
  let js = kaynak.replace(/^([ \t]*)export\s+default\s+/gm, (_, b) => { adlar.push(['default', '__varsayilan']); return b + 'var __varsayilan = '; });
  js = js.replace(/^([ \t]*)export\s+(async\s+function\*?|function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (_, b, tur, ad) => { adlar.push([ad, ad]); return `${b}${tur} ${ad}`; });
  js = js.replace(/^[ \t]*export\s*\{([^}]*)\}\s*;?/gm, (_, liste) => {
    liste.split(',').map((x) => x.trim()).filter(Boolean).forEach((x) => { const m = /^([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(x); if (m) adlar.push([m[2] || m[1], m[1]]); });
    return '';
  });
  const disa = '{' + adlar.map(([d, i]) => `${JSON.stringify(d)}: ${i}`).join(', ') + '}';
  return `(function () {\n'use strict';\n${js.trimEnd()}\n${kayitIfadesi(disa)};\n})();\n`;
}
const esmMi = (js) => /^[ \t]*export\s+(default|async|function|class|const|let|var|\{)/m.test(js);

function dosyalariGez(dizin, on = '') {
  let c = [];
  for (const f of fs.readdirSync(dizin).sort()) {
    const p = path.join(dizin, f);
    if (fs.statSync(p).isDirectory()) c = c.concat(dosyalariGez(p, on + f + '/')); else c.push(on + f);
  }
  return c;
}

/** Reads an engine directory → {worker present?, assets:{name:file}, client file}. */
export function motorTara(ad, dizin, sec = {}) {
  const dist = dizinMi(path.join(dizin, 'dist')) ? path.join(dizin, 'dist') : dizin;
  const r = { ad, dizin, dist, varliklar: {}, istemci: null, uyarilar: [] };
  for (const aday of [path.join(dizin, 'client.js'), path.join(dist, 'client.js')]) if (!r.istemci && varMi(aday)) r.istemci = aday;
  const aj = path.join(dist, 'assets.json');
  let listeli = false;
  if (varMi(aj)) {
    // the shape of assets.json differs between engines; the rule: every object holding {ad:'rt/…'|'m/…', dosya:'relative path'} is an asset.
    try {
      (function gez(x) {
        if (Array.isArray(x)) return x.forEach(gez);
        if (!x || typeof x !== 'object') return;
        if (typeof x.ad === 'string' && /^(rt|m)\//.test(x.ad) && typeof x.dosya === 'string') {
          const p = path.resolve(dist, x.dosya);
          if (sec.hafif && x.zorunlu === false) return;
          if (r.varliklar[x.ad]) return;           // the first definition wins (e.g. optional files of the same name under 'secenekler' do not override it)
          if (varMi(p)) { r.varliklar[x.ad] = p; listeli = true; } else r.uyarilar.push(`${ad}: no file for ${x.ad} listed in assets.json (${x.dosya})`);
          return;
        }
        Object.values(x).forEach(gez);
      })(JSON.parse(fs.readFileSync(aj, 'utf8')));
    } catch (e) { r.uyarilar.push(`${ad}: assets.json could not be read (${e.message})`); }
  }
  if (!listeli && dizinMi(dist)) {
    for (const f of dosyalariGez(dist)) {
      if (/(^|\/)(client\.js|assets\.json|package(-lock)?\.json)$|\.(map|md|html|mjs|py|log)$|(^|\/)(node_modules|test|src)\//.test(f)) continue;
      r.varliklar[`rt/${ad}/${f}`] = path.join(dist, f);
    }
  }
  r.isciVar = !!r.varliklar[`rt/${ad}/worker.js`];
  return r;
}

function blokOku(fd, konum, n) {
  const buf = Buffer.allocUnsafe(n);
  let okunan = 0;
  while (okunan < n) { const k = fs.readSync(fd, buf, okunan, n - okunan, konum + okunan); if (!k) throw new Error('file is shorter than expected'); okunan += k; }
  return buf;
}
/** Size and "yz16" digest of a file (the SHA-256 of the SHA-256s of its 16 MiB blocks). */
export function dosyaOzeti(dosya) {
  const boyut = fs.statSync(dosya).size, n = Math.max(1, Math.ceil(boyut / BLOK)), fd = fs.openSync(dosya, 'r'), hepsi = [];
  try { for (let i = 0; i < n; i++) hepsi.push(sha256(blokOku(fd, i * BLOK, Math.min(BLOK, boyut - i * BLOK)))); } finally { fs.closeSync(fd); }
  return { boyut, parca: n, bloklar: hepsi, ozet: sha256(Buffer.concat(hepsi)).toString('hex') };
}
function gzipBelirli(buf) {
  const g = zlib.gzipSync(buf, { level: 6 });
  g.writeUInt32LE(0, 4); g[9] = 3;               // mtime = 0, OS = Unix → platform-independent output
  return g;
}

const VARSAYILAN_MODULLER = ['skills', 'ui', 'embedder', 'hosts'];
const enYeni = (p) => { let t = 0; try { const s = fs.statSync(p); if (s.isDirectory()) { for (const f of fs.readdirSync(p)) t = Math.max(t, enYeni(path.join(p, f))); } else t = s.mtimeMs; } catch { } return t; };
/**
 * (Re)generates the module scripts that are build outputs and not committed (ui/ui.js, skills/skills.js): a module that has its own
 * dependency-free builder (<module>/build.mjs + <module>/src/) is rebuilt when <module>/<module>.js is missing or older than
 * build.mjs, src/ or ornekler/. → names of the modules that were rebuilt. Throws when a builder fails.
 */
export function modulleriTazele(kok, moduller, sessiz) {
  const yapilan = [];
  for (const ad of moduller || VARSAYILAN_MODULLER) {
    const d = path.join(kok, ad), betik = path.join(d, 'build.mjs'), cikti = path.join(d, ad + '.js');
    if (!varMi(betik) || !dizinMi(path.join(d, 'src'))) continue;
    const kaynak = Math.max(enYeni(betik), enYeni(path.join(d, 'src')), enYeni(path.join(d, 'ornekler')));
    if (varMi(cikti) && fs.statSync(cikti).mtimeMs >= kaynak) continue;
    if (!sessiz) console.log(`${ad}/${ad}.js is ${varMi(cikti) ? 'older than its sources' : 'missing'}: running node ${ad}/build.mjs`);
    try { execFileSync(process.execPath, [betik], { cwd: d, stdio: ['ignore', sessiz ? 'ignore' : 'inherit', 'inherit'] }); }
    catch (e) { throw new Error(`could not generate ${ad}/${ad}.js (node ${ad}/build.mjs failed: ${e.message.split('\n')[0]})`); }
    yapilan.push(ad);
  }
  return yapilan;
}
/** eksikler: [[name, dir]] of requested engines without a worker; digerleri: the requested engines that are built. */
const motorEksikIletisi = (eksikler, kok, digerleri) => {
  const g = (d) => path.relative(kok, d).split(path.sep).join('/') || '.';
  const tek = eksikler.length === 1;
  return `${tek ? 'engine' : 'engines'} not built: ${eksikler.map(([ad]) => ad).join(', ')} (${eksikler.map(([, d]) => g(d) + '/dist/worker.js').join(', ')} ${tek ? 'is' : 'are'} missing).\n` +
    `  Build the engines first:  npm run build:engines   (or, per engine:  cd ${g(eksikler[0][1])} && npm ci && npm run build)\n` +
    `  To build a kernel without ${tek ? 'this engine' : 'these engines'} on purpose, pass  --motorlar=${digerleri.join(',')}`;
};

export function derle(sec = {}) {
  const kok = path.resolve(sec.kok || path.join(BURASI, '..', '..'));
  const surum = surumOku(kok);
  const mod = sec.mod || 'tam';
  if (mod !== 'tam' && mod !== 'ince') throw new Error('--mod must be tam or ince');
  if (sec.eksik !== undefined && sec.eksik !== 'hata' && sec.eksik !== 'uyar') throw new Error('--eksik must be hata or uyar');
  const kati = sec.eksik === 'hata';             // a missing engine/module is an error instead of a warning
  const uyarilar = [], gunluk = (...a) => { if (!sec.sessiz) console.log(...a); };
  const uyar = (m) => { uyarilar.push(m); if (!sec.sessiz) console.warn('  warning: ' + m); };
  const eksik = (m) => { if (kati) throw new Error(m); uyar(m); };

  /* manifest */
  let manifestYolu = sec.manifest === undefined ? path.join(kok, 'models', 'manifest.dev.json') : sec.manifest;
  let man = { surum, roller: {} }, kaynaklar = {};
  if (manifestYolu && typeof manifestYolu === 'object') { man = JSON.parse(JSON.stringify(manifestYolu)); manifestYolu = sec.manifestDizin ? path.join(sec.manifestDizin, 'x') : path.join(kok, 'models', 'x'); }
  else if (manifestYolu && varMi(manifestYolu)) man = JSON.parse(fs.readFileSync(manifestYolu, 'utf8'));
  else if (manifestYolu) { uyar(`manifest not found (${manifestYolu}); building without roles`); manifestYolu = null; }
  for (const [ad, yol] of Object.entries(man.kaynaklar || {})) kaynaklar[ad] = path.resolve(path.dirname(manifestYolu), yol);
  delete man.kaynaklar; delete man.aciklama;
  man.surum = man.surum || surum; man.roller = man.roller || {};
  for (const r of Object.keys(man.roller)) if (man.roller[r] == null) delete man.roller[r];

  /* engines */
  const motorDizinleri = {};
  const eng = path.join(kok, 'engines');
  if (dizinMi(eng)) for (const d of fs.readdirSync(eng).sort()) if (dizinMi(path.join(eng, d))) motorDizinleri[d] = path.join(eng, d);
  Object.assign(motorDizinleri, sec.motorDizinleri || {});
  const istenenMotor = sec.motorlar || Object.keys(motorDizinleri).sort();
  const betikler = [{ ad: 'core', kod: cekirdekBirlestir(kok, surum) }];
  const varliklar = {};                           // name → file path
  const motorRapor = {};
  for (const ad of istenenMotor) {
    if (!motorDizinleri[ad] || !dizinMi(motorDizinleri[ad])) { eksik(`engine not found: ${ad}` + (kati ? ` (no such directory under engines/; known engines: ${Object.keys(motorDizinleri).sort().join(', ') || 'none'})` : '')); continue; }
    const m = motorTara(ad, motorDizinleri[ad], { hafif: sec.hafif });
    m.uyarilar.forEach(uyar);
    if (!m.isciVar) {
      if (kati) throw new Error(motorEksikIletisi([[ad, motorDizinleri[ad]]], kok, istenenMotor.filter((x) => x !== ad)));
      uyar(`engine skipped: ${ad} (no dist/worker.js; build the engine first)`); motorRapor[ad] = { isci: false }; continue;
    }
    Object.assign(varliklar, m.varliklar);
    motorRapor[ad] = { isci: true, varlik: Object.keys(m.varliklar).length, istemci: !!m.istemci };
    if (m.istemci) {
      const js = fs.readFileSync(m.istemci, 'utf8').replace(/\r\n/g, '\n');
      try { betikler.push({ ad: `engines/${ad}/client.js`, kod: esmMi(js) ? esmCevir(js, (d) => `window.YZ.istemciKaydet(${JSON.stringify(ad)}, ${d})`) : js }); }
      catch (e) { uyar(`engine client skipped: ${ad} (${e.message})`); }
    }
  }
  /* other modules: <module>/dist/*.js (or else <module>/<module>.js). 'hosts' (optional host-specific embedder add-ons) is bundled
   * when such a directory exists and silently skipped otherwise; it is not part of this repository. */
  const modulRapor = {};
  for (const ad of sec.moduller || VARSAYILAN_MODULLER) {
    const d = path.join(kok, ad, 'dist');
    let dosyalar = dizinMi(d) ? fs.readdirSync(d).filter((f) => /\.js$/.test(f) && !/\.(test|spec|min\.map)\.js$/.test(f)).sort().map((f) => path.join(d, f)) : [];
    if (!dosyalar.length && varMi(path.join(kok, ad, ad + '.js'))) dosyalar = [path.join(kok, ad, ad + '.js')];
    if (!dosyalar.length) {
      if (sec.moduller || ad !== 'hosts') eksik(`module not found: ${ad} (no ${ad}/dist/*.js and no ${ad}/${ad}.js)` + (kati ? `; generate it (node ${ad}/build.mjs) or leave it out on purpose with --moduller=${(sec.moduller || VARSAYILAN_MODULLER).filter((x) => x !== ad && x !== 'hosts').join(',')}` : ''));
      modulRapor[ad] = 0; continue;
    }
    modulRapor[ad] = dosyalar.length;
    for (const f of dosyalar) {
      const js = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'), etiket = `${ad}/${path.basename(f)}`;
      try { betikler.push({ ad: etiket, kod: esmMi(js) ? esmCevir(js, (dd) => `window.YZ.ekle(${JSON.stringify(ad)}, ${dd})`) : js }); }
      catch (e) { uyar(`module file skipped: ${etiket} (${e.message})`); }
    }
  }
  for (const b of sec.betikler || []) betikler.push({ ad: b.ad, kod: b.kod !== undefined ? b.kod : fs.readFileSync(b.dosya, 'utf8').replace(/\r\n/g, '\n') });

  /* assets: engine files + manifest sources + --ek */
  for (const [ad, yol] of Object.entries(kaynaklar)) { if (varMi(yol)) varliklar[ad] = yol; else uyar(`manifest source missing: ${ad} → ${yol}`); }
  for (const [ad, yol] of Object.entries(sec.ek || {})) { if (varMi(yol)) varliklar[ad] = path.resolve(yol); else uyar(`extra asset missing: ${ad} → ${yol}`); }
  for (const ad of Object.keys(varliklar)) if (!/^[A-Za-z0-9_.\/-]+$/.test(ad)) throw new Error('invalid asset name: ' + ad);
  const adlar = Object.keys(varliklar).sort((a, b) => (a.startsWith('rt/') ? 0 : 1) - (b.startsWith('rt/') ? 0 : 1) || (a < b ? -1 : a > b ? 1 : 0));
  /* files the roles ask for that are found nowhere */
  const roldeGecen = new Set();
  (function gez(x) { if (typeof x === 'string') { if (/^(m|rt)\//.test(x)) roldeGecen.add(x); } else if (x && typeof x === 'object') Object.values(x).forEach(gez); })(man.roller);
  for (const ad of roldeGecen) if (!varliklar[ad]) uyar(`role file has no source: ${ad} (it will be requested from the model store or the user at run time)`);

  /* digests → manifest.varliklar */
  const ozetler = {};
  man.varliklar = {};
  for (const ad of adlar) { ozetler[ad] = dosyaOzeti(varliklar[ad]); man.varliklar[ad] = { boyut: ozetler[ad].boyut, ozet: ozetler[ad].ozet }; }

  /* output path */
  const dosyaAdi = sec.ad ? String(sec.ad).split('{surum}').join(surum) : `YZ_Cekirdek_v${surum}${mod === 'ince' ? '_ince' : ''}.html`;   // --ad may contain {surum} (the version)
  let out = path.resolve(sec.out || path.join(kok, 'dist'));
  if (!/\.html?$/i.test(out)) { fs.mkdirSync(out, { recursive: true }); out = path.join(out, dosyaAdi); } else fs.mkdirSync(path.dirname(out), { recursive: true });

  const baslik = sec.baslik || `YZ Çekirdek v${surum}`;
  // Standalone app: when the ui module is present an empty slot is placed in the body; the UI opens by itself when it sees [data-yz-uygulama] (turn off with --uygulama=0).
  const uygulamaYuvasi = sec.uygulama !== '0' && sec.uygulama !== false && modulRapor.ui > 0;
  const kabuk = {
    bas: `<!doctype html>\n<html lang="tr">\n<head>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${CSP}">\n<meta name="referrer" content="no-referrer">\n` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="generator" content="YZ Çekirdek ${surum}">\n<title>${baslik.replace(/[<&]/g, '')}</title>\n</head>\n${uygulamaYuvasi ? '<body style="margin:0">' : '<body>'}\n` +
      (uygulamaYuvasi ? '<div data-yz-uygulama style="min-height:100vh"></div>\n' : ''),
    son: '</body>\n</html>\n',
  };

  /* write: to avoid a second pass, the chunks of the embedded assets go to a temporary file first (the index must come BEFORE the chunks) */
  const gz = sec.gzip !== 'yok';
  const gecici = out + '.yuk.tmp';
  const dizin = { mod, yukleme: sec.yukleme || 'tam', dogrula: sec.dogrula !== false && sec.dogrula !== '0', kabuk, varliklar: [] };
  let yukBayt = 0;
  if (mod === 'tam') {
    const yd = fs.openSync(gecici, 'w');
    try {
      for (const ad of adlar) {
        const o = ozetler[ad], fd = fs.openSync(varliklar[ad], 'r'), gzDene = gz && GZIP_UZANTI.test(ad);
        let saklanan = 0, gzVar = false;
        try {
          for (let i = 0; i < o.parca; i++) {
            const ham = blokOku(fd, i * BLOK, Math.min(BLOK, o.boyut - i * BLOK));
            let veri = ham, sikisti = false;
            if (gzDene) { const g = gzipBelirli(ham); if (g.length < ham.length * 0.95) { veri = g; sikisti = true; gzVar = true; } }
            fs.writeSync(yd, `<div hidden data-yz="${ad}" data-i="${i}" data-n="${veri.length}" data-s="${o.bloklar[i].toString('hex')}"${sikisti ? ' data-gz' : ''}><!--`);
            for (let p = 0; p < veri.length; p += 3 << 20) fs.writeSync(yd, veri.toString('base64', p, Math.min(veri.length, p + (3 << 20))));
            fs.writeSync(yd, '--></div><script>YZ._y()</script>\n');
            saklanan += veri.length;
          }
        } finally { fs.closeSync(fd); }
        dizin.varliklar.push({ ad, boyut: o.boyut, ozet: o.ozet, parca: o.parca, yuk: saklanan, gz: gzVar });
        yukBayt += saklanan;
      }
    } finally { fs.closeSync(yd); }
  }
  const h = crypto.createHash('sha256');
  const od = fs.openSync(out, 'w');
  let toplam = 0;
  const yaz = (s) => { const b = typeof s === 'string' ? Buffer.from(s, 'utf8') : s; fs.writeSync(od, b); h.update(b); toplam += b.length; };
  try {
    yaz(kabuk.bas);
    yaz(`<script type="application/json" data-yz-manifest>${jsonGom(man)}</script>\n`);
    yaz(`<script type="application/json" data-yz-yuk>${jsonGom(dizin)}</script>\n`);
    for (const b of betikler) {
      const kod = betikKacir(b.kod).trimEnd();
      if (/<\/script/i.test(kod) || kod.includes('<!--')) throw new Error(`script cannot be embedded (${b.ad}): a tag is still left after escaping`);
      yaz(`<script data-yz-modul="${b.ad}">${kod}\n</script>\n`);
    }
    if (mod === 'tam') {
      const yd = fs.openSync(gecici, 'r'), tampon = Buffer.allocUnsafe(8 << 20);
      try { for (;;) { const k = fs.readSync(yd, tampon, 0, tampon.length, null); if (!k) break; yaz(tampon.subarray(0, k)); } } finally { fs.closeSync(yd); fs.rmSync(gecici, { force: true }); }
    }
    yaz('<script>YZ._son()</script>\n');
    yaz(kabuk.son);
  } finally { fs.closeSync(od); }

  const rapor = { dosya: out, surum, mod, bayt: toplam, sha256: h.digest('hex'), yukBayt, betikler: betikler.map((b) => ({ ad: b.ad, bayt: Buffer.byteLength(b.kod) })),
    varliklar: mod === 'tam' ? dizin.varliklar : adlar.map((ad) => ({ ad, boyut: ozetler[ad].boyut, ozet: ozetler[ad].ozet })), varlikDosyalari: varliklar,
    roller: Object.keys(man.roller), motorlar: motorRapor, moduller: modulRapor, uyarilar };
  fs.mkdirSync(path.join(kok, 'core', 'dist'), { recursive: true });
  if (!sec.cekirdekYazma) fs.writeFileSync(path.join(kok, 'core', 'dist', 'core.js'), betikler[0].kod);
  if (sec.rapor !== false) fs.writeFileSync(out.replace(/\.html?$/i, '') + '.build.json', JSON.stringify({ ...rapor, dosya: path.basename(out), varlikDosyalari: undefined }, null, 1) + '\n');
  gunluk(`${path.relative(process.cwd(), out)}  ${(toplam / 1048576).toFixed(2)} MB  mod=${mod}  scripts=${betikler.length}  assets=${mod === 'tam' ? adlar.length + ' embedded' : adlar.length + ' (from the store)'}  sha256=${rapor.sha256.slice(0, 16)}…`);
  return rapor;
}

/* ---- CLI ---- */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sec = { motorDizinleri: {}, ek: {}, betikler: [] };
  for (const a of process.argv.slice(2)) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(a);
    if (!m) { console.error('unknown argument: ' + a); process.exit(2); }
    const [, k, v] = m;
    const cift = () => { const i = v.indexOf('='); return [v.slice(0, i), v.slice(i + 1)]; };
    if (k === 'motor') { const [ad, d] = cift(); sec.motorDizinleri[ad] = path.resolve(d); }
    else if (k === 'ek') { const [ad, d] = cift(); sec.ek[ad] = path.resolve(d); }
    else if (k === 'betik') { const [ad, d] = cift(); sec.betikler.push({ ad, dosya: path.resolve(d) }); }
    else if (k === 'motorlar' || k === 'moduller') sec[k] = v ? v.split(',').filter(Boolean) : [];
    else if (k === 'hafif' || k === 'sessiz') sec[k] = true;
    else if (k === 'manifest') sec.manifest = v === 'yok' ? null : path.resolve(v);
    else if (k === 'dogrula') sec.dogrula = v !== '0';
    else sec[k] = v;
  }
  try {
    const kok = path.resolve(sec.kok || path.join(BURASI, '..', '..'));
    if (sec.eksik === undefined) sec.eksik = 'hata';
    // 1. generated module scripts (ui/ui.js, skills/skills.js): rebuilt when missing or stale
    modulleriTazele(kok, sec.moduller, sec.sessiz);
    // 2. engines: checked before anything is written, so that a fresh clone gets the instruction instead of a half-built kernel
    if (sec.eksik === 'hata') {
      const dizinler = {};
      if (dizinMi(path.join(kok, 'engines'))) for (const d of fs.readdirSync(path.join(kok, 'engines')).sort()) if (dizinMi(path.join(kok, 'engines', d))) dizinler[d] = path.join(kok, 'engines', d);
      Object.assign(dizinler, sec.motorDizinleri);
      const istenen = sec.motorlar || Object.keys(dizinler).sort();
      const yok = istenen.filter((ad) => dizinler[ad] && dizinMi(dizinler[ad]) && !varMi(path.join(dizinler[ad], 'dist', 'worker.js')) && !varMi(path.join(dizinler[ad], 'worker.js')));
      if (yok.length) throw new Error(motorEksikIletisi(yok.map((ad) => [ad, dizinler[ad]]), kok, istenen.filter((x) => !yok.includes(x))));
    }
    // 3. Without --manifest the dev manifest is used: the dev assets are refreshed first (the engine dists may have changed).
    if (sec.manifest === undefined && sec.hazirla !== '0') {
      const hz = path.join(BURASI, '..', '..', 'models', 'hazirla.mjs');
      if (varMi(hz)) execFileSync(process.execPath, [hz], { stdio: sec.sessiz ? 'ignore' : ['ignore', 'ignore', 'inherit'] });
    }
    // Without --mod BOTH files are produced: tam (everything embedded) + ince (assets from the store). If --out is an .html file, only tam.
    const modlar = sec.mod ? [sec.mod] : (sec.out && /\.html?$/i.test(sec.out) ? ['tam'] : ['tam', 'ince']);
    for (const mod of modlar) { const r = derle({ ...sec, mod }); if (r.uyarilar.length && !sec.sessiz) console.log(`${r.uyarilar.length} warning(s)`); }
  }
  catch (e) { console.error('build failed: ' + e.message); process.exit(1); }
}

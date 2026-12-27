#!/usr/bin/env node
/* Core functional tests: file://, network off, the echo ("eko") test engine + synthetic assets.   node core/test/calistir.mjs
 * Assertions that match Turkish text check the kernel's (Turkish) user-facing error messages. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { derle, cekirdekBirlestir, surumOku } from '../build/build.mjs';
import { tarayiciAc, sayfaAc, denetci } from './yardimci.mjs';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const IS = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-core-test-'));
const d = denetci();
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const EKO = path.join(BURASI, 'motorlar', 'eko');
const KOK = path.join(BURASI, '..', '..');

/* test assets */
fs.mkdirSync(path.join(IS, 'kaynak'));
const dosya = (ad, buf) => { const p = path.join(IS, 'kaynak', ad); fs.writeFileSync(p, buf); return p; };
const rastgele = (n, tohum) => { const b = Buffer.allocUnsafe(n); let x = tohum >>> 0; for (let i = 0; i < n; i += 4) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; b.writeUInt32LE(x, Math.min(i, n - 4)); } return b; };
const V = {
  'm/deneme/kucuk.txt': dosya('kucuk.txt', Buffer.from('Merhaba dünya — ğüşiöç İIıJ\n'.repeat(2000))),
  'm/deneme/bos.bin': dosya('bos.bin', Buffer.alloc(0)),
  'm/deneme/orta.bin': dosya('orta.bin', rastgele(3 * 1024 * 1024 + 7, 1)),
  'm/deneme/buyuk.bin': dosya('buyuk.bin', rastgele(40 * 1024 * 1024 + 123, 2)),       // 3 chunks
  'm/deneme/sikisir.json': dosya('sikisir.json', Buffer.from(JSON.stringify(Array.from({ length: 40000 }, (_, i) => ({ i, ad: 'kayıt ' + i }))))),
};
const beklenenSha = Object.fromEntries(Object.entries(V).map(([ad, p]) => [ad, sha(fs.readFileSync(p))]));
const manifest = { surum: '1.0.0', roller: { eko: { id: 'eko-deneme', dosyalar: ['m/deneme/kucuk.txt', 'm/deneme/orta.bin', 'm/deneme/buyuk.bin'] }, llm: { id: 'yok-model', dosya: 'm/yok/model.gguf', mmproj: null, n_ctx: 512 } },
  kaynaklar: V };
const ortak = { manifest, manifestDizin: IS, motorlar: ['eko'], motorDizinleri: { eko: EKO }, moduller: [], sessiz: true, cekirdekYazma: true, rapor: false };
fs.mkdirSync(path.join(IS, 'a')); fs.mkdirSync(path.join(IS, 'baska', 'klasor'), { recursive: true });
const tamRapor = derle({ ...ortak, mod: 'tam', out: path.join(IS, 'a') });
const tam2 = derle({ ...ortak, mod: 'tam', out: path.join(IS, 'tam2.html') });
const inceRapor = derle({ ...ortak, mod: 'ince', out: path.join(IS, 'baska', 'klasor') });
console.log('build');
d.esit('same input → same sha256 (deterministic)', tamRapor.sha256, tam2.sha256);
d.dogru('full file is named YZ_Cekirdek_v<version>.html', /YZ_Cekirdek_v\d+\.\d+\.\d+\.html$/.test(tamRapor.dosya), tamRapor.dosya);
d.dogru('a thin build embeds no assets (< 200 KB)', inceRapor.bayt < 200000, inceRapor.bayt);
d.dogru('missing modules/engines do not stop the build', derle({ ...ortak, moduller: ['skills', 'ui', 'embedder', 'hayali'], motorlar: ['eko', 'hayaliMotor'], mod: 'ince', out: path.join(IS, 'tolerans.html') }).uyarilar.some((u) => /hayali/.test(u)));
const html = fs.readFileSync(tamRapor.dosya, 'latin1');
d.dogru('CSP meta present, connect-src allows no network', /Content-Security-Policy/.test(html) && !/connect-src[^;]*(https?:|\*)/.test(html));

const T = await tarayiciAc(path.join(IS, 'profil'));
let page;
try {
  /* ---------- 1. full page: payload, status, events ---------- */
  console.log('full page');
  page = await sayfaAc(T.ctx, tamRapor.dosya, { hazirBekle: false, onceBetik: () => {
    window.__ilerleme = []; window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
    const t = setInterval(() => { if (window.YZ && window.YZ.olay) { clearInterval(t); window.YZ.olay('ilerleme', (p) => { if (p.kaynak === 'yuk') window.__ilerleme.push([p.asama, p.ad, Math.round(p.oran * 1000), document.readyState]); }); } }, 0);
  } });
  const hazirDeger = await page.evaluate(async () => { const y = await YZ.hazir; return y === window.YZ; });
  d.dogru('YZ.hazir resolves (to YZ)', hazirDeger);
  const durum = await page.evaluate(() => YZ.durum());
  d.esit('durum.surum', durum.surum, '1.0.0');
  d.esit('durum.mod', durum.mod, 'tam');
  d.dogru('durum.yuk finished without errors', durum.yuk.bitti && durum.yuk.hatalar.length === 0, durum.yuk);
  d.dogru('role eko: var=true, yuklu=false', durum.roller.eko.var === true && durum.roller.eko.yuklu === false, durum.roller.eko);
  d.dogru('role llm (neither file nor engine): var=false, missing file listed', durum.roller.llm.var === false && durum.roller.llm.eksik[0] === 'm/yok/model.gguf', durum.roller.llm);
  d.dogru('role ocr not in the manifest: var=false', durum.roller.ocr.var === false && durum.roller.embed.var === false);
  d.dogru('device info (file://, single thread)', durum.cihaz.dosyaProtokolu === true && durum.cihaz.isParcacigi === 1 && durum.cihaz.yerliBase64 === true, durum.cihaz);
  const sayfaSha = await page.evaluate(async (adlar) => {
    const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
    const c = {};
    for (const ad of adlar) { const b = await YZ.varlik.al(ad); c[ad] = { sha: hex(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())), tur: b.type, nerede: YZ.varlik.nerede(ad) }; }
    return c;
  }, Object.keys(V));
  for (const ad of Object.keys(V)) d.dogru('embedded asset is byte-identical: ' + ad, sayfaSha[ad].sha === beklenenSha[ad] && sayfaSha[ad].nerede === 'gomulu', sayfaSha[ad]);
  const dizin = await page.evaluate(() => YZ.yuk.dizin().varliklar);
  d.dogru('compressible asset embedded gzipped, random one raw', dizin.find((x) => x.ad === 'm/deneme/sikisir.json').gz === true && dizin.find((x) => x.ad === 'm/deneme/orta.bin').gz === false);
  d.dogru('40 MB asset is 3 chunks', dizin.find((x) => x.ad === 'm/deneme/buyuk.bin').parca === 3);
  const il = await page.evaluate(() => window.__ilerleme);
  d.dogru('progress events arrived while parsing (readyState=loading)', il.filter((x) => x[0] === 'coz' && x[3] === 'loading').length >= 5, il.length);
  d.dogru('progress ratio is non-decreasing and ends at 1.0', il.every((x, i) => i === 0 || x[2] >= il[i - 1][2]) && il[il.length - 1][2] === 1000 && il[il.length - 1][0] === 'hazir', il.slice(-3));
  d.esit('payload nodes removed from the DOM', await page.evaluate(() => document.querySelectorAll('[data-yz]').length + document.querySelectorAll('script:not([data-yz-modul]):not([type])').length), 0);
  d.dogru('exactly two globals: window.YZ and window.LocalAI', await page.evaluate(() => { const f = document.createElement('iframe'); f.srcdoc = ''; document.body.appendChild(f); const temiz = new Set(Object.getOwnPropertyNames(f.contentWindow)); f.remove(); return Object.getOwnPropertyNames(window).filter((k) => !temiz.has(k) && !/^__/.test(k)); }).then((l) => l.length === 2 && l.includes('YZ') && l.includes('LocalAI') ? true : (console.log(l), false)));
  d.dogru('without a UI module the page is not blank (status text)', await page.evaluate(() => { const h = document.querySelector('[data-yz-yukleme]'); return !!h && /hazır/.test(h.shadowRoot.textContent); }));
  d.dogru('no global CSS class/id (shadow DOM only)', await page.evaluate(() => document.querySelectorAll('[class],[id],style,link').length === 0));

  /* ---------- 2. registration hooks ---------- */
  console.log('registration hooks');
  const kanca = await page.evaluate(async () => {
    const s = {};
    try { await YZ.gom(['a']); s.bos = 'no error'; } catch (e) { s.bos = e.kod + ' | ' + e.message; }
    YZ.ekle('deneme', { gom: async (m) => m.map(() => new Float32Array(2)), arayuz: { sohbetAc: () => 'acildi' }, durum: () => 'ezilmemeli' });
    s.gom = (await YZ.gom(['a', 'b'])).length;
    s.arayuz = YZ.arayuz.sohbetAc() + '/' + typeof YZ.arayuz.kapat;
    s.durumKorundu = typeof YZ.durum() === 'object' && YZ.durum().yetenekler.gom === true && YZ.durum().yetenekler.sohbet === false;
    const once = YZ; window.YZ = { benzerlik: () => 0.5 };
    s.atama = window.YZ === once && YZ.benzerlik() === 0.5 && typeof YZ.motor.cagir === 'function';
    YZ.ekle('fabrika', (yz) => ({ kumele: () => yz.surum }));
    s.fabrika = YZ.kumele();
    s.moduller = Object.keys(YZ.moduller);
    let n = 0; const kapat = YZ.olay('durum', () => n++); YZ.ekle('x', { yonlendir: () => 1 }); await new Promise((r) => setTimeout(r, 20)); kapat(); const n1 = n; YZ.ekle('y', { esle: () => 1 }); await new Promise((r) => setTimeout(r, 20));
    s.olay = n1 >= 1 && n === n1;
    s.istemci = !!YZ.istemciler.eko && typeof YZ.istemciler.eko.ornek.eko === 'function' && YZ.durum().roller.eko.motor === 'eko';
    return s;
  });
  d.dogru('an unregistered capability fails with a readable error (YETENEK_YOK)', /^YETENEK_YOK \| Bu yetenek bu dosyada yok: YZ\.gom/.test(kanca.bos), kanca.bos);
  d.esit('a function registered through YZ.ekle works', kanca.gom, 2);
  d.esit('nested object (arayuz) is merged', kanca.arayuz, 'acildi/function');
  d.dogru('core members (durum) cannot be overwritten; capabilities are reported', kanca.durumKorundu);
  d.dogru('assigning window.YZ = {…} merges instead of overwriting the kernel', kanca.atama);
  d.esit('registration with a factory function', kanca.fabrika, '1.0.0');
  d.dogru('YZ.olay subscribe and unsubscribe', kanca.olay);
  d.dogru('ESM client.js → istemciKaydet → engine definition + instance', kanca.istemci, kanca.moduller);

  /* ---------- 2b. English names: window.LocalAI is a live view of window.YZ ---------- */
  console.log('English names (LocalAI)');
  const en = await page.evaluate(async () => {
    const s = {};
    s.ayniIslev = LocalAI.status === YZ.durum && LocalAI.on === YZ.olay && LocalAI.store.put === YZ.depo.koy && LocalAI.engine.call === YZ.motor.cagir && LocalAI.assets.copyToStore === YZ.varlik.depoyaAktar;
    s.deger = LocalAI.version === YZ.surum && LocalAI.status().surum === YZ.surum && LocalAI.settings === YZ.ayar && LocalAI.payload.BLOCK === YZ.yuk.BLOK;
    s.hazir = (await LocalAI.ready) === LocalAI && LocalAI.ready === LocalAI.ready;
    s.gorunumOnbellek = LocalAI.store === LocalAI.store && LocalAI.store !== YZ.depo;
    s.ikiAd = LocalAI.read === YZ.oku && LocalAI.ocr === YZ.oku;
    s.gecis = LocalAI.siniflandir === YZ.siniflandir && LocalAI.depo.koy === YZ.depo.koy && LocalAI._cekirdek === YZ._cekirdek;     // unmapped / Turkish names pass through
    // late registration: nothing has to be re-installed
    const tani = () => 'kim', ogren = () => 1;
    YZ.ekle('gec', { imza: { tani }, yeniAlan: { x: 1 } });
    s.gecKayit = LocalAI.signature.recognize === tani && LocalAI.signature.tani === tani && LocalAI.yeniAlan.x === 1;
    YZ.imza.ogren = ogren; s.gecUye = LocalAI.signature.learn === ogren;
    YZ.ekle('gec2', { siniflandir: () => 'yeni' }); s.degisen = LocalAI.classify === YZ.siniflandir && LocalAI.classify() === 'yeni';
    // writes go through
    const f = () => 'en'; LocalAI.route = f; LocalAI.ui.openChat = f; LocalAI.yeni2 = 5;
    s.yazma = YZ.yonlendir === f && YZ.arayuz.sohbetAc === f && YZ.yeni2 === 5 && !Object.prototype.hasOwnProperty.call(YZ, 'route');
    delete LocalAI.yeni2; s.silme = !('yeni2' in YZ);
    // enumeration and `in`
    const k = Object.keys(LocalAI), ks = Object.keys(LocalAI.store);
    s.anahtarlar = k.includes('classify') && k.includes('ready') && k.includes('read') && k.includes('ocr') && !k.includes('siniflandir') && !k.includes('hazir') && k.includes('_cekirdek') && new Set(k).size === k.length &&
      ks.includes('put') && !ks.includes('koy');
    s.icinde = 'classify' in LocalAI && 'siniflandir' in LocalAI && !('nope' in LocalAI) && 'put' in LocalAI.store;
    s.tanimlayici = Object.getOwnPropertyDescriptor(LocalAI, 'classify').value === YZ.siniflandir && Object.getOwnPropertyDescriptor(LocalAI, 'nope') === undefined;
    // a call through the view works end to end (the engine itself is called after section 3: it must stay off until then)
    const kayit = await LocalAI.store.put('m/en/a.bin', new Uint8Array([7, 7, 7])); s.depo = kayit.boyut === 3 && (await YZ.depo.al('m/en/a.bin')).size === 3 && (await LocalAI.store.delete('m/en/a.bin')) === 1;
    try { await LocalAI.chat([]); s.bos = 'no error'; } catch (e) { s.bos = e.kod; }
    s.durumAyni = JSON.stringify(Object.keys(LocalAI.status())) === JSON.stringify(Object.keys(YZ.durum()));
    // the table itself: no English name may shadow a different Turkish member of the same namespace
    s.cakisma = [];
    (function gez(t, yol) {
      const tr = new Set(Object.keys(t).filter((x) => x !== '>').map((x) => t[x]));
      for (const e of Object.keys(t)) if (e !== '>' && t[e] !== e && tr.has(e)) s.cakisma.push(yol + e);
      for (const a of Object.keys(t['>'] || {})) { if (!tr.has(a)) s.cakisma.push(yol + a + ' (sub-table without a parent entry)'); gez(t['>'][a], yol + a + '.'); }
    })(YZ._adlar, '');
    s.cekirdekEksik = [];
    for (const [e, t] of Object.entries(YZ._adlar)) if (e !== '>' && !['beceri', 'imza', 'gomucu'].includes(t) && !(t in YZ)) s.cekirdekEksik.push(t);
    for (const a of ['varlik', 'depo', 'motor', 'yuk', 'yukleme']) for (const t of Object.values(YZ._adlar['>'][a])) if (!(t in YZ[a])) s.cekirdekEksik.push(a + '.' + t);
    s.tablo = YZ._adlar;
    return s;
  });
  d.dogru('LocalAI.x is the very same function object as YZ.<turkish name>', en.ayniIslev);
  d.dogru('values and plain members are shared (version, settings, payload.BLOCK)', en.deger);
  d.dogru('LocalAI.ready resolves to LocalAI and is one stable promise', en.hazir);
  d.dogru('namespace views are cached (LocalAI.store === LocalAI.store)', en.gorunumOnbellek);
  d.dogru('two English names may share one target (read / ocr)', en.ikiAd);
  d.dogru('names that are not in the table pass through (Turkish names work on LocalAI too)', en.gecis);
  d.dogru('a namespace or member registered later is visible at once (no re-install step)', en.gecKayit && en.gecUye);
  d.dogru('a function replaced on YZ is the one LocalAI returns', en.degisen);
  d.dogru('writes and deletes through LocalAI land on the Turkish name', en.yazma && en.silme);
  d.dogru('Object.keys(LocalAI) lists the English names, without duplicates', en.anahtarlar);
  d.dogru('`in` and getOwnPropertyDescriptor understand both spellings', en.icinde && en.tanimlayici);
  d.dogru('store round trip through the view', en.depo);
  d.esit('placeholder reached through the English name fails the same way', en.bos, 'YETENEK_YOK');
  d.dogru('result field names are NOT translated (status() has the same keys)', en.durumAyni);
  d.esit('name table: no English name shadows another member, every sub-table has a parent', en.cakisma, []);
  d.esit('name table: every core-level Turkish name exists at run time', en.cekirdekEksik, []);
  {
    const belge = path.join(KOK, 'docs', 'API-names.md');
    const metin = fs.existsSync(belge) ? fs.readFileSync(belge, 'utf8') : null, eksik = [];
    (function gez(t, enOn, trOn) {
      for (const e of Object.keys(t)) { if (e === '>') continue; const satir = '| `' + enOn + e + '` | `' + trOn + t[e] + '` |'; if (metin && !metin.includes(satir)) eksik.push(satir); }
      for (const a of Object.keys(t['>'] || {})) { const e = Object.keys(t).find((x) => t[x] === a); gez(t['>'][a], enOn + e + '.', trOn + a + '.'); }
    })(en.tablo, 'LocalAI.', 'YZ.');
    d.dogru('docs/API-names.md lists every pair of the name table', metin !== null && eksik.length === 0, metin === null ? 'docs/API-names.md not found' : eksik.slice(0, 10));
  }
  {
    const onceden = await sayfaAc(T.ctx, tamRapor.dosya, { onceBetik: () => { window.LocalAI = { mine: 1 }; } });
    d.dogru('a LocalAI global that already exists is left alone; YZ still works', await onceden.evaluate(() => LocalAI.mine === 1 && Object.keys(LocalAI).length === 1 && YZ.durum().hazir === true));
    await onceden.close();
  }

  /* ---------- 3. engine manager ---------- */
  console.log('engine manager');
  const m = await page.evaluate(async (beklenenSha) => {
    const s = {}, bekle = (ms) => new Promise((r) => setTimeout(r, ms));
    const olaylar = []; YZ.olay('motor', (o) => olaylar.push(o.olay));
    s.once = YZ.motor.durum('eko').durum;
    const il = [];
    const kapat = YZ.olay('ilerleme', (p) => { if (p.kaynak === 'motor') il.push(p.op + ':' + (p.veri.asama || '')); });
    s.eko = await YZ.motor.cagir('eko', 'eko', { a: 1, t: 'İşçi' });
    s.sonra = YZ.motor.durum('eko');
    s.baslatIlerleme = il.filter((x) => x.startsWith('baslat:')).length;
    s.bilgi = await YZ.motor.cagir('eko', 'bilgi');
    s.varlik = await YZ.motor.cagir('eko', 'varlik', { ad: 'm/deneme/buyuk.bin' });
    s.varlikDogru = s.varlik.sha256 === beklenenSha['m/deneme/buyuk.bin'];
    // chunk stream + progress
    const parcalar = [], ilr = [];
    s.say = await YZ.motor.cagir('eko', 'say', { n: 20, ms: 1 }, { parca: (t) => parcalar.push(t), ilerleme: (p) => ilr.push(p.biten) });
    s.parcaSayisi = parcalar.length; s.parcaBirlesik = parcalar.join('') === s.say.metin; s.ilerlemeSayisi = ilr.length;
    // transfer
    const u = new Uint8Array(1024); s.transfer = (await YZ.motor.cagir('eko', 'eko', { u }, { transfer: [u.buffer] })).u.length === 1024 && u.length === 0;
    // error propagation
    try { await YZ.motor.cagir('eko', 'hata', { mesaj: 'Invalid input: empty text.' }); s.hata = 'none'; } catch (e) { s.hata = [e.message, e.kod, e.motor, e.op, e.ayrinti && e.ayrinti.a].join('|'); }
    try { await YZ.motor.cagir('eko', 'olmayanOp'); } catch (e) { s.bilinmeyenOp = e.kod; }
    s.hataSonrasi = (await YZ.motor.cagir('eko', 'eko', 5)) === 5;
    // cancel: ends with a partial result
    let ac = new AbortController(); const p1 = YZ.motor.cagir('eko', 'say', { n: 2000, ms: 2 }, { sinyal: ac.signal }); await bekle(80); let t0 = performance.now(); ac.abort();
    const r1 = await p1; s.iptalKismi = r1.iptal === true && r1.adet > 0 && r1.adet < 2000; s.iptalMs = Math.round(performance.now() - t0);
    // cancel: the worker answers 'hata' with code IPTAL → AbortError
    ac = new AbortController(); const p2 = YZ.motor.cagir('eko', 'uzun', { n: 5000 }, { sinyal: ac.signal }); await bekle(50); ac.abort();
    try { await p2; s.iptalHata = 'none'; } catch (e) { s.iptalHata = e.name + '|' + e.kod; }
    // cancel: a queued job is cancelled before it ever reaches the worker
    ac = new AbortController(); const uz = YZ.motor.cagir('eko', 'say', { n: 30, ms: 3 }); const p3 = YZ.motor.cagir('eko', 'eko', 1, { sinyal: ac.signal }); ac.abort();
    try { await p3; s.kuyrukIptal = 'none'; } catch (e) { s.kuyrukIptal = e.name; }
    s.kuyrukDigerBitti = (await uz).adet === 30;
    // signal that is already aborted
    ac = new AbortController(); ac.abort(); try { await YZ.motor.cagir('eko', 'eko', 1, { sinyal: ac.signal }); } catch (e) { s.onIptal = e.name; }
    // queue: concurrent calls run in order and get the right reply
    s.sira = (await Promise.all([1, 2, 3, 4, 5].map((x) => YZ.motor.cagir('eko', 'eko', x)))).join('');
    // a (stuck) worker that ignores the cancel: forced down, then restarted
    ac = new AbortController(); const p4 = YZ.motor.cagir('eko', 'tak', {}, { sinyal: ac.signal }); await bekle(100); t0 = performance.now(); ac.abort();
    try { await p4; s.tak = 'none'; } catch (e) { s.tak = e.name; } s.takMs = Math.round(performance.now() - t0);
    s.takSonrasiDurum = YZ.motor.durum('eko').durum;
    s.takSonrasiCalisir = (await YZ.motor.cagir('eko', 'eko', 'again')) === 'again';
    // crash: the pending job fails, the next call restarts the worker
    const b0 = (await YZ.motor.cagir('eko', 'bilgi')).baslatSayisi;
    try { await YZ.motor.cagir('eko', 'cok'); s.cok = 'none'; } catch (e) { s.cok = e.kod + '|' + e.message; }
    s.cokSonrasiDurum = YZ.motor.durum('eko');
    s.cokSonrasiCalisir = (await YZ.motor.cagir('eko', 'eko', 'revived')) === 'revived';
    s.yenidenBaslatildi = (await YZ.motor.cagir('eko', 'bilgi')).baslatSayisi === 1 && b0 === 1 && YZ.motor.durum('eko').baslatma >= 3;
    // timeout
    try { await YZ.motor.cagir('eko', 'uzun', { n: 100000 }, { zamanAsimi: 150 }); } catch (e) { s.zamanAsimi = e.kod; }
    // idle shutdown
    YZ.motor.tanimla('eko', { bosSure: 200 });
    await YZ.motor.cagir('eko', 'eko', 1); s.bosOnce = YZ.motor.durum('eko').yuklu; await bekle(120);
    await YZ.motor.cagir('eko', 'eko', 1); await bekle(120); s.bosSayacSifirlandi = YZ.motor.durum('eko').yuklu; await bekle(250);
    s.bosSonra = YZ.motor.durum('eko').yuklu; s.rolYuklu = YZ.durum().roller.eko.yuklu;
    s.bosSonrasiCalisir = (await YZ.motor.cagir('eko', 'eko', 'awake')) === 'awake';
    YZ.motor.tanimla('eko', { bosSure: 0 });
    // manual unload + the yukle/bosalt conveniences
    YZ.motor.bosalt('eko'); s.bosalt = YZ.motor.durum('eko').yuklu === false;
    await YZ.yukle('eko'); s.yukle = YZ.durum().roller.eko.yuklu === true;
    // engine that is not there
    try { await YZ.motor.cagir('llm', 'sohbet', {}); s.yok = 'none'; } catch (e) { s.yok = e.kod + '|' + e.message; }
    try { await YZ.sohbet([]); } catch (e) { s.sohbetYok = e.kod; }
    // network + wasm + CSP (inside the worker)
    s.ag = await YZ.motor.cagir('eko', 'ag', {});
    s.wasm = await YZ.motor.cagir('eko', 'wasm', { a: 20, b: 22 });
    kapat(); s.olaylar = olaylar;
    return s;
  }, beklenenSha);
  d.esit('engine stays off until the first call (lazy)', m.once, 'kapali');
  d.esit('echo reply', m.eko, { a: 1, t: 'İşçi' });
  d.dogru('ready/loaded after the call', m.sonra.durum === 'hazir' && m.sonra.yuklu === true && m.sonra.baslatma === 1, m.sonra);
  d.dogru('baslat: assets passed as Blobs, settings passed', m.bilgi.varliklar.length === 3 && m.bilgi.ayar.id === 'eko-deneme', m.bilgi);
  d.dogru('baslat progress surfaced as a YZ event', m.baslatIlerleme >= 3, m.baslatIlerleme);
  d.dogru('worker read the 40 MB Blob, SHA-256 matches', m.varlikDogru, m.varlik);
  d.dogru('stream: 20 chunks arrived in order, progress arrived', m.parcaSayisi === 20 && m.parcaBirlesik && m.ilerlemeSayisi >= 3, [m.parcaSayisi, m.ilerlemeSayisi]);
  d.dogru('transfer list was used', m.transfer);
  d.esit('worker error propagates with message/code/engine/op/detail', m.hata, 'Invalid input: empty text.|EKO_HATA|eko|hata|1');
  d.dogru('unknown op fails and the engine keeps working afterwards', m.bilinmeyenOp === 'EKO_OP' && m.hataSonrasi);
  d.dogru('cancel → partial result (running job)', m.iptalKismi, m.iptalMs + ' ms');
  d.esit('cancel → AbortError (worker answered IPTAL)', m.iptalHata, 'AbortError|IPTAL');
  d.dogru('queued job cancelled before sending; the job ahead is unaffected', m.kuyrukIptal === 'AbortError' && m.kuyrukDigerBitti);
  d.esit('already-aborted signal', m.onIptal, 'AbortError');
  d.esit('concurrent calls are matched to the right replies', m.sira, '12345');
  d.dogru('a worker that ignores the cancel is forced down (iptalBekle) and restarted', m.tak === 'AbortError' && m.takMs >= 1400 && m.takMs < 4000 && m.takSonrasiDurum === 'kapali' && m.takSonrasiCalisir, [m.tak, m.takMs, m.takSonrasiDurum]);
  d.dogru('crash: pending job fails with MOTOR_COKTU', /^MOTOR_COKTU\|“eko” motoru beklenmedik biçimde durdu/.test(m.cok), m.cok);
  d.dogru('off after the crash, crash counter is 1', m.cokSonrasiDurum.durum === 'kapali' && m.cokSonrasiDurum.cokme === 1, m.cokSonrasiDurum);
  d.dogru('the next call after a crash restarts the worker', m.cokSonrasiCalisir && m.yenidenBaslatildi);
  d.esit('timeout', m.zamanAsimi, 'ZAMAN_ASIMI');
  d.dogru('idle worker shuts down; use resets the timer; it restarts later', m.bosOnce === true && m.bosSayacSifirlandi === true && m.bosSonra === false && m.rolYuklu === false && m.bosSonrasiCalisir, [m.bosOnce, m.bosSayacSifirlandi, m.bosSonra]);
  d.dogru('bosalt / yukle', m.bosalt && m.yukle);
  d.dogru('missing engine: MOTOR_YOK', /^MOTOR_YOK\|“llm” motoru bu dosyada yok/.test(m.yok) && m.sohbetYok === 'YETENEK_YOK', m.yok);
  d.esit('CSP: network from inside the worker (fetch/importScripts/WebSocket) is blocked', m.ag, { fetch: 'blocked', importScripts: 'blocked', ws: 'blocked' });
  d.esit('CSP: inside the worker wasm (instantiate + streaming blob:), eval, importScripts(blob:) and a nested worker all work', m.wasm, { instantiate: 42, streaming: 42, eval: 2, importBlob: 7, icWorker: 42 });

  d.esit('engine call through the English view (LocalAI.engine.call)', await page.evaluate(() => LocalAI.engine.call('eko', 'eko', { a: 2 })), { a: 2 });

  /* ---------- 4. CSP (main page) ---------- */
  console.log('CSP / network');
  const csp = await page.evaluate(async () => {
    const s = {};
    try { await fetch('http://example.com/'); s.fetch = 'OPEN'; } catch (e) { s.fetch = 'blocked'; }
    try { await fetch('https://example.com/'); s.fetchS = 'OPEN'; } catch (e) { s.fetchS = 'blocked'; }
    s.xhr = await new Promise((r) => { const x = new XMLHttpRequest(); x.onerror = () => r('blocked'); x.onload = () => r('OPEN'); try { x.open('GET', 'http://example.com/'); x.send(); } catch (e) { r('blocked'); } });
    s.img = await new Promise((r) => { const i = new Image(); i.onerror = () => r('blocked'); i.onload = () => r('OPEN'); i.src = 'http://example.com/a.png'; });
    s.betik = await new Promise((r) => { const b = document.createElement('script'); b.onerror = () => r('blocked'); b.onload = () => r('OPEN'); b.src = 'http://example.com/a.js'; document.head.appendChild(b); });
    s.kardes = await new Promise((r) => { const b = document.createElement('script'); b.onerror = () => r('blocked'); b.onload = () => r('OPEN'); b.src = 'kardes.js'; document.head.appendChild(b); });
    try { s.beacon = navigator.sendBeacon('http://example.com/b', 'x'); } catch (e) { s.beacon = 'blocked'; }
    s.dataWorker = await new Promise((r) => { try { const w = new Worker('data:text/javascript,postMessage(7)'); w.onmessage = (o) => r(o.data); w.onerror = () => r('error'); } catch (e) { r('blocked'); } });
    s.blobImg = await new Promise((r) => { const c = document.createElement('canvas'); c.width = c.height = 2; c.toBlob((b) => { const i = new Image(); i.onload = () => r('ok'); i.onerror = () => r('error'); i.src = URL.createObjectURL(b); }); });
    await new Promise((r) => setTimeout(r, 100));
    s.ihlal = window.__csp.length;
    return s;
  });
  d.esit('CSP: network from the main page is blocked, blob:/data: allowed', { fetch: csp.fetch, fetchS: csp.fetchS, xhr: csp.xhr, img: csp.img, betik: csp.betik, kardes: csp.kardes, dataWorker: csp.dataWorker, blobImg: csp.blobImg },
    { fetch: 'blocked', fetchS: 'blocked', xhr: 'blocked', img: 'blocked', betik: 'blocked', kardes: 'blocked', dataWorker: 7, blobImg: 'ok' });
  d.dogru('CSP violations reported by the browser (the policy is active on file://)', csp.ihlal >= 5, csp.ihlal);
  fs.writeFileSync(path.join(IS, 'a', 'kardes.js'), 'window.__kardes = 1;');

  /* ---------- 5. model store ---------- */
  console.log('model store');
  const dp = await page.evaluate(async (beklenenSha) => {
    const s = {}, hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
    await YZ.depo.temizle();
    const k1 = await YZ.depo.koy('m/elle/a.bin', new Uint8Array([1, 2, 3, 4, 5]));
    s.koy = k1.boyut === 5 && k1.ozet.length === 64 && k1.ad === 'm/elle/a.bin';
    const b1 = await YZ.depo.al('m/elle/a.bin'); s.al = Array.from(new Uint8Array(await b1.arrayBuffer())).join('');
    await YZ.depo.koy('m/elle/a.bin', new Uint8Array([9, 9]));                 // same name, different content → both are kept
    s.surumler = (await YZ.depo.liste()).filter((k) => k.ad === 'm/elle/a.bin').length;
    s.enYeni = (await YZ.depo.al('m/elle/a.bin')).size;
    s.ozetle = (await YZ.depo.al('m/elle/a.bin', { ozet: k1.ozet })).size;
    s.yok = await YZ.depo.al('m/yok/x');
    s.bilgi = (await YZ.depo.bilgi('m/elle/a.bin', { ozet: k1.ozet })).boyut;
    s.silinen = await YZ.depo.sil('m/elle/a.bin'); s.silSonra = await YZ.depo.al('m/elle/a.bin');
    s.metin = await (await YZ.depo.koy('m/elle/not.txt', 'Türkçe metin').then(() => YZ.depo.al('m/elle/not.txt'))).text();
    try { await YZ.depo.koy('kötü@ad', 'x'); } catch (e) { s.gecersiz = e.kod; }
    // copy the embedded assets into the store
    const il = []; const t0 = performance.now();
    const kayitlar = await YZ.varlik.depoyaAktar(null, { ilerleme: (p) => il.push(p.oran) });
    s.aktarMs = Math.round(performance.now() - t0); s.aktarilan = kayitlar.length; s.aktarIlerleme = il.length > 3 && il[il.length - 1] === 1;
    const l = await YZ.depo.liste(); s.liste = l.map((k) => k.ad);
    s.ozetEslesir = l.filter((k) => YZ.manifest().varliklar[k.ad]).every((k) => YZ.manifest().varliklar[k.ad].ozet === k.ozet && YZ.manifest().varliklar[k.ad].boyut === k.boyut);
    const b = await YZ.depo.al('m/deneme/buyuk.bin'); s.buyukSha = hex(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())) === beklenenSha['m/deneme/buyuk.bin'];
    s.hesaplananOzet = (await YZ.depo.ozet(b)) === YZ.manifest().varliklar['m/deneme/buyuk.bin'].ozet;      // browser digest == builder digest
    s.bicim = l.find((k) => k.ad === 'm/deneme/buyuk.bin').bicim;
    s.kota = await YZ.depo.kota();
    s.durumDepo = YZ.durum().bellek.depoBayt;
    return s;
  }, beklenenSha);
  d.dogru('depo.koy / al', dp.koy && dp.al === '12345', dp.al);
  d.dogru('two versions of one name do not collide (content addressed); al without digest → newest', dp.surumler === 2 && dp.enYeni === 2 && dp.ozetle === 5 && dp.bilgi === 5, dp);
  d.dogru('depo.sil, and a missing record is null', dp.silinen === 2 && dp.silSonra === null && dp.yok === null);
  d.esit('storing text', dp.metin, 'Türkçe metin');
  d.esit('invalid name is rejected', dp.gecersiz, 'GECERSIZ');
  d.dogru('depoyaAktar: every embedded asset is in the store (with progress)', dp.aktarilan === 6 && dp.aktarIlerleme, [dp.aktarilan, dp.aktarMs + ' ms', dp.liste]);
  d.dogru('stored digest/size equal the manifest', dp.ozetEslesir);
  d.dogru('40 MB Blob read back from the store is byte-identical; browser yz16 digest == builder digest', dp.buyukSha && dp.hesaplananOzet);
  d.esit('IndexedDB can store Blobs (file://)', dp.bicim, 'blob');
  d.dogru('quota info and durum.bellek.depoBayt', dp.kota.kota > 0 && dp.durumDepo > 40e6, dp.kota);

  /* ---------- 6. thin page in ANOTHER folder: runs from the store ---------- */
  console.log('thin page (another folder)');
  const ince = await sayfaAc(T.ctx, inceRapor.dosya);
  const i1 = await ince.evaluate(async (beklenenSha) => {
    const s = { durum: YZ.durum() };
    s.nerede = YZ.varlik.nerede('m/deneme/buyuk.bin') + '/' + YZ.varlik.nerede('rt/eko/worker.js');
    s.varlik = await YZ.motor.cagir('eko', 'varlik', { ad: 'm/deneme/buyuk.bin' });
    s.dogru = s.varlik.sha256 === beklenenSha['m/deneme/buyuk.bin'];
    s.gomuluBayt = YZ.durum().bellek.gomuluBayt;
    return s;
  }, beklenenSha);
  d.dogru('thin page: mod=ince, 0 embedded bytes, role available from the store', i1.durum.mod === 'ince' && i1.gomuluBayt === 0 && i1.durum.roller.eko.var === true, i1.durum.roller.eko);
  d.esit('assets are reported as stored', i1.nerede, 'depo/depo');
  d.dogru('thin page: the engine ran with worker.js and the 40 MB model taken FROM THE STORE (written by a page in another folder)', i1.dogru, i1.varlik);
  // does a store change reach the other tab (BroadcastChannel)
  await ince.evaluate(() => { window.__d = 0; YZ.olay('durum', () => window.__d++); });
  await page.evaluate(() => YZ.depo.koy('m/elle/yayin.bin', new Uint8Array(10)));
  await ince.waitForTimeout(300);
  d.dogru('a store change raises a status event in the other tab', await ince.evaluate(() => window.__d > 0 && YZ.varlik.nerede('m/elle/yayin.bin') === 'depo'));

  /* wrong version: stored content whose digest differs from the manifest is not used */
  const yanlis = await ince.evaluate(async () => {
    const ad = 'm/deneme/orta.bin', oz = YZ.manifest().varliklar[ad].ozet;
    await YZ.depo.sil(ad); await YZ.depo.koy(ad, new Uint8Array(100));
    const s = { nerede: YZ.varlik.nerede(ad), rolVar: YZ.durum().roller.eko.var, eksik: YZ.durum().roller.eko.eksik };
    try { await YZ.varlik.al(ad); s.al = 'returned'; } catch (e) { s.al = e.kod + '|' + e.message; }
    YZ.motor.bosalt('eko');
    YZ.motor.tanimla('eko', { sor: false });
    try { await YZ.motor.cagir('eko', 'eko', 1); s.motor = 'ran'; } catch (e) { s.motor = e.kod; }
    YZ.motor.tanimla('eko', { sor: true });
    return s;
  });
  d.dogru('DIFFERENT content under the same name in the store: not used, role var=false, VARLIK_YOK', yanlis.nerede === null && yanlis.rolVar === false && yanlis.eksik[0] === 'm/deneme/orta.bin' && /^VARLIK_YOK\|“m\/deneme\/orta.bin” bu dosyada gömülü değil ve model deposunda bulunamadı/.test(yanlis.al) && yanlis.motor === 'VARLIK_YOK', yanlis);

  /* ---------- 7. asking the user for a file (last step of asset resolution) ---------- */
  console.log('file request');
  const cagri = ince.evaluate(async () => { const r = await YZ.motor.cagir('eko', 'varlik', { ad: 'm/deneme/orta.bin' }); return r.sha256; });
  await ince.waitForSelector('[data-yz-dosya]');
  d.dogru('a dialog opened for the missing model', /Model dosyası gerekli/.test(await ince.evaluate(() => document.querySelector('[data-yz-dosya]').shadowRoot.textContent)));
  await ince.setInputFiles('[data-yz-dosya] input[type=file]', V['m/deneme/kucuk.txt']);       // wrong file
  await ince.waitForFunction(() => /beklenen dosya değil/.test(document.querySelector('[data-yz-dosya]').shadowRoot.querySelector('.h').textContent));
  d.dogru('wrong file rejected (size mismatch)', true);
  await ince.setInputFiles('[data-yz-dosya] input[type=file]', V['m/deneme/orta.bin']);
  d.esit('engine ran once the right file was chosen', await cagri, beklenenSha['m/deneme/orta.bin']);
  d.dogru('chosen file saved to the store, dialog closed', await ince.evaluate(async () => !document.querySelector('[data-yz-dosya]') && !!(await YZ.depo.bilgi('m/deneme/orta.bin', { ozet: YZ.manifest().varliklar['m/deneme/orta.bin'].ozet }))));
  const vazgec = ince.evaluate(async () => { try { await YZ.varlik.al('m/yok/model.gguf', { sor: true }); return 'returned'; } catch (e) { return e.kod; } });
  await ince.waitForSelector('[data-yz-dosya]'); await ince.click('[data-yz-dosya] [data-vazgec]');
  d.esit('Cancel button → VARLIK_YOK', await vazgec, 'VARLIK_YOK');
  await ince.close();

  /* ---------- 8. the store survives a browser restart ---------- */
  console.log('restart');
  await page.close(); await T.kapat(false);
  const T2 = await tarayiciAc(path.join(IS, 'profil'));
  const ince2 = await sayfaAc(T2.ctx, inceRapor.dosya);
  const r2 = await ince2.evaluate(async () => ({ rol: YZ.durum().roller.eko.var, sha: (await YZ.motor.cagir('eko', 'varlik', { ad: 'm/deneme/buyuk.bin' })).sha256 }));
  d.dogru('browser restarted: the thin page still runs from the store', r2.rol === true && r2.sha === beklenenSha['m/deneme/buyuk.bin']);

  /* ---------- 9. fallback decoder (no Uint8Array.fromBase64) + gzip ---------- */
  console.log('fallback decoder');
  const yedek = await sayfaAc(T2.ctx, tamRapor.dosya, { onceBetik: () => { delete Uint8Array.fromBase64; delete Uint8Array.prototype.setFromBase64; delete Uint8Array.prototype.toBase64; } });
  const y = await yedek.evaluate(async (adlar) => {
    const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
    const c = { yerli: YZ.durum().cihaz.yerliBase64, hatalar: YZ.durum().yuk.hatalar.length, sha: {} };
    for (const ad of adlar) c.sha[ad] = hex(await crypto.subtle.digest('SHA-256', await (await YZ.varlik.al(ad)).arrayBuffer()));
    return c;
  }, Object.keys(V));
  d.dogru('without fromBase64 the table decoder takes over; every asset is byte-identical', y.yerli === false && y.hatalar === 0 && Object.keys(V).every((ad) => y.sha[ad] === beklenenSha[ad]), y);

  /* ---------- 10. self-copy (full and thin) + embedder adapter ---------- */
  console.log('copy');
  const kopya = await yedek.evaluate(async () => {
    const tam = await YZ.yuk.kopyaHtml({ mod: 'tam', varliklar: ['rt/eko/worker.js', 'm/deneme/kucuk.txt', 'm/deneme/orta.bin', 'm/deneme/sikisir.json'] });
    const ince = await YZ.yuk.kopyaHtml({ mod: 'ince' });
    const k = await YZ._cekirdek.kaynak(), v = await YZ._cekirdek.varliklar();
    return { tam: await tam.text(), ince: await ince.text(), kaynak: { js: k.kernelJs.length, kanca: k.kanca, roller: Object.keys(k.manifest.roller), bas: /doctype/.test(k.bas) }, varlikSayisi: v.size, depo: typeof YZ._cekirdek.depo.koy };
  });
  fs.mkdirSync(path.join(IS, 'kopya'));
  fs.writeFileSync(path.join(IS, 'kopya', 'tam.html'), kopya.tam); fs.writeFileSync(path.join(IS, 'kopya', 'ince.html'), kopya.ince);
  d.dogru('embedder adapter: YZ._cekirdek.kaynak()/varliklar()/depo', kopya.kaynak.js > 30000 && kopya.kaynak.bas && kopya.varlikSayisi === 6 && kopya.depo === 'function', kopya.kaynak);
  const kt = await sayfaAc(T2.ctx, path.join(IS, 'kopya', 'tam.html'));
  const ks = await kt.evaluate(async () => {
    const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
    const c = { hatalar: YZ.durum().yuk.hatalar, mod: YZ.durum().mod, sha: {}, gomulu: YZ.varlik.liste().filter((v) => v.kaynak === 'gomulu').map((v) => v.ad) };
    for (const ad of c.gomulu) c.sha[ad] = hex(await crypto.subtle.digest('SHA-256', await (await YZ.varlik.al(ad)).arrayBuffer()));
    c.eko = await YZ.motor.cagir('eko', 'varlik', { ad: 'm/deneme/buyuk.bin' }).then((r) => r.boyut);          // the file that was not embedded comes from the store
    c.torun = (await YZ.yuk.kopyaHtml({ mod: 'ince' })).size;
    return c;
  });
  d.dogru('the full copy produced in the browser opens; the chosen assets are byte-identical (written with the fallback encoder)', ks.hatalar.length === 0 && ks.gomulu.length === 4 && ks.gomulu.every((ad) => ks.sha[ad] === beklenenSha[ad] || ad.startsWith('rt/')), ks);
  d.dogru('copy: an asset that was not embedded is completed from the store; a copy can be copied again', ks.eko === 40 * 1024 * 1024 + 123 && ks.torun > 30000);
  const ki = await sayfaAc(T2.ctx, path.join(IS, 'kopya', 'ince.html'));
  d.dogru('the thin copy opens and runs from the store', await ki.evaluate(async () => YZ.durum().mod === 'ince' && (await YZ.motor.cagir('eko', 'eko', 'thin')) === 'thin'));

  /* ---------- 11. corrupt / truncated file ---------- */
  console.log('corrupt file');
  const ham = fs.readFileSync(tamRapor.dosya);
  const yer = ham.indexOf('data-yz="m/deneme/orta.bin"');
  const bozuk = Buffer.from(ham); const k = bozuk.indexOf('<!--', yer) + 2000; bozuk[k] = bozuk[k] === 65 ? 66 : 65;
  fs.writeFileSync(path.join(IS, 'bozuk.html'), bozuk);
  fs.writeFileSync(path.join(IS, 'yarim.html'), ham.subarray(0, ham.indexOf('data-yz="m/deneme/buyuk.bin" data-i="2"') + 5000000));
  const bz = await sayfaAc(T2.ctx, path.join(IS, 'bozuk.html'));
  const b1 = await bz.evaluate(async () => ({ hatalar: YZ.durum().yuk.hatalar, diger: (await YZ.varlik.al('m/deneme/kucuk.txt')).size, nerede: YZ.varlik.nerede('m/deneme/orta.bin'), gorunen: document.querySelector('[data-yz-yukleme]').shadowRoot.querySelector('.h').textContent }));
  d.dogru('one corrupt byte: the SHA-256 mismatch is caught, YZ.hazir still resolves, other assets are intact, the corrupt one is completed from the store', b1.hatalar.length === 1 && /SHA-256 uyuşmuyor/.test(b1.hatalar[0].mesaj) && b1.diger === 76000 && b1.nerede === 'depo' && /okunamadı/.test(b1.gorunen), b1);
  const yr = await sayfaAc(T2.ctx, path.join(IS, 'yarim.html'));
  const y1 = await yr.evaluate(() => YZ.durum().yuk.hatalar);
  d.dogru('truncated file: the incomplete asset is reported with an error, the page still opens', y1.length >= 1 && y1.every((h) => /eksik/.test(h.mesaj)) && y1[0].ad === 'm/deneme/buyuk.bin', y1);

  /* ---------- 11b. embedder format: page without an index, data-bp attributes, YZ._c hook, a single data-yz-cekirdek script, inside another HTML ---------- */
  console.log('embedder format');
  {
    const cekirdek = cekirdekBirlestir(KOK, surumOku(KOK));
    const veri = fs.readFileSync(V['m/deneme/orta.bin']), P = 2 * 1024 * 1024, n = Math.ceil(veri.length / P);
    let etiketler = '';
    for (let i = 0; i < n; i++) { const u = veri.subarray(i * P, (i + 1) * P); etiketler += `<div hidden data-bp="m/deneme/orta.bin" data-i="${i}" data-len="${u.length}" data-sha256="${sha(u)}"${i === 0 ? ` data-total="${veri.length}" data-chunks="${n}"` : ''}><!--${u.toString('base64')}--></div><script>window.YZ&&YZ._c&&YZ._c()</script>\n`; }
    fs.writeFileSync(path.join(IS, 'ev-sahibi.html'), `<!doctype html><html><head><meta charset="utf-8"><title>Another tool</title></head><body><h1 id="baslik">Host tool</h1>\n` +
      `<script type="application/json" data-yz-gomme>{"gomucu":1,"mod":"tam","gomulu":true}</script>\n<script type="application/json" data-yz-manifest>{"surum":"1.0.0","roller":{}}</script>\n<script data-yz-cekirdek>${cekirdek}</script>\n${etiketler}<script data-yz-baslat>window.YZ&&YZ._son&&YZ._son()</script>\n</body></html>`);
    const ev = await sayfaAc(T2.ctx, path.join(IS, 'ev-sahibi.html'));
    const e1 = await ev.evaluate(async () => {
      const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
      const d = YZ.durum(), b = await YZ.varlik.al('m/deneme/orta.bin'), k = await YZ._cekirdek.kaynak();
      return { mod: d.mod, hatalar: d.yuk.hatalar, sha: hex(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())), baslik: document.getElementById('baslik').textContent, serit: !document.querySelector('[data-yz-yukleme]'),
        kaynak: k.kernelJs.length, kalan: document.querySelectorAll('[data-bp]').length, ayar: YZ.ayar.yukleme };
    });
    d.dogru('a page in embedder format (data-bp, no index, inside a host HTML) is decoded; the host content is intact; the loader is in strip mode and goes away', e1.mod === 'tam' && e1.hatalar.length === 0 && e1.sha === beklenenSha['m/deneme/orta.bin'] && e1.baslik === 'Host tool' && e1.serit && e1.kalan === 0 && e1.ayar === 'serit' && e1.kaynak > 30000, e1);
  }

  /* ---------- 12. network: not a single outside request ---------- */
  d.esit('no non-file:// request reached the network layer during the whole run', [...T.gunluk.disIstek, ...T2.gunluk.disIstek, ...T.gunluk.iptal, ...T2.gunluk.iptal], []);
  d.dogru('the deliberate network attempts were cut by the CSP', T.gunluk.cspKesilen.length >= 3, T.gunluk.cspKesilen);
  d.esit('no unexpected page error', [...T.gunluk.sayfaHata, ...T2.gunluk.sayfaHata].filter((x) => !/crashed on purpose/.test(x)), []);
  await T2.kapat(false);
} catch (e) {
  d.dogru('test run completed', false, String(e && e.stack || e));
  try { await T.kapat(false); } catch {}
}
const oz = d.ozet();
console.log(`\n${oz.gecen}/${oz.toplam} passed` + (oz.kalan.length ? '\nfailed:\n - ' + oz.kalan.join('\n - ') : ''));
fs.writeFileSync(path.join(BURASI, 'sonuc.json'), JSON.stringify({ ozet: oz, sonuclar: d.sonuclar }, null, 1));
fs.rmSync(IS, { recursive: true, force: true });
process.exit(oz.kalan.length ? 1 : 0);

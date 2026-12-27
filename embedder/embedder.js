/*
 * YZ Çekirdek — Embedder ("Gömücü").  One file, no dependencies, classic script + CommonJS (the node CLI uses the same file).
 * In the browser it attaches itself as window.YZ.gomucu. This source can safely be inlined into a script tag:
 * neither a script closing tag nor an HTML comment opener appears in it LITERALLY (all of them are written in pieces).
 *
 *   YZ.gomucu.kendiniKopyala({mod:'tam'|'ince', roller?, varliklar?, dosyaAdi?, kaydet?, secici?, ilerleme?})
 *   YZ.gomucu.gom(hostDosya, {mod:'ince'|'tam', sohbetDugmesi:true, roller:[...], kaydet?, ...})
 *   YZ.gomucu.cikar(hostDosya)              removes a previous embedding (the original bytes come back; add-on patches are reverted too)
 *   YZ.gomucu.eklentiKaydet({ad, tani, js, yamalar?…}) / eklentiler() / eklentiTani(host)   host-specific add-on script registry; gom(…, {eklenti:'oto'|[ad]})
 *   YZ.gomucu.incele(hostDosya)             report only: encoding, previous embedding, insertion position, warnings
 *   YZ.gomucu.modelYukle(dosyalar, {id?, rolAta?, ilerleme?})   puts a model from disk into the store, suggests a role
 *   YZ.gomucu.rolAyarla(rol, tanim|null) / manifest() / depoListe() / depoSil(ad)
 *   YZ.gomucu.panel(kapsayici)              the Embed ("Göm") tab panel (inside its own shadow DOM)
 *   YZ.gomucu.paketEkle(dosyalar) / paketCozumle / paketDurum / paketEtkinlestir / tekDosyaKaydet({ev?}) / paketPanel(kapsayici)
 *                                           split model pack (….yzpaket.json + .p1 + .p2): verify, join, store, enable the role, save as one file
 *   YZ.gomucu.bagla({cekirdek})             supply the kernel adapter by hand (tests / standalone use)
 *   YZ.gomucu.dil('tr'|'en'|'oto')          interface language of the panels and messages (default: follows YZ.arayuz.dil(), else the
 *                                           stored UI choice, else navigator.language); dil() reads it
 * Full contract: README.md
 */
(function (kok, fabrika) {
  'use strict';
  var G = fabrika(kok);
  if (typeof module === 'object' && module && module.exports) module.exports = G;
  if (kok && kok.document) { (kok.YZ = kok.YZ || {}).gomucu = G; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (kok) {
  'use strict';

  var GOMUCU_SURUM = 1;
  var LT = '<', YORUM_AC = LT + '!--', YORUM_KAPA = '--' + '>';
  var SC_AC = LT + 'script', SC_KAPA = LT + '/script' + '>';
  var IM_BASLA = YORUM_AC + 'YZ-CEKIRDEK:BASLA', IM_BITIR = YORUM_AC + 'YZ-CEKIRDEK:BITIR' + YORUM_KAPA;
  var VIS_IMI = 'sourceMappingURL=' + 'vis-network.min.js.map';
  var PARCA = 16 << 20;            // 16 MiB of binary per payload tag
  var PENCERE = 4 << 20;           // byte-scan window
  var ROL_MOTOR = { llm: 'llm', embed: 'enc', imgEmbed: 'enc', ocr: 'ocr' };
  var VARSAYILAN_KANCA = 'window.YZ&&YZ._c&&YZ._c()';
  var VARSAYILAN_SON = 'window.YZ&&YZ._son&&YZ._son()';
  var CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; worker-src blob: data:; " +
    "style-src 'unsafe-inline'; img-src blob: data:; media-src blob: data:; font-src data:; connect-src blob: data:; form-action 'none'; base-uri 'none'";

  function Hata(msg, kod, ek) { var e = new Error(msg); e.kod = kod || 'gomucu'; if (ek) for (var k in ek) e[k] = ek[k]; return e; }

  // ───────────────────────── interface language (tr | en) ─────────────────────────
  // The embedder was written in Turkish; every user-visible string is a pair T('Türkçe', 'English'). The Turkish text is the first argument,
  // unchanged, so Turkish output stays byte-identical. Selection, first match wins:
  //   1. YZ.gomucu.dil('tr'|'en')   explicit override for this module (not stored); dil('oto') clears it
  //   2. YZ.arayuz.dil()            the UI module's current language, when the UI module is loaded (its TR/EN switch re-renders the panels)
  //   3. localStorage "yz_arayuz_dil"  the choice stored by the UI module ('tr' | 'en')
  //   4. navigator.language         "tr…" → tr, anything else → en  (the same rule in node, where the CLI prints its warnings)
  var DIL_ANAHTAR = 'yz_arayuz_dil', dilSecimi = null;
  function dil() {
    if (dilSecimi) return dilSecimi;
    var v;
    try { var a = kok.YZ && kok.YZ.arayuz; if (a && typeof a.dil === 'function') { v = a.dil(); if (v === 'tr' || v === 'en') return v; } } catch (e) {}
    try { v = kok.localStorage && kok.localStorage.getItem(DIL_ANAHTAR); if (v === 'tr' || v === 'en') return v; } catch (e2) {}
    try { return /^tr\b/i.test(String((kok.navigator && kok.navigator.language) || '')) ? 'tr' : 'en'; } catch (e3) { return 'en'; }
  }
  /** dil() → 'tr' | 'en' (current);  dil('tr'|'en') forces the embedder's language;  dil('oto') goes back to following the UI / the browser. */
  function dilAyarla(ad) { if (ad === 'tr' || ad === 'en') dilSecimi = ad; else if (ad === 'oto' || ad === null) dilSecimi = null; return dil(); }
  function T(tr, en) { return dil() === 'en' ? en : tr; }
  var MOD_EN = { ince: 'thin', tam: 'full' };
  function modAd(m) { return dil() === 'en' ? (MOD_EN[m] || m) : m; }
  function bekle() { return new Promise(function (r) { setTimeout(r, 0); }); }

  // ───────────────────────── byte-level helpers ─────────────────────────
  var L1 = new TextDecoder('latin1');          // one byte = one character → index = byte offset
  function blobYap(x) {
    if (x == null) throw Hata(T('Dosya verilmedi.', 'No file was given.'), 'girdi');
    if (typeof x === 'string') return new Blob([x], { type: 'text/html' });
    if (typeof Blob !== 'undefined' && x instanceof Blob) return x;
    if (x instanceof Uint8Array || x instanceof ArrayBuffer) return new Blob([x]);
    throw Hata(T('Dosya türü anlaşılamadı (File/Blob/metin bekleniyor).', 'Unsupported input type (a File, a Blob or text is expected).'), 'girdi');
  }
  async function oku(blob, a, b) { return new Uint8Array(await blob.slice(Math.max(0, a), Math.min(blob.size, b)).arrayBuffer()); }
  async function okuL1(blob, a, b) { return L1.decode(await oku(blob, a, b)); }

  /** All matches of re (g flag, match ≤ `bindirme` overlap bytes) within [bas,bit); stops when fn(position, match) returns false. */
  async function ileriTara(blob, re, bas, bit, fn, bindirme) {
    bindirme = bindirme || 512;
    for (var p = bas; p < bit; p += PENCERE) {
      var son = Math.min(bit, p + PENCERE + bindirme), s = await okuL1(blob, p, son), m;
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        if (m.index >= PENCERE && son < bit) break;          // will be seen again in the next window
        if (fn(p + m.index, m) === false) return;
        if (m[0].length === 0) re.lastIndex++;
      }
    }
  }
  /** The LAST match lying entirely within [bas,bit) → {i, n, m} | null. */
  async function geriBul(blob, re, bas, bit, bindirme) {
    bindirme = bindirme || 512;
    for (var e = bit; e > bas; e -= PENCERE) {
      var a = Math.max(bas, e - PENCERE - bindirme), s = await okuL1(blob, a, e), m, son = null;
      re.lastIndex = 0;
      while ((m = re.exec(s))) { son = m; if (m[0].length === 0) re.lastIndex++; }
      if (son) return { i: a + son.index, n: son[0].length, m: son };
      if (a === bas) break;
    }
    return null;
  }
  async function ilkBul(blob, re, bas, bit, bindirme) {
    var r = null;
    await ileriTara(blob, re, bas, bit, function (i, m) { r = { i: i, n: m[0].length, m: m }; return false; }, bindirme);
    return r;
  }
  function onalti(buf) { var d = new Uint8Array(buf), s = ''; for (var k = 0; k < d.length; k++) s += (d[k] < 16 ? '0' : '') + d[k].toString(16); return s; }
  async function sha256(u8) { return onalti(await kok.crypto.subtle.digest('SHA-256', u8)); }
  /** SHA-256 of the whole Blob (one piece in memory; for tests/reports, use on small to medium files only). */
  async function sha256Blob(blob) { return sha256(await blob.arrayBuffer()); }
  function b64(u) {
    if (typeof u.toBase64 === 'function') return u.toBase64();
    if (typeof Buffer !== 'undefined' && Buffer.from) return Buffer.from(u.buffer, u.byteOffset, u.length).toString('base64');
    var out = [], SL = 3 << 18;
    for (var o = 0; o < u.length; o += SL) { var sub = u.subarray(o, o + SL), bin = ''; for (var k = 0; k < sub.length; k += 32768) bin += String.fromCharCode.apply(null, sub.subarray(k, k + 32768)); out.push(btoa(bin)); }
    return out.join('');
  }

  // ───────────────────────── text safety ─────────────────────────
  function reKacis(s) { return s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'); }
  var RE_SC_KAPA = new RegExp(reKacis(LT + '/') + '(script)', 'gi'), RE_YORUM = new RegExp(reKacis(YORUM_AC), 'g');
  /** JS that goes into an inline script: the closing tag and the comment opener are neutralised (meaning inside strings/regexes is unchanged). */
  function jsGuvenli(js, uyar) {
    var n1 = 0, n2 = 0;
    js = js.replace(RE_SC_KAPA, function (_, a) { n1++; return LT + '\\/' + a; }).replace(RE_YORUM, function () { n2++; return LT + '\\!--'; });
    if (uyar && n2) uyar('cekirdek-yorum', T('Çekirdek kodunda ' + n2 + ' adet HTML yorum açılışı kaçışlandı; dize/regex dışında geçiyorsa kod bozulabilir.',
      n2 + ' HTML comment opener' + (n2 === 1 ? ' was' : 's were') + ' escaped in the kernel code; if one occurs outside a string or regex, the code may break.'));
    return js;
  }
  function asciiJs(s) { return s.replace(/[\u0080-\uffff]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); }); }
  function asciiCss(s) { return s.replace(/[\u0080-\uffff]/g, function (c) { return '\\' + ('00000' + c.charCodeAt(0).toString(16)).slice(-6) + ' '; }); }
  /** JSON that is safe inside script[type=application/json] (less-than sign and non-ASCII escaped). */
  function jsonGuvenli(o) { return asciiJs(JSON.stringify(o)).replace(/</g, '\\u003c'); }
  function attr(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function htmlMetin(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

  // ───────────────────────── manifest / asset selection ─────────────────────────
  function kopya(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  /** Asset names referenced by a role definition (every string starting with m/… or rt/…; independent of the field name). */
  function rolVarliklari(tanim) {
    var out = [];
    (function gez(v) {
      if (typeof v === 'string') { if (/^(m|rt)\//.test(v) && out.indexOf(v) < 0) out.push(v); }
      else if (Array.isArray(v)) v.forEach(gez);
      else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { gez(v[k]); });
    })(tanim);
    return out;
  }
  function manifestSuz(manifest, roller) {
    var m = kopya(manifest) || {}; m.roller = m.roller || {};
    if (roller) Object.keys(m.roller).forEach(function (r) { if (roller.indexOf(r) < 0) delete m.roller[r]; });
    return m;
  }
  /** Asset names the selected roles need to run: the role's files + the rt/<engine>/ files of that role's engine. */
  function gerekliVarliklar(manifest, mevcutAdlar, ekMotorlar) {
    var out = [], roller = (manifest && manifest.roller) || {};
    function ekle(a) { if (out.indexOf(a) < 0) out.push(a); }
    // ekMotorlar: engines whose runtime is embedded even without a defined role (e.g. llm in a "Hafif" (light) file that gets its language model later from a pack)
    (ekMotorlar || []).forEach(function (mt) { (mevcutAdlar || []).forEach(function (a) { if (a.indexOf('rt/' + mt + '/') === 0) ekle(a); }); });
    Object.keys(roller).forEach(function (r) {
      var t = roller[r]; if (!t) return;
      var motor = t.motor || ROL_MOTOR[r] || r;
      if (!(t.tur === 'statik')) (mevcutAdlar || []).forEach(function (a) { if (a.indexOf('rt/' + motor + '/') === 0) ekle(a); });
      rolVarliklari(t).forEach(ekle);
    });
    return out.sort(function (a, b) { var ra = a.indexOf('rt/') === 0 ? 0 : 1, rb = b.indexOf('rt/') === 0 ? 0 : 1; return ra - rb || (a < b ? -1 : a > b ? 1 : 0); });
  }

  // ───────────────────────── add-ons (host-specific extra scripts) + verified text patches ─────────────────────────
  // Registration: eklentiKaydet({ad, baslik, surum, aciklama, tani:{icerir:[string…]}, js: text | () → text | Promise<text>,
  //                       yamalar?:[{ara, yerine, adet=1, aciklama?}], korunan?:[{bas, bit}], adDonustur?:(fileName) → fileName})
  // If ALL strings in tani.icerir occur in the host's own bytes, the add-on is suggested for that file (Embed panel, gom({eklenti:'oto'})).
  // Patches are all-or-nothing: every "ara" string must be found exactly "adet" times and must not touch a protected range (e.g. a node whose
  // digest the host checks); otherwise no patch is applied (warning: yama-atlandi) and the add-on is still added. Applied patches are recorded in
  // data-yz-gomme.yamalar and reverted by cikar().
  var EKLENTILER = [], YAMA_SINIR = 64 << 20;
  function eklentiKaydet(t) {
    if (!t || typeof t.ad !== 'string' || !/^[\w-]{1,40}$/.test(t.ad)) throw Hata(T('eklentiKaydet: geçerli bir "ad" gerekli (harf, rakam, tire).', 'eklentiKaydet: a valid "ad" (name) is required (letters, digits, hyphen).'), 'girdi');
    if (typeof t.js !== 'string' && typeof t.js !== 'function') throw Hata(T('eklentiKaydet: "js" (kaynak metni ya da metin döndüren işlev) gerekli.', 'eklentiKaydet: "js" is required (source text, or a function that returns text).'), 'girdi');
    EKLENTILER = EKLENTILER.filter(function (e) { return e.ad !== t.ad; }); EKLENTILER.push(t);
    return G;
  }
  function eklentiler() { return EKLENTILER.map(function (e) { return { ad: e.ad, baslik: e.baslik || e.ad, surum: e.surum || '', aciklama: e.aciklama || '', yama: (e.yamalar || []).length }; }); }
  function utf8L1(s) { return L1.decode(new TextEncoder().encode(String(s))); }
  /** Searches the host's own bytes (excluding a previous embedding's range) for the detection strings → matching registrations. */
  async function eklentiTani(hostGirdi, inc) {
    var host = blobYap(hostGirdi), out = [];
    if (!EKLENTILER.length) return out;
    inc = inc || await incele(host);
    var araliklar = inc.onceki ? [[0, inc.kesBas], [inc.kesBit, host.size]] : [[0, host.size]];
    for (var q = 0; q < EKLENTILER.length; q++) {
      var e = EKLENTILER[q], dizeler = ((e.tani && e.tani.icerir) || []).map(utf8L1).filter(Boolean);
      if (!dizeler.length) continue;
      var re = new RegExp(dizeler.map(reKacis).join('|'), 'g'), gorulen = {}, n = 0;
      for (var a = 0; a < araliklar.length && n < dizeler.length; a++) {
        await ileriTara(host, re, araliklar[a][0], araliklar[a][1], function (i, m) { if (!gorulen[m[0]]) { gorulen[m[0]] = 1; n++; } return n < dizeler.length; }, 1024);
      }
      if (n === dizeler.length) out.push(e);
    }
    return out;
  }
  /** → {blob, kayit:[{k: byte offset in the original file, e: old, y: new}]} | {hata: reason} */
  async function yamala(host, yamalar, korunan) {
    if (host.size > YAMA_SINIR) return { hata: T('dosya metin yaması için çok büyük (' + host.size + ' bayt)', 'the file is too large for a text patch (' + host.size + ' bytes)') };
    var u = await oku(host, 0, host.size), s = L1.decode(u), enc = new TextEncoder(), bulunan = [], kor = [];
    (korunan || []).forEach(function (kk) {
      var a = utf8L1(kk.bas), b = utf8L1(kk.bit), i = 0;
      while (a && (i = s.indexOf(a, i)) >= 0) { var j = b ? s.indexOf(b, i + a.length) : -1; j = j < 0 ? s.length : j + b.length; kor.push([i, j]); i = j; }
    });
    for (var q = 0; q < yamalar.length; q++) {
      var y = yamalar[q], ara = utf8L1(y.ara || ''), adet = y.adet == null ? 1 : y.adet, yerler = [], i = 0;
      if (!ara || typeof y.yerine !== 'string') return { hata: T('geçersiz yama tanımı (#' + (q + 1) + ')', 'invalid patch definition (#' + (q + 1) + ')') };
      while ((i = s.indexOf(ara, i)) >= 0) { yerler.push(i); i += ara.length; }
      if (yerler.length !== adet) return { hata: T('"' + String(y.ara).slice(0, 48) + '" ' + adet + ' kez bekleniyordu, ' + yerler.length + ' kez bulundu', '"' + String(y.ara).slice(0, 48) + '" was expected ' + adet + ' time' + (adet === 1 ? '' : 's') + ' but found ' + yerler.length + ' time' + (yerler.length === 1 ? '' : 's')) };
      for (var z = 0; z < yerler.length; z++) bulunan.push({ k: yerler[z], n: ara.length, e: y.ara, y: y.yerine });
    }
    bulunan.sort(function (a, b) { return a.k - b.k; });
    for (var w = 0; w < bulunan.length; w++) {
      var b0 = bulunan[w];
      if (w && bulunan[w - 1].k + bulunan[w - 1].n > b0.k) return { hata: T('yamalar üst üste biniyor', 'the patches overlap') };
      for (var r = 0; r < kor.length; r++) if (b0.k < kor[r][1] && b0.k + b0.n > kor[r][0]) return { hata: T('"' + String(b0.e).slice(0, 48) + '" korunan bir düğümün içinde', '"' + String(b0.e).slice(0, 48) + '" lies inside a protected node') };
    }
    var parcalar = [], son = 0;
    bulunan.forEach(function (b) { parcalar.push(u.subarray(son, b.k), enc.encode(b.y)); son = b.k + b.n; });
    parcalar.push(u.subarray(son));
    return { blob: new Blob(parcalar, { type: 'text/html' }), kayit: bulunan.map(function (b) { return { k: b.k, e: b.e, y: b.y }; }) };
  }
  /** Rebuilds the original bytes from the patched host (embedding already removed); throws if the record does not match the file. */
  async function yamaGeriAl(host, kayit) {
    var u = await oku(host, 0, host.size), enc = new TextEncoder(), parcalar = [], son = 0, kayma = 0;
    for (var q = 0; q < kayit.length; q++) {
      var yb = enc.encode(kayit[q].y), eb = enc.encode(kayit[q].e), p = kayit[q].k + kayma;
      for (var z = 0; z < yb.length; z++) if (u[p + z] !== yb[z]) throw Hata(T('Gömme kaydındaki metin yaması dosyada bulunamadı; özgün dosya geri kurulamıyor (dosya gömmeden sonra değiştirilmiş olabilir).', 'A text patch listed in the embedding record was not found in the file; the original file cannot be restored (the file may have been changed after embedding).'), 'bozuk-yama');
      parcalar.push(u.subarray(son, p), eb); son = p + yb.length; kayma += yb.length - eb.length;
    }
    parcalar.push(u.subarray(son));
    return new Blob(parcalar, { type: 'text/html' });
  }
  /** The data-yz-gomme settings of the previous embedding (null if none). */
  async function oncekiAyar(host, inc) {
    if (!inc || !inc.onceki) return null;
    var s = await okuL1(host, inc.onceki.bas, Math.min(inc.onceki.bit, inc.onceki.bas + (1 << 20))), m = /data-yz-gomme>([^\x3c]*)\x3c/.exec(s);
    if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  }
  /** Removes the embedding (if any) and reverts the recorded patches → the original host Blob. */
  async function ozguneDon(host, inc) {
    if (!inc.onceki) return host;
    var a = await oncekiAyar(host, inc), b = new Blob([host.slice(0, inc.kesBas), host.slice(inc.kesBit)], { type: 'text/html' });
    return a && a.yamalar && a.yamalar.length ? yamaGeriAl(b, a.yamalar) : b;
  }
  /**
   * Step shared by gom() and the CLI: resolves the add-on selection and applies the patches.
   * secim: 'oto' | true | name | [name | {ad, js, surum?, yamalar?, korunan?, adDonustur?}] | nothing
   * → {host, inc, ekler:[{ad, surum, js}], yamalar:[{k,e,y}]|null, adDonustur|null}
   */
  async function eklentiUygula(host, inc, secim, uyar) {
    var onc = await oncekiAyar(host, inc), ekler = [], kayit = null, adDon = null;
    if (onc && onc.yamalar && onc.yamalar.length) { host = await ozguneDon(host, inc); inc = await incele(host); }   // previous patches are always reverted
    if (!secim) return { host: host, inc: inc, ekler: ekler, yamalar: null, adDonustur: null };
    var liste = (secim === 'oto' || secim === true) ? await eklentiTani(host, inc) : [].concat(secim).map(function (x) {
      if (typeof x !== 'string') return x;
      var e = EKLENTILER.filter(function (k) { return k.ad === x; })[0];
      if (!e) throw Hata(T('Kayıtlı böyle bir eklenti yok: ', 'No add-on is registered under this name: ') + x, 'eklenti-yok');
      return e;
    });
    var ym = [], kr = [];
    for (var q = 0; q < liste.length; q++) {
      var e = liste[q], js = typeof e.js === 'function' ? await e.js() : e.js;
      if (!e || !/^[\w-]{1,40}$/.test(e.ad || '') || typeof js !== 'string' || !js.trim()) throw Hata(T('Eklenti tanımı geçersiz ya da kaynağı boş: ', 'The add-on definition is invalid or its source is empty: ') + (e && e.ad), 'girdi');
      ekler.push({ ad: e.ad, surum: e.surum || '', js: js });
      ym = ym.concat(e.yamalar || []); kr = kr.concat(e.korunan || []);
      if (!adDon && typeof e.adDonustur === 'function') adDon = e.adDonustur;
    }
    if (ym.length) {
      if (inc.onceki) { host = await ozguneDon(host, inc); inc = await incele(host); }   // patch offsets are recorded relative to the file without the embedding
      var yr = await yamala(host, ym, kr);
      if (yr.hata) { adDon = null; if (uyar) uyar('yama-atlandi', T('Eklentinin metin yamaları uygulanmadı (' + yr.hata + '); ev sahibi dosya olduğu gibi bırakıldı, eklenti yine eklendi.', 'The add-on\'s text patches were not applied (' + yr.hata + '); the host file was left as it is and the add-on was still added.')); }
      else { host = yr.blob; kayit = yr.kayit; inc = await incele(host); }
    } else adDon = null;
    return { host: host, inc: inc, ekler: ekler, yamalar: kayit, adDonustur: adDon };
  }

  // ───────────────────────── embedding body (chunk generator) ─────────────────────────
  function onyukleyici(ayar, son) {
    // Self-contained IIFE; leaves no global. The chat button lives in its own shadow DOM and uses no id/class.
    // Shield ("kalkan"): key/paste events inside the chat UI must not leak to the host's document-level shortcuts (e.g. 1-9, "?", j/k, Ctrl+V).
    // The fallback button's two texts follow the interface language at run time (tr()): the stored UI choice, else the browser language.
    var js = '(function(){var w=window,d=document,Y=w.YZ,c=' + jsonGuvenli(ayar) + ';if(!Y)return;' +
      (son ? 'try{' + son + '}catch(e){}' : '') +
      'if(!c.sohbetDugmesi)return;' +
      'function kalkan(h){if(!h||!h.addEventListener||h.hasAttribute("data-yz-kalkan"))return;h.setAttribute("data-yz-kalkan","");["keydown","keyup","keypress","paste","cut","copy","dragenter","dragover","dragleave","drop"].forEach(function(t){h.addEventListener(t,function(e){e.stopPropagation()})})}' +
      'function ac(){var a=Y.arayuz;if(a&&typeof a.sohbetAc=="function"){try{var r=a.sohbetAc({gomulu:true});if(r&&r.el)kalkan(r.el);if(r&&r.catch)r.catch(function(){})}catch(e){}}else{b.textContent=tr()?"Sohbet aray\\u00fcz\\u00fc bu kopyada yok":"The chat UI is not in this copy";setTimeout(function(){b.textContent="YZ"},2500)}}' +
      'function tr(){try{var l=w.localStorage.getItem("' + DIL_ANAHTAR + '");if(l=="tr"||l=="en")return l=="tr"}catch(e){}return/^tr\\b/i.test(String(w.navigator.language||""))}' +
      'var b;function kur(){if(Y.arayuz&&typeof Y.arayuz.sohbetDugmesi=="function"){try{var t=Y.arayuz.sohbetDugmesi(c);kalkan(t&&t.el);return}catch(e){}}' +
      'if(!d.body||d.querySelector("[data-yz-dugme]"))return;var h=d.createElement("div");h.setAttribute("data-yz-dugme","");' +
      'h.style.cssText="all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483000";' +
      'var s=h.attachShadow({mode:"open"});b=d.createElement("button");b.type="button";b.textContent="YZ";b.title=tr()?"Yerel yapay zek\\u00e2 sohbeti (\\u00e7evrimd\\u0131\\u015f\\u0131)":"Local AI chat (offline)";b.setAttribute("aria-label",b.title);' +
      'b.style.cssText="all:initial;cursor:pointer;min-width:46px;height:46px;padding:0 12px;border-radius:23px;background:#1f3a5f;color:#fff;font:600 14px system-ui,Segoe UI,sans-serif;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.35)";' +
      'b.addEventListener("click",ac);kalkan(h);s.appendChild(b);d.body.appendChild(h)}' +
      'if(d.readyState=="loading")d.addEventListener("DOMContentLoaded",kur);else kur()})();';
    return js;
  }

  async function gzipYap(u) { return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }
  /** Payload tags of one asset: yields strings (base64 chunks ≤ ~22 M characters; the caller hands them straight to a Blob/stream). */
  async function* yukParcalari(ad, blob, o) {
    if (!/^[\w.\-\/]+$/.test(ad)) throw Hata(T('Geçersiz varlık adı: ', 'Invalid asset name: ') + ad, 'ad');
    var CH = o.parcaBoyu || PARCA, n = Math.max(1, Math.ceil(blob.size / CH));
    // gzip: only when it pays off. The first 1 MiB is tried first; with less than 5% gain (GGUF/ONNX weights, .gz) the asset is not compressed at all.
    var gz = o.gz !== false && typeof CompressionStream === 'function' && blob.size > 256 && !/\.(gz|tgz|zip|png|jpe?g|webp|br|zst|xz|7z)$/i.test(ad);
    if (gz) { var orn = await oku(blob, 0, 1 << 20); gz = (await gzipYap(orn)).length < orn.length * 0.95; orn = null; }
    for (var i = 0; i < n; i++) {
      var u = await oku(blob, i * CH, (i + 1) * CH), sha = await sha256(u), sik = false;   // SHA-256 is always the digest of the RAW block
      if (gz) { var z = await gzipYap(u); if (z.length < u.length * 0.95) { u = z; sik = true; } z = null; }
      // data-len = stored bytes (what base64 decodes to); with data-gz the decoded data is gzip and, once inflated, its digest must match data-sha256
      yield LT + 'div hidden data-bp="' + attr(ad) + '" data-i="' + i + '" data-len="' + u.length + '" data-sha256="' + sha + '"' +
        (i === 0 ? ' data-total="' + blob.size + '" data-chunks="' + n + '"' : '') + (sik ? ' data-gz' : '') + '>' + YORUM_AC;
      yield b64(u);
      yield YORUM_KAPA + LT + '/div>' + (o.kanca ? SC_AC + '>' + o.kanca + SC_KAPA : '') + '\n';
      u = null;
      if (o.varlikIlerleme) o.varlikIlerleme(ad, Math.min(blob.size, (i + 1) * CH), blob.size);
      await bekle();
    }
  }

  /**
   * The embedding body between the markers. k: {kernelJs, css, manifest, varliklar: Map<name,Blob>}
   * o: {gomulu, mod, sohbetDugmesi, roller, surum, tarih, ascii, kanca, son, parcaBoyu, ilerleme, ev}
   */
  async function* govde(k, o) {
    var uyar = o.uyar || function () {};
    var man = k.manifest || {}, surum = o.surum || man.surum || '0.0.0';
    var js = jsGuvenli(String(k.kernelJs || '').replace(/\s+$/, ''), uyar), css = k.css ? String(k.css) : '';
    if (!js) throw Hata(T('Çekirdek kaynağı boş: gömülecek kod yok.', 'The kernel source is empty: there is no code to embed.'), 'kaynak');
    if (js.indexOf(VIS_IMI) >= 0) uyar('vis-imi', T('Çekirdek kodunda vis-network kaynak haritası imi var; kendi vis-network kaynağını bu imle arayan ev sahibi araçlar yanlış script\'i seçebilir.', 'The kernel code contains the vis-network source-map marker; host tools that look for their own vis-network source by this marker may pick the wrong script.'));
    if (o.ascii) { js = asciiJs(js); css = asciiCss(css); }
    var ayar = { gomucu: GOMUCU_SURUM, surum: surum, mod: o.mod, gomulu: !!o.gomulu, sohbetDugmesi: !!(o.gomulu && o.sohbetDugmesi), roller: Object.keys(man.roller || {}), tarih: o.tarih || '' };
    if (/^(sag|sol)-(alt|ust)$/.test(o.konum || '')) ayar.konum = o.konum;   // preferred corner of the chat button (bottom right when omitted)
    var ekler = (o.gomulu && o.eklentiler) || [];                            // host-specific add-on scripts (written to the settings only when given → otherwise the output stays identical to before)
    if (ekler.length) ayar.eklentiler = ekler.map(function (e) { return { ad: e.ad, surum: e.surum || '' }; });
    if (o.gomulu && o.yamalar && o.yamalar.length) ayar.yamalar = o.yamalar;
    yield IM_BASLA + ' surum=' + surum.replace(/[^\w.+-]/g, '') + ' mod=' + o.mod + (o.gomulu ? ' gomulu=1' : ' bagimsiz=1') + ' gomucu=' + GOMUCU_SURUM + (ayar.tarih ? ' tarih=' + ayar.tarih.replace(/[^\w.:+-]/g, '') : '') + YORUM_KAPA + '\n';
    if (o.gomulu) yield SC_AC + ' type="application/json" data-yz-gomme>' + jsonGuvenli(ayar) + SC_KAPA + '\n';
    yield SC_AC + ' type="application/json" data-yz-manifest>' + jsonGuvenli(man) + SC_KAPA + '\n';
    // If the kernel supplied its own shell (kaynak().bas/son) it is written into the payload index so that the copy can supply it again (core: script[data-yz-yuk]).
    if (!o.gomulu && k.bas != null && k.son != null) yield SC_AC + ' type="application/json" data-yz-yuk>' + jsonGuvenli({ mod: o.mod, yukleme: 'tam', dogrula: true, varliklar: [], kabuk: { bas: k.bas, son: k.son } }) + SC_KAPA + '\n';
    // In embedded mode the style travels in an INERT node (no global CSS may leak into the host page); the UI uses it inside its shadow root.
    if (css && o.gomulu) yield SC_AC + ' type="text/css" data-yz-stil>' + css.replace(RE_SC_KAPA, LT + '\\/$1') + SC_KAPA + '\n';
    yield SC_AC + ' data-yz-cekirdek>';
    yield js;
    yield '\n' + SC_KAPA + '\n';
    for (var q = 0; q < ekler.length; q++) {   // right after the kernel, before the payload nodes: each add-on in its own script (if one throws, the others and the payload are unaffected)
      var ejs = jsGuvenli(String(ekler[q].js).replace(/\s+$/, ''), uyar);
      yield SC_AC + ' data-yz-eklenti="' + attr(ekler[q].ad) + '"' + (ekler[q].surum ? ' data-surum="' + attr(ekler[q].surum) + '"' : '') + '>' + (o.ascii ? asciiJs(ejs) : ejs) + '\n' + SC_KAPA + '\n';
    }
    var adlar = Array.from(k.varliklar ? k.varliklar.keys() : []), toplam = 0, biten = 0;
    adlar.forEach(function (a) { toplam += k.varliklar.get(a).size; });
    for (var i = 0; i < adlar.length; i++) {
      var ad = adlar[i], onceki = biten;
      yield* yukParcalari(ad, k.varliklar.get(ad), { parcaBoyu: o.parcaBoyu, gz: o.gz, kanca: o.kanca === undefined ? VARSAYILAN_KANCA : o.kanca,
        varlikIlerleme: function (a, y, t) { if (o.ilerleme) o.ilerleme({ asama: 'varlik', ad: a, yapilan: onceki + y, toplam: toplam }); } });
      biten += k.varliklar.get(ad).size;
    }
    yield SC_AC + ' data-yz-baslat>' + onyukleyici(ayar, o.son === undefined ? VARSAYILAN_SON : o.son) + SC_KAPA + '\n';
    yield IM_BITIR;
  }

  function varsayilanKabuk(k, o) {
    var surum = o.surum || (k.manifest && k.manifest.surum) || '0.0.0';
    return {
      bas: LT + '!doctype html>\n' + LT + 'html lang="tr">' + LT + 'head>' + LT + 'meta charset="utf-8">\n' +
        LT + 'meta http-equiv="Content-Security-Policy" content="' + CSP + '">\n' +
        LT + 'meta name="viewport" content="width=device-width,initial-scale=1">\n' +
        LT + 'meta name="generator" content="YZ Gomucu ' + GOMUCU_SURUM + '">\n' +
        LT + 'title>YZ Çekirdek v' + htmlMetin(surum) + LT + '/title>\n' +
        (k.css ? LT + 'style data-yz-stil>' + String(k.css).replace(/<\/(style)/gi, LT + '\\/$1') + LT + '/style>\n' : '') +
        LT + '/head>' + LT + 'body>\n',
      son: '\n' + LT + '/body>' + LT + '/html>\n'
    };
  }
  /** Standalone (single-file) kernel HTML. If k.bas / k.son are given, the kernel's own shell is used. */
  async function* bagimsizParcalar(k, o) {
    var kabuk = (k.bas != null && k.son != null) ? { bas: k.bas, son: k.son } : varsayilanKabuk(k, o);
    yield kabuk.bas;
    yield* govde(k, Object.assign({}, o, { gomulu: false, sohbetDugmesi: false }));
    yield kabuk.son;
  }
  async function* gomParcalari(host, k, o, inc) {
    if (inc.kesBas > 0) yield host.slice(0, inc.kesBas);
    yield '\n';
    yield* govde(k, Object.assign({}, o, { gomulu: true, ascii: o.ascii !== undefined ? o.ascii : inc.asciiGerek }));
    yield '\n';
    if (inc.kesBit < host.size) yield host.slice(inc.kesBit);
  }

  // ───────────────────────── host inspection ─────────────────────────
  var RE_BASLA = new RegExp(reKacis(IM_BASLA) + '([^>]{0,300})' + reKacis(YORUM_KAPA), 'g');
  var RE_BITIR = new RegExp(reKacis(IM_BITIR), 'g');
  var RE_BODY = new RegExp(reKacis(LT + '/') + 'body\\s*>', 'gi'), RE_HTML = new RegExp(reKacis(LT + '/') + 'html\\s*>', 'gi');
  var RE_SC_AC_T = new RegExp(reKacis(SC_AC) + '[\\s>/]', 'gi'), RE_SC_KAPA_T = new RegExp(reKacis(LT + '/') + 'script\\s*>', 'gi');
  // A warning is raised only when the host DEFINES the name YZ itself (window.YZ = …, var/let/const/function/class YZ). Mere USES such as
  // "window.YZ.sohbet(…)" or "if (window.YZ)" are not a clash: they used to raise false alarms in tools that call the kernel.
  var RE_YZ = /\b(?:window|self|globalThis|top|parent)\s*(?:\.\s*YZ\b(?![\w$])|\[\s*["']YZ["']\s*\])\s*=(?!=)|\b(?:var|let|const|function|class)\s+YZ\b(?![\w$])/g;
  var RE_CSP = /<meta[^>]{0,200}http-equiv\s*=\s*["']?content-security-policy[^>]{0,2000}>/gi;

  /**
   * Inspects the host HTML without modifying it.
   * → {boyut, bom, kodlama, asciiGerek, onceki:{bas,bit,surum,mod,etiket}|null, konum, konumTuru:'body'|'html'|'son'|'onceki', kesBas, kesBit, yzTanimli, csp, uyarilar:[{kod,mesaj}]}
   */
  async function incele(hostGirdi) {
    var host = blobYap(hostGirdi), N = host.size;
    var r = { boyut: N, bom: null, kodlama: null, asciiGerek: false, onceki: null, konum: -1, konumTuru: '', kesBas: -1, kesBit: -1, yzTanimli: false, csp: null, uyarilar: [] };
    function uyar(kod, mesaj) { r.uyarilar.push({ kod: kod, mesaj: mesaj }); }
    if (!N) throw Hata(T('Dosya boş.', 'The file is empty.'), 'girdi');
    var bas = await oku(host, 0, 65536);
    if (bas[0] === 0xEF && bas[1] === 0xBB && bas[2] === 0xBF) r.bom = 'utf-8';
    else if ((bas[0] === 0xFF && bas[1] === 0xFE) || (bas[0] === 0xFE && bas[1] === 0xFF)) throw Hata(T('UTF-16 kodlu HTML dosyaları desteklenmiyor; dosyayı UTF-8 olarak kaydedip yeniden deneyin.', 'UTF-16 encoded HTML files are not supported; save the file as UTF-8 and try again.'), 'kodlama');
    var basMetin = L1.decode(bas), cm = /<meta[^>]{0,200}charset\s*=\s*["']?\s*([\w-]+)/i.exec(basMetin);
    r.kodlama = cm ? cm[1].toLowerCase() : (r.bom || null);
    if (!/<html[\s>]|<!doctype\s+html|<head[\s>]|<body[\s>]/i.test(basMetin)) uyar('html-degil', T('Dosyanın başı HTML\'e benzemiyor; yine de gömme denenecek.', 'The start of the file does not look like HTML; embedding will be attempted anyway.'));
    if (r.kodlama !== 'utf-8' && r.kodlama !== 'utf8') {
      r.asciiGerek = true;
      uyar('kodlama', T('Dosya kodlaması ' + (r.kodlama || 'belirtilmemiş') + ' (UTF-8 değil): çekirdek ASCII-güvenli (\\uXXXX kaçışlı) biçimde gömülecek.', 'The file encoding is ' + (r.kodlama || 'not declared') + ' (not UTF-8): the kernel will be embedded in ASCII-safe form (\\uXXXX escapes).'));
    }
    // previous embedding
    var ilk = await ilkBul(host, RE_BASLA, 0, N);
    if (ilk) {
      var sonIm = await geriBul(host, RE_BITIR, ilk.i, N);
      if (!sonIm) throw Hata(T('Dosyada yarım kalmış bir YZ gömmesi var (başlangıç imi var, bitiş imi yok). Özgün dosyayla yeniden deneyin.', 'The file contains an incomplete YZ embedding (start marker without an end marker). Try again with the original file.'), 'bozuk-gomme');
      var et = ilk.m[1] || '', a = ilk.i, b = sonIm.i + sonIm.n;
      var once = a > 0 ? (await oku(host, a - 1, a))[0] : 0, sonra = b < N ? (await oku(host, b, b + 1))[0] : 0;
      r.onceki = { bas: a, bit: b, etiket: et.trim(), surum: (/surum=([\w.+-]+)/.exec(et) || [])[1] || null, mod: (/mod=(\w+)/.exec(et) || [])[1] || null, bagimsiz: /bagimsiz=1/.test(et) };
      r.kesBas = once === 10 ? a - 1 : a; r.kesBit = sonra === 10 ? b + 1 : b;
      r.konum = r.kesBas; r.konumTuru = 'onceki';
      uyar('onceki-gomme', T('Dosyada zaten bir YZ gömmesi var (sürüm ' + (r.onceki.surum || '?') + ', ' + (r.onceki.mod || '?') + '); yenisiyle DEĞİŞTİRİLECEK, üst üste binmeyecek.',
        'The file already contains a YZ embedding (version ' + (r.onceki.surum || '?') + ', ' + (MOD_EN[r.onceki.mod] || r.onceki.mod || '?') + '); it will be REPLACED by the new one, not stacked.'));
    }
    // clash scan over the host's own part (a previous embedding's range is skipped)
    var araliklar = r.onceki ? [[0, r.kesBas], [r.kesBit, N]] : [[0, N]], yz = null;
    var RE_HEPSI = new RegExp(RE_YZ.source + '|' + RE_CSP.source, 'gi');
    for (var q = 0; q < araliklar.length; q++) {
      await ileriTara(host, RE_HEPSI, araliklar[q][0], araliklar[q][1], function (i, m) {
        if (/^<meta/i.test(m[0])) { if (!r.csp) r.csp = m[0]; }
        else if (!yz && /YZ/.test(m[0])) yz = { i: i, metin: m[0] };
      }, 2400);
    }
    if (yz) { r.yzTanimli = true; uyar('yz-cakisma', T('Ev sahibi dosya "YZ" adını kendisi tanımlıyor (bayt ' + yz.i + ': ' + yz.metin + '). window.YZ çakışabilir; gömülü kopyayı mutlaka deneyin.', 'The host file defines the name "YZ" itself (byte ' + yz.i + ': ' + yz.metin + '). window.YZ may clash; be sure to try the embedded copy.')); }
    if (r.csp) {
      var c = r.csp.toLowerCase();
      if (!/unsafe-inline/.test(c) || !/blob:/.test(c)) uyar('csp', T('Ev sahibinde sıkı bir Content-Security-Policy var; satır içi çekirdek kodu ya da blob: worker engellenebilir.', 'The host has a strict Content-Security-Policy; the inline kernel code or its blob: workers may be blocked.'));
      else uyar('csp-var', T('Ev sahibinde Content-Security-Policy var; çekirdeğin worker/wasm kullanımı bu politikaya tabi olacak.', 'The host has a Content-Security-Policy; the kernel\'s use of workers and wasm will be subject to it.'));
    }
    if (!r.onceki) {
      async function scriptIcinde(p) { // is position p inside an open script/comment?
        var ac = await geriBul(host, RE_SC_AC_T, 0, p), ka = await geriBul(host, RE_SC_KAPA_T, 0, p);
        return !!(ac && (!ka || ka.i < ac.i));
      }
      var aday = null, sinir = N;
      for (var deneme = 0; deneme < 64; deneme++) { // walk backwards past closing tags that sit inside a script string
        aday = await geriBul(host, RE_BODY, 0, sinir);
        if (!aday || !(await scriptIcinde(aday.i))) break;
        sinir = aday.i; aday = null;
      }
      if (aday) { r.konum = aday.i; r.konumTuru = 'body'; }
      else {
        var h = await geriBul(host, RE_HTML, 0, N);
        if (h && !(await scriptIcinde(h.i))) { r.konum = h.i; r.konumTuru = 'html'; uyar('body-yok', T('Kapanış body etiketi bulunamadı; çekirdek kapanış html etiketinin önüne eklenecek.', 'No closing body tag was found; the kernel will be inserted before the closing html tag.')); }
        else { r.konum = N; r.konumTuru = 'son'; uyar('body-yok', T('Kapanış body/html etiketi bulunamadı; çekirdek dosyanın sonuna eklenecek.', 'No closing body/html tag was found; the kernel will be appended to the end of the file.')); }
      }
      r.kesBas = r.kesBit = r.konum;
    }
    return r;
  }

  // ───────────────────────── output targets ─────────────────────────
  /** Collects the chunk generator into one Blob (large strings are turned into Blobs right away so they do not pile up in JS memory). */
  async function blobaTopla(gen) {
    var parcalar = [];
    for await (var p of gen) parcalar.push(typeof p === 'string' && p.length > 65536 ? new Blob([p]) : p);
    return new Blob(parcalar, { type: 'text/html' });
  }
  /** Streams the chunk generator into a writable target: FileSystemWritableFileStream or {write(x), close(), abort?()}. */
  async function akit(gen, yazici) {
    var n = 0;
    try {
      for await (var p of gen) { await yazici.write(p); n += typeof p === 'string' ? p.length : (p.size != null ? p.size : p.length); }
      await yazici.close();
    } catch (e) { try { if (yazici.abort) await yazici.abort(); } catch (e2) {} throw e; }
    return n;
  }
  /* Blob URL of the previous download. It is released BEFORE a new save starts: when a second full output was built while the previous one
     (hundreds of MB) was still held in the browser's Blob store, the store could fill up and reads failed with "Failed to fetch" (seen in headless Chromium). */
  var acikIndirme = null;
  function oncekiIndirmeyiBirak() {
    var a = acikIndirme; acikIndirme = null;
    if (a) { clearTimeout(a.zamanlayici); try { URL.revokeObjectURL(a.url); } catch (e) {} }
    return !!a;
  }
  function indir(blob, ad) {
    oncekiIndirmeyiBirak();
    var d = kok.document, a = d.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = ad; a.style.display = 'none'; (d.body || d.documentElement).appendChild(a); a.click(); a.remove();
    var kayit = { url: url, zaman: Date.now(), zamanlayici: setTimeout(function () { if (acikIndirme === kayit) oncekiIndirmeyiBirak(); }, 120000) };
    acikIndirme = kayit;
  }
  /** When the browser's Blob store is full, reads/writes fail with these errors (the raw "Failed to fetch" is never shown to the user). */
  function depoDolduMu(e) {
    var m = String((e && e.message) || e || ''), n = (e && e.name) || '';
    return /Failed to fetch|NetworkError|Load failed/i.test(m) || n === 'NotReadableError' || n === 'QuotaExceededError' || /could not be read|not readable|out of memory|allocation failed/i.test(m);
  }
  var bekleMs = function (ms) { return new Promise(function (z) { setTimeout(z, ms); }); };
  /**
   * Runs a job that produces a large output; on a "Blob store full" error it releases the previous output, waits and retries by itself
   * (once per entry of `beklemeler`). If it still fails it throws a user-facing error that says what to do. o.bildir(text): interim status message.
   */
  async function depoyaDayanikli(is, o) {
    o = o || {};
    var beklemeler = o.beklemeler || [3000, 12000, 30000], son = null;
    for (var d = 0; d <= beklemeler.length; d++) {
      try { return await is(d); }
      catch (e) {
        if (!depoDolduMu(e)) throw e;
        son = e;
        if (d === beklemeler.length) break;
        // If we get here the previous download started at least a few seconds ago; its URL is released so that the browser can drop the Blob.
        if (acikIndirme && Date.now() - acikIndirme.zaman > (o.asgariIndirmeMs || 8000)) oncekiIndirmeyiBirak();
        if (o.bildir) { try { o.bildir(T('Tarayıcının geçici belleği dolu (önceki kayıt hâlâ bellekte). ' + Math.round(beklemeler[d] / 1000) + ' sn sonra kendiliğinden yeniden denenecek… (' + (d + 1) + '/' + beklemeler.length + ')', 'The browser\'s temporary storage is full (the previous save is still in memory). Retrying automatically in ' + Math.round(beklemeler[d] / 1000) + ' s… (' + (d + 1) + '/' + beklemeler.length + ')')); } catch (e2) {} }
        await bekleMs(beklemeler[d]);
      }
    }
    throw Hata(T('Dosya üretilemedi: tarayıcının geçici belleği dolu (bir önceki kayıt hâlâ bellekte olabilir). Yaklaşık bir dakika bekleyip yeniden deneyin; düzelmezse sayfayı yenileyin.', 'The file could not be produced: the browser\'s temporary storage is full (the previous save may still be in memory). Wait about a minute and try again; if that does not help, reload the page.'), 'depo-dolu', { neden: String((son && son.message) || son) });
  }
  /**
   * genFab() → chunk generator. With a save picker and an active user gesture it streams straight to disk (not even a Blob is built for a huge file),
   * otherwise it builds a Blob and downloads it. → {yol:'secici'|'indirme'|'iptal'|'yok', blob?, dosyaAdi}
   */
  async function kaydetAkis(genFab, ad, o) {
    o = o || {};
    if (o.kaydet === false) return { yol: 'yok', blob: await blobaTopla(genFab()), dosyaAdi: ad };
    if (o.tutamac) { var w0 = await o.tutamac.createWritable(); await akit(genFab(), w0); return { yol: 'secici', dosyaAdi: o.tutamac.name || ad }; }   // the picker was already opened by the caller
    var ua = kok.navigator && kok.navigator.userActivation;
    if (o.secici !== false && typeof kok.showSaveFilePicker === 'function' && (!ua || ua.isActive)) {
      var tutamac = null;
      try { tutamac = await kok.showSaveFilePicker({ suggestedName: ad, types: [{ description: 'HTML', accept: { 'text/html': ['.html'] } }] }); }
      catch (e) { if (e && e.name === 'AbortError') return { yol: 'iptal', dosyaAdi: ad }; tutamac = null; }
      if (tutamac) { var w = await tutamac.createWritable(); await akit(genFab(), w); return { yol: 'secici', dosyaAdi: tutamac.name || ad }; }
    }
    oncekiIndirmeyiBirak();
    var blob = await blobaTopla(genFab());
    indir(blob, ad);
    return { yol: 'indirme', boyut: blob.size, dosyaAdi: ad, blob: o.blobTut ? blob : undefined };
  }

  // ───────────────────────── kernel adapter ─────────────────────────
  var bag = { cekirdek: null, manifestYerel: null };
  function cek() { return bag.cekirdek || (kok.YZ && kok.YZ._cekirdek) || null; }
  function bagla(o) { if (o && 'cekirdek' in o) bag.cekirdek = o.cekirdek; bag.manifestYerel = null; return G; }
  async function kaynakAl() {
    var c = cek();
    if (!c || typeof c.kaynak !== 'function') throw Hata(T('Çekirdek kaynağına ulaşılamıyor (YZ._cekirdek.kaynak yok); bu kopya kendini çoğaltamaz.', 'The kernel source is not available (no YZ._cekirdek.kaynak); this copy cannot reproduce itself.'), 'cekirdek-yok');
    var k = await c.kaynak();
    if (!k || !k.kernelJs) throw Hata(T('Çekirdek kaynağı boş döndü.', 'The kernel returned an empty source.'), 'kaynak');
    return { kernelJs: k.kernelJs, css: k.css || '', manifest: bag.manifestYerel || k.manifest || {}, bas: k.bas, son: k.son, kanca: k.kanca, sonKanca: k.sonKanca };
  }
  function depo() { var c = cek(); return (c && c.depo) || null; }
  async function manifest() { if (bag.manifestYerel) return kopya(bag.manifestYerel); var c = cek(); var k = c && c.kaynak ? await c.kaynak() : null; return kopya((k && k.manifest) || { surum: '', roller: {} }); }
  async function manifestYaz(m) {
    var c = cek();
    if (c && typeof c.manifestYaz === 'function') { await c.manifestYaz(kopya(m)); bag.manifestYerel = null; return { kalici: true }; }
    bag.manifestYerel = kopya(m); return { kalici: false };
  }
  /** Finds the Blobs for `adlar`: the kernel's in-memory assets first, then the store. → {harita: Map, eksik: [name]} */
  async function varlikTopla(adlar) {
    var c = cek(), bellek = (c && c.varliklar) ? await c.varliklar() : new Map(), d = depo(), harita = new Map(), eksik = [];
    for (var i = 0; i < adlar.length; i++) {
      var ad = adlar[i], b = bellek.get ? bellek.get(ad) : bellek[ad];
      if (!b && d && d.al) { try { b = await d.al(ad); } catch (e) { b = null; } }
      if (b && !(b instanceof Blob)) b = new Blob([b]);
      if (b) harita.set(ad, b); else eksik.push(ad);
    }
    return { harita: harita, eksik: eksik };
  }
  async function mevcutAdlar() {
    var c = cek(), out = [], bellek = (c && c.varliklar) ? await c.varliklar() : new Map(), d = depo();
    Array.from(bellek.keys ? bellek.keys() : Object.keys(bellek)).forEach(function (a) { out.push(a); });
    if (d && d.liste) { try { (await d.liste()).forEach(function (x) { var a = typeof x === 'string' ? x : x.ad; if (out.indexOf(a) < 0) out.push(a); }); } catch (e) {} }
    return out;
  }
  function simdi() { return new Date().toISOString().replace(/\.\d+Z$/, 'Z'); }

  /** k (source) + options → {k: {…, manifest: filtered, varliklar: Map}, eksik, adlar} */
  async function hazirla(k, o) {
    var man = manifestSuz(k.manifest, o.roller), harita = new Map(), eksik = [], adlar = [];
    if (o.mod === 'tam') {
      adlar = o.varliklar ? o.varliklar.slice() : gerekliVarliklar(man, await mevcutAdlar(), o.motorlar);
      var t = await varlikTopla(adlar); harita = t.harita; eksik = t.eksik;
      if (eksik.length && !o.eksikleriAtla) throw Hata(T('Tam gömme için şu varlıklar bulunamadı (ne bellekte ne depoda): ' + eksik.join(', ') + '. Önce "Model ekle" ile yükleyin ya da ince kipi seçin.', 'These assets needed for a full embedding were not found (neither in memory nor in model storage): ' + eksik.join(', ') + '. Add them with "Add a model" first, or choose thin mode.'), 'eksik-varlik', { eksik: eksik });
    } else if (o.mod !== 'ince') throw Hata(T('mod "ince" ya da "tam" olmalı.', 'mod must be "ince" (thin) or "tam" (full).'), 'girdi');
    return { k: { kernelJs: k.kernelJs, css: k.css, manifest: man, varliklar: harita, bas: k.bas, son: k.son }, eksik: eksik, adlar: Array.from(harita.keys()) };
  }

  // ───────────────────────── (1) kendiniKopyala ─────────────────────────
  async function kendiniKopyala(o) {
    o = Object.assign({ mod: 'tam' }, o || {});
    return depoyaDayanikli(function () { return kendiniKopyalaIc(o); }, { bildir: o.durumBildir, beklemeler: o.yenidenDenemeMs });
  }
  async function kendiniKopyalaIc(o) {
    // The user gesture must be consumed BEFORE the long preparation: the picker is opened here, at the very start.
    var ua = kok.navigator && kok.navigator.userActivation, tutamac = null;
    var k0 = await kaynakAl(), surum = (k0.manifest && k0.manifest.surum) || '0.0.0';
    var ad = o.dosyaAdi || ('YZ_Cekirdek_v' + surum + (o.mod === 'ince' ? '_ince' : '') + '.html');
    if (o.kaydet !== false && o.secici !== false && typeof kok.showSaveFilePicker === 'function' && (!ua || ua.isActive)) {
      try { tutamac = await kok.showSaveFilePicker({ suggestedName: ad, types: [{ description: 'HTML', accept: { 'text/html': ['.html'] } }] }); }
      catch (e) { if (e && e.name === 'AbortError') return { yol: 'iptal', dosyaAdi: ad }; tutamac = null; }
    }
    var h = await hazirla(k0, o);
    var go = { mod: o.mod, surum: surum, tarih: o.tarih === undefined ? simdi() : o.tarih, kanca: k0.kanca, son: k0.sonKanca, parcaBoyu: o.parcaBoyu, gz: o.gz, ilerleme: o.ilerleme };
    var fab = function () { return bagimsizParcalar(h.k, go); };
    var sonuc;
    if (tutamac) { var w = await tutamac.createWritable(); var n = await akit(fab(), w); sonuc = { yol: 'secici', dosyaAdi: tutamac.name || ad, yazilan: n }; }
    else sonuc = await kaydetAkis(fab, ad, { kaydet: o.kaydet, secici: false, blobTut: o.blobTut });
    sonuc.mod = o.mod; sonuc.varliklar = h.adlar; sonuc.eksik = h.eksik; sonuc.roller = Object.keys(h.k.manifest.roller || {});
    if (sonuc.blob) sonuc.boyut = sonuc.blob.size; else if (sonuc.yazilan != null && sonuc.boyut == null) sonuc.boyut = null;
    return sonuc;
  }

  // ───────────────────────── (2) gom / cikar ─────────────────────────
  /** Output name: <name>_YZ_<mod>.html (<name>_YZ.html without a mode). The suffix of a previous embedding (_YZ, _YZ_ince, _YZ_tam) does not accumulate; it is replaced by the new one. */
  function cikisAdi(ad, mod) { ad = ad || 'arac.html'; var m = /^(.*?)(\.html?)?$/i.exec(ad); return m[1].replace(/(?:_YZ(?:_(?:ince|tam))?)+$/i, '') + '_YZ' + (mod === 'ince' || mod === 'tam' ? '_' + mod : '') + (m[2] || '.html'); }
  /**
   * Embeds the kernel into the host HTML. hostGirdi: File | Blob | text.
   * o: {mod:'ince'|'tam', sohbetDugmesi, roller, kaydet(false), secici, dosyaAdi, tarih, ascii, kaynak?:{kernelJs,css,manifest}, varliklar?, eksikleriAtla, ilerleme}
   * → {blob?, dosyaAdi, yol, rapor:{…incele…, mod, surum, varliklar, eklenenBayt}}
   */
  async function gom(hostGirdi, o) {
    o = Object.assign({ mod: 'ince', sohbetDugmesi: true, kaydet: false }, o || {});
    return depoyaDayanikli(function () { return gomIc(hostGirdi, o); }, { bildir: o.durumBildir, beklemeler: o.yenidenDenemeMs });
  }
  async function gomIc(hostGirdi, o) {
    var host = blobYap(hostGirdi), inc = await incele(host), ekUy = [];
    var ek = await eklentiUygula(host, inc, o.eklenti, function (kod, mesaj) { ekUy.push({ kod: kod, mesaj: mesaj }); });
    if (ek.host !== host) { var uy0 = inc.uyarilar.filter(function (u) { return u.kod === 'onceki-gomme'; }); host = ek.host; inc = ek.inc; if (!inc.onceki) inc.uyarilar = uy0.concat(inc.uyarilar); }
    inc.uyarilar = inc.uyarilar.concat(ekUy);
    var k0 = o.kaynak ? { kernelJs: o.kaynak.kernelJs, css: o.kaynak.css || '', manifest: o.kaynak.manifest || {}, kanca: o.kaynak.kanca, sonKanca: o.kaynak.sonKanca } : await kaynakAl();
    var h;
    if (o.kaynak && o.kaynak.varliklar) { // CLI / tests: assets were passed in directly
      var man = manifestSuz(k0.manifest, o.roller), har = new Map();
      if (o.mod === 'tam') { var ist = o.varliklar || gerekliVarliklar(man, Array.from(o.kaynak.varliklar.keys()), o.motorlar), eks = []; ist.forEach(function (a) { var b = o.kaynak.varliklar.get(a); if (b) har.set(a, b); else eks.push(a); });
        if (eks.length && !o.eksikleriAtla) throw Hata(T('Tam gömme için şu varlıklar bulunamadı: ', 'These assets needed for a full embedding were not found: ') + eks.join(', '), 'eksik-varlik', { eksik: eks }); }
      h = { k: { kernelJs: k0.kernelJs, css: k0.css, manifest: man, varliklar: har }, eksik: [], adlar: Array.from(har.keys()) };
    } else h = await hazirla(k0, o);
    var surum = (h.k.manifest && h.k.manifest.surum) || '0.0.0';
    var uy = inc.uyarilar, ad = o.dosyaAdi || cikisAdi(ek.adDonustur && hostGirdi && hostGirdi.name ? ek.adDonustur(hostGirdi.name) : hostGirdi && hostGirdi.name, o.mod);
    var go = { mod: o.mod, sohbetDugmesi: o.sohbetDugmesi, konum: o.konum, surum: surum, tarih: o.tarih === undefined ? simdi() : o.tarih, ascii: o.ascii, kanca: k0.kanca, son: k0.sonKanca,
      parcaBoyu: o.parcaBoyu, gz: o.gz, ilerleme: o.ilerleme, uyar: function (kod, mesaj) { if (!uy.some(function (u) { return u.kod === kod; })) uy.push({ kod: kod, mesaj: mesaj }); } };
    if (ek.ekler.length) go.eklentiler = ek.ekler;
    if (ek.yamalar) go.yamalar = ek.yamalar;
    var sonuc = await kaydetAkis(function () { return gomParcalari(host, h.k, go, inc); }, ad, { kaydet: o.kaydet, secici: o.secici, blobTut: o.blobTut, tutamac: o.tutamac });
    var cikanBoyut = sonuc.blob ? sonuc.blob.size : sonuc.boyut;
    sonuc.rapor = Object.assign({}, inc, { mod: o.mod, surum: surum, varliklar: h.adlar, roller: Object.keys(h.k.manifest.roller || {}), sohbetDugmesi: !!o.sohbetDugmesi,
      eklentiler: ek.ekler.map(function (e) { return { ad: e.ad, surum: e.surum }; }), yamalar: ek.yamalar ? ek.yamalar.length : 0,
      boyut: cikanBoyut == null ? null : cikanBoyut, eklenenBayt: cikanBoyut != null ? cikanBoyut - (inc.boyut - (inc.kesBit - inc.kesBas)) : null });
    return sonuc;
  }
  /** Removes the embedding; {degisti:false} if there is none. The resulting bytes equal the file as it was before embedding. */
  async function cikar(hostGirdi, o) {
    o = Object.assign({ kaydet: false }, o || {});
    var host = blobYap(hostGirdi), inc = await incele(host);
    if (!inc.onceki) return { degisti: false, blob: host, rapor: inc };
    var blob = await ozguneDon(host, inc);   // the embedding is removed + add-on patches (if any) are reverted
    var ad = o.dosyaAdi || (hostGirdi && hostGirdi.name ? hostGirdi.name.replace(/(?:_YZ(?:_(?:ince|tam))?)+(\.html?)$/i, '$1') : 'arac.html');
    if (o.kaydet) indir(blob, ad);
    return { degisti: true, blob: blob, dosyaAdi: ad, rapor: inc };
  }

  // ───────────────────────── (3) modelYukle ─────────────────────────
  function slug(s) { return String(s).toLowerCase().replace(/\.(gguf|onnx)$/i, '').replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'model'; }
  /** Turns a file/folder name into a safe asset-name segment (for names with spaces and Turkish letters). */
  function guvenliAd(s) { return String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\u0131/g, 'i').replace(/[^\w.\-]+/g, '_').replace(/^\.+/, '_') || '_'; }
  function guvenliYol(s) { return String(s).split('/').filter(Boolean).map(guvenliAd).join('/'); }
  /** Reads scalar/string metadata from the GGUF header (first 8 MiB; large arrays are skipped). → {gecerli, surum, tur:'llm'|'mmproj'|'lora', mimari, ad, n_ctx, anahtarlar} */
  async function ggufOku(blob) {
    var u = await oku(blob, 0, Math.min(blob.size, 8 << 20)), dv = new DataView(u.buffer, u.byteOffset, u.length), p = 0, kv = {}, out = { gecerli: false };
    if (u.length < 24 || u[0] !== 0x47 || u[1] !== 0x47 || u[2] !== 0x55 || u[3] !== 0x46) return out;
    out.gecerli = true; out.surum = dv.getUint32(4, true);
    var td = new TextDecoder();
    function u64() { var v = Number(dv.getBigUint64(p, true)); p += 8; return v; }
    function str() { var n = u64(); if (p + n > u.length) throw 0; var s = n <= 4096 ? td.decode(u.subarray(p, p + n)) : null; p += n; return s; }
    var BOY = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8];
    function deger(t) {
      var v;
      switch (t) {
        case 0: v = dv.getUint8(p); break; case 1: v = dv.getInt8(p); break; case 2: v = dv.getUint16(p, true); break; case 3: v = dv.getInt16(p, true); break;
        case 4: v = dv.getUint32(p, true); break; case 5: v = dv.getInt32(p, true); break; case 6: v = dv.getFloat32(p, true); break; case 7: v = !!dv.getUint8(p); break;
        case 8: return str();
        case 9: var at = dv.getUint32(p, true); p += 4; var n = u64(); if (at === 8) { for (var i = 0; i < n; i++) str(); } else if (at === 9 || !BOY[at]) throw 0; else p += n * BOY[at]; if (p > u.length) throw 0; return undefined;
        case 10: v = Number(dv.getBigUint64(p, true)); break; case 11: v = Number(dv.getBigInt64(p, true)); break; case 12: v = dv.getFloat64(p, true); break;
        default: throw 0;
      }
      p += BOY[t]; return v;
    }
    try {
      p = 8; u64(); var nkv = u64();
      for (var i = 0; i < nkv && i < 5000; i++) { var key = str(), t = dv.getUint32(p, true); p += 4; var v = deger(t); if (key && v !== undefined && v !== null) kv[key] = v; }
    } catch (e) { out.kismi = true; }
    var mim = kv['general.architecture'] || null, gt = String(kv['general.type'] || '').toLowerCase();
    out.mimari = mim; out.ad = kv['general.name'] || null;
    out.n_ctx = mim && kv[mim + '.context_length'] ? kv[mim + '.context_length'] : null;
    var anah = Object.keys(kv);
    out.tur = (gt === 'adapter' || kv['adapter.type']) ? 'lora' : (mim === 'clip' || gt === 'mmproj' || gt === 'projector' || anah.some(function (a) { return a.indexOf('clip.') === 0; })) ? 'mmproj' : 'llm';
    out.anahtarlar = anah.length;
    return out;
  }
  function dosyaListe(girdi) {
    var arr = [];
    if (!girdi) return arr;
    if (girdi instanceof Blob) girdi = [girdi];
    for (var i = 0; i < girdi.length; i++) {
      var x = girdi[i], f = x && x.dosya ? x.dosya : x, yol = (x && x.yol) || (f && f.webkitRelativePath) || (f && f.name) || ('dosya' + i);
      arr.push({ dosya: f, yol: String(yol).replace(/\\/g, '/').replace(/^\/+/, '') });
    }
    return arr;
  }
  /**
   * Analyses the selected files by type (does NOT write to the store).
   * → {kalemler:[{ad, dosya, boyut}], oneriler:[{rol, tanim|yama, aciklama}], uyarilar:[message]}
   */
  async function modelCozumle(girdi, o) {
    o = o || {};
    var liste = dosyaListe(girdi), kalemler = [], oneriler = [], uyarilar = [], klasor = {};
    for (var i = 0; i < liste.length; i++) {
      var L = liste[i], taban = L.yol.split('/').pop(), m;
      if (/\.gguf$/i.test(taban)) {
        var g = await ggufOku(L.dosya);
        if (!g.gecerli) { uyarilar.push(taban + T(': GGUF imzası yok, atlandı.', ': no GGUF signature, skipped.')); continue; }
        var id = o.id || slug(taban.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '')), ad = 'm/' + id + '/' + guvenliAd(taban);
        kalemler.push({ ad: ad, dosya: L.dosya, boyut: L.dosya.size });
        if (g.tur === 'llm') {
          var onc = oneriler.filter(function (x) { return x.rol === 'llm' && x.tanim && x.tanim.id === id; })[0];
          if (onc) { onc.tanim.dosyalar = (onc.tanim.dosyalar || [onc.tanim.dosya]).concat(ad).sort(); onc.tanim.dosya = onc.tanim.dosyalar[0]; }
          else oneriler.push({ rol: 'llm', tanim: { id: id, dosya: ad, mmproj: null, n_ctx: Math.min(g.n_ctx || 4096, 4096), sablon: 'gguf', lora: null },
            aciklama: T('Dil modeli (GGUF', 'Language model (GGUF') + (g.mimari ? ', ' + g.mimari : '') + (g.n_ctx ? T(', eğitim bağlamı ', ', training context ') + g.n_ctx : '') + ')' });
        } else if (g.tur === 'mmproj') oneriler.push({ rol: 'llm', yama: { mmproj: ad }, aciklama: T('Görsel projektör (mmproj) — llm rolüne eklenir', 'Vision projector (mmproj) — added to the llm role') });
        else oneriler.push({ rol: 'llm', yama: { lora: ad }, aciklama: T('LoRA adaptörü — llm rolüne eklenir', 'LoRA adapter — added to the llm role') });
      } else if ((m = /^([\w-]+)\.traineddata(\.gz)?$/i.exec(taban))) {
        var ta = 'm/tess/' + guvenliAd(taban);
        kalemler.push({ ad: ta, dosya: L.dosya, boyut: L.dosya.size });
        oneriler.push({ rol: 'ocr', ekle: { dil: m[1], dosya: ta }, aciklama: T('OCR dil verisi: ', 'OCR language data: ') + m[1] });
      } else {
        var par = L.yol.split('/'), kok2 = par.length > 1 ? par[0] : '', ic = par.length > 1 ? par.slice(1).join('/') : L.yol;
        if (/(^|\/)\.[^\/]+$|(^|\/)(README\.md|\.gitattributes|LICENSE)$/i.test(L.yol)) continue;
        (klasor[kok2] = klasor[kok2] || []).push({ ic: ic, dosya: L.dosya });
      }
    }
    var kokler = Object.keys(klasor);
    for (var q = 0; q < kokler.length; q++) {
      var ds = klasor[kokler[q]], adlar = ds.map(function (d) { return d.ic; });
      var onnx = adlar.filter(function (a) { return /\.onnx$/i.test(a); }), st = adlar.filter(function (a) { return /\.(safetensors|npy)$/i.test(a); });
      if (!onnx.length && !st.length) { uyarilar.push((kokler[q] || T('Seçilen dosyalar', 'Selected files')) + T(': tanınan bir model dosyası yok (.gguf, .onnx, .safetensors, .traineddata); atlandı.', ': no recognised model file (.gguf, .onnx, .safetensors, .traineddata); skipped.')); continue; }
      var mid = o.id || slug(kokler[q] || adlar.filter(function (a) { return /\.(onnx|safetensors)$/i.test(a); })[0].split('/').pop().replace(/\.\w+$/, ''));
      var yollar = ds.map(function (d) { var a = 'm/' + mid + '/' + guvenliYol(d.ic); kalemler.push({ ad: a, dosya: d.dosya, boyut: d.dosya.size }); return a; }).sort();
      var cfg = null, cd = ds.filter(function (d) { return d.ic === 'config.json'; })[0];
      if (cd) { try { cfg = JSON.parse(await cd.dosya.text()); } catch (e) { uyarilar.push(mid + T('/config.json okunamadı.', '/config.json could not be read.')); } }
      var boyut = cfg && (cfg.hidden_size || cfg.hidden_dim || cfg.d_model || cfg.dim || cfg.projection_dim) || null;
      var tok = adlar.some(function (a) { return /(^|\/)(tokenizer\.json|vocab\.txt|sentencepiece\.bpe\.model|spiece\.model)$/i.test(a); });
      var goruntu = adlar.some(function (a) { return /(^|\/)preprocessor_config\.json$/i.test(a); }) && !tok;
      if (onnx.length > 1) uyarilar.push(mid + ': ' + onnx.length + T(' ayrı .onnx dosyası var (', ' separate .onnx files (') + onnx.join(', ') + T('); yalnız kullanılacak olanı (q8 önerilir) bırakmak dosyayı küçültür.', '); keeping only the one that will be used (q8 is recommended) makes the file smaller.'));
      if (goruntu) oneriler.push({ rol: 'imgEmbed', tanim: { id: mid, tur: 'onnx', dosyalar: yollar, boyut: boyut }, aciklama: T('Görüntü gömme modeli (ONNX)', 'Image embedding model (ONNX)') });
      else oneriler.push({ rol: 'embed', tanim: { id: mid, tur: onnx.length ? 'onnx' : 'statik', dosyalar: yollar, boyut: boyut, onek: { sorgu: '', belge: '' } },
        aciklama: T('Metin gömme modeli (', 'Text embedding model (') + (onnx.length ? 'ONNX' : T('statik', 'static')) + ')' + (boyut ? '' : T(' — boyut config.json\'dan okunamadı, elle girin', ' — the dimension could not be read from config.json; enter it by hand')) });
    }
    return { kalemler: kalemler, oneriler: oneriler, uyarilar: uyarilar };
  }
  function oneriUygula(man, on) {
    man.roller = man.roller || {};
    if (on.tanim) man.roller[on.rol] = on.tanim;
    else if (on.yama) { if (!man.roller[on.rol]) return T('Önce bir dil modeli (llm) tanımlanmalı; ' + on.aciklama + ' rolsüz kaldı.', 'A language model (llm) has to be defined first; ' + on.aciklama + ' was left without a role.'); Object.assign(man.roller[on.rol], on.yama); }
    else if (on.ekle) {
      var r = man.roller[on.rol] = man.roller[on.rol] || { diller: [], dosyalar: [] };
      r.diller = r.diller || []; r.dosyalar = r.dosyalar || [];
      if (r.diller.indexOf(on.ekle.dil) < 0) r.diller.push(on.ekle.dil);
      r.dosyalar = r.dosyalar.filter(function (d) { return d.replace(/\.gz$/, '') !== on.ekle.dosya.replace(/\.gz$/, ''); }).concat(on.ekle.dosya);
    }
    return null;
  }
  /**
   * Puts model files selected from disk into the store and (unless rolAta === false) updates the manifest roles.
   * → {eklenen:[{ad,boyut}], oneriler, uyarilar, manifest, kalici}
   */
  async function modelYukle(girdi, o) {
    o = o || {};
    var d = depo();
    if (!d || typeof d.koy !== 'function') throw Hata(T('Model deposu bu kopyada kullanılamıyor (YZ._cekirdek.depo yok).', 'Model storage cannot be used in this copy (no YZ._cekirdek.depo).'), 'depo-yok');
    var c = await modelCozumle(girdi, o);
    if (!c.kalemler.length) throw Hata(T('Seçilen dosyalarda tanınan bir model yok. ', 'No recognised model among the selected files. ') + c.uyarilar.join(' '), 'model-yok');
    var toplam = 0, biten = 0; c.kalemler.forEach(function (k) { toplam += k.boyut; });
    for (var i = 0; i < c.kalemler.length; i++) {
      var k = c.kalemler[i];
      if (o.ilerleme) o.ilerleme({ asama: 'depo', ad: k.ad, yapilan: biten, toplam: toplam });
      await d.koy(k.ad, k.dosya, { ilerleme: (function (once, ad) { return function (b) { if (o.ilerleme) o.ilerleme({ asama: 'depo', ad: ad, yapilan: once + b, toplam: toplam }); }; })(biten, k.ad) });
      biten += k.boyut;
    }
    if (o.ilerleme) o.ilerleme({ asama: 'depo', ad: '', yapilan: toplam, toplam: toplam });
    var man = await manifest(), kalici = null;
    if (o.rolAta !== false) {
      c.oneriler.forEach(function (on) { var h = oneriUygula(man, on); if (h) c.uyarilar.push(h); });
      kalici = (await manifestYaz(man)).kalici;
      if (!kalici) c.uyarilar.push(T('Rol değişiklikleri yalnız bu oturumda geçerli (çekirdek kalıcı manifest yazmayı desteklemiyor); "Tek dosya olarak kaydet" ile kalıcılaştırın.', 'The role changes apply to this session only (the kernel does not support writing a permanent manifest); make them permanent with "Save as a single file".'));
    }
    return { eklenen: c.kalemler.map(function (k) { return { ad: k.ad, boyut: k.boyut }; }), oneriler: c.oneriler, uyarilar: c.uyarilar, manifest: man, kalici: kalici };
  }
  async function rolAyarla(rol, tanim) {
    var man = await manifest(); man.roller = man.roller || {};
    if (tanim == null) delete man.roller[rol]; else man.roller[rol] = kopya(tanim);
    var r = await manifestYaz(man);
    return { manifest: man, kalici: r.kalici };
  }
  async function depoListe() {
    var d = depo(), c = cek(), out = [], gor = {};
    var bellek = (c && c.varliklar) ? await c.varliklar() : new Map();
    Array.from(bellek.keys ? bellek.keys() : []).forEach(function (a) { gor[a] = 1; out.push({ ad: a, boyut: bellek.get(a).size, yer: 'gömülü' }); });
    if (d && d.liste) (await d.liste()).forEach(function (x) {
      var a = typeof x === 'string' ? x : x.ad;
      if (gor[a] === 1) { out.filter(function (y) { return y.ad === a; })[0].yer = 'gömülü+depo'; gor[a] = 2; }
      else if (!gor[a]) { gor[a] = 3; out.push({ ad: a, boyut: typeof x === 'string' ? null : x.boyut, yer: 'depo' }); }   // older versions of the same name collapse into one row
    });
    return out.sort(function (a, b) { return a.ad < b.ad ? -1 : 1; });
  }
  async function depoSil(ad) { var d = depo(); if (!d || !d.sil) throw Hata(T('Depodan silme desteklenmiyor.', 'Deleting from model storage is not supported.'), 'depo-yok'); await d.sil(ad); }

  // ───────────────────────── panel (Embed tab) ─────────────────────────
  /** Number in the interface language's format (tr: 1.234,5 · en: 1,234.5). */
  function trSayi(x, o) { var en = dil() === 'en'; try { return x.toLocaleString(en ? 'en-US' : 'tr-TR', { minimumFractionDigits: o, maximumFractionDigits: o }); } catch (e) { return en ? x.toFixed(o) : x.toFixed(o).replace('.', ','); } }
  function boyutYaz(n) { if (n == null) return '?'; if (n < 1000) return n + T(' bayt', n === 1 ? ' byte' : ' bytes'); if (n < 1e6) return trSayi(n / 1e3, 1) + ' KB'; if (n < 1e9) return trSayi(n / 1e6, 1) + ' MB'; return trSayi(n / 1e9, 2) + ' GB'; }
  /* Module-level label tables: [Turkish, English] pairs resolved at render time (cift), so a language switch needs no reload. */
  function cift(p) { return typeof p === 'string' ? p : p[dil() === 'en' ? 1 : 0]; }
  var ROL_AD = { llm: ['Dil modeli', 'Language model'], embed: ['Metin gömme', 'Text embeddings'], imgEmbed: ['Görüntü gömme', 'Image embeddings'], ocr: ['Metin okuma (OCR)', 'Text recognition (OCR)'] };
  function rolAd(r) { return ROL_AD[r] ? cift(ROL_AD[r]) : r; }
  var YER_AD = { 'gömülü': ['bu dosyada', 'in this file'], depo: ['tarayıcı deposunda', 'in browser storage'], bellek: ['bellekte (geçici)', 'in memory (temporary)'], 'gömülü+depo': ['gömülü+depo', 'in this file + browser storage'] };
  function yerAd(y) { return YER_AD[y] ? cift(YER_AD[y]) : y; }
  var DOSYALAR_ALAN = ['Dosyalar (satır başına bir varlık)', 'Files (one asset per line)'];
  var ROL_ALAN = {
    llm: [['id', ['Kimlik', 'Id'], 'metin'], ['dosya', ['Model dosyası (GGUF)', 'Model file (GGUF)'], 'varlik'], ['mmproj', ['Görsel projektör (mmproj)', 'Vision projector (mmproj)'], 'varlik?'], ['lora', ['LoRA adaptörü', 'LoRA adapter'], 'varlik?'], ['n_ctx', ['Bağlam (n_ctx)', 'Context (n_ctx)'], 'sayi'], ['sablon', ['Sohbet şablonu', 'Chat template'], 'metin']],
    embed: [['id', ['Kimlik', 'Id'], 'metin'], ['tur', ['Tür', 'Type'], 'secim:onnx,statik'], ['dosyalar', DOSYALAR_ALAN, 'liste'], ['boyut', ['Vektör boyutu', 'Vector dimension'], 'sayi'], ['onek.sorgu', ['Sorgu öneki (e5 için: "query: ")', 'Query prefix (for e5: "query: ")'], 'metin'], ['onek.belge', ['Belge öneki (e5 için: "passage: ")', 'Document prefix (for e5: "passage: ")'], 'metin']],
    imgEmbed: [['id', ['Kimlik', 'Id'], 'metin'], ['tur', ['Tür', 'Type'], 'secim:onnx'], ['dosyalar', DOSYALAR_ALAN, 'liste'], ['boyut', ['Vektör boyutu', 'Vector dimension'], 'sayi']],
    ocr: [['diller', ['Diller (virgülle)', 'Languages (comma-separated)'], 'virgul'], ['dosyalar', DOSYALAR_ALAN, 'liste']]
  };
  var PANEL_CSS = ':host{display:block;color:var(--metin,inherit);font:inherit;line-height:1.45;text-align:left}' +
    '*{box-sizing:border-box;font:inherit;color:inherit}[hidden]{display:none!important}' +
    'section{border:1px solid var(--cizgi,rgba(128,128,128,.35));border-radius:8px;padding:14px 16px;margin:0 0 14px;background:var(--yuzey,transparent);box-shadow:var(--golge,none)}' +
    'h3{margin:0 0 4px;font-size:16px;font-weight:600}p{margin:0 0 10px;color:var(--soluk,inherit);font-size:13px}label{display:inline-flex;gap:6px;align-items:center;margin:0 14px 6px 0}' +
    'input[type=radio],input[type=checkbox]{accent-color:var(--vurgu,#1d4f7c);width:15px;height:15px;margin:0}' +
    'button{display:inline-flex;align-items:center;gap:6px;cursor:pointer;height:32px;padding:0 12px;border-radius:6px;border:1px solid var(--cizgi,rgba(128,128,128,.5));background:var(--yuzey,rgba(128,128,128,.12));white-space:nowrap}' +
    'button:hover:not(:disabled){background:var(--yuzey2,rgba(128,128,128,.2))}button.ana{background:var(--vurgu,#1d4f7c);color:var(--vurgu-metin,#fff);border-color:var(--vurgu,#1d4f7c);font-weight:600}' +
    'button.ana:hover:not(:disabled){background:var(--vurgu2,#173f63)}button.kucuk{height:26px;padding:0 8px;font-size:12px}' +
    'button:disabled{opacity:.5;cursor:default}:focus-visible{outline:2px solid var(--vurgu,#1d4f7c);outline-offset:1px}' +
    'input[type=text],input[type=number],select,textarea{min-height:32px;padding:5px 9px;border-radius:6px;border:1px solid var(--cizgi,rgba(128,128,128,.5));background:var(--yuzey,transparent);min-width:0}' +
    'textarea{width:100%;min-height:54px;font:12px ui-monospace,Consolas,monospace}.sat{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}' +
    '.dosya-ad{font-size:13px;color:var(--soluk,inherit);overflow-wrap:anywhere}' +
    '.not{font-size:13px;padding:8px 12px;border-radius:6px;background:var(--uyari-zemin,#fbf0d6);color:var(--uyari,#8a5a00);margin:6px 0}' +
    '.durum{font-size:13px;margin-top:8px;white-space:pre-wrap}.hata{color:var(--kotu,#b3261e)}.uyari{color:var(--uyari,#9a6700)}.tamam{color:var(--iyi,#1a7f37)}' +
    'progress{width:100%;height:8px;margin-top:8px;accent-color:var(--vurgu,#1d4f7c)}table{border-collapse:collapse;width:100%;font-size:12.5px;margin:8px 0}td,th{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid var(--cizgi2,rgba(128,128,128,.2))}' +
    'th{font-weight:600;color:var(--soluk,inherit)}td.sayi{white-space:nowrap;font-variant-numeric:tabular-nums}' +
    'td.ad{font-family:ui-monospace,Consolas,monospace;word-break:break-all}fieldset{border:1px solid var(--cizgi,rgba(128,128,128,.3));border-radius:6px;margin:8px 0;padding:8px 10px}legend{font-weight:600;padding:0 6px}' +
    'details{margin-top:10px}summary{cursor:pointer;font-weight:600;padding:4px 0}' +
    '.alan{display:grid;grid-template-columns:minmax(120px,220px) 1fr;gap:6px 10px;align-items:center;margin:4px 0}.alan>span{font-size:13px;color:var(--soluk,inherit)}.alan>*:last-child{width:100%}small{color:var(--soluk,inherit);font-size:12px}';

  function panel(kapsayici) {
    var d = kok.document;
    if (!kapsayici) throw Hata(T('panel(kapsayici): bir öğe verin.', 'panel(kapsayici): pass an element.'), 'girdi');
    var ev = d.createElement('div'); ev.setAttribute('data-yz-gomucu', ''); ev.setAttribute('lang', dil());
    var kokDom = ev.attachShadow({ mode: 'open' });
    function el(t, ozl, cocuk) { var e = d.createElement(t); if (ozl) for (var k in ozl) { if (k === 'metin') e.textContent = ozl[k]; else if (k === 'sinif') e.className = ozl[k]; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), ozl[k]); else if (k in e && k !== 'list') e[k] = ozl[k]; else e.setAttribute(k, ozl[k]); } (cocuk || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? d.createTextNode(c) : c); }); return e; }
    var st = el('style', { metin: PANEL_CSS }); kokDom.appendChild(st);
    // keyboard shortcuts must not leak to the host (embedded use)
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { ev.addEventListener(t, function (e) { e.stopPropagation(); }); });

    function durumKutusu() { var k = el('div', { sinif: 'durum', role: 'status' }), pr = el('progress', { max: 1, value: 0, hidden: true }); return { kutu: k, pr: pr, yaz: function (m, s) { k.className = 'durum ' + (s || ''); k.textContent = m; }, ilerle: function (p) { pr.hidden = false; pr.max = p.toplam || 1; pr.value = p.yapilan || 0; k.className = 'durum'; k.textContent = (p.asama === 'depo' ? T('Depoya yazılıyor', 'Writing to model storage') : T('Varlıklar ekleniyor', 'Adding assets')) + ': ' + boyutYaz(p.yapilan) + ' / ' + boyutYaz(p.toplam) + (p.ad ? ' — ' + p.ad : ''); }, bitir: function () { pr.hidden = true; } }; }
    function rolKutulari(ad) { var sar = el('span', { 'data-rol-kutulari': ad }); return { el: sar, doldur: function (man) { sar.textContent = ''; Object.keys((man && man.roller) || {}).forEach(function (r) { sar.appendChild(el('label', null, [el('input', { type: 'checkbox', checked: true, value: r }), rolAd(r)])); }); if (!sar.firstChild) sar.appendChild(el('small', { metin: T('Manifestte tanımlı rol yok (yalnız çekirdek kodu gömülür).', 'The manifest defines no role (only the kernel code is embedded).') })); }, secili: function () { return Array.prototype.filter.call(sar.querySelectorAll('input'), function (i) { return i.checked; }).map(function (i) { return i.value; }); } }; }
    function modSec(ad, vars) { var s = el('span'); [['tam', T('Tam (modeller dosyanın içinde)', 'Full (models inside the file)')], ['ince', T('İnce (modeller depodan gelir)', 'Thin (models come from model storage)')]].forEach(function (m) { s.appendChild(el('label', null, [el('input', { type: 'radio', name: ad, value: m[0], checked: m[0] === vars }), m[1]])); }); return { el: s, deger: function () { return s.querySelector('input:checked').value; } }; }
    /* a localised button + the selected file's name instead of the native file input (whose label follows the browser language); the input stays hidden (tests drive it with setInputFiles) */
    function dosyaDugmesi(girdi, metin, bos) {
      var ad = el('span', { sinif: 'dosya-ad', metin: bos || T('Dosya seçilmedi', 'No file chosen') });
      girdi.hidden = true;
      girdi.addEventListener('change', function () { var f = girdi.files || []; ad.textContent = !f.length ? (bos || T('Dosya seçilmedi', 'No file chosen')) : f.length === 1 ? f[0].name : f.length + T(' dosya seçildi', ' files chosen'); });
      return el('span', { sinif: 'sat' }, [el('button', { type: 'button', metin: metin, onclick: function () { girdi.click(); } }), ad, girdi]);
    }
    /* when "İnce" (thin) is selected: say plainly where the output will and will not work */
    function inceNotu(mod, metin) {
      var n = el('div', { sinif: 'not', 'data-is': 'ince-notu', hidden: true, metin: metin });
      function g() { n.hidden = mod.deger() !== 'ince'; }
      mod.el.addEventListener('change', g); g();
      return n;
    }
    function uyarilariYaz(rapor) { return (rapor.uyarilar || []).map(function (u) { return '• ' + (u.mesaj || u); }).join('\n'); }

    // 0) add a language model (split model pack) — hidden when the language model is inside the file and the vision add-on is present too
    try { paketPanel(kokDom, { kuruluysaGizle: true }); paketDinleyenler.push(function () { if (ev.isConnected) yenile(); }); } catch (e) {}

    // 1) save itself
    var k1 = durumKutusu(), mod1 = modSec('yzm1', 'tam'), rol1 = rolKutulari('kopya');
    var dug1 = el('button', { sinif: 'ana', type: 'button', 'data-is': 'kopyala', metin: T('Tek dosya olarak kaydet', 'Save as a single file'), onclick: async function () {
      dug1.disabled = true; k1.yaz(T('Hazırlanıyor…', 'Preparing…'));
      try {
        var r = await kendiniKopyala({ mod: mod1.deger(), roller: rol1.secili(), ilerleme: k1.ilerle, durumBildir: function (t) { k1.yaz(t, 'uyari'); } });
        k1.bitir();
        if (r.yol === 'iptal') k1.yaz(T('Kaydetme iptal edildi.', 'Saving was cancelled.')); else k1.yaz(T('Kaydedildi: ', 'Saved: ') + r.dosyaAdi + (r.boyut ? ' (' + boyutYaz(r.boyut) + ')' : '') + ' — ' + (r.varliklar.length ? r.varliklar.length + T(' varlık gömülü', r.varliklar.length === 1 ? ' asset embedded' : ' assets embedded') : T('ince kopya, varlık gömülmedi', 'thin copy, no assets embedded')), 'tamam');
      } catch (e) { k1.bitir(); k1.yaz(e.message || String(e), 'hata'); }
      dug1.disabled = false;
    } });
    kokDom.appendChild(el('section', { 'data-bolum': 'kopya' }, [el('h3', { metin: T('Bu çekirdeği tek dosya olarak kaydet', 'Save this kernel as a single file') }),
      el('p', { metin: T('Çalışan çekirdeğin bir kopyasını üretir. "Tam" kopya modelleri de içerir ve başka bilgisayara tek dosya olarak taşınabilir; "ince" kopya küçüktür, modelleri bu tarayıcının model deposundan alır.',
        'Produces a copy of the running kernel. A "full" copy contains the models too and can be moved to another computer as one file; a "thin" copy is small and takes the models from this browser\'s model storage.') }),
      el('div', { sinif: 'sat' }, [mod1.el]), inceNotu(mod1, T('İnce kopya model içermez: yalnız, modelleri bu tarayıcının model deposunda bulunan bilgisayarda çalışır. Başka bilgisayara götürecekseniz "Tam" seçin.',
        'A thin copy contains no models: it works only on a computer whose browser has the models in its model storage. Choose "Full" if you are taking it to another computer.')),
      el('div', { sinif: 'sat' }, [el('small', { metin: T('Kopyaya girecek yetenekler:', 'Capabilities to include in the copy:') }), rol1.el]), el('div', { sinif: 'sat' }, [dug1]), k1.pr, k1.kutu]));

    // 2) embed into another tool
    var k2 = durumKutusu(), mod2 = modSec('yzm2', 'tam'), rol2 = rolKutulari('gom');
    var konum2 = el('select', { 'data-is': 'dugme-konumu', 'aria-label': T('Sohbet düğmesinin köşesi', 'Corner of the chat button') }, [['sag-alt', T('sağ alt köşe', 'bottom right corner')], ['sol-alt', T('sol alt köşe', 'bottom left corner')], ['sag-ust', T('sağ üst köşe', 'top right corner')], ['sol-ust', T('sol üst köşe', 'top left corner')]].map(function (k) { return el('option', { value: k[0], metin: k[1] }); }));
    var dosya2 = el('input', { type: 'file', accept: '.html,.htm,text/html', 'data-is': 'ev-dosya' });
    var sohbet2 = el('input', { type: 'checkbox', checked: true, 'data-is': 'sohbet-dugmesi' });
    /* registered add-on(s) for a recognised tool: filled in when a file is selected */
    var ek2 = el('div', { sinif: 'sat', 'data-is': 'eklentiler', hidden: true });
    function ekSecili() { return Array.prototype.filter.call(ek2.querySelectorAll('input'), function (i) { return i.checked; }).map(function (i) { return i.value; }); }
    async function ekDoldur(f, i) {
      ek2.textContent = ''; ek2.hidden = true;
      var l = []; try { l = await eklentiTani(f, i); } catch (e) { l = []; }
      if (!l.length) return;
      ek2.appendChild(el('small', { metin: T('Bu araç tanındı; ona özel eklenti de eklensin:', 'This tool was recognised; also add its own add-on:') }));
      l.forEach(function (e) { ek2.appendChild(el('label', { title: e.aciklama || '' }, [el('input', { type: 'checkbox', checked: true, value: e.ad }), (e.baslik || e.ad) + (e.surum ? ' ' + e.surum : '')])); });
      if (l.some(function (e) { return (e.yamalar || []).length; })) ek2.appendChild(el('small', { metin: T('Eklenti, aracın görünen sürüm yazısını da günceller (doğrulanmış metin yaması; "Gömmeyi sök" geri alır).', 'The add-on also updates the tool\'s visible version text (a verified text patch; "Remove embedding" reverts it).') }));
      ek2.hidden = false;
    }
    async function gomCalistir(sok) {
      var f = dosya2.files && dosya2.files[0];
      if (!f) { k2.yaz(T('Önce bir HTML dosyası seçin.', 'Choose an HTML file first.'), 'uyari'); return; }
      dug2.disabled = dug2b.disabled = true; k2.yaz(T('Dosya inceleniyor…', 'Inspecting the file…'));
      try {
        if (sok) { var c = await cikar(f, { kaydet: true }); k2.yaz(c.degisti ? T('Gömme söküldü, özgün dosya indirildi: ', 'The embedding was removed and the original file downloaded: ') + c.dosyaAdi : T('Bu dosyada YZ gömmesi yok.', 'This file contains no YZ embedding.'), c.degisti ? 'tamam' : 'uyari'); }
        else {
          var r = await gom(f, { mod: mod2.deger(), sohbetDugmesi: sohbet2.checked, konum: konum2.value === 'sag-alt' ? undefined : konum2.value, roller: rol2.secili(), eklenti: ekSecili().length ? ekSecili() : undefined, kaydet: true, ilerleme: k2.ilerle, durumBildir: function (t) { k2.yaz(t, 'uyari'); } });
          k2.bitir();
          var u = uyarilariYaz(r.rapor);
          if (r.yol === 'iptal') k2.yaz(T('Kaydetme iptal edildi.', 'Saving was cancelled.'));
          else k2.yaz(T('Gömüldü: ', 'Embedded: ') + r.dosyaAdi + (r.rapor.boyut != null ? ' (' + boyutYaz(r.rapor.boyut) + ')' : '') + T(' — sürüm ' + r.rapor.surum + ', ' + r.rapor.mod + ' kip. Özgün dosyaya dokunulmadı.', ' — version ' + r.rapor.surum + ', ' + modAd(r.rapor.mod) + ' mode. The original file was not touched.') +
            (r.rapor.eklentiler && r.rapor.eklentiler.length ? T('\nEklenti: ', '\nAdd-on: ') + r.rapor.eklentiler.map(function (e) { return e.ad + (e.surum ? ' ' + e.surum : ''); }).join(', ') + (r.rapor.yamalar ? ' (' + r.rapor.yamalar + T(' metin yaması)', r.rapor.yamalar === 1 ? ' text patch)' : ' text patches)') : '') : '') +
            (r.rapor.mod === 'ince' ? T('\nİnce kip: bu dosya, modelleri açıldığı tarayıcının model deposunda arar; depo boşsa yapay zekâ işlevleri çalışmaz.', '\nThin mode: this file looks for the models in the model storage of the browser it is opened in; if the storage is empty, the AI functions do not work.') : '') + (u ? T('\nUyarılar:\n', '\nWarnings:\n') + u : ''), u ? 'uyari' : 'tamam');
        }
      } catch (e) { k2.bitir(); k2.yaz(e.message || String(e), 'hata'); }
      dug2.disabled = dug2b.disabled = false;
    }
    var dug2 = el('button', { sinif: 'ana', type: 'button', 'data-is': 'gom', metin: T('Göm ve kaydet', 'Embed and save'), onclick: function () { gomCalistir(false); } });
    var dug2b = el('button', { type: 'button', 'data-is': 'cikar', metin: T('Gömmeyi sök', 'Remove embedding'), onclick: function () { gomCalistir(true); } });
    dosya2.addEventListener('change', async function () {
      var f = dosya2.files && dosya2.files[0]; if (!f) return;
      try { var i = await incele(f); await ekDoldur(f, i); k2.yaz(f.name + ' — ' + boyutYaz(f.size) + T(', kodlama ', ', encoding ') + (i.kodlama || T('belirtilmemiş', 'not declared')) + (i.onceki ? T(', mevcut gömme: sürüm ', ', existing embedding: version ') + (i.onceki.surum || '?') : T(', gömme yok', ', no embedding')) + (i.uyarilar.length ? '\n' + uyarilariYaz(i) : ''), i.uyarilar.length ? 'uyari' : ''); }
      catch (e) { k2.yaz(e.message || String(e), 'hata'); }
    });
    kokDom.appendChild(el('section', { 'data-bolum': 'gom' }, [el('h3', { metin: T('Çekirdeği başka bir HTML aracına göm', 'Embed the kernel into another HTML tool') }),
      el('p', { metin: T('Tek dosyalık başka bir aracı seçin; çekirdek, dosyanın sonuna (kapanış body etiketinin önüne) eklenir. Aracın kendi içeriği bayt bayt aynı kalır; yeniden gömme öncekinin yerine geçer. Çıktı ayrı bir dosya olarak kaydedilir.',
        'Choose another single-file tool; the kernel is added at the end of the file (before the closing body tag). The tool\'s own content stays byte-for-byte the same; embedding again replaces the previous embedding. The output is saved as a separate file.') }),
      dosyaDugmesi(dosya2, T('HTML dosyası seç…', 'Choose an HTML file…')), el('div', { sinif: 'sat' }, [mod2.el]),
      inceNotu(mod2, T('İnce kip: çıktı dosyası model içermez; yalnız, modelleri model deposunda bulunan tarayıcıda çalışır (depo boşsa sohbet ve diğer yapay zekâ işlevleri hata verir). Dosyayı başkasına verecekseniz "Tam" seçin.',
        'Thin mode: the output file contains no models; it works only in a browser that has the models in its model storage (with an empty storage, chat and the other AI functions fail). Choose "Full" if you are giving the file to someone else.')),
      el('div', { sinif: 'sat' }, [el('label', null, [sohbet2, T('Köşeye sohbet düğmesi ekle', 'Add a chat button in the corner')]), el('label', null, [T('Düğmenin yeri: ', 'Button position: '), konum2]), el('small', { metin: T('Aracın kendi düğmesiyle çakışırsa düğme kendiliğinden boş bir yere kayar.', 'If it collides with one of the tool\'s own buttons, the button moves to a free spot by itself.') })]), ek2,
      el('div', { sinif: 'sat' }, [el('small', { metin: T('Gömülecek yetenekler:', 'Capabilities to embed:') }), rol2.el]), el('div', { sinif: 'sat' }, [dug2, dug2b]), k2.pr, k2.kutu]));

    // 3) add a model + roles
    var k3 = durumKutusu(), tablo = el('div', { 'data-is': 'depo-tablo' }), roller = el('div', { 'data-is': 'roller' });
    async function yukle(fl) {
      if (!fl || !fl.length) return;
      k3.yaz(T('Dosyalar inceleniyor…', 'Inspecting the files…'));
      try {
        var r = await modelYukle(fl, { ilerleme: k3.ilerle }); k3.bitir();
        k3.yaz(r.eklenen.length + T(' dosya depoya eklendi (', r.eklenen.length === 1 ? ' file was added to model storage (' : ' files were added to model storage (') + boyutYaz(r.eklenen.reduce(function (a, b) { return a + b.boyut; }, 0)) + ').\n' + r.oneriler.map(function (o) { return '• ' + o.aciklama; }).join('\n') + (r.uyarilar.length ? T('\nUyarılar:\n', '\nWarnings:\n') + r.uyarilar.map(function (u) { return '• ' + u; }).join('\n') : ''), r.uyarilar.length ? 'uyari' : 'tamam');
      } catch (e) { k3.bitir(); k3.yaz(e.message || String(e), 'hata'); }
      await yenile();
    }
    var dosya3 = el('input', { type: 'file', multiple: true, accept: '.gguf,.traineddata,.gz,.onnx,.json,.txt,.safetensors,.model', 'data-is': 'model-dosya', onchange: function () { yukle(dosya3.files).then(function () { dosya3.value = ''; }); } });
    var klasor3 = el('input', { type: 'file', multiple: true, 'data-is': 'model-klasor', onchange: function () { yukle(klasor3.files).then(function () { klasor3.value = ''; }); } });
    klasor3.setAttribute('webkitdirectory', '');
    function alanDeger(o, yol) { return yol.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
    function alanYaz(o, yol, v) { var p = yol.split('.'), s = p.pop(); p.forEach(function (k) { o = o[k] = (o[k] && typeof o[k] === 'object') ? o[k] : {}; }); o[s] = v; }
    function rolFormu(rol, tanim, adlar) {
      var girdiler = [], fs = el('fieldset', { 'data-rol': rol }, [el('legend', { metin: rolAd(rol) })]);
      (ROL_ALAN[rol] || []).forEach(function (a) {
        var v = alanDeger(tanim, a[0]), g;
        if (a[2] === 'varlik' || a[2] === 'varlik?') { g = el('select'); if (a[2] === 'varlik?') g.appendChild(el('option', { value: '', metin: T('(yok)', '(none)') })); var sec = adlar.filter(function (x) { return /\.gguf$/i.test(x); }); if (v && sec.indexOf(v) < 0) sec.unshift(v); sec.forEach(function (x) { g.appendChild(el('option', { value: x, metin: x })); }); g.value = v || ''; }
        else if (a[2].indexOf('secim:') === 0) { g = el('select'); a[2].slice(6).split(',').forEach(function (x) { g.appendChild(el('option', { value: x, metin: x })); }); g.value = v || a[2].slice(6).split(',')[0]; }
        else if (a[2] === 'liste') g = el('textarea', { value: (v || []).join('\n'), spellcheck: false });
        else if (a[2] === 'virgul') g = el('input', { type: 'text', value: (v || []).join(', ') });
        else if (a[2] === 'sayi') g = el('input', { type: 'number', value: v == null ? '' : v, min: 1 });
        else g = el('input', { type: 'text', value: v == null ? '' : v });
        g.setAttribute('data-alan', a[0]); girdiler.push([a, g]);
        fs.appendChild(el('label', { sinif: 'alan' }, [el('span', { metin: cift(a[1]) }), g]));
      });
      var bilinmeyen = !ROL_ALAN[rol], ham = bilinmeyen ? el('textarea', { value: JSON.stringify(tanim, null, 1), 'data-alan': '*' }) : null;
      if (ham) fs.appendChild(ham);
      fs.appendChild(el('div', { sinif: 'sat' }, [
        el('button', { type: 'button', 'data-is': 'rol-kaydet', metin: T('Rolü kaydet', 'Save role'), onclick: async function () {
          try {
            var yeni = bilinmeyen ? JSON.parse(ham.value) : kopya(tanim);
            girdiler.forEach(function (p) { var a = p[0], g = p[1], t = a[2], v = g.value;
              if (t === 'liste') v = v.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
              else if (t === 'virgul') v = v.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
              else if (t === 'sayi') v = v === '' ? null : Number(v);
              else if (t === 'varlik?') v = v || null;
              alanYaz(yeni, a[0], v); });
            if (rol === 'llm' && !yeni.dosya) throw Hata(T('Dil modeli için bir GGUF dosyası seçin.', 'Choose a GGUF file for the language model.'), 'form');
            var r = await rolAyarla(rol, yeni);
            k3.yaz(T(rolAd(rol) + ' rolü kaydedildi.', 'The ' + rolAd(rol) + ' role was saved.') + (r.kalici ? '' : T(' (Yalnız bu oturum için; kalıcı olması için tek dosya olarak kaydedin.)', ' (For this session only; save as a single file to make it permanent.)')), 'tamam'); await yenile();
          } catch (e) { k3.yaz(e.message || String(e), 'hata'); }
        } }),
        el('button', { type: 'button', 'data-is': 'rol-kapat', metin: T('Rolü kapat', 'Turn role off'), onclick: async function () { await rolAyarla(rol, null); k3.yaz(T(rolAd(rol) + ' rolü kapatıldı (dosyaları depoda duruyor).', 'The ' + rolAd(rol) + ' role was turned off (its files stay in model storage).'), 'tamam'); await yenile(); } })]));
      return fs;
    }
    var yeniRol = el('select', { 'data-is': 'yeni-rol' });
    var yeniDug = el('button', { type: 'button', metin: T('Rol ekle', 'Add role'), onclick: async function () {
      var r = yeniRol.value; if (!r) return;
      var bos = { llm: { id: '', dosya: '', mmproj: null, n_ctx: 4096, sablon: 'gguf', lora: null }, embed: { id: '', tur: 'onnx', dosyalar: [], boyut: null, onek: { sorgu: '', belge: '' } }, imgEmbed: { id: '', tur: 'onnx', dosyalar: [], boyut: null }, ocr: { diller: [], dosyalar: [] } }[r];
      roller.appendChild(rolFormu(r, bos, (await depoListe()).map(function (x) { return x.ad; })));
    } });
    async function yenile() {
      var man, liste;
      try { man = await manifest(); } catch (e) { man = { roller: {} }; }
      try { liste = await depoListe(); } catch (e) { liste = []; }
      rol1.doldur(man); rol2.doldur(man);
      tablo.textContent = '';
      if (!liste.length) tablo.appendChild(el('small', { metin: T('Henüz model dosyası yok.', 'No model files yet.') }));
      else { var kullanilan = gerekliVarliklar(man, liste.map(function (x) { return x.ad; }));
        var t = el('table', null, [el('tr', null, [el('th', { metin: T('Dosya', 'File') }), el('th', { metin: T('Boyut', 'Size') }), el('th', { metin: T('Nerede', 'Where') }), el('th', { metin: T('Kullanım', 'Use') }), el('th')])]);
        liste.forEach(function (x) { t.appendChild(el('tr', null, [el('td', { sinif: 'ad', metin: x.ad }), el('td', { sinif: 'sayi', metin: boyutYaz(x.boyut) }), el('td', { metin: yerAd(x.yer) }), el('td', { metin: kullanilan.indexOf(x.ad) >= 0 ? T('bir yetenek kullanıyor', 'used by a capability') : T('kullanılmıyor', 'not used') }),
          el('td', null, [x.yer !== 'gömülü' && depo() && depo().sil ? el('button', { type: 'button', sinif: 'kucuk', metin: T('Sil', 'Delete'), title: T('Depodan sil', 'Delete from model storage'), onclick: async function () { try { await depoSil(x.ad); } catch (e) { k3.yaz(e.message, 'hata'); } await yenile(); } }) : null])])); });
        tablo.appendChild(t); }
      roller.textContent = '';
      var adlar = liste.map(function (x) { return x.ad; });
      Object.keys(man.roller || {}).forEach(function (r) { roller.appendChild(rolFormu(r, man.roller[r], adlar)); });
      yeniRol.textContent = ''; Object.keys(ROL_AD).filter(function (r) { return !(man.roller || {})[r]; }).forEach(function (r) { yeniRol.appendChild(el('option', { value: r, metin: rolAd(r) })); });
      yeniRol.hidden = yeniDug.hidden = !yeniRol.firstChild;
    }
    kokDom.appendChild(el('section', { 'data-bolum': 'model' }, [el('h3', { metin: T('Model ekle ve rolleri düzenle', 'Add a model and edit the roles') }),
      el('p', { metin: T('Diskten model dosyası seçin: GGUF (dil modeli, mmproj, LoRA), ONNX model klasörü (metin/görüntü gömme) ya da Tesseract .traineddata. Dosyalar bu tarayıcının model deposuna kopyalanır; hiçbir yere gönderilmez.',
        'Choose model files from disk: GGUF (language model, mmproj, LoRA), an ONNX model folder (text/image embeddings) or Tesseract .traineddata. The files are copied into this browser\'s model storage; they are not sent anywhere.') }),
      el('div', { sinif: 'sat' }, [dosyaDugmesi(dosya3, T('Model dosyası seç…', 'Choose model files…'), ' '), dosyaDugmesi(klasor3, T('ONNX model klasörü seç…', 'Choose an ONNX model folder…'), ' ')]), k3.pr, k3.kutu, tablo,
      el('details', { 'data-is': 'gelismis' }, [el('summary', { metin: T('Gelişmiş: yetenek (rol) ayarları', 'Advanced: capability (role) settings') }),
        el('p', { metin: T('Her yeteneğin hangi model dosyalarını kullandığını gösterir. Model dosyası eklediğinizde uygun yetenek kendiliğinden ayarlanır; buradaki alanları yalnız ne yaptığınızı biliyorsanız değiştirin.',
          'Shows which model files each capability uses. When you add a model file, the matching capability is set up by itself; change the fields here only if you know what you are doing.') }),
        roller, el('div', { sinif: 'sat' }, [yeniRol, yeniDug])])]));

    kapsayici.appendChild(ev);
    var hazir = yenile();
    return { el: ev, kok: kokDom, yenile: yenile, hazir: hazir, kaldir: function () { ev.remove(); } };
  }

  // ───────────────────────── (4) model pack: model files delivered in parts (….yzpaket.json + .p1 + .p2 …) ─────────────────────────
  // Because the delivery channel limits the size of a single file, the language model arrives as plain byte slices (producer: paket-cli.mjs).
  // paketCozumle: matches the selected files with the parts listed in the definition file (by SIZE, not by name; a renamed file is recognised too).
  // paketEkle: verifies the SHA-256 of every part as a stream (4 MiB slices; the file is never pulled into JS memory), joins the parts into one
  //            Blob (the Blob only references the files), writes it to the store, compares the store digest (yz16) with the definition and enables the role at once.
  // tekDosyaKaydet: kendiniKopyala in a standalone kernel; in a kernel embedded in a tool, a full re-embedding into the tool's file (selected by the user).
  var SHA_K = new Int32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  /** Incremental SHA-256 (crypto.subtle wants all the data at once; a file of hundreds of MB has to be hashed slice by slice). → {guncelle(u8), bitir() → hex} */
  function sha256Baslat() {
    var h0 = 0x6a09e667 | 0, h1 = 0xbb67ae85 | 0, h2 = 0x3c6ef372 | 0, h3 = 0xa54ff53a | 0, h4 = 0x510e527f | 0, h5 = 0x9b05688c | 0, h6 = 0x1f83d9ab | 0, h7 = 0x5be0cd19 | 0;
    var w = new Int32Array(64), art = new Uint8Array(64), artN = 0, toplam = 0;
    function blok(d, p) {
      var a = h0, b = h1, c = h2, e2 = h3, e = h4, f = h5, g = h6, h = h7, i, t1, t2, x, y;
      for (i = 0; i < 16; i++, p += 4) w[i] = (d[p] << 24) | (d[p + 1] << 16) | (d[p + 2] << 8) | d[p + 3];
      for (i = 16; i < 64; i++) {
        x = w[i - 15]; y = w[i - 2];
        w[i] = (w[i - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + w[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
      }
      for (i = 0; i < 64; i++) {
        t1 = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
        t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (e2 + t1) | 0; e2 = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + e2) | 0; h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    function guncelle(d) {
      var p = 0, n = d.length; toplam += n;
      if (artN) { var al = Math.min(64 - artN, n); art.set(d.subarray(0, al), artN); artN += al; p = al; if (artN < 64) return; blok(art, 0); artN = 0; }
      for (; p + 64 <= n; p += 64) blok(d, p);
      if (p < n) { art.set(d.subarray(p), 0); artN = n - p; }
    }
    function bitir() {
      var bit = toplam * 8, son = new Uint8Array(artN < 56 ? 64 : 128), dv;
      son.set(art.subarray(0, artN)); son[artN] = 0x80; dv = new DataView(son.buffer);
      dv.setUint32(son.length - 8, Math.floor(bit / 4294967296)); dv.setUint32(son.length - 4, bit >>> 0);
      blok(son, 0); if (son.length === 128) blok(son, 64);
      var o = new DataView(new ArrayBuffer(32));
      [h0, h1, h2, h3, h4, h5, h6, h7].forEach(function (v, i) { o.setInt32(i * 4, v); });
      return onalti(o.buffer);
    }
    return { guncelle: guncelle, bitir: bitir };
  }
  /** SHA-256 of a Blob in 4 MiB slices (only one slice is in JS memory at a time). ilerleme(bytesDone, total) */
  async function sha256Akis(blob, ilerleme) {
    var s = sha256Baslat(), D = 4 << 20;
    for (var p = 0; p < blob.size; p += D) { s.guncelle(await oku(blob, p, p + D)); if (ilerleme) ilerleme(Math.min(blob.size, p + D), blob.size); }
    return s.bitir();
  }

  var PAKET_DEPO_ON = 'yzpaket/';
  function paketGecerli(p) {
    if (!p || p.yzpaket !== 1 || typeof p.ad !== 'string' || typeof p.rol !== 'string' || !p.tanim || typeof p.tanim !== 'object' || !Array.isArray(p.kalemler) || !p.kalemler.length) return false;
    return p.kalemler.every(function (k) {
      return k && /^m\/[\w.\-\/]+$/.test(k.varlik || '') && typeof k.boyut === 'number' && Array.isArray(k.parcalar) && k.parcalar.length > 0 &&
        k.parcalar.every(function (q) { return q && typeof q.ad === 'string' && typeof q.boyut === 'number' && /^[0-9a-f]{64}$/.test(q.sha256 || ''); }) &&
        k.parcalar.reduce(function (a, q) { return a + q.boyut; }, 0) === k.boyut;
    });
  }
  function adSade(s) { return String(s).toLowerCase().replace(/\s*\(\d+\)(?=(\.[\w]+)*$)/, '').replace(/\s+/g, ''); }
  /**
   * Matches the selected files with a model pack (does NOT read the files; only the definition file is parsed).
   * → {paket, tanimDosya, ev (the .html among the selection), kalemler:[{kalem, durum:'tam'|'eksik'|'yok', parcalar:[{parca, dosya|null}]}],
   *    taninmayan:[File], sorunlar:[{kod, mesaj, engel}], hazir}
   */
  async function paketCozumle(girdi, o) {
    o = o || {};
    var liste = dosyaListe(girdi), tanimlar = [], diger = [], r = { paket: null, tanimDosya: null, ev: null, kalemler: [], taninmayan: [], sorunlar: [], hazir: false };
    function sorun(kod, mesaj, engel) { r.sorunlar.push({ kod: kod, mesaj: mesaj, engel: engel !== false }); }
    for (var i = 0; i < liste.length; i++) {
      var f = liste[i].dosya, taban = liste[i].yol.split('/').pop();
      if (/\.json$/i.test(taban) && f.size <= (1 << 20)) {
        var p = null; try { p = JSON.parse(await f.text()); } catch (e) { p = null; }
        if (paketGecerli(p)) tanimlar.push({ dosya: f, paket: p });
        else if (/yzpaket/i.test(taban) || (p && p.yzpaket)) sorun('tanim-bozuk', taban + T(': paket tanım dosyası okunamadı ya da bozuk. Dosyayı yeniden indirin.', ': the package definition file could not be read or is damaged. Download the file again.'));
        else diger.push(f);
      } else if (/\.html?$/i.test(taban)) { if (!r.ev) r.ev = f; }
      else diger.push(f);
    }
    if (!tanimlar.length && o.paket && paketGecerli(o.paket)) tanimlar.push({ dosya: null, paket: o.paket });
    if (!tanimlar.length) {
      r.taninmayan = diger;
      if (!r.sorunlar.length) sorun('tanim-yok', T('Paket tanım dosyası seçilmedi. Uzantısı “.yzpaket.json” olan dosyayı parçalarla (.p1, .p2) BİRLİKTE seçin', 'No package definition file was chosen. Choose the file ending in “.yzpaket.json” TOGETHER with the parts (.p1, .p2)') + (diger.length ? T(' (seçilen: ', ' (chosen: ') + diger.slice(0, 4).map(function (x) { return x.name; }).join(', ') + ').' : '.'));
      return r;
    }
    var ilk = tanimlar[0].paket, imza = JSON.stringify(ilk.kalemler);
    if (tanimlar.some(function (t) { return JSON.stringify(t.paket.kalemler) !== imza; })) { sorun('cok-tanim', T('Birbirinden farklı birden çok paket tanım dosyası seçildi (', 'Several different package definition files were chosen (') + tanimlar.map(function (t) { return t.dosya ? t.dosya.name : t.paket.ad; }).join(', ') + T('). Tek bir paketin dosyalarını seçin.', '). Choose the files of one package only.')); return r; }
    r.paket = ilk; r.tanimDosya = tanimlar[0].dosya;
    var kullanilan = [];
    function bos(f) { return kullanilan.indexOf(f) < 0; }
    ilk.kalemler.forEach(function (k) {
      var es = k.parcalar.map(function (q) {
        var aday = diger.filter(function (f) { return bos(f) && f.size === q.boyut; });
        var f = aday.filter(function (x) { return adSade(x.name) === adSade(q.ad); })[0] || aday[0] || null;
        if (f) kullanilan.push(f);
        return { parca: q, dosya: f };
      });
      es.forEach(function (e) {   // a file whose name matches but whose size does not: partially downloaded
        if (e.dosya) return;
        var y = diger.filter(function (f) { return bos(f) && adSade(f.name) === adSade(e.parca.ad); })[0];
        if (y) { kullanilan.push(y); e.yanlis = y; sorun('boyut', y.name + T(': dosya eksik ya da yarım inmiş (' + trSayi(y.size, 0) + ' bayt; olması gereken ' + trSayi(e.parca.boyut, 0) + ' bayt). Bu dosyayı yeniden indirin.', ': the file is incomplete or only partly downloaded (' + trSayi(y.size, 0) + ' bytes; it should be ' + trSayi(e.parca.boyut, 0) + ' bytes). Download this file again.')); }
      });
      var n = es.filter(function (e) { return e.dosya; }).length;
      r.kalemler.push({ kalem: k, durum: n === es.length ? 'tam' : n || es.some(function (e) { return e.yanlis; }) ? 'eksik' : 'yok', parcalar: es });
    });
    r.taninmayan = diger.filter(bos);
    r.taninmayan.forEach(function (f) { sorun('taninmayan', f.name + T(': bu pakete ait bir dosya değil (boyutu hiçbir parçayla aynı değil); yok sayıldı.', ': not a file of this package (its size matches none of the parts); ignored.'), false); });
    r.kalemler.forEach(function (c) {
      if (c.durum === 'eksik') c.parcalar.forEach(function (e) { if (!e.dosya && !e.yanlis) sorun('eksik', eksikParca(e.parca)); });
    });
    return r;
  }
  function eksikParca(parca, kisa) { return T('Eksik parça: ', 'Missing part: ') + parca.ad + ' (' + boyutYaz(parca.boyut) + ').' + (kisa ? '' : T(' Bu dosyayı da seçin.', ' Choose this file too.')); }
  /** Title of a pack in the interface language (the definition file may carry baslik_en next to baslik). */
  function paketBaslik(p) { return (dil() === 'en' && p.baslik_en) || p.baslik || p.ad; }
  /** Is the pack's mandatory item usable right now (role defined + its file in this file / in memory / in the store)? */
  async function paketKurulu(p, man) {
    var rol = man && man.roller && man.roller[p.rol], ana = p.kalemler.filter(function (k) { return k.zorunlu !== false; });
    if (!rol) return false;
    var adlar = await mevcutAdlar();
    return ana.every(function (k) { return rolVarliklari(rol).indexOf(k.varlik) >= 0 && adlar.indexOf(k.varlik) >= 0; });
  }
  var paketDinleyenler = [];
  function paketDuyur() { paketDinleyenler.slice().forEach(function (fn) { try { fn(); } catch (e) {} }); }
  /**
   * Verifies a model pack, joins it, puts it into the store and enables the role.
   * girdi: FileList | File[] (definition + parts, in any order)  or o.cozum = a paketCozumle result.
   * o.ilerleme({asama:'dogrula'|'depo', ad, yapilan, toplam})
   * → {paket, rol, eklenen:[{ad, boyut, yer:'depo'|'bellek'}], gorsel, uyarilar, manifest, sureMs:{dogrula, depo}}
   * Error codes: paket-tanim, paket-eksik, paket-bozuk, depo-yok (messages are user-facing text; e.sorunlar has the details).
   */
  async function paketEkle(girdi, o) {
    o = o || {};
    var c = o.cozum || await paketCozumle(girdi, o), p = c.paket, engel = c.sorunlar.filter(function (s) { return s.engel; });
    if (!p) throw Hata(engel.map(function (s) { return s.mesaj; }).join('\n') || T('Paket tanım dosyası bulunamadı.', 'No package definition file was found.'), 'paket-tanim', { sorunlar: c.sorunlar });
    var motor = ROL_MOTOR[p.rol] || p.rol;
    if ((await mevcutAdlar()).indexOf('rt/' + motor + '/worker.js') < 0) throw Hata(T('Bu dosyada dil modeli motoru (çalışma zamanı) yok; dil modeli bu dosyaya eklenemez. Dil modelsiz “Hafif” dosyalardan birini kullanın.', 'This file has no language-model engine (runtime); a language model cannot be added to it. Use one of the “Hafif” (Light) files, which ship without a language model.'), 'motor-yok');
    var man = await manifest(), kurulu = await paketKurulu(p, man);
    var is = c.kalemler.filter(function (k) { return k.durum === 'tam'; });
    var anaEksik = c.kalemler.filter(function (k) { return k.kalem.zorunlu !== false && k.durum !== 'tam'; });
    if (anaEksik.length && !kurulu) {
      anaEksik.forEach(function (k) { if (k.durum === 'yok') k.parcalar.forEach(function (e) { engel.push({ kod: 'eksik', mesaj: eksikParca(e.parca), engel: true }); }); });
    }
    if (engel.length) throw Hata(engel.map(function (s) { return s.mesaj; }).join('\n'), engel.some(function (s) { return s.kod === 'boyut'; }) ? 'paket-bozuk' : 'paket-eksik', { sorunlar: c.sorunlar.concat(engel.filter(function (s) { return c.sorunlar.indexOf(s) < 0; })) });
    if (!is.length) throw Hata(T('Seçilen dosyalar arasında bu paketin hiçbir parçası yok. Tanım dosyasıyla birlikte parçaları (', 'None of this package\'s parts is among the chosen files. Choose the parts (') + p.kalemler[0].parcalar.map(function (q) { return q.ad; }).join(', ') + T(') seçin.', ') together with the definition file.'), 'paket-eksik', { sorunlar: c.sorunlar });
    var d = depo(), uyarilar = c.sorunlar.filter(function (s) { return !s.engel; }).map(function (s) { return s.mesaj; }), t0 = Date.now(), toplam = 0, biten = 0;
    is.forEach(function (k) { toplam += k.kalem.boyut; });
    // 1) part digests
    for (var i = 0; i < is.length; i++) for (var j = 0; j < is[i].parcalar.length; j++) {
      var e = is[i].parcalar[j], once = biten;
      var sha = await sha256Akis(e.dosya, function (b) { if (o.ilerleme) o.ilerleme({ asama: 'dogrula', ad: e.dosya.name, yapilan: once + b, toplam: toplam }); });
      if (sha !== e.parca.sha256) throw Hata(e.dosya.name + T(': içerik bozuk (SHA-256 özeti tutmuyor; beklenen ' + e.parca.sha256.slice(0, 12) + '…, bulunan ' + sha.slice(0, 12) + '…). Bu dosya indirilirken bozulmuş; yeniden indirip tekrar seçin.', ': the content is damaged (SHA-256 mismatch; expected ' + e.parca.sha256.slice(0, 12) + '…, found ' + sha.slice(0, 12) + '…). This file was corrupted while downloading; download it again and choose it once more.'), 'paket-bozuk', { dosya: e.dosya, parca: e.parca.ad });
      biten += e.parca.boyut;
    }
    var t1 = Date.now(), eklenen = [];
    // 2) join (the Blob only references the files; no data is copied) + write to the store + digest of the whole
    biten = 0;
    for (var q = 0; q < is.length; q++) {
      var k = is[q].kalem, blob = new Blob(is[q].parcalar.map(function (x) { return x.dosya; }), { type: 'application/octet-stream' }), yer = 'depo', onc = biten;
      if (blob.size !== k.boyut) throw Hata(k.varlik + T(': birleştirilen boyut tutmuyor.', ': the joined size does not match.'), 'paket-bozuk');
      try {
        if (!d || typeof d.koy !== 'function') throw Hata(T('Model deposu bu kopyada kullanılamıyor.', 'Model storage cannot be used in this copy.'), 'depo-yok');
        var kayit = await d.koy(k.varlik, blob, { ilerleme: (function (onc2, ad) { return function (b) { if (o.ilerleme) o.ilerleme({ asama: 'depo', ad: ad, yapilan: onc2 + b, toplam: toplam }); }; })(onc, k.varlik) });
        if (k.ozet && kayit && kayit.ozet && kayit.ozet !== k.ozet) {
          try { await d.sil(k.varlik, { ozet: kayit.ozet }); } catch (e3) {}
          throw Hata(k.varlik + T(': birleştirilen dosyanın özeti tanımdakiyle aynı değil; parçalar yanlış sırada ya da başka bir pakete ait. Dosyaları yeniden indirin.', ': the digest of the joined file differs from the one in the definition; the parts are in the wrong order or belong to another package. Download the files again.'), 'paket-bozuk');
        }
      } catch (e2) {
        if (e2 && e2.kod === 'paket-bozuk') throw e2;
        var v = kok.YZ && kok.YZ.varlik;
        if (!v || typeof v.ekle !== 'function') throw e2;
        v.ekle(k.varlik, blob); yer = 'bellek';   // no store / store full: the Blob is read from the files for as long as this page stays open
        uyarilar.push(T('Tarayıcının model deposuna yazılamadı (' + ((e2 && e2.message) || e2) + '). Model yalnız bu sayfa açıkken kullanılabilir; sayfayı kapatmadan “Tek dosya olarak kaydet” ile kalıcılaştırın.', 'Could not write to the browser\'s model storage (' + ((e2 && e2.message) || e2) + '). The model can be used only while this page stays open; before closing it, make the model permanent with “Save as a single file”.'));
      }
      biten += k.boyut; eklenen.push({ ad: k.varlik, boyut: k.boyut, yer: yer });
    }
    // 3) role
    man = await manifest(); man.roller = man.roller || {}; man.varliklar = man.varliklar || {};
    var anaIslendi = is.some(function (x) { return x.kalem.zorunlu !== false; }), eski = man.roller[p.rol], adlar = await mevcutAdlar();
    if (anaIslendi || !eski) {
      var yeni = kopya(p.tanim);
      p.kalemler.forEach(function (kk) {   // an optional item added earlier (e.g. the vision add-on) is kept if it is still available
        if (kk.zorunlu === false && kk.rolYama && eski && adlar.indexOf(kk.varlik) >= 0 && rolVarliklari(eski).indexOf(kk.varlik) >= 0) Object.assign(yeni, kk.rolYama);
      });
      man.roller[p.rol] = yeni;
    }
    is.forEach(function (x) { if (x.kalem.rolYama) Object.assign(man.roller[p.rol], x.kalem.rolYama); man.varliklar[x.kalem.varlik] = { boyut: x.kalem.boyut, ozet: x.kalem.ozet }; });
    var kalici = (await manifestYaz(man)).kalici;
    try { if (d && d.koy) await d.koy(PAKET_DEPO_ON + p.rol + '.json', new Blob([JSON.stringify(p)], { type: 'application/json' })); } catch (e4) {}
    var sonuc = { paket: p.ad, baslik: p.baslik || p.ad, rol: p.rol, eklenen: eklenen, gorsel: !!(man.roller[p.rol] && man.roller[p.rol].mmproj), uyarilar: uyarilar, manifest: man, kalici: kalici, sureMs: { dogrula: t1 - t0, depo: Date.now() - t1 } };
    paketDuyur();
    return sonuc;
  }
  /** Is there a previously added pack (its definition + mandatory file) in the store? → {paket, gorsel} | null */
  async function depodakiPaket(rol) {
    var d = depo(); if (!d || !d.al || !d.liste) return null;
    try {
      var liste = await d.liste(), adlar = liste.map(function (x) { return typeof x === 'string' ? x : x.ad; });
      if (adlar.indexOf(PAKET_DEPO_ON + rol + '.json') < 0) return null;
      var b = await d.al(PAKET_DEPO_ON + rol + '.json'), p = b ? JSON.parse(await b.text()) : null;
      if (!paketGecerli(p)) return null;
      function var_(k) { return liste.some(function (x) { return x.ad === k.varlik && (!k.ozet || !x.ozet || x.ozet === k.ozet); }); }
      if (!p.kalemler.filter(function (k) { return k.zorunlu !== false; }).every(var_)) return null;
      return { paket: p, gorsel: p.kalemler.some(function (k) { return k.zorunlu === false && k.rolYama && k.rolYama.mmproj && var_(k); }) };
    } catch (e) { return null; }
  }
  /** Enables, on this page, the pack that sits in the store (added earlier in this browser). */
  async function paketEtkinlestir(rol) {
    rol = rol || 'llm';
    var dp = await depodakiPaket(rol);
    if (!dp) throw Hata(T('Bu tarayıcının model deposunda etkinleştirilecek bir dil modeli paketi yok.', 'This browser\'s model storage holds no language-model package to enable.'), 'paket-yok');
    var man = await manifest(), p = dp.paket, liste = await depo().liste(); man.roller = man.roller || {}; man.varliklar = man.varliklar || {};
    var yeni = kopya(p.tanim);
    p.kalemler.forEach(function (k) {
      var var_ = liste.some(function (x) { return x.ad === k.varlik && (!k.ozet || x.ozet === k.ozet); });
      if (!var_) return;
      if (k.rolYama) Object.assign(yeni, k.rolYama);
      man.varliklar[k.varlik] = { boyut: k.boyut, ozet: k.ozet };
    });
    man.roller[rol] = yeni;
    await manifestYaz(man); paketDuyur();
    return { paket: p.ad, rol: rol, gorsel: !!yeni.mmproj, manifest: man };
  }
  /** Is this page a kernel embedded in a tool? → data-yz-gomme settings | null */
  function gomuluAyar() {
    try { var s = kok.document && kok.document.querySelector('script[data-yz-gomme]'); return s ? JSON.parse(s.textContent) : null; } catch (e) { return null; }
  }
  function acikDosyaAdi() { try { return decodeURIComponent(String(kok.location.pathname).split('/').pop() || ''); } catch (e) { return ''; } }
  /** Name of the single file to save after a language model has been added. */
  function paketHedefAdi(gomulu, evAd, surum, gorsel) {
    if (!gomulu) return 'YZ_Cekirdek_v' + surum + (gorsel ? '_Tam' : '_Standart') + '.html';
    var ad = evAd || acikDosyaAdi() || 'arac_YZ.html', m = /^(.*?)(\.html?)?$/i.exec(ad), govde = m[1], uz = m[2] || '.html';
    if (/_Hafif$/i.test(govde)) return govde.replace(/_Hafif$/i, '') + uz;
    return govde.replace(/_sohbetli$/i, '') + '_sohbetli' + uz;
  }
  /**
   * State of the language-model role (for the panel).
   * → {kurulu, id, yer:'gomulu'|'depo'|'bellek'|null, gorsel, kaydetGerek, gomulu:ayar|null, depoda:{paket, gorsel}|null, hedefAd}
   */
  async function paketDurum(rol) {
    rol = rol || 'llm';
    var man = await manifest(), t = man.roller && man.roller[rol], r = { rol: rol, kurulu: false, id: null, yer: null, gorsel: false, kaydetGerek: false, gomulu: gomuluAyar(), depoda: null, hedefAd: '' };
    if (t && t.dosya) {
      var c = cek(), bellek = (c && c.varliklar) ? await c.varliklar() : new Map(), v = kok.YZ && kok.YZ.varlik, dosyalar = rolVarliklari(t), yerler;
      yerler = dosyalar.map(function (ad) {
        var n = v && typeof v.nerede === 'function' ? v.nerede(ad) : null;
        return n || (bellek.get && bellek.get(ad) ? 'gomulu' : null);
      });
      if (yerler.every(Boolean)) { r.kurulu = true; r.id = t.id || null; r.gorsel = !!t.mmproj; r.yer = yerler.indexOf('bellek') >= 0 ? 'bellek' : yerler.indexOf('depo') >= 0 ? 'depo' : 'gomulu'; r.kaydetGerek = r.yer !== 'gomulu'; }
      else if (bellek.get && dosyalar.every(function (ad) { return bellek.get(ad); })) { r.kurulu = true; r.id = t.id || null; r.gorsel = !!t.mmproj; r.yer = 'gomulu'; }
    }
    if (!r.kurulu || !r.gorsel) r.depoda = await depodakiPaket(rol);
    r.hedefAd = paketHedefAdi(!!r.gomulu, null, man.surum || '0.0.0', r.gorsel);
    return r;
  }
  /** Is the selected file the file of the tool that is open right now (the one the kernel is embedded in)? If not, a user-facing error. */
  async function evDogrula(evG) {
    var ayar = gomuluAyar();
    if (!ayar || !ayar.gomulu) throw Hata(T('Bu sayfa bir araca gömülü değil; araç dosyası gerekmez.', 'This page is not embedded in a tool; no tool file is needed.'), 'ev-gereksiz');
    var ev = blobYap(evG), inc = await incele(ev), onc = await oncekiAyar(ev, inc), acik = acikDosyaAdi() ? ' (' + acikDosyaAdi() + ')' : '';
    if (!inc.onceki || !onc) throw Hata(T('Seçilen dosyada YZ eklentisi yok: ' + (evG.name || '') + '. Şu an açık olan dosyanın kendisini seçin', 'The chosen file contains no YZ embedding: ' + (evG.name || '') + '. Choose the very file that is open right now') + acik + '.', 'ev-yanlis');
    var adlar = function (a) { return ((a && a.eklentiler) || []).map(function (e) { return e.ad; }).sort().join(','); };
    if (adlar(onc) !== adlar(ayar)) throw Hata(T('Seçilen dosya başka bir araca ait: ' + (evG.name || '') + '. Şu an açık olan dosyanın kendisini seçin', 'The chosen file belongs to another tool: ' + (evG.name || '') + '. Choose the very file that is open right now') + acik + '.', 'ev-yanlis');
    return { inc: inc, ayar: onc };
  }
  /**
   * Saves the running kernel (together with models added later) as one HTML file.
   * Standalone kernel: kendiniKopyala({mod:'tam'}).  Kernel embedded in a tool: a full re-embedding, with the same add-ons and settings, into
   * o.ev (the tool's HTML file that is open right now; the user selects it because a file:// page cannot read its own bytes).
   */
  async function tekDosyaKaydet(o) {
    o = Object.assign({}, o || {});
    var ayar = gomuluAyar(), man = await manifest(), gorsel = !!(man.roller && man.roller.llm && man.roller.llm.mmproj);
    if (!ayar || !ayar.gomulu) return kendiniKopyala({ mod: 'tam', dosyaAdi: o.dosyaAdi || paketHedefAdi(false, null, man.surum || '0.0.0', gorsel), ilerleme: o.ilerleme, durumBildir: o.durumBildir, kaydet: o.kaydet, secici: o.secici, blobTut: o.blobTut, yenidenDenemeMs: o.yenidenDenemeMs });
    if (!o.ev) throw Hata(T('Bu araç dosyasının dil modelli kopyasını üretmek için aracın kendi HTML dosyasını seçin', 'To produce a copy of this tool file that includes the language model, choose the tool\'s own HTML file') + (acikDosyaAdi() ? T(' (şu an açık olan: ', ' (the one open right now: ') + acikDosyaAdi() + ')' : '') + '.', 'ev-gerek');
    var hedef = o.dosyaAdi || paketHedefAdi(true, o.ev.name, man.surum || '0.0.0', gorsel), tutamac = null, ua = kok.navigator && kok.navigator.userActivation;
    // The user gesture must be consumed BEFORE the long preparation: the "Save as" dialog opens at the very start (the file streams straight to disk and is never built in memory).
    if (o.kaydet !== false && o.secici !== false && typeof kok.showSaveFilePicker === 'function' && (!ua || ua.isActive)) {
      try { tutamac = await kok.showSaveFilePicker({ suggestedName: hedef, types: [{ description: 'HTML', accept: { 'text/html': ['.html'] } }] }); }
      catch (e) { if (e && e.name === 'AbortError') return { yol: 'iptal', dosyaAdi: hedef }; tutamac = null; }
    }
    await evDogrula(o.ev);
    var ekl = (ayar.eklentiler || []).map(function (e) { return e.ad; });
    var r = await gom(o.ev, { mod: 'tam', sohbetDugmesi: !!ayar.sohbetDugmesi, konum: ayar.konum, eklenti: ekl.length ? ekl : undefined, kaydet: o.kaydet === undefined ? true : o.kaydet, secici: o.secici,
      dosyaAdi: hedef, tutamac: tutamac, ilerleme: o.ilerleme, durumBildir: o.durumBildir, blobTut: o.blobTut, yenidenDenemeMs: o.yenidenDenemeMs });
    r.varliklar = (r.rapor && r.rapor.varliklar) || []; r.roller = (r.rapor && r.rapor.roller) || []; r.boyut = r.rapor ? r.rapor.boyut : r.boyut; r.mod = 'tam';
    return r;
  }

  // ───────────────────────── "Add language model" panel (Status and Embed tabs, chat window; in its own shadow DOM) ─────────────────────────
  var PAKET_CSS = '.birak{border:2px dashed var(--cizgi,rgba(128,128,128,.5));border-radius:8px;padding:12px 14px;margin:8px 0;text-align:left}' +
    '.birak.uzerinde{border-color:var(--vurgu,#1d4f7c);background:var(--yuzey2,rgba(128,128,128,.12))}ol{margin:4px 0 8px 18px;padding:0;font-size:13px;color:var(--soluk,inherit)}li{margin:2px 0}' +
    '.kur{font-size:13.5px;padding:8px 12px;border-radius:6px;margin:6px 0;background:var(--yuzey2,rgba(128,128,128,.12))}.kur.iyi{border-left:4px solid var(--iyi,#1a7f37)}.kur.yok{border-left:4px solid var(--uyari,#9a6700)}' +
    'td.d-tam{color:var(--iyi,#1a7f37)}td.d-eksik{color:var(--kotu,#b3261e)}td.d-bilgi{color:var(--soluk,inherit)}:host([data-kisa]) section{margin:0;box-shadow:none}';
  function paketPanel(kapsayici, sec) {
    sec = sec || {};
    var d = kok.document;
    if (!kapsayici) throw Hata(T('paketPanel(kapsayici): bir öğe verin.', 'paketPanel(kapsayici): pass an element.'), 'girdi');
    var ev = d.createElement('div'); ev.setAttribute('data-yz-paket', ''); ev.setAttribute('lang', dil()); if (sec.kisa) ev.setAttribute('data-kisa', '');
    var kokDom = ev.attachShadow({ mode: 'open' });
    function el(t, ozl, cocuk) { var e = d.createElement(t); if (ozl) for (var k in ozl) { if (k === 'metin') e.textContent = ozl[k]; else if (k === 'sinif') e.className = ozl[k]; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), ozl[k]); else if (k in e && k !== 'list') e[k] = ozl[k]; else e.setAttribute(k, ozl[k]); } (cocuk || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? d.createTextNode(c) : c); }); return e; }
    kokDom.appendChild(el('style', { metin: PANEL_CSS + PAKET_CSS }));
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { ev.addEventListener(t, function (e) { e.stopPropagation(); }); });

    var secilen = [], evDosya = null, calisiyor = false, sonDurum = null, sonTanim = null, kayitSayisi = 0;
    var kur = el('div', { sinif: 'kur', 'data-is': 'paket-kurulu', role: 'status' });
    var adimlar = el('ol', { 'data-is': 'paket-adimlar' });
    var girdi = el('input', { type: 'file', multiple: true, hidden: true, 'data-is': 'paket-dosya', onchange: function () { var f = Array.prototype.slice.call(girdi.files || []); girdi.value = ''; ekle(f); } });
    var secDug = el('button', { sinif: 'ana', type: 'button', 'data-is': 'paket-sec', metin: T('Paket dosyalarını seç…', 'Choose package files…'), onclick: function () { girdi.click(); } });
    var silDug = el('button', { type: 'button', 'data-is': 'paket-temizle', metin: T('Seçimi temizle', 'Clear selection'), hidden: true, onclick: function () { if (calisiyor) return; secilen = []; sonTanim = null; tabloCiz(null); yaz(''); silDug.hidden = true; } });
    var etkinDug = el('button', { type: 'button', 'data-is': 'paket-etkin', metin: T('Depodaki dil modelini etkinleştir', 'Enable the language model in model storage'), hidden: true, onclick: async function () {
      if (calisiyor) return; calisiyor = true; etkinDug.disabled = true;
      try { var r = await paketEtkinlestir('llm'); yaz(T('Dil modeli etkinleştirildi (bu tarayıcının model deposundan)' + (r.gorsel ? ', görsel ekiyle birlikte' : '') + '. Sohbet kullanılabilir.', 'The language model was enabled (from this browser\'s model storage)' + (r.gorsel ? ', together with the vision add-on' : '') + '. Chat is available.'), 'tamam'); }
      catch (e) { yaz(e.message || String(e), 'hata'); }
      calisiyor = false; etkinDug.disabled = false; await yenile();
    } });
    var tablo = el('div', { 'data-is': 'paket-tablo' }), pr = el('progress', { max: 1, value: 0, hidden: true }), durum = el('div', { sinif: 'durum', role: 'status', 'data-is': 'paket-durum' });
    var birak = el('div', { sinif: 'birak', 'data-is': 'paket-birak' }, [el('div', { sinif: 'sat' }, [secDug, silDug, etkinDug, el('small', { metin: T('ya da dosyaları bu kutuya sürükleyip bırakın (hepsi birden ya da tek tek, sıra önemli değil).', 'or drag and drop the files onto this box (all at once or one by one, in any order).') })]), girdi, tablo]);
    function yaz(m, s) { durum.className = 'durum ' + (s || ''); durum.textContent = m; }
    function ilerle(p) {
      pr.hidden = false; pr.max = p.toplam || 1; pr.value = p.yapilan || 0; durum.className = 'durum';
      durum.textContent = ({ dogrula: T('Parçalar doğrulanıyor (SHA-256)', 'Verifying the parts (SHA-256)'), depo: T('Birleştirilip tarayıcı deposuna yazılıyor', 'Joining and writing to browser storage'), varlik: T('Tek dosya yazılıyor', 'Writing the single file') }[p.asama] || T('İşleniyor', 'Working')) + ': ' + boyutYaz(p.yapilan) + ' / ' + boyutYaz(p.toplam) + (p.ad ? ' — ' + p.ad : '');
    }
    ['dragenter', 'dragover'].forEach(function (t) { birak.addEventListener(t, function (e) { var ty = e.dataTransfer && e.dataTransfer.types; if (!ty || Array.prototype.indexOf.call(ty, 'Files') < 0) return; e.preventDefault(); e.stopPropagation(); birak.classList.add('uzerinde'); }); });
    birak.addEventListener('dragleave', function (e) { e.stopPropagation(); birak.classList.remove('uzerinde'); });
    birak.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files; if (!f || !f.length) return; e.preventDefault(); e.stopPropagation(); birak.classList.remove('uzerinde'); ekle(Array.prototype.slice.call(f)); });

    function tabloCiz(c) {
      tablo.textContent = '';
      if (!c || (!c.paket && !secilen.length)) return;
      var t = el('table', null, [el('tr', null, [el('th', { metin: T('Dosya', 'File') }), el('th', { metin: T('Boyut', 'Size') }), el('th', { metin: T('Durum', 'Status') })])]);
      function sat(ad, boyut, metin, sinif) { t.appendChild(el('tr', null, [el('td', { sinif: 'ad', metin: ad }), el('td', { sinif: 'sayi', metin: boyut == null ? '' : boyutYaz(boyut) }), el('td', { sinif: sinif || '', metin: metin })])); }
      if (c.paket) {
        sat(c.tanimDosya ? c.tanimDosya.name : c.paket.ad + '.yzpaket.json', c.tanimDosya ? c.tanimDosya.size : null, c.tanimDosya ? T('paket tanımı ✓ — ', 'package definition ✓ — ') + paketBaslik(c.paket) : T('paket tanımı (önceki seçimden)', 'package definition (from the earlier selection)'), 'd-tam');
        c.kalemler.forEach(function (k) { k.parcalar.forEach(function (e) {
          if (e.dosya) sat(e.dosya.name, e.dosya.size, e.durum ? cift(e.durum) : T('seçildi ✓', 'chosen ✓') + (adSade(e.dosya.name) !== adSade(e.parca.ad) ? T(' (' + e.parca.ad + ' olarak tanındı)', ' (recognised as ' + e.parca.ad + ')') : ''), e.durumSinif || 'd-tam');
          else if (e.yanlis) sat(e.yanlis.name, e.yanlis.size, T('yarım / bozuk: ' + trSayi(e.parca.boyut, 0) + ' bayt olmalı', 'incomplete / damaged: should be ' + trSayi(e.parca.boyut, 0) + ' bytes'), 'd-eksik');
          else if (k.kalem.zorunlu !== false || k.durum === 'eksik') sat(e.parca.ad, e.parca.boyut, sonDurum && sonDurum.kurulu && k.kalem.zorunlu !== false ? T('zaten kurulu', 'already installed') : T('EKSİK — bu dosyayı da seçin', 'MISSING — choose this file too'), sonDurum && sonDurum.kurulu && k.kalem.zorunlu !== false ? 'd-bilgi' : 'd-eksik');
          else sat(e.parca.ad, e.parca.boyut, T('seçilmedi (isteğe bağlı: ', 'not chosen (optional: ') + (k.kalem.tur === 'mmproj' ? T('görsel eki', 'vision add-on') : k.kalem.tur) + ')', 'd-bilgi');
        }); });
      }
      (c.taninmayan || []).forEach(function (f) { sat(f.name, f.size, c.paket ? T('bu pakete ait değil — yok sayıldı', 'not part of this package — ignored') : T('tanım dosyası bekleniyor', 'waiting for the definition file'), 'd-bilgi'); });
      if (c.ev) sat(c.ev.name, c.ev.size, T('araç dosyası (tek dosya kaydı için)', 'tool file (for saving as a single file)'), 'd-bilgi');
      tablo.appendChild(t);
    }
    /** Adds newly selected/dropped files; when the pack is complete, verification + joining start by themselves. */
    async function ekle(dosyalar) {
      if (calisiyor) { yaz(T('Önceki işlem sürüyor; bitince yeniden deneyin.', 'The previous operation is still running; try again when it has finished.'), 'uyari'); return null; }
      dosyalar = Array.prototype.slice.call(dosyalar || []);
      dosyalar.forEach(function (f) {
        if (/\.html?$/i.test(f.name)) { if (gomuluAyar()) evSec(f); return; }
        secilen = secilen.filter(function (x) { return !(x.name === f.name && x.size === f.size); }); secilen.push(f);
      });
      if (!secilen.length) return null;
      calisiyor = true; secDug.disabled = true; silDug.hidden = false;
      var sonuc = null;
      try {
        sonDurum = await paketDurum('llm');
        var c = await paketCozumle(secilen, { paket: sonTanim });
        if (c.paket) sonTanim = c.paket;
        tabloCiz(c);
        var engel = c.sorunlar.filter(function (s) { return s.engel; }), tam = c.kalemler.filter(function (k) { return k.durum === 'tam'; });
        var anaTam = c.kalemler.every(function (k) { return k.kalem.zorunlu === false || k.durum === 'tam'; });
        if (!c.paket) yaz(engel.map(function (s) { return s.mesaj; }).join('\n'), 'hata');
        else if (engel.length) yaz(engel.map(function (s) { return s.mesaj; }).join('\n') + T('\nEksik dosyaları da seçince işlem kendiliğinden başlar.', '\nOnce you have chosen the missing files too, the operation starts by itself.'), 'hata');
        else if (!tam.length || (!anaTam && !sonDurum.kurulu)) yaz(c.kalemler.filter(function (k) { return k.kalem.zorunlu !== false; }).map(function (k) { return k.parcalar.filter(function (e) { return !e.dosya; }).map(function (e) { return eksikParca(e.parca, true); }).join('\n'); }).join('\n') + T('\nEksik dosyaları da seçince işlem kendiliğinden başlar.', '\nOnce you have chosen the missing files too, the operation starts by itself.'), 'uyari');
        else {
          yaz(T('Parçalar doğrulanıyor…', 'Verifying the parts…'));
          try {
            sonuc = await paketEkle(null, { cozum: c, ilerleme: ilerle });
            pr.hidden = true; secilen = []; silDug.hidden = true;
            c.kalemler.forEach(function (k) { if (k.durum === 'tam') k.parcalar.forEach(function (e) { e.durum = ['doğrulandı ✓ eklendi', 'verified ✓ added']; }); }); tabloCiz(c);
            yaz(T((sonuc.baslik || 'Dil modeli') + ' eklendi ve etkin' + (sonuc.gorsel ? ' (görsel ekiyle)' : '') + ': sohbet, alan çıkarma ve görsele soru artık çalışır. (' + trSayi((sonuc.sureMs.dogrula + sonuc.sureMs.depo) / 1000, 1) + ' sn)',
              (c.paket ? paketBaslik(c.paket) : sonuc.baslik || 'The language model') + ' was added and is active' + (sonuc.gorsel ? ' (with the vision add-on)' : '') + ': chat, field extraction and questions about images now work. (' + trSayi((sonuc.sureMs.dogrula + sonuc.sureMs.depo) / 1000, 1) + ' s)') +
              (sonuc.uyarilar.length ? '\n' + sonuc.uyarilar.map(function (u) { return '• ' + u; }).join('\n') : ''), sonuc.uyarilar.length ? 'uyari' : 'tamam');
          } catch (e) {
            pr.hidden = true;
            if (e && e.dosya) { secilen = secilen.filter(function (x) { return x !== e.dosya; }); c.kalemler.forEach(function (k) { k.parcalar.forEach(function (q) { if (q.dosya === e.dosya) { q.durum = ['BOZUK — yeniden indirin', 'DAMAGED — download again']; q.durumSinif = 'd-eksik'; } }); }); tabloCiz(c); }
            yaz(e.message || String(e), 'hata');
          }
        }
      } catch (e) { pr.hidden = true; yaz(e.message || String(e), 'hata'); }
      calisiyor = false; secDug.disabled = false;
      await yenile(true);
      return sonuc;
    }

    // save as one file (in an embedded tool the tool's own file is selected first)
    var evGirdi = el('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true, 'data-is': 'paket-ev', onchange: function () { var f = evGirdi.files && evGirdi.files[0]; evGirdi.value = ''; if (f) evSec(f); } });
    var evDug = el('button', { type: 'button', 'data-is': 'paket-ev-sec', metin: T('Bu aracın HTML dosyasını seç…', 'Choose this tool\'s HTML file…'), onclick: function () { evGirdi.click(); } });
    var evAd = el('span', { sinif: 'dosya-ad', 'data-is': 'paket-ev-ad' });
    var kDurum = el('div', { sinif: 'durum', role: 'status', 'data-is': 'paket-kayit-durum' }), kPr = el('progress', { max: 1, value: 0, hidden: true });
    var kDug = el('button', { sinif: 'ana', type: 'button', 'data-is': 'paket-kaydet', metin: T('Tek dosya olarak kaydet', 'Save as a single file'), onclick: function () { kaydet(); } });
    var kNot = el('p', { 'data-is': 'paket-kayit-not' });
    var kBolum = el('div', { 'data-is': 'paket-kayit', hidden: true }, [el('h3', { metin: T('Dil modelli tek dosyayı kaydet', 'Save the single file with the language model') }), kNot, el('div', { sinif: 'sat', 'data-is': 'paket-ev-sat' }, [evDug, evAd, evGirdi]), el('div', { sinif: 'sat' }, [kDug]), kPr, kDurum]);
    async function evSec(f) {
      try { await evDogrula(f); evDosya = f; evAd.textContent = f.name + ' ✓'; kDurum.className = 'durum'; kDurum.textContent = ''; }
      catch (e) { evDosya = null; evAd.textContent = ''; kDurum.className = 'durum hata'; kDurum.textContent = e.message || String(e); }
      kDug.disabled = !!(sonDurum && sonDurum.gomulu) && !evDosya;
    }
    async function kaydet() {
      if (calisiyor) return null;
      calisiyor = true; kDug.disabled = true; kDurum.className = 'durum'; kDurum.textContent = T('Hazırlanıyor…', 'Preparing…');
      var r = null, t0 = Date.now();
      try {
        r = await tekDosyaKaydet({ ev: evDosya, ilerleme: function (p) { kPr.hidden = false; kPr.max = p.toplam || 1; kPr.value = p.yapilan || 0; kDurum.className = 'durum'; kDurum.textContent = T('Tek dosya yazılıyor: ', 'Writing the single file: ') + boyutYaz(p.yapilan) + ' / ' + boyutYaz(p.toplam) + (p.ad ? ' — ' + p.ad : ''); }, durumBildir: function (t) { kDurum.className = 'durum uyari'; kDurum.textContent = t; } });
        kPr.hidden = true;
        if (r.yol === 'iptal') { kDurum.textContent = T('Kaydetme iptal edildi.', 'Saving was cancelled.'); }
        else { kayitSayisi++; kDurum.className = 'durum tamam'; kDurum.textContent = T('Kaydedildi: ', 'Saved: ') + r.dosyaAdi + (r.boyut ? ' (' + boyutYaz(r.boyut) + ')' : '') + ' — ' + trSayi((Date.now() - t0) / 1000, 1) + T(' sn. Bu dosya dil modelini de içerir; başka bilgisayara tek başına taşınabilir. Bundan sonra o dosyayı açın; parçalara ve bu dosyaya artık gerek yok.', ' s. This file contains the language model too; it can be moved to another computer on its own. Open that file from now on; the parts and this file are no longer needed.'); }
      } catch (e) { kPr.hidden = true; kDurum.className = 'durum hata'; kDurum.textContent = e.message || String(e); }
      calisiyor = false; kDug.disabled = !!(sonDurum && sonDurum.gomulu) && !evDosya;
      return r;
    }

    var baslik = el('h3', { metin: T('Dil modeli ekle', 'Add a language model') }), aciklama = el('p');
    var gizleDug = el('button', { type: 'button', sinif: 'kucuk', 'data-is': 'paket-gizle', metin: T('Bu bölümü gizle', 'Hide this section'), hidden: true, onclick: function () { if (sec.gizle) sec.gizle(); } });
    var bolum = el('section', { 'data-bolum': 'paket' }, [baslik, aciklama, kur, adimlar, birak, pr, durum, kBolum, el('div', { sinif: 'sat' }, [gizleDug])]);
    kokDom.appendChild(bolum);

    async function yenile(sessiz) {
      var s;
      try { s = await paketDurum('llm'); } catch (e) { s = { kurulu: false, gomulu: gomuluAyar(), depoda: null, hedefAd: '' }; }
      sonDurum = s;
      var paketAd = (sonTanim && sonTanim.ad) || (s.depoda && s.depoda.paket.ad) || 'YZ_Model_…';
      baslik.textContent = s.kurulu ? T('Dil modeli', 'Language model') : T('Dil modeli ekle', 'Add a language model');
      if (s.kurulu) {
        kur.className = 'kur iyi';
        kur.textContent = T('Dil modeli kurulu: ', 'Language model installed: ') + (s.id || '') + ' — ' + ({ gomulu: T('bu dosyanın içinde', 'inside this file'), depo: T('bu tarayıcının model deposunda (dosyanın içinde DEĞİL)', 'in this browser\'s model storage (NOT inside the file)'), bellek: T('yalnız bu sayfa açıkken bellekte (dosyanın içinde DEĞİL)', 'in memory only while this page is open (NOT inside the file)') }[s.yer] || '') + T('. Görsel eki: ', '. Vision add-on: ') + (s.gorsel ? T('var.', 'present.') : T('yok (yazısız görsellere soru sorulamaz; yazılı görseller OCR ile okunur).', 'none (questions about images without text are not possible; images with text are read by OCR).'));
        aciklama.textContent = s.gorsel ? '' : T('İsterseniz görsel ekini de ekleyebilirsiniz: paket tanım dosyasını (' + paketAd + '.yzpaket.json) ve “.gorsel” uzantılı dosyayı birlikte seçin.', 'You can add the vision add-on too if you like: choose the package definition file (' + paketAd + '.yzpaket.json) together with the file ending in “.gorsel”.');
        secDug.textContent = T('Görsel ekini seç…', 'Choose the vision add-on…'); secDug.className = '';
        adimlar.hidden = true; birak.hidden = s.gorsel && !secilen.length;
      } else {
        kur.className = 'kur yok';
        kur.textContent = T('Bu dosyada dil modeli yok. Sınıflandırma, öğretme, eşleme, yönlendirme, kümeleme, toplu iş (Hat), OCR ve imza galerisi çalışır; sohbet, alan çıkarma (çıkar) ve görsele soru için dil modeli gerekir.',
          'This file has no language model. Classification, teaching, matching, routing, clustering, batch jobs (Pipeline), OCR and the signature gallery work; chat, field extraction and questions about images need a language model.');
        aciklama.textContent = T('Dil modeli ayrı indirilen bir pakettir (tek dosya sınırına sığmadığı için parçalıdır). Parçalar burada doğrulanır, birleştirilir ve hemen kullanılır; hiçbir şey bilgisayarınızdan çıkmaz.',
          'The language model is a package that is downloaded separately (it comes in parts because it does not fit the size limit of a single file). The parts are verified here, joined and used right away; nothing leaves your computer.');
        secDug.textContent = T('Paket dosyalarını seç…', 'Choose package files…'); secDug.className = 'ana';
        adimlar.hidden = false; birak.hidden = false;
        adimlar.textContent = '';
        [T('Şu dosyaları aynı klasöre indirin: ' + paketAd + '.yzpaket.json, .p1 ve .p2 (isteğe bağlı: .gorsel — yazısız görsellere soru sormak için).', 'Download these files into the same folder: ' + paketAd + '.yzpaket.json, .p1 and .p2 (optional: .gorsel — for questions about images without text).'),
          T('“Paket dosyalarını seç…” ile hepsini birlikte seçin (Ctrl ile çoklu seçim) ya da bu kutuya sürükleyin.', 'Choose all of them together with “Choose package files…” (Ctrl for multiple selection), or drag them onto this box.'),
          T('Doğrulama bitince dil modeli hemen çalışır. Ardından “Tek dosya olarak kaydet” ile dil modelini de içeren tek HTML dosyasını üretin.', 'When verification has finished, the language model works right away. Then use “Save as a single file” to produce the one HTML file that contains the language model too.')].forEach(function (m) { adimlar.appendChild(el('li', { metin: m })); });
      }
      etkinDug.hidden = !(s.depoda && (!s.kurulu || (!s.gorsel && s.depoda.gorsel)));
      etkinDug.textContent = s.kurulu ? T('Depodaki görsel ekini etkinleştir', 'Enable the vision add-on in model storage') : T('Bu tarayıcıda daha önce eklenen dil modelini etkinleştir', 'Enable the language model added earlier in this browser');
      kBolum.hidden = !(s.kurulu && s.kaydetGerek) && !kayitSayisi;
      if (!kBolum.hidden) {
        var hedef = paketHedefAdi(!!s.gomulu, evDosya && evDosya.name, (await manifest()).surum || '0.0.0', s.gorsel);
        kNot.textContent = T('Dil modeli şu an yalnız bu tarayıcıda duruyor. Onu da içeren tek HTML dosyasını üretin (' + hedef + '); sonra yalnız o dosyayı kullanın.', 'Right now the language model exists only in this browser. Produce the one HTML file that contains it too (' + hedef + '), then use only that file.') +
          (s.gomulu ? T(' Tarayıcı, açık olan dosyanın kendisini okuyamadığı için önce bu aracın HTML dosyasını (şu an açık olan' + (acikDosyaAdi() ? ': ' + acikDosyaAdi() : '') + ') seçmeniz gerekir; o dosya değişmez, yanına yenisi kaydedilir.',
            ' Because the browser cannot read the open file itself, you first have to choose this tool\'s HTML file (the one open right now' + (acikDosyaAdi() ? ': ' + acikDosyaAdi() : '') + '); that file is not changed, a new one is saved next to it.') : '');
        kBolum.querySelector('[data-is="paket-ev-sat"]').hidden = !s.gomulu;
        kDug.disabled = calisiyor || (!!s.gomulu && !evDosya);
      }
      ev.hidden = !!sec.kuruluysaGizle && s.kurulu && !s.kaydetGerek && s.gorsel && !kayitSayisi;
      gizleDug.hidden = !(sec.gizle && s.kurulu);
      if (sec.degisti) { try { sec.degisti(s); } catch (e) {} }
      if (!sessiz && !calisiyor && !secilen.length) { /* the status text is kept */ }
      return s;
    }
    function dinle() { if (!ev.isConnected) { var i = paketDinleyenler.indexOf(dinle); if (i >= 0 && kaldirildi) paketDinleyenler.splice(i, 1); return; } if (!calisiyor) yenile(true); }
    var kaldirildi = false;
    paketDinleyenler.push(dinle);
    kapsayici.appendChild(ev);
    var hazir = Promise.resolve(kok.YZ && kok.YZ.hazir).then(function () { return yenile(); }, function () { return yenile(); });
    return { el: ev, kok: kokDom, yenile: yenile, hazir: hazir, ekle: ekle, kaydet: kaydet, evSec: evSec, kaldir: function () { kaldirildi = true; ev.remove(); var i = paketDinleyenler.indexOf(dinle); if (i >= 0) paketDinleyenler.splice(i, 1); } };
  }

  /** Mount itself into the UI's Embed tab (ui: YZ.arayuz.kaydetSekme('gom', {baslik, kur(el, api)})). */
  function sekmeyeKaydol() {
    var a = kok.YZ && kok.YZ.arayuz;
    if (!a || typeof a.kaydetSekme !== 'function' || sekmeyeKaydol.tamam) return false;
    try { a.kaydetSekme('gom', { get baslik() { return T('Göm', 'Embed'); }, kur: function (el) { var p = panel(el); return { goster: function () { p.yenile(); } }; } }); sekmeyeKaydol.tamam = true; } catch (e) {}
    return !!sekmeyeKaydol.tamam;
  }
  if (kok.document && !sekmeyeKaydol()) {
    if (kok.document.readyState === 'loading') kok.document.addEventListener('DOMContentLoaded', sekmeyeKaydol);
    else setTimeout(sekmeyeKaydol, 0);
  }

  var G = {
    surum: GOMUCU_SURUM, dil: dilAyarla,
    kendiniKopyala: kendiniKopyala, gom: gom, cikar: cikar, incele: incele,
    modelYukle: modelYukle, modelCozumle: modelCozumle, rolAyarla: rolAyarla, manifest: manifest, depoListe: depoListe, depoSil: depoSil,
    panel: panel, bagla: bagla, sekmeyeKaydol: sekmeyeKaydol,
    paketCozumle: paketCozumle, paketEkle: paketEkle, paketEtkinlestir: paketEtkinlestir, paketDurum: paketDurum, paketPanel: paketPanel, tekDosyaKaydet: tekDosyaKaydet, sha256Akis: sha256Akis,
    eklentiKaydet: eklentiKaydet, eklentiler: eklentiler, eklentiTani: eklentiTani,
    // low level (for the CLI, the tests and the kernel builder)
    _ic: { govde: govde, bagimsizParcalar: bagimsizParcalar, gomParcalari: gomParcalari, yukParcalari: yukParcalari, blobaTopla: blobaTopla, akit: akit, kaydetAkis: kaydetAkis,
      gerekliVarliklar: gerekliVarliklar, manifestSuz: manifestSuz, rolVarliklari: rolVarliklari, jsGuvenli: jsGuvenli, asciiJs: asciiJs, jsonGuvenli: jsonGuvenli, ggufOku: ggufOku, sha256: sha256, sha256Blob: sha256Blob,
      cikisAdi: cikisAdi, eklentiUygula: eklentiUygula, yamala: yamala, yamaGeriAl: yamaGeriAl, ozguneDon: ozguneDon, oncekiAyar: oncekiAyar, IM_BASLA: IM_BASLA, IM_BITIR: IM_BITIR, CSP: CSP, PARCA: PARCA }
  };
  /* Add-on registration scripts loaded before the embedder push onto the YZ._eklentiBekleyen array; it is drained here. */
  try { var bek = kok.YZ && kok.YZ._eklentiBekleyen; if (bek && bek.length) { bek.splice(0).forEach(function (t) { try { eklentiKaydet(t); } catch (e) {} }); } } catch (e) {}
  return G;
});

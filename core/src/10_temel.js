/* ---- 10_temel: helpers, event bus, error types ---------------------------------------------------------------------
 * build.mjs concatenates these files, in order, into ONE IIFE (shared scope). Never write a script end tag or an HTML
 * comment opener in the source (the builder escapes and verifies anyway).
 * Identifiers, error codes and user-facing messages are Turkish (the project's original language); see docs/API-names.md
 * for the English names of the public API. */
var W = window, D = document;
var SURUM = '__YZ_SURUM__';
var BLOK = 16 * 1024 * 1024;                 // payload chunk = digest block = 16 MiB, FIXED
var onceki = W.YZ && typeof W.YZ === 'object' ? W.YZ : null;   // a {ayar:…} object or module functions assigned before the core loaded

function hataYap(kod, mesaj, ek) {
  var e = new Error(mesaj); e.kod = kod;
  if (ek) for (var k in ek) e[k] = ek[k];
  return e;
}
function iptalHatasi(mesaj) {
  var e;
  try { e = new DOMException(mesaj || 'İşlem iptal edildi.', 'AbortError'); } catch (_) { e = new Error(mesaj || 'İşlem iptal edildi.'); e.name = 'AbortError'; }
  e.kod = 'IPTAL';
  return e;
}
function boyutYaz(n) {
  if (!(n >= 0)) return '?';
  // decimal units (1 MB = 1 000 000 bytes): the same everywhere in the UI and in the docs
  if (n < 1000) return n + ' bayt';
  if (n < 1e6) return (n / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' KB';
  if (n < 1e9) return (n / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' MB';
  return (n / 1e9).toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' GB';
}
function onaltilik(buf) {
  var d = new Uint8Array(buf), s = '';
  for (var k = 0; k < d.length; k++) s += (d[k] < 16 ? '0' : '') + d[k].toString(16);
  return s;
}
function turBul(ad) {
  var u = /\.([a-z0-9]+)(?:\.gz)?$/i.exec(ad), x = u ? u[1].toLowerCase() : '';
  return x === 'js' || x === 'mjs' ? 'text/javascript' : x === 'wasm' ? 'application/wasm' : x === 'json' ? 'application/json'
    : x === 'txt' ? 'text/plain' : 'application/octet-stream';
}
function sikisirMi(ad) { return /\.(js|mjs|wasm|json|txt|css|html|svg)$/i.test(ad); }
var ozetVar = !!(W.crypto && W.crypto.subtle);
function sha256(veri) { return W.crypto.subtle.digest('SHA-256', veri); }
/* Asset digest ("yz16"): the SHA-256 of every 16 MiB block is concatenated and the result is hashed with SHA-256 (hex).
 * Computed in one pass with at most one block in memory; build.mjs produces the same value. */
function ozetHesapla(blob, ilerleme) {
  if (!ozetVar) return Promise.resolve('');
  var n = Math.max(1, Math.ceil(blob.size / BLOK)), hepsi = new Uint8Array(32 * n), i = 0;
  function adim() {
    if (i >= n) return sha256(hepsi).then(onaltilik);
    return blob.slice(i * BLOK, Math.min(blob.size, (i + 1) * BLOK)).arrayBuffer().then(sha256).then(function (h) {
      hepsi.set(new Uint8Array(h), 32 * i); i++;
      if (ilerleme) ilerleme(Math.min(blob.size, i * BLOK), blob.size);
      return adim();
    });
  }
  return adim();
}
function blobYap(veri, tur) {
  if (veri instanceof Blob) return veri;
  if (veri instanceof ArrayBuffer || ArrayBuffer.isView(veri)) return new Blob([veri], { type: tur || 'application/octet-stream' });
  if (typeof veri === 'string') return new Blob([veri], { type: tur || 'text/plain' });
  throw hataYap('GECERSIZ', 'Blob, ArrayBuffer, Uint8Array ya da metin bekleniyordu.');
}

/* ---- event bus ---- */
var dinleyiciler = {};
function olay(ad, fn) {
  (dinleyiciler[ad] || (dinleyiciler[ad] = [])).push(fn);
  return function () { var l = dinleyiciler[ad], k = l ? l.indexOf(fn) : -1; if (k >= 0) l.splice(k, 1); };
}
function yay(ad, veri) {
  var l = dinleyiciler[ad];
  if (!l) return;
  l = l.slice();
  for (var k = 0; k < l.length; k++) { try { l[k](veri); } catch (e) { gecHata(e); } }
}
function gecHata(e) { setTimeout(function () { throw e; }, 0); }
var durumBekliyor = false;
function durumDegisti() {                       // coalesce the 'durum' (status) event within one microtask
  if (durumBekliyor) return;
  durumBekliyor = true;
  Promise.resolve().then(function () { durumBekliyor = false; yay('durum', YZ.durum()); });
}

/* ---- configuration: payload index (written by build.mjs) + YZ.ayar supplied by the page ---- */
function jsonOku(secici) {
  var el = D.querySelector(secici);
  if (!el) return null;
  try { return JSON.parse(el.textContent); } catch (e) { return null; }
}
var GOMME = jsonOku('script[data-yz-gomme]');   // settings the embedder writes when it splices the kernel into another HTML file (if any)
var DIZIN = jsonOku('script[data-yz-yuk]') || { mod: GOMME && GOMME.mod || 'ince', yukleme: GOMME && GOMME.gomulu ? 'serit' : 'tam', varliklar: [] };
var AYAR = { bosSure: 5 * 60 * 1000, iptalBekle: 4000, hareketsizMs: 180000, dosyaSor: true, dogrula: DIZIN.dogrula !== false, yukleme: DIZIN.yukleme || 'tam', depo: true };
if (onceki && onceki.ayar && typeof onceki.ayar === 'object') for (var _a in onceki.ayar) AYAR[_a] = onceki.ayar[_a];
var MANIFEST = null;
function manifestOku() {
  if (MANIFEST) return MANIFEST;
  var m = jsonOku('script[data-yz-manifest]');
  if (m) { m.roller = m.roller || {}; m.varliklar = m.varliklar || {}; MANIFEST = m; }
  return MANIFEST;
}
function manifestAl() { return manifestOku() || { surum: SURUM, roller: {}, varliklar: {} }; }

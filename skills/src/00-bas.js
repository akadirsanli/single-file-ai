// ---------------------------------------------------------------------------
// 00-bas: shared helpers (errors, cancellation, yielding, PRNG, base64)
// ---------------------------------------------------------------------------
var SURUM = '1.0.0';
var EMIN_DEGIL = 'emin değil';

function YZHata(kod, mesaj, ek) {
  var e = new Error(mesaj);
  e.name = 'YZHata';
  e.kod = kod;
  if (ek) for (var a in ek) e[a] = ek[a];
  return e;
}
function iptalHatasi() {
  var e = new Error('İşlem iptal edildi.');
  e.name = 'AbortError';
  e.kod = 'iptal';
  return e;
}
function iptalMi(sinyal) { return !!(sinyal && sinyal.aborted); }
function iptalDenetle(sinyal) { if (iptalMi(sinyal)) throw iptalHatasi(); }

// Macrotask yield so the main thread is not blocked.
var _kanal = null, _bekleyenler = [];
function nefes() {
  if (typeof MessageChannel !== 'undefined' && typeof window !== 'undefined') {
    if (!_kanal) {
      _kanal = new MessageChannel();
      _kanal.port1.onmessage = function () { var f = _bekleyenler.shift(); if (f) f(); };
    }
    return new Promise(function (coz) { _bekleyenler.push(coz); _kanal.port2.postMessage(0); });
  }
  return new Promise(function (coz) { setTimeout(coz, 0); });
}
function simdi() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
// A ticker that yields at most once every `ms` milliseconds.
function nefesci(ms) {
  var son = simdi();
  return function () {
    if (simdi() - son < (ms || 30)) return null;
    return nefes().then(function () { son = simdi(); });
  };
}

function mulberry32(tohum) {
  var a = tohum >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function karistir(dizi, rnd) {
  for (var i = dizi.length - 1; i > 0; i--) {
    var j = Math.floor(rnd() * (i + 1)); var t = dizi[i]; dizi[i] = dizi[j]; dizi[j] = t;
  }
  return dizi;
}
function fnv1a(s) {
  var h = 0x811c9dc5;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function b64Yaz(bayt) {
  if (typeof Buffer !== 'undefined' && typeof window === 'undefined') return Buffer.from(bayt.buffer, bayt.byteOffset, bayt.byteLength).toString('base64');
  var s = '', P = 0x8000;
  for (var i = 0; i < bayt.length; i += P) s += String.fromCharCode.apply(null, bayt.subarray(i, i + P));
  return btoa(s);
}
function b64Oku(s) {
  if (typeof Buffer !== 'undefined' && typeof window === 'undefined') { var b = Buffer.from(s, 'base64'); return new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
  var ikili = atob(s), n = ikili.length, u = new Uint8Array(n);
  for (var i = 0; i < n; i++) u[i] = ikili.charCodeAt(i);
  return u;
}
function f32B64(f) { return b64Yaz(new Uint8Array(f.buffer, f.byteOffset, f.byteLength)); }
function b64F32(s) { var u = b64Oku(s); return new Float32Array(u.buffer, 0, u.byteLength >> 2); }

function diziMi(x) { return Array.isArray(x); }
function vektorMu(x) { return x instanceof Float32Array || x instanceof Float64Array || (diziMi(x) && x.length > 0 && typeof x[0] === 'number'); }
function nesneMi(x) { return x !== null && typeof x === 'object' && !diziMi(x); }
function metinMi(x) { return typeof x === 'string'; }
function kopya(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }

// read / write a field through an "a.b.0.c" path
function alanOku(nesne, yol) {
  if (nesne == null || yol == null || yol === '') return nesne;
  if (Object.prototype.hasOwnProperty.call(nesne, yol)) return nesne[yol];
  var p = String(yol).split('.'), o = nesne;
  for (var i = 0; i < p.length; i++) {
    if (o == null) return undefined;
    if (!Object.prototype.hasOwnProperty.call(Object(o), p[i])) return undefined;
    o = o[p[i]];
  }
  return o;
}
var YASAK_ANAHTAR = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };
function alanYaz(nesne, yol, deger) {
  var p = String(yol).split('.'), o = nesne;
  for (var i = 0; i < p.length; i++) if (YASAK_ANAHTAR[p[i]]) throw YZHata('alan', 'Geçersiz alan adı: "' + yol + '"');
  for (i = 0; i < p.length - 1; i++) {
    // inner objects along the path are copied on write: the row is a shallow copy, so the caller's input object (nested fields included) is never mutated
    o[p[i]] = nesneMi(o[p[i]]) && Object.getPrototypeOf(o[p[i]]) === Object.prototype ? Object.assign({}, o[p[i]]) : (nesneMi(o[p[i]]) ? o[p[i]] : {});
    o = o[p[i]];
  }
  o[p[p.length - 1]] = deger;
}
// "{field}" template
function sablonDoldur(sablon, satir) {
  return String(sablon).replace(/\{([^{}\s]+)\}/g, function (_, ad) {
    var d = alanOku(satir, ad);
    if (d == null) return '';
    return typeof d === 'object' ? JSON.stringify(d) : String(d);
  });
}

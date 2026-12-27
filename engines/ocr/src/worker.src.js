/* YZ Çekirdek: OCR engine (on top of tesseract.js-core, classic worker).
 * build.mjs concatenates this file with the tesseract-core glue code and wraps it into a single IIFE as
 * dist/worker.js. The __CEKIRDEK_SIMD / __CEKIRDEK_DUZ factories come from there.
 * Protocol: main → {id, op, args}; worker → {id, ev:'ilerleme'|'bitti'|'hata', veri}
 */
'use strict';

var SURUM = '__OCR_SURUM__';
var G = self;

/* ------------------------------------------------------------------ error */
function Hata(kod, mesaj, ek) {
  var e = new Error(mesaj);
  e.kod = kod;
  if (ek) e.ek = ek;
  return e;
}
function hataVerisi(e) {
  if (e && e.kod) return { kod: e.kod, mesaj: e.message, ek: e.ek || null, ayrinti: e.ek || null };
  return { kod: 'OCR_HATA', mesaj: 'OCR sırasında beklenmeyen hata: ' + (e && e.message ? e.message : String(e)) };
}

/* ------------------------------------------------------------------ state */
var D = {
  hazir: false,
  simd: false,
  varyant: null,
  wasmModul: null,      // compiled WebAssembly.Module (kept so that re-instantiation is cheap)
  fabrika: null,
  M: null,              // emscripten module
  api: null,
  apiDil: null,
  diller: {},           // language -> Uint8Array (decompressed traineddata)
  ayar: {},
  aktif: null,          // {id, iptal:false}
  tessSurum: null,
  sonLog: []
};

var SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

function gonder(id, ev, veri, transfer) {
  G.postMessage({ id: id, ev: ev, veri: veri }, transfer || []);
}

/* ------------------------------------------------------------------ helpers */
async function blobBayt(b) {
  if (b instanceof Uint8Array) return b;
  if (b instanceof ArrayBuffer) return new Uint8Array(b);
  if (b && typeof b.arrayBuffer === 'function') return new Uint8Array(await b.arrayBuffer());
  throw Hata('OCR_VARLIK', 'OCR varlığı okunamadı (Blob ya da ArrayBuffer bekleniyordu).');
}
async function gzipAc(u8) {
  if (!(u8[0] === 0x1f && u8[1] === 0x8b)) return u8;
  if (typeof DecompressionStream !== 'function') {
    throw Hata('OCR_GZIP', 'Bu tarayıcı sıkıştırılmış dil verisini açamıyor (DecompressionStream yok). Güncel Chrome/Edge kullanın.');
  }
  var s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
function simdVar() {
  try { return WebAssembly.validate(SIMD_PROBE); } catch (e) { return false; }
}
function simdi() { return performance.now(); }

/* ------------------------------------------------------------------ start */
function varlikBul(varliklar, re) {
  var adlar = Object.keys(varliklar || {});
  for (var i = 0; i < adlar.length; i++) if (re.test(adlar[i])) return { ad: adlar[i], veri: varliklar[adlar[i]] };
  return null;
}

async function modulKur() {
  D.sonLog = [];
  var M = await D.fabrika({
    instantiateWasm: function (imports, basarili) {
      WebAssembly.instantiate(D.wasmModul, imports).then(function (inst) {
        D.bellek = null;
        for (var k in inst.exports) if (inst.exports[k] instanceof WebAssembly.Memory) D.bellek = inst.exports[k];
        basarili(inst, D.wasmModul);
      });
      return {};
    },
    print: function (s) { logEkle(s); },
    printErr: function (s) { logEkle(s); },
    TesseractProgress: function (yuzde) { ilerlemeKancasi(yuzde); }
  });
  var d;
  for (d in D.diller) M.FS.writeFile('./' + d + '.traineddata', D.diller[d]);
  D.M = M;
  D.api = null;
  D.apiDil = null;
  D.api2 = null;
  D.api2Dil = null;
}
function logEkle(s) {
  if (D.sonLog.length < 50) D.sonLog.push(String(s));
}

async function baslat(args) {
  var varliklar = (args && args.varliklar) || {};
  D.ayar = (args && args.ayar) || {};
  D.simd = simdVar() && D.ayar.simd !== false;

  var wSimd = varlikBul(varliklar, /tesseract-core-simd-lstm\.wasm$/);
  var wDuz = varlikBul(varliklar, /tesseract-core-lstm\.wasm$/);
  var secilen = null;
  if (D.simd && wSimd) { secilen = wSimd; D.fabrika = __CEKIRDEK_SIMD; D.varyant = 'simd-lstm'; }
  else if (wDuz) { secilen = wDuz; D.fabrika = __CEKIRDEK_DUZ; D.varyant = 'lstm'; }
  else if (wSimd && !D.simd) {
    throw Hata('OCR_SIMD_YOK', 'Bu tarayıcı WebAssembly SIMD desteklemiyor ve SIMD\'siz OCR çekirdeği pakete eklenmemiş. Güncel Chrome/Edge kullanın.');
  } else {
    throw Hata('OCR_CEKIRDEK_YOK', 'OCR çalışma zamanı (tesseract-core-simd-lstm.wasm) bulunamadı. Bu dosyaya OCR motoru gömülmemiş.');
  }

  var dilAdlari = Object.keys(varliklar).filter(function (a) { return /\.traineddata(\.gz)?$/.test(a); });
  if (!dilAdlari.length) {
    throw Hata('OCR_DIL_YOK', 'OCR dil verisi (tur.traineddata) bulunamadı. Bu dosyaya OCR modeli gömülmemiş.');
  }

  var wasmBayt = await blobBayt(secilen.veri);
  try {
    D.wasmModul = await WebAssembly.compile(wasmBayt);
  } catch (e) {
    throw Hata('OCR_WASM', 'OCR çekirdeği derlenemedi: ' + e.message);
  }
  wasmBayt = null;

  D.diller = {};
  for (var i = 0; i < dilAdlari.length; i++) {
    var m = /([A-Za-z_]+)\.traineddata(\.gz)?$/.exec(dilAdlari[i]);
    var dil = m[1];
    D.diller[dil] = await gzipAc(await blobBayt(varliklar[dilAdlari[i]]));
  }
  await modulKur();
  var varsayilan = varsayilanDil(D.ayar.dil);
  apiHazirla(varsayilan);
  D.hazir = true;
  return durum();
}

/* ayar.diller (the list in the manifest role) are the "loaded languages", NOT the default recognition language; the default is set by ayar.dil. */
function varsayilanDil(istenen) {
  var mevcut = Object.keys(D.diller);
  var liste;
  if (istenen) liste = Array.isArray(istenen) ? istenen.slice() : String(istenen).split('+');
  else {
    // measurement-based default: "tur" only (tur+eng raises the Turkish letter error from 0.1% to 2-3.5%); eng is used for the q repair
    liste = mevcut.indexOf('tur') >= 0 ? ['tur'] : mevcut.slice();
  }
  var eksik = liste.filter(function (d) { return mevcut.indexOf(d) < 0; });
  if (eksik.length) {
    throw Hata('OCR_DIL_EKSIK', 'İstenen OCR dili yüklü değil: ' + eksik.join(', ') + '. Yüklü diller: ' + mevcut.join(', ') + '.', { eksik: eksik, mevcut: mevcut });
  }
  return liste.join('+');
}

function apiHazirla(dil) {
  if (D.api && D.apiDil === dil) return;
  var M = D.M;
  if (D.api) { try { D.api.End(); } catch (e) { /* ignore */ } D.api = null; }
  var api = new M.TessBaseAPI();
  var st = api.Init(null, dil, M.OEM_LSTM_ONLY);
  if (st === -1 || st === 1) {
    throw Hata('OCR_INIT', 'OCR dil verisi açılamadı (' + dil + '). Dosya bozuk ya da bu çekirdekle uyumsuz olabilir.', { log: D.sonLog.slice(-5) });
  }
  D.api = api;
  D.apiDil = dil;
  if (!D.tessSurum) { try { D.tessSurum = api.Version(); } catch (e) { D.tessSurum = null; } }
}

/* Auxiliary language API (q repair): a second TessBaseAPI instance independent of the main API. */
function yardimciApi(dil) {
  if (D.api2 && D.api2Dil === dil) return D.api2;
  if (D.api2) { try { D.api2.End(); } catch (e) { /* ignore */ } D.api2 = null; }
  var api = new D.M.TessBaseAPI();
  var st = api.Init(null, dil, D.M.OEM_LSTM_ONLY);
  if (st === -1 || st === 1) return null;
  D.api2 = api; D.api2Dil = dil;
  return api;
}

function yiginBayt() { try { return D.bellek ? D.bellek.buffer.byteLength : 0; } catch (e) { return 0; } }
function durum() {
  return {
    surum: SURUM, hazir: D.hazir, varyant: D.varyant, simd: D.simd,
    tesseract: D.tessSurum, diller: Object.keys(D.diller), etkinDil: D.apiDil,
    yiginBayt: yiginBayt(), yenidenKurma: D.yenidenKurma || 0
  };
}

/* ------------------------------------------------------------------ cancellation */
/* Note: recognition (api.Recognize) is synchronous; no message can be processed meanwhile. On file:// there is no SharedArrayBuffer
 * and a blob worker cannot read another blob: URL synchronously (XHR/importScripts NetworkError; tried). For that reason
 * in-worker cancellation only applies between stages and to queued jobs; for a hard cancel in the middle of recognition
 * the client kills the worker and rebuilds it (client.js). */
var sonIlerleme = 0;
function ilerlemeKancasi(yuzde) {
  var is = D.aktif;
  if (!is) return;
  var t = simdi();
  if (t - sonIlerleme > 120) {
    sonIlerleme = t;
    gonder(is.id, 'ilerleme', { asama: 'tanima', oran: Math.max(0, Math.min(1, yuzde / 100)) });
  }
}
function iptalKontrol(is) {
  if (is && is.iptal) throw Hata('IPTAL', 'İşlem iptal edildi.');
}
function nefes() { return new Promise(function (r) { setTimeout(r, 0); }); }

/* ------------------------------------------------------------------ image input */
async function gorselAl(g) {
  // -> {w, h, rgba:Uint8ClampedArray, kaynak: CanvasImageSource (for scaling)}
  if (!g) throw Hata('OCR_GORSEL', 'Okunacak görsel verilmedi.');
  var bmp = null;
  if (typeof ImageBitmap !== 'undefined' && g instanceof ImageBitmap) bmp = g;
  else if (typeof Blob !== 'undefined' && g instanceof Blob) {
    try { bmp = await createImageBitmap(g); }
    catch (e) { throw Hata('OCR_GORSEL', 'Görsel çözülemedi. PNG, JPEG, WebP ya da BMP biçiminde bir görsel verin.'); }
  } else if (g.data && g.width && g.height) {
    var c0 = new OffscreenCanvas(g.width, g.height);
    var id0 = (typeof ImageData !== 'undefined' && g instanceof ImageData) ? g
      : new ImageData(new Uint8ClampedArray(g.data.buffer || g.data, g.data.byteOffset || 0, g.width * g.height * 4), g.width, g.height);
    c0.getContext('2d').putImageData(id0, 0, 0);
    return { w: g.width, h: g.height, rgba: id0.data, kaynak: c0 };
  } else {
    throw Hata('OCR_GORSEL', 'Desteklenmeyen görsel türü. Blob, ImageBitmap ya da ImageData verin.');
  }
  var w = bmp.width, h = bmp.height;
  if (!w || !h) throw Hata('OCR_GORSEL', 'Görsel boş (0 piksel).');
  var c = new OffscreenCanvas(w, h);
  var ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h); // transparent PNGs are placed on a white background
  ctx.drawImage(bmp, 0, 0);
  var rgba = ctx.getImageData(0, 0, w, h).data;
  if (bmp.close) bmp.close();
  return { w: w, h: h, rgba: rgba, kaynak: c };
}

/* ------------------------------------------------------------------ preprocessing pieces */
function griYap(rgba, n) {
  var g = new Uint8Array(n);
  for (var i = 0, j = 0; i < n; i++, j += 4) {
    g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29 + 128) >> 8;
  }
  return g;
}
function histogram(g) {
  var h = new Uint32Array(256);
  for (var i = 0; i < g.length; i++) h[g[i]]++;
  return h;
}
function otsu(h, n) {
  var top = 0, i;
  for (i = 0; i < 256; i++) top += i * h[i];
  var wB = 0, sB = 0, enIyi = 0, esik = 127;
  for (i = 0; i < 256; i++) {
    wB += h[i];
    if (!wB) continue;
    var wF = n - wB;
    if (!wF) break;
    sB += i * h[i];
    var mB = sB / wB, mF = (top - sB) / wF;
    var v = wB * wF * (mB - mF) * (mB - mF);
    if (v > enIyi) { enIyi = v; esik = i; }
  }
  return esik;
}
function yuzdelik(h, n, p) {
  var hedef = n * p, t = 0;
  for (var i = 0; i < 256; i++) { t += h[i]; if (t >= hedef) return i; }
  return 255;
}

/* Connected components: 8-neighbourhood over the dark (mask=1) pixels; only the boxes are returned. */
function bilesenler(maske, w, h, azami) {
  var gor = new Uint8Array(w * h);
  var yigin = new Int32Array(w * h > 4e6 ? 4e6 : w * h);
  var kutular = [];
  for (var y0 = 0; y0 < h; y0++) {
    for (var x0 = 0; x0 < w; x0++) {
      var p0 = y0 * w + x0;
      if (!maske[p0] || gor[p0]) continue;
      var sp = 0, minx = x0, maxx = x0, miny = y0, maxy = y0, alan = 0;
      yigin[sp++] = p0; gor[p0] = 1;
      while (sp > 0) {
        var p = yigin[--sp];
        var py = (p / w) | 0, px = p - py * w;
        alan++;
        if (px < minx) minx = px; if (px > maxx) maxx = px;
        if (py < miny) miny = py; if (py > maxy) maxy = py;
        for (var dy = -1; dy <= 1; dy++) {
          var ny = py + dy;
          if (ny < 0 || ny >= h) continue;
          for (var dx = -1; dx <= 1; dx++) {
            var nx = px + dx;
            if (nx < 0 || nx >= w) continue;
            var q = ny * w + nx;
            if (maske[q] && !gor[q] && sp < yigin.length) { gor[q] = 1; yigin[sp++] = q; }
          }
        }
      }
      kutular.push([minx, miny, maxx - minx + 1, maxy - miny + 1, alan]);
      if (azami && kutular.length >= azami) return kutular;
    }
  }
  return kutular;
}

/* Letter height estimate (in source pixels). Returns: {yukseklik, n} ; yukseklik=0 if not found */
function harfYuksekligi(maske, w, h) {
  var ks = bilesenler(maske, w, h, 60000);
  var hs = [];
  for (var i = 0; i < ks.length; i++) {
    var k = ks[i];
    if (k[3] < 4 || k[3] > h / 3 || k[2] > k[3] * 6 || k[2] < 2 || k[4] < 6) continue;
    hs.push(k[3]);
  }
  if (hs.length < 8) return { yukseklik: 0, n: hs.length };
  hs.sort(function (a, b) { return a - b; });
  var p75 = hs[Math.floor(hs.length * 0.75)];
  // drop small pieces such as dots, commas, diacritics; the median of the rest ≈ between x-height and capital height
  var alt = p75 * 0.55, ust = p75 * 2.2;
  var sec = hs.filter(function (v) { return v >= alt && v <= ust; });
  return { yukseklik: sec[Math.floor(sec.length / 2)], n: sec.length, p75: p75 };
}

/* Skew estimate: the angle that maximises the sharpness of the horizontal projection profile (degrees, clockwise +). */
function egimBul(maske, w, h, azamiAci) {
  var adim = Math.max(1, Math.round(Math.max(w, h) / 1200));
  var xs = [], ys = [];
  for (var y = 0; y < h; y += adim) {
    for (var x = 0; x < w; x += adim) {
      if (maske[y * w + x]) { xs.push(x / adim); ys.push(y / adim); }
    }
  }
  var n = xs.length;
  if (n < 200) return { aci: 0, guven: 0 };
  if (n > 60000) {
    var at = Math.ceil(n / 60000), xs2 = [], ys2 = [];
    for (var i = 0; i < n; i += at) { xs2.push(xs[i]); ys2.push(ys[i]); }
    xs = xs2; ys = ys2; n = xs.length;
  }
  var W = Math.ceil(w / adim), H = Math.ceil(h / adim);
  var boy = W + H + 4;
  var kutu = new Float64Array(boy);
  function skor(derece) {
    var a = derece * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    kutu.fill(0);
    for (var i = 0; i < n; i++) {
      var yy = ys[i] * c - xs[i] * s + W;
      var b = yy | 0;
      if (b >= 0 && b < boy) kutu[b]++;
    }
    var t = 0;
    for (var j = 1; j < boy; j++) { var d = kutu[j] - kutu[j - 1]; t += d * d; }
    return t;
  }
  var A = azamiAci || 15;
  var s0 = skor(0), enIyi = s0, aci = 0, a;
  for (a = -A; a <= A; a += 0.5) { var v = skor(a); if (v > enIyi) { enIyi = v; aci = a; } }
  var orta = aci;
  for (a = orta - 0.5; a <= orta + 0.5; a += 0.1) { var v2 = skor(a); if (v2 > enIyi) { enIyi = v2; aci = a; } }
  return { aci: Math.round(aci * 10) / 10, guven: s0 > 0 ? enIyi / s0 : 0 };
}


/* Local background (region based): large connected regions of flat colour are "background" (page, button, selected row, header band).
 * Every non-background pixel (letter ink, anti-aliasing, line) takes the level of the nearest background region.
 * |gray - background| then gives "ink" independent of polarity; the halo of window-based methods does not occur.
 * Returns: {bg:Uint8Array, zeminOran}; if zeminOran is low (noisy scan / photo) the method is not suitable. */
function yerelZemin(g, w, h, harf) {
  var n = w * h, TOL = 7;
  var hh = harf || 9;
  var Abuyuk = 12 * hh * hh, Akucuk = 4 * hh * hh;
  var etiket = new Uint8Array(n);       // 0: not visited, 1: not background, 2: background
  var bg = new Uint8Array(n);
  var yigin = new Int32Array(n);
  var kuyruk = new Int32Array(n), kb = 0, ks = 0;
  var zeminPiksel = 0;
  for (var p0 = 0; p0 < n; p0++) {
    if (etiket[p0]) continue;
    var tohum = g[p0], alt = tohum - TOL, ust = tohum + TOL;
    var sp = 0, bas = 0;
    yigin[sp++] = p0; etiket[p0] = 1;
    var minx = w, maxx = 0, miny = h, maxy = 0;
    // use the stack as the region's pixel list at the same time (bas..sp)
    while (bas < sp) {
      var p = yigin[bas++];
      var py = (p / w) | 0, px = p - py * w, q, v;
      if (px < minx) minx = px; if (px > maxx) maxx = px;
      if (py < miny) miny = py; if (py > maxy) maxy = py;
      if (px > 0) { q = p - 1; if (!etiket[q]) { v = g[q]; if (v >= alt && v <= ust) { etiket[q] = 1; yigin[sp++] = q; } } }
      if (px < w - 1) { q = p + 1; if (!etiket[q]) { v = g[q]; if (v >= alt && v <= ust) { etiket[q] = 1; yigin[sp++] = q; } } }
      if (py > 0) { q = p - w; if (!etiket[q]) { v = g[q]; if (v >= alt && v <= ust) { etiket[q] = 1; yigin[sp++] = q; } } }
      if (py < h - 1) { q = p + w; if (!etiket[q]) { v = g[q]; if (v >= alt && v <= ust) { etiket[q] = 1; yigin[sp++] = q; } } }
    }
    var alan = sp, bw = maxx - minx + 1, bh = maxy - miny + 1;
    var zemin = alan >= Abuyuk || (alan >= Akucuk && bw >= 2 * hh && bh >= 1.2 * hh && alan >= 0.5 * bw * bh);
    if (zemin) {
      zeminPiksel += alan;
      for (var i = 0; i < sp; i++) { var z = yigin[i]; etiket[z] = 2; bg[z] = tohum; kuyruk[ks++] = z; }
    }
  }
  yigin = null;
  if (ks === 0) return { bg: null, zeminOran: 0 };
  // multi-source expansion: non-background pixels take the nearest background level
  while (kb < ks) {
    var c = kuyruk[kb++], cy = (c / w) | 0, cx = c - cy * w, d, b = bg[c];
    if (cx > 0) { d = c - 1; if (etiket[d] === 1) { etiket[d] = 3; bg[d] = b; kuyruk[ks++] = d; } }
    if (cx < w - 1) { d = c + 1; if (etiket[d] === 1) { etiket[d] = 3; bg[d] = b; kuyruk[ks++] = d; } }
    if (cy > 0) { d = c - w; if (etiket[d] === 1) { etiket[d] = 3; bg[d] = b; kuyruk[ks++] = d; } }
    if (cy < h - 1) { d = c + w; if (etiket[d] === 1) { etiket[d] = 3; bg[d] = b; kuyruk[ks++] = d; } }
  }
  return { bg: bg, zeminOran: zeminPiksel / n };
}

/* Local normalisation: output = dark "ink" on a white background (|gray - local background|), independent of polarity.
 * cizgiSil: removes horizontal / vertical lines too long to be text (table rules, button borders, underlines). */
function yerelNormal(g, w, h, harf, sec) {
  var n = w * h, i;
  var yz = yerelZemin(g, w, h, harf);
  if (!yz.bg || yz.zeminOran < (sec.yerelEsik == null ? 0.45 : sec.yerelEsik)) return { gri: null, zeminOran: yz.zeminOran };
  var bg = yz.bg;
  var ink = new Uint8Array(n);
  var hist = new Uint32Array(256);
  for (i = 0; i < n; i++) { var d = g[i] - bg[i]; if (d < 0) d = -d; if (d < 10) d = 0; else if (d > 254) d = 254; /* 255 = "line to be erased" marker; pure black/white text must not be confused with it */ ink[i] = d; hist[d]++; }
  bg = null;
  // K: upper level of the distinct ink pixels (>=24)
  var top = 0, t = 0, K = 255;
  for (i = 24; i < 256; i++) top += hist[i];
  if (top > 0) { var hed = top * 0.9; for (i = 24; i < 256; i++) { t += hist[i]; if (t >= hed) { K = i; break; } } }
  if (K < 48) K = 48;
  var T = Math.max(20, Math.round(K * 0.3));
  if (sec.cizgiSil !== false) {
    // low threshold for the line run: light gray table rules (ink ~25) must be caught too
    var Tc = Math.min(T, 14);
    var Lx = Math.max(40, Math.round((harf || 9) * 6)), Ly = Math.max(36, Math.round((harf || 9) * 4));
    var x, y, bas, j;
    for (y = 0; y < h; y++) {
      bas = -1;
      for (x = 0; x <= w; x++) {
        var m = x < w && ink[y * w + x] > Tc;
        if (m && bas < 0) bas = x;
        else if (!m && bas >= 0) {
          if (x - bas >= Lx) for (j = bas; j < x; j++) ink[y * w + j] = 255; // mark (erased below)
          bas = -1;
        }
      }
    }
    for (x = 0; x < w; x++) {
      bas = -1;
      for (y = 0; y <= h; y++) {
        var m2 = y < h && ink[y * w + x] > Tc;
        if (m2 && bas < 0) bas = y;
        else if (!m2 && bas >= 0) {
          if (y - bas >= Ly) {
            // long vertical run; pixels crossing horizontal erase marks (255) may have extended the run: count it as a line anyway
            var gercek = 0; for (j = bas; j < y; j++) if (ink[j * w + x] !== 255) gercek++;
            if (gercek >= Ly * 0.6 || gercek === 0) for (j = bas; j < y; j++) ink[j * w + x] = 255;
          }
          bas = -1;
        }
      }
    }
  }
  if (sec.cizgiSil !== false) {
    // frame clean-up: if the component attached to an erased line has the shape of a box / frame (corner arcs included) erase all of it
    var hh = harf || 9, gor = new Uint8Array(n), liste = new Int32Array(n);
    for (var s0 = 0; s0 < n; s0++) {
      if (ink[s0] !== 255 || gor[s0]) continue;
      var sp = 0, bs = 0, minx = w, maxx = 0, miny = h, maxy = 0;
      liste[sp++] = s0; gor[s0] = 1;
      while (bs < sp) {
        var c = liste[bs++], cy = (c / w) | 0, cx = c - cy * w;
        if (cx < minx) minx = cx; if (cx > maxx) maxx = cx; if (cy < miny) miny = cy; if (cy > maxy) maxy = cy;
        for (var dy = -1; dy <= 1; dy++) {
          var ny = cy + dy; if (ny < 0 || ny >= h) continue;
          for (var dx = -1; dx <= 1; dx++) {
            var nx = cx + dx; if (nx < 0 || nx >= w) continue;
            var qq = ny * w + nx;
            if (!gor[qq] && ink[qq] > T) { gor[qq] = 1; liste[sp++] = qq; }
          }
        }
      }
      if (maxy - miny + 1 >= 1.8 * hh && maxx - minx + 1 >= 3 * hh) for (var li = 0; li < sp; li++) ink[liste[li]] = 255;
    }
    gor = null; liste = null;
  }
  var lut = new Uint8Array(256);
  for (i = 0; i < 256; i++) { var v = 255 - Math.round(i * 255 / K); lut[i] = v < 0 ? 0 : v; }
  var out = new Uint8Array(n);
  if (sec.cizgiSil !== false) {
    // erase the marked (255) pixels and their anti-aliased neighbours
    for (i = 0; i < n; i++) out[i] = ink[i] === 255 ? 255 : lut[ink[i]];
    for (i = 0; i < n; i++) {
      if (ink[i] !== 255) continue;
      var px = i % w;
      if (px > 0 && ink[i - 1] < T * 2) out[i - 1] = 255;
      if (px < w - 1 && ink[i + 1] < T * 2) out[i + 1] = 255;
      if (i >= w && ink[i - w] < T * 2) out[i - w] = 255;
      if (i < n - w && ink[i + w] < T * 2) out[i + w] = 255;
    }
  } else {
    for (i = 0; i < n; i++) out[i] = lut[ink[i]];
  }
  return { gri: out, K: K, T: T, zeminOran: yz.zeminOran };
}

/* ------------------------------------------------------------------ preprocessing main flow */
var ONAYAR = {
  // defaults tuned from measurements (see README "Measurements")
  hedefYukseklik: __HEDEF_YUKSEKLIK__,
  hedefGurultulu: 30,
  genislet: __GENISLET__,
  azamiOlcek: 5,
  asgariOlcek: 0.5,
  azamiPiksel: 16e6,
  kenar: 12
};

function tuvalBirak(c) { try { if (c) { c.width = 0; c.height = 0; } } catch (e) { /* ignore */ } }
function hazirla(gor, sec) {
  var w = gor.w, h = gor.h, n = w * h;
  var bilgi = { w: w, h: h };
  var gri = griYap(gor.rgba, n);
  var hist = histogram(gri);
  var esik = otsu(hist, n);
  var koyuSayisi = 0, i;
  for (i = 0; i <= esik; i++) koyuSayisi += hist[i];
  var koyuOran = koyuSayisi / n;
  var ters = sec.ters === true || (sec.ters !== false && koyuOran > 0.5);
  bilgi.ters = ters; bilgi.otsu = esik; bilgi.koyuOran = Math.round(koyuOran * 1000) / 1000;

  // text=1 mask (at source resolution), for the scale and skew estimates
  var maske = new Uint8Array(n);
  if (ters) { for (i = 0; i < n; i++) maske[i] = gri[i] > esik ? 1 : 0; }
  else { for (i = 0; i < n; i++) maske[i] = gri[i] <= esik ? 1 : 0; }

  // background colour: mean of the pixels in the background class (for the edge padding and the rotation corners)
  var zr = 0, zg = 0, zb = 0, zn = 0, at = Math.max(1, Math.floor(n / 200000));
  for (i = 0; i < n; i += at) {
    if (!maske[i]) { zr += gor.rgba[i * 4]; zg += gor.rgba[i * 4 + 1]; zb += gor.rgba[i * 4 + 2]; zn++; }
  }
  if (zn) { zr = Math.round(zr / zn); zg = Math.round(zg / zn); zb = Math.round(zb / zn); } else { zr = zg = zb = ters ? 0 : 255; }

  // letter height (for the local normalisation window and the scale)
  var hy = harfYuksekligi(maske, w, h);
  var kaynak = gor.kaynak;
  // yerel: true | false | 'oto' (default 'oto': on for a flat-background screenshot, off for a noisy scan)
  var yn = sec.yerel === false ? null : yerelNormal(gri, w, h, hy.yukseklik, sec);
  if (yn) bilgi.zeminOran = Math.round(yn.zeminOran * 1000) / 1000;
  if (yn && yn.gri) {
    gri = yn.gri;
    bilgi.yerel = { K: yn.K };
    for (i = 0; i < n; i++) maske[i] = gri[i] < 128 ? 1 : 0;
    var hy2 = harfYuksekligi(maske, w, h);
    if (hy2.yukseklik > 0) hy = hy2;
    // put the processed gray image on a scalable canvas
    var idn = new ImageData(w, h), dd = idn.data;
    for (i = 0; i < n; i++) { var q = i * 4; dd[q] = dd[q + 1] = dd[q + 2] = gri[i]; dd[q + 3] = 255; }
    kaynak = new OffscreenCanvas(w, h);
    kaynak.getContext('2d').putImageData(idn, 0, 0);
    ters = false; bilgi.ters = false;
    zr = zg = zb = 255;
  } else bilgi.yerel = false;
  gri = null;

  // scale
  var olcek = 1;
  if (typeof sec.olcek === 'number' && sec.olcek > 0) olcek = sec.olcek;
  else if (sec.olcek !== false) {
    if (hy.yukseklik > 0) {
      // a noisy / blurry scan (local normalisation off) wants a larger target: see the README measurements
      var hedef = sec.hedefYukseklik || (bilgi.yerel ? ONAYAR.hedefYukseklik : ONAYAR.hedefGurultulu);
      olcek = hedef / hy.yukseklik;
      if (olcek > 0.8 && olcek < 1.25) olcek = 1; // already suitable: avoid resampling blur
    }
    olcek = Math.max(ONAYAR.asgariOlcek, Math.min(ONAYAR.azamiOlcek, olcek));
  }
  var azP = sec.azamiPiksel || ONAYAR.azamiPiksel;
  if (n * olcek * olcek > azP) olcek = Math.sqrt(azP / n);
  bilgi.harfYuksekligi = hy.yukseklik; bilgi.olcek = Math.round(olcek * 1000) / 1000;

  // skew
  var aci = 0;
  if (typeof sec.egim === 'number') aci = sec.egim;
  else if (sec.egim === true || sec.egim === 'oto') {
    var e = egimBul(maske, w, h, sec.azamiEgim);
    bilgi.egimGuven = Math.round(e.guven * 100) / 100;
    if (Math.abs(e.aci) >= 0.3 && e.guven >= 1.15) aci = e.aci;
  }
  bilgi.egim = aci;
  maske = null;

  // target canvas: scale + (if any) rotation + margin
  var rad = aci * Math.PI / 180, co = Math.cos(rad), si = Math.sin(rad);
  var kenar = Math.round(ONAYAR.kenar * Math.max(1, olcek));
  var gx = (typeof sec.genislet === 'number' && sec.genislet > 0) ? sec.genislet : ONAYAR.genislet; // horizontal stretch (condensed typefaces)
  var dw = Math.ceil((Math.abs(w * co) + Math.abs(h * si)) * olcek * gx) + 2 * kenar;
  var dh = Math.ceil((Math.abs(w * si) + Math.abs(h * co)) * olcek) + 2 * kenar;
  var c = new OffscreenCanvas(dw, dh);
  var ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = 'rgb(' + zr + ',' + zg + ',' + zb + ')';
  ctx.fillRect(0, 0, dw, dh);
  ctx.imageSmoothingEnabled = sec.yumusatma !== false;
  ctx.imageSmoothingQuality = 'high';
  // target = T(dw/2,dh/2) · S(olcek) · R(-aci) · T(-w/2,-h/2) · source
  var a = co * olcek * gx, b = -si * olcek, cc = si * olcek * gx, d = co * olcek;
  var tx = dw / 2 - (a * w / 2 + cc * h / 2), ty = dh / 2 - (b * w / 2 + d * h / 2);
  ctx.setTransform(a, b, cc, d, tx, ty);
  ctx.drawImage(kaynak, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  var rgba2 = ctx.getImageData(0, 0, dw, dh).data;
  // release the canvas memory right away (large canvases pile up when garbage collection is late in the worker)
  ctx = null; tuvalBirak(c); if (kaynak !== gor.kaynak) tuvalBirak(kaynak); tuvalBirak(gor.kaynak);
  var m = dw * dh;
  var g2 = griYap(rgba2, m);
  rgba2 = null;
  if (ters) for (i = 0; i < m; i++) g2[i] = 255 - g2[i];

  // contrast stretch (low-contrast UIs: gray text on a gray background)
  if (sec.kontrast !== false) {
    var h2 = histogram(g2);
    var lo = yuzdelik(h2, m, 0.005), hi = yuzdelik(h2, m, 0.6);
    // hi: background level (most pixels are background); lo: darkest ink
    if (hi - lo > 20 && (lo > 8 || hi < 247)) {
      var lut = new Uint8Array(256), k = 255 / (hi - lo);
      for (i = 0; i < 256; i++) { var v = (i - lo) * k; lut[i] = v < 0 ? 0 : v > 255 ? 255 : v; }
      for (i = 0; i < m; i++) g2[i] = lut[g2[i]];
      bilgi.kontrast = [lo, hi];
    }
  }
  // optional Otsu binarisation
  if (sec.ikili === true || sec.ikili === 'otsu') {
    var e2 = otsu(histogram(g2), m);
    for (i = 0; i < m; i++) g2[i] = g2[i] <= e2 ? 0 : 255;
    bilgi.ikili = e2;
  }
  bilgi.islenen = [dw, dh];
  // target -> source inverse transform
  var det = a * d - b * cc;
  var ters2 = { a: d / det, b: -b / det, c: -cc / det, d: a / det, tx: tx, ty: ty };
  return { gri: g2, w: dw, h: dh, bilgi: bilgi, geri: ters2, olcek: olcek, gx: gx };
}

function kutuGeri(geri, x, y, w, h, W, H) {
  // move an axis-aligned box on the target canvas to source image coordinates (the enclosing box if there is rotation)
  var xs = [x, x + w, x, x + w], ys = [y, y, y + h, y + h];
  var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
  for (var i = 0; i < 4; i++) {
    var px = xs[i] - geri.tx, py = ys[i] - geri.ty;
    var sx = geri.a * px + geri.c * py, sy = geri.b * px + geri.d * py;
    if (sx < minx) minx = sx; if (sx > maxx) maxx = sx;
    if (sy < miny) miny = sy; if (sy > maxy) maxy = sy;
  }
  minx = Math.max(0, Math.min(W, minx)); maxx = Math.max(0, Math.min(W, maxx));
  miny = Math.max(0, Math.min(H, miny)); maxy = Math.max(0, Math.min(H, maxy));
  return [Math.round(minx * 10) / 10, Math.round(miny * 10) / 10, Math.round((maxx - minx) * 10) / 10, Math.round((maxy - miny) * 10) / 10];
}

function pgmYaz(gri, w, h) {
  var bas = 'P5\n' + w + ' ' + h + '\n255\n';
  var out = new Uint8Array(bas.length + gri.length);
  for (var i = 0; i < bas.length; i++) out[i] = bas.charCodeAt(i);
  out.set(gri, bas.length);
  return out;
}

/* ------------------------------------------------------------------ result parsing */
function tsvCoz(tsv, hz) {
  var kelimeler = [], tessSatir = [];
  var ss = tsv.split('\n');
  var son = null;
  for (var i = 0; i < ss.length; i++) {
    var f = ss[i].split('\t');
    if (f.length < 12) continue;
    var seviye = +f[0];
    if (seviye === 4) {
      son = { blok: +f[2], par: +f[3], satir: +f[4], kutuH: [+f[6], +f[7], +f[8], +f[9]], kelimeler: [] };
      tessSatir.push(son);
    } else if (seviye === 5) {
      var metin = f.slice(11).join('\t');
      if (!metin || !metin.trim()) continue;
      var k = {
        metin: metin,
        kutu: kutuGeri(hz.geri, +f[6], +f[7], +f[8], +f[9], hz.bilgi.w, hz.bilgi.h),
        guven: Math.round(parseFloat(f[10]) * 10) / 1000
      };
      Object.defineProperty(k, '_h', { value: [+f[6], +f[7], +f[8], +f[9]], enumerable: false });
      // _g: box in the deskewed frame, at source scale (row / column geometry is computed on it)
      Object.defineProperty(k, '_g', { value: [(+f[6] - hz.geri.tx) / (hz.olcek * hz.gx), (+f[7] - hz.geri.ty) / hz.olcek, +f[8] / (hz.olcek * hz.gx), +f[9] / hz.olcek], enumerable: false });
      kelimeler.push(k);
      if (son) son.kelimeler.push(k);
    }
  }
  return { kelimeler: kelimeler, tessSatir: tessSatir.filter(function (s) { return s.kelimeler.length; }) };
}

function kutuBirlestir(ks) {
  var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (var i = 0; i < ks.length; i++) {
    var k = ks[i].kutu;
    if (k[0] < x0) x0 = k[0]; if (k[1] < y0) y0 = k[1];
    if (k[0] + k[2] > x1) x1 = k[0] + k[2]; if (k[1] + k[3] > y1) y1 = k[1] + k[3];
  }
  return [Math.round(x0 * 10) / 10, Math.round(y0 * 10) / 10, Math.round((x1 - x0) * 10) / 10, Math.round((y1 - y0) * 10) / 10];
}
function kutuBirlestirG(ks) {
  var x0 = 1e9, x1 = -1e9;
  for (var i = 0; i < ks.length; i++) { var k = ks[i]._g; if (k[0] < x0) x0 = k[0]; if (k[0] + k[2] > x1) x1 = k[0] + k[2]; }
  return [x0, 0, x1 - x0, 0];
}
function ortGuven(ks) {
  var t = 0, n = 0;
  for (var i = 0; i < ks.length; i++) { var u = ks[i].metin.length; t += ks[i].guven * u; n += u; }
  return n ? Math.round(t / n * 1000) / 1000 : 0;
}
function ortanca(a) {
  if (!a.length) return 0;
  var b = a.slice().sort(function (x, y) { return x - y; });
  return b[Math.floor(b.length / 2)];
}

/* Group words into visual lines by geometry (vertical overlap), sort left to right within a line. */
function geometriSatirlari(kelimeler) {
  var ks = kelimeler.slice().sort(function (a, b) { return (a._g[1] + a._g[3] / 2) - (b._g[1] + b._g[3] / 2); });
  var satirlar = [];
  for (var i = 0; i < ks.length; i++) {
    var k = ks[i], ky0 = k._g[1], ky1 = k._g[1] + k._g[3], kym = (ky0 + ky1) / 2;
    var enIyi = null, enOrt = 0;
    for (var j = satirlar.length - 1; j >= 0 && j >= satirlar.length - 6; j--) {
      var s = satirlar[j];
      var ort = Math.min(ky1, s.y1) - Math.max(ky0, s.y0);
      var oran = ort / Math.min(k._g[3], s.y1 - s.y0);
      if (oran > 0.5 && kym > s.y0 && kym < s.y1 && oran > enOrt) { enOrt = oran; enIyi = s; }
    }
    if (enIyi) {
      enIyi.kelimeler.push(k);
      // keep the line band fixed at the median height (letters with long tails must not inflate the band)
      var n = enIyi.kelimeler.length;
      enIyi.ym = (enIyi.ym * (n - 1) + kym) / n;
      var yh = ortanca(enIyi.kelimeler.map(function (q) { return q._g[3]; }));
      enIyi.y0 = enIyi.ym - yh / 2; enIyi.y1 = enIyi.ym + yh / 2;
    } else {
      satirlar.push({ y0: ky0, y1: ky1, ym: kym, kelimeler: [k] });
    }
  }
  satirlar.sort(function (a, b) { return a.ym - b.ym; });
  return satirlar.map(function (s) {
    s.kelimeler.sort(function (a, b) { return a._g[0] - b._g[0]; });
    return s.kelimeler;
  });
}

function satirNesnesi(ks) {
  return { metin: ks.map(function (k) { return k.metin; }).join(' '), kutu: kutuBirlestir(ks), guven: ortGuven(ks) };
}

/* Reading-order decision ('oto'): are blocks standing side by side columns of running text (tess order) or table / form cells (geometry)?
 * Criterion: the share of visual lines that contain at least two pieces, each >= 5 words, separated by a wide gap. */
function cokSutunluMu(kelimeler) {
  var satirKs = geometriSatirlari(kelimeler);
  if (satirKs.length < 6) return false;
  var hOrt = ortanca(kelimeler.map(function (k) { return k._g[3]; })) || 10;
  var uzun = 0;
  for (var i = 0; i < satirKs.length; i++) {
    var ks = satirKs[i], parca = 1, say = 1, dolu = 0;
    for (var j = 1; j < ks.length; j++) {
      var bosluk = ks[j]._g[0] - (ks[j - 1]._g[0] + ks[j - 1]._g[2]);
      if (bosluk > 2.2 * hOrt) { if (say >= 5) dolu++; parca++; say = 1; } else say++;
    }
    if (say >= 5) dolu++;
    if (parca >= 2 && dolu >= 2) uzun++;
  }
  return uzun / satirKs.length > 0.3;
}

/* Table mode: rows (geometry) + columns (vertical strips that stay empty in most rows). */
function tabloCikar(kelimeler, sec) {
  var satirKs = geometriSatirlari(kelimeler);
  if (!satirKs.length) return { satirlar: [], sutunlar: [], metin: '' };
  var hOrt = ortanca(kelimeler.map(function (k) { return k._g[3]; })) || 10;
  var asgariBosluk = (sec.sutunBosluk || 1.1) * hOrt;
  var x0 = 1e9, x1 = -1e9, i, j;
  for (i = 0; i < kelimeler.length; i++) {
    x0 = Math.min(x0, kelimeler[i]._g[0]); x1 = Math.max(x1, kelimeler[i]._g[0] + kelimeler[i]._g[2]);
  }
  var X0 = Math.floor(x0), gen = Math.ceil(x1) - X0 + 1;
  // for every x: the number of rows that cover that x (a word, or an inter-word gap < asgariBosluk)
  var say = new Uint16Array(gen + 1);
  var parcaSatir = [];
  for (i = 0; i < satirKs.length; i++) {
    var ks = satirKs[i], parcalar = [], bas = ks[0]._g[0], son = ks[0]._g[0] + ks[0]._g[2], grup = [ks[0]];
    for (j = 1; j < ks.length; j++) {
      var kk = ks[j]._g;
      if (kk[0] - son < asgariBosluk) { son = Math.max(son, kk[0] + kk[2]); grup.push(ks[j]); }
      else { parcalar.push({ a: bas, b: son, ks: grup }); bas = kk[0]; son = kk[0] + kk[2]; grup = [ks[j]]; }
    }
    parcalar.push({ a: bas, b: son, ks: grup });
    parcaSatir.push(parcalar);
  }
  // long single-piece rows (heading, descriptive paragraph) must not spoil column detection: rows with several pieces vote
  var oyVeren = 0;
  for (i = 0; i < parcaSatir.length; i++) {
    if (parcaSatir[i].length < 2 && satirKs.length > 2) continue;
    oyVeren++;
    for (j = 0; j < parcaSatir[i].length; j++) {
      var p = parcaSatir[i][j];
      for (var x = Math.floor(p.a) - X0; x <= Math.ceil(p.b) - X0 && x <= gen; x++) if (x >= 0) say[x]++;
    }
  }
  var ayiricilar = [];
  if (oyVeren >= 2) {
    // the column split is accepted even if a few rows (header row, overflowing cell) close the gap
    var tol = sec.sutunTolerans != null ? Math.floor(oyVeren * sec.sutunTolerans) : (oyVeren >= 6 ? Math.max(1, Math.floor(oyVeren * 0.15)) : 0);
    var bosBas = -1;
    for (var xx = 0; xx <= gen; xx++) {
      var bos = say[xx] <= tol;
      if (bos && bosBas < 0) bosBas = xx;
      if ((!bos || xx === gen) && bosBas >= 0) {
        var bit = bos ? xx : xx - 1;
        if (bosBas > 0 && bit < gen - 1 && bit - bosBas + 1 >= asgariBosluk * 0.9) ayiricilar.push(X0 + (bosBas + bit) / 2);
        bosBas = -1;
      }
    }
  }
  var nSut = ayiricilar.length + 1;
  function sutunNo(xm) { var c = 0; while (c < ayiricilar.length && xm > ayiricilar[c]) c++; return c; }
  var sutunlar = [];
  for (i = 0; i < nSut; i++) sutunlar.push({ x0: 1e9, x1: -1e9 });
  var satirlar = [];
  for (i = 0; i < satirKs.length; i++) {
    var huc = [], hk = [];
    for (j = 0; j < nSut; j++) { huc.push(''); hk.push([]); }
    var tekParca = parcaSatir[i].length < 2 && satirKs.length > 2;
    // every piece (a group of words without a wide gap between them) is one cell: it is written to the column where it starts.
    // That way a heading / overflowing text that crosses a column separator is not split word by word.
    for (j = 0; j < parcaSatir[i].length; j++) {
      var pr = parcaSatir[i][j];
      var c = sutunNo(pr.a + Math.min(hOrt, (pr.b - pr.a) / 2));
      for (var q2 = 0; q2 < pr.ks.length; q2++) {
        if (q2 > 0) {
          // closely spaced neighbouring cells may look like one piece: split if the separator falls on a distinct inter-word gap
          var onceki = pr.ks[q2 - 1]._g, bu = pr.ks[q2]._g, b0 = onceki[0] + onceki[2], b1 = bu[0];
          if (c < ayiricilar.length && b1 - b0 >= 0.6 * hOrt && ayiricilar[c] > b0 && ayiricilar[c] < b1) c++;
        }
        hk[c].push(pr.ks[q2]);
      }
    }
    for (j = 0; j < nSut; j++) {
      huc[j] = hk[j].map(function (q) { return q.metin; }).join(' ');
      if (!tekParca && hk[j].length) {
        var kb = kutuBirlestirG(hk[j]);
        sutunlar[j].x0 = Math.min(sutunlar[j].x0, kb[0]); sutunlar[j].x1 = Math.max(sutunlar[j].x1, kb[0] + kb[2]);
      }
    }
    satirlar.push({ hucreler: huc, kutu: kutuBirlestir(satirKs[i]), guven: ortGuven(satirKs[i]), birlesik: tekParca });
  }
  for (j = 0; j < nSut; j++) if (sutunlar[j].x0 > sutunlar[j].x1) { sutunlar[j].x0 = sutunlar[j].x1 = null; }
  return {
    satirlar: satirlar,
    sutunlar: sutunlar,
    metin: satirlar.map(function (s) { return s.hucreler.join('\t'); }).join('\n')
  };
}

/* ------------------------------------------------------------------ q repair
 * The "tur" model does not recognise the letter q/Q (measured: q→g). "tur+eng" in turn corrupts Turkish letters (measured: İ→I, ı→i, Ş→S).
 * Solution: the page is read with "tur"; words that contain g/G/O and are not in the Turkish dictionary are re-read one by one
 * with "eng". If the English reading differs from the Turkish reading only at g→q / G→Q / O→Q positions, those letters become q. */
var TR_KATLA = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U' };
function qBirlestir(tr, en) {
  var a = Array.from(tr), b = Array.from(en);
  if (a.length !== b.length) return null;
  var degisti = false, ayrisan = 0;
  for (var i = 0; i < a.length; i++) {
    if (a[i] === b[i] || TR_KATLA[a[i]] === b[i]) continue;
    if ((a[i] === 'g' && b[i] === 'q') || ((a[i] === 'G' || a[i] === 'O') && b[i] === 'Q')) { a[i] = b[i]; degisti = true; continue; }
    // differences at other positions: the Turkish reading is kept; if there are many differences (a different word) give up
    ayrisan++;
  }
  if (ayrisan > Math.max(1, Math.floor(a.length / 4))) return null;
  return degisti ? a.join('') : null;
}
function qOnar(kelimeler, hz, sec) {
  var say = { aday: 0, onarilan: 0 };
  if (!D.diller.eng) return say;
  var adaylar = [];
  for (var i = 0; i < kelimeler.length; i++) {
    var k = kelimeler[i], m = k.metin;
    if (m.length < 2 || !/[gG]|O(?=[A-Z])|(?<=[A-Z])O|Ou/.test(m)) continue;
    var cek = m.replace(/^[^A-Za-zÇĞİÖŞÜçğıöşü]+|[^A-Za-zÇĞİÖŞÜçğıöşü]+$/g, '');
    if (cek.length < 2) continue;
    var gecerli = 0;
    try { gecerli = D.api.IsValidWord(cek) || D.api.IsValidWord(cek.toLocaleLowerCase('tr')); } catch (e) { gecerli = 0; }
    if (gecerli) continue;
    adaylar.push(k);
  }
  say.aday = adaylar.length;
  if (!adaylar.length || adaylar.length > (sec.qAzami || 400)) return say;
  var api2 = yardimciApi('eng');
  if (!api2) return say;
  api2.SetVariable('tessedit_pageseg_mode', '8');
  api2.SetVariable('user_defined_dpi', String(sec.dpi || 300));
  api2.SetVariable('debug_file', '/dev/null');
  if (api2.SetImageFile(1, 0) === 1) return say;
  for (var j = 0; j < adaylar.length; j++) {
    var w = adaylar[j], kh = w._h, pay = Math.max(3, Math.round(kh[3] * 0.25));
    var x = Math.max(0, kh[0] - pay), y = Math.max(0, kh[1] - pay);
    api2.SetRectangle(x, y, Math.min(hz.w - x, kh[2] + 2 * pay), Math.min(hz.h - y, kh[3] + 2 * pay));
    api2.Recognize(null);
    var en = (api2.GetUTF8Text() || '').trim();
    if (!en || en.indexOf('q') < 0 && en.indexOf('Q') < 0) continue;
    var yeni = qBirlestir(w.metin, en);
    if (!yeni) {
      // if the length does not match ("Quincy" → tur: "Guliney"): if the Turkish reading has no Turkish-specific letter and the English
      // reading is a confident (>= 85%) word of similar length made of ASCII letters only, the English reading is taken
      var mm = /^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/.exec(w.metin), me = /^[^A-Za-z]*([A-Za-z]+)[^A-Za-z]*$/.exec(en);
      if (mm && me && me[1].length !== mm[2].length && Math.abs(me[1].length - mm[2].length) <= 2 && /[qQ]/.test(me[1])) {
        var gv = 0; try { gv = api2.MeanTextConf(); } catch (e) { gv = 0; }
        if (gv >= 85) yeni = mm[1] + me[1] + mm[3];
      }
    }
    if (yeni) { w.metin = yeni; w.q = true; say.onarilan++; }
  }
  return say;
}

/* ------------------------------------------------------------------ number / date repair
 * The only systematic error left in the measurements: in condensed typefaces (Inter) the dot before a "1" is dropped or read as "4"
 * ("05.12.2026" → "05412.2026", "11.12.2026" → "1112.2026", "1.475.250,75" → "1475.250,75").
 * It is corrected only in the two cases where the format is certain; digits do not change (a separator is added / the extra "4" is dropped).
 * `ham` (the original reading) is kept on the corrected word. To turn it off: secenek.onar=false. */
function sayiOnar(m) {
  var t = /^([(\[]?)(\d{2})4?(\d{2})\.((?:19|20)\d{2})([)\].,;:]?)$/.exec(m);
  if (t && !/^\d{2}\.\d{2}\./.test(m)) {
    var g = +t[2], a = +t[3];
    if (g >= 1 && g <= 31 && a >= 1 && a <= 12) return t[1] + t[2] + '.' + t[3] + '.' + t[4] + t[5];
  }
  // at small sizes the minus sign can be read as '*' (measured: Liberation Sans 11 px, "-1.250,00" → "*1.250,00")
  var y = /^\*(\d{1,3}(?:\.\d{3})*,\d{2})$/.exec(m);
  if (y) return '-' + y[1];
  var u = /^([-+(]?)(\d[\d.]*),(\d{2})([)%]?)$/.exec(m);
  if (u && u[2].indexOf('.') > 0) {
    var gr = u[2].split('.');
    var bozuk = gr[0].length > 3 || gr.slice(1).some(function (x) { return x.length !== 3; });
    var enAzBir = gr.slice(1).some(function (x) { return x.length === 3; });
    if (bozuk && enAzBir && gr.every(function (x) { return x.length > 0; })) {
      var r = gr.join(''), out = '';
      if (r.length % 3 === 0 || gr[0].length > 3) {
        while (r.length > 3) { out = '.' + r.slice(-3) + out; r = r.slice(0, -3); }
        return u[1] + r + out + ',' + u[3] + u[4];
      }
    }
  }
  return null;
}
function onarUygula(kelimeler) {
  var n = 0;
  for (var i = 0; i < kelimeler.length; i++) {
    var y = sayiOnar(kelimeler[i].metin);
    if (y && y !== kelimeler[i].metin) { kelimeler[i].ham = kelimeler[i].metin; kelimeler[i].metin = y; n++; }
  }
  return n;
}

/* ------------------------------------------------------------------ read (oku) */
var PSM_AD = { oto: 3, tekSutun: 4, blok: 6, satir: 7, kelime: 8, seyrek: 11, seyrekOsd: 12, hamSatir: 13 };

function modCoz(sec, hz) {
  // mod: 'oto' | 'ekran' | 'belge' | 'tablo'
  var mod = sec.mod || 'oto';
  if (mod === 'oto') mod = (hz.bilgi.egim !== 0 || (hz.bilgi.harfYuksekligi >= 18)) ? 'belge' : 'ekran';
  return mod;
}

async function oku(id, args) {
  if (!D.hazir) throw Hata('OCR_HAZIR_DEGIL', 'OCR motoru başlatılmadı. Önce "baslat" çağrılmalı.');
  var sec = Object.assign({}, D.ayar.oku || {}, (args && args.secenek) || {});
  var is = { id: id, iptal: false };
  D.aktif = is;
  var t0 = simdi(), sure = {}, parametreKayitli = null;
  try {
    gonder(id, 'ilerleme', { asama: 'hazirlik', oran: 0 });
    var gor = await gorselAl(args && args.gorsel);
    iptalKontrol(is);
    sure.cozme = simdi() - t0;

    var t1 = simdi();
    var modIstek = sec.mod || 'oto';
    var hsec = Object.assign({}, sec);
    if (hsec.egim == null) hsec.egim = modIstek === 'ekran' ? false : 'oto';
    var hz = hazirla(gor, hsec);
    gor = null;
    var mod = modCoz(sec, hz);
    sure.hazirlik = simdi() - t1;
    await nefes();
    iptalKontrol(is);

    var dil = varsayilanDil(sec.dil || D.ayar.dil);
    var t2 = simdi();
    apiHazirla(dil);
    var api = D.api, M = D.M;
    var psm = sec.psm;
    if (typeof psm === 'string') psm = PSM_AD[psm] != null ? PSM_AD[psm] : parseInt(psm, 10);
    if (psm == null || isNaN(psm)) psm = __PSM_VARSAYILAN__[mod];
    api.SaveParameters(); // settings specific to this job must not leak into the next job
    parametreKayitli = api;
    api.SetVariable('tessedit_pageseg_mode', String(psm));
    api.SetVariable('user_defined_dpi', String(sec.dpi || 300));
    api.SetVariable('preserve_interword_spaces', '1');
    api.SetVariable('debug_file', '/dev/null');
    var tess = sec.tess || {};
    for (var kk in tess) api.SetVariable(kk, String(tess[kk]));

    M.FS.writeFile('/input', pgmYaz(hz.gri, hz.w, hz.h));
    var onizleme = sec.onizleme ? { w: hz.w, h: hz.h, gri: hz.gri } : null; // debugging: the image that goes to the core
    hz.gri = null;
    if (api.SetImageFile(1, 0) === 1) throw Hata('OCR_GORSEL', 'Görsel OCR çekirdeğine aktarılamadı.');
    gonder(id, 'ilerleme', { asama: 'tanima', oran: 0 });
    await nefes();
    iptalKontrol(is);
    sonIlerleme = 0;
    var tsv;
    var coz, qBilgi = null;
    try {
      api.Recognize(null);
      // a cancel message that arrived during recognition can only be processed now: close with IPTAL even though the result was computed for nothing
      await nefes();
      iptalKontrol(is);
      tsv = api.GetTSVText(0);
      coz = tsvCoz(tsv, hz);
      // q repair: only when the language is "tur" and the eng data is loaded (to turn it off: secenek.qOnar=false)
      if (dil === 'tur' && sec.qOnar !== false && D.diller.eng) {
        var tq = simdi();
        qBilgi = qOnar(coz.kelimeler, hz, sec);
        qBilgi.ms = Math.round(simdi() - tq);
      }
    } catch (e) {
      if (e && e.kod === 'IPTAL') { try { M.FS.unlink('/input'); } catch (e5) { /* ignore */ } throw e; }
      // the core crashed (e.g. memory): drop the instance, rebuild from the compiled module
      D.api = null; D.apiDil = null; D.api2 = null; D.M = null;
      try { await modulKur(); apiHazirla(dil); } catch (e2) { D.hazir = false; }
      if (e && e.kod === 'IPTAL') throw e;
      throw Hata('OCR_CEKIRDEK', 'OCR çekirdeği görseli işleyemedi: ' + (e && e.message ? e.message : e));
    }
    try { M.FS.unlink('/input'); } catch (e3) { /* ignore */ }
    sure.tanima = simdi() - t2;

    var t3 = simdi();
    var onarilan = sec.onar === false ? 0 : onarUygula(coz.kelimeler);
    var asgariGuven = sec.asgariGuven == null ? 0 : sec.asgariGuven;
    var kelimeler = coz.kelimeler;
    if (asgariGuven > 0) kelimeler = kelimeler.filter(function (k) { return k.guven >= asgariGuven; });
    var sira = sec.sira || 'oto';
    if (sira === 'oto') sira = (mod !== 'tablo' && cokSutunluMu(kelimeler)) ? 'tess' : 'geometri';
    var satirlar;
    if (sira === 'tess') {
      satirlar = coz.tessSatir.map(function (s) {
        var ks = asgariGuven > 0 ? s.kelimeler.filter(function (k) { return k.guven >= asgariGuven; }) : s.kelimeler;
        return ks.length ? satirNesnesi(ks) : null;
      }).filter(Boolean);
    } else {
      satirlar = geometriSatirlari(kelimeler).map(satirNesnesi);
    }
    var sonuc = {
      metin: satirlar.map(function (s) { return s.metin; }).join('\n'),
      satirlar: satirlar,
      kelimeler: kelimeler,
      guven: ortGuven(kelimeler),
      bilgi: Object.assign(hz.bilgi, { mod: mod, psm: psm, dil: dil, sira: sira, varyant: D.varyant, q: qBilgi, onarilan: onarilan })
    };
    if (mod === 'tablo' || sec.tablo) sonuc.tablo = tabloCikar(kelimeler, sec);
    if (onizleme) sonuc.onizleme = onizleme;
    sure.sonIslem = simdi() - t3;
    sure.toplam = simdi() - t0;
    for (var s in sure) sure[s] = Math.round(sure[s]);
    sonuc.bilgi.sureMs = sure;
    return sonuc;
  } finally {
    if (parametreKayitli && parametreKayitli === D.api) { try { D.api.RestoreParameters(); } catch (e4) { /* ignore */ } }
    if (D.aktif === is) D.aktif = null;
  }
}

/* ------------------------------------------------------------------ message loop */
var kuyruk = Promise.resolve();
G.onmessage = function (ev) {
  var m = ev.data || {};
  var id = m.id, op = m.op, args = m.args || {};
  if (op === 'iptal') {
    // queued or running (in the preparation stage) job: raise the flag
    if (D.aktif && (args.hedefId == null || D.aktif.id === args.hedefId)) D.aktif.iptal = true;
    iptalBekleyen[args.hedefId] = true;
    gonder(id, 'bitti', { tamam: true });
    return;
  }
  if (op === 'durum') { gonder(id, 'bitti', durum()); return; }
  kuyruk = kuyruk.then(async function () {
    try {
      if (iptalBekleyen[id]) { delete iptalBekleyen[id]; throw Hata('IPTAL', 'İşlem iptal edildi.'); }
      var r;
      if (op === 'baslat') r = await baslat(args);
      else if (op === 'oku') r = await oku(id, args);
      else if (op === 'kapat') {
        try { if (D.api) D.api.End(); } catch (e) { /* ignore */ }
        D.api = null; D.M = null; D.hazir = false; r = { tamam: true };
      } else throw Hata('OCR_OP', 'Bilinmeyen işlem: ' + op);
      gonder(id, 'bitti', r);
    } catch (e) {
      gonder(id, 'hata', hataVerisi(e));
    }
    delete iptalBekleyen[id];
  });
};
var iptalBekleyen = {};

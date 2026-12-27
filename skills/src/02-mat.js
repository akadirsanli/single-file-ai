// ---------------------------------------------------------------------------
// 02-mat: vector/matrix kernel (typed arrays; WASM SIMD acceleration when available)
// ---------------------------------------------------------------------------
var _wasm = null, _wasmDenendi = false;
function wasmAl() {
  if (_wasmDenendi) return _wasm;
  _wasmDenendi = true;
  try {
    if (typeof WebAssembly === 'undefined' || !WASM_B64) return null;
    var mod = new WebAssembly.Module(b64Oku(WASM_B64));      // 352 bytes; synchronous compilation is allowed
    _wasm = new WebAssembly.Instance(mod, {}).exports;
  } catch (e) { _wasm = null; }                                // no SIMD / blocked by CSP → pure JS
  return _wasm;
}
function wasmKapat(kapali) { _wasmDenendi = true; _wasm = null; if (kapali === false) { _wasmDenendi = false; } }

function f32(v) { return v instanceof Float32Array ? v : Float32Array.from(v); }
function nokta(a, b) {
  var n = a.length, s = 0;
  for (var i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}
function norm(a) { return Math.sqrt(nokta(a, a)); }
function kosinus(a, b) {
  if (a.length !== b.length) throw YZHata('boyut', 'Vektör boyutları farklı: ' + a.length + ' ≠ ' + b.length);
  var na = norm(a), nb = norm(b);
  return na && nb ? nokta(a, b) / (na * nb) : 0;
}
function birimle(v) {
  var n = norm(v);
  if (n > 0) for (var i = 0; i < v.length; i++) v[i] /= n;
  return v;
}
// list of vectors → row-major matrix {veri, n, d}; rows are L2-normalised
function paketle(vektorler, normalize) {
  if (vektorler && vektorler.veri instanceof Float32Array && vektorler.n != null) return vektorler;
  var n = vektorler.length, d = n ? vektorler[0].length : 0, veri = new Float32Array(n * d);
  for (var i = 0; i < n; i++) {
    var v = vektorler[i];
    if (!v || v.length !== d) throw YZHata('boyut', 'Vektör boyutları tutarsız (satır ' + i + ').');
    veri.set(v, i * d);
    if (normalize !== false) {
      var s = 0, o = i * d, j;
      for (j = 0; j < d; j++) s += veri[o + j] * veri[o + j];
      if (s > 0 && Math.abs(s - 1) > 1e-4) { s = 1 / Math.sqrt(s); for (j = 0; j < d; j++) veri[o + j] *= s; }
    }
  }
  return { veri: veri, n: n, d: d };
}
function satir(M, i) { return M.veri.subarray(i * M.d, (i + 1) * M.d); }

var QB = 256, CB = 256;
// inner products Q[q0..q1) × C[c0..c1) → cikti[(q-q0)*(c1-c0) + (c-c0)]
function blokCarp(Q, q0, q1, C, c0, c1, cikti) {
  var d = Q.d, nq = q1 - q0, nc = c1 - c0, w = wasmAl();
  if (w) {
    var gerek = (nq * d + nc * d + nq * nc) * 4 + 64;
    if (w.m.buffer.byteLength < gerek) w.m.grow(Math.ceil((gerek - w.m.buffer.byteLength) / 65536));
    var bel = new Float32Array(w.m.buffer);
    bel.set(Q.veri.subarray(q0 * d, q1 * d), 0);
    bel.set(C.veri.subarray(c0 * d, c1 * d), nq * d);
    w.mm(0, nq, nq * d * 4, nc, d, (nq + nc) * d * 4);
    cikti.set(bel.subarray((nq + nc) * d, (nq + nc) * d + nq * nc));
    return cikti;
  }
  var qv = Q.veri, cv = C.veri, d4 = d & ~3;
  for (var q = 0; q < nq; q++) {
    var qo = (q0 + q) * d, oo = q * nc;
    for (var c = 0; c < nc; c++) {
      var co = (c0 + c) * d, s0 = 0, s1 = 0, s2 = 0, s3 = 0, j = 0;
      for (; j < d4; j += 4) {
        s0 += qv[qo + j] * cv[co + j]; s1 += qv[qo + j + 1] * cv[co + j + 1];
        s2 += qv[qo + j + 2] * cv[co + j + 2]; s3 += qv[qo + j + 3] * cv[co + j + 3];
      }
      for (; j < d; j++) s0 += qv[qo + j] * cv[co + j];
      cikti[oo + c] = s0 + s1 + s2 + s3;
    }
  }
  return cikti;
}
// Inner product of one query vector with the whole candidate matrix
function tekCarp(v, C, cikti) {
  var Q = { veri: v, n: 1, d: C.d };
  cikti = cikti || new Float32Array(C.n);
  for (var c0 = 0; c0 < C.n; c0 += 4096) {
    var c1 = Math.min(C.n, c0 + 4096);
    blokCarp(Q, 0, 1, C, c0, c1, cikti.subarray(c0, c1));
  }
  return cikti;
}

// Top k (cosine; matrices are assumed normalised). Result: {k, idx:Int32Array(nq*k) (-1 = empty), skor:Float32Array}
// secenek: {k, esik, ilerleme(ratio), sinyal, kendiHaric, grup:Int32Array (with kendiHaric: candidates in the same group as the query are skipped too)}
function enIyiK(Q, C, secenek) {
  secenek = secenek || {};
  if (Q.d !== C.d && Q.n && C.n) return Promise.reject(YZHata('boyut', 'Sorgu ve aday vektör boyutları farklı: ' + Q.d + ' ≠ ' + C.d));
  var nq = Q.n, nc = C.n, k = Math.max(1, Math.min(secenek.k || 1, nc || 1));
  var esik = secenek.esik == null ? -Infinity : secenek.esik, kendi = !!secenek.kendiHaric, grup = kendi ? secenek.grup || null : null;
  var idx = new Int32Array(nq * k).fill(-1), skor = new Float32Array(nq * k).fill(-Infinity);
  var say = new Int32Array(nq), tampon = new Float32Array(QB * CB), bekle = nefesci(40);
  var q0 = 0, qb = Math.max(16, Math.min(QB, Math.floor(1.5e8 / Math.max(1, nc * Q.d))));   // ≈30 ms per block → the UI does not freeze
  function qBlok() {
    var q1 = Math.min(nq, q0 + qb), bq = q1 - q0;
    for (var c0 = 0; c0 < nc; c0 += CB) {
      var c1 = Math.min(nc, c0 + CB), bc = c1 - c0;
      blokCarp(Q, q0, q1, C, c0, c1, tampon);
      for (var q = 0; q < bq; q++) {
        var gq = q0 + q, ko = gq * k, to = q * bc, n = say[gq];
        var alt = n < k ? esik : (skor[ko + k - 1] > esik ? skor[ko + k - 1] : esik);
        for (var c = 0; c < bc; c++) {
          var s = tampon[to + c];
          if (s < alt || (n === k && s <= alt)) continue;
          if (kendi && (c0 + c === gq || (grup && grup[c0 + c] === grup[gq]))) continue;
          var p = n < k ? n++ : k - 1;
          while (p > 0 && skor[ko + p - 1] < s) { skor[ko + p] = skor[ko + p - 1]; idx[ko + p] = idx[ko + p - 1]; p--; }
          skor[ko + p] = s; idx[ko + p] = c0 + c;
          if (n === k && skor[ko + k - 1] > alt) alt = skor[ko + k - 1];
        }
        say[gq] = n;
      }
    }
    q0 = q1;
  }
  function dongu() {
    while (q0 < nq) {
      if (iptalMi(secenek.sinyal)) return Promise.reject(iptalHatasi());
      qBlok();
      if (secenek.ilerleme) secenek.ilerleme(q0 / nq);
      var b = bekle();
      if (b) return b.then(dongu);
    }
    return { k: k, n: nq, idx: idx, skor: skor };
  }
  try { return Promise.resolve(dongu()); } catch (e) { return Promise.reject(e); }
}
function hamdanListe(ham) {
  var c = new Array(ham.n), k = ham.k;
  for (var q = 0; q < ham.n; q++) {
    var l = [];
    for (var j = 0; j < k; j++) { var i = ham.idx[q * k + j]; if (i < 0) break; l.push({ i: i, skor: ham.skor[q * k + j] }); }
    c[q] = l;
  }
  return c;
}
function softmax(dizi, sicaklik) {
  var T = sicaklik || 1, m = -Infinity, i, n = dizi.length, c = new Array(n), t = 0;
  for (i = 0; i < n; i++) if (dizi[i] > m) m = dizi[i];
  for (i = 0; i < n; i++) { c[i] = Math.exp((dizi[i] - m) / T); t += c[i]; }
  for (i = 0; i < n; i++) c[i] /= t;
  return c;
}

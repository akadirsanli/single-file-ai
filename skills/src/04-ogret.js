// ---------------------------------------------------------------------------
// 04-ogret: learning on top of embeddings (kNN, multinomial logistic regression, small MLP),
//           cross-validation, 'emin değil' (not sure) threshold, incremental adds, model store (IndexedDB yz_ogrenme)
// ---------------------------------------------------------------------------

// ---- store: IndexedDB (memory if unavailable) ----
function bellekDeposu() {
  var m = new Map(), k = new Map();
  return {
    tur: 'bellek',
    durum: function () { return { tur: 'bellek', gecici: true, neden: null }; },
    al: function (ad) { return Promise.resolve(m.has(ad) ? kopya(m.get(ad)) : null); },
    koy: function (kayit) { m.set(kayit.ad, kopya(kayit)); return Promise.resolve(); },
    sil: function (ad) { var v = m.delete(ad); return Promise.resolve(v); },
    liste: function () { return Promise.resolve(Array.from(m.values()).map(kopya)); },
    kosuAl: function (a) { return Promise.resolve(k.has(a) ? k.get(a) : null); },
    kosuKoy: function (a, v) { k.set(a, v); return Promise.resolve(); },
    kosuSil: function (a) { k.delete(a); return Promise.resolve(); }
  };
}
/* If IndexedDB CANNOT BE OPENED (open throws / errors / is blocked / never answers) the store falls back to memory entirely for this session:
 * ogret, modeller, modelSil, modelDisaAktar and the pipeline step all see the same memory store (no half-working state). durum().gecici = true. */
function idbDeposu(idb, dbAdi, acmaSuresi) {
  var dbSoz = null, yedek = null, neden = null;
  function ac() {
    if (dbSoz) return dbSoz;
    dbSoz = new Promise(function (coz, red) {
      var r, bitti = false;
      var sayac = setTimeout(function () { if (!bitti) { bitti = true; red(new Error('zaman aşımı (başka bir sekme depoyu kilitliyor olabilir)')); } }, acmaSuresi || 5000);
      var red0 = red; red = function (e) { if (bitti && e && !/zaman aşımı/.test(e.message)) return; bitti = true; clearTimeout(sayac); red0(e); };
      try { r = idb.open(dbAdi, 1); } catch (e) { red(e); return; }
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains('modeller')) db.createObjectStore('modeller', { keyPath: 'ad' });
        if (!db.objectStoreNames.contains('kosular')) db.createObjectStore('kosular', { keyPath: 'anahtar' });
      };
      r.onsuccess = function () {
        if (bitti) { try { r.result.close(); } catch (e) { /* ignore */ } return; }
        bitti = true; clearTimeout(sayac);
        r.result.onversionchange = function () { r.result.close(); dbSoz = null; }; coz(r.result);
      };
      r.onerror = function () { red(r.error || new Error('IndexedDB açılamadı')); };
      r.onblocked = function () { red(new Error('IndexedDB engellendi')); };
    });
    dbSoz.catch(function () { dbSoz = null; });
    return dbSoz;
  }
  function is(depo, mod, fn, yedekFn) {
    if (yedek) return yedekFn(yedek);
    return ac().then(null, function (e) {
      if (!yedek) { yedek = bellekDeposu(); neden = (e && e.message) || String(e); }
      return null;
    }).then(function (db) {
      if (!db) return yedekFn(yedek);
      return idbIs(db, depo, mod, fn);
    });
  }
  function idbIs(db, depo, mod, fn) {
    return Promise.resolve(db).then(function (db) {
      return new Promise(function (coz, red) {
        var tx = db.transaction(depo, mod), sonuc;
        var istek = fn(tx.objectStore(depo));
        if (istek) istek.onsuccess = function () { sonuc = istek.result; };
        tx.oncomplete = function () { coz(sonuc); };
        tx.onerror = tx.onabort = function () { red(tx.error || new Error('IndexedDB işlem hatası')); };
      });
    }).catch(function (e) {
      throw YZHata('depo', 'Model deposuna (IndexedDB "' + dbAdi + '") erişilemedi: ' + (e && e.message || e));
    });
  }
  return {
    tur: 'indexeddb',
    durum: function () { return { tur: yedek ? 'bellek' : 'indexeddb', gecici: !!yedek, neden: neden }; },
    al: function (ad) { return is('modeller', 'readonly', function (s) { return s.get(ad); }, function (y) { return y.al(ad); }).then(function (v) { return v || null; }); },
    koy: function (kayit) { return is('modeller', 'readwrite', function (s) { return s.put(kayit); }, function (y) { return y.koy(kayit); }).then(function () { }); },
    sil: function (ad) { return is('modeller', 'readwrite', function (s) { s.delete(ad); }, function (y) { return y.sil(ad); }).then(function () { return true; }); },
    liste: function () { return is('modeller', 'readonly', function (s) { return s.getAll(); }, function (y) { return y.liste(); }).then(function (v) { return v || []; }); },
    kosuAl: function (a) { return is('kosular', 'readonly', function (s) { return s.get(a); }, function (y) { return y.kosuAl(a).then(function (v) { return v == null ? null : { veri: v }; }); }).then(function (v) { return v ? v.veri : null; }); },
    kosuKoy: function (a, v) { return is('kosular', 'readwrite', function (s) { return s.put({ anahtar: a, veri: v, zaman: Date.now() }); }, function (y) { return y.kosuKoy(a, v); }).then(function () { }); },
    kosuSil: function (a) { return is('kosular', 'readwrite', function (s) { s.delete(a); }, function (y) { return y.kosuSil(a); }).then(function () { }); }
  };
}

// ---- matrix helpers ----
function carp(A, B) {            // A(n×d) · B(m×d)ᵀ → n×m
  var C = { veri: new Float32Array(A.n * B.n), n: A.n, d: B.n };
  if (!A.n || !B.n) return C;
  var tampon = new Float32Array(Math.min(A.n, QB) * Math.min(B.n, CB));
  for (var q0 = 0; q0 < A.n; q0 += QB) {
    var q1 = Math.min(A.n, q0 + QB);
    for (var c0 = 0; c0 < B.n; c0 += CB) {
      var c1 = Math.min(B.n, c0 + CB), bc = c1 - c0;
      blokCarp(A, q0, q1, B, c0, c1, tampon);
      for (var q = q0; q < q1; q++) C.veri.set(tampon.subarray((q - q0) * bc, (q - q0 + 1) * bc), q * B.n + c0);
    }
  }
  return C;
}
function devrik(A) {
  var T = { veri: new Float32Array(A.n * A.d), n: A.d, d: A.n }, n = A.n, d = A.d;
  for (var i = 0; i < n; i++) for (var j = 0; j < d; j++) T.veri[j * n + i] = A.veri[i * d + j];
  return T;
}
function altMatris(M, idx) {
  var S = { veri: new Float32Array(idx.length * M.d), n: idx.length, d: M.d };
  for (var i = 0; i < idx.length; i++) S.veri.set(M.veri.subarray(idx[i] * M.d, (idx[i] + 1) * M.d), i * M.d);
  return S;
}
function adamYap(boyut, hiz) {
  var m = new Float32Array(boyut), v = new Float32Array(boyut), t = 0;
  return function (param, grad) {
    t++;
    var b1 = 0.9, b2 = 0.999, duz1 = 1 - Math.pow(b1, t), duz2 = 1 - Math.pow(b2, t);
    for (var i = 0; i < boyut; i++) {
      var g = grad[i];
      m[i] = b1 * m[i] + (1 - b1) * g; v[i] = b2 * v[i] + (1 - b2) * g * g;
      param[i] -= hiz * (m[i] / duz1) / (Math.sqrt(v[i] / duz2) + 1e-8);
    }
  };
}
function sinifAgirliklari(y, C, dengele) {
  var say = new Float64Array(C), n = y.length, w = new Float32Array(C), i;
  for (i = 0; i < n; i++) say[y[i]]++;
  for (i = 0; i < C; i++) w[i] = (dengele && say[i] > 0) ? Math.min(20, n / (C * say[i])) : 1;
  return { w: w, say: say };
}
// subtract the mean + scale (embeddings are squeezed into a narrow cone, so this speeds up learning)
function olcekHesapla(X) {
  var d = X.d, n = X.n, ort = new Float32Array(d), i, j;
  for (i = 0; i < n; i++) for (j = 0; j < d; j++) ort[j] += X.veri[i * d + j];
  for (j = 0; j < d; j++) ort[j] /= Math.max(1, n);
  var kare = 0;
  for (i = 0; i < n; i++) for (j = 0; j < d; j++) { var f = X.veri[i * d + j] - ort[j]; kare += f * f; }
  var rms = Math.sqrt(kare / Math.max(1, n));
  return { ort: ort, olcek: rms > 1e-6 ? 3 / rms : 1 };
}
function olcekUygula(X, o) {
  var Z = { veri: new Float32Array(X.n * X.d), n: X.n, d: X.d }, d = X.d;
  for (var i = 0; i < X.n; i++) for (var j = 0; j < d; j++) Z.veri[i * d + j] = (X.veri[i * d + j] - o.ort[j]) * o.olcek;
  return Z;
}
function satirSoftmax(L, n, C) {
  for (var i = 0; i < n; i++) {
    var o = i * C, m = -Infinity, t = 0, c;
    for (c = 0; c < C; c++) if (L[o + c] > m) m = L[o + c];
    for (c = 0; c < C; c++) { L[o + c] = Math.exp(L[o + c] - m); t += L[o + c]; }
    for (c = 0; c < C; c++) L[o + c] /= t;
  }
}

// ---- heads ----
// Logistic: W(C×d), b(C). Full-batch Adam; weighted cross-entropy + L2.
function lojistikEgit(X, y, C, s) {
  var o = olcekHesapla(X), Z = olcekUygula(X, o), ZT = devrik(Z), n = X.n, d = X.d;
  var W = { veri: new Float32Array(C * d), n: C, d: d }, bias = new Float32Array(C);
  if (s.sicakBaslangic && s.sicakBaslangic.W && s.sicakBaslangic.W.length === C * d) { W.veri.set(s.sicakBaslangic.W); bias.set(s.sicakBaslangic.b); }
  var sw = sinifAgirliklari(y, C, s.dengele).w, ag = new Float32Array(n), agTop = 0, i, c;
  for (i = 0; i < n; i++) { ag[i] = sw[y[i]]; agTop += ag[i]; }
  var adamW = adamYap(C * d, s.hiz || 0.05), adamB = adamYap(C, s.hiz || 0.05);
  var l2 = s.l2 == null ? 1e-3 : s.l2, devir = s.devir || 200, onceki = Infinity, bekle = nefesci(40), e = 0;
  var gB = new Float32Array(C);
  function adim() {
    var P = carp(Z, W), kayip = 0;
    for (i = 0; i < n; i++) for (c = 0; c < C; c++) P.veri[i * C + c] += bias[c];
    satirSoftmax(P.veri, n, C);
    gB.fill(0);
    for (i = 0; i < n; i++) {
      var oi = i * C, a = ag[i] / agTop;
      kayip -= a * Math.log(P.veri[oi + y[i]] + 1e-12);
      P.veri[oi + y[i]] -= 1;
      for (c = 0; c < C; c++) { P.veri[oi + c] *= a; gB[c] += P.veri[oi + c]; }
    }
    var G = carp(devrik(P), ZT);                 // C×d
    for (i = 0; i < C * d; i++) G.veri[i] += l2 * W.veri[i];
    adamW(W.veri, G.veri); adamB(bias, gB);
    return kayip;
  }
  function dongu() {
    while (e < devir) {
      if (iptalMi(s.sinyal)) throw iptalHatasi();
      var k = adim(); e++;
      if (Math.abs(onceki - k) < 1e-6 && e > 20) break;
      onceki = k;
      var w = bekle(); if (w) return w.then(dongu);
    }
    return { tur: 'lojistik', W: W.veri, b: bias, ort: o.ort, olcek: o.olcek, C: C, d: d, devir: e, kayip: onceki };
  }
  return Promise.resolve().then(dongu);
}
function lojistikOlasilik(kafa, X) {
  var Z = olcekUygula(X, kafa), P = carp(Z, { veri: kafa.W, n: kafa.C, d: kafa.d });
  for (var i = 0; i < X.n; i++) for (var c = 0; c < kafa.C; c++) P.veri[i * kafa.C + c] += kafa.b[c];
  satirSoftmax(P.veri, X.n, kafa.C);
  return P.veri;
}
// MLP: d → hidden (ReLU) → C
function mlpIleri(kafa, Z) {
  var H = carp(Z, { veri: kafa.W1, n: kafa.gizli, d: kafa.d }), n = Z.n, g = kafa.gizli, C = kafa.C, i, j;
  for (i = 0; i < n; i++) for (j = 0; j < g; j++) { var v = H.veri[i * g + j] + kafa.b1[j]; H.veri[i * g + j] = v > 0 ? v : 0; }
  var P = carp(H, { veri: kafa.W2, n: C, d: g });
  for (i = 0; i < n; i++) for (j = 0; j < C; j++) P.veri[i * C + j] += kafa.b2[j];
  satirSoftmax(P.veri, n, C);
  return { H: H, P: P };
}
function mlpEgit(X, y, C, s) {
  var o = olcekHesapla(X), Z = olcekUygula(X, o), ZT = devrik(Z), n = X.n, d = X.d, g = s.gizli || 64;
  var rnd = mulberry32(s.tohum == null ? 42 : s.tohum), i, c, j;
  var kafa = { tur: 'mlp', W1: new Float32Array(g * d), b1: new Float32Array(g), W2: new Float32Array(C * g), b2: new Float32Array(C), ort: o.ort, olcek: o.olcek, C: C, d: d, gizli: g };
  var s1 = Math.sqrt(2 / d) / 3, s2 = Math.sqrt(1 / g);
  for (i = 0; i < g * d; i++) kafa.W1[i] = (rnd() * 2 - 1) * s1 * 1.7;
  for (i = 0; i < C * g; i++) kafa.W2[i] = (rnd() * 2 - 1) * s2;
  var sw = sinifAgirliklari(y, C, s.dengele).w, ag = new Float32Array(n), agTop = 0;
  for (i = 0; i < n; i++) { ag[i] = sw[y[i]]; agTop += ag[i]; }
  var hiz = s.hiz || 0.01, aW1 = adamYap(g * d, hiz), aB1 = adamYap(g, hiz), aW2 = adamYap(C * g, hiz), aB2 = adamYap(C, hiz);
  var l2 = s.l2 == null ? 1e-3 : s.l2, devir = s.devir || 200, onceki = Infinity, bekle = nefesci(40), e = 0;
  var gB1 = new Float32Array(g), gB2 = new Float32Array(C);
  function adim() {
    var f = mlpIleri(kafa, Z), P = f.P, H = f.H, kayip = 0;
    gB2.fill(0); gB1.fill(0);
    for (i = 0; i < n; i++) {
      var oi = i * C, a = ag[i] / agTop;
      kayip -= a * Math.log(P.veri[oi + y[i]] + 1e-12);
      P.veri[oi + y[i]] -= 1;
      for (c = 0; c < C; c++) { P.veri[oi + c] *= a; gB2[c] += P.veri[oi + c]; }
    }
    var HT = devrik(H), GW2 = carp(devrik(P), HT);                         // C×g
    var DH = carp(P, devrik({ veri: kafa.W2, n: C, d: g }));               // n×g
    for (i = 0; i < n; i++) for (j = 0; j < g; j++) { if (H.veri[i * g + j] <= 0) DH.veri[i * g + j] = 0; else gB1[j] += DH.veri[i * g + j]; }
    var GW1 = carp(devrik(DH), ZT);                                        // g×d
    for (i = 0; i < g * d; i++) GW1.veri[i] += l2 * kafa.W1[i];
    for (i = 0; i < C * g; i++) GW2.veri[i] += l2 * kafa.W2[i];
    aW1(kafa.W1, GW1.veri); aB1(kafa.b1, gB1); aW2(kafa.W2, GW2.veri); aB2(kafa.b2, gB2);
    return kayip;
  }
  function dongu() {
    while (e < devir) {
      if (iptalMi(s.sinyal)) throw iptalHatasi();
      var k = adim(); e++;
      if (Math.abs(onceki - k) < 1e-6 && e > 20) break;
      onceki = k;
      var w = bekle(); if (w) return w.then(dongu);
    }
    kafa.devir = e; kafa.kayip = onceki;
    return kafa;
  }
  return Promise.resolve().then(dongu);
}
function mlpOlasilik(kafa, X) { return mlpIleri(kafa, olcekUygula(X, kafa)).P.veri; }

// kNN: similarity-weighted (and class-balanced) vote of the k nearest neighbours
function knnOlasilik(ham, q, y, C, sw, cikti, o) {
  var k = ham.k, t = 0, c;
  for (c = 0; c < C; c++) cikti[o + c] = 0;
  var enUst = ham.idx[q * k] >= 0 ? ham.skor[q * k] : 0;
  for (var j = 0; j < k; j++) {
    var i = ham.idx[q * k + j]; if (i < 0) break;
    var w = Math.exp((ham.skor[q * k + j] - enUst) / 0.05) * sw[y[i]];
    cikti[o + y[i]] += w; t += w;
  }
  if (t > 0) for (c = 0; c < C; c++) cikti[o + c] /= t; else for (c = 0; c < C; c++) cikti[o + c] = 1 / C;
}

function katlar(y, C, K, rnd) {
  var sinif = [], i; for (i = 0; i < C; i++) sinif.push([]);
  for (i = 0; i < y.length; i++) sinif[y[i]].push(i);
  var kat = new Int32Array(y.length), sira = 0;
  sinif.sort(function (a, b) { return b.length - a.length; });
  sinif.forEach(function (l) { karistir(l, rnd); l.forEach(function (ix) { kat[ix] = sira++ % K; }); });
  return kat;
}
function olcumHesapla(y, tahmin, guven, etiketler) {
  var C = etiketler.length, n = y.length, kar = [], i, c, dogru = 0;
  for (c = 0; c < C; c++) kar.push(new Array(C).fill(0));
  for (i = 0; i < n; i++) { kar[y[i]][tahmin[i]]++; if (y[i] === tahmin[i]) dogru++; }
  var sinifBasina = {}, f1Top = 0, duyTop = 0, say = 0;
  for (c = 0; c < C; c++) {
    var tp = kar[c][c], gercek = 0, tah = 0;
    for (i = 0; i < C; i++) { gercek += kar[c][i]; tah += kar[i][c]; }
    var kes = tah ? tp / tah : 0, duy = gercek ? tp / gercek : 0, f1 = kes + duy ? 2 * kes * duy / (kes + duy) : 0;
    sinifBasina[etiketler[c]] = { n: gercek, kesinlik: kes, duyarlilik: duy, f1: f1 };
    if (gercek) { f1Top += f1; duyTop += duy; say++; }
  }
  return { dogruluk: n ? dogru / n : null, dengeliDogruluk: say ? duyTop / say : null, makroF1: say ? f1Top / say : null, sinifBasina: sinifBasina, karisiklik: kar };
}
// 'emin değil' threshold: the smallest confidence that reaches the target accuracy among accepted predictions
function esikSec(y, tahmin, guven, C, hedef) {
  var n = y.length, sira = [], i;
  for (i = 0; i < n; i++) sira.push(i);
  sira.sort(function (a, b) { return guven[b] - guven[a]; });
  var dogru = 0, enIyi = null;
  for (i = 0; i < n; i++) {
    if (y[sira[i]] === tahmin[sira[i]]) dogru++;
    if (i + 1 < n && guven[sira[i + 1]] === guven[sira[i]]) continue;
    if (dogru / (i + 1) >= hedef) enIyi = i;
  }
  var taban = 1 / C + 0.1 * (1 - 1 / C), esik;
  if (enIyi == null) esik = Math.max(taban, n ? guven[sira[0]] : taban);        // target unreachable → very selective
  else if (enIyi === n - 1) esik = taban;                                        // everything can be accepted
  else esik = Math.max(taban, (guven[sira[enIyi]] + guven[sira[enIyi + 1]]) / 2);
  esik = Math.min(esik, 0.99);
  var kabul = 0, kabulDogru = 0;
  for (i = 0; i < n; i++) if (guven[i] >= esik) { kabul++; if (y[i] === tahmin[i]) kabulDogru++; }
  return { esik: esik, kapsama: n ? kabul / n : null, kabulDogruluk: kabul ? kabulDogru / kabul : null };
}

function kurOgret(b) {
  var ayar = b.ayar, depo = null, cozulmus = new Map();

  function depoAl() {
    if (depo) return depo;
    if (ayar.depo === 'bellek') depo = bellekDeposu();
    else if (ayar.depo) depo = ayar.depo;
    else {
      var idb = null;
      try { idb = ayar.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null); } catch (e) { idb = null; }
      depo = idb ? idbDeposu(idb, ayar.dbAdi || 'yz_ogrenme', ayar.depoAcmaSuresi) : bellekDeposu();
    }
    return depo;
  }
  b.depo = depoAl;
  /** {tur:'indexeddb'|'bellek', gecici, neden} — gecici:true → taught models are lost when the page is closed */
  b.depoDurum = function () { var d = depoAl(); return typeof d.durum === 'function' ? d.durum() : { tur: d.tur || 'ozel', gecici: false, neden: null }; };
  var GECICI_UYARI = 'Tarayıcının kalıcı deposu (IndexedDB) kullanılamıyor; öğretilen modeller yalnız bu oturumda (sayfa kapanana dek) saklanır. Kalıcı olması için modeli dışa aktarın.';
  function gommeKimligi(girdi) {
    try { return ayar.gommeKimligi ? (ayar.gommeKimligi(girdi) || null) : null; } catch (e) { return null; }
  }

  function kafaEgit(yontem, X, y, C, s) {
    if (yontem === 'knn') return Promise.resolve({ tur: 'knn', k: Math.max(1, Math.min(s.k || 5, X.n)), C: C, d: X.d });
    if (yontem === 'mlp') return mlpEgit(X, y, C, s);
    return lojistikEgit(X, y, C, s);
  }
  // probabilities: Float32Array(n*C). Xegitim/yEgitim are needed for kNN only.
  function olasiliklar(kafa, V, Xe, ye, sw, kendiHaric) {
    var C = kafa.C;
    if (kafa.tur === 'knn') {
      return enIyiK(V, Xe, { k: Math.min(kafa.k, Math.max(1, Xe.n - (kendiHaric ? 1 : 0))), kendiHaric: !!kendiHaric, grup: kendiHaric && kendiHaric.length ? kendiHaric : null }).then(function (ham) {
        var P = new Float32Array(V.n * C);
        for (var q = 0; q < V.n; q++) knnOlasilik(ham, q, ye, C, sw, P, q * C);
        return P;
      });
    }
    return Promise.resolve(kafa.tur === 'mlp' ? mlpOlasilik(kafa, V) : lojistikOlasilik(kafa, V));
  }
  function enIyiSinif(P, n, C) {
    var t = new Int32Array(n), g = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var m = -1, mi = 0;
      for (var c = 0; c < C; c++) if (P[i * C + c] > m) { m = P[i * C + c]; mi = c; }
      t[i] = mi; g[i] = m;
    }
    return { tahmin: t, guven: g };
  }
  // cross-validation: kNN → leave-one-out; others → stratified K-fold
  function caprazGecerle(yontem, X, y, C, s) {
    var n = X.n, sw = sinifAgirliklari(y, C, s.dengele).w;
    if (yontem === 'knn') {
      return olasiliklar({ tur: 'knn', k: Math.max(1, Math.min(s.k || 5, n - 1)), C: C }, X, X, y, sw, s._ikiz || true).then(function (P) {
        var r = enIyiSinif(P, n, C); r.kat = n; r.tur = 'birini-disarida-birak'; return r;
      });
    }
    var enCok = 0, say = sinifAgirliklari(y, C, false).say;
    for (var c = 0; c < C; c++) if (say[c] > enCok) enCok = say[c];
    var K = Math.max(2, Math.min(s.kat || 5, enCok, n));
    var kat = katlar(y, C, K, mulberry32(s.tohum == null ? 7 : s.tohum + 7));
    if (s._ikiz) for (var gi = 0; gi < n; gi++) kat[gi] = kat[s._ikiz[gi]];      // identical vectors go into the same fold: a twin left in training must not leak
    var tahmin = new Int32Array(n), guven = new Float32Array(n), f = 0;
    function biri() {
      if (f >= K) return { tahmin: tahmin, guven: guven, kat: K, tur: 'katmanli-k-kat' };
      var eg = [], te = [];
      for (var i = 0; i < n; i++) (kat[i] === f ? te : eg).push(i);
      f++;
      if (!te.length || !eg.length) return biri();
      var Xe = altMatris(X, eg), ye = Int32Array.from(eg, function (i2) { return y[i2]; });
      var s2 = Object.assign({}, s, { sicakBaslangic: null, devir: Math.min(s.devir || 200, s.cgDevir || 120) });
      return kafaEgit(yontem, Xe, ye, C, s2).then(function (kafa) {
        var P = kafa.tur === 'mlp' ? mlpOlasilik(kafa, altMatris(X, te)) : lojistikOlasilik(kafa, altMatris(X, te));
        var r = enIyiSinif(P, te.length, C);
        for (var j = 0; j < te.length; j++) { tahmin[te[j]] = r.tahmin[j]; guven[te[j]] = r.guven[j]; }
        if (s.ilerleme) s.ilerleme({ asama: 'capraz', oran: f / K });
        return biri();
      });
    }
    return Promise.resolve().then(biri);
  }

  // Group identical (cosine ≥ 0.9999) vectors → {grup:Int32Array (group root = smallest index), ikiz: number of duplicate examples, ham: nearest neighbour}
  function ikizGruplari(X) {
    return enIyiK(X, X, { k: 1, kendiHaric: true }).then(function (ham) {
      var n = X.n, kok = new Int32Array(n), i, ikiz = 0;
      for (i = 0; i < n; i++) kok[i] = i;
      function bul(a) { while (kok[a] !== a) { kok[a] = kok[kok[a]]; a = kok[a]; } return a; }
      for (i = 0; i < n; i++) if (ham.idx[i] >= 0 && ham.skor[i] >= 0.9999) { var a = bul(i), c = bul(ham.idx[i]); if (a !== c) { if (a < c) kok[c] = a; else kok[a] = c; } }
      for (i = 0; i < n; i++) { kok[i] = bul(i); if (kok[i] !== i) ikiz++; }
      return { grup: kok, ikiz: ikiz, ham: ham };
    });
  }

  // ---- record ↔ runtime form ----
  function kayitCoz(k) {
    if (!k || k.bicim !== 'yz-ogrenme') throw YZHata('model', 'Geçersiz model kaydı (biçim "yz-ogrenme" değil).');
    if (k.surum !== 1) throw YZHata('model', 'Desteklenmeyen model sürümü: ' + k.surum);
    if (!diziMi(k.ornekler) || !diziMi(k.etiketler) || !nesneMi(k.kafa) || !metinMi(k.vektorler)) throw YZHata('model', 'Model kaydı eksik alan içeriyor.');
    var v, n = k.ornekler.length, d = k.boyut, C0 = k.etiketler.length;
    try { v = b64F32(k.vektorler); } catch (e) { throw YZHata('model', 'Model kaydı bozuk: vektörler çözülemedi.'); }
    if (!(d >= 1) || d !== Math.floor(d)) throw YZHata('model', 'Model kaydı bozuk: "boyut" geçersiz.');
    if (v.length !== n * d) throw YZHata('model', 'Model kaydı bozuk: vektör sayısı örnek sayısıyla uyuşmuyor.');
    var indeks = Object.create(null); k.etiketler.forEach(function (e, i) { if (!metinMi(e) || indeks[e] != null) throw YZHata('model', 'Model kaydı bozuk: etiket listesi geçersiz (metin değil ya da yinelenen etiket).'); indeks[e] = i; });
    var y = new Int32Array(n);
    for (var i = 0; i < n; i++) { if (indeks[k.ornekler[i].etiket] == null) throw YZHata('model', 'Model kaydı bozuk: bilinmeyen etiket.'); y[i] = indeks[k.ornekler[i].etiket]; }
    var kf = k.kafa, kafa = { tur: kf.tur, C: C0, d: d };
    // head array lengths must agree with the label count and dimension; truncated/mismatched weights silently predict garbage (NaN)
    var dizi = function (alan, uzunluk) {
      var f;
      try { f = b64F32(kf[alan]); } catch (e) { f = null; }
      if (!f || f.length !== uzunluk) throw YZHata('model', 'Model kaydı bozuk: kafa ağırlığı "' + alan + '" beklenen uzunlukta değil (' + (f ? f.length : 'okunamadı') + ' ≠ ' + uzunluk + '). Etiket sayısı (' + C0 + ') ve boyut (' + d + ') ile uyuşmuyor.');
      for (var q = 0; q < f.length; q++) if (f[q] !== f[q]) throw YZHata('model', 'Model kaydı bozuk: kafa ağırlığı "' + alan + '" geçersiz sayı içeriyor.');
      return f;
    };
    if (C0 < 2) throw YZHata('model', 'Model kaydı bozuk: en az 2 etiket gerekir.');
    if (kf.tur === 'knn') { if (!(kf.k >= 1)) throw YZHata('model', 'Model kaydı bozuk: kNN "k" geçersiz.'); kafa.k = kf.k; }
    else if (kf.tur === 'lojistik') { kafa.W = dizi('W', C0 * d); kafa.b = dizi('b', C0); kafa.ort = dizi('ort', d); kafa.olcek = kf.olcek; }
    else if (kf.tur === 'mlp') {
      if (!(kf.gizli >= 1) || kf.gizli !== Math.floor(kf.gizli)) throw YZHata('model', 'Model kaydı bozuk: MLP "gizli" geçersiz.');
      kafa.W1 = dizi('W1', kf.gizli * d); kafa.b1 = dizi('b1', kf.gizli); kafa.W2 = dizi('W2', C0 * kf.gizli); kafa.b2 = dizi('b2', C0); kafa.ort = dizi('ort', d); kafa.olcek = kf.olcek; kafa.gizli = kf.gizli;
    } else throw YZHata('model', 'Bilinmeyen kafa türü: ' + kf.tur);
    if (kf.tur !== 'knn' && !(typeof kf.olcek === 'number' && isFinite(kf.olcek))) throw YZHata('model', 'Model kaydı bozuk: "olcek" geçersiz.');
    return { kayit: k, X: { veri: v, n: n, d: d }, y: y, kafa: kafa, sw: sinifAgirliklari(y, k.etiketler.length, k.ayar ? k.ayar.dengele !== false : true).w };
  }
  function kafaYaz(kafa) {
    if (kafa.tur === 'knn') return { tur: 'knn', k: kafa.k };
    if (kafa.tur === 'lojistik') return { tur: 'lojistik', W: f32B64(kafa.W), b: f32B64(kafa.b), ort: f32B64(kafa.ort), olcek: kafa.olcek };
    return { tur: 'mlp', W1: f32B64(kafa.W1), b1: f32B64(kafa.b1), W2: f32B64(kafa.W2), b2: f32B64(kafa.b2), ort: f32B64(kafa.ort), olcek: kafa.olcek, gizli: kafa.gizli };
  }
  function modelYukle(ad) {
    if (cozulmus.has(ad)) return Promise.resolve(cozulmus.get(ad));
    return depoAl().al(ad).then(function (k) {
      if (!k) throw YZHata('modelYok', '"' + ad + '" adlı öğretilmiş model bulunamadı.');
      var m = kayitCoz(k); cozulmus.set(ad, m); return m;
    });
  }
  b.modelYukle = modelYukle;

  // ---- text features: 'gomme' (model), 'ngram' (model-free, character n-gram), 'karma' (both side by side) ----
  // Measured: on upper-case / abbreviated statement lines the hybrid feature + preprocessing is more accurate than the bare embedding at every example count.
  var OZ_VARSAYILAN = { alfa: 1, ngramBoyut: NGRAM_BOYUT };
  function ozellikSec(istenen, s, vektorVar) {
    var tur = istenen || 'oto';
    if (['oto', 'gomme', 'karma', 'ngram'].indexOf(tur) < 0) throw YZHata('girdi', 'Bilinmeyen özellik türü: "' + tur + '". Geçerli: oto, gomme, karma, ngram.');
    if (typeof s.onIsle === 'function') throw YZHata('girdi', 'YZ.ogret için "onIsle" işlev olamaz (modelle birlikte saklanamaz); true / false ya da gommeNormal seçenekleri verin.');
    if (vektorVar && !istenen) return { tur: 'gomme', onIsle: false };          // ready-made vector supplied: the caller's space (old behaviour)
    if (tur === 'oto') tur = b.gomVarMi() ? 'karma' : (ayar.yedekGomme === false ? 'gomme' : 'ngram');
    var oz = { tur: tur, onIsle: s.onIsle == null ? true : (nesneMi(s.onIsle) ? kopya(s.onIsle) : !!s.onIsle) };
    if (tur !== 'gomme') oz.ngramBoyut = s.ngramBoyut || OZ_VARSAYILAN.ngramBoyut;
    if (tur === 'karma') oz.alfa = s.karmaAlfa == null ? OZ_VARSAYILAN.alfa : +s.karmaAlfa;
    return oz;
  }
  function ozellikHesapla(metinler, oz, s) {
    s = s || {};
    var norm = b.normalci({ onIsle: oz.onIsle }), nm = metinler.map(norm);
    var ng = function () { return paketle(ngramGom(nm, { normal: false, boyut: oz.ngramBoyut })); };
    if (oz.tur === 'ngram') return Promise.resolve(ng());
    var ilr = s.ilerleme ? function (o) { s.ilerleme({ asama: 'gomme', oran: o }); } : null;
    return b.gomMatris(nm, { tur: 'sorgu', sinyal: s.sinyal, ilerleme: ilr, yedek: false }).then(function (G) {
      if (oz.tur !== 'karma') return G;
      var N = ng(), a = oz.alfa, olcek = 1 / Math.sqrt(1 + a * a), d = G.d + N.d, M = { veri: new Float32Array(G.n * d), n: G.n, d: d };
      for (var i = 0; i < G.n; i++) {
        var o = i * d, j;
        for (j = 0; j < G.d; j++) M.veri[o + j] = G.veri[i * G.d + j] * olcek;
        for (j = 0; j < N.d; j++) M.veri[o + G.d + j] = N.veri[i * N.d + j] * a * olcek;
      }
      return M;
    });
  }
  b.ozellikHesapla = ozellikHesapla;
  function kayitOzellik(k) { return k.ozellik && k.ozellik.tur ? k.ozellik : { tur: 'gomme', onIsle: false }; }   // old records: bare embedding
  function ornekGom(ornekler, girdi, s, oz) {
    if (girdi === 'gorsel') return b.gorselGom(ornekler.map(function (o) { return o.gorsel; })).then(function (v) { return paketle(v); });
    return ozellikHesapla(ornekler.map(function (o) { return o.metin; }), oz, s);
  }

  // YZ.ogret(ad, ornekler:[{metin|gorsel|vektor, etiket}], {yontem:'knn'|'lojistik'|'mlp'|'oto', ekle, kat, eminDegilEsik:'oto'|number|0, hedefDogruluk, dengele, k, ...})
  b.ogret = function (ad, ornekler, secenek) {
    var s = Object.assign({ dengele: true }, secenek || {}), t0 = simdi(), uyarilar = [];
    if (!metinMi(ad) || !ad.trim()) return Promise.reject(YZHata('girdi', 'Model adı boş olamaz.'));
    if (!diziMi(ornekler)) return Promise.reject(YZHata('girdi', 'Örnekler bir liste olmalıdır: [{metin, etiket}, …]'));
    var girdi = null;
    for (var i = 0; i < ornekler.length; i++) {
      var o = ornekler[i];
      if (!o || o.etiket == null || String(o.etiket).trim() === '') return Promise.reject(YZHata('girdi', 'Örnek ' + (i + 1) + ': "etiket" boş.'));
      var tur = metinMi(o.metin) ? 'metin' : (o.gorsel != null ? 'gorsel' : (o.vektor ? (o.tur || 'metin') : null));
      if (!tur) return Promise.reject(YZHata('girdi', 'Örnek ' + (i + 1) + ': "metin" ya da "gorsel" gerekli.'));
      if (girdi && girdi !== tur) return Promise.reject(YZHata('girdi', 'Metin ve görsel örnekler aynı modelde karıştırılamaz.'));
      girdi = tur;
    }
    var eski = null;
    var p = s.ekle ? depoAl().al(ad).then(function (k) { if (k) eski = kayitCoz(k); }) : Promise.resolve();
    return p.then(function () {
      if (eski && girdi && eski.kayit.girdi !== girdi) throw YZHata('girdi', '"' + ad + '" modeli ' + (eski.kayit.girdi === 'gorsel' ? 'görsel' : 'metin') + ' örnekleriyle eğitilmiş; farklı türde örnek eklenemez.');
      if (!girdi) girdi = eski ? eski.kayit.girdi : 'metin';
      if (eski && s.kimlikDenetimi !== false && ornekler.some(function (o2) { return !o2.vektor; })) kimlikDenetle(eski.kayit, ad);
      var hazir = ornekler.filter(function (o2) { return o2.vektor; }), gomulecek = ornekler.filter(function (o2) { return !o2.vektor; });
      var oz = girdi === 'gorsel' ? null : (eski ? kayitOzellik(eski.kayit) : ozellikSec(s.ozellik, s, hazir.length > 0));
      if (eski && oz && s.ozellik && s.ozellik !== 'oto' && s.ozellik !== oz.tur) throw YZHata('girdi', '"' + ad + '" modeli "' + oz.tur + '" özelliğiyle öğretilmiş; örnek eklerken özellik türü değiştirilemez. Modeli baştan öğretin.');
      return (gomulecek.length ? ornekGom(gomulecek, girdi, s, oz) : Promise.resolve({ veri: new Float32Array(0), n: 0, d: 0 })).then(function (G) {
        // merge: old + new; if the same text comes again the new label replaces the old one
        var liste = [], yer = new Map(), d = G.d || (hazir.length ? hazir[0].vektor.length : (eski ? eski.X.d : 0));
        var ngB0 = oz && oz.tur === 'karma' ? (oz.ngramBoyut || 0) : 0;
        if (eski && eski.X.d !== d && eski.X.n) throw YZHata('boyut', 'Yeni örneklerin gömme boyutu (' + (d - ngB0) + ') modelin boyutundan (' + (eski.X.d - ngB0) + ') farklı. Gömme modeli değişmiş olabilir; modeli baştan öğretin.');
        var buCagri = new Map(), celiski = 0, celiskiOrnek = null, yinelenen = 0;
        function ekle(ornek, vek, yeni) {
          var anahtar = metinMi(ornek.metin) ? ornek.metin : null;
          var kayit = { ornek: { etiket: String(ornek.etiket) }, v: vek };
          if (metinMi(ornek.metin)) kayit.ornek.metin = ornek.metin;
          if (ornek.ad != null) kayit.ornek.ad = String(ornek.ad);
          if (yeni && anahtar != null) {            // same text twice in one call: if the labels conflict, tell the user (the later one wins)
            if (buCagri.has(anahtar)) { yinelenen++; if (buCagri.get(anahtar) !== kayit.ornek.etiket) { celiski++; if (!celiskiOrnek) celiskiOrnek = anahtar; } }
            buCagri.set(anahtar, kayit.ornek.etiket);
          }
          if (anahtar != null && yer.has(anahtar)) { liste[yer.get(anahtar)] = kayit; return; }
          if (anahtar != null) yer.set(anahtar, liste.length);
          liste.push(kayit);
        }
        if (eski) eski.kayit.ornekler.forEach(function (o3, i3) { ekle(o3, satir(eski.X, i3)); });
        var gi = 0;
        ornekler.forEach(function (o4) {
          if (o4.vektor) { var v = birimle(Float32Array.from(o4.vektor)); if (v.length !== d) throw YZHata('boyut', 'Vektör boyutları tutarsız.'); ekle(o4, v, true); }
          else ekle(o4, satir(G, gi++), true);
        });
        if (celiski) uyarilar.push(celiski + ' metin aynı çağrıda farklı etiketlerle verildi (ör. "' + String(celiskiOrnek).slice(0, 60) + '"); her biri için son verilen etiket kullanıldı. Etiketleri gözden geçirin.');
        else if (yinelenen) uyarilar.push(yinelenen + ' örnek aynı metnin yinelenmesiydi; tek sayıldı.');
        var n = liste.length;
        if (!n) throw YZHata('girdi', 'Hiç örnek verilmedi.');
        var etiketler = [], indeks = Object.create(null);      // with a plain {} labels such as "constructor" / "toString" would look present
        liste.forEach(function (k) { if (indeks[k.ornek.etiket] == null) { indeks[k.ornek.etiket] = etiketler.length; etiketler.push(k.ornek.etiket); } });
        var C = etiketler.length;
        if (C < 2) throw YZHata('girdi', 'Öğretmek için en az 2 farklı etiket gerekir (verilen: ' + C + ').');
        if (etiketler.indexOf(s.eminDegilEtiketi || EMIN_DEGIL) >= 0) throw YZHata('girdi', '"' + (s.eminDegilEtiketi || EMIN_DEGIL) + '" ayrılmış bir etikettir; örneklerde kullanılamaz.');
        var X = paketle(liste.map(function (k) { return k.v; })), y = Int32Array.from(liste, function (k) { return indeks[k.ornek.etiket]; });
        var sayim = sinifAgirliklari(y, C, false).say, enAz = Infinity, enCok = 0;
        for (var c = 0; c < C; c++) { if (sayim[c] < enAz) enAz = sayim[c]; if (sayim[c] > enCok) enCok = sayim[c]; }
        if (enAz < 2) uyarilar.push('Bazı etiketlerde yalnız 1 örnek var; doğruluk ölçümü güvenilir değil.');
        if (enCok >= 5 * enAz) uyarilar.push('Sınıflar dengesiz (en çok ' + enCok + ', en az ' + enAz + ' örnek); sınıf ağırlıkları ' + (s.dengele ? 'uygulandı.' : 'kapalı.'));
        var yontem = s.yontem || (eski ? eski.kayit.yontem : 'oto');
        if (['knn', 'lojistik', 'mlp', 'oto'].indexOf(yontem) < 0) throw YZHata('girdi', 'Bilinmeyen yöntem: "' + yontem + '". Geçerli: knn, lojistik, mlp, oto.');
        var adaylar = yontem === 'oto' ? (n > (s.otoSinir || 2000) ? ['lojistik'] : ['knn', 'lojistik']) : [yontem];
        var cg = {}, ikizBilgi = null;
        var ikizSoz = n >= 3 ? ikizGruplari(X).then(function (g) {
          ikizBilgi = g;
          if (g.ikiz) { s = Object.assign({}, s, { _ikiz: g.grup }); uyarilar.push(g.ikiz + ' örnek başka bir örnekle birebir aynı (yinelenen görsel ya da vektör); doğruluk ölçümünde ikizler birbirini doğrulamasın diye birlikte dışarıda bırakıldı.'); }
        }) : Promise.resolve();
        function dene(ix) {
          if (ix >= adaylar.length) return null;
          if (n < 3) { cg[adaylar[ix]] = null; return dene(ix + 1); }
          return caprazGecerle(adaylar[ix], X, y, C, s).then(function (r) {
            r.olcum = olcumHesapla(y, r.tahmin, r.guven, etiketler);
            cg[adaylar[ix]] = r; return dene(ix + 1);
          });
        }
        return ikizSoz.then(function () { return dene(0); }).then(function () {
          var secilen = adaylar[0];
          adaylar.forEach(function (a) { if (cg[a] && cg[secilen] && cg[a].olcum.dengeliDogruluk > cg[secilen].olcum.dengeliDogruluk + 1e-9) secilen = a; });
          var r = cg[secilen];
          if (!r) uyarilar.push('Örnek sayısı çapraz geçerleme için yetersiz; doğruluk ölçülemedi.');
          var s3 = Object.assign({}, s); delete s3._ikiz;
          if (eski && eski.kafa.tur === secilen && eski.kafa.C === C && secilen === 'lojistik' && eski.kayit.etiketler.join('\u0001') === etiketler.join('\u0001')) s3.sicakBaslangic = { W: eski.kafa.W, b: eski.kafa.b };
          return kafaEgit(secilen, X, y, C, s3).then(function (kafa) {
            var esik = 0, esikBilgi = null;
            var istenen = s.eminDegilEsik == null ? 'oto' : s.eminDegilEsik;
            if (istenen === 'oto') {
              if (r) { esikBilgi = esikSec(y, r.tahmin, r.guven, C, s.hedefDogruluk || 0.9); esik = esikBilgi.esik; }
              else esik = 1 / C + 0.1 * (1 - 1 / C);
            } else if (typeof istenen === 'number' && istenen >= 0 && istenen <= 1) {
              esik = istenen;
              if (r) { var kb = 0, kd = 0; for (var q = 0; q < n; q++) if (r.guven[q] >= esik) { kb++; if (r.tahmin[q] === y[q]) kd++; } esikBilgi = { esik: esik, kapsama: kb / n, kabulDogruluk: kb ? kd / kb : null }; }
            } else throw YZHata('girdi', '"eminDegilEsik" 0–1 arası sayı ya da "oto" olmalıdır.');
            // proximity floor for out-of-distribution inputs: the low end of similarity to the nearest training example
            var yakinlik = -1;
            var pY = (s.yakinlikDenetimi !== false && n >= 10)
              ? Promise.resolve(ikizBilgi ? ikizBilgi.ham : enIyiK(X, X, { k: 1, kendiHaric: true })).then(function (ham) {
                  var l = Array.prototype.slice.call(ham.skor).filter(function (v) { return isFinite(v); }).sort(function (a2, b2) { return a2 - b2; });
                  if (l.length) yakinlik = Math.max(-1, l[Math.floor(l.length * 0.02)] - (s.yakinlikPayi == null ? 0.1 : s.yakinlikPayi));
                }) : Promise.resolve();
            return pY.then(function () {
              var olcum = r ? r.olcum : { dogruluk: null, dengeliDogruluk: null, makroF1: null, sinifBasina: {}, karisiklik: null };
              var simdiIso = new Date().toISOString();
              var kayit = {
                bicim: 'yz-ogrenme', surum: 1, ad: ad, yontem: secilen, girdi: girdi, boyut: X.d, etiketler: etiketler,
                ornekler: liste.map(function (k) { return k.ornek; }), vektorler: f32B64(X.veri), kafa: kafaYaz(kafa),
                eminDegilEsik: esik, eminDegilEtiketi: s.eminDegilEtiketi || EMIN_DEGIL, yakinlikTabani: yakinlik,
                olcum: { dogruluk: olcum.dogruluk, dengeliDogruluk: olcum.dengeliDogruluk, makroF1: olcum.makroF1, sinifBasina: olcum.sinifBasina, karisiklik: olcum.karisiklik,
                  kat: r ? r.kat : null, gecerleme: r ? r.tur : null, kapsama: esikBilgi ? esikBilgi.kapsama : null, kabulDogruluk: esikBilgi ? esikBilgi.kabulDogruluk : null },
                ayar: { dengele: !!s.dengele, k: kafa.k || null, istenenYontem: yontem },
                gommeKimligi: oz && oz.tur === 'ngram' ? ngramKimlik(oz.ngramBoyut) : gommeKimligi(girdi), olusturma: eski ? eski.kayit.olusturma : simdiIso, guncelleme: simdiIso
              };
              if (oz) kayit.ozellik = oz;
              return depoAl().koy(kayit).then(function () { cozulmus.delete(ad); if (b.depoDurum().gecici && ayar.depo !== 'bellek') uyarilar.push(GECICI_UYARI); }, function (e) {
                // persistent store not writable: keep the model usable from memory for this session
                cozulmus.set(ad, kayitCoz(kayit));
                uyarilar.push('Model kalıcı depoya yazılamadı; yalnız bu oturumda kullanılabilir. (' + (e && e.message || e) + ')');
              }).then(function () {
                var sonuc = { ad: ad, n: n, verilen: ornekler.length, dogruluk: olcum.dogruluk, yontem: secilen, ozellik: oz ? oz.tur : 'gorsel', etiketler: etiketler, dengeliDogruluk: olcum.dengeliDogruluk, makroF1: olcum.makroF1,
                  sinifBasina: olcum.sinifBasina, karisiklik: olcum.karisiklik, kat: kayit.olcum.kat, gecerleme: kayit.olcum.gecerleme,
                  eminDegilEsik: esik, kapsama: kayit.olcum.kapsama, kabulDogruluk: kayit.olcum.kabulDogruluk, uyarilar: uyarilar, sureMs: Math.round(simdi() - t0) };
                if (yontem === 'oto') { sonuc.denenen = {}; adaylar.forEach(function (a) { sonuc.denenen[a] = cg[a] ? cg[a].olcum.dogruluk : null; }); }
                return sonuc;
              });
            });
          });
        });
      });
    });
  };
  b.ornekEkle = function (ad, ornekler, secenek) { return b.ogret(ad, ornekler, Object.assign({}, secenek, { ekle: true })); };

  // A model taught with a different embedding model (even one of the same dimension) lives in a different vector space: it is never applied silently.
  // yz_ogrenme is shared by every file:// kernel build; two builds may carry different 384-dimensional encoders.
  function kimlikDenetle(kayit, ad) {
    if (kayit.girdi !== 'gorsel' && kayitOzellik(kayit).tur === 'ngram') return;      // model-free feature: valid whichever embedding model is embedded
    var simdiki = gommeKimligi(kayit.girdi);
    if (!kayit.gommeKimligi || !simdiki || kayit.gommeKimligi === simdiki) return;
    throw YZHata('gommeUyumsuz', '"' + ad + '" modeli “' + kayit.gommeKimligi + '” gömme modeliyle öğretilmiş; bu dosyadaki gömme modeli “' + simdiki + '”. ' +
      'Farklı gömme modelinin vektörleriyle sonuç güvenilmez olur: modeli bu dosyada yeniden öğretin (YZ.ogret).', { model: ad, ogretilen: kayit.gommeKimligi, simdiki: simdiki });
  }
  // Prediction with a taught head. girdiler: text[] | image[] | matrix   ({kimlikDenetimi:false} skips the embedding identity check)
  b.tahmin = function (ad, girdiler, secenek) {
    secenek = secenek || {};
    return modelYukle(ad).then(function (m) {
      var k = m.kayit, vp;
      if (girdiler == null || (girdiler.length == null && !(girdiler.veri instanceof Float32Array))) throw YZHata('girdi', 'Sınıflandırılacak metin, görsel ya da vektör listesi bekleniyordu.');
      if (girdiler && girdiler.veri instanceof Float32Array) vp = Promise.resolve(girdiler);
      else if (!girdiler.length) vp = Promise.resolve({ veri: new Float32Array(0), n: 0, d: k.boyut });
      else if (vektorMu(girdiler[0])) vp = Promise.resolve(paketle(girdiler.map(f32)));
      else if (secenek.kimlikDenetimi !== false && kimlikDenetle(k, ad)) vp = null;
      else if (k.girdi === 'gorsel') {
        if (metinMi(girdiler[0])) throw YZHata('girdi', '"' + ad + '" görsel modelidir; metin sınıflandıramaz.');
        vp = b.gorselGom(girdiler).then(function (v) { return paketle(v); });
      } else {
        if (!metinMi(girdiler[0])) throw YZHata('girdi', '"' + ad + '" metin modelidir; görsel sınıflandıramaz.');
        var oz = kayitOzellik(k);
        if (oz.tur !== 'ngram' && !b.gomVarMi()) throw YZHata('motorYok', '"' + ad + '" modeli gömme modeliyle öğretilmiş; bu dosyada metin gömme modeli yok. (Modelsiz çalışan bir kafa için YZ.ogret(…, {ozellik:"ngram"}) kullanın.)');
        vp = ozellikHesapla(girdiler, oz, { sinyal: secenek.sinyal, ilerleme: secenek.ilerleme ? function (o) { secenek.ilerleme(o && o.oran != null ? o.oran : o); } : null });
      }
      return vp.then(function (V) {
        var ngB = (k.girdi !== 'gorsel' && kayitOzellik(k).tur === 'karma') ? (kayitOzellik(k).ngramBoyut || 0) : 0;      // subtract the n-gram share of a hybrid feature: the message should state the embedding model's dimension
        if (V.n && V.d !== k.boyut) throw YZHata('boyut', '"' + ad + '" modeli ' + (k.boyut - ngB) + ' boyutlu gömmelerle öğretilmiş, şimdiki gömme ' + (V.d - ngB) + ' boyutlu. Gömme modeli değişmiş; modeli yeniden öğretin (YZ.ogret).');
        var C = m.kafa.C;
        return olasiliklar(m.kafa, V, m.X, m.y, m.sw, false).then(function (P) {
          // nearest training example: (1) proximity floor (an input unlike anything in the training data → 'emin değil'), (2) memorisation: an input IDENTICAL to a training example
          //     (cosine ≥ 0.9999 after preprocessing) takes that example's label and is never 'emin değil' — the "it should know the row I taught it" expectation. {ezber:false} turns it off.
          var ezber = secenek.ezber !== false && k.ezber !== false;
          var yp = (k.yakinlikTabani > -1 || ezber) ? enIyiK(V, m.X, { k: 1 }) : Promise.resolve(null);
          return yp.then(function (yk) {
            var esik = secenek.eminDegilEsik != null ? secenek.eminDegilEsik : k.eminDegilEsik, sonuc = new Array(V.n);
            for (var q = 0; q < V.n; q++) {
              var hepsi = k.etiketler.map(function (e, c) { return { etiket: e, skor: P[q * C + c] }; });
              hepsi.sort(function (x, y2) { return y2.skor - x.skor; });
              var r = { etiket: hepsi[0].etiket, skor: hepsi[0].skor, hepsi: hepsi };
              if (yk) r.yakinlik = yk.skor[q];
              if (ezber && yk && yk.skor[q] >= 0.9999 && yk.idx[q] >= 0) {
                var ee = k.etiketler[m.y[yk.idx[q]]];
                if (ee !== r.etiket) { r.kafaTahmini = r.etiket; r.etiket = ee; for (var hi = 0; hi < hepsi.length; hi++) if (hepsi[hi].etiket === ee) r.skor = Math.max(hepsi[hi].skor, esik); }
                r.ezber = true;
              } else if (r.skor < esik || (yk && yk.skor[q] < k.yakinlikTabani)) { r.tahmin = r.etiket; r.etiket = k.eminDegilEtiketi || EMIN_DEGIL; r.eminDegil = true; }
              sonuc[q] = r;
            }
            return sonuc;
          });
        });
      });
    });
  };

  // YZ.siniflandir(metin|metinler, etiketler|{model:'ad'}, {aciklamalar?, cokEtiket?}) → [{etiket, skor, hepsi}]
  b.siniflandir = function (girdi, hedef, secenek) {
    var liste = diziMi(girdi) ? girdi : (girdi && girdi.veri instanceof Float32Array ? girdi : [girdi]);
    if (nesneMi(hedef) && metinMi(hedef.model)) return b.tahmin(hedef.model, liste, secenek);
    if (diziMi(hedef)) {
      if (liste.length && !metinMi(liste[0]) && !vektorMu(liste[0]) && !(liste.veri)) return Promise.reject(YZHata('girdi', 'Sıfır-atış sınıflandırma yalnız metinle çalışır; görseller için önce YZ.ogret ile model öğretin.'));
      return b.sifirAtis(liste, hedef, secenek);
    }
    return Promise.reject(YZHata('girdi', 'İkinci parametre etiket listesi ya da {model:"ad"} olmalıdır.'));
  };

  b.modeller = function () {
    return depoAl().liste().then(function (l) {
      return l.map(function (k) {
        return { ad: k.ad, yontem: k.yontem, girdi: k.girdi, ozellik: k.girdi === 'gorsel' ? 'gorsel' : kayitOzellik(k).tur, n: k.ornekler.length, etiketler: k.etiketler, boyut: k.boyut,
          dogruluk: k.olcum ? k.olcum.dogruluk : null, makroF1: k.olcum ? k.olcum.makroF1 : null, eminDegilEsik: k.eminDegilEsik,
          gommeKimligi: k.gommeKimligi || null, olusturma: k.olusturma, guncelleme: k.guncelleme, tarih: k.guncelleme };
      }).sort(function (x, y) { return x.ad < y.ad ? -1 : x.ad > y.ad ? 1 : 0; });
    });
  };
  b.modelSil = function (ad) { cozulmus.delete(ad); return depoAl().sil(ad).then(function () { return true; }); };
  // → JSON text (string). With {nesne:true} a plain object is returned.
  b.modelDisaAktar = function (ad, secenek) {
    return depoAl().al(ad).then(function (k) {
      if (!k) throw YZHata('modelYok', '"' + ad + '" adlı öğretilmiş model bulunamadı.');
      return secenek && secenek.nesne ? k : JSON.stringify(k);
    });
  };
  // json: output of modelDisaAktar (text or object). Can be renamed with {ad:'new name'}.
  b.modelIceAktar = function (json, secenek) {
    var k = json;
    try { for (var i = 0; i < 2 && metinMi(k); i++) k = JSON.parse(k); } catch (e) { return Promise.reject(YZHata('model', 'Model dosyası okunamadı: geçerli JSON değil.')); }
    try {
      if (!nesneMi(k)) throw YZHata('model', 'Model dosyası okunamadı: beklenen yapı yok.');
      k = kopya(k);
      if (secenek && secenek.ad) k.ad = String(secenek.ad);
      if (!metinMi(k.ad) || !diziMi(k.ornekler) || !diziMi(k.etiketler) || !k.kafa || !metinMi(k.vektorler)) throw YZHata('model', 'Model dosyası eksik alan içeriyor.');
      kayitCoz(k);
    } catch (e2) { return Promise.reject(e2); }
    return depoAl().koy(k).then(function () {
      cozulmus.delete(k.ad);
      return { ad: k.ad, n: k.ornekler.length, yontem: k.yontem, etiketler: k.etiketler, dogruluk: k.olcum ? k.olcum.dogruluk : null };
    });
  };
}

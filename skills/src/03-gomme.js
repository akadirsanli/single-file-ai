// ---------------------------------------------------------------------------
// 03-gomme: engine adapter, embedding cache, esle / adEsle / zero-shot siniflandir / yonlendir
// ---------------------------------------------------------------------------
function kurGomme(b) {
  var ayar = b.ayar;
  var onbellek = new Map(), azami = ayar.onbellekBoyutu || 20000;
  var gorselOnbellek = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
  var sayac = { isabet: 0, iska: 0 };

  function motor() {
    var m = typeof b._motor === 'function' ? b._motor() : b._motor;
    return m || {};
  }
  b.motor = motor;
  function motorIslev(yol, mesaj) {
    var m = motor(), p = yol.split('.'), o = m;
    for (var i = 0; i < p.length && o; i++) o = o[p[i]];
    if (typeof o !== 'function') throw YZHata('motorYok', mesaj);
    return o;
  }
  b.motorIslev = motorIslev;
  /** Is there a real (model-based) text embedding engine? If not, the text skills run on the character n-gram fallback. */
  function gomVarMi() { return typeof motor().gom === 'function'; }
  b.gomVarMi = gomVarMi;
  /** 'model' | 'yedek' — what the text skills currently rely on (so the UI can say "no model, working on spelling similarity") */
  b.gommeTuru = function () { return gomVarMi() ? 'model' : (ayar.yedekGomme === false ? 'yok' : 'yedek'); };

  function onbellekKoy(anahtar, v) {
    if (onbellek.size >= azami) { var ilk = onbellek.keys().next().value; onbellek.delete(ilk); }
    onbellek.set(anahtar, v);
  }
  // texts → {veri,n,d} matrix (cached; duplicates are computed once)
  function gomMatris(metinler, secenek) {
    secenek = secenek || {};
    // The engine is given large slices (default 1024): the enc client splits jobs of ≥ 64 texts across its own worker pool; slices of 32
    // never triggered the pool (siniflandir / hat were ~3.5× slower than calling YZ.gom directly).
    if (!diziMi(metinler)) return Promise.reject(YZHata('girdi', 'Gömme için metin ya da metin listesi bekleniyordu.'));
    var tur = secenek.tur || 'sorgu', n = metinler.length, yigin = Math.max(1, secenek.yigin || ayar.gomYigin || 1024);
    var vekt = new Array(n), eksik = [], eksikIlk = new Map(), i;
    for (i = 0; i < n; i++) {
      var t = metinler[i];
      if (!metinMi(t)) return Promise.reject(YZHata('girdi', 'Gömme için metin bekleniyordu (sıra ' + i + ').'));
      var an = tur + '\u0001' + t, v = onbellek.get(an);
      if (v) { vekt[i] = v; sayac.isabet++; continue; }
      if (eksikIlk.has(t)) { sayac.isabet++; continue; }
      eksikIlk.set(t, eksik.length); eksik.push(t); sayac.iska++;
    }
    var p = Promise.resolve();
    if (eksik.length && !gomVarMi()) {
      // No embedding model: character n-gram "fallback embedding" (02-ngram). Not cached (it is cheap, and must not mix with a model loaded later).
      if (ayar.yedekGomme === false || secenek.yedek === false) return Promise.reject(YZHata('motorYok', 'Metin gömme motoru yok. Bu işlem için gömme (embed) modeli gerekir.'));
      b.yedekGommeSayaci = (b.yedekGommeSayaci || 0) + eksik.length;
      for (i = 0; i < n; i++) if (!vekt[i]) vekt[i] = ngramVektor(metinler[i]);
      if (secenek.ilerleme) { try { secenek.ilerleme(1); } catch (e0) { /* ignore */ } }
      return Promise.resolve(secenek.liste ? vekt : paketle(vekt));
    }
    if (eksik.length) {
      var gom;
      try { gom = motorIslev('gom', 'Metin gömme motoru yok. Bu işlem için gömme (embed) modeli gerekir.'); } catch (e) { return Promise.reject(e); }
      var sonuc = new Array(eksik.length), bas = 0;
      var adim = function () {
        if (bas >= eksik.length) return null;
        if (iptalMi(secenek.sinyal)) throw iptalHatasi();
        var dilim = eksik.slice(bas, bas + yigin), b0 = bas;
        var ilr = secenek.ilerleme ? function (d) { if (d && d.toplam) { try { secenek.ilerleme(Math.min(1, (b0 + dilim.length * Math.min(1, d.biten / d.toplam)) / eksik.length)); } catch (e) { /* ignore */ } } } : undefined;
        return Promise.resolve(gom(dilim, { tur: tur, sinyal: secenek.sinyal, ilerleme: ilr })).then(function (c) {
          if (!c || c.length !== dilim.length) throw YZHata('motor', 'Gömme motoru beklenen sayıda vektör döndürmedi.');
          for (var j = 0; j < c.length; j++) { var f = f32(c[j]); sonuc[b0 + j] = f; onbellekKoy(tur + '\u0001' + dilim[j], f); }
          bas += dilim.length;
          if (secenek.ilerleme) secenek.ilerleme(bas / eksik.length);
          return adim();
        });
      };
      p = p.then(adim).then(function () {
        for (var i2 = 0; i2 < n; i2++) if (!vekt[i2]) vekt[i2] = sonuc[eksikIlk.get(metinler[i2])];
      });
    }
    return p.then(function () { return secenek.liste ? vekt : paketle(vekt); });
  }
  b.gomMatris = gomMatris;
  b.gom = function (metinler, secenek) {
    var tek = metinMi(metinler);
    var s = Object.assign({}, secenek, { liste: true });
    return gomMatris(tek ? [metinler] : metinler, s);
  };
  b.gorselGom = function (gorseller, secenek) {
    var l = diziMi(gorseller) ? gorseller : [gorseller], c = new Array(l.length), eksik = [], yer = [];
    for (var i = 0; i < l.length; i++) {
      var o = l[i], v = (gorselOnbellek && o && typeof o === 'object') ? gorselOnbellek.get(o) : null;
      if (v) c[i] = v; else { eksik.push(o); yer.push(i); }
    }
    if (!eksik.length) return Promise.resolve(c);
    var g;
    try { g = motorIslev('gorselGom', 'Görsel gömme motoru yok. Bu işlem için görsel gömme (imgEmbed) modeli gerekir.'); } catch (e) { return Promise.reject(e); }
    return Promise.resolve(g(eksik, secenek)).then(function (r) {
      if (!r || r.length !== eksik.length) throw YZHata('motor', 'Görsel gömme motoru beklenen sayıda vektör döndürmedi.');
      for (var j = 0; j < r.length; j++) {
        c[yer[j]] = f32(r[j]);
        if (gorselOnbellek && eksik[j] && typeof eksik[j] === 'object') { try { gorselOnbellek.set(eksik[j], c[yer[j]]); } catch (e) { /* ignore */ } }
      }
      return c;
    });
  };
  b.onbellek = {
    durum: function () { return { boyut: onbellek.size, azami: azami, isabet: sayac.isabet, iska: sayac.iska }; },
    temizle: function () { onbellek.clear(); sayac.isabet = 0; sayac.iska = 0; }
  };

  // text | text[] | vector | vector[] | {veri,n,d} → matrix
  function matriseCevir(x, secenek) {
    if (x && x.veri instanceof Float32Array && x.n != null) return Promise.resolve({ M: x, metinler: null, tek: false });
    if (metinMi(x)) return gomMatris([x], secenek).then(function (M) { return { M: M, metinler: [x], tek: true }; });
    if (vektorMu(x)) return Promise.resolve({ M: paketle([f32(x)]), metinler: null, tek: true });
    if (!diziMi(x)) return Promise.reject(YZHata('girdi', 'Metin, metin listesi ya da vektör listesi bekleniyordu.'));
    if (!x.length) return Promise.resolve({ M: { veri: new Float32Array(0), n: 0, d: 0 }, metinler: [], tek: false });
    if (metinMi(x[0])) return gomMatris(x, secenek).then(function (M) { return { M: M, metinler: x, tek: false }; });
    if (vektorMu(x[0])) return Promise.resolve({ M: paketle(x.map(f32)), metinler: null, tek: false });
    return Promise.reject(YZHata('girdi', 'Metin, metin listesi ya da vektör listesi bekleniyordu.'));
  }
  b.matriseCevir = matriseCevir;

  // YZ.benzerlik(a, b): text or vector
  b.benzerlik = function (a, c, secenek) {
    var gecerli = function (x) { return (metinMi(x) && x !== '') || (vektorMu(x) && x.length > 0); };
    if (!gecerli(a) || !gecerli(c)) return Promise.reject(YZHata('girdi', 'Benzerlik için iki metin ya da iki vektör gerekir: YZ.benzerlik(a, b).'));
    if (vektorMu(a) && vektorMu(c)) { try { return Promise.resolve(kosinus(a, c)); } catch (e) { return Promise.reject(e); } }
    var tur = (secenek && secenek.tur) || 'sorgu';
    return Promise.all([
      vektorMu(a) ? f32(a) : b.gom(a, { tur: tur }).then(function (v) { return v[0]; }),
      vektorMu(c) ? f32(c) : b.gom(c, { tur: tur }).then(function (v) { return v[0]; })
    ]).then(function (v) { return kosinus(v[0], v[1]); });
  };

  // YZ.esle(sorgular, adaylar, {k, esik}) → [[{i, skor}]]
  b.esle = function (sorgular, adaylar, secenek) {
    secenek = secenek || {};
    if (secenek.karma) return b.adEsle(sorgular, adaylar, secenek);
    var sim = !!secenek.simetrik, il = secenek.ilerleme;
    var ilr = function (a, c) { return il ? function (o) { il(a + (c - a) * o); } : null; };
    return matriseCevir(adaylar, { tur: sim ? 'sorgu' : 'belge', sinyal: secenek.sinyal, ilerleme: ilr(0, 0.45) }).then(function (A) {
      return matriseCevir(sorgular, { tur: 'sorgu', sinyal: secenek.sinyal, ilerleme: ilr(0.45, 0.9) }).then(function (S) {
        return enIyiK(S.M, A.M, { k: secenek.k || 1, esik: secenek.esik, sinyal: secenek.sinyal, ilerleme: ilr(0.9, 1), kendiHaric: secenek.kendiHaric });
      });
    }).then(function (ham) { return secenek.ham ? ham : hamdanListe(ham); });
  };

  // ---- character 3-gram inverted index (candidate generation for name matching) ----
  function ucgramlar(s) {
    var t = ' ' + s + ' ', c = [];
    for (var i = 0; i + 3 <= t.length; i++) c.push(t.substr(i, 3));
    return c;
  }
  function adDizini(normlar) {
    var dizin = new Map(), n = normlar.length, uz = new Float32Array(n), i;
    for (i = 0; i < n; i++) {
      var g = ucgramlar(normlar[i]), gor = {};
      for (var j = 0; j < g.length; j++) {
        if (gor[g[j]]) continue; gor[g[j]] = 1;
        var l = dizin.get(g[j]); if (!l) dizin.set(g[j], l = []); l.push(i);
      }
      uz[i] = Object.keys(gor).length;
    }
    var idf = new Map();
    dizin.forEach(function (l, g2) { idf.set(g2, Math.log(1 + n / l.length)); });
    var skor = new Float32Array(n), dokunan = [];
    return function (norm, adet) {
      var g = ucgramlar(norm), gor = {}, top = 0, k;
      for (k = 0; k < g.length; k++) {
        if (gor[g[k]]) continue; gor[g[k]] = 1;
        var l = dizin.get(g[k]); if (!l) continue;
        var w = idf.get(g[k]); top += w;
        for (var m = 0; m < l.length; m++) { if (skor[l[m]] === 0) dokunan.push(l[m]); skor[l[m]] += w; }
      }
      // the top `adet` candidates (a small insertion list instead of a full sort)
      var ci = [], cs = [], alt = -1;
      for (k = 0; k < dokunan.length; k++) {
        var di = dokunan[k], ds = skor[di] / Math.sqrt(uz[di] + 1);
        skor[di] = 0;
        if (ci.length === adet && ds <= alt) continue;
        var p = ci.length < adet ? ci.length : adet - 1;
        while (p > 0 && cs[p - 1] < ds) { cs[p] = cs[p - 1]; ci[p] = ci[p - 1]; p--; }
        cs[p] = ds; ci[p] = di;
        if (ci.length === adet) alt = cs[adet - 1];
      }
      dokunan.length = 0;
      return ci;
    };
  }

  // Finds a name that occurs INSIDE free text (transaction description → list of known counterparties / institutions). Does NOT use embeddings: embedding cosine
  // stays above 0.8 even for unrelated pairs ("ATM NAKİT ÇEKİM" ↔ "ÖZTÜRK OTOMOTİV" 0.85), so it is not discriminative for this job.
  // Score = length-weighted share of the candidate's words (company suffix dropped) that are found in the text; a word matches exactly or with
  // typo tolerance (≥ 0.9). Single-word candidates count only on an exact match of ≥ 4 letters. A candidate with no word in the text is not returned.
  // secenek: {k=1, esik=0.85, sinyal} → [[{i, skor, karar:'kesin'|'olası'}]]
  var icindeHazir = new WeakMap();
  b.icindeAra = function (metinler, adaylar, secenek) {
    secenek = secenek || {};
    var tek = metinMi(metinler); if (tek) metinler = [metinler];
    if (!diziMi(metinler) || !diziMi(adaylar)) return Promise.reject(YZHata('girdi', 'Metin içinde ad arama için metin listeleri gerekir.'));
    var k = secenek.k || 1, esik = secenek.esik == null ? 0.85 : secenek.esik;
    var haz = icindeHazir.get(adaylar);
    if (!haz || haz.n !== adaylar.length) {
      haz = { n: adaylar.length, tok: adaylar.map(function (x) { return adNormal(String(x == null ? '' : x)).split(' ').filter(Boolean); }), dizin: new Map() };
      haz.tok.forEach(function (t, i) { var gor = {}; t.forEach(function (w) { var a = w.slice(0, 3); if (gor[a]) return; gor[a] = 1; var l = haz.dizin.get(a); if (!l) haz.dizin.set(a, l = []); l.push(i); }); });
      icindeHazir.set(adaylar, haz);
    }
    var ag = function (w) { return Math.max(1, Math.min(w.length, 8)); };
    var sonuc = metinler.map(function (m) {
      var T = kelimeler(String(m == null ? '' : m)), bak = {}, l = [];
      T.forEach(function (w) { (haz.dizin.get(w.slice(0, 3)) || []).forEach(function (i) { bak[i] = 1; }); });
      Object.keys(bak).forEach(function (is) {
        var i = +is, C = haz.tok[i]; if (!C.length) return;
        var top = 0, hep = 0, tam = 0, bulunan = 0;
        C.forEach(function (c) {
          var w = ag(c), en = 0; hep += w;
          for (var j = 0; j < T.length && en < 1; j++) { var t = T[j], sk = t === c ? 1 : (c.length >= 5 && t.length >= 5 && !/\d/.test(c + t) ? jaroWinkler(c, t) : 0); if (sk > en) en = sk; }
          if (en >= 0.9) { top += w * en; bulunan++; if (en === 1) tam++; }
        });
        if (!bulunan) return;
        if (C.length === 1 && !(tam === 1 && C[0].length >= 4)) return;
        var skor = top / hep;
        if (skor >= esik) l.push({ i: i, skor: Math.round(skor * 1000) / 1000, karar: skor >= 0.97 ? 'kesin' : 'olası' });
      });
      l.sort(function (x, y) { return y.skor - x.skor || haz.tok[y.i].length - haz.tok[x.i].length || x.i - y.i; });
      if (l.length > k) l.length = k;
      return l;
    });
    return Promise.resolve(tek ? sonuc[0] : sonuc);
  };

  var adHazir = new WeakMap();   // candidate list → prepared index (when the same list is reused)
  // Person/company name matching. DEFAULT: character level only (adNormal + Jaro-Winkler / token set) — embeddings are NOT used.
  //   Measured (real e5-small): on names, embeddings never beat character similarity on any metric (pair AUC 89–96 vs 99.3),
  //   and blending them in gives no gain; it also means running the model for every name. Added on request with {gomme:true} (ag=0.15, scaled).
  // secenek: {k=1, esik=0, gomme=false, agirlik=0.15 (embedding share; only with gomme:true), onAday=20, ilerleme, sinyal}
  // → [[{i, skor, karakter, karar, gomme?}]]   karar: 'kesin' | 'güçlü' | 'olası' | 'zayıf'  (b.adEsikleri)
  var AD_ESIK = { olasi: 0.88, guclu: 0.93, kesin: 0.955, gommeTaban: 0.8 };
  b.adEsikleri = AD_ESIK;
  function adKarar(skor) { return skor >= AD_ESIK.kesin ? 'kesin' : skor >= AD_ESIK.guclu ? 'güçlü' : skor >= AD_ESIK.olasi ? 'olası' : 'zayıf'; }
  b.adKarar = adKarar;
  b.adEsle = function (sorgular, adaylar, secenek) {
    secenek = secenek || {};
    var tek = metinMi(sorgular); if (tek) sorgular = [sorgular];
    if (!diziMi(sorgular) || !diziMi(adaylar) || (sorgular.length && !metinMi(sorgular[0])) || (adaylar.length && !metinMi(adaylar[0])))
      return Promise.reject(YZHata('girdi', 'Ad eşleme için metin listeleri gerekir.'));
    var k = secenek.k || 1, esik = secenek.esik == null ? 0 : secenek.esik, onAday = Math.max(secenek.onAday || 20, k * 3);
    var ag = secenek.agirlik == null ? 0.15 : secenek.agirlik, il = secenek.ilerleme;
    var gomVar = secenek.gomme === true && typeof motor().gom === 'function';
    if (secenek.gomme === true && !gomVar) return Promise.reject(YZHata('motorYok', 'Metin gömme motoru yok. Yalnız karakter benzerliği için {gomme:false} kullanın.'));
    if (!gomVar) ag = 0;
    var haz = adHazir.get(adaylar);
    if (!haz || haz.n !== adaylar.length) {
      haz = { n: adaylar.length, nA: adaylar.map(function (x) { return adNormal(x); }), tam: new Map() };
      haz.bul = adDizini(haz.nA);
      for (var i = 0; i < haz.nA.length; i++) if (!haz.tam.has(haz.nA[i])) haz.tam.set(haz.nA[i], i);
      adHazir.set(adaylar, haz);
    }
    var nA = haz.nA, bul = haz.bul, tam = haz.tam, nS = sorgular.map(function (x) { return adNormal(x); });
    var p = Promise.resolve(null);
    if (gomVar && adaylar.length) {
      var kucult = function (x) { return trKucuk(x).replace(/\s+/g, ' ').trim(); };
      p = gomMatris(adaylar.map(kucult), { tur: 'sorgu', sinyal: secenek.sinyal, ilerleme: il ? function (o) { il(0.4 * o); } : null }).then(function (A) {
        return gomMatris(sorgular.map(kucult), { tur: 'sorgu', sinyal: secenek.sinyal, ilerleme: il ? function (o) { il(0.4 + 0.4 * o); } : null }).then(function (S) {
          return enIyiK(S, A, { k: onAday, sinyal: secenek.sinyal }).then(function (ham) { return { A: A, S: S, ham: ham }; });
        });
      });
    }
    return p.then(function (g) {
      var sonuc = new Array(sorgular.length), bekle = nefesci(40), q = 0;
      function biri(qi) {
        var s = nS[qi], aday = new Map(), j;
        if (g) for (j = 0; j < g.ham.k; j++) { var ci = g.ham.idx[qi * g.ham.k + j]; if (ci >= 0) aday.set(ci, g.ham.skor[qi * g.ham.k + j]); }
        var kl = s ? bul(s, onAday) : [];
        for (j = 0; j < kl.length; j++) if (!aday.has(kl[j])) aday.set(kl[j], g ? nokta(satir(g.S, qi), satir(g.A, kl[j])) : 0);
        if (tam.has(s) && !aday.has(tam.get(s))) aday.set(tam.get(s), 1);
        var l = [];
        aday.forEach(function (cos, ci2) {
          var kar = adBenzerligiNorm(s, nA[ci2]);
          if (s && s === nA[ci2]) kar = 1;
          var gs = Math.max(0, Math.min(1, (cos - AD_ESIK.gommeTaban) / (1 - AD_ESIK.gommeTaban)));      // e5: unrelated name pairs ≈ 0.83 → rescale to 0..1
          var skor = kar === 1 ? 1 : ag * gs + (1 - ag) * kar;
          if (skor >= esik) l.push(g ? { i: ci2, skor: skor, karakter: kar, karar: adKarar(skor), gomme: gs } : { i: ci2, skor: skor, karakter: kar, karar: adKarar(skor) });
        });
        l.sort(function (x, y) { return y.skor - x.skor || x.i - y.i; });
        if (l.length > k) l.length = k;
        sonuc[qi] = l;
      }
      function dongu() {
        while (q < sorgular.length) {
          if (iptalMi(secenek.sinyal)) throw iptalHatasi();
          biri(q++);
          if ((q & 63) === 0) {
            if (il) il((g ? 0.8 : 0) + (g ? 0.2 : 1) * q / sorgular.length);
            var w = bekle(); if (w) return w.then(dongu);
          }
        }
        if (il) il(1);
        return sonuc;
      }
      return dongu();
    });
  };

  // ---- zero-shot classification ----
  // Defaults tuned by measurement (real multilingual-e5-small q8):
  //   * document and label texts go through gommeNormal before embedding (lower case, reference/number noise, abbreviations)        → onIsle
  //   * a label's name, description and examples are embedded as SEPARATE texts; label score = the highest similarity              → aciklamalar / ornekler
  //   * both sides are embedded with the 'sorgu' (query) prefix (short text ↔ short text; symmetric)                               → etiketTur
  //   * the common direction is removed (mean of the label texts; {merkezle:'belge'} → mean of the documents for batches of ≥ 32)   → merkezle
  //   * character n-gram (lexical) similarity is added to the score; with no embedding model ONLY that is used                     → sozcuksel
  //   * skor = softmax(score / sicaklik); marj = 1st − 2nd skor; when marj is small the result is flagged 'eminDegil'              → sicaklik / marj / esik
  var SIFIR = { sicaklik: { karma: 0.09, gomme: 0.05, ngram: 0.06 }, marj: 0.15, sozcuksel: 1, topluMerkez: 32 };
  b.sifirVarsayilan = SIFIR;
  function normalci(secenek) {
    var o = secenek.onIsle;
    if (o === false) return function (t) { return String(t); };
    if (typeof o === 'function') return function (t) { var r = o(String(t)); return metinMi(r) && r ? r : String(t); };
    var ns = nesneMi(o) ? o : null;
    return function (t) { return gommeNormal(t, ns); };
  }
  b.normalci = normalci;
  function merkezCikar(M, ort) {
    var C2 = { veri: new Float32Array(M.veri.length), n: M.n, d: M.d }, d = M.d;
    for (var i = 0; i < M.n; i++) {
      var o = i * d, t = 0, j;
      for (j = 0; j < d; j++) { var x = M.veri[o + j] - ort[j]; C2.veri[o + j] = x; t += x * x; }
      t = t > 1e-12 ? 1 / Math.sqrt(t) : 0;
      for (j = 0; j < d; j++) C2.veri[o + j] *= t;
    }
    return C2;
  }
  function ortVektor(M) {
    var ort = new Float32Array(M.d);
    for (var i = 0; i < M.n; i++) for (var j = 0; j < M.d; j++) ort[j] += M.veri[i * M.d + j];
    for (j = 0; j < M.d; j++) ort[j] /= Math.max(1, M.n);
    return ort;
  }
  function etiketSkorlari(X, E, nEtiket) {
    // highest cosine per label, for every text
    var ham = new Float32Array(X.n * nEtiket).fill(-Infinity), tampon = new Float32Array(QB * E.M.n);
    for (var q0 = 0; q0 < X.n; q0 += QB) {
      var q1 = Math.min(X.n, q0 + QB);
      blokCarp(X, q0, q1, E.M, 0, E.M.n, tampon);
      for (var q = q0; q < q1; q++) for (var j = 0; j < E.M.n; j++) {
        var s = tampon[(q - q0) * E.M.n + j], o = q * nEtiket + E.sahip[j];
        if (s > ham[o]) ham[o] = s;
      }
    }
    return ham;
  }
  // Shared scorer (siniflandir + yonlendir). girdi: text[] or {veri,n,d}; gruplar: list of texts per label (may be empty → −∞)
  // → {ham: Float32Array(n×L), n, L, kaynak: 'karma'|'gomme'|'ngram'}
  function sifirPuanla(girdi, gruplar, secenek) {
    var L = gruplar.length, norm = normalci(secenek), em = [], sahip = [];
    gruplar.forEach(function (g, i) { g.forEach(function (t) { var z = norm(t); if (z) { em.push(z); sahip.push(i); } }); });
    var metinli = diziMi(girdi), n = metinli ? girdi.length : girdi.n;
    var w = secenek.sozcuksel == null ? SIFIR.sozcuksel : +secenek.sozcuksel;
    var gomKullan = (gomVarMi() && secenek.gomme !== false) || !metinli;
    if (!gomKullan && ayar.yedekGomme === false) return Promise.reject(YZHata('motorYok', 'Metin gömme motoru yok. Bu işlem için gömme (embed) modeli gerekir.'));
    if (!metinli || !(w > 0)) w = 0;
    if (!gomKullan && !(w > 0)) w = 1;
    var kaynak = !gomKullan ? 'ngram' : (w > 0 ? 'karma' : 'gomme');
    var ham = new Float32Array(n * L).fill(-Infinity);
    if (!em.length || !n) return Promise.resolve({ ham: ham, n: n, L: L, kaynak: kaynak });
    var dm = metinli ? girdi.map(norm) : null;
    var p = Promise.resolve();
    if (gomKullan) {
      p = gomMatris(em, { tur: secenek.etiketTur || 'sorgu', sinyal: secenek.sinyal }).then(function (E) {
        return (metinli ? gomMatris(dm, { tur: 'sorgu', sinyal: secenek.sinyal, ilerleme: secenek.ilerleme }) : Promise.resolve(girdi)).then(function (X) {
          if (X.d !== E.d) throw YZHata('boyut', 'Girdi vektörlerinin boyutu (' + X.d + ') gömme modelinin boyutuyla (' + E.d + ') uyuşmuyor.');
          var m = secenek.merkezle == null ? 'oto' : secenek.merkezle;
          if (m !== false && L >= 3 && em.length >= 3) {
            // Default: mean of the label texts (the result must not depend on which chunk a row was processed in → pipeline resume / one-by-one calls give the same result).
            // {merkezle:'belge'}: mean of the documents in a batch job (measured: +1–2 points, but the result then depends on chunk composition).
            var ort = (m === 'belge' && X.n >= SIFIR.topluMerkez) ? ortVektor(X) : ortVektor(E);
            X = merkezCikar(X, ort); E = merkezCikar(E, ort);
          }
          ham = etiketSkorlari(X, { M: E, sahip: sahip }, L);
        });
      });
    }
    return p.then(function () {
      if (!(w > 0)) return;
      var EL = paketle(ngramGom(em, { normal: false })), B = 1024;
      for (var q0 = 0; q0 < n; q0 += B) {                 // document n-gram vectors chunk by chunk (so memory does not balloon at 100 000 rows)
        var XL = paketle(ngramGom(dm.slice(q0, q0 + B), { normal: false })), hl = etiketSkorlari(XL, { M: EL, sahip: sahip }, L);
        for (var i = 0; i < hl.length; i++) { var o = q0 * L + i; ham[o] = gomKullan ? ham[o] + w * hl[i] : hl[i]; }
      }
    }).then(function () { return { ham: ham, n: n, L: L, kaynak: kaynak }; });
  }
  b.sifirPuanla = sifirPuanla;
  b.merkez = { ort: ortVektor, cikar: merkezCikar };
  function etiketGruplari(etiketler, secenek) {
    var ac = secenek.aciklamalar, orn = secenek.ornekler;
    var al = function (k, e, i) { return k ? (diziMi(k) ? k[i] : (Object.prototype.hasOwnProperty.call(k, e) ? k[e] : null)) : null; };
    return etiketler.map(function (e, i) {
      var l = [], a = al(ac, e, i), o = al(orn, e, i);
      if (secenek.etiketDahil !== false || (a == null && o == null)) l.push(secenek.sablon ? String(secenek.sablon).replace(/\{etiket\}/g, e) : String(e));
      if (a != null) (diziMi(a) ? a : [a]).forEach(function (t) { if (t != null && String(t).trim()) l.push(String(t)); });
      if (o != null) (diziMi(o) ? o : [o]).forEach(function (t) { if (t != null && String(t).trim()) l.push(String(t)); });
      return l;
    });
  }
  // etiketler: ['a','b'] ; secenek: {aciklamalar:{a:'…'|['…']}|['…'], ornekler:{a:['…']}, sablon:'… {etiket} …', cokEtiket, sicaklik, esik, marj, eminDegil,
  //                                   onIsle, merkezle, sozcuksel, gomme, etiketDahil}
  b.sifirAtis = function (metinler, etiketler, secenek) {
    secenek = secenek || {};
    if (!diziMi(etiketler) || etiketler.length < 1) return Promise.reject(YZHata('girdi', 'En az bir etiket verilmelidir.'));
    var L = etiketler.length, girdi;
    if (metinler && metinler.veri instanceof Float32Array) girdi = Promise.resolve(metinler);
    else if (diziMi(metinler) && metinler.length && vektorMu(metinler[0])) girdi = Promise.resolve(paketle(metinler.map(f32)));
    else if (vektorMu(metinler)) girdi = Promise.resolve(paketle([f32(metinler)]));
    else {
      var l = metinMi(metinler) ? [metinler] : metinler;
      if (!diziMi(l)) return Promise.reject(YZHata('girdi', 'Metin, metin listesi ya da vektör listesi bekleniyordu.'));
      for (var i0 = 0; i0 < l.length; i0++) if (!metinMi(l[i0])) return Promise.reject(YZHata('girdi', 'Sınıflandırma için metin bekleniyordu (sıra ' + i0 + ').'));
      girdi = Promise.resolve(l);
    }
    return girdi.then(function (g) { return sifirPuanla(g, etiketGruplari(etiketler, secenek), secenek); }).then(function (pu) {
      var T = secenek.sicaklik || SIFIR.sicaklik[pu.kaynak], ham = pu.ham, sonuc = new Array(pu.n);
      var marjEsik = secenek.marj == null ? SIFIR.marj : secenek.marj, zorla = secenek.esik != null || secenek.marj != null || secenek.eminDegil === true;
      for (var q = 0; q < pu.n; q++) {
        var s = Array.prototype.slice.call(ham.subarray(q * L, (q + 1) * L)), p;
        if (secenek.cokEtiket) {
          var o = 0; s.forEach(function (v) { o += v / L; });
          p = s.map(function (v) { return 1 / (1 + Math.exp(-(v - o) / T)); });
        } else p = softmax(s, T);
        var hepsi = etiketler.map(function (e, ei) { return { etiket: e, skor: p[ei], ham: s[ei] }; });
        hepsi.sort(function (x, y) { return y.skor - x.skor; });
        var r = { etiket: hepsi[0].etiket, skor: hepsi[0].skor, hepsi: hepsi };
        if (pu.kaynak === 'ngram') r.yedek = true;                 // no embedding model: spelling (n-gram) similarity only
        if (secenek.cokEtiket) {
          var es = secenek.esik == null ? 0.75 : secenek.esik;
          r.etiketler = hepsi.filter(function (h) { return h.skor >= es; }).map(function (h) { return h.etiket; });
        } else {
          r.marj = hepsi.length > 1 ? hepsi[0].skor - hepsi[1].skor : hepsi[0].skor;
          var emin = !(L > 1 && r.marj < marjEsik) && !(secenek.esik != null && r.skor < secenek.esik);
          if (!emin) {
            r.eminDegil = true;
            if (zorla) { r.tahmin = r.etiket; r.etiket = secenek.eminDegilEtiketi || EMIN_DEGIL; }
          }
        }
        sonuc[q] = r;
      }
      return sonuc;
    });
  };

  // YZ.yonlendir(metin, rotalar:[{ad, ornekler|aciklama, kosul?}], {esik, marj, hamEsik, varsayilan, sicaklik, onIsle, merkezle, sozcuksel}) → {ad, skor, marj, hepsi}
  b.yonlendir = function (metin, rotalar, secenek) {
    secenek = secenek || {};
    var tek = !diziMi(metin), girdiler = tek ? [metin] : metin;
    if (!diziMi(rotalar) || !rotalar.length) return Promise.reject(YZHata('girdi', 'En az bir rota verilmelidir.'));
    for (var r0 = 0; r0 < rotalar.length; r0++) {
      var ro = rotalar[r0];
      if (!ro || !metinMi(ro.ad)) return Promise.reject(YZHata('girdi', 'Rota ' + (r0 + 1) + ': "ad" zorunludur.'));
      if (!(diziMi(ro.ornekler) && ro.ornekler.length) && !ro.aciklama && ro.kosul === undefined) return Promise.reject(YZHata('girdi', 'Rota "' + ro.ad + '": "ornekler", "aciklama" ya da "kosul" verilmelidir.'));
    }
    var R = rotalar.length;
    var gruplar = rotalar.map(function (r) {
      var l = [];
      if (r.aciklama) l.push(String(r.aciklama));
      (r.ornekler || []).forEach(function (t) { if (t != null && String(t).trim()) l.push(String(t)); });
      return l;
    });
    var metinler = girdiler.map(function (g) { return metinMi(g) ? g : (g && metinMi(g.metin) ? g.metin : String(g == null ? '' : g)); });
    var varMi = gruplar.some(function (g) { return g.length; });
    return (varMi ? sifirPuanla(metinler, gruplar, secenek) : Promise.resolve(null)).then(function (pu) {
      var T = secenek.sicaklik || (pu ? SIFIR.sicaklik[pu.kaynak] : 1);
      var sonuc = girdiler.map(function (g, q) {
        // 1) the first route whose declarative condition holds wins
        for (var i = 0; i < R; i++) {
          var ks = secenek._satirlar ? secenek._satirlar[q] : (nesneMi(g) ? g : null);
          if (rotalar[i].kosul !== undefined && ks && kosulDegerlendir(rotalar[i].kosul, ks)) return { ad: rotalar[i].ad, skor: 1, neden: 'kosul', hepsi: [{ ad: rotalar[i].ad, skor: 1 }] };
        }
        var s = [], gecerli = [];
        for (i = 0; pu && i < R; i++) { var v = pu.ham[q * R + i]; if (v > -Infinity) { s.push(v); gecerli.push(i); } }
        if (!s.length) return { ad: secenek.varsayilan == null ? null : secenek.varsayilan, skor: 0, neden: 'varsayilan', hepsi: [] };
        var p = softmax(s, T);
        var hepsi = gecerli.map(function (ri, j) { return { ad: rotalar[ri].ad, skor: p[j], ham: s[j] }; });
        hepsi.sort(function (x, y) { return y.skor - x.skor; });
        var c = { ad: hepsi[0].ad, skor: hepsi[0].skor, marj: hepsi.length > 1 ? hepsi[0].skor - hepsi[1].skor : hepsi[0].skor, hepsi: hepsi };
        if (pu.kaynak === 'ngram') c.yedek = true;
        var hamEsik = secenek.hamEsik == null ? -Infinity : secenek.hamEsik;
        if (hepsi.length > 1 && c.marj < (secenek.marj == null ? SIFIR.marj : secenek.marj)) c.eminDegil = true;
        if ((secenek.esik != null && c.skor < secenek.esik) || (secenek.marj != null && c.marj < secenek.marj) || hepsi[0].ham < hamEsik) {
          c.tahmin = c.ad; c.ad = secenek.varsayilan == null ? null : secenek.varsayilan; c.neden = 'varsayilan';
        }
        return c;
      });
      return tek ? sonuc[0] : sonuc;
    });
  };
}

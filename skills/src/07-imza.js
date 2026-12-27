// ---------------------------------------------------------------------------
// 07-imza: "signature recognition" helper — YZ.imza.kaydet(kisi, gorsel) / YZ.imza.tani(gorsel) / karsilastir / ogren / kisiler / sil / disaAktar / iceAktar
//   cropped signature image → imzaOnIsle (07-imza-on) → image embedding (imgEmbed, DINOv2-small class) → cosine similarity to the people in the gallery
//   → ranked candidates + an 'emin değil' (not sure) zone. The gallery lives in IndexedDB (yz_ogrenme / kosular; key "imza/<galeri>/…").
//
// HONESTY NOTE: this is a SIMILARITY RANKING, NOT forgery (imitated signature) detection. Thresholds were tuned only on SYNTHETIC signatures (drawn by a
// stroke generator); they were not validated on real signatures. The result must always be confirmed by a human eye.
// Privacy: the gallery lives only in this browser's IndexedDB; exports contain only vectors by default (thumbnails on request).
// ---------------------------------------------------------------------------
// Feature: image embedding (if available) ⊕ alpha · shape feature (imzaOzellik: HOG-like, model-free). With no image embedding model only the shape feature is used.
// When the gallery is large enough (≥ merkezEnAz examples, ≥ 5 people) the gallery mean is removed from the features (centring) — thresholds differ for the two cases.
// esik / alt: similarity thresholds ("eşleşti" (matched) ≥ esik; alt ≤ … < esik → 'emin değil'; < alt → 'tanınmadı' (not recognised)).  fark: minimum gap between the 1st and 2nd person.
// Thresholds were chosen on SYNTHETIC signatures: the target is a ≈ 5% rate of a signature from someone NOT in the gallery wrongly coming out as "eşleşti".
var IMZA_AYAR = { alfa: 1, merkezEnAz: 10, fark: { merkezli: 0.04, ham: 0.008 }, kucukResim: true, kucukBoyut: 64, azamiOrnek: 40, kafaAzamiKisi: 200,
  esikler: {
    karma: { merkezli: { esik: 0.62, alt: 0.38, tutarsiz: 0.20, olcek: 0.06 }, ham: { esik: 0.950, alt: 0.905, tutarsiz: 0.86, olcek: 0.012 } },
    bicim: { merkezli: { esik: 0.72, alt: 0.45, tutarsiz: 0.25, olcek: 0.06 }, ham: { esik: 0.958, alt: 0.915, tutarsiz: 0.88, olcek: 0.012 } } },
  cift: { esik: 0.92, alt: 0.86, olcek: 0.02 } };                 // karsilastir(): one signature ↔ one signature (no prototype, no centring)

function kurImza(b) {
  var bellek = {};                       // gallery name → {dizin:[person], kisiler: Map(person → record), cozuk: Map(person → Float32Array[])}
  function depo() { return b.depo(); }
  function anahtar(galeri, ek) { return 'imza/' + galeri + '/' + ek; }
  function galeriAdi(s) { var g = s && s.galeri != null ? String(s.galeri) : 'varsayilan'; if (!g || /[\/]/.test(g)) throw YZHata('girdi', 'Geçersiz galeri adı.'); return g; }
  function kimlik() { try { return b.ayar.gommeKimligi ? (b.ayar.gommeKimligi('gorsel') || null) : null; } catch (e) { return null; } }
  function galeriAl(ad) {
    if (bellek[ad]) return Promise.resolve(bellek[ad]);
    return depo().kosuAl(anahtar(ad, 'dizin')).then(function (dz) {
      var G = { ad: ad, dizin: dz && diziMi(dz.kisiler) ? dz.kisiler.slice() : [], kisiler: new Map(), cozuk: new Map(), gommeKimligi: dz ? dz.gommeKimligi || null : null, kafa: dz ? dz.kafa || null : null, uzay: null };
      return Promise.all(G.dizin.map(function (k) { return depo().kosuAl(anahtar(ad, 'k/' + k)).then(function (r) { if (r && diziMi(r.ornekler)) G.kisiler.set(k, r); }); })).then(function () {
        G.dizin = G.dizin.filter(function (k) { return G.kisiler.has(k); });
        bellek[ad] = G; return G;
      });
    });
  }
  function dizinYaz(G) { return depo().kosuKoy(anahtar(G.ad, 'dizin'), { surum: 1, kisiler: G.dizin.slice(), gommeKimligi: G.gommeKimligi || null, kafa: G.kafa || null }); }
  // person → {v: Float32Array[] | null (image embedding), h: Float32Array[] (shape)}
  function vektorler(G, kisi) {
    var c = G.cozuk.get(kisi);
    if (!c) { var os = G.kisiler.get(kisi).ornekler; c = { v: os.every(function (o) { return metinMi(o.v); }) ? os.map(function (o) { return b64F32(o.v); }) : null, h: os.map(function (o) { return b64F32(o.h); }) }; G.cozuk.set(kisi, c); G.uzay = null; }
    return c;
  }
  // The gallery's comparison space: {karma, merkezli, mg, mh, proto: Map(person → unit vector), n, ozellik(v, h) → unit vector}
  function uzay(G) {
    if (G.uzay) return G.uzay;
    var hepsi = G.dizin.map(function (k) { return vektorler(G, k); }), n = 0, d = 0, karma = b.gorselVarMi() && hepsi.length > 0;
    hepsi.forEach(function (c) { n += c.h.length; if (!c.v) karma = false; else d = c.v[0].length; });
    var merkezli = n >= IMZA_AYAR.merkezEnAz && G.dizin.length >= 5, mg = null, mh = null, i;
    if (merkezli) {
      mh = new Float32Array(IMZA_OZL.boyut); if (karma) mg = new Float32Array(d);
      hepsi.forEach(function (c) { c.h.forEach(function (x) { for (i = 0; i < mh.length; i++) mh[i] += x[i] / n; }); if (karma) c.v.forEach(function (x) { for (i = 0; i < d; i++) mg[i] += x[i] / n; }); });
    }
    function cik(x, m) { if (!m) return x; var c = new Float32Array(x.length); for (var j = 0; j < x.length; j++) c[j] = x[j] - m[j]; return birimYap(c); }
    function ozellik(v, h) {
      var hh = cik(h, mh); if (!karma) return hh;
      var vv = cik(v, mg), c = new Float32Array(vv.length + hh.length); c.set(vv); for (var j = 0; j < hh.length; j++) c[vv.length + j] = IMZA_AYAR.alfa * hh[j];
      return birimYap(c);
    }
    var U = { karma: karma, merkezli: merkezli, n: n, ozellik: ozellik, proto: new Map(), ornek: new Map() };
    G.dizin.forEach(function (k, ki) {
      var c = hepsi[ki], fs = c.h.map(function (h, j) { return ozellik(karma ? c.v[j] : null, h); }), m = new Float32Array(fs[0].length);
      fs.forEach(function (f) { for (var j = 0; j < m.length; j++) m[j] += f[j]; });
      U.proto.set(k, birimYap(m)); U.ornek.set(k, fs);
    });
    G.uzay = U; return U;
  }
  function kimlikDenetle(G) {
    var k = kimlik();
    if (G.gommeKimligi && k && G.gommeKimligi !== k && G.dizin.length) throw YZHata('modelUyumsuz', 'İmza galerisi başka bir görsel gömme modeliyle ("' + G.gommeKimligi + '") oluşturulmuş; bu dosyadaki model "' + k + '". Galeriyi bu modelle yeniden oluşturun (YZ.imza.temizle, ardından kaydet).');
  }
  b.gorselVarMi = function () { try { var m = typeof b._motor === 'function' ? b._motor() : b._motor; return !!(m && typeof m.gorselGom === 'function') && b.ayar.gorselGomme !== false; } catch (e) { return false; } };

  // ---- image → pixels ----
  function kirp(p, kutu) {
    if (!kutu) return p;
    var x = Math.max(0, Math.round(kutu[0])), y = Math.max(0, Math.round(kutu[1])), w = Math.min(p.en - x, Math.round(kutu[2])), h = Math.min(p.boy - y, Math.round(kutu[3]));
    if (!(w > 1 && h > 1)) throw YZHata('girdi', 'Kırpma kutusu görselin dışında: [' + kutu.join(', ') + ']');
    var K = p.kanal || Math.round(p.veri.length / (p.en * p.boy)), c = new Uint8ClampedArray(w * h * K);
    for (var r = 0; r < h; r++) c.set(p.veri.subarray(((y + r) * p.en + x) * K, ((y + r) * p.en + x + w) * K), r * w * K);
    return { veri: c, en: w, boy: h, kanal: K };
  }
  /** Blob | Canvas | ImageBitmap | <img> | ImageData | {veri,en,boy[,kanal]} → Promise<{veri,en,boy,kanal}>;  kutu: if [x,y,w,h] is given, that region */
  function piksel(g, kutu) {
    try {
      if (!g) throw YZHata('girdi', 'İmza görseli verilmedi.');
      if (g.gorsel && !g.veri && !g.data) return piksel(g.gorsel, kutu || g.kutu);
      if (g.veri && g.en && g.boy) return Promise.resolve(kirp({ veri: g.veri, en: g.en, boy: g.boy, kanal: g.kanal || Math.round(g.veri.length / (g.en * g.boy)) }, kutu));
      if (g.data && g.width && g.height && typeof g.getContext !== 'function') return Promise.resolve(kirp({ veri: g.data, en: g.width, boy: g.height, kanal: 4 }, kutu));
      var tuvalYap = function (w, h) { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); if (typeof document !== 'undefined') { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; } return null; };
      var ciz = function (kaynak, w, h) {
        var t = tuvalYap(w, h); if (!t) throw YZHata('gorsel', 'Bu ortamda görsel çözülemiyor (canvas yok). Piksel verisi {veri, en, boy} verin.');
        var x = t.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(kaynak, 0, 0);
        var d = x.getImageData(0, 0, w, h); return kirp({ veri: d.data, en: w, boy: h, kanal: 4 }, kutu);
      };
      if (typeof g.getContext === 'function' || (typeof ImageBitmap !== 'undefined' && g instanceof ImageBitmap)) return Promise.resolve(ciz(g, g.width, g.height));
      if (typeof HTMLImageElement !== 'undefined' && g instanceof HTMLImageElement) return Promise.resolve(g.decode ? g.decode().catch(function () { }) : null).then(function () { return ciz(g, g.naturalWidth, g.naturalHeight); });
      if (typeof Blob !== 'undefined' && g instanceof Blob && typeof createImageBitmap === 'function') {
        return createImageBitmap(g).then(function (bm) { try { return ciz(bm, bm.width, bm.height); } finally { if (bm.close) bm.close(); } }, function () { throw YZHata('gorsel', 'Görsel okunamadı (boş, bozuk ya da desteklenmeyen biçim).'); });
      }
      throw YZHata('gorsel', 'Desteklenmeyen görsel türü. Blob, Canvas, ImageBitmap, ImageData ya da {veri, en, boy} verin.');
    } catch (e) { return Promise.reject(e); }
  }
  function kucukResim(on, boyut) {       // preprocessed square → boyut×boyut grey (base64)
    var N = on.en, f = Math.max(1, Math.floor(N / boyut)), n = Math.floor(N / f), c = new Uint8Array(n * n);
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) { var t = 0; for (var dy = 0; dy < f; dy++) for (var dx = 0; dx < f; dx++) t += on.veri[((y * f + dy) * N + x * f + dx) * 4]; c[y * n + x] = t / (f * f); }
    return { en: n, boy: n, b64: b64Yaz(c) };
  }
  /** Image(s) → preprocessed square + shape feature (h) + image embedding if available (v).  → Promise<[{v, h, on, bos}]>
   *  A ready-made feature can be given too (testing / bulk import): {bicim: Float32Array[, vektor: Float32Array]} */
  function hazirla(gorseller, s) {
    return Promise.all(gorseller.map(function (g) { return g && g.bicim ? Promise.resolve(null) : piksel(g, s.kutu); })).then(function (ps) {
      var c = ps.map(function (p, i) {
        if (!p) { var g = gorseller[i]; return { v: g.vektor ? birimYap(f32(g.vektor)) : null, h: birimYap(f32(g.bicim)), on: { kutu: null, hazir: true }, bos: false, hazir: true }; }
        var on = imzaOnIsle(p, nesneMi(s.onIsle) ? s.onIsle : null);
        return { v: null, h: on.bos ? null : imzaOzellik(on), on: on, bos: on.bos };
      });
      var gom = b.gorselVarMi() ? c.filter(function (o) { return !o.bos && !o.hazir; }) : [];
      if (!gom.length) return c;
      return b.gorselGom(gom.map(function (o) { return { veri: o.on.veri, en: o.on.en, boy: o.on.boy, kanal: 4 }; }), { sinyal: s.sinyal }).then(function (vs) {
        gom.forEach(function (o, j) { o.v = birimYap(f32(vs[j])); });
        return c;
      });
    });
  }
  function birimYap(v) { var t = 0, i; for (i = 0; i < v.length; i++) t += v[i] * v[i]; t = t > 0 ? 1 / Math.sqrt(t) : 0; var c = new Float32Array(v.length); for (i = 0; i < v.length; i++) c[i] = v[i] * t; return c; }
  function nok(a, c) { var t = 0; for (var i = 0; i < a.length; i++) t += a[i] * c[i]; return t; }
  var BOS_UYARI = 'Görselde imza (mürekkep) bulunamadı.';
  var NOT = 'Benzerlik sıralamasıdır; sahtecilik tespiti değildir. Sonucu gözle doğrulayın.';

  var imza = {};
  imza.ayar = IMZA_AYAR;
  /** Preprocessed square image (for inspection / thumbnails): → Promise<{veri, en, boy, kanal:4, kutu, bos, murekkep}> */
  imza.onIsle = function (gorsel, secenek) { secenek = secenek || {}; return piksel(gorsel, secenek.kutu).then(function (p) { return imzaOnIsle(p, secenek); }); };
  function esikAl(U, s) {
    var m = U.merkezli ? 'merkezli' : 'ham', e = U.cift ? IMZA_AYAR.cift : IMZA_AYAR.esikler[U.karma ? 'karma' : 'bicim'][m], esik = s.esik == null ? e.esik : s.esik;
    return { esik: esik, alt: s.alt == null ? Math.min(e.alt, esik) : s.alt, fark: s.fark == null ? IMZA_AYAR.fark[m] : s.fark, tutarsiz: e.tutarsiz, olcek: e.olcek };
  }
  function skorla(benzerlik, e) { return 1 / (1 + Math.exp(-(benzerlik - e.esik) / e.olcek)); }

  /** YZ.imza.kaydet(kisi, gorsel | gorseller, {galeri, not, kutu, kucukResim, onIsle}) → {kisi, eklenen, n, kisiSayisi, tutarlilik, ozellik, uyarilar} */
  imza.kaydet = function (kisi, gorseller, secenek) {
    var s = secenek || {}, ad;
    try {
      if (!metinMi(kisi) || !kisi.trim()) throw YZHata('girdi', 'Kişi adı (ya da müşteri no) boş olamaz.');
      kisi = kisi.trim();
      if (kisi === EMIN_DEGIL) throw YZHata('girdi', '"' + EMIN_DEGIL + '" ayrılmış bir addır.');
      ad = galeriAdi(s);
    } catch (e) { return Promise.reject(e); }
    var liste = diziMi(gorseller) ? gorseller : [gorseller], uyarilar = [];
    return galeriAl(ad).then(function (G) {
      kimlikDenetle(G);
      return hazirla(liste, s).then(function (hz) {
        var kayit = G.kisiler.get(kisi) || { kisi: kisi, ornekler: [], olusturma: new Date().toISOString() };
        var eklenen = 0, benz = [], kr = s.kucukResim == null ? IMZA_AYAR.kucukResim : s.kucukResim, U = G.dizin.length ? uzay(G) : null, pr = U && U.proto.get(kisi), e0 = U ? esikAl(U, {}) : null;
        hz.forEach(function (h, i) {
          if (h.bos) { uyarilar.push((liste.length > 1 ? (i + 1) + '. görsel: ' : '') + BOS_UYARI + ' Kaydedilmedi.'); return; }
          if (pr && (!U.karma || h.v)) benz.push(nok(U.ozellik(h.v, h.h), pr));
          var o = { id: Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36), h: f32B64(h.h), t: new Date().toISOString() };
          if (h.v) o.v = f32B64(h.v);
          if (s.not != null) o.not = String(s.not);
          if (kr && h.on && h.on.veri) o.k = kucukResim(h.on, IMZA_AYAR.kucukBoyut);
          kayit.ornekler.push(o); eklenen++;
        });
        if (!eklenen) return { kisi: kisi, eklenen: 0, n: kayit.ornekler.length, kisiSayisi: G.dizin.length, tutarlilik: null, uyarilar: uyarilar };
        if (kayit.ornekler.length > IMZA_AYAR.azamiOrnek) { kayit.ornekler = kayit.ornekler.slice(-IMZA_AYAR.azamiOrnek); uyarilar.push('Kişi başına en çok ' + IMZA_AYAR.azamiOrnek + ' örnek tutulur; en eskiler çıkarıldı.'); }
        kayit.guncelleme = new Date().toISOString();
        var tut = benz.length ? benz.reduce(function (a, c) { return a + c; }, 0) / benz.length : null;
        if (tut != null && tut < e0.tutarsiz) uyarilar.push('Yeni örnek bu kişinin önceki imzalarına pek benzemiyor (benzerlik ' + tut.toFixed(2) + '). Yanlış kişiye kaydedilmiş olabilir.');
        G.kisiler.set(kisi, kayit); G.cozuk.delete(kisi); G.uzay = null;
        if (G.dizin.indexOf(kisi) < 0) G.dizin.push(kisi);
        if (!G.gommeKimligi && hz.some(function (h) { return h.v; })) G.gommeKimligi = kimlik();
        return depo().kosuKoy(anahtar(ad, 'k/' + kisi), kayit).then(function () { return dizinYaz(G); }).then(function () {
          if (b.depoDurum().gecici && b.ayar.depo !== 'bellek') uyarilar.push('Tarayıcının kalıcı deposu kullanılamıyor; galeri yalnız bu oturumda saklanır. Kalıcı olması için YZ.imza.disaAktar() ile kaydedin.');
          return { kisi: kisi, eklenen: eklenen, n: kayit.ornekler.length, kisiSayisi: G.dizin.length, tutarlilik: tut, ozellik: hz.some(function (h) { return h.v; }) ? 'karma' : 'bicim', uyarilar: uyarilar };
        });
      });
    });
  };

  /**
   * YZ.imza.tani(gorsel, {k=5, esik, alt, fark, galeri, kutu, kafa}) →
   *   { kisi (the matched person or 'emin değil'), tahmin (the most similar person), karar: 'eşleşti' | 'emin değil' | 'tanınmadı', eminDegil,
   *     benzerlik (cosine), skor (0–1), fark (gap to the 2nd person), adaylar: [{kisi, benzerlik, skor, n[, olasilik]}], ozellik: 'karma' | 'bicim', merkezli, kafa, kutu, uyarilar, not }
   * Ranking: cosine similarity to the person prototype (mean of their examples); if a head learnt with YZ.imza.ogren() is up to date, it decides the ranking.
   */
  imza.tani = function (gorsel, secenek) {
    var s = secenek || {}, ad;
    try { ad = galeriAdi(s); } catch (e) { return Promise.reject(e); }
    return galeriAl(ad).then(function (G) {
      if (!G.dizin.length) throw YZHata('galeriBos', 'İmza galerisi boş. Önce YZ.imza.kaydet(kişi, görsel) ile örnek imzalar kaydedin.');
      kimlikDenetle(G);
      return hazirla([gorsel], s).then(function (hz) {
        var h = hz[0], uyarilar = [];
        if (h.bos) return { kisi: EMIN_DEGIL, tahmin: null, karar: 'tanınmadı', eminDegil: true, benzerlik: 0, skor: 0, fark: 0, adaylar: [], kutu: null, uyarilar: [BOS_UYARI], not: NOT };
        var U = uzay(G), e = esikAl(U, s);
        if (U.karma && !h.v) throw YZHata('motorYok', 'Galeri görsel gömme modeliyle oluşturulmuş; bu sorgu için görsel gömme vektörü üretilemedi.');
        var q = U.ozellik(h.v, h.h);
        var adaylar = G.dizin.map(function (k) { var bz = nok(q, U.proto.get(k)); return { kisi: k, benzerlik: bz, skor: skorla(bz, e), n: U.ornek.get(k).length }; });
        adaylar.sort(function (x, y) { return y.benzerlik - x.benzerlik; });
        var kafaGuncel = G.kafa && G.kafa.n === U.n && G.kafa.kisi === G.dizin.length && G.kafa.karma === U.karma && G.kafa.merkezli === U.merkezli;
        if (G.kafa && !kafaGuncel && s.kafa !== false) uyarilar.push('Öğrenilmiş kafa galeriyle güncel değil (örnek eklendi / silindi); sıralama benzerlikle yapıldı. Yenilemek için YZ.imza.ogren().');
        var kafaSoz = (kafaGuncel && s.kafa !== false) ? b.tahmin('imza:' + ad, { veri: q, n: 1, d: q.length }, { eminDegilEsik: 0 }).then(function (t) { return t[0]; }, function () { return null; }) : Promise.resolve(null);
        return kafaSoz.then(function (kf) {
          if (kf && diziMi(kf.hepsi)) {
            var ol = {}; kf.hepsi.forEach(function (x) { ol[x.etiket] = x.skor; });
            adaylar.forEach(function (a) { a.olasilik = ol[a.kisi] || 0; });
            adaylar.sort(function (x, y) { return (y.olasilik - x.olasilik) || (y.benzerlik - x.benzerlik); });
          }
          var en = adaylar[0], digerEn = -Infinity;
          for (var i = 1; i < adaylar.length; i++) if (adaylar[i].benzerlik > digerEn) digerEn = adaylar[i].benzerlik;
          var fark = adaylar.length > 1 ? en.benzerlik - digerEn : en.benzerlik;
          var karar = en.benzerlik < e.alt ? 'tanınmadı' : (en.benzerlik < e.esik || (adaylar.length > 1 && fark < e.fark)) ? 'emin değil' : 'eşleşti';
          if (karar === 'emin değil' && en.benzerlik >= e.esik) uyarilar.push('İlk iki aday birbirine çok yakın ("' + adaylar[0].kisi + '" ve "' + adaylar[1].kisi + '").');
          if (en.n < 3) uyarilar.push('"' + en.kisi + '" için yalnız ' + en.n + ' örnek imza var; en az 3 örnek önerilir.');
          if (!U.karma) uyarilar.push('Görsel gömme modeli yok ya da galeride vektörü olmayan örnek var: yalnız biçim özelliğiyle (modelsiz) karşılaştırıldı.');
          return { kisi: karar === 'eşleşti' ? en.kisi : EMIN_DEGIL, tahmin: en.kisi, karar: karar, eminDegil: karar !== 'eşleşti', benzerlik: en.benzerlik, skor: en.skor, fark: fark,
            adaylar: adaylar.slice(0, s.k || 5), ozellik: U.karma ? 'karma' : 'bicim', merkezli: U.merkezli, kafa: !!kf, kutu: h.on.kutu, uyarilar: uyarilar, not: NOT };
        });
      });
    });
  };

  /** Compare two signature images directly (no gallery): → {benzerlik, skor, karar: 'benzer' | 'emin değil' | 'farklı', ozellik, not} */
  imza.karsilastir = function (a, c, secenek) {
    var s = secenek || {};
    return hazirla([a, c], s).then(function (hz) {
      if (hz[0].bos || hz[1].bos) return { benzerlik: 0, skor: 0, karar: 'emin değil', uyarilar: [BOS_UYARI], not: NOT };
      var karma = !!(hz[0].v && hz[1].v), al = IMZA_AYAR.alfa * IMZA_AYAR.alfa, bh = nok(hz[0].h, hz[1].h), bz = karma ? (nok(hz[0].v, hz[1].v) + al * bh) / (1 + al) : bh;
      var e = esikAl({ cift: true, merkezli: false }, s);
      return { benzerlik: bz, skor: skorla(bz, e), karar: bz >= e.esik ? 'benzer' : bz < e.alt ? 'farklı' : 'emin değil', ozellik: karma ? 'karma' : 'bicim', uyarilar: [], not: NOT };
    });
  };

  /** Trains a YZ.ogret head (logistic) on the gallery features: ≥ 2 examples per person, ≥ 2 people. → ogret result ({dogruluk: cross-validation, …}).
   *  Later tani() calls use this head for RANKING as long as the gallery is unchanged; decision thresholds are still applied on similarity. Model name: "imza:<galeri>". */
  imza.ogren = function (secenek) {
    var s = secenek || {}, ad;
    try { ad = galeriAdi(s); } catch (e) { return Promise.reject(e); }
    return galeriAl(ad).then(function (G) {
      if (G.dizin.length > IMZA_AYAR.kafaAzamiKisi) throw YZHata('girdi', 'Öğrenilmiş kafa en çok ' + IMZA_AYAR.kafaAzamiKisi + ' kişilik galeride kullanılır (eğitim süresi); bu galeride ' + G.dizin.length + ' kişi var. Benzerlik sıralaması kafa olmadan da çalışır.');
      var U = G.dizin.length ? uzay(G) : null, ornekler = [], az = [];
      G.dizin.forEach(function (k) { var fs = U.ornek.get(k); if (fs.length < 2) az.push(k); fs.forEach(function (f) { ornekler.push({ vektor: f, etiket: k, tur: 'gorsel' }); }); });
      if (G.dizin.length < 2 || az.length) throw YZHata('girdi', 'Öğrenme için en az 2 kişi ve HER kişi için en az 2 örnek imza gerekir' + (az.length ? ' (tek örnekli: ' + az.slice(0, 5).join(', ') + (az.length > 5 ? '…' : '') + ').' : '.'));
      return b.ogret('imza:' + ad, ornekler, { yontem: s.yontem || 'lojistik', eminDegilEsik: 0, kimlikDenetimi: false }).then(function (r) {
        G.kafa = { n: U.n, kisi: G.dizin.length, karma: U.karma, merkezli: U.merkezli, dogruluk: r.dogruluk };
        return dizinYaz(G).then(function () { return r; });
      });
    });
  };

  /** → [{kisi, n, olusturma, guncelleme}] */
  imza.kisiler = function (secenek) {
    var ad; try { ad = galeriAdi(secenek); } catch (e) { return Promise.reject(e); }
    return galeriAl(ad).then(function (G) { return G.dizin.map(function (k) { var r = G.kisiler.get(k); return { kisi: k, n: r.ornekler.length, olusturma: r.olusturma || null, guncelleme: r.guncelleme || null }; }).sort(function (x, y) { return x.kisi.localeCompare(y.kisi, 'tr'); }); });
  };
  /** A person's stored examples: → [{id, t, not, kucuk: {en, boy, gri: Uint8Array} | null}]  (thumbnail 64×64 grey; never stored with kaydet({kucukResim:false})) */
  imza.ornekler = function (kisi, secenek) {
    var ad; try { ad = galeriAdi(secenek); } catch (e) { return Promise.reject(e); }
    return galeriAl(ad).then(function (G) { var r = G.kisiler.get(kisi); if (!r) return []; return r.ornekler.map(function (o) { return { id: o.id, t: o.t, not: o.not == null ? null : o.not, kucuk: o.k ? { en: o.k.en, boy: o.k.boy, gri: b64Oku(o.k.b64) } : null }; }); });
  };
  /** sil(kisi) → deletes the person; sil(kisi, ornekId) → deletes one example. → number of examples left */
  imza.sil = function (kisi, ornekId, secenek) {
    if (nesneMi(ornekId)) { secenek = ornekId; ornekId = null; }
    var ad; try { ad = galeriAdi(secenek); } catch (e) { return Promise.reject(e); }
    return galeriAl(ad).then(function (G) {
      var r = G.kisiler.get(kisi); if (!r) return 0;
      G.kafa = null;
      if (ornekId != null) r.ornekler = r.ornekler.filter(function (o) { return o.id !== ornekId; }); else r.ornekler = [];
      G.cozuk.delete(kisi); G.uzay = null;
      if (r.ornekler.length) return depo().kosuKoy(anahtar(ad, 'k/' + kisi), r).then(function () { return r.ornekler.length; });
      G.kisiler.delete(kisi); G.dizin = G.dizin.filter(function (k) { return k !== kisi; });
      return depo().kosuSil(anahtar(ad, 'k/' + kisi)).then(function () { return dizinYaz(G); }).then(function () { return 0; });
    });
  };
  imza.temizle = function (secenek) {
    var ad; try { ad = galeriAdi(secenek); } catch (e) { return Promise.reject(e); }
    return galeriAl(ad).then(function (G) {
      return Promise.all(G.dizin.map(function (k) { return depo().kosuSil(anahtar(ad, 'k/' + k)); })).then(function () { return depo().kosuSil(anahtar(ad, 'dizin')); }).then(function () { return G.kafa ? b.modelSil('imza:' + ad).catch(function () { }) : null; }).then(function () { delete bellek[ad]; return true; });
    });
  };
  /** disaAktar({galeri, kucukResim=false, nesne=false}) → JSON text. Thumbnails are included ONLY with {kucukResim:true}. */
  imza.disaAktar = function (secenek) {
    var s = secenek || {}, ad; try { ad = galeriAdi(s); } catch (e) { return Promise.reject(e); }
    return galeriAl(ad).then(function (G) {
      var o = { tur: 'yz-imza-galeri', surum: 1, galeri: ad, gommeKimligi: G.gommeKimligi || kimlik(), onIsle: { boyut: IMZA_ON.boyut, doluluk: IMZA_ON.doluluk }, bicim: IMZA_OZL.kimlik, tarih: new Date().toISOString(), kucukResim: !!s.kucukResim,
        kisiler: G.dizin.map(function (k) { var r = G.kisiler.get(k); return { kisi: k, olusturma: r.olusturma || null, guncelleme: r.guncelleme || null, ornekler: r.ornekler.map(function (x) { var y = { id: x.id, h: x.h, t: x.t }; if (x.v) y.v = x.v; if (x.not != null) y.not = x.not; if (s.kucukResim && x.k) y.k = x.k; return y; }) }; }) };
      return s.nesne ? o : JSON.stringify(o);
    });
  };
  /** iceAktar(json | object, {galeri, birlestir=true (false → the gallery is emptied first), zorla=false (import even if the model identity differs)}) → {kisi, ornek, atlanan} */
  imza.iceAktar = function (json, secenek) {
    var s = secenek || {}, ad, o = json;
    try {
      ad = galeriAdi(s);
      for (var i = 0; i < 2 && metinMi(o); i++) o = JSON.parse(o);
    } catch (e) { return Promise.reject(e instanceof SyntaxError ? YZHata('model', 'Galeri dosyası okunamadı: geçerli JSON değil.') : e); }
    if (!nesneMi(o) || o.tur !== 'yz-imza-galeri' || !diziMi(o.kisiler)) return Promise.reject(YZHata('model', 'Bu dosya bir imza galerisi değil.'));
    if (o.bicim && o.bicim !== IMZA_OZL.kimlik) return Promise.reject(YZHata('modelUyumsuz', 'Galeri dosyası başka bir biçim özelliği sürümüyle ("' + o.bicim + '") oluşturulmuş; bu sürüm "' + IMZA_OZL.kimlik + '".'));
    var once = s.birlestir === false ? imza.temizle({ galeri: ad }) : Promise.resolve();
    return once.then(function () { return galeriAl(ad); }).then(function (G) {
      var k = kimlik(), hedef = G.dizin.length ? G.gommeKimligi : k; G.kafa = null;
      if (!s.zorla && o.gommeKimligi && hedef && o.gommeKimligi !== hedef) throw YZHata('modelUyumsuz', 'Galeri dosyası başka bir görsel gömme modeliyle ("' + o.gommeKimligi + '") oluşturulmuş; buradaki model "' + hedef + '". Vektörler karşılaştırılamaz.');
      var nk = 0, no = 0, atlanan = 0, isler = [];
      o.kisiler.forEach(function (kk) {
        if (!kk || !metinMi(kk.kisi) || !diziMi(kk.ornekler)) { atlanan++; return; }
        var r = G.kisiler.get(kk.kisi) || { kisi: kk.kisi, ornekler: [], olusturma: kk.olusturma || new Date().toISOString() }, var_ = {}; r.ornekler.forEach(function (x) { var_[x.id] = 1; });
        var d = null, ek = 0;
        kk.ornekler.forEach(function (x) {
          if (!x || !metinMi(x.h) || var_[x.id]) { atlanan++; return; }
          var hv; try { hv = b64F32(x.h); } catch (e) { atlanan++; return; }
          if (hv.length !== IMZA_OZL.boyut) { atlanan++; return; }
          var y = { id: metinMi(x.id) ? x.id : 'i' + no + '-' + Math.floor(Math.random() * 1e9).toString(36), h: x.h, t: x.t || null }; if (metinMi(x.v)) y.v = x.v; if (x.not != null) y.not = String(x.not); if (x.k && metinMi(x.k.b64)) y.k = { en: x.k.en | 0, boy: x.k.boy | 0, b64: x.k.b64 };
          r.ornekler.push(y); ek++; no++;
        });
        if (!ek) return;
        r.guncelleme = new Date().toISOString(); if (!G.kisiler.has(kk.kisi)) { nk++; G.dizin.push(kk.kisi); }
        G.kisiler.set(kk.kisi, r); G.cozuk.delete(kk.kisi); G.uzay = null; isler.push(depo().kosuKoy(anahtar(ad, 'k/' + kk.kisi), r));
      });
      if (!G.gommeKimligi) G.gommeKimligi = o.gommeKimligi || k;
      return Promise.all(isler).then(function () { return dizinYaz(G); }).then(function () { return { kisi: nk, ornek: no, atlanan: atlanan, kisiSayisi: G.dizin.length }; });
    });
  };
  imza._bellekTemizle = function () { bellek = {}; };
  b.imza = imza;
}
